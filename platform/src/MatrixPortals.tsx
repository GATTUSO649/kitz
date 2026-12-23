import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Activity, Bell, Building2, CircleHelp, CreditCard, LayoutDashboard, LogOut, MapPin, Menu, Package, Router, Settings, TicketCheck, Users, Wifi, BarChart3, ReceiptText, ShieldCheck, X, Download, RefreshCw, Bolt, Eye, Network, Plug } from 'lucide-react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { marketplaceFetch } from './api'
import { routerosChapResponse } from './routeros-chap'
import { SiteImage } from './SiteImages'
import './network-discovery.css'
import './matrix-router-management.css'

type MatrixSession = { accountId: string; name: string; email: string; role: string; businessId: string | null; businessName: string | null; businessStatus: string | null }

const routerSubpages = [
  ['router-overview', 'Router Overview'], ['router-registration', 'Router Registration'], ['network-discovery', 'Network Discovery'], ['router-details', 'Router Details'], ['hotspot-management', 'Hotspot Management'], ['client-management', 'Client Management'], ['connector-management', 'Connector Management'], ['router-configuration', 'Router Configuration'], ['traffic-monitoring', 'Traffic Monitoring'], ['security-access', 'Security & Access'], ['logs-events', 'Logs & Events'],
] as const

const ownerModules = [
  ['dashboard', 'Dashboard', LayoutDashboard], ['subscription', 'My Subscription', CreditCard], ['business', 'My Business', Building2], ['routers', 'Router Management', Router], ['portal', 'Captive Portal', Wifi], ['packages', 'Hotspot Packages', Package], ['customers', 'Paying Customers', Users], ['sessions', 'Live Sessions', Activity], ['vouchers', 'Vouchers', TicketCheck], ['payments', 'Payments', ReceiptText], ['locations', 'Locations', MapPin], ['reports', 'Reports & Analytics', BarChart3], ['staff', 'Staff Management', Users], ['notifications', 'Notifications', Bell], ['settings', 'Settings', Settings], ['support', 'Help & Support', CircleHelp],
] as const

async function matrixFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await marketplaceFetch(path, { credentials: 'include', ...init })
  const payload = await response.json().catch(() => ({})) as { data?: T; error?: { message?: string } }
  if (!response.ok) throw new Error(payload.error?.message ?? 'MATRIX request failed.')
  return payload.data as T
}

function MatrixPortalShell({ admin = false, staff = false, children }: { admin?: boolean; staff?: boolean; children: (active: string, session: MatrixSession | null) => ReactNode }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const [session, setSession] = useState<MatrixSession | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const routerSubpageMatch = location.pathname.match(/\/router\/([^/]+)/)
  const active = routerSubpageMatch ? routerSubpageMatch[1] : (/network-discovery|router-detection/.test(location.pathname) ? 'detection' : (searchParams.get('section') ?? 'dashboard'))
  const hideRouterManagementTitle = !admin && !staff && (active === 'routers' || active.startsWith('router-') || active === 'network-discovery' || active === 'hotspot-management' || active === 'client-management' || active === 'connector-management' || active === 'router-configuration' || active === 'traffic-monitoring' || active === 'security-access' || active === 'logs-events')

  useEffect(() => {
    if (admin) {
      matrixFetch<any>('/api/v1/admin/marketplace/session').then((central) => setSession({ accountId: central.id, name: central.fullName ?? central.email, email: central.email, role: 'platform_admin', businessId: null, businessName: 'MATRIXX', businessStatus: 'active' })).catch(() => navigate('/admin/access')).finally(() => setLoading(false))
      return
    }
    matrixFetch<MatrixSession>('/api/v1/matrix/auth/me').then(setSession).catch(() => navigate('/matrix-login')).finally(() => setLoading(false))
  }, [navigate, admin])

  async function logout() {
    await matrixFetch('/api/v1/matrix/auth/logout', { method: 'POST' }).catch(() => undefined)
    navigate('/matrix-login')
  }

  const staffModules = [['dashboard', 'Dashboard', LayoutDashboard], ['payments', 'Payments', ReceiptText], ['customers', 'Customers', Users], ['sessions', 'Sessions', Activity], ['routers', 'Router Status', Router], ['notifications', 'Notifications', Bell], ['support', 'Support', CircleHelp]] as const
  const modules = admin
    ? [['dashboard', 'Dashboard', LayoutDashboard], ['businesses', 'Businesses', Building2], ['approvals', 'Business Approvals', ShieldCheck], ['subscriptions', 'Subscriptions', CreditCard], ['payments', 'Subscription Payments', ReceiptText], ['routers', 'Router Monitoring', Router], ['transactions', 'Platform Transactions', ReceiptText], ['analytics', 'Revenue Analytics', BarChart3], ['staff', 'Staff & Administrators', Users], ['notifications', 'Notifications', Bell], ['audit', 'Audit Logs', Activity], ['security', 'Security Centre', ShieldCheck], ['support', 'Support Management', CircleHelp], ['settings', 'Platform Settings', Settings]] as const
    : staff ? staffModules : ownerModules

  const portalLabel = admin ? 'MATRIX SUPER ADMIN' : staff ? 'MATRIX STAFF' : 'MATRIX PLATFORM'
  const sectionLabel = admin ? 'PLATFORM ADMINISTRATION' : staff ? 'BUSINESS STAFF' : 'BUSINESS MANAGEMENT'
  return <main className="rental-seller-portal matrix-owner-portal">
    <header className="rental-seller-header">
      <button className="rental-seller-menu-toggle" type="button" aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={menuOpen} aria-controls="matrix-portal-navigation" onClick={() => setMenuOpen((open) => !open)}><Menu className="menu-open-icon" size={20} /><X className="menu-close-icon" size={20} /></button>
      <Link className="rental-seller-brand" to="/" aria-label="MATRIX home"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /><span>{portalLabel}</span></Link>
      <div className="rental-seller-header-actions"><button type="button" aria-label="Notifications"><Bell size={18} /></button><button type="button" onClick={() => void logout()} aria-label="Logout"><LogOut size={18} /></button></div>
    </header>
    <div className="rental-seller-layout">
      {menuOpen && <button className="rental-seller-menu-backdrop" type="button" aria-label="Close navigation menu" onClick={() => setMenuOpen(false)} />}
      <aside className={`rental-seller-sidebar${menuOpen ? ' is-open' : ''}`} id="matrix-portal-navigation"><span className="rental-seller-section-label">{sectionLabel}</span><nav aria-label="MATRIX portal navigation">{modules.map(([id, label, Icon]) => <div className="matrix-router-nav-group" key={id}><button type="button" key={id} className={active === id || (id === 'routers' && active.startsWith('router-')) ? 'active' : ''} onClick={() => { setMenuOpen(false); const base = admin ? '/matrix-admin' : staff ? '/matrix-staff' : '/matrix-portal'; if (id === 'routers') navigate(`${base}/router/connector-management`); else navigate(`${base}?section=${encodeURIComponent(id)}`) }}><Icon size={17} /><span>{label}</span></button>{id === 'routers' && <div className="matrix-router-subnav">{routerSubpages.map(([subId, subLabel]) => <button type="button" key={subId} className={active === subId ? 'active' : ''} onClick={() => { setMenuOpen(false); const base = admin ? '/matrix-admin' : staff ? '/matrix-staff' : '/matrix-portal'; navigate(`${base}/router/${subId}`) }}><span>{subLabel}</span></button>)}</div>}</div>)}</nav><div className="rental-seller-sidebar-footer"><ShieldCheck size={16} /><span>{admin ? 'Super Admin account' : staff ? 'Authorized staff account' : 'Business owner account'}</span></div></aside>
      <section className="rental-seller-main">
        {!hideRouterManagementTitle && <div className="rental-seller-title"><div><span>{portalLabel}</span><h1>{admin ? 'Super Admin Dashboard' : staff ? 'Staff Dashboard' : 'Business Portal'}</h1></div></div>}
        {loading ? <div className="rental-loading">Loading MATRIX PLATFORM...</div> : children(active, session)}
      </section>
    </div>
  </main>
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return <div className="matrix-empty-state"><div><Wifi size={26} /></div><h3>{title}</h3><p>{text}</p></div>
}


