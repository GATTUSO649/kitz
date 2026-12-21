import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Activity, Bell, Building2, CircleHelp, CreditCard, LayoutDashboard, LogOut, MapPin, Menu, Package, Router, Settings, TicketCheck, Users, Wifi, BarChart3, ReceiptText, ShieldCheck, X } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { marketplaceFetch } from './api'
import { SiteImage } from './SiteImages'
import './network-discovery.css'

type MatrixSession = { accountId: string; name: string; email: string; role: string; businessId: string | null; businessName: string | null; businessStatus: string | null }

const ownerModules = [
  ['dashboard', 'Dashboard', LayoutDashboard], ['subscription', 'My Subscription', CreditCard], ['business', 'My Business', Building2], ['routers', 'My Routers', Router], ['detection', 'Network Discovery', Activity], ['portal', 'Captive Portal', Wifi], ['packages', 'Hotspot Packages', Package], ['customers', 'Customers', Users], ['sessions', 'Live Sessions', Activity], ['vouchers', 'Vouchers', TicketCheck], ['payments', 'Payments', ReceiptText], ['locations', 'Locations', MapPin], ['reports', 'Reports & Analytics', BarChart3], ['staff', 'Staff Management', Users], ['notifications', 'Notifications', Bell], ['settings', 'Settings', Settings], ['support', 'Help & Support', CircleHelp],
] as const

async function matrixFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await marketplaceFetch(path, { credentials: 'include', ...init })
  const payload = await response.json().catch(() => ({})) as { data?: T; error?: { message?: string } }
  if (!response.ok) throw new Error(payload.error?.message ?? 'MATRIX request failed.')
  return payload.data as T
}

function MatrixPortalShell({ admin = false, staff = false, children }: { admin?: boolean; staff?: boolean; children: (active: string, session: MatrixSession | null) => ReactNode }) {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [session, setSession] = useState<MatrixSession | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [loading, setLoading] = useState(true)
  const active = searchParams.get('section') ?? 'dashboard'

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

  const staffModules = [['dashboard', 'Dashboard', LayoutDashboard], ['payments', 'Payments', ReceiptText], ['customers', 'Customers', Users], ['sessions', 'Sessions', Activity], ['routers', 'Router Status', Router], ['detection', 'Network Discovery', Activity], ['notifications', 'Notifications', Bell], ['support', 'Support', CircleHelp]] as const
  const modules = admin
    ? [['dashboard', 'Dashboard', LayoutDashboard], ['businesses', 'Businesses', Building2], ['approvals', 'Business Approvals', ShieldCheck], ['subscriptions', 'Subscriptions', CreditCard], ['payments', 'Subscription Payments', ReceiptText], ['routers', 'Router Monitoring', Router], ['detection', 'Network Discovery', Activity], ['transactions', 'Platform Transactions', ReceiptText], ['analytics', 'Revenue Analytics', BarChart3], ['staff', 'Staff & Administrators', Users], ['notifications', 'Notifications', Bell], ['audit', 'Audit Logs', Activity], ['security', 'Security Centre', ShieldCheck], ['support', 'Support Management', CircleHelp], ['settings', 'Platform Settings', Settings]] as const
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
      <aside className={`rental-seller-sidebar${menuOpen ? ' is-open' : ''}`} id="matrix-portal-navigation"><span className="rental-seller-section-label">{sectionLabel}</span><nav aria-label="MATRIX portal navigation">{modules.map(([id, label, Icon]) => <button type="button" key={id} className={active === id ? 'active' : ''} onClick={() => { setMenuOpen(false); if (id === 'detection') navigate(admin ? '/matrix-admin/network-discovery' : staff ? '/matrix-staff/network-discovery' : '/matrix-portal/network-discovery'); else navigate(`${admin ? '/matrix-admin' : staff ? '/matrix-staff' : '/matrix-portal'}?section=${encodeURIComponent(id)}`) }}><Icon size={17} /><span>{label}</span></button>)}</nav><div className="rental-seller-sidebar-footer"><ShieldCheck size={16} /><span>{admin ? 'Super Admin account' : staff ? 'Authorized staff account' : 'Business owner account'}</span></div></aside>
      <section className="rental-seller-main">
        <div className="rental-seller-title"><div><span>{portalLabel}</span><h1>{admin ? 'Super Admin Dashboard' : staff ? 'Staff Dashboard' : 'Business Portal'}</h1></div></div>
        {loading ? <div className="rental-loading">Loading MATRIX PLATFORM...</div> : children(active, session)}
      </section>
    </div>
  </main>
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return <div className="matrix-empty-state"><div><Wifi size={26} /></div><h3>{title}</h3><p>{text}</p></div>
}

