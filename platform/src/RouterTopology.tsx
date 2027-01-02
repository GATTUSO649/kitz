import { useState } from 'react'
import { AlertTriangle, X } from 'lucide-react'
import './router-topology.css'

export type RouterInterfaceState = 'connected' | 'active' | 'disconnected' | 'disabled' | 'error' | 'unknown'

export type RouterInterfaceInfo = {
  name: string
  type: string
  macAddress: string | null
  ipAddresses: string[]
  state: RouterInterfaceState
  adminEnabled: boolean | null
  running: boolean | null
  speedMbps: number | null
  duplex: string | null
  rxBytes: number | null
  txBytes: number | null
  rxPackets: number | null
  txPackets: number | null
  rxErrors: number | null
  txErrors: number | null
  rxDrops: number | null
  txDrops: number | null
  rxRateBps: number | null
  txRateBps: number | null
  updatedAt: string | null
}

export type InterfaceCounterSample = { rxBytes: number | null; txBytes: number | null; sampledAt: number }

export type RouterTopologyDevice = {
  id: string
  name: string
  type: 'switch' | 'access-point' | 'laptop' | 'smartphone' | 'desktop' | 'tablet' | 'other'
  status: 'online' | 'offline' | 'unknown'
  ipAddress?: string | null
  macAddress?: string | null
  parentInterfaceName?: string | null
  parentDeviceId?: string | null
  ssid?: string | null
  band?: string | null
  clientCount?: number | null
  rxRateBps?: number | null
  txRateBps?: number | null
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function firstValue(record: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) if (record[key] !== undefined && record[key] !== null) return record[key]
  return undefined
}

function nullableNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value)
  return null
}

function nullableText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function nullableBoolean(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value
  if (value === 'true' || value === 'yes' || value === '1') return true
  if (value === 'false' || value === 'no' || value === '0') return false
  return null
}

function interfaceState(disabled: boolean | null, running: boolean | null, errors: number | null): RouterInterfaceState {
  if (errors !== null && errors > 0) return 'error'
  if (disabled === true) return 'disabled'
  if (running === false) return 'disconnected'
  if (running === true) return 'connected'
  return 'unknown'
}

export function normalizeRouterInterfaces(snapshot: unknown, router: unknown, simulated = false): RouterInterfaceInfo[] {
  const root = asRecord(snapshot)
  const payload = asRecord(root.payload ?? root)
  const resource = asRecord(payload.resource ?? payload.system?.valueOf?.() ?? payload)
  const raw = firstValue(payload, 'interfaces', 'interfaceStats', 'ports')
  const rows = Array.isArray(raw) ? raw.map(asRecord) : []
  const normalized = rows.flatMap((row): RouterInterfaceInfo[] => {
    const name = nullableText(firstValue(row, 'name', 'interface', 'default-name'))
    if (!name) return []
    const disabled = nullableBoolean(firstValue(row, 'disabled', 'adminDisabled'))
    const running = nullableBoolean(firstValue(row, 'running', 'linkUp', 'linkStatus'))
    const rxErrors = nullableNumber(firstValue(row, 'rxErrors', 'rx-error'))
    const txErrors = nullableNumber(firstValue(row, 'txErrors', 'tx-error'))
    const ipValue = firstValue(row, 'ipAddresses', 'ipAddress', 'address')
    const ipAddresses = Array.isArray(ipValue) ? ipValue.map(nullableText).filter((value): value is string => Boolean(value)) : nullableText(ipValue) ? [nullableText(ipValue)!] : []
    const rate = nullableText(firstValue(row, 'rate', 'speed'))
    const speed = nullableNumber(firstValue(row, 'speedMbps', 'speedMbpsNegotiated')) ?? (rate ? Number.parseFloat(rate) : null)
    return [{
      name,
      type: nullableText(firstValue(row, 'type', 'interfaceType')) ?? 'ethernet',
      macAddress: nullableText(firstValue(row, 'macAddress', 'mac-address', 'mac')),
      ipAddresses,
      state: interfaceState(disabled, running, (rxErrors ?? 0) + (txErrors ?? 0) || null),
      adminEnabled: disabled === null ? null : !disabled,
      running,
      speedMbps: speed,
      duplex: nullableText(firstValue(row, 'duplex', 'fullDuplex')),
      rxBytes: nullableNumber(firstValue(row, 'rxBytes', 'rx-byte', 'bytesIn')),
      txBytes: nullableNumber(firstValue(row, 'txBytes', 'tx-byte', 'bytesOut')),
      rxPackets: nullableNumber(firstValue(row, 'rxPackets', 'rx-packet')),
      txPackets: nullableNumber(firstValue(row, 'txPackets', 'tx-packet')),
      rxErrors,
      txErrors,
      rxDrops: nullableNumber(firstValue(row, 'rxDrops', 'rx-drop')),
      txDrops: nullableNumber(firstValue(row, 'txDrops', 'tx-drop')),
      rxRateBps: nullableNumber(firstValue(row, 'rxRateBps', 'rxRate')),
      txRateBps: nullableNumber(firstValue(row, 'txRateBps', 'txRate')),
      updatedAt: nullableText(firstValue(row, 'updatedAt', 'collectedAt')),
    }]
  })
  if (normalized.length) return normalized
  const routerData = asRecord(router)
  const hardware = `${nullableText(routerData.model) ?? ''} ${nullableText(routerData.identity) ?? ''} ${nullableText(resource.boardName) ?? ''} ${nullableText(resource['board-name']) ?? ''}`
  if (!simulated && !/hex|rb750gr3/i.test(hardware)) return []
  return Array.from({ length: 5 }, (_, index) => ({
    name: `ether${index + 1}`,
    type: 'ethernet',
    macAddress: null,
    ipAddresses: [],
    state: 'unknown',
    adminEnabled: null,
    running: null,
    speedMbps: null,
    duplex: null,
    rxBytes: null,
    txBytes: null,
    rxPackets: null,
    txPackets: null,
    rxErrors: null,
    txErrors: null,
    rxDrops: null,
    txDrops: null,
    rxRateBps: null,
    txRateBps: null,
    updatedAt: null,
  }))
}