export function _MatrixRouterManagementLegacy({ subpage }: { subpage: string }) {
  const navigate = useNavigate()
  const [routers, setRouters] = useState<any[]>([])
  const [sessions, setSessions] = useState<any[]>([])
  const [overview, setOverview] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [refreshNonce, setRefreshNonce] = useState(0)

  useEffect(() => {
    setLoading(true)
    setError('')
    Promise.all([matrixFetch<any>('/api/v1/matrix/router-overview'), matrixFetch<any[]>('/api/v1/matrix/sessions')])
      .then(([data, sessionData]) => { setRouters(data.routers ?? []); setSessions(sessionData); setOverview(data) })
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Router data unavailable.'))
      .finally(() => setLoading(false))
  }, [subpage, refreshNonce])

  if (loading) return <div className="matrix-connector-loading">Loading connector data...</div>
  if (error) return <div className="matrix-connector-error">{error}</div>

  const online = routers.filter((router) => router.status === 'online').length
  const detected = routers.map((router) => ({ name: router.name || 'MikroTik Router', gateway: router.gatewayIp || router.managementAddress || '-', status: router.status }))
  const titleMap: Record<string, string> = { 'router-overview': 'Router Overview', 'router-registration': 'Router Registration', 'network-discovery': 'Network Discovery', 'router-details': 'Router Details', 'hotspot-management': 'Hotspot Management', 'client-management': 'Client Management', 'connector-management': 'Connector Management', 'router-configuration': 'Router Configuration', 'traffic-monitoring': 'Traffic Monitoring', 'security-access': 'Security & Access', 'logs-events': 'Logs & Events' }

  if (subpage !== 'connector-management' && subpage !== 'router-overview') {
    return <section className="matrix-connector-page"><header className="matrix-connector-header"><div className="matrix-connector-title"><div className="matrix-connector-router-icon"><Router size={30} /></div><div><span>MATRIX ROUTER MANAGEMENT</span><h1>{titleMap[subpage]}</h1><p>Live data from registered MikroTik routers and authorized connectors.</p></div></div></header><div className="matrix-subpage-grid"><section className="matrix-connector-panel"><header><h2>Registered Routers</h2><span>{routers.length} devices</span></header><div className="matrix-detected-table"><table><thead><tr><th>Network / Router</th><th>Gateway</th><th>Status</th><th>Action</th></tr></thead><tbody>{routers.map((router) => <tr key={router.id}><td><b>{router.name}</b></td><td>{router.gatewayIp || router.managementAddress || '-'}</td><td><span className={`matrix-status-pill ${router.status === 'online' ? 'online' : 'offline'}`}>{router.status}</span></td><td><button type="button"><Eye size={14} /></button></td></tr>)}</tbody></table></div>{!routers.length && <div className="matrix-connector-empty">No registered routers are available.</div>}</section><section className="matrix-connector-panel"><header><h2>Recent Sessions</h2><span>{sessions.length} records</span></header><div className="matrix-connector-logs">{sessions.slice(0,8).map((session) => <div className="matrix-connector-log-row" key={session.id}><span>{session.startedAt ? new Date(session.startedAt).toLocaleString() : '-'}</span><b>{session.username || 'Unknown client'}</b><span className={`matrix-status-pill ${session.status === 'active' ? 'online' : 'offline'}`}>{session.status}</span></div>)}</div>{!sessions.length && <div className="matrix-connector-empty">No session records have been reported.</div>}</section></div></section>
  }

  const connectorOnline = Boolean(overview?.connectorAvailable)
  const lastSync = overview?.latestSnapshots?.[0]?.collectedAt
  return <section className="matrix-connector-page">
    <header className="matrix-connector-header"><div className="matrix-connector-title"><div className="matrix-connector-router-icon"><Router size={34} /></div><div><span>MATRIX ROUTER MANAGEMENT</span><h1>{subpage === 'router-overview' ? 'Router Overview' : 'MATRIX Connector Management'}</h1><p>{subpage === 'router-overview' ? 'Live router and client status.' : 'Manage your MATRIX Connector for MikroTik router integration'}</p></div></div><button className="matrix-download-button" type="button" onClick={() => window.open('/MATRIX-Connector-1.0.0.msi', '_blank')}><Download size={16} /> Download Connector</button></header>
    <div className="matrix-connector-kpis">
      <article><div className="matrix-kpi-main"><div className="matrix-kpi-icon"><Plug size={22} /></div><div><span>Connector Status</span><b>{connectorOnline ? 'Online' : 'Offline'}</b><small>{connectorOnline ? 'Connected to MATRIX' : 'No active connector'}</small></div></div></article>
      <article><div className="matrix-kpi-icon"><Router size={22} /></div><div><span>Connected Routers</span><b>{online}</b><small>of {routers.length} registered</small><i><em style={{ width: `${routers.length ? (online / routers.length) * 100 : 0}%` }} /></i></div></article>
      <article><div className="matrix-kpi-icon"><Users size={22} /></div><div><span>Synced Data</span><b>{lastSync ? '100%' : '0%'}</b><small>{lastSync ? 'Snapshot available' : 'Waiting for sync'}</small></div></article>
      <article><div className="matrix-kpi-icon clock"><Activity size={22} /></div><div><span>Uptime</span><b>—</b><small>Reported by connector</small></div></article>
      <article><div className="matrix-kpi-icon bars"><BarChart3 size={22} /></div><div><span>Last Sync</span><b>{lastSync ? new Date(lastSync).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Never'}</b><small>{lastSync ? 'Sync reported' : 'No snapshot'}</small></div></article>
    </div>
    <div className="matrix-connector-main-grid">
      <section className="matrix-connector-panel"><header><h2><Settings size={18} /> Connector Information</h2></header><div className="matrix-connector-information"><div className="matrix-laptop"><Router size={48} /><span>✓</span></div><dl><div><dt>Connector Version</dt><dd>1.0.0</dd></div><div><dt>Application Status</dt><dd className="status-green">{connectorOnline ? 'Running' : 'Unavailable'}</dd></div><div><dt>Service Status</dt><dd className="status-green">{connectorOnline ? 'Active' : 'Offline'}</dd></div><div><dt>Machine Name</dt><dd>{overview?.agents?.[0]?.machineName || 'Not reported'}</dd></div><div><dt>Operating System</dt><dd>{overview?.agents?.[0]?.operatingSystem || 'Not reported'}</dd></div><div><dt>Last Heartbeat</dt><dd>{overview?.agents?.[0]?.lastSeenAt ? new Date(overview.agents[0].lastSeenAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Never'}</dd></div></dl></div></section>
      <section className="matrix-connector-panel"><header><h2><Bolt size={18} /> Quick Actions</h2></header><div className="matrix-connector-actions"><button type="button" onClick={() => navigate('/matrix-portal/router/network-discovery')}><Network size={22} /><span>Discover Networks</span></button><button type="button" onClick={() => navigate('/matrix-portal/router/router-registration')}><Router size={22} /><span>Register Router</span></button><button type="button" onClick={() => setRefreshNonce((value) => value + 1)}><RefreshCw size={22} /><span>Sync Now</span></button><button type="button" onClick={() => navigate('/matrix-portal/router/router-configuration')}><Settings size={22} /><span>Configure Routers</span></button><button type="button" onClick={() => navigate('/matrix-portal/router/logs-events')}><Activity size={22} /><span>View Diagnostics</span></button><button type="button" onClick={() => setRefreshNonce((value) => value + 1)}><RefreshCw size={22} /><span>Restart Connector</span></button></div></section>
    </div>
    <div className="matrix-connector-bottom-grid">
      <section className="matrix-connector-panel"><header><h2><Wifi size={18} /> Detected Networks &amp; Routers</h2><button type="button">View All <span>→</span></button></header><div className="matrix-detected-table"><table><thead><tr><th>Network / Router</th><th>Gateway</th><th>Status</th><th>Action</th></tr></thead><tbody>{detected.map((router) => <tr key={router.gateway}><td>{router.name}</td><td>{router.gateway}</td><td><span className={`matrix-status-pill ${router.status === 'online' ? 'online' : 'offline'}`}>{router.status === 'online' ? 'Available' : 'Offline'}</span></td><td><button type="button"><Eye size={15} /></button></td></tr>)}</tbody></table></div>{!detected.length && <div className="matrix-connector-empty">No detected routers have been reported.</div>}</section>
      <section className="matrix-connector-panel"><header><h2><Activity size={18} /> Connector Logs</h2><button type="button">View All <span>→</span></button></header><div className="matrix-connector-logs">{sessions.slice(0,6).map((session) => <div className="matrix-connector-log-row" key={session.id}><span>{session.startedAt ? new Date(session.startedAt).toLocaleString() : '-'}</span><b>{session.status === 'active' ? 'Client session active' : 'Client session ended'}</b><span className="matrix-status-pill online">Success</span></div>)}</div>{!sessions.length && <div className="matrix-connector-empty">No connector events have been reported.</div>}</section>
      <section className="matrix-connector-panel matrix-health-panel"><header><h2><Activity size={18} /> MATRIX Connector Health</h2></header><div className="matrix-health-gauges"><div><b>{connectorOnline ? '98%' : '0%'}</b><span>Connectivity</span></div><div><b>{online ? '97%' : '0%'}</b><span>Performance</span></div><div><b>100%</b><span>Security</span></div></div></section>
    </div>
  </section>
}

function MatrixRouterManagement({ subpage }: { subpage: string }) {
  const navigate = useNavigate()
  const [routers, setRouters] = useState<any[]>([])
  const [sessions, setSessions] = useState<any[]>([])
  const [packages, setPackages] = useState<any[]>([])
  const [candidates, setCandidates] = useState<any[]>([])
  const [overview, setOverview] = useState<any>(null)
  const [selectedRouterId, setSelectedRouterId] = useState('')
  const [snapshot, setSnapshot] = useState<any>(null)
  const [commands, setCommands] = useState<any[]>([])
  const [scans, setScans] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [regName, setRegName] = useState('')
  const [regGateway, setRegGateway] = useState('')
  const [pairGateway, setPairGateway] = useState('')
  const [refreshNonce, setRefreshNonce] = useState(0)

  async function refresh() {
    setLoading(true)
    setError('')
    try {
      const [overviewData, routerData, sessionData, packageData, candidateData] = await Promise.all([
        matrixFetch<any>('/api/v1/matrix/router-overview'),
        matrixFetch<any[]>('/api/v1/matrix/routers'),
        matrixFetch<any[]>('/api/v1/matrix/sessions'),
        matrixFetch<any[]>('/api/v1/matrix/packages'),
        matrixFetch<any[]>('/api/v1/matrix/routers/discovered'),
      ])
      setOverview(overviewData)
      setRouters(routerData)
      setSessions(sessionData)
      setPackages(packageData)
      setCandidates(candidateData)
      setSelectedRouterId((current) => current && routerData.some((router) => router.id === current) ? current : routerData[0]?.id ?? '')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Router data unavailable.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void refresh() }, [subpage, refreshNonce])

  useEffect(() => {
    if (!selectedRouterId) { setSnapshot(null); setCommands([]); setScans([]); return }
    let active = true
    Promise.all([
      matrixFetch<any>(`/api/v1/matrix/routers/${encodeURIComponent(selectedRouterId)}/snapshot`).catch(() => null),
      matrixFetch<any[]>(`/api/v1/matrix/routers/${encodeURIComponent(selectedRouterId)}/commands`).catch(() => []),
      matrixFetch<any[]>(`/api/v1/matrix/detections/${encodeURIComponent(selectedRouterId)}/scans`).catch(() => []),
    ]).then(([snapshotData, commandData, scanData]) => {
      if (!active) return
      setSnapshot(snapshotData)
      setCommands(commandData)
      setScans(scanData)
    })
    return () => { active = false }
  }, [selectedRouterId, refreshNonce])

  useEffect(() => { setSearch(''); setStatusFilter('all'); setNotice('') }, [subpage])

  async function registerRouter() {
    if (!regName.trim() || !regGateway.trim()) return
    setBusy(true); setNotice('')
    try {
      await matrixFetch('/api/v1/matrix/routers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: regName.trim(), gateway: regGateway.trim(), connectionMethod: 'agent' }) })
      setRegName(''); setRegGateway(''); setNotice('Router registration submitted.')
      await refresh()
    } catch (reason) { setNotice(reason instanceof Error ? reason.message : 'Router registration failed.') } finally { setBusy(false) }
  }

  async function pairRouter() {
    if (!pairGateway.trim()) return
    setBusy(true); setNotice('')
    try {
      const result = await matrixFetch<{ setupCode: string; router: any }>('/api/v1/matrix/routers/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ gatewayIp: pairGateway.trim(), connectionMethod: 'agent' }) })
      setSelectedRouterId(result.router.id)
      setNotice(`Pairing created. Setup code: ${result.setupCode}`)
      await refresh()
    } catch (reason) { setNotice(reason instanceof Error ? reason.message : 'Router pairing failed.') } finally { setBusy(false) }
  }

  async function confirmCandidate(candidate: any) {
    if (!candidate.registrationEligible) { setNotice('This candidate is not eligible until authenticated RouterOS evidence is available.'); return }
    setBusy(true); setNotice('')
    try {
      await matrixFetch(`/api/v1/matrix/routers/${encodeURIComponent(candidate.routerId)}/confirm-discovery`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: candidate.name, model: candidate.model, routerosVersion: candidate.routerosVersion, managementAddress: candidate.managementAddress, locationId: null }) })
      setNotice('Discovered router confirmed.')
      await refresh()
    } catch (reason) { setNotice(reason instanceof Error ? reason.message : 'Router confirmation failed.') } finally { setBusy(false) }
  }

  async function queueCommand(commandType: 'detection.full' | 'system.restart') {
    if (!selectedRouterId) return
    if (commandType === 'system.restart' && !window.confirm('Restart this physical router now? It will temporarily disconnect.')) return
    setBusy(true); setNotice('')
    try {
      if (commandType === 'detection.full') {
        await matrixFetch(`/api/v1/matrix/detections/${encodeURIComponent(selectedRouterId)}/scans`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scanType: 'full' }) })
        setNotice('Full detection scan queued.')
      } else {
        await matrixFetch(`/api/v1/matrix/routers/${encodeURIComponent(selectedRouterId)}/commands`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ commandType: 'system.restart', payload: {}, confirmed: true }) })
        setNotice('Router restart command queued.')
      }
      setRefreshNonce((value) => value + 1)
    } catch (reason) { setNotice(reason instanceof Error ? reason.message : 'Command could not be queued.') } finally { setBusy(false) }
  }

  async function syncPackage(packageId: string) {
    setBusy(true); setNotice('')
    try { await matrixFetch(`/api/v1/matrix/packages/${encodeURIComponent(packageId)}/sync`, { method: 'POST' }); setNotice('Package synchronization queued.'); await refresh() }
    catch (reason) { setNotice(reason instanceof Error ? reason.message : 'Package synchronization failed.') } finally { setBusy(false) }
  }

  async function disconnectSession(sessionId: string) {
    if (!window.confirm('Disconnect this active client session?')) return
    setBusy(true); setNotice('')
    try { await matrixFetch(`/api/v1/matrix/sessions/${encodeURIComponent(sessionId)}/disconnect`, { method: 'POST' }); setNotice('Session disconnect requested.'); await refresh() }
    catch (reason) { setNotice(reason instanceof Error ? reason.message : 'Session disconnect failed.') } finally { setBusy(false) }
  }

  const titleMap: Record<string, string> = { 'router-overview': 'Router Overview', 'router-registration': 'Router Registration', 'network-discovery': 'Network Discovery', 'router-details': 'Router Details', 'hotspot-management': 'Hotspot Management', 'client-management': 'Client Management', 'connector-management': 'Connector Management', 'router-configuration': 'Router Configuration', 'traffic-monitoring': 'Traffic Monitoring', 'security-access': 'Security & Access', 'logs-events': 'Logs & Events' }
  const matchesSearch = (value: any) => String(value ?? '').toLowerCase().includes(search.toLowerCase())
  const filteredRouters = routers.filter((router) => (statusFilter === 'all' || router.status === statusFilter) && (!search || matchesSearch(`${router.name} ${router.gatewayIp} ${router.managementAddress} ${router.model}`)))
  const filteredSessions = sessions.filter((session) => (statusFilter === 'all' || session.status === statusFilter) && (!search || matchesSearch(`${session.username} ${session.macAddress} ${session.ipAddress} ${session.routerId}`)))
  const filteredPackages = packages.filter((item) => (!search || matchesSearch(`${item.name} ${item.routerProfileName} ${item.syncStatus}`)) && (statusFilter === 'all' || item.status === statusFilter))
  const filteredCandidates = candidates.filter((candidate) => (!search || matchesSearch(`${candidate.name} ${candidate.ipAddress} ${candidate.macAddress} ${candidate.model}`)) && (statusFilter === 'all' || (statusFilter === 'eligible' ? candidate.registrationEligible : candidate.status === statusFilter)))
  const selectedRouter = routers.find((router) => router.id === selectedRouterId) ?? null
  const snapshotPayload = snapshot?.payload ?? {}
  const payloadRouter = snapshotPayload.router ?? snapshotPayload.resource ?? snapshotPayload

  if (loading) return <div className="matrix-connector-loading">Loading router management data...</div>
  if (error) return <div className="matrix-connector-error" role="alert"><div><b>Router data unavailable</b><p>{error}</p><button type="button" onClick={() => setRefreshNonce((value) => value + 1)}>Retry</button></div></div>

  const toolbar = <div className="matrix-subpage-toolbar"><label><span>Search</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search records" /></label><label><span>Filter</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="online">Online</option><option value="offline">Offline</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="eligible">Eligible</option></select></label><button type="button" onClick={() => setRefreshNonce((value) => value + 1)}><RefreshCw size={15} /> Refresh</button></div>

  return <section className="matrix-connector-page">
    <header className="matrix-connector-header"><div className="matrix-connector-title"><div className="matrix-connector-router-icon"><Router size={30} /></div><div><span>MATRIX ROUTER MANAGEMENT</span><h1>{titleMap[subpage] ?? 'Router Management'}</h1><p>Live business-isolated MikroTik and connector data.</p></div></div>{subpage === 'connector-management' && <button className="matrix-download-button" type="button" onClick={() => window.open('/MATRIX-Connector-1.0.0.msi', '_blank')}><Download size={16} /> Download Connector</button>}</header>
    {notice && <div className="matrix-subpage-notice" role="status">{notice}</div>}

    {subpage === 'router-overview' && <>
      <div className="matrix-subpage-kpis"><article><span>Registered Routers</span><b>{overview?.registeredRouters ?? routers.length}</b></article><article><span>Online</span><b>{overview?.onlineRouters ?? routers.filter((router) => router.status === 'online').length}</b></article><article><span>Offline</span><b>{overview?.offlineRouters ?? routers.filter((router) => router.status !== 'online').length}</b></article><article><span>Active Clients</span><b>{overview?.connectedClients ?? sessions.filter((session) => session.status === 'active').length}</b></article></div>
      {toolbar}
      <div className="matrix-subpage-grid"><section className="matrix-connector-panel"><header><h2>Routers</h2><span>{filteredRouters.length}</span></header><div className="matrix-detected-table"><table><thead><tr><th>Name</th><th>Gateway</th><th>Status</th><th>Action</th></tr></thead><tbody>{filteredRouters.map((router) => <tr key={router.id}><td>{router.name}</td><td>{router.gatewayIp || router.managementAddress || '-'}</td><td><span className={`matrix-status-pill ${router.status === 'online' ? 'online' : 'offline'}`}>{router.status}</span></td><td><button type="button" onClick={() => { setSelectedRouterId(router.id); navigate(`../router-details`) }}><Eye size={14} /></button></td></tr>)}</tbody></table></div>{!filteredRouters.length && <EmptyState title="No routers found" text="Adjust the search or register a router." />}</section><section className="matrix-connector-panel"><header><h2>Active Sessions</h2><span>{filteredSessions.length}</span></header><div className="matrix-detected-table"><table><thead><tr><th>Username</th><th>IP Address</th><th>Status</th></tr></thead><tbody>{filteredSessions.filter((session) => session.status === 'active').map((session) => <tr key={session.id}><td>{session.username || '-'}</td><td>{session.ipAddress || '-'}</td><td><span className="matrix-status-pill online">active</span></td></tr>)}</tbody></table></div>{!filteredSessions.filter((session) => session.status === 'active').length && <EmptyState title="No active sessions" text="No live hotspot sessions are reported." />}</section></div>
    </>}

    {subpage === 'router-registration' && <>
      {toolbar}
      <div className="matrix-subpage-grid"><section className="matrix-connector-panel"><header><h2>Register Router</h2></header><form className="matrix-form-grid" onSubmit={(event) => { event.preventDefault(); void registerRouter() }}><label>Router name<input value={regName} onChange={(event) => setRegName(event.target.value)} required minLength={2} placeholder="Branch router" /></label><label>Gateway address<input value={regGateway} onChange={(event) => setRegGateway(event.target.value)} required placeholder="192.168.88.1" /></label><button type="submit" disabled={busy || !regName.trim() || !regGateway.trim()}>{busy ? 'Submitting...' : 'Register Router'}</button></form></section><section className="matrix-connector-panel"><header><h2>Pair Connector</h2></header><div className="matrix-form-grid"><label>Gateway address<input value={pairGateway} onChange={(event) => setPairGateway(event.target.value)} placeholder="192.168.88.1" /></label><button type="button" disabled={busy || !pairGateway.trim()} onClick={() => void pairRouter()}>{busy ? 'Pairing...' : 'Generate Pairing Code'}</button></div></section></div>
      <section className="matrix-connector-panel"><header><h2>Registered Routers</h2><span>{filteredRouters.length}</span></header><div className="matrix-detected-table"><table><thead><tr><th>Name</th><th>Gateway</th><th>Status</th></tr></thead><tbody>{filteredRouters.map((router) => <tr key={router.id}><td>{router.name}</td><td>{router.gatewayIp || router.managementAddress || '-'}</td><td>{router.status}</td></tr>)}</tbody></table></div>{!filteredRouters.length && <EmptyState title="No registered routers" text="Create the first router registration above." />}</section>
    </>}

    {subpage === 'network-discovery' && <>
      {toolbar}
      <section className="matrix-connector-panel"><header><h2>Discovered Routers</h2><span>{filteredCandidates.length}</span></header><div className="matrix-detected-table"><table><thead><tr><th>Identity</th><th>IP / MAC</th><th>Model</th><th>Evidence</th><th>Action</th></tr></thead><tbody>{filteredCandidates.map((candidate) => <tr key={candidate.candidateId}><td><b>{candidate.name}</b></td><td>{candidate.ipAddress || '-'}<br /><small>{candidate.macAddress || '-'}</small></td><td>{candidate.model || '-'}</td><td>{candidate.source || '-'} / {candidate.registrationEligible ? 'eligible' : 'pending evidence'}</td><td><button type="button" disabled={busy || !candidate.registrationEligible} onClick={() => void confirmCandidate(candidate)}>Confirm</button></td></tr>)}</tbody></table></div>{!filteredCandidates.length && <EmptyState title="No discovered devices" text="No authenticated discovery evidence is currently available." />}</section>
    </>}

    {subpage === 'router-details' && <>
      {toolbar}
      <div className="matrix-subpage-grid"><section className="matrix-connector-panel"><header><h2>Router Selection</h2></header><div className="matrix-form-grid"><label>Registered router<select value={selectedRouterId} onChange={(event) => setSelectedRouterId(event.target.value)}><option value="">Select router</option>{routers.map((router) => <option key={router.id} value={router.id}>{router.name}</option>)}</select></label></div>{selectedRouter && <dl className="matrix-detail-list"><div><dt>Status</dt><dd>{selectedRouter.status}</dd></div><div><dt>Gateway</dt><dd>{selectedRouter.gatewayIp || '-'}</dd></div><div><dt>Management</dt><dd>{selectedRouter.managementAddress || '-'}</dd></div><div><dt>Model</dt><dd>{selectedRouter.model || '-'}</dd></div><div><dt>RouterOS</dt><dd>{selectedRouter.routerosVersion || '-'}</dd></div><div><dt>Last seen</dt><dd>{selectedRouter.lastSeenAt ? new Date(selectedRouter.lastSeenAt).toLocaleString() : 'Not reported'}</dd></div></dl>}</section><section className="matrix-connector-panel"><header><h2>Commands</h2></header><div className="matrix-action-row"><button type="button" disabled={busy || !selectedRouterId || selectedRouter?.status !== 'online'} onClick={() => void queueCommand('detection.full')}>Run Full Detection</button><button className="danger" type="button" disabled={busy || !selectedRouterId || selectedRouter?.status !== 'online'} onClick={() => void queueCommand('system.restart')}>Restart Router</button></div><div className="matrix-detected-table"><table><thead><tr><th>Command</th><th>Status</th><th>Queued</th></tr></thead><tbody>{commands.map((command) => <tr key={command.id}><td>{command.commandType}</td><td>{command.status}</td><td>{command.queuedAt ? new Date(command.queuedAt).toLocaleString() : '-'}</td></tr>)}</tbody></table></div>{!commands.length && <EmptyState title="No commands" text="No commands have been queued for this router." />}</section></div>
      <section className="matrix-connector-panel"><header><h2>Latest Snapshot</h2><span>{snapshot?.collectedAt ? new Date(snapshot.collectedAt).toLocaleString() : 'Not reported'}</span></header>{snapshot ? <pre className="matrix-json-view">{JSON.stringify(payloadRouter, null, 2)}</pre> : <EmptyState title="No snapshot" text="The connector has not reported a router snapshot." />}</section>
    </>}

    {subpage === 'hotspot-management' && <>
      {toolbar}
      <section className="matrix-connector-panel"><header><h2>Hotspot Packages</h2><span>{filteredPackages.length}</span></header><div className="matrix-detected-table"><table><thead><tr><th>Name</th><th>Price</th><th>Duration</th><th>Profile</th><th>Status</th><th>Action</th></tr></thead><tbody>{filteredPackages.map((item) => <tr key={item.id}><td>{item.name}</td><td>{item.priceKes != null ? `KES ${item.priceKes}` : '-'}</td><td>{item.durationSeconds != null ? `${item.durationSeconds}s` : '-'}</td><td>{item.routerProfileName || '-'}</td><td>{item.syncStatus || item.status}</td><td><button type="button" disabled={busy || !item.routerId} onClick={() => void syncPackage(item.id)}>Sync</button></td></tr>)}</tbody></table></div>{!filteredPackages.length && <EmptyState title="No hotspot packages" text="No hotspot packages are available for this business." />}</section>
    </>}

    {subpage === 'client-management' && <>
      {toolbar}
      <section className="matrix-connector-panel"><header><h2>Client Sessions</h2><span>{filteredSessions.length}</span></header><div className="matrix-detected-table"><table><thead><tr><th>Username</th><th>IP / MAC</th><th>Started</th><th>Status</th><th>Action</th></tr></thead><tbody>{filteredSessions.map((session) => <tr key={session.id}><td>{session.username || '-'}</td><td>{session.ipAddress || '-'}<br /><small>{session.macAddress || '-'}</small></td><td>{session.startedAt ? new Date(session.startedAt).toLocaleString() : '-'}</td><td>{session.status}</td><td><button type="button" disabled={busy || !['active','disconnect_pending'].includes(session.status) || session.status === 'disconnect_pending'} onClick={() => void disconnectSession(session.id)}>Disconnect</button></td></tr>)}</tbody></table></div>{!filteredSessions.length && <EmptyState title="No client sessions" text="No HotSpot client sessions have been reported." />}</section>
    </>}

    {subpage === 'connector-management' && <>
      <div className="matrix-subpage-kpis"><article><span>Connector</span><b>{overview?.connectorAvailable ? 'Available' : 'Unavailable'}</b></article><article><span>Connected Routers</span><b>{overview?.onlineRouters ?? 0}</b></article><article><span>Registered Routers</span><b>{overview?.registeredRouters ?? routers.length}</b></article><article><span>Latest Snapshot</span><b>{overview?.latestSnapshots?.[0]?.collectedAt ? new Date(overview.latestSnapshots[0].collectedAt).toLocaleString() : 'Never'}</b></article></div>
      {toolbar}
      <section className="matrix-connector-panel"><header><h2>Connector Records</h2></header><div className="matrix-detected-table"><table><thead><tr><th>Agent / Router</th><th>Status</th><th>Last Seen</th><th>Action</th></tr></thead><tbody>{filteredRouters.map((router) => { const agent = overview?.agents?.find((item: any) => item.routerId === router.id); return <tr key={router.id}><td>{router.name}</td><td>{agent?.status || 'not reported'}</td><td>{agent?.lastSeenAt ? new Date(agent.lastSeenAt).toLocaleString() : 'Never'}</td><td><button type="button" onClick={() => { setSelectedRouterId(router.id); navigate(`../router-details`) }}>Details</button></td></tr> })}</tbody></table></div>{!filteredRouters.length && <EmptyState title="No connector records" text="Pair and register a connector to see router records." />}</section>
    </>}

    {subpage === 'router-configuration' && <>
      {toolbar}
      <div className="matrix-subpage-grid"><section className="matrix-connector-panel"><header><h2>Router Configuration</h2></header><div className="matrix-form-grid"><label>Router<select value={selectedRouterId} onChange={(event) => setSelectedRouterId(event.target.value)}><option value="">Select router</option>{routers.map((router) => <option key={router.id} value={router.id}>{router.name}</option>)}</select></label></div>{snapshot ? <pre className="matrix-json-view">{JSON.stringify(payloadRouter, null, 2)}</pre> : <EmptyState title="No configuration snapshot" text="A connector snapshot is required before configuration data can be shown." />}</section><section className="matrix-connector-panel"><header><h2>Supported Actions</h2></header><div className="matrix-action-row"><button type="button" disabled={busy || !selectedRouterId || selectedRouter?.status !== 'online'} onClick={() => void queueCommand('detection.full')}>Run Detection</button><button className="danger" type="button" disabled={busy || !selectedRouterId || selectedRouter?.status !== 'online'} onClick={() => void queueCommand('system.restart')}>Restart</button></div></section></div>
    </>}

    {subpage === 'traffic-monitoring' && <>
      {toolbar}
      <section className="matrix-connector-panel"><header><h2><Activity size={18} /> Traffic and Sessions</h2><span>{filteredSessions.length} sessions</span></header><div className="matrix-detected-table"><table><thead><tr><th>Username</th><th>IP Address</th><th>Bytes In</th><th>Bytes Out</th><th>Status</th></tr></thead><tbody>{filteredSessions.map((session) => <tr key={session.id}><td>{session.username || '-'}</td><td>{session.ipAddress || '-'}</td><td>{session.bytesIn != null ? String(session.bytesIn) : '-'}</td><td>{session.bytesOut != null ? String(session.bytesOut) : '-'}</td><td>{session.status}</td></tr>)}</tbody></table></div>{!filteredSessions.length && <EmptyState title="No traffic records" text="No session traffic is reported by the connector." />}</section>
      <section className="matrix-connector-panel"><header><h2>Snapshot Traffic Fields</h2></header>{snapshot ? <pre className="matrix-json-view">{JSON.stringify(snapshotPayload.interfaces ?? snapshotPayload.traffic ?? snapshotPayload, null, 2)}</pre> : <EmptyState title="No traffic snapshot" text="Select a router and wait for a snapshot." />}</section>
    </>}

    {subpage === 'security-access' && <>
      {toolbar}
      <div className="matrix-subpage-grid"><section className="matrix-connector-panel"><header><h2>Router Security</h2></header>{snapshot ? <pre className="matrix-json-view">{JSON.stringify(snapshotPayload.security ?? snapshotPayload.firewall ?? payloadRouter, null, 2)}</pre> : <EmptyState title="No security snapshot" text="No authenticated security data is available." />}</section><section className="matrix-connector-panel"><header><h2>Session Access</h2></header><div className="matrix-detected-table"><table><thead><tr><th>Username</th><th>Status</th><th>Action</th></tr></thead><tbody>{filteredSessions.filter((session) => session.status === 'active').map((session) => <tr key={session.id}><td>{session.username || '-'}</td><td>{session.status}</td><td><button type="button" onClick={() => void disconnectSession(session.id)}>Disconnect</button></td></tr>)}</tbody></table></div>{!filteredSessions.some((session) => session.status === 'active') && <EmptyState title="No active access" text="No active client sessions require access action." />}</section></div>
    </>}

    {subpage === 'logs-events' && <>
      {toolbar}
      <div className="matrix-subpage-grid"><section className="matrix-connector-panel"><header><h2>Commands and Detection Events</h2><span>{commands.length + scans.length}</span></header><div className="matrix-detected-table"><table><thead><tr><th>Type</th><th>Status</th><th>Time</th></tr></thead><tbody>{[...commands.map((command) => ({ id: command.id, type: command.commandType, status: command.status, time: command.queuedAt })), ...scans.map((scan) => ({ id: scan.id, type: `detection.${scan.scanType}`, status: scan.status, time: scan.createdAt }))].sort((a,b) => new Date(b.time || 0).getTime() - new Date(a.time || 0).getTime()).map((event) => <tr key={event.id}><td>{event.type}</td><td>{event.status}</td><td>{event.time ? new Date(event.time).toLocaleString() : '-'}</td></tr>)}</tbody></table></div>{!commands.length && !scans.length && <EmptyState title="No command or detection events" text="No router events have been recorded." />}</section><section className="matrix-connector-panel"><header><h2>Session Events</h2><span>{filteredSessions.length}</span></header><div className="matrix-detected-table"><table><thead><tr><th>Username</th><th>Status</th><th>Started</th><th>Ended</th></tr></thead><tbody>{filteredSessions.map((session) => <tr key={session.id}><td>{session.username || '-'}</td><td>{session.status}</td><td>{session.startedAt ? new Date(session.startedAt).toLocaleString() : '-'}</td><td>{session.endedAt ? new Date(session.endedAt).toLocaleString() : '-'}</td></tr>)}</tbody></table></div>{!filteredSessions.length && <EmptyState title="No session events" text="No session history is available." />}</section></div>
    </>}
  </section>
}

