# Decide on clone method (default to https)
# Usage: .\scripts\clone-repos.ps1 -CloneMethod "ssh"
param(
    [string]$CloneMethod = "https"
)

# Get script and workspace directory paths
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$WorkspaceDir = (Get-Item $ScriptDir).Parent.FullName

$InputFile = Join-Path $ScriptDir "repo-list.txt"
$TargetDir = Join-Path $WorkspaceDir "data/apps-repo"

if (-not (Test-Path $InputFile)) {
    Write-Error "Error: Input file '$InputFile' not found!"
    exit 1
}

Write-Host "========================================"
Write-Host "Starting clone process..."
Write-Host "Input file   : $InputFile"
Write-Host "Target dir   : $TargetDir"
Write-Host "Clone method : $CloneMethod"
Write-Host "========================================"

$CurrentLang = ""

# Read and process file line by line
Get-Content $InputFile | ForEach-Object {
    $line = $_.Trim()
    
    if ([string]::IsNullOrWhiteSpace($line)) {
        return # Skip empty lines
    }

    if ($line.StartsWith("#")) {
        $CurrentLang = $line.Substring(1).ToLower()
        return
    }

    if ([string]::IsNullOrEmpty($CurrentLang)) {
        Write-Warning "Repository '$line' listed before any language header. Skipping."
        return
    }

    if ($CloneMethod -eq "ssh") {
        $RepoUrl = "git@github.com:bfi-finance/$line.git"
    } else {
        $RepoUrl = "https://github.com/bfi-finance/$line.git"
    }

    $RepoTargetDir = Join-Path $TargetDir $CurrentLang
    $RepoTargetDir = Join-Path $RepoTargetDir $line

    Write-Host "Repository: $line (Language: $CurrentLang)"

    if (Test-Path $RepoTargetDir) {
        Write-Host "  -> Already cloned at $RepoTargetDir. Skipping."
    } else {
        Write-Host "  -> Cloning from $RepoUrl into $RepoTargetDir..."
        New-Item -ItemType Directory -Force -Path (Split-Path $RepoTargetDir -Parent) | Out-Null
        git clone $RepoUrl $RepoTargetDir
        if ($LASTEXITCODE -eq 0) {
            Write-Host "  -> Successfully cloned $line."
        } else {
            Write-Warning "  -> Error: Failed to clone $line."
        }
    }
    Write-Host "----------------------------------------"
}

Write-Host "All clone operations completed!"
