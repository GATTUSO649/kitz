import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Activity, AlertTriangle, ArrowLeft, Bell, Building2, Check, CircleHelp, Clock3, CreditCard, Download, Eye, LayoutDashboard, LogOut, MapPin, Menu, Package, Power, RefreshCw, Router, Save, Search, Settings, ShieldCheck, TicketCheck, Trash2, Users, Wifi, BarChart3, ReceiptText, X, Bolt, Network, Plug, ChevronRight } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { marketplaceFetch } from './api'
import { routerosChapResponse } from './routeros-chap'
import { SiteImage } from './SiteImages'
import './network-discovery.css'
import './matrix-router-management.css'
import './matrix-router-workspace.css'
import './captive-portal-templates.css'
import './enterprise-captive-theme.css'
import { RouterTopology, deriveInterfaceRates, normalizeRouterDevices, normalizeRouterInterfaces, type InterfaceCounterSample } from './RouterTopology'

type MatrixSession = { accountId: string; name: string; email: string; role: string; businessId: string | null; businessName: string | null; businessStatus: string | null; permissions?: string[] }

const routerSubpages = [
  ['router-overview', 'Router Overview'], ['router-registration', 'Add Router'], ['network-discovery', 'Network Discovery'], ['router-details', 'Router Details'], ['hotspot-management', 'Hotspot Users'], ['client-management', 'Active Sessions'], ['router-configuration', 'Configuration'], ['traffic-monitoring', 'Traffic Monitoring'], ['security-access', 'Security & Access'], ['logs-events', 'Logs & Events'],
] as const

const ownerModules = [
  ['dashboard', 'Dashboard', LayoutDashboard, 'OVERVIEW'],
  ['subscribers', 'Subscribers', Users, 'CUSTOMERS'],
  ['sessions', 'Live Sessions', Activity, 'NETWORK'], ['pppoe-users', 'PPPoE Users', Users, 'NETWORK'], ['radius-sessions', 'RADIUS Sessions', Activity, 'NETWORK'], ['nas', 'NAS / Routers', Router, 'NETWORK'], ['devices', 'Devices', Network, 'NETWORK'], ['fiber', 'Fiber Map', MapPin, 'NETWORK'],
  ['services', 'Services', Wifi, 'SERVICES'],
  ['packages', 'Internet Packages', Package, 'PACKAGES'], ['pppoe-packages', 'PPPoE Packages', Package, 'PACKAGES'], ['hotspot-packages', 'Hotspot Packages', Wifi, 'PACKAGES'], ['vouchers', 'Vouchers', TicketCheck, 'PACKAGES'],
  ['payments', 'Payments', ReceiptText, 'BILLING'], ['invoices', 'Invoices', ReceiptText, 'BILLING'], ['transactions', 'Transactions', ReceiptText, 'BILLING'], ['expenses', 'Expenses', CreditCard, 'BILLING'],
  ['communications', 'Communications', Bell, 'OUTREACH'],
  ['reports', 'Reports & Analytics', BarChart3, 'INSIGHTS'],
  ['staff', 'Staff Management', Users, 'SYSTEM'], ['settings', 'Settings', Settings, 'SYSTEM'], ['audit', 'Audit Log', Activity, 'SYSTEM'], ['system-status', 'System Status', Activity, 'SYSTEM'], ['profile', 'Profile', Users, 'SYSTEM'],
] as const

const ownerNavigationGroups: Array<{ id: string; label: string; Icon: LucideIcon; items: Array<{ id: string; label: string; Icon: LucideIcon }> }> = [
  { id: 'network', label: 'Network Management', Icon: Network, items: [
    { id: 'nas', label: 'NAS / Routers', Icon: Router }, { id: 'radius-sessions', label: 'RADIUS Sessions', Icon: Activity }, { id: 'devices', label: 'Devices', Icon: Network }, { id: 'fiber', label: 'Fiber Map', Icon: MapPin }, { id: 'services', label: 'Services', Icon: Wifi },
  ] },
  { id: 'packages', label: 'Internet Packages', Icon: Package, items: [
    { id: 'packages', label: 'All Internet Packages', Icon: Package }, { id: 'hotspot-packages', label: 'Hotspot Packages', Icon: Wifi }, { id: 'pppoe-packages', label: 'PPPoE Packages', Icon: Package },
  ] },
  { id: 'subscribers', label: 'Subscriber Management', Icon: Users, items: [
    { id: 'subscribers', label: 'Subscribers', Icon: Users }, { id: 'pppoe-users', label: 'PPPoE Users', Icon: Users }, { id: 'sessions', label: 'Live Sessions', Icon: Activity },
  ] },
  { id: 'hotspot', label: 'Hotspot Management', Icon: Wifi, items: [
    { id: 'vouchers', label: 'Vouchers', Icon: TicketCheck }, { id: 'portal', label: 'Captive Portal', Icon: Plug },
  ] },
  { id: 'finance', label: 'Financial Management', Icon: CreditCard, items: [
    { id: 'payments', label: 'Payments', Icon: ReceiptText }, { id: 'transactions', label: 'Transactions', Icon: ReceiptText }, { id: 'invoices', label: 'Invoices', Icon: ReceiptText }, { id: 'expenses', label: 'Expenses', Icon: CreditCard }, { id: 'reports', label: 'Reports & Analytics', Icon: BarChart3 },
  ] },
  { id: 'staff', label: 'Staff Management', Icon: Users, items: [
    { id: 'staff', label: 'Staff Members', Icon: Users },
  ] },
  { id: 'business', label: 'Business Management', Icon: Building2, items: [
    { id: 'business', label: 'Business Profile', Icon: Building2 }, { id: 'settings', label: 'Business Settings', Icon: Settings }, { id: 'profile', label: 'Profile & Security', Icon: Users },
  ] },
  { id: 'referrals', label: 'Referral & Rewards', Icon: TicketCheck, items: [
    { id: 'referrals', label: 'Refer & Earn', Icon: TicketCheck },
  ] },
  { id: 'subscription', label: 'Plan & Billing', Icon: CreditCard, items: [
    { id: 'subscription', label: 'Current Plan & Billing', Icon: CreditCard },
  ] },
  { id: 'operations', label: 'Operations', Icon: Settings, items: [
    { id: 'communications', label: 'Communications', Icon: Bell }, { id: 'notifications', label: 'Notifications', Icon: Bell }, { id: 'support', label: 'Help & Support', Icon: CircleHelp }, { id: 'audit', label: 'Audit Log', Icon: Activity }, { id: 'system-status', label: 'System Status', Icon: Activity },
  ] },
]

function ownerNavigationItemIsActive(id: string, active: string): boolean {
  if (id === 'nas') return active === 'nas' || routerSubpages.some(([subpage]) => subpage === active)
  if (id === 'fiber') return active === 'fiber' || active === 'network-map'
  if (id === 'devices') return active === 'devices'
  return id === active
}

function ownerNavigationGroupContainsActive(group: (typeof ownerNavigationGroups)[number], active: string): boolean {
  return group.items.some((item) => ownerNavigationItemIsActive(item.id, active))
}

async function matrixFetch<T>(path: string, init?: RequestInit, options?: { dispatchUnavailable?: boolean }): Promise<T> {
  const response = await marketplaceFetch(path, { credentials: 'include', ...init }, options)
  const payload = await response.json().catch(() => ({})) as { data?: T; error?: { message?: string } }
  if (!response.ok) throw new Error(payload.error?.message ?? 'MATRIX request failed.')
  return payload.data as T
}

const matrixCaptivePortalTemplates = [
  { id: 'neon', name: 'Executive Navy', effect: 'Dark navy, structured hierarchy, and high-contrast actions.' },
  { id: 'new-year', name: 'Corporate Green', effect: 'Professional green accent with a formal operational tone.' },
  { id: 'new-year-champagne', name: 'Refined Blue', effect: 'Clean blue surfaces with restrained corporate branding.' },
  { id: 'nimbus', name: 'Cloud Operations', effect: 'Light neutral workspace with clear package comparison.' },
  { id: 'pebble', name: 'Minimal Access', effect: 'Low-noise layout optimized for fast customer decisions.' },
  { id: 'poster', name: 'Enterprise Editorial', effect: 'Strong typography, prominent pricing, and concise content.' },
  { id: 'how-to-purchase', name: 'Guided Checkout', effect: 'A controlled three-step flow from plan selection to payment.' },
  { id: 'voucher-access', name: 'Voucher + M-PESA', effect: 'Balanced enterprise layout for voucher and paid access.' },
  { id: 'choose-plan', name: 'Plan Comparison', effect: 'Comparison-first layout for duration, speed, and price.' },
] as const
type MatrixCaptivePortalTemplate = (typeof matrixCaptivePortalTemplates)[number]['id']

async function matrixFetchQuiet<T>(path: string, init?: RequestInit): Promise<T> {
  return matrixFetch<T>(path, init, { dispatchUnavailable: false })
}

function MatrixPortalShell({ admin = false, staff = false, children }: { admin?: boolean; staff?: boolean; children: (active: string, session: MatrixSession | null) => ReactNode }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const [session, setSession] = useState<MatrixSession | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<Array<{ type: string; id: string; label: string; detail: string; section: string }>>([])
  const [searchNotice, setSearchNotice] = useState('')
  const [searching, setSearching] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const routerSubpageMatch = location.pathname.match(/\/router\/([^/]+)/)
  const nasMatch = location.pathname.match(/\/nas(?:\/([^/]+))?/)
  const dashboardNasMatch = location.pathname.match(/\/dashboard\/nas(?:\/([^/]+))?/)
  const normalizeNasSubpage = (value?: string) => {
    if (!value) return 'nas'
    if (value.startsWith('router-')) return value
    if (value === 'overview') return 'router-overview'
    if (value === 'registration' || value === 'create') return 'router-registration'
    if (value === 'details') return 'router-details'
    return value
  }
  const directRouteMap: Record<string, string> = {
    '/users': 'subscribers', '/active-users': 'sessions',
    '/network-map': 'network-map', '/tr069': 'tr069', '/cpe': 'tr069', '/equipment': 'equipment', '/packages': 'packages', '/vouchers': 'vouchers', '/payments': 'payments', '/invoices': 'invoices', '/expenses': 'expenses', '/sms': 'sms', '/email': 'sms', '/whatsapp': 'sms', '/communications': 'communications',
    '/settings/branding': 'settings-branding', '/settings/network/hotspot': 'hotspot-settings', '/settings/network/pppoe': 'settings-pppoe', '/settings/billing/payments': 'payment-settings', '/settings/billing/fees': 'expenses', '/settings/communications': 'sms'
  }
  const active = routerSubpageMatch ? routerSubpageMatch[1] : nasMatch ? normalizeNasSubpage(nasMatch[1]) : dashboardNasMatch ? normalizeNasSubpage(dashboardNasMatch[1]) : (directRouteMap[location.pathname] ?? (/network-discovery|router-detection/.test(location.pathname) ? 'detection' : (searchParams.get('section') ?? 'dashboard')))
  const hideRouterManagementTitle = !admin && !staff && (active === 'profile' || active === 'settings' || active === 'routers' || active === 'nas' || active.startsWith('router-') || active === 'network-discovery' || active === 'hotspot-management' || active === 'client-management' || active === 'router-configuration' || active === 'traffic-monitoring' || active === 'security-access' || active === 'logs-events')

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

  async function search(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (searchQuery.trim().length < 2) { setSearchNotice('Enter at least two characters.'); return }
    setSearching(true)
    setSearchNotice('')
    try {
      const result = await matrixFetch<{ results: Array<{ type: string; id: string; label: string; detail: string; section: string }> }>(`/api/v1/matrix/search?q=${encodeURIComponent(searchQuery.trim())}`)
      setSearchResults(result.results)
      if (!result.results.length) setSearchNotice('No matching records.')
    } catch (error) { setSearchResults([]); setSearchNotice(error instanceof Error ? error.message : 'Search is unavailable.') } finally { setSearching(false) }
  }

  function openSearchResult(section: string) {
    const base = admin ? '/matrix-admin' : staff ? '/matrix-staff' : '/matrix-portal'
    setSearchOpen(false)
    setSearchQuery('')
    setSearchResults([])
    navigate(section === 'routers' ? `${base}/router/router-overview` : `${base}?section=${encodeURIComponent(section)}`)
  }

  const staffModules = [['dashboard', 'Dashboard', LayoutDashboard], ['payments', 'Payments', ReceiptText], ['customers', 'Customers', Users], ['sessions', 'Sessions', Activity], ['routers', 'Router Status', Router], ['notifications', 'Notifications', Bell], ['support', 'Support', CircleHelp]] as const
  const modules = admin
    ? [['dashboard', 'Dashboard', LayoutDashboard], ['businesses', 'Businesses', Building2], ['approvals', 'Business Approvals', ShieldCheck], ['subscriptions', 'Subscriptions', CreditCard], ['payments', 'Subscription Payments', ReceiptText], ['routers', 'Router Monitoring', Router], ['transactions', 'Platform Transactions', ReceiptText], ['analytics', 'Revenue Analytics', BarChart3], ['staff', 'Staff & Administrators', Users], ['notifications', 'Notifications', Bell], ['audit', 'Audit Logs', Activity], ['security', 'Security Centre', ShieldCheck], ['support', 'Support Management', CircleHelp], ['settings', 'Platform Settings', Settings]] as const
    : staff ? staffModules : ownerModules

  const portalLabel = admin ? 'MATRIX SUPER ADMIN' : staff ? 'MATRIX STAFF' : 'MATRIX PLATFORM'
  const sectionLabel = admin ? 'PLATFORM ADMINISTRATION' : staff ? 'BUSINESS STAFF' : 'BUSINESS MANAGEMENT'

  function navigateOwnerNavigation(id: string) {
    setMenuOpen(false)
    if (id === 'nas') navigate('/matrix-portal/nas')
    else if (id === 'fiber') navigate('/network-map')
    else navigate(`/matrix-portal?section=${encodeURIComponent(id)}`)
  }

  function navigateOwnerRouterSubpage(id: string) {
    setMenuOpen(false)
    navigate(`/matrix-portal/nas/${id}`)
  }

  return <main className="rental-seller-portal matrix-owner-portal">
    <header className="rental-seller-header">
      <button className="rental-seller-menu-toggle" type="button" aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={menuOpen} aria-controls="matrix-portal-navigation" onClick={() => setMenuOpen((open) => !open)}><Menu className="menu-open-icon" size={20} /><X className="menu-close-icon" size={20} /></button>
      <Link className="rental-seller-brand" to="/" aria-label="MATRIX home"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /><span>{portalLabel}</span></Link>
      <div className="rental-seller-header-actions">{!admin && <button type="button" aria-label="Global search" aria-expanded={searchOpen} aria-controls="matrix-global-search" onClick={() => { setSearchOpen((open) => !open); setSearchNotice('') }}><Search size={18} /></button>}<button type="button" aria-label="Notifications" onClick={() => navigate(`${admin ? '/matrix-admin' : staff ? '/matrix-staff' : '/matrix-portal'}?section=notifications`)}><Bell size={18} /></button>{!admin && <div className="matrix-profile-menu-wrap"><button className="matrix-profile-circle" type="button" aria-label="Open profile menu" aria-expanded={profileOpen} onClick={() => setProfileOpen((open) => !open)}>{(session?.name ?? 'GP').split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()}</button>{profileOpen && <div className="matrix-profile-menu"><div className="matrix-profile-menu__identity"><strong>{session?.name}</strong><span>{session?.email}</span></div><button type="button" onClick={() => { setProfileOpen(false); navigate('/matrix-portal?section=profile') }}>Profile</button><button type="button" onClick={() => { setProfileOpen(false); navigate('/matrix-portal?section=settings') }}>Settings</button><button type="button" onClick={() => { setProfileOpen(false); navigate('/matrix-portal?section=staff') }}>Staff</button><button type="button" onClick={() => { setProfileOpen(false); navigate('/matrix-portal?section=subscription') }}>Plan & billing</button><button type="button" onClick={() => { setProfileOpen(false); navigate('/matrix-portal?section=referrals') }}>Refer & Earn</button><button type="button" onClick={() => { setProfileOpen(false); navigate('/matrix-portal?section=audit') }}>Audit log</button><button type="button" onClick={() => { setProfileOpen(false); navigate('/matrix-portal?section=support') }}>Feedback</button><button type="button" onClick={() => { setProfileOpen(false); navigate('/matrix-portal?section=system-status') }}>System status</button></div>}</div>}<button type="button" onClick={() => void logout()} aria-label="Logout"><LogOut size={18} /></button></div>
    </header>
    {searchOpen && !admin && <div className="rental-shop-profile-panel" id="matrix-global-search" role="search">
      <form className="rental-seller-form" onSubmit={(event) => void search(event)}><label>Search customers, routers, packages and payments<input autoFocus minLength={2} maxLength={100} value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} /></label><button type="submit" disabled={searching}>{searching ? 'Searching…' : 'Search'}</button></form>
      {searchNotice && <div className="rental-note" role="status">{searchNotice}</div>}
      {searchResults.map((result) => <button className="matrix-module-status" type="button" key={`${result.type}:${result.id}`} onClick={() => openSearchResult(result.section)}><b>{result.label}</b><span>{result.type} · {result.detail}</span></button>)}
    </div>}
    <div className="rental-seller-layout">
      {menuOpen && <button className="rental-seller-menu-backdrop" type="button" aria-label="Close navigation menu" onClick={() => setMenuOpen(false)} />}
      <aside className={`rental-seller-sidebar${menuOpen ? ' is-open' : ''}`} id="matrix-portal-navigation"><span className="rental-seller-section-label">{sectionLabel}</span>
        {!admin && !staff ? <MatrixOwnerNavigation key={active} active={active} onNavigate={navigateOwnerNavigation} onRouterSubpage={navigateOwnerRouterSubpage} /> : <nav aria-label="MATRIX portal navigation">{modules.map(([id, label, Icon, section]) => <div className="matrix-router-nav-group" key={id}>{section && (!modules[modules.findIndex((item) => item[0] === id) - 1]?.[3] || modules[modules.findIndex((item) => item[0] === id) - 1]?.[3] !== section) && <span className="rental-seller-section-label matrix-nav-section">{section}</span>}<button type="button" className={active === id || (id === 'nas' && active.startsWith('router-')) ? 'active' : ''} onClick={() => { setMenuOpen(false); const base = admin ? '/matrix-admin' : '/matrix-staff'; if (id === 'nas') navigate(`${base}/nas`); else navigate(`${base}?section=${encodeURIComponent(id)}`) }}><Icon size={17} /><span>{label}</span></button>{id === 'nas' && <div className="matrix-router-subnav">{routerSubpages.map(([subId, subLabel]) => <button type="button" key={subId} className={active === subId ? 'active' : ''} onClick={() => { setMenuOpen(false); const base = admin ? '/matrix-admin' : '/matrix-staff'; navigate(`${base}/nas/${subId}`) }}><span>{subLabel}</span></button>)}</div>}</div>)}</nav>}
        <div className="rental-seller-sidebar-footer"><ShieldCheck size={16} /><span>{admin ? 'Super Admin account' : staff ? 'Authorized staff account' : 'Business owner account'}</span></div></aside>
      <section className="rental-seller-main">
        {!hideRouterManagementTitle && <div className="rental-seller-title"><div><span>{portalLabel}</span><h1>{admin ? 'Super Admin Dashboard' : staff ? 'Staff Dashboard' : 'Business Portal'}</h1></div></div>}
        {loading ? <div className="rental-loading">Loading MATRIX PLATFORM...</div> : children(active, session)}
      </section>
    </div>
  </main>
}

function MatrixOwnerNavigation({ active, onNavigate, onRouterSubpage }: { active: string; onNavigate: (id: string) => void; onRouterSubpage: (id: string) => void }) {
  const [expandedOwnerGroups, setExpandedOwnerGroups] = useState<Set<string>>(() => new Set(ownerNavigationGroups.filter((group) => ownerNavigationGroupContainsActive(group, active)).map((group) => group.id)))

  return <nav aria-label="MATRIX portal navigation">
    <button type="button" className={active === 'dashboard' ? 'active' : ''} onClick={() => onNavigate('dashboard')}><LayoutDashboard size={17} /><span>Dashboard</span></button>
    {ownerNavigationGroups.map((group) => {
      const GroupIcon = group.Icon
      const expanded = expandedOwnerGroups.has(group.id)
      const groupActive = ownerNavigationGroupContainsActive(group, active)
      return <div className="matrix-router-nav-group" key={group.id}>
        <button type="button" className={`matrix-owner-nav-parent${groupActive ? ' active' : ''}`} aria-expanded={expanded} aria-controls={`matrix-owner-nav-${group.id}`} onClick={() => setExpandedOwnerGroups((current) => {
          const next = new Set(current)
          if (next.has(group.id)) next.delete(group.id)
          else next.add(group.id)
          return next
        })}><GroupIcon size={17} /><span>{group.label}</span><ChevronRight className="matrix-owner-nav-chevron" size={15} /></button>
        {expanded && <div className="matrix-owner-nav-children" id={`matrix-owner-nav-${group.id}`}>
          {group.items.map((item) => {
            const ItemIcon = item.Icon
            return <div className="matrix-owner-nav-item" key={item.id}>
              <button type="button" className={ownerNavigationItemIsActive(item.id, active) ? 'active' : ''} onClick={() => onNavigate(item.id)}><ItemIcon size={16} /><span>{item.label}</span></button>
              {item.id === 'nas' && <div className="matrix-owner-nav-router-subpages">{routerSubpages.map(([subId, subLabel]) => <button type="button" key={subId} className={active === subId ? 'active' : ''} onClick={() => onRouterSubpage(subId)}><span>{subLabel}</span></button>)}</div>}
            </div>
          })}
        </div>}
      </div>
    })}
  </nav>
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return <div className="matrix-empty-state"><div><Wifi size={26} /></div><h3>{title}</h3><p>{text}</p></div>
}