/*
  const [routers, setRouters] = useState<RouterRecord[]>([])
  const [packages, setPackages] = useState<PackageRecord[]>([])
  const [candidates, setCandidates] = useState<RouterCandidate[]>([])
  const [selectedRouterId, setSelectedRouterId] = useState('')
  const [selectedCandidateId, setSelectedCandidateId] = useState('')
  const [gatewayIp, setGatewayIp] = useState('')
  const [setupCode, setSetupCode] = useState('')
  const [snapshot, setSnapshot] = useState<RouterSnapshot | null>(null)
  const [commands, setCommands] = useState<RouterCommand[]>([])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  async function refresh() {
    const [routerData, packageData, candidateData] = await Promise.all([
      matrixFetch<RouterRecord[]>('/api/v1/matrix/routers'),
      matrixFetch<PackageRecord[]>('/api/v1/matrix/packages'),
      matrixFetch<RouterCandidate[]>('/api/v1/matrix/routers/discovered'),
    ])
    setRouters(routerData)
    setPackages(packageData)
    setCandidates(candidateData)
    setSelectedRouterId((current) => current && routerData.some((router) => router.id === current) ? current : routerData.find((router) => router.status === 'online')?.id ?? routerData[0]?.id ?? '')
  }

  async function loadDetails(routerId: string) {
    const [snapshotData, commandData] = await Promise.all([
      matrixFetch<RouterSnapshot>(`/api/v1/matrix/routers/${encodeURIComponent(routerId)}/snapshot`).catch(() => null),
      matrixFetch<RouterCommand[]>(`/api/v1/matrix/routers/${encodeURIComponent(routerId)}/commands`).catch(() => []),
    ])
    setSnapshot(snapshotData)
    setCommands(commandData)
  }

  useEffect(() => {
    void refresh().catch((error) => setNotice(error instanceof Error ? error.message : 'Router data is unavailable.'))
  }, [])

  useEffect(() => {
    if (!selectedRouterId) {
      setSnapshot(null)
      setCommands([])
      return
    }
    void loadDetails(selectedRouterId).catch(() => {
      setSnapshot(null)
      setCommands([])
    })
  }, [selectedRouterId])

  async function pairRouter() {
    setBusy(true)
    setNotice('')
    try {
      const result = await matrixFetch<{ router: RouterRecord; setupCode: string }>('/api/v1/matrix/routers/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gatewayIp, connectionMethod: 'agent' }),
      })
      setSetupCode(result.setupCode)
      setSelectedRouterId(result.router.id)
      await navigator.clipboard?.writeText(result.setupCode).catch(() => undefined)
      setNotice('Setup code generated and copied. The connector download is not installed; pairing APIs are retained for the replacement connector.')
      await refresh()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Router pairing failed.') } finally { setBusy(false) }
  }

  async function confirmCandidate() {
    const candidate = candidates.find((item) => item.candidateId === selectedCandidateId)
    if (!candidate?.registrationEligible) return
    setBusy(true)
    setNotice('')
    try {
      await matrixFetch(`/api/v1/matrix/routers/${encodeURIComponent(candidate.routerId)}/confirm-discovery`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: candidate.name, model: candidate.model, routerosVersion: candidate.routerosVersion, managementAddress: candidate.managementAddress, locationId: null }),
      })
      setSelectedCandidateId('')
      setNotice('Router registered. The connector is now authorized for live management.')
      await refresh()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Router registration failed.') } finally { setBusy(false) }
  }

  async function queueCommand(commandType: 'detection.full' | 'system.restart') {
    if (!selectedRouterId) return
    if (commandType === 'system.restart' && !window.confirm('Restart this physical router now? It will temporarily disconnect.')) return
    setBusy(true)
    setNotice('')
    try {
      await matrixFetch(`/api/v1/matrix/routers/${encodeURIComponent(selectedRouterId)}/commands`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commandType, payload: {}, ...(commandType === 'system.restart' ? { confirmed: true } : {}) }),
      })
      setNotice(commandType === 'system.restart' ? 'Restart command queued.' : 'Detection command queued.')
      await loadDetails(selectedRouterId)
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Command could not be queued.') } finally { setBusy(false) }
  }

  async function assignPackage(packageId: string, routerId: string) {
    setBusy(true)
    setNotice('')
    try {
      await matrixFetch(`/api/v1/matrix/packages/${encodeURIComponent(packageId)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ routerId: routerId || null }) })
      setNotice('Package assignment saved.')
      await refresh()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Package assignment failed.') } finally { setBusy(false) }
  }

  const selectedRouter = routers.find((router) => router.id === selectedRouterId)
  const routerMetrics = snapshot?.payload?.router
  const directCandidates = candidates.filter((candidate) => candidate.registrationEligible)

  return <section className="matrix-router-onboarding">
    <section className="matrix-router-onboarding__hero"><div><span>MATRIX ROUTER PAIRING</span><h2>Prepare MikroTik router pairing</h2><p>Generate a secure setup code for the replacement connector, then confirm the router identity from authenticated hardware evidence.</p></div><span className="matrix-router-onboarding__hero-badge"><ShieldCheck size={17} /> Authorized hardware only</span></section>
    {notice && <div className="rental-note" role="status">{notice}</div>}
    <div className="matrix-router-steps">
      <article className="matrix-router-step"><span className="matrix-router-step__number">1</span><div><strong>Pair your gateway</strong><span>Enter the private gateway IP shown in your RouterOS network.</span></div></article>
      <article className="matrix-router-step"><span className="matrix-router-step__number">2</span><div><strong>Build the replacement</strong><span>The old connector has been removed and will be rebuilt from scratch.</span></div></article>
      <article className="matrix-router-step"><span className="matrix-router-step__number">3</span><div><strong>Confirm the router</strong><span>When the connector reports the RouterOS identity, confirm it here.</span></div></article>
    </div>
    <div className="matrix-router-connect">
      <section className="matrix-router-connect__form">
        <h3>1. Pair your gateway</h3><p>Use the gateway address that this computer can reach.</p>
        <div className="matrix-router-connect__fields"><input aria-label="Network gateway IP" value={gatewayIp} onChange={(event) => setGatewayIp(event.target.value)} placeholder="192.168.88.1" /><select aria-label="Connection method" value="agent" disabled><option value="agent">MATRIX Agent</option></select></div>
        <button className="matrix-router-connect__submit" type="button" disabled={busy || !gatewayIp.trim()} onClick={() => void pairRouter()}>{busy ? 'Preparing…' : 'Generate setup code'}</button>
        {setupCode && <div className="rental-note"><strong>Setup code</strong><code>{setupCode}</code><button type="button" onClick={() => void navigator.clipboard?.writeText(setupCode)}>Copy code</button></div>}
        <div className="matrix-router-connect__platforms">
          <div className="matrix-router-platform"><Router size={20} /><span><strong>Replacement connector</strong><small>Not installed. Awaiting the new implementation.</small></span></div>
        </div>
      </section>
      <aside className="matrix-router-connect__guide"><h3>2. Replacement status</h3><ol><li>The previous connector was removed.</li><li>Router pairing credentials remain protected by the server.</li><li>A new connector implementation will be added separately.</li></ol></aside>
    </div>
    <section className="matrix-router-command-card"><header className="matrix-router-command-card__header"><h3>3. Confirm discovered RouterOS hardware</h3><span>{directCandidates.length} direct candidate{directCandidates.length === 1 ? '' : 's'}</span></header><div className="matrix-router-command-card__list">{directCandidates.length ? directCandidates.map((candidate) => <button type="button" key={candidate.candidateId} className={`matrix-router-command-row${selectedCandidateId === candidate.candidateId ? ' active' : ''}`} onClick={() => setSelectedCandidateId(candidate.candidateId)}><strong>{candidate.name}</strong><span>{candidate.ipAddress ?? candidate.managementAddress ?? 'RouterOS identity pending'}</span><span>{candidate.model ?? 'MikroTik'}</span></button>) : <p>No directly authenticated router identity is available yet. Complete the connector setup and return here.</p>}</div>{directCandidates.length > 0 && <button type="button" disabled={busy || !selectedCandidateId} onClick={() => void confirmCandidate()}>{busy ? 'Registering…' : 'Register Selected Routers'}</button>}</section>
    <section className="matrix-router-command-card"><header className="matrix-router-command-card__header"><h3>Remote management and live health</h3></header><div className="matrix-router-health-grid">{routers.map((router) => <article className="matrix-router-health-card" key={router.id}><header className="matrix-router-health-card__header"><div><h3>{router.name}</h3><p>{router.gatewayIp ?? router.managementAddress ?? 'Gateway pending'}</p></div><span className={`matrix-router-status ${router.status === 'online' ? 'online' : ''}`}>{router.status}</span></header><div className="matrix-router-health-card__metrics"><div className="matrix-router-health-card__metric"><span>Last communication</span><strong>{router.lastSeenAt ? new Date(router.lastSeenAt).toLocaleString() : 'Never'}</strong></div><div className="matrix-router-health-card__metric"><span>Uptime</span><strong>{formatRouterUptime(routerMetrics?.uptimeSeconds)}</strong></div><div className="matrix-router-health-card__metric"><span>CPU / Memory</span><strong>{routerMetrics?.cpuUsage ?? '-'}% / {routerMetrics?.memoryUsagePercent?.toFixed(0) ?? '-'}%</strong></div></div><div className="matrix-router-health-card__actions"><button type="button" onClick={() => setSelectedRouterId(router.id)}>View details</button><button type="button" disabled={busy || router.status !== 'online'} onClick={() => void queueCommand('detection.full')}>Run detection</button><button type="button" disabled={busy || router.status !== 'online'} onClick={() => void queueCommand('system.restart')}>Restart router</button></div></article>)}</div></section>
    {selectedRouter && <section className="matrix-router-command-card"><header className="matrix-router-command-card__header"><h3>Remote command audit trail · {selectedRouter.name}</h3><button type="button" onClick={() => void loadDetails(selectedRouter.id)}>Refresh</button></header><div className="matrix-router-command-card__list">{commands.length ? commands.map((command) => <div className="matrix-router-command-row" key={command.id}><strong>{command.commandType}</strong><span>{new Date(command.queuedAt).toLocaleString()}</span><span className={`matrix-router-status ${command.status === 'succeeded' ? 'online' : ''}`}>{command.status}</span></div>) : <p>No commands have been queued for this router.</p>}</div></section>}
    {packages.length > 0 && <section className="matrix-router-command-card"><header className="matrix-router-command-card__header"><h3>Assign packages to routers</h3></header><div className="matrix-router-command-card__list">{packages.map((item) => <div className="matrix-router-command-row" key={item.id}><strong>{item.name}</strong><span>KSh {item.priceKes.toLocaleString('en-KE')}</span><select aria-label={`Assign ${item.name}`} value={item.routerId ?? ''} disabled={busy} onChange={(event) => void assignPackage(item.id, event.target.value)}><option value="">Unassigned</option>{routers.map((router) => <option key={router.id} value={router.id}>{router.name}</option>)}</select></div>)}</div></section>}
  </section>
}
*/

