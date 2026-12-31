import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Activity, ArrowRight, BadgeCheck, BadgeDollarSign, Box, Check, ChevronDown, CircleAlert, Clock3, Crown, CreditCard, Eye, EyeOff, LayoutDashboard, LockKeyhole, LogOut, LogIn, Mail, MapPin, MessageSquareText, Package, Plus, Settings, ShieldCheck, ShoppingBag, Store, Tag, Tags, Trash2, UserRound } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { marketplaceFetch } from './api'
import { SiteImage } from './SiteImages'
import { MatrixLoginLogoBand } from './components/MatrixLoginLogoBand'

type AdminUser = { id: string; email: string; role: string; permissions: string[] }
type Listing = { reference: string; slug: string; title: string; description?: string; condition?: string; status: string; priceKes: number; createdAt: string; publishedAt?: string | null; category: string; county: string; town: string; sellerName?: string; sellerEmail?: string }
type MarketplaceSellerAccount = { id: string; email: string; status: 'pending' | 'active' | 'suspended'; emailVerifiedAt: string | null; createdAt: string; sellerId: string | null; sellerName: string | null; phone: string | null; whatsapp?: string | null; subcounty?: string | null; town: string | null; area?: string | null; county: string | null; listingCount: number; completedSales: number }
type RentalApplication = { id: string; applicationReference: string; sellerAccountId?: string | null; fullName: string; email: string; phone: string; county: string; town: string; businessName: string; businessCategory: string; preferredShopName: string; preferredPlanCode: string; status: 'draft' | 'submitted' | 'under_review' | 'additional_info_required' | 'approved' | 'rejected' | 'withdrawn'; createdAt: string }
type PhysicalRentalUnit = { id: string; unitNumber: string; name: string; building: string; market: string; town: string; exactLocation: string; floor: string | null; sizeSqm: number | null; monthlyRentKes: number; securityDepositKes: number; status: string }
type ShopAccount = { id: string; name: string; slug: string; status: string; createdAt: string; accountEmail: string; accountStatus: string; emailVerifiedAt: string | null; sellerName: string | null; phone: string | null; county: string | null; town: string | null; subscription: { status: string; startsAt: string | null; expiresAt: string | null; planName: string; monthlyPriceKes: number; listingAllowance: number } | null }

type Category = { id: string; name: string; slug: string; active: boolean; sortOrder: number }
type Payment = { reference: string; transactionId: string; merchantRequestId: string; checkoutRequestId: string | null; purpose: string; amountKes: number; currency: string; status: string; phone: string; createdAt: string; updatedAt: string; stkPushSubmittedAt: string | null; stkPushResponseAt: string | null; callbackReceivedAt: string | null; verificationCompletedAt: string | null; finalizedAt: string | null; providerResponseCode: string | null; providerResponseDescription: string | null; failureCategory: string | null; failureReason: string | null; providerReceipt: string | null; transactionAt: string | null; verifiedAt: string | null; listingReference: string | null }
type PaymentPagination = { page: number; limit: number; total: number; hasMore: boolean }
type BuyerRecord = { phone: string; email: string | null; lastPaymentAt: string | null; unlockCount: number }
type ActivityRecord = { id: string; action: string; resourceType: string; resourceId: string | null; adminEmail: string | null; createdAt: string }
type NotificationRecord = { id: string; kind: string; status: string; providerReference: string | null; sellerName: string | null; createdAt: string; sentAt: string | null }
type EmailRecord = { id: string; eventKey: string; kind: string; recipientEmail: string; status: string; attempts: number; nextAttemptAt: string; providerMessageId: string | null; lastErrorCode: string | null; createdAt: string; sentAt: string | null }
type EmailConsole = { emails: EmailRecord[]; summary: { total: number; statuses: { status: string; total: number }[]; frequentKinds: { kind: string; total: number }[] }; provider: { provider: string; configured: boolean; code: string | null } }
type RevenueRecord = { day: string; purpose: string; transactionCount: number; revenueKes: number }
type MarketplaceAnalytics = {
  dailyViews: { day: string; views: number }[]
  topListings: { reference: string; title: string; status: string; views: number }[]
  listingTrends: { day: string; listings: number }[]
  sellerTrends: { day: string; sellers: number }[]
  salesTrends: { day: string; sales: number }[]
  categoryDistribution: { category: string; total: number }[]
  approvalStatistics: { status: string; total: number }[]
  sellerPerformance: { sellerId: string; sellerName: string; listings: number; sold: number; views: number }[]
}
type PaymentSummary = { transactions: number; states: { status: string; transactions: number }[]; confirmedRevenueKes: number; revenueByPurpose: { purpose: string; transactions: number; revenueKes: number }[] }
type PaymentEvent = { kind: string; at: string; outcome?: string; status?: string; metadata?: Record<string, unknown> }
type PaymentDetail = Payment & { merchantRequestId: string; checkoutRequestId: string | null; callbackReceived: boolean; reconciliationRequired: boolean; events: PaymentEvent[] }
type ListingReport = { id: string; reference: string; title: string; reason: string; details: string | null; reporterEmail: string | null; status: string; createdAt: string }
type FeePriceBand = { minPriceKes: number; maxPriceKes: number | null; feeKes: number | null }
type FeeSettings = { publication: FeePriceBand[]; contactUnlock: FeePriceBand[]; listingExpiryDays: number }
type FooterSocialSettings = { facebookUrl: string; instagramUrl: string; tiktokUrl: string; xUrl: string; youtubeUrl: string; telegramUrl: string; whatsappPhone: string; contactEmail: string; contactPhone: string }
type Dashboard = { listings: { total: number; published: number; pendingPayment: number; sold: number; expired: number; suspended: number }; payments: { successful: number; failed: number; pending: number; ambiguous: number }; sellers: { total: number; active: number; suspended: number; pending: number }; enquiries: { completed: number }; reports: { open: number }; revenueKes?: { publication: number; contactUnlock: number }; recentListings: Listing[] }
type RentalDashboard = { shops: { total: number; active: number; suspended: number }; applications: { total: number; pending: number }; tenancies?: { total: number; active: number; expiring: number }; invoices?: { total: number; unpaid: number; overdue: number }; maintenance?: { total: number; open: number }; payments?: { total: number; pending: number; succeeded: number; revenueKes?: number }; units?: { total: number; available: number; occupied: number }; products?: { total: number; published: number; pendingApproval: number; suspended: number }; subscriptions?: { active: number; expired: number }; categories?: { category: string; total: number }[] }
type RentalTenancy = { id: string; tenancyReference: string; status: string; startsAt: string; endsAt: string; monthlyRentKes: number; securityDepositKes: number; unitNumber: string; unitName: string; sellerEmail: string; sellerStatus: string }
type RentalInvoice = { id: string; invoiceReference: string; billingPeriod: string; dueAt: string; amountKes: number; paidKes: number; balanceKes: number; status: string; tenancyReference: string; sellerEmail: string }
type RentalPayment = { id: string; paymentReference: string; amountKes: number; paymentMethod: string; transactionCode: string | null; status: string; verifiedAt: string | null; receiptUrl: string | null; createdAt: string; invoiceReference: string; sellerEmail: string }
type RentalMaintenance = { id: string; requestReference: string; description: string; priority: string; status: string; assignedPersonnel: string | null; repairCostKes: number; resolutionNotes: string | null; createdAt: string; unitNumber: string; unitName: string; sellerEmail: string }
type RentalSubscription = { id: string; shopId: string; planId: string; status: string; billingCycle: string; billingAmountKes: number; startsAt: string | null; expiresAt: string | null; nextRenewalAt: string | null; gracePeriodEndsAt: string | null; autoRenew: boolean; createdAt: string; shopName: string; shopSlug: string; planName: string; listingAllowance: number; sellerEmail: string; phone: string | null }
type RentalSubscriptionPayment = { id: string; paymentReference: string; amountKes: number; billingCycle: string; status: string; transactionCode: string | null; verifiedAt: string | null; callbackReceivedAt: string | null; failureReason: string | null; phone: string | null; merchantRequestId: string | null; checkoutRequestId: string | null; createdAt: string; shopName: string; planName: string; sellerEmail: string }
type SubscriptionOverview = { totals: { sellers: number; free: number; monthly: number; annual: number; pendingPayments: number; expired: number; suspended: number; totalRevenueKes: number; monthRevenueKes: number; upcomingRenewals: number }; charts: { growth: { label: string; value: number }[]; revenue: { label: string; value: number }[]; planDistribution: { name: string; active: boolean; total: number }[] }; recentActivities: { id: string; action: string; resourceId: string | null; createdAt: string }[] }
type RentalPlan = { id: string; code: string; name: string; description: string | null; monthlyPriceKes: number; annualPriceKes: number; listingAllowance: number; imageAllowance: number; features: string[]; freePlan: boolean; recommended: boolean; gracePeriodDays: number; sortOrder: number; active: boolean; createdAt: string; updatedAt: string }
type RentalOwner = { id: string; email: string; status: string; emailVerifiedAt: string | null; createdAt: string; sellerId: string | null; sellerName: string | null; phone: string | null; whatsapp: string | null; town: string | null; county: string | null; shops: { id: string; name: string; slug: string; status: string }[]; assignmentCount: number }
type RentalProduct = { id: string; reference: string; slug: string; title: string; status: string; featured: boolean; priceKes: number; condition: string; createdAt: string; category: string; shopName: string; sellerName: string; imageUrl: string | null }
type RentalRequest = { id: string; reference: string; customerName: string; customerPhone: string; customerEmail: string | null; county: string | null; town: string | null; area: string | null; startAt: string; endAt: string; quantity: number; dailyRateKes: number; estimatedTotalKes: number; status: string; notes: string | null; sellerResponse: string | null; createdAt: string; productTitle: string; shopName: string }
type MarketplaceReview = { id: string; productId: string; title: string; reference: string; customerName: string; rating: number; body: string; status: string; createdAt: string }
const adminApi = '/api/v1/admin/marketplace'
const sectionTitles: Record<string, string> = { dashboard: 'Dashboard', listings: 'Listings', payments: 'All Transactions', buyers: 'Buyers', reports: 'Reports', sellers: 'Sellers', shops: 'Shop Accounts', 'rental-applications': 'Rental Applications', 'physical-shops': 'Physical Shops', tenancies: 'Tenancies', 'rental-invoices': 'Rental Invoices', 'rental-payments': 'Rental Payments', 'rental-maintenance': 'Maintenance', 'rental-plans': 'Rental Plans', 'subscription-management': 'Subscription Management', 'rental-subscriptions': 'Rental Subscriptions', 'rental-subscription-payments': 'Subscription Payments', 'rental-owners': 'Shop Owners', 'rental-products': 'Rental Products', 'rental-requests': 'Rental Requests', 'rental-orders': 'Shop Orders', 'rental-analytics': 'Rental Analytics', reviews: 'Product Reviews', categories: 'Categories', admins: 'Admin Users', settings: 'Settings', revenue: 'Revenue Overview', 'publication-fees': 'Publication Fees', 'contact-unlock-fees': 'Contact Unlock Fees', analytics: 'Marketplace Analytics', 'listing-performance': 'Listing Performance', 'payment-reports': 'Payment Reports', reconciliation: 'M-Pesa Reconciliation', activity: 'Activity Logs', notifications: 'Notifications', 'email-dashboard': 'Email Dashboard', 'email-compose': 'Compose Email', 'email-sent': 'Sent Emails', 'email-failed': 'Failed Emails', 'email-queue': 'Email Queue' }
const matrixAdminUrl = (path: string) => `${window.location.origin}${path}`
const kes = (value: number) => `KSh ${new Intl.NumberFormat('en-KE').format(value)}`
const formatShopNumber = (value: string) => {
  const digits = value.trim().match(/^(?:SHOP-)?(\d+)$/i)?.[1]
  return digits ? `SHOP-${digits.padStart(4, '0')}` : value.trim().toUpperCase()
}
const formatEAT = (value: string | null | undefined) => value ? new Intl.DateTimeFormat('en-KE', { timeZone: 'Africa/Nairobi', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZoneName: 'short' }).format(new Date(value)) : 'Not recorded'

function AdminLineChart({ points, label, color = '#2467df' }: { points: { label: string; value: number }[]; label: string; color?: string }) {
  const width = 720
  const height = 220
  const left = 38
  const right = 12
  const top = 16
  const bottom = 34
  const maximum = Math.max(1, ...points.map((point) => point.value))
  const chartWidth = width - left - right
  const chartHeight = height - top - bottom
  const x = (index: number) => left + (points.length <= 1 ? chartWidth / 2 : index / (points.length - 1) * chartWidth)
  const y = (value: number) => top + chartHeight - value / maximum * chartHeight
  const path = points.map((point, index) => `${index ? 'L' : 'M'} ${x(index)} ${y(point.value)}`).join(' ')
  if (!points.length) return <div className="admin-chart-empty">No recorded data in this period.</div>
  return <div className="admin-line-chart"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}><title>{label}</title>{[0, 1, 2, 3, 4].map((line) => { const lineY = top + chartHeight / 4 * line; return <line key={line} x1={left} x2={width - right} y1={lineY} y2={lineY} className="admin-chart-grid-line" /> })}{points.length > 1 && <path d={path} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />}{points.map((point, index) => { const tickLabel = /^\d{4}-\d{2}/.test(point.label) ? point.label.slice(5) : point.label.length > 9 ? `${point.label.slice(0, 7)}...` : point.label; return <g key={`${point.label}-${index}`}><circle cx={x(index)} cy={y(point.value)} r="4" fill={color}><title>{`${point.label}: ${point.value.toLocaleString('en-KE')}`}</title></circle><text x={x(index)} y={height - 10} textAnchor="middle" className="admin-chart-label">{tickLabel}</text></g> })}</svg></div>
}

function AdminBarChart({ items, label, color = '#2467df' }: { items: { label: string; value: number }[]; label: string; color?: string }) {
  const maximum = Math.max(1, ...items.map((item) => item.value))
  if (!items.length) return <div className="admin-chart-empty">No recorded data in this period.</div>
  return <div className="admin-bar-chart" role="img" aria-label={label}><div className="admin-bar-chart-plot">{items.map((item) => <div className="admin-bar-chart-column" key={item.label}><strong>{item.value.toLocaleString('en-KE')}</strong><span className="admin-bar-track"><i style={{ height: `${Math.max(item.value ? 8 : 0, item.value / maximum * 100)}%`, background: color }} /></span><small title={item.label}>{item.label}</small></div>)}</div></div>
}

function FeePriceBandsEditor({ title, bands, disabled, onChange }: { title: string; bands: FeePriceBand[]; disabled: boolean; onChange: (bands: FeePriceBand[]) => void }) {
  const updateBand = (index: number, patch: Partial<FeePriceBand>) => {
    const updated = bands.map((band, row) => row === index ? { ...band, ...patch } : band)
    if (typeof patch.maxPriceKes === 'number') {
      for (let row = index + 1; row < updated.length; row += 1) {
        const previous = updated[row - 1]!
        if (previous.maxPriceKes === null) break
        updated[row] = { ...updated[row]!, minPriceKes: previous.maxPriceKes + 1 }
      }
    }
    onChange(updated)
  }
  const addBand = () => {
    const last = bands[bands.length - 1]
    if (!last || last.maxPriceKes === null) return
    onChange([...bands, { minPriceKes: last.maxPriceKes + 1, maxPriceKes: null, feeKes: null }])
  }
  const removeLastBand = () => {
    if (bands.length < 2) return
    const previous = bands[bands.length - 2]!
    onChange([...bands.slice(0, -2), { ...previous, maxPriceKes: null }])
  }

  return <section className="fee-bands-editor"><header><h3>{title}</h3><span>Fixed fee in KSh</span></header>{bands.map((band, index) => <div className="fee-band-row" key={`${title}-${index}`}><strong>Band {index + 1}</strong><label>From<input type="number" min="1" max="100000000" value={band.minPriceKes} readOnly /></label><label>To<input type="number" min={band.minPriceKes} max="100000000" placeholder="No limit" value={band.maxPriceKes ?? ''} onChange={(event) => { if (event.target.value || index === bands.length - 1) updateBand(index, { maxPriceKes: event.target.value ? Number(event.target.value) : null }) }} /></label><label>Fee<input type="number" min="0" max="100000" placeholder="Set fee" value={band.feeKes ?? ''} onChange={(event) => updateBand(index, { feeKes: event.target.value === '' ? null : Number(event.target.value) })} /></label>{index === bands.length - 1 && bands.length > 1 && <button className="admin-reconcile is-danger" type="button" disabled={disabled} onClick={removeLastBand}>Remove</button>}</div>)}<button className="admin-reconcile" type="button" disabled={disabled || bands.at(-1)?.maxPriceKes === null} onClick={addBand}>Add price range</button></section>
}

function MarketplaceAdminSidebar({ section, permissions, role, onLogout }: { section: string; permissions: string[]; role?: string; onLogout: () => void }) {
  const isRentalAdmin = role === 'rental_admin' || (!permissions.includes('listings:read') && permissions.includes('support:manage'))
  const portalBase = isRentalAdmin ? '/admin/marketplace/rental/dashboard' : '/admin/marketplace/dashboard'
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('mh-admin-collapsed-groups') ?? '[]') as string[] } catch { return [] }
  })
  useEffect(() => {
    try { localStorage.setItem('mh-admin-collapsed-groups', JSON.stringify(collapsedGroups)) } catch { /* Sidebar preference is nonessential. */ }
  }, [collapsedGroups])
  const link = (target: string, label: string, Icon: typeof LayoutDashboard, href?: string) => <Link className={section === target ? 'active' : ''} to={href ?? `${portalBase}?section=${target}`} key={`${target}-${label}`}><Icon /><span>{label}</span></Link>
  const group = (title: string, items: ReactNode[]) => <div className="admin-nav-group" key={title}><button type="button" aria-expanded={!collapsedGroups.includes(title)} onClick={() => setCollapsedGroups((current) => current.includes(title) ? current.filter((value) => value !== title) : [...current, title])}><span>{title}</span><ChevronDown aria-hidden="true" /></button>{!collapsedGroups.includes(title) && <div>{items}</div>}</div>
  return <aside className="admin-sidebar">
    <Link to={portalBase} className="admin-logo" aria-label={`MATRIX ${isRentalAdmin ? 'rental' : 'marketplace'} administration`}><Tags /><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /><span><small>{isRentalAdmin ? 'Rental Admin' : 'Marketplace Admin'}</small></span></Link>
    <nav aria-label={`${isRentalAdmin ? 'Rental' : 'Marketplace'} administration`}>
      {group('OVERVIEW', [link('dashboard', 'Dashboard', LayoutDashboard)])}
      {isRentalAdmin && group('SHOP MANAGEMENT', [link('shops', 'All Shops', Store), link('physical-shops', 'Physical Shop Slots', Store), link('rental-applications', 'Pending Applications', Store)])}
      {isRentalAdmin && group('SHOP OWNERS', [link('rental-owners', 'All Shop Owners', UserRound), link('rental-applications', 'Owner Verification', ShieldCheck)])}
      {isRentalAdmin && group('RENTAL MANAGEMENT', [link('rental-requests', 'Product Rental Requests', ShoppingBag), link('subscription-management', 'Subscription Management', CreditCard), link('rental-plans', 'Rental Plans', Settings), link('rental-subscriptions', 'Subscriptions', BadgeDollarSign), link('rental-subscription-payments', 'Subscription Payments', CreditCard), link('tenancies', 'Active Rentals', Activity), link('rental-payments', 'Rental Payments', BadgeDollarSign), link('rental-invoices', 'Invoices & Renewals', CreditCard), link('rental-maintenance', 'Maintenance', CircleAlert)])}
      {isRentalAdmin && group('PRODUCT MANAGEMENT', [link('rental-products', 'All Rental Products', Box), link('rental-products', 'Pending Approvals', Clock3, '/admin/marketplace/rental/dashboard?section=rental-products&productStatus=pending_payment'), link('rental-products', 'Suspended / Rejected', CircleAlert, '/admin/marketplace/rental/dashboard?section=rental-products&productStatus=suspended')])}
      {isRentalAdmin && group('SALES MANAGEMENT', [link('rental-orders', 'All Orders', ShoppingBag), link('rental-payments', 'Completed Payments', BadgeDollarSign)])}
      {isRentalAdmin && group('ANALYTICS', [link('rental-analytics', 'Rental Analytics', Activity)])}
      {isRentalAdmin && group('SETTINGS', [link('rental-plans', 'Rental Configuration', Settings)])}
      {!isRentalAdmin && <>
      {group('MARKETPLACE', [
        ...(permissions.includes('listings:read') || permissions.includes('listings:manage') ? [link('listings', 'Listings', Box)] : []),
        ...(permissions.includes('categories:manage') ? [link('categories', 'Categories', Tags)] : []),
        ...(permissions.includes('support:manage') ? [link('sellers', 'Sellers', ShieldCheck), link('buyers', 'Buyers', BadgeDollarSign), link('reviews', 'Product Reviews', BadgeCheck)] : []),
      ])}
      {permissions.includes('finance:read') && group('PAYMENTS', [
        link('payments', 'All Transactions', CreditCard),
        link('payments-successful', 'Successful Payments', CreditCard, '/admin/marketplace/dashboard?section=payments&paymentStatus=succeeded'),
        link('payments-failed', 'Failed Payments', CircleAlert, '/admin/marketplace/dashboard?section=payments&paymentStatus=failed'),
        link('payments-pending', 'Pending Payments', Activity, '/admin/marketplace/dashboard?section=payments&paymentStatus=pending'),
        link('payments-cancelled', 'Cancelled Transactions', CircleAlert, '/admin/marketplace/dashboard?section=payments&paymentStatus=cancelled'),
        link('payments-reversed', 'Reversed Transactions', CircleAlert, '/admin/marketplace/dashboard?section=payments&paymentStatus=reversed'),
        link('reconciliation', 'M-Pesa Reconciliation', Activity),
      ])}
      {permissions.includes('finance:read') && group('FINANCIAL MANAGEMENT', [
        link('revenue', 'Revenue Overview', BadgeDollarSign),
        link('publication-fees', 'Publication Fees', CreditCard),
        link('contact-unlock-fees', 'Contact Unlock Fees', ShieldCheck),
      ])}
      {group('ANALYTICS & REPORTS', [
        ...(permissions.includes('dashboard:read') ? [link('analytics', 'Marketplace Analytics', Activity), link('listing-performance', 'Listing Performance', Eye)] : []),
        ...(permissions.includes('finance:read') ? [link('payment-reports', 'Payment Reports', CreditCard)] : []),
      ])}
      {group('ADMINISTRATION', [
        ...(permissions.includes('admins:manage') ? [link('admins', 'Admin Users', ShieldCheck), link('activity', 'Activity Logs', Activity), link('notifications', 'Notifications', CircleAlert)] : []),
        ...(permissions.includes('settings:manage') ? [link('settings', 'Settings', Settings)] : []),
      ])}
      {permissions.includes('admins:manage') && group('EMAIL MANAGEMENT', [
        link('email-dashboard', 'Email Dashboard', Mail),
        link('email-compose', 'Compose Email', Plus),
        link('email-sent', 'Sent Emails', Mail),
        link('email-failed', 'Failed Emails', CircleAlert),
        link('email-queue', 'Email Queue', Activity),
      ])}
      </>}
    </nav>
    <div className="admin-sidebar-bottom"><span><ShieldCheck /><span><b>{isRentalAdmin ? 'Rental operations only' : 'Marketplace only'}</b><small>MATRIX marketplace access</small></span></span><button type="button" onClick={onLogout}><LogOut />Sign out</button></div>
  </aside>
}