export function MatrixRouterManagementLegacy({ subpage }: { subpage: string }) {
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

  useEffect(() => {
    const refresh = () => setRefreshNonce((value) => value + 1)
    window.addEventListener('matrix-routers-updated', refresh)
    return () => window.removeEventListener('matrix-routers-updated', refresh)
  }, [])

  if (loading) return <div className="matrix-connector-loading">Loading connector data...</div>
  if (error) return <div className="matrix-connector-error">{error}</div>

  const online = routers.filter((router) => router.status === 'online').length
  const detected = routers.map((router) => ({ name: router.name || 'MikroTik Router', gateway: router.gatewayIp || router.managementAddress || '-', status: router.status }))
  const titleMap: Record<string, string> = { 'router-overview': 'Router Overview', 'router-registration': 'Router Registration', 'network-discovery': 'Network Discovery', 'router-details': 'Router Details', 'hotspot-management': 'Hotspot Management', 'client-management': 'Client Management', 'router-configuration': 'Router Configuration', 'traffic-monitoring': 'Traffic Monitoring', 'security-access': 'Security & Access', 'logs-events': 'Logs & Events' }

  if (subpage !== 'router-overview') {
    return <section className="matrix-connector-page"><header className="matrix-connector-header"><div className="matrix-connector-title"><div className="matrix-connector-router-icon"><Router size={30} /></div><div><span>MATRIX ROUTER MANAGEMENT</span><h1>{titleMap[subpage]}</h1><p>Live data from registered MikroTik routers and authenticated WinBox provisioning.</p></div></div></header><div className="matrix-subpage-grid"><section className="matrix-connector-panel"><header><h2>Registered Routers</h2><span>{routers.length} devices</span></header><div className="matrix-detected-table"><table><thead><tr><th>Network / Router</th><th>Gateway</th><th>Status</th><th>Action</th></tr></thead><tbody>{routers.map((router) => <tr key={router.id}><td><b>{router.name}</b></td><td>{router.gatewayIp || router.managementAddress || '-'}</td><td><span className={`matrix-status-pill ${router.status === 'online' ? 'online' : 'offline'}`}>{router.status}</span></td><td><button type="button"><Eye size={14} /></button></td></tr>)}</tbody></table></div>{!routers.length && <div className="matrix-connector-empty">No registered routers are available.</div>}</section><section className="matrix-connector-panel"><header><h2>Recent Sessions</h2><span>{sessions.length} records</span></header><div className="matrix-connector-logs">{sessions.slice(0,8).map((session) => <div className="matrix-connector-log-row" key={session.id}><span>{session.startedAt ? new Date(session.startedAt).toLocaleString() : '-'}</span><b>{session.username || 'Unknown client'}</b><span className={`matrix-status-pill ${session.status === 'active' ? 'online' : 'offline'}`}>{session.status}</span></div>)}</div>{!sessions.length && <div className="matrix-connector-empty">No session records have been reported.</div>}</section></div></section>
  }

  const connectorOnline = Boolean(overview?.connectorAvailable)
  const lastSync = overview?.latestSnapshots?.[0]?.collectedAt
  return <section className="matrix-connector-page">
    <header className="matrix-connector-header"><div className="matrix-connector-title"><div className="matrix-connector-router-icon"><Router size={34} /></div><div><span>MATRIX ROUTER MANAGEMENT</span><h1>Router Overview</h1><p>Live router and client status.</p></div></div></header>
    <div className="matrix-connector-kpis">
      <article><div className="matrix-kpi-main"><div className="matrix-kpi-icon"><Plug size={22} /></div><div><span>Connector Status</span><b>{connectorOnline ? 'Online' : 'Offline'}</b><small>{connectorOnline ? 'Connected to MATRIX' : 'No active connector'}</small></div></div></article>
      <article><div className="matrix-kpi-icon"><Router size={22} /></div><div><span>Connected Routers</span><b>{online}</b><small>of {routers.length} registered</small><i><em style={{ width: `${routers.length ? (online / routers.length) * 100 : 0}%` }} /></i></div></article>
      <article><div className="matrix-kpi-icon"><Users size={22} /></div><div><span>Synced Data</span><b>{lastSync ? '100%' : '0%'}</b><small>{lastSync ? 'Snapshot available' : 'Waiting for sync'}</small></div></article>
      <article><div className="matrix-kpi-icon clock"><Activity size={22} /></div><div><span>Uptime</span><b>—</b><small>Reported by connector</small></div></article>
      <article><div className="matrix-kpi-icon bars"><BarChart3 size={22} /></div><div><span>Last Sync</span><b>{lastSync ? new Date(lastSync).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Never'}</b><small>{lastSync ? 'Sync reported' : 'No snapshot'}</small></div></article>
    </div>
    <div className="matrix-connector-main-grid">
      <section className="matrix-connector-panel"><header><h2><Settings size={18} /> WinBox Provisioning</h2></header><div className="matrix-connector-information"><div className="matrix-laptop"><Router size={48} /><span>✓</span></div><dl><div><dt>Connector Version</dt><dd>1.0.0</dd></div><div><dt>Application Status</dt><dd className="status-green">{connectorOnline ? 'Running' : 'Unavailable'}</dd></div><div><dt>Service Status</dt><dd className="status-green">{connectorOnline ? 'Active' : 'Offline'}</dd></div><div><dt>Machine Name</dt><dd>{overview?.agents?.[0]?.machineName || 'Not reported'}</dd></div><div><dt>Operating System</dt><dd>{overview?.agents?.[0]?.operatingSystem || 'Not reported'}</dd></div><div><dt>Last Heartbeat</dt><dd>{overview?.agents?.[0]?.lastSeenAt ? new Date(overview.agents[0].lastSeenAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Never'}</dd></div></dl></div></section>
      <section className="matrix-connector-panel"><header><h2><Bolt size={18} /> Quick Actions</h2></header><div className="matrix-connector-actions"><button type="button" onClick={() => navigate('/matrix-portal/router/network-discovery')}><Network size={22} /><span>Discover Networks</span></button><button type="button" onClick={() => navigate('/matrix-portal/router/router-registration')}><Router size={22} /><span>Register Router</span></button><button type="button" onClick={() => setRefreshNonce((value) => value + 1)}><RefreshCw size={22} /><span>Sync Now</span></button><button type="button" onClick={() => navigate('/matrix-portal/router/router-configuration')}><Settings size={22} /><span>Configure Routers</span></button><button type="button" onClick={() => navigate('/matrix-portal/router/logs-events')}><Activity size={22} /><span>View Diagnostics</span></button><button type="button" onClick={() => setRefreshNonce((value) => value + 1)}><RefreshCw size={22} /><span>Restart Connector</span></button></div></section>
    </div>
    <div className="matrix-connector-bottom-grid">
      <section className="matrix-connector-panel"><header><h2><Wifi size={18} /> Detected Networks &amp; Routers</h2><button type="button">View All <span>→</span></button></header><div className="matrix-detected-table"><table><thead><tr><th>Network / Router</th><th>Gateway</th><th>Status</th><th>Action</th></tr></thead><tbody>{detected.map((router) => <tr key={router.gateway}><td>{router.name}</td><td>{router.gateway}</td><td><span className={`matrix-status-pill ${router.status === 'online' ? 'online' : 'offline'}`}>{router.status === 'online' ? 'Available' : 'Offline'}</span></td><td><button type="button"><Eye size={15} /></button></td></tr>)}</tbody></table></div>{!detected.length && <div className="matrix-connector-empty">No detected routers have been reported.</div>}</section>
      <section className="matrix-connector-panel"><header><h2><Activity size={18} /> Provisioning Logs</h2><button type="button">View All <span>→</span></button></header><div className="matrix-connector-logs">{sessions.slice(0,6).map((session) => <div className="matrix-connector-log-row" key={session.id}><span>{session.startedAt ? new Date(session.startedAt).toLocaleString() : '-'}</span><b>{session.status === 'active' ? 'Client session active' : 'Client session ended'}</b><span className="matrix-status-pill online">Success</span></div>)}</div>{!sessions.length && <div className="matrix-connector-empty">No connector events have been reported.</div>}</section>
      <section className="matrix-connector-panel matrix-health-panel"><header><h2><Activity size={18} /> MATRIX Provisioning Health</h2></header><div className="matrix-health-gauges"><div><b>{connectorOnline ? '98%' : '0%'}</b><span>Connectivity</span></div><div><b>{online ? '97%' : '0%'}</b><span>Performance</span></div><div><b>100%</b><span>Security</span></div></div></section>
    </div>
  </section>
}

async function workspaceFetchSimulationStart(routerId: string) {
  try {
    await matrixFetchQuiet<{ state: any }>(`/api/v1/matrix/routers/${encodeURIComponent(routerId)}/simulation/actions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'start' }) })
  } catch { /* Live router registration remains valid if development simulation is unavailable. */ }
}

function MatrixRouterLinkPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const resumeRouterId = searchParams.get('routerId')
  const [step, setStep] = useState<1|2|3|4|5>(resumeRouterId ? 2 : 1)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [copied, setCopied] = useState(false)
  const [form, setForm] = useState({ name:'' })
  const [router, setRouter] = useState<{ id:string; name:string } | null>(null)
  const [setup, setSetup] = useState<{ setupCommand:string; provisionUrl:string; expiresAt:string } | null>(null)
  const [status, setStatus] = useState<any>(null)
  const [resumeLoading, setResumeLoading] = useState(Boolean(resumeRouterId))
  const [resumeError, setResumeError] = useState('')
  const [businessSlug, setBusinessSlug] = useState('')
  const [setupLoading, setSetupLoading] = useState(false)
  const [setupNotice, setSetupNotice] = useState('')
  const [tillNumber, setTillNumber] = useState('')
  const [tillSaved, setTillSaved] = useState(false)
  const [portalSaved, setPortalSaved] = useState(false)
  const [portalUrl, setPortalUrl] = useState('')
  const [portalTemplate, setPortalTemplate] = useState<MatrixCaptivePortalTemplate>('neon')
  const [portalColour, setPortalColour] = useState('#0EA5E9')
  const [setupPackages, setSetupPackages] = useState<any[]>([])
  const [setupPackageForm, setSetupPackageForm] = useState({ name: '', priceKes: '100', durationMinutes: '60', dataLimitMb: '', downloadMbps: '', uploadMbps: '', deviceLimit: '1', routerProfileName: '' })
  const [setupSettingsBusy, setSetupSettingsBusy] = useState('')
  const [setupPackageBusy, setSetupPackageBusy] = useState(false)

  useEffect(() => {
    if (step !== 3 || !router) return
    let cancelled = false
    const loadPortalSetup = async () => {
      setSetupLoading(true)
      setSetupNotice('')
      try {
        const business = await matrixFetchQuiet<{ slug: string }>('/api/v1/matrix/business')
        const [paymentResult, portalResult, packagesResult] = await Promise.allSettled([
          matrixFetchQuiet<MatrixPaymentConfigView>('/api/v1/matrix/payment-settings'),
          matrixFetchQuiet<{ portal: PortalConfig; captiveUrl: string }>(`/api/v1/matrix/portal/${encodeURIComponent(business.slug)}/config`),
          matrixFetchQuiet<any[]>('/api/v1/matrix/packages'),
        ])
        if (cancelled) return
        setBusinessSlug(business.slug)
        if (paymentResult.status === 'fulfilled') {
          setTillNumber(paymentResult.value.tillNumber ?? '')
          setTillSaved(Boolean(paymentResult.value.configured && paymentResult.value.tillNumber))
        }
        if (portalResult.status === 'fulfilled') {
          const portal = portalResult.value.portal
          const nextTemplate = matrixCaptivePortalTemplates.some((item) => item.id === portal.template) ? portal.template as MatrixCaptivePortalTemplate : 'neon'
          setPortalTemplate(nextTemplate)
          setPortalColour(portal.primaryColor || '#0EA5E9')
          setPortalUrl(`${window.location.origin}/wifi-portal/${encodeURIComponent(business.slug)}`)
          setPortalSaved(Boolean(portal.enabled && portal.template === nextTemplate && portal.primaryColor && matrixCaptivePortalTemplates.some((item) => item.id === portal.template)))
        }
        if (packagesResult.status === 'fulfilled') setSetupPackages(packagesResult.value.filter((item) => item.routerId === router.id))
        if (paymentResult.status === 'rejected' || portalResult.status === 'rejected' || packagesResult.status === 'rejected') {
          setSetupNotice('Some saved setup details could not be loaded. Review each section before continuing.')
        }
      } catch {
        if (!cancelled) setSetupNotice('Billing and portal settings could not be loaded. Try again.')
      } finally { if (!cancelled) setSetupLoading(false) }
    }
    void loadPortalSetup()
    return () => { cancelled = true }
  }, [step, router?.id])

  useEffect(() => {
    if (!resumeRouterId) return
    let cancelled = false
    const resume = async () => {
      setResumeLoading(true)
      setStep(2)
      setSetup(null)
      setRouter(null)
      setBusy(true)
      setResumeError('')
      try {
        const progress = await matrixFetchQuiet<any>(`/api/router/${encodeURIComponent(resumeRouterId)}/status`)
        if (cancelled) return
        const existingRouter = progress.router as { id:string; name:string }
        setRouter({ id: existingRouter.id, name: existingRouter.name })
        setStatus(progress)
        if (progress.stages?.synchronized) {
          setStep(3)
          return
        }
        if (progress.stages?.authenticated) {
          setStep(3)
          return
        }
        const generated = progress.stages?.tokenGenerated
          ? await matrixFetchQuiet<{ setupCommand:string; provisionUrl:string; expiresAt:string }>(`/api/router/${encodeURIComponent(existingRouter.id)}/regenerate-token`, { method:'POST' })
          : await matrixFetchQuiet<{ setupCommand:string; provisionUrl:string; expiresAt:string }>('/api/router/provision/generate', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ routerId:existingRouter.id, expiresInHours:24 }) })
        if (cancelled) return
        setSetup(generated)
        setStep(2)
      } catch (error) {
        if (!cancelled) setResumeError('Router setup could not be loaded. Return to the router list and retry.')
      } finally {
        if (!cancelled) {
          setBusy(false)
          setResumeLoading(false)
        }
      }
    }
    void resume()
    return () => { cancelled = true }
  }, [resumeRouterId, navigate])

  useEffect(() => {
    if (!router || step !== 2) return
    let stopped = false
    const poll = async () => {
      try {
        const value = await matrixFetchQuiet<any>(`/api/router/${encodeURIComponent(router.id)}/status`)
        if (stopped) return
        setStatus(value)
        if (value.stages?.authenticated) setStep(3)
      } catch { /* The status endpoint remains the source of truth. */ }
    }
    void poll()
    const timer = window.setInterval(() => void poll(), 4000)
    return () => { stopped = true; window.clearInterval(timer) }
  }, [router, step])

  async function register(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true); setNotice('')
    try {
      const created = await matrixFetchQuiet<{ id:string; name:string }>('/api/v1/matrix/routers', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ name: form.name, connectionMethod:'api' }) })
      setRouter(created)
      window.dispatchEvent(new Event('matrix-routers-updated'))
      await workspaceFetchSimulationStart(created.id)
      const generated = await matrixFetchQuiet<{ setupCommand:string; provisionUrl:string; expiresAt:string }>('/api/router/provision/generate', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ routerId:created.id, expiresInHours:24 }) })
      setSetup(generated)
      setStep(2)
      setNotice('Router registered and provisioning command generated.')
    } catch (error) {
      setNotice('Router registration could not be completed. Check your account permissions and try again.')
    } finally { setBusy(false) }
  }

  async function copyCommand() {
    if (!setup) return
    try { await navigator.clipboard.writeText(setup.setupCommand); setCopied(true); setNotice('Provisioning command copied.') }
    catch { setNotice('Copy failed. Select the command and copy it manually.') }
  }

  async function verifyConnection() {
    if (!router) return
    setBusy(true)
    try {
      const value = await matrixFetchQuiet<any>(`/api/router/${encodeURIComponent(router.id)}/status`)
      setStatus(value)
      if (value.stages?.authenticated) setStep(3)
      else setNotice('The router is not authenticated yet. Run the command in WinBox and wait for a heartbeat.')
    } catch { setNotice('Connection verification is unavailable. Try again.') } finally { setBusy(false) }
  }

  async function regenerate() {
    if (!router) return
    setBusy(true)
    try {
      const generated = await matrixFetchQuiet<{ setupCommand:string; provisionUrl:string; expiresAt:string }>(`/api/router/${encodeURIComponent(router.id)}/regenerate-token`, { method:'POST' })
      setSetup(generated); setCopied(false); setStep(2); setNotice('Provisioning command regenerated.')
    } catch { setNotice('A new setup command could not be generated. Try again.') } finally { setBusy(false) }
  }

  async function saveSetupTill() {
    if (!/^\d{5,20}$/.test(tillNumber) || !router) return
    setSetupSettingsBusy('till')
    setSetupNotice('')
    try {
      const saved = await matrixFetchQuiet<MatrixPaymentConfigView>('/api/v1/matrix/payment-settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tillNumber }) })
      setTillSaved(Boolean(saved.configured && saved.tillNumber === tillNumber))
      setSetupNotice('M-PESA Till saved.')
    } catch { setTillSaved(false); setSetupNotice('Till could not be saved. Check payment setup and try again.') }
    finally { setSetupSettingsBusy('') }
  }

  async function saveSetupPortal() {
    if (!businessSlug || !router) return
    setSetupSettingsBusy('portal')
    setSetupNotice('')
    try {
      await matrixFetchQuiet<{ captiveUrl: string }>(`/api/v1/matrix/portal/${encodeURIComponent(businessSlug)}/config`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: true, template: portalTemplate, primaryColor: portalColour, loginMethod: 'hotspot_user' }) })
      setPortalUrl(`${window.location.origin}/wifi-portal/${encodeURIComponent(businessSlug)}`)
      setPortalSaved(true)
      setSetupNotice('Customer billing page appearance saved.')
    } catch { setPortalSaved(false); setSetupNotice('Portal design could not be saved. Try again.') }
    finally { setSetupSettingsBusy('') }
  }

  async function addSetupPackage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!router) return
    setSetupPackageBusy(true)
    setSetupNotice('')
    try {
      const created = await matrixFetchQuiet<any>('/api/v1/matrix/packages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        name: setupPackageForm.name.trim(),
        description: 'Hotspot package',
        priceKes: Number(setupPackageForm.priceKes),
        durationSeconds: Number(setupPackageForm.durationMinutes) * 60,
        dataLimitMb: setupPackageForm.dataLimitMb ? Number(setupPackageForm.dataLimitMb) : undefined,
        downloadSpeedKbps: setupPackageForm.downloadMbps ? Number(setupPackageForm.downloadMbps) * 1000 : undefined,
        uploadSpeedKbps: setupPackageForm.uploadMbps ? Number(setupPackageForm.uploadMbps) * 1000 : undefined,
        deviceLimit: Number(setupPackageForm.deviceLimit),
        routerId: router.id,
        routerProfileName: setupPackageForm.routerProfileName.trim() || undefined,
        status: 'active',
      }) })
      setSetupPackages((current) => [created, ...current])
      setSetupPackageForm((current) => ({ ...current, name: '' }))
      setSetupNotice(`${created.name} added to this router and customer billing page.`)
    } catch { setSetupNotice('Package could not be added. Check its values and try again.') }
    finally { setSetupPackageBusy(false) }
  }

  const hasActiveSetupPackage = setupPackages.some((item) => item.routerId === router?.id && item.status === 'active')
  const canContinueSetup = Boolean(tillSaved && portalSaved && hasActiveSetupPackage)

  const stages = [
    ['Router registered','router registered'], ['Token generated','provisioning command'], ['Configuration downloaded','router script downloaded'], ['Configuration imported','router script imported'], ['Router authenticated','authenticated handshake'], ['Router connected','online heartbeat'], ['Router synchronized','configuration synchronized'],
  ]

  return <section className="matrix-router-onboarding"><header className="matrix-router-create-banner"><div><span>MATRIX PLATFORM</span><h1>Router provisioning</h1></div><div><span>NAS / ROUTERS</span><h2>Register a MikroTik router</h2><p>Create the router record and continue with its setup.</p></div></header>
    <div className="matrix-link-steps"><article className={step===1?'active':''}><span>1</span><b>Identity</b></article><i /><article className={step===2?'active':''}><span>2</span><b>Provision</b></article><i /><article className={step===3?'active':''}><span>3</span><b>Billing &amp; portal</b></article><i /><article className={step===4?'active':''}><span>4</span><b>Services</b></article><i /><article className={step===5?'active':''}><span>5</span><b>Done</b></article></div>
    {notice && <div className="rental-note" role="status">{notice}</div>}
    {setupNotice && <div className="matrix-router-setup-notice" role="status">{setupNotice}</div>}
    {step===1 && <section className="matrix-router-register-wrap"><section className="matrix-link-card matrix-router-register-card"><header><h2>Router identity</h2><p>Enter only the name you want for this MikroTik router.</p></header><form className="matrix-router-register-form" onSubmit={(event)=>void register(event)}><label>Router name<input required minLength={2} maxLength={160} value={form.name} onChange={(event)=>setForm({...form,name:event.target.value})} placeholder="MikroTik Main" /></label><footer><button type="button" onClick={()=>navigate('/nas')}>Cancel</button><button type="submit" disabled={busy || form.name.trim().length<2}>{busy?'Registering…':'Continue'}</button></footer></form></section></section>}
    {step===2 && setup && <section className="matrix-link-grid"><section className="matrix-link-card"><header><h2>Connect your MikroTik router</h2><p>Open WinBox, connect to the router, open New Terminal, then paste this command.</p></header><div className="matrix-link-command"><code>{setup.setupCommand}</code><button type="button" onClick={()=>void copyCommand()}>{copied?'Copied':'Copy command'}</button></div><div className="matrix-link-status"><span>{status?.stages?.authenticated?'Router authenticated':'Waiting for the router'}</span><p>{status?.stages?.authenticated?'Connection verified. Continue to services.':'Run the command and return here for authenticated verification.'}</p></div><footer><button type="button" onClick={()=>void regenerate()} disabled={busy}>Regenerate command</button><button type="button" onClick={()=>void verifyConnection()} disabled={busy}>{busy?'Checking…':'Verify connection'}</button></footer></section><aside className="matrix-link-card"><header><h2>Connection stages</h2></header>{stages.map(([label,key])=><div className="matrix-link-status" key={key}><span>{label}</span><p>{key==='router registered'?'Complete':status?.stages?.authenticated?'Verified':'Waiting'}</p></div>)}</aside></section>}
    {step===3 && <section className="matrix-router-setup-page">
      <header className="matrix-router-setup-heading"><div><span>STEP 3 / BILLING &amp; CUSTOMER PORTAL</span><h2>Prepare the customer checkout</h2><p>Add the plans customers can buy, set the receiving Till, and choose the captive portal design shown on their billing page.</p></div><b>{router?.name}</b></header>
      {setupLoading && <div className="matrix-connector-loading">Loading saved billing and portal settings...</div>}
      <section className="matrix-router-setup-section"><header><div><span>01</span><div><h3>Hotspot packages</h3><p>Active router-assigned packages appear in the customer billing page.</p></div></div><b>{setupPackages.filter((item) => item.status === 'active').length} active</b></header>
        {setupPackages.length > 0 && <div className="matrix-router-setup-package-list">{setupPackages.map((item) => <article key={item.id}><div><strong>{item.name}</strong><small>{Math.round(Number(item.durationSeconds) / 60)} min{item.dataLimitMb ? ` · ${item.dataLimitMb} MB` : ''}{item.routerProfileName ? ` · ${item.routerProfileName}` : ''}</small></div><b>KSh {Number(item.priceKes).toLocaleString('en-KE')}</b><span className={item.status === 'active' ? 'active' : ''}>{item.status}</span></article>)}</div>}
        <form className="matrix-router-setup-package-form" onSubmit={(event) => void addSetupPackage(event)}><label>Package name<input required minLength={2} maxLength={160} value={setupPackageForm.name} onChange={(event) => setSetupPackageForm({ ...setupPackageForm, name: event.target.value })} placeholder="1 hour Wi-Fi" /></label><label>Price (KES)<input type="number" min="0" max="1000000" step="1" required value={setupPackageForm.priceKes} onChange={(event) => setSetupPackageForm({ ...setupPackageForm, priceKes: event.target.value })} /></label><label>Duration (minutes)<input type="number" min="1" max="5256000" step="1" required value={setupPackageForm.durationMinutes} onChange={(event) => setSetupPackageForm({ ...setupPackageForm, durationMinutes: event.target.value })} /></label><label>Data cap (MB)<input type="number" min="1" step="1" value={setupPackageForm.dataLimitMb} onChange={(event) => setSetupPackageForm({ ...setupPackageForm, dataLimitMb: event.target.value })} placeholder="Optional" /></label><label>Download (Mbps)<input type="number" min="0.001" step="0.1" value={setupPackageForm.downloadMbps} onChange={(event) => setSetupPackageForm({ ...setupPackageForm, downloadMbps: event.target.value })} placeholder="Router limit" /></label><label>Upload (Mbps)<input type="number" min="0.001" step="0.1" value={setupPackageForm.uploadMbps} onChange={(event) => setSetupPackageForm({ ...setupPackageForm, uploadMbps: event.target.value })} placeholder="Router limit" /></label><label>Devices<input type="number" min="1" max="100" step="1" required value={setupPackageForm.deviceLimit} onChange={(event) => setSetupPackageForm({ ...setupPackageForm, deviceLimit: event.target.value })} /></label><label>RouterOS HotSpot profile<input maxLength={80} value={setupPackageForm.routerProfileName} onChange={(event) => setSetupPackageForm({ ...setupPackageForm, routerProfileName: event.target.value })} placeholder="Optional existing profile" /></label><button type="submit" disabled={setupPackageBusy || !router}>{setupPackageBusy ? 'Adding package...' : 'Add package to this router'}</button></form>
      </section>
      <div className="matrix-router-setup-grid"><section className="matrix-router-setup-section"><header><div><span>02</span><div><h3>M-PESA Till</h3><p>The Till receives customer payments for hotspot packages.</p></div></div><b className={tillSaved ? 'saved' : ''}>{tillSaved ? 'Saved' : 'Required'}</b></header><form className="matrix-router-setup-inline-form" onSubmit={(event) => { event.preventDefault(); void saveSetupTill() }}><label>Till number<input inputMode="numeric" pattern="[0-9]{5,20}" required value={tillNumber} onChange={(event) => { setTillNumber(event.target.value); setTillSaved(false) }} placeholder="Enter M-PESA Till number" /></label><button type="submit" disabled={setupSettingsBusy === 'till' || !/^\d{5,20}$/.test(tillNumber)}>{setupSettingsBusy === 'till' ? 'Saving...' : tillSaved ? 'Update Till' : 'Save Till'}</button></form></section>
        <section className="matrix-router-setup-section"><header><div><span>03</span><div><h3>Customer billing page</h3><p>These saved choices are shown to customers at this business captive portal.</p></div></div><b className={portalSaved ? 'saved' : ''}>{portalSaved ? 'Saved' : 'Required'}</b></header><label className="matrix-router-setup-colour">Portal accent colour<input type="color" value={portalColour} onChange={(event) => { setPortalColour(event.target.value.toUpperCase()); setPortalSaved(false) }} /><strong>{portalColour}</strong></label><div className="matrix-router-setup-templates">{matrixCaptivePortalTemplates.map((item) => <button type="button" key={item.id} className={portalTemplate === item.id ? 'active' : ''} onClick={() => { setPortalTemplate(item.id); setPortalSaved(false) }}><span className={`matrix-router-template-swatch matrix-router-template-swatch--${item.id}`} style={{ '--portal-accent': portalColour } as React.CSSProperties}><b>WI-FI</b><i>Choose a plan</i><small>KSh 100</small></span><strong>{item.name}</strong><small>{item.effect}</small></button>)}</div><div className="matrix-router-captive-preview" data-template={portalTemplate} style={{ '--matrix-captive-accent': portalColour } as React.CSSProperties}><div className="matrix-router-captive-preview__brand"><Wifi size={16}/><strong>{router?.name ?? 'Your Wi-Fi'}</strong></div><span className="matrix-router-captive-preview__eyebrow">{portalTemplate.replaceAll('-', ' ')}</span><h4>{portalTemplate === 'how-to-purchase' ? 'Get connected in 3 steps' : portalTemplate === 'voucher-access' ? 'Choose how to connect' : 'Choose your internet package'}</h4>{portalTemplate === 'how-to-purchase' && <ol><li>Select your package</li><li>Pay with M-PESA</li><li>Connect automatically</li></ol>}<article><div><strong>{setupPackages.find((item)=>item.routerId===router?.id && item.status==='active')?.name ?? '1 hour Wi-Fi'}</strong><small>{setupPackages.find((item)=>item.routerId===router?.id && item.status==='active') ? `${Math.round(Number(setupPackages.find((item)=>item.routerId===router?.id && item.status==='active')?.durationSeconds ?? 3600)/60)} minutes · 1 device` : '60 minutes · 1 device'}</small></div><b>KSh {Number(setupPackages.find((item)=>item.routerId===router?.id && item.status==='active')?.priceKes ?? 100).toLocaleString('en-KE')}</b></article><div className="matrix-router-captive-preview__methods"><span>M-PESA STK</span><span>Voucher</span></div><button type="button" tabIndex={-1}>Pay with M-PESA</button></div><div className="matrix-router-setup-save-row"><button type="button" disabled={setupSettingsBusy === 'portal'} onClick={() => void saveSetupPortal()}>{setupSettingsBusy === 'portal' ? 'Saving...' : portalSaved ? 'Update billing page' : 'Save billing page'}</button>{portalUrl && <a href={portalUrl} target="_blank" rel="noreferrer">Open billing page</a>}</div></section></div>
      <footer className="matrix-router-setup-footer"><span>{hasActiveSetupPackage ? 'Package ready' : 'Add at least one active package'} · {tillSaved ? 'Till saved' : 'Save Till'} · {portalSaved ? 'Billing page saved' : 'Save billing page'}</span><button type="button" disabled={!canContinueSetup || setupLoading} onClick={() => { setSetupNotice(''); setStep(4) }}>Continue to services</button></footer>
    </section>}
    {step===4 && <section className="matrix-link-grid"><section className="matrix-link-card"><header><h2>Configure services</h2><p>Billing and the customer captive portal are ready. Review the service areas you can configure for this router.</p></header><div className="matrix-router-service-checklist"><article><Check size={16}/><div><strong>Hotspot billing</strong><span>{hasActiveSetupPackage ? `${setupPackages.filter((item) => item.status === 'active').length} active customer package(s)` : 'No active packages assigned'}</span></div></article><article><Check size={16}/><div><strong>Captive portal</strong><span>{portalTemplate.replaceAll('-', ' ')} · {portalColour}</span></div></article><article><Check size={16}/><div><strong>M-PESA destination</strong><span>Till ending ${tillNumber.slice(-4)}</span></div></article></div><footer><button type="button" onClick={() => setStep(3)}>Back to billing &amp; portal</button><button type="button" onClick={() => navigate('/matrix-portal?section=packages')}>Manage packages</button><button type="button" onClick={() => navigate('/matrix-portal?section=pppoe-packages')}>Configure PPPoE</button><button type="button" onClick={() => setStep(5)}>Complete setup</button></footer></section></section>}
    {resumeLoading && <div className="matrix-connector-loading">Checking router setup progress...</div>}
    {resumeError && <div className="matrix-connector-error" role="alert"><p>{resumeError}</p><button type="button" onClick={()=>navigate('/matrix-portal?section=routers')}>Back to routers</button></div>}
    {!resumeLoading && !resumeError && step===5 && <section className="matrix-link-grid"><section className="matrix-link-card"><header><h2>Router setup complete</h2><p>{router?.name} is ready for management. Its live status is controlled only by authenticated heartbeat verification.</p></header><footer><button type="button" onClick={()=>navigate('/matrix-portal?section=routers')}>View routers</button><button type="button" onClick={()=>router && navigate(`/matrix-portal/router/${encodeURIComponent(router.id)}`)}>Manage router</button></footer></section></section>}
  </section>
}

/* function _MatrixRouterLinkPageLegacy() {
  const navigate = useNavigate()
  const [routerName, setRouterName] = useState('')
  const [gateway, setGateway] = useState('')
  const [locations, setLocations] = useState<Array<{ id: string; name: string }>>([])
  const [locationId, setLocationId] = useState('')
  const [setupCommand, setSetupCommand] = useState('')
  const [pairingCode, setPairingCode] = useState('')
  const [currentStep, setCurrentStep] = useState<1|2|3|4>(1)
  const [pairingStatus, setPairingStatus] = useState<'pending'|'active'>('pending')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => { void matrixFetch<Array<{ id: string; name: string }>>('/api/v1/matrix/locations').then(setLocations).catch(() => setLocations([])) }, [])

  useEffect(() => {
    if (!pairingCode) return
    let stopped = false
    const poll = async () => {
      try {
        const status = await matrixFetch<{ status: 'pending'|'active'; connected: boolean }>(`/api/v1/matrix/routers/pair/${encodeURIComponent(pairingCode)}/status`)
        if (stopped) return
        setPairingStatus(status.status)
        if (status.connected) setCurrentStep((current) => current < 3 ? 3 : current)
      } catch { // Keep polling until pairing succeeds or the code expires. }
    }
    void poll()
    const timer = window.setInterval(() => void poll(), 3000)
    return () => { stopped = true; window.clearInterval(timer) }
  }, [pairingCode])

  async function continueSetup(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setNotice('')
    try {
      const result = await matrixFetch<{ router: { id: string; gatewayIp: string|null }; setupCode: string; setupCommand: string }>('/api/v1/matrix/routers/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ gatewayIp: gateway.trim(), connectionMethod: 'agent' }) })
      setPairingCode(result.setupCode)
      setSetupCommand(result.setupCommand)
      setPairingStatus('pending')
      setCurrentStep(2)
      setNotice('Pairing created. Run the command in a WinBox terminal.')
      if (locationId) await matrixFetch(`/api/v1/matrix/routers/${encodeURIComponent(result.router.id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: routerName.trim(), locationId }) })
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Router pairing failed.') } finally { setBusy(false) }
  }

  return <section className="matrix-link-mikrotik"><header><div><span>MATRIX ISP NETWORK</span><h1>Link <b>MikroTik</b></h1></div></header><div className="matrix-link-steps"><article className={currentStep === 1 ? 'active' : ''}><span>1</span><b>Identity</b></article><i /><article className={currentStep === 2 ? 'active' : ''}><span>2</span><b>Provision</b></article><i /><article className={currentStep === 3 ? 'active' : ''}><span>3</span><b>Services</b></article><i /><article className={currentStep === 4 ? 'active' : ''}><span>4</span><b>Done</b></article></div><div className="matrix-link-grid"><section className="matrix-link-card"><header><h2>Router identity</h2><p>Enter the identity and private gateway shown in WinBox.</p></header><form className="matrix-link-form" onSubmit={(event) => void continueSetup(event)}><label>Device<select value="mikrotik" disabled><option value="mikrotik">MikroTik</option></select></label><label>MikroTik identity<input required value={routerName} onChange={(event) => setRouterName(event.target.value)} placeholder="MikroTik1" /></label><label>Gateway address<input required value={gateway} onChange={(event) => setGateway(event.target.value)} placeholder="192.168.88.1" /></label><label>Location<select value={locationId} onChange={(event) => setLocationId(event.target.value)}><option value="">Not assigned</option>{locations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}</select></label><footer><button type="button" onClick={() => navigate('/nas')}>Cancel</button><button type="submit" disabled={busy || !routerName.trim() || !gateway.trim()}>{busy ? 'Preparing…' : 'Continue'}</button></footer></form></section>{setupCommand && <section className="matrix-link-card"><header><h2>Run this command in WinBox</h2><p>Open New Terminal, paste the command, and press Enter.</p></header>{notice && <div className="rental-note" role="status">{notice}</div>}<div className="matrix-link-command"><code>{setupCommand}</code><button type="button" onClick={() => void navigator.clipboard?.writeText(setupCommand)}>Copy command</button></div><div className="matrix-link-status"><span>{pairingStatus === 'active' ? 'Router connected' : 'Waiting for the router'}</span><p>{pairingStatus === 'active' ? 'MATRIX provisioning is active. Continue to service setup.' : 'The router must complete setup before it appears online.'}</p></div><footer><button type="button" onClick={() => navigate('/nas')}>Back to routers</button><button type="button" disabled={pairingStatus !== 'active'} onClick={() => { setCurrentStep(3); navigate('/nas/router-details') }}>Configure services</button></footer></section>}</div></section>
}
*/

function MatrixRouterWorkspace({ routerId }: { routerId: string }) {
  const navigate = useNavigate()
  const [tab, setTab] = useState('Overview')
  const [details, setDetails] = useState<any>(null)
  const [statusData, setStatusData] = useState<any>(null)
  const [statusError, setStatusError] = useState('')
  const [snapshot, setSnapshot] = useState<any>(null)
  const [simulationAvailable, setSimulationAvailable] = useState(false)
  const [simulationData, setSimulationData] = useState<any>(null)
  const interfaceCounterSamples = useRef(new Map<string, InterfaceCounterSample>())
  const [commands, setCommands] = useState<any[]>([])
  const [sessions, setSessions] = useState<any[]>([])
  const [packages, setPackages] = useState<any[]>([])
  const [scans, setScans] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshKey, setRefreshKey] = useState(0)
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null)
  const [actionBusy, setActionBusy] = useState('')
  const [notice, setNotice] = useState('')
  const [clientSearch, setClientSearch] = useState('')
  const [scanType, setScanType] = useState('full')
  const [editing, setEditing] = useState(false)
  const [editForm, setEditForm] = useState({ name: '', model: '', routerosVersion: '', managementAddress: '', connectionMethod: 'agent', username: '', password: '' })
  const tabs = ['Overview', 'Clients', 'Services', 'Commands', 'Diagnostics', 'Activity', 'Provisioning', 'Settings']
  const workspaceFetch = <T,>(path: string, init?: RequestInit) => matrixFetch<T>(path, init, { dispatchUnavailable: false })
  const workspaceQuery = <T,>(path: string) => matrixFetch<T>(path, { signal: AbortSignal.timeout(8000) }, { dispatchUnavailable: false })

  useEffect(() => {
    let active = true
    const load = async () => {
      setLoading(true)
      setDetails(null)
      setStatusData(null)
      setStatusError('')
      setNotice('')
      const detailResult = await Promise.allSettled([workspaceQuery<any>(`/api/router/${encodeURIComponent(routerId)}/details`)])
      if (!active) return
      if (detailResult[0].status !== 'fulfilled') {
        setNotice(detailResult[0].reason instanceof Error ? detailResult[0].reason.message : 'Router details could not be loaded.')
        setLoading(false)
        return
      }
      setDetails(detailResult[0].value)
      const router = detailResult[0].value.router
      setEditForm({ name: router?.name ?? '', model: router?.model ?? '', routerosVersion: router?.routerosVersion ?? '', managementAddress: router?.managementAddress ?? '', connectionMethod: ['agent', 'api', 'vpn'].includes(router?.connectionMethod) ? router.connectionMethod : 'agent', username: '', password: '' })
      setLoading(false)

      const simulationResult = await Promise.allSettled([workspaceQuery<any>(`/api/v1/matrix/routers/${encodeURIComponent(routerId)}/simulation`)])
      if (!active) return
      const simulationResponse = simulationResult[0].status === 'fulfilled' ? simulationResult[0].value : null
      setSimulationAvailable(Boolean(simulationResponse?.available && simulationResponse?.enabled))
      const activeSimulation = simulationResponse?.state ?? null
      setSimulationData(activeSimulation)
      if (activeSimulation?.simulated) {
        const simulatedSessions = (activeSimulation.devices ?? []).filter((device: any) => ['laptop', 'smartphone', 'desktop', 'tablet'].includes(device.deviceType)).map((device: any) => ({ id: device.id, routerId, username: device.name, ipAddress: device.ipAddress, macAddress: device.macAddress, startedAt: activeSimulation.lastSeenAt, status: device.status === 'online' ? 'active' : 'ended', bytesIn: 0, bytesOut: 0 }))
        setStatusData({ router: activeSimulation.router, heartbeat: { cpuUsage: activeSimulation.router.cpuUsage, memoryUsagePercent: activeSimulation.router.memoryUsagePercent, uptimeSeconds: activeSimulation.router.uptimeSeconds, createdAt: activeSimulation.router.lastSeenAt } })
        setStatusError('')
        setSnapshot({ payload: { interfaces: activeSimulation.interfaces, devices: activeSimulation.devices, wan: activeSimulation.wan }, collectedAt: activeSimulation.router.lastSeenAt })
        setSessions(simulatedSessions)
        setCommands([])
        setScans([])
        const packageResult = await Promise.allSettled([workspaceQuery<any[]>('/api/v1/matrix/packages')])
        if (!active) return
        setPackages(packageResult[0].status === 'fulfilled' ? packageResult[0].value : [])
        setLastRefreshed(new Date())
        return
      }

      const [statusResult, snapshotResult, commandResult, sessionResult, packageResult, scanResult] = await Promise.allSettled([
        workspaceQuery<any>(`/api/router/${encodeURIComponent(routerId)}/status`),
        workspaceQuery<any>(`/api/v1/matrix/routers/${encodeURIComponent(routerId)}/snapshot`),
        workspaceQuery<any[]>(`/api/v1/matrix/routers/${encodeURIComponent(routerId)}/commands`),
        workspaceQuery<any[]>('/api/v1/matrix/sessions'),
        workspaceQuery<any[]>('/api/v1/matrix/packages'),
        workspaceQuery<any[]>(`/api/v1/matrix/detections/${encodeURIComponent(routerId)}/scans`),
      ])
      if (!active) return
      setStatusData(statusResult.status === 'fulfilled' ? statusResult.value : null)
      setSimulationData(null)
      setStatusError(statusResult.status === 'rejected' ? (statusResult.reason instanceof Error ? statusResult.reason.message : 'Live status is unavailable.') : '')
      if (snapshotResult.status === 'fulfilled') {
        const snapshotValue = snapshotResult.value
        const snapshotPayload = snapshotValue.payload && typeof snapshotValue.payload === 'object' ? snapshotValue.payload as Record<string, unknown> : {}
        const rates = deriveInterfaceRates(normalizeRouterInterfaces(snapshotValue, router), interfaceCounterSamples.current)
        setSnapshot({ ...snapshotValue, payload: { ...snapshotPayload, interfaces: rates } })
      } else setSnapshot(null)
      setCommands(commandResult.status === 'fulfilled' ? commandResult.value : [])
      setSessions(sessionResult.status === 'fulfilled' ? sessionResult.value : [])
      setPackages(packageResult.status === 'fulfilled' ? packageResult.value : [])
      setScans(scanResult.status === 'fulfilled' ? scanResult.value : [])
      setLastRefreshed(new Date())
    }
    void load()
    return () => { active = false }
  }, [routerId, refreshKey])

  useEffect(() => {
    if (simulationData?.simulated) return
    let active = true
    let inFlight = false
    const refreshLiveTelemetry = async () => {
      if (inFlight) return
      inFlight = true
      const [statusResult, snapshotResult] = await Promise.allSettled([
        matrixFetch<any>(`/api/router/${encodeURIComponent(routerId)}/status`, { signal: AbortSignal.timeout(7000) }, { dispatchUnavailable: false }),
        matrixFetch<any>(`/api/v1/matrix/routers/${encodeURIComponent(routerId)}/snapshot`, { signal: AbortSignal.timeout(7000) }, { dispatchUnavailable: false }),
      ])
      if (!active) return
      if (statusResult.status === 'fulfilled') {
        setStatusData(statusResult.value)
        setStatusError('')
      } else setStatusError('unavailable')
      if (snapshotResult.status === 'fulfilled') {
        const snapshotValue = snapshotResult.value
        const snapshotPayload = snapshotValue.payload && typeof snapshotValue.payload === 'object' ? snapshotValue.payload as Record<string, unknown> : {}
        const rates = deriveInterfaceRates(normalizeRouterInterfaces(snapshotValue, details?.router), interfaceCounterSamples.current)
        setSnapshot({ ...snapshotValue, payload: { ...snapshotPayload, interfaces: rates } })
      }
      setLastRefreshed(new Date())
      inFlight = false
    }
    const timer = window.setInterval(() => void refreshLiveTelemetry(), 5000)
    return () => { active = false; window.clearInterval(timer) }
  }, [routerId, simulationData?.simulated, details?.router])

  const router = details?.router
  const simulated = Boolean(simulationData?.simulated)
  const displayRouter = simulationData?.router ? { ...router, ...simulationData.router, name: router?.name ?? simulationData.router.identity, simulated: true } : router
  const heartbeat = statusData?.heartbeat
  const payload = snapshot?.payload ?? {}
  const resource = payload.resource ?? payload.system?.resource ?? payload.router?.resource ?? {}
  const topologyInterfaces = normalizeRouterInterfaces(snapshot, displayRouter, simulated)
  const topologyDevices = normalizeRouterDevices(snapshot)
  const routerSessions = sessions.filter((session) => session.routerId === routerId)
  const activeSessions = routerSessions.filter((session) => session.status === 'active' || session.status === 'disconnect_pending')
  const routerPackages = packages.filter((item) => item.routerId === routerId)
  const visibleSessions = activeSessions.filter((session) => `${session.username} ${session.ipAddress} ${session.macAddress}`.toLowerCase().includes(clientSearch.toLowerCase()))
  const setupStages = statusData?.stages ?? {
    registered: Boolean(router),
    tokenGenerated: Boolean(details?.token),
    downloaded: Boolean(details?.token?.usedAt),
    imported: Boolean(details?.token?.usedAt),
    authenticated: router?.status === 'online',
    connected: router?.status === 'online',
    synchronized: router?.status === 'online' && Boolean(heartbeat),
  }
  const setupComplete = Boolean(setupStages.synchronized)
  const name = displayRouter?.name ?? 'MikroTik'
  const status = displayRouter?.status ?? 'offline'
  const connectionState = statusError ? 'api_unavailable' : String(displayRouter?.connectionStatus ?? status)
  const cpuValue = heartbeat?.cpuUsage ?? resource.cpuLoad ?? resource['cpu-load'] ?? null
  const memoryValue = heartbeat?.memoryUsagePercent ?? resource.memoryUsagePercent ?? null
  const uptimeValue = heartbeat?.uptimeSeconds ?? resource.uptimeSeconds ?? null

  const runAction = async (label: string, operation: () => Promise<unknown>, successMessage: string, reload = true) => {
    setActionBusy(label)
    setNotice('')
    try {
      await operation()
      setNotice(successMessage)
      if (reload) setRefreshKey((value) => value + 1)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : `${label} failed.`)
    } finally { setActionBusy('') }
  }

  async function applySimulationAction(action: string, target?: string) {
    setActionBusy(action)
    setNotice('')
    try {
      const result = await workspaceFetch<{ state: any }>(`/api/v1/matrix/routers/${encodeURIComponent(routerId)}/simulation/actions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...(action.startsWith('interface-') || action === 'port-errors' ? { interfaceName: target } : {}), ...(action.startsWith('device-') ? { deviceId: target } : {}) }) })
      const state = result.state
      setSimulationData(state)
      setStatusData({ router: state.router, heartbeat: { cpuUsage: state.router.cpuUsage, memoryUsagePercent: state.router.memoryUsagePercent, uptimeSeconds: state.router.uptimeSeconds, createdAt: state.router.lastSeenAt } })
      setSnapshot({ payload: { interfaces: state.interfaces, devices: state.devices, wan: state.wan }, collectedAt: state.router.lastSeenAt })
      setSessions((state.devices ?? []).filter((device: any) => ['laptop', 'smartphone', 'desktop', 'tablet'].includes(device.deviceType)).map((device: any) => ({ id: device.id, routerId, username: device.name, ipAddress: device.ipAddress, macAddress: device.macAddress, startedAt: state.router.lastSeenAt, status: device.status === 'online' ? 'active' : 'ended', bytesIn: 0, bytesOut: 0 })))
      setStatusError('')
      setLastRefreshed(new Date())
      setNotice(`Simulator: ${action.replaceAll('-', ' ')}.`)
    } catch { setNotice('The development simulator action could not be completed.') }
    finally { setActionBusy('') }
  }

  function exportSessions() {
    const csv = ['Username,IP address,MAC address,Started,Expires,Bytes in,Bytes out', ...visibleSessions.map((session) => [session.username, session.ipAddress, session.macAddress, session.startedAt, session.expiresAt, session.bytesIn, session.bytesOut].map((value) => `"${String(value ?? '').replaceAll('"', '""')}"`).join(','))].join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-active-clients.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  async function saveRouterSettings(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await runAction('Save settings', async () => {
      await workspaceFetch(`/api/v1/matrix/routers/${encodeURIComponent(routerId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: editForm.name.trim(), model: editForm.model.trim() || null, routerosVersion: editForm.routerosVersion.trim() || null, managementAddress: editForm.managementAddress.trim() || null, connectionMethod: editForm.connectionMethod, ...(editForm.username.trim() && editForm.password ? { username: editForm.username.trim(), password: editForm.password } : {}) }),
      })
      setEditForm((value) => ({ ...value, username: '', password: '' }))
      setEditing(false)
    }, 'Router settings saved.')
  }

  function queueRestart() {
    if (!window.confirm(`Restart ${name}? Active clients will be disconnected until it reconnects.`)) return
    void runAction('Restart router', () => workspaceFetch(`/api/v1/matrix/routers/${encodeURIComponent(routerId)}/commands`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ commandType: 'system.restart', payload: {}, confirmed: true }) }), 'Restart command queued.')
  }

  function disconnectClient(session: any) {
    if (!window.confirm(`Disconnect client ${session.username}? The router will receive a disconnect request.`)) return
    void runAction('Disconnect client', () => workspaceFetch(`/api/v1/matrix/sessions/${encodeURIComponent(session.id)}/disconnect`, { method: 'POST' }), `Disconnect requested for ${session.username}.`)
  }

  const detailRows = [
    ['Router identity', displayRouter?.identity || 'Not reported'],
    ['RouterOS version', displayRouter?.routerosVersion || 'Not reported'],
    ['Connection method', simulationData?.simulated ? 'Development simulator' : router?.connectionMethod || 'Not set'],
    ['Management address', displayRouter?.managementAddress || displayRouter?.gatewayIp || 'Not set'],
    ['Uptime', uptimeValue == null ? 'Not reported' : `${Math.floor(Number(uptimeValue) / 3600)}h ${Math.floor((Number(uptimeValue) % 3600) / 60)}m`],
    ['Last heartbeat', heartbeat?.createdAt || displayRouter?.lastSeenAt ? new Date(heartbeat?.createdAt ?? displayRouter?.lastSeenAt).toLocaleString() : 'Not reported'],
    ['Created', router?.createdAt ? new Date(router.createdAt).toLocaleString() : 'Not reported'],
  ]
  const activityItems = [
    ...(details?.attempts ?? []).map((item: any) => ({ id: item.id, label: `Setup: ${item.stage}`, detail: item.details || item.status, status: item.status, at: item.createdAt })),
    ...(details?.sync ?? []).map((item: any) => ({ id: item.id, label: `Sync: ${item.syncType}`, detail: item.details || item.status, status: item.status, at: item.createdAt })),
    ...commands.map((item) => ({ id: item.id, label: item.commandType, detail: item.error || item.status, status: item.status, at: item.queuedAt })),
    ...scans.map((item) => ({ id: item.id, label: `${item.scanType} diagnostic`, detail: item.error || item.status, status: item.status, at: item.createdAt })),
  ].sort((a, b) => new Date(b.at ?? 0).getTime() - new Date(a.at ?? 0).getTime())

  return <section className="matrix-router-workspace">
    <header className="matrix-router-workspace-header"><div><button className="matrix-router-back" type="button" aria-label="Back to routers" onClick={() => navigate('/matrix-portal?section=routers')}><ArrowLeft size={16}/></button><div className="matrix-router-workspace-icon"><Router size={19}/></div><div><h1>{name}</h1><p><span>{router?.gatewayIp ?? router?.managementAddress ?? 'Address not reported'}</span><span>{router?.model ?? 'MikroTik'}</span><span>{router?.routerosVersion ? `RouterOS ${router.routerosVersion}` : 'Version not reported'}</span></p></div><span className={`matrix-workspace-status ${status === 'online' ? 'online' : 'offline'}`}><i />{statusError ? 'Status unavailable' : status}</span></div><div className="matrix-router-workspace-actions"><span>{lastRefreshed ? `Updated ${lastRefreshed.toLocaleTimeString()}` : 'Loading status'}</span><button type="button" onClick={() => setRefreshKey((value) => value + 1)} disabled={loading}><RefreshCw size={15}/>Refresh</button><button type="button" onClick={() => navigate(`/matrix-portal/router/router-registration?routerId=${encodeURIComponent(routerId)}`)}>Continue setup</button></div></header>
    {notice && <div className="matrix-workspace-notice" role="status">{notice}</div>}
    <nav className="matrix-router-workspace-tabs" aria-label="Router sections">{tabs.map((item) => <button type="button" key={item} className={tab === item ? 'active' : ''} aria-current={tab === item ? 'page' : undefined} aria-selected={tab === item} onClick={() => setTab(item)}>{item}</button>)}</nav>
    {loading ? <div className="matrix-connector-loading">Loading router workspace...</div> : !router ? <div className="matrix-connector-error" role="alert"><div><b>Router unavailable</b><p>This router could not be loaded for the current business.</p><button type="button" onClick={() => navigate('/matrix-portal?section=routers')}>Back to routers</button></div></div> : <>
      {tab === 'Overview' && <div className="matrix-workspace-page">
        <RouterTopology router={{ ...displayRouter, uptimeSeconds: heartbeat?.uptimeSeconds, boardName: resource.boardName ?? resource['board-name'] }} interfaces={topologyInterfaces} devices={topologyDevices} online={status === 'online' && !statusError} connectionState={connectionState} simulated={simulated} simulationRunning={Boolean(simulationData?.running)} simulationAvailable={simulationAvailable} onSimulationAction={(action, target) => void applySimulationAction(action, target)} wanStatus={simulationData?.wan?.status ?? topologyInterfaces.find((item) => item.name.toLowerCase() === 'ether1')?.state ?? 'unknown'} wanInfo={simulationData?.wan ?? payload.wan ?? {}} activeSessionCount={activeSessions.length} />
        <div className="matrix-workspace-kpis"><article><span>Connection</span><b className={status === 'online' ? 'positive' : ''}>{statusError ? 'Unavailable' : status}</b><small>{statusData?.stages?.authenticated ? 'Authenticated connector' : 'No verified heartbeat'}</small></article><article><span>Active clients</span><b>{activeSessions.length}</b><small>Current sessions on this router</small></article><article><span>CPU</span><b>{cpuValue == null ? '—' : `${cpuValue}%`}</b><small>{heartbeat?.createdAt ? `Reported ${new Date(heartbeat.createdAt).toLocaleTimeString()}` : 'No heartbeat metric'}</small></article><article><span>Memory</span><b>{memoryValue == null ? '—' : `${memoryValue}%`}</b><small>Latest reported usage</small></article><article><span>Assigned packages</span><b>{routerPackages.length}</b><small>{routerPackages.filter((item) => item.status === 'active').length} active</small></article></div>
        <div className="matrix-workspace-overview-grid"><section className="matrix-workspace-panel"><header><div><span>ROUTER HEALTH</span><h2>Operational status</h2></div><b className={`matrix-workspace-status ${status === 'online' ? 'online' : 'offline'}`}><i />{statusError ? 'Unavailable' : status}</b></header><dl className="matrix-workspace-detail-list">{detailRows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>{router?.lastError && <div className="matrix-workspace-warning"><AlertTriangle size={15}/><span>{router.lastError}</span></div>}</section>
          <section className="matrix-workspace-panel"><header><div><span>QUICK ACTIONS</span><h2>Operate router</h2></div></header><div className="matrix-workspace-action-grid"><button type="button" onClick={() => setRefreshKey((value) => value + 1)}><RefreshCw size={16}/>Refresh telemetry</button>{router.connectionMethod === 'api' && <button type="button" disabled={Boolean(actionBusy)} onClick={() => void runAction('Test connection', () => workspaceFetch(`/api/v1/matrix/routers/${encodeURIComponent(routerId)}/test`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }), 'Router API test completed.') }><Activity size={16}/>Test RouterOS API</button>}<button type="button" disabled={Boolean(actionBusy)} onClick={() => void runAction('Reset offline status', () => workspaceFetch(`/api/router/${encodeURIComponent(routerId)}/reconnect`, { method: 'POST' }), 'Stored offline status cleared; waiting for the next authenticated heartbeat.') }><RefreshCw size={16}/>Reset offline status</button><button type="button" disabled={Boolean(actionBusy) || status !== 'online'} onClick={queueRestart}><Power size={16}/>Restart router</button><button type="button" onClick={() => setTab('Diagnostics')}><ShieldCheck size={16}/>Run diagnostics</button></div><p className="matrix-workspace-hint">Remote commands require an active authenticated connector. Restarting interrupts active clients.</p></section>
        </div><section className="matrix-workspace-panel"><header><div><span>LIVE CLIENTS</span><h2>Active sessions</h2></div><button type="button" onClick={() => setTab('Clients')}>View all {activeSessions.length}</button></header>{activeSessions.length ? <div className="matrix-workspace-table-wrap"><table className="matrix-workspace-table"><thead><tr><th>Username</th><th>IP address</th><th>MAC address</th><th>Started</th><th>Usage</th></tr></thead><tbody>{activeSessions.slice(0, 5).map((session) => <tr key={session.id}><td>{session.username}</td><td>{session.ipAddress || '—'}</td><td>{session.macAddress || '—'}</td><td>{session.startedAt ? new Date(session.startedAt).toLocaleString() : '—'}</td><td>{((Number(session.bytesIn ?? 0) + Number(session.bytesOut ?? 0)) / 1048576).toFixed(1)} MB</td></tr>)}</tbody></table></div> : <p className="matrix-workspace-empty">No active client sessions are recorded for this router.</p>}</section>
      </div>}
      {tab === 'Clients' && <section className="matrix-workspace-panel"><header><div><span>HOTSPOT</span><h2>Active clients <small>{activeSessions.length}</small></h2></div><div className="matrix-workspace-panel-actions"><label className="matrix-workspace-search"><Search size={15}/><input aria-label="Search active clients" placeholder="Search username, IP or MAC" value={clientSearch} onChange={(event) => setClientSearch(event.target.value)}/></label><button type="button" disabled={!visibleSessions.length} onClick={exportSessions}><Download size={15}/>Export CSV</button></div></header><div className="matrix-workspace-table-wrap"><table className="matrix-workspace-table"><thead><tr><th>Username</th><th>IP address</th><th>MAC address</th><th>Started</th><th>Expires</th><th>Data used</th><th>Action</th></tr></thead><tbody>{visibleSessions.map((session) => <tr key={session.id}><td>{session.username}</td><td>{session.ipAddress || '—'}</td><td>{session.macAddress || '—'}</td><td>{session.startedAt ? new Date(session.startedAt).toLocaleString() : '—'}</td><td>{session.expiresAt ? new Date(session.expiresAt).toLocaleString() : '—'}</td><td>{((Number(session.bytesIn ?? 0) + Number(session.bytesOut ?? 0)) / 1048576).toFixed(1)} MB</td><td><button className="matrix-workspace-danger" type="button" disabled={Boolean(actionBusy) || session.status !== 'active'} onClick={() => disconnectClient(session)}>Disconnect</button></td></tr>)}</tbody></table></div>{!visibleSessions.length && <p className="matrix-workspace-empty">No active clients match this view.</p>}</section>}
      {tab === 'Services' && <section className="matrix-workspace-panel"><header><div><span>HOTSPOT</span><h2>Packages assigned to {name}</h2></div><button type="button" onClick={() => navigate('/matrix-portal?section=packages')}>Manage packages</button></header><div className="matrix-workspace-table-wrap"><table className="matrix-workspace-table"><thead><tr><th>Package</th><th>Price</th><th>Duration</th><th>Availability</th><th>Router sync</th><th>Last synced</th></tr></thead><tbody>{routerPackages.map((item) => <tr key={item.id}><td><strong>{item.name}</strong><small>{item.description || 'No description'}</small></td><td>KSh {Number(item.priceKes ?? 0).toLocaleString('en-KE')}</td><td>{Math.round(Number(item.durationSeconds ?? 0) / 60)} min</td><td><span className={`matrix-workspace-chip ${item.status}`}>{item.status}</span></td><td>{item.syncStatus || 'unknown'}{item.syncError && <small>{item.syncError}</small>}</td><td>{item.syncedAt ? new Date(item.syncedAt).toLocaleString() : 'Not synced'}</td></tr>)}</tbody></table></div>{!routerPackages.length && <p className="matrix-workspace-empty">No packages are assigned to this router yet.</p>}</section>}
      {tab === 'Commands' && <section className="matrix-workspace-panel"><header><div><span>AGENT OPERATIONS</span><h2>Command queue</h2></div><div className="matrix-workspace-panel-actions"><button type="button" disabled={Boolean(actionBusy) || status !== 'online'} onClick={() => void runAction('List profiles', () => workspaceFetch(`/api/v1/matrix/routers/${encodeURIComponent(routerId)}/commands`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ commandType: 'hotspot.list.profiles', payload: {} }) }), 'Hotspot profile request queued.') }><RefreshCw size={15}/>Request profile sync</button><button type="button" disabled={Boolean(actionBusy) || status !== 'online'} onClick={queueRestart}><Power size={15}/>Restart</button></div></header><div className="matrix-workspace-table-wrap"><table className="matrix-workspace-table"><thead><tr><th>Command</th><th>Status</th><th>Queued</th><th>Result</th><th>Action</th></tr></thead><tbody>{commands.map((command) => <tr key={command.id}><td>{command.commandType}</td><td><span className={`matrix-workspace-chip ${command.status}`}>{command.status}</span></td><td>{command.queuedAt ? new Date(command.queuedAt).toLocaleString() : '—'}</td><td>{command.error || (command.result ? JSON.stringify(command.result) : '—')}</td><td>{['failed', 'expired'].includes(command.status) && <button type="button" disabled={Boolean(actionBusy)} onClick={() => void runAction('Retry command', () => workspaceFetch(`/api/v1/matrix/commands/${encodeURIComponent(command.id)}/retry`, { method: 'POST' }), 'Command retry queued.')}>Retry</button>}</td></tr>)}</tbody></table></div>{!commands.length && <p className="matrix-workspace-empty">No commands have been queued for this router.</p>}<p className="matrix-workspace-hint">Only supported commands are offered. The router agent executes queued work after its next authenticated poll.</p></section>}
      {tab === 'Diagnostics' && <section className="matrix-workspace-panel"><header><div><span>NETWORK HEALTH</span><h2>Diagnostics and scans</h2></div><div className="matrix-workspace-panel-actions"><select aria-label="Diagnostic type" value={scanType} onChange={(event) => setScanType(event.target.value)}><option value="full">Full health check</option><option value="router">Router health</option><option value="hotspot">Hotspot services</option><option value="internet">Internet reachability</option><option value="network">Network discovery</option><option value="compatibility">Compatibility</option></select><button type="button" disabled={Boolean(actionBusy)} onClick={() => void runAction('Run diagnostics', () => workspaceFetch(`/api/v1/matrix/detections/${encodeURIComponent(routerId)}/scans`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scanType }) }), `${scanType} diagnostic queued.`)}><Activity size={15}/>Run check</button></div></header><div className="matrix-workspace-table-wrap"><table className="matrix-workspace-table"><thead><tr><th>Check</th><th>Status</th><th>Overall</th><th>Started</th><th>Finished</th><th>Findings</th></tr></thead><tbody>{scans.map((scan) => <tr key={scan.id}><td>{scan.scanType}</td><td><span className={`matrix-workspace-chip ${scan.status}`}>{scan.status}</span></td><td>{scan.overallStatus || '—'}</td><td>{scan.startedAt ? new Date(scan.startedAt).toLocaleString() : '—'}</td><td>{scan.completedAt ? new Date(scan.completedAt).toLocaleString() : '—'}</td><td>{Array.isArray(scan.findings) ? scan.findings.length : 0}{scan.error && <small>{scan.error}</small>}</td></tr>)}</tbody></table></div>{!scans.length && <p className="matrix-workspace-empty">No diagnostic scans have been run.</p>}</section>}
      {tab === 'Activity' && <section className="matrix-workspace-panel"><header><div><span>AUDIT TRAIL</span><h2>Router activity</h2></div><span>{activityItems.length} events</span></header>{activityItems.length ? <div className="matrix-workspace-timeline">{activityItems.map((item) => <article key={`${item.id}-${item.label}`}><i className={item.status === 'failed' ? 'failed' : ''}/><div><strong>{item.label}</strong><span>{item.detail}</span></div><time>{item.at ? new Date(item.at).toLocaleString() : '—'}</time></article>)}</div> : <p className="matrix-workspace-empty">No setup, sync, command or diagnostic activity is recorded.</p>}</section>}
      {tab === 'Provisioning' && <section className="matrix-workspace-panel"><header><div><span>ENROLLMENT</span><h2>Secure agent setup</h2></div><span className={`matrix-workspace-chip ${setupComplete ? 'online' : 'pending'}`}>{setupComplete ? 'Complete' : statusError ? 'Status unavailable' : 'In progress'}</span></header><div className="matrix-workspace-stage-list">{[['registered','Router registered'],['tokenGenerated','Secure token generated'],['downloaded','Configuration downloaded'],['imported','Configuration imported'],['authenticated','Agent authenticated'],['connected','Live connection verified'],['synchronized','Configuration synchronized']].map(([key, label]) => <article key={key}><span className={setupStages[key] ? 'done' : ''}>{setupStages[key] ? <Check size={14}/> : <Clock3 size={14}/>}</span><strong>{label}</strong><small>{setupStages[key] ? 'Complete' : statusError ? 'Not verified' : 'Waiting'}</small></article>)}</div>{statusError && <div className="matrix-workspace-warning"><AlertTriangle size={16}/><span>Setup progress is temporarily unavailable from the database. Existing enrollment records are preserved.</span></div>}<div className="matrix-workspace-panel-actions"><button type="button" onClick={() => navigate(`/matrix-portal/router/router-registration?routerId=${encodeURIComponent(routerId)}`)}>Continue setup</button>{details?.token?.expiresAt && <span>Token expires {new Date(details.token.expiresAt).toLocaleString()}</span>}</div><h3 className="matrix-workspace-subheading">Recent setup attempts</h3>{details?.attempts?.length ? <div className="matrix-workspace-table-wrap"><table className="matrix-workspace-table"><thead><tr><th>Stage</th><th>Status</th><th>Details</th><th>Time</th></tr></thead><tbody>{details.attempts.map((item: any) => <tr key={item.id}><td>{item.stage}</td><td>{item.status}</td><td>{item.details || '—'}</td><td>{new Date(item.createdAt).toLocaleString()}</td></tr>)}</tbody></table></div> : <p className="matrix-workspace-empty">No setup attempts recorded.</p>}</section>}
      {tab === 'Settings' && <section className="matrix-workspace-panel"><header><div><span>DEVICE PROFILE</span><h2>Router settings</h2></div>{!editing && <button type="button" onClick={() => setEditing(true)}>Edit details</button>}</header>{editing ? <form className="matrix-workspace-settings-form" onSubmit={(event) => void saveRouterSettings(event)}><label>Router name<input required minLength={2} maxLength={160} value={editForm.name} onChange={(event) => setEditForm({ ...editForm, name: event.target.value })}/></label><label>Model<input maxLength={120} value={editForm.model} onChange={(event) => setEditForm({ ...editForm, model: event.target.value })}/></label><label>RouterOS version<input maxLength={80} value={editForm.routerosVersion} onChange={(event) => setEditForm({ ...editForm, routerosVersion: event.target.value })}/></label><label>Management address<input maxLength={240} value={editForm.managementAddress} onChange={(event) => setEditForm({ ...editForm, managementAddress: event.target.value })}/></label><label>Connection method<select value={editForm.connectionMethod} onChange={(event) => setEditForm({ ...editForm, connectionMethod: event.target.value })}><option value="agent">Secure agent</option><option value="api">MikroTik API</option><option value="vpn">VPN</option></select></label><label>RouterOS username<input autoComplete="username" value={editForm.username} onChange={(event) => setEditForm({ ...editForm, username: event.target.value })} placeholder="Leave blank to keep saved credentials"/></label><label>Replace RouterOS password<input type="password" autoComplete="new-password" value={editForm.password} onChange={(event) => setEditForm({ ...editForm, password: event.target.value })} placeholder="Leave blank to keep saved credentials"/></label><div className="matrix-workspace-panel-actions"><button type="submit" disabled={Boolean(actionBusy) || Boolean(editForm.username.trim()) !== Boolean(editForm.password)}><Save size={15}/>Save changes</button><button type="button" onClick={() => setEditing(false)}>Cancel</button><span>Credentials are encrypted server-side and never displayed.</span></div></form> : <dl className="matrix-workspace-detail-list">{detailRows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}<div><dt>Provisioning status</dt><dd>{router.provisioningStatus || 'Not reported'}</dd></div><div><dt>Last error</dt><dd>{router.lastError || 'None'}</dd></div></dl>}</section>}
    </>}
  </section>
}

function MatrixRouterManagement({ subpage }: { subpage: string }) {
  const knownSubpages = new Set(['nas','router-overview','router-registration','router-registration-new','network-discovery','router-details','hotspot-management','client-management','router-configuration','traffic-monitoring','security-access','logs-events','detection'])
  if (subpage !== 'nas' && !knownSubpages.has(subpage)) return <MatrixRouterWorkspace routerId={subpage} />
  if (subpage === 'router-registration' || subpage === 'router-registration-new') return <MatrixRouterLinkPage />
  return <MatrixRouterManagementList subpage={subpage} />
}

function MatrixRouterManagementList({ subpage }: { subpage: string }) {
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
  const [regModel, setRegModel] = useState('')
  const [regRouteros, setRegRouteros] = useState('')
  const [regUsername, setRegUsername] = useState('')
  const [regPassword, setRegPassword] = useState('')
  const [locations, setLocations] = useState<Array<{ id: string; name: string }>>([])
  const [regLocationId, setRegLocationId] = useState('')
  const [regMethod, setRegMethod] = useState<'api'|'agent'|'vpn'>('api')
  const [addRouterOpen, setAddRouterOpen] = useState(false)
  const [pairGateway, setPairGateway] = useState('')
  const [refreshNonce, setRefreshNonce] = useState(0)

  async function refresh() {
    setLoading(true)
    setError('')
    try {
      const [overviewData, routerData, sessionData, packageData, candidateData, locationData] = await Promise.all([
        matrixFetch<any>('/api/v1/matrix/router-overview'),
        matrixFetch<any[]>('/api/v1/matrix/routers'),
        matrixFetch<any[]>('/api/v1/matrix/sessions'),
        matrixFetch<any[]>('/api/v1/matrix/packages'),
        matrixFetch<any[]>('/api/v1/matrix/routers/discovered'),
        matrixFetch<Array<{ id: string; name: string }>>('/api/v1/matrix/locations'),
      ])
      setOverview(overviewData)
      setRouters(routerData)
      setSessions(sessionData)
      setPackages(packageData)
      setCandidates(candidateData)
      setLocations(locationData)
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
      await matrixFetch('/api/v1/matrix/routers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: regName.trim(), gateway: regGateway.trim(), model: regModel || undefined, routerosVersion: regRouteros || undefined, locationId: regLocationId || undefined, managementAddress: regMethod === 'api' ? `https://${regGateway.trim()}` : undefined, connectionMethod: regMethod, username: regUsername || undefined, password: regPassword || undefined }) })
      setRegName(''); setRegGateway(''); setRegModel(''); setRegRouteros(''); setRegLocationId(''); setRegUsername(''); setRegPassword(''); setAddRouterOpen(false); setNotice('Router registration submitted. Direct credentials are encrypted; passwords are not retained by the portal.')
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

  async function testRouterApi() {
    if (!selectedRouterId) return
    setBusy(true); setNotice('')
    try {
      const result = await matrixFetch<{ status: string; connected: boolean; resource?: Record<string, unknown> }>(`/api/v1/matrix/routers/${encodeURIComponent(selectedRouterId)}/test`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) })
      setNotice(result.connected ? 'RouterOS direct API connection verified.' : 'RouterOS direct API connection is unavailable.')
      await refresh()
    } catch (reason) { setNotice(reason instanceof Error ? reason.message : 'RouterOS direct API test failed.') } finally { setBusy(false) }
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
    try { await matrixFetch(`/api/v1/matrix/sessions/${encodeURIComponent(sessionId)}/disconnect`, { method: 'POST' }); setNotice('Disconnect command queued; waiting for router confirmation.'); await refresh() }
    catch (reason) { setNotice(reason instanceof Error ? reason.message : 'Session disconnect failed.') } finally { setBusy(false) }
  }

  async function deleteRouter(router: any) {
    if (!window.confirm(`Delete ${router.name}? This cannot be undone.`)) return
    setBusy(true); setNotice('')
    try {
      await matrixFetch(`/api/v1/matrix/routers/${encodeURIComponent(router.id)}`, { method: 'DELETE' })
      setNotice(`${router.name} deleted.`)
      await refresh()
    } catch (reason) { setNotice(reason instanceof Error ? reason.message : 'Router could not be deleted.') } finally { setBusy(false) }
  }

  const titleMap: Record<string, string> = { 'router-overview': 'NAS & Routers', 'router-registration': 'Add Router', 'network-discovery': 'Network Discovery', 'router-details': 'Router Details', 'hotspot-management': 'Hotspot Users', 'client-management': 'Active Sessions', 'router-configuration': 'Router Configuration', 'traffic-monitoring': 'Traffic Monitoring', 'security-access': 'Security & Access', 'logs-events': 'Logs & Events' }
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

  const toolbar = <div className="matrix-subpage-toolbar"><label><span>Search</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search routers or subscribers" /></label><label><span>Filter</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="all">All statuses</option><option value="online">Online</option><option value="offline">Offline</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="eligible">Eligible</option></select></label>{subpage === 'router-overview' && <button type="button" onClick={() => navigate('/nas/create')}><Router size={15} /> Add Router</button>}<button type="button" onClick={() => setRefreshNonce((value) => value + 1)}><RefreshCw size={15} /> Refresh</button></div>

  return <section className="matrix-connector-page">
    <header className="matrix-connector-header"><div className="matrix-connector-title"><div className="matrix-connector-router-icon"><Router size={30} /></div><div><span>MATRIX ISP NETWORK</span><h1>{titleMap[subpage] ?? 'NAS & Routers'}</h1><p>Manage MikroTik routers, NAS devices and verified network sessions.</p></div></div></header>
    {notice && <div className="matrix-subpage-notice" role="status">{notice}</div>}

    {addRouterOpen && <div className="matrix-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) setAddRouterOpen(false) }}><section className="matrix-router-modal" role="dialog" aria-modal="true" aria-labelledby="add-router-title"><header><div><span>MATRIX ISP NETWORK</span><h2 id="add-router-title">Add Router</h2></div><button type="button" aria-label="Close" onClick={() => setAddRouterOpen(false)}><X size={18} /></button></header><form onSubmit={(event) => { event.preventDefault(); void registerRouter() }}><div className="matrix-router-modal__grid"><label>Router Name<input required minLength={2} value={regName} onChange={(event) => setRegName(event.target.value)} placeholder="Main gateway" /></label><label>Router IP Address<input required value={regGateway} onChange={(event) => setRegGateway(event.target.value)} placeholder="192.168.88.1" /></label><label>Router Model<input value={regModel} onChange={(event) => setRegModel(event.target.value)} placeholder="CCR2004-16G-2S+" /></label><label>RouterOS Version<input value={regRouteros} onChange={(event) => setRegRouteros(event.target.value)} placeholder="7.x" /></label><label>Router Location<select value={regLocationId} onChange={(event) => setRegLocationId(event.target.value)}><option value="">Not assigned</option>{locations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}</select></label><label>Connection Method<select value={regMethod} onChange={(event) => setRegMethod(event.target.value as 'api'|'agent'|'vpn')}><option value="api">MikroTik API</option><option value="agent">Secure Provisioning Agent</option><option value="vpn">VPN</option></select></label>{regMethod === 'api' && <><label>API Username<input value={regUsername} onChange={(event) => setRegUsername(event.target.value)} autoComplete="username" /></label><label>API Password<input type="password" value={regPassword} onChange={(event) => setRegPassword(event.target.value)} autoComplete="new-password" /></label></>}</div><footer><button type="button" onClick={() => setAddRouterOpen(false)}>Cancel</button><button type="submit" disabled={busy || !regName.trim() || !regGateway.trim()}>{busy ? 'Registering…' : 'Register Router'}</button></footer></form></section></div>}

    {subpage === 'router-overview' && <>
      <div className="matrix-subpage-kpis"><article><span>Registered Routers</span><b>{overview?.registeredRouters ?? routers.length}</b></article><article><span>Online</span><b>{overview?.onlineRouters ?? routers.filter((router) => router.status === 'online').length}</b></article><article><span>Offline</span><b>{overview?.offlineRouters ?? routers.filter((router) => router.status !== 'online').length}</b></article><article><span>Active Clients</span><b>{overview?.connectedClients ?? sessions.filter((session) => session.status === 'active').length}</b></article></div>
      {toolbar}
      <div className="matrix-subpage-grid"><section className="matrix-connector-panel"><header><h2>Routers</h2><span>{filteredRouters.length}</span></header><div className="matrix-detected-table"><table><thead><tr><th>Name</th><th>Gateway</th><th>Status</th><th>Action</th></tr></thead><tbody>{filteredRouters.map((router) => <tr key={router.id}><td>{router.name}</td><td>{router.gatewayIp || router.managementAddress || '-'}</td><td><span className={`matrix-status-pill ${router.status === 'online' ? 'online' : 'offline'}`}>{router.status}</span></td><td><div className="matrix-router-row-actions"><button type="button" className="matrix-router-row-action" aria-label={`Manage ${router.name}`} onClick={() => navigate(`/matrix-portal/router/${encodeURIComponent(router.id)}`)}>Manage</button><button type="button" className="matrix-router-row-action matrix-router-row-action--delete" aria-label={`Delete ${router.name}`} disabled={busy} onClick={() => void deleteRouter(router)}><Trash2 size={14} />Delete</button></div></td></tr>)}</tbody></table></div>{!filteredRouters.length && <EmptyState title="No routers found" text="Adjust the search or register a router." />}</section><section className="matrix-connector-panel"><header><h2>Active Sessions</h2><span>{filteredSessions.length}</span></header><div className="matrix-detected-table"><table><thead><tr><th>Username</th><th>IP Address</th><th>Status</th></tr></thead><tbody>{filteredSessions.filter((session) => session.status === 'active').map((session) => <tr key={session.id}><td>{session.username || '-'}</td><td>{session.ipAddress || '-'}</td><td><span className="matrix-status-pill online">active</span></td></tr>)}</tbody></table></div>{!filteredSessions.filter((session) => session.status === 'active').length && <EmptyState title="No active sessions" text="No live hotspot sessions are reported." />}</section></div>
    </>}

    {subpage === 'router-registration' && <>
      {toolbar}
      <div className="matrix-subpage-grid"><section className="matrix-connector-panel"><header><h2>Register Router</h2></header><form className="matrix-form-grid" onSubmit={(event) => { event.preventDefault(); void registerRouter() }}><label>Router name<input value={regName} onChange={(event) => setRegName(event.target.value)} required minLength={2} placeholder="Branch router" /></label><label>Gateway / management address<input value={regGateway} onChange={(event) => setRegGateway(event.target.value)} required placeholder="192.168.88.1 or router.example.test" /></label><label>RouterOS username (optional)<input value={regUsername} onChange={(event) => setRegUsername(event.target.value)} autoComplete="username" placeholder="matrix-readonly" /></label><label>RouterOS password (optional)<input type="password" value={regPassword} onChange={(event) => setRegPassword(event.target.value)} autoComplete="new-password" /></label><button type="submit" disabled={busy || !regName.trim() || !regGateway.trim()}>{busy ? 'Submitting...' : 'Register Router'}</button></form></section><section className="matrix-connector-panel"><header><h2>Pair Connector</h2></header><div className="matrix-form-grid"><label>Gateway address<input value={pairGateway} onChange={(event) => setPairGateway(event.target.value)} placeholder="192.168.88.1" /></label><button type="button" disabled={busy || !pairGateway.trim()} onClick={() => void pairRouter()}>{busy ? 'Pairing...' : 'Generate Pairing Code'}</button></div></section></div>
      <section className="matrix-connector-panel"><header><h2>Registered Routers</h2><span>{filteredRouters.length}</span></header><div className="matrix-detected-table"><table><thead><tr><th>Name</th><th>Gateway</th><th>Status</th></tr></thead><tbody>{filteredRouters.map((router) => <tr key={router.id}><td>{router.name}</td><td>{router.gatewayIp || router.managementAddress || '-'}</td><td>{router.status}</td></tr>)}</tbody></table></div>{!filteredRouters.length && <EmptyState title="No registered routers" text="Create the first router registration above." />}</section>
    </>}

    {subpage === 'network-discovery' && <>
      {toolbar}
      <section className="matrix-connector-panel"><header><h2>Discovered Routers</h2><span>{filteredCandidates.length}</span></header><div className="matrix-detected-table"><table><thead><tr><th>Identity</th><th>IP / MAC</th><th>Model</th><th>Evidence</th><th>Action</th></tr></thead><tbody>{filteredCandidates.map((candidate) => <tr key={candidate.candidateId}><td><b>{candidate.name}</b></td><td>{candidate.ipAddress || '-'}<br /><small>{candidate.macAddress || '-'}</small></td><td>{candidate.model || '-'}</td><td>{candidate.source || '-'} / {candidate.registrationEligible ? 'eligible' : 'pending evidence'}</td><td><button type="button" disabled={busy || !candidate.registrationEligible} onClick={() => void confirmCandidate(candidate)}>Confirm</button></td></tr>)}</tbody></table></div>{!filteredCandidates.length && <EmptyState title="No discovered devices" text="No authenticated discovery evidence is currently available." />}</section>
    </>}

    {subpage === 'router-details' && <>
      {toolbar}
      <div className="matrix-subpage-grid"><section className="matrix-connector-panel"><header><h2>Router Selection</h2></header><div className="matrix-form-grid"><label>Registered router<select value={selectedRouterId} onChange={(event) => setSelectedRouterId(event.target.value)}><option value="">Select router</option>{routers.map((router) => <option key={router.id} value={router.id}>{router.name}</option>)}</select></label></div>{selectedRouter && <dl className="matrix-detail-list"><div><dt>Status</dt><dd>{selectedRouter.status}</dd></div><div><dt>Gateway</dt><dd>{selectedRouter.gatewayIp || '-'}</dd></div><div><dt>Management</dt><dd>{selectedRouter.managementAddress || '-'}</dd></div><div><dt>Model</dt><dd>{selectedRouter.model || '-'}</dd></div><div><dt>RouterOS</dt><dd>{selectedRouter.routerosVersion || '-'}</dd></div><div><dt>Last seen</dt><dd>{selectedRouter.lastSeenAt ? new Date(selectedRouter.lastSeenAt).toLocaleString() : 'Not reported'}</dd></div></dl>}</section><section className="matrix-connector-panel"><header><h2>Commands</h2></header><div className="matrix-action-row"><button type="button" disabled={busy || !selectedRouterId} onClick={() => void testRouterApi()}>Test Direct API</button><button type="button" disabled={busy || !selectedRouterId || selectedRouter?.status !== 'online'} onClick={() => void queueCommand('detection.full')}>Run Full Detection</button><button className="danger" type="button" disabled={busy || !selectedRouterId || selectedRouter?.status !== 'online'} onClick={() => void queueCommand('system.restart')}>Restart Router</button></div><div className="matrix-detected-table"><table><thead><tr><th>Command</th><th>Status</th><th>Queued</th></tr></thead><tbody>{commands.map((command) => <tr key={command.id}><td>{command.commandType}</td><td>{command.status}</td><td>{command.queuedAt ? new Date(command.queuedAt).toLocaleString() : '-'}</td></tr>)}</tbody></table></div>{!commands.length && <EmptyState title="No commands" text="No commands have been queued for this router." />}</section></div>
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
      setNotice('Setup code generated and copied.')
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
    <section className="matrix-router-onboarding__hero"><div><span>MATRIX ROUTER PAIRING</span><h2>Prepare MikroTik router pairing</h2><p>Generate a secure setup code, then confirm the router identity from authenticated hardware evidence.</p></div><span className="matrix-router-onboarding__hero-badge"><ShieldCheck size={17} /> Authorized hardware only</span></section>
    {notice && <div className="rental-note" role="status">{notice}</div>}
    <div className="matrix-router-steps">
      <article className="matrix-router-step"><span className="matrix-router-step__number">1</span><div><strong>Pair your gateway</strong><span>Enter the private gateway IP shown in your RouterOS network.</span></div></article>
      <article className="matrix-router-step"><span className="matrix-router-step__number">2</span><div><strong>Confirm authorization</strong><span>Use verified network evidence before enabling router access.</span></div></article>
      <article className="matrix-router-step"><span className="matrix-router-step__number">3</span><div><strong>Confirm the router</strong><span>When the connector reports the RouterOS identity, confirm it here.</span></div></article>
    </div>
    <div className="matrix-router-connect">
      <section className="matrix-router-connect__form">
        <h3>1. Pair your gateway</h3><p>Use the gateway address that this computer can reach.</p>
        <div className="matrix-router-connect__fields"><input aria-label="Network gateway IP" value={gatewayIp} onChange={(event) => setGatewayIp(event.target.value)} placeholder="192.168.88.1" /><select aria-label="Connection method" value="agent" disabled><option value="agent">MATRIX Agent</option></select></div>
        <button className="matrix-router-connect__submit" type="button" disabled={busy || !gatewayIp.trim()} onClick={() => void pairRouter()}>{busy ? 'Preparing…' : 'Generate setup code'}</button>
        {setupCode && <div className="rental-note"><strong>Setup code</strong><code>{setupCode}</code><button type="button" onClick={() => void navigator.clipboard?.writeText(setupCode)}>Copy code</button></div>}
      </section>
      <aside className="matrix-router-connect__guide"><h3>2. Pairing status</h3><ol><li>Router pairing credentials remain protected by the server.</li><li>Gateway identity is verified from authenticated evidence.</li><li>Confirm the router before enabling remote operations.</li></ol></aside>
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
  template?: MatrixCaptivePortalTemplate
  logoUrl?: string | null
  backgroundUrl?: string | null
  primaryColor: string
  welcomeMessage?: string | null
  supportPhone?: string | null
  supportEmail?: string | null
  externalLoginUrl?: string | null
  loginMethod: 'hotspot_user' | 'external_url' | 'voucher'
}

function MatrixHotspotSettingsPage() {
  const [businessSlug, setBusinessSlug] = useState('')
  const [portalUrl, setPortalUrl] = useState('')
  const [enabled, setEnabled] = useState(false)
  const [holiday, setHoliday] = useState<'off'|'christmas'|'newyear'|'both'>('off')
  const [colour, setColour] = useState('#0EA5E9')
  const [template, setTemplate] = useState<MatrixCaptivePortalTemplate>('neon')
  const [backgroundUrl, setBackgroundUrl] = useState('')
  const [logoUrl, setLogoUrl] = useState('')
  const [language, setLanguage] = useState('English')
  const [redirectUrl, setRedirectUrl] = useState('')
  const [suggestCheaper, setSuggestCheaper] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    void (async () => {
      try {
        const business = await matrixFetch<{ slug: string }>('/api/v1/matrix/business')
        const config = await matrixFetch<{ portal: PortalConfig; captiveUrl: string }>(`/api/v1/matrix/portal/${encodeURIComponent(business.slug)}/config`)
        setBusinessSlug(business.slug)
        setPortalUrl(config.captiveUrl)
        setEnabled(config.portal.enabled)
        setColour(config.portal.primaryColor || '#0EA5E9')
        setTemplate(matrixCaptivePortalTemplates.some((item) => item.id === config.portal.template) ? config.portal.template as MatrixCaptivePortalTemplate : 'neon')
        setBackgroundUrl(config.portal.backgroundUrl || '')
        setLogoUrl(config.portal.logoUrl || '')
      } catch (error) { setNotice(error instanceof Error ? error.message : 'Portal settings are unavailable.') }
    })()
  }, [])

  async function save() {
    if (!businessSlug) return
    setBusy(true)
    setNotice('')
    try {
      const config = await matrixFetch<{ captiveUrl: string }>(`/api/v1/matrix/portal/${encodeURIComponent(businessSlug)}/config`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled, template, primaryColor: colour, backgroundUrl: backgroundUrl || null, logoUrl: logoUrl || null }) })
      setPortalUrl(config.captiveUrl)
      setNotice('Captive portal settings saved.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Portal settings could not be saved.') } finally { setBusy(false) }
  }

  function previewFile(kind: 'background'|'logo', file?: File) {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => kind === 'background' ? setBackgroundUrl(String(reader.result)) : setLogoUrl(String(reader.result))
    reader.readAsDataURL(file)
  }

  const templateCards = matrixCaptivePortalTemplates
  const holidayCards = [
    { id: 'off' as const, title: 'Off', detail: 'No seasonal overlay', icon: '○' },
    { id: 'christmas' as const, title: 'Christmas', detail: '1–26 December', icon: '✦' },
    { id: 'newyear' as const, title: 'New Year', detail: '27 December – 7 January', icon: '✺' },
    { id: 'both' as const, title: 'Both', detail: 'Christmas until 26 December, then New Year until 7 January', icon: '▦' },
  ]

  return <section className="matrix-hotspot-page"><header className="matrix-hotspot-page-header"><div className="matrix-hotspot-page-brand"><span>MATRIX PLATFORM</span><h1>Business Portal</h1></div><div className="matrix-hotspot-page-title"><div><span>SETTINGS / HOTSPOT</span><h2>Captive <b>portal.</b></h2></div><div className="matrix-hotspot-status"><span>Portal status</span><button type="button" role="switch" aria-checked={enabled} className={enabled ? 'active' : ''} onClick={() => setEnabled((current) => !current)}><b /><span>{enabled ? 'Enabled' : 'Disabled'}</span></button></div><button className="matrix-hotspot-save" type="button" disabled={busy || !businessSlug} onClick={() => void save()}>{busy ? 'Saving…' : 'Save settings'}</button></div></header>{notice && <div className="matrix-hotspot-notice" role="status">{notice}</div>}<div className="matrix-hotspot-scroll"><section className="matrix-hotspot-section"><header><h2>Captive portal</h2><p>How the hotspot login page looks and behaves.</p></header><div className="matrix-hotspot-section-body"><h3>Holiday decorations</h3><p className="matrix-hotspot-help">Laid over every template on its season dates — previewed live on every card below.</p><div className="matrix-hotspot-holiday-grid">{holidayCards.map((item) => <button type="button" key={item.id} className={holiday === item.id ? 'active' : ''} onClick={() => setHoliday(item.id)}><span className="matrix-hotspot-holiday-icon">{item.icon}</span><div><b>{item.title}</b><small>{item.detail}</small></div><i>{holiday === item.id ? '✓' : ''}</i></button>)}</div><h3>Portal colour (optional)</h3><p className="matrix-hotspot-help">Accent colour for your captive portal — previewed live on every card below.</p><div className="matrix-hotspot-colour-row"><label><input type="color" value={colour} onChange={(event) => setColour(event.target.value.toUpperCase())} /><b>{colour}</b></label><button type="button" onClick={() => setColour('#0EA5E9')}>↻ Use brand colour</button></div><h3>Portal template</h3><p className="matrix-hotspot-help">Pick a look. Hover a card and tap the expand icon to preview it full-screen.</p><div className="matrix-hotspot-template-grid">{templateCards.map((item) => <button type="button" key={item.id} className={template === item.id ? 'active' : ''} onClick={() => setTemplate(item.id)}><div className={`matrix-hotspot-template-preview matrix-hotspot-template-preview--${item.id}`} style={{ '--portal-colour': colour } as React.CSSProperties}><div className="matrix-hotspot-real-phone"><div className="matrix-hotspot-real-brand">MATRIX</div>{item.id === 'neon' ? <div className="matrix-hotspot-real-simple"><span>Have a voucher?</span><small>Voucher code</small><em>Already paid?</em><b>Enter voucher code</b><span className="matrix-hotspot-real-action">Redeem voucher</span><i>No voucher? Buy a plan</i></div> : <><div className="matrix-hotspot-real-links"><span>Have a voucher?</span><span>Have a receipt?</span><span>Login</span></div><b>VOUCHER CODE</b><small>Enter voucher code</small><em>{'MATR1XX'}</em><strong>+254&nbsp;&nbsp;Enter phone number</strong><span className="matrix-hotspot-real-action">Pay KSh 0</span></>}</div></div><b>{item.name}</b></button>)}</div><h3>Background image</h3><p className="matrix-hotspot-help">Shown behind the login card. PNG, JPG or WebP up to 5 MB.</p><label className="matrix-hotspot-upload"><input type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => previewFile('background', event.target.files?.[0])} /><span>⌃</span><b>Click to upload or drop an image here</b></label><h3>Powered by logos</h3><p className="matrix-hotspot-help">Optional upstream ISP or partner logos shown in a Powered by footer.</p><label className="matrix-hotspot-upload"><input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(event) => previewFile('logo', event.target.files?.[0])} /><span>⌃</span><b>Upload partner or upstream ISP logo</b></label><h3>Portal language</h3><select className="matrix-hotspot-select" value={language} onChange={(event) => setLanguage(event.target.value)}><option>English</option><option>Swahili</option></select><h3>Post-purchase redirect</h3><p className="matrix-hotspot-help">Where to send subscribers after a successful voucher purchase.</p><input className="matrix-hotspot-input" value={redirectUrl} onChange={(event) => setRedirectUrl(event.target.value)} placeholder="https:// example.com/welcome" /><div className="matrix-hotspot-toggle-row"><div><b>Suggest cheaper packages on insufficient balance</b><p>Offer cheaper hotspot plans inside the status modal using the same phone number.</p></div><button type="button" role="switch" aria-checked={suggestCheaper} className={suggestCheaper ? 'active' : ''} onClick={() => setSuggestCheaper((current) => !current)}><span /></button></div><div className="matrix-hotspot-lifecycle"><b>Lifecycle</b><p>Subscriber expiry and inactive account rules are managed in the PPPoE page.</p></div>{portalUrl && <a className="matrix-hotspot-url" href={portalUrl} target="_blank" rel="noreferrer">Open captive portal</a>}</div></section></div></section>
}

