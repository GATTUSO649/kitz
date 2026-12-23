import { Buffer } from 'node:buffer'
import { RouterOSClient } from 'routeros-api'

const matrixApiBase = (process.env.MATRIX_API_BASE_URL ?? 'http://localhost:8787').replace(/\/$/, '')
const agentId = process.env.MATRIX_AGENT_ID ?? ''
const agentToken = process.env.MATRIX_AGENT_TOKEN ?? ''
const routerApiUrl = (process.env.ROUTER_API_URL ?? '').replace(/\/$/, '')
const routerUsername = process.env.ROUTER_USERNAME ?? ''
const routerPassword = process.env.ROUTER_PASSWORD ?? ''

for (const [name, value] of Object.entries({ MATRIX_AGENT_ID: agentId, MATRIX_AGENT_TOKEN: agentToken, ROUTER_API_URL: routerApiUrl, ROUTER_USERNAME: routerUsername, ROUTER_PASSWORD: routerPassword })) {
  if (!value) throw new Error(`${name} is required.`)
}

if (process.env.ROUTER_ALLOW_SELF_SIGNED === 'true') process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'

const matrixHeaders = {
  'Content-Type': 'application/json',
  'x-matrix-agent-id': agentId,
  'x-matrix-agent-token': agentToken,
}

