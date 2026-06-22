const { gcsStorage, gcsConfig } = require('../config');

/**
 * Uploads a PDF buffer to Google Cloud Storage.
 */
async function uploadPDFToGCS(pdfBuffer, destinationPath) {
    try {
        const bucket = gcsStorage.bucket(gcsConfig.GCS_BUCKET_NAME);
        const file = bucket.file(destinationPath);

        await file.save(pdfBuffer, {
            metadata: {
                contentType: 'application/pdf',
                cacheControl: 'public, max-age=31536000',
            },
        });

        console.log(`[GCS] Successfully uploaded PDF to ${destinationPath}`);
    } catch (error) {
        console.error(`[GCS] Error uploading file to GCS: ${error.message}`, error);
        throw new Error(`GCS Upload Failed: ${error.message}`);
    }
}

/**
 * Creates a read stream for a PDF file from GCS.
 */
function getPDFDownloadStream(repositoryName, scanId) {
    try {
        const destinationPath = `${repositoryName}/${scanId}/vulnerability-report.pdf`;
        const bucket = gcsStorage.bucket(gcsConfig.GCS_BUCKET_NAME);
        const file = bucket.file(destinationPath);

        console.log(`[GCS] Creating read stream for ${destinationPath}`);
        return file.createReadStream();
    } catch (error) {
        console.error(`[GCS] Error creating read stream: ${error.message}`, error);
        throw new Error(`GCS Read Stream Failed: ${error.message}`);
    }
}

module.exports = {
    uploadPDFToGCS,
    getPDFDownloadStream
};