/* function _MatrixPortalSettings() {
  const [businessSlug, setBusinessSlug] = useState('')
  const [portalUrl, setPortalUrl] = useState('')
  const [form, setForm] = useState<PortalConfig>({ enabled: false, template:'aurora', primaryColor: '#1769aa', loginMethod: 'hotspot_user' })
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

  return <section className="matrix-isp-page"><header className="matrix-isp-page-header"><div><span>SETTINGS / HOTSPOT</span><h1>Captive <b>hotspot.</b></h1></div><div className="matrix-isp-actions"><button type="button" disabled={busy || !businessSlug} onClick={() => void save()}>{busy ? 'Saving…' : 'Save settings'}</button></div></header>{notice && <div className="rental-note" role="status">{notice}</div>}<div className="matrix-hotspot-settings"><section className="matrix-hotspot-settings-form"><h2>Portal configuration</h2><div className="matrix-hotspot-fields"><label>Portal status<select value={String(form.enabled)} onChange={(event) => setForm({ ...form, enabled: event.target.value === 'true' })}><option value="false">Disabled</option><option value="true">Enabled</option></select></label><label>Login method<select value={form.loginMethod} onChange={(event) => setForm({ ...form, loginMethod: event.target.value as PortalConfig['loginMethod'] })}><option value="hotspot_user">HotSpot user</option><option value="voucher">Voucher</option><option value="external_url">External login URL</option></select></label><label>Welcome message<input value={form.welcomeMessage ?? ''} onChange={(event) => setForm({ ...form, welcomeMessage: event.target.value })} placeholder="Welcome to our Wi-Fi" /></label><label>Support phone<input value={form.supportPhone ?? ''} onChange={(event) => setForm({ ...form, supportPhone: event.target.value })} /></label><label>Support email<input type="email" value={form.supportEmail ?? ''} onChange={(event) => setForm({ ...form, supportEmail: event.target.value })} /></label><label>External login URL<input type="url" value={form.externalLoginUrl ?? ''} onChange={(event) => setForm({ ...form, externalLoginUrl: event.target.value })} /></label><label>Logo URL<input type="url" value={form.logoUrl ?? ''} onChange={(event) => setForm({ ...form, logoUrl: event.target.value || null })} /></label><label>Background URL<input type="url" value={form.backgroundUrl ?? ''} onChange={(event) => setForm({ ...form, backgroundUrl: event.target.value || null })} /></label><label>Primary color<input type="color" value={form.primaryColor} onChange={(event) => setForm({ ...form, primaryColor: event.target.value })} /></label></div><h3>Portal template</h3><div className="matrix-portal-template-grid">{(['aurora','badge','board','christmas','snow','blossom'] as const).map((template)=><button type="button" key={template} className={form.template===template?'active':''} onClick={()=>setForm({...form,template})}><div className={`matrix-portal-mini matrix-portal-mini--${template}`} style={{borderColor:form.primaryColor}}><div style={{background:form.primaryColor}} /><span>matrix</span><small>Package options</small></div><b>{template[0].toUpperCase()+template.slice(1)}</b></button>)}</div></section><aside className="matrix-hotspot-preview"><header><span>LIVE PREVIEW</span><h2>Captive portal</h2></header><div className={`matrix-captive-preview matrix-captive-preview--${form.template}`} style={{'--portal-accent':form.primaryColor} as React.CSSProperties}><div className="matrix-captive-preview-brand"><Wifi size={20}/><b>{form.logoUrl?'Your ISP':'matriix'}</b></div><p>{form.welcomeMessage||'Choose your internet package'}</p><button type="button">Choose a package</button><button type="button">Pay with M-PESA</button></div></aside></div>{portalUrl&&<p className="matrix-module-status">Public portal URL: <a href={portalUrl} target="_blank" rel="noreferrer">{portalUrl}</a></p>}</section>
}
*/

