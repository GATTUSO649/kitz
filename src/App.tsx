import { Fragment, lazy, Suspense, useEffect, useMemo, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ArrowDown, ArrowRight, ChevronDown, Filter, Grid2X2, Heart, List, Menu, Search, ShieldCheck, ShoppingBag, ShoppingCart, Smartphone, Star, Truck, UserRound, X } from 'lucide-react'
import { z } from 'zod'
import './App.css'
import './checkout.css'
import './brand.css'
import './pages.css'
import './theme.css'
import './homepage.css'
import './public-theme.css'
import './admin-theme.css'
import './customer-portal-theme.css'
import './kitculture-visual-theme.css'
import './site-images.css'
import type { BuyNowCheckoutDetails, ShopProduct, ShopPurchaseSelection, ShopVariant } from './pages/ShopPages'
import { ProductCategoryLine } from './components/ProductCategoryLine'
import { GoogleMapView } from './components/GoogleMapView'
import { KenyanPhoneInput } from './components/KenyanPhoneInput'
import { KitRating } from './components/KitRating'
import { CustomerPortalLayout } from './layouts/CustomerPortalLayout'
import { AuthLayout } from './layouts/AuthLayout'
import { DelayedBrandLoader } from './components/BrandLoader'
import { useNotifications, userFacingErrorMessage } from './components/notification-api'
import { StoreImage } from './components/StoreImage'
import { SiteContentValue } from './components/SiteImages'
import { WhatsAppProductLink } from './components/WhatsAppProductLink'
import { useStoreWhatsAppNumber } from './components/whatsapp-product'
import { PaymentWaitState } from './components/PaymentWaitState'

const AdminRoute = lazy(() => import('./pages/AdminPages').then((module) => ({ default: module.AdminRoute })))
const AdminAccessPage = lazy(() => import('./pages/AdminAccessPage').then((module) => ({ default: module.AdminAccessPage })))
const AdminActivationPage = lazy(() => import('./pages/AdminAccessPage').then((module) => ({ default: module.AdminActivationPage })))
const OperationsRoute = lazy(() => import('./pages/OperationsPages').then((module) => ({ default: module.OperationsRoute })))
const SuperAdminRoute = lazy(() => import('./pages/SuperAdminPages').then((module) => ({ default: module.SuperAdminRoute })))
const SuperAdminConsole = lazy(() => import('./pages/SuperAdminConsole').then((module) => ({ default: module.SuperAdminConsole })))
const RolePortalRoute = lazy(() => import('./pages/RolePortalPages').then((module) => ({ default: module.RolePortalRoute })))
const MarketplacePage = lazy(() => import('./pages/ShopPages').then((module) => ({ default: module.MarketplacePage })))
const ProductPage = lazy(() => import('./pages/ShopPages').then((module) => ({ default: module.ProductPage })))
const ShopPage = lazy(() => import('./pages/ShopPages').then((module) => ({ default: module.ShopPage })))
const CustomerChatPage = lazy(() => import('./pages/CustomerPortalPages').then((module) => ({ default: module.CustomerChatPage })))
const CustomerPortalOverview = lazy(() => import('./pages/CustomerPortalPages').then((module) => ({ default: module.CustomerPortalOverview })))
const CustomerPortalOrdersPage = lazy(() => import('./pages/CustomerPortalPages').then((module) => ({ default: module.CustomerPortalOrdersPage })))
const CustomerPortalPage = lazy(() => import('./pages/CustomerPortalPages').then((module) => ({ default: module.CustomerPortalPage })))
const CustomerAuthForm = lazy(() => import('./pages/AuthPages').then((module) => ({ default: module.CustomerAuthForm })))
const CustomerAuthInfoPage = lazy(() => import('./pages/AuthPages').then((module) => ({ default: module.CustomerAuthInfoPage })))

const fallbackCultureLogo = '/matrix-full-logo.png'
type Variant = { id: number; size: string; stock: number; price?: string | null }
type Product = {
  id: number
  name: string
  slug: string
  description: string
  price: string
  salePrice?: string | null
  imageUrl: string | null
  ratingAverage?: number
  reviewCount?: number
  featured: boolean
  trending?: boolean
  category: { name: string } | null
  team?: { id: number; name: string; slug: string } | null
  league?: { id: number; name: string; slug: string; country: string } | null
  jerseyCategory?: { id: number; name: string; slug: string } | null
  images?: { imageUrl: string; isPrimary: boolean; sortOrder: number }[]
  variants: Variant[]
}
type HomepageSlide = {
  id: number
  imageUrl: string
  displayDurationSeconds: number
  title: string
  subtitle: string
  promotionalMessage: string | null
  ctaLabel: string
  destinationUrl: string
}
type HomepageTeam = { id: number; name: string; slug: string; productCount: number }
type HomepageLeague = { id: number; name: string; slug: string; country: string; countryCode: string; season: string; teams: (HomepageTeam & { leagueId: number; sortOrder: number })[] }
type HomepageData = { slides: HomepageSlide[]; leagues: HomepageLeague[] }
type CartLine = { productId: number; variantId?: number; name: string; price: number; imageUrl: string | null; size: string; stock: number; quantity: number }
type AccountUser = { id: number; email: string; fullName: string; phone: string | null }
type AccountSummary = { orderCount: number; savedAddressCount: number; wishlistCount: number }
type CustomerAddress = { id: number; label: string; recipientName: string; phone: string; address: string; county: string; town: string; estate: string | null; landmark: string | null; instructions: string | null; latitude: string | null; longitude: string | null; isDefault: boolean }
type DeliveryZone = { id: number; name: string; fee: string }
type MpesaPaymentOptions = { mpesaTillName: string; mpesaTillNumber: string; mpesaMobileNumber: string; mpesaTransactionType: string; stkPushAvailable: boolean }
type CustomerOrder = { orderNumber: string; status: string; paymentMethod: 'pay_on_delivery' | 'mpesa'; currency: string; total: string; createdAt: string }

const money = new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', maximumFractionDigits: 0 })
const currentYear = new Date().getFullYear()
const homepageTrendingClubBadges: Record<string, number> = {
  arsenal: 57,
  liverpool: 64,
  'manchester-city': 65,
  'manchester-united': 66,
  chelsea: 61,
  'tottenham-hotspur': 73,
  'real-madrid': 86,
  barcelona: 81,
  'atletico-madrid': 78,
  'bayern-munich': 5,
  'borussia-dortmund': 4,
  'bayer-leverkusen': 3,
  'rb-leipzig': 721,
  'paris-saint-germain': 524,
  marseille: 516,
  inter: 108,
  juventus: 109,
  milan: 98,
  napoli: 113,
  roma: 100,
}
const homepageTrendingClubOrder = new Map(Object.keys(homepageTrendingClubBadges).map((slug, index) => [slug, index]))
const registrationSchema = z.object({ fullName: z.string().trim().min(2, 'Enter your name.'), email: z.string().trim().email('Enter a valid email address.'), password: z.string().min(14, 'Use at least 14 characters.').refine((value) => new TextEncoder().encode(value).length <= 72, 'Use a password no longer than 72 UTF-8 bytes.'), passwordConfirmation: z.string().min(1, 'Confirm your password.'), marketingConsent: z.preprocess((value) => value === 'on', z.boolean()) }).refine((values) => values.password === values.passwordConfirmation, { message: 'Passwords do not match.', path: ['passwordConfirmation'] })
const signInSchema = z.object({ email: z.string().trim().email('Enter a valid email address.'), password: z.string().min(1, 'Enter your password.') })

async function loadHomepageProducts(path: string, signal?: AbortSignal) {
  const response = await fetch(path, { signal })
  const result = await response.json() as { data?: Product[]; error?: { message?: string } }
  if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Products could not be loaded.')
  return result.data
}

async function loadAllCatalogProducts(signal?: AbortSignal) {
  const products: Product[] = []
  let page = 1
  while (true) {
    const response = await fetch(`/api/v1/products?limit=60&page=${page}`, { signal })
    const result = await response.json() as { data?: Product[]; pagination?: { hasMore: boolean }; error?: { message?: string } }
    if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Products could not be loaded.')
    products.push(...result.data)
    if (!result.pagination?.hasMore) return products
    page += 1
  }
}

function CheckoutPaymentOptions({ paymentMethod, onPaymentMethodChange, mpesaOptions, accountUser, payerPhone, onPayerPhoneChange }: { paymentMethod: 'pay_on_delivery' | 'mpesa'; onPaymentMethodChange: (method: 'pay_on_delivery' | 'mpesa') => void; mpesaOptions?: MpesaPaymentOptions; accountUser: AccountUser | null; payerPhone: string; onPayerPhoneChange: (phone: string) => void }) {
  const mpesaReady = Boolean(mpesaOptions?.stkPushAvailable)
  return <fieldset className="checkout-payment-options">
    <legend>Payment method</legend>
    <label className="checkout-payment-option"><input type="radio" name="paymentMethod" value="pay_on_delivery" checked={paymentMethod === 'pay_on_delivery'} onChange={() => onPaymentMethodChange('pay_on_delivery')} /><span><strong>Pay on Delivery</strong><small>Pay when your kit is delivered.</small></span></label>
    <label className="checkout-payment-option"><input type="radio" name="paymentMethod" value="mpesa" checked={paymentMethod === 'mpesa'} disabled={!mpesaReady} onChange={() => onPaymentMethodChange('mpesa')} /><span><strong>M-PESA Express (STK Push)</strong><small>{mpesaReady ? 'Approve the payment prompt on your chosen Kenyan number.' : 'Temporarily unavailable.'}</small></span></label>
    {paymentMethod === 'mpesa' ? <div className="checkout-mpesa-panel">
      <div className="checkout-mpesa-merchant"><Smartphone size={19} /><span><strong>{mpesaOptions?.mpesaTillName || 'KitCulture'}</strong><small>{mpesaOptions?.mpesaTransactionType === 'CustomerPayBillOnline' ? 'PayBill' : 'Buy Goods Till'}</small></span></div>
      <dl><div><dt>{mpesaOptions?.mpesaTransactionType === 'CustomerPayBillOnline' ? 'PayBill number' : 'Till number'}</dt><dd>{mpesaOptions?.mpesaTillNumber || 'Not configured yet'}</dd></div></dl>
      {mpesaOptions?.mpesaMobileNumber && <dl><div><dt>Manual payment to mobile</dt><dd>{mpesaOptions.mpesaMobileNumber}</dd></div></dl>}
      <KenyanPhoneInput label="M-PESA phone number" value={payerPhone} onChange={onPayerPhoneChange} />
      <dl><div><dt>Paying customer</dt><dd>{accountUser?.fullName || 'Signed-in customer'}</dd></div><div><dt>Prompt destination</dt><dd>{payerPhone || 'Enter a Kenyan phone number'}</dd></div></dl>
      <p className="checkout-mpesa-notice">The prompt is sent to this number. Enter your PIN only on your phone; KitCulture never asks for or receives your M-PESA PIN.</p>
    </div> : <p>Choose a delivery area before placing the order. A map pin is optional.</p>}
  </fieldset>
}