type PortalConfig = {
  enabled: boolean
  primaryColor: string
  welcomeMessage?: string | null
  supportPhone?: string | null
  supportEmail?: string | null
  externalLoginUrl?: string | null
  loginMethod: 'hotspot_user' | 'external_url' | 'voucher'
}

function MatrixPortalSettings() {
  const [businessSlug, setBusinessSlug] = useState('')
  const [portalUrl, setPortalUrl] = useState('')
  const [form, setForm] = useState<PortalConfig>({ enabled: false, primaryColor: '#1769aa', loginMethod: 'hotspot_user' })
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    void (async () => {
      try {
        const business = await matrixFetch<{ slug: string }>('/api/v1/matrix/business')
        const config = await matrixFetch<{ portal: PortalConfig; captiveUrl: string }>(`/api/v1/matrix/portal/${encodeURIComponent(business.slug)}/config`)
        setBusinessSlug(business.slug)
        setPortalUrl(config.captiveUrl)
        setForm({ ...config.portal })
      } catch (error) { setNotice(error instanceof Error ? error.message : 'Portal settings are unavailable.') }
    })()
  }, [])

  async function save() {
    if (!businessSlug) return
    setBusy(true)
    setNotice('')
    try {
      const config = await matrixFetch<{ captiveUrl: string }>(`/api/v1/matrix/portal/${encodeURIComponent(businessSlug)}/config`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) })
      setPortalUrl(config.captiveUrl)
      setNotice('Captive portal settings saved.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Portal settings could not be saved.') } finally { setBusy(false) }
  }

  return <section className="rental-shop-profile-panel"><header><span>MATRIX PLATFORM</span><h2>Captive Portal</h2><p>Connect the RouterOS HotSpot login handoff without changing the router configuration.</p></header>{notice && <div className="rental-note" role="status">{notice}</div>}<div className="rental-seller-form"><label>Portal status<select value={String(form.enabled)} onChange={(event) => setForm({ ...form, enabled: event.target.value === 'true' })}><option value="false">Disabled</option><option value="true">Enabled</option></select></label><label>Login method<select value={form.loginMethod} onChange={(event) => setForm({ ...form, loginMethod: event.target.value as PortalConfig['loginMethod'] })}><option value="hotspot_user">HotSpot user</option><option value="voucher">Voucher</option><option value="external_url">External login URL</option></select></label><label>External HotSpot login URL<input type="url" value={form.externalLoginUrl ?? ''} onChange={(event) => setForm({ ...form, externalLoginUrl: event.target.value })} placeholder="https://router.example/login" /></label><label>Welcome message<input value={form.welcomeMessage ?? ''} onChange={(event) => setForm({ ...form, welcomeMessage: event.target.value })} placeholder="Welcome to our Wi-Fi" /></label><label>Support phone<input value={form.supportPhone ?? ''} onChange={(event) => setForm({ ...form, supportPhone: event.target.value })} placeholder="0712 345 678" /></label><label>Support email<input type="email" value={form.supportEmail ?? ''} onChange={(event) => setForm({ ...form, supportEmail: event.target.value })} placeholder="support@example.com" /></label><label>Primary color<input type="color" value={form.primaryColor} onChange={(event) => setForm({ ...form, primaryColor: event.target.value })} /></label><button type="button" disabled={busy || !businessSlug} onClick={() => void save()}>{busy ? 'Saving…' : 'Save portal settings'}</button></div>{portalUrl && <p className="matrix-module-status">Public portal URL: <a href={portalUrl} target="_blank" rel="noreferrer">{portalUrl}</a></p>}</section>
}

