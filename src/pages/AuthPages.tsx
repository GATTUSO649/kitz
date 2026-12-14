import { useState, type FormEvent } from 'react'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { MatrixLoginLogoBand } from '../components/MatrixLoginLogoBand'

export function CustomerAuthForm({
  mode,
  busy,
  error,
  fieldErrors,
  onFieldChange,
  registered,
  sessionExpired,
  email,
  returnTo,
  onSubmit,
}: {
  mode: 'login' | 'register'
  busy: boolean
  error: string
  fieldErrors: Partial<Record<'fullName' | 'email' | 'password' | 'passwordConfirmation' | 'acceptedTerms', string>>
  onFieldChange: (field: 'fullName' | 'email' | 'password' | 'passwordConfirmation' | 'acceptedTerms') => void
  registered: boolean
  sessionExpired: boolean
  email: string
  returnTo: string
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}) {
  const navigate = useNavigate()
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmation, setShowConfirmation] = useState(false)
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [transitionPhase, setTransitionPhase] = useState<'cover' | 'reveal' | null>(null)
  const isRegister = mode === 'register'
  const authQuery = returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ''
  const targetModePath = isRegister ? `/login${authQuery}` : `/signup${authQuery}`
  const transitionDurationMs = 620

  function switchMode(event: React.MouseEvent<HTMLAnchorElement>) {
    event.preventDefault()
    if (transitionPhase) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      navigate(targetModePath)
      return
    }
    setTransitionPhase('cover')
    window.setTimeout(() => {
      navigate(targetModePath)
      setTransitionPhase('reveal')
      window.setTimeout(() => setTransitionPhase(null), transitionDurationMs)
    }, transitionDurationMs)
  }

  return <form className={`auth-card auth-card-split auth-card-${mode}${transitionPhase ? ' is-transitioning' : ''}`} data-transition-phase={transitionPhase ?? undefined} onSubmit={onSubmit} noValidate>
    <div className={`auth-card-fields auth-card-fields-${mode} matrix-login-card`}>
    <MatrixLoginLogoBand />
    <span className="auth-kicker">{isRegister ? 'CREATE ACCOUNT' : 'MEMBER SIGN IN'}</span>
    <h1>{isRegister ? 'Create your account.' : 'Sign in to your account.'}</h1>
    <p className="auth-description">{isRegister ? 'Add your details to get started.' : 'Sign in to continue to your account.'}</p>
    {sessionExpired && !isRegister && <p className="auth-feedback" role="status">Your session has expired. Please sign in again to continue.</p>}
    {registered && !isRegister && <p className="auth-feedback success" role="status">If this address can be registered, continue with the sign-in or verification steps provided. If you already have an account, use password reset.</p>}
    {isRegister && <label>Full name<input autoComplete="name" name="fullName" required minLength={2} maxLength={160} aria-invalid={Boolean(fieldErrors.fullName)} aria-describedby={fieldErrors.fullName ? 'auth-full-name-error' : undefined} onChange={() => onFieldChange('fullName')} />{fieldErrors.fullName && <small className="auth-field-error" id="auth-full-name-error">{fieldErrors.fullName}</small>}</label>}
    <label>Email address<input autoComplete="email" name="email" type="email" required maxLength={254} defaultValue={email} aria-invalid={Boolean(fieldErrors.email)} aria-describedby={fieldErrors.email ? 'auth-email-error' : undefined} onChange={() => onFieldChange('email')} />{fieldErrors.email && <small className="auth-field-error" id="auth-email-error">{fieldErrors.email}</small>}</label>
    <label className="auth-password-field">Password<span className="auth-password-control"><input autoComplete={isRegister ? 'new-password' : 'current-password'} name="password" type={showPassword ? 'text' : 'password'} required minLength={isRegister ? 8 : 1} maxLength={128} aria-invalid={Boolean(fieldErrors.password)} aria-describedby={fieldErrors.password ? 'auth-password-error' : undefined} onChange={() => onFieldChange('password')} /><button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button></span>{fieldErrors.password && <small className="auth-field-error" id="auth-password-error">{fieldErrors.password}</small>}</label>
    {!isRegister && <div className="auth-forgot-row"><Link to="/forgot-password">Forgot password?</Link></div>}
    {isRegister && <label className="auth-password-field">Confirm password<span className="auth-password-control"><input autoComplete="new-password" name="passwordConfirmation" type={showConfirmation ? 'text' : 'password'} required minLength={8} maxLength={128} aria-invalid={Boolean(fieldErrors.passwordConfirmation)} aria-describedby={fieldErrors.passwordConfirmation ? 'auth-password-confirmation-error' : undefined} onChange={() => onFieldChange('passwordConfirmation')} /><button type="button" aria-label={showConfirmation ? 'Hide confirmation password' : 'Show confirmation password'} aria-pressed={showConfirmation} onClick={() => setShowConfirmation((visible) => !visible)}>{showConfirmation ? <EyeOff size={17} /> : <Eye size={17} />}</button></span>{fieldErrors.passwordConfirmation && <small className="auth-field-error" id="auth-password-confirmation-error">{fieldErrors.passwordConfirmation}</small>}</label>}
    {isRegister && <label className="auth-terms-consent"><input name="acceptedTerms" type="checkbox" required checked={acceptedTerms} aria-invalid={Boolean(fieldErrors.acceptedTerms)} aria-describedby={fieldErrors.acceptedTerms ? 'auth-accepted-terms-error' : undefined} onChange={(event) => { setAcceptedTerms(event.target.checked); onFieldChange('acceptedTerms') }} /><span>I agree to the <Link to="/terms">Terms and Conditions</Link> and <Link to="/privacy">Privacy Statement</Link>.</span>{fieldErrors.acceptedTerms && <small className="auth-field-error" id="auth-accepted-terms-error">{fieldErrors.acceptedTerms}</small>}</label>}
    {error && <p className="auth-feedback" role="alert">{error}</p>}
    <button className="button button-green auth-submit" type="submit" disabled={busy}>{busy ? 'Please wait…' : isRegister ? 'Create account' : 'Sign in'} <ArrowRight size={16} /></button>
    <p className="auth-switch">{isRegister ? 'Already have an account?' : 'New to MATRIX?'} <Link to={targetModePath} onClick={switchMode}>{isRegister ? 'Sign in' : 'Create account'}</Link></p>
    </div>
  </form>
}