function SubscriptionManagementView({ overview, plans, subscriptions, payments, tab, setTab, busy, onAction, onDeletePlan, onTogglePlan, onUpdatePlan, onSaveSettings }: { overview: SubscriptionOverview | null; plans: RentalPlan[]; subscriptions: RentalSubscription[]; payments: RentalSubscriptionPayment[]; tab: 'overview' | 'plans' | 'sellers' | 'payments' | 'renewals' | 'settings'; setTab: (tab: 'overview' | 'plans' | 'sellers' | 'payments' | 'renewals' | 'settings') => void; busy: boolean; onAction: (subscription: RentalSubscription, action: 'activate' | 'suspend' | 'cancel' | 'extend' | 'change-plan' | 'complimentary' | 'renew' | 'reset' | 'remind', planId?: string, days?: number, billingCycle?: 'monthly' | 'annual') => Promise<void>; onDeletePlan: (plan: RentalPlan) => Promise<void>; onTogglePlan: (plan: RentalPlan) => Promise<void>; onUpdatePlan: (plan: RentalPlan, form: FormData) => Promise<void>; onSaveSettings: (form: FormData) => Promise<void> }) {
  const [selectedPayment, setSelectedPayment] = useState<RentalSubscriptionPayment | null>(null)
  const now = new Date()
  const expiringSoon = subscriptions.filter((item) => item.status === 'active' && item.expiresAt && new Date(item.expiresAt) > now && new Date(item.expiresAt).getTime() - now.getTime() <= 30 * 86400000)
  const expired = subscriptions.filter((item) => item.status === 'expired' || (item.expiresAt && new Date(item.expiresAt) <= now))
  const totals = overview?.totals
  const maxGrowth = Math.max(1, ...(overview?.charts.growth.map((item) => item.value) ?? [0]))
  const tabs = [{ id: 'overview' as const, label: 'Overview' }, { id: 'plans' as const, label: 'Plans' }, { id: 'sellers' as const, label: 'Active Sellers' }, { id: 'payments' as const, label: 'Pending Payments' }, { id: 'renewals' as const, label: 'Renewals' }, { id: 'settings' as const, label: 'Settings' }]
  return <div className="subscription-management">
    <div className="subscription-tabs" role="tablist">{tabs.map((item) => <button type="button" role="tab" aria-selected={tab === item.id} className={tab === item.id ? 'active' : ''} key={item.id} onClick={() => setTab(item.id)}>{item.label}</button>)}</div>
    {tab === 'overview' && <>
      <div className="subscription-stat-grid">
        {[['Registered sellers', totals?.sellers ?? 0], ['Free plans', totals?.free ?? 0], ['Monthly active', totals?.monthly ?? 0], ['Annual active', totals?.annual ?? 0], ['Pending payments', totals?.pendingPayments ?? 0], ['Expired', totals?.expired ?? 0], ['Suspended', totals?.suspended ?? 0], ['Revenue this month', kes(totals?.monthRevenueKes ?? 0)], ['Upcoming renewals', totals?.upcomingRenewals ?? 0], ['Total revenue', kes(totals?.totalRevenueKes ?? 0)]].map(([label, value]) => <article key={String(label)}><span>{label}</span><strong>{value}</strong></article>)}
      </div>
      <div className="subscription-chart-grid">
        <section><header><span>SUBSCRIPTION GROWTH</span><h3>Seller subscriptions</h3></header><div className="subscription-bars">{(overview?.charts.growth ?? []).map((item) => <div key={item.label}><span>{item.label.slice(5)}</span><i style={{ height: `${Math.max(6, item.value / maxGrowth * 100)}%` }} /><strong>{item.value}</strong></div>)}</div></section>
        <section><header><span>PLAN DISTRIBUTION</span><h3>Subscribers by plan</h3></header><div className="subscription-plan-distribution">{(overview?.charts.planDistribution ?? []).map((item) => <div key={item.name}><span>{item.name}</span><strong>{item.total}</strong><i style={{ width: `${Math.min(100, item.total * 12)}%` }} /></div>)}</div></section>
      </div>
      <div className="subscription-recent"><header><span>RECENT ACTIVITY</span><h3>Subscription audit trail</h3></header>{overview?.recentActivities.length ? overview.recentActivities.map((item) => <article key={item.id}><div><strong>{item.action.replaceAll('_', ' ').replaceAll('.', ' ')}</strong><small>{formatEAT(item.createdAt)}</small></div>{item.resourceId && <code>{item.resourceId}</code>}</article>) : <p>No subscription activity recorded.</p>}</div>
    </>}
    {tab === 'plans' && <div className="subscription-plans-layout">
      <form className="subscription-plan-form" onSubmit={(event) => event.preventDefault()}>
        <header><span>PLAN CONFIGURATION</span><h3>Create or configure plans</h3></header>
        <p>Use the existing Rental Plans form below for source-controlled creation. These cards apply activation and deletion to live subscription plans.</p>
      </form>
      <div className="subscription-plan-grid">{plans.map((plan) => <article className={plan.recommended ? 'recommended' : ''} key={plan.id}><header><div><span>{plan.code}</span><h3>{plan.name}</h3></div>{plan.recommended && <b>Most Popular</b>}</header><p>{plan.description || 'Rental seller subscription plan.'}</p><strong className="subscription-plan-price">{plan.freePlan ? 'Free' : kes(plan.monthlyPriceKes)}<small>{plan.freePlan ? '' : '/ month'}</small></strong><ul><li>Up to {plan.listingAllowance} active products</li><li>Up to {plan.imageAllowance} images per product</li><li>{plan.gracePeriodDays} days grace period</li>{plan.features.map((feature) => <li key={feature}>{feature}</li>)}</ul><details className="subscription-plan-editor"><summary>Edit plan</summary><form onSubmit={(event) => { event.preventDefault(); void onUpdatePlan(plan, new FormData(event.currentTarget)) }}><label>Monthly price<input name="monthlyPriceKes" type="number" min="0" defaultValue={plan.monthlyPriceKes} /></label><label>Annual price<input name="annualPriceKes" type="number" min="0" defaultValue={plan.annualPriceKes} /></label><label>Product limit<input name="listingAllowance" type="number" min="1" defaultValue={plan.listingAllowance} /></label><label>Image limit<input name="imageAllowance" type="number" min="1" defaultValue={plan.imageAllowance} /></label><label>Grace days<input name="gracePeriodDays" type="number" min="0" defaultValue={plan.gracePeriodDays} /></label><button type="submit" className="admin-reconcile" disabled={busy}>Save changes</button></form></details><div className="subscription-plan-actions"><button type="button" disabled={busy} onClick={() => void onTogglePlan(plan)} className="admin-reconcile">{plan.active ? 'Disable plan' : 'Activate plan'}</button><button type="button" disabled={busy} onClick={() => void onDeletePlan(plan)} className="admin-reconcile">Delete / deactivate</button></div></article>)}</div>
    </div>}
    {tab === 'sellers' && <div className="subscription-admin-panel"><header><div><span>SELLER SUBSCRIPTIONS</span><h3>Subscribed shops</h3></div></header><div className="admin-table-wrap"><table><thead><tr><th>Seller / Shop</th><th>Plan</th><th>Status</th><th>Amount</th><th>Expiry</th><th>Allowance</th><th>Actions</th></tr></thead><tbody>{subscriptions.map((item) => <tr key={item.id}><td><b>{item.shopName}</b><small>{item.sellerEmail}<br />{item.phone || 'Phone unavailable'}</small></td><td>{item.planName}<small>{item.billingCycle}</small></td><td><span className={`status-pill status-${item.status}`}>{item.status}</span></td><td>{kes(item.billingAmountKes)}</td><td>{formatEAT(item.expiresAt)}</td><td>{item.listingAllowance} products</td><td><div className="subscription-row-actions"><select defaultValue="" onChange={(event) => { const action = event.target.value; if (action) void onAction(item, action as 'activate' | 'suspend' | 'cancel' | 'extend' | 'renew' | 'complimentary' | 'reset') ; event.target.value = '' }}><option value="" disabled>Choose action</option><option value="activate">Activate</option><option value="suspend">Suspend</option><option value="cancel">Cancel</option><option value="extend">Extend 30 days</option><option value="renew">Renew cycle</option><option value="complimentary">Complimentary</option><option value="reset">Reset</option></select><select defaultValue="" onChange={(event) => { if (event.target.value) void onAction(item, 'change-plan', event.target.value, undefined, item.billingCycle as 'monthly' | 'annual'); event.target.value = '' }}><option value="" disabled>Change plan</option>{plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}</select></div></td></tr>)}</tbody></table></div></div>}
    {tab === 'payments' && <div className="subscription-admin-panel"><header><div><span>M-PESA TRANSACTIONS</span><h3>Subscription payments</h3></div></header><div className="admin-table-wrap"><table><thead><tr><th>Reference</th><th>Seller / Shop</th><th>Amount</th><th>Status</th><th>Receipt</th><th>Date</th><th>Action</th></tr></thead><tbody>{payments.map((item) => <tr key={item.id}><td><b>{item.paymentReference}</b><small>{item.billingCycle}</small></td><td>{item.shopName}<small>{item.sellerEmail}<br />{item.phone || 'Phone unavailable'}</small></td><td>{kes(item.amountKes)}</td><td><span className={`status-pill status-${item.status}`}>{item.status}</span></td><td>{item.transactionCode || 'Not received'}</td><td>{formatEAT(item.createdAt)}</td><td><button type="button" className="admin-reconcile" onClick={() => setSelectedPayment(item)}>Investigate</button></td></tr>)}</tbody></table></div>{selectedPayment && <div className="subscription-payment-detail"><header><div><span>PAYMENT INVESTIGATION</span><h3>{selectedPayment.paymentReference}</h3></div><button type="button" onClick={() => setSelectedPayment(null)}>Close</button></header><dl><div><dt>Status</dt><dd>{selectedPayment.status}</dd></div><div><dt>Amount</dt><dd>{kes(selectedPayment.amountKes)}</dd></div><div><dt>Transaction</dt><dd>{selectedPayment.transactionCode || 'Not received'}</dd></div><div><dt>Phone</dt><dd>{selectedPayment.phone || 'Not recorded'}</dd></div><div><dt>Merchant request</dt><dd>{selectedPayment.merchantRequestId || 'Not recorded'}</dd></div><div><dt>Checkout request</dt><dd>{selectedPayment.checkoutRequestId || 'Not recorded'}</dd></div><div><dt>Failure reason</dt><dd>{selectedPayment.failureReason || 'None'}</dd></div><div><dt>Callback</dt><dd>{formatEAT(selectedPayment.callbackReceivedAt)}</dd></div></dl></div>}</div>}
    {tab === 'renewals' && <div className="subscription-admin-panel"><header><div><span>RENEWAL CONTROL</span><h3>Expiring and overdue subscriptions</h3></div></header><div className="admin-table-wrap"><table><thead><tr><th>Seller / Shop</th><th>Plan</th><th>Status</th><th>Expiry</th><th>Renewal</th><th>Actions</th></tr></thead><tbody>{[...expiringSoon, ...expired].filter((item, index, array) => array.findIndex((other) => other.id === item.id) === index).map((item) => <tr key={item.id}><td><b>{item.shopName}</b><small>{item.sellerEmail}</small></td><td>{item.planName}</td><td><span className={`status-pill status-${item.status}`}>{item.status}</span></td><td>{formatEAT(item.expiresAt)}</td><td>{formatEAT(item.nextRenewalAt)}</td><td><button type="button" className="admin-reconcile" disabled={busy} onClick={() => void onAction(item, 'extend', undefined, 30)}>Extend 30 days</button><button type="button" className="admin-reconcile" disabled={busy} onClick={() => void onAction(item, 'renew')}>Renew</button><button type="button" className="admin-reconcile" disabled={busy} onClick={() => void onAction(item, 'remind')}>Send reminder</button></td></tr>)}</tbody></table></div></div>}
    {tab === 'settings' && <div className="subscription-admin-panel"><header><div><span>BILLING CONFIGURATION</span><h3>Subscription settings</h3></div></header><form className="subscription-settings-form" onSubmit={(event) => { event.preventDefault(); void onSaveSettings(new FormData(event.currentTarget)) }}><label>Default free plan<select name="defaultPlan"><option value="standard">Standard</option>{plans.map((plan) => plan.freePlan && <option key={plan.id} value={plan.code}>{plan.name}</option>)}</select></label><label>Grace period (days)<input name="gracePeriodDays" type="number" min="0" max="365" defaultValue="7" /></label><label>Renewal reminder (days)<input name="reminderDays" type="number" min="0" max="90" defaultValue="7" /></label><label>Automatic renewal<select name="automaticRenewal"><option value="true">Enabled</option><option value="false">Disabled</option></select></label><label>Expiration behaviour<select name="expirationBehaviour"><option value="suspend_paid_privileges">Suspend paid privileges</option><option value="retain_readonly">Retain read-only access</option><option value="cancel">Cancel subscription</option></select></label><label>Payment verification<select name="paymentVerification"><option value="server_verified">Server verified M-Pesa only</option><option value="manual_review">Manual review</option></select></label><label>Currency<input name="currency" value="KES" readOnly /></label><label>Billing mode<select name="billing"><option value="monthly_or_annual">Monthly and annual</option><option value="monthly">Monthly only</option><option value="annual">Annual only</option></select></label><label className="subscription-settings-toggle"><input name="notifications" type="checkbox" defaultChecked /> Seller renewal and payment notifications</label><button type="submit" className="admin-primary-action" disabled={busy}>Save subscription settings</button></form></div>}
  </div>
}

export function MarketplaceAdminAccessPage() {
  const portals = [
    { title: 'Marketplace Admin', detail: 'Listings, sellers, payments and marketplace operations', href: '/admin/marketplace/login', icon: ShoppingBag },
    { title: 'Rental Shop Admin', detail: 'Rental applications, shops, tenancy and rental operations', href: '/admin/marketplace/rental/login', icon: Store },
  ]
  return <main className="admin-access-page"><section className="admin-access-frame"><header className="admin-access-hero"><div><span className="access-eyebrow">MATRIX MARKETPLACE</span><h1>Administrator Portals</h1><p>Choose the Marketplace or Rental Shop administration portal.</p></div><Crown size={48} /></header><div className="access-grid">{portals.map((portal) => { const Icon = portal.icon; return <article className="access-card" key={portal.title}><div className="access-card-heading"><span className="access-card-icon"><Icon size={24} /></span><div><h2>{portal.title}</h2><p>{portal.detail}</p></div></div><Link className="access-card-button" to={portal.href}><LogIn size={16} /> Login</Link></article> })}</div><p className="access-footer">Administrator activation links open through /admin/activate.</p></section></main>
}