type PaymentDashboardRecord = {
  id: string
  status: string
  phone: string
  amountKes: number
  receiptNumber?: string | null
  checkoutRequestId?: string | null
  provisioningStatus: string
  provisioningError?: string | null
  createdAt: string
  updatedAt: string
  businessName?: string | null
  packageName?: string | null
  locationName?: string | null
  customerName?: string | null
  routerName?: string | null
  routerStatus?: string | null
  routerLastSeenAt?: string | null
  activationStatus?: string | null
  hotspotUsername?: string | null
  activationExpiresAt?: string | null
  activationError?: string | null
  deviceMacAddress?: string | null
}

function MatrixPaymentsDashboard() {
  const [payments, setPayments] = useState<PaymentDashboardRecord[]>([])
  const [selected, setSelected] = useState<PaymentDashboardRecord | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  async function refresh() {
    setPayments(await matrixFetch<PaymentDashboardRecord[]>('/api/v1/matrix/payments'))
  }

  useEffect(() => {
    void refresh().catch((error) => setNotice(error instanceof Error ? error.message : 'Payments unavailable.'))
  }, [])

  async function action(payment: PaymentDashboardRecord, operation: 'retry-provisioning' | 'check-router' | 'reconcile') {
    setBusy(true)
    setNotice('')
    try {
      const result = await matrixFetch<{ status?: string; routerStatus?: string; agentStatus?: string }>(`/api/v1/matrix/payments/${encodeURIComponent(payment.id)}/${operation}`, { method: 'POST' })
      if (operation === 'check-router') setNotice(`Router ${result.routerStatus ?? 'unknown'} · connector ${result.agentStatus ?? 'unknown'}`)
      else if (operation === 'retry-provisioning') setNotice(result.status === 'connected' ? 'Internet access is already connected.' : 'Provisioning queued safely. No second payment was created.')
      else setNotice(`Payment reconciled: ${result.status ?? 'updated'}.`)
      await refresh()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Payment action failed.') } finally { setBusy(false) }
  }

  const activeCount = payments.filter((payment) => payment.activationStatus === 'active').length
  const pendingCount = payments.filter((payment) => payment.status === 'succeeded' && payment.activationStatus !== 'active').length
  const expiredCount = payments.filter((payment) => payment.activationStatus === 'expired').length
  const revenue = payments.filter((payment) => payment.status === 'succeeded').reduce((total, payment) => total + payment.amountKes, 0)
  return <section className="rental-shop-profile-panel"><header><span>MATRIX PLATFORM</span><h2>Paying Customers & Internet Activation</h2><p>Verified M-PESA transactions, device authorization and real RouterOS connection status.</p></header>{notice && <div className="rental-note" role="status">{notice}</div>}<div className="matrix-owner-stats"><article><span>Total payments</span><strong>{payments.length}</strong><small>All transaction states</small></article><article><span>Active customers</span><strong>{activeCount}</strong><small>Confirmed HotSpot sessions</small></article><article><span>Pending authorization</span><strong>{pendingCount}</strong><small>Verified payments awaiting router</small></article><article><span>Expired packages</span><strong>{expiredCount}</strong><small>Access ended</small></article><article><span>Total revenue</span><strong>KSh {revenue.toLocaleString('en-KE')}</strong><small>Verified M-PESA only</small></article></div><div className="rental-table-wrap"><table><thead><tr><th>Transaction</th><th>Customer / Device</th><th>Package</th><th>Amount</th><th>Router</th><th>Payment</th><th>Provisioning</th><th>Internet</th><th>Expiry</th><th>Actions</th></tr></thead><tbody>{payments.map((payment) => <tr key={payment.id}><td><b>{payment.receiptNumber ?? payment.checkoutRequestId ?? payment.id.slice(0, 8)}</b><small>{new Date(payment.createdAt).toLocaleString()}</small></td><td>{payment.customerName ?? payment.phone}<small>{payment.phone}</small><small>{payment.deviceMacAddress ? `MAC ${payment.deviceMacAddress}` : 'MAC unavailable'}</small></td><td>{payment.packageName ?? 'Unavailable'}</td><td>KSh {payment.amountKes.toLocaleString('en-KE')}</td><td>{payment.routerName ?? 'No router'}<small>{payment.routerStatus ?? 'missing'}</small></td><td>{payment.status}</td><td>{payment.provisioningStatus}<small>{payment.provisioningError ?? payment.activationError ?? '-'}</small></td><td>{payment.activationStatus ?? 'pending'}<small>{payment.hotspotUsername ? `User ${payment.hotspotUsername}` : '-'}</small></td><td>{payment.activationExpiresAt ? new Date(payment.activationExpiresAt).toLocaleString() : '-'}</td><td><button type="button" disabled={busy} onClick={() => setSelected(payment)}>Details</button><button type="button" disabled={busy} onClick={() => void action(payment, 'check-router')}>Check router</button><button type="button" disabled={busy} onClick={() => void action(payment, 'reconcile')}>Reconcile</button><button type="button" disabled={busy} onClick={() => void action(payment, 'retry-provisioning')}>Retry</button></td></tr>)}</tbody></table></div>{!payments.length && <EmptyState title="No verified payments" text="Successful M-PESA transactions will appear here after Daraja verification." />}{selected && <section className="matrix-router-command-card"><header className="matrix-router-command-card__header"><h3>Transaction details</h3><button type="button" onClick={() => setSelected(null)}>Close</button></header><div className="matrix-router-command-card__list"><div className="matrix-router-command-row"><strong>Reference</strong><span>{selected.receiptNumber ?? selected.checkoutRequestId ?? selected.id}</span></div><div className="matrix-router-command-row"><strong>Business</strong><span>{selected.businessName ?? '-'}</span></div><div className="matrix-router-command-row"><strong>Customer / phone</strong><span>{selected.customerName ?? '-'} / {selected.phone}</span></div><div className="matrix-router-command-row"><strong>Location</strong><span>{selected.locationName ?? '-'}</span></div><div className="matrix-router-command-row"><strong>Router</strong><span>{selected.routerName ?? '-'} · {selected.routerStatus ?? 'missing'}</span></div><div className="matrix-router-command-row"><strong>HotSpot username</strong><span>{selected.hotspotUsername ?? '-'}</span></div><div className="matrix-router-command-row"><strong>Expiry</strong><span>{selected.activationExpiresAt ? new Date(selected.activationExpiresAt).toLocaleString() : '-'}</span></div><div className="matrix-router-command-row"><strong>Provisioning error</strong><span>{selected.provisioningError ?? selected.activationError ?? '-'}</span></div></div></section>}</section>
}

type WifiPackageRecord = {
  id: string
  name: string
  priceKes: number
  durationSeconds: number
  dataLimitMb?: number | null
  downloadSpeedKbps?: number | null
  uploadSpeedKbps?: number | null
  deviceLimit: number
  status: string
  routerId?: string | null
  routerProfileName?: string | null
  syncStatus: string
  syncError?: string | null
}

type RouterRecordForPackages = { id: string; name: string; status: string }

function MatrixWifiPackages() {
  const [packages, setPackages] = useState<WifiPackageRecord[]>([])
  const [routers, setRouters] = useState<RouterRecordForPackages[]>([])
  const [selectedRouterId, setSelectedRouterId] = useState('')
  const [prices, setPrices] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  async function refresh() {
    const [packageData, routerData] = await Promise.all([
      matrixFetch<WifiPackageRecord[]>('/api/v1/matrix/packages'),
      matrixFetch<RouterRecordForPackages[]>('/api/v1/matrix/routers'),
    ])
    setPackages(packageData)
    setRouters(routerData)
    setSelectedRouterId((current) => current && routerData.some((router) => router.id === current) ? current : routerData.find((router) => router.status === 'online')?.id ?? routerData[0]?.id ?? '')
    setPrices(Object.fromEntries(packageData.map((item) => [item.id, String(item.priceKes)])))
  }

  useEffect(() => {
    void refresh().catch((error) => setNotice(error instanceof Error ? error.message : 'Wi-Fi packages unavailable.'))
  }, [])

  async function discoverProfiles() {
    if (!selectedRouterId) return
    setBusy(true)
    setNotice('')
    try {
      const command = await matrixFetch<{ id: string }>(`/api/v1/matrix/routers/${encodeURIComponent(selectedRouterId)}/commands`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ commandType: 'hotspot.list.profiles', payload: {} }) })
      for (let attempt = 0; attempt < 20; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 1000))
        const commands = await matrixFetch<Array<{ id: string; status: string; error?: string | null }>>(`/api/v1/matrix/routers/${encodeURIComponent(selectedRouterId)}/commands`)
        const current = commands.find((item) => item.id === command.id)
        if (current?.status === 'succeeded') {
          await refresh()
          setNotice('RouterOS profiles discovered. Assign a selling price to publish a package.')
          return
        }
        if (current?.status === 'failed') throw new Error(current.error ?? 'RouterOS profile discovery failed.')
      }
      setNotice('Profile discovery is still running. Refresh this page shortly.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Profile discovery failed.') } finally { setBusy(false) }
  }

  async function savePackage(item: WifiPackageRecord) {
    const priceKes = Number(prices[item.id] ?? item.priceKes)
    setBusy(true)
    setNotice('')
    try {
      await matrixFetch(`/api/v1/matrix/packages/${encodeURIComponent(item.id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ priceKes, status: priceKes > 0 ? 'active' : 'inactive' }) })
      setNotice(`${item.routerProfileName ?? item.name} saved. The existing MikroTik profile was not changed.`)
      await refresh()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Package save failed.') } finally { setBusy(false) }
  }

  const duration = (seconds: number) => seconds >= 86400 ? `${Math.round(seconds / 86400)} day${seconds >= 172800 ? 's' : ''}` : seconds >= 3600 ? `${Math.round(seconds / 3600)} hour${seconds >= 7200 ? 's' : ''}` : `${Math.round(seconds / 60)} minutes`
  const speed = (item: WifiPackageRecord) => item.downloadSpeedKbps && item.uploadSpeedKbps ? `${(item.uploadSpeedKbps / 1000).toFixed(0)}M / ${(item.downloadSpeedKbps / 1000).toFixed(0)}M` : 'RouterOS default'

  return <section className="rental-shop-profile-panel"><header><span>MATRIX PLATFORM</span><h2>Wi-Fi Packages</h2><p>Discover the existing MikroTik profiles, assign selling prices, and publish packages without changing RouterOS settings.</p></header>{notice && <div className="rental-note" role="status">{notice}</div>}<div className="matrix-router-connect__fields"><select aria-label="Router for profile discovery" value={selectedRouterId} onChange={(event) => setSelectedRouterId(event.target.value)}>{routers.map((router) => <option key={router.id} value={router.id}>{router.name} · {router.status}</option>)}</select><button type="button" disabled={busy || !selectedRouterId} onClick={() => void discoverProfiles()}>{busy ? 'Discovering…' : 'Discover RouterOS profiles'}</button></div><div className="rental-table-wrap"><table><thead><tr><th>RouterOS profile</th><th>Duration</th><th>Speed</th><th>Data / devices</th><th>Selling price</th><th>Publish</th></tr></thead><tbody>{packages.map((item) => <tr key={item.id}><td><b>{item.routerProfileName ?? item.name}</b><small>{item.syncStatus === 'synced' ? 'Discovered profile' : 'MATRIX package'}</small></td><td>{duration(item.durationSeconds)}</td><td>{speed(item)}</td><td>{item.dataLimitMb ? `${item.dataLimitMb} MB` : 'No data limit'} · {item.deviceLimit} device{item.deviceLimit === 1 ? '' : 's'}</td><td><input aria-label={`Selling price for ${item.routerProfileName ?? item.name}`} type="number" min="0" value={prices[item.id] ?? String(item.priceKes)} onChange={(event) => setPrices({ ...prices, [item.id]: event.target.value })} /></td><td><button type="button" disabled={busy} onClick={() => void savePackage(item)}>{item.status === 'active' ? 'Update' : 'Publish'}</button></td></tr>)}</tbody></table></div>{!packages.length && <EmptyState title="No profiles discovered" text="Select the connected router and discover its existing HotSpot profiles." />}</section>
}

function MatrixTenantModule({ active }: { active: string }) {
  const [items, setItems] = useState<any[]>([])
  const [plans, setPlans] = useState<any[]>([])
  const [subscription, setSubscription] = useState<any>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [form, setForm] = useState<Record<string, string>>({})

  useEffect(() => {
    setNotice('')
    setItems([])
    const endpoint = active === 'locations' ? '/locations' : active === 'routers' ? '/routers' : active === 'packages' ? '/packages' : active === 'customers' ? '/customers' : active === 'sessions' ? '/sessions' : active === 'vouchers' ? '/vouchers' : active === 'payments' ? '/payments' : active === 'staff' ? '/staff' : active === 'notifications' ? '/notifications' : active === 'reports' ? '/reports' : null
    if (endpoint) matrixFetch<any>(`/api/v1/matrix${endpoint}`).then((value) => {
      if (active === 'reports') setItems([{ label: 'Customers', value: value.customers }, { label: 'Sessions', value: value.sessions }, { label: 'Payments', value: value.payments }])
      else if (active === 'business') setItems(value ? [value] : [])
      else setItems(Array.isArray(value) ? value : [])
    }).catch((error) => setNotice(error instanceof Error ? error.message : 'Data unavailable.'))
    if (active === 'subscriptions' || active === 'subscription') {
      matrixFetch<any[]>('/api/v1/matrix/subscriptions/plans').then(setPlans).catch(() => setPlans([]))
      matrixFetch<any>('/api/v1/matrix/subscriptions/current').then(setSubscription).catch(() => setSubscription(null))
    }
  }, [active])

  async function create() {
    setBusy(true)
    setNotice('')
    try {
      if (active === 'business') {
        await matrixFetch('/api/v1/matrix/business', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: form.name, businessType: form.businessType, phone: form.phone, email: form.email, county: form.county, town: form.town, country: form.country, captivePortalBranding: form.welcome ? { welcomeMessage: form.welcome } : undefined }) })
      } else if (active === 'locations') {
        await matrixFetch('/api/v1/matrix/locations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: form.name, county: form.county, town: form.town, address: form.address }) })
      } else if (active === 'routers') {
        await matrixFetch('/api/v1/matrix/routers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: form.name, model: form.model, routerosVersion: form.routerosVersion, managementAddress: form.managementAddress, connectionMethod: form.connectionMethod || 'agent' }) })
      } else if (active === 'packages') {
        await matrixFetch('/api/v1/matrix/packages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: form.name, description: form.description, priceKes: Number(form.priceKes || 0), durationSeconds: Number(form.durationSeconds || 3600), downloadSpeedKbps: form.downloadSpeedKbps ? Number(form.downloadSpeedKbps) : null, uploadSpeedKbps: form.uploadSpeedKbps ? Number(form.uploadSpeedKbps) : null, deviceLimit: Number(form.deviceLimit || 1), status: 'active' }) })
      } else if (active === 'vouchers') {
        const result = await matrixFetch<{ created: number; codes: string[] }>('/api/v1/matrix/vouchers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ packageId: form.packageId, quantity: Number(form.quantity || 1) }) })
        setNotice(`Created ${result.created} voucher${result.created === 1 ? '' : 's'}: ${result.codes.join(', ')}`)
      } else if (active === 'staff') {
        await matrixFetch('/api/v1/matrix/staff', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: form.name, email: form.email, role: form.role || 'staff', permissions: ['view'] }) })
        setNotice('Staff membership created.')
      }
      setForm({})
      if (active !== 'vouchers') setNotice('Saved successfully.')
      const endpoint = active === 'business' ? '/business' : active === 'locations' ? '/locations' : active === 'routers' ? '/routers' : active === 'packages' ? '/packages' : active === 'staff' ? '/staff' : null
      if (endpoint) {
        const value = await matrixFetch<any>(`/api/v1/matrix${endpoint}`)
        setItems(active === 'business' ? (value ? [value] : []) : Array.isArray(value) ? value : [])
      }
    } catch (error) { setNotice(error instanceof Error ? error.message : 'The operation failed.') } finally { setBusy(false) }
  }

  async function selectPlan(planId: string) {
    setBusy(true)
    setNotice('')
    try {
      const value = await matrixFetch<any>('/api/v1/matrix/subscriptions/select', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ planId }) })
      setSubscription(value)
      setNotice('Plan selected. Payment activation is pending.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Plan selection failed.') } finally { setBusy(false) }
  }

  if (active === 'routers' || active.startsWith('router-') || active === 'network-discovery' || active === 'hotspot-management' || active === 'client-management' || active === 'connector-management' || active === 'router-configuration' || active === 'traffic-monitoring' || active === 'security-access' || active === 'logs-events') return <MatrixRouterManagement subpage={active === 'routers' ? 'connector-management' : active} />
  if (active === 'portal') return <MatrixPortalSettings />
  if (active === 'payments') return <MatrixPaymentsDashboard />
  if (active === 'packages') return <MatrixWifiPackages />

  if (active === 'subscription') return <section className="rental-shop-profile-panel"><header><span>MATRIX PLATFORM</span><h2>My Subscription</h2><p>Select a plan and review subscription status.</p></header>{notice && <div className="rental-note">{notice}</div>}<div className="rental-subscription-grid">{plans.map((plan) => <article className="rental-subscription-plan" key={plan.id}><header><div className="rental-plan-icon"><CreditCard size={22} /></div><div><span>{plan.code}</span><h2>{plan.name}</h2><p>Platform subscription</p></div></header><strong className="rental-plan-price">KSh {plan.monthlyPriceKes.toLocaleString('en-KE')}<small>/ month</small></strong><ul><li>Up to {plan.routerLimit} routers</li><li>Business management</li><li>Hotspot operations</li></ul><button type="button" className="rental-subscription-pay" disabled={busy} onClick={() => void selectPlan(plan.id)}>Select plan</button></article>)}</div>{subscription?.subscription && <p className="matrix-module-status">Current status: <b>{subscription.subscription.status}</b></p>}</section>

  const hasForm = ['business', 'locations', 'routers', 'packages', 'vouchers', 'staff'].includes(active)
  return <section className="rental-shop-profile-panel"><header><span>MATRIX PLATFORM</span><h2>{active === 'business' ? 'My Business' : active === 'locations' ? 'Locations' : active === 'routers' ? 'My Routers' : active === 'packages' ? 'Hotspot Packages' : active === 'customers' ? 'Customers' : active === 'sessions' ? 'Live Sessions' : active === 'vouchers' ? 'Vouchers' : active === 'payments' ? 'Payments' : active === 'staff' ? 'Staff Management' : active === 'notifications' ? 'Notifications' : active === 'reports' ? 'Reports & Analytics' : 'MATRIX PLATFORM'}</h2></header>{notice && <div className="rental-note">{notice}</div>}
    {hasForm && <div className="rental-seller-form">{active === 'business' && <><input value={form.name ?? ''} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Business name" /><input value={form.businessType ?? ''} onChange={(e) => setForm({ ...form, businessType: e.target.value })} placeholder="Business type" /><input value={form.phone ?? ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Contact phone" /><input type="email" value={form.email ?? ''} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Contact email" /><input value={form.county ?? ''} onChange={(e) => setForm({ ...form, county: e.target.value })} placeholder="County" /><input value={form.town ?? ''} onChange={(e) => setForm({ ...form, town: e.target.value })} placeholder="Town" /><input value={form.welcome ?? ''} onChange={(e) => setForm({ ...form, welcome: e.target.value })} placeholder="Captive portal welcome message" /></>}{active === 'locations' && <><input value={form.name ?? ''} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Location name" /><input value={form.county ?? ''} onChange={(e) => setForm({ ...form, county: e.target.value })} placeholder="County" /><input value={form.town ?? ''} onChange={(e) => setForm({ ...form, town: e.target.value })} placeholder="Town" /><input value={form.address ?? ''} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Address" /></>}{active === 'routers' && <><input value={form.name ?? ''} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Router name" /><input value={form.model ?? ''} onChange={(e) => setForm({ ...form, model: e.target.value })} placeholder="Router model" /><input value={form.routerosVersion ?? ''} onChange={(e) => setForm({ ...form, routerosVersion: e.target.value })} placeholder="RouterOS version" /><input value={form.managementAddress ?? ''} onChange={(e) => setForm({ ...form, managementAddress: e.target.value })} placeholder="Management address" /><select value={form.connectionMethod ?? 'agent'} onChange={(e) => setForm({ ...form, connectionMethod: e.target.value })}><option value="agent">Outbound agent</option><option value="vpn">VPN</option><option value="api">RouterOS API</option></select></>}{active === 'packages' && <><input value={form.name ?? ''} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Package name" /><input value={form.description ?? ''} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Description" /><input type="number" value={form.priceKes ?? ''} onChange={(e) => setForm({ ...form, priceKes: e.target.value })} placeholder="Price KSh" /><input type="number" value={form.durationSeconds ?? ''} onChange={(e) => setForm({ ...form, durationSeconds: e.target.value })} placeholder="Duration in seconds" /><input type="number" value={form.downloadSpeedKbps ?? ''} onChange={(e) => setForm({ ...form, downloadSpeedKbps: e.target.value })} placeholder="Download kbps" /><input type="number" value={form.uploadSpeedKbps ?? ''} onChange={(e) => setForm({ ...form, uploadSpeedKbps: e.target.value })} placeholder="Upload kbps" /></>}{active === 'vouchers' && <><input value={form.packageId ?? ''} onChange={(e) => setForm({ ...form, packageId: e.target.value })} placeholder="Package ID" /><input type="number" min="1" max="500" value={form.quantity ?? '1'} onChange={(e) => setForm({ ...form, quantity: e.target.value })} placeholder="Quantity" /></>}{active === 'staff' && <><input value={form.name ?? ''} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Staff name" /><input type="email" value={form.email ?? ''} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Email address" /><select value={form.role ?? 'staff'} onChange={(e) => setForm({ ...form, role: e.target.value })}><option value="staff">Staff</option><option value="manager">Manager</option><option value="cashier">Cashier</option><option value="technical_staff">Technical staff</option><option value="customer_support">Customer support</option></select></>}<button type="button" disabled={busy} onClick={() => void create()}>{busy ? 'Saving...' : 'Save'}</button></div>}
    {items.length ? <div className="rental-table-wrap"><table><thead><tr>{Object.keys(items[0]).filter((key) => !['id','callbackPayload','checkoutRequestId','merchantRequestId','passwordHash','credentialsEncrypted','codeHash'].includes(key)).slice(0,7).map((key) => <th key={key}>{key.replace(/([A-Z])/g,' $1')}</th>)}</tr></thead><tbody>{items.map((item, index) => <tr key={item.id ?? index}>{Object.keys(item).filter((key) => !['id','callbackPayload','checkoutRequestId','merchantRequestId','passwordHash','credentialsEncrypted','codeHash'].includes(key)).slice(0,7).map((key) => <td key={key}>{typeof item[key] === 'object' ? JSON.stringify(item[key]) : String(item[key] ?? '-')}</td>)}</tr>)}</tbody></table></div> : <EmptyState title="No records yet" text="Verified operational records will appear here when they are created or reported by the system." />}
  </section>
}

export function MatrixOwnerPortal() {
  const navigate = useNavigate()
  const [dashboard, setDashboard] = useState<{ registeredRouters: number; customers: number; activeSessions: number; todayRevenueKes: number; monthlyRevenueKes: number; pendingPayments: number; subscriptionStatus: string } | null>(null)
  useEffect(() => { matrixFetch<any>('/api/v1/matrix/dashboard').then(setDashboard).catch(() => setDashboard(null)) }, [])
  return <MatrixPortalShell>{(active, session) => {
    const titles: Record<string, [string, string]> = {
      dashboard: ['Dashboard', 'Manage your routers, packages, customers and internet business.'], subscription: ['My Subscription', 'Review plan status, limits and renewal.'], business: ['My Business', 'Manage your business profile and captive portal branding.'], routers: ['My Routers', 'Register and monitor MikroTik routers.'], packages: ['Hotspot Packages', 'Create and publish internet packages.'], customers: ['Customers', 'View and assist your hotspot customers.'], sessions: ['Live Sessions', 'Monitor current RouterOS sessions.'], vouchers: ['Vouchers', 'Generate, export and manage voucher codes.'], payments: ['Payments', 'Review hotspot payments and reconciliation.'], locations: ['Locations', 'Manage branches and assign routers.'], reports: ['Reports & Analytics', 'Review verified hotspot revenue and activity.'], staff: ['Staff Management', 'Invite staff and assign granular roles.'], notifications: ['Notifications', 'Review network, payment and subscription alerts.'], settings: ['Settings', 'Configure business and account preferences.'], support: ['Help & Support', 'Get assistance with routers and customer access.'],
    }
    const [, subtitle] = titles[active] ?? ['MATRIX PLATFORM', 'Business operations']
    return <>
      {active === 'dashboard' ? <>
        <section className="rental-owner-hero"><div><span>WELCOME BACK</span><h2>{session?.businessName ?? session?.name ?? 'Business Owner'}</h2><p>{subtitle}</p><div className="rental-owner-hero-actions"><button type="button" className="rental-owner-primary" onClick={() => navigate('/matrix-portal?section=routers')}>Manage routers</button><button type="button" className="rental-owner-secondary" onClick={() => navigate('/matrix-portal?section=packages')}>View packages</button></div></div><aside className="rental-owner-assignment-card"><span className="rental-owner-assignment-label">BUSINESS ID</span><strong>{session?.businessId ? `MX-${session.businessId.slice(0, 8).toUpperCase()}` : 'PENDING'}</strong><span className="rental-owner-assignment-name">{session?.businessName ?? 'Business account'}</span><b className="rental-status">{session?.businessStatus ?? 'pending'}</b></aside></section>
        <div className="rental-owner-stat-grid">
          <button type="button" onClick={() => navigate('/matrix-portal?section=routers')}><span>Registered routers</span><strong>{dashboard?.registeredRouters ?? 0}</strong><small>Router agent status pending</small></button><button type="button" onClick={() => navigate('/matrix-portal?section=customers')}><span>Customers</span><strong>{dashboard?.customers ?? 0}</strong><small>Verified records</small></button><button type="button" onClick={() => navigate('/matrix-portal?section=sessions')}><span>Active sessions</span><strong>{dashboard?.activeSessions ?? 0}</strong><small>Live router data</small></button><button type="button" onClick={() => navigate('/matrix-portal?section=payments')}><span>Today's revenue</span><strong>{dashboard ? `KSh ${dashboard.todayRevenueKes.toLocaleString('en-KE')}` : 'KSh 0'}</strong><small>Verified payments only</small></button><button type="button" onClick={() => navigate('/matrix-portal?section=subscription')}><span>Subscription</span><strong>{dashboard?.subscriptionStatus === 'active' ? 'Active' : 'Inactive'}</strong><small>Account access does not require a subscription</small></button>
        </div>
        <div className="rental-owner-dashboard-grid"><section className="rental-owner-module-card"><span>ROUTER STATUS</span><h2>Network overview</h2><div className="rental-owner-unavailable"><p>No router connection has been verified yet. Register a MikroTik router and create a secure agent enrollment before monitoring live status.</p></div></section><section className="rental-owner-module-card"><span>RECENT ACTIVITY</span><h2>Business activity</h2><div className="rental-owner-unavailable"><p>Verified payments, sessions and configuration events will appear here.</p></div></section></div>
      </> : <MatrixTenantModule active={active} />}
    </>
  }}</MatrixPortalShell>
}

export function MatrixStaffPortal() {
  return <MatrixPortalShell staff>{(active, session) => {
    const roleLabels: Record<string, string> = { manager: 'Manager', cashier: 'Cashier', technical_staff: 'Technical Staff', customer_support: 'Customer Support', staff: 'Staff' }
    const role = roleLabels[session?.role ?? 'staff'] ?? 'Staff'
    return <>
      <section className="rental-owner-hero"><div><span>{role.toUpperCase()}</span><h2>{session?.name ?? 'MATRIX Staff'}</h2><p>{session?.businessName ?? 'Your assigned business workspace'}</p></div><aside className="rental-owner-assignment-card"><span className="rental-owner-assignment-label">ASSIGNED ROLE</span><strong>{role}</strong><span className="rental-owner-assignment-name">{session?.businessName ?? 'Business account'}</span><b className="rental-status">{session?.businessStatus ?? 'pending'}</b></aside></section>
      <div className="rental-seller-stat-grid matrix-owner-stats"><article><span>Business customers</span><strong>-</strong><small>Authorized records only</small></article><article><span>Active sessions</span><strong>-</strong><small>Live router data</small></article><article><span>Payments</span><strong>-</strong><small>Role-dependent access</small></article><article><span>Assigned module</span><strong>{active}</strong><small>{role} workspace</small></article></div>
      <MatrixTenantModule active={active} />
    </>
  }}</MatrixPortalShell>
}

export function MatrixAdminPortal() {
  const [overview, setOverview] = useState<any>(null)
  const [notice, setNotice] = useState('')
  useEffect(() => { matrixFetch<any>('/api/v1/admin/marketplace/matrix/admin/overview').then(setOverview).catch((error) => setNotice(error instanceof Error ? error.message : 'Super Admin access is unavailable.')) }, [])

  async function setBusinessStatus(id: string, status: string) {
    setNotice('')
    try {
      await matrixFetch(`/api/v1/admin/marketplace/matrix/admin/businesses/${encodeURIComponent(id)}/status`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) })
      setOverview(await matrixFetch<any>('/api/v1/admin/marketplace/matrix/admin/overview'))
      setNotice('Business status updated.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Status update failed.') }
  }

  return <MatrixPortalShell admin>{(_active) => <>
      <section className="rental-owner-hero"><div><span>MATRIXX CONTROL</span><h2>MATRIX Super Admin</h2><p>Monitor the complete Wi-Fi SaaS ecosystem.</p><div className="rental-owner-hero-actions"><a className="rental-owner-primary" href="/admin/access">Open administrator access</a></div></div><aside className="rental-owner-assignment-card"><span className="rental-owner-assignment-label">ACCESS CONTROL</span><strong>PLATFORM</strong><span className="rental-owner-assignment-name">Managed in /admin/access</span><b className="rental-status">Restricted</b></aside></section>
    {notice && <div className="rental-note">{notice}</div>}
    <div className="rental-seller-stat-grid matrix-owner-stats"><article><span>Registered businesses</span><strong>{overview?.totalBusinesses ?? '-'}</strong><small>{overview ? `${overview.activeBusinesses} active` : 'Restricted data'}</small></article><article><span>Connected routers</span><strong>{overview?.totalRouters ?? '-'}</strong><small>Agent status pending</small></article><article><span>Hotspot customers</span><strong>{overview?.totalCustomers ?? '-'}</strong><small>Verified records</small></article><article><span>Active sessions</span><strong>{overview?.activeSessions ?? '-'}</strong><small>Router agent pending</small></article></div>
    {overview?.businesses?.length ? <section className="rental-shop-profile-panel"><header><span>BUSINESS ADMINISTRATION</span><h2>Registered Businesses</h2></header><div className="rental-table-wrap"><table><thead><tr><th>Public ID</th><th>Business</th><th>Location</th><th>Status</th><th>Action</th></tr></thead><tbody>{overview.businesses.map((business: any) => <tr key={business.id}><td>{business.publicId}</td><td>{business.name}</td><td>{business.county} / {business.town}</td><td>{business.status}</td><td><select value={business.status} onChange={(event) => void setBusinessStatus(business.id, event.target.value)}><option value="pending">Pending</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="rejected">Rejected</option></select></td></tr>)}</tbody></table></div></section> : null}
  </>}</MatrixPortalShell>
}

export function MatrixRouterDetectionPage({ mode }: { mode: 'owner' | 'staff' | 'admin' }) {
  const [routers, setRouters] = useState<any[]>([])
  const [selected, setSelected] = useState<string>('')
  const [scans, setScans] = useState<any[]>([])
  const [tab, setTab] = useState<'router' | 'hotspot' | 'internet' | 'network' | 'compatibility'>('router')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const path = mode === 'admin' ? '/api/v1/admin/marketplace/matrix/admin/routers' : '/api/v1/matrix/routers'
    matrixFetch<any[]>(path).then((value) => { setRouters(value); if (value[0]?.id) setSelected(value[0].id) }).catch((error) => setNotice(error instanceof Error ? error.message : 'Router data unavailable.'))
  }, [mode])

  useEffect(() => {
    if (!selected) return
    const path = mode === 'admin' ? `/api/v1/admin/marketplace/matrix/admin/detections/${encodeURIComponent(selected)}/scans` : `/api/v1/matrix/detections/${encodeURIComponent(selected)}/scans`
    matrixFetch<any[]>(path).then(setScans).catch(() => setScans([]))
  }, [mode, selected])

  async function runScan(scanType: 'router' | 'hotspot' | 'internet' | 'network' | 'compatibility' | 'full' = tab) {
    if (!selected) return
    setNotice('')
    const path = mode === 'admin' ? `/api/v1/admin/marketplace/matrix/admin/detections/${encodeURIComponent(selected)}/scans` : `/api/v1/matrix/detections/${encodeURIComponent(selected)}/scans`
    try {
      await matrixFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scanType }) })
      setNotice('Detection scan queued. The secure connector will collect real evidence.')
      const history = await matrixFetch<any[]>(path)
      setScans(history)
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Detection scan could not be started.') }
  }

  const selectedRouter = routers.find((router) => router.id === selected)
  const latestScan = scans[0]
  return <MatrixPortalShell admin={mode === 'admin'} staff={mode === 'staff'}>{(_active) => <>
    <section className="rental-seller-welcome matrix-owner-welcome"><div><span>MIKROTIK DETECTION ENGINE</span><h1>Router Detection Centre</h1><p>Authorized evidence-based router, HotSpot, internet, network and compatibility assessment.</p></div><aside><span>ROUTERS</span><strong>{routers.length}</strong><b>{routers.filter((router) => router.status === 'online').length} online</b></aside></section>
    {notice && <div className="matrix-module-notice">{notice}</div>}
    <div className="matrix-router-layout"><aside className="matrix-router-list">{routers.length ? routers.map((router) => <button type="button" key={router.id} className={selected === router.id ? 'active' : ''} onClick={() => setSelected(router.id)}><Router size={18} /><div><b>{router.name}</b><span>{router.status}</span></div><small>{router.model ?? 'MikroTik'}</small></button>) : <EmptyState title="No routers registered" text="Register a MikroTik router and create a secure connector enrollment." />}</aside><section className="matrix-router-detail">{selectedRouter ? <><header><div><span>SELECTED ROUTER</span><h2>{selectedRouter.name}</h2><p>{selectedRouter.model ?? 'Model pending detection'} · {selectedRouter.routerosVersion ?? 'RouterOS version pending'}</p></div><button type="button" onClick={() => void runScan('full')}>Run Full Scan</button></header><nav className="matrix-detection-tabs">{(['router','hotspot','internet','network','compatibility'] as const).map((item) => <button type="button" key={item} className={tab === item ? 'active' : ''} onClick={() => setTab(item)}>{item === 'router' ? 'Router' : item === 'hotspot' ? 'HotSpot' : item === 'internet' ? 'Internet' : item === 'network' ? 'Network' : 'Compatibility'}</button>)}</nav><div className="matrix-detection-summary"><article><span>Connection</span><strong>{selectedRouter.status}</strong></article><article><span>HotSpot</span><strong>{latestScan?.hotspotStatus ?? 'Verification pending'}</strong></article><article><span>Internet</span><strong>{latestScan?.internetStatus ?? 'Verification pending'}</strong></article><article><span>Compatibility</span><strong>{latestScan?.compatibilityStatus ?? 'Verification pending'}</strong></article></div><section className="matrix-detection-history"><h3>{tab === 'router' ? 'Router Detection History' : `${tab[0].toUpperCase()}${tab.slice(1)} Detection History`}</h3>{scans.filter((scan) => tab === 'router' ? scan.scanType === 'router' || scan.scanType === 'full' : scan.scanType === tab).length ? <div className="matrix-module-table"><table><thead><tr><th>Scan</th><th>Status</th><th>Started</th><th>Completed</th></tr></thead><tbody>{scans.filter((scan) => tab === 'router' ? scan.scanType === 'router' || scan.scanType === 'full' : scan.scanType === tab).map((scan) => <tr key={scan.id}><td>{scan.scanType}</td><td>{scan.status}</td><td>{scan.startedAt ?? '-'}</td><td>{scan.completedAt ?? '-'}</td></tr>)}</tbody></table></div> : <EmptyState title="No detection evidence yet" text="Run a scan to collect authorized RouterOS evidence through the secure connector." />}<button type="button" className="matrix-detection-run" onClick={() => void runScan(tab)}>Run {tab === 'router' ? 'Router' : tab} Detection</button></section></> : <EmptyState title="Select a router" text="Choose a registered router to inspect detection evidence." />}</section></div>
  </>}</MatrixPortalShell>
}

type DiscoveryRecord = Record<string, unknown>
type DiscoveryEvidence = Record<string, unknown>

function evidenceRecords(evidence: DiscoveryEvidence, keys: string[]): DiscoveryRecord[] {
  for (const key of keys) {
    const value = evidence[key]
    if (Array.isArray(value)) return value.filter((item): item is DiscoveryRecord => Boolean(item && typeof item === 'object' && !Array.isArray(item)))
    if (value && typeof value === 'object' && !Array.isArray(value)) return [value as DiscoveryRecord]
  }
  return []
}

function evidenceText(record: DiscoveryRecord, keys: string[]): string {
  for (const key of keys) {
    const value = record[key]
    if (typeof value === 'string' || typeof value === 'number') return String(value)
  }
  return 'Unidentified'
}

function evidenceDetails(record: DiscoveryRecord): string {
  return ['type', 'ipAddress', 'address', 'subnet', 'interface', 'status', 'security'].map((key) => record[key]).filter((value) => typeof value === 'string' || typeof value === 'number').map(String).join(' · ') || 'No additional evidence'
}

function observationLabel(record: DiscoveryRecord): { label: string; kind: 'direct' | 'inferred' | 'pending' } {
  const source = record.observationType ?? record.source
  if (source === 'inferred' || source === 'external') return { label: 'Inferred', kind: 'inferred' }
  if (typeof source === 'string' && source) return { label: `Observed · ${source}`, kind: 'direct' }
  return { label: 'Source pending', kind: 'pending' }
}

function DiscoverySection({ title, icon, items, wide = false, emptyText }: { title: string; icon: ReactNode; items: DiscoveryRecord[]; wide?: boolean; emptyText: string }) {
  return <section className={`matrix-discovery-section${wide ? ' is-wide' : ''}`}>
    <header className="matrix-discovery-section-header"><div className="matrix-discovery-section-title">{icon}<h2>{title}</h2></div><span>{items.length}</span></header>
    {items.length ? <div className="matrix-discovery-list">{items.map((item, index) => {
      const observation = observationLabel(item)
      return <div className="matrix-discovery-row" key={`${title}-${index}`}><div><b>{evidenceText(item, ['name', 'ssid', 'hostname', 'label', 'ipAddress', 'address', 'macAddress', 'mac'])}</b><span>{evidenceDetails(item)}</span></div><small className={`matrix-discovery-badge ${observation.kind}`}>{observation.label}</small></div>
    })}</div> : <div className="matrix-discovery-empty"><Wifi size={18} /><strong>No evidence yet</strong><span>{emptyText}</span></div>}
  </section>
}

function TopologyView({ evidence }: { evidence: DiscoveryEvidence }) {
  const gateways = evidenceRecords(evidence, ['gateways', 'gateway'])
  const routers = evidenceRecords(evidence, ['routers', 'detectedRouters'])
  const interfaces = evidenceRecords(evidence, ['networkInterfaces', 'interfaces'])
  const devices = evidenceRecords(evidence, ['connectedDevices', 'devices', 'clients'])
  const gateway = gateways[0]
  const router = routers[0]
  return <section className="matrix-topology"><header><div><span>AUTHORIZED TOPOLOGY</span><h2>RouterOS evidence map</h2></div><small>Verified lines come from direct RouterOS evidence</small></header><div className="matrix-topology-grid"><article><Wifi size={18} /><span>Internet / gateway</span><strong>{gateway ? evidenceText(gateway, ['gateway', 'address', 'ipAddress', 'name']) : 'Pending'}</strong></article><article><Router size={18} /><span>RouterOS device</span><strong>{router ? evidenceText(router, ['name', 'identity', 'model']) : 'Pending'}</strong></article><article><Activity size={18} /><span>Interfaces</span><strong>{interfaces.length}</strong></article><article><Users size={18} /><span>Connected devices</span><strong>{devices.length}</strong></article></div></section>
}

export function MatrixNetworkDiscoveryPage({ mode }: { mode: 'owner' | 'staff' | 'admin' }) {
  const [routers, setRouters] = useState<any[]>([])
  const [selected, setSelected] = useState('')
  const [scans, setScans] = useState<any[]>([])
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const requested = useRef(new Set<string>())
  const routerPath = mode === 'admin' ? '/api/v1/admin/marketplace/matrix/admin/routers' : '/api/v1/matrix/routers'
  const scanPath = (routerId: string) => mode === 'admin' ? `/api/v1/admin/marketplace/matrix/admin/detections/${encodeURIComponent(routerId)}/scans` : `/api/v1/matrix/detections/${encodeURIComponent(routerId)}/scans`

  useEffect(() => {
    matrixFetch<any[]>(routerPath).then((value) => { setRouters(value); if (value[0]?.id) setSelected(value[0].id) }).catch((error) => setNotice(error instanceof Error ? error.message : 'Router data unavailable.')).finally(() => setLoading(false))
  }, [routerPath])

  useEffect(() => {
    if (!selected) return
    matrixFetch<any[]>(scanPath(selected)).then(setScans).catch(() => setScans([]))
  }, [mode, selected])

  useEffect(() => {
    if (!selected || requested.current.has(selected)) return
    const router = routers.find((item) => item.id === selected)
    if (!router) return
    requested.current.add(selected)
    void (async () => {
      try {
        const history = await matrixFetch<any[]>(scanPath(selected))
        const latest = history[0]
        if (!latest || (latest.status !== 'queued' && latest.status !== 'running')) {
          await matrixFetch(scanPath(selected), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scanType: 'full' }) })
          setScans(await matrixFetch<any[]>(scanPath(selected)))
        }
      } catch (error) { setNotice(error instanceof Error ? error.message : 'Automatic discovery could not start.') }
    })()
  }, [routers, selected, mode])

  async function runDiscovery() {
    if (!selected) return
    setNotice('')
    try {
      await matrixFetch(scanPath(selected), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scanType: 'full' }) })
      setNotice('A full network discovery scan was queued for the authorized connector.')
      setScans(await matrixFetch<any[]>(scanPath(selected)))
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Network discovery could not start.') }
  }

  const selectedRouter = routers.find((router) => router.id === selected)
  const latestScan = scans[0]
  const evidence = (latestScan?.evidence && typeof latestScan.evidence === 'object' ? latestScan.evidence : {}) as DiscoveryEvidence
  const availableNetworks = evidenceRecords(evidence, ['availableNetworks', 'networks', 'wifiNetworks'])
  const gateways = evidenceRecords(evidence, ['gateways', 'gateway'])
  const detectedRouters = evidenceRecords(evidence, ['routers', 'detectedRouters'])
  const accessPoints = evidenceRecords(evidence, ['accessPoints', 'wirelessAccessPoints'])
  const subnets = evidenceRecords(evidence, ['subnets', 'subnetRanges'])
  const devices = evidenceRecords(evidence, ['connectedDevices', 'devices', 'clients'])
  const dhcp = evidenceRecords(evidence, ['dhcp', 'dhcpServers', 'leases', 'dhcpLeases'])
  const interfaces = evidenceRecords(evidence, ['networkInterfaces', 'interfaces'])
  const internet = evidenceRecords(evidence, ['internet', 'internetConnectivity'])
  const discoveryCount = availableNetworks.length + gateways.length + detectedRouters.length + accessPoints.length + subnets.length + devices.length + dhcp.length + interfaces.length + internet.length

  return <MatrixPortalShell admin={mode === 'admin'} staff={mode === 'staff'}>{() => <div className="matrix-discovery-page">
    <section className="matrix-discovery-hero"><div><span>AUTHORIZED NETWORK VISIBILITY</span><h1>Network Discovery</h1><p>Automatically investigate accessible Wi-Fi, LAN, gateways, routing, DHCP, interfaces, devices and internet reachability without changing network configuration or claiming ownership.</p></div><aside className="matrix-discovery-hero-status"><strong>{latestScan?.status === 'queued' || latestScan?.status === 'running' ? 'Discovery in progress' : 'Automatic monitoring active'}</strong><span>{selectedRouter ? `Connector: ${selectedRouter.name}` : 'Waiting for an authorized connector'}</span></aside></section>
    {notice && <div className="matrix-module-notice" role="status">{notice}</div>}
    <section className="matrix-discovery-toolbar"><div><b>Discovery scope</b><span>Direct observations are separated from inferred or externally visible networks.</span></div><div className="matrix-discovery-toolbar-actions"><select aria-label="Select authorized router" value={selected} disabled={!routers.length} onChange={(event) => setSelected(event.target.value)}><option value="">{routers.length ? 'Select authorized connector' : 'No authorized connector'}</option>{routers.map((router) => <option key={router.id} value={router.id}>{router.name}</option>)}</select><button type="button" disabled={!selected} onClick={() => void runDiscovery()}><Activity size={15} />Run discovery</button></div></section>
    {loading ? <div className="matrix-owner-loading">Preparing network discovery...</div> : selectedRouter ? <>
      <div className="matrix-discovery-summary"><article><span>Discoverable items</span><strong>{discoveryCount}</strong><small>Evidence records</small></article><article><span>Connected devices</span><strong>{devices.length}</strong><small>Observed on accessible networks</small></article><article><span>Gateways</span><strong>{gateways.length}</strong><small>Reachability evidence</small></article><article><span>Internet</span><strong>{internet.length ? evidenceText(internet[0], ['status', 'connectivity', 'state']) : 'Pending'}</strong><small>Latest connector result</small></article></div>
      <div className="matrix-discovery-provenance"><strong>Discovery only</strong><span>Network Discovery is independent from Router Registration. It never modifies configuration or claims unrelated networks. Results are shown only from authorized connector evidence.</span></div>
      <TopologyView evidence={evidence} />
      <div className="matrix-discovery-grid">
        <DiscoverySection title="Available Networks" icon={<Wifi />} items={availableNetworks} wide emptyText="Wi-Fi SSIDs and LAN networks appear here after an authorized scan." />
        <DiscoverySection title="Gateways" icon={<MapPin />} items={gateways} emptyText="Gateway IP, MAC and reachability evidence appears here." />
        <DiscoverySection title="Routers" icon={<Router />} items={detectedRouters} emptyText="Detected MikroTik and supported routers appear here." />
        <DiscoverySection title="Access Points" icon={<Activity />} items={accessPoints} emptyText="Wireless access points appear here when visible." />
        <DiscoverySection title="Subnets" icon={<ShieldCheck />} items={subnets} emptyText="Authorized subnet ranges and masks appear here." />
        <DiscoverySection title="Connected Devices" icon={<Users />} items={devices} wide emptyText="ARP, DHCP and LLDP/CDP observations appear here." />
        <DiscoverySection title="DHCP" icon={<ReceiptText />} items={dhcp} emptyText="DHCP servers, pools and leases appear here." />
        <DiscoverySection title="Network Interfaces" icon={<Settings />} items={interfaces} emptyText="Ethernet, wireless, bridge and VLAN interfaces appear here." />
        <DiscoverySection title="Internet" icon={<Bell />} items={internet} wide emptyText="Gateway and internet connectivity status appears here." />
      </div>
    </> : <section className="matrix-discovery-awaiting"><div><Wifi /><h2>Discovery monitor is ready</h2><p>No authorized connector is selected yet. The dashboard will automatically begin discovery when a supported device or router connects, while Router Registration remains a separate onboarding action.</p></div></section>}
  </div>}</MatrixPortalShell>
}

export function MatrixCaptivePortal() {
  const { businessSlug } = useParams()
  const [searchParams] = useSearchParams()
  const handoffStarted = useRef(false)
  const [packages, setPackages] = useState<Array<{ id: string; name: string; priceKes: number; durationSeconds: number; downloadSpeedKbps: number | null; uploadSpeedKbps: number | null }>>([])
  const [phone, setPhone] = useState('')
  const [selected, setSelected] = useState('')
  const [status, setStatus] = useState('')
  const [voucherCode, setVoucherCode] = useState('')

  useEffect(() => {
    marketplaceFetch(`/api/v1/matrix/captive/${encodeURIComponent(businessSlug ?? '')}/packages`).then((response) => response.json()).then((payload: { data?: { packages?: typeof packages } }) => setPackages(payload.data?.packages ?? [])).catch(() => setStatus('This captive portal is unavailable.'))
  }, [businessSlug])

  function submitRouterLogin(data: { loginUrl: string; username: string; password: string; chapId: string; chapChallenge: string; dst?: string }) {
    const iframe = document.createElement('iframe')
    iframe.name = 'matrix-router-login'
    iframe.hidden = true
    document.body.append(iframe)
    const form = document.createElement('form')
    form.method = 'POST'
    form.action = data.loginUrl
    form.target = iframe.name
    const fields = {
      username: data.username,
      password: data.password,
      'chap-id': data.chapId,
      'chap-challenge': data.chapChallenge,
      'chap-response': routerosChapResponse(data.chapId, data.chapChallenge, data.password),
      dst: data.dst ?? '',
      popup: 'true',
    }
    for (const [name, value] of Object.entries(fields)) {
      const input = document.createElement('input')
      input.type = 'hidden'
      input.name = name
      input.value = value
      form.append(input)
    }
    document.body.append(form)
    form.submit()
    form.remove()
  }

  async function pay() {
    handoffStarted.current = false
    setStatus('')
    const routerRedirect = {
      macAddress: searchParams.get('mac') ?? undefined,
      ipAddress: searchParams.get('ip') ?? undefined,
      loginUrl: searchParams.get('link-login') ?? undefined,
      chapId: searchParams.get('chap-id') ?? undefined,
      chapChallenge: searchParams.get('chap-challenge') ?? undefined,
      dst: searchParams.get('dst') ?? undefined,
    }
    const response = await marketplaceFetch(`/api/v1/matrix/captive/${encodeURIComponent(businessSlug ?? '')}/payments`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, packageId: selected, ...routerRedirect }) })
    const payload = await response.json().catch(() => ({})) as { data?: { status?: string; paymentReference?: string }; error?: { message?: string } }
    if (response.ok) {
      const reference = payload.data?.paymentReference
      setStatus('STK Push sent. Enter your M-PESA PIN.')
      if (reference) {
        const poll = window.setInterval(async () => {
          const statusResponse = await marketplaceFetch(`/api/v1/matrix/captive/${encodeURIComponent(businessSlug ?? '')}/status/${encodeURIComponent(reference)}`)
          const statusPayload = await statusResponse.json().catch(() => ({})) as { data?: { status?: string; provisioningStatus?: string; error?: string; hotspotUsername?: string; hotspotPassword?: string; loginUrl?: string; chapId?: string; chapChallenge?: string; dst?: string } }
          if (statusPayload.data) {
            if (statusPayload.data.status === 'connected') {
              const credentials = statusPayload.data.hotspotUsername && statusPayload.data.hotspotPassword
                ? ` HotSpot login: ${statusPayload.data.hotspotUsername} / ${statusPayload.data.hotspotPassword}.`
                : ''
              setStatus(`Internet connected successfully.${credentials}`)
              window.clearInterval(poll)
            }
            else if (statusPayload.data.status === 'failed') { setStatus(statusPayload.data.error ?? 'Payment or provisioning failed.'); window.clearInterval(poll) }
            else if (statusPayload.data.status === 'provisioned' && statusPayload.data.hotspotUsername && statusPayload.data.hotspotPassword && statusPayload.data.loginUrl && statusPayload.data.chapId && statusPayload.data.chapChallenge && !handoffStarted.current) {
              handoffStarted.current = true
              submitRouterLogin({ loginUrl: statusPayload.data.loginUrl, username: statusPayload.data.hotspotUsername, password: statusPayload.data.hotspotPassword, chapId: statusPayload.data.chapId, chapChallenge: statusPayload.data.chapChallenge, dst: statusPayload.data.dst })
              setStatus('Payment verified. RouterOS login submitted. Waiting for internet session...')
            } else setStatus(statusPayload.data.status === 'activating' ? 'Payment successful. Activating your internet access...' : 'Waiting for M-PESA confirmation...')
          }
        }, 3000)
      }
    } else setStatus(payload.error?.message ?? 'Payment could not be started.')
  }

  async function redeemVoucher() {
    setStatus('')
    const response = await marketplaceFetch(`/api/v1/matrix/captive/${encodeURIComponent(businessSlug ?? '')}/voucher/redeem`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: voucherCode }) })
    const payload = await response.json().catch(() => ({})) as { data?: { status?: string }; error?: { message?: string } }
    setStatus(response.ok ? 'Voucher accepted. Activating your internet access...' : payload.error?.message ?? 'Voucher could not be redeemed.')
  }

  const duration = (seconds: number) => seconds >= 86400 ? `${Math.round(seconds / 86400)} Day${seconds >= 172800 ? 's' : ''}` : seconds >= 3600 ? `${Math.round(seconds / 3600)} Hour${seconds >= 7200 ? 's' : ''}` : `${Math.round(seconds / 60)} Minutes`
  const selectedPackage = packages.find((item) => item.id === selected)
  return <main className="matrix-captive-page"><section className="matrix-captive-card"><div className="matrix-captive-brand"><Wifi size={24} /><div><b>{businessSlug?.replace(/-/g, ' ')}</b><span>Secure Wi-Fi</span></div></div><header className="matrix-captive-heading"><span>ELITE NETWORK ACCESS</span><h1>Choose your internet package</h1><p>Select an available package, then approve the M-PESA prompt on your phone.</p></header><div className="matrix-captive-packages">{packages.length ? packages.map((item) => <button type="button" key={item.id} className={selected === item.id ? 'active' : ''} onClick={() => setSelected(item.id)} aria-pressed={selected === item.id}><div className="matrix-captive-package-top"><b>{item.name}</b><span>{duration(item.durationSeconds)}</span></div><div className="matrix-captive-package-speeds"><span>↓ {item.downloadSpeedKbps ? `${item.downloadSpeedKbps / 1000} Mbps` : 'Router limit'}</span><span>↑ {item.uploadSpeedKbps ? `${item.uploadSpeedKbps / 1000} Mbps` : 'Router limit'}</span></div><strong>KSh {item.priceKes.toLocaleString('en-KE')}</strong></button>) : <div className="matrix-captive-empty">No published packages are available.</div>}</div><label>M-PESA phone number<div className="matrix-captive-phone"><span>+254</span><input value={phone} onChange={(event) => setPhone(event.target.value)} inputMode="tel" placeholder="712 345 678" /></div></label>{selectedPackage && <div className="matrix-captive-summary"><span>Selected</span><b>{selectedPackage.name}</b><strong>KSh {selectedPackage.priceKes.toLocaleString('en-KE')}</strong></div>}<div className="matrix-captive-voucher"><span>Already have a voucher?</span><div><input value={voucherCode} onChange={(event) => setVoucherCode(event.target.value)} placeholder="Enter voucher code" /><button type="button" disabled={!voucherCode} onClick={() => void redeemVoucher()}>Redeem</button></div></div>
<button className="matrix-captive-pay" type="button" disabled={!selected || !phone || !/^(?:0?7\d{8}|254\d{9})$/.test(phone.replace(/[\s-]/g, ''))} onClick={() => void pay()}><ReceiptText size={17} /> Pay with M-PESA</button>{status && <div className="matrix-captive-status" role="status">{status}</div>}<small>Internet is activated only after verified payment and MikroTik confirmation.</small></section></main>
}
