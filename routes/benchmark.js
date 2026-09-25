/**
 * Comparative Benchmarking Route for RQ3:
 * Evaluates LLaMA-3.1 (Baseline) vs. Qwen 2.5 Coder vs. IBM Granite Code
 * under the "Debug Before You Guess" paradigm.
 * 
 * Computes:
 * - Patch Correctness Rate (PCR = N_valid / N_total * 100%)
 * - Average Recommendation Latency (T_rec)
 * - Syntax validity rate
 */

const { getModels } = require('../models');
const { predictWithRandomForest, predict } = require('../utils/ml');
const PromptBuilder = require('../utils/promptBuilder');
const { querySLM, CANDIDATE_MODELS } = require('../utils/slm');
const PatchVerifier = require('../utils/verifier');
const { USE_DATABASE } = require('../config');
const { insertBenchmarkRun } = require('../utils/db');

async function handleBenchmark(req, res) {
    let body = '';
    req.on('data', chunk => {
        body += chunk.toString();
    });

    req.on('end', async () => {
        try {
            const { scanId, repositoryName, vulnerabilities, modelsToBenchmark } = JSON.parse(body);

            if (!scanId || !repositoryName || !Array.isArray(vulnerabilities) || vulnerabilities.length === 0) {
                res.writeHead(400);
                res.end(JSON.stringify({
                    error: "Bad Request",
                    message: "Required fields: 'scanId', 'repositoryName', and a non-empty 'vulnerabilities' array."
                }));
                return;
            }

            const models = getModels();
            const evaluatedModels = (Array.isArray(modelsToBenchmark) && modelsToBenchmark.length > 0)
                ? modelsToBenchmark
                : [
                    CANDIDATE_MODELS.BASELINE || 'llama3.1:8b',
                    CANDIDATE_MODELS.QWEN_CODER || 'qwen2.5-coder:7b',
                    CANDIDATE_MODELS.IBM_GRANITE || 'granite3.3-code:8b'
                ];

            // 1. Identify which findings require remediation (Tier 1 Gating)
            const targetFindings = vulnerabilities.filter(vuln => {
                let decision = 'Hold';
                if (models.rf) {
                    decision = predictWithRandomForest(models.rf, vuln);
                } else if (models.id3) {
                    decision = predict(models.id3, vuln);
                }
                return decision === 'Hold' || vuln.severity === 'CRITICAL' || vuln.severity === 'HIGH';
            });

            console.log(`[Benchmark] Running comparative study across ${evaluatedModels.length} models for ${targetFindings.length} target findings.`);

            const comparativeResults = [];

            for (const modelName of evaluatedModels) {
                console.log(`[Benchmark] Evaluating candidate: ${modelName}...`);
                let totalLatency = 0;
                let validPatches = 0;
                const modelRuns = [];

                for (const vuln of targetFindings) {
                    const prompt = PromptBuilder.buildRemediationPrompt(vuln);
                    const slmResult = await querySLM(prompt, modelName);
                    totalLatency += slmResult.latencyMs || 0;

                    const verification = await PatchVerifier.verify(slmResult, vuln);
                    if (verification.verified) {
                        validPatches++;
                    }

                    modelRuns.push({
                        vulnerabilityName: vuln.vulnerabilityName,
                        scanType: vuln.scanType,
                        severity: vuln.severity,
                        latencyMs: slmResult.latencyMs,
                        verified: verification.verified,
                        verificationStage: verification.stage,
                        patchDiff: slmResult.patchDiff,
                        failureReason: verification.reason || null
                    });
                }

                const totalFindings = targetFindings.length;
                const pcr = totalFindings > 0 ? Number(((validPatches / totalFindings) * 100).toFixed(2)) : 0;
                const avgLatency = totalFindings > 0 ? Number((totalLatency / totalFindings).toFixed(2)) : 0;

                const summaryEntry = {
                    modelName: modelName,
                    totalTested: totalFindings,
                    validPatchesCount: validPatches,
                    patchCorrectnessRate: pcr,
                    avgLatencyMs: avgLatency,
                    details: modelRuns
                };

                comparativeResults.push(summaryEntry);

                // Persist to database if enabled
                if (USE_DATABASE) {
                    try {
                        await insertBenchmarkRun({
                            scanId,
                            modelName,
                            totalVulnerabilities: totalFindings,
                            validPatchesCount: validPatches,
                            patchCorrectnessRate: pcr,
                            avgLatencyMs: avgLatency
                        });
                    } catch (dbErr) {
                        console.error(`Failed to persist benchmark for ${modelName}:`, dbErr.message);
                    }
                }
            }

            res.writeHead(200);
            res.end(JSON.stringify({
                scanId,
                repositoryName,
                totalTargetFindings: targetFindings.length,
                modelsEvaluated: evaluatedModels,
                comparativeResults
            }));

        } catch (error) {
            console.error("Error in /benchmark:", error.message);
            res.writeHead(400);
            res.end(JSON.stringify({ error: "Bad Request", message: error.message }));
        }
    });
}

module.exports = handleBenchmark;
