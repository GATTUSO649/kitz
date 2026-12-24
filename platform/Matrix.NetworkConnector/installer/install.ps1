param(
    [string]$InstallDirectory = (Join-Path $env:LOCALAPPDATA 'Programs\MATRIX Network Connector')
)

$ErrorActionPreference = 'Stop'
$source = Join-Path $PSScriptRoot '..\artifacts\publish-v10'
if (-not (Test-Path $source)) {
    throw "Release files were not found at '$source'. Run dotnet publish before installing."
}
$exe = Join-Path $source 'MATRIX.Desktop.exe'
if (-not (Test-Path $exe)) {
    throw "Release files were not found at '$source'. Publish the app to installer/publish first."
}

New-Item -ItemType Directory -Force -Path $InstallDirectory | Out-Null
Copy-Item -Path (Join-Path $source '*') -Destination $InstallDirectory -Recurse -Force
$shortcutPath = Join-Path ([Environment]::GetFolderPath('Programs')) 'MATRIX Network Connector.lnk'
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = Join-Path $InstallDirectory 'MATRIX.Desktop.exe'
$shortcut.WorkingDirectory = $InstallDirectory
$shortcut.Description = 'MATRIX Network Connector'
$shortcut.Save()
Write-Output "Installed to $InstallDirectory"