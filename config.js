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

const slmConfig = {
    enabled: process.env.SLM_ENABLED === 'true' || process.env.SLM_ENABLED === undefined,
    host: process.env.SLM_HOST || 'localhost',
    port: process.env.SLM_PORT || 11434,
    defaultModel: process.env.SLM_MODEL || 'qwen2.5-coder:7b',
    timeout: parseInt(process.env.SLM_TIMEOUT || '30000', 10),
    candidateModels: {
        BASELINE: 'llama3.1:8b',
        QWEN_CODER: 'qwen2.5-coder:7b',
        QWEN_LIGHT: 'qwen2.5-coder:3b',
        IBM_GRANITE: 'granite3.3-code:8b',
        IBM_GRANITE_SMALL: 'granite3.3-code:3b'
    }
};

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
    slmConfig,
    Client,
    fs
};