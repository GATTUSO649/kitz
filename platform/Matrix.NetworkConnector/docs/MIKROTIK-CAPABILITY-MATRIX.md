# MikroTik Capability Matrix

This matrix reports engineering state only. It does not represent physical-router verification.

| Capability | Implementation | Automated verification | CHR/hardware verification |
| --- | --- | --- | --- |
| API and API-SSL transport | Implemented | TCP 8728/8729 reachable; plain API rejected local credentials; API-SSL TLS handshake failed | CHR reachable at 192.168.56.2; authenticated read-back still blocked by credentials/TLS configuration |
| RouterOS v6 challenge login | Implemented | Challenge response format test | Blocked: no reachable RouterOS login endpoint |
| Router identity/resource/interfaces | Implemented | Command and navigation tests | Blocked: no hardware |
| Capability detection | Implemented | Response parsing/validation tests | Blocked: no hardware |
| DHCP servers/pools/networks/leases | Implemented reads; static leases and networks writes | Command and database tests | Blocked: no hardware |
| IP addresses and static routes | Implemented | Command and read-back code tests | Blocked: no hardware |
| DNS | Implemented with read-back | DNS command tests | Blocked: no hardware |
| Filter firewall and NAT | Implemented | Command validation tests | Blocked: no hardware |
| Bridges, bridge ports and bridge VLANs | Implemented | Command construction tests | Blocked: no hardware |
| VLAN interfaces | Implemented | Command construction tests | Blocked: no hardware |
| Wireless interface and station inventory | Implemented reads; disable write | Command construction tests | Blocked: no hardware or wireless CHR interface |
| Simple queues | Implemented | Command and read tests | Blocked: no hardware |
| Queue trees and queue types | Implemented | Command construction tests | Blocked: no hardware |
| Hotspot profiles/users/sessions | Implemented | Command/read-back tests | Blocked: no hardware |
| Voucher provision/revoke | Implemented locally and on RouterOS session | Database and command tests | Blocked: no hardware |
| RouterOS text export | Implemented | Backup-before-write tests | Blocked: no hardware |
| RouterOS binary backup create/load | Implemented; restore is destructive and confirmation-gated | Command validation tests | Blocked: no hardware; restore not claimed verified |
| Reconnect | Implemented | Transport lifecycle tests | Blocked: no interrupted live router session |
| Multi-router profile registry | Implemented with DPAPI | Registry round-trip/removal tests | Blocked: physical router selection verification |

## CHR verification snapshot - 2026-12-25

- Ping 192.168.56.2: 2 replies, 0% packet loss.
- TCP 192.168.56.2:8728: succeeded.
- TCP 192.168.56.2:8729: succeeded.
- Plain API login: failed with RouterOS code 6, invalid user name or password.
- API-SSL: TLS HandshakeFailure before API login.
- No configuration write or live read-back operation has been claimed successful.

See [CHR-INTEGRATION-VERIFICATION-2026-12-25.md](CHR-INTEGRATION-VERIFICATION-2026-12-25.md).

## Hardware test prerequisites

- Reachable CHR or physical MikroTik management address.
- Dedicated test credentials with the minimum required API permissions.
- API-SSL certificate trusted by Windows or a controlled test certificate plan.
- Spare interface and isolated VLAN/bridge test network.
- Backup of the complete baseline configuration.
- Explicit approval for firewall, NAT, reboot and restore operations.

## Unsupported claims

No operation is marked physically verified until the actual RouterOS read-back is observed on a reachable device.