function HomepageProductSection({ title, kicker, products, error, onAdd, onSave, whatsappNumber, portalMode = false, showAll = false, showBuyButton = false, id, categoryImageUrl, shopAllHref, shopAllLabel }: {
  title: string
  kicker: string
  products: Product[]
  error?: string
  onAdd: (product: Product) => void
  onSave: (productId: number) => void
  whatsappNumber: string
  portalMode?: boolean
  showAll?: boolean
  showBuyButton?: boolean
  id?: string
  categoryImageUrl?: string | null
  shopAllHref?: string
  shopAllLabel?: string
}) {
  const productPath = (slug: string) => portalMode ? `/account/marketplace/products/${slug}` : `/products/${slug}`
  const marketplacePath = portalMode ? '/account/marketplace' : '/shop'
  const isCategoryGroup = categoryImageUrl !== undefined
  const sectionClass = `home-product-section page-width${portalMode ? ' portal-featured-kits' : ''}${isCategoryGroup ? ' home-category-group' : ''}`
  if (error) return <section className={sectionClass}><div className="catalogue-state error-state"><strong>{title} are unavailable.</strong><span>{error}</span></div></section>
  if (!products.length) return null
  return <section id={id} className={sectionClass}>
    <div className="section-heading"><div className={isCategoryGroup ? 'homepage-category-heading' : undefined}>{categoryImageUrl && <span className="homepage-category-image"><StoreImage src={categoryImageUrl} alt="" width={64} height={64} /></span>}<div><div className="eyebrow"><span className="eyebrow-line" />{kicker}</div><h2>{title}</h2></div></div><Link className="text-link" to={shopAllHref ?? marketplacePath}>{shopAllLabel ?? (isCategoryGroup ? 'View category' : 'Shop all')} <ArrowRight size={15} /></Link></div>
    <div className="product-grid">{(showAll ? products : products.slice(0, 4)).map((product) => {
      const inStock = product.variants.some((variant) => variant.stock > 0)
      return <article className="product-card" key={product.id}>
        <div className="product-media"><Link className="shop-product-link" to={productPath(product.slug)} aria-label={`View ${product.name}`}>{product.imageUrl ? <StoreImage src={product.imageUrl} alt={product.name} width={640} height={800} /> : <div className="product-image-empty"><span>KC</span><small>IMAGE TO BE ADDED</small></div>}</Link>
          {(product.salePrice || product.trending) && <span className={`product-tag${product.salePrice ? ' product-tag-sale' : ''}`}>{product.salePrice ? 'SALE' : 'TRENDING'}</span>}
          <button className="product-favourite" type="button" aria-label={`Save ${product.name} to your wishlist`} onClick={() => onSave(product.id)}><Heart size={14} /></button>
        </div>
        <div className={`product-info${portalMode ? ' portal-kit-info' : ''}`}><div><ProductCategoryLine team={product.team?.name} league={product.league?.name} jerseyCategory={product.jerseyCategory?.name} category={portalMode ? undefined : product.category?.name} fallback="KitCulture" /><h3><Link to={productPath(product.slug)}>{product.name}</Link></h3></div><span className="product-price">{product.salePrice ? <><del>{money.format(Number(product.price))}</del><strong className="sale-price">{money.format(Number(product.salePrice))}</strong></> : money.format(Number(product.price))}</span>{portalMode && <KitRating productId={product.id} productName={product.name} rating={product.ratingAverage} count={product.reviewCount} />}</div>
        {!portalMode && <KitRating productId={product.id} productName={product.name} rating={product.ratingAverage} count={product.reviewCount} />}
        <div className="product-meta"><div className="product-sizes">{product.variants.length ? product.variants.map((variant) => <span className={!variant.stock ? 'is-sold-out' : ''} key={variant.id}>{variant.size}</span>) : <span>Unavailable</span>}</div><span className={inStock ? 'stock-label' : 'stock-label sold-out'}>{inStock ? 'In stock' : 'Out of stock'}</span></div>
        {inStock ? <div className={`product-card-actions${portalMode ? '' : ' public-product-card-actions'}`}><button className="quick-add" type="button" onClick={() => onAdd(product)}><ShoppingCart size={13} />Add to Cart</button>{(showBuyButton || !portalMode) && <Link className={portalMode ? 'product-card-buy' : 'product-card-buy public-product-card-shop'} state={{ openBuyFlow: true }} to={productPath(product.slug)}>Buy</Link>}{whatsappNumber && <WhatsAppProductLink phone={whatsappNumber} product={product} />}</div> : <div className="product-card-actions public-product-card-actions"><Link className="quick-add quick-add-preview" to={productPath(product.slug)}><ShoppingCart size={13} />View kit</Link>{whatsappNumber && <WhatsAppProductLink phone={whatsappNumber} product={product} />}</div>}
      </article>
    })}</div>
  </section>
}

function CustomerDashboardKits({ products, error, onAdd, onSave, whatsappNumber }: {
  products: Product[]
  error?: string
  onAdd: (product: Product) => void
  onSave: (productId: number) => void
  whatsappNumber: string
}) {
  if (error) return <section className="portal-dashboard-kits"><div className="catalogue-state error-state"><strong>Kits are unavailable.</strong><span>{error}</span></div></section>
  if (!products.length) return <section className="portal-dashboard-kits"><div className="catalogue-state"><strong>No kits are listed yet.</strong><span>New collections will appear here when they are available.</span><Link className="button button-green" to="/account/marketplace">Browse marketplace <ArrowRight size={15} /></Link></div></section>

  const categories = new Map<string, Product[]>()
  for (const product of products) {
    const category = product.category?.name ?? 'Other kits'
    const categoryProducts = categories.get(category) ?? []
    categoryProducts.push(product)
    categories.set(category, categoryProducts)
  }

  return <div className="portal-dashboard-kits">{[...categories.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([category, categoryProducts]) => <HomepageProductSection
    key={category}
    title={category}
    kicker="KIT COLLECTION"
    products={categoryProducts}
    onAdd={onAdd}
    onSave={onSave}
    whatsappNumber={whatsappNumber}
    portalMode
    showAll
    showBuyButton
  />)}</div>
}

function safeCustomerReturnTo(value: string | null): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return null
  try {
    const target = new URL(value, window.location.origin)
    if (target.origin !== window.location.origin || target.pathname.startsWith('/admin')
      || ['/login', '/signup', '/forgot-password', '/reset-password', '/verify-email'].includes(target.pathname)) return null
    return `${target.pathname}${target.search}${target.hash}`
  } catch {
    return null
  }
}