async function matrixRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${matrixApiBase}${path}`, { ...init, headers: { ...matrixHeaders, ...init?.headers } })
  const payload = await response.json().catch(() => ({})) as { data?: T; error?: { message?: string } }
  if (!response.ok) throw new Error(payload.error?.message ?? `MATRIX request failed (${response.status}).`)
  return payload.data as T
}

let routerApiClient: RouterOSClient | null = null

async function routerApiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const url = new URL(routerApiUrl)
  routerApiClient ??= new RouterOSClient({ host: url.hostname, user: routerUsername, password: routerPassword, port: 8728, timeout: 8000 })
  const menu = await routerApiClient.connect()
  const method = init?.method ?? 'GET'
  const [route, query = ''] = path.split('?')
  const queryParams = new URLSearchParams(query)
  const menuMap: Record<string, string> = {
    '/rest/system/resource': '/system resource',
    '/rest/interface': '/interface',
    '/rest/ip/address': '/ip address',
    '/rest/ip/route': '/ip route',
    '/rest/interface/wireless': '/interface wireless',
    '/rest/ip/hotspot': '/ip hotspot',
    '/rest/ip/hotspot/user': '/ip hotspot user',
    '/rest/ip/hotspot/active': '/ip hotspot active',
    '/rest/ip/dhcp-server': '/ip dhcp-server',
    '/rest/ip/dhcp-server/lease': '/ip dhcp-server lease',
    '/rest/ip/neighbor': '/ip neighbor',
    '/rest/ip/hotspot/user/profile': '/ip hotspot user profile',
  }
  if (route === '/rest/ip/hotspot/active/login' && method === 'POST') {
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {}
    return await menu.menu('/ip hotspot active').exec('login', body) as T
  }
  const exactMenu = menuMap[route]
  if (exactMenu) {
    const command = menu.menu(exactMenu)
    if (method === 'GET') {
      const name = queryParams.get('name')
      const user = queryParams.get('user')
      if (name) command.where('name', name)
      if (user) command.where('user', user)
      return (route === '/rest/system/resource' ? await command.getOnly() : await command.get()) as T
    }
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {}
    if (method === 'POST') return await command.add(body) as T
  }
  const itemMatch = route.match(/^\/rest\/(ip\/hotspot\/user\/profile|ip\/hotspot\/user|ip\/hotspot\/active)\/([^/]+)$/)
  if (itemMatch) {
    const command = menu.menu(itemMatch[1] === 'ip/hotspot/user/profile' ? '/ip hotspot user profile' : itemMatch[1] === 'ip/hotspot/user' ? '/ip hotspot user' : '/ip hotspot active')
    const id = decodeURIComponent(itemMatch[2])
    if (method === 'PATCH') {
      const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {}
      return await command.where('.id', id).update(body) as T
    }
    if (method === 'DELETE') return await command.where('.id', id).remove() as T
  }
  if (route === '/rest/system/reboot' && method === 'POST') return await menu.menu('/system').exec('reboot') as T
  throw new Error(`RouterOS API fallback does not support ${method} ${route}.`)
}

async function routerRequest<T>(path: string, init?: RequestInit): Promise<T> {
  try {
    const response = await fetch(`${routerApiUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Basic ${Buffer.from(`${routerUsername}:${routerPassword}`).toString('base64')}`,
        Accept: 'application/json',
        ...init?.headers,
      },
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) {
      const text = await response.text().catch(() => '')
      throw new Error(`RouterOS REST ${response.status}: ${text.slice(0, 300)}`)
    }
    return response.json() as Promise<T>
  } catch {
    return routerApiRequest<T>(path, init)
  }
}

const routerGet = <T>(path: string) => routerRequest<T>(path)
const routerPost = <T>(path: string, body: Record<string, unknown>) => routerRequest<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const routerPatch = <T>(path: string, body: Record<string, unknown>) => routerRequest<T>(path, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const routerDelete = <T>(path: string) => routerRequest<T>(path, { method: 'DELETE' })

type RecordValue = Record<string, unknown>

function records(value: unknown): RecordValue[] {
  return Array.isArray(value) ? value.filter((item): item is RecordValue => Boolean(item && typeof item === 'object' && !Array.isArray(item))) : []
}

function numberValue(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(String(value ?? 0).replace(/[^0-9.-]/g, ''))
  return Number.isFinite(parsed) ? parsed : 0
}

function uptimeSeconds(value: unknown): number {
  const text = String(value ?? '')
  const units: Record<string, number> = { w: 604800, d: 86400, h: 3600, m: 60, s: 1 }
  let total = 0
  for (const match of text.matchAll(/(\d+)([wdhms])/g)) total += Number(match[1]) * (units[match[2]] ?? 0)
  return total
}

async function collectEvidence() {
  const endpoints = {
    resource: '/rest/system/resource',
    interfaces: '/rest/interface',
    addresses: '/rest/ip/address',
    routes: '/rest/ip/route',
    wireless: '/rest/interface/wireless',
    hotspotServices: '/rest/ip/hotspot',
    hotspotUsers: '/rest/ip/hotspot/user',
    hotspotActive: '/rest/ip/hotspot/active',
    dhcpServers: '/rest/ip/dhcp-server',
    dhcpLeases: '/rest/ip/dhcp-server/lease',
    neighbors: '/rest/ip/neighbor',
  }
  const collected = await Promise.all(Object.entries(endpoints).map(async ([key, path]) => {
    try { return [key, await routerGet<unknown>(path)] as const }
    catch (error) { return [key, { error: error instanceof Error ? error.message : 'RouterOS request failed.' }] as const }
  }))
  const values = Object.fromEntries(collected)
  if ('error' in (values.resource as RecordValue)) throw new Error('RouterOS authentication failed. Verify that REST API access is enabled and the account has read permissions.')
  const resource = records(values.resource)[0] ?? {}
  if (typeof resource.version !== 'string' || typeof resource.identity !== 'string') throw new Error('RouterOS did not return system identity; connection is not verified.')
  const interfaces = records(values.interfaces)
  const addresses = records(values.addresses)
  const routes = records(values.routes)
  const wireless = records(values.wireless)
  const hotspotServices = records(values.hotspotServices)
  const hotspotActive = records(values.hotspotActive)
  const dhcpServers = records(values.dhcpServers)
  const dhcpLeases = records(values.dhcpLeases)
  const neighbors = records(values.neighbors)
  const gateways = routes.filter((route) => route.dst === '0.0.0.0/0').map((route) => ({ ...route, observationType: 'direct' }))
  const availableNetworks = wireless.map((item) => ({ name: item.ssid ?? item.name, ssid: item.ssid, status: item.running ?? item.disabled, observationType: 'direct' }))
  const connectedDevices = [...dhcpLeases, ...neighbors, ...hotspotActive].map((item) => ({ ...item, observationType: 'direct' }))
  const routerIdentity = {
    name: typeof resource.identity === 'string' ? resource.identity : undefined,
    model: resource['board-name'],
    routerosVersion: resource.version,
    managementAddress: routerApiUrl,
    uptimeSeconds: uptimeSeconds(resource.uptime),
    cpuUsage: numberValue(resource['cpu-load']),
    memoryUsagePercent: numberValue(resource['total-memory']) ? (1 - numberValue(resource['free-memory']) / numberValue(resource['total-memory'])) * 100 : undefined,
  }
  const detectedRouters = [
    { ...routerIdentity, observationType: 'direct', source: 'routeros_resource' },
    ...neighbors.filter((item) => String(item.platform ?? item['device-type'] ?? '').toLowerCase().includes('mikrotik')).map((item) => ({ ...item, observationType: 'direct', source: 'routeros_neighbor' })),
  ]
  const evidence = {
    router: routerIdentity,
    detectedRouters,
    availableNetworks,
    gateways,
    networkInterfaces: interfaces,
    subnets: addresses,
    accessPoints: wireless,
    dhcpServers,
    dhcpLeases,
    connectedDevices,
    hotspotServices,
    hotspotSessions: hotspotActive,
    internetConnectivity: [{ status: gateways.length ? 'reachable_gateway_observed' : 'no_default_gateway', observationType: 'direct' }],
  }
  const findings = []
  if (!hotspotServices.length) findings.push({ detector: 'hotspot', code: 'HOTSPOT_NOT_DETECTED', severity: 'warning', title: 'HotSpot service not detected', description: 'No RouterOS HotSpot service was visible to the authorized connector.', recommendedAction: 'Create or select a supported HotSpot service before enabling the captive portal.', manualIntervention: true })
  if (!gateways.length) findings.push({ detector: 'internet', code: 'DEFAULT_GATEWAY_NOT_DETECTED', severity: 'error', title: 'Default gateway not detected', description: 'No default route was visible to the authorized connector.', recommendedAction: 'Verify WAN and routing configuration.', manualIntervention: true })
  return { evidence, findings, recommendations: findings.map((finding) => finding.recommendedAction), overallStatus: findings.some((finding) => finding.severity === 'error') ? 'attention_required' : 'operational', compatibilityStatus: resource.version ? 'compatible' : 'unverified', internetStatus: gateways.length ? 'gateway_observed' : 'not_observed', hotspotStatus: hotspotServices.length ? 'detected' : 'not_detected', networkStatus: interfaces.length ? 'observed' : 'unverified' }
}

async function heartbeat() {
  const result = await collectEvidence()
  const router = result.evidence.router
  await matrixRequest('/api/v1/matrix/connector/heartbeat', {
    method: 'POST',
    body: JSON.stringify({ agentId, model: router.model, routerosVersion: router.routerosVersion, cpuUsage: router.cpuUsage, memoryUsagePercent: router.memoryUsagePercent, uptimeSeconds: router.uptimeSeconds, activeUsers: result.evidence.hotspotSessions.length }),
  })
  process.stdout.write('MATRIX_CONNECTOR_READY\n')
  return result
}

async function acknowledge(commandId: string, status: 'succeeded' | 'failed', result?: RecordValue, error?: string) {
  await matrixRequest(`/api/v1/matrix/connector/commands/${commandId}/ack`, { method: 'POST', body: JSON.stringify({ status, result, error }) })
}

async function executeCommand(command: { id: string; type: string; payload: RecordValue }) {
  try {
    if (command.type.startsWith('detection.')) {
      const detection = await collectEvidence()
      await acknowledge(command.id, 'succeeded', { ...detection, scanId: command.payload.scanId })
      return
    }
    if (command.type === 'hotspot.list.profiles') {
      const profiles = records(await routerGet<unknown>('/rest/ip/hotspot/user/profile'))
      await acknowledge(command.id, 'succeeded', { profiles })
      return
    }
    if (command.type === 'hotspot.sync.package') {
      const profileName = String(command.payload.profileName ?? '')
      if (!profileName) throw new Error('Package sync command is missing profile name.')
      const existing = records(await routerGet<unknown>(`/rest/ip/hotspot/user/profile?name=${encodeURIComponent(profileName)}`))
      const downloadSpeedKbps = numberValue(command.payload.downloadSpeedKbps)
      const uploadSpeedKbps = numberValue(command.payload.uploadSpeedKbps)
      const body = {
        name: profileName,
        'shared-users': String(Math.max(1, numberValue(command.payload.deviceLimit))),
        'session-timeout': `${Math.max(60, numberValue(command.payload.durationSeconds))}s`,
        ...(downloadSpeedKbps || uploadSpeedKbps ? { 'rate-limit': `${uploadSpeedKbps || 0}k/${downloadSpeedKbps || 0}k` } : {}),
      }
      if (existing[0]?.['.id']) await routerPatch(`/rest/ip/hotspot/user/profile/${encodeURIComponent(String(existing[0]['.id']))}`, body)
      else await routerPost('/rest/ip/hotspot/user/profile', body)
      await acknowledge(command.id, 'succeeded', { profileName, synchronized: true })
      return
    }
    if (command.type === 'hotspot.delete.package') {
      const profileName = String(command.payload.profileName ?? '')
      if (!profileName) throw new Error('Package delete command is missing profile name.')
      const existing = records(await routerGet<unknown>(`/rest/ip/hotspot/user/profile?name=${encodeURIComponent(profileName)}`))
      if (existing[0]?.['.id']) await routerDelete(`/rest/ip/hotspot/user/profile/${encodeURIComponent(String(existing[0]['.id']))}`)
      await acknowledge(command.id, 'succeeded', { profileName, deleted: true })
      return
    }
    if (command.type === 'hotspot.provision.user') {
      const username = String(command.payload.username ?? '')
      const durationSeconds = numberValue(command.payload.durationSeconds)
      if (!username) throw new Error('Provision command is missing username.')
      const existing = records(await routerGet<unknown>(`/rest/ip/hotspot/user?name=${encodeURIComponent(username)}`))
      const profileName = String(command.payload.profileName ?? 'default')
      const dataLimitMb = numberValue(command.payload.dataLimitMb)
      const body = {
        name: username,
        password: username,
        profile: profileName,
        'limit-uptime': `${Math.max(60, durationSeconds)}s`,
        ...(dataLimitMb ? { 'limit-bytes-in': String(dataLimitMb * 1024 * 1024), 'limit-bytes-out': String(dataLimitMb * 1024 * 1024) } : {}),
      }
      if (existing[0]?.['.id']) await routerPatch(`/rest/ip/hotspot/user/${encodeURIComponent(String(existing[0]['.id']))}`, body)
      else await routerPost('/rest/ip/hotspot/user', body)
      const verified = records(await routerGet<unknown>(`/rest/ip/hotspot/user?name=${encodeURIComponent(username)}`))
      const user = verified.find((item) => String(item.name ?? '') === username)
      if (!user || String(user.profile ?? '') !== profileName) throw new Error(`RouterOS did not confirm HotSpot user ${username} on profile ${profileName}.`)
      await acknowledge(command.id, 'succeeded', { username, profileName, provisioned: true, verified: true, authorizationRequired: true })
      return
    }
    if (command.type === 'hotspot.revoke.user') {
      const username = String(command.payload.username ?? '')
      if (!username) throw new Error('Revoke command is missing username.')
      const existing = records(await routerGet<unknown>(`/rest/ip/hotspot/user?name=${encodeURIComponent(username)}`))
      if (existing[0]?.['.id']) await routerDelete(`/rest/ip/hotspot/user/${encodeURIComponent(String(existing[0]['.id']))}`)
      await acknowledge(command.id, 'succeeded', { username, revoked: true })
      return
    }
    if (command.type === 'hotspot.disconnect.user') {
      const username = String(command.payload.username ?? '')
      if (!username) throw new Error('Disconnect command is missing username.')
      const active = records(await routerGet<unknown>(`/rest/ip/hotspot/active?user=${encodeURIComponent(username)}`))
      for (const session of active) {
        if (session['.id']) await routerDelete(`/rest/ip/hotspot/active/${encodeURIComponent(String(session['.id']))}`)
      }
      await acknowledge(command.id, 'succeeded', { username, disconnectedSessions: active.length })
      return
    }
    if (command.type === 'system.restart') {
      await routerPost('/rest/system/reboot', {})
      await acknowledge(command.id, 'succeeded', { restarted: true })
      return
    }
    throw new Error(`Unsupported command type: ${command.type}`)
  } catch (error) {
    await acknowledge(command.id, 'failed', undefined, error instanceof Error ? error.message : 'Connector command failed.')
  }
}

async function reportSessions() {
  const active = records(await routerGet<unknown>('/rest/ip/hotspot/active'))
  const sessions = active.map((item) => {
    const startedAt = new Date(Date.now() - uptimeSeconds(item.uptime) * 1000)
    return {
      username: String(item.user ?? item.name ?? ''),
      ipAddress: typeof item.address === 'string' ? item.address : undefined,
      macAddress: typeof item['mac-address'] === 'string' ? item['mac-address'] : undefined,
      startedAt: startedAt.toISOString(),
      status: 'active' as const,
      bytesIn: numberValue(item['bytes-in']),
      bytesOut: numberValue(item['bytes-out']),
    }
  }).filter((item) => item.username)
  if (sessions.length) await matrixRequest('/api/v1/matrix/connector/sessions/report', { method: 'POST', body: JSON.stringify({ sessions }) })
}

async function runCycle() {
  const detection = await heartbeat()
  await matrixRequest('/api/v1/matrix/connector/snapshots', { method: 'POST', body: JSON.stringify({ snapshotType: 'router', payload: detection.evidence }) })
  const commandResponse = await matrixRequest<{ command: { id: string; type: string; payload: RecordValue } | null }>('/api/v1/matrix/connector/commands')
  if (commandResponse.command) await executeCommand(commandResponse.command)
  await reportSessions()
}

let running = false
async function tick() {
  if (running) return
  running = true
  try { await runCycle() }
  catch (error) {
    const message = error instanceof Error ? error.message : 'Cycle failed.'
    process.stdout.write(`MATRIX_CONNECTOR_ERROR:${message.replace(/[\r\n]/g, ' ')}\n`)
    console.error(`[matrix-connector] ${message}`)
  }
  finally { running = false }
}

void tick()
setInterval(() => void tick(), Number(process.env.MATRIX_CONNECTOR_INTERVAL_MS ?? 15_000))
