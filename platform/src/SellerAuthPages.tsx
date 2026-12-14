import { useState, type FormEvent } from 'react'
import { ArrowRight, CircleAlert, ShoppingBag, Store } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

export function SecondHandSellerLoginPage() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/v1/marketplace/seller/login', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim().toLowerCase(), password }) })
      const payload = await response.json().catch(() => ({})) as { error?: { message?: string } }
      if (!response.ok) throw new Error(payload.error?.message ?? 'Sign in failed. Check your details and try again.')
      navigate('/marketplace/seller', { replace: true })
    } catch (issue) {
      setError(issue instanceof TypeError ? 'Could not reach the seller sign-in service.' : issue instanceof Error ? issue.message : 'Sign in failed.')
    } finally { setBusy(false) }
  }
  return <main className="seller-auth-page">
    <Link to="/marketplace" className="seller-auth-brand" aria-label="Second-Hand Marketplace"><ShoppingBag size={42} /><span><strong>SECOND-HAND MARKETPLACE</strong><small>Seller account</small></span></Link>
    <section className="seller-auth-card">
      <div className="seller-auth-card-brand"><img src="/images/matrix-logo-optimized.png" alt="MATRIX" /></div>
      <span className="seller-eyebrow">SECOND-HAND MARKETPLACE SELLER</span>
      <h1>Second-Hand Seller Sign In</h1>
      <p>Sign in to verify and manage your second-hand listings.</p>
      {error && <div className="seller-error" role="alert"><CircleAlert size={16} />{error}</div>}
      <form className="seller-account-form" onSubmit={submit}>
        <label>Email address<input required type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>Password<input required type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        <button className="seller-primary-button" disabled={busy}>{busy ? 'Signing in…' : <>Sign in <ArrowRight size={16} /></>}</button>
      </form>
      <p className="seller-auth-switch">New to selling? <Link to="/marketplace/seller/signup">Create a second-hand seller account</Link></p>
      <footer className="seller-auth-legal"><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link></footer>
    </section>
  </main>
}

export function RentalSellerLoginPage() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/v1/marketplace/rental-seller/login', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim().toLowerCase(), password }) })
      const payload = await response.json().catch(() => ({})) as { error?: { message?: string } }
      if (!response.ok) throw new Error(payload.error?.message ?? 'Sign in failed. Check your rental seller account details.')
      navigate('/rental-shop/seller', { replace: true })
    } catch (issue) {
      setError(issue instanceof TypeError ? 'Could not reach the rental sign-in service.' : issue instanceof Error ? issue.message : 'Sign in failed.')
    } finally { setBusy(false) }
  }
  return <main className="seller-auth-page rental-seller-auth-page">
    <Link to="/" className="seller-auth-brand" aria-label="MATRIX home"><Store size={42} /><span><strong>MATRIX RENTAL SHOPS</strong><small>Rental shop seller access</small></span></Link>
    <section className="seller-auth-card">
      <div className="seller-auth-card-brand"><img src="/images/matrix-logo-optimized.png" alt="MATRIX" /></div>
      <span className="seller-eyebrow">RENTAL SHOP ACCOUNT</span>
      <h1>Rental Shop Sign In</h1>
      <p>Sign in to manage the rental shop assigned to you after approval.</p>
      {error && <div className="seller-error" role="alert"><CircleAlert size={16} />{error}</div>}
      <form className="seller-account-form" onSubmit={submit}>
        <label>Email address<input required type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>Password<input required type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        <button className="seller-primary-button" disabled={busy}>{busy ? 'Signing in…' : <>Sign in <ArrowRight size={16} /></>}</button>
      </form>
      <p className="seller-auth-switch">New applicant? <Link to="/rental-shop/apply">Apply for a rental shop</Link></p>
      <footer className="seller-auth-legal"><Link to="/rental-shop/privacy">Privacy</Link><Link to="/rental-shop/terms">Terms</Link></footer>
    </section>
  </main>
}

export function RentalShopActivationPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [activated, setActivated] = useState(false)
  const token = searchParams.get('token') ?? ''

  async function activate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/v1/marketplace/shop-rental/activate', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, password, confirmPassword }) })
      const payload = await response.json().catch(() => ({})) as { data?: { activated?: boolean }; error?: { message?: string } }
      if (!response.ok || !payload.data?.activated) throw new Error(payload.error?.message ?? 'Rental shop activation failed.')
      setActivated(true)
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Rental shop activation failed.')
    } finally { setBusy(false) }
  }

  return <main className="seller-auth-page rental-seller-auth-page"><Link to="/" className="seller-auth-brand" aria-label="MATRIX home"><Store size={42} /><span><strong>MATRIX RENTAL SHOPS</strong><small>Rental seller account setup</small></span></Link><section className="seller-auth-card"><span className="seller-eyebrow">RENTAL SHOP ACTIVATION</span><h1>{activated ? 'Your rental account is ready' : 'Set your password'}</h1>{activated ? <><p>Your approved rental seller account is ready.</p><button className="seller-primary-button" type="button" onClick={() => navigate('/rental-shop/signin')}>Open rental sign in</button></> : <form className="seller-account-form" onSubmit={activate}><label>Password<input required type="password" minLength={12} maxLength={128} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label><label>Confirm password<input required type="password" minLength={12} maxLength={128} autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>{error && <div className="seller-error" role="alert"><CircleAlert size={16} />{error}</div>}<button className="seller-primary-button" type="submit" disabled={busy || !token}>{busy ? 'Activating…' : 'Activate rental account'}</button></form>}</section></main>
}