type MatrixPaymentConfigView = {
  configured: boolean
  credentialsReady: boolean
  version?: number
  environment?: 'sandbox' | 'production'
  shortcode?: string
  tillNumber?: string | null
  transactionType?: 'CustomerPayBillOnline' | 'CustomerBuyGoodsOnline'
  updatedAt?: string
}

function MatrixBusinessPaymentSettingsModule() {
  const [config, setConfig] = useState<MatrixPaymentConfigView | null>(null)
  const [tillNumber, setTillNumber] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    matrixFetch<MatrixPaymentConfigView>('/api/v1/matrix/payment-settings').then((value) => {
      setConfig(value)
      if (value.tillNumber) setTillNumber(value.tillNumber)
    }).catch((error) => setNotice(error instanceof Error ? error.message : 'Payment settings are unavailable.'))
  }, [])

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setNotice('')
    try {
      const saved = await matrixFetch<MatrixPaymentConfigView>('/api/v1/matrix/payment-settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tillNumber }) })
      setConfig(saved)

      setNotice('Central M-PESA Till number saved. Payments will be recorded automatically.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Payment settings could not be saved.') } finally { setBusy(false) }
  }

  return <section className="matrix-settings-page">
    <header className="matrix-settings-banner"><div className="matrix-settings-banner-brand"><span>MATRIX PLATFORM</span><h1>Business Portal</h1></div><div className="matrix-settings-banner-title"><span>MATRIX WORKSPACE</span><h2>Payment <b>settings.</b></h2><p>Set the Till number that receives every M-PESA payment.</p></div></header>
    {config && <div className="matrix-settings-status" role="status"><span>{config.configured ? 'Configured' : 'Not configured'}</span><strong>{config.configured ? `Configuration v${config.version}` : 'No business payment destination configured'}</strong>{config.shortcode && <small>Shortcode {config.shortcode}{config.tillNumber ? ` · Till ${config.tillNumber}` : ''}</small>}</div>}
    {notice && <div className="matrix-settings-warning" role="status">{notice}</div>}
    <form className="matrix-settings-form" onSubmit={(event) => void save(event)}>
      <label>Till number<input inputMode="numeric" pattern="[0-9]{5,20}" required value={tillNumber} onChange={(event) => setTillNumber(event.target.value)} placeholder="Enter your M-PESA Till number" /></label>
      <button type="submit" disabled={busy}>{busy ? 'Saving…' : config?.configured ? 'Update Till number' : 'Save Till number'}</button>
    </form>
  </section>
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
  callbackPayload?: Record<string, unknown> | null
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

  async function simulatePayment(payment: PaymentDashboardRecord, operation: 'success' | 'expire') {
    setBusy(true)
    setNotice('')
    try {
      const business = await matrixFetch<{ slug: string }>('/api/v1/matrix/business')
      const result = await matrixFetch<{ status: string; username?: string; expiresAt?: string }>(`/api/v1/matrix/captive/${encodeURIComponent(business.slug)}/payments/${encodeURIComponent(payment.id)}/simulate-${operation}`, { method: 'POST' })
      setNotice(operation === 'success' ? `Local M-PESA succeeded. ${result.username ?? 'HotSpot user'} is active until ${result.expiresAt ? new Date(result.expiresAt).toLocaleString() : 'the package expiry.'}` : `Local M-PESA package expired.${result.username ? ` ${result.username} was revoked.` : ''}`)
      await refresh()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Local M-PESA simulation failed.') } finally { setBusy(false) }
  }

  async function action(payment: PaymentDashboardRecord, operation: 'retry-provisioning' | 'check-router' | 'reconcile') {
    setBusy(true)
    setNotice('')
    try {
      const result = await matrixFetch<{ status?: string; routerStatus?: string; agentStatus?: string }>(`/api/v1/matrix/payments/${encodeURIComponent(payment.id)}/${operation}`, { method: 'POST' })
      if (operation === 'check-router') setNotice(`Router ${result.routerStatus ?? 'unknown'} · WinBox provisioning ${result.agentStatus ?? 'unknown'}`)
      else if (operation === 'retry-provisioning') setNotice(result.status === 'connected' ? 'Internet access is already connected.' : 'Provisioning queued safely. No second payment was created.')
      else setNotice(`Payment reconciled: ${result.status ?? 'updated'}.`)
      await refresh()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Payment action failed.') } finally { setBusy(false) }
  }

  const activeCount = payments.filter((payment) => payment.activationStatus === 'active').length
  const pendingCount = payments.filter((payment) => payment.status === 'succeeded' && payment.activationStatus !== 'active').length
  const expiredCount = payments.filter((payment) => payment.activationStatus === 'expired').length
  const revenue = payments.filter((payment) => payment.status === 'succeeded').reduce((total, payment) => total + payment.amountKes, 0)
  return <section className="matrix-customer-page matrix-payment-activation-page">
    <header className="matrix-customer-banner">
      <div className="matrix-customer-banner-brand"><span>MATRIX PLATFORM</span><h1>Business Portal</h1></div>
      <div className="matrix-customer-banner-title"><div><span>MATRIX PLATFORM</span><h2>Paying Customers <b>& Internet Activation</b></h2><p>Verified M-PESA transactions, device authorization and real RouterOS connection status.</p></div></div>
    </header>
    {notice && <div className="matrix-customer-notice" role="status">{notice}</div>}
    <div className="matrix-payment-activation-kpis">
      <article><span>Total payments</span><strong>{payments.length}</strong><small>All transaction states</small></article>
      <article><span>Active customers</span><strong>{activeCount}</strong><small>Confirmed HotSpot sessions</small></article>
      <article><span>Pending authorization</span><strong>{pendingCount}</strong><small>Verified payments awaiting router</small></article>
      <article><span>Expired packages</span><strong>{expiredCount}</strong><small>Access ended</small></article>
      <article><span>Total revenue</span><strong>KSh {revenue.toLocaleString('en-KE')}</strong><small>Verified M-PESA only</small></article>
    </div>
    <div className="matrix-payment-activation-table"><table><thead><tr><th>Transaction</th><th>Customer / Device</th><th>Package</th><th>Amount</th><th>Router</th><th>Payment</th><th>Provisioning</th><th>Internet</th><th>Expiry</th><th>Actions</th></tr></thead><tbody>{payments.map((payment) => <tr key={payment.id}><td><b>{payment.receiptNumber ?? payment.checkoutRequestId ?? payment.id.slice(0, 8)}</b><small>{new Date(payment.createdAt).toLocaleString()}</small></td><td>{payment.customerName ?? payment.phone}<small>{payment.phone}</small><small>{payment.deviceMacAddress ? `MAC ${payment.deviceMacAddress}` : 'MAC unavailable'}</small></td><td>{payment.packageName ?? 'Unavailable'}</td><td>KSh {payment.amountKes.toLocaleString('en-KE')}</td><td>{payment.routerName ?? 'No router'}<small>{payment.routerStatus ?? 'missing'}</small></td><td>{payment.status}</td><td>{payment.provisioningStatus}<small>{payment.provisioningError ?? payment.activationError ?? '-'}</small></td><td>{payment.activationStatus ?? 'pending'}<small>{payment.hotspotUsername ? `User ${payment.hotspotUsername}` : '-'}</small></td><td>{payment.activationExpiresAt ? new Date(payment.activationExpiresAt).toLocaleString() : '-'}</td><td><button type="button" disabled={busy} onClick={() => setSelected(payment)}>Details</button>{Boolean(payment.callbackPayload?.mpesaSimulation || payment.checkoutRequestId?.startsWith('SIM-STK-')) && <><button type="button" disabled={busy || payment.status === 'succeeded'} onClick={() => void simulatePayment(payment, 'success')}>Simulate success</button><button type="button" disabled={busy || payment.activationStatus !== 'active'} onClick={() => void simulatePayment(payment, 'expire')}>Expire access</button></>}<button type="button" disabled={busy} onClick={() => void action(payment, 'check-router')}>Check router</button><button type="button" disabled={busy} onClick={() => void action(payment, 'reconcile')}>Reconcile</button><button type="button" disabled={busy} onClick={() => void action(payment, 'retry-provisioning')}>Retry</button></td></tr>)}</tbody></table></div>{!payments.length && <EmptyState title="No verified payments" text="Successful M-PESA transactions will appear here after Daraja verification." />}{selected && <section className="matrix-router-command-card"><header className="matrix-router-command-card__header"><h3>Transaction details</h3><button type="button" onClick={() => setSelected(null)}>Close</button></header><div className="matrix-router-command-card__list"><div className="matrix-router-command-row"><strong>Reference</strong><span>{selected.receiptNumber ?? selected.checkoutRequestId ?? selected.id}</span></div><div className="matrix-router-command-row"><strong>Business</strong><span>{selected.businessName ?? '-'}</span></div><div className="matrix-router-command-row"><strong>Customer / phone</strong><span>{selected.customerName ?? '-'} / {selected.phone}</span></div><div className="matrix-router-command-row"><strong>Location</strong><span>{selected.locationName ?? '-'}</span></div><div className="matrix-router-command-row"><strong>Router</strong><span>{selected.routerName ?? '-'} · {selected.routerStatus ?? 'missing'}</span></div><div className="matrix-router-command-row"><strong>HotSpot username</strong><span>{selected.hotspotUsername ?? '-'}</span></div><div className="matrix-router-command-row"><strong>Expiry</strong><span>{selected.activationExpiresAt ? new Date(selected.activationExpiresAt).toLocaleString() : '-'}</span></div><div className="matrix-router-command-row"><strong>Provisioning error</strong><span>{selected.provisioningError ?? selected.activationError ?? '-'}</span></div></div></section>}</section>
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
  description?: string | null
}

type RouterRecordForPackages = { id: string; name: string; status: string }
type MatrixPackageTypeFilter = 'all' | 'hotspot' | 'pppoe'

function MatrixWifiPackages({ initialType = 'all' }: { initialType?: MatrixPackageTypeFilter }) {
  const [addOpen, setAddOpen] = useState(false)
  const [packageName, setPackageName] = useState('')
  const [packagePrice, setPackagePrice] = useState('1000')
  const [packageDuration, setPackageDuration] = useState('30')
  const [downloadSpeed, setDownloadSpeed] = useState('5000')
  const [uploadSpeed, setUploadSpeed] = useState('5000')
  const [packageType, setPackageType] = useState<'Hotspot'|'PPPoE'>(initialType === 'pppoe' ? 'PPPoE' : 'Hotspot')
  const [packages, setPackages] = useState<WifiPackageRecord[]>([])
  const [routers, setRouters] = useState<RouterRecordForPackages[]>([])
  const [selectedRouterId, setSelectedRouterId] = useState('')
  const [prices, setPrices] = useState<Record<string, string>>({})
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<MatrixPackageTypeFilter>(initialType)
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all')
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

  async function createPackage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setNotice('')
    try {
      await matrixFetch('/api/v1/matrix/packages', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ name:packageName, description:`${packageType} package`, priceKes:Number(packagePrice), durationSeconds:Number(packageDuration)*86400, downloadSpeedKbps:Number(downloadSpeed), uploadSpeedKbps:Number(uploadSpeed), deviceLimit:1, routerId:selectedRouterId || undefined, status:'active' }) })
      setAddOpen(false); setPackageName(''); setPackagePrice('1000'); setPackageDuration('30'); setNotice('Package created.')
      await refresh()
    } catch (error) { setNotice(error instanceof Error?error.message:'Package could not be created.') } finally { setBusy(false) }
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
  const isPppoe = (item: WifiPackageRecord) => /\bpppoe\b/i.test(item.description ?? '')
  const filteredPackages = packages.filter((item) => {
    const matchesType = typeFilter === 'all' || (typeFilter === 'pppoe' ? isPppoe(item) : !isPppoe(item))
    const matchesStatus = statusFilter === 'all' || item.status === statusFilter
    const matchesSearch = !search.trim() || `${item.name} ${item.description ?? ''} ${item.routerProfileName ?? ''}`.toLowerCase().includes(search.trim().toLowerCase())
    return matchesType && matchesStatus && matchesSearch
  })
  const activePackages = packages.filter((item) => item.status === 'active')
  const activeHotspotPackages = activePackages.filter((item) => !isPppoe(item))
  const pppoePackages = packages.filter(isPppoe)
  const packagesNeedingSync = packages.filter((item) => item.syncStatus === 'pending' || item.syncStatus === 'failed')

  return <section className="matrix-isp-page">
    <header className="matrix-isp-package-banner">
      <div className="matrix-isp-package-banner-brand"><span>MATRIX PLATFORM</span><h1>Business Portal</h1></div>
      <div className="matrix-isp-package-banner-title"><div><span>PACKAGE MANAGEMENT</span><h2>{initialType === 'hotspot' ? 'Hotspot' : initialType === 'pppoe' ? 'PPPoE' : 'Internet'} <b>packages.</b></h2></div><div className="matrix-isp-actions"><button type="button" onClick={() => setAddOpen(true)}>+ New package</button></div></div>
    </header>
    {notice && <div className="rental-note" role="status">{notice}</div>}
    <div className="matrix-isp-kpis">
      <article><span>All packages</span><b>{packages.length}</b><small>Business records</small></article>
      <article><span>Active</span><b>{activePackages.length}</b><small>Available to subscribers</small></article>
      <article><span>Hotspot for captive portal</span><b>{activeHotspotPackages.length}</b><small>Published hotspot plans</small></article>
      <article><span>PPPoE</span><b>{pppoePackages.length}</b><small>Fixed-line plans</small></article>
      <article><span>Sync attention</span><b>{packagesNeedingSync.length}</b><small>Pending or failed</small></article>
    </div>
    <form className="matrix-package-filters" onSubmit={(event) => event.preventDefault()}>
      <label>Search packages<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or RouterOS profile" /></label>
      <label>Package type<select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value as MatrixPackageTypeFilter)}><option value="all">All types</option><option value="hotspot">Hotspot</option><option value="pppoe">PPPoE</option></select></label>
      <label>Status<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as 'all' | 'active' | 'inactive')}><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
      <button type="button" disabled={busy || !selectedRouterId} onClick={() => void discoverProfiles()}>{busy ? 'Discovering…' : 'Discover RouterOS profiles'}</button>
      <label>Router for profile discovery<select aria-label="Router for profile discovery" value={selectedRouterId} onChange={(event) => setSelectedRouterId(event.target.value)}><option value="">Select router</option>{routers.map((router) => <option key={router.id} value={router.id}>{router.name} · {router.status}</option>)}</select></label>
    </form>
    <div className="rental-table-wrap matrix-package-table"><table><thead><tr><th>Package / profile</th><th>Type</th><th>Duration</th><th>Speed</th><th>Data / devices</th><th>Selling price</th><th>Status</th><th>Action</th></tr></thead><tbody>{filteredPackages.map((item) => <tr key={item.id}><td><b>{item.routerProfileName ?? item.name}</b><small>{item.syncStatus === 'synced' ? 'Router profile synced' : item.description || 'Awaiting router sync'}</small></td><td>{isPppoe(item) ? 'PPPoE' : 'Hotspot'}</td><td>{duration(item.durationSeconds)}</td><td>{speed(item)}</td><td>{item.dataLimitMb ? `${item.dataLimitMb} MB` : 'No data limit'} · {item.deviceLimit} device{item.deviceLimit === 1 ? '' : 's'}</td><td><input aria-label={`Selling price for ${item.routerProfileName ?? item.name}`} type="number" min="0" value={prices[item.id] ?? String(item.priceKes)} onChange={(event) => setPrices({ ...prices, [item.id]: event.target.value })} /></td><td>{item.status}<small>{item.syncStatus}</small></td><td><button type="button" disabled={busy} onClick={() => void savePackage(item)}>{item.status === 'active' ? 'Update' : 'Publish'}</button></td></tr>)}</tbody></table>{!filteredPackages.length && <EmptyState title={packages.length ? 'No packages match these filters' : 'No packages yet'} text={packages.length ? 'Change the search, type or status filters.' : 'Create a package to publish it in the captive portal.'} />}</div>
    {addOpen && <div className="matrix-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) setAddOpen(false) }}><section className="matrix-isp-modal" role="dialog" aria-modal="true"><header><div><span>PACKAGE MANAGEMENT</span><h2>New package</h2></div><button type="button" onClick={() => setAddOpen(false)}>×</button></header><form onSubmit={(event) => void createPackage(event)}><label>Package name<input required value={packageName} onChange={(event) => setPackageName(event.target.value)} placeholder="10 Mbps Monthly" /></label><label>Package type<select value={packageType} onChange={(event) => setPackageType(event.target.value as 'Hotspot' | 'PPPoE')}><option>Hotspot</option><option>PPPoE</option></select></label><label>Price (KES)<input required type="number" min="0" value={packagePrice} onChange={(event) => setPackagePrice(event.target.value)} /></label><label>Duration (days)<input required type="number" min="1" value={packageDuration} onChange={(event) => setPackageDuration(event.target.value)} /></label><label>Download (kbps)<input required type="number" min="1" value={downloadSpeed} onChange={(event) => setDownloadSpeed(event.target.value)} /></label><label>Upload (kbps)<input required type="number" min="1" value={uploadSpeed} onChange={(event) => setUploadSpeed(event.target.value)} /></label><footer><button type="button" onClick={() => setAddOpen(false)}>Cancel</button><button type="submit" disabled={busy}>Create package</button></footer></form></section></div>}
  </section>
}

