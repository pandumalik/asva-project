# ASVA: Intelligent Vulnerability Prediction & Report Service

ASVA (Advanced Security Vulnerability Assessor) is a full-suite intelligent DevSecOps platform spanning local development, CI/CD pipelines, Dual-Tier Machine Learning & SLM decision-making, and Closed-Loop Remediation. 

It acts as an automated security engineer, evaluating scan results from industry-standard tools (SonarQube, Snyk, Trivy, Checkov), running them through trained machine learning models, and under the **"Debug Before You Guess"** paradigm, automatically synthesizing verified code diffs and Kubernetes hardening manifests for findings put on `Hold`.

## Core Capabilities

### 🧠 Tier 1: Deterministic ML Risk Gating
ASVA leverages high-speed, auditable Machine Learning algorithms (Random Forest and ID3 decision trees) to evaluate SAST, SCA, and IaC scan results. By analyzing normalized feature vectors $\mathbf{x} = [\text{CVSS}, \text{Reachability}, \text{Privilege}, \text{Age}]^T$, the engine deterministically predicts whether an artifact is safe to `Deploy` or must be put on `Hold`.

### 🤖 Tier 2: Generative SLM Remediation ("Debug Before You Guess")
For all vulnerabilities placed on `Hold`, ASVA triggers an on-premise Small Language Model (SLM) remediation engine. Rather than ungrounded guessing from raw repository diffs, ASVA compiles a structured **Diagnostic Tuple**:
$$\mathcal{D}(v_j) = \langle \text{CWE\_ID}, \text{FilePath}, \text{LineRange}, \mathbf{x}_{v_j}, \mathcal{S}_{ast}, \mathcal{K}_{ctx} \rangle$$
Conditioned on concrete execution invariants and Kubernetes configuration context (KubeGuard paradigm), the engine synthesizes minimal, syntax-accurate patch diffs.

Supported Local SLM Candidates (Ollama / vLLM):
- **LLaMA-3.1 (8B):** Baseline for microservice root cause analysis.
- **Qwen 2.5 Coder (7B / 3B):** Candidate 1 for syntax-accurate source code synthesis.
- **IBM Granite 3.3/4.1 Code (8B / 3B):** Candidate 2 for cloud-native Kubernetes YAML hardening.

### 🛡️ Closed-Loop Verification Gate ($\mathcal{V}$)
Candidate patches are not trusted blindly. Every patch is evaluated across 3 levels:
1. **Syntactic Integrity:** Ensures standard unified diff structure without hallucinated text or apologies.
2. **IaC Manifest Linting:** Validates YAML structure for Kubernetes resources.
3. **ML Risk Re-Scoring:** Verifies that applying the fix mitigates the risk profile under the Tier 1 classifier.
If $\mathcal{V}=1$, the patch is approved for Pull Request injection; otherwise, it is safely escalated for human review.

### 📄 Automated PDF Reports with Remediations
For every scan processed, ASVA automatically renders a beautifully styled PDF report complete with:
- Summary metrics and pie-chart breakdowns of vulnerabilities.
- A prioritized list of every vulnerability discovered.
- Dedicated chapter of **Verified SLM Remediations & PR Patches** with diff previews and latency badges.
Reports are cached locally and permanently backed up to Google Cloud Storage (GCS).

### 🗄️ Historical Database & Auto-Retraining
Every prediction, generated patch, and human override is permanently persisted to PostgreSQL (`/vulnerability`). The ML models can be hot-retrained on-the-fly (`/retrain`), while the new `model_benchmarks` table records empirical research data for model comparisons.

### 💻 Local Developer Runners (`scripts/`)
Developers can run security scans and get SLM remediations completely offline:
```powershell
.\scripts\local-runner.ps1 -RepoPath "data\apps-repo\java\bfi-incentive-api"
```
The script detects the project language, spins up Docker scanners, invokes the local ASVA service, and saves verified patch diffs directly into `remediations/patch-<index>.diff`.

---

## API Endpoints Reference

- **`GET /health`**
  Returns the health status of the API, ML models, and internal components.
  
- **`POST /predict`**
  The core dual-tier triage engine. Accepts normalized vulnerability findings, performs Tier 1 risk gating, runs Tier 2 SLM remediation for any `Hold` findings, and executes closed-loop verification.

- **`POST /benchmark`**
  Dedicated research endpoint (RQ3). Runs the findings across candidate models (LLaMA-3.1 vs. Qwen 2.5 Coder vs. IBM Granite) simultaneously, computing Patch Correctness Rate ($PCR$), average latency ($T_{rec}$), and syntax validity.

- **`POST /report`**
  Instantly streams the dynamically generated PDF report for a given `scanId` and `repositoryName`. Falls back to Google Cloud Storage if the file is not found locally.

- **`POST /vulnerability`**
  Inserts scan results, SLM remediation outputs, and human-overrides into PostgreSQL.

- **`GET /retrain`**
  Initiates a hot-retraining cycle of the Machine Learning models using the latest database records.

- **`POST /compare`**
  Compares two different scans to highlight resolved, persisting, or newly introduced vulnerabilities.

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
