param(
  [Parameter(Mandatory = $true)]
  [string]$Archive,
  [string]$OutputDirectory = (Join-Path $HOME 'Documents\MarketHub-Backups')
)

$ErrorActionPreference = 'Stop'
$sourcePointer = [IntPtr]::Zero
$restorePointer = [IntPtr]::Zero
$sourceUrl = $null
$restoreUrl = $null
$oldSourceUrl = $env:MARKETPLACE_BACKUP_DATABASE_URL
$oldRestoreUrl = $env:MARKETPLACE_RESTORE_DATABASE_URL

try {
  if (-not $env:MARKETHUB_SUPABASE_PROJECT_REF -or -not $env:MARKETHUB_OWNER_CONFIRMED_PROJECT_REF) {
    throw 'Set MARKETHUB_SUPABASE_PROJECT_REF and MARKETHUB_OWNER_CONFIRMED_PROJECT_REF to the owner-confirmed project before recovery verification.'
  }
  if ($env:MARKETHUB_SUPABASE_PROJECT_REF -ne $env:MARKETHUB_OWNER_CONFIRMED_PROJECT_REF) {
    throw 'The configured and owner-confirmed project references differ.'
  }

  $sourceSecret = Read-Host 'Enter the owner-approved backup PostgreSQL URL (input hidden)' -AsSecureString
  $sourcePointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sourceSecret)
  $sourceUrl = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($sourcePointer)
  if ([string]::IsNullOrWhiteSpace($sourceUrl)) { throw 'Backup source URL was empty.' }
  $env:MARKETPLACE_BACKUP_DATABASE_URL = $sourceUrl

  $restoreSecret = Read-Host 'Enter the isolated restore PostgreSQL URL (input hidden)' -AsSecureString
  $restorePointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($restoreSecret)
  $restoreUrl = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($restorePointer)
  if ([string]::IsNullOrWhiteSpace($restoreUrl)) { throw 'Restore target URL was empty.' }
  $env:MARKETPLACE_RESTORE_DATABASE_URL = $restoreUrl

  Push-Location (Split-Path -Parent $PSScriptRoot)
  try {
    npm run db:postgres:recovery-verify -- --archive $Archive --output-dir $OutputDirectory
    if ($LASTEXITCODE -ne 0) { throw "Recovery verification failed with exit code $LASTEXITCODE." }
  }
  finally {
    Pop-Location
  }
}
finally {
  $env:MARKETPLACE_BACKUP_DATABASE_URL = $oldSourceUrl
  $env:MARKETPLACE_RESTORE_DATABASE_URL = $oldRestoreUrl
  if ($sourcePointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($sourcePointer) }
  if ($restorePointer -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($restorePointer) }
  $sourceUrl = $null
  $restoreUrl = $null
}