function bytesPerSecond(rate: number | null): string {
  if (rate === null || !Number.isFinite(rate)) return '—'
  const mbps = rate * 8 / 1_000_000
  return `${mbps >= 10 ? mbps.toFixed(0) : mbps.toFixed(1)} Mbps`
}

function RouterHardware({ interfaces, selectedInterface, onSelectInterface, onSelectRouter, online, simulated }: {
  interfaces: RouterInterfaceInfo[]
  selectedInterface: string | null
  onSelectInterface: (name: string) => void
  onSelectRouter: () => void
  online: boolean
  simulated: boolean
}) {
  const hEX = interfaces.slice(0, 5)
  return <g className={`topology-router${online ? ' online' : ' offline'}`} role="button" tabIndex={0} aria-label="Router hardware details" onClick={onSelectRouter} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') onSelectRouter() }}>
    <path className="topology-router-top" d="M300 202 L348 160 H842 L890 202 Z" />
    <rect className="topology-router-face" x="300" y="202" width="590" height="142" rx="12" />
    <path className="topology-router-edge" d="M317 215 H873 M317 332 H873" />
    <text className="topology-brand" x="324" y="241">MikroTik</text>
    <text className="topology-model" x="326" y="265">{simulated ? 'hEX RB750Gr3 · SIMULATED' : 'MikroTik Router'}</text>
    <rect className="topology-power-socket" x="330" y="280" width="32" height="34" rx="4" />
    <circle className={`topology-led ${online ? 'on' : 'off'}`} cx="385" cy="292" r="7" />
    <text className="topology-micro-label" x="373" y="318">PWR</text>
    <circle className={`topology-led ${online ? 'blue' : 'off'}`} cx="416" cy="292" r="7" />
    <text className="topology-micro-label" x="404" y="318">USR</text>
    <circle className="topology-reset" cx="449" cy="292" r="7" />
    <text className="topology-micro-label" x="432" y="318">RESET</text>
    {hEX.map((port, index) => {
      const x = 484 + index * 75
      const activity = Boolean((port.rxRateBps ?? 0) > 0 || (port.txRateBps ?? 0) > 0)
      return <g key={port.name} className={`topology-port topology-port--${port.state}${selectedInterface === port.name ? ' selected' : ''}`} role="button" tabIndex={0} aria-label={`${port.name}, ${port.state}`} aria-pressed={selectedInterface === port.name} onClick={(event) => { event.stopPropagation(); onSelectInterface(port.name) }} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); onSelectInterface(port.name) } }}>
        <text className="topology-port-number" x={x + 25} y="229">{index + 1}</text>
        <rect className="topology-port-frame" x={x} y="238" width="53" height="65" rx="4" />
        <rect className="topology-port-well" x={x + 5} y="245" width="43" height="48" rx="2" />
        {Array.from({ length: 8 }, (_, pin) => <path key={pin} className="topology-port-pin" d={`M${x + 9 + pin * 5} 278 v10`} />)}
        <circle className={`topology-led ${port.state === 'connected' || port.state === 'active' ? 'on' : port.state === 'error' ? 'error' : 'off'}`} cx={x + 10} cy="247" r="3" />
        <circle className={`topology-led ${activity ? 'activity' : port.state === 'unknown' ? 'unknown' : 'off'}`} cx={x + 43} cy="247" r="3" />
        {activity && <circle className="topology-traffic-blink" cx={x + 43} cy="247" r="6" />}
        <text className="topology-port-name" x={x + 26} y="320">{port.name}</text>
        <title>{port.name}: {port.state}; RX {bytesPerSecond(port.rxRateBps)}; TX {bytesPerSecond(port.txRateBps)}</title>
      </g>
    })}
    <text className="topology-router-caption" x="595" y="365">{simulated ? 'Development simulator' : 'External hardware schematic · telemetry where available'}</text>
  </g>
}