type MatrixProfile = { id: string; name: string; email: string; phone: string }
type MatrixCustomerRecord = { id: string; name: string | null; phone: string; status: string; createdAt: string }
type MatrixAccountSession = { id: string; createdAt: string; expiresAt: string; current: boolean }
type MatrixAuditEntry = { id: string; actorAccountId: string | null; action: string; resourceType: string; resourceId: string | null; metadata: Record<string, unknown>; createdAt: string }
type MatrixSystemStatus = { checkedAt: string; overallStatus: string; services: { database: string; matrixWorker: string; daraja: string }; network: { registeredRouters: number; onlineRouters: number; offlineRouters: number; routers: { id: string; name: string; status: string; lastSeenAt: string | null }[] } }
type MatrixSupportComment = { id: string; authorAccountId: string; body: string; createdAt: string }
type MatrixSupportTicket = { id: string; category: string; subject: string; status: string; priority: string; createdAt: string; updatedAt: string; comments?: MatrixSupportComment[] }
type MatrixInvoice = { id: string; invoiceReference: string; customerPhone: string; subtotalKes: number; taxKes: number; totalKes: number; currency: string; status: string; issuedAt: string; paidAt: string; snapshot: Record<string, unknown>; ledgerEntries?: { id: string; entryType: string; amountKes: number; createdAt: string; metadata: Record<string, unknown> }[] }
type MatrixVoucherBatch = { id: string; batchReference: string; packageId: string; packageName: string; quantity: number; expiresAt: string | null; createdAt: string }
type MatrixStaffRecord = { membershipId: string; accountId: string; name: string; email: string; role: 'manager' | 'cashier' | 'technical_staff' | 'customer_support' | 'staff'; permissions: string[]; status: 'active' | 'pending' | 'suspended' }

