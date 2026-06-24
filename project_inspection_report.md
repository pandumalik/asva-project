# Project Inspection & Analysis Report
## Vulnerability Prediction & Report Service (ASVA Project)

This document provides a comprehensive analysis of the project. It describes what the service does, analyzes the codebase structure and architecture, identifies bugs and areas of improvement, and outlines a clear action plan.

---

## 1. Executive Summary

The **Vulnerability Prediction & Report Service** is a Node.js-based DevSecOps orchestrator designed to predict deployment decisions (`Hold` / `Ignore`) for discovered vulnerabilities using custom-built machine learning algorithms. 

It provides an automated decision-support gate in the CI/CD pipeline, generating visual PDF summaries, storing historical decisions in a database, and dynamically retraining its models to improve accuracy over time.

### Technology Stack
- **Runtime:** Node.js (Vanilla HTTP Server, no Express)
- **Database:** PostgreSQL (using `pg` driver)
- **Cloud Storage:** Google Cloud Storage (GCS)
- **CI/CD:** GitHub Actions (custom runner configuration, composite actions)
- **PDF Generation:** `jspdf` & `jspdf-autotable`
- **Machine Learning:** Custom JS implementations of **ID3 Decision Trees** and **Random Forest** (zero external ML dependencies!)

---

## 2. System Architecture & Component Interaction

The diagram below illustrates how code execution, CI/CD pipelines, APIs, and data storage interact:

```mermaid
graph TD
    %% CI/CD Workflow
    subgraph GitHub Actions Runner
        A[Code Checkout] --> B1[SonarQube Scan]
        A --> B2[Snyk Scan]
        A --> B3[Trivy Scan]
        A --> B4[Checkov Scan]
        
        B1 & B2 & B3 & B4 --> C[vulnerability-report-transform Action]
        C -->|Standardized JSON| D[Combine & Upload Artifacts]
        D -->|Upload raw JSON logs| E[(GCS Bucket)]
        D -->|POST /predict payload| F[Node.js API Service]
    end

    %% Node.js Application
    subgraph Node.js Prediction Service [depas.sit.bfi.co.id]
        F --> G{server.js Routing}
        G -->|/predict| H[predict.js Route]
        G -->|/report| I[report.js Route]
        G -->|/vulnerability| J[vulnerability.js Route]
        G -->|/retrain| K[retrain.js Route]
        G -->|/compare| L[compare.js Route]
        G -->|/health| M[health.js Route]
        
        %% Core Utilities
        H -->|ML inference| N[utils/ml.js]
        H -->|Async Job| O[utils/pdf.js]
        O -->|Upload Report| P[utils/gcs.js]
        P -->|Write PDF| E
        
        I -->|Pipe Stream| P
        
        J -->|Insert Records| Q[utils/db.js]
        L -->|Compare scan history| Q
        K -->|Train models| N
    end

    %% Data Layers
    subgraph Storage & DB
        Q <-->|Read/Write Vulnerabilities| R[(PostgreSQL Database)]
        N <-->|Backup Local Load| S[(dataset.json)]
    end

    %% Approval Gate
    subgraph Approval Gate
        T[Poll for Report Approval Workflow] -->|Creates Issue| U[GitHub Issues]
        U -->|Preview PDF from GCS| V[Developer/Security Review]
        V -->|/approve or /reject comment| T
    end
```

---

## 3. Data Flow Walkthrough

Here is a step-by-step trace of how vulnerabilities are processed through the system:

1. **Static/Dynamic Scanning**: The CI/CD workflow runs SonarQube, Snyk Code, Snyk Container, Trivy, and Checkov.
2. **Normalization & Mapping**: The custom GitHub composite action [vulnerability-report-transform](file:///.github/actions/vulnerability-report-transform/action.yaml) executes [transform.js](file:///.github/actions/vulnerability-report-transform/transform.js). It standardizes varying scanner outputs into a unified format:
   ```json
   {
     "language": "JAVA",
     "scanType": "SAST",
     "vulnerabilityName": "...",
     "severity": "HIGH"
   }
   ```
3. **API Prediction**: Standardized reports are merged into a combined payload and POSTed to `/predict`. The API:
   - Evaluates each vulnerability using a custom **Random Forest** or **ID3 Decision Tree** model.
   - Falls back to **Cold-Start logic** if models are not trained yet (High/Critical severities are placed on `Hold`, others are `Ignore`).
   - Immediately returns the predictions to the pipeline to minimize blocking times.
4. **Asynchronous PDF Generation**: In the background, a PDF generation job is triggered:
   - A multi-page document is compiled containing an Executive Summary, **vulnerability breakdowns by severity/decision (visualized via pie charts dynamically drawn using coordinate math)**, and a detailed list.
   - The PDF is uploaded to GCS bucket as `${repositoryName}/${scanId}/vulnerability-report.pdf`.
5. **Human Approval**: The `Poll for Report Approval` workflow creates a GitHub issue with a link to the PDF. Authorized approvers review the PDF and comment `/approve` or `/reject` to release or block the deployment.
6. **Decisions Logging**: Upon final deployment decisions, records are POSTed to `/vulnerability` to store actual decisions in the database, enriching the dataset for nightly auto-retraining.

---

## 4. Codebase Analysis & Design Patterns

### Code Strengths & Premium Details
1. **High-Resilience Cold-Start Handling**: If the database is missing or `dataset.json` is not present, the application doesn't crash. It logs warnings and activates a rules-based fallback logic (checking High/Critical severities), preserving service uptime.
2. **Dynamic PDF Math Charts**: Instead of depending on massive charting libraries that increase package sizes, [utils/pdf.js](file:///utils/pdf.js) uses trigonometric functions (`Math.sin`/`Math.cos`) and canvas lines to draw pie charts directly onto the PDF page.
3. **Pure JS Machine Learning**: The implementations of ID3 and Random Forest in [utils/ml.js](file:///utils/ml.js) are hand-written and lightweight. Feature bagging ($\lfloor\sqrt{N}\rfloor$ features evaluated per tree node) and bootstrapping (sampling with replacement) are correctly implemented.
4. **Optimized Route Handlers**: Each endpoint is compartmentalized into its own file inside the [routes/](file:///routes/) directory, keeping [server.js](file:///server.js) clean and readable.

---

## 5. Critical Issues, Bugs & Improvements

During the inspection, we identified several issues ranging from severe bugs to best-practice omissions:

### 🔴 Critical Bugs
1. **PDF Download Stream Error Handling Bug ([routes/report.js](file:///routes/report.js))**
   - **Problem**: When a report download is requested, `res.writeHead(200, { 'Content-Type': 'application/pdf', ... })` is called *before* piping the GCS download stream. If GCS fails (e.g., file not found, credentials issue), the error handler catches it and writes:
     `res.end(JSON.stringify({ error: "File Not Found", ... }))`
     This results in a corrupted PDF file being sent with a `200 OK` status instead of a proper `404 Not Found` or `500` JSON error payload.
   - **Impact**: Clients/integrations download a broken PDF file and fail silently or crash.

### 🟡 Moderate Issues
2. **Missing Local `dataset.json` File**
   - **Problem**: The project uses `dataset.json` as the default source for model training when database integrations are disabled (`USE_DATABASE=false`). However, this file is missing in the repository.
   - **Impact**: Running the service locally results in a constant model training failure on startup, forcing the server to run in cold-start fallback mode.
3. **Un-normalized Severity Casing in Inference**
   - **Problem**: The `/predict` request receives vulnerability objects directly from the client request. If a client sends `"severity": "High"` instead of `"severity": "HIGH"`, the model and the fallback cold-start check (`newItem.severity === 'HIGH'`) will fail to recognize it.
   - **Impact**: High-severity vulnerabilities could mistakenly default to `'Ignore'` because of casing differences, creating a security bypass.
4. **Hardcoded Company Name**
   - **Problem**: In [routes/predict.js:L11](file:///routes/predict.js#L11), `"BFI Finance"` is hardcoded when generating the PDF report.
   - **Impact**: Reusing this application for other projects or clients requires editing source code instead of using configuration parameters.
5. **Lack of Docker build optimizations**
   - **Problem**: There is no `.dockerignore` file. When building the image, the entire directory is copied (`COPY . .`), including any local `node_modules` generated on local development systems (e.g., Windows).
   - **Impact**: If binary dependencies like `pg` are compiled for a Windows architecture locally, they will overwrite the container's version and crash on Linux execution.

### 🟢 Minor Enhancements
6. **No DB Table Creation/Migration Scripts**
   - **Problem**: The README states a PostgreSQL table `vulnerabilities` is optional, but does not provide a schema template.
   - **Impact**: Difficult setup process for database integration.
7. **Comparing Endpoint Case Sensitivity**
   - **Problem**: The `/compare` route uses `generateVulnKey = (vuln) => `${vuln.vulnerabilityName}|${vuln.language}|${vuln.scanType}`;` without normalization.
   - **Impact**: Minor mismatch in vulnerability names or formatting will prevent comparison logic from identifying matching issues.

---

## 6. Actionable Implementation Plan

We recommend executing changes in three logical phases:

### Phase 1: High-Priority Fixes (Resilience & Bugs)
1. **Fix PDF Download Stream in [routes/report.js](file:///routes/report.js)**: Check GCS file existence or pipe inside the stream stream initialization, ensuring headers are written only when validation succeeds.
2. **Create a template `dataset.json.template` or a sample `dataset.json`**: Package a minimal set of dummy historical entries so local developers can train the models immediately.
3. **Normalize inputs in `predict` and `/predict`**: Ensure `severity` is always converted to uppercase before executing ML models or cold-start fallback checks.
4. **Add `.dockerignore`**: Add a file to block `node_modules`, `.git`, and development logs from polluting Docker builds.

### Phase 2: Configuration & Documentation
1. **Configurable Company Name**: Move the hardcoded PDF company label to `config.js` via `process.env.COMPANY_NAME || 'BFI Finance'`.
2. **Provide `schema.sql`**: Write the database table definition file for PostgreSQL inside a new `db/` or `utils/` directory.
3. **Enhance Key Generation in `/compare`**: Apply lowercase normalization and string trimming in `generateVulnKey` to prevent minor spacing issues from breaking differences tracking.

### Phase 3: Testing & Quality Assurance
1. **Unit Testing**: Add tests for the custom decision tree and random forest code inside [utils/ml.js](file:///utils/ml.js) to ensure math and splitting criteria hold true.
2. **CI/CD Configuration Improvements**: Make the algorithm selection parameterizable in the GitHub Action workflow instead of hardcoding `rf`.

---

## 7. PostgreSQL Database Schema Template

To set up the `vulnerabilities` table for historical tracking and training:

```sql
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

-- Indexing for fast retrieval in compare operations
CREATE INDEX idx_vuln_scan_repo ON vulnerabilities ("scanId", "repositoryName");
```
