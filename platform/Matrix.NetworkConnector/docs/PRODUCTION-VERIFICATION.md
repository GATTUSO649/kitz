# MATRIX Network Connector Production Verification

This document separates implemented and automated verification from external integration checks.

## Hardware prerequisites

Use an isolated test network and a MikroTik account that has explicit read/write permissions for the tested API paths.

1. Connect a Windows test PC to the test LAN.
2. Enable RouterOS API-SSL on the MikroTik with a certificate trusted by Windows.
3. Record the router identity, RouterOS version, model, serial number and management address.
4. Create a dedicated test account rather than using a full administrator account.
5. Record the baseline `/export` to a protected local location.
6. Execute snapshots, reads and reversible writes against a spare interface, DHCP network and test hotspot profile.
7. Restore the baseline export only after confirming it is compatible with the tested RouterOS version.

## Physical verification checklist

- API-SSL connection and authentication.
- Identity, resource, interface and uptime reads.
- DHCP server, pool, network and lease operations.
- IP address and static route operations.
- Firewall filter and NAT operations.
- Hotspot profile, user and active-session operations.
- Voucher credential provisioning and read-back.
- Simple queue and queue-tree operations.
- Queue counters and enforcement verification.
- Configuration export integrity and restore safeguards.
- Reconnect after cable/API/TLS interruption.
- Reboot and destructive-operation confirmation.

No physical-hardware result is verified until the RouterOS read-back and audit record match.

## MATRIX production prerequisites

Use an authorized MATRIX Owner Portal account and a dedicated test business.

- Owner login and `/me` session verification.
- Tenant business ID and permission verification.
- Tenant-scoped router pairing.
- One-time setup code exchange.
- DPAPI connector credential persistence.
- Heartbeat, snapshot and command polling.
- Command expiration and duplicate replay.
- Terminal acknowledgement and mismatched-replay rejection.
- Connector revocation and credential renewal.
- Offline operation and worker recovery.

Do not use a production tenant for destructive router commands until the command authorization matrix is approved.

## Safaricom prerequisites

Safaricom credentials remain server-side. The desktop application must never receive or store merchant secrets.

- Authorized merchant type and shortcode/till/paybill.
- Daraja OAuth, passkey and callback configuration.
- Test phone and controlled callback environment.
- Successful, failed, cancelled, timed-out and reversed transaction cases.
- Duplicate callback and repeated query checks.
- Subscription activation only after server-side provider verification.

## Windows MSI verification

The 1.0.3 per-user MSI was tested for fresh install, 1.0.2-to-1.0.3 upgrade and uninstall preservation of the SQLite database.

Controlled recheck matrix:

1. Install on a clean Windows 11 VM.
2. Launch and confirm the login window.
3. Confirm database creation.
4. Create one test connector and one test monitor.
5. Upgrade from 1.0.2 to 1.0.3 and confirm records remain.
6. Uninstall 1.0.3 and confirm application files are removed while local data is retained.
7. Reinstall 1.0.3 and confirm retained data can be opened.

## Status rules

- Implemented: code and data contracts exist.
- Automated-test verified: a repeatable local test proved the behavior.
- Integration-test verified: an external controlled boundary test completed.
- Physical MikroTik verified: an actual RouterOS device was tested and read-back verified.
- Production MATRIX verified: authorized production credentials and tenant operations completed.
- Safaricom production verified: authorized merchant callbacks and transaction reconciliation completed.
- Externally blocked: credentials, hardware or infrastructure were unavailable or not authorized.