function MatrixStaffModule({ canManage }: { canManage: boolean }) {
  const [staff, setStaff] = useState<MatrixStaffRecord[]>([])
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<MatrixStaffRecord['role']>('staff')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  async function refresh() {
    const rows = await matrixFetch<MatrixStaffRecord[]>('/api/v1/matrix/staff')
    setStaff(rows)
  }

  useEffect(() => { void refresh().catch((error) => setNotice(error instanceof Error ? error.message : 'Staff records unavailable.')) }, [])

  async function invite(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setNotice('')
    try {
      await matrixFetch('/api/v1/matrix/staff', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, email, role, permissions: ['view', ...(role === 'manager' ? ['manage'] : [])] }) })
      setName('')
      setEmail('')
      setRole('staff')
      setNotice('Staff membership created. The account must activate through the normal MATRIX sign-in workflow.')
      await refresh()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Staff invitation failed.') } finally { setBusy(false) }
  }

  async function updateMembership(membershipId: string, changes: Record<string, unknown>) {
    setBusy(true)
    setNotice('')
    try {
      await matrixFetch(`/api/v1/matrix/staff/${encodeURIComponent(membershipId)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(changes) })
      setNotice('Staff membership updated.')
      await refresh()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Staff update failed.') } finally { setBusy(false) }
  }

  return <section className="rental-shop-profile-panel"><header><span>MATRIX MANAGEMENT</span><h2>Staff Management</h2><p>Assign business roles and revoke access without changing unrelated MATRIX accounts.</p></header>{notice && <div className="rental-note" role="status">{notice}</div>}{canManage && <form className="rental-seller-form" onSubmit={(event) => void invite(event)}><label>Name<input required minLength={2} maxLength={160} value={name} onChange={(event) => setName(event.target.value)} /></label><label>Email<input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label><label>Role<select value={role} onChange={(event) => setRole(event.target.value as MatrixStaffRecord['role'])}><option value="staff">Staff</option><option value="cashier">Cashier</option><option value="technical_staff">Technical Staff</option><option value="customer_support">Customer Support</option><option value="manager">Manager</option></select></label><button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Add staff'}</button></form>}<div className="rental-table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Permissions</th><th>Status</th>{canManage && <th>Actions</th>}</tr></thead><tbody>{staff.map((member) => <tr key={member.membershipId}><td>{member.name}</td><td>{member.email}</td><td>{member.role.replace(/_/g, ' ')}</td><td>{member.permissions.join(', ') || 'view'}</td><td>{member.status}</td>{canManage && <td>{member.status === 'active' ? <button type="button" disabled={busy} onClick={() => void updateMembership(member.membershipId, { status: 'suspended' })}>Suspend</button> : <button type="button" disabled={busy} onClick={() => void updateMembership(member.membershipId, { status: 'active' })}>Activate</button>}</td>}</tr>)}</tbody></table>{!staff.length && <EmptyState title="No staff members" text="Owners and managers can assign staff memberships here." />}</div></section>
}

function MatrixReferralsModule({ canManage }: { canManage: boolean }) {
  const [data, setData] = useState<{ codes: Array<{ id: string; code: string; rewardKes: number; status: string; createdAt: string }>; referrals: Array<{ id: string; status: string; qualifyingEvent: string | null; rewardedAt: string | null; createdAt: string }>; rewards: Array<{ id: string; amountKes: number; status: string; approvedAt: string | null; paidAt: string | null; createdAt: string }> } | null>(null)
  const [rewardKes, setRewardKes] = useState('0')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  async function refresh() {
    setData(await matrixFetch('/api/v1/matrix/referrals'))
  }

  useEffect(() => { void refresh().catch((error) => setNotice(error instanceof Error ? error.message : 'Referral data unavailable.')) }, [])

  async function createCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setNotice('')
    try {
      await matrixFetch('/api/v1/matrix/referrals/code', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rewardKes: Number(rewardKes) }) })
      setRewardKes('0')
      setNotice('Referral code created.')
      await refresh()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Referral code creation failed.') } finally { setBusy(false) }
  }

  return <section className="rental-shop-profile-panel"><header><span>MATRIX GROWTH</span><h2>Refer &amp; Earn</h2><p>Generate tenant-scoped referral codes and review reward eligibility. Payouts remain pending until approved.</p></header>{notice && <div className="rental-note" role="status">{notice}</div>}{canManage && <form className="rental-seller-form" onSubmit={(event) => void createCode(event)}><label>Reward amount (KES)<input type="number" min="0" max="1000000" value={rewardKes} onChange={(event) => setRewardKes(event.target.value)} /></label><button type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create referral code'}</button></form>}<div className="rental-table-wrap"><table><thead><tr><th>Referral code</th><th>Reward</th><th>Status</th><th>Created</th></tr></thead><tbody>{data?.codes.map((code) => <tr key={code.id}><td><b>{code.code}</b></td><td>KES {code.rewardKes.toLocaleString('en-KE')}</td><td>{code.status}</td><td>{new Date(code.createdAt).toLocaleString()}</td></tr>)}</tbody></table>{!data?.codes.length && <EmptyState title="No referral codes" text="Create the first referral code for this business." />}</div><div className="rental-table-wrap"><table><thead><tr><th>Referral</th><th>Status</th><th>Qualifying event</th><th>Created</th></tr></thead><tbody>{data?.referrals.map((referral) => <tr key={referral.id}><td>{referral.id.slice(0, 8)}</td><td>{referral.status}</td><td>{referral.qualifyingEvent ?? 'Not yet qualified'}</td><td>{new Date(referral.createdAt).toLocaleString()}</td></tr>)}</tbody></table></div></section>
}

function MatrixVouchersModule() {
  const [packages, setPackages] = useState<Array<{ id: string; name: string; priceKes: number }>>([])
  const [batches, setBatches] = useState<MatrixVoucherBatch[]>([])
  const [packageId, setPackageId] = useState('')
  const [quantity, setQuantity] = useState('10')
  const [expiresAt, setExpiresAt] = useState('')
  const [generatedCodes, setGeneratedCodes] = useState<string[]>([])
  const [batchReference, setBatchReference] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  async function refresh() {
    try {
      const [packageRows, batchRows] = await Promise.all([
        matrixFetch<Array<{ id: string; name: string; priceKes: number }>>('/api/v1/matrix/packages'),
        matrixFetch<MatrixVoucherBatch[]>('/api/v1/matrix/voucher-batches'),
      ])
      setPackages(packageRows.filter((item) => item.priceKes > 0))
      setBatches(batchRows)
      setPackageId((current) => current || packageRows.find((item) => item.priceKes > 0)?.id || '')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Voucher batches are unavailable.') }
  }

  useEffect(() => { void refresh() }, [])

  async function generate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setNotice('')
    setGeneratedCodes([])
    try {
      const result = await matrixFetch<{ batchReference: string; created: number; codes: string[] }>('/api/v1/matrix/vouchers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ packageId, quantity: Number(quantity), expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null }) })
      setGeneratedCodes(result.codes)
      setBatchReference(result.batchReference)
      setNotice(`${result.created} voucher codes generated. This is the only time the full codes are shown.`)
      setExpiresAt('')
      await refresh()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Voucher generation failed.') } finally { setBusy(false) }
  }

  return <section className="rental-shop-profile-panel">
    <header><span>MATRIX SALES</span><h2>Voucher Batches</h2><p>Generate vouchers against an active Internet package.</p></header>
    {notice && <div className="rental-note" role="status">{notice}</div>}
    <form className="rental-seller-form" onSubmit={(event) => void generate(event)}>
      <label>Internet package<select required value={packageId} onChange={(event) => setPackageId(event.target.value)}><option value="">Select package</option>{packages.map((item) => <option key={item.id} value={item.id}>{item.name} · KES {item.priceKes.toLocaleString('en-KE')}</option>)}</select></label>
      <label>Quantity<input required type="number" min="1" max="500" value={quantity} onChange={(event) => setQuantity(event.target.value)} /></label>
      <label>Expiry (optional)<input type="datetime-local" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} /></label>
      <button type="submit" disabled={busy || !packageId}>{busy ? 'Generating…' : 'Generate batch'}</button>
    </form>
    {generatedCodes.length > 0 && <section className="matrix-module-status"><h3>{batchReference}</h3><p>{generatedCodes.join(' · ')}</p></section>}
    <div className="rental-table-wrap"><table><thead><tr><th>Batch</th><th>Package</th><th>Quantity</th><th>Expires</th><th>Created</th></tr></thead><tbody>
      {batches.map((batch) => <tr key={batch.id}><td>{batch.batchReference}</td><td>{batch.packageName}</td><td>{batch.quantity}</td><td>{batch.expiresAt ? new Date(batch.expiresAt).toLocaleString() : 'No expiry'}</td><td>{new Date(batch.createdAt).toLocaleString()}</td></tr>)}
    </tbody></table>{!batches.length && <EmptyState title="No voucher batches" text="Generated batches will appear here." />}</div>
  </section>
}

function MatrixInvoicesModule() {
  const [invoices, setInvoices] = useState<MatrixInvoice[]>([])
  const [selected, setSelected] = useState<MatrixInvoice | null>(null)
  const [searchDraft, setSearchDraft] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('paid')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const params = new URLSearchParams({ limit: '100' })
    if (query) params.set('q', query)
    if (status !== 'all') params.set('status', status)
    matrixFetch<MatrixInvoice[]>(`/api/v1/matrix/invoices?${params}`).then(setInvoices).catch((error) => setNotice(error instanceof Error ? error.message : 'Invoices are unavailable.'))
  }, [query, status])

  async function openInvoice(id: string) {
    setNotice('')
    try { setSelected(await matrixFetch<MatrixInvoice>(`/api/v1/matrix/invoices/${encodeURIComponent(id)}`)) }
    catch (error) { setNotice(error instanceof Error ? error.message : 'Invoice details are unavailable.') }
  }

  return <section className="rental-shop-profile-panel">
    <header><span>MATRIX FINANCE</span><h2>Invoices</h2><p>Customer invoices created only from verified Internet payments.</p></header>
    {notice && <div className="rental-note" role="alert">{notice}</div>}
    <form className="matrix-module-status" onSubmit={(event) => { event.preventDefault(); setQuery(searchDraft.trim()) }}>
      <label>Search<input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Invoice reference or phone" /></label>
      <label>Status<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="paid">Paid</option><option value="issued">Issued</option><option value="void">Void</option><option value="all">All</option></select></label>
      <button type="submit">Search</button>
    </form>
    <div className="rental-table-wrap"><table><thead><tr><th>Invoice</th><th>Customer phone</th><th>Total</th><th>Status</th><th>Issued</th></tr></thead><tbody>
      {invoices.map((invoice) => <tr key={invoice.id}><td><button type="button" onClick={() => void openInvoice(invoice.id)}>{invoice.invoiceReference}</button></td><td>{invoice.customerPhone}</td><td>{invoice.currency} {invoice.totalKes.toLocaleString('en-KE')}</td><td>{invoice.status}</td><td>{new Date(invoice.issuedAt).toLocaleDateString()}</td></tr>)}
    </tbody></table>{!invoices.length && <EmptyState title="No invoices found" text="Invoices appear after provider-verified customer payments." />}</div>
    {selected && <section className="matrix-module-status"><h3>{selected.invoiceReference}</h3><p>{String(selected.snapshot.description ?? 'Internet package')} · {selected.customerPhone}</p><p>Subtotal: {selected.currency} {selected.subtotalKes.toLocaleString('en-KE')} · Tax: {selected.currency} {selected.taxKes.toLocaleString('en-KE')} · Total: {selected.currency} {selected.totalKes.toLocaleString('en-KE')}</p><h4>Ledger</h4>{selected.ledgerEntries?.map((entry) => <p key={entry.id}>{entry.entryType} · {selected.currency} {entry.amountKes.toLocaleString('en-KE')} · {new Date(entry.createdAt).toLocaleString()}</p>)}</section>}
  </section>
}

type MatrixPppoeAccount = { id: string; customerId: string; routerId: string; packageId: string; username: string; ipAssignment: 'pool'|'static'; staticIp: string|null; status: string; expiresAt: string|null; suspendedAt: string|null; suspendedReason: string|null }

function MatrixPppoeSettingsModule() {
  const storageKey = 'matrix-pppoe-lifecycle-settings'
  const [trialDays, setTrialDays] = useState('0')
  const [pruneDays, setPruneDays] = useState('never')
  const [deferWeekends, setDeferWeekends] = useState(false)
  const [noDisconnectHolidays, setNoDisconnectHolidays] = useState(false)
  const [holidayDate, setHolidayDate] = useState('')
  const [holidays, setHolidays] = useState<string[]>([])
  const [notice, setNotice] = useState('')

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}') as { trialDays?: string; pruneDays?: string; deferWeekends?: boolean; noDisconnectHolidays?: boolean; holidays?: string[] }
      setTrialDays(saved.trialDays ?? '0')
      setPruneDays(saved.pruneDays ?? 'never')
      setDeferWeekends(saved.deferWeekends ?? false)
      setNoDisconnectHolidays(saved.noDisconnectHolidays ?? false)
      setHolidays(saved.holidays ?? [])
    } catch { /* Use defaults when stored settings are invalid. */ }
  }, [])

  function saveSettings() {
    localStorage.setItem(storageKey, JSON.stringify({ trialDays, pruneDays, deferWeekends, noDisconnectHolidays, holidays }))
    setNotice('PPPoE lifecycle settings saved.')
  }

  function addHoliday() {
    if (!holidayDate || holidays.includes(holidayDate)) return
    setHolidays((current) => [...current, holidayDate].sort())
    setHolidayDate('')
  }

  return <section className="matrix-pppoe-settings"><header className="matrix-pppoe-settings-banner"><div className="matrix-pppoe-settings-banner-brand"><span>MATRIX PLATFORM</span><h1>Business Portal</h1></div><div className="matrix-pppoe-settings-banner-title"><div><span>SETTINGS / PPPOE</span><h2>Fixed-line <b>lifecycle.</b></h2></div><button type="button" onClick={saveSettings}>Save settings</button></div></header>{notice && <div className="matrix-pppoe-settings-notice" role="status">{notice}</div>}<section className="matrix-pppoe-lifecycle-card"><header><h2>Lifecycle</h2></header><div className="matrix-pppoe-lifecycle-body"><div className="matrix-pppoe-setting"><label htmlFor="pppoe-trial-days">Free trial for new subscribers (days)</label><p>Set 0 for package-length expiry. Values greater than 0 start expiry from the trial period.</p><input id="pppoe-trial-days" type="number" min="0" value={trialDays} onChange={(event) => setTrialDays(event.target.value)} /></div><div className="matrix-pppoe-setting"><span>Inactive prune</span><p>Auto-delete accounts unseen for this many days.</p><div className="matrix-pppoe-prune-options">{['never','7','14','30','60','90','180','365'].map((option) => <button type="button" key={option} className={pruneDays === option ? 'active' : ''} onClick={() => setPruneDays(option)}>{option === 'never' ? 'Never' : `${option} days`}</button>)}</div></div><div className="matrix-pppoe-toggle-row"><div><b>Defer weekend suspensions</b><p>Hold automatic PPPoE cutoffs until the next business day at 08:00.</p></div><button type="button" role="switch" aria-checked={deferWeekends} className={deferWeekends ? 'active' : ''} onClick={() => setDeferWeekends((current) => !current)}><span /></button></div><div className="matrix-pppoe-toggle-row"><div><b>No-disconnect holiday dates (optional)</b><p>Hold automatic PPPoE cutoffs on public holidays until 08:00 the next business day.</p></div><button type="button" role="switch" aria-checked={noDisconnectHolidays} className={noDisconnectHolidays ? 'active' : ''} onClick={() => setNoDisconnectHolidays((current) => !current)}><span /></button></div>{noDisconnectHolidays && <div className="matrix-pppoe-holiday-row"><input aria-label="Holiday date" type="date" value={holidayDate} onChange={(event) => setHolidayDate(event.target.value)} /><button type="button" disabled={!holidayDate || holidays.length >= 30} onClick={addHoliday}>Add date</button></div>}</div></section></section>
}
/*  return <section className="matrix-pppoe-settings"><header className="matrix-pppoe-settings-header"><div><span>SETTINGS / PPPOE</span><h1>Fixed-line <b>lifecycle.</b></h1></div><button type="button" onClick={saveSettings}>Save settings</button></header>{notice && <div className="matrix-pppoe-settings-notice" role="status">{notice}</div>}<section className="matrix-pppoe-lifecycle-card"><header><h2>Lifecycle</h2></header><div className="matrix-pppoe-lifecycle-body"><div className="matrix-pppoe-setting"><label htmlFor="pppoe-trial-days">Free trial for new subscribers (days)</label><p>Set 0 for package-length expiry. Values greater than 0 start expiry from the trial period.</p><input id="pppoe-trial-days" type="number" min="0" max="3650" value={trialDays} onChange={(event) => setTrialDays(event.target.value)} /></div><div className="matrix-pppoe-setting"><span>Inactive prune</span><p>Auto-delete accounts unseen for this many days.</p><div className="matrix-pppoe-prune-options">{pruneOptions.map((option) => <button type="button" key={option} className={pruneDays === option ? 'active' : ''} onClick={() => setPruneDays(option)}>{option === 'never' ? 'Never' : `${option} days`}</button>)}</div></div><div className="matrix-pppoe-toggle-row"><div><b>Defer weekend suspensions</b><p>Hold automatic PPPoE cutoffs until the next business day at 08:00. Manual suspensions apply immediately.</p></div><button type="button" role="switch" aria-checked={deferWeekends} className={deferWeekends ? 'active' : ''} onClick={() => setDeferWeekends((current) => !current)}><span /></button></div><div className="matrix-pppoe-toggle-row"><div><b>No-disconnect holiday dates (optional)</b><p>Hold automatic PPPoE cutoffs on public holidays until 08:00 the next business day.</p></div><button type="button" role="switch" aria-checked={noDisconnectHolidays} className={noDisconnectHolidays ? 'active' : ''} onClick={() => setNoDisconnectHolidays((current) => !current)}><span /></button></div>{noDisconnectHolidays && <div className="matrix-pppoe-holiday-row"><input aria-label="Holiday date" type="date" value={holidayDate} onChange={(event) => setHolidayDate(event.target.value)} /><button type="button" disabled={!holidayDate || holidays.length >= 30} onClick={addHoliday}>Add date</button></div>}{holidays.map((date) => <div className="matrix-pppoe-holiday-list" key={date}><span>{date}</span><button type="button" aria-label="Remove holiday" onClick={() => setHolidays((current) => current.filter((item) => item !== date)}>X</button></div>)}</div></section></section>
}

function MatrixPppoeModule({ permissions }: { permissions: string[] }) {
  return <section className="matrix-pppoe-settings"><header className="matrix-pppoe-settings-header"><div><span>SETTINGS / PPPOE</span><h1>Fixed-line <b>lifecycle.</b></h1></div><button type="button" onClick={saveSettings}>Save settings</button></header>{notice && <div className="matrix-pppoe-settings-notice" role="status">{notice}</div>}<section className="matrix-pppoe-lifecycle-card"><header><h2>Lifecycle</h2></header><div className="matrix-pppoe-lifecycle-body"><div className="matrix-pppoe-setting"><label htmlFor="pppoe-trial-days">Free trial for new subscribers (days)</label><p>When more than 0, a new subscriber&apos;s expiry starts this many days out instead of one package length. You can still edit it.</p><input id="pppoe-trial-days" type="number" min="0" max="3650" value={trialDays} onChange={(event) => setTrialDays(event.target.value)} /></div><div className="matrix-pppoe-setting"><span>Inactive prune</span><p>Auto-delete accounts unseen for this many days. Pick Never to keep them indefinitely.</p><div className="matrix-pppoe-prune-options">{pruneOptions.map((option) => <button type="button" key={option} className={pruneDays === option ? 'active' : ''} onClick={() => setPruneDays(option)}>{option === 'never' ? 'Never' : `${option} days`}</button>)}</div></div><div className="matrix-pppoe-toggle-row"><div><b>Defer weekend suspensions</b><p>Hold automatic PPPoE cutoffs on Saturdays and Sundays until 08:00 the next business day. Manual suspensions still apply immediately.</p></div><button type="button" role="switch" aria-checked={deferWeekends} className={deferWeekends ? 'active' : ''} onClick={() => setDeferWeekends((current) => !current)}><span /></button></div><div className="matrix-pppoe-toggle-row"><div><b>No-disconnect holiday dates (optional)</b><p>Hold automatic PPPoE cutoffs on public holidays until 08:00 the next business day (up to 30 dates, Africa/Nairobi).</p></div><button type="button" role="switch" aria-checked={noDisconnectHolidays} className={noDisconnectHolidays ? 'active' : ''} onClick={() => setNoDisconnectHolidays((current) => !current)}><span /></button></div>{noDisconnectHolidays && <div className="matrix-pppoe-holiday-row"><label><span className="sr-only">Holiday date</span><input type="date" value={holidayDate} onChange={(event) => setHolidayDate(event.target.value)} /></label><button type="button" disabled={!holidayDate || holidays.length >= 30} onClick={addHoliday}>Add date</button></div>}{holidays.length > 0 && <div className="matrix-pppoe-holiday-list">{holidays.map((date) => <span key={date}>{new Date(`${date}T00:00:00`).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' })}<button type="button" aria-label={`Remove ${date}`} onClick={() => setHolidays((current) => current.filter((item) => item !== date)}>×</button></span>)}</div>}</div></section></section>}
*/

function MatrixPppoeModule({ permissions }: { permissions: string[] }) {
  const [accounts, setAccounts] = useState<MatrixPppoeAccount[]>([])
  const [customers, setCustomers] = useState<Array<{ id: string; name: string|null; phone: string }>>([])
  const [routers, setRouters] = useState<Array<{ id: string; name: string }>>([])
  const [packages, setPackages] = useState<Array<{ id: string; name: string }>>([])

  const [customerId, setCustomerId] = useState('')
  const [routerId, setRouterId] = useState('')
  const [packageId, setPackageId] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [ipAssignment, setIpAssignment] = useState<'pool'|'static'>('pool')
  const [staticIp, setStaticIp] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const can = (permission: string) => permissions.includes(permission) || permissions.includes('manage')

  async function refresh() {
    const [accountRows, customerRows, routerRows, packageRows] = await Promise.all([
      matrixFetch<MatrixPppoeAccount[]>('/api/v1/matrix/pppoe/accounts'),
      matrixFetch<Array<{ id: string; name: string|null; phone: string }>>('/api/v1/matrix/customers?limit=500'),
      matrixFetch<Array<{ id: string; name: string }>>('/api/v1/matrix/routers'),
      matrixFetch<Array<{ id: string; name: string }>>('/api/v1/matrix/packages'),
    ])
    setAccounts(accountRows)
    setCustomers(customerRows)
    setRouters(routerRows)
    setPackages(packageRows)
  }

  useEffect(() => { void refresh().catch((error) => setNotice(error instanceof Error ? error.message : 'PPPoE data unavailable.')) }, [])

  async function createAccount(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setNotice('')
    try {
      await matrixFetch('/api/v1/matrix/pppoe/accounts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customerId, routerId, packageId, username, password, ipAssignment, staticIp: ipAssignment === 'static' ? staticIp : undefined }) })
      setCustomerId(''); setRouterId(''); setPackageId(''); setUsername(''); setPassword(''); setStaticIp(''); setIpAssignment('pool')
      setNotice('PPPoE account created and encrypted at rest.')
      await refresh()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'PPPoE account creation failed.') } finally { setBusy(false) }
  }

  async function setStatus(account: MatrixPppoeAccount, action: 'suspend'|'reactivate') {
    if (action === 'suspend' && !window.confirm(`Suspend PPPoE account ${account.username}?`)) return
    setBusy(true)
    setNotice('')
    try {
      await matrixFetch(`/api/v1/matrix/pppoe/accounts/${encodeURIComponent(account.id)}/${action === 'suspend' ? 'suspend' : 'reactivate'}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action === 'suspend' ? { reason: 'Suspended by administrator' } : {}) })
      setNotice(action === 'suspend' ? 'PPPoE account suspended.' : 'PPPoE account reactivated.')
      await refresh()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'PPPoE status update failed.') } finally { setBusy(false) }
  }


  return <section className="matrix-data-page matrix-pppoe-page"><header className="matrix-data-page-header"><div><span>MATRIX NETWORK</span><h1>PPPoE <b>users.</b></h1><p>Create subscriber credentials and manage tenant-scoped access states.</p></div><button type="button" onClick={() => void refresh()}>Refresh</button></header>{notice && <div className="rental-note" role="status">{notice}</div>}{can('create') && <form className="rental-seller-form" onSubmit={(event) => void createAccount(event)}><label>Customer<select required value={customerId} onChange={(event) => setCustomerId(event.target.value)}><option value="">Select customer</option>{customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name || customer.phone}</option>)}</select></label><label>Router<select required value={routerId} onChange={(event) => setRouterId(event.target.value)}><option value="">Select router</option>{routers.map((router) => <option key={router.id} value={router.id}>{router.name}</option>)}</select></label><label>Package<select required value={packageId} onChange={(event) => setPackageId(event.target.value)}><option value="">Select package</option>{packages.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>PPPoE Username<input required minLength={3} value={username} onChange={(event) => setUsername(event.target.value)} /></label><label>Secret Password<input required type="password" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" /></label><label>IP Assignment<select value={ipAssignment} onChange={(event) => setIpAssignment(event.target.value as 'pool'|'static')}><option value="pool">Address pool</option><option value="static">Static IP</option></select></label>{ipAssignment === 'static' && <label>Static IP<input value={staticIp} onChange={(event) => setStaticIp(event.target.value)} /></label>}<button type="submit" disabled={busy || !customerId || !routerId || !packageId}>{busy ? 'Creating...' : 'Create PPPoE account'}</button></form>}<div className="matrix-data-table"><table><thead><tr><th>Username</th><th>Status</th><th>IP assignment</th><th>Expiry</th><th>Actions</th></tr></thead><tbody>{accounts.map((account) => <tr key={account.id}><td><b>{account.username}</b></td><td>{account.status}</td><td>{account.ipAssignment === 'static' ? account.staticIp : 'Address pool'}</td><td>{account.expiresAt ? new Date(account.expiresAt).toLocaleString() : 'No expiry'}</td><td>{can('edit') && <>{account.status === 'active' ? <button type="button" disabled={busy} onClick={() => void setStatus(account, 'suspend')}>Suspend</button> : <button type="button" disabled={busy} onClick={() => void setStatus(account, 'reactivate')}>Reactivate</button>}</>}</td></tr>)}</tbody></table>{!accounts.length && <EmptyState title="No PPPoE users" text="Create the first PPPoE subscriber account." />}</div></section>
}

function MatrixRadiusSessionsModule() {
  const [sessions, setSessions] = useState<Array<Record<string, unknown>>>([])
  const [notice, setNotice] = useState('')

  useEffect(() => {
    void matrixFetch<Array<Record<string, unknown>>>('/api/v1/matrix/radius/sessions')
      .then(setSessions)
      .catch((error) => setNotice(error instanceof Error ? error.message : 'RADIUS sessions unavailable.'))
  }, [])

  return <section className="matrix-data-page matrix-radius-page">
    <header className="matrix-data-page-header"><div><span>MATRIX NETWORK</span><h1>RADIUS <b>sessions.</b></h1><p>Live authentication sessions and accounting activity.</p></div><button type="button" onClick={() => void matrixFetch<Array<Record<string, unknown>>>('/api/v1/matrix/radius/sessions').then(setSessions).catch((error) => setNotice(error instanceof Error ? error.message : 'RADIUS sessions unavailable.'))}>Refresh</button></header>
    {notice && <div className="matrix-data-notice" role="status">{notice}</div>}
    <div className="matrix-data-table"><table><thead><tr><th>Username</th><th>IP address</th><th>Router</th><th>Status</th><th>Started</th></tr></thead><tbody>{sessions.map((session, index) => <tr key={String(session.id ?? index)}><td>{String(session.username ?? '—')}</td><td>{String(session.ipAddress ?? '—')}</td><td>{String(session.routerName ?? session.nasName ?? '—')}</td><td>{String(session.status ?? '—')}</td><td>{session.startedAt ? new Date(String(session.startedAt)).toLocaleString() : '—'}</td></tr>)}</tbody></table>{!sessions.length && <div className="matrix-data-empty">No RADIUS sessions are currently active.</div>}</div>
  </section>
}

type MatrixLead = { id: string; name: string; phone: string; email: string|null; location: string|null; source: string; stage: 'new'|'contacted'|'qualified'|'survey'|'converted'|'lost'; estimatedValueKes: number; notes: string|null; createdAt: string; updatedAt: string }

export function MatrixLeadsModule({ permissions }: { permissions: string[] }) {
  const [leads, setLeads] = useState<MatrixLead[]>([])
  const [search, setSearch] = useState('')
  const [view, setView] = useState<'kanban'|'list'>('kanban')
  const [addOpen, setAddOpen] = useState(false)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [location, setLocation] = useState('')
  const [value, setValue] = useState('0')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const can = (permission: string) => permissions.includes(permission) || permissions.includes('manage')
  const stages: Array<{ id: MatrixLead['stage']; label: string }> = [{ id:'new',label:'New' },{id:'contacted',label:'Contacted'},{id:'qualified',label:'Qualified'},{id:'survey',label:'Site survey'},{id:'converted',label:'Converted'}]

  async function refresh() {
    setLeads(await matrixFetch<MatrixLead[]>('/api/v1/matrix/leads'))
  }
  useEffect(() => { void refresh().catch((error) => setNotice(error instanceof Error ? error.message : 'Leads unavailable.')) }, [])

  async function createLead(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true); setNotice('')
    try {
      await matrixFetch('/api/v1/matrix/leads', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ name, phone, email, location, estimatedValueKes:Number(value)||0, source:'manual' }) })
      setName(''); setPhone(''); setEmail(''); setLocation(''); setValue('0'); setAddOpen(false); setNotice('Lead created.')
      await refresh()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Lead could not be created.') } finally { setBusy(false) }
  }

  async function moveLead(lead: MatrixLead, stage: MatrixLead['stage']) {
    setBusy(true); setNotice('')
    try { await matrixFetch(`/api/v1/matrix/leads/${encodeURIComponent(lead.id)}`, { method:'PATCH', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ stage }) }); await refresh() }
    catch (error) { setNotice(error instanceof Error ? error.message : 'Lead update failed.') } finally { setBusy(false) }
  }

  async function deleteLead(lead: MatrixLead) {
    if (!window.confirm(`Delete lead ${lead.name}?`)) return
    setBusy(true)
    try { await matrixFetch(`/api/v1/matrix/leads/${encodeURIComponent(lead.id)}`, { method:'DELETE' }); await refresh() } catch (error) { setNotice(error instanceof Error ? error.message : 'Lead could not be deleted.') } finally { setBusy(false) }
  }

  const filtered = leads.filter((lead) => `${lead.name} ${lead.phone} ${lead.location ?? ''}`.toLowerCase().includes(search.toLowerCase()))
  const pipelineValue = filtered.reduce((sum, lead) => sum + lead.estimatedValueKes, 0)
  const converted = filtered.filter((lead) => lead.stage === 'converted').length

  return <section className="matrix-isp-page"><header className="matrix-isp-page-header"><div><span>CUSTOMER ACQUISITION</span><h1>Sales <b>pipeline.</b></h1></div><div className="matrix-isp-actions">{can('create') && <button type="button" onClick={() => setAddOpen(true)}>+ Add lead</button>}</div></header>{notice && <div className="rental-note" role="status">{notice}</div>}<div className="matrix-isp-kpis"><article><span>Pipeline value</span><b>KSh {pipelineValue.toLocaleString('en-KE')}</b><small>{filtered.length} all-time leads</small></article><article><span>In funnel</span><b>{filtered.length}</b><small>0 all-time</small></article><article><span>Conversion</span><b>{filtered.length ? `${Math.round(converted/filtered.length*100)}%` : '0%'}</b><small>of all leads</small></article><article><span>Hot leads</span><b>{filtered.filter((lead) => lead.stage === 'survey').length}</b><small>site survey stage</small></article></div><div className="matrix-isp-toolbar"><div className="matrix-isp-view-toggle"><button className={view==='kanban'?'active':''} type="button" onClick={() => setView('kanban')}>Kanban</button><button className={view==='list'?'active':''} type="button" onClick={() => setView('list')}>List</button></div><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Filter by name, phone or city" /></div>{view==='kanban' ? <div className="matrix-lead-kanban">{stages.map((stage) => <section key={stage.id} className="matrix-lead-column"><header><span className="matrix-stage-dot" /><b>{stage.label}</b><small>{filtered.filter((lead)=>lead.stage===stage.id).length}</small></header><div>{filtered.filter((lead)=>lead.stage===stage.id).map((lead)=><article className="matrix-lead-card" key={lead.id}><button className="matrix-lead-delete" type="button" aria-label={`Delete ${lead.name}`} onClick={() => void deleteLead(lead)}>×</button><strong>{lead.name}</strong><span>{lead.phone}</span><small>{lead.location || 'Location not set'} · KSh {lead.estimatedValueKes.toLocaleString('en-KE')}</small><select aria-label={`Move ${lead.name}`} value={lead.stage} disabled={busy} onChange={(event)=>void moveLead(lead,event.target.value as MatrixLead['stage'])}>{[...stages,{id:'lost',label:'Lost'}].map((item)=><option key={item.id} value={item.id}>{item.label}</option>)}</select></article>)}</div></section>)}</div> : <div className="matrix-isp-table"><table><thead><tr><th>Lead</th><th>Phone</th><th>Location</th><th>Stage</th><th>Value</th><th>Action</th></tr></thead><tbody>{filtered.map((lead)=><tr key={lead.id}><td><b>{lead.name}</b></td><td>{lead.phone}</td><td>{lead.location || '-'}</td><td>{lead.stage}</td><td>KSh {lead.estimatedValueKes.toLocaleString('en-KE')}</td><td><button type="button" onClick={()=>void deleteLead(lead)}>Delete</button></td></tr>)}</tbody></table></div>}{filtered.length===0 && <div className="matrix-isp-empty">No leads yet.</div>}{addOpen && <div className="matrix-modal-backdrop" role="presentation" onMouseDown={(event)=>{if(event.currentTarget===event.target)setAddOpen(false)}}><section className="matrix-isp-modal" role="dialog" aria-modal="true"><header><div><span>NEW LEAD</span><h2>Add lead</h2></div><button type="button" onClick={()=>setAddOpen(false)}>×</button></header><form onSubmit={(event)=>void createLead(event)}><label>Name<input required value={name} onChange={(event)=>setName(event.target.value)} /></label><label>Phone<input required value={phone} onChange={(event)=>setPhone(event.target.value)} /></label><label>Email<input type="email" value={email} onChange={(event)=>setEmail(event.target.value)} /></label><label>Location<input value={location} onChange={(event)=>setLocation(event.target.value)} /></label><label>Estimated value<input type="number" min="0" value={value} onChange={(event)=>setValue(event.target.value)} /></label><footer><button type="button" onClick={()=>setAddOpen(false)}>Cancel</button><button type="submit" disabled={busy}>Create lead</button></footer></form></section></div>}</section>
}

