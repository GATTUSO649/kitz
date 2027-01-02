import dotenv from 'dotenv'
import { RouterOSClient } from 'routeros-api'

dotenv.config({ path: '.env' })

const host = process.env.MIKROTIK_HOST?.trim()
const port = Number(process.env.MIKROTIK_PORT ?? 8728)
const user = process.env.MIKROTIK_USERNAME?.trim()
const password = process.env.MIKROTIK_PASSWORD
const protocol = process.env.MIKROTIK_PROTOCOL?.trim().toLowerCase() ?? 'api'

function fail(message) {
  console.error(JSON.stringify({ status: 'failed', error: message }))
  process.exitCode = 1
}

if (!['api', 'routeros-api'].includes(protocol)) {
  fail(`Unsupported MIKROTIK_PROTOCOL: ${protocol}. This health test requires api or routeros-api on port ${Number.isFinite(port) ? port : 8728}.`)
}
if (!host) {
  fail('MIKROTIK_HOST is missing.')
}
if (!user) {
  fail('MIKROTIK_USERNAME is missing.')
}
if (!password) {
  fail('MIKROTIK_PASSWORD is missing.')
}
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  fail('MIKROTIK_PORT must be a valid TCP port.')
}

const api = new RouterOSClient({ host, user, password, port, timeout: 10000, keepalive: false })

try {
  const client = await api.connect()

  const identity = await client.menu('/system identity').getOnly()
  const resource = await client.menu('/system resource').getOnly()
  const interfaces = await client.menu('/interface').select(['name', 'type', 'running', 'disabled', 'comment']).get()

  console.log(JSON.stringify({
    status: 'authenticated',
    target: { host, port, protocol },
    identity,
    resource: {
      'routerboard': resource.routerboard ?? resource['routerboard'] ?? null,
      'board-name': resource.boardName ?? resource['board-name'] ?? null,
      'model': resource.model ?? resource['model'] ?? null,
      'platform': resource.platform ?? resource['platform'] ?? null,
      'version': resource.version ?? resource['version'] ?? null,
      'cpu-load': resource.cpuLoad ?? resource['cpu-load'] ?? null,
      'uptime': resource.uptime ?? resource['uptime'] ?? null,
      'free-memory': resource.freeMemory ?? resource['free-memory'] ?? null,
      'total-memory': resource.totalMemory ?? resource['total-memory'] ?? null,
      'free-hdd-space': resource.freeHddSpace ?? resource['free-hdd-space'] ?? null,
      'total-hdd-space': resource.totalHddSpace ?? resource['total-hdd-space'] ?? null,
    },
    interfaces,
  }, null, 2))
} catch (error) {
  const raw = error instanceof Error ? error.message : String(error)
  const sanitized = raw
    .replaceAll(password, '[REDACTED]')
    .replaceAll(user, '[REDACTED_USER]')
  if (/login|auth|invalid|trap|password|username/i.test(sanitized)) {
    fail(`RouterOS authentication failed: ${sanitized}`)
  } else {
    fail(`RouterOS connection failed: ${sanitized}`)
  }
} finally {
  if (api.isConnected()) await api.close().catch(() => undefined)
}
