param(
    [string]$InstallDirectory = (Join-Path $env:LOCALAPPDATA 'Programs\MATRIX Network Connector')
)

$ErrorActionPreference = 'Stop'
$shortcutPath = Join-Path ([Environment]::GetFolderPath('Programs')) 'MATRIX Network Connector.lnk'
Remove-Item -LiteralPath $shortcutPath -Force -ErrorAction SilentlyContinue
if (Test-Path $InstallDirectory) {
    Remove-Item -LiteralPath $InstallDirectory -Recurse -Force
}
Write-Output 'Application files and Start menu shortcut removed. Local database and protected router profile were retained.'