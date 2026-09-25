#!/bin/bash

# Exit on error, and ensure pipeline failures are propagated
set -e
set -o pipefail

# Get script and workspace directory paths
# Fallback to $0 if BASH_SOURCE is empty (e.g. running under POSIX sh/dash inside docker/WSL environment)
SCRIPT_PATH="${BASH_SOURCE[0]:-$0}"
SCRIPT_DIR="$(cd "$(dirname "$SCRIPT_PATH")" && pwd)"
WORKSPACE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

# Define log file path
SCRIPT_NAME=$(basename "$SCRIPT_PATH" .sh)
LOG_FILE="$SCRIPT_DIR/run-${SCRIPT_NAME}.log"

# Define the main logic inside a function
run_scan() {
    # Load environment variables from .env if it exists
    if [ -f "$WORKSPACE_DIR/.env" ]; then
        while IFS= read -r line || [ -n "$line" ]; do
            # Trim leading/trailing spaces and carriage returns
            cleaned_line=$(echo "$line" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' -e 's/\r//g')
            # Skip empty lines and comments
            if [[ ! "$cleaned_line" =~ ^# ]] && [ -n "$cleaned_line" ]; then
                export "$cleaned_line"
            fi
        done < "$WORKSPACE_DIR/.env"
    fi

    # Usage guidance
    usage() {
        echo "ASVA Local Security Scanner"
        echo "============================="
        echo "Usage: $0 <repo-path> [scan-id] [service-name]"
        echo ""
        echo "Arguments:"
        echo "  <repo-path>     Path to the repository folder (e.g. data/apps-repo/java/bfi-incentive-api)"
        echo "  [scan-id]       Optional: Unique scan ID (defaults to 'local-YYYYMMDD-HHMMSS')"
        echo "  [service-name]  Optional: Service name (defaults to repository folder name)"
        echo ""
        echo "Environment Variables (highly recommended for SonarQube/Snyk):"
        echo "  SONAR_HOST_URL  SonarQube server URL (e.g. http://localhost:9000)"
        echo "  SONAR_TOKEN     SonarQube authentication token"
        echo "  SNYK_TOKEN      Snyk authentication token (if not already authenticated via 'snyk auth')"
        echo ""
    }

    # Check input arguments
    if [ -z "$1" ]; then
        usage
        exit 1
    fi

REPO_PATH="$1"
# Resolve relative paths to absolute paths
if [[ ! "$REPO_PATH" =~ ^/ ]] && [[ ! "$REPO_PATH" =~ ^[A-Za-z]: ]]; then
    REPO_PATH="$WORKSPACE_DIR/$REPO_PATH"
fi

# Validate repo path
if [ ! -d "$REPO_PATH" ]; then
    echo "Error: Target repository directory '$REPO_PATH' does not exist." >&2
    exit 1
fi

# Define Scan ID (runner ID)
SCAN_ID="${2:-"scan-$(date +%Y%m%d-%H%M%S)"}"

# Define Service Name (defaults to folder name of repo path)
if [ -n "$3" ]; then
    SERVICE_NAME="$3"
else
    SERVICE_NAME=$(basename "$REPO_PATH")
fi

# Normalize path separators for regex matching (handling Windows backslashes)
REPO_PATH_NORM=$(echo "$REPO_PATH" | tr '\\' '/')

# Detect language
LANGUAGE="java"
if [[ "$REPO_PATH_NORM" =~ /go/ ]] || [ -f "$REPO_PATH/apps/go.mod" ] || [ -f "$REPO_PATH/go.mod" ]; then
    LANGUAGE="go"
elif [[ "$REPO_PATH_NORM" =~ /java/ ]] || [ -f "$REPO_PATH/apps/pom.xml" ] || [ -f "$REPO_PATH/pom.xml" ] || [ -f "$REPO_PATH/apps/build.gradle" ] || [ -f "$REPO_PATH/build.gradle" ]; then
    LANGUAGE="java"
elif [[ "$REPO_PATH_NORM" =~ /node/ ]] || [ -f "$REPO_PATH/apps/package.json" ] || [ -f "$REPO_PATH/package.json" ]; then
    LANGUAGE="js"
fi

# Define path configurations
if [ -d "$REPO_PATH/apps" ]; then
    APPS_DIR="$REPO_PATH/apps"
else
    APPS_DIR="$REPO_PATH"
fi

# Locate Helm directory: check data/helm-repo/$SERVICE_NAME first, then fallback to $REPO_PATH/helm
if [ -d "$WORKSPACE_DIR/data/helm-repo/$SERVICE_NAME" ]; then
    HELM_DIR="$WORKSPACE_DIR/data/helm-repo/$SERVICE_NAME"
elif [ -d "$REPO_PATH/helm" ]; then
    HELM_DIR="$REPO_PATH/helm"
else
    HELM_DIR=""
fi

OUTPUT_PATH="$WORKSPACE_DIR/data/report/$SERVICE_NAME/$SCAN_ID"

# Ensure output directory exists
mkdir -p "$OUTPUT_PATH"

echo "========================================================================="
echo "                  ASVA LOCAL SECURITY RUNNER"
echo "========================================================================="
echo "Target Repo  : $REPO_PATH"
echo "Apps Dir     : $APPS_DIR"
echo "Helm Dir     : ${HELM_DIR:-"(None - Trivy/Checkov will be skipped)"}"
echo "Service Name : $SERVICE_NAME"
echo "Language     : $LANGUAGE"
echo "Scan/Run ID  : $SCAN_ID"
echo "Report Dir   : $OUTPUT_PATH"
echo "========================================================================="
echo ""

# -------------------------------------------------------------------------
# Step 1: SonarQube Scan
# -------------------------------------------------------------------------
echo ">>> [1/4] Running SonarQube Scan..."
if [ -z "$SONAR_HOST_URL" ] || [ -z "$SONAR_TOKEN" ]; then
    echo "    Skipping SonarQube scan: SONAR_HOST_URL and/or SONAR_TOKEN not set."
else
    # Run sonar scan
    SCAN_SUCCESS=false
    # Run generic sonar-scanner (avoiding compilation/build step)
    SONAR_ARGS=("-Dsonar.projectKey=$SERVICE_NAME" "-Dsonar.projectName=$SERVICE_NAME")
    if [ "$LANGUAGE" == "java" ]; then
        SONAR_ARGS+=("-Dsonar.java.binaries=.")
    fi

    if command -v sonar-scanner &> /dev/null; then
        echo "    Running sonar-scanner CLI locally on host..."
        sonar-scanner \
            "${SONAR_ARGS[@]}" \
            -Dsonar.sources="$APPS_DIR" \
            -Dsonar.host.url="$SONAR_HOST_URL" \
            -Dsonar.login="$SONAR_TOKEN" && SCAN_SUCCESS=true || { echo "    Sonar-scanner scan failed." >&2; exit 1; }
    elif command -v docker &> /dev/null; then
        echo "    Sonar-scanner not found on host. Running inside SonarScanner Docker container..."
        DOCKER_SONAR_URL=$(echo "$SONAR_HOST_URL" | sed 's/localhost/host.docker.internal/g' | sed 's/127.0.0.1/host.docker.internal/g')
        
        docker run --rm \
            -v "$APPS_DIR:/usr/src" \
            --add-host=host.docker.internal:host-gateway \
            sonarsource/sonar-scanner-cli \
            "${SONAR_ARGS[@]}" \
            -Dsonar.sources="." \
            -Dsonar.host.url="$DOCKER_SONAR_URL" \
            -Dsonar.login="$SONAR_TOKEN" && SCAN_SUCCESS=true || { echo "    Docker SonarScanner CLI failed." >&2; exit 1; }
    else
        echo "    Error: Neither 'sonar-scanner' CLI nor 'docker' is available to run SonarQube scan." >&2
        exit 1
    fi

    # If scan was attempted, download and map report
    echo "    Downloading SonarQube Issues/Hotspots report..."
    if curl -s -f -u "${SONAR_TOKEN}:" \
        "${SONAR_HOST_URL}/api/hotspots/search?projectKey=${SERVICE_NAME}&ps=500" \
        -o "$OUTPUT_PATH/sonar-vulnerability-report.json"; then
        
        if [ -f "$OUTPUT_PATH/sonar-vulnerability-report.json" ]; then
            # Check if SonarQube report contains API errors
            if grep -q '"errors"' "$OUTPUT_PATH/sonar-vulnerability-report.json" 2>/dev/null; then
                echo "    Error: SonarQube API returned error response:" >&2
                cat "$OUTPUT_PATH/sonar-vulnerability-report.json" >&2
                exit 1
            fi
            
            echo "    Mapping SonarQube report to standard schema..."
            LANG_UPPER=$(echo "$LANGUAGE" | tr '[:lower:]' '[:upper:]')
            LANGUAGE="$LANG_UPPER" SCAN_TYPE="SAST" PARAM_B_PATH="$OUTPUT_PATH/sonar-vulnerability-report.json" \
                node "$WORKSPACE_DIR/.github/actions/vulnerability-report-transform/transform.js" \
                > "$OUTPUT_PATH/mapped-sonar-report.json" || { echo "    Failed mapping SonarQube report." >&2; exit 1; }
        fi
    else
        echo "    Error: Failed to connect to SonarQube API to download report." >&2
        exit 1
    fi
fi
echo ""

# -------------------------------------------------------------------------
# Step 2: Snyk Scans (Code & Container)
# -------------------------------------------------------------------------
echo ">>> [2/4] Running Snyk Scans..."
if command -v snyk &> /dev/null; then
    # Export snyk token if provided
    if [ -n "$SNYK_TOKEN" ]; then
        export SNYK_TOKEN="$SNYK_TOKEN"
    fi

    echo "    Running Snyk Code test..."
    SNYK_CODE_RC=0
    snyk code test "$APPS_DIR" \
        --json-file-output="$OUTPUT_PATH/snyk-code-results.json" || SNYK_CODE_RC=$?
    
    if [ $SNYK_CODE_RC -ne 0 ] && [ $SNYK_CODE_RC -ne 1 ]; then
        echo "    Error: Snyk Code test failed with exit code $SNYK_CODE_RC." >&2
        exit 1
    fi
 
    # Map Snyk Code report
    if [ -f "$OUTPUT_PATH/snyk-code-results.json" ]; then
        echo "    Mapping Snyk Code report to standard schema..."
        LANG_UPPER=$(echo "$LANGUAGE" | tr '[:lower:]' '[:upper:]')
        LANGUAGE="$LANG_UPPER" SCAN_TYPE="SAST" PARAM_B_PATH="$OUTPUT_PATH/snyk-code-results.json" \
            node "$WORKSPACE_DIR/.github/actions/vulnerability-report-transform/transform.js" \
            > "$OUTPUT_PATH/mapped-snyk-code-report.json" || { echo "    Failed mapping Snyk Code report." >&2; exit 1; }
    fi
 
    # Docker Container test (skipped to ensure build-free pipeline)
    echo "    Skipping Snyk Container scan to ensure build-free pipeline."
else
    echo "    Skipping Snyk scan: 'snyk' CLI is not installed."
fi
echo ""

# -------------------------------------------------------------------------
# Step 3: Trivy Scan (Helm Chart)
# -------------------------------------------------------------------------
echo ">>> [3/4] Running Trivy Scan..."
if [ -z "$HELM_DIR" ]; then
    echo "    Skipping Helm/Trivy scan: No 'helm' subdirectory found in repository."
elif command -v helm &> /dev/null; then
    echo "    Updating Helm dependencies..."
    (cd "$HELM_DIR" && helm dependency update .) || { echo "    Failed to update Helm dependencies." >&2; exit 1; }

    # Prepare values
    HELM_VALS=""
    if [ -f "$HELM_DIR/values.yaml" ]; then
        HELM_VALS="$HELM_VALS --values $HELM_DIR/values.yaml"
    fi
    if [ -f "$HELM_DIR/values-dev.yaml" ]; then
        HELM_VALS="$HELM_VALS --values $HELM_DIR/values-dev.yaml"
    else
        # Find any dev/sit/test overrides dynamically
        DEV_VALS_FILE=$(find "$HELM_DIR" -maxdepth 1 -name "values-*-dev.yaml" -o -name "values-sit.yaml" -o -name "values-*-sit.yaml" -o -name "values-*-test.yaml" 2>/dev/null | head -n 1)
        if [ -n "$DEV_VALS_FILE" ]; then
            HELM_VALS="$HELM_VALS --values $DEV_VALS_FILE"
        fi
    fi

    echo "    Rendering Helm chart templates..."
    helm template "$SERVICE_NAME" "$HELM_DIR" $HELM_VALS \
        --set postgresql-crossplane.project="bfiproject" \
        --set postgresql-crossplane.environment="dev" \
        --set redis-crossplane.environment="dev" \
        --set microservices-http.enabled=true \
        > "$OUTPUT_PATH/rendered-k8s-manifest.yaml" 2>/dev/null || { echo "    Failed to render Helm templates." >&2; exit 1; }

    if [ -s "$OUTPUT_PATH/rendered-k8s-manifest.yaml" ]; then
        if command -v trivy &> /dev/null; then
            echo "    Running Trivy config scan locally on host..."
            trivy config \
                --format json \
                --output "$OUTPUT_PATH/trivy-report.json" \
                "$OUTPUT_PATH/rendered-k8s-manifest.yaml" || { echo "    Trivy config scan failed." >&2; exit 1; }
        elif command -v docker &> /dev/null; then
            echo "    Trivy not found on host. Running inside Trivy Docker container..."
            # Convert OUTPUT_PATH to absolute path for Docker volume mount
            ABS_OUTPUT_PATH=$(cd "$OUTPUT_PATH" && pwd)
            docker run --rm \
                -v "$ABS_OUTPUT_PATH:/apps" \
                aquasec/trivy:latest \
                config --format json --output /apps/trivy-report.json /apps/rendered-k8s-manifest.yaml || { echo "    Docker Trivy config scan failed." >&2; exit 1; }
        else
            echo "    Error: Neither 'trivy' CLI nor 'docker' is available to run Trivy scan." >&2
            exit 1
        fi
        
        # Map Trivy report
        if [ -f "$OUTPUT_PATH/trivy-report.json" ]; then
            echo "    Mapping Trivy report to standard schema..."
            LANG_UPPER=$(echo "$LANGUAGE" | tr '[:lower:]' '[:upper:]')
            LANGUAGE="$LANG_UPPER" SCAN_TYPE="IAC" PARAM_B_PATH="$OUTPUT_PATH/trivy-report.json" \
                node "$WORKSPACE_DIR/.github/actions/vulnerability-report-transform/transform.js" \
                > "$OUTPUT_PATH/mapped-trivy-report.json" || { echo "    Failed mapping Trivy report." >&2; exit 1; }
        fi
    else
        echo "    Error: Failed to render Helm template or result was empty." >&2
        exit 1
    fi
else
    echo "    Skipping Helm/Trivy scan: 'helm' CLI is not installed."
fi
echo ""

# -------------------------------------------------------------------------
# Step 4: Checkov Scan
# -------------------------------------------------------------------------
echo ">>> [4/4] Running Checkov Scan..."
if [ -z "$HELM_DIR" ]; then
    echo "    Skipping Checkov scan: No 'helm' subdirectory found in repository."
else
    if command -v checkov &> /dev/null; then
        echo "    Running Checkov Helm scan locally on host..."
        checkov -d "$HELM_DIR" --framework helm --output json > "$OUTPUT_PATH/results_json.json" 2>/dev/null || true
    elif command -v docker &> /dev/null; then
        echo "    Checkov not found on host. Running inside Checkov Docker container..."
        ABS_HELM_DIR=$(cd "$HELM_DIR" && pwd)
        docker run --rm \
            -v "$ABS_HELM_DIR:/apps/helm" \
            bridgecrew/checkov:latest \
            -d /apps/helm --framework helm --output json > "$OUTPUT_PATH/results_json.json" 2>/dev/null || true
    else
        echo "    Error: Neither 'checkov' CLI nor 'docker' is available to run Checkov scan." >&2
        exit 1
    fi

    # Map Checkov report
    if [ -f "$OUTPUT_PATH/results_json.json" ]; then
        if jq -e . "$OUTPUT_PATH/results_json.json" >/dev/null 2>&1; then
            echo "    Mapping Checkov report to standard schema..."
            LANG_UPPER=$(echo "$LANGUAGE" | tr '[:lower:]' '[:upper:]')
            LANGUAGE="$LANG_UPPER" SCAN_TYPE="IAC" PARAM_B_PATH="$OUTPUT_PATH/results_json.json" \
                node "$WORKSPACE_DIR/.github/actions/vulnerability-report-transform/transform.js" \
                > "$OUTPUT_PATH/mapped-checkov-report.json" || { echo "    Failed mapping Checkov report." >&2; exit 1; }
        else
            echo "    Error: Checkov failed to execute or output invalid JSON." >&2
            exit 1
        fi
    else
        echo "    Error: Checkov output report not found." >&2
        exit 1
    fi
fi
echo ""

# -------------------------------------------------------------------------
# Final Step: Combine Reports & Prepare Payload
# -------------------------------------------------------------------------
echo ">>> Finalizing scan reports..."
# Check for any mapped reports
mapped_files=("$OUTPUT_PATH"/mapped-*.json)
if [ -e "${mapped_files[0]}" ]; then
    MAPPED_COUNT=${#mapped_files[@]}
else
    MAPPED_COUNT=0
fi

    if [ "$MAPPED_COUNT" -eq 0 ]; then
        echo "Warning: No mapped reports were generated from scans."
        echo "Creating empty combined vulnerabilities report."
        echo "[]" > "$OUTPUT_PATH/combined_vulnerabilities.json"
    else
        echo "Combining $MAPPED_COUNT mapped vulnerability reports..."
        if command -v jq &> /dev/null; then
            cat "${mapped_files[@]}" | jq -s 'flatten' > "$OUTPUT_PATH/combined_vulnerabilities.json" || { echo "    Failed to combine reports with jq." >&2; exit 1; }
        else
            # Fallback to Node.js script for combining
            node -e "
            const fs = require('fs');
            const path = '$OUTPUT_PATH';
            const files = fs.readdirSync(path).filter(f => f.startsWith('mapped-') && f.endsWith('.json'));
            let combined = [];
            files.forEach(f => {
                try {
                    const content = JSON.parse(fs.readFileSync(path + '/' + f, 'utf8'));
                    combined = combined.concat(content);
                } catch (e) {
                    console.error('Error combining report ' + f + ':', e.message);
                    process.exit(1);
                }
            });
            fs.writeFileSync(path + '/combined_vulnerabilities.json', JSON.stringify(combined, null, 2));
            "
        fi
    fi
 
    # Build prediction payload.json
    node -e "
    const fs = require('fs');
    const path = '$OUTPUT_PATH';
    const scanId = '$SCAN_ID';
    const repoName = '$SERVICE_NAME';
    try {
        const vulns = JSON.parse(fs.readFileSync(path + '/combined_vulnerabilities.json', 'utf8'));
        const payload = {
            scanId: scanId,
            algorithm: 'rf',
            repositoryName: repoName,
            vulnerabilities: vulns
        };
        fs.writeFileSync(path + '/payload.json', JSON.stringify(payload, null, 2));
        console.log('Successfully generated prediction payload.json.');
    } catch (e) {
        console.error('Failed to generate payload.json:', e.message);
        process.exit(1);
    }
    "

echo ""
echo "========================================================================="
echo "                          SCAN COMPLETED"
echo "========================================================================="
echo "Reports directory      : $OUTPUT_PATH"
echo "Combined vulnerability : $OUTPUT_PATH/combined_vulnerabilities.json"
echo "Prediction payload     : $OUTPUT_PATH/payload.json"
echo ""
echo "Sending payload to local vulnerability prediction service..."
if curl -s -f -X POST -H "Content-Type: application/json" -d @"$OUTPUT_PATH/payload.json" http://localhost:8080/predict -o "$OUTPUT_PATH/predict-response.json"; then
    PREDICT_DECISION=$(node -e "const fs = require('fs'); try { console.log(JSON.parse(fs.readFileSync('$OUTPUT_PATH/predict-response.json', 'utf8')).overallRecommendation); } catch(e) { console.log('Unknown'); }" 2>/dev/null || echo "Unknown")
    echo "Vulnerability prediction decision: $PREDICT_DECISION"
    echo "PDF report generated successfully."

    # Parse and display Tier 2 SLM Remediations
    node -e "
    const fs = require('fs');
    try {
        const resp = JSON.parse(fs.readFileSync('$OUTPUT_PATH/predict-response.json', 'utf8'));
        const sum = resp.slmRemediationSummary;
        if (sum && sum.totalHoldCount > 0) {
            console.log('\n-------------------------------------------------------------------------');
            console.log('             TIER 2 SLM REMEDIATION ENGINE (Debug Before You Guess)      ');
            console.log('-------------------------------------------------------------------------');
            console.log('Model Evaluated        : ' + sum.modelUsed);
            console.log('Findings on Hold       : ' + sum.totalHoldCount);
            console.log('Verified Patches       : ' + sum.verifiedPatchesCount);
            console.log('Patch Correctness Rate : ' + sum.patchCorrectnessRate + '%');
            console.log('Average Latency (T_rec): ' + sum.avgLatencyMs + ' ms\n');

            const remDir = '$OUTPUT_PATH/remediations';
            if (!fs.existsSync(remDir)) fs.mkdirSync(remDir, { recursive: true });

            let idx = 1;
            resp.detailedDecisions.forEach(item => {
                if (item.remediation && item.remediation.patchDiff) {
                    const tag = item.remediation.status === 'VERIFIED' ? '[VERIFIED PATCH]' : '[ESCALATED TO HUMAN]';
                    console.log(tag + ' ' + item.vulnerability.vulnerabilityName + ' (' + item.vulnerability.severity + ')');
                    if (item.vulnerability.filePath) console.log('   File: ' + item.vulnerability.filePath);
                    const patchPath = remDir + '/patch-' + idx + '.diff';
                    fs.writeFileSync(patchPath, item.remediation.patchDiff, 'utf8');
                    console.log('   Saved Diff: ' + patchPath);
                    idx++;
                }
            });
        }
    } catch (e) {}
    " 2>/dev/null || true

    rm -f "$OUTPUT_PATH/predict-response.json"
else
    echo "Warning: Could not connect to prediction service at http://localhost:8080/predict. Please ensure it is running (npm start)." >&2
fi
echo "========================================================================="
}

# Run scan logic and redirect all output to console and the log file
run_scan "$@" 2>&1 | tee "$LOG_FILE"
