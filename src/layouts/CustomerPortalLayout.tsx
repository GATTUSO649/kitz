import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Bell, ChevronDown, CircleHelp, Heart, Home, LogOut, MapPin, Menu, Package, PanelLeftClose, PanelLeftOpen, Search, Settings, ShieldCheck, ShoppingCart, Trophy, UserRound, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'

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
  const navigate = useNavigate()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const [search, setSearch] = useState('')
  const portalRoute = currentPath.startsWith('/account/marketplace')
    ? 'marketplace'
    : currentPath === '/account/dashboard' || currentPath === '/account'
      ? 'dashboard'
      : currentPath.includes('/track-order/')
        ? 'order-tracking'
        : /^\/account\/orders(?:\/|$)/.test(currentPath)
          ? 'orders'
          : currentPath.split('/')[2]?.replace(/[^a-z0-9-]/g, '') || 'dashboard'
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
  return <div className={`${sidebarCollapsed ? 'portal-shell is-collapsed' : 'portal-shell'} portal-route-${portalRoute}`}>
    {drawerOpen && <button className="portal-drawer-scrim" type="button" aria-label="Close customer navigation" onClick={() => setDrawerOpen(false)} />}
    <aside className={drawerOpen ? 'portal-sidebar is-open' : 'portal-sidebar'}>
      <button className="portal-sidebar-collapse" type="button" aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}>{sidebarCollapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}</button>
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
        <nav className="portal-market-nav" aria-label="Marketplace navigation">
          <Link to="/account/dashboard" aria-current={currentPath === '/account/dashboard' ? 'page' : undefined}><Home size={14} /> Home</Link>
          <Link to="/account/marketplace" aria-current={portalRoute === 'marketplace' ? 'page' : undefined}><Trophy size={14} /> Football Kits</Link>
          <Link to="/account/marketplace?sort=newest"><Package size={14} /> Recently Added</Link>
          <Link to="/account/marketplace?sort=featured"><span aria-hidden="true">✦</span> Featured</Link>
        </nav>
        <form className="portal-header-search" role="search" onSubmit={(event) => { event.preventDefault(); const query = search.trim(); if (query) navigate(`/account/marketplace?q=${encodeURIComponent(query)}`) }}><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Search products" placeholder="Search for products…" /><button type="submit" aria-label="Search"><Search size={15} /></button></form>
        <div className="portal-topbar-actions">
          <Link to="/account/wishlist" className="portal-wishlist-link" aria-label="Wishlist" title="Wishlist"><Heart size={17} /></Link>
          <Link to="/account/cart" className="portal-cart-link" aria-label={`Shopping cart, ${itemCount} ${itemCount === 1 ? 'item' : 'items'}`} title="Shopping cart"><ShoppingCart size={17} /><span className="portal-cart-count">{itemCount}</span></Link>
          <Link to="/account/notifications" className="portal-notification-link" aria-label="Notifications" title="Notifications"><Bell size={17} /></Link>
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
