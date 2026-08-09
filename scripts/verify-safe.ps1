[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$python = Join-Path $repoRoot 'backend\venv\Scripts\python.exe'

if (-not (Test-Path -LiteralPath $python -PathType Leaf)) {
    throw "JoeRoom backend virtual environment was not found at '$python'. See docs/04 - Developer Guide.md before running this check."
}

Push-Location (Join-Path $repoRoot 'backend')
try {
    & $python -m pytest tests\test_billing_cycles.py tests\test_qol_updates.py tests\test_pie_day.py -n 0
    if ($LASTEXITCODE -ne 0) {
        exit $LASTEXITCODE
    }
}
finally {
    Pop-Location
}
