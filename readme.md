# Vulnerability Prediction & Report Service

This is a Node.js service that provides a complete workflow for vulnerability management:

1.  **Predict**: Uses a machine learning model to predict decisions (`Hold` / `Ignore`) and triggers a background PDF report upload to GCS.
2.  **Download**: Provides an endpoint to download the generated PDF report from GCS.
3.  **Store**: (Optional) Stores the final decisions in a PostgreSQL database for future training.

---

## Project Structure

```
project-root/
│
├── routes/
│   ├── health.js
│   ├── predict.js
│   ├── report.js         # Now handles PDF downloads
│   ├── retrain.js
│   └── vulnerability.js
│
├── utils/
│   ├── db.js
│   ├── gcs.js          # Handles GCS uploads & downloads
│   ├── ml.js
│   └── pdf.js
│
├── config.js
├── models.js
├── package.json
├── server.js
│
├── dataset.json
└── logo.png
```

---

## Setup

1.  **Install Dependencies:**
    ```bash
    npm install
    ```
    This will install `pg`, `node-cron`, `jspdf`, `jspdf-autotable`, and `@google-cloud/storage`.

2.  **Google Cloud Authentication:**
    This service requires Google Cloud credentials.
    1.  Create a Service Account in your GCP project.
    2.  Give this service account **"Storage Object Creator"** (for `/predict`) and **"Storage Object Viewer"** (for `/report`) roles on your GCS bucket.
    3.  Download the JSON key file.
    4.  Set the environment variable:
        ```bash
        export GOOGLE_APPLICATION_CREDENTIALS="/path/to/your-keyfile.json"
        ```

---

## Configuration

Service behavior is controlled by environment variables.

### General
| Variable | Description | Default |
| :--- | :--- | :--- |
| `PORT` | The port for the server to listen on. | `8080` |

### Database (Optional)
| Variable | Description | Default |
| :--- | :--- | :--- |
| `USE_DATABASE`| Set to `true` to enable database features. | `false` |
| `DB_USER` | PostgreSQL user. | `undefined` |
| `DB_HOST` | PostgreSQL host. | `undefined` |
| `DB_DATABASE` | PostgreSQL database name. | `undefined` |
| `DB_PASSWORD` | PostgreSQL user password. | `undefined` |
| `DB_PORT` | PostgreSQL port. | `5432` |

### Google Cloud Storage (Required)
| Variable | Description | Default |
| :--- | :--- | :--- |
| `GCP_PROJECT_ID` | Your Google Cloud Project ID. | `undefined` |
| `GCS_BUCKET_NAME`| The name of your GCS bucket. | `undefined` |
| `GOOGLE_APPLICATION_CREDENTIALS` | Path to your GCP service account key file. | `undefined` |


---

## Running the Service

```bash
# Set credentials
export GOOGLE_APPLICATION_CREDENTIALS="/path/to/your-keyfile.json"
export GCP_PROJECT_ID="bfi-devsecops"
export GCS_BUCKET_NAME="vulnerability-report-logs"

# Set DB (optional)
export USE_DATABASE=true
export DB_USER=your_user
# ... other DB vars

# Run
node server.js
```

---

## API Endpoints

### 1. `POST /predict`

Predicts decisions and triggers a background PDF report upload.
* **Note:** `repositoryName` is now a **required** field.

* **Sample `curl`:**
    ```bash
    curl -X POST http://localhost:8080/predict \
         -H "Content-Type: application/json" \
         -d @- << EOF
    {
        "scanId": "scan-abc-123",
        "algorithm": "rf",
        "repositoryName": "my-cool-service",
        "vulnerabilities": [
            {
                "language": "JAVA",
                "scanType": "SAST",
                "vulnerabilityName": "CSRF protection is disabled",
                "severity": "HIGH"
            }
        ]
    }
    EOF
    ```

* **Success Response (200 OK):**
    The JSON response is returned immediately. The PDF generation and upload happen in the background.
    ```json
    {
        "scanId": "scan-abc-123",
        "overallRecommendation": "Hold",
        "algorithmUsed": "rf",
        "detailedDecisions": [ ... ]
    }
    ```

### 2. `POST /report`

Downloads a previously generated report from Google Cloud Storage.

* **Sample `curl`:**
    ```bash
    curl -X POST http://localhost:8080/report \
         -H "Content-Type: application/json" \
         -d '{
             "repositoryName": "my-cool-service",
             "scanId": "scan-abc-1BETTER"
           }' \
         --output report-download.pdf
    ```

* **Success Response (200 OK):**
    The service returns the raw PDF file (`Content-Type: application/pdf`).

### 3. `POST /vulnerability`

Stores final decisions in the database.

* **Sample `curl`:**
    ```bash
    curl -X POST http://localhost:8080/vulnerability \
         -H "Content-Type: application/json" \
         -d @- << EOF
    {
        "repositoryName": "my-java-service",
        "scanId": "scan-abc-123",
        "overallRecommendation": "Hold",
        "algorithmUsed": "rf",
        "detailedDecisions": [
            {
                "vulnerability": { "language": "JAVA", ... },
                "decision": "Hold",
                "userDecision": ""
            },
            {
                "vulnerability": { "language": "JAVA", ... },
                "decision": "Ignore",
                "userDecision": "Ignore"
            }
        ]
    }
    EOF
    ```
* **Success Response (201 Created):**
    ```json
    {
        "message": "Successfully added 2 vulnerabilities.",
        "record_count": 2
    }
    ```

### 4. `GET /health`

Checks the operational status of the service and its models.

* **Sample `curl`:**
    ```bash
    curl http://localhost:8080/health
    ```
* **Success Response (200 OK):**
    ```json
    {
        "status": "ok",
        "models_loaded": true,
        "is_training": false
    }
    ```

### 5. `GET /retrain`

Manually triggers the model retraining process (e.g., after new decisions have been saved).

* **Sample `curl`:**
    ```bash
    curl http://localhost:8080/retrain
    ```
* **Success Response (202 Accepted):**
    ```json
    {
        "message": "Model retraining process has been initiated."
    }
    ```
* **Conflict Response (409 Conflict):**
    ```json
    {
        "message": "Model retraining is already in progress."
    }