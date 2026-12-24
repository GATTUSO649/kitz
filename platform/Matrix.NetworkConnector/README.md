# MATRIX Network Connector

Native .NET 8 WPF application backed by separate Windows-targeted NetworkEngine and Core assemblies for local discovery, diagnostics, data, payment reconciliation scaffolding, and RouterOS administration.

This desktop application is part of the KitCulture/MATRIX workspace but builds independently from the Vite website. Vercel does not build or deploy the Windows application.

## Build and run

Requirements: Windows 10/11, .NET 8 SDK, and WiX Toolset v6 for MSI creation.

```powershell
dotnet build MATRIX.NetworkConnector.sln -c Release
dotnet test MATRIX.NetworkConnector.sln -c Release
dotnet run --project src/MATRIX.Desktop/MATRIX.Desktop.csproj
```

Create the self-contained Windows x64 release and per-user MSI:

```powershell
dotnet publish src/MATRIX.Desktop/MATRIX.Desktop.csproj -c Release -r win-x64 --self-contained true -p:PublishSingleFile=true -o artifacts/publish-v5
wix build installer/MATRIX.Installer.wxs -arch x64 -d PublishDir=artifacts\publish-v5 -o artifacts/MATRIXNetworkConnector-1.0.2.msi
```

The MSI installs under the current user's LocalAppData and adds a Start Menu shortcut. `installer/install.ps1` and `installer/uninstall.ps1` are alternative per-user scripts. Application data remains under `%LOCALAPPDATA%\MATRIX\NetworkConnector` when the MSI is removed.

## Implemented

- Project boundaries: `MATRIX.NetworkEngine` owns Windows network operations and measurement; `MATRIX.Core` owns SQLite, DPAPI, RouterOS protocol/session/configuration, business/package persistence, payment reconciliation, and offline outbox; `MATRIX.Desktop` owns WPF presentation and navigation. The test project references the desktop/core graph.

- Resizable native WPF frame, compact/collapsible navigation, DPI-aware manifest, MATRIX logo, and responsive dashboard.
- Windows IPv4 adapter inventory, gateway/DHCP-server data, active TCP connection snapshot, adapter byte counters, WLAN scan/channel counts, ping, DNS/reverse lookup/timing, traceroute, HTTP/HTTPS check, one-port TCP reachability, public IPv4 lookup, trusted TLS certificate inspection, path MTU estimation, Wake-on-LAN, and IPv4 subnet calculation.
- Local, explicit start/end, and CIDR network scans use bounded worker-thread ICMP/ARP probes, cancellation, and bounded reverse-DNS waits. Explicit scans are restricted to private IPv4 ranges of at most 254 addresses. Discovery never registers or changes devices.
- Explicit device registration/forget and local name/category/notes editing stored in SQLite; these inventory edits do not affect the network device.
- Device observation history with first/last seen, status, MAC/hostname, latency, and scan count; absent devices are not inferred offline.
- Real internet upload/download measurements, repeated latency/loss/jitter samples, per-adapter host throughput sampling, and on-demand RouterOS interface counters; these are not LAN throughput or per-device traffic measurements.
- Versioned SQLite migrations through schema v9, legacy package migration, local business/customer records, tenant-scoped package and voucher CRUD, monitoring targets/samples/open-alert/recovery history, local event/device history, preferences, sync outbox, payment ledger, integrity-checked backup, and confirmation-gated online restore with a pre-restore snapshot.
- RouterOS API-over-certificate-validated-TLS, read queries for resources/interfaces/DHCP/DNS/routes/firewall/NAT/queues/hotspot/logs, and confirmed interface enable/disable/rename plus DNS server configuration with read-back verification and a DPAPI-protected pre-change text export.
- DPAPI-protected router profiles and merchant payment settings, both scoped to the current Windows user. Merchant credentials are kept out of the SQLite database and UI logs.
- Local payment-order creation and customer claims. The desktop payment client initiates existing MATRIX server-owned captive Daraja payments; merchant secrets remain server-side and no client claim activates access. A claim stays pending; reconciliation requires provider-verified evidence matching business, customer, package, router, amount, and currency. No payment path activates network access.
- Idempotent offline sync outbox with retry state, an injectable dispatcher, and exact-event-ID acknowledgement checks. No upload is performed to unverified API paths.
- Unit and STA page-construction tests for network calculations, scope checks, database migrations/isolation, DPAPI, RouterOS framing/commands, backup-before-write ordering, payment gates, outbox, and navigation.
- Shared management tables provide native column sorting/resizing, extended row selection, virtualized rows, Ctrl+F search, and CSV export from the table context menu.
- The dashboard shows Windows adapter details and actual one-second aggregate adapter throughput samples, recent saved device observations/events, explicit external HTTPS reachability, and RouterOS details only from a successfully authenticated/read session.

