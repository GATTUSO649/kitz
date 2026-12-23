# MATRIX Router Connector

## Supported platforms

- Windows 10/11 x64 using the NSIS per-user installer.
- Ubuntu 22.04/24.04 x64 using the Debian package.
- Debian 12 x64 using the Debian package.
- Fedora 40+ x64 using AppImage.

Linux requires a desktop session and an unlocked Secret Service provider such as GNOME Keyring. The connector refuses to save router credentials when Electron reports the insecure `basic_text` storage backend. The Debian package installs the bundled Electron runtime; it does not require the user to install Node.js or run npm.

## Pair and connect

1. In MATRIX Router Management, enter the router gateway and create a pairing code.
2. Install and launch the connector, then paste the one-time setup code.
3. Enter the RouterOS HTTPS REST URL, username and password. The connector checks RouterOS identity before consuming the pairing code, then waits for MATRIX to confirm an authenticated heartbeat.
4. The connector starts after successful pairing, reconnects when connectivity returns, and starts at user sign-in after reboot. Closing the window hides the app to the system tray; choose Quit there to stop it.

The installer can probe directly connected private IPv4 subnets for TCP endpoints. It never authenticates, registers, or changes discovered devices automatically. RouterOS API ports 8728/8729 are reported as observations only; this connector uses HTTPS REST.

## Removal

In the connector choose **Remove and revoke** while online. MATRIX must confirm token revocation before local encrypted credentials are erased. Then uninstall the application with Windows Settings or the Linux package manager. If offline, reconnect first; removal deliberately fails closed rather than claiming that a server token was revoked.

Router restart requires an explicit confirmation in MATRIX. Discovery and monitoring are read-only; package profile synchronization only operates on MATRIX-prefixed HotSpot profiles.

## Build

From this directory:

```powershell
npm run package:win
npm run package:linux
npm run package:linux:appimage
```

The build stages only connector runtime/UI assets into a temporary directory outside the repository workspace. Artifacts are written to `dist/`.