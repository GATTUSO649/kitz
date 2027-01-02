export type SimulatorAction = 'start' | 'stop' | 'restart' | 'disconnect-wan' | 'reconnect-wan' | 'interface-enable' | 'interface-disable' | 'interface-disconnect' | 'interface-reconnect' | 'generate-upload' | 'generate-download' | 'high-traffic' | 'port-errors' | 'overload' | 'authentication-failure' | 'timeout' | 'clear-fault' | 'device-connect' | 'device-disconnect'

export type SimulatedInterface = {
  name: string
  type: 'ethernet'
  macAddress: string
  ipAddresses: string[]
  state: 'connected' | 'active' | 'disconnected' | 'disabled' | 'error'
  adminEnabled: boolean
  running: boolean
  speedMbps: number | null
  duplex: 'full' | 'half'
  rxBytes: number
  txBytes: number
  rxPackets: number
  txPackets: number
  rxErrors: number
  txErrors: number
  rxDrops: number
  txDrops: number
  rxRateBps: number
  txRateBps: number
  updatedAt: string
}

export type SimulatedDevice = {
  id: string
  name: string
  deviceType: 'switch' | 'access-point' | 'laptop' | 'smartphone' | 'desktop' | 'tablet'
  status: 'online' | 'offline'
  ipAddress: string
  macAddress: string
  parentDeviceId?: string
  parentInterfaceName?: string
  ssid?: string
  band?: string
  clientCount?: number
  rxRateBps?: number
  txRateBps?: number
}

type SimulatedRouterState = {
  routerId: string
  running: boolean
  wanConnected: boolean
  authFailure: boolean
  timedOut: boolean
  overload: boolean
  traffic: 'idle' | 'upload' | 'download' | 'high'
  errorsOn: string[]
  disabledPorts: string[]
  disconnectedPorts: string[]
  disconnectedDevices: string[]
  uptimeBase: number
  startedAt: number
  lastTickAt: number
  interfaces: SimulatedInterface[]
  devices: SimulatedDevice[]
  interfaceCounters: Record<string, { rxBytes: number; txBytes: number; rxPackets: number; txPackets: number; rxErrors: number; txErrors: number; rxDrops: number; txDrops: number }>
}

const simulations = new Map<string, SimulatedRouterState>()
const interfaces = ['ether1', 'ether2', 'ether3', 'ether4', 'ether5']

export function isRouterSimulationEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV !== 'production' && env.MATRIX_ROUTER_SIMULATION_ENABLED === 'true'
}

export function isMpesaSimulationEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV !== 'production' && env.MATRIX_MPESA_SIMULATION_ENABLED === 'true'
}

function initialDevices(): SimulatedDevice[] {
  return [
    { id: 'sim-switch-1', name: 'Switch (Managed)', deviceType: 'switch', status: 'online', ipAddress: '192.168.88.2', macAddress: '02:00:00:00:88:02', parentInterfaceName: 'ether2' },
    { id: 'sim-ap-1', name: 'Wi-Fi AP 1', deviceType: 'access-point', status: 'online', ipAddress: '192.168.88.10', macAddress: '02:00:00:00:88:10', parentDeviceId: 'sim-switch-1', ssid: 'MATRIX-2G', band: '2.4 GHz', clientCount: 2 },
    { id: 'sim-ap-2', name: 'Wi-Fi AP 2', deviceType: 'access-point', status: 'online', ipAddress: '192.168.88.11', macAddress: '02:00:00:00:88:11', parentDeviceId: 'sim-switch-1', ssid: 'MATRIX-5G', band: '5 GHz', clientCount: 1 },
    { id: 'sim-client-1', name: 'Client 1', deviceType: 'laptop', status: 'online', ipAddress: '192.168.88.101', macAddress: '02:00:00:00:88:31', parentDeviceId: 'sim-ap-1' },
    { id: 'sim-client-2', name: 'Client 2', deviceType: 'smartphone', status: 'online', ipAddress: '192.168.88.102', macAddress: '02:00:00:00:88:32', parentDeviceId: 'sim-ap-1' },
    { id: 'sim-client-3', name: 'Client 3', deviceType: 'desktop', status: 'online', ipAddress: '192.168.88.103', macAddress: '02:00:00:00:88:33', parentDeviceId: 'sim-ap-2' },
  ]
}

function createState(routerId: string, now: number): SimulatedRouterState {
  const devices = initialDevices()
  const interfaceCounters = Object.fromEntries(interfaces.map((name) => [name, { rxBytes: 0, txBytes: 0, rxPackets: 0, txPackets: 0, rxErrors: 0, txErrors: 0, rxDrops: 0, txDrops: 0 }]))
  return {
    routerId,
    running: true,
    wanConnected: true,
    authFailure: false,
    timedOut: false,
    overload: false,
    traffic: 'idle',
    errorsOn: [],
    disabledPorts: [],
    disconnectedPorts: [],
    disconnectedDevices: [],
    uptimeBase: 0,
    startedAt: now,
    lastTickAt: now,
    interfaces: [],
    devices,
    interfaceCounters,
  }
}

