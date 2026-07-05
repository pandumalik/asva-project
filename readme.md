# ASVA: Intelligent Vulnerability Prediction & Report Service

ASVA (Advanced Security Vulnerability Assessor) is a full-suite intelligent DevSecOps platform spanning local development, CI/CD pipelines, Machine Learning decision making, and Reporting. 

It acts as an automated security engineer, evaluating scan results from industry-standard tools (SonarQube, Snyk, Trivy, Checkov), running them through trained machine learning models, and automatically deciding whether an application is safe to `Deploy` or must be put on `Hold`.

## Core Capabilities

### 🧠 Machine Learning Engine
ASVA leverages advanced Machine Learning algorithms (Random Forest and ID3 decision trees) to evaluate SAST (Static Application Security Testing) and IAC (Infrastructure as Code) scan results. By analyzing the severity, scan type, and programming language of vulnerabilities, the engine automatically predicts a deployment decision without requiring manual security reviews.

### 📄 Automated PDF Reports
For every scan processed, ASVA automatically renders a beautifully styled PDF report complete with:
- Summary metrics and pie-chart breakdowns of vulnerabilities.
- A prioritized list of every vulnerability discovered.
- The overall deployment recommendation.
Reports are instantly cached on the server and permanently backed up to Google Cloud Storage (GCS).

### 🗄️ Historical Database & Auto-Retraining
Every prediction and human-override is permanently persisted to a PostgreSQL database (`/vulnerability`). The ML models can be hot-swapped and retrained on-the-fly (`/retrain`) using this historical data without needing to restart the server! As developers override or confirm decisions, the engine gets smarter.

### 💻 Local Developer Runners (`scripts/`)
Developers don't have to wait for CI/CD to get security feedback! ASVA provides powerful local execution scripts (`scripts/local-runner.ps1`) that:
- Automatically detect the project language (Go, Java, Node.js).
- Spin up SonarQube, Snyk, Trivy, and Checkov locally via Docker.
- Normalize all outputs into a universal ASVA JSON schema.
- Ping the local ASVA API to generate predictions entirely offline.

### ⚙️ Reusable GitHub Actions Pipelines
The repository serves as a centralized DevSecOps hub. It provides a highly configurable reusable workflow (`.github/workflows/asva-runner.yaml`) that can be called by any microservice pipeline in the organization. It dynamically resolves the caller's repository, checks out their Helm charts, runs the security scans, pushes the data to the API, saves the results to the database, and attaches the PDF report directly to the GitHub Actions run artifact!

---

## API Endpoints Reference

- **`GET /health`**
  Returns the health status of the API and its internal components.
  
- **`POST /predict`**
  The core ML prediction engine. Accepts a JSON payload of normalized vulnerability findings and returns detailed decisions and an overall `Deploy`/`Hold` recommendation.

- **`POST /report`**
  Instantly streams the dynamically generated PDF report for a given `scanId` and `repositoryName`. Falls back to Google Cloud Storage if the file is not found locally.

- **`POST /vulnerability`**
  Inserts scan results and human-overrides into the PostgreSQL database to permanently record the pipeline outcome.

- **`GET /retrain`**
  Initiates a hot-retraining cycle of the Machine Learning models using the latest data inside the database.

- **`POST /compare`**
  Compares two different scans to highlight new vulnerabilities introduced or resolved between pipeline runs.

---

## Project Structure

```text
asva-project/
|
+---routes/
|       health.js           # API health checks
|       predict.js          # ML prediction logic & PDF background jobs
|       report.js           # PDF report downloading/streaming
|       retrain.js          # Hot ML model retraining
|       compare.js          # Scan comparison logic
|       vulnerability.js    # PostgreSQL database insertions
|       
+---utils/
|       db.js               # PostgreSQL connection & queries
|       gcs.js              # Google Cloud Storage uploads & downloads
|       ml.js               # Machine Learning (Random Forest & ID3) implementation
|       pdf.js              # Dynamic PDF rendering with jsPDF
|       
+---scripts/
|       local-runner.ps1    # Local developer PowerShell scanning script
|       local-runner.sh     # Local developer Bash scanning script
|       clone-repos.ps1     # Utilities for bulk operations
|       
+---.github/
|       workflows/asva-runner.yaml # Centralized reusable CI/CD pipeline
|       actions/vulnerability-report-transform/ # Normalizes raw scanner JSONs
|       
|   config.js               # Environment variables and configuration
|   models.js               # In-memory Machine Learning state
|   server.js               # Express API entry point
|   package.json            # Node.js dependencies
```

---

## Local Setup

1. **Install Dependencies**
   ```bash
   npm install
   ```

2. **Environment Variables**
   Create a `.env` file in the root directory:
   ```env
   # Server Config
   PORT=8080

   # Database Config
   USE_DATABASE=true
   DB_USER=postgres
   DB_PASSWORD=yourpassword
   DB_HOST=localhost
   DB_PORT=5432
   DB_NAME=asva

   # Google Cloud Storage
   GCS_BUCKET_NAME=your-gcs-bucket
   GOOGLE_APPLICATION_CREDENTIALS=./gcp-key.json
   ```

3. **Start the Server**
   ```bash
   npm start
   ```

## Running Local Scans

To scan a local repository using the developer scripts (requires Docker):

```powershell
# Windows
.\scripts\local-runner.ps1 -RepoPath "C:\path\to\your\microservice" -ServiceName "my-api"
```

```bash
# Linux/macOS
./scripts/local-runner.sh -RepoPath "/path/to/your/microservice" -ServiceName "my-api"
```
