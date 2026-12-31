import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, LayoutDashboard, LogIn, LogOut, ShieldCheck } from 'lucide-react'
import './admin-access.css'

const roleConfig: Record<string, { title: string; eyebrow: string; endpoint: string; loginHint: string }> = {
  'super-admin': { title: 'Super Admin', eyebrow: 'SYSTEM-WIDE ADMINISTRATION', endpoint: '/api/v1/admin/super-admin/login', loginHint: 'Use your assigned role number or email' },
  'it-admin': { title: 'IT Admin', eyebrow: 'OPERATIONS & SECURITY', endpoint: '/api/v1/admin/it-admin/login', loginHint: 'Use your assigned role number or email' },
  'shop-admin': { title: 'Shop Admin', eyebrow: 'KITCULTURE SHOP OPERATIONS', endpoint: '/api/v1/admin/login', loginHint: 'Use your assigned shop role number or email' },
  'kits-admin': { title: 'Kits Admin', eyebrow: 'FOOTBALL KITS MANAGEMENT', endpoint: '/api/v1/admin/kits-admin/login', loginHint: 'Use your assigned role number or email' },
  'finance-admin': { title: 'Finance Admin', eyebrow: 'PAYMENTS & REVENUE', endpoint: '/api/v1/admin/finance-admin/login', loginHint: 'Use your assigned role number or email' },
  'inventory-admin': { title: 'Inventory Admin', eyebrow: 'STOCK & INVENTORY', endpoint: '/api/v1/admin/inventory-admin/login', loginHint: 'Use your assigned role number or email' },
  'marketing-admin': { title: 'Marketing Admin', eyebrow: 'CAMPAIGNS & CUSTOMER CONTACT', endpoint: '/api/v1/admin/marketing-admin/login', loginHint: 'Use your assigned role number or email' },
  'content-admin': { title: 'Content Admin', eyebrow: 'CATALOGUE & CONTENT', endpoint: '/api/v1/admin/content-admin/login', loginHint: 'Use your assigned role number or email' },
  'laundry-admin': { title: 'Laundry Admin', eyebrow: 'LAUNDRY OPERATIONS', endpoint: '/api/v1/admin/laundry-admin/login', loginHint: 'Use your assigned role number or email' },
}

export function AdminLoginPage() {
  const { role = '' } = useParams()
  const navigate = useNavigate()
  const config = roleConfig[role]
  const [identity, setIdentity] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pageTitle = useMemo(() => config?.title ?? 'Administrator', [config])

  useEffect(() => {
    setIdentity('')
    setPassword('')
    setError('')
  }, [role])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!config) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch(config.endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identity, password }),
      })
      const payload = await response.json().catch(() => ({})) as { data?: { user?: { role?: string }; portal?: string }; error?: { message?: string } }
      if (!response.ok || !payload.data) throw new Error(payload.error?.message ?? 'Sign in failed.')
      const portal = payload.data.portal
      if (portal) navigate(portal, { replace: true })
      else setError('The account signed in, but no portal was assigned to this role.')
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Sign in failed.')
    } finally {
      setBusy(false)
    }
  }

  if (!config) return <main className="admin-access-page"><section className="activation-card"><Link className="activation-brand" to="/admin/access"><ArrowLeft size={18} /> Administrator Portals</Link><h1>Unknown administrator portal</h1><p>The requested login route is not available.</p></section></main>

  return <main className="admin-access-page"><section className="activation-card">
    <Link className="activation-brand" to="/admin/access"><ArrowLeft size={18} /> Administrator Portals</Link>
    <span className="access-eyebrow">{config.eyebrow}</span>
    <h1>{pageTitle} sign in</h1>
    <p>{config.loginHint}. Password fields and sessions are restricted to this role.</p>
    <form onSubmit={(event) => void submit(event)}>
      <label>Role number or email<input value={identity} onChange={(event) => setIdentity(event.target.value)} autoComplete="username" required placeholder="Role number or email" /></label>
      <label>Password<input value={password} onChange={(event) => setPassword(event.target.value)} type="password" autoComplete="current-password" required /></label>
      {error && <p className="activation-error" role="alert">{error}</p>}
      <button className="activation-button" type="submit" disabled={busy}><LogIn size={16} /> {busy ? 'Signing in...' : `Sign in to ${pageTitle}`}</button>
    </form>
    <div className="admin-login-security"><ShieldCheck size={15} /> Role and session access are verified separately.</div>
  </section></main>
}