function portIsUsed(state: SimulatedRouterState, name: string): boolean {
  if (name === 'ether1') return state.wanConnected
  if (name === 'ether2') return true
  return state.devices.some((device) => device.parentInterfaceName === name && device.status === 'online')
}

function ratesFor(state: SimulatedRouterState, name: string) {
  if (!state.running || state.authFailure || state.timedOut || state.traffic === 'idle' || !portIsUsed(state, name) || state.disconnectedPorts.includes(name) || state.disabledPorts.includes(name)) return { rx: 0, tx: 0 }
  if (state.traffic === 'upload') return { rx: 0, tx: 2_400_000 }
  if (state.traffic === 'download') return { rx: 3_100_000, tx: 0 }
  if (state.traffic === 'high') return { rx: 48_000_000, tx: 24_000_000 }
  return { rx: 0, tx: 0 }
}

function updateCounters(state: SimulatedRouterState, now: number) {
  const elapsedSeconds = Math.max(0, Math.min(10, (now - state.lastTickAt) / 1000))
  state.lastTickAt = now
  if (state.running && !state.authFailure && !state.timedOut) state.uptimeBase += elapsedSeconds
  for (const name of interfaces) {
    const counter = state.interfaceCounters[name] ??= { rxBytes: 0, txBytes: 0, rxPackets: 0, txPackets: 0, rxErrors: 0, txErrors: 0, rxDrops: 0, txDrops: 0 }
    const rate = ratesFor(state, name)
    counter.rxBytes += Math.round(rate.rx * elapsedSeconds / 8)
    counter.txBytes += Math.round(rate.tx * elapsedSeconds / 8)
    counter.rxPackets += Math.round(rate.rx * elapsedSeconds / 8000)
    counter.txPackets += Math.round(rate.tx * elapsedSeconds / 8000)
  }
}

function interfaceStatus(state: SimulatedRouterState, name: string, now: number): SimulatedInterface {
  const counter = state.interfaceCounters[name] ??= { rxBytes: 0, txBytes: 0, rxPackets: 0, txPackets: 0, rxErrors: 0, txErrors: 0, rxDrops: 0, txDrops: 0 }
  const enabled = !state.disabledPorts.includes(name)
  const running = state.running && enabled && portIsUsed(state, name) && !state.disconnectedPorts.includes(name) && !state.authFailure && !state.timedOut
  const rates = ratesFor(state, name)
  const error = state.errorsOn.includes(name)
  const ips = name === 'ether1' ? ['198.51.100.10/24'] : name === 'ether2' ? ['192.168.88.1/24'] : []
  return {
    name,
    type: 'ethernet',
    macAddress: `02:00:00:00:00:${String(Number(name.slice(5)) + 15).padStart(2, '0')}`,
    ipAddresses: ips,
    state: error ? 'error' : !enabled ? 'disabled' : !running ? 'disconnected' : rates.rx || rates.tx ? 'active' : 'connected',
    adminEnabled: enabled,
    running,
    speedMbps: running ? 1000 : null,
    duplex: 'full',
    ...counter,
    rxRateBps: rates.rx,
    txRateBps: rates.tx,
    rxErrors: counter.rxErrors + (error ? 3 : 0),
    txErrors: counter.txErrors,
    updatedAt: new Date(now).toISOString(),
  }
}

export function applySimulatorAction(state: SimulatedRouterState, action: string, interfaceName?: string, now = Date.now()): SimulatedRouterState {
  updateCounters(state, now)
  switch (action) {
    case 'start': state.running = true; state.timedOut = false; state.authFailure = false; state.startedAt = now; break
    case 'stop': state.running = false; state.traffic = 'idle'; break
    case 'restart': state.running = true; state.uptimeBase = 0; state.startedAt = now; state.timedOut = false; state.authFailure = false; break
    case 'disconnect-wan': state.wanConnected = false; break
    case 'reconnect-wan': state.wanConnected = true; state.timedOut = false; break
    case 'interface-enable': if (interfaceName && interfaces.includes(interfaceName)) state.disabledPorts = state.disabledPorts.filter((port) => port !== interfaceName); break
    case 'interface-disable': if (interfaceName && interfaces.includes(interfaceName) && !state.disabledPorts.includes(interfaceName)) state.disabledPorts.push(interfaceName); break
    case 'interface-disconnect': if (interfaceName && interfaces.includes(interfaceName) && !state.disconnectedPorts.includes(interfaceName)) state.disconnectedPorts.push(interfaceName); break
    case 'interface-reconnect': if (interfaceName) state.disconnectedPorts = state.disconnectedPorts.filter((port) => port !== interfaceName); break
    case 'generate-upload': state.traffic = 'upload'; break
    case 'generate-download': state.traffic = 'download'; break
    case 'high-traffic': state.traffic = 'high'; break
    case 'port-errors': if (interfaceName && interfaces.includes(interfaceName) && !state.errorsOn.includes(interfaceName)) state.errorsOn.push(interfaceName); else if (!interfaceName && !state.errorsOn.includes('ether2')) state.errorsOn.push('ether2'); break
    case 'overload': state.overload = true; state.traffic = 'high'; break
    case 'authentication-failure': state.authFailure = true; break
    case 'timeout': state.timedOut = true; break
    case 'clear-fault': state.authFailure = false; state.timedOut = false; state.overload = false; state.errorsOn = []; break
    case 'device-connect': if (interfaceName) state.disconnectedDevices = state.disconnectedDevices.filter((id) => id !== interfaceName); break
    case 'device-disconnect': if (interfaceName && !state.disconnectedDevices.includes(interfaceName)) state.disconnectedDevices.push(interfaceName); break
    default: throw new Error('Unsupported simulator action.')
  }
  return state
}