function NetworkDeviceNode({ device, x, y, selected, onSelect }: { device: RouterTopologyDevice; x: number; y: number; selected: boolean; onSelect: () => void }) {
  const isAp = device.type === 'access-point'
  const isSwitch = device.type === 'switch'
  const isLaptop = device.type === 'laptop' || device.type === 'desktop' || device.type === 'tablet'
  return <g className={`topology-device topology-device--${device.status}${selected ? ' selected' : ''}`} role="button" tabIndex={0} aria-label={`${device.name}, ${device.status}`} onClick={onSelect} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect() } }}>
    {isSwitch ? <><rect className="topology-node-body" x={x - 85} y={y - 24} width="170" height="48" rx="7"/><text className="topology-switch-label" x={x} y={y + 4}>MANAGED SWITCH</text>{Array.from({length: 8},(_,index)=><rect key={index} className="topology-switch-port" x={x - 67 + index*18} y={y + 12} width="12" height="7" rx="1"/>)}</> : isAp ? <><path className="topology-node-body" d={`M${x-38} ${y+10} Q${x} ${y-13} ${x+38} ${y+10} L${x+30} ${y+24} H${x-30} Z`}/><path className="topology-wifi-mark" d={`M${x-22} ${y-15} Q${x} ${y-38} ${x+22} ${y-15} M${x-14} ${y-9} Q${x} ${y-23} ${x+14} ${y-9} M${x-5} ${y-3} Q${x} ${y-8} ${x+5} ${y-3}`}/></> : <><rect className="topology-client-screen" x={x-20} y={y-22} width="40" height="31" rx="3"/><path className="topology-client-base" d={`M${x-27} ${y+14} H${x+27} L${x+22} ${y+20} H${x-22} Z`}/>{!isLaptop && <circle className="topology-client-home" cx={x} cy={y+4} r="2"/>}</>}
    <circle className={`topology-led ${device.status === 'online' ? 'on' : device.status === 'offline' ? 'error' : 'unknown'}`} cx={x-31} cy={y-22} r="4"/>
    <text className="topology-device-name" x={x} y={y+42}>{device.name}</text>
    <text className="topology-device-meta" x={x} y={y+56}>{isAp ? `${device.ssid ?? 'Wi-Fi'} · ${device.clientCount ?? 0} clients` : device.status}</text>
    <title>{device.name}: {device.ipAddress ?? 'IP unknown'} · {device.macAddress ?? 'MAC unknown'}</title>
  </g>
}

