param(
    [string]$Destination,
    [string]$MasterWorkbookPath
)

$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$timestamp = Get-Date -Format 'yyyyMMdd-HHmmss'

if (-not $Destination) {
    $Destination = Join-Path ([Environment]::GetFolderPath('Desktop')) "JoeRoom Transfer Kit $timestamp"
}

$installer = Get-ChildItem -LiteralPath (Join-Path $projectRoot 'dist') -Filter 'JoeRoom Setup *.exe' -File |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1
if (-not $installer) {
    throw 'No production installer was found in dist. Build a release before creating a full transfer kit.'
}

if (Test-Path -LiteralPath $Destination) {
    throw "The destination already exists: $Destination"
}

New-Item -ItemType Directory -Path $Destination | Out-Null
Copy-Item -LiteralPath $installer.FullName -Destination (Join-Path $Destination $installer.Name)

try {
    Invoke-WebRequest -Uri 'http://127.0.0.1:8000/api/data/backup' -OutFile (Join-Path $Destination 'JoeRoom-data-backup.zip')
} catch {
    throw 'Open the installed JoeRoom app first, then run this script again. It uses JoeRoom to create a safe, consistent database backup.'
}

if ($MasterWorkbookPath) {
    if (-not (Test-Path -LiteralPath $MasterWorkbookPath)) {
        throw "The Master workbook was not found: $MasterWorkbookPath"
    }
    Copy-Item -LiteralPath $MasterWorkbookPath -Destination (Join-Path $Destination (Split-Path -Leaf $MasterWorkbookPath))
}

$readme = @"
JOEROOM TRANSFER KIT
Created: $(Get-Date -Format 'dd MMMM yyyy HH:mm')

Contents
- $($installer.Name): install this production version on the destination PC.
- JoeRoom-data-backup.zip: roster, balances, orders, settings, and billing-cycle history.
$(if ($MasterWorkbookPath) { "- $(Split-Path -Leaf $MasterWorkbookPath): the Joe Bill Manager master workbook." })

Restore on another PC
1. Install and open JoeRoom once, then close it.
2. Open JoeRoom and go to Settings > Data Backup & PC Transfer.
3. Choose Restore JoeRoom data and select JoeRoom-data-backup.zip.
4. Type RESTORE, then restart JoeRoom when prompted.

Keep this folder somewhere separate from the development folder. Do not put the live database in Git.
"@
Set-Content -LiteralPath (Join-Path $Destination 'README.txt') -Value $readme -Encoding utf8

Write-Host "Transfer kit created: $Destination"