const dashboardModules: Record<string, string[]> = {
  super_admin: ['Administrators', 'Roles & permissions', 'Security oversight', 'Reports'],
  it_admin: ['System monitoring', 'Infrastructure', 'Security operations', 'Incident response'],
  sales_admin: ['Orders', 'Fulfillment', 'Catalogue', 'Customers'],
  kits_admin: ['Kits catalogue', 'Kits orders', 'Payments', 'Customer checkout records'],
  finance_admin: ['Payments', 'Revenue', 'Financial reports', 'Reconciliation'],
  inventory_admin: ['Stock', 'Stock movements', 'Inventory analytics', 'Suppliers'],
  marketing_admin: ['Campaigns', 'Customer notifications', 'Marketing analytics', 'Content'],
  content_admin: ['Catalogue content', 'Categories', 'Homepage', 'Taxonomy'],
  laundry_admin: ['Bookings', 'Services', 'Pricing', 'Customers'],
}

export function AdminPortalPage() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [session, setSession] = useState<{ role?: string; fullName?: string; email?: string } | null>(null)

  useEffect(() => {
    let active = true
    fetch('/api/v1/admin/me', { credentials: 'include' }).then(async (response) => {
      const payload = await response.json().catch(() => ({})) as { data?: { user?: { role?: string; fullName?: string; email?: string } }; error?: { message?: string } }
      if (!active) return
      if (!response.ok || !payload.data?.user) throw new Error(payload.error?.message ?? 'Sign in required.')
      setSession(payload.data.user)
    }).catch((issue) => { if (active) setError(issue instanceof Error ? issue.message : 'Sign in required.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  async function logout() {
    await fetch('/api/v1/admin/logout', { method: 'POST', credentials: 'include' }).catch(() => undefined)
    navigate('/admin/access', { replace: true })
  }

  const role = session?.role ?? ''
  const modules = dashboardModules[role] ?? ['Account overview', 'Role permissions', 'Reports']
  const title = role ? role.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()) : 'Administrator'

  if (loading) return <main className="admin-access-page"><section className="activation-card"><h1>Loading administrator portal...</h1></section></main>
  if (error) return <main className="admin-access-page"><section className="activation-card"><Link className="activation-brand" to="/admin/access"><ArrowLeft size={18} /> Administrator Portals</Link><h1>Administrator sign-in required</h1><p className="activation-error" role="alert">{error}</p><Link className="activation-button" to="/admin/access">Open administrator access</Link></section></main>

  return <main className="admin-access-page"><section className="admin-access-frame"><header className="admin-access-hero"><div><span className="access-eyebrow">MATRIX ADMINISTRATION</span><h1>{title}</h1><p>{session?.fullName || session?.email || 'Administrator account'}</p></div></header><div className="access-grid">{modules.map((module) => <article className="access-card" key={module}><div className="access-card-heading"><span className="access-card-icon"><LayoutDashboard size={23} /></span><div><h2>{module}</h2><p>Role-authorized module</p></div></div><span className="access-card-button"><ShieldCheck size={15} /> Access verified</span></article>)}</div><div className="admin-portal-actions"><button className="activation-button" type="button" onClick={() => void logout()}><LogOut size={16} /> Sign out</button><Link className="access-card-button" to="/admin/access">Administrator portals</Link></div></section></main>
}
