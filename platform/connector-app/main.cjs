const { app, BrowserWindow, ipcMain, shell, clipboard, safeStorage, Tray, Menu, nativeImage } = require('electron')
const { spawn } = require('node:child_process')
const { readFile, writeFile, mkdir, rm } = require('node:fs/promises')
const { networkInterfaces } = require('node:os')
const net = require('node:net')
const path = require('node:path')

let mainWindow
let connectorProcess
let connectorConfig
let restartTimer
let manuallyStopped = false
let tray
let isQuitting = false
let connectionState = { running: false, connected: false, lastError: null, agentId: null }

function sendStatus(patch) {
  connectionState = { ...connectionState, ...patch }
  mainWindow?.webContents.send('connector:status', connectionState)
}

function connectorPath() {
  return app.isPackaged ? path.join(process.resourcesPath, 'connector.cjs') : path.join(__dirname, 'connector.cjs')
}

function routerosProbePath() {
  return app.isPackaged ? path.join(process.resourcesPath, 'routeros-probe.cjs') : path.join(__dirname, 'routeros-probe.cjs')
}

async function probeRouterApi(config) {
  const url = new URL(config.routerApiUrl)
  return await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [routerosProbePath()], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk) => { stdout += chunk.toString() })
    child.stderr.on('data', (chunk) => { stderr += chunk.toString() })
    child.once('error', reject)
    child.once('exit', (code) => {
      try {
        const result = JSON.parse(stdout.trim())
        if (code === 0 && result.ok) resolve(result.resource)
        else reject(new Error(result.error || stderr.trim() || 'RouterOS API connection failed.'))
      } catch {
        reject(new Error(stderr.trim() || 'RouterOS API probe failed.'))
      }
    })
    child.stdin.end(JSON.stringify({ host: url.hostname, username: config.routerUsername, password: config.routerPassword, port: 8728 }))
  })
}

async function saveConfiguration(config) {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure credential storage is unavailable on this computer.')
  if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend?.() === 'basic_text') throw new Error('Linux Secret Service is unavailable. Install and unlock GNOME Keyring or another Secret Service provider before pairing.')
  const directory = path.join(app.getPath('userData'), 'config')
  await mkdir(directory, { recursive: true })
  await writeFile(path.join(directory, 'matrix.enc'), safeStorage.encryptString(JSON.stringify(config)), { mode: 0o600 })
}

async function loadConfiguration() {
  const file = path.join(app.getPath('userData'), 'config', 'matrix.enc')
  try {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure credential storage is unavailable.')
    if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend?.() === 'basic_text') throw new Error('Linux Secret Service is unavailable. Install and unlock GNOME Keyring or another Secret Service provider.')
    return JSON.parse(safeStorage.decryptString(await readFile(file)))
  } catch (error) {
    if (error?.code === 'ENOENT') return null
    throw error
  }
}

function setAutomaticStartup(enabled) {
  if (process.platform === 'win32' || process.platform === 'darwin') {
    app.setLoginItemSettings({ openAtLogin: enabled, openAsHidden: true })
    return
  }
  const startupFile = path.join(app.getPath('home'), '.config', 'autostart', 'matrix-router-connector.desktop')
  if (!enabled) return rm(startupFile, { force: true })
  return mkdir(path.dirname(startupFile), { recursive: true }).then(() => writeFile(startupFile, `[Desktop Entry]\nType=Application\nName=MATRIX Router Connector\nExec="${app.getPath('exe')}" --background\nX-GNOME-Autostart-enabled=true\n`, { mode: 0o600 }))
}

