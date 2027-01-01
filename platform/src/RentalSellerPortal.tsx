import { useEffect, useState, type FormEvent } from 'react'
import { Activity, ArrowRight, Bell, CalendarDays, Check, CircleHelp, ClipboardList, CreditCard, Crown, ExternalLink, FileText, LayoutDashboard, LogOut, Megaphone, Menu, MessageCircle, MessageSquare, Package, Pencil, Phone, PhoneCall, Plus, ReceiptText, RefreshCcw, RotateCcw, Search, ShieldCheck, Star, Store, Trash2, UserRound, Users, WalletCards, Wrench, X } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { marketplaceFetch } from './api'
import { RentalProductCreateForm } from './RentalProductCreatePage'
import { SiteImage } from './SiteImages'

type Section = 'dashboard' | 'subscription' | 'shop' | 'products' | 'add-product' | 'rental-requests' | 'active-rentals' | 'returns' | 'calendar' | 'customers' | 'earnings' | 'transactions' | 'reviews' | 'promotions' | 'messages' | 'notifications' | 'settings' | 'support' | 'finance' | 'agreement' | 'maintenance' | 'account'
type SellerProfile = { id: string; email: string; sellerId: string; name: string; phone: string; whatsapp: string | null; countyCode: string; county: string; subcounty: string; town: string; area: string | null }
type Product = { id: string; reference: string; slug: string; title: string; description: string; condition: string; priceKes: number; negotiable: boolean; rentalAvailable?: boolean; rentalDailyRateKes?: number | null; rentalAvailableFrom?: string | null; rentalAvailableTo?: string | null; status: string; categoryId: string; category: string; subcategoryId: string | null; createdAt: string; publishedAt: string | null; imageUrl: string | null }
type Category = { id: string; name: string }
type Invoice = { id: string; invoiceReference: string; billingPeriod: string; dueAt: string; amountKes: number; paidKes: number; balanceKes: number; status: string; createdAt: string }
type Payment = { paymentReference: string; invoiceReference: string; billingPeriod: string; amountKes: number; paymentMethod: string; transactionCode: string | null; status: string; verifiedAt: string | null; receiptUrl: string | null }
type MaintenanceRequest = { id: string; requestReference: string; description: string; priority: string; status: string; assignedPersonnel: string | null; repairCostKes: number; resolutionNotes: string | null; createdAt: string }
type RentalNotification = { id: string; type: string; title: string; body: string; readAt: string | null; createdAt: string }
type RentalRequest = { id: string; reference: string; productId: string; productTitle: string; productSlug: string; customerName: string; customerPhone: string; customerEmail: string | null; county: string | null; town: string | null; area: string | null; startAt: string; endAt: string; quantity: number; dailyRateKes: number; estimatedTotalKes: number; notes: string | null; status: 'pending' | 'accepted' | 'active' | 'completed' | 'declined' | 'cancelled' | 'expired'; sellerResponse: string | null; createdAt: string }
type ShopProfileImageSlot = 'logo' | 'cover'
type RentalDashboard = {
  shop: { id: string; number: string; name: string; status: string; publicShop: { id: string; name: string; slug: string; status: string } | null }
  tenancy: { reference: string; status: string; startsAt: string; endsAt: string; monthlyRentKes: number; securityDepositKes: number }
  products: { total: number; active: number; pendingApproval: number; drafts: number; unavailable: number; views: number }
  rent: { outstandingBalanceKes: number; nextDueAt: string | null; nextBillingPeriod: string | null }
  invoices: Pick<Invoice, 'invoiceReference' | 'billingPeriod' | 'dueAt' | 'amountKes' | 'balanceKes' | 'status'>[]
  recentPayments: { paymentReference: string; amountKes: number; status: string; createdAt: string }[]
  recentMaintenance: Pick<MaintenanceRequest, 'id' | 'requestReference' | 'status' | 'priority' | 'createdAt'>[]
}
type RentalShop = {
  physicalShop: { id: string; number: string; name: string; building: string; market: string; town: string; location: string; floor: string | null; sizeSqm: number | null; photographs: string[] }
  profile: { id: string; name: string; slug: string; description: string | null; status: string; logoUrl: string | null; coverUrl: string | null; category: string | null; mpesaTillNumber: string | null; deliveryLocations?: string[]; whatsapp: string | null } | null
  tenancy: RentalDashboard['tenancy']
}
type Agreement = { tenancyReference: string; assignmentReference: string; shopNumber: string; shopName: string; startsAt: string; endsAt: string; monthlyRentKes: number; securityDepositKes: number; status: string; documentUrl: string | null }
type SubscriptionPlan = { id: string; code: string; name: string; description: string | null; monthlyPriceKes: number; annualPriceKes: number; listingAllowance: number; imageAllowance: number; features: string[]; freePlan: boolean; recommended: boolean; gracePeriodDays: number; sortOrder: number; active: boolean }
type SubscriptionStatus = { active: boolean; subscription: { id: string; status: string; billingCycle: string; billingAmountKes: number; startsAt: string | null; expiresAt: string | null; nextRenewalAt: string | null; autoRenew: boolean } | null; plan: SubscriptionPlan | null; publishedProducts: number; remainingCapacity: number; maxImages: number; payments: { paymentReference: string; amountKes: number; billingCycle: string; status: string; transactionCode: string | null; verifiedAt: string | null; createdAt: string }[] }
type TenancyHistory = { assignmentReference: string; assignmentStatus: string; tenancyReference: string; tenancyStatus: string; startsAt: string; endsAt: string; monthlyRentKes: number; unitNumber: string; unitName: string }

const root = '/api/v1/marketplace/rental-seller'
const formatKes = (value: number) => `KSh ${new Intl.NumberFormat('en-KE').format(value)}`
const formatDate = (value: string | null | undefined) => value ? new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium' }).format(new Date(value)) : 'Not recorded'
const formatShopNumber = (value: string) => {
  const digits = value.trim().match(/^(?:SHOP-)?(\d+)$/i)?.[1]
  return digits ? `SHOP-${digits.padStart(4, '0')}` : value.trim().toUpperCase()
}
const isStandardPlan = (plan: SubscriptionPlan) => plan.freePlan || plan.monthlyPriceKes <= 0 || /standard|free/i.test(`${plan.code} ${plan.name}`)
const subscriptionPlanCycle = (plan: SubscriptionPlan): 'monthly' | 'annual' => /annual|year/i.test(`${plan.code} ${plan.name}`) ? 'annual' : 'monthly'
const subscriptionPlanPrice = (plan: SubscriptionPlan, cycle = subscriptionPlanCycle(plan)) => isStandardPlan(plan) ? 0 : cycle === 'annual' ? (plan.annualPriceKes || plan.monthlyPriceKes * 12) : plan.monthlyPriceKes
const sections: { id: Section; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'subscription', label: 'My Subscription', icon: CreditCard },
  { id: 'shop', label: 'My Shop', icon: Store },
  { id: 'products', label: 'My Products', icon: Package },
  { id: 'add-product', label: 'Add New Product', icon: Plus },
  { id: 'rental-requests', label: 'Product Rental Requests', icon: ClipboardList },
  { id: 'active-rentals', label: 'Active Product Rentals', icon: Package },
  { id: 'returns', label: 'Rental Returns', icon: RotateCcw },
  { id: 'calendar', label: 'Availability Calendar', icon: CalendarDays },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'earnings', label: 'Earnings', icon: WalletCards },
  { id: 'transactions', label: 'Transactions', icon: CreditCard },
  { id: 'reviews', label: 'Reviews & Ratings', icon: Star },
  { id: 'promotions', label: 'Promotions', icon: Megaphone },
  { id: 'messages', label: 'Messages', icon: MessageSquare },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'settings', label: 'Shop Settings', icon: Wrench },
  { id: 'support', label: 'Help & Support', icon: CircleHelp },
  { id: 'finance', label: 'Shop Rent & Payments', icon: WalletCards },
  { id: 'agreement', label: 'Tenancy Agreement', icon: FileText },
  { id: 'maintenance', label: 'Shop Maintenance', icon: Wrench },
  { id: 'account', label: 'Account & Security', icon: UserRound },
]

async function rentalRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await marketplaceFetch(path, init)
  const payload = await response.json().catch(() => ({})) as { data?: T; error?: { message?: string } }
  if (!response.ok) {
    const error = new Error(payload.error?.message ?? 'Rental seller data is unavailable.')
    Object.assign(error, { status: response.status })
    throw error
  }
  return payload.data as T
}

