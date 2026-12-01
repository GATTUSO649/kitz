import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, CircleHelp, Heart, Home, LogOut, MapPin, Menu, Package, Settings, ShieldCheck, ShoppingCart, Trophy, UserRound, X } from 'lucide-react'
import { Link } from 'react-router-dom'

type Customer = { id: number; email: string; fullName: string }

const sections = [
  { label: 'SHOPPING', items: [
    { to: '/account/dashboard', label: 'Dashboard', Icon: Home },
    { to: '/account/marketplace', label: 'Marketplace', Icon: Trophy },
    { to: '/account/cart', label: 'Shopping Bag', Icon: ShoppingCart },
    { to: '/account/orders', label: 'My Orders', Icon: Package },
    { to: '/account/wishlist', label: 'My Wishlist', Icon: Heart },
  ] },
  { label: 'MY ACCOUNT', items: [
    { to: '/account/profile', label: 'Personal Information', Icon: UserRound },
    { to: '/account/addresses', label: 'Delivery Addresses', Icon: MapPin },
    { to: '/account/security', label: 'Security', Icon: ShieldCheck },
    { to: '/account/settings', label: 'Account Settings', Icon: Settings },
  ] },
  { label: 'SUPPORT', items: [
    { to: '/account/support', label: 'Help and support', Icon: CircleHelp },
  ] },
] as const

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
  const [drawerOpen, setDrawerOpen] = useState(false)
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

  return <div className="portal-shell">
    {drawerOpen && <button className="portal-drawer-scrim" type="button" aria-label="Close customer navigation" onClick={() => setDrawerOpen(false)} />}
    <aside className={drawerOpen ? 'portal-sidebar is-open' : 'portal-sidebar'}>
      <Link to="/account/dashboard" className="portal-sidebar-brand" aria-label="MATRIX customer portal" onClick={() => setDrawerOpen(false)}><img src="/matrix-full-logo.png" alt="MATRIX" /><small>PORTAL</small></Link>
      <nav aria-label="Customer portal">
        {sections.map(({ label, items }) => <section className="portal-nav-group" key={label}>
          <h2>{label}</h2>
          {items.map(({ to, label: itemLabel, Icon }) => {
            const active = currentPath === to
              || (to === '/account/orders' && /^\/account\/(?:orders|track-order)\//.test(currentPath))
              || (to === '/account/marketplace' && /^\/account\/marketplace(?:\/|$)/.test(currentPath))
            return <Link key={to} to={to} aria-current={active ? 'page' : undefined} className={active ? 'active' : ''} onClick={() => setDrawerOpen(false)}><Icon size={17} /><span>{itemLabel}</span></Link>
          })}
        </section>)}
      </nav>
      <Link className="portal-continue-shopping" to="/account/marketplace" onClick={() => setDrawerOpen(false)}>Explore Marketplace <span aria-hidden="true">↗</span></Link>
      <div className="portal-sidebar-identity"><span className="portal-avatar" aria-hidden="true">{initials}</span><span><strong>{user.fullName}</strong><small>{user.email}</small></span><button type="button" aria-label="Sign out" title="Sign out" onClick={onSignOut}><LogOut size={16} /></button></div>
    </aside>
    <div className="portal-workspace">
      <header className="portal-topbar">
        <button type="button" className="portal-menu-toggle" aria-label={drawerOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={drawerOpen} onClick={() => setDrawerOpen((open) => !open)}>{drawerOpen ? <X size={20} /> : <Menu size={20} />}</button>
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