async function verifyRouter(config) {
  let url
  try { url = new URL(config.routerApiUrl) } catch { throw new Error('Enter a valid RouterOS URL, for example https://192.168.88.1.') }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error('Use an HTTPS RouterOS REST base URL without embedded credentials or query parameters. Plain HTTP is not accepted because it would expose router credentials.')
  let response
  const previousTlsSetting = process.env.NODE_TLS_REJECT_UNAUTHORIZED
  if (config.allowSelfSigned) process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'
  try {
    response = await fetch(`${url.origin}${url.pathname.replace(/\/$/, '')}/rest/system/resource`, {
      headers: { Authorization: `Basic ${Buffer.from(`${config.routerUsername}:${config.routerPassword}`).toString('base64')}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    })
  } catch {
    try {
      return await probeRouterApi(config)
    } catch (apiError) {
      const detail = apiError instanceof Error ? apiError.message : 'RouterOS API connection failed.'
      throw new Error(`RouterOS HTTPS could not be reached and API port 8728 was unavailable. ${detail}`)
    }
  } finally {
    if (config.allowSelfSigned) {
      if (previousTlsSetting === undefined) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED
      else process.env.NODE_TLS_REJECT_UNAUTHORIZED = previousTlsSetting
    }
  }
  if (response.status === 401 || response.status === 403) throw new Error('RouterOS rejected these credentials. Check the username, password and API permissions.')
  if (!response.ok) throw new Error(`RouterOS API check failed (${response.status}). Enable the RouterOS REST API over HTTPS and retry.`)
  const payload = await response.json().catch(() => null)
  const resource = Array.isArray(payload) ? payload[0] : payload
  if (!resource || typeof resource !== 'object' || !resource.version) throw new Error('RouterOS responded, but did not return system identity. Check the REST API URL and permissions.')
  return resource
}

function ipv4Number(address) {
  return address.split('.').reduce((value, part) => ((value << 8) | Number(part)) >>> 0, 0)
}

function ipv4String(value) {
  return [24, 16, 8, 0].map((shift) => (value >>> shift) & 255).join('.')
}

function isPrivateIPv4(address) {
  const [first, second] = address.split('.').map(Number)
  return first === 10 || (first === 172 && second >= 16 && second <= 31) || (first === 192 && second === 168)
}

function localSubnetHosts() {
  const subnets = new Set()
  for (const entries of Object.values(networkInterfaces())) {
    for (const item of entries ?? []) {
      if (item.family !== 'IPv4' || item.internal || !isPrivateIPv4(item.address) || net.isIP(item.netmask) !== 4) continue
      const mask = ipv4Number(item.netmask)
      const prefix = mask.toString(2).replace(/0/g, '').length
      const hostCount = 2 ** (32 - prefix) - 2
      if (hostCount < 1 || hostCount > 254) continue
      const network = ipv4Number(item.address) & mask
      for (let offset = 1; offset <= hostCount; offset += 1) {
        const address = ipv4String((network + offset) >>> 0)
        if (address !== item.address) subnets.add(address)
      }
    }
  }
  return [...subnets]
}

function portIsReachable(host, port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port })
    const finish = (reachable) => { socket.destroy(); resolve(reachable) }
    socket.setTimeout(500)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })
}

async function discoverLocalRouters() {
  const hosts = localSubnetHosts()
  const results = []
  let cursor = 0
  const workers = Array.from({ length: Math.min(24, hosts.length) }, async () => {
    while (cursor < hosts.length) {
      const host = hosts[cursor++]
      const ports = await Promise.all([443, 8728, 8729].map(async (port) => await portIsReachable(host, port) ? port : null))
      const reachablePorts = ports.filter((port) => port !== null)
      if (reachablePorts.length) results.push({ host, ports: reachablePorts, restAvailable: reachablePorts.includes(443), verified: false, evidence: 'Direct TCP connection from this computer' })
    }
  })
  await Promise.all(workers)
  return { scannedHosts: hosts.length, candidates: results.sort((left, right) => left.host.localeCompare(right.host, 'en', { numeric: true })) }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 560,
    height: 720,
    minWidth: 480,
    minHeight: 620,
    autoHideMenuBar: true,
    show: !app.commandLine.hasSwitch('background') && !app.commandLine.hasSwitch('hidden'),
    backgroundColor: '#eef6fb',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false },
  })
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'))
  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault()
      mainWindow.hide()
    }
  })
}

function createTray() {
  if (tray) return
  const iconPath = app.isPackaged ? path.join(process.resourcesPath, 'matrix-tray.png') : path.join(__dirname, '..', 'public', 'images', 'logo1.png')
  tray = new Tray(nativeImage.createFromPath(iconPath))
  tray.setToolTip('MATRIX Router Connector')
  const showWindow = () => { mainWindow?.show(); mainWindow?.focus() }
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open MATRIX Connector', click: showWindow },
    { label: 'Retry connection', click: () => { void retryConnection().catch((error) => sendStatus({ lastError: error instanceof Error ? error.message : 'Reconnect failed.' })) } },
    { type: 'separator' },
    { label: 'Quit connector', click: () => { isQuitting = true; app.quit() } },
  ]))
  tray.on('double-click', showWindow)
}

async function bootstrap(pairing) {
  const response = await fetch('https://matrixx.co.ke/api/v1/matrix/connector/bootstrap', {
    method: 'POST',
    headers: {
      'x-matrix-pairing-code': pairing.pairingCode,
      ...(pairing.agentId ? { 'x-matrix-agent-id': pairing.agentId } : {}),
    },
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok || !payload?.data?.enrollmentToken || !payload?.data?.agentId) throw new Error(payload?.error?.message ?? 'MATRIX pairing failed.')
  return payload.data
}

function startConnector(config, { waitForReady = false } = {}) {
  if (connectorProcess && connectorProcess.exitCode === null) return Promise.resolve()
  const environment = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    MATRIX_API_BASE_URL: 'https://matrixx.co.ke',
    MATRIX_AGENT_ID: config.agentId,
    MATRIX_AGENT_TOKEN: config.enrollmentToken,
    ROUTER_API_URL: config.routerApiUrl,
    ROUTER_USERNAME: config.routerUsername,
    ROUTER_PASSWORD: config.routerPassword,
    ROUTER_ALLOW_SELF_SIGNED: config.allowSelfSigned ? 'true' : 'false',
    MATRIX_CONNECTOR_INTERVAL_MS: '15000',
  }
  manuallyStopped = false
  sendStatus({ running: false, connected: false, lastError: null, agentId: config.agentId })
  connectorProcess = spawn(process.execPath, [connectorPath()], { env: environment, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let outputBuffer = ''
  let ready = false
  let readyTimer
  let resolveReady
  let rejectReady
  const readyPromise = waitForReady ? new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject }) : Promise.resolve()
  const handleOutput = (chunk) => {
    outputBuffer += chunk.toString()
    const lines = outputBuffer.split(/\r?\n/)
    outputBuffer = lines.pop() ?? ''
    for (const line of lines) {
      if (line.includes('MATRIX_CONNECTOR_READY')) {
        ready = true
        clearTimeout(readyTimer)
        sendStatus({ running: true, connected: true, lastError: null, agentId: config.agentId })
        resolveReady?.()
      } else if (line.startsWith('MATRIX_CONNECTOR_ERROR:')) {
        const message = line.slice('MATRIX_CONNECTOR_ERROR:'.length).trim()
        clearTimeout(readyTimer)
        sendStatus({ running: true, connected: false, lastError: message || 'Connector cannot reach MATRIX or the router.', stage: null })
        rejectReady?.(new Error(message || 'Connector cannot reach MATRIX or the router.'))
      }
      mainWindow?.webContents.send('connector:log', line)
    }
  }
  connectorProcess.stdout?.on('data', handleOutput)
  connectorProcess.stderr?.on('data', handleOutput)
  sendStatus({ running: true, connected: false, lastError: null, agentId: config.agentId, stage: 'Starting connector and waiting for MATRIX heartbeat…' })
  if (waitForReady) readyTimer = setTimeout(() => {
    rejectReady(new Error('MATRIX did not confirm the RouterOS heartbeat within 15 seconds. Keep the connector open, verify internet access, then retry connection.'))
  }, 15000)
  connectorProcess.on('exit', (code) => {
    clearTimeout(readyTimer)
    connectorProcess = undefined
    sendStatus({ running: false, connected: false, lastError: manuallyStopped ? null : `Connector stopped${code === null ? '' : ` (exit ${code})`}. Retrying automatically.` })
    if (!ready && waitForReady) rejectReady?.(new Error('Connector exited before MATRIX confirmed its heartbeat. Check the RouterOS connection and retry.'))
    if (!manuallyStopped && connectorConfig) restartTimer = setTimeout(() => startConnector(connectorConfig), 10000)
  })
  return readyPromise
}

ipcMain.handle('connector:connect', async (_event, credentials) => {
  const setupCode = String(credentials.setupCode ?? '').trim().toUpperCase()
  const [legacyAgentId, legacyPairingCode] = setupCode.split('|')
  const pairingCode = legacyPairingCode ?? setupCode
  const agentId = legacyAgentId && legacyPairingCode ? legacyAgentId : null
  if ((!agentId && !/^[A-Z0-9]{10}$/.test(pairingCode)) || (agentId && !/^MXA-[A-F0-9]{24}$/.test(agentId))) throw new Error('Paste the short setup code shown in MATRIX.')
  const routerApiUrl = String(credentials.routerApiUrl ?? '').trim().replace(/\/$/, '')
  const routerUsername = String(credentials.routerUsername ?? '').trim()
  const routerPassword = String(credentials.routerPassword ?? '')
  const allowSelfSigned = credentials.allowSelfSigned === true
  if (!routerApiUrl || !routerUsername || !routerPassword) throw new Error('Enter the RouterOS URL, username and password.')
  const config = { agentId, routerApiUrl, routerUsername, routerPassword, allowSelfSigned }
  sendStatus({ running: false, connected: false, lastError: null, agentId, stage: 'Checking RouterOS credentials…' })
  await verifyRouter(config)
  sendStatus({ stage: 'RouterOS verified. Pairing securely with MATRIX…' })
  const enrollment = await bootstrap({ agentId, pairingCode })
  Object.assign(config, { agentId: enrollment.agentId, enrollmentToken: enrollment.enrollmentToken })
  await saveConfiguration(config)
  connectorConfig = config
  sendStatus({ stage: 'Starting connector and verifying heartbeat…' })
  await startConnector(config, { waitForReady: true })
  await setAutomaticStartup(true)
  sendStatus({ running: true, connected: true, lastError: null, agentId, stage: 'Connected and set to start automatically.' })
  return { connected: true, agentId }
})

ipcMain.handle('connector:status', () => connectionState)
ipcMain.handle('connector:version', () => app.getVersion())
ipcMain.handle('connector:clipboard', () => clipboard.readText())
ipcMain.handle('connector:discover', () => discoverLocalRouters())
async function retryConnection() {
  if (!connectorConfig) throw new Error('No saved connector configuration. Pair this computer from MATRIX first.')
  clearTimeout(restartTimer)
  manuallyStopped = true
  const previousProcess = connectorProcess
  if (previousProcess) {
    await new Promise((resolve) => {
      const timeout = setTimeout(resolve, 2000)
      previousProcess.once('exit', () => { clearTimeout(timeout); resolve() })
      previousProcess.kill()
    })
  }
  connectorProcess = undefined
  manuallyStopped = false
  sendStatus({ running: false, connected: false, lastError: null, stage: 'Retrying RouterOS and MATRIX verification…' })
  await startConnector(connectorConfig, { waitForReady: true })
  return { connected: true }
}
ipcMain.handle('connector:retry', retryConnection)
ipcMain.handle('connector:stop', async () => {
  manuallyStopped = true
  clearTimeout(restartTimer)
  connectorProcess?.kill()
  connectorProcess = undefined
  await setAutomaticStartup(false)
  sendStatus({ running: false, connected: false, lastError: null })
  return { stopped: true }
})
ipcMain.handle('connector:remove', async () => {
  if (connectorConfig?.enrollmentToken) {
    let response
    try {
      response = await fetch('https://matrixx.co.ke/api/v1/matrix/connector/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-matrix-agent-id': connectorConfig.agentId, 'x-matrix-agent-token': connectorConfig.enrollmentToken },
        signal: AbortSignal.timeout(8000),
      })
    } catch {
      throw new Error('MATRIX could not be reached to revoke this connector. Reconnect to the internet and retry removal.')
    }
    if (!response.ok) throw new Error('MATRIX did not confirm credential revocation. Keep this connector installed and retry removal.')
  }
  manuallyStopped = true
  clearTimeout(restartTimer)
  connectorProcess?.kill()
  connectorProcess = undefined
  connectorConfig = null
  await setAutomaticStartup(false)
  await rm(path.join(app.getPath('userData'), 'config', 'matrix.enc'), { force: true })
  sendStatus({ running: false, connected: false, lastError: null, agentId: null })
  return { removed: true }
})
ipcMain.handle('connector:open-external', (_event, url) => shell.openExternal(String(url)))

app.whenReady().then(async () => {
  createTray()
  createWindow()
  try {
    connectorConfig = await loadConfiguration()
    if (connectorConfig) {
      sendStatus({ running: false, connected: false, lastError: null, agentId: connectorConfig.agentId, stage: 'Reconnecting…' })
      startConnector(connectorConfig)
    }
  } catch (error) {
    sendStatus({ lastError: error instanceof Error ? error.message : 'Saved connector configuration could not be opened.' })
  }
})
app.on('window-all-closed', () => {})
app.on('before-quit', () => { isQuitting = true; manuallyStopped = true; clearTimeout(restartTimer); connectorProcess?.kill() })
