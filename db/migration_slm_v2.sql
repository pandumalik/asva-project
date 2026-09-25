-- Migration Script: migration_slm_v2.sql
-- Applies updates for Tier 2 SLM Generative Remediation & Benchmarking

ALTER TABLE vulnerabilities
    ADD COLUMN IF NOT EXISTS "cweId" VARCHAR(50),
    ADD COLUMN IF NOT EXISTS "cveId" VARCHAR(50),
    ADD COLUMN IF NOT EXISTS "filePath" TEXT,
    ADD COLUMN IF NOT EXISTS "lineRange" VARCHAR(50),
    ADD COLUMN IF NOT EXISTS "remediationPatch" TEXT,
    ADD COLUMN IF NOT EXISTS "remediationModel" VARCHAR(50),
    ADD COLUMN IF NOT EXISTS "verificationStatus" VARCHAR(30),
    ADD COLUMN IF NOT EXISTS "recommendationLatencyMs" INTEGER,
    ADD COLUMN IF NOT EXISTS "patchCorrectness" BOOLEAN DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_vulnerabilities_model ON vulnerabilities ("remediationModel");

CREATE TABLE IF NOT EXISTS model_benchmarks (
    id SERIAL PRIMARY KEY,
    "scanId" VARCHAR(100) NOT NULL,
    "modelName" VARCHAR(50) NOT NULL,
    "totalVulnerabilities" INTEGER NOT NULL,
    "validPatchesCount" INTEGER NOT NULL,
    "patchCorrectnessRate" NUMERIC(5, 2) NOT NULL,
    "avgLatencyMs" NUMERIC(8, 2) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_benchmarks_model ON model_benchmarks ("modelName");
CREATE INDEX IF NOT EXISTS idx_benchmarks_scan ON model_benchmarks ("scanId");
