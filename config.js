const { Client } = require('pg');
const fs = require('fs');
const { Storage } = require('@google-cloud/storage');

const PORT = process.env.PORT || 8080;
const DATA_FILE = 'dataset.json';
const USE_DATABASE = process.env.USE_DATABASE;
const NUM_TREES_RF = 50;
const targetAttribute = 'deploymentDecision';
const features = ['language', '"scanType"', '"vulnerabilityName"', 'severity'];
const metadataFeatures = ['"scanId"', '"repositoryName"'];

const dbConfig = {
    user: process.env.DB_USER,
    host: process.env.DB_HOST,
    database: process.env.DB_DATABASE,
    password: process.env.DB_PASSWORD,
    port: process.env.DB_PORT || 5432,
};

const gcsConfig = {
    GCP_PROJECT_ID: process.env.GCP_PROJECT_ID,
    GCS_BUCKET_NAME: process.env.GCS_BUCKET_NAME
};

const gcsStorage = new Storage({
    projectId: gcsConfig.GCP_PROJECT_ID
});

module.exports = {
    PORT,
    DATA_FILE,
    USE_DATABASE,
    NUM_TREES_RF,
    targetAttribute,
    features,
    metadataFeatures,
    dbConfig,
    gcsConfig,
    gcsStorage,
    Client,
    fs
};