export function MarketplaceAdminPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [admin, setAdmin] = useState<AdminUser | null>(null)
  const [dashboard, setDashboard] = useState<Dashboard | null>(null)
  const [rentalDashboard, setRentalDashboard] = useState<RentalDashboard | null>(null)
  const [listings, setListings] = useState<Listing[]>([])
  const [payments, setPayments] = useState<Payment[]>([])
  const [paymentSearch, setPaymentSearch] = useState('')
  const [paymentPage, setPaymentPage] = useState(1)
  const [paymentStatusFilter, setPaymentStatusFilter] = useState(searchParams.get('paymentStatus') ?? '')
  const [paymentPurposeFilter, setPaymentPurposeFilter] = useState('')
  const [paymentMinAmount, setPaymentMinAmount] = useState('')
  const [paymentMaxAmount, setPaymentMaxAmount] = useState('')
  const [paymentFrom, setPaymentFrom] = useState('')
  const [paymentTo, setPaymentTo] = useState('')
  const [paymentPagination, setPaymentPagination] = useState<PaymentPagination | null>(null)
  const [paymentDetail, setPaymentDetail] = useState<PaymentDetail | null>(null)
  const [paymentDetailLoading, setPaymentDetailLoading] = useState(false)
  const [revenueFrom, setRevenueFrom] = useState('')
  const [revenueTo, setRevenueTo] = useState('')
  const [buyers, setBuyers] = useState<BuyerRecord[]>([])
  const [activityLogs, setActivityLogs] = useState<ActivityRecord[]>([])
  const [notificationRows, setNotificationRows] = useState<NotificationRecord[]>([])
  const [emailConsole, setEmailConsole] = useState<EmailConsole | null>(null)
  const [emailPagination, setEmailPagination] = useState<PaymentPagination | null>(null)
  const [emailPage, setEmailPage] = useState(1)
  const [emailSearch, setEmailSearch] = useState('')
  const [emailRecipient, setEmailRecipient] = useState('')
  const [emailSubject, setEmailSubject] = useState('')
  const [emailBody, setEmailBody] = useState('')
  const [revenueRows, setRevenueRows] = useState<RevenueRecord[]>([])
  const [marketplaceAnalytics, setMarketplaceAnalytics] = useState<MarketplaceAnalytics | null>(null)
  const [paymentSummary, setPaymentSummary] = useState<PaymentSummary | null>(null)
  const [reports, setReports] = useState<ListingReport[]>([])
  const [reviews, setReviews] = useState<MarketplaceReview[]>([])
  const [sellerAccounts, setSellerAccounts] = useState<MarketplaceSellerAccount[]>([])
  const [sellerSearch, setSellerSearch] = useState('')
  const [sellerStatusFilter, setSellerStatusFilter] = useState(searchParams.get('sellerStatus') ?? '')
  const [shopAccounts, setShopAccounts] = useState<ShopAccount[]>([])
  const [rentalApplications, setRentalApplications] = useState<RentalApplication[]>([])
  const [physicalUnits, setPhysicalUnits] = useState<PhysicalRentalUnit[]>([])
  const [rentalTenancies, setRentalTenancies] = useState<RentalTenancy[]>([])
  const [rentalInvoices, setRentalInvoices] = useState<RentalInvoice[]>([])
  const [rentalPayments, setRentalPayments] = useState<RentalPayment[]>([])
  const [rentalMaintenance, setRentalMaintenance] = useState<RentalMaintenance[]>([])
  const [rentalPlans, setRentalPlans] = useState<RentalPlan[]>([])
  const [rentalSubscriptions, setRentalSubscriptions] = useState<RentalSubscription[]>([])
  const [rentalSubscriptionPayments, setRentalSubscriptionPayments] = useState<RentalSubscriptionPayment[]>([])
  const [subscriptionOverview, setSubscriptionOverview] = useState<SubscriptionOverview | null>(null)
  const [subscriptionTab, setSubscriptionTab] = useState<'overview' | 'plans' | 'sellers' | 'payments' | 'renewals' | 'settings'>('overview')
  const [rentalOwners, setRentalOwners] = useState<RentalOwner[]>([])
  const [rentalProducts, setRentalProducts] = useState<RentalProduct[]>([])
  const [rentalRequests, setRentalRequests] = useState<RentalRequest[]>([])
  const [rentalProductPagination, setRentalProductPagination] = useState<PaymentPagination | null>(null)
  const [rentalProductSearch, setRentalProductSearch] = useState('')
  const [rentalProductStatus, setRentalProductStatus] = useState(searchParams.get('productStatus') ?? '')
  const [unitFormOpen, setUnitFormOpen] = useState(false)
  const [assignmentApplicationId, setAssignmentApplicationId] = useState('')
  const [assignmentUnitId, setAssignmentUnitId] = useState('')
  const [tenancyStart, setTenancyStart] = useState(new Date().toISOString().slice(0, 16))
  const [billingStart, setBillingStart] = useState(new Date().toISOString().slice(0, 16))
  const [rentalStatusFilter, setRentalStatusFilter] = useState('')
  const [feeSettings, setFeeSettings] = useState<FeeSettings>({ publication: [{ minPriceKes: 1, maxPriceKes: 50, feeKes: 0 }, { minPriceKes: 51, maxPriceKes: null, feeKes: null }], contactUnlock: [{ minPriceKes: 1, maxPriceKes: 50, feeKes: 0 }, { minPriceKes: 51, maxPriceKes: null, feeKes: null }], listingExpiryDays: 7 })
  const [footerSocialSettings, setFooterSocialSettings] = useState<FooterSocialSettings>({ facebookUrl: '', instagramUrl: '', tiktokUrl: '', xUrl: '', youtubeUrl: '', telegramUrl: '', whatsappPhone: '', contactEmail: '', contactPhone: '' })
  const [categories, setCategories] = useState<Category[]>([])
  const [notice, setNotice] = useState('')
  const [categoryName, setCategoryName] = useState('')
  const [categoryError, setCategoryError] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [listingSearchInput, setListingSearchInput] = useState('')
  const [listingSearch, setListingSearch] = useState('')
  const [listingStatusFilter, setListingStatusFilter] = useState(searchParams.get('listingStatus') ?? '')
  const [listingPage, setListingPage] = useState(1)
  const [listingPagination, setListingPagination] = useState<PaymentPagination | null>(null)
  const isLogin = window.location.pathname.endsWith('/login')
  const isActivate = window.location.pathname.endsWith('/activate')
  const isVerify = window.location.pathname.endsWith('/verify')
  const isRentalLogin = window.location.pathname.startsWith('/admin/marketplace/rental/')
  const verificationToken = searchParams.get('token') ?? ''
  const section = searchParams.get('section') ?? 'dashboard'
  const isRentalAdmin = admin?.role === 'rental_admin'
  const portalBase = isRentalAdmin ? '/admin/marketplace/rental/dashboard' : '/admin/marketplace/dashboard'

  useEffect(() => {
    setPaymentStatusFilter(searchParams.get('paymentStatus') ?? '')
    setPaymentPurposeFilter(searchParams.get('paymentPurpose') ?? '')
  }, [searchParams])

  useEffect(() => {
    if (isLogin || isActivate || isVerify || section === 'admins') return
    const controller = new AbortController()
    setLoading(true)
    setError('')
    const load = async () => {
      const sessionResponse = await marketplaceFetch(`${adminApi}/session`, { signal: controller.signal })
      const session = await sessionResponse.json() as { data?: AdminUser; error?: { message?: string } }
      if (!sessionResponse.ok || !session.data) throw new Error(session.error?.message ?? 'Sign in to continue.')
      setAdmin(session.data)
      const isRentalAdmin = session.data.role === 'rental_admin'
      const rentalSections = ['dashboard', 'shops', 'rental-applications', 'physical-shops', 'tenancies', 'rental-invoices', 'rental-payments', 'rental-maintenance', 'rental-plans', 'subscription-management', 'rental-subscriptions', 'rental-subscription-payments', 'rental-owners', 'rental-products', 'rental-requests', 'rental-orders', 'rental-analytics']
      const onRentalRoute = window.location.pathname.startsWith('/admin/marketplace/rental/')
      if ((isRentalAdmin && (!onRentalRoute || !rentalSections.includes(section))) || (!isRentalAdmin && (onRentalRoute || ['shops', 'rental-applications'].includes(section)))) {
        navigate(isRentalAdmin ? '/admin/marketplace/rental/dashboard?section=dashboard' : '/admin/marketplace/dashboard?section=dashboard', { replace: true })
        return
      }
      const listingQuery = new URLSearchParams({ limit: '50', page: String(listingPage) })
      if (listingSearch.trim()) listingQuery.set('q', listingSearch.trim())
      if (listingStatusFilter) listingQuery.set('status', listingStatusFilter)
      const paymentQuery = new URLSearchParams({ page: String(paymentPage) })
      if (paymentStatusFilter) paymentQuery.set('status', paymentStatusFilter)
      if (paymentPurposeFilter) paymentQuery.set('purpose', paymentPurposeFilter)
      if (paymentSearch.trim()) paymentQuery.set('q', paymentSearch.trim())
      if (paymentMinAmount) paymentQuery.set('minAmount', paymentMinAmount)
      if (paymentMaxAmount) paymentQuery.set('maxAmount', paymentMaxAmount)
      if (paymentFrom) paymentQuery.set('from', new Date(`${paymentFrom}T00:00:00+03:00`).toISOString())
      if (paymentTo) paymentQuery.set('to', new Date(`${paymentTo}T23:59:59+03:00`).toISOString())
      const revenueQuery = new URLSearchParams()
      if (revenueFrom) revenueQuery.set('from', new Date(`${revenueFrom}T00:00:00+03:00`).toISOString())
      if (revenueTo) revenueQuery.set('to', new Date(`${revenueTo}T23:59:59+03:00`).toISOString())
      const emailQuery = new URLSearchParams({ page: String(emailPage), limit: '50' })
      if (section === 'email-sent') emailQuery.set('status', 'sent')
      if (section === 'email-failed') emailQuery.set('status', 'failed')
      if (section === 'email-queue') emailQuery.set('status', 'queued')
      if (emailSearch.trim()) emailQuery.set('q', emailSearch.trim())
      const endpoint = section === 'dashboard' && isRentalAdmin ? `${adminApi}/shop-rental/dashboard`
        : section === 'listings' ? `${adminApi}/listings?${listingQuery}`
        : section === 'payments' || section === 'reconciliation' ? `${adminApi}/payments?${section === 'reconciliation' ? new URLSearchParams({ page: String(paymentPage), status: paymentStatusFilter || 'ambiguous' }) : paymentQuery}`
          : section === 'buyers' ? `${adminApi}/buyers?page=1`
            : section === 'activity' ? `${adminApi}/activity?page=1`
              : section === 'notifications' ? `${adminApi}/notifications?page=1`
                : section === 'revenue' || section === 'publication-fees' || section === 'contact-unlock-fees' ? `${adminApi}/revenue?${revenueQuery}`
                  : section === 'analytics' || section === 'listing-performance' ? `${adminApi}/analytics`
                    : section === 'payment-reports' ? `${adminApi}/payments/summary`
          : section === 'reports' ? `${adminApi}/reports?status=open`
            : section === 'reviews' ? `${adminApi}/reviews`
            : section === 'sellers' ? `${adminApi}/seller-accounts`
              : section === 'shops' ? `${adminApi}/shop-rental/shops`
              : section === 'rental-applications' ? `${adminApi}/shop-rental/applications${rentalStatusFilter ? `?status=${encodeURIComponent(rentalStatusFilter)}` : ''}`
              : section === 'physical-shops' ? `${adminApi}/shop-rental/units`
              : section === 'tenancies' ? `${adminApi}/shop-rental/tenancies`
              : section === 'rental-invoices' ? `${adminApi}/shop-rental/invoices`
              : section === 'rental-payments' ? `${adminApi}/shop-rental/payments`
              : section === 'rental-maintenance' ? `${adminApi}/shop-rental/maintenance`
              : section === 'rental-requests' ? `${adminApi}/shop-rental/rental-requests`
              : section === 'rental-plans' ? `${adminApi}/shop-rental/plans`
              : section === 'subscription-management' ? `${adminApi}/shop-rental/subscription-overview`
              : section === 'rental-subscriptions' ? `${adminApi}/shop-rental/subscriptions`
              : section === 'rental-subscription-payments' ? `${adminApi}/shop-rental/subscription-payments`
              : section === 'rental-owners' ? `${adminApi}/shop-rental/owners`
              : section === 'rental-products' ? `${adminApi}/shop-rental/products?${new URLSearchParams({ page: '1', limit: '50', ...(rentalProductStatus ? { status: rentalProductStatus } : {}), ...(rentalProductSearch.trim() ? { q: rentalProductSearch.trim() } : {}) })}`
              : section === 'rental-orders' ? `${adminApi}/shop-rental/payments`
              : section === 'rental-analytics' ? `${adminApi}/shop-rental/dashboard`
              : section.startsWith('email-') ? `${adminApi}/emails?${emailQuery}`
                : section === 'settings' ? `${adminApi}/settings/fees`
                : section === 'categories' ? `${adminApi}/categories`
                  : `${adminApi}/dashboard`
      const response = await marketplaceFetch(endpoint, { signal: controller.signal })
      const result = await response.json() as { data?: Dashboard | RentalDashboard | Listing[] | Payment[] | ListingReport[] | MarketplaceSellerAccount[] | ShopAccount[] | RentalApplication[] | PhysicalRentalUnit[] | Category[] | FeeSettings | FooterSocialSettings | BuyerRecord[] | ActivityRecord[] | NotificationRecord[] | EmailConsole | RevenueRecord[] | MarketplaceAnalytics | PaymentSummary; pagination?: PaymentPagination; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Marketplace data could not be loaded.')
      if (section === 'dashboard' && isRentalAdmin) setRentalDashboard(result.data as RentalDashboard)
      else if (section === 'listings') { setListings(result.data as Listing[]); setListingPagination(result.pagination ?? null) }
      else if (section === 'payments') { setPayments(result.data as Payment[]); setPaymentPagination(result.pagination ?? null) }
      else if (section === 'buyers') setBuyers(result.data as BuyerRecord[])
      else if (section === 'activity') setActivityLogs(result.data as ActivityRecord[])
      else if (section === 'notifications') setNotificationRows(result.data as NotificationRecord[])
      else if (section.startsWith('email-')) { setEmailConsole(result.data as EmailConsole); setEmailPagination(result.pagination ?? null) }
      else if (section === 'revenue' || section === 'publication-fees' || section === 'contact-unlock-fees') setRevenueRows(result.data as RevenueRecord[])
      else if (section === 'analytics' || section === 'listing-performance') setMarketplaceAnalytics(result.data as MarketplaceAnalytics)
      else if (section === 'payment-reports') setPaymentSummary(result.data as PaymentSummary)
      else if (section === 'reports') setReports(result.data as ListingReport[])
      else if (section === 'reviews') setReviews(result.data as unknown as MarketplaceReview[])
      else if (section === 'sellers') setSellerAccounts(result.data as MarketplaceSellerAccount[])
      else if (section === 'shops') setShopAccounts(result.data as ShopAccount[])
      else if (section === 'rental-applications') setRentalApplications(result.data as RentalApplication[])
      else if (section === 'physical-shops') {
        setPhysicalUnits((result.data as PhysicalRentalUnit[]).map((unit) => ({ ...unit, unitNumber: formatShopNumber(unit.unitNumber) })))
        const applicationsResponse = await marketplaceFetch(`${adminApi}/shop-rental/applications?status=approved`, { signal: controller.signal })
        const applicationsResult = await applicationsResponse.json() as { data?: RentalApplication[]; error?: { message?: string } }
        if (!applicationsResponse.ok || !applicationsResult.data) throw new Error(applicationsResult.error?.message ?? 'Approved rental applicants could not be loaded.')
        setRentalApplications(applicationsResult.data)
      }
      else if (section === 'tenancies') setRentalTenancies((result.data as unknown as RentalTenancy[]).map((row) => ({ ...row, unitNumber: formatShopNumber(row.unitNumber) })))
      else if (section === 'rental-invoices') setRentalInvoices(result.data as unknown as RentalInvoice[])
      else if (section === 'rental-payments') setRentalPayments(result.data as unknown as RentalPayment[])
      else if (section === 'rental-maintenance') setRentalMaintenance((result.data as unknown as RentalMaintenance[]).map((row) => ({ ...row, unitNumber: formatShopNumber(row.unitNumber) })))
      else if (section === 'rental-requests') setRentalRequests(result.data as unknown as RentalRequest[])
      else if (section === 'rental-plans') setRentalPlans(result.data as unknown as RentalPlan[])
      else if (section === 'rental-subscriptions') setRentalSubscriptions(result.data as unknown as RentalSubscription[])
      else if (section === 'subscription-management') {
        setSubscriptionOverview(result.data as unknown as SubscriptionOverview)
        const [subscriptionsResponse, paymentsResponse, plansResponse] = await Promise.all([
          marketplaceFetch(`${adminApi}/shop-rental/subscriptions`, { signal: controller.signal }),
          marketplaceFetch(`${adminApi}/shop-rental/subscription-payments`, { signal: controller.signal }),
          marketplaceFetch(`${adminApi}/shop-rental/plans`, { signal: controller.signal }),
        ])
        const [subscriptionsResult, paymentsResult, plansResult] = await Promise.all([subscriptionsResponse.json(), paymentsResponse.json(), plansResponse.json()]) as [{ data?: RentalSubscription[] }, { data?: RentalSubscriptionPayment[] }, { data?: RentalPlan[] }]
        if (!subscriptionsResponse.ok || !paymentsResponse.ok || !plansResponse.ok) throw new Error('Subscription management data could not be loaded.')
        setRentalSubscriptions(subscriptionsResult.data ?? [])
        setRentalSubscriptionPayments(paymentsResult.data ?? [])
        setRentalPlans(plansResult.data ?? [])
      }
      else if (section === 'rental-subscription-payments') setRentalSubscriptionPayments(result.data as unknown as RentalSubscriptionPayment[])
      else if (section === 'rental-owners') setRentalOwners(result.data as unknown as RentalOwner[])
      else if (section === 'rental-products') { setRentalProducts(result.data as unknown as RentalProduct[]); setRentalProductPagination(result.pagination ?? null) }
      else if (section === 'rental-orders') setRentalPayments(result.data as unknown as RentalPayment[])
      else if (section === 'rental-analytics') setRentalDashboard(result.data as RentalDashboard)
      else if (section === 'settings') {
        setFeeSettings(result.data as FeeSettings)
        const socialResponse = await marketplaceFetch(`${adminApi}/settings/footer-social-links`, { signal: controller.signal })
        const socialResult = await socialResponse.json() as { data?: Partial<FooterSocialSettings>; error?: { message?: string } }
        if (!socialResponse.ok || !socialResult.data) throw new Error(socialResult.error?.message ?? 'Footer social links could not be loaded.')
        setFooterSocialSettings({
          facebookUrl: socialResult.data.facebookUrl ?? '',
          instagramUrl: socialResult.data.instagramUrl ?? '',
          tiktokUrl: socialResult.data.tiktokUrl ?? '',
          xUrl: socialResult.data.xUrl ?? '',
          youtubeUrl: socialResult.data.youtubeUrl ?? '',
          telegramUrl: socialResult.data.telegramUrl ?? '',
          whatsappPhone: socialResult.data.whatsappPhone ?? '',
          contactEmail: socialResult.data.contactEmail ?? '',
          contactPhone: socialResult.data.contactPhone ?? '',
        })
      }
      else if (section === 'categories') setCategories(result.data as Category[])
      else setDashboard(result.data as Dashboard)
    }
    load().catch((reason: unknown) => {
      if (controller.signal.aborted) return
      const message = reason instanceof Error ? reason.message : 'Marketplace administration is unavailable.'
      if (message === 'Sign in to continue.') {
        navigate(window.location.pathname.startsWith('/admin/marketplace/rental/')
          ? '/admin/marketplace/rental/login'
          : '/admin/marketplace/login', { replace: true })
      } else setError(message)
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [emailPage, emailSearch, isLogin, isActivate, isVerify, listingPage, listingSearch, listingStatusFilter, navigate, paymentFrom, paymentMaxAmount, paymentMinAmount, paymentPage, paymentPurposeFilter, paymentSearch, paymentStatusFilter, paymentTo, rentalProductSearch, rentalProductStatus, revenueFrom, revenueTo, section])

  async function renewRentalTenancy(item: RentalTenancy) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await marketplaceFetch(`${adminApi}/shop-rental/tenancies/${item.id}/renew`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ months: 12 }) })
      const result = await response.json() as { data?: { endsAt?: string }; error?: { message?: string } }
      if (!response.ok) throw new Error(result.error?.message ?? 'Tenancy could not be renewed.')
      setRentalTenancies((current) => current.map((row) => row.id === item.id ? { ...row, endsAt: result.data?.endsAt ?? row.endsAt, status: 'active' } : row))
      setNotice('Tenancy renewed for 12 months.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Tenancy could not be renewed.')
    } finally { setBusy(false) }
  }

  async function terminateRentalTenancy(item: RentalTenancy) {
    const reason = window.prompt('Enter a termination reason')?.trim()
    if (!reason) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await marketplaceFetch(`${adminApi}/shop-rental/tenancies/${item.id}/terminate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) })
      const result = await response.json() as { error?: { message?: string } }
      if (!response.ok) throw new Error(result.error?.message ?? 'Tenancy could not be terminated.')
      setRentalTenancies((current) => current.map((row) => row.id === item.id ? { ...row, status: 'terminated' } : row))
      setNotice('Tenancy terminated and the physical shop returned to available.')
    } catch (reasonError) {
      setError(reasonError instanceof Error ? reasonError.message : 'Tenancy could not be terminated.')
    } finally { setBusy(false) }
  }

  async function updateRentalRequestAdmin(reference: string, status: 'active' | 'completed' | 'cancelled') {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await marketplaceFetch(`${adminApi}/shop-rental/rental-requests/${encodeURIComponent(reference)}/status`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) })
      const result = await response.json() as { error?: { message?: string } }
      if (!response.ok) throw new Error(result.error?.message ?? 'Rental request status could not be updated.')
      setRentalRequests((current) => current.map((row) => row.reference === reference ? { ...row, status } : row))
      setNotice(`Rental request ${status}.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Rental request status could not be updated.')
    } finally { setBusy(false) }
  }

  async function updateRentalMaintenance(item: RentalMaintenance, status: 'open' | 'assigned' | 'in_progress' | 'completed' | 'rejected') {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await marketplaceFetch(`${adminApi}/shop-rental/maintenance/${item.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) })
      const result = await response.json() as { error?: { message?: string } }
      if (!response.ok) throw new Error(result.error?.message ?? 'Maintenance status could not be updated.')
      setRentalMaintenance((current) => current.map((row) => row.id === item.id ? { ...row, status } : row))
      setNotice('Maintenance request updated.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Maintenance status could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  async function updateSellerStatus(account: MarketplaceSellerAccount) {
    const status = account.status === 'active' ? 'suspended' : 'active'
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await marketplaceFetch(`${adminApi}/seller-accounts/${account.id}/status`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) })
      const result = await response.json() as { error?: { message?: string } }
      if (!response.ok) throw new Error(result.error?.message ?? 'Seller status could not be updated.')
      setSellerAccounts((current) => current.map((item) => item.id === account.id ? { ...item, status } : item))
      setNotice(status === 'suspended' ? 'Seller account suspended and sessions revoked.' : 'Seller account reactivated.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Seller status could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  async function createRentalPlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const features = String(form.get('features') ?? '').split(',').map((value) => value.trim()).filter(Boolean)
      const response = await marketplaceFetch(`${adminApi}/shop-rental/plans`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: String(form.get('name') ?? '').trim(), description: String(form.get('description') ?? '').trim() || null, monthlyPriceKes: Number(form.get('price')), annualPriceKes: Number(form.get('annualPrice') ?? 0), listingAllowance: Number(form.get('listingAllowance')), imageAllowance: Number(form.get('imageAllowance')), features, freePlan: form.get('freePlan') === 'on', recommended: form.get('recommended') === 'on', gracePeriodDays: Number(form.get('gracePeriodDays') ?? 0), sortOrder: Number(form.get('sortOrder') ?? 0), active: form.get('active') === 'on' }) })
      const result = await response.json() as { data?: RentalPlan; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Rental plan could not be created.')
      setRentalPlans((current) => [...current, result.data!].sort((left, right) => left.monthlyPriceKes - right.monthlyPriceKes))
      setNotice('Rental plan created.')
      event.currentTarget.reset()
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Rental plan could not be created.') }
    finally { setBusy(false) }
  }

  async function toggleRentalPlan(plan: RentalPlan) {
    setBusy(true)
    setError('')
    try {
      const response = await marketplaceFetch(`${adminApi}/shop-rental/plans/${plan.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active: !plan.active }) })
      const result = await response.json() as { data?: RentalPlan; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Rental plan could not be updated.')
      setRentalPlans((current) => current.map((item) => item.id === plan.id ? result.data! : item))
      setNotice(`Rental plan ${result.data.active ? 'activated' : 'disabled'}.`)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Rental plan could not be updated.') }
    finally { setBusy(false) }
  }

  async function runSubscriptionAction(subscription: RentalSubscription, action: 'activate' | 'suspend' | 'cancel' | 'extend' | 'change-plan' | 'complimentary' | 'renew' | 'reset' | 'remind', planId?: string, days?: number, billingCycle?: 'monthly' | 'annual') {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await marketplaceFetch(`${adminApi}/shop-rental/subscriptions/${subscription.id}/action`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, planId, days: days ?? (action === 'extend' ? 30 : undefined), billingCycle, note: `VSCODE approved ${action} action by Rental Admin` }) })
      const result = await response.json() as { data?: { status: string; expiresAt: string | null }; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Subscription action could not be completed.')
      setRentalSubscriptions((current) => current.map((item) => item.id === subscription.id ? { ...item, status: result.data!.status, expiresAt: result.data!.expiresAt } : item))
      setNotice(`Subscription ${action.replaceAll('-', ' ')} completed.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Subscription action could not be completed.')
    } finally {
      setBusy(false)
    }
  }

  async function deleteRentalPlan(plan: RentalPlan) {
    setBusy(true)
    setError('')
    try {
      const response = await marketplaceFetch(`${adminApi}/shop-rental/plans/${plan.id}`, { method: 'DELETE' })
      const result = await response.json() as { data?: { deleted: boolean; disabled: boolean }; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Rental plan could not be deleted.')
      if (result.data.deleted) setRentalPlans((current) => current.filter((item) => item.id !== plan.id))
      else setRentalPlans((current) => current.map((item) => item.id === plan.id ? { ...item, active: false } : item))
      setNotice(result.data.deleted ? 'Rental plan deleted.' : 'Rental plan deactivated to preserve subscription history.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Rental plan could not be changed.')
    } finally {
      setBusy(false)
    }
  }

  async function saveSubscriptionSettings(form: FormData) {
    setBusy(true)
    setError('')
    try {
      const body = {
        defaultPlan: String(form.get('defaultPlan') ?? 'standard'),
        gracePeriodDays: Number(form.get('gracePeriodDays') ?? 7),
        reminderDays: Number(form.get('reminderDays') ?? 7),
        automaticRenewal: String(form.get('automaticRenewal') ?? 'true') === 'true',
        expirationBehaviour: String(form.get('expirationBehaviour') ?? 'suspend_paid_privileges'),
        paymentVerification: String(form.get('paymentVerification') ?? 'server_verified'),
        notifications: form.get('notifications') === 'on',
        currency: 'KES',
        billing: String(form.get('billing') ?? 'monthly_or_annual'),
      }
      const response = await marketplaceFetch(`${adminApi}/shop-rental/subscription-settings`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const result = await response.json() as { error?: { message?: string } }
      if (!response.ok) throw new Error(result.error?.message ?? 'Subscription settings could not be saved.')
      setNotice('Subscription settings saved.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Subscription settings could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  async function updateRentalPlan(plan: RentalPlan, form: FormData) {
    setBusy(true)
    setError('')
    try {
      const body = {
        monthlyPriceKes: Number(form.get('monthlyPriceKes') ?? plan.monthlyPriceKes),
        annualPriceKes: Number(form.get('annualPriceKes') ?? plan.annualPriceKes),
        listingAllowance: Number(form.get('listingAllowance') ?? plan.listingAllowance),
        imageAllowance: Number(form.get('imageAllowance') ?? plan.imageAllowance),
        gracePeriodDays: Number(form.get('gracePeriodDays') ?? plan.gracePeriodDays),
      }
      const response = await marketplaceFetch(`${adminApi}/shop-rental/plans/${plan.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const result = await response.json() as { data?: RentalPlan; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Rental plan could not be updated.')
      setRentalPlans((current) => current.map((item) => item.id === plan.id ? result.data! : item))
      setNotice('Rental plan updated. Existing subscriptions retain their payment records.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Rental plan could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  async function updateRentalOwner(owner: RentalOwner) {
    const status = owner.status === 'active' ? 'suspended' : 'active'
    setBusy(true)
    setError('')
    try {
      const response = await marketplaceFetch(`${adminApi}/seller-accounts/${owner.id}/status`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) })
      const result = await response.json() as { error?: { message?: string } }
      if (!response.ok) throw new Error(result.error?.message ?? 'Shop owner status could not be updated.')
      setRentalOwners((current) => current.map((item) => item.id === owner.id ? { ...item, status } : item))
      setNotice(status === 'suspended' ? 'Shop owner suspended and sessions revoked.' : 'Shop owner reactivated.')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Shop owner status could not be updated.') }
    finally { setBusy(false) }
  }

  async function moderateRentalProduct(product: RentalProduct, patch: { status?: 'published' | 'suspended' | 'sold' | 'removed'; featured?: boolean }) {
    setBusy(true)
    setError('')
    try {
      const response = await marketplaceFetch(`${adminApi}/shop-rental/products/${product.reference}/status`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch) })
      const result = await response.json() as { error?: { message?: string } }
      if (!response.ok) throw new Error(result.error?.message ?? 'Rental product could not be updated.')
      setRentalProducts((current) => current.map((item) => item.id === product.id ? { ...item, ...(patch.status ? { status: patch.status } : {}), ...(patch.featured !== undefined ? { featured: patch.featured } : {}) } : item))
      setNotice(patch.featured !== undefined ? 'Rental product feature status updated.' : 'Rental product moderation updated.')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Rental product could not be updated.') }
    finally { setBusy(false) }
  }

  async function updateShopStatus(shop: ShopAccount) {
    const status = shop.status === 'active' ? 'suspended' : 'active'
    if (!window.confirm(`${status === 'suspended' ? 'Suspend' : 'Reactivate'} ${shop.name} and its seller account?`)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await marketplaceFetch(`${adminApi}/shop-rental/shops/${shop.id}/status`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) })
      const result = await response.json() as { error?: { message?: string } }
      if (!response.ok) throw new Error(result.error?.message ?? 'Shop account status could not be updated.')
      setShopAccounts((current) => current.map((item) => item.id === shop.id ? { ...item, status, accountStatus: status } : item))
      setNotice(status === 'suspended' ? 'Shop and seller access suspended.' : 'Shop and seller access reactivated.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Shop account status could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  async function approveRentalApplication(application: RentalApplication) {
    if (!window.confirm(`Approve ${application.businessName} and provision its online shop?`)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await marketplaceFetch(`${adminApi}/shop-rental/applications/${application.id}/approve`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ planCode: application.preferredPlanCode, shopName: application.preferredShopName, slug: application.preferredShopName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$|/g, '') }) })
      const result = await response.json() as { data?: { status?: string }; error?: { code?: string; message?: string } }
      if (!response.ok) {
        throw new Error(result.error?.message ?? 'Application could not be approved.')
      }
      setRentalApplications((current) => current.map((item) => item.id === application.id ? { ...item, status: 'approved' } : item))
      setNotice('Application approved. Seller account and shop provisioning email queued.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Application could not be approved.')
    } finally {
      setBusy(false)
    }
  }

  async function declineRentalApplication(application: RentalApplication) {
    const reason = window.prompt('Enter a decline reason (optional):')?.trim() || 'No reason provided'
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await marketplaceFetch(`${adminApi}/shop-rental/applications/${application.id}/decline`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) })
      const result = await response.json() as { error?: { message?: string } }
      if (!response.ok) throw new Error(result.error?.message ?? 'Application could not be declined.')
      setRentalApplications((current) => current.map((item) => item.id === application.id ? { ...item, status: 'rejected' } : item))
      setNotice('Application declined. The applicant notification email was queued.')
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Application could not be declined.')
    } finally {
      setBusy(false)
    }
  }

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const response = await marketplaceFetch(`${adminApi}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })
      const result = await response.json() as { data?: { activationRequired?: boolean; activationToken?: string; roleNumber?: string; role?: string }; error?: { message?: string } }
      if (!response.ok) throw new Error(result.error?.message ?? 'Sign in failed.')
      if (result.data?.activationRequired && result.data.activationToken && result.data.roleNumber) {
        const activationUrl = new URL(matrixAdminUrl('/admin/activate'))
        activationUrl.searchParams.set('token', result.data.activationToken)
        activationUrl.searchParams.set('roleNumber', result.data.roleNumber)
        window.location.assign(activationUrl.toString())
        return
      }
      setPassword('')
      navigate(result.data?.role === 'rental_admin' ? `/admin/marketplace/rental/dashboard?section=${searchParams.get('section') === 'rental-applications' ? 'rental-applications' : 'dashboard'}` : `/admin/marketplace/dashboard${searchParams.get('section') === 'shops' ? '?section=shops' : ''}`, { replace: true })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Sign in failed.')
    } finally {
      setBusy(false)
    }
  }

  async function activateAdminInvitation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const response = await marketplaceFetch(`${adminApi}/invitations/activate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: verificationToken, password, confirmPassword }) })
      const result = await response.json() as { error?: { message?: string } }
      if (!response.ok) throw new Error(result.error?.message ?? 'Invitation verification failed.')
      setNotice('Password saved. Check your email and open the verification link to activate your account.')
      setPassword('')
      setConfirmPassword('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Invitation verification failed.')
    } finally {
      setBusy(false)
    }
  }

  async function verifyAdminEmail() {
    setBusy(true)
    setError('')
    try {
      const response = await marketplaceFetch(`${adminApi}/invitations/verify`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: verificationToken }) })
      const result = await response.json() as { error?: { message?: string } }
      if (!response.ok) throw new Error(result.error?.message ?? 'Email verification failed.')
      setNotice('Email verified. Your Second-hand admin account is active and ready to use.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Email verification failed.')
    } finally {
      setBusy(false)
    }
  }

  async function logout() {
    await marketplaceFetch(`${adminApi}/logout`, { method: 'POST' })
    navigate(isRentalAdmin || isRentalLogin
      ? '/admin/marketplace/rental/login'
      : '/admin/marketplace/login', { replace: true })
  }

  async function changeListingStatus(reference: string, status: 'suspended' | 'published' | 'sold' | 'removed') {
    setBusy(true)
    setError('')
    try {
      const response = await marketplaceFetch(`${adminApi}/listings/${reference}/status`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) })
      const result = await response.json() as { error?: { message?: string } }
      if (!response.ok) throw new Error(result.error?.message ?? 'Listing update failed.')
      setListings((current) => current.map((item) => item.reference === reference ? { ...item, status } : item))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Listing update failed.')
    } finally {
      setBusy(false)
    }
  }

  async function reconcilePayment(reference: string) {
    setBusy(true)
    setError('')
    try {
      const response = await marketplaceFetch(`${adminApi}/payments/${reference}/reconcile`, { method: 'POST' })
      const result = await response.json() as { data?: { status: string }; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Payment reconciliation failed.')
      setPayments((current) => current.map((payment) => payment.reference === reference ? { ...payment, status: result.data!.status } : payment))
      setNotice(result.data.status === 'succeeded' ? 'Payment verified and reconciled.' : 'No verified success was found; payment remains unresolved.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Payment reconciliation failed.')
    } finally {
      setBusy(false)
    }
  }

  async function openPaymentDetail(reference: string) {
    setPaymentDetailLoading(true)
    setError('')
    try {
      const response = await marketplaceFetch(`${adminApi}/payments/${reference}`)
      const result = await response.json() as { data?: PaymentDetail; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Payment details could not be loaded.')
      setPaymentDetail(result.data)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Payment details could not be loaded.')
    } finally {
      setPaymentDetailLoading(false)
    }
  }

  async function queueComposedEmail(test = false) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const payload = { subject: emailSubject, body: emailBody, ...(test ? {} : { to: emailRecipient }) }
      const response = await marketplaceFetch(`${adminApi}/emails/${test ? 'test' : 'send'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const result = await response.json() as { data?: { status: string }; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Email could not be queued.')
      setNotice(test ? 'Test email queued to your administrator address.' : `Email queued for ${emailRecipient.trim()}.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Email could not be queued.')
    } finally {
      setBusy(false)
    }
  }

  function exportPaymentsCsv() {
    const columns: { label: string; value: (payment: Payment) => string }[] = [
      { label: 'Payment reference', value: (payment) => payment.reference },
      { label: 'Purpose', value: (payment) => payment.purpose },
      { label: 'Listing reference', value: (payment) => payment.listingReference ?? '' },
      { label: 'Amount KES', value: (payment) => String(payment.amountKes) },
      { label: 'Status', value: (payment) => payment.status },
      { label: 'M-Pesa receipt', value: (payment) => payment.providerReceipt ?? '' },
      { label: 'Transaction time', value: (payment) => payment.transactionAt ?? '' },
      { label: 'Verified at', value: (payment) => payment.verifiedAt ?? '' },
      { label: 'Created at', value: (payment) => payment.createdAt },
    ]
    const escape = (value: string) => `"${value.replaceAll('"', '""')}"`
    const csv = [columns.map((column) => escape(column.label)).join(','), ...payments.map((payment) => columns.map((column) => escape(column.value(payment))).join(','))].join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `markethub-payments-page-${paymentPage}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  async function updateReview(id: string, status: 'published' | 'hidden' | 'removed') {
    setBusy(true)
    setError('')
    try {
      const response = await marketplaceFetch(`${adminApi}/reviews/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) })
      const result = await response.json() as { error?: { message?: string } }
      if (!response.ok) throw new Error(result.error?.message ?? 'Review status could not be updated.')
      setReviews((current) => current.map((review) => review.id === id ? { ...review, status } : review))
      setNotice(`Review ${status}.`)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Review status could not be updated.') }
    finally { setBusy(false) }
  }

  async function updateReport(id: string, status: 'reviewed' | 'resolved' | 'dismissed') {
    setBusy(true)
    setError('')
    try {
      const response = await marketplaceFetch(`${adminApi}/reports/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }) })
      const result = await response.json() as { error?: { message?: string } }
      if (!response.ok) throw new Error(result.error?.message ?? 'Report could not be updated.')
      setReports((current) => current.filter((report) => report.id !== id))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Report could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  async function saveFees(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await marketplaceFetch(`${adminApi}/settings/fees`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(feeSettings) })
      const result = await response.json() as { data?: FeeSettings; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Fee settings could not be saved.')
      setFeeSettings(result.data)
      setNotice('Marketplace fee ranges saved.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Fee settings could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  async function saveFooterSocialSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const response = await marketplaceFetch(`${adminApi}/settings/footer-social-links`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(footerSocialSettings),
      })
      const result = await response.json() as { data?: Partial<FooterSocialSettings>; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Footer social links could not be saved.')
      setFooterSocialSettings({
        facebookUrl: result.data.facebookUrl ?? '',
        instagramUrl: result.data.instagramUrl ?? '',
        tiktokUrl: result.data.tiktokUrl ?? '',
        xUrl: result.data.xUrl ?? '',
        youtubeUrl: result.data.youtubeUrl ?? '',
        telegramUrl: result.data.telegramUrl ?? '',
        whatsappPhone: result.data.whatsappPhone ?? '',
        contactEmail: result.data.contactEmail ?? '',
        contactPhone: result.data.contactPhone ?? '',
      })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Footer social links could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  async function toggleCategory(category: Category) {
    const response = await marketplaceFetch(`${adminApi}/categories/${category.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ active: !category.active }) })
    const result = await response.json() as { data?: Category; error?: { message?: string } }
    if (!response.ok || !result.data) {
      setCategoryError(result.error?.message ?? 'Category could not be updated.')
      return
    }
    setCategories((current) => current.map((item) => item.id === category.id ? result.data! : item))
  }

  async function createCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const slug = categoryName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    setCategoryError('')
    const response = await marketplaceFetch(`${adminApi}/categories`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: categoryName, slug }) })
    const result = await response.json() as { data?: Category; error?: { message?: string } }
    if (!response.ok || !result.data) {
      setCategoryError(result.error?.message ?? 'Category could not be created.')
      return
    }
    setCategories((current) => [...current, result.data!].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)))
    setCategoryName('')
  }

  async function createPhysicalUnit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await marketplaceFetch(`${adminApi}/shop-rental/units`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        unitNumber: form.get('unitNumber'),
        name: form.get('name'),
        building: form.get('building'),
        market: form.get('market'),
        town: form.get('town'),
        exactLocation: form.get('exactLocation'),
        floor: form.get('floor') || null,
        sizeSqm: form.get('sizeSqm') ? Number(form.get('sizeSqm')) : null,
        monthlyRentKes: Number(form.get('monthlyRentKes')),
        securityDepositKes: Number(form.get('securityDepositKes') || 0),
        description: form.get('description') || null,
        facilities: String(form.get('facilities') ?? '').split(',').map((item) => item.trim()).filter(Boolean),
        photographs: String(form.get('photographs') ?? '').split(/\r?\n/).map((item) => item.trim()).filter(Boolean),
      }) })
      const result = await response.json() as { data?: { id: string }; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Physical shop could not be saved.')
      formElement.reset()
      setUnitFormOpen(false)
      setNotice('Physical shop registered and available for assignment.')
      const refresh = await marketplaceFetch(`${adminApi}/shop-rental/units`)
      const refreshed = await refresh.json() as { data?: PhysicalRentalUnit[] }
      if (refresh.ok && refreshed.data) setPhysicalUnits(refreshed.data.map((unit) => ({ ...unit, unitNumber: formatShopNumber(unit.unitNumber) })))
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Physical shop could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  async function assignPhysicalUnit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const selectedApplication = rentalApplications.find((item) => item.id === assignmentApplicationId)
    if (!selectedApplication?.sellerAccountId || !assignmentUnitId) {
      setError('Choose an approved application with a linked seller account and an available shop.')
      return
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await marketplaceFetch(`${adminApi}/shop-rental/units/${assignmentUnitId}/assign`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ applicationId: assignmentApplicationId, startsAt: new Date(tenancyStart).toISOString(), billingStartsAt: new Date(billingStart).toISOString(), rentDueDay: 1, agreementDurationMonths: 12 }) })
      const result = await response.json() as { data?: { assignmentReference?: string; status?: string; activationEmailQueued?: boolean }; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Rental assignment could not be completed.')
      setNotice(`Assignment ${result.data.assignmentReference} created. ${result.data.activationEmailQueued ? 'Activation email queued.' : 'Seller access activated.'}`)
      setPhysicalUnits((current) => current.map((unit) => unit.id === assignmentUnitId ? { ...unit, status: result.data?.status === 'active' ? 'occupied' : 'reserved' } : unit))
      setAssignmentApplicationId('')
      setAssignmentUnitId('')
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Rental assignment could not be completed.')
    } finally {
      setBusy(false)
    }
  }

  const dataSections = ['payments', 'reconciliation', 'buyers', 'reviews', 'activity', 'notifications', 'email-dashboard', 'email-compose', 'email-sent', 'email-failed', 'email-queue', 'revenue', 'publication-fees', 'contact-unlock-fees', 'analytics', 'listing-performance', 'payment-reports']
  if (dataSections.includes(section)) return <div className="admin-app">
    <MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} onLogout={() => void logout()} />
    <main className="admin-main">
      <header className="admin-topbar"><Link to="/admin/marketplace/dashboard">Marketplace dashboard</Link><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ')}</b><small>{admin?.email}</small></span></header>
      <section className="admin-workspace">
        <div className="admin-page-title"><div><span>MARKETPLACE OPERATIONS &amp; FINANCE</span><h1>{sectionTitles[section]}</h1></div></div>
        {error && <div className="admin-alert" role="alert"><CircleAlert size={16} />{error}</div>}
        {notice && <p className="admin-success-message" role="status">{notice}</p>}
        {loading ? <div className="admin-loading">Loading persisted marketplace records…</div> : null}
        {!loading && section === 'email-compose' && <div className="admin-email-compose">
          <div className="admin-panel"><header><div><h2>Compose operational email</h2><span>Single recipient · queued through the configured MATRIX provider</span></div></header><form onSubmit={(event) => { event.preventDefault(); if (window.confirm(`Queue this email for ${emailRecipient.trim()}?`)) void queueComposedEmail() }}>
            <label>Recipient email<input type="email" required maxLength={254} value={emailRecipient} onChange={(event) => setEmailRecipient(event.target.value)} placeholder="recipient@example.com" /></label>
            <label>Subject<input required minLength={2} maxLength={180} value={emailSubject} onChange={(event) => setEmailSubject(event.target.value)} placeholder="A message from MATRIX" /></label>
            <label>Message<textarea required minLength={2} maxLength={5000} rows={10} value={emailBody} onChange={(event) => setEmailBody(event.target.value)} placeholder="Write your message in plain text." /></label>
            <div className="admin-email-compose-actions"><button className="admin-reconcile" type="button" disabled={busy || !emailSubject.trim() || !emailBody.trim()} onClick={() => void queueComposedEmail(true)}>{busy ? 'Queueing…' : 'Send test to me'}</button><button type="submit" disabled={busy || !emailRecipient.trim() || !emailSubject.trim() || !emailBody.trim()}>{busy ? 'Queueing…' : 'Review and queue'}</button></div>
          </form></div>
          <aside className="admin-panel admin-email-preview"><header><div><h2>Preview</h2><span>Plain-text content in Market Hub branding</span></div></header><article><strong>{emailSubject.trim() || 'Your subject will appear here'}</strong><div>{emailBody || 'Your message preview will appear here.'}</div><footer>Market Hub Kenya · Authorized administrator message</footer></article></aside>
        </div>}
        {!loading && ['email-dashboard', 'email-sent', 'email-failed', 'email-queue'].includes(section) && <div className="admin-email-console">
          {section === 'email-dashboard' && <>
            <div className="admin-kpis"><article><span><Mail /></span><div><small>Email events</small><strong>{emailConsole?.summary.total.toLocaleString('en-KE') ?? '—'}</strong></div></article><article><span><Check /></span><div><small>Provider accepted</small><strong>{emailConsole?.summary.statuses.find((item) => item.status === 'sent')?.total.toLocaleString('en-KE') ?? 0}</strong></div></article><article><span><CircleAlert /></span><div><small>Failed or uncertain</small><strong>{(emailConsole?.summary.statuses.filter((item) => ['failed', 'uncertain'].includes(item.status)).reduce((total, item) => total + item.total, 0) ?? 0).toLocaleString('en-KE')}</strong></div></article><article><span><Activity /></span><div><small>Queued / sending</small><strong>{(emailConsole?.summary.statuses.filter((item) => ['pending', 'sending'].includes(item.status)).reduce((total, item) => total + item.total, 0) ?? 0).toLocaleString('en-KE')}</strong></div></article></div>
            <div className="admin-panel"><header><div><h2>Provider status</h2><span>{emailConsole?.provider.provider ?? 'Unknown'}</span></div><span className={`status-pill status-${emailConsole?.provider.configured ? 'succeeded' : 'failed'}`}>{emailConsole?.provider.configured ? 'Configured' : emailConsole?.provider.code ?? 'Unavailable'}</span></header><p className="admin-ledger-note">A sent record confirms provider acceptance only. Mailbox delivery events are not integrated with the configured provider.</p></div>
            <div className="admin-panel"><header><h2>Most-used notification types</h2></header><div className="admin-table-wrap"><table><thead><tr><th>Notification type</th><th>Recorded events</th></tr></thead><tbody>{emailConsole?.summary.frequentKinds.map((item) => <tr key={item.kind}><td>{item.kind.replaceAll('_', ' ')}</td><td>{item.total.toLocaleString('en-KE')}</td></tr>)}{!emailConsole?.summary.frequentKinds.length && <tr><td colSpan={2}>No email events are recorded.</td></tr>}</tbody></table></div></div>
          </>}
          {section !== 'email-dashboard' && <div className="admin-panel"><header><div><h2>{section === 'email-sent' ? 'Sent Emails' : section === 'email-failed' ? 'Failed Emails' : 'Email Queue'}</h2><span>{emailPagination?.total.toLocaleString('en-KE') ?? 0} matching records</span></div></header><div className="admin-payment-filters"><label>Search recipient or event<input value={emailSearch} onChange={(event) => { setEmailSearch(event.target.value); setEmailPage(1) }} placeholder="Email, event type, or event key" /></label></div><div className="admin-table-wrap"><table><thead><tr><th>Recipient</th><th>Notification</th><th>Status</th><th>Attempts</th><th>Provider message</th><th>Last updated</th><th>Action</th></tr></thead><tbody>{emailConsole?.emails.map((item) => <tr key={item.id}><td>{item.recipientEmail}</td><td>{item.kind.replaceAll('_', ' ')}<small>{item.eventKey}</small></td><td><span className={`status-pill status-${item.status}`}>{item.status === 'sent' ? 'provider accepted' : item.status}</span>{item.lastErrorCode && <small>{item.lastErrorCode}</small>}</td><td>{item.attempts}</td><td>{item.providerMessageId ?? 'Not recorded'}</td><td>{formatEAT(item.sentAt ?? item.createdAt)}</td><td>{section === 'email-failed' && item.status === 'failed' && <button className="admin-reconcile" type="button" disabled={busy} onClick={async () => { const response = await marketplaceFetch(`${adminApi}/email-events/${item.id}/retry`, { method: 'POST' }); const result = await response.json() as { error?: { message?: string } }; if (!response.ok || result.error) setError('Email could not be requeued.'); else { setEmailConsole((current) => current ? { ...current, emails: current.emails.map((email) => email.id === item.id ? { ...email, status: 'pending', attempts: 0, lastErrorCode: null } : email) } : current); setNotice('Email requeued for retry.') } }}>Retry</button>}</td></tr>)}{!emailConsole?.emails.length && <tr><td colSpan={7}>No email records match this view.</td></tr>}</tbody></table></div><footer className="admin-payment-pagination"><span>{emailPagination ? `Page ${emailPagination.page} · ${emailPagination.total} emails` : 'Email records'}</span><div><button className="admin-reconcile" type="button" disabled={!emailPagination || emailPagination.page <= 1} onClick={() => setEmailPage((page) => Math.max(1, page - 1))}>Previous</button><button className="admin-reconcile" type="button" disabled={!emailPagination?.hasMore} onClick={() => setEmailPage((page) => page + 1)}>Next</button></div></footer></div>}
        </div>}
        {!loading && (section === 'payments' || section === 'reconciliation') && <div className="admin-panel admin-payments-panel">
          <header><div><h2>{section === 'reconciliation' ? 'M-Pesa Reconciliation Queue' : 'All Transactions'}</h2><span>{paymentPagination?.total ?? payments.length} recorded payment attempts</span></div><button className="admin-reconcile" type="button" disabled={!payments.length} onClick={exportPaymentsCsv}>Export CSV</button></header>
          {section === 'reconciliation' && <p className="admin-ledger-note">Pending or ambiguous attempts remain unresolved until Daraja verification confirms an outcome. No callback is treated as a successful payment.</p>}
          <div className="admin-payment-filters">
            <label>Search transaction, receipt, phone<input value={paymentSearch} onChange={(event) => { setPaymentSearch(event.target.value); setPaymentPage(1) }} placeholder="Reference, receipt, or phone" /></label>
            <label>Status<select value={paymentStatusFilter} onChange={(event) => { setPaymentStatusFilter(event.target.value); setPaymentPage(1) }}><option value="">All statuses</option><option value="initiated">Initiated</option><option value="pending">Pending</option><option value="processing">Processing</option><option value="ambiguous">Unresolved</option><option value="succeeded">Successful</option><option value="failed">Failed</option><option value="cancelled">Cancelled</option><option value="expired">Timeout / expired</option><option value="reversed">Reversed</option><option value="refunded">Refunded</option></select></label>
            <label>Purpose<select value={paymentPurposeFilter} onChange={(event) => { setPaymentPurposeFilter(event.target.value); setPaymentPage(1) }}><option value="">All purposes</option><option value="PRODUCT_PUBLICATION">Publication</option><option value="CONTACT_UNLOCK">Contact unlock</option></select></label>
            <label>Min KSh<input type="number" min="0" value={paymentMinAmount} onChange={(event) => { setPaymentMinAmount(event.target.value); setPaymentPage(1) }} /></label>
            <label>Max KSh<input type="number" min="0" value={paymentMaxAmount} onChange={(event) => { setPaymentMaxAmount(event.target.value); setPaymentPage(1) }} /></label>
            <label>From date<input type="date" value={paymentFrom} onChange={(event) => { setPaymentFrom(event.target.value); setPaymentPage(1) }} /></label>
            <label>To date<input type="date" value={paymentTo} onChange={(event) => { setPaymentTo(event.target.value); setPaymentPage(1) }} /></label>
          </div>
          <div className="admin-table-wrap"><table><thead><tr><th>Transaction ID</th><th>Receipt</th><th>Phone</th><th>Purpose</th><th>Listing</th><th>Amount</th><th>Status</th><th>Started</th><th>Verified</th><th>Action</th></tr></thead><tbody>{payments.length ? payments.map((payment) => <tr key={payment.reference}><td><button className="admin-link-button" type="button" onClick={() => void openPaymentDetail(payment.reference)}>{payment.transactionId}</button><small>{payment.reference}</small></td><td>{payment.providerReceipt ?? 'Not recorded'}</td><td>{payment.phone}</td><td>{payment.purpose.replaceAll('_', ' ')}</td><td>{payment.listingReference ?? '—'}</td><td>{kes(payment.amountKes)} {payment.currency}</td><td><span className={`status-pill status-${payment.status}`}>{payment.status}</span></td><td>{formatEAT(payment.stkPushSubmittedAt ?? payment.createdAt)}</td><td>{formatEAT(payment.verifiedAt)}</td><td><button className="admin-reconcile" type="button" disabled={paymentDetailLoading} onClick={() => void openPaymentDetail(payment.reference)}>{paymentDetailLoading ? 'Loading…' : 'Details'}</button>{['pending', 'ambiguous'].includes(payment.status) && <button className="admin-reconcile" type="button" disabled={busy} onClick={() => void reconcilePayment(payment.reference)}>Reconcile</button>}</td></tr>) : <tr><td colSpan={10}>No payment records match these filters.</td></tr>}</tbody></table></div>
          <footer className="admin-payment-pagination"><span>{paymentPagination ? `Page ${paymentPagination.page} · ${paymentPagination.total} payments` : 'Payment records'}</span><div><button className="admin-reconcile" type="button" disabled={busy || paymentPage <= 1} onClick={() => setPaymentPage((page) => Math.max(1, page - 1))}>Previous</button><button className="admin-reconcile" type="button" disabled={busy || !paymentPagination?.hasMore} onClick={() => setPaymentPage((page) => page + 1)}>Next</button></div></footer>
        </div>}
        {!loading && section === 'payment-reports' && <div className="admin-panel"><header><h2>Payment reports</h2><span>Persisted transactions only</span></header><div className="admin-kpis"><article><span><CreditCard /></span><div><small>Total attempts</small><strong>{paymentSummary?.transactions ?? 0}</strong></div></article><article><span><BadgeDollarSign /></span><div><small>Confirmed revenue</small><strong>{kes(paymentSummary?.confirmedRevenueKes ?? 0)}</strong><em>Succeeded payments only</em></div></article></div><div className="admin-table-wrap"><table><thead><tr><th>Payment status</th><th>Transactions</th></tr></thead><tbody>{paymentSummary?.states.map((row) => <tr key={row.status}><td>{row.status}</td><td>{row.transactions.toLocaleString('en-KE')}</td></tr>)}</tbody></table></div><div className="admin-table-wrap"><table><thead><tr><th>Purpose</th><th>Verified transactions</th><th>Confirmed revenue</th></tr></thead><tbody>{paymentSummary?.revenueByPurpose.map((row) => <tr key={row.purpose}><td>{row.purpose.replaceAll('_', ' ')}</td><td>{row.transactions.toLocaleString('en-KE')}</td><td>{kes(row.revenueKes)}</td></tr>)}</tbody></table></div></div>}
        {!loading && ['revenue', 'publication-fees', 'contact-unlock-fees'].includes(section) && <div className="admin-panel"><header><div><h2>{sectionTitles[section]}</h2><span>Verified payments only · displayed in Africa/Nairobi</span></div></header><div className="admin-payment-filters"><label>From<input type="date" value={revenueFrom} onChange={(event) => setRevenueFrom(event.target.value)} /></label><label>To<input type="date" value={revenueTo} onChange={(event) => setRevenueTo(event.target.value)} /></label></div><div className="admin-table-wrap"><table><thead><tr><th>Date (EAT)</th><th>Purpose</th><th>Verified transactions</th><th>Confirmed revenue</th></tr></thead><tbody>{revenueRows.filter((row) => section === 'revenue' || row.purpose === (section === 'publication-fees' ? 'PRODUCT_PUBLICATION' : 'CONTACT_UNLOCK')).map((row, index) => <tr key={`${row.day}-${row.purpose}-${index}`}><td>{row.day}</td><td>{row.purpose.replaceAll('_', ' ')}</td><td>{row.transactionCount.toLocaleString('en-KE')}</td><td>{kes(row.revenueKes)}</td></tr>)}{!revenueRows.length && <tr><td colSpan={4}>No verified revenue has been recorded for this range.</td></tr>}</tbody></table></div></div>}
        {!loading && ['analytics', 'listing-performance'].includes(section) && <div className="admin-analytics-workspace"><header className="admin-analytics-heading"><div><span>REAL DATABASE ANALYTICS</span><h2>{sectionTitles[section]}</h2><p>Views, listing activity, approvals and seller performance are calculated from persisted records.</p></div></header><div className="admin-chart-grid"><section className="admin-chart-panel"><header><div><span>LISTING ACTIVITY</span><h3>Listing trends</h3></div></header><AdminLineChart label="Daily marketplace listings" points={(marketplaceAnalytics?.listingTrends ?? []).map((row) => ({ label: row.day, value: row.listings }))} /></section><section className="admin-chart-panel"><header><div><span>SELLER GROWTH</span><h3>Seller registration trends</h3></div></header><AdminLineChart label="Daily seller registrations" points={(marketplaceAnalytics?.sellerTrends ?? []).map((row) => ({ label: row.day, value: row.sellers }))} color="#d49a12" /></section><section className="admin-chart-panel"><header><div><span>MARKETPLACE SALES</span><h3>Sales trends</h3></div></header><AdminLineChart label="Daily seller-marked sales" points={(marketplaceAnalytics?.salesTrends ?? []).map((row) => ({ label: row.day, value: row.sales }))} color="#17233a" /></section><section className="admin-chart-panel"><header><div><span>CATEGORY MIX</span><h3>Product category distribution</h3></div></header><AdminBarChart label="Listings by category" items={(marketplaceAnalytics?.categoryDistribution ?? []).map((row) => ({ label: row.category, value: row.total }))} /></section><section className="admin-chart-panel"><header><div><span>APPROVAL STATE</span><h3>Approval statistics</h3></div></header><AdminBarChart label="Listings by approval state" items={(marketplaceAnalytics?.approvalStatistics ?? []).map((row) => ({ label: row.status.replaceAll('_', ' '), value: row.total }))} color="#d49a12" /></section><section className="admin-chart-panel"><header><div><span>LISTING ENGAGEMENT</span><h3>Daily views</h3></div></header><AdminLineChart label="Daily product listing views" points={(marketplaceAnalytics?.dailyViews ?? []).map((row) => ({ label: row.day, value: row.views }))} /></section></div><div className="admin-analytics-bottom"><section className="admin-panel"><header><h3>Most viewed products</h3><span>Recorded page views</span></header><div className="admin-table-wrap"><table><thead><tr><th>Product</th><th>Status</th><th>Views</th></tr></thead><tbody>{marketplaceAnalytics?.topListings.map((row) => <tr key={row.reference}><td><b>{row.title}</b><small>{row.reference}</small></td><td><span className={`status-pill status-${row.status}`}>{row.status.replaceAll('_', ' ')}</span></td><td>{row.views.toLocaleString('en-KE')}</td></tr>) ?? null}{!marketplaceAnalytics?.topListings.length && <tr><td colSpan={3}>No product views have been recorded.</td></tr>}</tbody></table></div></section><section className="admin-panel"><header><h3>Seller performance</h3><span>Listings, sales and views</span></header><div className="admin-table-wrap"><table><thead><tr><th>Seller</th><th>Listings</th><th>Sold</th><th>Views</th></tr></thead><tbody>{marketplaceAnalytics?.sellerPerformance.map((row) => <tr key={row.sellerId}><td><b>{row.sellerName}</b></td><td>{row.listings}</td><td>{row.sold}</td><td>{row.views}</td></tr>) ?? null}{!marketplaceAnalytics?.sellerPerformance.length && <tr><td colSpan={4}>No seller performance records are available.</td></tr>}</tbody></table></div></section></div></div>}
        {!loading && section === 'reviews' && <div className="admin-panel"><header><div><h2>Product reviews</h2><span>{reviews.length} submitted reviews</span></div></header><div className="admin-table-wrap"><table className="admin-management-table"><thead><tr><th>Product</th><th>Customer</th><th>Rating</th><th>Review</th><th>Submitted</th><th>Status</th><th>Action</th></tr></thead><tbody>{reviews.map((review) => <tr key={review.id}><td><b>{review.title}</b><small>{review.reference}</small></td><td>{review.customerName}</td><td><strong>{review.rating}/5</strong></td><td className="admin-report-details">{review.body}</td><td>{formatEAT(review.createdAt)}</td><td><span className={`status-pill status-${review.status}`}>{review.status}</span></td><td><div className="admin-listing-actions"><button disabled={busy} onClick={() => void updateReview(review.id, 'published')}>Publish</button><button disabled={busy} onClick={() => void updateReview(review.id, 'hidden')}>Hide</button><button className="is-danger" disabled={busy} onClick={() => void updateReview(review.id, 'removed')}>Remove</button></div></td></tr>)}{!reviews.length && <tr><td colSpan={7}>No marketplace reviews have been submitted.</td></tr>}</tbody></table></div></div>}
        {!loading && section === 'buyers' && <div className="admin-panel"><header><h2>Contact-unlock buyers</h2><span>Verified contact unlocks only</span></header><div className="admin-table-wrap"><table><thead><tr><th>Masked phone</th><th>Email</th><th>Unlocks</th><th>Last verified payment</th></tr></thead><tbody>{buyers.map((buyer, index) => <tr key={`${buyer.phone}-${buyer.email}-${index}`}><td>{buyer.phone}</td><td>{buyer.email ?? 'Not recorded'}</td><td>{buyer.unlockCount}</td><td>{formatEAT(buyer.lastPaymentAt)}</td></tr>)}{!buyers.length && <tr><td colSpan={4}>No verified contact-unlock buyers are recorded.</td></tr>}</tbody></table></div></div>}
        {!loading && section === 'activity' && <div className="admin-panel"><header><h2>Administrator Activity</h2><span>Append-only audit records</span></header><div className="admin-table-wrap"><table><thead><tr><th>Action</th><th>Administrator</th><th>Target</th><th>Date and time (EAT)</th></tr></thead><tbody>{activityLogs.map((entry) => <tr key={entry.id}><td>{entry.action}</td><td>{entry.adminEmail ?? 'System / seller'}</td><td>{entry.resourceType}{entry.resourceId ? ` · ${entry.resourceId}` : ''}</td><td>{formatEAT(entry.createdAt)}</td></tr>)}{!activityLogs.length && <tr><td colSpan={4}>No audit events have been recorded.</td></tr>}</tbody></table></div></div>}
        {!loading && section === 'notifications' && <div className="admin-panel"><header><h2>Marketplace Notifications</h2><span>Persisted seller notification attempts</span></header><div className="admin-table-wrap"><table><thead><tr><th>Type</th><th>Seller</th><th>Status</th><th>Provider reference</th><th>Created</th><th>Sent</th></tr></thead><tbody>{notificationRows.map((row) => <tr key={row.id}><td>{row.kind}</td><td>{row.sellerName ?? 'Seller unavailable'}</td><td>{row.status}</td><td>{row.providerReference ?? '—'}</td><td>{formatEAT(row.createdAt)}</td><td>{formatEAT(row.sentAt)}</td></tr>)}{!notificationRows.length && <tr><td colSpan={6}>No notification records are available.</td></tr>}</tbody></table></div></div>}
      </section>
    </main>
    {paymentDetail && <div className="admin-payment-detail-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setPaymentDetail(null) }}><section className="admin-payment-detail" role="dialog" aria-modal="true" aria-labelledby="payment-detail-title"><header><div><span className="admin-eyebrow">TRANSACTION DETAIL</span><h2 id="payment-detail-title">{paymentDetail.reference}</h2></div><button type="button" className="admin-detail-close" aria-label="Close payment detail" onClick={() => setPaymentDetail(null)}>×</button></header><dl><div><dt>Internal ID</dt><dd>{paymentDetail.transactionId}</dd></div><div><dt>Purpose / amount</dt><dd>{paymentDetail.purpose} · {kes(paymentDetail.amountKes)} KES</dd></div><div><dt>Status</dt><dd>{paymentDetail.status}</dd></div><div><dt>Phone</dt><dd>{paymentDetail.phone}</dd></div><div><dt>Listing</dt><dd>{paymentDetail.listingReference ?? '—'}</dd></div><div><dt>MerchantRequestID</dt><dd>{paymentDetail.merchantRequestId}</dd></div><div><dt>CheckoutRequestID</dt><dd>{paymentDetail.checkoutRequestId ?? 'Not recorded'}</dd></div><div><dt>M-Pesa receipt</dt><dd>{paymentDetail.providerReceipt ?? 'Not recorded'}</dd></div><div><dt>Daraja response</dt><dd>{paymentDetail.providerResponseCode ?? 'Not recorded'} · {paymentDetail.providerResponseDescription ?? 'Not recorded'}</dd></div><div><dt>Failure</dt><dd>{paymentDetail.failureCategory ?? 'None recorded'} · {paymentDetail.failureReason ?? 'Not recorded'}</dd></div><div><dt>Callback received</dt><dd>{paymentDetail.callbackReceived ? 'Yes' : 'No'}</dd></div><div><dt>Reconciliation</dt><dd>{paymentDetail.reconciliationRequired ? 'Required / unresolved' : 'Not required'}</dd></div></dl><h3>Recorded payment timeline</h3><ol>{paymentDetail.events.map((event, index) => <li key={`${event.kind}-${event.at}-${index}`}><strong>{event.kind.replaceAll('_', ' ')}</strong><time>{formatEAT(event.at)}</time>{event.outcome && <span>{event.outcome}</span>}</li>)}</ol></section></div>}
  </div>

  if (isActivate || isVerify) return <div className="admin-login-page admin-invitation-page">
    <Link to="/" className="admin-login-brand"><Tag size={56} strokeWidth={2.2} /><span><strong>MARKET HUB</strong><small>Buy · Sell · Reuse · Save</small></span></Link>
    <main><span className="admin-eyebrow">MATRIX MARKETPLACE ACCESS</span><h1>Marketplace Administrator Sign in</h1><p>Use the portal assigned to your Marketplace or Rental Shop role.</p><div className="rental-data-grid"><a className="admin-login-submit" href="/admin/marketplace/login">Second-Hand Marketplace Admin</a><a className="admin-login-submit" href="/admin/marketplace/rental/login">Rental Shop Admin</a></div></main>
  </div>

  if (isLogin) return <div className="admin-login-page matrix-admin-login-page">
    <main className="matrix-login-card">
      <MatrixLoginLogoBand src="/images/matrix-logo-optimized.png" />
      <span className="admin-eyebrow">{isRentalLogin ? 'RENTAL ADMINISTRATION' : 'MARKETPLACE ADMINISTRATION'}</span>
      <h1>{isRentalLogin ? 'Rental operations' : 'Welcome back'}</h1>
      <p>{isRentalLogin ? 'Sign in to manage rental shop accounts and applications.' : 'Sign in to manage second-hand marketplace operations.'}</p>
      {error && <div className="admin-alert" role="alert"><CircleAlert size={16} />{error}</div>}
      <form onSubmit={login}>
        <label>Email<span className="admin-login-field"><Mail size={18} aria-hidden="true" /><input type="email" autoComplete="username" placeholder="Enter your email address" required value={email} onChange={(event) => setEmail(event.target.value)} /></span></label>
        <label>Password<span className="admin-login-field"><LockKeyhole size={18} aria-hidden="true" /><input type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Enter your password" required value={password} onChange={(event) => setPassword(event.target.value)} /><button className="admin-password-toggle" type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((visible) => !visible)}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button></span></label>
        <button className="admin-login-submit" disabled={busy}>{busy ? 'Signing in…' : <>Sign in <ArrowRight size={16} /></>}</button>
      </form>
      <Link to="/">Back to MATRIX</Link>
    </main>
  </div>

  if (isActivate) return <div className="admin-login-page admin-invitation-page">
    <Link to="/" className="admin-login-brand"><Tag size={56} strokeWidth={2.2} /><span><strong>MARKET HUB</strong><small>Buy · Sell · Reuse · Save</small></span></Link>
    <main><span className="admin-eyebrow">SECOND-HAND ADMIN INVITATION</span><h1>Set your password</h1><p>Complete onboarding, then verify your email in the separate message we send.</p>
      {error && <div className="admin-alert" role="alert"><CircleAlert size={16} />{error}</div>}
      {notice ? <div className="admin-invite-success"><Mail size={18} /><span>{notice}</span><Link to="/admin/marketplace/login">Back to sign in</Link></div> : verificationToken ? <form onSubmit={activateAdminInvitation}>
        <label>Password<span className="admin-login-field"><LockKeyhole size={18} /><input type="password" autoComplete="new-password" minLength={12} required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 12 characters" /></span></label>
        <label>Confirm password<span className="admin-login-field"><LockKeyhole size={18} /><input type="password" autoComplete="new-password" minLength={12} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Enter your password again" /></span></label>
        <button className="admin-login-submit" disabled={busy}>{busy ? 'Saving…' : 'Set password'}</button>
      </form> : <div className="admin-alert" role="alert"><CircleAlert size={16} />This invitation link is missing its verification token.</div>}
      {!notice && <Link to="/admin/marketplace/login">Back to sign in</Link>}
    </main>
  </div>

  if (isVerify) return <div className="admin-login-page admin-invitation-page">
    <Link to="/" className="admin-login-brand"><Tag size={56} strokeWidth={2.2} /><span><strong>MARKET HUB</strong><small>Buy · Sell · Reuse · Save</small></span></Link>
    <main><span className="admin-eyebrow">SECOND-HAND ADMIN EMAIL VERIFICATION</span><h1>Verify your email</h1><p>Confirm this address to activate your administrator access.</p>
      {error && <div className="admin-alert" role="alert"><CircleAlert size={16} />{error}</div>}
      {notice ? <div className="admin-invite-success"><ShieldCheck size={18} /><span>{notice}</span><Link to="/admin/marketplace/login">Go to sign in</Link></div> : verificationToken ? <button className="admin-login-submit" type="button" disabled={busy} onClick={() => void verifyAdminEmail()}>{busy ? 'Verifying…' : 'Verify email and activate'}</button> : <div className="admin-alert" role="alert"><CircleAlert size={16} />This verification link is missing its token.</div>}
      {!notice && <Link to="/admin/marketplace/login">Back to sign in</Link>}
    </main>
  </div>

    if (section === 'admins') return <div className="admin-app"><main className="admin-main"><section className="admin-workspace"><div className="admin-page-title"><div><span>PEOPLE &amp; ACCESS</span><h1>Marketplace administrators</h1></div></div><div className="admin-panel"><p>Second-Hand and Rental administrator access is managed from this Marketplace control portal.</p><a className="admin-login-submit" href="/admin/access">Open administrator access</a></div></section></main></div>

  if (section === 'rental-plans') return <div className="admin-app">
    <MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} role={admin?.role} onLogout={() => void logout()} />
    <main className="admin-main"><header className="admin-topbar"><Link to={portalBase}>Rental dashboard</Link><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ')}</b><small>{admin?.email}</small></span></header><section className="admin-workspace">
      <div className="admin-page-title"><div><span>RENTAL CONFIGURATION</span><h1>Rental Plans</h1></div></div>{error && <div className="admin-alert" role="alert"><CircleAlert size={16} />{error}</div>}{notice && <p className="admin-success-message" role="status">{notice}</p>}
      <div className="admin-panel rental-plan-create"><header><div><h2>Create rental plan</h2><span>Define duration, price and shop limits</span></div></header><form onSubmit={createRentalPlan}><label>Plan name<input name="name" required minLength={2} maxLength={120} placeholder="Monthly" /></label><label>Monthly price (KES)<input name="price" type="number" min="0" max="100000000" required /></label><label>Annual price (KES)<input name="annualPrice" type="number" min="0" max="1200000000" defaultValue="0" required /></label><label>Maximum products<input name="listingAllowance" type="number" min="1" max="100000" defaultValue="20" required /></label><label>Maximum images<input name="imageAllowance" type="number" min="1" max="100" defaultValue="8" required /></label><label>Grace period (days)<input name="gracePeriodDays" type="number" min="0" max="365" defaultValue="0" required /></label><label>Display order<input name="sortOrder" type="number" min="0" max="1000" defaultValue="0" required /></label><label className="wide">Description<input name="description" maxLength={1000} placeholder="Plan benefits and shop visibility" /></label><label className="wide">Features, comma separated<input name="features" placeholder="Shop profile, Analytics, Featured eligibility" /></label><label className="rental-plan-active"><input name="freePlan" type="checkbox" /> Free plan</label><label className="rental-plan-active"><input name="recommended" type="checkbox" /> Recommended plan</label><label className="rental-plan-active"><input name="active" type="checkbox" defaultChecked /> Active plan</label><button className="admin-reconcile admin-primary-action" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Create plan'}</button></form></div>
      <div className="admin-panel"><header><div><h2>Available plans</h2><span>{rentalPlans.length} configured plans</span></div></header><div className="admin-table-wrap"><table className="admin-management-table"><thead><tr><th>Plan</th><th>Code</th><th>Price</th><th>Product limit</th><th>Image limit</th><th>Features</th><th>Status</th><th>Action</th></tr></thead><tbody>{rentalPlans.map((plan) => <tr key={plan.id}><td><b>{plan.name}</b></td><td>{plan.code}</td><td><strong>{kes(plan.monthlyPriceKes)}</strong></td><td>{plan.listingAllowance}</td><td>{plan.imageAllowance}</td><td>{plan.features.length ? plan.features.join(', ') : 'Standard'}</td><td><span className={`status-pill ${plan.active ? 'status-active' : 'status-suspended'}`}>{plan.active ? 'Active' : 'Disabled'}</span></td><td><button className="admin-reconcile" type="button" disabled={busy} onClick={() => void toggleRentalPlan(plan)}>{plan.active ? 'Disable' : 'Activate'}</button></td></tr>)}{!rentalPlans.length && <tr><td colSpan={8}>No rental plans are configured.</td></tr>}</tbody></table></div></div>
    </section></main>
  </div>

  if (section === 'subscription-management') return <div className="admin-app">
    <MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} role={admin?.role} onLogout={() => void logout()} />
    <main className="admin-main"><header className="admin-topbar"><Link to={portalBase}>Rental dashboard</Link><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ')}</b><small>{admin?.email}</small></span></header><section className="admin-workspace">
      <div className="admin-page-title"><div><span>SUBSCRIPTION CONTROL</span><h1>Subscription Management</h1></div></div>{error && <div className="admin-alert" role="alert"><CircleAlert size={16} />{error}</div>}{notice && <p className="admin-success-message" role="status">{notice}</p>}
      <SubscriptionManagementView overview={subscriptionOverview} plans={rentalPlans} subscriptions={rentalSubscriptions} payments={rentalSubscriptionPayments} tab={subscriptionTab} setTab={setSubscriptionTab} busy={busy} onAction={runSubscriptionAction} onDeletePlan={deleteRentalPlan} onTogglePlan={toggleRentalPlan} onUpdatePlan={updateRentalPlan} onSaveSettings={saveSubscriptionSettings} />
    </section></main>
  </div>

  if (section === 'rental-subscriptions') return <div className="admin-app">
    <MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} role={admin?.role} onLogout={() => void logout()} />
    <main className="admin-main"><header className="admin-topbar"><Link to={portalBase}>Rental dashboard</Link><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ')}</b><small>{admin?.email}</small></span></header><section className="admin-workspace"><div className="admin-page-title"><div><span>SUBSCRIPTION MANAGEMENT</span><h1>Rental Subscriptions</h1></div></div>{error && <div className="admin-alert" role="alert"><CircleAlert size={16} />{error}</div>}<div className="admin-panel"><header><div><h2>Subscribed shops</h2><span>{rentalSubscriptions.length} records</span></div></header><div className="admin-table-wrap"><table className="admin-management-table"><thead><tr><th>Shop</th><th>Plan</th><th>Cycle</th><th>Status</th><th>Amount</th><th>Start</th><th>Expiry</th><th>Next renewal</th><th>Auto-renew</th></tr></thead><tbody>{rentalSubscriptions.map((subscription) => <tr key={subscription.id}><td><b>{subscription.shopName}</b></td><td>{subscription.planName}</td><td>{subscription.billingCycle}</td><td><span className={`status-pill status-${subscription.status}`}>{subscription.status}</span></td><td>{kes(subscription.billingAmountKes)}</td><td>{formatEAT(subscription.startsAt)}</td><td>{formatEAT(subscription.expiresAt)}</td><td>{formatEAT(subscription.nextRenewalAt)}</td><td>{subscription.autoRenew ? 'Enabled' : 'Cancelled'}</td></tr>)}</tbody></table></div></div></section></main>
  </div>

  if (section === 'rental-subscription-payments') return <div className="admin-app">
    <MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} role={admin?.role} onLogout={() => void logout()} />
    <main className="admin-main"><header className="admin-topbar"><Link to={portalBase}>Rental dashboard</Link><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ')}</b><small>{admin?.email}</small></span></header><section className="admin-workspace"><div className="admin-page-title"><div><span>SUBSCRIPTION FINANCE</span><h1>Subscription Payments</h1></div></div>{error && <div className="admin-alert" role="alert"><CircleAlert size={16} />{error}</div>}<div className="admin-panel"><header><div><h2>Payment transactions</h2><span>{rentalSubscriptionPayments.length} records</span></div></header><div className="admin-table-wrap"><table className="admin-management-table"><thead><tr><th>Reference</th><th>Shop</th><th>Plan</th><th>Cycle</th><th>Amount</th><th>Status</th><th>Receipt</th><th>Verified</th></tr></thead><tbody>{rentalSubscriptionPayments.map((payment) => <tr key={payment.id}><td><b>{payment.paymentReference}</b></td><td>{payment.shopName}</td><td>{payment.planName}</td><td>{payment.billingCycle}</td><td>{kes(payment.amountKes)}</td><td><span className={`status-pill status-${payment.status}`}>{payment.status}</span></td><td>{payment.transactionCode || '—'}</td><td>{formatEAT(payment.verifiedAt)}</td></tr>)}</tbody></table></div></div></section></main>
  </div>

  if (section === 'rental-owners') return <div className="admin-app">
    <MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} role={admin?.role} onLogout={() => void logout()} />
    <main className="admin-main"><header className="admin-topbar"><Link to={portalBase}>Rental dashboard</Link><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ')}</b><small>{admin?.email}</small></span></header><section className="admin-workspace"><div className="admin-page-title"><div><span>SHOP OWNER MANAGEMENT</span><h1>Shop Owners</h1></div></div>{error && <div className="admin-alert" role="alert"><CircleAlert size={16} />{error}</div>}{notice && <p className="admin-success-message" role="status">{notice}</p>}<div className="admin-panel"><header><div><h2>Rental shop owners</h2><span>{rentalOwners.length} registered owners</span></div></header><div className="admin-table-wrap"><table className="admin-management-table"><thead><tr><th>Owner</th><th>Contact</th><th>Location</th><th>Verification</th><th>Assigned shops</th><th>Rentals</th><th>Registered</th><th>Status</th><th>Action</th></tr></thead><tbody>{rentalOwners.map((owner) => <tr key={owner.id}><td><b>{owner.sellerName || 'Owner'}</b></td><td><a href={`mailto:${owner.email}`}>{owner.email}</a><small>{owner.phone || 'Phone unavailable'}{owner.whatsapp ? ` · WA ${owner.whatsapp}` : ''}</small></td><td>{owner.town && owner.county ? `${owner.town}, ${owner.county}` : owner.county || '—'}</td><td><span className={`status-pill ${owner.emailVerifiedAt ? 'status-active' : 'status-pending'}`}>{owner.emailVerifiedAt ? 'Verified' : 'Pending'}</span></td><td>{owner.shops.length ? owner.shops.map((shop) => <small key={shop.id}><a href={`/shops/${shop.slug}`} target="_blank" rel="noreferrer">{shop.name}</a> · {shop.status}</small>) : 'No shop assigned'}</td><td>{owner.assignmentCount}</td><td>{formatEAT(owner.createdAt)}</td><td><span className={`status-pill status-${owner.status}`}>{owner.status}</span></td><td><button className="admin-reconcile" type="button" disabled={busy || !owner.emailVerifiedAt} onClick={() => void updateRentalOwner(owner)}>{owner.status === 'active' ? 'Suspend' : 'Reactivate'}</button></td></tr>)}{!rentalOwners.length && <tr><td colSpan={9}>No rental shop owners are registered.</td></tr>}</tbody></table></div></div></section></main>
  </div>

  if (section === 'rental-products') return <div className="admin-app">
    <MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} role={admin?.role} onLogout={() => void logout()} />
    <main className="admin-main"><header className="admin-topbar"><Link to={portalBase}>Rental dashboard</Link><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ')}</b><small>{admin?.email}</small></span></header><section className="admin-workspace"><div className="admin-page-title"><div><span>RENTAL PRODUCT MANAGEMENT</span><h1>Shop Products</h1></div></div>{error && <div className="admin-alert" role="alert"><CircleAlert size={16} />{error}</div>}{notice && <p className="admin-success-message" role="status">{notice}</p>}<div className="admin-panel"><header><div><h2>All rental shop products</h2><span>{rentalProductPagination?.total ?? rentalProducts.length} products</span></div></header><div className="admin-payment-filters"><label>Search products<input value={rentalProductSearch} onChange={(event) => setRentalProductSearch(event.target.value)} placeholder="Product, shop or owner" /></label><label>Status<select value={rentalProductStatus} onChange={(event) => setRentalProductStatus(event.target.value)}><option value="">All statuses</option><option value="published">Published</option><option value="pending_approval">Pending approval</option><option value="suspended">Suspended</option><option value="sold">Sold</option><option value="removed">Removed</option></select></label><button className="admin-reconcile" type="button" onClick={() => { const next = new URLSearchParams(searchParams); if (rentalProductStatus) next.set('productStatus', rentalProductStatus); else next.delete('productStatus'); next.set('section', 'rental-products'); navigate(`${window.location.pathname}?${next}`) }}>Apply filters</button></div><div className="admin-table-wrap"><table className="admin-management-table"><thead><tr><th>Product</th><th>Shop</th><th>Owner</th><th>Category</th><th>Price</th><th>Condition</th><th>Status</th><th>Moderation</th></tr></thead><tbody>{rentalProducts.map((product) => <tr key={product.id}><td><div className="admin-product-cell">{product.imageUrl ? <img src={product.imageUrl} alt="" /> : <Package />}<div><b>{product.title}</b><small>{product.reference}</small></div></div></td><td><b>{product.shopName}</b></td><td>{product.sellerName}</td><td>{product.category}</td><td><strong>{kes(product.priceKes)}</strong></td><td>{product.condition.replaceAll('_', ' ')}</td><td><span className={`status-pill status-${product.status}`}>{product.status.replaceAll('_', ' ')}</span>{product.featured && <small>Featured</small>}</td><td><div className="admin-listing-actions"><button disabled={busy} onClick={() => void moderateRentalProduct(product, { status: product.status === 'published' ? 'suspended' : 'published' })}>{product.status === 'published' ? 'Suspend' : 'Approve'}</button><button disabled={busy} onClick={() => void moderateRentalProduct(product, { featured: !product.featured })}>{product.featured ? 'Unfeature' : 'Feature'}</button><button className="is-danger" disabled={busy} onClick={() => { if (window.confirm(`Remove "${product.title}" from the rental shop?`)) void moderateRentalProduct(product, { status: 'removed' }) }}>Remove</button></div></td></tr>)}{!rentalProducts.length && <tr><td colSpan={8}>No rental shop products match these filters.</td></tr>}</tbody></table></div></div></section></main>
  </div>

  if (section === 'rental-requests') return <div className="admin-app">
    <MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} role={admin?.role} onLogout={() => void logout()} />
    <main className="admin-main"><header className="admin-topbar"><Link to={portalBase}>Rental dashboard</Link><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ')}</b><small>{admin?.email}</small></span></header><section className="admin-workspace">
      <div className="admin-page-title"><div><span>PRODUCT BOOKING CONTROL</span><h1>Rental Requests</h1></div><span>{rentalRequests.length} requests</span></div>{error && <div className="admin-alert" role="alert"><CircleAlert size={16} />{error}</div>}{notice && <p className="admin-success-message" role="status">{notice}</p>}
      <div className="admin-panel"><header><div><h2>Customer product rental requests</h2><span>Seller, customer, period and conflict status</span></div></header><div className="admin-table-wrap"><table className="admin-management-table"><thead><tr><th>Request</th><th>Product</th><th>Shop</th><th>Customer</th><th>Period</th><th>Quantity</th><th>Estimate</th><th>Status</th><th>Action</th></tr></thead><tbody>{rentalRequests.map((item) => <tr key={item.id}><td><strong>{item.reference}</strong><small>{formatEAT(item.createdAt)}</small></td><td><b>{item.productTitle}</b></td><td>{item.shopName}</td><td>{item.customerName}<small><a href={`tel:${item.customerPhone}`}>{item.customerPhone}</a>{item.customerEmail ? ` · ${item.customerEmail}` : ''}</small><small>{[item.area, item.town, item.county].filter(Boolean).join(', ')}</small></td><td>{formatEAT(item.startAt)}<small>to {formatEAT(item.endAt)}</small></td><td>{item.quantity}</td><td>{kes(item.estimatedTotalKes)}</td><td><span className={`status-pill status-${item.status}`}>{item.status}</span></td><td><div className="admin-actions"><button type="button" disabled={busy || item.status === 'active'} onClick={() => void updateRentalRequestAdmin(item.reference, 'active')}>Activate</button><button type="button" disabled={busy || item.status === 'completed'} onClick={() => void updateRentalRequestAdmin(item.reference, 'completed')}>Complete</button><button type="button" disabled={busy || item.status === 'cancelled'} onClick={() => void updateRentalRequestAdmin(item.reference, 'cancelled')}>Cancel</button></div></td></tr>)}</tbody></table>{!rentalRequests.length && !loading && <p className="admin-empty-panel-text">No product rental requests have been submitted.</p>}</div></div>
    </section></main>
  </div>

  if (section === 'rental-orders') return <div className="admin-app">
    <MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} role={admin?.role} onLogout={() => void logout()} />
    <main className="admin-main"><header className="admin-topbar"><Link to={portalBase}>Rental dashboard</Link><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ')}</b><small>{admin?.email}</small></span></header><section className="admin-workspace"><div className="admin-page-title"><div><span>SHOP SALES MONITORING</span><h1>Shop Orders &amp; Sales</h1></div></div><div className="admin-panel"><header><h2>Order ledger status</h2></header><div className="admin-empty-panel"><ShoppingBag /><b>No rental shop order ledger is currently persisted</b><p>Customer checkout, order status and customer complaints cannot be reported from fabricated data. Rental payment history is available under Rental Payments.</p><Link className="admin-reconcile" to={`${portalBase}?section=rental-payments`}>View rental payments</Link></div></div></section></main>
  </div>

  if (section === 'rental-analytics') return <div className="admin-app">
    <MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} role={admin?.role} onLogout={() => void logout()} />
    <main className="admin-main"><header className="admin-topbar"><Link to={portalBase}>Rental dashboard</Link><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ')}</b><small>{admin?.email}</small></span></header><section className="admin-workspace"><div className="admin-page-title"><div><span>REAL DATA ANALYTICS</span><h1>Rental Analytics</h1></div></div>{rentalDashboard && <div className="admin-kpis"><article><span><Store /></span><div><small>Registered shops</small><strong>{rentalDashboard.shops.total}</strong></div></article><article><span><Check /></span><div><small>Active shops</small><strong>{rentalDashboard.shops.active}</strong></div></article><article><span><Box /></span><div><small>Rental products</small><strong>{rentalDashboard.products?.total ?? 0}</strong></div></article><article><span><BadgeDollarSign /></span><div><small>Rental revenue</small><strong>{kes(rentalDashboard.payments?.revenueKes ?? 0)}</strong></div></article><article><span><Clock3 /></span><div><small>Pending applications</small><strong>{rentalDashboard.applications.pending}</strong></div></article></div>}<div className="admin-chart-grid"><section className="admin-chart-panel"><header><div><span>SHOP CATEGORY MIX</span><h3>Shop category distribution</h3></div></header><AdminBarChart label="Registered shops by category" items={(rentalDashboard?.categories ?? []).map((item) => ({ label: item.category, value: item.total }))} /></section><section className="admin-chart-panel"><header><div><span>RENTAL STATUS</span><h3>Active versus expired rentals</h3></div></header><AdminBarChart label="Rental subscription status" items={[{ label: 'Active', value: rentalDashboard?.subscriptions?.active ?? 0 }, { label: 'Expired', value: rentalDashboard?.subscriptions?.expired ?? 0 }]} color="#d49a12" /></section></div></section></main>
  </div>

  if (section === 'physical-shops') return <div className="admin-app">
    <MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} role={admin?.role} onLogout={() => void logout()} />
    <main className="admin-main"><header className="admin-topbar"><Link to={portalBase}>Rental dashboard</Link><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ')}</b><small>{admin?.email}</small></span></header><section className="admin-workspace">
      <div className="admin-page-title"><div><span>PHYSICAL RENTAL INVENTORY</span><h1>Physical Shops</h1></div><button className="admin-reconcile" type="button" onClick={() => setUnitFormOpen((open) => !open)}><Plus size={15} />{unitFormOpen ? 'Close form' : 'Register shop'}</button></div>
      {error && <div className="admin-alert" role="alert"><CircleAlert size={16} />{error}</div>}{notice && <p className="admin-success-message" role="status">{notice}</p>}
      {unitFormOpen && <div className="admin-panel"><header><div><h2>Register a physical shop</h2><span>Shop numbers are assigned in SHOP-0001 format.</span></div></header><form className="admin-rental-unit-form" onSubmit={(event) => void createPhysicalUnit(event)}><label>Shop number<input name="unitNumber" required maxLength={13} placeholder="SHOP-0001" /></label><label>Shop name<input name="name" required maxLength={160} /></label><label>Building<input name="building" required maxLength={160} /></label><label>Market<input name="market" required maxLength={160} /></label><label>Town<input name="town" required maxLength={120} /></label><label>Floor<input name="floor" maxLength={40} /></label><label>Size (m²)<input name="sizeSqm" type="number" min="1" /></label><label>Monthly rent (KES)<input name="monthlyRentKes" type="number" min="1" required /></label><label>Security deposit (KES)<input name="securityDepositKes" type="number" min="0" defaultValue="0" required /></label><label className="wide">Exact location<input name="exactLocation" required maxLength={240} /></label><label className="wide">Description<textarea name="description" rows={3} maxLength={4000} /></label><label className="wide">Facilities, comma separated<input name="facilities" /></label><label className="wide">Photograph URLs, one per line<textarea name="photographs" rows={3} placeholder="HTTPS image URLs" /></label><button className="admin-reconcile" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save physical shop'}</button></form></div>}
      <div className="admin-panel"><header><div><h2>Assign an approved seller</h2><span>Activation and tenancy status are recorded together.</span></div><ShieldCheck /></header><form className="admin-rental-assignment-form" onSubmit={(event) => void assignPhysicalUnit(event)}><label>Approved applicant<select value={assignmentApplicationId} onChange={(event) => setAssignmentApplicationId(event.target.value)} required><option value="">Select applicant</option>{rentalApplications.filter((application) => application.sellerAccountId).map((application) => <option key={application.id} value={application.id}>{application.fullName} · {application.businessName} · {application.applicationReference}</option>)}</select></label><label>Assign by shop number<select value={assignmentUnitId} onChange={(event) => setAssignmentUnitId(event.target.value)} required><option value="">Select available shop number</option>{physicalUnits.filter((unit) => unit.status === 'available').map((unit) => <option key={unit.id} value={unit.id}>{unit.unitNumber} · {unit.name} · {unit.building} · {kes(unit.monthlyRentKes)}/month</option>)}</select></label><label>Tenancy starts<input type="datetime-local" value={tenancyStart} onChange={(event) => setTenancyStart(event.target.value)} required /></label><label>Billing starts<input type="datetime-local" value={billingStart} onChange={(event) => setBillingStart(event.target.value)} required /></label><button className="admin-reconcile" type="submit" disabled={busy || !physicalUnits.some((unit) => unit.status === 'available') || !rentalApplications.some((application) => application.sellerAccountId)}>{busy ? 'Assigning…' : 'Assign shop and activate tenancy'}</button></form></div>
      <div className="admin-panel"><header><div><h2>Physical shop register</h2><span>{physicalUnits.length} units</span></div></header><div className="admin-table-wrap"><table><thead><tr><th>Shop</th><th>Building / market</th><th>Location</th><th>Monthly rent</th><th>Deposit</th><th>Status</th></tr></thead><tbody>{physicalUnits.map((unit) => <tr key={unit.id}><td><strong>{unit.unitNumber} · {unit.name}</strong><small>{unit.floor ?? 'Floor not recorded'}{unit.sizeSqm ? ` · ${unit.sizeSqm} m²` : ''}</small></td><td>{unit.building}<small>{unit.market}</small></td><td>{unit.exactLocation}<small>{unit.town}</small></td><td>{kes(unit.monthlyRentKes)}</td><td>{kes(unit.securityDepositKes)}</td><td><span className={`status-pill status-${unit.status}`}>{unit.status}</span></td></tr>)}{!physicalUnits.length && <tr><td colSpan={6}>No physical rental shops have been registered.</td></tr>}</tbody></table></div></div>
    </section></main>
  </div>

  if (section === 'rental-applications') return <div className="admin-app">
    <MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} onLogout={() => void logout()} />
    <main className="admin-main"><header className="admin-topbar"><Link to="/admin/marketplace/dashboard">Marketplace dashboard</Link><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ')}</b><small>{admin?.email}</small></span></header><section className="admin-workspace"><div className="admin-page-title"><div><span>SHOP MANAGEMENT</span><h1>Rental applications</h1></div><label className="admin-status-filter">Status<select value={rentalStatusFilter} onChange={(event) => { setRentalStatusFilter(event.target.value); const next = new URLSearchParams(searchParams); if (event.target.value) next.set('status', event.target.value); else next.delete('status'); }}><option value="">All</option><option value="submitted">Submitted</option><option value="under_review">Under review</option><option value="additional_info_required">Additional information required</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="withdrawn">Withdrawn</option></select></label></div>{error && <div className="admin-alert" role="alert"><CircleAlert size={16} />{error}</div>}{notice && <p className="admin-success-message" role="status">{notice}</p>}<div className="admin-panel"><header><h2>Online shop requests</h2><span>{rentalApplications.length} applications</span></header><div className="admin-table-wrap"><table><thead><tr><th>Application</th><th>Applicant</th><th>Business</th><th>County</th><th>Plan</th><th>Submitted</th><th>Status</th><th>Actions</th></tr></thead><tbody>{rentalApplications.map((application) => <tr key={application.id}><td><strong>{application.applicationReference}</strong></td><td>{application.fullName}<br /><small>{application.email}</small></td><td>{application.businessName}<br /><small>{application.preferredShopName}</small></td><td>{application.county}</td><td>{application.preferredPlanCode}</td><td>{formatEAT(application.createdAt)}</td><td><span className={`status-pill status-${application.status}`}>{application.status.replaceAll('_', ' ')}</span></td><td>{application.status !== 'approved' && application.status !== 'rejected' && application.status !== 'withdrawn' ? <div className="admin-listing-actions"><button type="button" className="admin-reconcile" disabled={busy} onClick={() => void approveRentalApplication(application)}>Accept</button><button type="button" className="admin-reconcile is-danger" disabled={busy} onClick={() => void declineRentalApplication(application)}>Decline</button></div> : 'Reviewed'}</td></tr>)}{!rentalApplications.length && !loading && <tr><td colSpan={8}>No rental applications found.</td></tr>}</tbody></table></div></div></section></main>
  </div>

  if (section === 'sellers') { const visibleSellerAccounts = sellerAccounts.filter((account) => (!sellerStatusFilter || account.status === sellerStatusFilter) && (!sellerSearch.trim() || `${account.sellerName ?? ''} ${account.email} ${account.phone ?? ''} ${account.town ?? ''} ${account.county ?? ''}`.toLowerCase().includes(sellerSearch.trim().toLowerCase()))); return <div className="admin-app">
    <MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} onLogout={() => void logout()} />
    <main className="admin-main"><header className="admin-topbar"><Link to="/admin/marketplace/dashboard">Marketplace dashboard</Link><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ')}</b><small>{admin?.email}</small></span></header><section className="admin-workspace"><div className="admin-page-title"><div><span>SELLER SUPPORT</span><h1>Seller accounts</h1></div></div>{error && <div className="admin-alert" role="alert"><CircleAlert size={16} />{error}</div>}{notice && <p className="admin-success-message" role="status">{notice}</p>}<div className="admin-panel"><header><div><h2>Seller directory</h2><span>{visibleSellerAccounts.length} matching accounts</span></div></header><div className="admin-payment-filters"><label>Search sellers<input value={sellerSearch} onChange={(event) => setSellerSearch(event.target.value)} placeholder="Name, email, phone, or location" /></label><label>Status<select value={sellerStatusFilter} onChange={(event) => setSellerStatusFilter(event.target.value)}><option value="">All statuses</option><option value="active">Active</option><option value="pending">Pending verification</option><option value="suspended">Suspended</option></select></label></div><div className="admin-table-wrap"><table><thead><tr><th>Seller</th><th>Contact</th><th>Location</th><th>Registered</th><th>Listings</th><th>Completed sales</th><th>Verification</th><th>Status</th><th>Action</th></tr></thead><tbody>{visibleSellerAccounts.map((account) => <tr key={account.id}><td><b>{account.sellerName ?? 'Seller account'}</b></td><td><a href={`mailto:${account.email}`}>{account.email}</a><small>{account.phone ? <a href={`tel:${account.phone}`}>{account.phone}</a> : 'Phone not recorded'}{account.whatsapp ? <> · <a href={`https://wa.me/${account.whatsapp.replace(/[^0-9]/g, '')}`} target="_blank" rel="noreferrer">WhatsApp</a></> : null}</small></td><td>{account.town && account.county ? `${account.town}, ${account.county}` : account.county ?? '—'}<small>{[account.subcounty, account.area].filter(Boolean).join(' · ') || 'Area not recorded'}</small></td><td>{formatEAT(account.createdAt)}</td><td>{account.listingCount}</td><td>{account.completedSales}</td><td><span className={`status-pill ${account.emailVerifiedAt ? 'status-published' : 'status-pending'}`}>{account.emailVerifiedAt ? 'Verified' : 'Pending'}</span></td><td><span className={`status-pill status-${account.status}`}>{account.status}</span></td><td>{account.emailVerifiedAt && ['active', 'suspended'].includes(account.status) && <button className="admin-reconcile" type="button" disabled={busy} onClick={() => void updateSellerStatus(account)}>{account.status === 'active' ? 'Suspend' : 'Reactivate'}</button>}</td></tr>)}{!visibleSellerAccounts.length && !loading && <tr><td colSpan={9}>No seller accounts match these filters.</td></tr>}</tbody></table></div></div></section></main>
  </div> }

  if (section === 'shops') return <div className="admin-app">
    <MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} onLogout={() => void logout()} />
    <main className="admin-main"><header className="admin-topbar"><Link to={portalBase}>Rental dashboard</Link><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ')}</b><small>{admin?.email}</small></span></header><section className="admin-workspace"><div className="admin-page-title"><div><span>RENTED SHOP MANAGEMENT</span><h1>Shop accounts</h1></div><span>{shopAccounts.length} shops</span></div>{error && <div className="admin-alert" role="alert"><CircleAlert size={16} />{error}</div>}{notice && <p className="admin-success-message" role="status">{notice}</p>}<div className="admin-panel"><header><div><h2>Rented shops</h2><span>Seller access and rental plan</span></div><Store /></header><div className="admin-table-wrap"><table><thead><tr><th>Shop</th><th>Owner</th><th>Location</th><th>Rental plan</th><th>Subscription</th><th>Access</th><th>Action</th></tr></thead><tbody>{shopAccounts.map((shop) => <tr key={shop.id}><td><strong>{shop.name}</strong><small><a href={`/marketplace/shops/${encodeURIComponent(shop.slug)}`} target="_blank" rel="noreferrer">/{shop.slug}</a></small><small>{formatEAT(shop.createdAt)}</small></td><td>{shop.sellerName ?? 'Shop owner'}<small>{shop.accountEmail}</small><small>{shop.emailVerifiedAt ? 'Email verified' : 'Email pending'}</small></td><td>{shop.town && shop.county ? `${shop.town}, ${shop.county}` : shop.county ?? '—'}{shop.phone && <small>{shop.phone}</small>}</td><td>{shop.subscription?.planName ?? 'Not assigned'}<small>{shop.subscription ? `${shop.subscription.listingAllowance} products · ${kes(shop.subscription.monthlyPriceKes)}/month` : 'Plan unavailable'}</small></td><td><span className={`status-pill status-${shop.subscription?.status ?? 'pending'}`}>{shop.subscription?.status ?? 'not assigned'}</span>{shop.subscription?.expiresAt && <small>Until {formatEAT(shop.subscription.expiresAt)}</small>}</td><td><span className={`status-pill status-${shop.status}`}>Shop {shop.status}</span><small>Account {shop.accountStatus}</small></td><td>{['active', 'suspended'].includes(shop.status) && <button className="admin-reconcile" type="button" disabled={busy} onClick={() => void updateShopStatus(shop)}>{shop.status === 'active' ? 'Suspend' : 'Reactivate'}</button>}</td></tr>)}{!shopAccounts.length && !loading && <tr><td colSpan={7}>No rented shop accounts found.</td></tr>}</tbody></table></div></div></section></main>
  </div>

  if (section === 'tenancies') return <div className="admin-app"><MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} role={admin?.role} onLogout={() => void logout()} /><main className="admin-main"><header className="admin-topbar"><Link to={portalBase}>Rental dashboard</Link><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ')}</b><small>{admin?.email}</small></span></header><section className="admin-workspace"><div className="admin-page-title"><div><span>RENTAL MANAGEMENT</span><h1>Tenancies</h1></div><span>{rentalTenancies.length} records</span></div>{error && <div className="admin-alert"><CircleAlert size={16} />{error}</div>}<div className="admin-panel"><header><h2>Active and historical tenancies</h2></header><div className="admin-table-wrap"><table><thead><tr><th>Tenancy</th><th>Shop</th><th>Seller</th><th>Term</th><th>Monthly rent</th><th>Status</th><th>Actions</th></tr></thead><tbody>{rentalTenancies.map((item) => <tr key={item.id}><td><strong>{item.tenancyReference}</strong></td><td>{item.unitNumber}<small>{item.unitName}</small></td><td>{item.sellerEmail}<small>{item.sellerStatus}</small></td><td>{formatEAT(item.startsAt)}<small>to {formatEAT(item.endsAt)}</small></td><td>{kes(item.monthlyRentKes)}</td><td><span className={`status-pill status-${item.status}`}>{item.status}</span></td><td>{['active', 'expiring'].includes(item.status) ? <div className="admin-actions"><button type="button" disabled={busy} onClick={() => void renewRentalTenancy(item)}>Renew</button><button type="button" disabled={busy} onClick={() => void terminateRentalTenancy(item)}>Terminate</button></div> : 'Closed'}</td></tr>)}{!rentalTenancies.length && !loading && <tr><td colSpan={7}>No tenancy records found.</td></tr>}</tbody></table></div></div></section></main></div>

  if (section === 'rental-invoices') return <div className="admin-app"><MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} role={admin?.role} onLogout={() => void logout()} /><main className="admin-main"><header className="admin-topbar"><Link to={portalBase}>Rental dashboard</Link><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ')}</b><small>{admin?.email}</small></span></header><section className="admin-workspace"><div className="admin-page-title"><div><span>BILLING MANAGEMENT</span><h1>Rental invoices</h1></div><span>{rentalInvoices.length} invoices</span></div>{error && <div className="admin-alert"><CircleAlert size={16} />{error}</div>}<div className="admin-panel"><header><h2>Monthly rental billing</h2></header><div className="admin-table-wrap"><table><thead><tr><th>Invoice</th><th>Seller</th><th>Tenancy</th><th>Period</th><th>Due</th><th>Amount</th><th>Balance</th><th>Status</th></tr></thead><tbody>{rentalInvoices.map((item) => <tr key={item.id}><td><strong>{item.invoiceReference}</strong></td><td>{item.sellerEmail}</td><td>{item.tenancyReference}</td><td>{item.billingPeriod}</td><td>{formatEAT(item.dueAt)}</td><td>{kes(item.amountKes)}</td><td>{kes(item.balanceKes)}</td><td><span className={`status-pill status-${item.status}`}>{item.status}</span></td></tr>)}{!rentalInvoices.length && !loading && <tr><td colSpan={8}>No rental invoices found.</td></tr>}</tbody></table></div></div></section></main></div>

  if (section === 'rental-payments') return <div className="admin-app"><MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} role={admin?.role} onLogout={() => void logout()} /><main className="admin-main"><header className="admin-topbar"><Link to={portalBase}>Rental dashboard</Link><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ')}</b><small>{admin?.email}</small></span></header><section className="admin-workspace"><div className="admin-page-title"><div><span>M-PESA TRACKING</span><h1>Rental payments</h1></div><span>{rentalPayments.length} payments</span></div>{error && <div className="admin-alert"><CircleAlert size={16} />{error}</div>}<div className="admin-panel"><header><h2>Rental payment history</h2></header><div className="admin-table-wrap"><table><thead><tr><th>Reference</th><th>Invoice</th><th>Seller</th><th>Amount</th><th>Method</th><th>M-Pesa receipt</th><th>Status</th><th>Recorded</th></tr></thead><tbody>{rentalPayments.map((item) => <tr key={item.id}><td><strong>{item.paymentReference}</strong></td><td>{item.invoiceReference}</td><td>{item.sellerEmail}</td><td>{kes(item.amountKes)}</td><td>{item.paymentMethod}</td><td>{item.transactionCode ?? 'Not verified'}</td><td><span className={`status-pill status-${item.status}`}>{item.status}</span></td><td>{formatEAT(item.createdAt)}</td></tr>)}{!rentalPayments.length && !loading && <tr><td colSpan={8}>No rental payments found.</td></tr>}</tbody></table></div></div></section></main></div>

  if (section === 'rental-maintenance') return <div className="admin-app"><MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} role={admin?.role} onLogout={() => void logout()} /><main className="admin-main"><header className="admin-topbar"><Link to={portalBase}>Rental dashboard</Link><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ')}</b><small>{admin?.email}</small></span></header><section className="admin-workspace"><div className="admin-page-title"><div><span>SHOP CARE</span><h1>Rental maintenance</h1></div><span>{rentalMaintenance.length} requests</span></div>{error && <div className="admin-alert"><CircleAlert size={16} />{error}</div>}<div className="admin-panel"><header><h2>Maintenance requests</h2></header><div className="admin-table-wrap"><table><thead><tr><th>Request</th><th>Shop</th><th>Seller</th><th>Issue</th><th>Priority</th><th>Assigned</th><th>Status</th><th>Cost</th></tr></thead><tbody>{rentalMaintenance.map((item) => <tr key={item.id}><td><strong>{item.requestReference}</strong><small>{formatEAT(item.createdAt)}</small></td><td>{item.unitNumber}<small>{item.unitName}</small></td><td>{item.sellerEmail}</td><td>{item.description}</td><td>{item.priority}</td><td>{item.assignedPersonnel ?? 'Unassigned'}</td><td><select value={item.status} disabled={busy} onChange={(event) => void updateRentalMaintenance(item, event.target.value as 'open' | 'assigned' | 'in_progress' | 'completed' | 'rejected')}><option value="open">Open</option><option value="assigned">Assigned</option><option value="in_progress">In progress</option><option value="completed">Completed</option><option value="rejected">Rejected</option></select></td><td>{kes(item.repairCostKes)}</td></tr>)}{!rentalMaintenance.length && !loading && <tr><td colSpan={8}>No maintenance requests found.</td></tr>}</tbody></table></div></div></section></main></div>

