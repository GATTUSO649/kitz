import { useState, type FormEvent } from 'react'
import { ArrowLeft, Building2, Eye, EyeOff, LockKeyhole, Mail, MapPin, Phone, UserRound } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { marketplaceFetch } from './api'
import { SiteImage } from './SiteImages'

export function MatrixLoginPage() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const response = await marketplaceFetch('/api/v1/matrix/auth/login', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })
      const payload = await response.json().catch(() => ({})) as { error?: { message?: string } }
      if (!response.ok) throw new Error(payload.error?.message ?? 'Login failed.')
      const meResponse = await marketplaceFetch('/api/v1/matrix/auth/me', { credentials: 'include' })
      const mePayload = await meResponse.json().catch(() => ({})) as { data?: { role?: string } }
      const role = mePayload.data?.role
      navigate(['manager', 'cashier', 'technical_staff', 'customer_support', 'staff'].includes(role ?? '') ? '/matrix-staff' : '/matrix-portal')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Login failed.')
    } finally { setBusy(false) }
  }

  return <main className="matrix-auth-page">
    <section className="matrix-auth-panel">
      <Link className="matrix-auth-back" to="/mikrotik-management"><ArrowLeft size={16} /> Back to MATRIX PLATFORM</Link>
      <div className="matrix-auth-brand"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /><span>Welcome back</span></div>
      <h1>Sign in to your business</h1>
      <p>Manage routers, hotspot packages, customers and internet revenue.</p>
      {error && <div className="matrix-auth-error" role="alert">{error}</div>}
      <form onSubmit={submit}>
        <label>Email address<span><Mail size={16} /><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required autoComplete="email" placeholder="owner@business.co.ke" /></span></label>
        <label>Password<span><LockKeyhole size={16} /><input type={showPassword ? 'text' : 'password'} value={password} onChange={(event) => setPassword(event.target.value)} required autoComplete="current-password" placeholder="Enter your password" /><button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button></span></label>
        <button className="matrix-auth-submit" type="submit" disabled={busy}>{busy ? 'Signing in...' : 'Sign in'}</button>
      </form>
      <div className="matrix-auth-switch">New to MATRIX PLATFORM? <Link to="/matrix-register">Create account</Link></div>
    </section>
  </main>
}

export function MatrixRegisterPage() {
  const navigate = useNavigate()
  const [form, setForm] = useState({ businessName: '', businessType: '', ownerName: '', email: '', phone: '', country: 'Kenya', county: '', town: '', password: '', confirmPassword: '' })
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function update(field: keyof typeof form, value: string) { setForm((current) => ({ ...current, [field]: value })) }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const response = await marketplaceFetch('/api/v1/matrix/auth/register', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) })
      const payload = await response.json().catch(() => ({})) as { error?: { message?: string } }
      if (!response.ok) throw new Error(payload.error?.message ?? 'Registration failed.')
      navigate('/matrix-portal')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Registration failed.')
    } finally { setBusy(false) }
  }

  return <main className="matrix-auth-page matrix-register-page">
    <section className="matrix-auth-panel">
      <Link className="matrix-auth-back" to="/mikrotik-management"><ArrowLeft size={16} /> Back to MATRIX PLATFORM</Link>
      <div className="matrix-auth-brand"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /><span>Create your account</span></div>
      <h1>Register your Wi-Fi business</h1>
      <p>Create an owner account and start setting up your internet locations.</p>
      {error && <div className="matrix-auth-error" role="alert">{error}</div>}
      <form onSubmit={submit}>
        <div className="matrix-auth-grid">
          <label>Business name<span><Building2 size={16} /><input value={form.businessName} onChange={(event) => update('businessName', event.target.value)} required placeholder="Machakos Networks" /></span></label>
          <label>Business type<span><Building2 size={16} /><input value={form.businessType} onChange={(event) => update('businessType', event.target.value)} required placeholder="Internet café / Hotel / Estate" /></span></label>
          <label>Owner name<span><UserRound size={16} /><input value={form.ownerName} onChange={(event) => update('ownerName', event.target.value)} required placeholder="Full name" /></span></label>
          <label>Email address<span><Mail size={16} /><input type="email" value={form.email} onChange={(event) => update('email', event.target.value)} required placeholder="owner@business.co.ke" /></span></label>
          <label>Phone number<span><Phone size={16} /><input value={form.phone} onChange={(event) => update('phone', event.target.value)} required placeholder="0712 345 678" /></span></label>
          <label>Country<span><MapPin size={16} /><input value={form.country} onChange={(event) => update('country', event.target.value)} required /></span></label>
          <label>County<span><MapPin size={16} /><input value={form.county} onChange={(event) => update('county', event.target.value)} required placeholder="Machakos" /></span></label>
          <label>Town<span><MapPin size={16} /><input value={form.town} onChange={(event) => update('town', event.target.value)} required placeholder="Machakos Town" /></span></label>
        </div>
        <div className="matrix-auth-grid">
          <label>Password<span><LockKeyhole size={16} /><input type={showPassword ? 'text' : 'password'} value={form.password} onChange={(event) => update('password', event.target.value)} required minLength={12} placeholder="At least 12 characters" /><button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={16} /> : <Eye size={16} />}</button></span></label>
          <label>Confirm password<span><LockKeyhole size={16} /><input type={showPassword ? 'text' : 'password'} value={form.confirmPassword} onChange={(event) => update('confirmPassword', event.target.value)} required minLength={12} placeholder="Repeat password" /></span></label>
        </div>
        <button className="matrix-auth-submit" type="submit" disabled={busy}>{busy ? 'Creating account...' : 'Create account'}</button>
      </form>
      <div className="matrix-auth-switch">Already registered? <Link to="/matrix-login">Sign in</Link></div>
    </section>
  </main>
}
