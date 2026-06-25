const { getModels } = require('../models');
const { predictWithRandomForest, predict } = require('../utils/ml');
const { generatePDFService } = require('../utils/pdf');
const { uploadPDFToGCS } = require('../utils/gcs');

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
        if (fs.existsSync(localDir)) {
            const localPath = path.join(localDir, 'vulnerability-report.pdf');
            fs.writeFileSync(localPath, Buffer.from(pdfBuffer));
            console.log(`[PDF Job] Successfully saved PDF locally to ${localPath}`);
        } else {
            console.warn(`[PDF Job] Local directory ${localDir} does not exist. Skipping local save.`);
        }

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
    req.on('end', () => {
        try {
            const { scanId, algorithm, vulnerabilities, repositoryName } = JSON.parse(body);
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
                    userDecision: ""
                });
            });

            if (detailedDecisions.some(d => d.decision === 'Hold')) {
                overallRecommendation = "Hold";
            }

            const predictionResponse = {
                scanId: scanId,
                overallRecommendation: overallRecommendation,
                algorithmUsed: algorithm,
                detailedDecisions: detailedDecisions
            };

            res.writeHead(200);
            res.end(JSON.stringify(predictionResponse));

            generateAndUploadReport(predictionResponse, repositoryName)
                .catch(err => {
                    console.error(`[Background PDF Job Failed for ${scanId}]: ${err.message}`);
                });

        } catch (error) {
            console.error("Error in /predict:", error.message);
            res.writeHead(400);
            res.end(JSON.stringify({ error: "Bad Request", message: "Could not parse JSON body." }));
        }
    });
}

module.exports = handlePredict;