function MatrixExpensesModule({ permissions }: { permissions: string[] }) {
  const [expenses, setExpenses] = useState<Array<{ id:string; category:string; description:string; amountKes:number; incurredAt:string; receiptReference:string|null }>>([])
  const [category, setCategory] = useState('Operations')
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')
  const [notice, setNotice] = useState('')
  const can = (permission:string) => permissions.includes(permission)||permissions.includes('manage')
  async function refresh(){setExpenses(await matrixFetch('/api/v1/matrix/expenses'))}
  useEffect(()=>{void refresh().catch((error)=>setNotice(error instanceof Error?error.message:'Expenses unavailable.'))},[])
  async function create(event:React.FormEvent<HTMLFormElement>){event.preventDefault();try{await matrixFetch('/api/v1/matrix/expenses',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({category,description,amountKes:Number(amount),receiptReference:null})});setDescription('');setAmount('');setNotice('Expense recorded.');await refresh()}catch(error){setNotice(error instanceof Error?error.message:'Expense could not be recorded.')}}
  const total=expenses.reduce((sum,item)=>sum+item.amountKes,0)
  return <section className="matrix-isp-page"><header className="matrix-isp-page-header"><div><span>FINANCIAL CONTROL</span><h1>Expenses.</h1></div></header>{notice&&<div className="rental-note" role="status">{notice}</div>}<div className="matrix-isp-kpis"><article><span>Total expenses</span><b>KSh {total.toLocaleString('en-KE')}</b><small>{expenses.length} recorded entries</small></article></div>{can('create')&&<form className="matrix-isp-modal matrix-isp-inline-form" onSubmit={(event)=>void create(event)}><label>Category<select value={category} onChange={(event)=>setCategory(event.target.value)}><option>Operations</option><option>Transport</option><option>Equipment</option><option>Power</option><option>Internet</option><option>Other</option></select></label><label>Description<input required value={description} onChange={(event)=>setDescription(event.target.value)} /></label><label>Amount (KES)<input required type="number" min="1" value={amount} onChange={(event)=>setAmount(event.target.value)} /></label><footer><button type="submit">Record expense</button></footer></form>}<div className="matrix-isp-table"><table><thead><tr><th>Date</th><th>Category</th><th>Description</th><th>Amount</th><th>Status</th></tr></thead><tbody>{expenses.map((expense)=><tr key={expense.id}><td>{new Date(expense.incurredAt).toLocaleDateString()}</td><td>{expense.category}</td><td>{expense.description}</td><td>KSh {expense.amountKes.toLocaleString('en-KE')}</td><td>{expense.receiptReference?'Receipted':'Recorded'}</td></tr>)}</tbody></table>{!expenses.length&&<div className="matrix-isp-empty">No expenses recorded yet.</div>}</div></section>
}

function MatrixSmsModule({ permissions }: { permissions:string[] }) {
  const [messages,setMessages]=useState<Array<{id:string;recipient:string;message:string;status:string;attempts:number;sentAt:string|null;createdAt:string}>>([])
  const [recipient,setRecipient]=useState('')
  const [body,setBody]=useState('')
  const [notice,setNotice]=useState('')
  const can=(permission:string)=>permissions.includes(permission)||permissions.includes('manage')
  async function refresh(){setMessages(await matrixFetch('/api/v1/matrix/messages'))}
  useEffect(()=>{void refresh().catch((error)=>setNotice(error instanceof Error?error.message:'SMS history unavailable.'))},[])
  async function send(event:React.FormEvent<HTMLFormElement>){event.preventDefault();try{await matrixFetch('/api/v1/matrix/messages',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({channel:'sms',recipient,message:body})});setRecipient('');setBody('');setNotice('SMS added to the delivery queue. Provider result remains pending.');await refresh()}catch(error){setNotice(error instanceof Error?error.message:'SMS could not be queued.')}}
  return <section className="matrix-isp-page"><header className="matrix-isp-page-header"><div><span>OUTREACH</span><h1>SMS <b>outbox.</b></h1></div></header>{notice&&<div className="rental-note" role="status">{notice}</div>}<div className="matrix-isp-kpis"><article><span>Today</span><b>{messages.filter((item)=>new Date(item.createdAt).toDateString()===new Date().toDateString()).length}</b><small>queued or sent</small></article><article><span>Delivered</span><b>{messages.filter((item)=>item.status==='sent').length}</b><small>provider-confirmed</small></article><article><span>Failed</span><b>{messages.filter((item)=>item.status==='failed').length}</b><small>provider or validation</small></article><article><span>Spend</span><b>KSh 0</b><small>provider cost unavailable</small></article></div>{can('create')&&<form className="matrix-isp-modal matrix-isp-inline-form" onSubmit={(event)=>void send(event)}><label>Recipient<input required value={recipient} onChange={(event)=>setRecipient(event.target.value)} placeholder="2547..." /></label><label>Message<textarea required maxLength={5000} value={body} onChange={(event)=>setBody(event.target.value)} /></label><footer><button type="submit">Queue SMS</button></footer></form>}<div className="matrix-isp-table"><table><thead><tr><th>Recipient</th><th>Message</th><th>Status</th><th>Attempts</th><th>Sent</th></tr></thead><tbody>{messages.map((item)=><tr key={item.id}><td>{item.recipient}</td><td>{item.message}</td><td>{item.status}</td><td>{item.attempts}</td><td>{item.sentAt?new Date(item.sentAt).toLocaleString():'-'}</td></tr>)}</tbody></table>{!messages.length&&<div className="matrix-isp-empty">No SMS messages queued yet.</div>}</div></section>
}

export function MatrixTicketScheduleModule(){
  const [tickets,setTickets]=useState<MatrixSupportTicket[]>([])
  useEffect(()=>{void matrixFetch<MatrixSupportTicket[]>('/api/v1/matrix/support/tickets?limit=100').then(setTickets).catch(()=>setTickets([]))},[])
  return <section className="matrix-isp-page"><header className="matrix-isp-page-header"><div><span>TICKET OPERATIONS</span><h1>Schedule.</h1></div></header><div className="matrix-ticket-week"><div><b>Mon</b><span>No visits</span></div><div><b>Tue</b><span>No visits</span></div><div><b>Wed</b><span>No visits</span></div><div><b>Thu</b><span>No visits</span></div><div><b>Fri</b><span>No visits</span></div><div className="today"><b>Sat</b><span>Today</span></div><div><b>Sun</b><span>No visits</span></div></div><div className="matrix-isp-table"><table><thead><tr><th>Ticket</th><th>Category</th><th>Status</th><th>Updated</th></tr></thead><tbody>{tickets.map((ticket)=><tr key={ticket.id}><td>{ticket.subject}</td><td>{ticket.category}</td><td>{ticket.status}</td><td>{new Date(ticket.updatedAt).toLocaleString()}</td></tr>)}</tbody></table>{!tickets.length&&<div className="matrix-isp-empty">No visits scheduled. Add a visit time to a ticket to create a schedule.</div>}</div></section>
}

export function MatrixTicketAnalyticsModule(){
  const [tickets,setTickets]=useState<MatrixSupportTicket[]>([])
  useEffect(()=>{void matrixFetch<MatrixSupportTicket[]>('/api/v1/matrix/support/tickets?limit=500').then(setTickets).catch(()=>setTickets([]))},[])
  const count=(status:string)=>tickets.filter((ticket)=>ticket.status===status).length
  return <section className="matrix-isp-page"><header className="matrix-isp-page-header"><div><span>SUPPORT ANALYTICS</span><h1>Support <b>desk.</b></h1></div></header><div className="matrix-isp-kpis"><article><span>Open</span><b>{count('open')}</b><small>awaiting first response</small></article><article><span>In progress</span><b>{count('in_progress')}</b><small>assigned and underway</small></article><article><span>Resolved</span><b>{count('resolved')}</b><small>fixed and documented</small></article><article><span>Closed</span><b>{count('closed')}</b><small>archived tickets</small></article></div><div className="matrix-isp-table"><table><thead><tr><th>Status</th><th>Ticket count</th></tr></thead><tbody>{['open','in_progress','resolved','closed'].map((status)=><tr key={status}><td>{status.replace('_',' ')}</td><td>{count(status)}</td></tr>)}</tbody></table></div></section>
}

function MatrixNetworkMapModule(){
  const [routers,setRouters]=useState<Array<{id:string;name:string;status:string;gatewayIp:string|null}>>([])
  useEffect(()=>{void matrixFetch<Array<{id:string;name:string;status:string;gatewayIp:string|null}>>('/api/v1/matrix/routers').then(setRouters).catch(()=>setRouters([]))},[])
  return <section className="matrix-isp-page"><header className="matrix-isp-page-header"><div><span>NETWORK INFRASTRUCTURE</span><h1>Network <b>map.</b></h1></div></header><div className="matrix-network-map"><div className="matrix-network-core"><Router size={22}/><strong>MATRIX core</strong><span>RADIUS &amp; remote access</span></div>{routers.map((router)=><div className="matrix-network-node" key={router.id}><Router size={18}/><strong>{router.name}</strong><span>{router.status}</span><small>{router.gatewayIp||'Gateway pending'}</small></div>)}</div>{!routers.length&&<div className="matrix-isp-empty">Link a router to display it on the network map.</div>}</section>
}

function MatrixEquipmentModule(){
  const [routers,setRouters]=useState<Array<{id:string;name:string;model:string|null;routerosVersion:string|null;status:string}>>([])
  useEffect(()=>{void matrixFetch<Array<{id:string;name:string;model:string|null;routerosVersion:string|null;status:string}>>('/api/v1/matrix/routers').then(setRouters).catch(()=>setRouters([]))},[])
  return <section className="matrix-isp-page"><header className="matrix-isp-page-header"><div><span>DEVICE MANAGEMENT</span><h1>Hardware <b>inventory.</b></h1></div><div className="matrix-isp-actions"><button type="button" onClick={()=>window.location.assign('/nas/create')}>+ Add router</button></div></header><div className="matrix-isp-kpis"><article><span>In stock</span><b>0</b><small>ready to deploy</small></article><article><span>Assigned</span><b>{routers.length}</b><small>registered devices</small></article><article><span>Inventory</span><b>KSh 0</b><small>cost basis unavailable</small></article><article><span>Collected</span><b>0</b><small>paid against devices</small></article></div><div className="matrix-isp-table"><table><thead><tr><th>Device</th><th>Model</th><th>RouterOS</th><th>Status</th></tr></thead><tbody>{routers.map((router)=><tr key={router.id}><td>{router.name}</td><td>{router.model||'-'}</td><td>{router.routerosVersion||'-'}</td><td>{router.status}</td></tr>)}</tbody></table>{!routers.length&&<div className="matrix-isp-empty">No equipment registered yet.</div>}</div></section>
}

type MatrixCustomerDeviceRecord = { id: string; customerName: string | null; customerPhone: string; macAddress: string | null; ipAddress: string | null; deviceName: string | null; firstSeenAt: string; lastSeenAt: string; active: boolean }
type MatrixCustomerDevice = MatrixCustomerDeviceRecord & { firstSeenLabel: string; lastSeenLabel: string }

function formatMatrixCustomerDevice(device: MatrixCustomerDeviceRecord): MatrixCustomerDevice {
  return { ...device, firstSeenLabel: new Date(device.firstSeenAt).toLocaleDateString(), lastSeenLabel: new Date(device.lastSeenAt).toLocaleString() }
}

function MatrixCustomerDevicesModule() {
  const [devices, setDevices] = useState<MatrixCustomerDevice[]>([])
  const [searchDraft, setSearchDraft] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')
  const [offset, setOffset] = useState(0)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [refreshNonce, setRefreshNonce] = useState(0)
  const [notice, setNotice] = useState('')
  const pageSize = 50

  useEffect(() => {
    const params = new URLSearchParams({ limit: String(pageSize), offset: '0' })
    if (query) params.set('q', query)
    if (status !== 'all') params.set('status', status)
    setNotice('')
    matrixFetch<{ devices: MatrixCustomerDeviceRecord[]; total: number; offset: number }>(`/api/v1/matrix/devices?${params}`)
      .then((result) => { setDevices(result.devices.map(formatMatrixCustomerDevice)); setTotal(result.total); setOffset(result.offset + result.devices.length) })
      .catch((error) => setNotice(error instanceof Error ? error.message : 'Device records are unavailable.'))
      .finally(() => setLoading(false))
  }, [query, status, refreshNonce])

  async function loadMore() {
    const params = new URLSearchParams({ limit: String(pageSize), offset: String(offset) })
    if (query) params.set('q', query)
    if (status !== 'all') params.set('status', status)
    setLoading(true)
    setNotice('')
    try {
      const result = await matrixFetch<{ devices: MatrixCustomerDeviceRecord[]; total: number; offset: number }>(`/api/v1/matrix/devices?${params}`)
      setDevices((current) => [...current, ...result.devices.map(formatMatrixCustomerDevice)])
      setTotal(result.total)
      setOffset(result.offset + result.devices.length)
    } catch (error) { setNotice(error instanceof Error ? error.message : 'More device records are unavailable.') } finally { setLoading(false) }
  }

  return <section className="matrix-data-page matrix-customer-page">
    <header className="matrix-data-page-header"><div><span>MATRIX NETWORK</span><h1>Subscriber <b>devices.</b></h1><p>Device identity and last-seen information reported by connected routers.</p></div><button type="button" disabled={loading} onClick={() => { setLoading(true); setRefreshNonce((current) => current + 1) }}>Refresh</button></header>
    {notice && <div className="rental-note" role="status">{notice}</div>}
    <form className="matrix-module-status" onSubmit={(event) => { event.preventDefault(); const nextQuery = searchDraft.trim(); setLoading(true); if (nextQuery === query) setRefreshNonce((current) => current + 1); else setQuery(nextQuery) }}><label>Search<input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Name, phone, MAC or IP" /></label><label>Last reported status<select value={status} onChange={(event) => { setLoading(true); setStatus(event.target.value) }}><option value="all">All</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label><button type="submit">Search</button></form>
    <div className="matrix-data-table"><table><thead><tr><th>Subscriber</th><th>Device</th><th>MAC address</th><th>IP address</th><th>Last report</th><th>First seen</th></tr></thead><tbody>{devices.map((device) => <tr key={device.id}><td>{device.customerName || device.customerPhone}<small>{device.customerPhone}</small></td><td>{device.deviceName || 'Unlabelled device'}</td><td>{device.macAddress || '-'}</td><td>{device.ipAddress || '-'}</td><td>{device.active ? 'Active' : 'Inactive'}<small>{device.lastSeenLabel}</small></td><td>{device.firstSeenLabel}</td></tr>)}</tbody></table>{loading && !devices.length ? <div className="matrix-data-empty">Loading reported devices...</div> : !devices.length ? <div className="matrix-data-empty">No device reports are available for this business.</div> : null}</div>
    {devices.length < total && <button type="button" disabled={loading} onClick={() => void loadMore()}>{loading ? 'Loading…' : 'Load more'}</button>}
  </section>
}

