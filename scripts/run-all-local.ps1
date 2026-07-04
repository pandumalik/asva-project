# Define parameters
param(
    [string]$Language = ""
)

# Get script and workspace directory paths
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$WorkspaceDir = (Get-Item $ScriptDir).Parent.FullName

$ScriptName = [System.IO.Path]::GetFileNameWithoutExtension($MyInvocation.MyCommand.Name)
$LogFile = Join-Path $ScriptDir "run-$ScriptName.log"

Start-Transcript -Path $LogFile -Force -Append

try {
    # Exit on error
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

$ScanScript = Join-Path $ScriptDir "local-runner.ps1"

Write-Host "========================================================================="
Write-Host "                ASVA FULL LOCAL PIPELINE RUNNER (POWERSHELL)"
Write-Host "========================================================================="
Write-Host "Workspace  : $WorkspaceDir"
Write-Host "========================================================================="
Write-Host ""

# -------------------------------------------------------------------------
# Step 1: Start Docker Services (SonarQube)
# -------------------------------------------------------------------------
Write-Host ">>> [1/2] Starting Docker services (SonarQube)..."
$ComposeCmd = ""
if (Get-Command "docker-compose" -ErrorAction SilentlyContinue) {
    $ComposeCmd = "docker-compose"
}

# Check if "docker compose" subcommand works
if ([string]::IsNullOrEmpty($ComposeCmd) -and (Get-Command "docker" -ErrorAction SilentlyContinue)) {
    & docker compose version >$null 2>&1
    if ($LASTEXITCODE -eq 0) {
        $ComposeCmd = "docker compose"
    }
}

if (-not [string]::IsNullOrEmpty($ComposeCmd)) {
    Write-Host "Running '$ComposeCmd up -d'..."
    Push-Location $WorkspaceDir
    if ($ComposeCmd -eq "docker compose") {
        docker compose up -d
    } else {
        docker-compose up -d
    }
    Pop-Location

    Write-Host "Waiting for SonarQube to start up (this may take up to a minute)..."
    while ($true) {
        try {
            $Response = Invoke-WebRequest -Uri "http://localhost:9000" -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
            if ($Response.StatusCode -eq 200) {
                Write-Host "SonarQube is ready at http://localhost:9000"
                break
            }
        } catch {
            # Ignore and loop
        }
        Write-Host -NoNewline "."
        Start-Sleep -Seconds 5
    }
    Write-Host ""
} else {
    Write-Host "Warning: Docker/Docker Compose is not installed or running. Skipping SonarQube container startup."
    Write-Host "If you have a remote SonarQube instance, ensure SONAR_HOST_URL and SONAR_TOKEN are configured in .env."
}
Write-Host ""

# -------------------------------------------------------------------------
# Step 1.5: Start Prediction & Report Service
# -------------------------------------------------------------------------
Write-Host ">>> [1.5/2] Checking Prediction & Report Service..."
$ServiceReady = $false
try {
    $Response = Invoke-WebRequest -Uri "http://localhost:8080/health" -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
    if ($Response.StatusCode -eq 200) {
        Write-Host "Prediction Service is already running on http://localhost:8080"
        $ServiceReady = $true
    }
} catch {
    # Ignore and attempt to start
}

if (-not $ServiceReady) {
    Write-Host "Prediction Service is not running. Starting it in the background..."
    
    # Start npm start in the background
    $env:PORT = "8080"
    Start-Process -FilePath "npm.cmd" -ArgumentList "start" -WorkingDirectory $WorkspaceDir -NoNewWindow -ErrorAction SilentlyContinue
    
    # Wait for the service to become ready
    Write-Host -NoNewline "Waiting for Prediction Service to start up (up to 30 seconds)"
    for ($i = 0; $i -lt 6; $i++) {
        Start-Sleep -Seconds 5
        try {
            $Response = Invoke-WebRequest -Uri "http://localhost:8080/health" -UseBasicParsing -TimeoutSec 2 -ErrorAction Stop
            if ($Response.StatusCode -eq 200) {
                $ServiceReady = $true
                break
            }
        } catch {
            Write-Host -NoNewline "."
        }
    }
    Write-Host ""
    if ($ServiceReady) {
        Write-Host "Prediction Service is ready at http://localhost:8080"
    } else {
        Write-Warning "Prediction Service failed to start on port 8080. Scans will continue, but PDF reports won't be generated automatically."
    }
}
Write-Host ""

# -------------------------------------------------------------------------
# Step 2: Run Local Scans on Cloned Repositories
# -------------------------------------------------------------------------
Write-Host ">>> [2/2] Running Security Scans..."
if (-not (Test-Path $ScanScript)) {
    Write-Error "Error: Scan script '$ScanScript' not found!"
    exit 1
}

$ScanCount = 0
$AppsRepoDir = Join-Path $WorkspaceDir "data/apps-repo"

# Export default Sonar host URL if not set
if ([string]::IsNullOrEmpty([System.Environment]::GetEnvironmentVariable("SONAR_HOST_URL"))) {
    [System.Environment]::SetEnvironmentVariable("SONAR_HOST_URL", "http://localhost:9000", [System.EnvironmentVariableTarget]::Process)
}

if (Test-Path $AppsRepoDir) {
    # Scan existing repositories under data/apps-repo/{java,go,node}
    $Languages = @("java", "go", "node")
    foreach ($lang in $Languages) {
        # Skip if a target language is specified and doesn't match
        if (-not [string]::IsNullOrEmpty($Language) -and ($Language.ToLower() -ne $lang)) {
            continue
        }
        $LangDir = Join-Path $AppsRepoDir $lang
        if (Test-Path $LangDir) {
            $Repos = Get-ChildItem -Path $LangDir
            foreach ($repo in $Repos) {
                if ($repo.PSIsContainer) {
                    Write-Host "----------------------------------------------------"
                    Write-Host "Scanning repository: $($repo.Name) ($lang)"
                    Write-Host "----------------------------------------------------"
                    
                    # Run the scan script
                    & $ScanScript -RepoPath $repo.FullName -ServiceName $repo.Name
                    if ($LASTEXITCODE -ne 0) {
                        Write-Error "Scan script failed for repo $($repo.Name) with exit code $LASTEXITCODE."
                        exit 1
                    }
                    $ScanCount++
                }
            }
        }
    }
} else {
    Write-Warning "Target folder '$AppsRepoDir' does not exist."
}

Write-Host ""
Write-Host "========================================================================="
Write-Host "                   LOCAL PIPELINE SUMMARY"
Write-Host "========================================================================="
Write-Host "Total Repos Scanned: $ScanCount"
Write-Host "Reports location:    $(Join-Path $WorkspaceDir 'data/report')/<service-name>/"
Write-Host ""
Write-Host "Reminder: Make sure your local Prediction & Report Service is running:"
Write-Host "  npm start"
Write-Host ""
Write-Host "To send reports to your local prediction service, see the Invoke-RestMethod command"
Write-Host "printed at the end of each scan's output above."
Write-Host "========================================================================="
}
finally {
    Stop-Transcript
}