function RentalSubscriptionView({ subscriptionStatus, subscriptionPlans, subscriptionBusy, selectSubscription, openSubscriptionSelection, cancelSubscriptionRenewal }: { subscriptionStatus: SubscriptionStatus | null; subscriptionPlans: SubscriptionPlan[]; subscriptionBusy: boolean; selectSubscription: (plan: SubscriptionPlan, cycle: 'monthly' | 'annual') => Promise<void>; openSubscriptionSelection: (plan: SubscriptionPlan, cycle: 'monthly' | 'annual') => void; cancelSubscriptionRenewal: () => Promise<void> }) {
  const [showStatusDetails, setShowStatusDetails] = useState(false)
  const currentPlanId = subscriptionStatus?.plan?.id
  const featuredPlan = subscriptionPlans.find((plan) => plan.recommended) ?? subscriptionPlans.find((plan) => plan.code.toLowerCase().includes('monthly')) ?? subscriptionPlans[1]
  const order = (plan: SubscriptionPlan) => isStandardPlan(plan) ? 0 : /monthly/i.test(`${plan.code} ${plan.name}`) ? 1 : /annual|year/i.test(`${plan.code} ${plan.name}`) ? 2 : 3
  const orderedPlans = [...subscriptionPlans].sort((left, right) => order(left) - order(right) || left.sortOrder - right.sortOrder)
  return <>
    <section className="rental-subscription-hero">
      <div className="rental-subscription-hero-icon"><Crown size={30} /></div>
      <div><span>RENTAL BUSINESS</span><h2>My Subscription</h2><p>Choose a plan to start posting your products and grow your rental business.</p></div>
      <aside><strong>Current Plan</strong><b>{subscriptionStatus?.plan?.name ?? 'Not recorded'}</b><small className={subscriptionStatus?.active ? 'active' : ''}>Status: {subscriptionStatus?.active ? 'Active' : 'Inactive'}</small><button type="button" className="rental-status-details-toggle" onClick={() => setShowStatusDetails((open) => !open)} aria-expanded={showStatusDetails}>{showStatusDetails ? 'Hide details' : 'View details'}</button>{showStatusDetails && subscriptionStatus?.subscription && <div className="rental-status-details"><span>Cycle: {subscriptionStatus.subscription.billingCycle}</span><span>Expires: {formatDate(subscriptionStatus.subscription.expiresAt)}</span><span>Published: {subscriptionStatus.publishedProducts}/{subscriptionStatus.plan?.listingAllowance ?? 0}</span></div>}</aside>
    </section>
    <div className="rental-subscription-grid">
      {orderedPlans.map((plan) => {
        const isFeatured = plan.id === featuredPlan?.id
        const isStandard = isStandardPlan(plan)
        const cycle = subscriptionPlanCycle(plan)
        const isAnnual = cycle === 'annual'
        const amount = subscriptionPlanPrice(plan, cycle)
        const isCurrent = currentPlanId === plan.id
        const needsPayment = !isStandard && amount > 0
        const discount = isAnnual && plan.annualPriceKes > 0 && plan.annualPriceKes < plan.monthlyPriceKes * 12 ? Math.round((1 - plan.annualPriceKes / (plan.monthlyPriceKes * 12)) * 100) : 0
        return <article className={`rental-subscription-plan ${isFeatured ? 'featured' : ''} ${isStandard ? 'standard' : ''}`} key={plan.id}>
          {isFeatured && <b className="rental-plan-badge"><Star size={12} fill="currentColor" /> Most Popular</b>}
          <header><div className="rental-plan-icon">{isStandard ? <Star size={22} fill="currentColor" /> : <CalendarDays size={22} />}</div><div><span>{plan.code}</span><h2>{plan.name}</h2><p>{plan.description || (isStandard ? 'Perfect for small sellers' : isAnnual ? 'Best value for long-term growth' : 'Good for growing business')}</p></div></header>
          <strong className="rental-plan-price">{isStandard ? 'Free' : `KSh ${amount.toLocaleString('en-KE')}`}<small>{isStandard ? '/ month' : isAnnual ? '/ year' : '/ month'}</small></strong>
          {discount > 0 && <b className="rental-plan-saving">Save {discount}%</b>}
          <ul>{plan.features.map((feature) => <li key={feature}><Check size={14} /> {feature}</li>)}<li><Check size={14} /> List up to {plan.listingAllowance} products</li><li><Check size={14} /> Up to {plan.imageAllowance} images per product</li></ul>
          {isCurrent ? <button type="button" className="rental-subscription-current" disabled>Current plan</button> : <button type="button" className={needsPayment ? 'rental-subscription-pay' : 'rental-subscription-outline'} disabled={subscriptionBusy} onClick={() => needsPayment ? openSubscriptionSelection(plan, cycle) : void selectSubscription(plan, cycle)}>{needsPayment ? <><CreditCard size={16} /> Subscribe {isAnnual ? 'Annually' : 'Monthly'}</> : <><RefreshCcw size={16} /> Select {plan.name}</>}</button>}
          {subscriptionStatus?.subscription?.autoRenew && isCurrent && <button type="button" className="rental-subscription-outline" onClick={() => void cancelSubscriptionRenewal()} disabled={subscriptionBusy}>Cancel auto-renewal</button>}
        </article>
      })}
    </div>
    <footer className="rental-subscription-support"><div><PhoneCall size={24} /></div><p>Need help? Contact our support team for assistance with your subscription.</p><a href="https://wa.me/254700000000" target="_blank" rel="noreferrer"><MessageCircle size={17} /> Chat on WhatsApp</a></footer>
  </>
}