function MatrixCustomersModule({ permissions }: { permissions: string[] }) {
  const [customers, setCustomers] = useState<MatrixCustomerRecord[]>([])
  const [searchDraft, setSearchDraft] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('active')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [nameEdits, setNameEdits] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const can = (permission: string) => permissions.includes(permission) || permissions.includes('manage')

  async function refresh() {
    setNotice('')
    try {
      const params = new URLSearchParams({ limit: '100' })
      if (status !== 'all') params.set('status', status)
      if (query) params.set('q', query)
      const rows = await matrixFetch<MatrixCustomerRecord[]>(`/api/v1/matrix/customers?${params}`)
      setCustomers(rows)
      setNameEdits(Object.fromEntries(rows.map((customer) => [customer.id, customer.name ?? ''])))
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Customers are unavailable.') }
  }

  useEffect(() => { void refresh() }, [query, status])

  async function createCustomer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setNotice('')
    try {
      await matrixFetch('/api/v1/matrix/customers', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, phone }) })
      setName('')
      setPhone('')
      setStatus('active')
      setQuery('')
      setNotice('Customer created.')
      await refresh()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Customer could not be created.') } finally { setBusy(false) }
  }

  async function saveName(customer: MatrixCustomerRecord) {
    setBusy(true)
    setNotice('')
    try {
      await matrixFetch(`/api/v1/matrix/customers/${encodeURIComponent(customer.id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: nameEdits[customer.id] ?? null }) })
      setNotice('Customer profile updated.')
      await refresh()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Customer update failed.') } finally { setBusy(false) }
  }

  async function deactivate(customer: MatrixCustomerRecord) {
    if (!window.confirm(`Deactivate ${customer.name || customer.phone}? Existing payment and session records will be preserved.`)) return
    setBusy(true)
    setNotice('')
    try {
      await matrixFetch(`/api/v1/matrix/customers/${encodeURIComponent(customer.id)}`, { method: 'DELETE' })
      setNotice('Customer deactivated; historical records were retained.')
      await refresh()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Customer could not be deactivated.') } finally { setBusy(false) }
  }

  return <section className="matrix-data-page matrix-customer-page">
    <header className="matrix-customer-banner">
      <div className="matrix-customer-banner-brand"><span>MATRIX PLATFORM</span><h1>Business Portal</h1></div>
      <div className="matrix-customer-banner-title"><div><span>MATRIX CUSTOMERS</span><h2>Subscribers <b>directory.</b></h2><p>Manage Internet customer records, status and account actions.</p></div><button type="button" onClick={() => void refresh()}>Refresh</button></div>
    </header>
    {notice && <div className="matrix-customer-notice" role="status">{notice}</div>}
    {can('create') && <form className="matrix-customer-add" onSubmit={(event) => void createCustomer(event)}>
      <label>Customer name<input minLength={2} maxLength={160} value={name} onChange={(event) => setName(event.target.value)} placeholder="Enter customer name" /></label>
      <label>Phone number<input type="tel" required minLength={9} maxLength={24} value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="e.g. 0712 345 678" /></label>
      <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Add customer'}</button>
    </form>}
    <form className="matrix-customer-filter" onSubmit={(event) => { event.preventDefault(); setQuery(searchDraft.trim()) }}>
      <label>Search<input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Name or phone number" /></label>
      <label>Status<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="active">Active</option><option value="suspended">Deactivated</option><option value="all">All</option></select></label>
      <button type="submit">Search</button>
    </form>
    <div className="matrix-data-table"><table><thead><tr><th>Name</th><th>Phone</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead><tbody>
      {customers.map((customer) => <tr key={customer.id}><td>{can('edit') ? <input aria-label={`Name for ${customer.phone}`} value={nameEdits[customer.id] ?? ''} onChange={(event) => setNameEdits((current) => ({ ...current, [customer.id]: event.target.value }))} /> : customer.name || '—'}</td><td>{customer.phone}</td><td>{customer.status}</td><td>{new Date(customer.createdAt).toLocaleDateString()}</td><td>{can('edit') && <button type="button" disabled={busy} onClick={() => void saveName(customer)}>Save</button>}{customer.status === 'active' && can('delete') && <button type="button" disabled={busy} onClick={() => void deactivate(customer)}>Deactivate</button>}</td></tr>)}
    </tbody></table>{!customers.length && <EmptyState title="No customers found" text="Adjust the filters or add a subscriber." />}</div>
  </section>
}

function MatrixSupportModule({ canManage }: { canManage: boolean }) {
  const [tickets, setTickets] = useState<MatrixSupportTicket[]>([])
  const [selected, setSelected] = useState<MatrixSupportTicket | null>(null)
  const [filter, setFilter] = useState('open')
  const [category, setCategory] = useState('network')
  const [subject, setSubject] = useState('')
  const [message, setMessage] = useState('')
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  async function refreshTickets() {
    setNotice('')
    try {
      const suffix = filter === 'all' ? '' : `?status=${encodeURIComponent(filter)}`
      setTickets(await matrixFetch<MatrixSupportTicket[]>(`/api/v1/matrix/support/tickets${suffix}`))
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Support tickets are unavailable.') }
  }

  async function loadTicket(id: string) {
    try { setSelected(await matrixFetch<MatrixSupportTicket>(`/api/v1/matrix/support/tickets/${encodeURIComponent(id)}`)) }
    catch (error) { setNotice(error instanceof Error ? error.message : 'Ticket details are unavailable.') }
  }

  useEffect(() => { void refreshTickets() }, [filter])

  async function createTicket(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setNotice('')
    try {
      const ticket = await matrixFetch<MatrixSupportTicket>('/api/v1/matrix/support/tickets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ category, subject, message }) })
      setSubject('')
      setMessage('')
      setFilter('all')
      setSelected(ticket)
      setNotice('Support ticket submitted.')
      await refreshTickets()
      await loadTicket(ticket.id)
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Ticket could not be submitted.') } finally { setBusy(false) }
  }

  async function addReply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selected) return
    setBusy(true)
    setNotice('')
    try {
      await matrixFetch(`/api/v1/matrix/support/tickets/${encodeURIComponent(selected.id)}/comments`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body: reply }) })
      setReply('')
      await loadTicket(selected.id)
      await refreshTickets()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Reply could not be saved.') } finally { setBusy(false) }
  }

  async function updateTicket(values: { status?: string; priority?: string }) {
    if (!selected) return
    setBusy(true)
    setNotice('')
    try {
      const updated = await matrixFetch<MatrixSupportTicket>(`/api/v1/matrix/support/tickets/${encodeURIComponent(selected.id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(values) })
      setSelected((current) => current ? { ...current, ...updated } : updated)
      await refreshTickets()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Ticket could not be updated.') } finally { setBusy(false) }
  }

  return <section className="rental-shop-profile-panel">
    <header><span>MATRIX WORKSPACE</span><h2>Support</h2><p>Submit and track business support requests.</p></header>
    {notice && <div className="rental-note" role="status">{notice}</div>}
    <form className="rental-seller-form" onSubmit={(event) => void createTicket(event)}>
      <label>Category<select value={category} onChange={(event) => setCategory(event.target.value)}><option value="network">Network</option><option value="billing">Billing</option><option value="account">Account</option><option value="feedback">Feedback</option><option value="other">Other</option></select></label>
      <label>Subject<input required minLength={3} maxLength={180} value={subject} onChange={(event) => setSubject(event.target.value)} /></label>
      <label>Message<textarea required minLength={10} maxLength={5000} value={message} onChange={(event) => setMessage(event.target.value)} /></label>
      <button type="submit" disabled={busy}>{busy ? 'Submitting…' : 'Submit ticket'}</button>
    </form>
    <div className="matrix-module-status"><label>Ticket status<select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option><option value="closed">Closed</option><option value="all">All</option></select></label></div>
    <div className="rental-table-wrap"><table><thead><tr><th>Subject</th><th>Category</th><th>Status</th><th>Updated</th></tr></thead><tbody>
      {tickets.map((ticket) => <tr key={ticket.id}><td><button type="button" onClick={() => void loadTicket(ticket.id)}>{ticket.subject}</button></td><td>{ticket.category}</td><td>{ticket.status}</td><td>{new Date(ticket.updatedAt).toLocaleString()}</td></tr>)}
    </tbody></table>{!tickets.length && <EmptyState title="No support tickets" text="New and existing requests will appear here." />}</div>
    {selected && <section className="matrix-module-status"><h3>{selected.subject}</h3><p>{selected.category} · {selected.status} · {selected.priority}</p>
      {canManage && <div className="matrix-router-connect__fields"><label>Status<select value={selected.status} disabled={busy} onChange={(event) => void updateTicket({ status: event.target.value })}><option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select></label><label>Priority<select value={selected.priority} disabled={busy} onChange={(event) => void updateTicket({ priority: event.target.value })}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label></div>}
      <div>{selected.comments?.map((comment) => <article key={comment.id}><small>{new Date(comment.createdAt).toLocaleString()}</small><p>{comment.body}</p></article>)}</div>
      {selected.status !== 'closed' && <form className="rental-seller-form" onSubmit={(event) => void addReply(event)}><label>Reply<textarea required maxLength={5000} value={reply} onChange={(event) => setReply(event.target.value)} /></label><button type="submit" disabled={busy || !reply.trim()}>Send reply</button></form>}
    </section>}
  </section>
}

function MatrixProfileModule({ permissions = [] }: { permissions?: string[] }) {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const profilePages = ['information', 'password', 'sessions', 'pppoe', 'hotspot', 'payments', 'fees', 'communications', 'sms', 'email', 'whatsapp', 'templates']
  const activeTab = profilePages.includes(searchParams.get('profile') ?? '')
    ? (searchParams.get('profile') as string)
    : 'information'
  const [profile, setProfile] = useState<MatrixProfile | null>(null)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [sessions, setSessions] = useState<MatrixAccountSession[]>([])
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    matrixFetch<MatrixProfile>('/api/v1/matrix/auth/profile').then((value) => {
      setProfile(value)
      setName(value.name)
      setPhone(value.phone)
    }).catch((error) => setNotice(error instanceof Error ? error.message : 'Profile unavailable.'))
    matrixFetch<MatrixAccountSession[]>('/api/v1/matrix/auth/sessions').then(setSessions).catch((error) => setNotice(error instanceof Error ? error.message : 'Sessions unavailable.'))
  }, [])

  async function revokeOtherSessions() {
    setBusy(true)
    setNotice('')
    try {
      await matrixFetch('/api/v1/matrix/auth/sessions/revoke-others', { method: 'POST' })
      setSessions((current) => current.filter((session) => session.current))
      setNotice('Other sessions have been signed out.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Session revocation failed.') } finally { setBusy(false) }
  }

  async function revokeSession(id: string) {
    setBusy(true)
    setNotice('')
    try {
      await matrixFetch(`/api/v1/matrix/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' })
      setSessions((current) => current.filter((session) => session.id !== id))
      setNotice('Session signed out.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Session revocation failed.') } finally { setBusy(false) }
  }

  async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setNotice('')
    try {
      const updated = await matrixFetch<MatrixProfile>('/api/v1/matrix/auth/profile', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, phone }) })
      setProfile(updated)
      setName(updated.name)
      setPhone(updated.phone)
      setNotice('Profile updated.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Profile update failed.') } finally { setBusy(false) }
  }

  async function changePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (newPassword !== confirmPassword) { setNotice('New passwords do not match.'); return }
    setBusy(true)
    setNotice('')
    try {
      await matrixFetch('/api/v1/matrix/auth/profile/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ currentPassword, newPassword }) })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setSessions(await matrixFetch<MatrixAccountSession[]>('/api/v1/matrix/auth/sessions'))
      setNotice('Password changed. Other sessions have been signed out.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Password change failed.') } finally { setBusy(false) }
  }

  const initials = (name || profile?.name || 'MATRIX').split(/\s+/).map((part) => part[0]).join('').slice(0, 2).toUpperCase()
  return <section className="matrix-profile-page">
    <header className="matrix-profile-banner">
      <div className="matrix-profile-banner-main"><span>MATRIX PLATFORM</span><h1>Business Portal</h1></div>
      <div className="matrix-profile-banner-account"><span>ACCOUNT</span><h2>Profile <b>settings.</b></h2><p>Manage identity, security, sessions and account preferences.</p></div>
    </header>
    {notice && <div className="matrix-profile-notice" role="status">{notice}</div>}

    <div className="matrix-profile-grid">
      <aside className="matrix-profile-summary">
        <div className="matrix-profile-summary-fixed">
          <div className="matrix-profile-avatar">{initials}</div>
          <div className="matrix-profile-summary-name"><strong>{name || profile?.name || 'MATRIX account'}</strong><span>{profile?.email || 'Email unavailable'}</span></div>
          <div className="matrix-profile-summary-meta"><span>Account owner</span><strong>{profile?.phone || 'Phone not set'}</strong></div>
        </div>
        <nav className="matrix-profile-subnav" aria-label="Profile sections">
          <button type="button" className={activeTab === 'information' ? 'active' : ''} onClick={() => navigate('/matrix-portal?section=profile&profile=information')}>Profile information</button>
          <button type="button" className={activeTab === 'password' ? 'active' : ''} onClick={() => navigate('/matrix-portal?section=profile&profile=password')}>Password & security</button>
          <button type="button" className={activeTab === 'sessions' ? 'active' : ''} onClick={() => navigate('/matrix-portal?section=profile&profile=sessions')}>Active sessions</button>
          <span className="matrix-profile-subnav-label">NETWORK</span>
          <button type="button" className={activeTab === 'pppoe' ? 'active' : ''} onClick={() => navigate('/matrix-portal?section=profile&profile=pppoe')}>PPPoE</button>
          <button type="button" className={activeTab === 'hotspot' ? 'active' : ''} onClick={() => navigate('/matrix-portal?section=profile&profile=hotspot')}>Hotspot</button>
          <span className="matrix-profile-subnav-label">BILLING &amp; MESSAGING</span>
          <button type="button" className={activeTab === 'payments' ? 'active' : ''} onClick={() => navigate('/matrix-portal?section=profile&profile=payments')}>Payments</button>
          <button type="button" className={activeTab === 'fees' ? 'active' : ''} onClick={() => navigate('/matrix-portal?section=profile&profile=fees')}>Fees</button>
          <button type="button" className={activeTab === 'communications' ? 'active' : ''} onClick={() => navigate('/matrix-portal?section=profile&profile=communications')}>Communications</button>
          <button type="button" className={activeTab === 'sms' ? 'active' : ''} onClick={() => navigate('/matrix-portal?section=profile&profile=sms')}>SMS</button>
          <button type="button" className={activeTab === 'email' ? 'active' : ''} onClick={() => navigate('/matrix-portal?section=profile&profile=email')}>Email</button>
          <button type="button" className={activeTab === 'whatsapp' ? 'active' : ''} onClick={() => navigate('/matrix-portal?section=profile&profile=whatsapp')}>WhatsApp</button>
          <button type="button" className={activeTab === 'templates' ? 'active' : ''} onClick={() => navigate('/matrix-portal?section=profile&profile=templates')}>Message templates</button>
        </nav>
      </aside>

      <div className="matrix-profile-content">
        {activeTab === 'information' && <section className="matrix-profile-card" id="profile-information">
          <header><div><span>IDENTITY</span><h2>Profile information</h2></div><small>Update the details used across account communications.</small></header>
          <form onSubmit={(event) => void saveProfile(event)}>
            <div className="matrix-profile-fields">
              <label>First name<input autoComplete="given-name" required minLength={2} maxLength={80} value={name.split(/\s+/)[0] || ''} onChange={(event) => { const rest = name.split(/\s+/).slice(1).join(' ').trim(); setName([event.target.value, rest].filter(Boolean).join(' ')) }} /></label>
              <label>Last name<input autoComplete="family-name" required minLength={1} maxLength={80} value={name.split(/\s+/).slice(1).join(' ')} onChange={(event) => { const first = name.split(/\s+/)[0] || ''; setName([first, event.target.value].filter(Boolean).join(' ')) }} /></label>
              <label>Phone number<input type="tel" autoComplete="tel" required minLength={9} maxLength={24} value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+254712345678" /></label>
              <label>Email address<input type="email" autoComplete="email" value={profile?.email ?? ''} readOnly /></label>
            </div>
            <footer><button type="submit" disabled={busy || !profile}>{busy ? 'Saving…' : 'Save changes'}</button></footer>
          </form>
        </section>}

        {activeTab === 'password' && <section className="matrix-profile-card" id="password-security">
          <header><div><span>SECURITY</span><h2>Password & security</h2></div><small>Use a strong, unique password to protect your account.</small></header>
          <form onSubmit={(event) => void changePassword(event)}>
            <div className="matrix-profile-fields">
              <label>Current password<input type="password" autoComplete="current-password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label>
              <label>New password<input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>
              <label>Confirm password<input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
              <div className="matrix-profile-security-status"><span>Two-factor authentication</span><strong>Not configured</strong><small>Enable 2FA from account security settings.</small></div>
            </div>
            <footer><button type="submit" disabled={busy}>Change password</button></footer>
          </form>
        </section>}

        {activeTab === 'sessions' && <section className="matrix-profile-card" id="active-sessions">
          <header><div><h2>Active sessions</h2></div><small>Review devices currently authorized to access this account.</small></header>
          <div className="matrix-profile-session-list">
            {sessions.map((session) => <article key={session.id}><div><strong>{session.current ? 'This device' : 'Other session'}</strong><span>Signed in {new Date(session.createdAt).toLocaleString()}</span><small>Expires {new Date(session.expiresAt).toLocaleString()}</small></div>{!session.current && <button type="button" disabled={busy} onClick={() => void revokeSession(session.id)}>Revoke</button>}</article>)}
          </div>
          <footer><button type="button" disabled={busy || sessions.every((session) => session.current)} onClick={() => void revokeOtherSessions()}>Sign out other sessions</button></footer>
        </section>}
        {activeTab === 'pppoe' && <MatrixPppoeSettingsModule />}
        {activeTab === 'hotspot' && <MatrixHotspotSettingsPage />}
        {activeTab === 'payments' && <MatrixBusinessPaymentSettingsModule />}
        {activeTab === 'fees' && <MatrixExpensesModule permissions={permissions} />}
        {['communications', 'sms', 'email', 'whatsapp', 'templates'].includes(activeTab) && <MatrixSmsModule permissions={permissions} />}
      </div>
    </div>
  </section>
}

function MatrixAuditLogModule() {
  const [entries, setEntries] = useState<MatrixAuditEntry[]>([])
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState('')

  async function loadOlder(cursor?: string) {
    setLoading(true)
    setNotice('')
    try {
      const suffix = cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''
      const result = await matrixFetch<{ entries: MatrixAuditEntry[]; nextCursor: string | null }>(`/api/v1/matrix/audit-logs?limit=50${suffix}`)
      setEntries((current) => cursor ? [...current, ...result.entries] : result.entries)
      setNextCursor(result.nextCursor)
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Audit history is unavailable.') } finally { setLoading(false) }
  }

  useEffect(() => { void loadOlder() }, [])

  return <section className="rental-shop-profile-panel">
    <header><span>MATRIX WORKSPACE</span><h2>Audit Log</h2><p>Business-scoped administrative activity.</p></header>
    {notice && <div className="rental-note" role="alert">{notice}</div>}
    {entries.length ? <div className="rental-table-wrap"><table><thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Resource</th><th>Details</th></tr></thead><tbody>
      {entries.map((entry) => <tr key={entry.id}><td>{new Date(entry.createdAt).toLocaleString()}</td><td>{entry.actorAccountId ?? 'System'}</td><td>{entry.action}</td><td>{entry.resourceType}{entry.resourceId ? ` · ${entry.resourceId}` : ''}</td><td>{JSON.stringify(entry.metadata)}</td></tr>)}
    </tbody></table></div> : !loading && !notice ? <EmptyState title="No audit events" text="Recorded business actions will appear here." /> : null}
    {nextCursor && <button type="button" disabled={loading} onClick={() => void loadOlder(nextCursor)}>{loading ? 'Loading…' : 'Load older'}</button>}
  </section>
}

function MatrixSystemStatusModule() {
  const [status, setStatus] = useState<MatrixSystemStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState('')

  async function refresh() {
    setLoading(true)
    setNotice('')
    try { setStatus(await matrixFetch<MatrixSystemStatus>('/api/v1/matrix/system/status')) }
    catch (error) { setStatus(null); setNotice(error instanceof Error ? error.message : 'System status is unavailable.') }
    finally { setLoading(false) }
  }

  useEffect(() => { void refresh() }, [])

  return <section className="rental-shop-profile-panel">
    <header><span>MATRIX WORKSPACE</span><h2>System Status</h2><p>{status ? `Last checked ${new Date(status.checkedAt).toLocaleString()}` : 'Live service and network observations.'}</p></header>
    {notice && <div className="rental-note" role="alert">{notice}</div>}
    <div className="rental-owner-stat-grid matrix-owner-stats">
      <article><span>Overall</span><strong>{status?.overallStatus ?? 'Unavailable'}</strong><small>Current observed state</small></article>
      <article><span>Routers online</span><strong>{status ? `${status.network.onlineRouters} / ${status.network.registeredRouters}` : 'Unavailable'}</strong><small>Recent authenticated heartbeats</small></article>
      <article><span>Routers offline</span><strong>{status?.network.offlineRouters ?? 'Unavailable'}</strong><small>Not recently observed online</small></article>
    </div>
    {status && <>
      <div className="rental-table-wrap"><table><thead><tr><th>Service</th><th>Observed status</th></tr></thead><tbody>
        {Object.entries(status.services).map(([service, state]) => <tr key={service}><td>{service}</td><td>{state}</td></tr>)}
      </tbody></table></div>
      <div className="rental-table-wrap"><table><thead><tr><th>Router</th><th>Reported status</th><th>Last heartbeat</th></tr></thead><tbody>
        {status.network.routers.map((router) => <tr key={router.id}><td>{router.name}</td><td>{router.status}</td><td>{router.lastSeenAt ? new Date(router.lastSeenAt).toLocaleString() : 'Never reported'}</td></tr>)}
      </tbody></table>{!status.network.routers.length && <EmptyState title="No routers registered" text="Router health appears here after a router is paired and reports in." />}</div>
    </>}
    <button type="button" disabled={loading} onClick={() => void refresh()}>{loading ? 'Checking…' : 'Refresh status'}</button>
  </section>
}

function MatrixTenantModule({ active, canManage = false, permissions = [] }: { active: string; canManage?: boolean; permissions?: string[] }) {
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
      if (active === 'reports') setItems([{ label: 'Customers', value: value.customers }, { label: 'Sessions', value: value.sessions }, { label: 'Internet payments', value: value.payments }, { label: 'Verified payments', value: value.successfulPayments }, { label: 'Pending payments', value: value.pendingPayments }, { label: 'Failed payments', value: value.failedPayments }, { label: 'Active packages', value: value.activePackages }, { label: 'Verified Internet revenue (KES)', value: value.verifiedRevenueKes }])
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
      const value = await matrixFetch<{ paymentRequired: boolean; existing?: boolean; reconciliationRequired?: boolean; status?: string; subscription?: { status: string } }>('/api/v1/matrix/subscriptions/select', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ planId }) })
      setSubscription(value)
      setNotice(value.paymentRequired ? value.reconciliationRequired ? 'The payment request outcome is being reconciled. Do not submit another payment.' : value.existing ? 'A payment is already pending. Complete the M-PESA prompt or wait for verification.' : 'Complete the M-PESA STK prompt to activate this plan.' : 'The free plan is active.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Plan selection failed.') } finally { setBusy(false) }
  }

  if (active === 'nas') return <MatrixRouterManagement subpage="router-overview" />
  if (active === 'router-overview' || active.startsWith('router-')) return <MatrixRouterManagement subpage={active} />
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(active)) return <MatrixRouterWorkspace routerId={active} />
  if (active === 'subscribers' || active === 'customers') return <MatrixCustomersModule permissions={permissions} />
  if (active === 'devices') return <MatrixCustomerDevicesModule />

  if (active === 'network-map') return <MatrixNetworkMapModule />
  if (active === 'tr069') return <MatrixEquipmentModule />
  if (active === 'equipment') return <MatrixEquipmentModule />
  if (active === 'expenses') return <MatrixExpensesModule permissions={permissions} />
  if (active === 'sms') return <MatrixSmsModule permissions={permissions} />
  if (active === 'communications') return <MatrixSmsModule permissions={permissions} />
  if (active === 'sessions') return <MatrixRouterManagement subpage="client-management" />
  if (active === 'pppoe-users') return <MatrixPppoeModule permissions={permissions} />
  if (active === 'radius-sessions') return <MatrixRadiusSessionsModule />
  if (active === 'profile') return <MatrixProfileModule permissions={permissions} />
  if (active === 'invoices') return <MatrixInvoicesModule />
  if (active === 'vouchers') return <MatrixVouchersModule />
  if (active === 'customers') return <MatrixCustomersModule permissions={permissions} />
  if (active === 'audit') return <MatrixAuditLogModule />
  if (active === 'system-status') return <MatrixSystemStatusModule />
  if (active === 'support') return <MatrixSupportModule canManage={canManage} />
  if (active === 'staff') return <MatrixStaffModule canManage={canManage} />
  if (active === 'referrals') return <MatrixReferralsModule canManage={canManage} />
  if (active === 'routers' || active.startsWith('router-') || active === 'network-discovery' || active === 'hotspot-management' || active === 'client-management' || active === 'router-configuration' || active === 'traffic-monitoring' || active === 'security-access' || active === 'logs-events') return <MatrixRouterManagement subpage={active === 'routers' ? 'router-overview' : active} />
  if (active === 'portal' || active === 'hotspot-settings') return <MatrixHotspotSettingsPage />
  if (active === 'settings-branding') return <MatrixHotspotSettingsPage />
  if (active === 'payment-settings') return <MatrixBusinessPaymentSettingsModule />
  if (active === 'settings-pppoe') return <MatrixPppoeSettingsModule />
  if (active === 'settings') return <MatrixBusinessPaymentSettingsModule />
  if (active === 'payments') return <MatrixPaymentsDashboard />
  if (active === 'packages') return <MatrixWifiPackages key={active} initialType="all" />
  if (active === 'hotspot-packages') return <MatrixWifiPackages key={active} initialType="hotspot" />
  if (active === 'pppoe-packages') return <MatrixWifiPackages key={active} initialType="pppoe" />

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
  const [dashboardRouter, setDashboardRouter] = useState<any>(null)
  const [dashboardSimulation, setDashboardSimulation] = useState<any>(null)
  useEffect(() => {
    void matrixFetch<any>('/api/v1/matrix/dashboard').then(setDashboard).catch(() => setDashboard(null))
    void matrixFetch<any[]>('/api/v1/matrix/routers').then(async (routers) => {
      const selected = routers[0]
      if (!selected) return
      setDashboardRouter(selected)
      try {
        const result = await matrixFetch<{ state: any }>(`/api/v1/matrix/routers/${encodeURIComponent(selected.id)}/simulation`)
        let state = result.state
        if (!state?.running) {
          const started = await matrixFetch<{ state: any }>(`/api/v1/matrix/routers/${encodeURIComponent(selected.id)}/simulation/actions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'start' }) })
          state = started.state
        }
        setDashboardSimulation(state)
      } catch {
        setDashboardSimulation(null)
      }
    }).catch(() => { setDashboardRouter(null); setDashboardSimulation(null) })
  }, [])
  return <MatrixPortalShell>{(active, session) => {
    const titles: Record<string, [string, string]> = {
      dashboard: ['Dashboard', 'Manage your routers, packages, customers and internet business.'], subscription: ['My Subscription', 'Review plan status, limits and renewal.'], business: ['My Business', 'Manage your business profile and captive portal branding.'], routers: ['My Routers', 'Register and monitor MikroTik routers.'], packages: ['Hotspot Packages', 'Create and publish internet packages.'], customers: ['Customers', 'View and assist your hotspot customers.'], sessions: ['Live Sessions', 'Monitor current RouterOS sessions.'], vouchers: ['Vouchers', 'Generate, export and manage voucher codes.'], payments: ['Payments', 'Review hotspot payments and reconciliation.'], locations: ['Locations', 'Manage branches and assign routers.'], reports: ['Reports & Analytics', 'Review verified hotspot revenue and activity.'], staff: ['Staff Management', 'Invite staff and assign granular roles.'], notifications: ['Notifications', 'Review network, payment and subscription alerts.'], settings: ['Settings', 'Configure business and account preferences.'], support: ['Help & Support', 'Get assistance with routers and customer access.'],
    }
    const [, subtitle] = titles[active] ?? ['MATRIX PLATFORM', 'Business operations']
    return <>
      {active === 'dashboard' ? <>
        <section className="rental-owner-hero"><div><span>WELCOME BACK</span><h2>{session?.businessName ?? session?.name ?? 'Business Owner'}</h2><p>{subtitle}</p><div className="rental-owner-hero-actions"><button type="button" className="rental-owner-primary" onClick={() => navigate('/matrix-portal?section=routers')}>Manage routers</button><button type="button" className="rental-owner-secondary" onClick={() => navigate('/matrix-portal?section=packages')}>View packages</button></div></div><aside className="rental-owner-assignment-card"><span className="rental-owner-assignment-label">BUSINESS ID</span><strong>{session?.businessId ? `MX-${session.businessId.slice(0, 8).toUpperCase()}` : 'PENDING'}</strong><span className="rental-owner-assignment-name">{session?.businessName ?? 'Business account'}</span><b className="rental-status">{session?.businessStatus ?? 'pending'}</b></aside></section>
        <div className="rental-owner-stat-grid">
          <button type="button" onClick={() => navigate('/matrix-portal?section=routers')}><span>Registered routers</span><strong>{dashboard?.registeredRouters ?? 'Unavailable'}</strong><small>Business records</small></button>
          <button type="button" onClick={() => navigate('/matrix-portal?section=customers')}><span>Customers</span><strong>{dashboard?.customers ?? 'Unavailable'}</strong><small>Business records</small></button>
          <button type="button" onClick={() => navigate('/matrix-portal?section=sessions')}><span>Active sessions</span><strong>{dashboard?.activeSessions ?? 'Unavailable'}</strong><small>Reported session records</small></button>
          <button type="button" onClick={() => navigate('/matrix-portal?section=payments')}><span>Today's revenue</span><strong>{dashboard ? `KSh ${dashboard.todayRevenueKes.toLocaleString('en-KE')}` : 'Unavailable'}</strong><small>Verified payments only</small></button>
          <button type="button" onClick={() => navigate('/matrix-portal?section=subscription')}><span>Subscription</span><strong>{dashboard ? dashboard.subscriptionStatus : 'Unavailable'}</strong><small>Account access does not require a subscription</small></button>
        </div>
        <div className="rental-owner-dashboard-grid"><section className="rental-owner-module-card"><span>ROUTER STATUS</span><h2>Network overview</h2>{dashboardSimulation ? (() => {
          const snapshot = { payload: { interfaces: dashboardSimulation.interfaces, devices: dashboardSimulation.devices, wan: dashboardSimulation.wan }, collectedAt: dashboardSimulation.router.lastSeenAt }
          const router = { ...dashboardRouter, ...dashboardSimulation.router, name: dashboardRouter?.name ?? dashboardSimulation.router.identity, simulated: true }
          const interfaces = normalizeRouterInterfaces(snapshot, router, true)
          const devices = normalizeRouterDevices(snapshot)
          return <div className="matrix-dashboard-topology"><RouterTopology router={router} interfaces={interfaces} devices={devices} online={Boolean(dashboardSimulation.running)} connectionState={dashboardSimulation.router.connectionStatus} simulated simulationRunning={Boolean(dashboardSimulation.running)} simulationAvailable onSimulationAction={(action, target) => { void matrixFetch<{ state: any }>(`/api/v1/matrix/routers/${encodeURIComponent(dashboardRouter.id)}/simulation/actions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...(action.startsWith('interface-') || action === 'port-errors' ? { interfaceName: target } : {}), ...(action.startsWith('device-') ? { deviceId: target } : {}) }) }).then((result) => setDashboardSimulation(result.state)).catch(() => undefined) }} wanStatus={dashboardSimulation.wan.status} wanInfo={dashboardSimulation.wan} activeSessionCount={dashboardSimulation.devices.filter((device: any) => device.status === 'online' && ['laptop','smartphone','desktop','tablet','other'].includes(device.deviceType)).length}/></div>
        })() : dashboard?.registeredRouters === 0 ? <div className="rental-owner-unavailable"><button type="button" className="rental-owner-primary" onClick={() => navigate('/matrix-portal/nas/create')}><Router size={15} /> Add Router</button><p>The schematic will switch to live telemetry when a router is added and connected.</p></div> : <div className="rental-owner-unavailable"><p>Development simulation is unavailable. Start it from the router workspace.</p></div>}</section><section className="rental-owner-module-card"><span>RECENT ACTIVITY</span><h2>Business activity</h2><div className="rental-owner-unavailable"><p>Verified payments, sessions and configuration events will appear here.</p></div></section></div>
      </> : <MatrixTenantModule active={active} canManage={session?.role === 'owner' || (['manager', 'customer_support'].includes(session?.role ?? '') && Boolean(session?.permissions?.includes('manage')))} permissions={session?.permissions ?? []} />}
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
      <MatrixTenantModule active={active} canManage={session?.role === 'owner' || (['manager', 'customer_support'].includes(session?.role ?? '') && Boolean(session?.permissions?.includes('manage')))} permissions={session?.permissions ?? []} />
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

type MatrixCaptivePortalView = { template: string; logoUrl: string | null; backgroundUrl: string | null; primaryColor: string; welcomeMessage: string | null; supportPhone: string | null; supportEmail: string | null; loginMethod: string }
type MatrixCaptivePackage = { id: string; name: string; priceKes: number; durationSeconds: number; dataLimitMb: number | null; deviceLimit: number; downloadSpeedKbps: number | null; uploadSpeedKbps: number | null }

function safeCaptiveAssetUrl(value: string | null): string | null {
  if (!value) return null
  if (/^data:image\/(?:png|jpeg|webp);base64,/i.test(value)) return value
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.toString() : null
  } catch { return null }
}

export function MatrixCaptivePortal() {
  const { businessSlug } = useParams()
  const [searchParams] = useSearchParams()
  const handoffStarted = useRef(false)
  const [packages, setPackages] = useState<MatrixCaptivePackage[]>([])
  const [businessName, setBusinessName] = useState('')
  const [portal, setPortal] = useState<MatrixCaptivePortalView>({ template: 'aurora', logoUrl: null, backgroundUrl: null, primaryColor: '#1769aa', welcomeMessage: null, supportPhone: null, supportEmail: null, loginMethod: 'hotspot_user' })
  const [phone, setPhone] = useState('')
  const [selected, setSelected] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<'mpesa' | 'voucher'>('mpesa')
  const [status, setStatus] = useState('')
  const [voucherCode, setVoucherCode] = useState('')

  useEffect(() => {
    void (async () => {
      const response = await marketplaceFetch(`/api/v1/matrix/captive/${encodeURIComponent(businessSlug ?? '')}/packages`)
      const payload = await response.json().catch(() => ({})) as { data?: { business?: { name?: string }; portal?: MatrixCaptivePortalView; packages?: MatrixCaptivePackage[] }; error?: { message?: string } }
      if (!response.ok) throw new Error(payload.error?.message ?? 'This captive portal is unavailable.')
      setBusinessName(payload.data?.business?.name ?? '')
      setPortal(payload.data?.portal ?? { template: 'aurora', logoUrl: null, backgroundUrl: null, primaryColor: '#1769aa', welcomeMessage: null, supportPhone: null, supportEmail: null, loginMethod: 'hotspot_user' })
      setPackages(payload.data?.packages ?? [])
    })().catch((error) => setStatus(error instanceof Error ? error.message : 'This captive portal is unavailable.'))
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
    const response = await marketplaceFetch(`/api/v1/matrix/captive/${encodeURIComponent(businessSlug ?? '')}/voucher/redeem`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: voucherCode, macAddress: searchParams.get('mac') ?? undefined, ipAddress: searchParams.get('ip') ?? undefined }) })
    const payload = await response.json().catch(() => ({})) as { data?: { status?: string }; error?: { message?: string } }
    setStatus(response.ok ? 'Voucher accepted. Activating your internet access...' : payload.error?.message ?? 'Voucher could not be redeemed.')
  }

  const duration = (seconds: number) => seconds >= 86400 ? `${Math.round(seconds / 86400)} Day${seconds >= 172800 ? 's' : ''}` : seconds >= 3600 ? `${Math.round(seconds / 3600)} Hour${seconds >= 7200 ? 's' : ''}` : `${Math.round(seconds / 60)} Minutes`
  const selectedPackage = packages.find((item) => item.id === selected)
  const template = /^[a-z0-9-]+$/i.test(portal.template) ? portal.template : 'aurora'
  const accent = /^#[0-9a-f]{6}$/i.test(portal.primaryColor) ? portal.primaryColor : '#1769aa'
  const backgroundUrl = safeCaptiveAssetUrl(portal.backgroundUrl)
  const logoUrl = safeCaptiveAssetUrl(portal.logoUrl)
  const captiveStyle = { '--matrix-captive-accent': accent, ...(backgroundUrl ? { backgroundImage: `linear-gradient(135deg, rgba(7,31,61,.76), rgba(11,98,94,.48)), url(${JSON.stringify(backgroundUrl)})`, backgroundSize: 'cover', backgroundPosition: 'center' } : {}) } as CSSProperties

  return <main className="matrix-captive-page matrix-captive-page--simple" data-template={template} style={captiveStyle}>
    <section className="matrix-captive-card matrix-captive-card--simple" data-template={template}>
      <div className="matrix-captive-brand">{logoUrl ? <img className="matrix-captive-logo" src={logoUrl} alt="" /> : <Wifi size={24} />}<div><b>{businessName || businessSlug?.replace(/-/g, ' ')}</b><span>Secure Wi-Fi</span></div></div>
      <header className="matrix-captive-heading"><span>INTERNET ACCESS</span><h1>Choose a plan</h1><p>{portal.welcomeMessage || 'Select an option, enter your number and continue.'}</p></header>
      {template === 'how-to-purchase' && <ol className="matrix-captive-buy-steps"><li><b>1</b><span>Choose your package</span></li><li><b>2</b><span>Pay with M-PESA</span></li><li><b>3</b><span>Connect automatically</span></li></ol>}
      {template === 'voucher-access' && <p className="matrix-captive-template-note">Select a package for M-PESA checkout, or choose Voucher below to redeem an access code.</p>}
      {template === 'choose-plan' && <p className="matrix-captive-template-note">Compare the duration, speed, and data allowance of each plan before checkout.</p>}
      <div className="matrix-captive-packages">{packages.length ? packages.map((item) => <button type="button" key={item.id} className={selected === item.id ? 'active' : ''} onClick={() => setSelected(item.id)} aria-pressed={selected === item.id}><div className="matrix-captive-package-top"><b>{item.name}</b><span>{duration(item.durationSeconds)}</span></div><strong>KSh {item.priceKes.toLocaleString('en-KE')}</strong></button>) : <div className="matrix-captive-empty">No packages are available.</div>}</div>
      {selectedPackage && <div className="matrix-captive-summary"><span>Selected</span><b>{selectedPackage.name}</b><strong>KSh {selectedPackage.priceKes.toLocaleString('en-KE')}</strong></div>}
      <div className="matrix-captive-payment-methods" role="radiogroup" aria-label="Payment method"><button type="button" role="radio" aria-checked={paymentMethod === 'mpesa'} className={paymentMethod === 'mpesa' ? 'active' : ''} onClick={() => setPaymentMethod('mpesa')}>M-PESA</button><button type="button" role="radio" aria-checked={paymentMethod === 'voucher'} className={paymentMethod === 'voucher' ? 'active' : ''} onClick={() => setPaymentMethod('voucher')}>Voucher</button></div>
      {paymentMethod === 'mpesa' ? <><label>M-PESA phone number<div className="matrix-captive-phone"><span>+254</span><input value={phone} onChange={(event) => setPhone(event.target.value)} inputMode="tel" placeholder="712 345 678" /></div></label><button className="matrix-captive-pay" type="button" disabled={!selected || !phone || !/^(?:0?7\d{8}|254\d{9})$/.test(phone.replace(/[\s-]/g, ''))} onClick={() => void pay()}><ReceiptText size={17} /> Pay with M-PESA</button></> : <div className="matrix-captive-voucher"><label>Voucher code<input value={voucherCode} onChange={(event) => setVoucherCode(event.target.value)} placeholder="Enter voucher code" /></label><button className="matrix-captive-pay" type="button" disabled={!voucherCode} onClick={() => void redeemVoucher()}>Redeem voucher</button></div>}
      {status && <div className="matrix-captive-status" role="status">{status}</div>}
      {(portal.supportPhone || portal.supportEmail) && <small className="matrix-captive-support">Support: {[portal.supportPhone, portal.supportEmail].filter(Boolean).join(' · ')}</small>}

    </section>
  </main>
}
