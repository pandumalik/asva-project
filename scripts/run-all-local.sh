#!/bin/bash

# Exit on error
set -e

# Get script and workspace directory paths
# Fallback to $0 if BASH_SOURCE is empty (e.g. running under POSIX sh/dash inside docker/WSL environment)
SCRIPT_PATH="${BASH_SOURCE[0]:-$0}"
SCRIPT_DIR="$(cd "$(dirname "$SCRIPT_PATH")" && pwd)"
WORKSPACE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

# Define log file path
SCRIPT_NAME=$(basename "$SCRIPT_PATH" .sh)
LOG_FILE="$SCRIPT_DIR/run-${SCRIPT_NAME}.log"

# Define the main logic inside a function
run_pipeline() {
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

    # Define paths
    SCAN_SCRIPT="$SCRIPT_DIR/local-runner.sh"

    # Optional parameter: target language (e.g. java)
    TARGET_LANG="$1"

    echo "========================================================================="
    echo "                ASVA FULL LOCAL PIPELINE RUNNER"
    echo "========================================================================="
    echo "Workspace  : $WORKSPACE_DIR"
    echo "========================================================================="
    echo ""

    # -------------------------------------------------------------------------
    # Step 1: Start Docker Services (SonarQube)
    # -------------------------------------------------------------------------
    echo ">>> [1/2] Starting Docker services (SonarQube)..."
    if command -v docker-compose &> /dev/null || docker compose version &> /dev/null; then
        # Determine command
        COMPOSE_CMD="docker compose"
        if ! docker compose version &> /dev/null; then
            COMPOSE_CMD="docker-compose"
        fi

        echo "Running '$COMPOSE_CMD up -d'..."
        (cd "$WORKSPACE_DIR" && $COMPOSE_CMD up -d)

        echo "Waiting for SonarQube to start up (this may take up to a minute)..."
        while true; do
            if curl -s -f http://localhost:9000 &>/dev/null; then
                echo "SonarQube is ready at http://localhost:9000"
                break
            fi
            echo -n "."
            sleep 5
        done
    else
        echo "Warning: Docker/Docker Compose is not installed or running. Skipping SonarQube container startup."
        echo "If you have a remote SonarQube instance, ensure SONAR_HOST_URL and SONAR_TOKEN are set."
    fi
    echo ""

    # -------------------------------------------------------------------------
    # Step 1.5: Start Prediction & Report Service
    # -------------------------------------------------------------------------
    echo ">>> [1.5/2] Checking Prediction & Report Service..."
    SERVICE_READY=false
    if curl -s -f http://localhost:8080/health &>/dev/null; then
        echo "Prediction Service is already running on http://localhost:8080"
        SERVICE_READY=true
    fi

    if [ "$SERVICE_READY" = false ]; then
        echo "Prediction Service is not running. Starting it in the background..."
        (cd "$WORKSPACE_DIR" && npm start) >/dev/null 2>&1 &
        
        echo -n "Waiting for Prediction Service to start up (up to 30 seconds)"
        for i in {1..6}; do
            sleep 5
            if curl -s -f http://localhost:8080/health &>/dev/null; then
                SERVICE_READY=true
                break
            fi
            echo -n "."
        done
        echo ""
        if [ "$SERVICE_READY" = true ]; then
            echo "Prediction Service is ready at http://localhost:8080"
        else
            echo "Warning: Prediction Service failed to start on port 8080. Scans will continue, but PDF reports won't be generated automatically." >&2
        fi
    fi
    echo ""

    # -------------------------------------------------------------------------
    # Step 2: Run Local Scans on Cloned Repositories
    # -------------------------------------------------------------------------
    echo ">>> [2/2] Running Security Scans..."
    if [ ! -f "$SCAN_SCRIPT" ]; then
        echo "Error: Scan script '$SCAN_SCRIPT' not found!" >&2
        exit 1
    fi

    SCAN_COUNT=0
    # Export default Sonar token if running on default docker-compose SonarQube
    export SONAR_HOST_URL="${SONAR_HOST_URL:-"http://localhost:9000"}"

    APPS_REPO_DIR="$WORKSPACE_DIR/data/apps-repo"

    if [ -d "$APPS_REPO_DIR" ]; then
        # Scan existing repositories under data/apps-repo/{java,go,node}
        for lang in java go node; do
            # Skip if a target language is specified and doesn't match
            if [ -n "$TARGET_LANG" ] && [ "$TARGET_LANG" != "$lang" ]; then
                continue
            fi

            LANG_DIR="$APPS_REPO_DIR/$lang"
            if [ -d "$LANG_DIR" ]; then
                for repo_dir in "$LANG_DIR"/*; do
                    if [ -d "$repo_dir" ]; then
                        service_name=$(basename "$repo_dir")
                        echo "----------------------------------------------------"
                        echo "Scanning repository: $service_name ($lang)"
                        echo "----------------------------------------------------"
                        
                        # Run the scan script with the relative repo path
                        bash "$SCAN_SCRIPT" "data/apps-repo/$lang/$service_name" "" "$service_name"
                        SCAN_COUNT=$((SCAN_COUNT + 1))
                    fi
                done
            fi
        done
    else
        echo "Warning: Target folder '$APPS_REPO_DIR' does not exist." >&2
    fi

    echo ""
    echo "========================================================================="
    echo "                   LOCAL PIPELINE SUMMARY"
    echo "========================================================================="
    echo "Total Repos Scanned: $SCAN_COUNT"
    echo "Reports location:    $WORKSPACE_DIR/data/report/<service-name>/"
    echo ""
    echo "Reminder: Make sure your local Prediction & Report Service is running:"
    echo "  npm start"
    echo ""
    echo "To send reports to your local prediction service, see the curl command"
    echo "printed at the end of each scan's output above."
    echo "========================================================================="
}

# Run pipeline logic and redirect output to both console and the log file
run_pipeline "$@" 2>&1 | tee "$LOG_FILE"