export function readSimulatorState(state: SimulatedRouterState, now = Date.now()) {
  updateCounters(state, now)
  const deviceById = new Map(state.devices.map((device) => [device.id, device]))
  const deviceOnline = (device: SimulatedDevice, path = new Set<string>()): boolean => {
    if (!state.running || state.authFailure || state.timedOut || state.disconnectedDevices.includes(device.id) || path.has(device.id)) return false
    if (device.parentInterfaceName && (!portIsUsed(state, device.parentInterfaceName) || state.disconnectedPorts.includes(device.parentInterfaceName) || state.disabledPorts.includes(device.parentInterfaceName))) return false
    if (device.parentDeviceId) {
      const parent = deviceById.get(device.parentDeviceId)
      if (!parent || !deviceOnline(parent, new Set([...path, device.id]))) return false
    }
    return true
  }
  const devices = state.devices.map((device) => ({
    ...device,
    status: deviceOnline(device) ? 'online' as const : 'offline' as const,
  }))
  const running = state.running && !state.authFailure && !state.timedOut
  const connectionStatus = state.authFailure ? 'authentication_failure' : state.timedOut ? 'connection_timeout' : !state.running ? 'offline' : state.overload || !state.wanConnected ? 'degraded' : 'online'
  const activeRates = ratesFor(state, 'ether1')
  return {
    available: true,
    enabled: true,
    simulated: true,
    running,
    router: {
      id: state.routerId,
      identity: 'MATRIX-DEV-HEX',
      model: 'MikroTik hEX RB750Gr3',
      boardName: 'RB750Gr3',
      routerosVersion: '7.15 (simulated)',
      uptimeSeconds: Math.floor(state.uptimeBase),
      cpuUsage: state.overload ? 96 : state.traffic === 'high' ? 71 : 12,
      memoryUsagePercent: state.overload ? 91 : 35,
      status: running ? 'online' : 'offline',
      connectionStatus,
      lastSeenAt: running ? new Date(now).toISOString() : null,
    },
    wan: {
      status: !state.running ? 'offline' : state.authFailure ? 'authentication_failure' : state.timedOut ? 'timeout' : state.wanConnected ? 'connected' : 'disconnected',
      interfaceName: 'ether1',
      ipAddress: state.wanConnected ? '198.51.100.10/24' : null,
      gateway: state.wanConnected ? '198.51.100.1' : null,
      dns: state.wanConnected ? ['1.1.1.1', '8.8.8.8'] : [],
      uploadBps: activeRates.tx,
      downloadBps: activeRates.rx,
      checkedAt: new Date(now).toISOString(),
    },
    interfaces: interfaces.map((name) => interfaceStatus(state, name, now)),
    devices,
    trafficScenario: state.traffic,
    hotspotUsers: devices.filter((device) => device.deviceType === 'smartphone' || device.deviceType === 'laptop' || device.deviceType === 'desktop').filter((device) => device.status === 'online').length,
  }
}

export class MatrixRouterSimulator {
  private readonly states = new Map<string, SimulatedRouterState>()

  get(routerId: string, now = Date.now()) {
    const state = this.states.get(routerId)
    return state ? readSimulatorState(state, now) : null
  }

  start(routerId: string, now = Date.now()) {
    let state = this.states.get(routerId)
    if (!state) {
      state = createState(routerId, now)
      this.states.set(routerId, state)
    } else applySimulatorAction(state, 'start', undefined, now)
    return readSimulatorState(state, now)
  }

  act(routerId: string, action: string, interfaceName?: string, now = Date.now()) {
    const state = this.states.get(routerId)
    if (!state) throw new Error('Start the simulated router first.')
    applySimulatorAction(state, action, interfaceName, now)
    return readSimulatorState(state, now)
  }

  stop(routerId: string, now = Date.now()) {
    const state = this.states.get(routerId)
    if (!state) return null
    applySimulatorAction(state, 'stop', undefined, now)
    return readSimulatorState(state, now)
  }
}

export const matrixRouterSimulator = new MatrixRouterSimulator()