export function RentalSellerPortalPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [section, setSection] = useState<Section>(() => {
    const requested = searchParams.get('section')
    return sections.some((item) => item.id === requested) ? requested as Section : 'dashboard'
  })
  const [menuOpen, setMenuOpen] = useState(false)
  const [dashboard, setDashboard] = useState<RentalDashboard | null>(null)
  const [shop, setShop] = useState<RentalShop | null>(null)
  const [shopProfileFiles, setShopProfileFiles] = useState<Record<ShopProfileImageSlot, File | null>>({ logo: null, cover: null })
  const [shopProfilePreviews, setShopProfilePreviews] = useState<Record<ShopProfileImageSlot, string | null>>({ logo: null, cover: null })
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [payments, setPayments] = useState<Payment[]>([])
  const [agreement, setAgreement] = useState<Agreement | null>(null)
  const [tenancyHistory, setTenancyHistory] = useState<TenancyHistory[]>([])
  const [maintenance, setMaintenance] = useState<MaintenanceRequest[]>([])
  const [notifications, setNotifications] = useState<RentalNotification[]>([])
  const [rentalRequests, setRentalRequests] = useState<RentalRequest[]>([])
  const [seller, setSeller] = useState<SellerProfile | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [productSort, setProductSort] = useState('newest')
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [maintenanceDescription, setMaintenanceDescription] = useState('')
  const [maintenancePriority, setMaintenancePriority] = useState('normal')
  const [maintenancePhotos, setMaintenancePhotos] = useState('')
  const [passwords, setPasswords] = useState({ currentPassword: '', password: '', confirmPassword: '' })
  const [rentalPaymentPhone, setRentalPaymentPhone] = useState('')
  const [subscriptionPlans, setSubscriptionPlans] = useState<SubscriptionPlan[]>([])
  const [subscriptionStatus, setSubscriptionStatus] = useState<SubscriptionStatus | null>(null)
  const [subscriptionPhone, setSubscriptionPhone] = useState('')
  const [subscriptionBusy, setSubscriptionBusy] = useState(false)
  const [subscriptionModal, setSubscriptionModal] = useState<{ state: 'select' | 'entry' | 'waiting' | 'completed' | 'failed'; planId: string; planName: string; amountKes: number; cycle: 'monthly' | 'annual'; phone: string; message: string } | null>(null)

  useEffect(() => () => {
    for (const preview of Object.values(shopProfilePreviews)) if (preview) URL.revokeObjectURL(preview)
  }, [shopProfilePreviews])

  useEffect(() => {
    if (!error && !notice) return
    const timer = window.setTimeout(() => { setError(''); setNotice('') }, 5000)
    return () => window.clearTimeout(timer)
  }, [error, notice])

  useEffect(() => {
    let active = true
    Promise.all([
      rentalRequest<SubscriptionStatus>(`${root}/subscription/status`).catch(() => null),
      rentalRequest<SubscriptionPlan[]>(`${root}/subscription/plans`).catch(() => []),
    ]).then(([status, plans]) => {
      if (!active) return
      if (status) setSubscriptionStatus(status)
      setSubscriptionPlans(plans)
      if (status && !status.active) {
        const requested = searchParams.get('section') as Section | null
        const allowedWithoutSubscription = new Set<Section>(['dashboard', 'subscription', 'shop', 'account', 'finance', 'transactions', 'settings', 'agreement', 'maintenance', 'notifications', 'support'])
        if (requested && !allowedWithoutSubscription.has(requested)) {
          setSection('subscription')
          setSearchParams({ section: 'subscription' })
        }
      }
    })
    return () => { active = false }
  }, [navigate, searchParams, setSearchParams])

  useEffect(() => {
    const requested = searchParams.get('section')
    const nextSection = sections.some((item) => item.id === requested) ? requested as Section : 'dashboard'
    setSection((current) => current === nextSection ? current : nextSection)
  }, [navigate, searchParams])

  useEffect(() => {
    let active = true
    setError('')
    const load = async () => {
      try {
        if (section === 'dashboard') {
          const [dashboardData, productData, notificationData] = await Promise.all([
            rentalRequest<RentalDashboard>(`${root}/dashboard`),
            rentalRequest<Product[]>(`${root}/products`),
            rentalRequest<RentalNotification[]>(`${root}/notifications`),
          ])
          if (active) {
            setDashboard(dashboardData)
            setProducts(productData)
            setNotifications(notificationData)
          }
        }
        if (section === 'subscription') {
          const [status, plans] = await Promise.all([
            rentalRequest<SubscriptionStatus>(`${root}/subscription/status`),
            rentalRequest<SubscriptionPlan[]>(`${root}/subscription/plans`),
          ])
          setSubscriptionStatus(status)
          setSubscriptionPlans(plans)
        }
        if (section === 'shop') setShop(await rentalRequest<RentalShop>(`${root}/shop`))
        if (section === 'products') {
          const [listingData, categoryData] = await Promise.all([
            rentalRequest<Product[]>(`${root}/products`),
            rentalRequest<Category[]>(`${root}/categories`),
          ])
          setProducts(listingData)
          setCategories(categoryData)
        }
        if (section === 'finance') {
          const [invoiceData, paymentData] = await Promise.all([
            rentalRequest<Invoice[]>(`${root}/invoices`),
            rentalRequest<Payment[]>(`${root}/payments`),
          ])
          setInvoices(invoiceData)
          setPayments(paymentData)
        }
        if (section === 'agreement') {
          const [current, history] = await Promise.all([
            rentalRequest<Agreement>(`${root}/agreement`),
            rentalRequest<TenancyHistory[]>(`${root}/tenancy-history`),
          ])
          setAgreement(current)
          setTenancyHistory(history)
        }
        if (section === 'maintenance') setMaintenance(await rentalRequest<MaintenanceRequest[]>(`${root}/maintenance`))
        if (section === 'notifications' || section === 'messages') setNotifications(await rentalRequest<RentalNotification[]>(`${root}/notifications`))
        if (section === 'rental-requests') {
          const requests = await rentalRequest<RentalRequest[]>(`${root}/rental-requests`)
          setRentalRequests(requests)
        }
        if (['active-rentals', 'returns', 'calendar', 'agreement'].includes(section)) {
          const [history, maintenanceData] = await Promise.all([
            rentalRequest<TenancyHistory[]>(`${root}/tenancy-history`),
            rentalRequest<MaintenanceRequest[]>(`${root}/maintenance`),
          ])
          setTenancyHistory(history)
          setMaintenance(maintenanceData)
        }
        if (section === 'customers') {
          const [sellerData, paymentData, notificationData] = await Promise.all([
            rentalRequest<SellerProfile>(`${root}/session`),
            rentalRequest<Payment[]>(`${root}/payments`),
            rentalRequest<RentalNotification[]>(`${root}/notifications`),
          ])
          setSeller(sellerData)
          setPayments(paymentData)
          setNotifications(notificationData)
        }
        if (['earnings', 'transactions'].includes(section)) setPayments(await rentalRequest<Payment[]>(`${root}/payments`))
        if (['reviews', 'promotions'].includes(section)) {
          const [listingData, categoryData] = await Promise.all([
            rentalRequest<Product[]>(`${root}/products`),
            rentalRequest<Category[]>(`${root}/categories`),
          ])
          setProducts(listingData)
          setCategories(categoryData)
        }
        if (section === 'support') setMaintenance(await rentalRequest<MaintenanceRequest[]>(`${root}/maintenance`))
        if (section === 'account') setSeller(await rentalRequest<SellerProfile>(`${root}/session`))
      } catch (issue) {
        if (!active) return
        const status = issue && typeof issue === 'object' && 'status' in issue ? issue.status : null
        if (status === 401) {
          navigate('/rental-shop/signin', { replace: true })
          return
        }
        setError(issue instanceof Error ? issue.message : 'Rental seller data is unavailable.')
      }
    }
    void load()
    return () => { active = false }
  }, [navigate, refresh, section])

  async function signOut() {
    setBusy(true)
    try {
      await marketplaceFetch(`${root}/logout`, { method: 'POST' })
    } finally {
      navigate('/rental-shop/signin', { replace: true })
    }
  }

  async function saveShopProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const uploadImage = async (slot: ShopProfileImageSlot): Promise<string | null> => {
        const file = shopProfileFiles[slot]
        if (!file) return String(values.get(`${slot}Url`) ?? '').trim() || null
        const response = await marketplaceFetch(`${root}/shop/profile/images/${slot}`, {
          method: 'POST',
          headers: { 'Content-Type': file.type },
          body: file,
        })
        const payload = await response.json().catch(() => ({})) as { data?: { imageUrl?: string }; error?: { message?: string } }
        if (response.status === 401) {
          navigate('/rental-shop/signin', { replace: true })
          throw new Error('Your session expired. Sign in again to update the shop profile.')
        }
        if (!response.ok || !payload.data?.imageUrl) throw new Error(payload.error?.message ?? `The shop ${slot} image could not be uploaded.`)
        return payload.data.imageUrl
      }
      const [logoUrl, coverUrl] = await Promise.all([uploadImage('logo'), uploadImage('cover')])
      await rentalRequest(`${root}/shop/profile`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: values.get('name'),
          description: values.get('description') || null,
          category: values.get('category') || null,
          logoUrl,
          coverUrl,
          mpesaTillNumber: values.get('mpesaTillNumber') ? String(values.get('mpesaTillNumber')).replace(/\D/g, '') : null,
          deliveryLocations: String(values.get('deliveryLocations') ?? '').split('\n').map((location) => location.trim()).filter(Boolean),
          whatsapp: values.get('whatsapp') ? String(values.get('whatsapp')).trim() : null,
        }),
      })
      setNotice('Shop profile saved.')
      setShopProfileFiles({ logo: null, cover: null })
      setShopProfilePreviews({ logo: null, cover: null })
      setRefresh((value) => value + 1)
    } catch (issue) {
      const status = issue && typeof issue === 'object' && 'status' in issue ? issue.status : null
      if (status === 401) navigate('/rental-shop/signin', { replace: true })
      setError(issue instanceof Error ? issue.message : 'The shop profile could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  function selectShopProfileImage(slot: ShopProfileImageSlot, file: File | undefined, input?: HTMLInputElement) {
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8 * 1024 * 1024) {
      if (input) input.value = ''
      setError('Choose a JPG, PNG or WebP image up to 8 MB.')
      return
    }
    setError('')
    setShopProfileFiles((current) => ({ ...current, [slot]: file }))
    setShopProfilePreviews((current) => ({ ...current, [slot]: URL.createObjectURL(file) }))
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editingProduct) return
    const form = new FormData(event.currentTarget)
    await mutate(`${root}/products/${encodeURIComponent(editingProduct.reference)}`, 'PATCH', {
      title: form.get('title'),
      description: form.get('description'),
      categoryId: form.get('categoryId'),
      condition: form.get('condition'),
      priceKes: Number(form.get('priceKes')),
      negotiable: form.get('negotiable') === 'on',
      rentalAvailable: form.get('rentalAvailable') === 'on',
      rentalDailyRateKes: form.get('rentalAvailable') === 'on' ? Number(form.get('rentalDailyRateKes') || form.get('priceKes')) : null,
      rentalAvailableFrom: form.get('rentalAvailable') === 'on' && form.get('rentalAvailableFrom') ? new Date(`${String(form.get('rentalAvailableFrom'))}T00:00:00.000Z`).toISOString() : null,
      rentalAvailableTo: form.get('rentalAvailable') === 'on' && form.get('rentalAvailableTo') ? new Date(`${String(form.get('rentalAvailableTo'))}T23:59:59.999Z`).toISOString() : null,
    }, 'Product updated.', () => setEditingProduct(null))
  }

  async function removeProduct(product: Product) {
    if (!window.confirm(`Remove ${product.title} from your shop?`)) return
    await mutate(`${root}/products/${encodeURIComponent(product.reference)}`, 'DELETE', undefined, 'Product removed.')
  }

  async function createMaintenance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await mutate(`${root}/maintenance`, 'POST', {
      description: maintenanceDescription,
      priority: maintenancePriority,
      photographs: maintenancePhotos.split(/\r?\n/).map((value) => value.trim()).filter(Boolean),
    }, 'Maintenance request submitted.', () => {
      setMaintenanceDescription('')
      setMaintenancePhotos('')
    })
  }

  async function payRentalInvoice(invoice: Invoice) {
    if (!rentalPaymentPhone.trim()) {
      setError('Enter the M-Pesa phone number for this rental payment.')
      return
    }
    await mutate(`${root}/invoices/${invoice.id}/pay`, 'POST', { phone: rentalPaymentPhone }, 'M-Pesa payment request submitted.')
  }

  function openSubscriptionSelection(plan: SubscriptionPlan, selectedCycle: 'monthly' | 'annual') {
    const amountKes = subscriptionPlanPrice(plan, selectedCycle)
    setSubscriptionPhone('')
    setSubscriptionModal({ state: 'select', planId: plan.id, planName: plan.name, amountKes, cycle: selectedCycle, phone: '', message: 'Choose a subscription plan to continue.' })
  }

  async function selectSubscription(plan: SubscriptionPlan, selectedCycle: 'monthly' | 'annual' = subscriptionPlanCycle(plan)) {
    setSubscriptionBusy(true)
    setError('')
    setNotice('')
    try {
      const amountKes = subscriptionPlanPrice(plan, selectedCycle)
      const needsPayment = !isStandardPlan(plan) && amountKes > 0
      if (needsPayment && !subscriptionPhone.trim()) {
        setSubscriptionModal({ state: 'entry', planId: plan.id, planName: plan.name, amountKes, cycle: selectedCycle, phone: '', message: 'Enter the M-Pesa phone number to receive the payment prompt.' })
        return
      }
      const response = await marketplaceFetch(`${root}/subscription/select`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId: plan.id, billingCycle: selectedCycle, ...(needsPayment ? { phone: subscriptionPhone } : {}) }),
      })
      const payload = await response.json().catch(() => ({})) as { data?: { subscriptionId: string; status: string; paymentReference?: string; amountKes: number; free?: boolean; expiresAt?: string }; error?: { message?: string } }
      if (!response.ok || !payload.data) throw new Error(payload.error?.message ?? 'The subscription could not be selected.')
      if (payload.data.status === 'active') {
        setSubscriptionModal(needsPayment ? { state: 'completed', planId: plan.id, planName: plan.name, amountKes, cycle: selectedCycle, phone: subscriptionPhone, message: 'Subscription activated successfully.' } : null)
        setNotice('Subscription activated. Product publishing is now available.')
        const [status, plans] = await Promise.all([
          rentalRequest<SubscriptionStatus>(`${root}/subscription/status`),
          rentalRequest<SubscriptionPlan[]>(`${root}/subscription/plans`),
        ])
        setSubscriptionStatus(status)
        setSubscriptionPlans(plans)
        setSection('dashboard')
        setSearchParams({ section: 'dashboard' })
        return
      }
      if (payload.data.paymentReference) {
        setSubscriptionModal({ state: 'waiting', planId: plan.id, planName: plan.name, amountKes, cycle: selectedCycle, phone: subscriptionPhone, message: 'Approve the M-Pesa prompt on your phone.' })
        setNotice('Approve the M-Pesa prompt on your phone. Verifying subscription payment…')
        for (let attempt = 0; attempt < 36; attempt += 1) {
          await new Promise((resolve) => window.setTimeout(resolve, 2500))
          const paymentStatus = await rentalRequest<{ status: string; subscriptionActive: boolean; amountKes: number }>(`${root}/subscription/payments/${payload.data.paymentReference}/status`)
          if (paymentStatus.status === 'succeeded' && paymentStatus.subscriptionActive) {
            setSubscriptionModal({ state: 'completed', planId: plan.id, planName: plan.name, amountKes, cycle: selectedCycle, phone: subscriptionPhone, message: 'Payment verified. Your subscription is active.' })
            setNotice('Payment verified. Your subscription is active.')
            const status = await rentalRequest<SubscriptionStatus>(`${root}/subscription/status`)
            setSubscriptionStatus(status)
            setSection('dashboard')
            setSearchParams({ section: 'dashboard' })
            return
          }
          if (['failed', 'cancelled', 'expired', 'reversed', 'refunded'].includes(paymentStatus.status)) {
            setSubscriptionModal({ state: 'failed', planId: plan.id, planName: plan.name, amountKes, cycle: selectedCycle, phone: subscriptionPhone, message: 'Subscription payment was not completed. Please try again.' })
            return
          }
        }
        setNotice('Payment is still pending. Use My Subscription to check it again.')
      }
    } catch (issue) {
      const message = issue instanceof Error ? issue.message : 'The subscription could not be selected.'
      if (subscriptionModal && ['select', 'entry'].includes(subscriptionModal.state)) {
        setSubscriptionModal({ ...subscriptionModal, state: 'failed', message })
      } else setError(message)
    } finally {
      setSubscriptionBusy(false)
    }
  }

  async function cancelSubscriptionRenewal() {
    setSubscriptionBusy(true)
    setError('')
    try {
      await mutate(`${root}/subscription/cancel-renewal`, 'POST', {}, 'Automatic renewal cancelled.')
      const status = await rentalRequest<SubscriptionStatus>(`${root}/subscription/status`)
      setSubscriptionStatus(status)
    } finally {
      setSubscriptionBusy(false)
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await mutate(`${root}/password`, 'PATCH', passwords, 'Password updated.', () => setPasswords({ currentPassword: '', password: '', confirmPassword: '' }))
  }

  async function saveSellerProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!seller) return
    const form = new FormData(event.currentTarget)
    await mutate(`${root}/profile`, 'PATCH', {
      name: form.get('name'),
      phone: form.get('phone'),
      whatsapp: form.get('whatsapp'),
      countyCode: seller.countyCode,
      subcounty: form.get('subcounty'),
      town: form.get('town'),
      area: form.get('area'),
    }, 'Business details saved.')
  }

  function updateRentalRequestStatus(reference: string, status: 'accepted' | 'declined' | 'completed') {
    const messages = { accepted: 'Rental request accepted.', declined: 'Rental request declined.', completed: 'Rental request completed.' }
    void mutate(`${root}/rental-requests/${encodeURIComponent(reference)}/status`, 'PATCH', { status }, messages[status], () => {
      setRentalRequests((current) => current.map((item) => item.reference === reference ? { ...item, status } : item))
    })
  }

  async function mutate(path: string, method: string, body?: unknown, successMessage?: string, afterSuccess?: () => void) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await rentalRequest(path, { method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) })
      if (successMessage) setNotice(successMessage)
      afterSuccess?.()
      setRefresh((value) => value + 1)
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'The request could not be completed.')
    } finally {
      setBusy(false)
    }
  }

  const pageTitle = sections.find((item) => item.id === section)?.label ?? 'Dashboard'
  const assignedShopNumber = shop?.physicalShop.number || dashboard?.shop.number
  const visibleProducts = products.filter((product) => {
    const matchesSearch = `${product.title} ${product.reference} ${product.category}`.toLowerCase().includes(search.trim().toLowerCase())
    const matchesCategory = !categoryFilter || product.categoryId === categoryFilter
    const matchesStatus = !statusFilter || product.status === statusFilter
    return matchesSearch && matchesCategory && matchesStatus
  }).sort((left, right) => productSort === 'oldest'
    ? new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime()
    : productSort === 'title' ? left.title.localeCompare(right.title)
      : productSort === 'price-low' ? left.priceKes - right.priceKes
        : productSort === 'price-high' ? right.priceKes - left.priceKes
          : new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
  const unreadCount = notifications.filter((item) => !item.readAt).length
  function navigateSection(next: Section) {
    setMenuOpen(false)
    setSection(next)
    setSearchParams({ section: next })
    setEditingProduct(null)
  }

  return <main className="rental-seller-portal">
    <header className="rental-seller-header">
      <Link to="/shops" className="rental-seller-brand" aria-label="MATRIX Rental Shops"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /><span>RENTAL SELLER</span></Link>
      <div className="rental-seller-header-actions"><Link to="/shops">Rental shops</Link><button className="rental-seller-menu-toggle" type="button" aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'} aria-expanded={menuOpen} aria-controls="rental-seller-navigation" onClick={() => setMenuOpen((open) => !open)}><Menu className="menu-open-icon" size={20} /><X className="menu-close-icon" size={20} /></button><button type="button" title="Sign out" aria-label="Sign out" disabled={busy} onClick={() => void signOut()}><LogOut size={17} /></button></div>
    </header>
    <div className="rental-seller-layout">
      {menuOpen && <button className="rental-seller-menu-backdrop" type="button" aria-label="Close navigation menu" onClick={() => setMenuOpen(false)} />}
      <aside className={`rental-seller-sidebar${menuOpen ? ' is-open' : ''}`} id="rental-seller-navigation"><span className="rental-seller-section-label">RENTAL BUSINESS</span><nav aria-label="Rental seller portal">{sections.map(({ id, label, icon: Icon }) => <button type="button" key={id} className={section === id ? 'active' : ''} onClick={() => navigateSection(id)}><Icon size={17} /><span>{label}</span>{id === 'notifications' && unreadCount > 0 && <b>{unreadCount}</b>}</button>)}</nav><div className="rental-seller-sidebar-footer"><ShieldCheck size={16} /><span>Owner account</span></div></aside>
      <section className="rental-seller-main">
        <div className="rental-seller-title"><div><span>MATRIX RENTAL SHOP</span><h1>{pageTitle}</h1></div>{assignedShopNumber && <span className="rental-seller-shop-badge">Assigned shop <strong>{formatShopNumber(assignedShopNumber)}</strong></span>}</div>
        {(error || notice) && <div className="rental-feedback-toast" role={error ? 'alert' : 'status'}><span>{error || notice}</span><button type="button" aria-label="Dismiss notification" onClick={() => { setError(''); setNotice('') }}><X size={16} /></button></div>}
        {section === 'products' && <div className="rental-product-filter-bar"><label>Category<select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}><option value="">All categories</option>{categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select></label><label>Status<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}><option value="">All statuses</option><option value="published">Published</option><option value="pending_approval">Pending approval</option><option value="draft">Draft</option><option value="suspended">Unavailable</option><option value="expired">Expired</option><option value="sold">Sold</option><option value="removed">Archived</option></select></label><label>Sort<select value={productSort} onChange={(event) => setProductSort(event.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="title">Name</option><option value="price-low">Price: low to high</option><option value="price-high">Price: high to low</option></select></label><span>{visibleProducts.length} of {products.length} products</span></div>}
        {section === 'dashboard' && <RentalDashboardView dashboard={dashboard} products={products} notifications={notifications} shopOwnerName={seller?.name} onNavigate={navigateSection} />}
        {section === 'shop' && !shop && !error && <p className="rental-loading" role="status">Loading your official shop assignment…</p>}
        {section === 'add-product' && <RentalProductCreateForm embedded onCancel={() => navigateSection('products')} onCreated={() => { setNotice('Product submitted for approval.'); navigateSection('products') }} />}
        {subscriptionModal && <div className="subscription-payment-overlay" role="dialog" aria-modal="true" aria-label="Subscription payment"><div className={`subscription-payment-modal ${subscriptionModal.state}`}><button type="button" className="subscription-payment-close" onClick={() => setSubscriptionModal(null)} aria-label="Close payment dialog">×</button>{subscriptionModal.state === 'select' && <><span className="subscription-payment-icon"><CreditCard size={22} /></span><h2>Choose your plan</h2><p>{subscriptionModal.message}</p><div className="subscription-plan-choices">{subscriptionPlans.map((plan) => { const cycle = subscriptionPlanCycle(plan); const amount = subscriptionPlanPrice(plan, cycle); return <button type="button" key={plan.id} className={subscriptionModal.planId === plan.id ? 'selected' : ''} aria-pressed={subscriptionModal.planId === plan.id} onClick={() => setSubscriptionModal((current) => current && ({ ...current, planId: plan.id, planName: plan.name, cycle, amountKes: amount }))}><strong>{plan.name}</strong><span>{isStandardPlan(plan) ? 'Free' : `KSh ${amount.toLocaleString('en-KE')} / ${cycle === 'annual' ? 'year' : 'month'}`}</span></button> })}</div><strong>{subscriptionModal.planName} · {subscriptionModal.cycle === 'annual' ? 'Annual' : 'Monthly'} · {subscriptionModal.amountKes ? `KSh ${subscriptionModal.amountKes.toLocaleString('en-KE')}` : 'Free'}</strong><button type="button" className="subscription-payment-submit" disabled={subscriptionBusy} onClick={() => { const plan = subscriptionPlans.find((item) => item.id === subscriptionModal.planId); if (!plan) return; if (isStandardPlan(plan) || subscriptionModal.amountKes <= 0) { setSubscriptionModal(null); void selectSubscription(plan, subscriptionModal.cycle) } else setSubscriptionModal((current) => current && ({ ...current, state: 'entry', message: 'Enter the M-Pesa phone number to receive the payment prompt.' })) }}>Continue</button></>}{subscriptionModal.state === 'entry' && <><span className="subscription-payment-icon"><Phone size={22} /></span><h2>Pay with M-Pesa</h2><p>{subscriptionModal.message}</p><label>M-Pesa phone<input inputMode="tel" value={subscriptionPhone} onChange={(event) => setSubscriptionPhone(event.target.value)} placeholder="0712 345 678" /></label><strong>{subscriptionModal.planName} · {subscriptionModal.cycle === 'annual' ? 'Annual' : 'Monthly'} · KSh {subscriptionModal.amountKes.toLocaleString('en-KE')}</strong><button type="button" className="subscription-payment-back" onClick={() => setSubscriptionModal((current) => current && ({ ...current, state: 'select' }))}>Change plan</button><button type="button" className="subscription-payment-submit" disabled={!subscriptionPhone.trim() || subscriptionBusy} onClick={() => { const plan = subscriptionPlans.find((item) => item.id === subscriptionModal.planId); if (plan) void selectSubscription(plan, subscriptionModal.cycle) }}>Pay with M-Pesa</button></>}{subscriptionModal.state === 'waiting' && <><span className="subscription-payment-spinner" /><h2>Waiting for payment</h2><p>{subscriptionModal.message}</p><strong>{subscriptionModal.planName} · KSh {subscriptionModal.amountKes.toLocaleString('en-KE')}</strong><small>Phone: {subscriptionModal.phone}</small></>}{subscriptionModal.state === 'completed' && <><span className="subscription-payment-icon completed"><Check size={24} /></span><h2>Payment completed</h2><p>{subscriptionModal.message}</p><button type="button" className="subscription-payment-submit" onClick={() => setSubscriptionModal(null)}>Done</button></>}{subscriptionModal.state === 'failed' && <><span className="subscription-payment-icon failed"><X size={24} /></span><h2>Payment failed</h2><p>{subscriptionModal.message}</p><button type="button" className="subscription-payment-submit" onClick={() => setSubscriptionModal((current) => current && ({ ...current, state: 'entry', message: 'Check your M-Pesa phone number and try again.' }))}>Try again</button></>}</div></div>}
        {section === 'subscription' && <RentalSubscriptionView subscriptionStatus={subscriptionStatus} subscriptionPlans={subscriptionPlans} subscriptionBusy={subscriptionBusy} selectSubscription={(plan, cycle) => selectSubscription(plan, cycle)} openSubscriptionSelection={openSubscriptionSelection} cancelSubscriptionRenewal={cancelSubscriptionRenewal} />}
        {section === 'settings' && <section className="rental-seller-panel rental-owner-settings"><span className="seller-eyebrow">SHOP CONFIGURATION</span><h2>Shop settings</h2><p>Manage your public shop profile, business contact, and account security using the existing seller tools.</p><div><button className="seller-primary-button" type="button" onClick={() => navigateSection('shop')}>Edit shop profile <Store size={15} /></button><button className="seller-outline-button" type="button" onClick={() => navigateSection('account')}>Business contact &amp; security <ShieldCheck size={15} /></button></div><p className="rental-owner-settings-note">Operating hours, rental terms, return policies, and social links are not currently stored by the shop profile service.</p></section>}
        {section === 'shop' && shop && <div className="rental-shop-page">
          <section className="rental-seller-panel rental-shop-assignment-panel">
            <header><div><span className="seller-eyebrow">OFFICIAL SHOP ASSIGNMENT</span><h2>Your assigned shop</h2></div><span className={`rental-status status-${shop.tenancy.status}`}>{shop.tenancy.status.replaceAll('_', ' ')}</span></header>
            <div className="rental-shop-assignment-banner">
              <div className="rental-shop-number-card"><span>ASSIGNED SHOP NUMBER</span><strong>{formatShopNumber(shop.physicalShop.number)}</strong><small>Use this number when contacting MarketHub support.</small></div>
              <div className="rental-shop-assignment-overview"><span>PHYSICAL RENTAL SHOP</span><h3>{shop.physicalShop.name}</h3><p>{shop.physicalShop.building} · {shop.physicalShop.market}</p><small>{shop.physicalShop.location}, {shop.physicalShop.town}</small></div>
            </div>
            <dl className="rental-shop-facts">
              <div><dt>Monthly rent</dt><dd>{formatKes(shop.tenancy.monthlyRentKes)}</dd></div>
              <div><dt>Security deposit</dt><dd>{formatKes(shop.tenancy.securityDepositKes)}</dd></div>
              <div><dt>Tenancy term</dt><dd>{formatDate(shop.tenancy.startsAt)} to {formatDate(shop.tenancy.endsAt)}</dd></div>
              {(shop.physicalShop.floor || shop.physicalShop.sizeSqm) && <div><dt>Floor / size</dt><dd>{[shop.physicalShop.floor, shop.physicalShop.sizeSqm ? `${shop.physicalShop.sizeSqm} m²` : null].filter(Boolean).join(' · ')}</dd></div>}
            </dl>
            {shop.physicalShop.photographs.length > 0 && <div className="rental-shop-photo-strip">{shop.physicalShop.photographs.map((photo) => <img key={photo} src={photo} alt={`Shop ${shop.physicalShop.number}`} loading="lazy" />)}</div>}
          </section>
          <section className="rental-seller-panel rental-shop-profile-panel">
            <header><div><span className="seller-eyebrow">YOUR STOREFRONT</span><h2>Public shop profile</h2></div>{shop.profile && <a className="seller-outline-button" href={`/marketplace/shops/${encodeURIComponent(shop.profile.slug)}`} target="_blank" rel="noreferrer">Preview storefront <ExternalLink size={14} /></a>}</header>
            {shop.profile ? <><p>Update the name and details customers see when they visit your MATRIX shop. You can upload images from your device or use an existing hosted image URL.</p><form key={`${shop.profile.id}:${shop.profile.logoUrl ?? ''}:${shop.profile.coverUrl ?? ''}:${shop.profile.mpesaTillNumber ?? ''}:${shop.profile.whatsapp ?? ''}`} className="rental-seller-form" onSubmit={(event) => void saveShopProfile(event)}>
              <label>Display name<input name="name" defaultValue={shop.profile.name} required minLength={2} maxLength={160} /></label>
              <label>Business category<input name="category" defaultValue={shop.profile.category ?? ''} maxLength={120} /></label>
              <label>M-Pesa business Till<input name="mpesaTillNumber" inputMode="numeric" pattern="[0-9]{5,20}" maxLength={20} defaultValue={shop.profile.mpesaTillNumber ?? ''} placeholder="Example: 174379" /></label>              <label>Delivery and collection locations<textarea name="deliveryLocations" defaultValue={(shop.profile.deliveryLocations ?? []).join('\n')} maxLength={3000} rows={4} placeholder={'Machakos Town\nMwala\nAthi River'} /></label>              <label>Business WhatsApp<input name="whatsapp" type="tel" inputMode="tel" maxLength={24} defaultValue={shop.profile.whatsapp ?? ''} placeholder="0712 345 678" /></label>
              <label className="wide">Description<textarea name="description" defaultValue={shop.profile.description ?? ''} maxLength={4000} rows={4} /></label>
              <div className="rental-profile-image-grid wide">
                <div className="rental-profile-image-card"><div className="rental-profile-image-preview logo">{shopProfilePreviews.logo || shop.profile.logoUrl ? <img src={shopProfilePreviews.logo ?? shop.profile.logoUrl ?? undefined} alt="Shop logo preview" /> : <span>Logo preview</span>}</div><div className="rental-profile-image-controls"><strong>Shop logo</strong><label className="rental-profile-image-picker"><span>{shopProfileFiles.logo ? 'Choose a different logo' : 'Upload logo from device'}</span><input key={shopProfileFiles.logo?.name ?? 'logo'} type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => selectShopProfileImage('logo', event.currentTarget.files?.[0], event.currentTarget)} /></label>{shopProfileFiles.logo && <button type="button" className="rental-profile-image-clear" onClick={() => { setShopProfileFiles((current) => ({ ...current, logo: null })); setShopProfilePreviews((current) => ({ ...current, logo: null })) }}>Clear local file</button>}<small>JPG, PNG or WebP · up to 8 MB</small></div></div>
                <div className="rental-profile-image-card"><div className="rental-profile-image-preview cover">{shopProfilePreviews.cover || shop.profile.coverUrl ? <img src={shopProfilePreviews.cover ?? shop.profile.coverUrl ?? undefined} alt="Shop cover preview" /> : <span>Cover preview</span>}</div><div className="rental-profile-image-controls"><strong>Shop cover</strong><label className="rental-profile-image-picker"><span>{shopProfileFiles.cover ? 'Choose a different cover' : 'Upload cover from device'}</span><input key={shopProfileFiles.cover?.name ?? 'cover'} type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => selectShopProfileImage('cover', event.currentTarget.files?.[0], event.currentTarget)} /></label>{shopProfileFiles.cover && <button type="button" className="rental-profile-image-clear" onClick={() => { setShopProfileFiles((current) => ({ ...current, cover: null })); setShopProfilePreviews((current) => ({ ...current, cover: null })) }}>Clear local file</button>}<small>JPG, PNG or WebP · up to 8 MB</small></div></div>
              </div>
              <label>Logo image URL<input name="logoUrl" type="url" defaultValue={shop.profile.logoUrl ?? ''} /></label>
              <label>Cover image URL<input name="coverUrl" type="url" defaultValue={shop.profile.coverUrl ?? ''} /></label>
              <button className="seller-primary-button" type="submit" disabled={busy}>{busy ? 'Uploading and saving…' : 'Save public profile'}</button>
            </form></> : <div className="rental-shop-profile-empty"><strong>Storefront not linked yet</strong><p>Your assigned shop number is active. Contact MarketHub support to connect its public storefront.</p></div>}
          </section>
        </div>}
        {section === 'products' && <section className="rental-seller-panel"><header><div><span className="seller-eyebrow">YOUR ASSIGNED SHOP ONLY</span><h2>Products</h2></div><Link className="seller-primary-button" to="/marketplace/sell?shop=1"><Plus size={15} /> Add product</Link></header><div className="rental-product-toolbar"><label><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search your products" /></label><span>{visibleProducts.length} products</span></div>{editingProduct && <form className="rental-seller-form" onSubmit={(event) => void saveProduct(event)}><label>Product name<input name="title" defaultValue={editingProduct.title} required minLength={5} maxLength={160} /></label><label>Category<select name="categoryId" defaultValue={editingProduct.categoryId} required>{categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select></label><label>Condition<select name="condition" defaultValue={editingProduct.condition}><option value="new">New</option><option value="like_new">Like new</option><option value="good">Good</option><option value="fair">Fair</option><option value="used">Used</option></select></label><label>Price (KES)<input name="priceKes" type="number" min="1" max="100000000" defaultValue={editingProduct.priceKes} required /></label><label className="wide">Description<textarea name="description" defaultValue={editingProduct.description} required minLength={30} maxLength={5000} rows={4} /></label><label className="rental-checkbox"><input name="negotiable" type="checkbox" defaultChecked={editingProduct.negotiable} /> Price negotiable</label><label className="rental-checkbox"><input name="rentalAvailable" type="checkbox" defaultChecked={editingProduct.rentalAvailable} /> Available for rent</label><label>Daily rental rate (KES)<input name="rentalDailyRateKes" type="number" min="1" max="100000000" defaultValue={editingProduct.rentalDailyRateKes ?? editingProduct.priceKes} /></label><label>Available from<input name="rentalAvailableFrom" type="date" defaultValue={editingProduct.rentalAvailableFrom?.slice(0, 10) ?? ''} /></label><label>Available to<input name="rentalAvailableTo" type="date" defaultValue={editingProduct.rentalAvailableTo?.slice(0, 10) ?? ''} /></label><div className="rental-form-actions"><button className="seller-primary-button" type="submit" disabled={busy}>Save changes</button><button className="seller-outline-button" type="button" onClick={() => setEditingProduct(null)}>Cancel</button></div></form>}{visibleProducts.length ? <div className="rental-product-list">{visibleProducts.map((product) => <article key={product.id}><span className="rental-product-image">{product.imageUrl ? <img src={product.imageUrl} alt="" loading="lazy" /> : <Package size={20} />}</span><div className="rental-product-copy"><strong>{product.title}</strong><small>{product.category} · {product.reference}</small><small>{formatDate(product.createdAt)}</small></div><b>{formatKes(product.priceKes)}</b><span className={`rental-status status-${product.status}`}>{product.status.replaceAll('_', ' ')}</span><button type="button" aria-label={`Edit ${product.title}`} title="Edit product" onClick={() => setEditingProduct(product)}><Pencil size={15} /></button><button type="button" aria-label={`Remove ${product.title}`} title="Remove product" onClick={() => void removeProduct(product)}><Trash2 size={15} /></button></article>)}</div> : <p className="rental-empty">No products match this view. Add a product to your assigned shop.</p>}</section>}
        {section === 'finance' && <div className="rental-data-grid"><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">M-PESA PHONE</span><h2>Rent payment</h2></div><WalletCards size={19} /></header><form className="rental-seller-form" onSubmit={(event) => event.preventDefault()}><label className="wide">M-Pesa phone number<input type="tel" value={rentalPaymentPhone} onChange={(event) => setRentalPaymentPhone(event.target.value)} placeholder="0712 345 678" required /></label></form></section><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">MONTHLY RENT</span><h2>Invoices</h2></div><ReceiptText size={19} /></header><div className="rental-table-wrap"><table><thead><tr><th>Invoice</th><th>Period</th><th>Due</th><th>Amount</th><th>Balance</th><th>Status</th></tr></thead><tbody>{invoices.map((item) => <tr key={item.id}><td>{item.invoiceReference}</td><td>{item.billingPeriod}</td><td>{formatDate(item.dueAt)}</td><td>{formatKes(item.amountKes)}</td><td>{formatKes(item.balanceKes)}</td><td><span className={`rental-status status-${item.status}`}>{item.status.replaceAll('_', ' ')}</span>{['pending', 'partially_paid', 'overdue'].includes(item.status) && <button className="seller-outline-button" type="button" disabled={busy} onClick={() => void payRentalInvoice(item)}>Pay by M-Pesa</button>}</td></tr>)}{!invoices.length && <tr><td colSpan={6}>No rental invoices are recorded.</td></tr>}</tbody></table></div></section><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">VERIFIED TRANSACTIONS</span><h2>Payment history</h2></div><WalletCards size={19} /></header><div className="rental-table-wrap"><table><thead><tr><th>Reference</th><th>Invoice</th><th>Amount</th><th>Status</th><th>Receipt</th></tr></thead><tbody>{payments.map((item) => <tr key={item.paymentReference}><td>{item.paymentReference}<small>{item.transactionCode ?? ''}</small></td><td>{item.invoiceReference}</td><td>{formatKes(item.amountKes)}</td><td>{item.status}</td><td>{item.receiptUrl ? <a href={item.receiptUrl} target="_blank" rel="noreferrer">Download</a> : 'Not available'}</td></tr>)}{!payments.length && <tr><td colSpan={5}>No rental payments are recorded.</td></tr>}</tbody></table></div><p className="rental-note">Payments can only be recorded after provider verification. Rental invoice payment initiation is not configured in this portal yet.</p></section></div>}
        {section === 'agreement' && agreement && <div className="rental-data-grid"><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">TENANCY RECORD</span><h2>{agreement.tenancyReference}</h2></div><FileText size={19} /></header><dl className="rental-shop-facts"><div><dt>Assignment reference</dt><dd>{agreement.assignmentReference}</dd></div><div><dt>Assigned shop</dt><dd>{formatShopNumber(agreement.shopNumber)} · {agreement.shopName}</dd></div><div><dt>Agreement status</dt><dd>{agreement.status}</dd></div><div><dt>Start date</dt><dd>{formatDate(agreement.startsAt)}</dd></div><div><dt>End date</dt><dd>{formatDate(agreement.endsAt)}</dd></div><div><dt>Monthly rent</dt><dd>{formatKes(agreement.monthlyRentKes)}</dd></div><div><dt>Security deposit</dt><dd>{formatKes(agreement.securityDepositKes)}</dd></div></dl>{agreement.documentUrl ? <a className="seller-primary-button" href={agreement.documentUrl} target="_blank" rel="noreferrer">View or download agreement <ExternalLink size={14} /></a> : <p className="rental-empty">A signed agreement document has not been uploaded.</p>}</section><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">TENANCY HISTORY</span><h2>Past and current assignments</h2></div><Activity size={19} /></header><div className="rental-request-list">{tenancyHistory.map((item) => <article key={item.tenancyReference}><div><strong>{item.tenancyReference} · {formatShopNumber(item.unitNumber)}</strong><small>{item.unitName}</small><small>{formatDate(item.startsAt)} to {formatDate(item.endsAt)}</small></div><span className={`rental-status status-${item.tenancyStatus}`}>{item.tenancyStatus}</span></article>)}{!tenancyHistory.length && <p className="rental-empty">No tenancy history is recorded.</p>}</div></section></div>}
        {section === 'maintenance' && <div className="rental-data-grid"><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">SHOP CARE</span><h2>Submit a request</h2></div><Wrench size={19} /></header><form className="rental-seller-form" onSubmit={(event) => void createMaintenance(event)}><label className="wide">Describe the issue<textarea value={maintenanceDescription} onChange={(event) => setMaintenanceDescription(event.target.value)} required minLength={10} maxLength={4000} rows={5} /></label><label>Priority<select value={maintenancePriority} onChange={(event) => setMaintenancePriority(event.target.value)}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label><label className="wide">Image URLs, one per line<input value={maintenancePhotos} onChange={(event) => setMaintenancePhotos(event.target.value)} placeholder="Use an approved MATRIX image URL" /></label><button className="seller-primary-button" disabled={busy}>Submit maintenance request</button></form></section><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">REQUEST HISTORY</span><h2>Your requests</h2></div><Activity size={19} /></header><div className="rental-request-list">{maintenance.map((item) => <article key={item.id}><div><strong>{item.requestReference} · {item.priority}</strong><small>{item.description}</small><small>{formatDate(item.createdAt)}{item.assignedPersonnel ? ` · ${item.assignedPersonnel}` : ''}</small>{item.resolutionNotes && <p>{item.resolutionNotes}</p>}</div><span className={`rental-status status-${item.status}`}>{item.status.replaceAll('_', ' ')}</span></article>)}{!maintenance.length && <p className="rental-empty">No maintenance requests yet.</p>}</div></section></div>}
        {section === 'notifications' && <section className="rental-seller-panel"><header><div><span className="seller-eyebrow">ACCOUNT UPDATES</span><h2>Notifications</h2></div><Bell size={19} /></header><div className="rental-notification-list">{notifications.map((item) => <article key={item.id} className={item.readAt ? '' : 'unread'}><div><strong>{item.title}</strong><p>{item.body}</p><small>{formatDate(item.createdAt)} · {item.type.replaceAll('_', ' ')}</small></div>{!item.readAt && <button className="seller-outline-button" type="button" onClick={() => void mutate(`${root}/notifications/${item.id}/read`, 'PATCH', {}, 'Notification marked as read.')}>Mark read <Check size={14} /></button>}</article>)}{!notifications.length && <p className="rental-empty">No notifications.</p>}</div></section>}
        {section === 'account' && seller && <div className="rental-data-grid"><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">BUSINESS CONTACT</span><h2>Profile</h2></div><UserRound size={19} /></header><form className="rental-seller-form" onSubmit={(event) => void saveSellerProfile(event)}><label>Full name<input name="name" defaultValue={seller.name} required minLength={2} maxLength={120} /></label><label>Email<input value={seller.email} disabled /></label><label>Phone<input name="phone" defaultValue={seller.phone} required /></label><label>WhatsApp<input name="whatsapp" defaultValue={seller.whatsapp ?? ''} /></label><label>County<input value={seller.county} disabled /></label><label>Town<input name="town" defaultValue={seller.town} required /></label><label>Sub-county<input name="subcounty" defaultValue={seller.subcounty} required /></label><label>Area<input name="area" defaultValue={seller.area ?? ''} /></label><button className="seller-primary-button" type="submit" disabled={busy}>Save profile</button></form></section><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">ACCOUNT SECURITY</span><h2>Change password</h2></div><ShieldCheck size={19} /></header><form className="rental-seller-form" onSubmit={(event) => void changePassword(event)}><label className="wide">Current password<input type="password" autoComplete="current-password" value={passwords.currentPassword} onChange={(event) => setPasswords((current) => ({ ...current, currentPassword: event.target.value }))} required /></label><label>New password<input type="password" autoComplete="new-password" minLength={12} value={passwords.password} onChange={(event) => setPasswords((current) => ({ ...current, password: event.target.value }))} required /></label><label>Confirm password<input type="password" autoComplete="new-password" minLength={12} value={passwords.confirmPassword} onChange={(event) => setPasswords((current) => ({ ...current, confirmPassword: event.target.value }))} required /></label><button className="seller-primary-button" type="submit" disabled={busy}>Update password</button></form></section></div>}
        <RentalPortalModule section={section} onNavigate={navigateSection} tenancyHistory={tenancyHistory} maintenance={maintenance} payments={payments} invoices={invoices} products={products} notifications={notifications} seller={seller} rentalRequests={rentalRequests} onRequestAction={updateRentalRequestStatus} />
        {busy && <p className="rental-loading" role="status">Saving…</p>}
      </section>
    </div>
  </main>
}

function RentalDashboardView({ dashboard, products, notifications, shopOwnerName, onNavigate }: { dashboard: RentalDashboard | null; products: Product[]; notifications: RentalNotification[]; shopOwnerName?: string; onNavigate: (section: Section) => void }) {
  if (!dashboard) return <p className="rental-loading" role="status">Loading assigned shop data…</p>
  const inventory = [
    { label: 'Published', value: dashboard.products.active, tone: 'published' },
    { label: 'Pending approval', value: dashboard.products.pendingApproval, tone: 'pending' },
    { label: 'Drafts', value: dashboard.products.drafts, tone: 'draft' },
    { label: 'Unavailable', value: dashboard.products.unavailable, tone: 'unavailable' },
  ]
  const maxInventory = Math.max(1, ...inventory.map((item) => item.value))
  const recentProducts = products.slice(0, 4)
  const recentNotifications = notifications.slice(0, 3)
  return <>
    <section className="rental-owner-hero">
      <div><span>MATRIX RENTAL SHOPS · OWNER PORTAL</span><h2>Welcome back, {shopOwnerName || dashboard.shop.name}</h2><p>Manage your shop profile and product catalog from one place.</p><div className="rental-owner-hero-actions"><button className="rental-owner-primary" type="button" onClick={() => onNavigate('add-product')}><Plus size={16} /> Add product</button>{dashboard.shop.publicShop && <a className="rental-owner-secondary" href={`/shops/${encodeURIComponent(dashboard.shop.publicShop.slug)}`} target="_blank" rel="noreferrer">Preview public shop <ExternalLink size={15} /></a>}</div></div>
      <aside className="rental-owner-assignment-card" aria-label="Assigned rental shop"><span className="rental-owner-assignment-label"><Store size={15} /> ASSIGNED SHOP NUMBER</span><strong>{formatShopNumber(dashboard.shop.number)}</strong><span className="rental-owner-assignment-name">{dashboard.shop.name}</span><span className={`rental-status status-${dashboard.shop.status}`}>{dashboard.shop.status.replaceAll('_', ' ')}</span><button type="button" onClick={() => onNavigate('shop')}>View shop details <ArrowRight size={14} /></button></aside>
    </section>
    <div className="rental-owner-stat-grid">
      <button type="button" onClick={() => onNavigate('products')}><span>Total products</span><strong>{dashboard.products.total.toLocaleString('en-KE')}</strong><small>In your catalog</small></button>
      <button type="button" onClick={() => onNavigate('products')}><span>Published</span><strong>{dashboard.products.active.toLocaleString('en-KE')}</strong><small>Live on your shop</small></button>
      <button type="button" onClick={() => onNavigate('products')}><span>Pending approval</span><strong>{dashboard.products.pendingApproval.toLocaleString('en-KE')}</strong><small>Awaiting review</small></button>
      <button type="button" onClick={() => onNavigate('products')}><span>Unavailable</span><strong>{dashboard.products.unavailable.toLocaleString('en-KE')}</strong><small>Paused, sold or expired</small></button>
      <article><span>Product views</span><strong>{dashboard.products.views.toLocaleString('en-KE')}</strong><small>Recorded shop activity</small></article>
    </div>
    <div className="rental-owner-dashboard-grid">
      <section className="rental-seller-panel rental-owner-chart-panel"><header><div><span className="seller-eyebrow">CATALOG HEALTH</span><h2>Product inventory</h2></div><Package size={19} /></header><div className="rental-owner-bars">{inventory.map((item) => <div className="rental-owner-bar-row" key={item.label}><div><span>{item.label}</span><strong>{item.value.toLocaleString('en-KE')}</strong></div><span className="rental-owner-bar-track"><i className={`tone-${item.tone}`} style={{ width: `${item.value / maxInventory * 100}%` }} /></span></div>)}</div><button className="rental-text-action" type="button" onClick={() => onNavigate('products')}>Manage products <ArrowRight size={14} /></button></section>
      <section className="rental-seller-panel rental-owner-rent-panel"><header><div><span className="seller-eyebrow">SHOP ACCOUNT</span><h2>{dashboard.rent.nextBillingPeriod ?? 'Rental account'}</h2></div><ReceiptText size={19} /></header><strong className="rental-owner-rent-value">{formatKes(dashboard.rent.outstandingBalanceKes)}</strong><p>{dashboard.rent.nextDueAt ? `Shop rent due ${formatDate(dashboard.rent.nextDueAt)}` : 'No unpaid shop rent invoice is recorded.'}</p><button className="rental-text-action" type="button" onClick={() => onNavigate('finance')}>View shop invoices and payments <ArrowRight size={14} /></button><small className="rental-owner-finance-note">This is your shop tenancy account, separate from customer rental earnings.</small></section>
    </div>
    <div className="rental-owner-dashboard-grid">
      <section className="rental-seller-panel"><header><div><span className="seller-eyebrow">YOUR CATALOG</span><h2>Recently added products</h2></div><button className="rental-text-action" type="button" onClick={() => onNavigate('products')}>View all <ArrowRight size={14} /></button></header>{recentProducts.length ? <div className="rental-owner-recent-products">{recentProducts.map((product) => <article key={product.reference}>{product.imageUrl ? <img src={product.imageUrl} alt="" loading="lazy" /> : <span className="rental-owner-product-placeholder"><Package size={18} /></span>}<div><strong>{product.title}</strong><small>{product.category} · Added {formatDate(product.createdAt)}</small></div><span className={`rental-status status-${product.status}`}>{product.status.replaceAll('_', ' ')}</span></article>)}</div> : <p className="rental-empty">No products have been added to this shop yet.</p>}</section>
      <section className="rental-seller-panel"><header><div><span className="seller-eyebrow">SHOP UPDATES</span><h2>Recent notifications</h2></div><Bell size={19} /></header>{recentNotifications.length ? <div className="rental-request-list">{recentNotifications.map((item) => <article key={item.id}><div><strong>{item.title}</strong><small>{item.body}</small><small>{formatDate(item.createdAt)}</small></div>{!item.readAt && <span className="rental-owner-unread">New</span>}</article>)}</div> : <p className="rental-empty">No notifications have been recorded.</p>}</section>
    </div>
    <div className="rental-owner-dashboard-grid rental-owner-workflow-grid">
      <section className="rental-owner-module-card"><span>PRODUCT RENTAL REQUESTS</span><h2>Booking requests</h2><p>Customer requests, reservation conflicts and rental statuses are not connected to the current seller service yet.</p><button type="button" onClick={() => onNavigate('rental-requests')}>Open requests <ArrowRight size={14} /></button></section>
      <section className="rental-owner-module-card"><span>RETURNS &amp; AVAILABILITY</span><h2>Upcoming returns</h2><p>Return dates and availability require the rental booking records, which are not available in the current service.</p><button type="button" onClick={() => onNavigate('calendar')}>Manage availability <ArrowRight size={14} /></button></section>
      <section className="rental-owner-module-card"><span>PRODUCT PERFORMANCE</span><h2>Most rented products</h2><p>Rental frequency is not tracked yet. This view will use completed rental records once the booking service is connected.</p><button type="button" onClick={() => onNavigate('products')}>View product catalog <ArrowRight size={14} /></button></section>
      <section className="rental-owner-module-card"><span>SELLER PERFORMANCE</span><h2>Customer activity &amp; earnings</h2><p>Customer activity, gross rental revenue, commission, and seller payouts are not available from the current data service.</p><button type="button" onClick={() => onNavigate('earnings')}>View earnings status <ArrowRight size={14} /></button></section>
    </div>
  </>
}

function RentalPortalModule({ section, onNavigate, tenancyHistory, maintenance, payments, invoices, products, notifications, seller, rentalRequests, onRequestAction }: { section: Section; onNavigate: (section: Section) => void; tenancyHistory: TenancyHistory[]; maintenance: MaintenanceRequest[]; payments: Payment[]; invoices: Invoice[]; products: Product[]; notifications: RentalNotification[]; seller: SellerProfile | null; rentalRequests: RentalRequest[]; onRequestAction: (reference: string, status: 'accepted' | 'declined' | 'completed') => void }) {
  if (section === 'rental-requests') {
    const pending = rentalRequests.filter((item) => item.status === 'pending')
    const accepted = rentalRequests.filter((item) => ['accepted', 'active'].includes(item.status))
    return <div className="rental-module-grid">
      <section className="rental-seller-panel"><header><div><span className="seller-eyebrow">BOOKING WORKFLOW</span><h2>Product rental requests</h2></div><ClipboardList size={19} /></header><div className="rental-module-stat-grid"><article><span>Pending requests</span><strong>{pending.length}</strong></article><article><span>Active rentals</span><strong>{accepted.length}</strong></article><article><span>Returning soon</span><strong>{tenancyHistory.filter((item) => item.tenancyStatus === 'expiring').length}</strong></article></div><div className="rental-request-inbox">{rentalRequests.length ? rentalRequests.map((item) => <article className="rental-request-card" key={item.id}><header><div><strong>{item.productTitle}</strong><small>Reference {item.reference}</small></div><span className={`rental-status status-${item.status}`}>{item.status}</span></header><dl><div><dt>Customer</dt><dd>{item.customerName}</dd></div><div><dt>Phone</dt><dd><a href={`tel:${item.customerPhone}`}>{item.customerPhone}</a></dd></div><div><dt>Period</dt><dd>{formatDate(item.startAt)} - {formatDate(item.endAt)}</dd></div><div><dt>Quantity</dt><dd>{item.quantity}</dd></div><div><dt>Daily rate</dt><dd>{formatKes(item.dailyRateKes)}</dd></div><div><dt>Estimated total</dt><dd>{formatKes(item.estimatedTotalKes)}</dd></div></dl>{item.notes && <p className="rental-request-notes">{item.notes}</p>}<div className="rental-request-actions">{item.status === 'pending' && <><button type="button" className="seller-primary-button" onClick={() => onRequestAction(item.reference, 'accepted')}>Accept</button><button type="button" className="seller-outline-button" onClick={() => onRequestAction(item.reference, 'declined')}>Decline</button></>}{['accepted', 'active'].includes(item.status) && <button type="button" className="seller-primary-button" onClick={() => onRequestAction(item.reference, 'completed')}>Mark completed</button>}</div></article>) : <p className="rental-empty">No customer rental requests have been submitted.</p>}</div></section>
      <section className="rental-seller-panel"><header><div><span className="seller-eyebrow">LIVE LISTINGS</span><h2>Request-ready products</h2></div><Package size={19} /></header>{products.filter((item) => item.status === 'published').slice(0, 6).map((item) => <article className="rental-request-list-row" key={item.id}><div><strong>{item.title}</strong><small>{item.category} · {formatKes(item.priceKes)}</small></div><span className="rental-status status-published">Published</span></article>)}{!products.some((item) => item.status === 'published') && <p className="rental-empty">Publish products to make them available for rental requests.</p>}</section>
    </div>
  }

  if (section === 'active-rentals') { const active = tenancyHistory.filter((item) => ['active', 'expiring'].includes(item.tenancyStatus)); return <section className="rental-seller-panel"><header><div><span className="seller-eyebrow">CURRENT BOOKINGS</span><h2>Active product rentals</h2></div><Activity size={19} /></header>{active.length ? <div className="rental-table-wrap"><table><thead><tr><th>Tenancy</th><th>Shop</th><th>Period</th><th>Rent</th><th>Status</th></tr></thead><tbody>{active.map((item) => <tr key={item.tenancyReference}><td>{item.tenancyReference}</td><td>{formatShopNumber(item.unitNumber)}</td><td>{formatDate(item.startsAt)} - {formatDate(item.endsAt)}</td><td>{formatKes(item.monthlyRentKes)}</td><td><span className={`rental-status status-${item.tenancyStatus}`}>{item.tenancyStatus}</span></td></tr>)}</tbody></table></div> : <p className="rental-empty">No active rental assignments are recorded.</p>}<button className="seller-outline-button" type="button" onClick={() => onNavigate('returns')}>View upcoming returns <RotateCcw size={14} /></button></section> }

  if (section === 'returns') { const now = Date.now(); const upcoming = [...tenancyHistory].sort((left, right) => new Date(left.endsAt).getTime() - new Date(right.endsAt).getTime()).filter((item) => new Date(item.endsAt).getTime() >= now); return <section className="rental-seller-panel"><header><div><span className="seller-eyebrow">RETURN WORKFLOW</span><h2>Rental returns</h2></div><RotateCcw size={19} /></header>{upcoming.length ? <div className="rental-request-list">{upcoming.map((item) => <article key={item.tenancyReference}><div><strong>{item.tenancyReference} · {formatShopNumber(item.unitNumber)}</strong><small>Expected return: {formatDate(item.endsAt)}</small><small>{item.unitName}</small></div><span className={`rental-status status-${item.tenancyStatus}`}>{item.tenancyStatus}</span></article>)}</div> : <p className="rental-empty">No upcoming rental returns are recorded.</p>}<button className="seller-primary-button" type="button" onClick={() => onNavigate('maintenance')}>Report return damage <Wrench size={14} /></button></section> }

  if (section === 'calendar') { const sorted = [...tenancyHistory].sort((left, right) => new Date(left.startsAt).getTime() - new Date(right.startsAt).getTime()); return <section className="rental-seller-panel"><header><div><span className="seller-eyebrow">AVAILABILITY</span><h2>Availability calendar</h2></div><CalendarDays size={19} /></header><div className="rental-calendar-list">{sorted.map((item) => <article key={item.tenancyReference}><time>{formatDate(item.startsAt)}</time><div><strong>{item.unitName}</strong><small>{formatShopNumber(item.unitNumber)} · {formatDate(item.endsAt)}</small></div><span className={`rental-status status-${item.tenancyStatus}`}>{item.tenancyStatus}</span></article>)}</div>{!sorted.length && <p className="rental-empty">No tenancy dates are recorded.</p>}<button className="seller-outline-button" type="button" onClick={() => onNavigate('maintenance')}>Submit an availability or shop issue <Wrench size={14} /></button></section> }

  if (section === 'customers') { const succeeded = payments.filter((item) => item.status === 'succeeded'); return <div className="rental-module-grid"><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">CUSTOMER DIRECTORY</span><h2>Customers</h2></div><Users size={19} /></header><div className="rental-module-stat-grid"><article><span>Recorded transactions</span><strong>{payments.length}</strong></article><article><span>Confirmed payments</span><strong>{succeeded.length}</strong></article><article><span>Account</span><strong>{seller?.town ?? 'Shop owner'}</strong></article></div><p className="rental-empty">Customer identities are protected. Verified payment references are available in Transactions.</p></section><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">RECENT ACTIVITY</span><h2>Customer updates</h2></div><Bell size={19} /></header>{notifications.slice(0, 6).map((item) => <article className="rental-request-list-row" key={item.id}><div><strong>{item.title}</strong><small>{item.body}</small></div></article>)}{!notifications.length && <p className="rental-empty">No customer updates recorded.</p>}</section></div> }

  if (section === 'earnings') { const revenue = payments.filter((item) => item.status === 'succeeded').reduce((sum, item) => sum + item.amountKes, 0); const outstanding = invoices.reduce((sum, item) => sum + item.balanceKes, 0); return <div className="rental-module-grid"><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">SELLER FINANCE</span><h2>Earnings</h2></div><WalletCards size={19} /></header><div className="rental-module-stat-grid"><article><span>Confirmed payments</span><strong>{formatKes(revenue)}</strong></article><article><span>Shop rent outstanding</span><strong>{formatKes(outstanding)}</strong></article><article><span>Transactions</span><strong>{payments.length}</strong></article></div><button className="seller-primary-button" type="button" onClick={() => onNavigate('transactions')}>View transactions <ArrowRight size={14} /></button></section><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">PAYOUT CONTROL</span><h2>Settlement status</h2></div><CreditCard size={19} /></header><p className="rental-empty">Seller payouts are reconciled from verified payment records by the Rental Admin.</p></section></div> }

  if (section === 'transactions') return <section className="rental-seller-panel"><header><div><span className="seller-eyebrow">PAYMENT HISTORY</span><h2>Transactions</h2></div><CreditCard size={19} /></header>{payments.length ? <div className="rental-table-wrap"><table><thead><tr><th>Reference</th><th>Invoice</th><th>Amount</th><th>Method</th><th>Status</th><th>Date</th></tr></thead><tbody>{payments.map((item) => <tr key={item.paymentReference}><td>{item.paymentReference}</td><td>{item.invoiceReference}</td><td>{formatKes(item.amountKes)}</td><td>{item.paymentMethod}</td><td><span className={`rental-status status-${item.status}`}>{item.status}</span></td><td>{formatDate(item.verifiedAt)}</td></tr>)}</tbody></table></div> : <p className="rental-empty">No payment transactions are recorded.</p>}</section>

  if (section === 'reviews') return <section className="rental-seller-panel"><header><div><span className="seller-eyebrow">CUSTOMER FEEDBACK</span><h2>Reviews & ratings</h2></div><Star size={19} /></header><div className="rental-module-stat-grid"><article><span>Published products</span><strong>{products.filter((item) => item.status === 'published').length}</strong></article><article><span>Pending products</span><strong>{products.filter((item) => item.status === 'pending_approval').length}</strong></article><article><span>Catalog views</span><strong>{0}</strong></article></div><p className="rental-empty">Verified customer reviews will appear here. The live product catalog is connected.</p><button className="seller-primary-button" type="button" onClick={() => onNavigate('products')}>Manage products <Package size={14} /></button></section>

  if (section === 'promotions') return <section className="rental-seller-panel"><header><div><span className="seller-eyebrow">SHOP MARKETING</span><h2>Promotions</h2></div><Megaphone size={19} /></header><div className="rental-promotion-grid">{products.filter((item) => item.status === 'published').slice(0, 8).map((item) => <article key={item.id}><span>{item.category}</span><strong>{item.title}</strong><p>{formatKes(item.priceKes)} · {item.condition.replaceAll('_', ' ')}</p><button type="button" className="seller-outline-button" onClick={() => onNavigate('products')}>Manage listing</button></article>)}</div>{!products.some((item) => item.status === 'published') && <p className="rental-empty">Publish products before creating promotional campaigns.</p>}</section>

  if (section === 'messages') return <div className="rental-module-grid"><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">CUSTOMER COMMUNICATION</span><h2>Messages</h2></div><MessageSquare size={19} /></header>{notifications.length ? <div className="rental-notification-list">{notifications.map((item) => <article key={item.id}><strong>{item.title}</strong><p>{item.body}</p><small>{formatDate(item.createdAt)}</small></article>)}</div> : <p className="rental-empty">No customer conversations or account messages are recorded.</p>}</section><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">DIRECT SUPPORT</span><h2>Contact options</h2></div><PhoneCall size={19} /></header><p className="rental-empty">Use maintenance requests for documented shop issues or WhatsApp support for immediate account help.</p><button className="seller-primary-button" type="button" onClick={() => onNavigate('maintenance')}>Open support request <Wrench size={14} /></button></section></div>

  if (section === 'support') return <section className="rental-seller-panel"><header><div><span className="seller-eyebrow">HELP CENTRE</span><h2>Help & support</h2></div><CircleHelp size={19} /></header><div className="rental-support-grid"><article><Wrench size={22} /><strong>Shop maintenance</strong><p>{maintenance.length ? `${maintenance.length} recorded maintenance requests` : 'Create a documented shop maintenance request.'}</p><button type="button" className="seller-primary-button" onClick={() => onNavigate('maintenance')}>Open maintenance</button></article><article><Bell size={22} /><strong>Account notifications</strong><p>Review subscription, tenancy, and payment updates.</p><button type="button" className="seller-outline-button" onClick={() => onNavigate('notifications')}>View notifications</button></article><article><MessageCircle size={22} /><strong>WhatsApp support</strong><p>Get immediate help from the MATRIX support team.</p><a className="seller-outline-button" href="https://wa.me/254700000000" target="_blank" rel="noreferrer">Contact support</a></article></div></section>

  return null
}
