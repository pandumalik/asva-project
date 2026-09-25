# Define parameters
param(
    [Parameter(Mandatory=$true)]
    [string]$RepoPath,
    [string]$ScanId = "scan-$(Get-Date -Format 'yyyyMMdd-HHmmss')",
    [string]$ServiceName = ""
)

# Get script and workspace directory paths
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$WorkspaceDir = (Get-Item $ScriptDir).Parent.FullName

$ScriptName = [System.IO.Path]::GetFileNameWithoutExtension($MyInvocation.MyCommand.Name)
$LogFile = Join-Path $ScriptDir "run-$ScriptName.log"

Start-Transcript -Path $LogFile -Force -Append

try {
    # Exit on error for directory creation, but let scans fail gracefully
    $ErrorActionPreference = "Stop"

# Load environment variables from .env if it exists
$EnvFile = Join-Path $WorkspaceDir ".env"
if (Test-Path $EnvFile) {
    Get-Content $EnvFile | ForEach-Object {
        $line = $_.Trim()
        # Skip empty lines, comments, or lines that do not have '='
        if ($line -and -not $line.StartsWith("#") -and $line -like "*=*") {
            $parts = $line.Split('=', 2)
            $name = $parts[0].Trim()
            $val = $parts[1].Trim()
            [System.Environment]::SetEnvironmentVariable($name, $val, [System.EnvironmentVariableTarget]::Process)
        }
    }
}

# Usage guidance
function Show-Usage {
    Write-Host "ASVA Local Security Scanner (PowerShell)"
    Write-Host "========================================="
    Write-Host "Usage: .\scripts\local-runner.ps1 -RepoPath <repo-path> [-ScanId <scan-id>] [-ServiceName <service-name>]"
    Write-Host ""
    Write-Host "Arguments:"
    Write-Host "  -RepoPath     Path to the repository folder (e.g. data\apps-repo\java\bfi-incentive-api)"
    Write-Host "  -ScanId       Optional: Unique scan ID (defaults to 'local-YYYYMMDD-HHMMSS')"
    Write-Host "  -ServiceName  Optional: Service name (defaults to repository folder name)"
    Write-Host ""
}

# Helper to run transform.js and write UTF-8 without BOM
function Invoke-Transform {
    param(
        [string]$LanguageVal,
        [string]$ScanTypeVal,
        [string]$InputPath,
        [string]$OutputPathVal
    )
    $env:LANGUAGE = $LanguageVal
    $env:SCAN_TYPE = $ScanTypeVal
    $env:PARAM_B_PATH = $InputPath
    
    $TransformScript = Join-Path $WorkspaceDir ".github/actions/vulnerability-report-transform/transform.js"
    $Result = & node $TransformScript
    
    if ($LASTEXITCODE -ne 0) {
        return $false
    }
    
    $Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($OutputPathVal, ($Result -join "`r`n"), $Utf8NoBom)
    return $true
}

# Resolve relative paths to absolute paths
if (-not [System.IO.Path]::IsPathRooted($RepoPath)) {
    $RepoPath = Join-Path $WorkspaceDir $RepoPath
}

# Validate repo path
if (-not (Test-Path $RepoPath)) {
    Write-Error "Error: Target repository directory '$RepoPath' does not exist."
    exit 1
}

# Convert to absolute path
$RepoPath = (Get-Item $RepoPath).FullName

# Define Service Name (defaults to folder name of repo path)
if ([string]::IsNullOrEmpty($ServiceName)) {
    $ServiceName = Split-Path $RepoPath -Leaf
}

# Normalize path separators for regex matching
$RepoPathNorm = $RepoPath.Replace('\', '/')

# Detect language
$Language = "java"
if ($RepoPathNorm -like "*/go/*" -or (Test-Path (Join-Path $RepoPath "apps/go.mod")) -or (Test-Path (Join-Path $RepoPath "go.mod"))) {
    $Language = "go"
} elseif ($RepoPathNorm -like "*/java/*" -or (Test-Path (Join-Path $RepoPath "apps/pom.xml")) -or (Test-Path (Join-Path $RepoPath "pom.xml")) -or (Test-Path (Join-Path $RepoPath "apps/build.gradle")) -or (Test-Path (Join-Path $RepoPath "build.gradle"))) {
    $Language = "java"
} elseif ($RepoPathNorm -like "*/node/*" -or (Test-Path (Join-Path $RepoPath "apps/package.json")) -or (Test-Path (Join-Path $RepoPath "package.json"))) {
    $Language = "js"
}

# Define path configurations
$AppsDir = Join-Path $RepoPath "apps"
if (-not (Test-Path $AppsDir)) {
    $AppsDir = $RepoPath
}

$HelmRepoPath = Join-Path $WorkspaceDir "data/helm-repo/$ServiceName"
if (Test-Path $HelmRepoPath) {
    $HelmDir = $HelmRepoPath
} elseif (Test-Path (Join-Path $RepoPath "helm")) {
    $HelmDir = Join-Path $RepoPath "helm"
} else {
    $HelmDir = ""
}

$OutputPath = Join-Path $WorkspaceDir "data/report/$ServiceName/$ScanId"

# Ensure output directory exists
New-Item -ItemType Directory -Force -Path $OutputPath | Out-Null

# Allow scans to fail without crashing script
$ErrorActionPreference = "Continue"

Write-Host "========================================================================="
Write-Host "                  ASVA LOCAL SECURITY RUNNER"
Write-Host "========================================================================="
Write-Host "Target Repo  : $RepoPath"
Write-Host "Apps Dir     : $AppsDir"
Write-Host "Helm Dir     : $(if ($HelmDir) { $HelmDir } else { '(None - Trivy/Checkov will be skipped)' })"
Write-Host "Service Name : $ServiceName"
Write-Host "Language     : $Language"
Write-Host "Scan/Run ID  : $ScanId"
Write-Host "Report Dir   : $OutputPath"
Write-Host "========================================================================="
Write-Host ""

# -------------------------------------------------------------------------
# Step 1: SonarQube Scan
# -------------------------------------------------------------------------
Write-Host ">>> [1/4] Running SonarQube Scan..."
$SonarHostUrl = [System.Environment]::GetEnvironmentVariable("SONAR_HOST_URL")
$SonarToken = [System.Environment]::GetEnvironmentVariable("SONAR_TOKEN")

if ([string]::IsNullOrEmpty($SonarHostUrl) -or [string]::IsNullOrEmpty($SonarToken)) {
    Write-Host "    Skipping SonarQube scan: SONAR_HOST_URL and/or SONAR_TOKEN not set."
} else {
    $ScanSuccess = $false
    # Run generic sonar-scanner (avoiding compilation/build step)
    $SonarArgs = @(
        "-Dsonar.projectKey=$ServiceName",
        "-Dsonar.projectName=$ServiceName"
    )
    if ($Language -eq "java") {
        $SonarArgs += "-Dsonar.java.binaries=."
    }

    if (Get-Command "sonar-scanner" -ErrorAction SilentlyContinue) {
        Write-Host "    Running sonar-scanner CLI..."
        sonar-scanner.bat `
            $SonarArgs `
            "-Dsonar.sources=$AppsDir" `
            "-Dsonar.host.url=$SonarHostUrl" `
            "-Dsonar.login=$SonarToken"
        if ($LASTEXITCODE -eq 0) {
            $ScanSuccess = $true
        } else {
            Write-Error "    Sonar-scanner scan failed."
            exit 1
        }
    } elseif (Get-Command "docker" -ErrorAction SilentlyContinue) {
        Write-Host "    Sonar-scanner not found on host. Running inside SonarScanner Docker container..."
        $DockerSonarUrl = $SonarHostUrl -replace "localhost", "host.docker.internal" -replace "127.0.0.1", "host.docker.internal"
        
        docker run --rm `
            -v "$($AppsDir):/usr/src" `
            --add-host=host.docker.internal:host-gateway `
            sonarsource/sonar-scanner-cli `
            $SonarArgs `
            "-Dsonar.sources=." `
            "-Dsonar.host.url=$DockerSonarUrl" `
            "-Dsonar.login=$SonarToken"
        if ($LASTEXITCODE -eq 0) {
            $ScanSuccess = $true
        } else {
            Write-Error "    Docker SonarScanner CLI failed."
            exit 1
        }
    } else {
        Write-Error "    Error: Neither 'sonar-scanner' CLI nor 'docker' is available to run SonarQube scan."
        exit 1
    }

    # Download report
    $SonarReportFile = Join-Path $OutputPath "sonar-vulnerability-report.json"
    $SonarApiUrl = "$SonarHostUrl/api/hotspots/search?projectKey=$ServiceName&ps=500"
    Write-Host "    Downloading SonarQube Issues/Hotspots report..."
    
    # Construct base64 Basic Auth token
    $Pair = "$($SonarToken):"
    $Bytes = [System.Text.Encoding]::ASCII.GetBytes($Pair)
    $Base64 = [Convert]::ToBase64String($Bytes)
    $Headers = @{ Authorization = "Basic $Base64" }

    try {
        Invoke-RestMethod -Uri $SonarApiUrl -Headers $Headers -OutFile $SonarReportFile -UserAgent "Mozilla/5.0"
        
        if (Test-Path $SonarReportFile) {
            # Check if SonarQube report contains API errors
            $SonarReportContent = Get-Content -Raw -Path $SonarReportFile
            if ($SonarReportContent -like "*`"errors`"*") {
                Write-Error "    Error: SonarQube API returned error response: $SonarReportContent"
                exit 1
            }

            if (-not (Invoke-Transform -LanguageVal $Language.ToUpper() -ScanTypeVal "SAST" -InputPath $SonarReportFile -OutputPathVal (Join-Path $OutputPath "mapped-sonar-report.json"))) {
                Write-Error "    Failed mapping SonarQube report."
                exit 1
            }
        }
    } catch {
        Write-Error "    Failed to download/map SonarQube report: $_"
        exit 1
    }
}
Write-Host ""