export function CustomerAuthInfoPage({ kind }: { kind: 'forgot' | 'reset' | 'verify' }) {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const token = searchParams.get('token') ?? ''
  const email = searchParams.get('email') ?? ''

  async function submitForgotPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') ?? '').trim()
    if (!email) {
      setError('Enter the email address tied to your account.')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/v1/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      const result = await response.json().catch(() => null) as { data?: { emailSent?: boolean }; error?: { message?: string } } | null
      if (!response.ok) throw new Error(result?.error?.message ?? 'We could not send the password-reset email.')
      setNotice('If an account matches the information provided, you\'ll receive instructions to reset your password.')
    } catch (caughtError) {
      setError(caughtError instanceof TypeError ? 'We couldn\'t connect to the server. Please check your connection and try again.' : caughtError instanceof Error ? caughtError.message : 'Password recovery is temporarily unavailable.')
    } finally {
      setBusy(false)
    }
  }

  async function submitResetPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const password = String(form.get('password') ?? '')
    const passwordConfirmation = String(form.get('passwordConfirmation') ?? '')
    if (!token) {
      setError('This reset link is missing a valid token.')
      return
    }
    if (password.length < 14 || new TextEncoder().encode(password).length > 72 || password !== passwordConfirmation) {
      setError('Use at least 14 characters (72 UTF-8 bytes maximum) and make sure the two entries match.')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/v1/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      })
      const result = await response.json().catch(() => null) as { data?: { passwordReset?: boolean }; error?: { message?: string } } | null
      if (!response.ok) throw new Error(result?.error?.message ?? 'The reset link could not be used.')
      setNotice('Your password has been updated successfully. You can now sign in with your new password.')
      window.setTimeout(() => navigate('/login', { replace: true }), 1200)
    } catch (caughtError) {
      setError(caughtError instanceof TypeError ? 'We couldn\'t connect to the server. Please check your connection and try again.' : caughtError instanceof Error ? caughtError.message : 'Password reset failed.')
    } finally {
      setBusy(false)
    }
  }

  async function requestVerificationEmail() {
    if (!email) {
      setError('The registration email address is missing.')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/v1/auth/request-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      if (!response.ok) throw new Error('The verification email could not be requested.')
      setNotice('If this address belongs to a pending account, a verification link will be sent.')
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : 'The verification email could not be requested.')
    } finally {
      setBusy(false)
    }
  }

  async function handleVerifyEmail() {
    if (!token) {
      setError('This verification link is missing a token.')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/v1/auth/verify-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      })
      const result = await response.json().catch(() => null) as { data?: { verified?: boolean }; error?: { message?: string } } | null
      if (!response.ok) throw new Error(result?.error?.message ?? 'Email verification failed.')
      setNotice('Your email address has been verified successfully.')
    } catch (caughtError) {
      setError(caughtError instanceof TypeError ? 'We couldn\'t connect to the server. Please check your connection and try again.' : caughtError instanceof Error ? caughtError.message : 'Email verification failed.')
    } finally {
      setBusy(false)
    }
  }

  if (kind === 'forgot') {
    return <section className="auth-card auth-info-card">
      <img className="auth-card-logo" src="/matrix-full-logo.png" alt="MATRIX" />
      <span className="auth-kicker">PASSWORD RECOVERY</span>
      <h1>Reset your password.</h1>
      <form onSubmit={submitForgotPassword} className="auth-inline-form" noValidate>
        <label>Email address<input name="email" type="email" autoComplete="email" required /></label>
        {notice && <p className="auth-feedback success" role="status">{notice}</p>}
        {error && <p className="auth-feedback" role="alert">{error}</p>}
        <button className="button button-green auth-submit" type="submit" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
      </form>
      <Link className="button button-secondary auth-submit" to="/login">Back to sign in <ArrowRight size={16} /></Link>
    </section>
  }

  if (kind === 'reset') {
    return <section className="auth-card auth-info-card">
      <img className="auth-card-logo" src="/matrix-full-logo.png" alt="MATRIX" />
      <span className="auth-kicker">PASSWORD RECOVERY</span>
      <h1>Choose a new password.</h1>
      <form onSubmit={submitResetPassword} className="auth-inline-form" noValidate>
        <label>New password<input name="password" type="password" autoComplete="new-password" minLength={14} required /></label>
        <label>Confirm password<input name="passwordConfirmation" type="password" autoComplete="new-password" minLength={14} required /></label>
        {notice && <p className="auth-feedback success" role="status">{notice}</p>}
        {error && <p className="auth-feedback" role="alert">{error}</p>}
        <button className="button button-green auth-submit" type="submit" disabled={busy}>{busy ? 'Updating…' : 'Reset password'}</button>
      </form>
      <Link className="button button-secondary auth-submit" to="/login">Back to sign in <ArrowRight size={16} /></Link>
    </section>
  }

  return <section className="auth-card auth-info-card matrix-login-card">
    <MatrixLoginLogoBand />
    <span className="auth-kicker">EMAIL VERIFICATION</span>
    <h1>{notice ? (token ? 'Email verified.' : 'Check your email.') : token ? 'Verify your email.' : 'Check your email.'}</h1>
    <p className="auth-description">{notice || (token ? 'Use the secure link in your email to confirm your account and continue using the customer portal.' : 'A verification link was sent when your account was created. Open it to verify your email before signing in.')}</p>
    {!notice && token && <button className="button button-green auth-submit" type="button" onClick={handleVerifyEmail} disabled={busy}>{busy ? 'Verifying…' : 'Verify email'}</button>}
    {!token && <button className="button button-green auth-submit" type="button" onClick={() => void requestVerificationEmail()} disabled={busy || !email}>{busy ? 'Requesting…' : 'Resend verification email'}</button>}
    {error && <p className="auth-feedback" role="alert">{error}</p>}
    <Link className="button button-secondary auth-submit" to="/login">Back to sign in <ArrowRight size={16} /></Link>
  </section>
}
