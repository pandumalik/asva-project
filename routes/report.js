const { getPDFDownloadStream } = require('../utils/gcs');

function handleReport(req, res) {
    let body = '';
    req.on('data', chunk => {
        body += chunk.toString();
    });
    req.on('end', async () => {
        try {
            const { repositoryName, scanId } = JSON.parse(body);

            if (!repositoryName || !scanId) {
                res.writeHead(400);
                res.end(JSON.stringify({ error: "Bad Request", message: "Invalid request body. Required fields: 'repositoryName' and 'scanId'." }));
                return;
            }

            const outputFilename = `vulnerability-report-${repositoryName}-${scanId}.pdf`;

            res.writeHead(200, {
                'Content-Type': 'application/pdf',
                'Content-Disposition': `attachment; filename="${outputFilename}"`
            });

            const downloadStream = getPDFDownloadStream(repositoryName, scanId);

            downloadStream.pipe(res).on('error', (err) => {
                console.error(`Error streaming file from GCS: ${err.message}`);
                res.end(JSON.stringify({ error: "File Not Found", message: "The specified report could not be found." }));
            });

        } catch (error) {
            console.error("Error in /report:", error.message);
            res.writeHead(500);
            res.end(JSON.stringify({ error: "Internal Server Error", message: "Could not process download request." }));
        }
    });
}

module.exports = handleReport;