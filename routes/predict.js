const { getModels } = require('../models');
const { predictWithRandomForest, predict } = require('../utils/ml');
const { generatePDFService } = require('../utils/pdf');
const { uploadPDFToGCS } = require('../utils/gcs');
const PromptBuilder = require('../utils/promptBuilder');
const { querySLM } = require('../utils/slm');
const PatchVerifier = require('../utils/verifier');

const fs = require('fs');
const path = require('path');

async function generateAndUploadReport(reportData, repositoryName) {
    try {
        console.log(`[PDF Job] Starting report generation for ${reportData.scanId}`);
        const pdfBuffer = await generatePDFService(
            reportData,
            "BFI Finance",
            repositoryName
        );

        // Save PDF locally first
        const localDir = path.join(__dirname, `../data/report/${repositoryName}/${reportData.scanId}`);
        if (!fs.existsSync(localDir)) {
            fs.mkdirSync(localDir, { recursive: true });
        }
        const localPath = path.join(localDir, 'vulnerability-report.pdf');
        fs.writeFileSync(localPath, Buffer.from(pdfBuffer));
        console.log(`[PDF Job] Successfully saved PDF locally to ${localPath}`);

        const destinationPath = `${repositoryName}/${reportData.scanId}/vulnerability-report.pdf`;
        await uploadPDFToGCS(Buffer.from(pdfBuffer), destinationPath);
        console.log(`[PDF Job] Successfully finished for ${reportData.scanId}`);
    } catch (error) {
        console.error(`[PDF Job] Failed for ${reportData.scanId}: ${error.message}`);
    }
}

function handlePredict(req, res) {
    let body = '';
    req.on('data', chunk => {
        body += chunk.toString();
    });
    req.on('end', async () => {
        try {
            const { scanId, algorithm, vulnerabilities, repositoryName, model } = JSON.parse(body);
            console.log("Scanning: " + scanId);

            if (!scanId || !algorithm || !['id3', 'rf'].includes(algorithm) || !Array.isArray(vulnerabilities) || !repositoryName) {
                res.writeHead(400);
                res.end(JSON.stringify({ error: "Bad Request", message: "Invalid request body. Required fields: 'scanId', 'algorithm' ('id3' or 'rf'), 'vulnerabilities' (an array), and 'repositoryName'." }));
                return;
            }

            const models = getModels();
            if (!models.id3 || !models.rf) {
                console.log("Scan ID: " + scanId + " is using Cold-Start method - Models not ready, but proceeding with fail-safe logic.");
            }

            let detailedDecisions = [];
            let overallRecommendation = "Deploy";

            // Tier 1: Deterministic Risk Gating
            vulnerabilities.forEach(vuln => {
                let decision;
                if (algorithm === 'rf') {
                    decision = predictWithRandomForest(models.rf, vuln);
                } else {
                    decision = predict(models.id3, vuln);
                }
                detailedDecisions.push({
                    vulnerability: vuln,
                    decision: decision,
                    userDecision: "",
                    remediation: null
                });
            });

            if (detailedDecisions.some(d => d.decision === 'Hold')) {
                overallRecommendation = "Hold";
            }

            // Tier 2: Grounded SLM Generative Remediation for 'Hold' Findings
            let totalLatency = 0;
            let remediationRuns = 0;
            let verifiedCount = 0;

            for (let item of detailedDecisions) {
                if (item.decision === 'Hold') {
                    remediationRuns++;
                    try {
                        // 1. Build "Debug Before You Guess" Diagnostic Prompt
                        const promptPayload = PromptBuilder.buildRemediationPrompt(item.vulnerability);

                        // 2. Query Local SLM Runner
                        const slmResult = await querySLM(promptPayload, model);
                        totalLatency += slmResult.latencyMs || 0;

                        // 3. Closed-Loop Verification Gate V(Delta(v_j))
                        const verification = await PatchVerifier.verify(slmResult, item.vulnerability);
                        if (verification.verified) {
                            verifiedCount++;
                        }

                        item.remediation = {
                            status: verification.verified ? 'VERIFIED' : 'ESCALATE_HUMAN',
                            dispatch: verification.dispatch,
                            modelUsed: slmResult.model,
                            patchDiff: slmResult.patchDiff,
                            latencyMs: slmResult.latencyMs,
                            verificationDetails: {
                                verified: verification.verified,
                                stage: verification.stage,
                                reason: verification.reason
                            }
                        };
                    } catch (slmErr) {
                        console.error(`[Tier 2 Error] Failed remediation for ${item.vulnerability.vulnerabilityName}:`, slmErr.message);
                        item.remediation = {
                            status: 'ESCALATE_HUMAN',
                            dispatch: 'ESCALATE_HUMAN_REVIEW',
                            error: slmErr.message
                        };
                    }
                }
            }

            const patchCorrectnessRate = remediationRuns > 0
                ? Number(((verifiedCount / remediationRuns) * 100).toFixed(2))
                : 100.0;
            const avgLatencyMs = remediationRuns > 0
                ? Number((totalLatency / remediationRuns).toFixed(2))
                : 0;

            const predictionResponse = {
                scanId: scanId,
                repositoryName: repositoryName,
                overallRecommendation: overallRecommendation,
                algorithmUsed: algorithm,
                slmRemediationSummary: {
                    tier2Triggered: overallRecommendation === 'Hold',
                    totalHoldCount: remediationRuns,
                    verifiedPatchesCount: verifiedCount,
                    patchCorrectnessRate: patchCorrectnessRate,
                    avgLatencyMs: avgLatencyMs,
                    modelUsed: model || 'default'
                },
                detailedDecisions: detailedDecisions
            };

            try {
                await generateAndUploadReport(predictionResponse, repositoryName);
            } catch (err) {
                console.error(`[Background PDF Job Failed for ${scanId}]: ${err.message}`);
            }

            res.writeHead(200);
            res.end(JSON.stringify(predictionResponse));

        } catch (error) {
            console.error("Error in /predict:", error.message);
            res.writeHead(400);
            res.end(JSON.stringify({ error: "Bad Request", message: "Could not parse JSON body." }));
        }
    });
}

module.exports = handlePredict;