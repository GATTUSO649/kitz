# CHR Integration Verification - 2026-12-25

## Environment observed

- VirtualBox VM: `vm`
- VM UUID: `bc7c3b71-69c3-4c9c-9e12-db71da6e40de`
- CHR disk: `chr-7.25.3-disk1.vdi`
- VirtualBox description: MikroTik RouterOS CHR v7.25.3
- VM state: running
- Host-only interface: `VirtualBox Host-Only Ethernet Adapter`
- Windows Host-only IP: `192.168.56.1/24`
- CHR IP: `192.168.56.2`
- Windows source interface: `Ethernet 4`
- VirtualBox NIC 1: NAT
- VirtualBox NIC 2: Host-only adapter, cable connected
- No VirtualBox NIC attachment changes were made.

## Reachability verification

| Check | Result |
| --- | --- |
| Ping 192.168.56.2 | Success, 2 replies, 0% packet loss |
| TCP 192.168.56.2:8728 | Success from 192.168.56.1 |
| TCP 192.168.56.2:8729 | Success from 192.168.56.1 |
| Plain API authentication | Failed: RouterOS code 6, invalid user name or password |
| API-SSL TLS handshake | Failed: AuthenticationException, TLS HandshakeFailure |

## Authentication

The local plain-API integration probe tried:

- The locally configured `ROUTER_USERNAME`/`ROUTER_PASSWORD` environment values.
- The Windows DPAPI-protected router profile candidate.

No credential candidate authenticated. Password values were not logged or written by the test.

## API-SSL

No certificate was generated, replaced, trusted or disabled. The application default TLS validation remains enabled.

Observed result:

- `192.168.56.2:8729` accepted TCP.
- TLS negotiation returned `HandshakeFailure` before API login.
- The API-SSL service may be disabled, not configured for a compatible certificate/TLS mode, or using settings incompatible with Windows TLS.
- This does not prove an API-SSL certificate problem until the RouterOS service and certificate configuration are read through successful authenticated API access or the CHR console.

## Configuration changes performed

- Corrected desktop default router address to `192.168.56.2`.
- Corrected local `ROUTER_API_URL` to `https://192.168.56.2:8729`.
- No VirtualBox, RouterOS, firewall, certificate or credential changes were made.

## Read/write test status

No authenticated live read-back operation succeeded, so no live identity, version, resource, interface, DHCP, firewall, NAT, hotspot, queue, backup or restore operation is claimed as verified.

## External blocker

A current authorized RouterOS `admin` password is required, or the CHR password must be reset through the CHR console. API-SSL then requires authenticated inspection or CHR console configuration of:

- `/ip/service`
- Certificate assignment for `api-ssl`
- `api-ssl` allowed addresses
- Certificate validity and hostname/SAN suitability

## Verification classes

- TCP, ping, VirtualBox NIC and VM state: integration verified locally.
- Plain API endpoint reachability: integration verified.
- Plain API authentication: failed, credential mismatch.
- API-SSL TCP: integration verified.
- API-SSL TLS: failed at handshake.
- RouterOS identity/resources/interfaces: not live verified.
- Configuration writes/read-back: not live verified.
- Physical hardware verification: not applicable; this is CHR.