## External integration status

- RouterOS: ready for hardware verification. No physical MikroTik was available. TLS trust, RouterOS-version compatibility, API permissions, command behavior, text-export format, and configuration writes have not been integration-tested against hardware. DHCP/firewall/NAT/routes/queues/wireless/hotspot are read-only; interface enable/disable/rename and DNS server configuration are the only implemented writes.
- MATRIX Owner Portal login/logout uses the existing `/api/v1/matrix/auth/login`, `/me`, and `/logout` session endpoints. The app requires this sign-in before opening the dashboard, keeps the HttpOnly session cookie in memory, and attempts server-side revocation when the app closes. `MATRIX_OWNER_API_BASE_URL` can override the default `https://matrixx.co.ke/`; remote URLs must use HTTPS.
- MATRIX synchronization remains disabled. The local outbox has no uploader until the connector endpoint/schema, tenant permissions, acknowledgement, and conflict contracts are verified.
- Daraja: configuration can be saved encrypted per local business, but OAuth, STK Push, signed callback validation, transaction query, and reconciliation against Safaricom are not implemented. Till/Paybill data alone is not treated as STK Push authorization.
- Aggregator: pending provider contract and verified multi-merchant settlement capabilities.
- Live payment activation: blocked by production Safaricom/merchant authorization and live verification. The server owns STK initiation and provider reconciliation boundaries; the desktop never activates access from a client success claim. Verified ledger state is separate from router access grants; never enable a package based on a customer claim.
- Still absent: LAN throughput companion endpoint, packet capture/Npcap integration, UDP test, MAC vendor/vendor-type database, continuous alert workers, RADIUS, RouterOS binary backup/restore, production MSI upgrade/data migration testing, and a MATRIX sync worker/API adapter. Voucher credentials can now be generated locally and provisioned through verified RouterOS hotspot-user read-back, but live RouterOS/Safaricom/MATRIX integration remains externally unverified.

## Operating notes

- Use Network Discovery to scan attached local subnets, enter a private start/end range, or scan a private CIDR such as `192.168.6.0/24`. Scans are bounded to 254 addresses and can be cancelled; results remain observations until a device is explicitly registered.
- Sign in with an existing MATRIX account before accessing the desktop tools. MikroTik administration separately requires a reachable RouterOS API-SSL service and RouterOS credentials; the app distinguishes reachability, TLS, login, and API permission failures.
- Dashboard adapter rates are aggregate counters for this Windows computer. They do not measure traffic per LAN device or replace router interface/per-customer monitoring.
- Table search is available with Ctrl+F while a table is focused or from its right-click context menu; CSV export is also in that menu and exports visible columns/filtered rows.
- General local tools work without a MikroTik. Router-specific tables report when an authenticated RouterOS session is absent.

## Tests and delivery status

The repository currently has 110 automated tests, including opt-in live CHR connection probes. Run `dotnet test MATRIX.NetworkConnector.sln -c Release` before release. Local builds and unit tests do not represent RouterOS hardware, Safaricom sandbox/production, MATRIX server, or production verification. See [docs/IMPLEMENTATION-INVENTORY.md](docs/IMPLEMENTATION-INVENTORY.md) for per-route scope and remaining work.

## Local data and security

SQLite database: `%LOCALAPPDATA%\MATRIX\NetworkConnector\matrix-network.db`.

Router profile and per-business merchant settings use Windows DPAPI `CurrentUser` protection. They cannot be moved to another Windows user or machine. RouterOS API connections require a trusted TLS certificate; certificate checks are not bypassed. Use discovery and diagnostics only on networks you administer or are authorized to test.