function MatrixTenantModule({ active }: { active: string }) {
  const [items, setItems] = useState<any[]>([])
  const [plans, setPlans] = useState<any[]>([])
  const [subscription, setSubscription] = useState<any>(null)
  const [portalConfig, setPortalConfig] = useState<any>(null)
  const [portalReadiness, setPortalReadiness] = useState<any>(null)
  const [businessSlug, setBusinessSlug] = useState('')
  const [discovered, setDiscovered] = useState<any[]>([])
  const [selectedDiscovery, setSelectedDiscovery] = useState<any>(null)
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
    if (active === 'routers') {
      matrixFetch<any[]>('/api/v1/matrix/routers/discovered').then(setDiscovered).catch(() => setDiscovered([]))
    }
    if (active === 'portal') {
      matrixFetch<any>('/api/v1/matrix/business').then(async (business) => {
        const slug = String(business?.slug ?? '')
        setBusinessSlug(slug)
        if (!slug) return
        const [config, readiness] = await Promise.all([
          matrixFetch<any>(`/api/v1/matrix/portal/${encodeURIComponent(slug)}/config`).catch(() => null),
          matrixFetch<any>(`/api/v1/matrix/portal/${encodeURIComponent(slug)}/readiness`).catch(() => null),
        ])
        setPortalConfig(config)
        setPortalReadiness(readiness)
        setForm({
          enabled: config?.enabled ? 'true' : 'false',
          externalLoginUrl: config?.externalLoginUrl ?? '',
          loginMethod: config?.loginMethod ?? 'hotspot_user',
          primaryColor: config?.primaryColor ?? '#0077cc',
          welcomeMessage: config?.welcomeMessage ?? '',
          supportPhone: config?.supportPhone ?? '',
          supportEmail: config?.supportEmail ?? '',
        })
      }).catch((error) => setNotice(error instanceof Error ? error.message : 'Captive portal data unavailable.'))
    }
    if (active === 'subscriptions' || active === 'subscription') {
      matrixFetch<any[]>('/api/v1/matrix/subscriptions/plans').then(setPlans).catch(() => setPlans([]))
      matrixFetch<any>('/api/v1/matrix/subscriptions/current').then(setSubscription).catch(() => setSubscription(null))
    }
  }, [active])

  async function refreshRouterData() {
    const [routers, candidates] = await Promise.all([
      matrixFetch<any[]>('/api/v1/matrix/routers'),
      matrixFetch<any[]>('/api/v1/matrix/routers/discovered'),
    ])
    setItems(routers)
    setDiscovered(candidates)
  }

  async function discoverLocalRouters() {
    setBusy(true)
    setNotice('')
    try {
      const candidates = await matrixFetch<any[]>('/api/v1/matrix/routers/discovered')
      setDiscovered(candidates)
      setNotice(candidates.length ? `Found ${candidates.length} router candidate${candidates.length === 1 ? '' : 's'} from authorized connector evidence.` : 'No router candidates were reported by an authorized connector yet.')
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Local router discovery failed.') } finally { setBusy(false) }
  }

  async function pairRemoteRouter() {
    setBusy(true)
    setNotice('')
    try {
      const connectionMethod = form.connectionMethod || 'agent'
      const result = await matrixFetch<{ router: any; credentials: { agentId: string; enrollmentToken: string } | null }>('/api/v1/matrix/routers/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ connectionMethod }) })
      if (result.credentials) setNotice(`MATRIX Connector pair created. Agent ID: ${result.credentials.agentId}. One-time token: ${result.credentials.enrollmentToken}`)
      else setNotice('Private VPN/API pairing created. Configure the secure tunnel and RouterOS API access before registration.')
      await refreshRouterData()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Remote router pairing failed.') } finally { setBusy(false) }
  }

  async function registerDiscoveredRouter() {
    if (!selectedDiscovery) return
    setBusy(true)
    setNotice('')
    try {
      await matrixFetch(`/api/v1/matrix/routers/${encodeURIComponent(selectedDiscovery.routerId)}/confirm-discovery`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: selectedDiscovery.name, model: selectedDiscovery.model, routerosVersion: selectedDiscovery.routerosVersion, managementAddress: selectedDiscovery.managementAddress }) })
      setSelectedDiscovery(null)
      setNotice('Router registered from discovered evidence.')
      await refreshRouterData()
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Router registration failed.') } finally { setBusy(false) }
  }

  async function create() {
    setBusy(true)
    setNotice('')
    try {
      if (active === 'business') {
        await matrixFetch('/api/v1/matrix/business', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: form.name, businessType: form.businessType, phone: form.phone, email: form.email, county: form.county, town: form.town, country: form.country, captivePortalBranding: form.welcome ? { welcomeMessage: form.welcome } : undefined }) })
      } else if (active === 'locations') {
        await matrixFetch('/api/v1/matrix/locations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: form.name, county: form.county, town: form.town, address: form.address }) })
      } else if (active === 'portal') {
        if (!businessSlug) throw new Error('Business portal slug is unavailable.')
        await matrixFetch(`/api/v1/matrix/portal/${encodeURIComponent(businessSlug)}/config`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: form.enabled === 'true', externalLoginUrl: form.externalLoginUrl || null, loginMethod: form.loginMethod || 'hotspot_user', primaryColor: form.primaryColor || '#0077cc', welcomeMessage: form.welcomeMessage || null, supportPhone: form.supportPhone || null, supportEmail: form.supportEmail || null }) })
        setNotice('Captive portal configuration saved.')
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
      if (!['vouchers', 'routers', 'portal'].includes(active)) setNotice('Saved successfully.')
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

  if (active === 'subscription') return <section className="rental-shop-profile-panel"><header><span>MATRIX PLATFORM</span><h2>My Subscription</h2><p>Select a plan and review subscription status.</p></header>{notice && <div className="rental-note">{notice}</div>}<div className="rental-subscription-grid">{plans.map((plan) => <article className="rental-subscription-plan" key={plan.id}><header><div className="rental-plan-icon"><CreditCard size={22} /></div><div><span>{plan.code}</span><h2>{plan.name}</h2><p>Platform subscription</p></div></header><strong className="rental-plan-price">KSh {plan.monthlyPriceKes.toLocaleString('en-KE')}<small>/ month</small></strong><ul><li>Up to {plan.routerLimit} routers</li><li>Business management</li><li>Hotspot operations</li></ul><button type="button" className="rental-subscription-pay" disabled={busy} onClick={() => void selectPlan(plan.id)}>Select plan</button></article>)}</div>{subscription?.subscription && <p className="matrix-module-status">Current status: <b>{subscription.subscription.status}</b></p>}</section>

  if (active === 'routers') return <section className="rental-shop-profile-panel"><header><span>MATRIX PLATFORM</span><h2>Connect MikroTik Router</h2><p>Discover a real router, select it, and confirm registration. Router details are populated from authorized connector evidence.</p></header>{notice && <div className="rental-note">{notice}</div>}
    <div className="rental-seller-form">
      <button type="button" disabled={busy} onClick={() => void discoverLocalRouters()}>{busy ? 'Discovering...' : 'Discover Local Routers'}</button>
      <select value={form.connectionMethod ?? 'agent'} onChange={(e) => setForm({ ...form, connectionMethod: e.target.value })}><option value="agent">MATRIX Agent</option><option value="vpn">Secure VPN</option><option value="api">Secure RouterOS API</option></select>
      <button type="button" disabled={busy} onClick={() => void pairRemoteRouter()}>{busy ? 'Pairing...' : 'Connect Remote Router'}</button>
    </div>
    <div className="matrix-module-status"><b>Local discovery</b> uses real evidence from an authorized MATRIX Connector. <b>Remote pairing</b> creates a secure connector identity without exposing RouterOS management ports.</div>
    {discovered.length ? <section className="matrix-discovery-section"><header className="matrix-discovery-section-header"><div className="matrix-discovery-section-title"><Router size={18} /><h2>Discovered Routers</h2></div><span>{discovered.length}</span></header><div className="matrix-discovery-list">{discovered.map((candidate) => <button type="button" className="matrix-discovery-row" key={candidate.candidateId} onClick={() => setSelectedDiscovery(candidate)}><div><b>{candidate.name}</b><span>{candidate.model ?? 'Model pending'} · {candidate.routerosVersion ?? 'RouterOS pending'} · {candidate.managementAddress ?? 'Private address pending'}</span></div><small className={`matrix-discovery-badge ${candidate.status === 'online' ? 'direct' : 'pending'}`}>{candidate.status === 'online' ? 'Connected' : 'Waiting for connector'}</small></button>)}</div></section> : <EmptyState title="No discovered routers yet" text="Run local discovery or connect a remote router through the MATRIX Connector." />}
    {selectedDiscovery && <section className="rental-shop-profile-panel"><header><span>SELECTED DISCOVERY</span><h2>{selectedDiscovery.name}</h2></header><p>{selectedDiscovery.model ?? 'Model pending'} · {selectedDiscovery.routerosVersion ?? 'RouterOS pending'} · {selectedDiscovery.managementAddress ?? 'Private address pending'}</p><button type="button" disabled={busy || selectedDiscovery.status !== 'online'} onClick={() => void registerDiscoveredRouter()}>{busy ? 'Registering...' : 'Register Selected Router'}</button>{selectedDiscovery.status !== 'online' && <small>Wait for the connector heartbeat before registration.</small>}</section>}
    {items.length ? <div className="rental-table-wrap"><table><thead><tr><th>Router</th><th>Model</th><th>RouterOS</th><th>Connection</th><th>Status</th></tr></thead><tbody>{items.map((router) => <tr key={router.id}><td>{router.name}</td><td>{router.model ?? '-'}</td><td>{router.routerosVersion ?? '-'}</td><td>{router.connectionMethod}</td><td>{router.status}</td></tr>)}</tbody></table></div> : null}
  </section>

  if (active === 'portal') return <section className="rental-shop-profile-panel"><header><span>MATRIX PLATFORM</span><h2>Captive Portal</h2><p>Configure the business-specific Wi-Fi subscription page and RouterOS login handoff.</p></header>{notice && <div className="rental-note">{notice}</div>}
    {portalReadiness && <div className="matrix-module-status">Readiness: <b>{portalReadiness.status}</b>{portalReadiness.missing?.length ? ` · Missing: ${portalReadiness.missing.join(', ')}` : ' · Ready'}</div>}
    {businessSlug && <p className="matrix-module-status">Portal URL: <b>https://matrixx.co.ke/wifi-portal/{businessSlug}</b></p>}
    <div className="rental-seller-form">
      <select value={form.enabled ?? 'false'} onChange={(e) => setForm({ ...form, enabled: e.target.value })}><option value="false">Portal disabled</option><option value="true">Portal enabled</option></select>
      <input value={form.externalLoginUrl ?? ''} onChange={(e) => setForm({ ...form, externalLoginUrl: e.target.value })} placeholder="RouterOS HotSpot login URL" />
      <select value={form.loginMethod ?? 'hotspot_user'} onChange={(e) => setForm({ ...form, loginMethod: e.target.value })}><option value="hotspot_user">HotSpot user</option><option value="radius">RADIUS</option><option value="voucher">Voucher</option></select>
      <input value={form.primaryColor ?? '#0077cc'} onChange={(e) => setForm({ ...form, primaryColor: e.target.value })} placeholder="Primary color #0077cc" />
      <input value={form.welcomeMessage ?? ''} onChange={(e) => setForm({ ...form, welcomeMessage: e.target.value })} placeholder="Welcome message" />
      <input value={form.supportPhone ?? ''} onChange={(e) => setForm({ ...form, supportPhone: e.target.value })} placeholder="Support phone" />
      <input type="email" value={form.supportEmail ?? ''} onChange={(e) => setForm({ ...form, supportEmail: e.target.value })} placeholder="Support email" />
      <button type="button" disabled={busy} onClick={() => void create()}>{busy ? 'Saving...' : 'Save captive portal'}</button>
    </div>
    {portalConfig && <p className="matrix-module-status">Current portal status: <b>{portalConfig.enabled ? 'Enabled' : 'Disabled'}</b></p>}
  </section>

  const hasForm = ['business', 'locations', 'packages', 'vouchers', 'staff'].includes(active)
  return <section className="rental-shop-profile-panel"><header><span>MATRIX PLATFORM</span><h2>{active === 'business' ? 'My Business' : active === 'locations' ? 'Locations' : active === 'routers' ? 'My Routers' : active === 'packages' ? 'Hotspot Packages' : active === 'customers' ? 'Customers' : active === 'sessions' ? 'Live Sessions' : active === 'vouchers' ? 'Vouchers' : active === 'payments' ? 'Payments' : active === 'staff' ? 'Staff Management' : active === 'notifications' ? 'Notifications' : active === 'reports' ? 'Reports & Analytics' : 'MATRIX PLATFORM'}</h2></header>{notice && <div className="rental-note">{notice}</div>}
    {hasForm && <div className="rental-seller-form">{active === 'business' && <><input value={form.name ?? ''} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Business name" /><input value={form.businessType ?? ''} onChange={(e) => setForm({ ...form, businessType: e.target.value })} placeholder="Business type" /><input value={form.phone ?? ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Contact phone" /><input type="email" value={form.email ?? ''} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Contact email" /><input value={form.county ?? ''} onChange={(e) => setForm({ ...form, county: e.target.value })} placeholder="County" /><input value={form.town ?? ''} onChange={(e) => setForm({ ...form, town: e.target.value })} placeholder="Town" /><input value={form.welcome ?? ''} onChange={(e) => setForm({ ...form, welcome: e.target.value })} placeholder="Captive portal welcome message" /></>}{active === 'locations' && <><input value={form.name ?? ''} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Location name" /><input value={form.county ?? ''} onChange={(e) => setForm({ ...form, county: e.target.value })} placeholder="County" /><input value={form.town ?? ''} onChange={(e) => setForm({ ...form, town: e.target.value })} placeholder="Town" /><input value={form.address ?? ''} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Address" /></>}{active === 'packages' && <><input value={form.name ?? ''} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Package name" /><input value={form.description ?? ''} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Description" /><input type="number" value={form.priceKes ?? ''} onChange={(e) => setForm({ ...form, priceKes: e.target.value })} placeholder="Price KSh" /><input type="number" value={form.durationSeconds ?? ''} onChange={(e) => setForm({ ...form, durationSeconds: e.target.value })} placeholder="Duration in seconds" /><input type="number" value={form.downloadSpeedKbps ?? ''} onChange={(e) => setForm({ ...form, downloadSpeedKbps: e.target.value })} placeholder="Download kbps" /><input type="number" value={form.uploadSpeedKbps ?? ''} onChange={(e) => setForm({ ...form, uploadSpeedKbps: e.target.value })} placeholder="Upload kbps" /></>}{active === 'vouchers' && <><input value={form.packageId ?? ''} onChange={(e) => setForm({ ...form, packageId: e.target.value })} placeholder="Package ID" /><input type="number" min="1" max="500" value={form.quantity ?? '1'} onChange={(e) => setForm({ ...form, quantity: e.target.value })} placeholder="Quantity" /></>}{active === 'staff' && <><input value={form.name ?? ''} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Staff name" /><input type="email" value={form.email ?? ''} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="Email address" /><select value={form.role ?? 'staff'} onChange={(e) => setForm({ ...form, role: e.target.value })}><option value="staff">Staff</option><option value="manager">Manager</option><option value="cashier">Cashier</option><option value="technical_staff">Technical staff</option><option value="customer_support">Customer support</option></select></>}<button type="button" disabled={busy} onClick={() => void create()}>{busy ? 'Saving...' : 'Save'}</button></div>}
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
    routers.forEach(async (router) => {
      if (!router.id || requested.current.has(router.id)) return
      requested.current.add(router.id)
      try {
        const history = await matrixFetch<any[]>(scanPath(router.id))
        const latest = history[0]
        if (!latest || (latest.status !== 'queued' && latest.status !== 'running')) {
          await matrixFetch(scanPath(router.id), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scanType: 'full' }) })
          if (router.id === selected) setScans(await matrixFetch<any[]>(scanPath(router.id)))
        }
      } catch (error) { if (router.id === selected) setNotice(error instanceof Error ? error.message : 'Automatic discovery could not start.') }
    })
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
  const [packages, setPackages] = useState<Array<{ id: string; name: string; priceKes: number; durationSeconds: number; downloadSpeedKbps: number | null; uploadSpeedKbps: number | null }>>([])
  const [phone, setPhone] = useState('')
  const [selected, setSelected] = useState('')
  const [status, setStatus] = useState('')
  const [voucherCode, setVoucherCode] = useState('')

  useEffect(() => {
    marketplaceFetch(`/api/v1/matrix/captive/${encodeURIComponent(businessSlug ?? '')}/packages`).then((response) => response.json()).then((payload: { data?: { packages?: typeof packages } }) => setPackages(payload.data?.packages ?? [])).catch(() => setStatus('This captive portal is unavailable.'))
  }, [businessSlug])

  async function pay() {
    setStatus('')
    const response = await marketplaceFetch(`/api/v1/matrix/captive/${encodeURIComponent(businessSlug ?? '')}/payments`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone, packageId: selected }) })
    const payload = await response.json().catch(() => ({})) as { data?: { status?: string; paymentReference?: string }; error?: { message?: string } }
    if (response.ok) {
      const reference = payload.data?.paymentReference
      setStatus('STK Push sent. Enter your M-PESA PIN.')
      if (reference) {
        const poll = window.setInterval(async () => {
          const statusResponse = await marketplaceFetch(`/api/v1/matrix/captive/${encodeURIComponent(businessSlug ?? '')}/status/${encodeURIComponent(reference)}`)
          const statusPayload = await statusResponse.json().catch(() => ({})) as { data?: { status?: string; provisioningStatus?: string; error?: string } }
          if (statusPayload.data) {
            if (statusPayload.data.status === 'connected') { setStatus('Internet connected successfully.'); window.clearInterval(poll) }
            else if (statusPayload.data.status === 'failed') { setStatus(statusPayload.data.error ?? 'Payment or provisioning failed.'); window.clearInterval(poll) }
            else setStatus(statusPayload.data.status === 'activating' ? 'Payment successful. Activating your internet access...' : 'Waiting for M-PESA confirmation...')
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
  return <main className="matrix-captive-page"><section className="matrix-captive-card"><div className="matrix-captive-brand"><Wifi size={24} /><div><b>{businessSlug?.replace(/-/g, ' ')}</b><span>Secure Wi-Fi</span></div></div><h1>Choose your internet package</h1><p>Pay securely with M-PESA and connect after verification.</p><div className="matrix-captive-packages">{packages.length ? packages.map((item) => <button type="button" key={item.id} className={selected === item.id ? 'active' : ''} onClick={() => setSelected(item.id)}><div><b>{item.name}</b><span>{duration(item.durationSeconds)}</span></div><strong>KSh {item.priceKes.toLocaleString('en-KE')}</strong></button>) : <div className="matrix-captive-empty">No published packages are available.</div>}</div><label>M-PESA phone number<input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="0712 345 678" /></label><div className="matrix-captive-voucher"><span>Already have a voucher?</span><input value={voucherCode} onChange={(event) => setVoucherCode(event.target.value)} placeholder="Enter voucher code" /><button type="button" disabled={!voucherCode} onClick={() => void redeemVoucher()}>Redeem</button></div>
<button className="matrix-captive-pay" type="button" disabled={!selected || !phone} onClick={() => void pay()}><ReceiptText size={17} /> Pay with M-PESA</button>{status && <div className="matrix-captive-status" role="status">{status}</div>}<small>Internet access is activated only after payment verification.</small></section></main>
}
