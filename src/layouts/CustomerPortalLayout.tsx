import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, CircleHelp, LogOut, ShoppingCart, UserRound } from 'lucide-react'
import { Link } from 'react-router-dom'

type Customer = { id: number; email: string; fullName: string }

export function CustomerPortalLayout({
  currentPath,
  user,
  itemCount,
  onSignOut,
  onSessionExpired,
  children,
}: {
  currentPath: string
  user: Customer
  itemCount: number
  onSignOut: () => void
  onSessionExpired: () => void
  children: ReactNode
}) {
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const sessionExpiredHandler = useRef(onSessionExpired)
  useEffect(() => { sessionExpiredHandler.current = onSessionExpired }, [onSessionExpired])
  const initials = user.fullName.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()
  const sessionQuery = useQuery({
    queryKey: ['customer-session-check', user.id],
    queryFn: async () => {
      const response = await fetch('/api/v1/auth/me')
      if (response.status === 401) throw Object.assign(new Error('Your session has expired.'), { code: 'UNAUTHENTICATED' })
      if (!response.ok) throw new Error('Account services are temporarily unavailable.')
      return true
    },
    retry: false,
    refetchInterval: 30_000,
  })
  useEffect(() => {
    if ((sessionQuery.error as Error & { code?: string } | null)?.code === 'UNAUTHENTICATED') sessionExpiredHandler.current()
  }, [sessionQuery.error])
  useEffect(() => {
    let lastRenewal = 0
    let expired = false
    const renewOnActivity = () => {
      if (expired || document.visibilityState !== 'visible' || Date.now() - lastRenewal < 30_000) return
      lastRenewal = Date.now()
      void fetch('/api/v1/auth/session/activity', { method: 'POST' }).then((response) => {
        if (response.status === 401 && !expired) {
          expired = true
          sessionExpiredHandler.current()
        }
      }).catch(() => undefined)
    }
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'wheel', 'touchstart']
    events.forEach((eventName) => window.addEventListener(eventName, renewOnActivity, { passive: true }))
    return () => events.forEach((eventName) => window.removeEventListener(eventName, renewOnActivity))
  }, [user.id])
  const marketHubOrigin = (import.meta.env.VITE_MARKETHUB_ORIGIN || (import.meta.env.DEV ? 'http://127.0.0.1:5178' : '')).replace(/\/+$/, '')
  const sellUrl = marketHubOrigin ? `${marketHubOrigin}/marketplace/seller/login` : '/account/marketplace'

  return <div className="portal-shell portal-shell-minimal">
    <div className="portal-workspace">
      <header className="portal-topbar">
        <Link to="/account/dashboard" className="portal-topbar-title" aria-label="MATRIX customer portal"><img src="/matrix-full-logo.png" alt="MATRIX" /></Link>
        <div className="portal-topbar-actions">
          <a className="portal-sell-item" href={sellUrl} aria-label="Sell item">+ Sell Item</a>
          <Link to="/account/cart" className="portal-cart-link" aria-label={`Shopping cart, ${itemCount} ${itemCount === 1 ? 'item' : 'items'}`} title="Shopping cart"><ShoppingCart size={17} /><span className="portal-cart-count">{itemCount}</span></Link>
          <Link to="/account/support" aria-label="Help and support" title="Help and support"><CircleHelp size={17} /></Link>
          <div className="portal-account-menu">
            <button type="button" aria-label="Customer account menu" aria-expanded={accountMenuOpen} onClick={() => setAccountMenuOpen((open) => !open)}><span className="portal-avatar">{initials}</span><ChevronDown size={14} /></button>
            {accountMenuOpen && <div className="portal-account-dropdown"><strong>{user.fullName}</strong><small>{user.email}</small><Link to="/account/profile" onClick={() => setAccountMenuOpen(false)}><UserRound size={15} /> Personal information</Link><button type="button" onClick={onSignOut}><LogOut size={15} /> Sign out</button></div>}
          </div>
        </div>
      </header>
      <main className="portal-main">{children}</main>
      <footer className="portal-footer"><span className="portal-footer-brand"><img src="/matrix-full-logo.png" alt="MATRIX" /> Customer Portal</span><Link to="/account/marketplace">Continue Shopping <span aria-hidden="true">↗</span></Link></footer>
    </div>
  </div>
}