/* Migration UI removed
  if (section === '__removed_migrations__') {
    const migration = migrationOverview?.migrations.find((item) => item.migrationId === selectedMigrationId) ?? migrationOverview?.migrations[0] ?? null
    const approved = Boolean(migration && migrationOverview?.approval?.migrationId === migration.migrationId && migrationOverview.approval.checksum === migration.checksum)
    const gatesPassed = Boolean(migration?.gates.filter((gate) => !['GitHub approval', 'Manifest approval', 'Execution eligibility', 'Destructive/permission approval'].includes(gate.name)).every((gate) => gate.status === 'passed'))
    return <div className="admin-app"><MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} role={admin?.role} onLogout={() => void logout()} /><main className="admin-main"><header className="admin-topbar"><Link to={portalBase}>Marketplace dashboard</Link><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ')}</b><small>{admin?.email}</small></span></header><section className="admin-workspace"><div className="admin-page-title"><div><span>OWNER-CONTROLLED DATABASE RELEASE</span><h1>Migration Management</h1></div><span>{migrationOverview?.projectIdentity ?? 'Target unavailable'}</span></div>{error && <div className="admin-alert" role="alert"><CircleAlert size={16} />{error}</div>}{notice && <p className="admin-success-message" role="status">{notice}</p>}<div className="admin-panel"><header><h2>Pending migrations</h2><span>{migrationOverview?.migrations.length ?? 0} registered</span></header>{migrationOverview?.migrations.map((item) => <button type="button" key={item.migrationId} className={`admin-reconcile ${item.migrationId === migration?.migrationId ? 'active' : ''}`} onClick={() => setSelectedMigrationId(item.migrationId)}><strong>{item.migrationId}</strong><small>{item.filename}</small></button>)}</div>{migration && <div className="admin-dashboard-columns"><div className="admin-panel"><header><div><h2>{migration.filename}</h2><span>{migration.description}</span></div><span className={`status-pill ${migration.destructive ? 'status-overdue' : 'status-active'}`}>{migration.destructive ? 'Risk: destructive review' : 'Risk: additive'}</span></header><dl className="rental-shop-facts"><div><dt>Database project</dt><dd>{migration.projectIdentity}</dd></div><div><dt>Target schema</dt><dd>{migration.targetSchema}</dd></div><div><dt>Checksum</dt><dd>{migration.checksum}</dd></div><div><dt>Approval type</dt><dd>{migration.approvalType}</dd></div><div><dt>SQL operations</dt><dd>{migration.approvalScope.operations.join(', ') || 'none'}</dd></div><div><dt>Approval scope tables</dt><dd>{migration.approvalScope.affectedTables.join(', ') || 'none'}</dd></div><div><dt>Execution state</dt><dd>{migration.executionStatus}</dd></div><div><dt>Affected tables</dt><dd>{migration.affectedTables.join(', ') || 'No CREATE/ALTER table match detected'}</dd></div></dl><h3>Approval gates</h3><div className="admin-table-wrap"><table><thead><tr><th>Gate</th><th>Status</th><th>Evidence</th></tr></thead><tbody>{migration.gates.map((gate) => <tr key={gate.name}><td>{gate.name}</td><td><span className={`status-pill ${gate.status === 'passed' ? 'status-active' : gate.status === 'blocked' ? 'status-overdue' : 'status-pending'}`}>{gate.status}</span></td><td>{gate.detail}</td></tr>)}<tr><td>Owner approval</td><td><span className={`status-pill ${approved ? 'status-active' : 'status-pending'}`}>{approved ? 'passed' : 'awaiting'}</span></td><td>{approved ? `Approved by ${migrationOverview?.approval?.approverEmail} until ${formatEAT(migrationOverview?.approval?.expiresAt)}` : 'Exact checksum approval is required.'}</td></tr></tbody></table></div><div className="admin-actions"><button type="button" disabled={busy || !gatesPassed || approved} onClick={() => void approveMigration(migration)}>Record owner decision</button><button type="button" disabled={busy || migration.executionStatus === 'applied' || !approved || !gatesPassed} onClick={() => void authorizeMigrationExecution(migration)}>Authorize production execution</button><button type="button" disabled={busy || !migrationOverview?.durableApprovalRecords?.length} onClick={() => void exportMigrationApprovalRecords()}>Export signed approval records</button></div></div><div className="admin-panel"><header><h2>Complete migration SQL</h2><span>Read-only preview · checksum-bound</span></header><pre className="admin-migration-sql">{migration.sql}</pre><p className="rental-note">Production execution is intentionally disabled in the browser. The protected executor must revalidate every gate, use the migration role, and stop before the database write if any evidence changed.</p></div></div>}</section></main></div>
  }

  */

  if (section === 'categories') return <div className="admin-app">
    <MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} onLogout={() => void logout()} />
    <main className="admin-main"><header className="admin-topbar"><Link to="/admin/marketplace/dashboard">Marketplace dashboard</Link><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ')}</b><small>{admin?.email}</small></span></header><section className="admin-workspace"><div className="admin-page-title"><div><span>MARKETPLACE OPERATIONS</span><h1>Categories</h1></div></div>{error && <div className="admin-alert" role="alert">{error}</div>}<div className="admin-panel"><header><h2>Marketplace categories</h2><span>Manage listing taxonomy</span></header><form className="admin-category-form" onSubmit={createCategory}><label>New category<input required value={categoryName} onChange={(event) => setCategoryName(event.target.value)} placeholder="Category name" /></label><button><Plus size={15} />Add category</button></form>{categoryError && <p className="admin-alert">{categoryError}</p>}<div className="admin-table-wrap"><table><thead><tr><th>Category</th><th>Slug</th><th>State</th><th>Action</th></tr></thead><tbody>{categories.map((category) => <tr key={category.id}><td>{category.name}</td><td>{category.slug}</td><td>{category.active ? 'Active' : 'Disabled'}</td><td><button className="admin-reconcile" onClick={() => void toggleCategory(category)}>{category.active ? 'Disable' : 'Enable'}</button></td></tr>)}</tbody></table></div></div></section></main>
  </div>

  if (section === 'settings') return <div className="admin-app">
    <MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} onLogout={() => void logout()} />
    <main className="admin-main"><header className="admin-topbar"><Link to="/admin/marketplace/dashboard">Marketplace dashboard</Link><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ')}</b><small>{admin?.email}</small></span></header><section className="admin-workspace"><div className="admin-page-title"><div><span>MARKETPLACE OPERATIONS</span><h1>Settings</h1></div></div>{error && <div className="admin-alert" role="alert">{error}</div>}{notice && <p className="admin-success-message" role="status">{notice}</p>}<div className="admin-panel admin-settings-panel"><header><div><h2>Price-based fees</h2><span>Fixed KSh charges by product price. The 1–50 KSh band is free by default.</span></div></header><form className="marketplace-fee-form" onSubmit={saveFees}><FeePriceBandsEditor title="Product posting" bands={feeSettings.publication} disabled={busy} onChange={(publication) => setFeeSettings((current) => ({ ...current, publication }))} /><FeePriceBandsEditor title="Contact viewing" bands={feeSettings.contactUnlock} disabled={busy} onChange={(contactUnlock) => setFeeSettings((current) => ({ ...current, contactUnlock }))} /><label>Listing visibility (days)<input type="number" min="1" max="365" step="1" value={feeSettings.listingExpiryDays} onChange={(event) => setFeeSettings((current) => ({ ...current, listingExpiryDays: Number(event.target.value) }))} /></label><small>Published listings become unavailable when this period ends. Leave a fee blank only while configuring the remaining price ranges.</small><button disabled={busy}>{busy ? 'Saving...' : 'Save fee ranges'}</button></form></div><div className="admin-panel admin-settings-panel"><header><h2>Footer social links</h2><span>Only configured destinations are clickable</span></header><form onSubmit={saveFooterSocialSettings}><label>Facebook profile URL<input type="url" value={footerSocialSettings.facebookUrl} onChange={(event) => setFooterSocialSettings((current) => ({ ...current, facebookUrl: event.target.value }))} placeholder="https://facebook.com/your-page" /></label><label>Instagram profile URL<input type="url" value={footerSocialSettings.instagramUrl} onChange={(event) => setFooterSocialSettings((current) => ({ ...current, instagramUrl: event.target.value }))} placeholder="https://instagram.com/your-profile" /></label><label>TikTok profile URL<input type="url" value={footerSocialSettings.tiktokUrl} onChange={(event) => setFooterSocialSettings((current) => ({ ...current, tiktokUrl: event.target.value }))} placeholder="https://tiktok.com/@your-profile" /></label><label>X profile URL<input type="url" value={footerSocialSettings.xUrl} onChange={(event) => setFooterSocialSettings((current) => ({ ...current, xUrl: event.target.value }))} placeholder="https://x.com/your-profile" /></label><label>YouTube channel URL<input type="url" value={footerSocialSettings.youtubeUrl} onChange={(event) => setFooterSocialSettings((current) => ({ ...current, youtubeUrl: event.target.value }))} placeholder="https://youtube.com/@your-channel" /></label><label>Telegram profile URL<input type="url" value={footerSocialSettings.telegramUrl} onChange={(event) => setFooterSocialSettings((current) => ({ ...current, telegramUrl: event.target.value }))} placeholder="https://t.me/your-profile" /></label><label>WhatsApp mobile number (Kenya)<input type="tel" inputMode="tel" value={footerSocialSettings.whatsappPhone} onChange={(event) => setFooterSocialSettings((current) => ({ ...current, whatsappPhone: event.target.value }))} placeholder="0712 345 678" /></label><label>Public contact email<input type="email" autoComplete="email" value={footerSocialSettings.contactEmail} onChange={(event) => setFooterSocialSettings((current) => ({ ...current, contactEmail: event.target.value }))} placeholder="hello@example.co.ke" /></label><label>Public contact phone (Kenya)<input type="tel" inputMode="tel" value={footerSocialSettings.contactPhone} onChange={(event) => setFooterSocialSettings((current) => ({ ...current, contactPhone: event.target.value }))} placeholder="0712 345 678" /></label><small>Configured social profiles and contact details are linked on the public landing and marketplace footers.</small><button disabled={busy}>{busy ? 'Saving...' : 'Save footer links'}</button></form></div></section></main>
  </div>

  const title = isRentalAdmin && section === 'dashboard' ? 'Rental Operations' : sectionTitles[section] ?? 'Dashboard'
  return <div className="admin-app">
    <MarketplaceAdminSidebar section={section} permissions={admin?.permissions ?? []} onLogout={() => void logout()} />
    <main className="admin-main">
      <header className="admin-topbar"><Link className="admin-header-location" to={portalBase}><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /><span>{isRentalAdmin ? 'RENTAL ADMIN' : 'MARKETPLACE ADMIN'}</span></Link><div><span className="admin-status"><ShieldCheck /> {isRentalAdmin ? 'Rental administration' : 'Marketplace administration'}</span><span className="admin-user"><b>{admin?.role.replaceAll('_', ' ') ?? 'Admin'}</b><small>{admin?.email}</small></span><ChevronDown size={15} /></div></header>
      <section className="admin-workspace"><div className="admin-page-title"><div><span>MARKETPLACE OPERATIONS</span><h1>{title}</h1></div><p><MapPin size={14} /> Kenya</p></div>
        {error && <div className="admin-alert" role="alert"><CircleAlert size={16} />{error}</div>}
        {loading ? <div className="admin-loading">Loading marketplace data…</div> : section === 'dashboard' ? <>
          {isRentalAdmin ? rentalDashboard && <>
            <div className="rental-admin-overview">
              <div className="rental-admin-overview-heading"><div><span>LIVE OPERATIONS</span><h2>Rental portfolio</h2><p>Monitor occupancy, revenue, approvals, and items needing attention.</p></div><strong>{kes(rentalDashboard.payments?.revenueKes ?? 0)}<small>Confirmed revenue</small></strong></div>
              <div className="admin-kpis rental-admin-kpis">
                <Link className="admin-metric-card" to={`${portalBase}?section=shops`}><span><Store /></span><div><small>Shop accounts</small><strong>{rentalDashboard.shops.total.toLocaleString('en-KE')}</strong><em>{rentalDashboard.shops.active.toLocaleString('en-KE')} active</em></div></Link>
                <Link className="admin-metric-card" to={`${portalBase}?section=tenancies`}><span><Check /></span><div><small>Active tenancies</small><strong>{(rentalDashboard.tenancies?.active ?? 0).toLocaleString('en-KE')}</strong><em>{(rentalDashboard.tenancies?.expiring ?? 0).toLocaleString('en-KE')} expiring</em></div></Link>
                <Link className="admin-metric-card" to={`${portalBase}?section=rental-invoices`}><span><CircleAlert /></span><div><small>Overdue invoices</small><strong>{(rentalDashboard.invoices?.overdue ?? 0).toLocaleString('en-KE')}</strong><em>{(rentalDashboard.invoices?.unpaid ?? 0).toLocaleString('en-KE')} unpaid</em></div></Link>
                <Link className="admin-metric-card" to={`${portalBase}?section=rental-applications`}><span><Clock3 /></span><div><small>Pending applications</small><strong>{rentalDashboard.applications.pending.toLocaleString('en-KE')}</strong><em>{rentalDashboard.applications.total.toLocaleString('en-KE')} total</em></div></Link>
                <Link className="admin-metric-card" to={`${portalBase}?section=rental-maintenance`}><span><Activity /></span><div><small>Open maintenance</small><strong>{(rentalDashboard.maintenance?.open ?? 0).toLocaleString('en-KE')}</strong><em>{(rentalDashboard.maintenance?.total ?? 0).toLocaleString('en-KE')} requests</em></div></Link>
              </div>
            </div>
            <div className="admin-chart-grid rental-admin-chart-grid">
              <section className="admin-chart-panel"><header><div><span>SHOP DISTRIBUTION</span><h3>Shops by category</h3></div></header><AdminLineChart label="Shop counts by category" color="#2467df" points={(rentalDashboard.categories ?? []).map((item) => ({ label: item.category, value: item.total }))} /></section>
              <section className="admin-chart-panel"><header><div><span>INVENTORY HEALTH</span><h3>Units and rentals</h3></div></header><AdminBarChart label="Rental unit status distribution" color="#d49a12" items={[{ label: 'Available', value: rentalDashboard.units?.available ?? 0 }, { label: 'Occupied', value: rentalDashboard.units?.occupied ?? 0 }, { label: 'Active rent', value: rentalDashboard.tenancies?.active ?? 0 }, { label: 'Expiring', value: rentalDashboard.tenancies?.expiring ?? 0 }]} /></section>
            </div>
            <div className="rental-admin-control-grid">
              <section className="admin-panel rental-admin-queue"><header><div><h2>Needs attention</h2><span>Priority queue</span></div></header><div className="rental-admin-queue-list">
                <Link to={`${portalBase}?section=rental-applications&status=pending`}><span className="queue-icon queue-warning"><Clock3 /></span><div><b>Applications to review</b><small>{rentalDashboard.applications.pending.toLocaleString('en-KE')} pending applications</small></div><strong>{rentalDashboard.applications.pending}</strong></Link>
                <Link to={`${portalBase}?section=rental-invoices`}><span className="queue-icon queue-danger"><CreditCard /></span><div><b>Overdue invoices</b><small>Follow up unpaid tenancy balances</small></div><strong>{rentalDashboard.invoices?.overdue ?? 0}</strong></Link>
                <Link to={`${portalBase}?section=rental-maintenance`}><span className="queue-icon queue-neutral"><CircleAlert /></span><div><b>Maintenance requests</b><small>{rentalDashboard.maintenance?.open ?? 0} currently open</small></div><strong>{rentalDashboard.maintenance?.open ?? 0}</strong></Link>
                <Link to={`${portalBase}?section=rental-products&productStatus=pending_payment`}><span className="queue-icon queue-blue"><Box /></span><div><b>Product approvals</b><small>{rentalDashboard.products?.pendingApproval ?? 0} awaiting review</small></div><strong>{rentalDashboard.products?.pendingApproval ?? 0}</strong></Link>
              </div></section>
              <section className="admin-panel rental-admin-controls"><header><div><h2>Admin controls</h2><span>Frequently used actions</span></div></header><div className="rental-admin-actions"><Link to={`${portalBase}?section=rental-applications`}><Clock3 /><span><b>Review applications</b><small>{rentalDashboard.applications.pending} awaiting action</small></span><ArrowRight /></Link><Link to={`${portalBase}?section=physical-shops`}><Store /><span><b>Manage shop units</b><small>{rentalDashboard.units?.available ?? 0} available units</small></span><ArrowRight /></Link><Link to={`${portalBase}?section=tenancies`}><Activity /><span><b>Control tenancies</b><small>{rentalDashboard.tenancies?.expiring ?? 0} expiring soon</small></span><ArrowRight /></Link><Link to={`${portalBase}?section=rental-invoices`}><CreditCard /><span><b>Review invoices</b><small>{rentalDashboard.invoices?.unpaid ?? 0} unpaid invoices</small></span><ArrowRight /></Link><Link to={`${portalBase}?section=rental-maintenance`}><CircleAlert /><span><b>Assign maintenance</b><small>{rentalDashboard.maintenance?.open ?? 0} open requests</small></span><ArrowRight /></Link><Link to={`${portalBase}?section=rental-products`}><Box /><span><b>Moderate products</b><small>Approve or suspend listings</small></span><ArrowRight /></Link><Link to={`${portalBase}?section=rental-payments`}><BadgeDollarSign /><span><b>Review payments</b><small>{rentalDashboard.payments?.pending ?? 0} pending attempts</small></span><ArrowRight /></Link><Link to={`${portalBase}?section=rental-plans`}><Settings /><span><b>Configure rental plans</b><small>Pricing and listing allowances</small></span><ArrowRight /></Link><Link to={`${portalBase}?section=rental-owners`}><UserRound /><span><b>Manage shop owners</b><small>Review owner accounts and access</small></span><ArrowRight /></Link></div></section>
            </div>
          </> : dashboard && <>
            <div className="admin-kpis"><Link to="/admin/marketplace/dashboard?section=listings" className="admin-metric-card"><span><Box /></span><div><small>Total products</small><strong>{dashboard.listings.total.toLocaleString('en-KE')}</strong><em>{dashboard.listings.published.toLocaleString('en-KE')} published</em></div></Link><Link to="/admin/marketplace/dashboard?section=listings&listingStatus=published" className="admin-metric-card"><span><Check /></span><div><small>Active listings</small><strong>{dashboard.listings.published.toLocaleString('en-KE')}</strong><em>Currently public</em></div></Link><Link to="/admin/marketplace/dashboard?section=listings&listingStatus=pending_payment" className="admin-metric-card"><span><Clock3 /></span><div><small>Pending approvals</small><strong>{dashboard.listings.pendingPayment.toLocaleString('en-KE')}</strong><em>Awaiting publication</em></div></Link><Link to="/admin/marketplace/dashboard?section=reports" className="admin-metric-card"><span><CircleAlert /></span><div><small>Reported listings</small><strong>{dashboard.reports.open.toLocaleString('en-KE')}</strong><em>Open reports</em></div></Link><Link to="/admin/marketplace/dashboard?section=sellers" className="admin-metric-card"><span><ShieldCheck /></span><div><small>Total sellers</small><strong>{dashboard.sellers.total.toLocaleString('en-KE')}</strong><em>Registered accounts</em></div></Link><Link to="/admin/marketplace/dashboard?section=sellers&sellerStatus=active" className="admin-metric-card"><span><UserRound /></span><div><small>Active sellers</small><strong>{dashboard.sellers.active.toLocaleString('en-KE')}</strong><em>Verified and active</em></div></Link><Link to="/admin/marketplace/dashboard?section=sellers&sellerStatus=suspended" className="admin-metric-card"><span><ShieldCheck /></span><div><small>Suspended sellers</small><strong>{dashboard.sellers.suspended.toLocaleString('en-KE')}</strong><em>Access revoked</em></div></Link><Link to="/admin/marketplace/dashboard?section=buyers" className="admin-metric-card"><span><MessageSquareText /></span><div><small>Total enquiries</small><strong>{dashboard.enquiries.completed.toLocaleString('en-KE')}</strong><em>Verified unlocks</em></div></Link><Link to="/admin/marketplace/dashboard?section=listings&listingStatus=sold" className="admin-metric-card"><span><BadgeDollarSign /></span><div><small>Completed sales</small><strong>{dashboard.listings.sold.toLocaleString('en-KE')}</strong><em>Seller-marked sold</em></div></Link><Link to="/admin/marketplace/dashboard?section=reports" className="admin-metric-card"><span><Trash2 /></span><div><small>Rejected listings</small><strong>{dashboard.listings.suspended.toLocaleString('en-KE')}</strong><em>Suspended / rejected</em></div></Link></div>
            <div className="admin-panel"><header><h2>Recent listings</h2><Link to="/admin/marketplace/dashboard?section=listings">View listings <ArrowRight size={14} /></Link></header><div className="admin-table-wrap"><table><thead><tr><th>Listing</th><th>Category</th><th>Location</th><th>Price</th><th>Status</th></tr></thead><tbody>{dashboard.recentListings.length ? dashboard.recentListings.map((item) => <tr key={item.reference}><td><b>{item.title}</b><small>{item.reference}</small></td><td>{item.category}</td><td>{item.county}</td><td>{kes(item.priceKes)}</td><td><span className={`status-pill status-${item.status}`}>{item.status.replaceAll('_', ' ')}</span></td></tr>) : <tr><td colSpan={5}>No listings have been submitted.</td></tr>}</tbody></table></div></div>
            <div className="admin-small-stats"><span><b>Pending payment</b>{dashboard.listings.pendingPayment}</span><span><b>Sold</b>{dashboard.listings.sold}</span><span><b>Suspended</b>{dashboard.listings.suspended}</span><span><b>Failed payments</b>{dashboard.payments.failed}</span><span><b>Ambiguous payments</b>{dashboard.payments.ambiguous}</span></div>
          </>}
        </> : section === 'listings' ? <div className="admin-panel"><header><div><h2>Marketplace listings</h2><span>{listingPagination?.total ?? listings.length} records</span></div></header><div className="admin-payment-filters"><label>Search listings<input value={listingSearchInput} onChange={(event) => setListingSearchInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); setListingSearch(listingSearchInput.trim()); setListingPage(1) } }} placeholder="Product name or reference" /></label><button type="button" className="admin-reconcile" onClick={() => { setListingSearch(listingSearchInput.trim()); setListingPage(1) }}>Search</button><label>Status<select value={listingStatusFilter} onChange={(event) => { setListingStatusFilter(event.target.value); setListingPage(1) }}><option value="">All statuses</option><option value="published">Active</option><option value="pending_payment">Pending approval</option><option value="suspended">Rejected / suspended</option><option value="sold">Sold</option><option value="expired">Expired</option></select></label></div><div className="admin-table-wrap"><table><thead><tr><th>Listing</th><th>Seller</th><th>Category</th><th>Condition</th><th>Location</th><th>Price</th><th>Listed</th><th>Status</th><th>Actions</th></tr></thead><tbody>{listings.length ? listings.map((item) => <tr key={item.reference}><td><b>{item.title}</b><small>{item.reference}</small></td><td>{item.sellerName ?? '—'}<small>{item.sellerEmail ?? ''}</small></td><td>{item.category}</td><td>{item.condition?.replaceAll('_', ' ') ?? '—'}</td><td>{item.town}, {item.county}</td><td>{kes(item.priceKes)}</td><td>{formatEAT(item.createdAt)}</td><td><span className={`status-pill status-${item.status}`}>{item.status.replaceAll('_', ' ')}</span></td><td className="admin-actions">{item.status === 'published' && <><button disabled={busy} onClick={() => void changeListingStatus(item.reference, 'suspended')}>Suspend</button><button disabled={busy} onClick={() => void changeListingStatus(item.reference, 'sold')}>Sold</button><button className="is-danger" disabled={busy} onClick={() => { if (window.confirm(`Remove "${item.title}" from public Marketplace access?`)) void changeListingStatus(item.reference, 'removed') }}>Remove</button></>}{item.status === 'suspended' && <button disabled={busy} onClick={() => void changeListingStatus(item.reference, 'published')}>Restore</button>}{item.status !== 'removed' && <button className="is-danger" disabled={busy} onClick={() => { if (window.confirm(`Remove "${item.title}" permanently from public Marketplace access?`)) void changeListingStatus(item.reference, 'removed') }}>Remove</button>}</td></tr>) : <tr><td colSpan={6}>No listings found.</td></tr>}</tbody></table></div></div> : section === 'payments' ? <div className="admin-panel admin-payments-panel"><header><div><h2>Marketplace payments</h2><span>{paymentPagination?.total ?? payments.length} recorded payment entries</span></div><button className="admin-reconcile" type="button" disabled={!payments.length} onClick={exportPaymentsCsv}>Export CSV</button></header><div className="admin-payment-filters"><label>Status<select value={paymentStatusFilter} onChange={(event) => { setPaymentStatusFilter(event.target.value); setPaymentPage(1) }}><option value="">All statuses</option><option value="initiated">Initiated</option><option value="pending">Pending</option><option value="processing">Processing</option><option value="ambiguous">Needs review</option><option value="succeeded">Verified</option><option value="failed">Failed</option><option value="cancelled">Cancelled</option><option value="expired">Expired</option><option value="reversed">Reversed</option><option value="refunded">Refunded</option></select></label><label>Purpose<select value={paymentPurposeFilter} onChange={(event) => { setPaymentPurposeFilter(event.target.value); setPaymentPage(1) }}><option value="">All purposes</option><option value="PRODUCT_PUBLICATION">Publication</option><option value="CONTACT_UNLOCK">Contact unlock</option></select></label></div><div className="admin-table-wrap"><table><thead><tr><th>Payment reference</th><th>Purpose</th><th>Listing</th><th>Amount</th><th>Status</th><th>M-Pesa receipt</th><th>Transaction time</th><th>Verified at</th><th>Created</th><th>Action</th></tr></thead><tbody>{payments.length ? payments.map((payment) => <tr key={payment.reference}><td>{payment.reference}</td><td>{payment.purpose.replaceAll('_', ' ')}</td><td>{payment.listingReference ?? '—'}</td><td>{kes(payment.amountKes)}</td><td><span className={`status-pill status-${payment.status}`}>{payment.status}</span></td><td>{payment.providerReceipt ?? '—'}</td><td>{payment.transactionAt ? new Date(payment.transactionAt).toLocaleString('en-KE') : '—'}</td><td>{payment.verifiedAt ? new Date(payment.verifiedAt).toLocaleString('en-KE') : '—'}</td><td>{new Date(payment.createdAt).toLocaleString('en-KE')}</td><td>{['pending', 'ambiguous'].includes(payment.status) && <button className="admin-reconcile" disabled={busy} onClick={() => void reconcilePayment(payment.reference)}>Reconcile</button>}</td></tr>) : <tr><td colSpan={10}>No marketplace payments match these filters.</td></tr>}</tbody></table></div><footer className="admin-payment-pagination"><span>{paymentPagination ? `Page ${paymentPagination.page} · ${paymentPagination.total} payments` : 'Payment records'}</span><div><button className="admin-reconcile" type="button" disabled={busy || paymentPage <= 1} onClick={() => setPaymentPage((page) => Math.max(1, page - 1))}>Previous</button><button className="admin-reconcile" type="button" disabled={busy || !paymentPagination?.hasMore} onClick={() => setPaymentPage((page) => page + 1)}>Next</button></div></footer></div> : section === 'reports' ? <div className="admin-panel"><header><h2>Listing reports</h2><span>{reports.length} open reports</span></header><div className="admin-table-wrap"><table><thead><tr><th>Listing</th><th>Reason</th><th>Details</th><th>Reporter</th><th>Received</th><th>Actions</th></tr></thead><tbody>{reports.length ? reports.map((report) => <tr key={report.id}><td><b>{report.title}</b><small>{report.reference}</small></td><td>{report.reason}</td><td>{report.details || '—'}</td><td>{report.reporterEmail || '—'}</td><td>{new Date(report.createdAt).toLocaleString('en-KE')}</td><td><div className="admin-listing-actions"><button disabled={busy} onClick={() => void updateReport(report.id, 'reviewed')}>Review</button><button disabled={busy} onClick={() => { void changeListingStatus(report.reference, 'suspended'); void updateReport(report.id, 'resolved') }}>Suspend listing</button><button className="is-danger" disabled={busy} onClick={() => { if (window.confirm(`Remove "${report.title}" from public Marketplace access?`)) { void changeListingStatus(report.reference, 'removed'); void updateReport(report.id, 'resolved') } }}>Remove listing</button><button disabled={busy} onClick={() => void updateReport(report.id, 'dismissed')}>Dismiss</button></div></td></tr>) : <tr><td colSpan={6}>No open listing reports.</td></tr>}</tbody></table></div></div> : <div className="admin-panel"><header><h2>Marketplace categories</h2><span>Manage listing taxonomy</span></header><form className="admin-category-form" onSubmit={createCategory}><label>New category<input required value={categoryName} onChange={(event) => setCategoryName(event.target.value)} placeholder="Category name" /></label><button><Plus size={15} />Add category</button></form>{categoryError && <p className="admin-alert">{categoryError}</p>}<div className="admin-table-wrap"><table><thead><tr><th>Category</th><th>Slug</th><th>State</th></tr></thead><tbody>{categories.map((category) => <tr key={category.id}><td>{category.name}</td><td>{category.slug}</td><td>{category.active ? 'Active' : 'Disabled'}</td></tr>)}</tbody></table></div></div>}
      </section>
    </main>
  </div>
}