# -------------------------------------------------------------------------
# Step 2: Snyk Scans (Code & Container)
# -------------------------------------------------------------------------
Write-Host ">>> [2/4] Running Snyk Scans..."
$SnykToken = [System.Environment]::GetEnvironmentVariable("SNYK_TOKEN")
if ($SnykToken) {
    $env:SNYK_TOKEN = $SnykToken
}

if (Get-Command "snyk" -ErrorAction SilentlyContinue) {
    Write-Host "    Running Snyk Code test..."
    $SnykCodeReport = Join-Path $OutputPath "snyk-code-results.json"
    
    & snyk code test $AppsDir --json-file-output="$SnykCodeReport"
    $SnykCodeExitCode = $LASTEXITCODE
    if ($SnykCodeExitCode -ne 0 -and $SnykCodeExitCode -ne 1) {
        Write-Error "    Error: Snyk Code test failed with exit code $SnykCodeExitCode."
        exit 1
    }
    
    if (Test-Path $SnykCodeReport) {
        Write-Host "    Mapping Snyk Code report to standard schema..."
        if (-not (Invoke-Transform -LanguageVal $Language.ToUpper() -ScanTypeVal "SAST" -InputPath $SnykCodeReport -OutputPathVal (Join-Path $OutputPath "mapped-snyk-code-report.json"))) {
            Write-Error "    Failed mapping Snyk Code report."
            exit 1
        }
    }

    # Docker Container test (skipped to ensure build-free pipeline)
    Write-Host "    Skipping Snyk Container scan to ensure build-free pipeline."
} else {
    Write-Host "    Skipping Snyk scan: 'snyk' CLI is not installed."
}
Write-Host ""