function App() {
  const location = useLocation()
  const navigate = useNavigate()
  const { notify } = useNotifications()
  const storeBrandingQuery = useQuery({
    queryKey: ['store-branding'],
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/v1/store/branding', { signal })
      const result = await response.json() as { data?: { logoUrl: string | null }; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Store branding is unavailable.')
      return result.data
    },
    staleTime: 5 * 60_000,
    retry: false,
  })
  const cultureLogo = storeBrandingQuery.data?.logoUrl ?? fallbackCultureLogo
  const pagePath = location.pathname
  const isOperationsPage = pagePath === '/operations'
  const isItAdminPage = /^\/it-admin(?:\/|$)/.test(pagePath)
  const isSuperAdminPage = pagePath.startsWith('/super-admin')
  const roleAdminPage = /^\/((finance|inventory|marketing|content)-admin|laundry-admin)(\/|$)/.test(pagePath)
  const isAdminPage = /^\/(?:admin|sales-admin|access\/admin)(?:\/|$)/.test(pagePath)
  const isHomePage = pagePath === '/'
  const isShopPage = pagePath === '/shop' || pagePath === '/new-arrivals' || pagePath.startsWith('/categories/')
  const isMarketplacePage = pagePath === '/marketplace' || /^\/marketplace\/teams\/[^/]+\/[^/]+$/.test(pagePath)
  const isProductPage = pagePath.startsWith('/products/')
  const isLoginPage = pagePath === '/login' || pagePath === '/signup'
  const isCustomerAuthRoute = isLoginPage || ['/forgot-password', '/reset-password', '/verify-email'].includes(pagePath)
  const isCartPage = pagePath === '/cart'
  const isAccountCheckoutRoute = pagePath === '/account/checkout'
  const isCheckoutPage = pagePath === '/checkout' || isAccountCheckoutRoute
  const isOrdersPage = pagePath === '/account/orders'
  const isAccountPage = pagePath === '/account'
  const isAccountSubpage = /^\/account\/(profile|security|addresses|wishlist|notifications|chat|support|settings)$/.test(pagePath)
    || /^\/account\/(orders|track-order)\/[^/]+$/.test(pagePath)
  const isAccountCartRoute = pagePath === '/account/cart'
  const isAccountPortalRoute = pagePath.startsWith('/account')
  const isPortalMarketplaceProduct = /^\/account\/marketplace\/products\/[^/]+$/.test(pagePath)
  const isPortalMarketplaceTeam = /^\/account\/marketplace\/teams\/[^/]+\/[^/]+$/.test(pagePath)
  const isPortalMarketplaceRoute = pagePath === '/account/marketplace' || isPortalMarketplaceProduct || isPortalMarketplaceTeam
  const isPortalPath = isAccountPage || pagePath === '/account/dashboard' || isOrdersPage || isAccountSubpage || isAccountCartRoute || isAccountCheckoutRoute || isPortalMarketplaceRoute
  const isNotFoundPage = !isAdminPage && !roleAdminPage && !isOperationsPage && !isHomePage && !isShopPage && !isMarketplacePage && !isProductPage && !isCustomerAuthRoute && !isCartPage && !isCheckoutPage && !isAccountPortalRoute
  const whatsappNumber = useStoreWhatsAppNumber(isHomePage || pagePath === '/account' || pagePath === '/account/dashboard')
  const [cart, setCart] = useState<CartLine[]>(() => {
    try { return JSON.parse(localStorage.getItem('kitculture-cart') ?? '[]') as CartLine[] } catch { return [] }
  })
  const [buyNowItems, setBuyNowItems] = useState<CartLine[] | null>(null)
  const [query, setQuery] = useState('')
  const [activeCategory, setActiveCategory] = useState('All kits')
  const [homeListingTab, setHomeListingTab] = useState<'all' | 'featured' | 'recent'>('all')
  const [homeListView, setHomeListView] = useState(false)
  const [activeSlideIndex, setActiveSlideIndex] = useState(0)
  const [showAllTrendingTeams, setShowAllTrendingTeams] = useState(false)
  const [recentlyViewedSlugs, setRecentlyViewedSlugs] = useState<string[]>(() => {
    try {
      const value = JSON.parse(localStorage.getItem('kitculture-recently-viewed') ?? '[]')
      return Array.isArray(value) ? value.filter((slug): slug is string => typeof slug === 'string').slice(0, 8) : []
    } catch {
      return []
    }
  })
  const [cartOpen, setCartOpen] = useState(false)
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [checkoutBusy, setCheckoutBusy] = useState(false)
  const [checkoutError, setCheckoutError] = useState('')
  const [checkoutPaymentMethod, setCheckoutPaymentMethod] = useState<'pay_on_delivery' | 'mpesa'>('pay_on_delivery')
  const [mpesaPhone, setMpesaPhone] = useState('')
  const [checkoutIdempotencyKey, setCheckoutIdempotencyKey] = useState('')
  const [checkoutDeliveryZoneId, setCheckoutDeliveryZoneId] = useState('')
  const [checkoutAddressId, setCheckoutAddressId] = useState('')
  const [orderActionBusy, setOrderActionBusy] = useState('')
  const [orderActionError, setOrderActionError] = useState('')
  const [mobileOpen, setMobileOpen] = useState(false)
  const [accountUser, setAccountUser] = useState<AccountUser | null>(null)
  const [authChecked, setAuthChecked] = useState(false)
  const [sessionExpired, setSessionExpired] = useState(false)
  const [authError, setAuthError] = useState('')
  const [authFieldErrors, setAuthFieldErrors] = useState<Partial<Record<'fullName' | 'email' | 'password' | 'passwordConfirmation', string>>>({})
  const [authBusy, setAuthBusy] = useState(false)
  const [introVisible, setIntroVisible] = useState(() => {
    if (typeof window === 'undefined') return false
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    return !reduced && !sessionStorage.getItem('kitculture-intro-seen')
  })
  const activeAuthMode = pagePath === '/signup' ? 'register' : 'login'

  const { data: products = [], isPending: loading, isError: catalogueError } = useQuery({
    queryKey: ['products'],
    enabled: isHomePage,
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/v1/products?limit=60', { signal })
      if (!response.ok) throw new Error('Catalogue unavailable')
      const result = await response.json() as { data: Product[] }
      return result.data
    },
  })
  const homepageQuery = useQuery({
    queryKey: ['store-homepage'],
    enabled: isHomePage,
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/v1/store/homepage', { signal })
      const result = await response.json() as { data?: HomepageData; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Homepage content is unavailable.')
      return result.data
    },
  })
  const bestSellersQuery = useQuery({
    queryKey: ['products', 'best-sellers'],
    enabled: isHomePage,
    queryFn: ({ signal }) => loadHomepageProducts('/api/v1/products/best-sellers?limit=6', signal),
  })
  const recentlyViewedQuery = useQuery({
    queryKey: ['products', 'recently-viewed', recentlyViewedSlugs],
    enabled: isHomePage && recentlyViewedSlugs.length > 0,
    queryFn: async ({ signal }) => {
      const catalogue = await loadAllCatalogProducts(signal)
      const positions = new Map(recentlyViewedSlugs.map((slug, index) => [slug, index]))
      return catalogue.filter((product) => positions.has(product.slug)).sort((left, right) => positions.get(left.slug)! - positions.get(right.slug)!).slice(0, 6)
    },
  })
  const newArrivalsQuery = useQuery({
    queryKey: ['products', 'new-arrivals'],
    enabled: isHomePage,
    queryFn: ({ signal }) => loadHomepageProducts('/api/v1/products/new-arrivals?limit=8', signal),
  })
  const portalDashboardKitsQuery = useQuery({
    queryKey: ['portal-dashboard-kits'],
    enabled: (pagePath === '/account' || pagePath === '/account/dashboard') && Boolean(accountUser),
    queryFn: ({ signal }) => loadAllCatalogProducts(signal),
  })
  const homepageSlides = homepageQuery.data?.slides ?? []
  const heroProducts = (newArrivalsQuery.data ?? []).flatMap((product) => {
    const imageUrl = product.imageUrl ?? product.images?.find((image) => image.isPrimary)?.imageUrl ?? product.images?.[0]?.imageUrl
    return imageUrl ? [{ ...product, imageUrl }] : []
  })
  const activeSlide = homepageSlides.length ? homepageSlides[activeSlideIndex % homepageSlides.length] : undefined
  const activeHeroProduct = !activeSlide && heroProducts.length ? heroProducts[activeSlideIndex % heroProducts.length] : undefined
  const heroSlideCount = activeSlide ? homepageSlides.length : heroProducts.length
  useEffect(() => {
    if (heroSlideCount < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const interval = window.setInterval(() => {
      setActiveSlideIndex((index) => (index + 1) % heroSlideCount)
    }, activeHeroProduct ? 5000 : Math.max(2, activeSlide?.displayDurationSeconds ?? 5) * 1000)
    return () => window.clearInterval(interval)
  }, [activeHeroProduct, activeSlide?.displayDurationSeconds, activeSlideIndex, heroSlideCount])
  const { data: deliveryZones = [], isPending: zonesLoading, isError: zonesFailed, error: zonesError } = useQuery({
    queryKey: ['delivery-zones'],
    enabled: checkoutOpen || isCheckoutPage,
    queryFn: async () => {
      const response = await fetch('/api/v1/delivery/zones')
      const result = await response.json() as { data?: DeliveryZone[]; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Delivery areas are unavailable.')
      return result.data
    },
  })
  const { data: mpesaPaymentOptions } = useQuery({
    queryKey: ['mpesa-payment-options'],
    enabled: checkoutOpen || isCheckoutPage,
    queryFn: async () => {
      const response = await fetch('/api/v1/store/payment-options')
      const result = await response.json() as { data?: MpesaPaymentOptions; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'M-Pesa details are unavailable.')
      return result.data
    },
  })
  const ordersQuery = useQuery({
    queryKey: ['customer-orders', accountUser?.id],
    enabled: (isOrdersPage || isAccountPage || pagePath === '/account/dashboard') && Boolean(accountUser),
    queryFn: async () => {
      const response = await fetch('/api/v1/orders')
      const result = await response.json() as { data?: CustomerOrder[]; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Your orders could not be loaded.')
      return result.data
    },
  })
  const accountSummaryQuery = useQuery({
    queryKey: ['account-summary', accountUser?.id],
    enabled: (isAccountPage || pagePath === '/account/dashboard') && Boolean(accountUser),
    queryFn: async () => {
      const response = await fetch('/api/v1/account')
      const result = await response.json() as { data?: AccountSummary; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Account summary could not be loaded.')
      return result.data
    },
  })
  const accountAddressesQuery = useQuery({
    queryKey: ['account-addresses', accountUser?.id],
    enabled: (checkoutOpen || isCheckoutPage) && Boolean(accountUser),
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/v1/account/addresses', { signal })
      const result = await response.json() as { data?: CustomerAddress[]; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Saved delivery addresses could not be loaded.')
      return result.data
    },
  })

  useEffect(() => { localStorage.setItem('kitculture-cart', JSON.stringify(cart)) }, [cart])
  useEffect(() => {
    if (!isHomePage) return
    try {
      const value = JSON.parse(localStorage.getItem('kitculture-recently-viewed') ?? '[]')
      setRecentlyViewedSlugs(Array.isArray(value) ? value.filter((slug): slug is string => typeof slug === 'string').slice(0, 8) : [])
    } catch {
      setRecentlyViewedSlugs([])
    }
  }, [isHomePage])
  useEffect(() => {
    if (isOperationsPage) return
    const controller = new AbortController()
    fetch('/api/v1/auth/me', { signal: controller.signal })
      .then(async (response) => {
        if (response.status === 401) {
          setSessionExpired(true)
          return null
        }
        if (!response.ok) throw new Error('Account services are temporarily unavailable.')
        return response.json() as Promise<{ data: { user: AccountUser | null } }>
      })
      .then((result) => { setAccountUser(result?.data.user ?? null); setAuthChecked(true) })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setAuthChecked(true)
        notify(userFacingErrorMessage(error, 'Account services are temporarily unavailable.'), 'error')
      })
    return () => controller.abort()
  }, [isOperationsPage, notify])
  useEffect(() => {
    if (!introVisible) return
    const timer = window.setTimeout(() => dismissIntro(), 4000)
    return () => window.clearTimeout(timer)
  }, [introVisible])
  useEffect(() => {
    if (isCheckoutPage && authChecked && !accountUser) {
      const returnTo = isAccountCheckoutRoute ? '/account/checkout' : '/checkout'
      navigate(`/login?returnTo=${encodeURIComponent(returnTo)}`, { replace: true })
    }
  }, [isCheckoutPage, isAccountCheckoutRoute, authChecked, accountUser, navigate])
  useEffect(() => {
    if (isAccountPortalRoute && authChecked && !accountUser) {
      const returnTo = `${location.pathname}${location.search}`
      navigate(`/login?${new URLSearchParams({ returnTo, ...(sessionExpired ? { reason: 'expired' } : {}) }).toString()}`, { replace: true })
    }
  }, [isAccountPortalRoute, location.pathname, location.search, authChecked, accountUser, sessionExpired, navigate])
  useEffect(() => {
    if (pagePath === '/account' && authChecked && accountUser) navigate('/account/dashboard', { replace: true })
    else if (isAccountPortalRoute && authChecked && accountUser && !isPortalPath && !isAccountCartRoute) navigate('/account/dashboard', { replace: true })
  }, [pagePath, authChecked, accountUser, isAccountPortalRoute, isPortalPath, isAccountCartRoute, navigate])
  useEffect(() => {
    if (!accountAddressesQuery.data?.length) {
      if (checkoutAddressId) setCheckoutAddressId('')
      return
    }
    if (accountAddressesQuery.data.some((address) => String(address.id) === checkoutAddressId)) return
    const preferredAddress = accountAddressesQuery.data.find((address) => address.isDefault) ?? accountAddressesQuery.data[0]
    setCheckoutAddressId(String(preferredAddress.id))
  }, [accountAddressesQuery.data, checkoutAddressId])
  useEffect(() => {
    if (isLoginPage && authChecked && accountUser) {
      navigate(safeCustomerReturnTo(new URLSearchParams(location.search).get('returnTo')) ?? '/account/dashboard', { replace: true })
    }
  }, [isLoginPage, authChecked, accountUser, location.search, navigate])
  function dismissIntro() {
    sessionStorage.setItem('kitculture-intro-seen', 'true')
    setIntroVisible(false)
  }

  const visibleProducts = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()
    return products.filter((product) => {
      const matchesQuery = !normalizedQuery || `${product.name} ${product.description} ${product.category?.name ?? ''} ${product.team?.name ?? ''} ${product.league?.name ?? ''} ${product.jerseyCategory?.name ?? ''}`.toLowerCase().includes(normalizedQuery)
      const matchesCategory = activeCategory === 'All kits'
        || [product.category?.name, product.jerseyCategory?.name, product.league?.name].some((name) => name?.toLowerCase() === activeCategory.toLowerCase())
      return matchesQuery && matchesCategory
    })
  }, [products, query, activeCategory])
  const homepageJerseyCategories = products.reduce<{ slug: string; name: string; imageUrl: string | null }[]>((items, product) => {
    const category = product.jerseyCategory
    if (category && !items.some((item) => item.slug === category.slug)) items.push({ slug: category.slug, name: category.name, imageUrl: product.imageUrl })
    return items
  }, []).slice(0, 8)
  const homeCategoryOptions = [...new Set(products.flatMap((product) => [product.category?.name, product.jerseyCategory?.name, product.league?.name]).filter((name): name is string => Boolean(name)))].sort((left, right) => left.localeCompare(right))
  const productTeams = products.reduce<HomepageTeam[]>((teams, product) => {
    if (product.team && !teams.some((team) => team.id === product.team?.id)) teams.push({ ...product.team, productCount: products.filter((item) => item.team?.id === product.team?.id).length })
    return teams
  }, [])
  const directoryTeams = homepageQuery.data?.leagues.flatMap((league) => league.teams) ?? []
  const homepageTeams = (directoryTeams.length ? directoryTeams : productTeams)
    .filter((team) => homepageTrendingClubOrder.has(team.slug))
    .sort((left, right) => (homepageTrendingClubOrder.get(left.slug) ?? 0) - (homepageTrendingClubOrder.get(right.slug) ?? 0))
  const homeFeaturedProducts = query.trim() || activeCategory !== 'All kits'
    ? visibleProducts
    : homeListingTab === 'featured'
      ? products.filter((product) => product.featured)
      : homeListingTab === 'recent'
        ? newArrivalsQuery.data ?? []
        : visibleProducts

  const itemCount = cart.reduce((total, line) => total + line.quantity, 0)
  const subtotal = cart.reduce((total, line) => total + line.price * line.quantity, 0)
  const checkoutCart = buyNowItems ?? cart
  const checkoutSubtotal = checkoutCart.reduce((total, line) => total + line.price * line.quantity, 0)
  const checkoutDeliveryFee = Number(deliveryZones.find((zone) => zone.id === Number(checkoutDeliveryZoneId))?.fee ?? 0)
  const checkoutAddress = accountAddressesQuery.data?.find((address) => address.id === Number(checkoutAddressId)) ?? null

  function addToCart(product: Product | ShopProduct, selection?: Variant | ShopVariant | ShopPurchaseSelection[]) {
    const selections = Array.isArray(selection)
      ? selection
      : selection ? [{ variant: selection, quantity: 1 }]
        : product.variants.find((variant) => variant.stock > 0) ? [{ variant: product.variants.find((variant) => variant.stock > 0)!, quantity: 1 }] : []
    if (!selections.length) {
      notify('This item is currently out of stock.', 'warning')
      return
    }
    const selectedQuantity = selections.reduce((total, item) => total + item.quantity, 0)
    const existingQuantity = cart.filter((line) => line.productId === product.id).reduce((total, line) => total + line.quantity, 0)
    if (existingQuantity + selectedQuantity > 5) {
      notify('The available stock limit is already in your bag.', 'warning')
      return
    }
    for (const item of selections) {
      const existing = cart.find((line) => line.productId === product.id && line.size === item.variant.size)
      if (existing && existing.quantity + item.quantity > item.variant.stock) {
        notify(`Only ${item.variant.stock} ${item.variant.size} kits are available.`, 'warning')
        return
      }
    }
    setCart((current) => {
      const next = [...current]
      for (const item of selections) {
        const index = next.findIndex((line) => line.productId === product.id && line.size === item.variant.size)
        if (index >= 0) next[index] = { ...next[index]!, quantity: next[index]!.quantity + item.quantity }
        else next.push({ productId: product.id, variantId: item.variant.id, name: product.name, price: Number(item.variant.price ?? product.salePrice ?? product.price), imageUrl: product.imageUrl, size: item.variant.size, stock: item.variant.stock, quantity: item.quantity })
      }
      return next
    })
    notify(`${selectedQuantity} ${product.name} ${selectedQuantity === 1 ? 'kit' : 'kits'} added to your bag`, 'success')
  }

  async function buyNow(_product: ShopProduct, selections: ShopPurchaseSelection[], details: BuyNowCheckoutDetails) {
    if (!accountUser) {
      const guestResponse = await fetch('/api/v1/orders/guest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': details.idempotencyKey },
        body: JSON.stringify({
          items: selections.map(({ variant, quantity }) => ({ variantId: variant.id, quantity })),
          deliveryZoneId: details.deliveryZoneId,
          email: details.email,
          payerPhone: details.payerPhone,
          address: {
            recipientName: details.recipientName,
            phone: details.phone,
            ...(details.address ? { address: details.address } : {}),
            ...(details.county ? { county: details.county } : {}),
            ...(details.town ? { town: details.town } : {}),
            ...(details.estate ? { estate: details.estate } : {}),
            ...(details.landmark ? { landmark: details.landmark } : {}),
            ...(details.instructions ? { instructions: details.instructions } : {}),
            ...(details.latitude !== undefined && details.longitude !== undefined ? { latitude: details.latitude, longitude: details.longitude } : {}),
            ...(details.accuracy !== undefined ? { accuracy: details.accuracy } : {}),
          },
        }),
      })
      const guestResult = await guestResponse.json().catch(() => null) as { data?: { orderNumber: string }; error?: { message?: string } } | null
      if (!guestResponse.ok || !guestResult?.data) throw new Error(guestResult?.error?.message ?? 'We could not create your guest order.')
      const promptResponse = details.paymentMethod === 'mpesa'
        ? await fetch(`/api/v1/orders/guest/${encodeURIComponent(guestResult.data.orderNumber)}/mpesa/stk-push`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phone: details.payerPhone }),
          })
        : null
      const promptResult = promptResponse
        ? await promptResponse.json().catch(() => null) as { data?: { message?: string }; error?: { message?: string } } | null
        : null
      const guestConfirmation = details.paymentMethod !== 'mpesa'
        ? `Guest order ${guestResult.data.orderNumber} was created. Pay on Delivery when your kit arrives.`
        : promptResponse?.ok
          ? `Payment request sent. Check your phone and follow the M-PESA instructions to complete order ${guestResult.data.orderNumber}. Payment remains pending until verified.`
          : `Guest order ${guestResult.data.orderNumber} was created, but the payment prompt could not start: ${promptResult?.error?.message ?? 'Try again later.'}`
      notify(guestConfirmation, details.paymentMethod !== 'mpesa' ? 'success' : promptResponse?.ok ? 'pending' : 'warning')
      return { message: guestConfirmation, guestOrderNumber: guestResult.data.orderNumber }
    }
    const response = await fetch('/api/v1/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': details.idempotencyKey },
      body: JSON.stringify({
        items: selections.map(({ variant, quantity }) => ({ variantId: variant.id, quantity })),
        deliveryZoneId: details.deliveryZoneId,
        paymentMethod: details.paymentMethod,
        address: {
          recipientName: details.recipientName,
          phone: details.phone,
          ...(details.address ? { address: details.address } : {}),
          ...(details.county ? { county: details.county } : {}),
          ...(details.town ? { town: details.town } : {}),
          ...(details.estate ? { estate: details.estate } : {}),
          ...(details.landmark ? { landmark: details.landmark } : {}),
          ...(details.instructions ? { instructions: details.instructions } : {}),
          ...(details.latitude !== undefined && details.longitude !== undefined ? { latitude: details.latitude, longitude: details.longitude } : {}),
          ...(details.accuracy !== undefined ? { accuracy: details.accuracy } : {}),
        },
      }),
    })
    const result = await response.json().catch(() => null) as { data?: { orderNumber: string; total: string }; error?: { message?: string } } | null
    if (!response.ok || !result?.data) {
      const message = result?.error?.message ?? (response.status >= 500
        ? 'The order service is temporarily unavailable. Please check your orders before trying again.'
        : 'We could not create your order. Check your details and try again.')
      throw new Error(message)
    }

    let noticeMessage = `Order ${result.data.orderNumber} placed. Pay on Delivery selected.`
    let noticeKind: 'success' | 'pending' | 'warning' = 'success'
    if (details.paymentMethod === 'mpesa') {
      noticeKind = 'warning'
      noticeMessage = `Order ${result.data.orderNumber} was created, but the payment prompt could not start. Try again from order details.`
      try {
        const promptResponse = await fetch(`/api/v1/orders/${encodeURIComponent(result.data.orderNumber)}/mpesa/stk-push`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone: details.payerPhone }),
        })
        const promptResult = await promptResponse.json() as { data?: { message?: string }; error?: { message?: string } }
        noticeMessage = promptResponse.ok
          ? `Payment request sent. Check your phone and follow the M-PESA instructions to complete order ${result.data.orderNumber}. Payment remains pending until verified.`
          : `Order ${result.data.orderNumber} was created, but the prompt could not start: ${promptResult.error?.message ?? 'Try again from order details.'}`
        noticeKind = promptResponse.ok ? 'pending' : 'warning'
      } catch {
        // The order is already created; keep it available for payment retry.
      }
    }
    notify(noticeMessage, noticeKind)
    navigate(`/account/orders/${encodeURIComponent(result.data.orderNumber)}`)
  }

  function updateQuantity(productId: number, size: string, quantity: number) {
    setCart((current) => quantity < 1 ? current.filter((line) => line.productId !== productId || line.size !== size) : current.map((line) => line.productId === productId && line.size === size ? { ...line, quantity: Math.min(quantity, 5, line.stock) } : line))
  }

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAuthError('')
    setAuthFieldErrors({})
    const submittedForm = event.currentTarget
    const form = new FormData(event.currentTarget)
    const raw = Object.fromEntries(form.entries())
    const showValidationErrors = (issues: { path: PropertyKey[]; message: string }[]) => {
      const fieldErrors: Partial<Record<'fullName' | 'email' | 'password' | 'passwordConfirmation', string>> = {}
      for (const issue of issues) {
        const field = issue.path[0]
        if (typeof field === 'string' && ['fullName', 'email', 'password', 'passwordConfirmation'].includes(field)) {
          fieldErrors[field as keyof typeof fieldErrors] ??= issue.message
        }
      }
      setAuthFieldErrors(fieldErrors)
      const firstField = issues[0]?.path[0]
      if (typeof firstField === 'string') {
        const control = submittedForm.elements.namedItem(firstField)
        if (control instanceof HTMLElement) control.focus()
      }
    }
    let payload: { email: string; password: string; fullName?: string; marketingConsent?: boolean }
    if (activeAuthMode === 'register') {
      const parsed = registrationSchema.safeParse(raw)
      if (!parsed.success) {
        showValidationErrors(parsed.error.issues)
        return
      }
      payload = { email: parsed.data.email, password: parsed.data.password, fullName: parsed.data.fullName, marketingConsent: parsed.data.marketingConsent }
    } else {
      const parsed = signInSchema.safeParse(raw)
      if (!parsed.success) {
        showValidationErrors(parsed.error.issues)
        return
      }
      payload = parsed.data
    }

    setAuthBusy(true)
    try {
      const response = await fetch(`/api/v1/auth/${activeAuthMode}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const result = await response.json() as { data?: { user: AccountUser; emailVerified: boolean }; error?: { message: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Account request failed.')
      if (activeAuthMode === 'register') {
        const email = encodeURIComponent(result.data.user.email)
        const returnTo = safeCustomerReturnTo(new URLSearchParams(location.search).get('returnTo'))
        const next = new URLSearchParams({ registered: '1', email })
        if (returnTo) next.set('returnTo', returnTo)
        submittedForm.reset()
        navigate(`/login?${next.toString()}`, { replace: true })
        return
      }
      setAccountUser(result.data.user)
      notify('Welcome back! You\'re now signed in.', 'success')
      const returnTo = safeCustomerReturnTo(new URLSearchParams(location.search).get('returnTo'))
      if (returnTo) navigate(returnTo, { replace: true })
      else if (isLoginPage) navigate('/account/dashboard', { replace: true })
    } catch (error) {
      setAuthError(userFacingErrorMessage(error, 'Account request failed.'))
    } finally {
      setAuthBusy(false)
    }
  }

  function clearAuthFieldError(field: 'fullName' | 'email' | 'password' | 'passwordConfirmation') {
    setAuthFieldErrors((current) => ({ ...current, [field]: undefined }))
    setAuthError('')
  }

  async function signOut() {
    try {
      const response = await fetch('/api/v1/auth/logout', { method: 'POST' })
      if (!response.ok) throw new Error()
      setAccountUser(null)
      notify('You\'ve been signed out successfully.', 'success')
      navigate('/login', { replace: true })
    } catch {
      notify('We couldn\'t sign you out right now. Please try again.', 'error')
    }
  }

  async function saveToWishlist(productId: number) {
    if (!accountUser) {
      navigate(`/login?returnTo=${encodeURIComponent(`${location.pathname}${location.search}`)}`)
      notify('Sign in to save a jersey to your wishlist.', 'info')
      return
    }
    try {
      const response = await fetch('/api/v1/account/wishlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productId }),
      })
      const result = await response.json() as { error?: { message?: string } }
      if (!response.ok) throw new Error(result.error?.message ?? 'Could not save this jersey.')
      notify('Jersey saved to your wishlist.', 'success')
    } catch (error) {
      notify(userFacingErrorMessage(error, 'Could not save this jersey.'), 'error')
    }
  }

  function beginCheckout() {
    setBuyNowItems(null)
    if (!accountUser) {
      setCartOpen(false)
      setAuthError('')
      navigate('/login?returnTo=%2Fcheckout')
      notify('Sign in or create an account to continue. Your bag is saved.', 'info')
      return
    }
    setCheckoutError('')
    setCheckoutIdempotencyKey(crypto.randomUUID())
    setCheckoutOpen(true)
  }

  async function submitCheckout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setCheckoutError('')
    if (!event.currentTarget.reportValidity()) return
    const form = new FormData(event.currentTarget)
    const deliveryZoneId = Number(form.get('deliveryZoneId'))
    const paymentMethod = String(form.get('paymentMethod') ?? 'pay_on_delivery')
    if (paymentMethod === 'mpesa' && !mpesaPaymentOptions?.stkPushAvailable) {
      setCheckoutError('M-PESA Express is unavailable until Daraja is configured.')
      return
    }
    if (paymentMethod === 'mpesa' && !/^(?:0[17]\d{8}|\+?254[17]\d{8})$/.test(mpesaPhone.replace(/[\s()-]/g, ''))) {
      setCheckoutError('Enter a valid Kenyan M-PESA phone number.')
      return
    }
    const items = checkoutCart.flatMap((line) => {
      const product = products.find((entry) => entry.id === line.productId)
      const variantId = line.variantId ?? product?.variants.find((variant) => variant.size === line.size)?.id
      return variantId ? [{ variantId, quantity: line.quantity }] : []
    })
    if (!deliveryZoneId || !checkoutAddress || items.length !== checkoutCart.length) {
      setCheckoutError(!checkoutAddress ? 'Choose a saved delivery address before placing your order.' : 'Some items in your bag are no longer available. Refresh the shop and try again.')
      return
    }

    setCheckoutBusy(true)
    try {
      const idempotencyKey = checkoutIdempotencyKey || crypto.randomUUID()
      if (!checkoutIdempotencyKey) setCheckoutIdempotencyKey(idempotencyKey)
      const response = await fetch('/api/v1/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify({
          items,
          deliveryZoneId,
          paymentMethod,
          address: {
            recipientName: checkoutAddress.recipientName,
            phone: checkoutAddress.phone,
            address: checkoutAddress.address,
            county: checkoutAddress.county,
            town: checkoutAddress.town,
            ...(checkoutAddress.estate ? { estate: checkoutAddress.estate } : {}),
            ...(checkoutAddress.landmark ? { landmark: checkoutAddress.landmark } : {}),
            instructions: checkoutAddress.instructions ?? '',
            ...(checkoutAddress.latitude !== null && checkoutAddress.longitude !== null ? { latitude: Number(checkoutAddress.latitude), longitude: Number(checkoutAddress.longitude) } : {}),
          },
        }),
      })
      const result = await response.json() as { data?: { orderNumber: string; status: string; total: string }; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'We could not create your order.')
      let noticeMessage = `Order ${result.data.orderNumber} placed. Pay on Delivery selected.`
      if (paymentMethod === 'mpesa') {
        const promptResponse = await fetch(`/api/v1/orders/${encodeURIComponent(result.data.orderNumber)}/mpesa/stk-push`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone: mpesaPhone }),
        })
        const promptResult = await promptResponse.json() as { data?: { message?: string }; error?: { message?: string } }
        noticeMessage = promptResponse.ok
          ? `M-Pesa prompt sent to your account phone. Approve it, then check order ${result.data.orderNumber}.`
          : `Order ${result.data.orderNumber} was created, but the prompt could not start: ${promptResult.error?.message ?? 'Try again from order details.'}`
      }
      if (buyNowItems === null) setCart([])
      setBuyNowItems(null)
      setCartOpen(false)
      setCheckoutOpen(false)
      notify(noticeMessage, paymentMethod === 'mpesa' ? (noticeMessage.includes('could not start') ? 'warning' : 'pending') : 'success')
      navigate(paymentMethod === 'mpesa' ? `/account/orders/${encodeURIComponent(result.data.orderNumber)}` : '/account/orders')
    } catch (error) {
      setCheckoutError(userFacingErrorMessage(error, 'We could not create your order.'))
    } finally {
      setCheckoutBusy(false)
    }
  }

  async function cancelOrder(orderNumber: string) {
    setOrderActionError('')
    setOrderActionBusy(orderNumber)
    try {
      const response = await fetch(`/api/v1/orders/${encodeURIComponent(orderNumber)}/cancel`, { method: 'POST' })
      const result = response.status === 204 ? null : await response.json() as { error?: { message?: string } }
      if (!response.ok) throw new Error(result?.error?.message ?? 'This order could not be cancelled.')
      await ordersQuery.refetch()
      notify(`Order ${orderNumber} cancelled. Reserved stock has been released.`, 'success')
    } catch (error) {
      setOrderActionError(userFacingErrorMessage(error, 'This order could not be cancelled.'))
    } finally {
      setOrderActionBusy('')
    }
  }

  if (pagePath === '/admin/access' || pagePath === '/access/admin') return <Suspense fallback={null}><AdminAccessPage /></Suspense>
  if (pagePath === '/admin/activate') return <Suspense fallback={null}><AdminActivationPage /></Suspense>
  if (isSuperAdminPage) {
    const isSuperAdminAuthRoute = ['/super-admin/signup', '/super-admin/login', '/super-admin/verify', '/super-admin/fingerprint-verification', '/super-admin/fingerprint-enrollment'].includes(pagePath)
    return <Suspense fallback={isSuperAdminAuthRoute ? <DelayedBrandLoader label="Loading Super Administrator sign-in" /> : null}>{isSuperAdminAuthRoute ? <SuperAdminRoute /> : <SuperAdminConsole />}</Suspense>
  }
  if (roleAdminPage) return <Suspense fallback={pagePath.endsWith('/login') ? <DelayedBrandLoader label="Loading administrator sign-in" /> : null}><RolePortalRoute /></Suspense>
  if (isAdminPage) return <Suspense fallback={pagePath.endsWith('/login') ? <DelayedBrandLoader label="Loading administrator sign-in" /> : null}><AdminRoute /></Suspense>
  if (isOperationsPage) return <Suspense fallback={<DelayedBrandLoader label="Loading operations sign-in" />}><OperationsRoute /></Suspense>
  if (isItAdminPage) return <Navigate to="/operations" replace />

  if (isAccountPortalRoute || isCustomerAuthRoute) {
    if (!authChecked) return <DelayedBrandLoader label="Checking your account" />
    if (isAccountPortalRoute && (!accountUser || pagePath === '/account' || !isPortalPath)) {
      return <div className="standalone-page auth-checking"><div className="catalogue-state"><strong>{accountUser ? 'Opening your account…' : 'Taking you to sign in…'}</strong></div></div>
    }
    if (isLoginPage && accountUser) return null
    const authPage = isLoginPage
      ? <CustomerAuthForm
          mode={activeAuthMode}
          busy={authBusy}
          error={authError}
          fieldErrors={authFieldErrors}
          onFieldChange={clearAuthFieldError}
          registered={new URLSearchParams(location.search).get('registered') === '1'}
          sessionExpired={sessionExpired || new URLSearchParams(location.search).get('reason') === 'expired'}
          email={new URLSearchParams(location.search).get('email') ?? ''}
          returnTo={safeCustomerReturnTo(new URLSearchParams(location.search).get('returnTo')) ?? ''}
          onSubmit={(event) => void submitAuth(event)}
        />
      : <CustomerAuthInfoPage kind={pagePath === '/forgot-password' ? 'forgot' : pagePath === '/reset-password' ? 'reset' : 'verify'} />
    if (isCustomerAuthRoute) return <AuthLayout><Suspense fallback={<DelayedBrandLoader label="Loading sign-in" />}>{authPage}</Suspense></AuthLayout>
    if (!accountUser) return null
    const content = pagePath === '/account' || pagePath === '/account/dashboard'
      ? <CustomerPortalOverview
          user={accountUser}
          orders={ordersQuery.data ?? []}
          summary={accountSummaryQuery.data}
          ordersLoading={ordersQuery.isPending}
          ordersError={ordersQuery.isError ? ordersQuery.error.message : undefined}
          summaryError={accountSummaryQuery.isError ? accountSummaryQuery.error.message : undefined}
          featuredKits={<CustomerDashboardKits products={portalDashboardKitsQuery.data ?? []} error={portalDashboardKitsQuery.isError ? portalDashboardKitsQuery.error.message : undefined} onAdd={addToCart} onSave={(productId) => void saveToWishlist(productId)} whatsappNumber={whatsappNumber} />}
          onRetry={() => { void ordersQuery.refetch(); void accountSummaryQuery.refetch() }}
        />
      : isAccountCartRoute
        ? <section className="standalone-page page-width cart-page portal-cart-page">
            <header className="portal-cart-heading"><div><span className="eyebrow">YOUR LINEUP</span><h1>Shopping bag</h1><p>{itemCount} {itemCount === 1 ? 'kit' : 'kits'} in your bag</p></div><Link to="/account/marketplace" className="portal-cart-continue">Continue shopping <ArrowRight size={15} /></Link></header>
            {cart.length === 0 ? <div className="catalogue-state"><strong>Your bag is empty.</strong><span>Browse the marketplace and find your colours.</span><Link className="button button-green" to="/account/marketplace">Browse kits <ArrowRight size={15} /></Link></div> : <>
              <div className="portal-cart-panel"><div className="cart-page-lines">{cart.map((line) => <article className="cart-line" key={`${line.productId}-${line.size}`}>
                {line.imageUrl ? <img src={line.imageUrl} alt={line.name} /> : <div className="cart-image-placeholder">KC</div>}
                <div className="cart-line-info"><strong>{line.name}</strong><span>Size {line.size}</span><span>{money.format(line.price)} each</span><div className="quantity-control"><button type="button" aria-label={`Remove one ${line.name}, size ${line.size}`} disabled={line.quantity <= 1} onClick={() => updateQuantity(line.productId, line.size, line.quantity - 1)}>−</button><span>{line.quantity}</span><button type="button" aria-label={`Add one ${line.name}, size ${line.size}`} disabled={line.quantity >= Math.min(5, line.stock)} onClick={() => updateQuantity(line.productId, line.size, line.quantity + 1)}>+</button></div></div>
                <strong className="portal-cart-line-total">{money.format(line.price * line.quantity)}</strong><button className="remove-line" type="button" onClick={() => updateQuantity(line.productId, line.size, 0)}>Remove</button>
              </article>)}</div>
              <div className="cart-page-total"><span>Subtotal</span><strong>{money.format(subtotal)}</strong><span className="portal-cart-delivery-note">Delivery and payment are selected at checkout.</span><Link to="/account/checkout" className="button button-green">Continue to checkout <ArrowRight size={15} /></Link></div>
              </div>
            </>}
          </section>
      : isAccountCheckoutRoute
        ? <section className="standalone-page page-width checkout-page portal-checkout-page"><Link to="/account/cart" className="standalone-back">← Back to your bag</Link><h1>Complete your order</h1>
            {zonesLoading ? <div className="catalogue-state"><strong>Loading delivery areas…</strong></div> : zonesFailed || deliveryZones.length === 0 ? <div className="catalogue-state error-state"><strong>Checkout is not available yet.</strong><span>{zonesFailed ? (zonesError instanceof Error ? zonesError.message : 'Delivery areas could not be loaded.') : 'Delivery areas have not been configured.'}</span></div> : <form className="standalone-card checkout-form" onSubmit={(event) => void submitCheckout(event)} noValidate>
              <label>Delivery area<select name="deliveryZoneId" required value={checkoutDeliveryZoneId} onChange={(event) => setCheckoutDeliveryZoneId(event.target.value)}><option value="" disabled>Select an area</option>{deliveryZones.map((zone) => <option key={zone.id} value={zone.id}>{zone.name} · {money.format(Number(zone.fee))}</option>)}</select></label>
              <CheckoutPaymentOptions paymentMethod={checkoutPaymentMethod} onPaymentMethodChange={setCheckoutPaymentMethod} mpesaOptions={mpesaPaymentOptions} accountUser={accountUser} payerPhone={mpesaPhone} onPayerPhoneChange={setMpesaPhone} />
              {accountAddressesQuery.isPending ? <div className="catalogue-state"><strong>Loading saved addresses…</strong></div> : accountAddressesQuery.isError ? <div className="catalogue-state error-state"><strong>Saved addresses unavailable</strong><span>{accountAddressesQuery.error.message}</span><button type="button" className="portal-retry-link" onClick={() => void accountAddressesQuery.refetch()}>Retry</button></div> : !accountAddressesQuery.data?.length ? <div className="catalogue-state"><strong>Add a delivery address first.</strong><span>Your delivery details and optional map pin are saved in your account.</span><Link className="button button-outline" to="/account/addresses">Manage delivery addresses</Link></div> : <>
                <label>Saved delivery address<select required value={checkoutAddressId} onChange={(event) => setCheckoutAddressId(event.target.value)}><option value="">Choose an address</option>{accountAddressesQuery.data.map((address) => <option key={address.id} value={address.id}>{address.label} · {address.town}, {address.county}</option>)}</select></label>
                {checkoutAddress && <div className="checkout-address-summary"><strong>{checkoutAddress.recipientName} · {checkoutAddress.phone}</strong><span>{checkoutAddress.address}{checkoutAddress.estate ? `, ${checkoutAddress.estate}` : ''}, {checkoutAddress.town}, {checkoutAddress.county}</span><Link to="/account/addresses">Manage saved addresses</Link></div>}
                {checkoutAddress?.latitude !== null && checkoutAddress?.longitude !== null && checkoutAddress && <GoogleMapView latitude={Number(checkoutAddress.latitude)} longitude={Number(checkoutAddress.longitude)} title={`Saved delivery pin · ${checkoutAddress.label}`} />}
              </>}
              {checkoutError && <p className="auth-message" role="alert">{checkoutError}</p>}
              <div className="checkout-total"><span>Items subtotal</span><strong>{money.format(checkoutSubtotal)}</strong></div><div className="checkout-total checkout-fee"><span>Delivery</span><strong>{money.format(checkoutDeliveryFee)}</strong></div><div className="checkout-total checkout-grand-total"><span>Total due</span><strong>{money.format(checkoutSubtotal + checkoutDeliveryFee)}</strong></div>
              <p className="checkout-disclaimer">Your selected delivery area is attached to the order. A map pin is optional. Stock and delivery fees are rechecked before confirmation.</p>
              <button className="button button-green" type="submit" disabled={checkoutBusy || checkoutCart.length === 0}>{checkoutBusy ? 'Creating order…' : `Place order · ${checkoutPaymentMethod === 'pay_on_delivery' ? 'Pay on Delivery' : 'M-Pesa'}`} <ArrowRight size={16} /></button>
              {checkoutBusy && checkoutPaymentMethod === 'mpesa' && <PaymentWaitState />}
            </form>}
          </section>
      : pagePath === '/account/marketplace' || isPortalMarketplaceTeam
        ? <MarketplacePage portalMode onSave={(productId) => void saveToWishlist(productId)} />
        : isPortalMarketplaceProduct
          ? <ProductPage portalMode onAdd={addToCart} onBuyNow={buyNow} accountUser={accountUser} onSave={(productId) => void saveToWishlist(productId)} />
      : pagePath === '/account/orders'
        ? <CustomerPortalOrdersPage
            orders={ordersQuery.data ?? []}
            loading={ordersQuery.isPending}
            error={ordersQuery.isError ? ordersQuery.error.message : undefined}
            onCancelOrder={(orderNumber) => void cancelOrder(orderNumber)}
            cancelBusy={orderActionBusy}
            cancelError={orderActionError}
            onRetry={() => void ordersQuery.refetch()}
          />
        : pagePath === '/account/chat'
          ? <CustomerChatPage user={accountUser} />
          : <CustomerPortalPage path={pagePath} user={accountUser} onProfileUpdate={(fullName, phone) => setAccountUser((current) => current ? { ...current, fullName, phone } : current)} />
    return <CustomerPortalLayout currentPath={pagePath} user={accountUser} itemCount={itemCount} onSignOut={() => void signOut()} onSessionExpired={() => { setAccountUser(null); setSessionExpired(true) }}><Suspense fallback={null}>{content}</Suspense></CustomerPortalLayout>
  }

  return (
    <div className={`public-storefront matrix-marketplace matrix-marketplace-kitz${isHomePage ? ' is-home' : ''}`}>
      {introVisible && <div className="brand-intro" aria-label="MATRIX introduction">
        <div className="intro-identity">
          <img className="intro-logo" src={cultureLogo} alt="MATRIX" />
          <p className="intro-tagline">Wear Your Colours. Live the Culture.</p>
        </div>
      </div>}

      <div className={isHomePage || isShopPage ? 'store-header-stack is-home' : 'store-header-stack'}>
        {!isHomePage && !isShopPage && <div className="announcement">Machakos, this is your matchday uniform <span>Dispatch begins in Machakos</span></div>}
        <header className="site-header">
        <Link className="wordmark" to="/" aria-label="MATRIX home"><img src={cultureLogo} alt="MATRIX" /></Link>
        <nav className={mobileOpen ? 'main-nav is-open' : 'main-nav'} aria-label="Main navigation">
          <Link to="/" aria-current={isHomePage ? 'page' : undefined} onClick={() => setMobileOpen(false)}>Home</Link>
          <Link to="/shop" aria-current={pagePath === '/shop' ? 'page' : undefined} onClick={() => setMobileOpen(false)}>All Jerseys</Link>
          <Link to="/marketplace" aria-current={isMarketplacePage ? 'page' : undefined} onClick={() => setMobileOpen(false)}>Clubs</Link>
          <Link to="/categories/national-team-kits" aria-current={pagePath === '/categories/national-team-kits' ? 'page' : undefined} onClick={() => setMobileOpen(false)}>National Teams</Link>
          <Link to="/new-arrivals" aria-current={pagePath === '/new-arrivals' ? 'page' : undefined} onClick={() => setMobileOpen(false)}>New Arrivals</Link>
        </nav>
        <div className="header-actions">
          <Link className="matrix-header-account" to={accountUser ? '/account' : '/login'} aria-label={accountUser ? `Account for ${accountUser.fullName}` : 'Sign in or create an account'}><UserRound size={15} />Account</Link>
          <Link className="matrix-header-cart" to="/cart" aria-label={`Open shopping bag, ${itemCount} items`}><ShoppingBag size={15} />Cart <span className="bag-count">{itemCount}</span></Link>
          <button className="icon-button mobile-menu-button" type="button" aria-label={mobileOpen ? 'Close menu' : 'Open menu'} onClick={() => setMobileOpen(!mobileOpen)}>{mobileOpen ? <X /> : <Menu />}</button>
        </div>
        </header>
      </div>

      <main>
        {isAccountPortalRoute && !authChecked && <section className="standalone-page page-width"><div className="catalogue-state"><strong>Checking your account…</strong></div></section>}
        {isHomePage && <div className="store-home">
        <section className="hero matrix-hero-kitz" id="home" aria-label="Football jersey store">
          <div className="hero-copy">
            <div className="eyebrow">MACHAKOS FINDS, BETTER DAYS</div>
            <h1>Football Jersey<br /><em>Store</em></h1>
            <p>Find your club colours, national team shirts and matchday essentials.</p>
            <form className="matrix-hero-search" role="search" onSubmit={(event) => { event.preventDefault(); setHomeListingTab('all'); document.getElementById('home-products')?.scrollIntoView({ behavior: 'smooth' }) }}>
              <Search size={18} aria-hidden="true" />
              <input aria-label="Search jerseys, teams, or leagues" placeholder="Search jerseys, teams, or leagues..." value={query} onChange={(event) => { setQuery(event.target.value); setHomeListingTab('all') }} />
              <button type="submit">Search</button>
            </form>
          </div>
          <div className="hero-image hero-slide-image" aria-label="Football jerseys">
            {activeSlide?.imageUrl ? <img key={activeSlide.id} className="hero-slide-photo" src={activeSlide.imageUrl} alt={activeSlide.title} width={1200} height={900} loading="eager" decoding="async" fetchPriority="high" /> : activeHeroProduct?.imageUrl ? <StoreImage key={activeHeroProduct.id} className="hero-slide-photo hero-kit-photo" src={activeHeroProduct.imageUrl} alt={activeHeroProduct.name} width={1200} height={900} priority /> : <img className="hero-slide-photo hero-stadium-photo" src="/kitz-jersey-hero.png" alt="Football jerseys" width={1200} height={900} loading="eager" decoding="async" fetchPriority="high" />}
            <div className="hero-image-shade" />
            {heroSlideCount > 1 && <div className="hero-slide-controls"><button type="button" aria-label="Previous jersey image" onClick={() => setActiveSlideIndex((index) => (index - 1 + heroSlideCount) % heroSlideCount)}>←</button><span>{activeSlideIndex + 1} / {heroSlideCount}</span><button type="button" aria-label="Next jersey image" onClick={() => setActiveSlideIndex((index) => (index + 1) % heroSlideCount)}>→</button></div>}
          </div>
        </section>

        <section className="category-select-section" aria-label="Browse jersey categories">
          <label htmlFor="home-category-select">Category</label>
          <select id="home-category-select" value={activeCategory} onChange={(event) => { setActiveCategory(event.target.value); setHomeListingTab('all') }}>
            <option value="All kits">All jerseys</option>
            {homeCategoryOptions.map((category) => <option key={category} value={category}>{category}</option>)}
          </select>
        </section>

        <section className="matrix-kitz-listing-layout" id="home-products" aria-label="Football jersey listings">
          <div className="matrix-kitz-listing-main">
            <header className="section-title"><span aria-hidden="true" /><h2>{query.trim() ? 'Search Results' : activeCategory === 'All kits' ? 'All Jerseys' : activeCategory}</h2></header>
            <div className="marketplace-tabs" role="tablist" aria-label="Jersey collection">
              <button type="button" role="tab" aria-selected={homeListingTab === 'all'} onClick={() => setHomeListingTab('all')}>All</button>
              <button type="button" role="tab" aria-selected={homeListingTab === 'featured'} onClick={() => setHomeListingTab('featured')}>Featured</button>
              <button type="button" role="tab" aria-selected={homeListingTab === 'recent'} onClick={() => setHomeListingTab('recent')}>Recently Published</button>
            </div>
            <div className="matrix-kitz-listing-tools">
              <Link className="matrix-kitz-filter-link" to="/shop"><Filter size={14} /> Filters</Link>
              <span>{loading ? 'Loading jerseys…' : `${homeFeaturedProducts.length} ${homeFeaturedProducts.length === 1 ? 'jersey' : 'jerseys'}`}</span>
              <div className="matrix-kitz-view-toggle" role="group" aria-label="Product layout">
                <button type="button" aria-label="Grid view" aria-pressed={!homeListView} onClick={() => setHomeListView(false)}><Grid2X2 size={15} /></button>
                <button type="button" aria-label="List view" aria-pressed={homeListView} onClick={() => setHomeListView(true)}><List size={15} /></button>
              </div>
            </div>
            {catalogueError ? <div className="catalogue-state error-state"><strong>Jerseys are unavailable.</strong><span>Live catalogue information could not be loaded.</span></div>
              : loading ? <div className="matrix-kitz-empty-state" role="status">Loading jerseys…</div>
                : homeFeaturedProducts.length ? <div className={`product-grid${homeListView ? ' is-list-view' : ''}`}>{homeFeaturedProducts.slice(0, 12).map((product, index) => {
                  const inStock = product.variants.some((variant) => variant.stock > 0)
                  return <article className="product-card" key={product.id}>
                    <div className="product-media"><Link className="shop-product-link" to={`/products/${product.slug}`} aria-label={`View ${product.name}`}><StoreImage src={product.imageUrl} alt={product.name} width={640} height={480} loading={index < 4 ? 'eager' : 'lazy'} /></Link>{product.salePrice && <span className="product-tag product-tag-sale">SALE</span>}</div>
                    <div className="product-info"><div><ProductCategoryLine team={product.team?.name} league={product.league?.name} jerseyCategory={product.jerseyCategory?.name} category={product.category?.name} fallback="Football jersey" /><h3><Link to={`/products/${product.slug}`}>{product.name}</Link></h3></div><span className="product-price">{product.salePrice ? <><del>{money.format(Number(product.price))}</del><strong className="sale-price">{money.format(Number(product.salePrice))}</strong></> : money.format(Number(product.price))}</span></div>
                    <div className="product-meta"><div className="product-sizes">{product.variants.slice(0, 6).map((variant) => <span className={!variant.stock ? 'is-sold-out' : ''} key={variant.id}>{variant.size}</span>)}</div><span className={inStock ? 'stock-label' : 'stock-label sold-out'}>{inStock ? 'In stock' : 'Out of stock'}</span></div>
                    <div className="product-card-actions public-product-card-actions"><button className="quick-add" type="button" disabled={!inStock} onClick={() => addToCart(product)}><ShoppingCart size={13} />{inStock ? 'Add to Cart' : 'Out of stock'}</button><Link className="product-card-buy public-product-card-shop" to={`/products/${product.slug}`}>View Jersey</Link></div>
                  </article>
                })}</div> : <div className="matrix-kitz-empty-state"><strong>No jerseys found.</strong><span>Try another team, league or jersey category.</span></div>}
          </div>
          <aside className="how-panel" aria-labelledby="kitz-how-title">
            <h2 id="kitz-how-title">How It Works?</h2>
            <ol><li><b>1</b><span><strong>Explore Jerseys</strong><small>Browse clubs and national teams.</small></span></li><li><b>2</b><span><strong>Select Your Size</strong><small>Check available sizes and stock.</small></span></li><li><b>3</b><span><strong>Checkout Securely</strong><small>Pay by M-Pesa or on delivery.</small></span></li></ol>
            <Link to="/shop">Shop All Jerseys <ArrowRight size={15} /></Link>
          </aside>
        </section>

        <section className="home-clubs page-width" aria-label="Trending teams">
          <div className="home-clubs-card">
          <div className="home-section-heading"><div><div className="eyebrow">Trending Teams</div><h2>Shop Your Favourite Clubs</h2></div><Link className="home-view-all" to="/marketplace">View All Teams <ArrowRight size={15} /></Link></div>
          <div className={`home-club-grid${showAllTrendingTeams ? ' is-expanded' : ''}`} id="trending-club-grid">{homepageTeams.map((team, index) => {
            const badgeId = homepageTrendingClubBadges[team.slug]
            const extraClasses = `${index >= 8 ? ' is-extra-desktop' : ''}${index >= 4 ? ' is-extra-tablet' : ''}${index >= 2 ? ' is-extra-mobile' : ''}`
            const expandButton = (placement: string) => <button key={placement} className={`home-club-expand home-club-expand-${placement}${showAllTrendingTeams ? ' is-expanded' : ''}`} type="button" aria-expanded={showAllTrendingTeams} aria-controls="trending-club-grid" onClick={() => setShowAllTrendingTeams((expanded) => !expanded)}>{showAllTrendingTeams ? 'See less' : 'See more'} <ChevronDown size={15} /></button>
            return <Fragment key={team.id}>
              <Link className={`home-club-card${extraClasses}`} to={`/marketplace?team=${encodeURIComponent(team.slug)}`}>
                <span className="home-club-image"><img src={`https://crests.football-data.org/${badgeId}.png`} alt="" loading="lazy" onError={(event) => { event.currentTarget.hidden = true }} /></span>
                <strong>{team.name}</strong><small>{team.productCount} products</small><span className="home-club-link">View Collection <ArrowRight size={13} /></span>
              </Link>
              {index === 1 && homepageTeams.length > 2 && expandButton('mobile')}
              {index === 3 && homepageTeams.length > 4 && expandButton('tablet')}
              {index === 7 && homepageTeams.length > 8 && expandButton('desktop')}
            </Fragment>
          })}</div>
          </div>
        </section>

        {(homepageQuery.data?.leagues.length ?? 0) > 0 && <section className="home-league-groups page-width" aria-label="Shop by league and team">
          <div className="section-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> Find your side</div><h2>Leagues. <em>Legacies.</em></h2></div><Link className="text-link" to="/marketplace">Open marketplace <ArrowRight size={15} /></Link></div>
          <div className="home-league-grid">{homepageQuery.data?.leagues.map((league) => <article className="home-league-card" key={league.id}>
            <Link className="home-league-title" to={`/marketplace?league=${encodeURIComponent(league.slug)}`}><span className="marketplace-country">{league.countryCode}</span><span><strong>{league.name}</strong><small>{league.country} · {league.season}</small></span><ArrowRight size={16} /></Link>
            <div className="home-league-teams">{league.teams.slice(0, 8).map((team) => <Link key={team.id} to={`/marketplace?league=${encodeURIComponent(league.slug)}&team=${encodeURIComponent(team.slug)}`}>{team.name}<small>{team.productCount}</small></Link>)}{league.teams.length > 8 && <Link to={`/marketplace?league=${encodeURIComponent(league.slug)}`}>+{league.teams.length - 8} more teams</Link>}</div>
          </article>)}</div>
        </section>}

        <section className="home-categories page-width">
          <div className="home-section-heading"><div><div className="eyebrow">Shop by Category</div><h2>Find the Perfect Jersey</h2></div></div>
          <div className="home-category-groups">{homepageJerseyCategories.map((category) => <HomepageProductSection key={category.slug} title={category.name} kicker="KIT COLLECTION" products={products.filter((product) => product.jerseyCategory?.slug === category.slug).slice(0, 6)} onAdd={addToCart} onSave={(productId) => void saveToWishlist(productId)} whatsappNumber={whatsappNumber} categoryImageUrl={category.imageUrl} shopAllHref={`/shop?category=${encodeURIComponent(category.slug)}`} showAll />)}</div>
        </section>

        <HomepageProductSection id="new-arrivals" title="Latest Jerseys. Fresh Style." kicker="New Arrivals" products={(newArrivalsQuery.data ?? []).slice(0, 6)} error={newArrivalsQuery.isError ? newArrivalsQuery.error.message : undefined} onAdd={addToCart} onSave={(productId) => void saveToWishlist(productId)} whatsappNumber={whatsappNumber} shopAllHref="/new-arrivals" shopAllLabel="View all arrivals" showAll />

        <HomepageProductSection id="best-sellers" title="The Matchday Best Sellers" kicker="Most ordered" products={(bestSellersQuery.data ?? []).slice(0, 6)} error={bestSellersQuery.isError ? bestSellersQuery.error.message : undefined} onAdd={addToCart} onSave={(productId) => void saveToWishlist(productId)} whatsappNumber={whatsappNumber} shopAllHref="/shop" shopAllLabel="Shop all kits" showAll />

        {(recentlyViewedQuery.data?.length ?? 0) > 0 && <HomepageProductSection id="recently-viewed" title="Recently Viewed" kicker="Continue exploring" products={recentlyViewedQuery.data?.slice(0, 6) ?? []} onAdd={addToCart} onSave={(productId) => void saveToWishlist(productId)} whatsappNumber={whatsappNumber} shopAllHref="/shop" shopAllLabel="Browse all kits" showAll />}

        <section className="home-service-strip" aria-label="Shopping benefits">
          <div><Truck size={28} /><span><strong>Convenient Delivery</strong><small>Machakos Town &amp; beyond</small></span></div>
          <div><ShieldCheck size={28} /><span><strong>Secure Shopping</strong><small>Your data is protected</small></span></div>
          <div><Smartphone size={28} /><span><strong>M-Pesa Payments</strong><small>Fast. Safe. Convenient.</small></span></div>
          <div><Star size={28} /><span><strong>Football Culture</strong><small>More than just jerseys</small></span></div>
        </section>
        </div>}
        {isShopPage && <Suspense fallback={null}><ShopPage key={pagePath} onSave={(productId) => void saveToWishlist(productId)} onAdd={(product) => addToCart(product)} /></Suspense>}
        {isMarketplacePage && <Suspense fallback={null}><MarketplacePage onSave={(productId) => void saveToWishlist(productId)} onAdd={(product) => addToCart(product)} /></Suspense>}
        {isProductPage && <Suspense fallback={null}><ProductPage onAdd={addToCart} onBuyNow={buyNow} accountUser={accountUser} onSave={(productId) => void saveToWishlist(productId)} /></Suspense>}
        {isCartPage && <section className="standalone-page page-width cart-page"><Link to="/shop" className="standalone-back"><ArrowDown size={14} /> Continue shopping</Link><h1>Your matchday bag</h1>
          {cart.length === 0 ? <div className="catalogue-state"><strong>Your bag is empty.</strong><span>Browse the team catalogue and find your colours.</span><Link className="button button-green" to="/shop">Shop teams <ArrowRight size={15} /></Link></div> : <><div className="cart-page-lines">{cart.map((line) => <article className="cart-line" key={`${line.productId}-${line.size}`}>{line.imageUrl ? <StoreImage src={line.imageUrl} alt="" width={120} height={150} /> : <div className="cart-image-placeholder">KC</div>}<div className="cart-line-info"><strong>{line.name}</strong><span>Size {line.size}</span><span>{money.format(line.price)}</span><div className="quantity-control"><button type="button" aria-label={`Remove one ${line.name}`} onClick={() => updateQuantity(line.productId, line.size, line.quantity - 1)}>−</button><span>{line.quantity}</span><button type="button" aria-label={`Add one ${line.name}`} onClick={() => updateQuantity(line.productId, line.size, line.quantity + 1)}>+</button></div></div><button className="remove-line" type="button" onClick={() => updateQuantity(line.productId, line.size, 0)}>Remove</button></article>)}</div><div className="cart-page-total"><span>Subtotal (delivery calculated at checkout)</span><strong>{money.format(subtotal)}</strong><Link to="/checkout" className="button button-green">Continue to checkout <ArrowRight size={15} /></Link></div></>}
        </section>}
        {isCheckoutPage && <section className="standalone-page page-width checkout-page"><Link to="/cart" className="standalone-back">← Back to your bag</Link><h1>Delivery details</h1>
          {zonesLoading ? <div className="catalogue-state"><strong>Loading delivery areas…</strong></div> : zonesFailed || deliveryZones.length === 0 ? <div className="catalogue-state error-state"><strong>Checkout is not available yet.</strong><span>{zonesFailed ? (zonesError instanceof Error ? zonesError.message : 'Delivery areas could not be loaded.') : 'Delivery areas have not been configured.'}</span></div> : <form className="standalone-card checkout-form" onSubmit={(event) => void submitCheckout(event)} noValidate>
            <label>Delivery area<select name="deliveryZoneId" required value={checkoutDeliveryZoneId} onChange={(event) => setCheckoutDeliveryZoneId(event.target.value)}><option value="" disabled>Select an area</option>{deliveryZones.map((zone) => <option key={zone.id} value={zone.id}>{zone.name} · {money.format(Number(zone.fee))}</option>)}</select></label>
            <CheckoutPaymentOptions paymentMethod={checkoutPaymentMethod} onPaymentMethodChange={setCheckoutPaymentMethod} mpesaOptions={mpesaPaymentOptions} accountUser={accountUser} payerPhone={mpesaPhone} onPayerPhoneChange={setMpesaPhone} />
            {accountAddressesQuery.isPending ? <div className="catalogue-state"><strong>Loading saved addresses…</strong></div> : accountAddressesQuery.isError ? <div className="catalogue-state error-state"><strong>Saved addresses unavailable</strong><span>{accountAddressesQuery.error.message}</span><button type="button" className="portal-retry-link" onClick={() => void accountAddressesQuery.refetch()}>Retry</button></div> : !accountAddressesQuery.data?.length ? <div className="catalogue-state"><strong>Add a delivery address first.</strong><span>Your delivery details and optional map pin are saved in your account.</span><Link className="button button-outline" to="/account/addresses">Manage delivery addresses</Link></div> : <>
              <label>Saved delivery address<select required value={checkoutAddressId} onChange={(event) => setCheckoutAddressId(event.target.value)}><option value="">Choose an address</option>{accountAddressesQuery.data.map((address) => <option key={address.id} value={address.id}>{address.label} · {address.town}, {address.county}</option>)}</select></label>
              {checkoutAddress && <div className="checkout-address-summary"><strong>{checkoutAddress.recipientName} · {checkoutAddress.phone}</strong><span>{checkoutAddress.address}{checkoutAddress.estate ? `, ${checkoutAddress.estate}` : ''}, {checkoutAddress.town}, {checkoutAddress.county}</span><Link to="/account/addresses">Manage saved addresses</Link></div>}
              {checkoutAddress?.latitude !== null && checkoutAddress?.longitude !== null && checkoutAddress && <GoogleMapView latitude={Number(checkoutAddress.latitude)} longitude={Number(checkoutAddress.longitude)} title={`Saved delivery pin · ${checkoutAddress.label}`} />}
            </>}
            {checkoutError && <p className="auth-message" role="alert">{checkoutError}</p>}
            <div className="checkout-total"><span>Items subtotal</span><strong>{money.format(checkoutSubtotal)}</strong></div>
            <div className="checkout-total checkout-fee"><span>Delivery</span><strong>{money.format(checkoutDeliveryFee)}</strong></div>
            <div className="checkout-total checkout-grand-total"><span>Total due</span><strong>{money.format(checkoutSubtotal + checkoutDeliveryFee)}</strong></div>
            <p className="checkout-disclaimer">Your selected delivery area is attached to the order. A map pin is optional. Stock and delivery fees are rechecked before confirmation.</p>
            <button className="button button-green" type="submit" disabled={checkoutBusy || checkoutCart.length === 0}>{checkoutBusy ? 'Creating order…' : `Place order · ${checkoutPaymentMethod === 'pay_on_delivery' ? 'Pay on Delivery' : 'M-Pesa'}`} <ArrowRight size={16} /></button>
            {checkoutBusy && checkoutPaymentMethod === 'mpesa' && <PaymentWaitState />}
          </form>}
        </section>}
        {isNotFoundPage && <section className="standalone-page page-width"><div className="catalogue-state"><strong>That page is not in our lineup.</strong><span>Check the address or head back to the shop.</span><Link className="button button-green" to="/shop">Browse teams <ArrowRight size={15} /></Link></div></section>}
      </main>

      <footer className="site-footer" id="contact"><div className="footer-top">
        <div className="footer-brand"><Link className="wordmark footer-wordmark" to="/" aria-label="MATRIX home"><img src={cultureLogo} alt="MATRIX" /></Link><p><SiteContentValue field="kitzFooterDescription" fallback="Your one-stop shop for authentic football jerseys. From the global giants to local favourites, we bring the colours you live in." /></p></div>
        <nav className="footer-links" aria-label="Shop links"><strong>Shop</strong><Link to="/shop">All Jerseys</Link><Link to="/marketplace">Club Jerseys</Link><Link to="/categories/national-team-kits">National Teams</Link><Link to="/new-arrivals">New Arrivals</Link></nav>
        <nav className="footer-links" aria-label="Customer links"><strong>Customer Support</strong><Link to="/account/orders">My Orders</Link><Link to="/account/profile">My Account</Link><Link to="/cart">Shopping Bag</Link><Link to="/login">Sign In</Link></nav>
        <nav className="footer-links" aria-label="KitCulture links"><strong>About KitCulture</strong><Link to="/marketplace">Our Marketplace</Link><Link to="/shop">Football Culture</Link><span>Machakos, Kenya</span></nav>
      </div><div className="footer-bottom"><span><SiteContentValue field="kitzFooterCopyright" fallback={`© ${currentYear} KitCulture. All rights reserved.`} /></span><div><span>Powered by KitCulture</span></div></div></footer>

      {cartOpen && <div className="drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setCartOpen(false) }}><aside className="cart-drawer" aria-label={checkoutOpen ? 'Checkout' : 'Shopping bag'} aria-modal="true" role="dialog">
        <div className="drawer-heading"><div><span className="eyebrow">{checkoutOpen ? 'DELIVERY DETAILS' : 'YOUR LINEUP'}</span><h2>{checkoutOpen ? 'Where to?' : <>Matchday bag <span>({itemCount})</span></>}</h2></div><button className="icon-button" type="button" aria-label="Close bag" onClick={() => { setCartOpen(false); setCheckoutOpen(false) }}><X /></button></div>
        {checkoutOpen ? <div className="checkout-panel">
          <button className="checkout-back" type="button" onClick={() => { setCheckoutOpen(false); setCheckoutError('') }}>← Back to your bag</button>
          {zonesLoading ? <div className="catalogue-state"><strong>Loading delivery areas…</strong></div> : zonesFailed || deliveryZones.length === 0 ? <div className="catalogue-state"><strong>Checkout is not available yet.</strong><span>{zonesFailed ? (zonesError instanceof Error ? zonesError.message : 'Delivery areas could not be loaded.') : 'Delivery areas have not been configured. Please try again later.'}</span></div> : <form className="checkout-form" onSubmit={(event) => void submitCheckout(event)} noValidate>
            <label>Delivery area<select name="deliveryZoneId" required value={checkoutDeliveryZoneId} onChange={(event) => setCheckoutDeliveryZoneId(event.target.value)}><option value="" disabled>Select an area</option>{deliveryZones.map((zone) => <option key={zone.id} value={zone.id}>{zone.name} · {money.format(Number(zone.fee))}</option>)}</select></label>
            <CheckoutPaymentOptions paymentMethod={checkoutPaymentMethod} onPaymentMethodChange={setCheckoutPaymentMethod} mpesaOptions={mpesaPaymentOptions} accountUser={accountUser} payerPhone={mpesaPhone} onPayerPhoneChange={setMpesaPhone} />
            {accountAddressesQuery.isPending ? <div className="catalogue-state"><strong>Loading saved addresses…</strong></div> : accountAddressesQuery.isError ? <div className="catalogue-state error-state"><strong>Saved addresses unavailable</strong><span>{accountAddressesQuery.error.message}</span><button type="button" className="portal-retry-link" onClick={() => void accountAddressesQuery.refetch()}>Retry</button></div> : !accountAddressesQuery.data?.length ? <div className="catalogue-state"><strong>Add a delivery address first.</strong><span>Your delivery details and optional map pin are saved in your account.</span><Link className="button button-outline" to="/account/addresses">Manage delivery addresses</Link></div> : <>
              <label>Saved delivery address<select required value={checkoutAddressId} onChange={(event) => setCheckoutAddressId(event.target.value)}><option value="">Choose an address</option>{accountAddressesQuery.data.map((address) => <option key={address.id} value={address.id}>{address.label} · {address.town}, {address.county}</option>)}</select></label>
              {checkoutAddress && <div className="checkout-address-summary"><strong>{checkoutAddress.recipientName} · {checkoutAddress.phone}</strong><span>{checkoutAddress.address}{checkoutAddress.estate ? `, ${checkoutAddress.estate}` : ''}, {checkoutAddress.town}, {checkoutAddress.county}</span><Link to="/account/addresses">Manage saved addresses</Link></div>}
              {checkoutAddress?.latitude !== null && checkoutAddress?.longitude !== null && checkoutAddress && <GoogleMapView latitude={Number(checkoutAddress.latitude)} longitude={Number(checkoutAddress.longitude)} title={`Saved delivery pin · ${checkoutAddress.label}`} />}
            </>}
            {checkoutError && <p className="auth-message" role="alert">{checkoutError}</p>}
            <div className="checkout-total"><span>Items subtotal</span><strong>{money.format(checkoutSubtotal)}</strong></div>
            <div className="checkout-total checkout-fee"><span>Delivery</span><strong>{money.format(checkoutDeliveryFee)}</strong></div>
            <div className="checkout-total checkout-grand-total"><span>Total due</span><strong>{money.format(checkoutSubtotal + checkoutDeliveryFee)}</strong></div>
            <p className="checkout-disclaimer">Your selected delivery area is attached to the order. A map pin is optional. Stock and delivery fees are rechecked before confirmation.</p>
            <button className="button button-green" type="submit" disabled={checkoutBusy || checkoutCart.length === 0}>{checkoutBusy ? 'Creating order…' : `Place order · ${checkoutPaymentMethod === 'pay_on_delivery' ? 'Pay on Delivery' : 'M-Pesa'}`} <ArrowRight size={16} /></button>
          </form>}
        </div> : cart.length === 0 ? <div className="empty-cart"><ShoppingBag size={28} /><strong>Nothing in your bag. Yet.</strong><span>Your next favourite shirt is waiting in the shop.</span><button className="button button-green" type="button" onClick={() => setCartOpen(false)}>Explore the shop <ArrowRight size={15} /></button></div> : <><div className="cart-lines">{cart.map((line) => <article className="cart-line" key={`${line.productId}-${line.size}`}>{line.imageUrl ? <StoreImage src={line.imageUrl} alt="" width={120} height={150} /> : <div className="cart-image-placeholder">KC</div>}<div className="cart-line-info"><strong>{line.name}</strong><span>Size {line.size}</span><span>{money.format(line.price)}</span><div className="quantity-control"><button type="button" aria-label={`Remove one ${line.name}`} onClick={() => updateQuantity(line.productId, line.size, line.quantity - 1)}>−</button><span>{line.quantity}</span><button type="button" aria-label={`Add one ${line.name}`} onClick={() => updateQuantity(line.productId, line.size, line.quantity + 1)}>+</button></div></div><button className="remove-line" type="button" onClick={() => updateQuantity(line.productId, line.size, 0)}>Remove</button></article>)}</div><div className="drawer-total"><div><span>Subtotal</span><strong>{money.format(subtotal)}</strong></div><p>Delivery calculated at checkout.</p><button className="button button-green" type="button" onClick={beginCheckout}>Continue to checkout <ArrowRight size={16} /></button><small>Sign in is required. Your bag stays saved in this browser.</small></div></>}
      </aside></div>}
    </div>
  )
}

export default App
