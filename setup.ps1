$ErrorActionPreference = 'Stop'

$ProjectDirectory = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location -LiteralPath $ProjectDirectory

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Error "Node.js 22.12+ is not installed. Download the current LTS release from https://nodejs.org/"
    exit 1
}

& node scripts/setup.mjs @args
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}
