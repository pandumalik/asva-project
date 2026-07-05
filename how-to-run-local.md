# ASVA Local Development & Security Scanning Guide

This guide explains how to set up and run the Vulnerability Prediction & Report Service along with the security scans (SonarQube, Snyk, Trivy, and Checkov) completely on your local machine.

---

## Prerequisites

Before starting, ensure you have the following tools installed on your host system:

1. **Docker & Docker Compose** (for SonarQube & Container scans)
2. **Node.js (v18+)** (for the Vulnerability Prediction Service and report mapping)
3. **Java JDK 17 & Maven** (required if scanning Java applications via SonarQube)
4. **Git** (for cloning the target repositories)
5. **Security CLI Tools** (install whichever you wish to run):
   - **Snyk CLI**: [Installation Guide](https://docs.snyk.io/snyk-cli/install-the-snyk-cli) (run `snyk auth` after install)
   - **Trivy CLI**: [Installation Guide](https://aquasecurity.github.io/trivy/vlatest/getting-started/installation/)
   - **Checkov CLI**: [Installation Guide](https://www.checkov.io/2.Guide/Installation.html) (`pip install checkov`)

---

## Directory Structure

Running the pipeline will create directories under the `data/` folder which are automatically ignored by Git:

```
workspace-root/
├── data/
│   ├── apps-repo/      # Cloned source repositories (grouped by language)
│   ├── helm-repo/      # Predefined/downloaded helm charts (grouped by service name)
│   └── report/         # Raw, mapped, and combined vulnerability scan reports
├── scripts/
│   ├── clone-repos.sh     # Repo cloning tool
│   ├── local-runner.sh    # Individual repo security scanner
│   ├── run-all-local.sh   # Master orchestration script
│   └── repo-list.txt      # List of repositories to clone and scan
├── docker-compose.yml     # Local SonarQube & Postgres setup
├── server.js              # Prediction Service entrypoint
└── how-to-run-local.md    # This guide
```

---

## Step 1: Start SonarQube Local Container

Spin up the local SonarQube community edition and its PostgreSQL database backend:

```bash
docker compose up -d
```

> [!NOTE]
> PostgreSQL will automatically initialize the database schema from `db/schema.sql` on the first startup. If you have already started the database earlier and need to force schema re-initialization, run `docker compose down -v` to delete the existing volumes before running `docker compose up -d` again.

To verify it is running:
- Open your browser and navigate to **http://localhost:9000**
- Log in with the default credentials:
  - **Username**: `admin`
  - **Password**: `admin`
  - *(You will be prompted to change the password on your first login)*
- Generate a User Token:
  1. Go to **My Account** (top-right profile icon) -> **Security**.
  2. Under **Tokens**, generate a new token (e.g. name it `asva-local`).
  3. Copy this token. You will need to export it in your shell environment.

---

## Step 2: Configure Environment Variables (.env)

Instead of manually exporting variables in your shell, you can place your configuration in a `.env` file in the root of the project. The runner scripts will automatically detect and load these credentials:

Create a `.env` file at the root of the project with the following content:

```env
# SonarQube Configuration
SONAR_HOST_URL=http://localhost:9000
SONAR_TOKEN=sqa_YOUR_SONAR_TOKEN

# Snyk Configuration
SNYK_TOKEN=snyk_YOUR_SNYK_TOKEN

# Server & Database Config
PORT=8080
USE_DATABASE=true
DB_USER=postgres
DB_PASSWORD=admin
DB_HOST=localhost
DB_PORT=5432
DB_NAME=asva
```

---

## Step 3: Clone the Repositories (Optional)

If your repositories are not yet downloaded in `data/apps-repo/`, you can use the clone script helper to pull them based on `scripts/repo-list.txt`:

**Linux/macOS (Bash):**
```bash
# Clone repositories using HTTPS (Default)
./scripts/clone-repos.sh

# Or clone repositories using SSH
./scripts/clone-repos.sh ssh
```

**Windows (PowerShell):**
```powershell
# Clone repositories using HTTPS (Default)
.\scripts\clone-repos.ps1

# Or clone repositories using SSH
.\scripts\clone-repos.ps1 -CloneMethod "ssh"
```

---

## Step 4: Run the Master Local Runner

We have provided master orchestration scripts that:
1. Start the SonarQube containers (if they aren't already running).
2. Automatically detect and scan any repository folders placed under `data/apps-repo/java/`, `data/apps-repo/go/`, and `data/apps-repo/node/`.
3. Generate the standard JSON outputs and formats.

Execute the master runner from the project root:

**Linux/macOS (Bash):**
```bash
# Scan all languages (java, go, node)
./scripts/run-all-local.sh

# Scan only Java projects
./scripts/run-all-local.sh java
```

**Windows (PowerShell):**
```powershell
# Scan all languages (java, go, node)
.\scripts\run-all-local.ps1

# Scan only Java projects
.\scripts\run-all-local.ps1 -Language java
```

---

## Step 5: Run Scans for a Specific Repository

If you want to scan a single repository instead of the entire list, use the runner scripts:

**Linux/macOS (Bash):**
```bash
./scripts/local-runner.sh <repo-path> [scan-id] [service-name]

# Example:
./scripts/local-runner.sh data/apps-repo/java/bfi-incentive-api run-101 testing-incentive-depas
```

**Windows (PowerShell):**
```powershell
.\scripts\local-runner.ps1 -RepoPath <repo-path> [-ScanId <scan-id>] [-ServiceName <service-name>]

# Example:
.\scripts\local-runner.ps1 -RepoPath data\apps-repo\java\bfi-incentive-api -ScanId run-101 -ServiceName testing-incentive-depas
```

The scan results will be saved in:
`data/report/{service-name}/{scan-id}/`

---

## Step 6: Start the Vulnerability Prediction Service

To process the security reports and predict decisions (`Hold` / `Ignore`), start the local service:

```bash
# Install Node dependencies
npm install

# Start the server (runs on port 8080 by default)
npm start
```

---

## Step 7: View Predictions and PDF Reports

> [!TIP]
> The `local-runner` scripts will **automatically** send the `payload.json` to your local prediction server (if it's running on port 8080) at the end of the scan! 

The prediction engine will immediately evaluate the vulnerabilities, print the decision (`Deploy` or `Hold`), and automatically generate a polished PDF report.

You can find all outputs locally in `data/report/{service-name}/{scan-id}/`:
- `payload.json` - The normalized scan data.
- `vulnerability-report.pdf` - The generated PDF report with pie charts.

You can also manually interact with the API:

**1. Re-run Prediction:**
```bash
curl -X POST -H "Content-Type: application/json" -d @data/report/my-api/scan-123/payload.json http://localhost:8080/predict
```

**2. Save to Database (PostgreSQL):**
If you want to simulate the CI/CD pipeline logging the results permanently to the database for future retraining (you'll need to save the predict response to a file first):
```bash
curl -X POST -H "Content-Type: application/json" -d @predict_response.json http://localhost:8080/vulnerability
```
