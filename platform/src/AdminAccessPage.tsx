import { useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { BarChart3, Boxes, CircleDollarSign, Crown, LogIn, Megaphone, MonitorCog, Shirt, ShoppingCart, ShieldCheck, Store } from 'lucide-react'
import './admin-access.css'

const portals = [
  { title: 'Super Admin', detail: 'System-wide administration and management', bullets: ['Administrators and roles', 'Permissions and governance', 'Security oversight and reports'], href: '/admin/login/super-admin', icon: Crown, tone: 'violet' },
  { title: 'IT Admin', detail: 'IT operations and technical monitoring', bullets: ['System monitoring', 'Infrastructure operations', 'Security operations'], href: '/admin/login/it-admin', icon: MonitorCog, tone: 'blue' },
  { title: 'Shop Admin', detail: 'KitCulture shop operations and management', bullets: ['Orders and fulfillment', 'Products, catalogue and stock', 'Customers, delivery and business settings'], href: '/admin/login/shop-admin', icon: ShoppingCart, tone: 'green' },
  { title: 'Kits Admin', detail: 'Dedicated football-kits portal access', bullets: ['Kits catalogue and products', 'Kits orders and payments', 'Customer checkout records'], href: '/admin/login/kits-admin', icon: Shirt, tone: 'blue' },
  { title: 'Finance Admin', detail: 'Payments, revenue and financial management', bullets: ['Payment management', 'Revenue analytics', 'Financial reports'], href: '/admin/login/finance-admin', icon: CircleDollarSign, tone: 'orange' },
  { title: 'Inventory Admin', detail: 'Stock and inventory management', bullets: ['Stock management', 'Stock movements', 'Inventory analytics'], href: '/admin/login/inventory-admin', icon: Boxes, tone: 'teal' },
  { title: 'Marketing Admin', detail: 'Campaigns and marketing activities', bullets: ['Campaign management', 'Customer notifications', 'Marketing analytics'], href: '/admin/login/marketing-admin', icon: Megaphone, tone: 'pink' },
  { title: 'Content Admin', detail: 'Products and content operations', bullets: ['Catalogue content', 'Categories and taxonomy', 'Homepage content'], href: '/admin/login/content-admin', icon: BarChart3, tone: 'indigo' },
  { title: 'Second-Hand Admin', detail: 'Marketplace operations and management', bullets: ['Listing moderation', 'Seller support', 'Marketplace payments'], href: '/admin/marketplace/login', icon: Store, tone: 'green' },
  { title: 'Rental Admin', detail: 'Manage rental shop accounts and applications', bullets: ['Review rental applications', 'Manage rental shop accounts', 'Suspend or reactivate rental access'], href: '/admin/marketplace/rental/login', icon: Store, tone: 'teal' },
  { title: 'Laundry Admin', detail: 'Laundry administration access', bullets: ['Role-bound sign-in', 'Laundry operations status', 'Laundry settings and bookings'], href: '/admin/login/laundry-admin', icon: Shirt, tone: 'pink' },
] as const

async function activateRequest<T>(path: string, body: Record<string, unknown>) {
  const response = await fetch(path, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const payload = await response.json().catch(() => ({})) as { data?: T; error?: { message?: string } }
  if (!response.ok) throw new Error(payload.error?.message ?? 'Administrator activation failed.')
  return payload.data as T
}

function AccessCard({ portal }: { portal: typeof portals[number] }) {
  const Icon = portal.icon
  return <article className={`access-card tone-${portal.tone}`}>
    <div className="access-card-heading"><span className="access-card-icon"><Icon size={25} /></span><div><h2>{portal.title}</h2><p>{portal.detail}</p></div></div>
    <ul>{portal.bullets.map((bullet) => <li key={bullet}><ShieldCheck size={14} />{bullet}</li>)}</ul>
    <Link className="access-card-button" to={portal.href}><LogIn size={16} /> Login</Link>
  </article>
}

export function AdminAccessPage() {
  return <main className="admin-access-page"><section className="admin-access-frame">
    <header className="admin-access-hero"><div><img className="admin-access-logo" src="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /><span className="access-eyebrow">ADMINISTRATION</span><h1>Administrator Portals</h1><p>Access your dedicated administration portal below.</p></div><div className="access-hero-art" aria-hidden="true"><ShoppingCart size={78} /></div><em>Together for a better<br />shopping experience</em></header>
    <div className="access-grid">{portals.map((portal) => <AccessCard key={portal.title} portal={portal} />)}</div>
    <p className="access-footer">New administrators should use the activation link in their invitation email.</p>
  </section></main>
}

export function AdminActivationPage() {
  const location = useLocation()
  const params = new URLSearchParams(location.search)
  const token = params.get('token') ?? ''
  const [roleNumber, setRoleNumber] = useState(params.get('roleNumber') ?? '')
  const [email, setEmail] = useState(params.get('email') ?? '')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [verification, setVerification] = useState<{ recipientEmail: string; deliveryStatus: string } | null>(null)

  async function activate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      const result = await activateRequest<{ email: string }>('/api/v1/admin/activate', { token, roleNumber })
      setEmail(result.email)
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Activation failed.') }
    finally { setBusy(false) }
  }

  async function setPasswordAndVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (password !== confirmPassword) { setError('Passwords do not match.'); return }
    setBusy(true); setError('')
    try {
      const result = await activateRequest<{ recipientEmail: string; deliveryStatus: string }>('/api/v1/admin/activate/password', { token, roleNumber, email, password, confirmPassword })
      setVerification(result); setSent(true)
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Password setup failed.') }
    finally { setBusy(false) }
  }

  return <main className="admin-access-page"><section className="activation-card"><Link className="activation-brand" to="/admin/access"><img src="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /><span>Administration</span></Link><span className="access-eyebrow">SECURE ROLE ACTIVATION</span><h1>{sent ? 'Verify your email address' : 'Activate your administrator role'}</h1>{sent ? <><p>Verification address: <strong>{verification?.recipientEmail || email}</strong></p><p>Delivery status: <strong>{verification?.deliveryStatus ?? 'unknown'}</strong></p><Link className="activation-button" to="/admin/access">Return to portal access</Link></> : !token ? <p className="activation-error">This activation page requires the secure invitation link from your email.</p> : <form onSubmit={roleNumber && email ? (event) => void setPasswordAndVerify(event) : (event) => void activate(event)}><p>Enter the role number and email details from your invitation.</p><label>Role number<input value={roleNumber} onChange={(event) => setRoleNumber(event.target.value)} required /></label><label>Email address<input value={email} onChange={(event) => setEmail(event.target.value)} type="email" required /></label><label>New password<input value={password} onChange={(event) => setPassword(event.target.value)} type="password" minLength={14} required /></label><label>Confirm password<input value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} type="password" minLength={14} required /></label>{error && <p className="activation-error" role="alert">{error}</p>}<button className="activation-button" type="submit" disabled={busy}>{busy ? 'Processing...' : 'Continue securely'}</button></form>}</section></main>
}