# Step 3: Trivy Scan (Helm Chart)
# -------------------------------------------------------------------------
Write-Host ">>> [3/4] Running Trivy Scan..."
if (-not $HelmDir) {
    Write-Host "    Skipping Helm/Trivy scan: No 'helm' subdirectory found in repository."
} elseif (Get-Command "helm" -ErrorAction SilentlyContinue) {
    Write-Host "    Updating Helm dependencies..."
    Push-Location $HelmDir
    & helm dependency update . | Out-Null
    $HelmDepExitCode = $LASTEXITCODE
    Pop-Location
    if ($HelmDepExitCode -ne 0) {
        Write-Error "    Failed to update Helm dependencies."
        exit 1
    }

    # Prepare values
    $HelmVals = @()
    if (Test-Path (Join-Path $HelmDir "values.yaml")) {
        $HelmVals += "--values"
        $HelmVals += (Join-Path $HelmDir "values.yaml")
    }
    if (Test-Path (Join-Path $HelmDir "values-dev.yaml")) {
        $HelmVals += "--values"
        $HelmVals += (Join-Path $HelmDir "values-dev.yaml")
    } else {
        # Dynamically find developer/sit/test overrides if values-dev.yaml doesn't exist
        $DevValuesFile = Get-ChildItem -Path $HelmDir -Filter "values-*.yaml" -ErrorAction SilentlyContinue | 
            Where-Object { $_.Name -like "*-dev.yaml" -or $_.Name -like "*-sit.yaml" -or $_.Name -like "*-test.yaml" } | 
            Select-Object -First 1
        if ($DevValuesFile) {
            $HelmVals += "--values"
            $HelmVals += $DevValuesFile.FullName
        }
    }

    Write-Host "    Rendering Helm chart templates..."
    $RenderedManifest = Join-Path $OutputPath "rendered-k8s-manifest.yaml"
    & helm template $ServiceName $HelmDir @HelmVals `
        --set postgresql-crossplane.project="bfiproject" `
        --set postgresql-crossplane.environment="dev" `
        --set redis-crossplane.environment="dev" `
        --set microservices-http.enabled=true > $RenderedManifest 2>$null
    if ($LASTEXITCODE -ne 0) {
        Write-Error "    Failed to render Helm templates."
        exit 1
    }

    if (Test-Path $RenderedManifest) {
        $TrivyReport = Join-Path $OutputPath "trivy-report.json"
        if (Get-Command "trivy" -ErrorAction SilentlyContinue) {
            Write-Host "    Running Trivy config scan locally on host..."
            & trivy config --format json --output $TrivyReport $RenderedManifest | Out-Null
            $TrivyExit = $LASTEXITCODE
        } elseif (Get-Command "docker" -ErrorAction SilentlyContinue) {
            Write-Host "    Trivy not found on host. Running inside Trivy Docker container..."
            $DockOutputPath = $OutputPath.Replace('\', '/')
            docker run --rm `
                -v "$($DockOutputPath):/apps" `
                aquasec/trivy:latest `
                config --format json --output /apps/trivy-report.json /apps/rendered-k8s-manifest.yaml | Out-Null
            $TrivyExit = $LASTEXITCODE
        } else {
            Write-Error "    Error: Neither 'trivy' CLI nor 'docker' is available to run Trivy scan."
            exit 1
        }

        if ($TrivyExit -ne 0) {
            Write-Error "    Trivy config scan failed."
            exit 1
        }
        
        # Map Trivy report
        if (Test-Path $TrivyReport) {
            Write-Host "    Mapping Trivy report to standard schema..."
            if (-not (Invoke-Transform -LanguageVal $Language.ToUpper() -ScanTypeVal "IAC" -InputPath $TrivyReport -OutputPathVal (Join-Path $OutputPath "mapped-trivy-report.json"))) {
                Write-Error "    Failed mapping Trivy report."
                exit 1
            }
        }
    } else {
        Write-Error "    Error: Failed to render Helm template or result was empty."
        exit 1
    }
} else {
    Write-Host "    Skipping Helm/Trivy scan: 'helm' CLI is not installed."
}
Write-Host ""

# -------------------------------------------------------------------------
# Step 4: Checkov Scan
# -------------------------------------------------------------------------
Write-Host ">>> [4/4] Running Checkov Scan..."
if (-not $HelmDir) {
    Write-Host "    Skipping Checkov scan: No 'helm' subdirectory found in repository."
} else {
    $CheckovReport = Join-Path $OutputPath "results_json.json"
    if (Get-Command "checkov" -ErrorAction SilentlyContinue) {
        Write-Host "    Running Checkov Helm scan locally on host..."
        $CheckovCmd = if (Get-Command "checkov.cmd" -ErrorAction SilentlyContinue) { "checkov.cmd" } else { "checkov" }
        $CheckovOutput = & $CheckovCmd -d $HelmDir --framework helm --output json 2>$null
    } elseif (Get-Command "docker" -ErrorAction SilentlyContinue) {
        Write-Host "    Checkov not found on host. Running inside Checkov Docker container..."
        $DockHelmDir = $HelmDir.Replace('\', '/')
        $CheckovOutput = docker run --rm `
            -v "$($DockHelmDir):/apps/helm" `
            bridgecrew/checkov:latest `
            -d /apps/helm --framework helm --output json 2>$null
    } else {
        Write-Error "    Error: Neither 'checkov' CLI nor 'docker' is available to run Checkov scan."
        exit 1
    }

    # Save Checkov output as UTF-8 without BOM
    $Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllText($CheckovReport, ($CheckovOutput -join "`r`n"), $Utf8NoBom)

    # Map Checkov report
    if (Test-Path $CheckovReport) {
        $CheckovContent = Get-Content -Raw -Path $CheckovReport
        try {
            $CheckovJson = ConvertFrom-Json $CheckovContent -ErrorAction Stop
            Write-Host "    Mapping Checkov report to standard schema..."
            if (-not (Invoke-Transform -LanguageVal $Language.ToUpper() -ScanTypeVal "IAC" -InputPath $CheckovReport -OutputPathVal (Join-Path $OutputPath "mapped-checkov-report.json"))) {
                Write-Error "    Failed mapping Checkov report."
                exit 1
            }
        } catch {
            Write-Error "    Error: Checkov failed to execute or output invalid JSON."
            exit 1
        }
    } else {
        Write-Error "    Error: Checkov output report not found."
        exit 1
    }
}
Write-Host ""

# -------------------------------------------------------------------------
# Final Step: Combine Reports & Prepare Payload
# -------------------------------------------------------------------------
Write-Host ">>> Finalizing scan reports..."
$MappedFiles = Get-ChildItem -Path $OutputPath -Filter "mapped-*.json"
$MappedCount = $MappedFiles.Count

$CombinedReport = Join-Path $OutputPath "combined_vulnerabilities.json"

if ($MappedCount -eq 0) {
    Write-Warning "No mapped reports were generated from scans."
    Write-Host "Creating empty combined vulnerabilities report."
    "[]" | Out-File -FilePath $CombinedReport -Encoding utf8 -Force
} else {
    Write-Host "Combining $MappedCount mapped vulnerability reports..."
    # Combine using Node.js for cross-platform robustness
    $NodeCombineScript = @"
const fs = require('fs');
const path = require('path');
const outPath = '$($OutputPath.Replace('\', '/'))';
const files = fs.readdirSync(outPath).filter(f => f.startsWith('mapped-') && f.endsWith('.json'));
let combined = [];
files.forEach(f => {
    try {
        const content = JSON.parse(fs.readFileSync(path.join(outPath, f), 'utf8'));
        combined = combined.concat(content);
    } catch (e) {
        console.error('Error combining report ' + f + ':', e.message);
        process.exit(1);
    }
});
fs.writeFileSync(path.join(outPath, 'combined_vulnerabilities.json'), JSON.stringify(combined, null, 2));
"@
    node -e $NodeCombineScript
    if ($LASTEXITCODE -ne 0) {
        Write-Error "Failed to combine reports."
        exit 1
    }
}

# Build prediction payload.json using Node.js
$NodePayloadScript = @"
const fs = require('fs');
const path = require('path');
const outPath = '$($OutputPath.Replace('\', '/'))';
const scanId = '$ScanId';
const repoName = '$ServiceName';
try {
    const vulns = JSON.parse(fs.readFileSync(path.join(outPath, 'combined_vulnerabilities.json'), 'utf8'));
    const payload = {
        scanId: scanId,
        algorithm: 'rf',
        repositoryName: repoName,
        vulnerabilities: vulns
    };
    fs.writeFileSync(path.join(outPath, 'payload.json'), JSON.stringify(payload, null, 2));
    console.log('Successfully generated prediction payload.json.');
} catch (e) {
    console.error('Failed to generate payload.json:', e.message);
    process.exit(1);
}
"@
node -e $NodePayloadScript
if ($LASTEXITCODE -ne 0) {
    Write-Error "Failed to generate prediction payload.json."
    exit 1
}

Write-Host ""
Write-Host "========================================================================="
Write-Host "                          SCAN COMPLETED"
Write-Host "========================================================================="
Write-Host "Reports directory      : $OutputPath"
Write-Host "Combined vulnerability : $CombinedReport"
Write-Host "Prediction payload     : $(Join-Path $OutputPath 'payload.json')"
Write-Host ""
Write-Host "Sending payload to local vulnerability prediction service..."
try {
    $PredictResponse = Invoke-RestMethod -Method Post -Uri "http://localhost:8080/predict" -InFile (Join-Path $OutputPath 'payload.json') -ContentType 'application/json' -ErrorAction Stop
    Write-Host "Vulnerability prediction decision: $($PredictResponse.overallRecommendation)"
    Write-Host "PDF report generated successfully."

    # Check for Tier 2 SLM Remediations
    if ($PredictResponse.slmRemediationSummary -and $PredictResponse.slmRemediationSummary.totalHoldCount -gt 0) {
        Write-Host ""
        Write-Host "-------------------------------------------------------------------------"
        Write-Host "             TIER 2 SLM REMEDIATION ENGINE (Debug Before You Guess)      "
        Write-Host "-------------------------------------------------------------------------"
        Write-Host "Model Evaluated        : $($PredictResponse.slmRemediationSummary.modelUsed)"
        Write-Host "Findings on Hold       : $($PredictResponse.slmRemediationSummary.totalHoldCount)"
        Write-Host "Verified Patches       : $($PredictResponse.slmRemediationSummary.verifiedPatchesCount)"
        Write-Host "Patch Correctness Rate : $($PredictResponse.slmRemediationSummary.patchCorrectnessRate)%"
        Write-Host "Average Latency (T_rec): $($PredictResponse.slmRemediationSummary.avgLatencyMs) ms"
        Write-Host ""

        $RemediationDir = Join-Path $OutputPath "remediations"
        if (-not (Test-Path $RemediationDir)) {
            New-Item -ItemType Directory -Path $RemediationDir -Force | Out-Null
        }

        $patchIndex = 1
        foreach ($item in $PredictResponse.detailedDecisions) {
            if ($item.remediation -and $item.remediation.patchDiff) {
                $statusTag = if ($item.remediation.status -eq 'VERIFIED') { "[VERIFIED PATCH]" } else { "[ESCALATED TO HUMAN]" }
                Write-Host "$statusTag $($item.vulnerability.vulnerabilityName) ($($item.vulnerability.severity))"
                if ($item.vulnerability.filePath) {
                    Write-Host "   File: $($item.vulnerability.filePath)"
                }
                $patchFile = Join-Path $RemediationDir "patch-$patchIndex.diff"
                $item.remediation.patchDiff | Out-File -FilePath $patchFile -Encoding utf8 -Force
                Write-Host "   Saved Diff: $patchFile"
                $patchIndex++
            }
        }
    }
} catch {
    Write-Warning "Could not connect to prediction service at http://localhost:8080/predict. Please ensure it is running (npm start)."
}
Write-Host "========================================================================="
}
finally {
    Stop-Transcript
}
