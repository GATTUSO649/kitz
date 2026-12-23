# MATRIX Windows Router Connector

Independent .NET 8 Windows connector for MikroTik RouterOS.

## Components

- `src/MatrixConnector.Wpf`: WPF desktop dashboard with pairing, discovery, tray, and diagnostics.
- `src/MatrixConnector.Worker`: Windows background service with heartbeat, snapshots, and command polling.
- `src/MatrixConnector.Core`: DPAPI credential storage, MATRIX API client, network discovery, and RouterOS API client.
- `installer/MatrixConnector.wxs`: WiX Windows installer definition.

## Build

```powershell
cd platform/MatrixConnector
dotnet build MatrixConnector.sln
dotnet publish src/MatrixConnector.Wpf/MatrixConnector.Wpf.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -o dist/windows
dotnet publish src/MatrixConnector.Worker/MatrixConnector.Worker.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -o dist/service
$env:USERPROFILE\.dotnet\tools\wix.exe build -arch x64 -out dist/MATRIX-Connector-1.0.0.msi installer/MatrixConnector.wxs
```

## Pairing

1. Create a MATRIX router pairing code in Router Management.
2. Enter the 10-character code, RouterOS URL, username and password.
3. Confirm the verified RouterOS identity.
4. Keep the connector running. Closing the desktop window minimizes it to the system tray.

The Windows service continues synchronization and command polling in the background.
