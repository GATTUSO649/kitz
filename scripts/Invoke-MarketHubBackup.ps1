param(
  [string]$OutputDirectory = (Join-Path $HOME 'Documents\MarketHub-Backups')
)

$ErrorActionPreference = 'Stop'
$secretString = $null
$secretPointer = [IntPtr]::Zero
$plainUrl = $null
$oldBackupUrl = $env:MARKETPLACE_BACKUP_DATABASE_URL

try {
  if (-not $env:MARKETHUB_SUPABASE_PROJECT_REF) {
    $env:MARKETHUB_SUPABASE_PROJECT_REF = Read-Host 'Enter the owner-confirmed 20-character Supabase project reference'
  }
  if (-not $env:MARKETHUB_OWNER_CONFIRMED_PROJECT_REF) {
    $env:MARKETHUB_OWNER_CONFIRMED_PROJECT_REF = Read-Host 'Re-enter the project reference to confirm the intended backup target'
  }
  if ($env:MARKETHUB_SUPABASE_PROJECT_REF -ne $env:MARKETHUB_OWNER_CONFIRMED_PROJECT_REF) {
    throw 'The configured and owner-confirmed project references differ.'
  }
  if (-not $env:MARKETHUB_EXPECTED_BACKUP_HOST) {
    $env:MARKETHUB_EXPECTED_BACKUP_HOST = Read-Host 'Enter the owner-confirmed Supabase Session Pooler host'
  }
  if (-not $env:MARKETPLACE_DATABASE_NAME) { $env:MARKETPLACE_DATABASE_NAME = 'postgres' }
  if (-not $env:MARKETHUB_EXPECTED_POSTGRES_MAJOR) { $env:MARKETHUB_EXPECTED_POSTGRES_MAJOR = '17' }

  $secretString = Read-Host 'Enter the owner-approved backup PostgreSQL URL (input hidden)' -AsSecureString
  $secretPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secretString)
  $plainUrl = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($secretPointer)
  if ([string]::IsNullOrWhiteSpace($plainUrl)) { throw 'Backup URL was empty.' }
  $env:MARKETPLACE_BACKUP_DATABASE_URL = $plainUrl

  Push-Location (Split-Path -Parent $PSScriptRoot)
  try {
    npm run db:postgres:backup -- --backup-mode application-only --output-dir $OutputDirectory
    if ($LASTEXITCODE -ne 0) { throw "Backup command failed with exit code $LASTEXITCODE." }
  }
  finally {
    Pop-Location
  }
}
finally {
  $env:MARKETPLACE_BACKUP_DATABASE_URL = $oldBackupUrl
  if ($secretPointer -ne [IntPtr]::Zero) {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($secretPointer)
  }
  if ($secretString) { $secretString.Dispose() }
  $plainUrl = $null
}
