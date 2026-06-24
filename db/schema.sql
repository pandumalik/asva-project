-- Vulnerabilities Table Schema
-- Used for storing decisions and retraining models

CREATE TABLE IF NOT EXISTS vulnerabilities (
    id SERIAL PRIMARY KEY,
    language VARCHAR(50) NOT NULL,
    "scanType" VARCHAR(50) NOT NULL,
    "vulnerabilityName" TEXT NOT NULL,
    severity VARCHAR(20) NOT NULL,
    "deploymentDecision" VARCHAR(20) NOT NULL,
    "scanId" VARCHAR(100) NOT NULL,
    "repositoryName" VARCHAR(100) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Indexing for fast retrieval during comparison and model retraining operations
CREATE INDEX IF NOT EXISTS idx_vulnerabilities_scan_repo ON vulnerabilities ("scanId", "repositoryName");
CREATE INDEX IF NOT EXISTS idx_vulnerabilities_decision ON vulnerabilities ("deploymentDecision");