export function RouterTopology({ router, interfaces, devices, online, connectionState = online ? 'online' : 'offline', simulated = false, simulationRunning = false, wanStatus = 'unknown', wanInfo = {}, activeSessionCount = 0, onSimulationAction, simulationAvailable = false }: {
  router: Record<string, unknown>
  interfaces: RouterInterfaceInfo[]
  devices: RouterTopologyDevice[]
  online: boolean
  connectionState?: string
  simulated?: boolean
  simulationRunning?: boolean
  wanStatus?: string
  wanInfo?: Record<string, unknown>
  activeSessionCount?: number
  simulationAvailable?: boolean
  onSimulationAction?: (action: string, portName?: string) => void
}) {
  const [selectedInterface, setSelectedInterface] = useState<string | null>(null)
  const [selectedDevice, setSelectedDevice] = useState<string | null>(null)
  const [selectedWan, setSelectedWan] = useState(false)
  const [selectedRouter, setSelectedRouter] = useState(false)
  const [zoom, setZoom] = useState(1)
  const selectedPort = interfaces.find((item) => item.name === selectedInterface) ?? null
  const selectedNetworkDevice = devices.find((item) => item.id === selectedDevice) ?? null
  const switchDevice = devices.find((item) => item.type === 'switch')
  const accessPoints = devices.filter((item) => item.type === 'access-point')
  const clients = devices.filter((item) => ['laptop', 'smartphone', 'desktop', 'tablet', 'other'].includes(item.type))
  const downstream = [...(switchDevice ? [switchDevice] : []), ...accessPoints, ...clients]
  const topologyDevices: Array<{ device: RouterTopologyDevice; x: number; y: number }> = []
  if (switchDevice) topologyDevices.push({ device: switchDevice, x: 595, y: 430 })
  accessPoints.forEach((device, index) => topologyDevices.push({ device, x: 320 + index * 370, y: 535 }))
  clients.forEach((device, index) => topologyDevices.push({ device, x: 470 + index * (360 / Math.max(1, clients.length - 1)), y: 655 }))
  const ports = interfaces.slice(0, 5)
  const wanInterface = ports.find((item) => /^ether1$/i.test(item.name)) ?? ports[0]
  const uplinkInterface = ports.find((item) => item !== wanInterface && ['connected', 'active'].includes(item.state))
  const wanLinkState = wanStatus === 'connected' ? 'connected' : ['disconnected', 'offline'].includes(wanStatus) ? 'disconnected' : 'unknown'
  const wanVisualState = wanStatus === 'connected' ? 'connected' : ['disconnected', 'offline', 'timeout', 'authentication_failure'].includes(wanStatus) ? 'disconnected' : 'unknown'
  const statusKey = connectionState.toLowerCase().replace(/[^a-z]+/g, '-')
  const cpu = nullableNumber(router.cpuUsage)
  const memory = nullableNumber(router.memoryUsagePercent)
  const uptime = nullableNumber(router.uptimeSeconds)
  return <section className="router-topology-shell" aria-label="Router topology and management">
    <header className="router-topology-header"><div><span>NETWORK ENGINEERING VIEW</span><h2>{String(router.name ?? router.identity ?? 'MikroTik router')}</h2><p>{String(router.model ?? 'Model not reported')} · {String(router.routerosVersion ?? 'RouterOS version unknown')}</p></div><div className="router-topology-header-status"><span className={`topology-state--${statusKey}`}><i/>{simulated ? 'SIMULATED' : connectionState.replaceAll('_', ' ').toUpperCase()}</span><small>{router.uptimeSeconds ? `Uptime ${Math.floor(Number(router.uptimeSeconds) / 3600)}h` : 'Uptime not reported'}</small></div></header>
    {simulationAvailable && <div className="router-simulator-toolbar"><span>DEVELOPMENT SIMULATOR · NOT LIVE ROUTER DATA</span><button type="button" onClick={() => onSimulationAction?.(simulationRunning ? 'stop' : 'start')}>{simulationRunning ? 'Stop simulator' : simulated ? 'Start simulator' : 'Start simulated hEX'}</button>{simulated && simulationRunning && <><button type="button" onClick={() => onSimulationAction?.('restart')}>Restart</button><button type="button" onClick={() => onSimulationAction?.(wanStatus === 'connected' ? 'disconnect-wan' : 'reconnect-wan')}>{wanStatus === 'connected' ? 'Disconnect WAN' : 'Reconnect WAN'}</button><button type="button" onClick={() => onSimulationAction?.('generate-upload')}>Simulate upload</button><button type="button" onClick={() => onSimulationAction?.('generate-download')}>Simulate download</button><button type="button" onClick={() => onSimulationAction?.('high-traffic')}>High traffic</button><button type="button" onClick={() => onSimulationAction?.('port-errors', 'ether2')}>Port errors</button><button type="button" onClick={() => onSimulationAction?.('overload')}>Overload</button><button type="button" onClick={() => onSimulationAction?.('authentication-failure')}>Auth failure</button><button type="button" onClick={() => onSimulationAction?.('timeout')}>Timeout</button><button type="button" onClick={() => onSimulationAction?.('clear-fault')}>Clear faults</button></>}</div>}
    <div className="router-topology-canvas-controls"><span>Pan to inspect the full network · Select ports or devices for details</span><div><button type="button" aria-label="Zoom out" onClick={() => setZoom((value) => Math.max(.8, Number((value - .1).toFixed(1))))}>−</button><button type="button" aria-label="Reset zoom" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button><button type="button" aria-label="Zoom in" onClick={() => setZoom((value) => Math.min(1.6, Number((value + .1).toFixed(1))))}>+</button></div></div>
    <div className="router-topology-scroll"><svg className="router-topology-svg" style={{ width: `${zoom * 100}%` }} viewBox="0 0 1200 760" role="img" aria-label="Interactive RouterOS network engineering schematic">
      <defs><pattern id="router-topology-grid" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M24 0H0V24" fill="none" className="topology-grid-line"/></pattern><filter id="router-topology-glow" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="3" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
      <rect width="1200" height="760" className="topology-background"/><rect width="1200" height="760" fill="url(#router-topology-grid)"/>
      <g className={`topology-wan topology-wan--${wanVisualState}`} role="button" tabIndex={0} aria-label="Internet WAN details" onClick={() => { setSelectedRouter(false); setSelectedWan(true); setSelectedInterface(null); setSelectedDevice(null) }} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') setSelectedWan(true) }}><path d="M600 124 V183"/>{(Number(wanInfo.downloadBps ?? 0) > 0) && <path className="topology-traffic-pulse topology-traffic-pulse--down" d="M600 124 V183"/>}{(Number(wanInfo.uploadBps ?? 0) > 0) && <path className="topology-traffic-pulse topology-traffic-pulse--up" d="M600 124 V183"/>}<path className="topology-cloud" d="M541 102c-25 0-35-32-14-46 6-29 46-39 66-15 24-14 54 3 55 31 27 9 23 30 1 30z"/><circle className="topology-internet-globe" cx="600" cy="73" r="16"/><path className="topology-globe-line" d="M584 73h32M600 57c-10 9-10 23 0 32M600 57c10 9 10 23 0 32"/><text className="topology-label" x="600" y="111">INTERNET / WAN</text><text className="topology-small-label" x="600" y="145">{wanStatus.toUpperCase()}</text></g>
      {wanInterface && <path className={`topology-link topology-link--${wanLinkState}`} d="M600 184 V201"/>}
      <RouterHardware interfaces={interfaces} selectedInterface={selectedInterface} onSelectInterface={(name) => { setSelectedDevice(null); setSelectedWan(false); setSelectedRouter(false); setSelectedInterface(name) }} onSelectRouter={() => { setSelectedInterface(null); setSelectedDevice(null); setSelectedWan(false); setSelectedRouter(true) }} online={online} simulated={simulated}/>
      <g className="topology-info-card" transform="translate(930 170)"><rect width="244" height="150" rx="7"/><text className="topology-info-title" x="14" y="23">ROUTER STATUS</text><circle className={`topology-led ${online ? 'on' : 'error'}`} cx="20" cy="47" r="5"/><text className="topology-info-value" x="33" y="51">{simulated ? 'SIMULATED' : online ? 'ONLINE' : 'OFFLINE'}</text><text className="topology-info-key" x="14" y="77">CPU</text><text className="topology-info-value" x="82" y="77">{cpu === null ? 'Not reported' : `${cpu}%`}</text><text className="topology-info-key" x="14" y="101">Memory</text><text className="topology-info-value" x="82" y="101">{memory === null ? 'Not reported' : `${memory}%`}</text><text className="topology-info-key" x="14" y="125">Uptime</text><text className="topology-info-value" x="82" y="125">{uptime === null ? 'Not reported' : `${Math.floor(uptime / 86400)}d ${Math.floor((uptime % 86400) / 3600)}h`}</text></g>
      <g className="topology-info-card" transform="translate(930 335)"><rect width="244" height="140" rx="7"/><text className="topology-info-title" x="14" y="23">WAN / INTERFACE STATS</text><text className="topology-info-key" x="14" y="50">Upload / TX</text><text className="topology-info-value topology-info-upload" x="14" y="69">{bytesPerSecond(nullableNumber(wanInfo.uploadBps))}</text><text className="topology-info-key" x="132" y="50">Download / RX</text><text className="topology-info-value topology-info-download" x="132" y="69">{bytesPerSecond(nullableNumber(wanInfo.downloadBps))}</text><text className="topology-info-key" x="14" y="100">WAN IP</text><text className="topology-info-value" x="14" y="119">{String(wanInfo.ipAddress ?? 'Not reported')}</text><text className="topology-info-small" x="230" y="133" textAnchor="end">{wanStatus.toUpperCase()}</text></g>
      <g className="topology-info-card" transform="translate(930 490)"><rect width="244" height="124" rx="7"/><text className="topology-info-title" x="14" y="23">NETWORK SUMMARY</text><circle className="topology-led on" cx="20" cy="50" r="4"/><text className="topology-info-key" x="32" y="54">Access points</text><text className="topology-info-value" x="220" y="54" textAnchor="end">{accessPoints.length}</text><circle className="topology-led blue" cx="20" cy="77" r="4"/><text className="topology-info-key" x="32" y="81">Connected clients</text><text className="topology-info-value" x="220" y="81" textAnchor="end">{activeSessionCount}</text><text className="topology-info-small" x="14" y="108">{simulated ? 'Development simulator data' : devices.length ? 'Snapshot-reported devices' : 'Downstream inventory not reported'}</text></g>
      {switchDevice && <path className={`topology-link topology-link--${uplinkInterface?.state ?? 'unknown'}`} d="M600 344 V405"/>}
      {switchDevice && <NetworkDeviceNode device={switchDevice} x={595} y={430} selected={selectedDevice === switchDevice.id} onSelect={() => { setSelectedInterface(null); setSelectedDevice(switchDevice.id) }}/>} 
      {accessPoints.map((device, index) => { const x = 320 + index * 370; const path = `M595 455 V${485 + index * 2} H${x} V505`; return <g key={device.id}><path className={`topology-link topology-link--${device.status === 'online' ? 'connected' : device.status === 'offline' ? 'disconnected' : 'unknown'}`} d={path}/>{(device.rxRateBps ?? 0) > 0 && <path className="topology-traffic-pulse topology-traffic-pulse--down" d={path}/>} {(device.txRateBps ?? 0) > 0 && <path className="topology-traffic-pulse topology-traffic-pulse--up" d={path}/>}<NetworkDeviceNode device={device} x={x} y={535} selected={selectedDevice === device.id} onSelect={() => { setSelectedInterface(null); setSelectedWan(false); setSelectedRouter(false); setSelectedDevice(device.id) }}/></g> })}
      {clients.map((device, index) => { const x = 470 + index * (360 / Math.max(1, clients.length - 1)); const parentAp = accessPoints.find((ap) => ap.id === device.parentDeviceId) ?? accessPoints[0]; const parentX = parentAp ? 320 + accessPoints.indexOf(parentAp) * 370 : 595; const path = `M${parentX} 565 V602 H${x} V620`; return <g key={device.id}><path className={`topology-link topology-link--${device.status === 'online' ? 'connected' : device.status === 'offline' ? 'disconnected' : 'unknown'}`} d={path}/>{(device.rxRateBps ?? 0) > 0 && <path className="topology-traffic-pulse topology-traffic-pulse--down" d={path}/>} {(device.txRateBps ?? 0) > 0 && <path className="topology-traffic-pulse topology-traffic-pulse--up" d={path}/>}<NetworkDeviceNode device={device} x={x} y={655} selected={selectedDevice === device.id} onSelect={() => { setSelectedInterface(null); setSelectedWan(false); setSelectedRouter(false); setSelectedDevice(device.id) }}/></g> })}
      <g className="topology-legend"><circle cx="28" cy="720" r="5" className="topology-led on"/><text x="41" y="724">Online</text><circle cx="114" cy="720" r="5" className="topology-led unknown"/><text x="127" y="724">Unknown / no telemetry</text><path className="topology-traffic-legend" d="M310 720h45"/><text x="364" y="724">Traffic pulse</text><text x="1170" y="724" textAnchor="end">{simulated ? 'SIMULATED DATA' : 'LIVE / CACHED TELEMETRY'}</text></g>
    </svg></div>
    {selectedPort && <aside className="router-topology-detail" role="region" aria-label={`${selectedPort.name} interface details`}><header><div><span>INTERFACE DETAILS</span><h3>{selectedPort.name}</h3></div><button type="button" aria-label="Close interface details" onClick={() => setSelectedInterface(null)}><X size={16}/></button></header><dl>{[['Type',selectedPort.type],['MAC',selectedPort.macAddress ?? 'Not reported'],['IP addresses',selectedPort.ipAddresses.join(', ') || 'Not reported'],['Link',selectedPort.state],['Administrative state',selectedPort.adminEnabled === null ? 'Unknown' : selectedPort.adminEnabled ? 'Enabled' : 'Disabled'],['Running',selectedPort.running === null ? 'Unknown' : selectedPort.running ? 'Yes' : 'No'],['Negotiated speed',selectedPort.speedMbps === null ? 'Not reported' : `${selectedPort.speedMbps} Mbps`],['Duplex',selectedPort.duplex ?? 'Not reported'],['Upload / TX',bytesPerSecond(selectedPort.txRateBps)],['Download / RX',bytesPerSecond(selectedPort.rxRateBps)],['TX bytes',selectedPort.txBytes?.toLocaleString() ?? 'Not reported'],['RX bytes',selectedPort.rxBytes?.toLocaleString() ?? 'Not reported'],['TX / RX packets',`${selectedPort.txPackets?.toLocaleString() ?? '—'} / ${selectedPort.rxPackets?.toLocaleString() ?? '—'}`],['Errors / drops',`${(selectedPort.rxErrors ?? 0) + (selectedPort.txErrors ?? 0)} / ${(selectedPort.rxDrops ?? 0) + (selectedPort.txDrops ?? 0)}`],['Updated',selectedPort.updatedAt ? new Date(selectedPort.updatedAt).toLocaleString() : 'Not reported']].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>{simulated && <div className="router-topology-detail-actions"><button type="button" onClick={() => onSimulationAction?.(selectedPort.adminEnabled === false ? 'interface-enable' : 'interface-disable', selectedPort.name)}>{selectedPort.adminEnabled === false ? 'Enable interface' : 'Disable interface'}</button><button type="button" onClick={() => onSimulationAction?.(selectedPort.state === 'disconnected' ? 'port-connect' : 'port-disconnect', selectedPort.name)}>{selectedPort.state === 'disconnected' ? 'Restore link' : 'Disconnect link'}</button></div>}</aside>}
    {selectedNetworkDevice && <aside className="router-topology-detail" role="region" aria-label={`${selectedNetworkDevice.name} device details`}><header><div><span>NETWORK DEVICE</span><h3>{selectedNetworkDevice.name}</h3></div><button type="button" aria-label="Close device details" onClick={() => setSelectedDevice(null)}><X size={16}/></button></header><dl>{[['Type',selectedNetworkDevice.type],['Status',selectedNetworkDevice.status],['IP address',selectedNetworkDevice.ipAddress ?? 'Not reported'],['MAC address',selectedNetworkDevice.macAddress ?? 'Not reported'],['Parent interface',selectedNetworkDevice.parentInterfaceName ?? 'Not reported'],['SSID',selectedNetworkDevice.ssid ?? 'Not reported'],['Band',selectedNetworkDevice.band ?? 'Not reported'],['Connected clients',selectedNetworkDevice.clientCount ?? 'Not reported'],['Upload',bytesPerSecond(selectedNetworkDevice.txRateBps ?? null)],['Download',bytesPerSecond(selectedNetworkDevice.rxRateBps ?? null)]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>{simulated && <div className="router-topology-detail-actions"><button type="button" onClick={() => onSimulationAction?.(selectedNetworkDevice.status === 'online' ? 'device-disconnect' : 'device-connect', selectedNetworkDevice.id)}>{selectedNetworkDevice.status === 'online' ? 'Disconnect device' : 'Reconnect device'}</button></div>}</aside>}
    {selectedWan && <aside className="router-topology-detail" role="region" aria-label="WAN interface details"><header><div><span>INTERNET / WAN</span><h3>{String(wanInfo.interfaceName ?? wanInterface?.name ?? 'WAN')}</h3></div><button type="button" aria-label="Close WAN details" onClick={() => setSelectedWan(false)}><X size={16}/></button></header><dl>{[['Connection',wanStatus],['WAN IP',wanInfo.ipAddress ?? (wanInterface?.ipAddresses.join(', ') || 'Not reported')],['Gateway',wanInfo.gateway ?? 'Not reported'],['DNS',Array.isArray(wanInfo.dns) ? wanInfo.dns.join(', ') : 'Not reported'],['Upload / TX',bytesPerSecond(nullableNumber(wanInfo.uploadBps) ?? wanInterface?.txRateBps ?? null)],['Download / RX',bytesPerSecond(nullableNumber(wanInfo.downloadBps) ?? wanInterface?.rxRateBps ?? null)],['Last connectivity check',wanInfo.checkedAt ?? 'Not reported']].map(([label,value])=><div key={String(label)}><dt>{String(label)}</dt><dd>{String(value)}</dd></div>)}</dl></aside>}
    {selectedRouter && <aside className="router-topology-detail" role="region" aria-label="Router hardware details"><header><div><span>ROUTER DETAILS</span><h3>{String(router.name ?? router.identity ?? 'MikroTik router')}</h3></div><button type="button" aria-label="Close router details" onClick={() => setSelectedRouter(false)}><X size={16}/></button></header><dl>{[['Model',router.model ?? 'Not reported'],['Identity',router.identity ?? 'Not reported'],['Board',router.boardName ?? router['board-name'] ?? 'Not reported'],['RouterOS',router.routerosVersion ?? 'Not reported'],['Uptime',uptime === null ? 'Not reported' : `${Math.floor(uptime / 86400)}d ${Math.floor((uptime % 86400) / 3600)}h`],['CPU',cpu === null ? 'Not reported' : `${cpu}%`],['Memory',memory === null ? 'Not reported' : `${memory}%`],['Connection',online ? 'Online' : 'Offline'],['Last communication',router.lastSeenAt ?? 'Not reported']].map(([label,value])=><div key={String(label)}><dt>{String(label)}</dt><dd>{String(value)}</dd></div>)}</dl></aside>}
    {!downstream.length && <p className="router-topology-empty"><AlertTriangle size={15}/>No switch, access point, or client topology has been reported for this router.</p>}
  </section>
}

export function normalizeRouterDevices(snapshot: unknown): RouterTopologyDevice[] {
  const root = asRecord(snapshot)
  const payload = asRecord(root.payload ?? root)
  const network = asRecord(payload.network)
  const raw = firstValue(payload, 'devices', 'networkDevices', 'nodes') ?? firstValue(network, 'devices', 'nodes')
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item, index): RouterTopologyDevice[] => {
    const row = asRecord(item)
    const rawType = String(firstValue(row, 'deviceType', 'type', 'kind') ?? 'other').toLowerCase().replace(/[_ ]/g, '-')
    const type: RouterTopologyDevice['type'] = /switch/.test(rawType) ? 'switch' : /access-point|accesspoint|wireless-ap|ap$/.test(rawType) ? 'access-point' : /laptop|notebook/.test(rawType) ? 'laptop' : /phone|mobile|smartphone/.test(rawType) ? 'smartphone' : /desktop|computer|pc/.test(rawType) ? 'desktop' : /tablet/.test(rawType) ? 'tablet' : 'other'
    const rawStatus = String(firstValue(row, 'status', 'connectionStatus') ?? '').toLowerCase()
    const status: RouterTopologyDevice['status'] = rawStatus === 'online' || rawStatus === 'active' ? 'online' : rawStatus === 'offline' || rawStatus === 'disconnected' ? 'offline' : 'unknown'
    const id = nullableText(firstValue(row, 'id', 'macAddress', 'mac-address')) ?? `${type}-${index + 1}`
    return [{
      id,
      name: nullableText(firstValue(row, 'name', 'identity', 'hostname')) ?? `${type.replace('-', ' ')} ${index + 1}`,
      type,
      status,
      ipAddress: nullableText(firstValue(row, 'ipAddress', 'address', 'ip-address')),
      macAddress: nullableText(firstValue(row, 'macAddress', 'mac-address', 'mac')),
      parentInterfaceName: nullableText(firstValue(row, 'parentInterfaceName', 'interface', 'interfaceName')),
      parentDeviceId: nullableText(firstValue(row, 'parentDeviceId', 'parentId', 'uplinkDeviceId')),
      ssid: nullableText(firstValue(row, 'ssid', 'wirelessName')),
      band: nullableText(firstValue(row, 'band', 'frequencyBand')),
      clientCount: nullableNumber(firstValue(row, 'clientCount', 'connectedClients', 'activeUsers')),
      rxRateBps: nullableNumber(firstValue(row, 'rxRateBps', 'downloadBps')),
      txRateBps: nullableNumber(firstValue(row, 'txRateBps', 'uploadBps')),
    }]
  })
}

export function deriveInterfaceRates(interfaces: RouterInterfaceInfo[], previous: Map<string, InterfaceCounterSample>, sampledAt = Date.now()): RouterInterfaceInfo[] {
  return interfaces.map((item) => {
    const prior = previous.get(item.name)
    const elapsedSeconds = prior ? (sampledAt - prior.sampledAt) / 1000 : 0
    const rate = (current: number | null, old: number | null, reported: number | null) => {
      if (reported !== null) return reported
      if (current === null || old === null || elapsedSeconds <= 0 || current < old) return null
      return Math.round((current - old) / elapsedSeconds)
    }
    previous.set(item.name, { rxBytes: item.rxBytes, txBytes: item.txBytes, sampledAt })
    return { ...item, rxRateBps: rate(item.rxBytes, prior?.rxBytes ?? null, item.rxRateBps), txRateBps: rate(item.txBytes, prior?.txBytes ?? null, item.txRateBps) }
  })
}