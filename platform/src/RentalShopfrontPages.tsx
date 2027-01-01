import { useEffect, useLayoutEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronDown, CircleAlert, Heart, Image as ImageIcon, Search, ShoppingCart, Store, Tag, Zap } from 'lucide-react'
import { FaFacebookF, FaInstagram, FaTelegram, FaTiktok, FaWhatsapp, FaXTwitter, FaYoutube } from 'react-icons/fa6'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { marketplaceFetch } from './api'
import { SiteImage } from './SiteImages'
import { refreshKitsCartPrices } from './KitsCartPriceRefresh'

const currentYear = new Date().getFullYear()
const kitzOrigin = (import.meta.env.VITE_KITZ_ORIGIN || window.location.origin).replace(/\/+$/, '')

type Shop = {
  id: string
  name: string
  slug: string
  description: string | null
  logoUrl: string | null
  coverUrl: string | null
  categoryName: string | null
  categorySlug: string | null
  deliveryLocations?: string[]
}

type ShopProduct = {
  reference: string
  slug: string
  title: string
  description?: string | null
  condition: string
  priceKes: number
  negotiable: boolean
  featured: boolean
  publishedAt: string | null
  category: string
  categorySlug?: string | null
  subcategory?: string | null
  specifications?: Record<string, string | number | boolean | string[]>
  county: string
  town: string
  imageUrl: string | null
  images?: { imageUrl: string; isPrimary: boolean; sortOrder: number }[]
  shopName?: string
  shopSlug?: string
  sellerWhatsapp?: string | null
  rentalAvailable?: boolean
  rentalDailyRateKes?: number | null
  rentalAvailableFrom?: string | null
  rentalAvailableTo?: string | null
}

function isClothingProduct(product: ShopProduct) {
  const category = `${product.categorySlug ?? ''} ${product.category ?? ''}`.toLowerCase()
  return category.includes('fashion') || category.includes('clothing') || category.includes('apparel')
}

function ShopProductCard({ product, shopSlug }: { product: ShopProduct; shopSlug?: string }) {
  const productPath = `/shops/${encodeURIComponent(shopSlug ?? product.shopSlug ?? '')}/products/${encodeURIComponent(product.slug)}`
  const clothing = isClothingProduct(product)
  const sizes = clothing
    ? (Array.isArray(product.specifications?.sizes) ? product.specifications.sizes.map((size) => String(size)) : ['XS', 'S', 'M', 'L', 'XL', 'XXL'])
    : []
  const price = product.rentalAvailable ? product.rentalDailyRateKes ?? product.priceKes : product.priceKes
  const gallery = [...(product.images ?? [])].sort((left, right) => Number(right.isPrimary) - Number(left.isPrimary) || left.sortOrder - right.sortOrder)
  const imageUrls = gallery.length ? gallery.map((image) => image.imageUrl) : product.imageUrl ? [product.imageUrl] : []
  const [imageIndex, setImageIndex] = useState(0)
  const [imageError, setImageError] = useState(false)
  const [added, setAdded] = useState(false)
  const imageUrl = imageUrls[imageIndex] ?? null
  const whatsappNumber = normalizeWhatsAppNumber(product.sellerWhatsapp ?? '')
  const whatsappHref = whatsappNumber ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(`Hello, I am interested in ${product.title}${product.rentalAvailable ? ' for rental' : ''}.`)}` : null

  function addRentalToCart() {
    const key = 'matrix-rental-cart'
    let cart: string[] = []
    try { cart = JSON.parse(localStorage.getItem(key) ?? '[]') as string[] } catch { cart = [] }
    const next = cart.includes(product.reference) ? cart : [...cart, product.reference]
    localStorage.setItem(key, JSON.stringify(next))
    window.dispatchEvent(new Event('matrix-rental-cart-updated'))
    setAdded(true)
  }

  return <article className="kits-product-card shop-product-card">
    <div className="kits-product-media shop-product-media">
      <Link className="kits-product-image-link" to={productPath} aria-label={`View ${product.title}`}>
        {imageUrl && !imageError ? <img src={imageUrl} alt={product.title} loading="lazy" onError={() => setImageError(true)} /> : <div className="kits-product-image-empty"><Store size={32} /><span>Image unavailable</span></div>}
      </Link>
      {imageUrls.length > 1 && <><button className="kits-gallery-previous" type="button" aria-label="Previous product image" onClick={(event) => { event.preventDefault(); setImageError(false); setImageIndex((index) => (index - 1 + imageUrls.length) % imageUrls.length) }}><ArrowLeft size={16} /></button><button className="kits-gallery-next" type="button" aria-label="Next product image" onClick={(event) => { event.preventDefault(); setImageError(false); setImageIndex((index) => (index + 1) % imageUrls.length) }}><ArrowRight size={16} /></button></>}
      <span className="kits-image-count"><ImageIcon size={14} /> {imageUrls.length ? imageIndex + 1 : 0} / {imageUrls.length}</span>
    </div>
    <div className="kits-product-body shop-product-body">
      <h3><Link to={productPath}>{product.title}</Link></h3>
      <div className="kits-product-club shop-product-location"><Store size={16} /><span>{product.shopName ?? 'MATRIX shop'} · {product.town}, {product.county}</span></div>
      <div className="kits-product-prices shop-product-price"><strong>KSh {new Intl.NumberFormat('en-KE').format(price)}</strong>{product.rentalAvailable && <span>/ day</span>}</div>
      {clothing ? <div className="kits-sizes shop-product-sizes"><strong>Sizes:</strong>{sizes.map((size) => <span key={size}>{size}</span>)}</div> : <div className="kits-sizes shop-product-sizes"><strong>Condition:</strong><span>{product.condition.replaceAll('_', ' ')}</span></div>}
      <div className="kits-product-condition shop-product-condition"><span className="kits-stock is-available shop-product-in-stock"><Check size={14} /> In Stock</span><i /><span className="kits-condition-label"><Tag size={13} /> {product.subcategory || product.category}</span></div>
      <div className="kits-product-actions shop-product-actions">
        {product.rentalAvailable ? <>
          <button className="kits-add-cart shop-product-primary shop-product-add" type="button" onClick={addRentalToCart}><ShoppingCart size={16} />{added ? 'Added' : 'Add to Cart'}</button>
          <Link className="kits-buy-now shop-product-secondary is-buy" to={productPath} state={{ openRentalPayment: true }}><Zap size={16} fill="currentColor" />Buy Now</Link>
        </> : <>
          <button className="kits-add-cart shop-product-primary shop-product-add" type="button" onClick={addRentalToCart}><ShoppingCart size={16} />{added ? 'Added' : 'Add to Cart'}</button>
          <Link className="kits-buy-now shop-product-secondary is-buy" to={productPath} state={{ openRentalPayment: true }}><Zap size={16} fill="currentColor" />Buy Now</Link>
        </>}
      </div>
      {whatsappHref ? <a className="kits-whatsapp shop-product-whatsapp" href={whatsappHref} target="_blank" rel="noreferrer"><FaWhatsapp size={18} /> Chat on WhatsApp</a> : <button className="kits-whatsapp shop-product-whatsapp" type="button" disabled><FaWhatsapp size={18} /> Chat on WhatsApp</button>}
    </div>
  </article>
}

async function load<T>(path: string): Promise<T> {
  const response = await marketplaceFetch(path)
  const payload = await response.json().catch(() => ({})) as { data?: T; error?: { message?: string } }
  if (!response.ok || payload.data === undefined) throw new Error(payload.error?.message ?? 'Shop information is unavailable.')
  return payload.data
}

function RentalShopHeader() {
  const [cartCount, setCartCount] = useState(0)

  useEffect(() => {
    const update = () => {
      try {
        const cart = JSON.parse(localStorage.getItem('matrix-rental-cart') ?? '[]') as unknown
        setCartCount(Array.isArray(cart) ? cart.length : 0)
      } catch { setCartCount(0) }
    }
    update()
    window.addEventListener('matrix-rental-cart-updated', update)
    return () => window.removeEventListener('matrix-rental-cart-updated', update)
  }, [])

  return <header className="marketplace-header rental-shop-header">
    <Link to="/rental-shop" className="market-brand" aria-label="MATRIX Rental Shop home"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /></Link>
    <nav aria-label="Rental shop navigation"><Link className="market-home" to="/rental-shop">All Products</Link><Link to="/rental-shop/rental-products">Rental Products</Link><Link to="/shops">Browse Shops</Link></nav>
    <div className="market-actions"><Link className="kits-cart-link" to="/rental-shop" aria-label={`Rental cart, ${cartCount} items`}><ShoppingCart size={20} /><b>{cartCount}</b></Link><Link className="rent-shop-link" to="/rental-shop/signin">Rent a Shop</Link><Link className="rental-login-link" to="/rental-shop/signin">Login Shop</Link></div>
  </header>
}

function RentalShopFooter() {
  const [social, setSocial] = useState<{ facebookUrl: string | null; instagramUrl: string | null; tiktokUrl: string | null; xUrl: string | null; youtubeUrl: string | null; telegramUrl: string | null; whatsappUrl: string | null }>({ facebookUrl: null, instagramUrl: null, tiktokUrl: null, xUrl: null, youtubeUrl: null, telegramUrl: null, whatsappUrl: null })

  useEffect(() => {
    const controller = new AbortController()
    marketplaceFetch('/api/v1/marketplace/settings/footer-social-links', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return
        const payload = await response.json() as { data?: typeof social }
        if (payload.data) setSocial(payload.data)
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [])

  return <footer className="market-footer rental-shop-footer">
    <Link to="/rental-shop" className="market-footer-brand" aria-label="MATRIX Rental Shop home"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /></Link>
    <span className="market-footer-links"><Link to="/shops/privacy">Privacy</Link><Link to="/shops/terms">Terms</Link></span>
    <div className="market-footer-social kits-footer-social" role="group" aria-label="MATRIX social accounts">
      {social.facebookUrl ? <a className="kits-social-facebook" href={social.facebookUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on Facebook"><FaFacebookF /></a> : <span className="kits-social-disabled" aria-label="Facebook link not configured" title="Facebook link not configured"><FaFacebookF /></span>}
      {social.instagramUrl ? <a className="kits-social-instagram" href={social.instagramUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on Instagram"><FaInstagram /></a> : <span className="kits-social-disabled" aria-label="Instagram link not configured" title="Instagram link not configured"><FaInstagram /></span>}
      {social.tiktokUrl ? <a className="kits-social-tiktok" href={social.tiktokUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on TikTok"><FaTiktok /></a> : <span className="kits-social-disabled" aria-label="TikTok link not configured" title="TikTok link not configured"><FaTiktok /></span>}
      {social.xUrl ? <a className="kits-social-x" href={social.xUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on X"><FaXTwitter /></a> : <span className="kits-social-disabled" aria-label="X link not configured" title="X link not configured"><FaXTwitter /></span>}
      {social.youtubeUrl ? <a className="kits-social-youtube" href={social.youtubeUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on YouTube"><FaYoutube /></a> : <span className="kits-social-disabled" aria-label="YouTube link not configured" title="YouTube link not configured"><FaYoutube /></span>}
      {social.telegramUrl ? <a className="kits-social-telegram" href={social.telegramUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on Telegram"><FaTelegram /></a> : <span className="kits-social-disabled" aria-label="Telegram link not configured" title="Telegram link not configured"><FaTelegram /></span>}
      {social.whatsappUrl ? <a className="kits-social-whatsapp" href={social.whatsappUrl} target="_blank" rel="noreferrer" aria-label="Message MATRIX on WhatsApp"><FaWhatsapp /></a> : <span className="kits-social-disabled" aria-label="WhatsApp link not configured" title="WhatsApp link not configured"><FaWhatsapp /></span>}
    </div>
    <small>© {currentYear} MATRIX Shops</small>
  </footer>
}

function ShopCategoryMenu({ categories, selected, onSelect, allLabel = 'All shops' }: { categories: string[]; selected: string; onSelect: (value: string) => void; allLabel?: string }) {
  return <details className="shop-category-menu">
    <summary><span>Category: {selected || allLabel}</span><ChevronDown size={16} /></summary>
    <div className="shop-category-options" role="group" aria-label="Shop categories">
      {['', ...categories].map((category) => <button type="button" key={category || 'all'} aria-pressed={selected === category} onClick={(event) => {
        onSelect(category)
        event.currentTarget.closest('details')?.removeAttribute('open')
      }}>{category || allLabel}</button>)}
    </div>
  </details>
}

export function RentalShopHomePage({ rentalOnly = false }: { rentalOnly?: boolean }) {
  const [products, setProducts] = useState<ShopProduct[]>([])
  const [categories, setCategories] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const [searchDraft, setSearchDraft] = useState('')
  const [category, setCategory] = useState('')
  const [page, setPage] = useState(1)
  const [pagination, setPagination] = useState<{ page: number; limit: number; total: number; hasMore: boolean } | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ page: String(page), limit: '24' })
    if (search.trim()) params.set('q', search.trim())
    if (category) params.set('category', category)
    params.set('rentalOnly', rentalOnly ? 'true' : 'false')
    setLoading(true)
    setError('')
    marketplaceFetch(`/api/v1/marketplace/rental-shop/products?${params}`, { signal: controller.signal }).then(async (response) => {
      const payload = await response.json().catch(() => ({})) as { data?: ShopProduct[]; categories?: string[]; pagination?: typeof pagination; error?: { message?: string } }
      if (!response.ok || !payload.data) throw new Error(payload.error?.message ?? 'Rental shop products are unavailable.')
      setProducts(payload.data)
      setPagination(payload.pagination ?? null)
      setCategories(payload.categories ?? [...new Set(payload.data.map((product) => product.category))].sort())
    }).catch((issue) => { if (!controller.signal.aborted) setError(issue instanceof Error ? issue.message : 'Rental shop products are unavailable.') })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [category, page, rentalOnly, search])

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPage(1)
    setSearch(searchDraft)
  }

  return <main className="marketplace-shell matrix-marketplace matrix-marketplace-shops rental-shopfront rental-home-page">
    <RentalShopHeader />
    <section className="market-hero shop-directory-hero"><div className="market-hero-copy"><span className="hero-eyebrow"><Store size={14} /> MATRIX RENTAL SHOPS</span><h1>{rentalOnly ? <>Rental <em>Products</em></> : <>All Shop <em>Products</em></>}</h1><p>{rentalOnly ? 'Browse products that shop sellers have made available to rent.' : 'Browse every product from every active rental shop in one place.'}</p><form className="market-search" onSubmit={submitSearch}><Search size={18} /><input aria-label={rentalOnly ? 'Search rental products' : 'Search all shop products'} value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Search products or shops..." /><button type="submit">Search</button></form></div></section>
    <section className="category-select-section shop-directory-filters" aria-label="Filter rental shop products"><label>Products</label><ShopCategoryMenu categories={categories} selected={category} allLabel="All products" onSelect={(value) => { setCategory(value); setPage(1) }} /><span>{pagination?.total ?? 0} products</span></section>
    <section className="rental-shop-list"><div className="section-title"><span /><h2>{category || (rentalOnly ? 'Rental Products' : 'All Rental Shop Products')}</h2></div>
      {error ? <div className="catalogue-message" role="alert"><CircleAlert /><strong>Rental products are unavailable</strong><span>{error}</span></div>
        : loading ? <div className="listing-grid" role="status" aria-label="Loading rental products">{Array.from({ length: 6 }, (_, index) => <div className="listing-skeleton" key={index} />)}</div>
          : !products.length ? <div className="catalogue-message"><Store /><strong>{rentalOnly ? 'No rental products found' : 'No shop products found'}</strong><span>Try another search or category.</span></div>
            : <div className="kits-card-grid shop-product-grid">{products.map((product) => <ShopProductCard key={product.reference} product={product} shopSlug={product.shopSlug} />)}</div>}
      {pagination && pagination.total > pagination.limit && <nav className="catalogue-pagination" aria-label="Rental product pages"><button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button><span>Page {page} · {pagination.total} products</span><button type="button" disabled={!pagination.hasMore} onClick={() => setPage((current) => current + 1)}>Next</button></nav>}
    </section>
    <RentalShopFooter />
  </main>
}

export function RentalShopsDirectoryPage() {
  const [shops, setShops] = useState<Shop[]>([])
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    load<Shop[]>('/api/v1/marketplace/shops').then((result) => { if (active) setShops(result) })
      .catch((issue) => { if (active) setError(issue instanceof Error ? issue.message : 'Shops could not be loaded.') })
    return () => { active = false }
  }, [])

  const categories = [...new Set(shops.map((shop) => shop.categoryName).filter((value): value is string => Boolean(value)))].sort()
  const visible = shops.filter((shop) => (!category || shop.categoryName === category)
    && (!search.trim() || `${shop.name} ${shop.description ?? ''} ${shop.categoryName ?? ''}`.toLowerCase().includes(search.trim().toLowerCase())))

  return <main className="marketplace-shell matrix-marketplace matrix-marketplace-shops rental-shopfront">
    <RentalShopHeader />
    <section className="market-hero shop-directory-hero"><div className="market-hero-copy"><span className="hero-eyebrow"><Store size={14} /> INDEPENDENT MATRIX STORES</span><h1>Discover <em>MATRIX Shops</em></h1><p>Browse independent shops and products from local businesses.</p><form className="market-search" onSubmit={(event: FormEvent<HTMLFormElement>) => event.preventDefault()}><Search size={18} /><input aria-label="Search shops" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search shops or categories..." /></form></div></section>
    <section className="category-select-section shop-directory-filters" aria-label="Filter independent shops"><label>Browse</label><ShopCategoryMenu categories={categories} selected={category} onSelect={setCategory} /><span>{visible.length} {visible.length === 1 ? 'shop' : 'shops'}</span></section>
    <section className="rental-shop-list" id="shops"><div className="section-title"><span /><h2>{category || 'Independent Shops'}</h2></div>
      {error ? <div className="catalogue-message" role="alert"><CircleAlert /><strong>Shops are unavailable</strong><span>{error}</span></div>
        : !visible.length ? <div className="catalogue-message"><Store /><strong>No shops found</strong><span>Try another search or category.</span></div>
          : <div className="rental-shop-grid">{visible.map((shop) => <Link className="rental-shop-card" to={`/shops/${encodeURIComponent(shop.slug)}`} key={shop.id}>
            <img className="rental-shop-card-cover" src={shop.coverUrl || shop.logoUrl || '/images/mainimage.png'} alt="" loading="lazy" />
            <span className="rental-shop-card-content"><strong>{shop.name}</strong><small>{shop.categoryName || 'Local shop'}</small><span>{shop.description || 'Explore products from this independent shop.'}</span><b>View shop <ArrowRight size={14} /></b></span>
          </Link>)}</div>}
    </section>
    <RentalShopFooter />
  </main>
}

function usePublicShop() {
  const { slug = '' } = useParams()
  const [shop, setShop] = useState<Shop | null>(null)
  const [products, setProducts] = useState<ShopProduct[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    Promise.all([
      load<Shop>(`/api/v1/marketplace/shops/${encodeURIComponent(slug)}`),
      load<ShopProduct[]>(`/api/v1/marketplace/shops/${encodeURIComponent(slug)}/products`),
    ]).then(([shopResult, productResult]) => {
      if (!active) return
      setShop(shopResult)
      setProducts(productResult)
    }).catch((issue) => { if (active) setError(issue instanceof Error ? issue.message : 'This shop is unavailable.') })
    return () => { active = false }
  }, [slug])
  return { shop, products, error }
}

export function RentalPublicShopPage() {
  const { shop, products, error } = usePublicShop()
  const [search, setSearch] = useState('')
  const visible = products.filter((product) => `${product.title} ${product.category}`.toLowerCase().includes(search.trim().toLowerCase()))
  return <main className="marketplace-shell matrix-marketplace matrix-marketplace-shops rental-shopfront">
    <RentalShopHeader />
    <section className="market-hero shop-public-hero" style={{ backgroundImage: shop?.coverUrl ? `linear-gradient(90deg,#071f3df2,#071f3d55), url(${JSON.stringify(shop.coverUrl)})` : undefined }}><div className="market-hero-copy"><span className="hero-eyebrow">MATRIX RENTAL SHOP</span><h1>{shop?.name ?? 'Shop storefront'}</h1><p>{shop?.description || 'Browse products from this independent shop.'}</p><form className="market-search" onSubmit={(event: FormEvent<HTMLFormElement>) => event.preventDefault()}><Search size={18} /><input aria-label="Search this shop" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search products in this shop..." /></form></div></section>
    <section className="rental-shop-list"><Link className="rental-shop-back" to="/shops"><ArrowLeft size={15} /> All shops</Link><div className="section-title"><span /><h2>{shop?.name ? `${shop.name} Products` : 'Shop Products'}</h2></div>
      {error ? <div className="catalogue-message" role="alert"><CircleAlert /><strong>Shop unavailable</strong><span>{error}</span></div>
        : !visible.length ? <div className="catalogue-message"><strong>No products found</strong><span>This shop has no matching published products.</span></div>
          : <div className="kits-card-grid shop-product-grid">{visible.map((product) => <ShopProductCard key={product.reference} product={product} shopSlug={shop?.slug} />)}</div>}
    </section>
    <RentalShopFooter />
  </main>
}

export function RentalShopProductPage() {
  const { shop, products, error } = usePublicShop()
  const { productSlug = '' } = useParams()
  const product = products.find((item) => item.slug === productSlug)
  const today = new Date().toISOString().slice(0, 10)
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)
  const [rentalStart, setRentalStart] = useState(today)
  const [rentalEnd, setRentalEnd] = useState(tomorrow)
  const [rentalQuantity, setRentalQuantity] = useState(1)
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [customerEmail, setCustomerEmail] = useState('')
  const [rentalArea, setRentalArea] = useState('')

  const [rentalBusy, setRentalBusy] = useState(false)
  const [rentalError, setRentalError] = useState('')
  const [rentalPaymentStatus, setRentalPaymentStatus] = useState<'idle' | 'pending' | 'succeeded' | 'failed' | 'ambiguous'>('idle')
  const [rentalCheckoutOpen, setRentalCheckoutOpen] = useState(false)
  const [rentalResult, setRentalResult] = useState<{ reference: string; status: string; estimatedTotalKes: number } | null>(null)
  const location = useLocation()
  const ownerWhatsappNumber = normalizeWhatsAppNumber(product?.sellerWhatsapp ?? '')
  const ownerWhatsappHref = ownerWhatsappNumber ? `https://wa.me/${ownerWhatsappNumber}?text=${encodeURIComponent(`Hello, I am interested in ${product?.title ?? 'this shop product'}.`)}` : null

  useEffect(() => {
    if ((location.state as { openRentalPayment?: boolean } | null)?.openRentalPayment) {
      setRentalCheckoutOpen(true)
    }
  }, [location.state])

  useEffect(() => {
    if (!rentalCheckoutOpen) return
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setRentalCheckoutOpen(false) }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [rentalCheckoutOpen])

  async function submitRentalRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!product) return
    setRentalBusy(true)
    setRentalError('')
    setRentalResult(null)
    try {
      const response = await marketplaceFetch('/api/v1/marketplace/rental-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productSlug: product.slug,
          customerName,
          customerPhone,
          customerEmail: customerEmail || undefined,
          town: product.town,
          county: product.county,
          area: rentalArea,
          startAt: new Date(`${rentalStart}T00:00:00.000Z`).toISOString(),
          endAt: new Date(`${rentalEnd}T00:00:00.000Z`).toISOString(),
          quantity: rentalQuantity,
          purchaseMode: !product.rentalAvailable,
        }),
      })
      const payload = await response.json().catch(() => ({})) as { data?: { reference: string; status: string; estimatedTotalKes: number }; error?: { message?: string } }
      if (!response.ok || !payload.data) throw new Error(payload.error?.message ?? 'The rental request could not be submitted.')
      setRentalResult(payload.data)
      const paymentResponse = await marketplaceFetch(`/api/v1/marketplace/rental-requests/${encodeURIComponent(payload.data.reference)}/payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: customerPhone }),
      })
      const paymentPayload = await paymentResponse.json().catch(() => ({})) as { data?: { status?: string }; error?: { message?: string } }
      if (!paymentResponse.ok || !paymentPayload.data) throw new Error(paymentPayload.error?.message ?? 'M-Pesa payment could not be initiated.')
      setRentalPaymentStatus(paymentPayload.data.status === 'pending' ? 'pending' : paymentPayload.data.status === 'succeeded' ? 'succeeded' : 'ambiguous')
    } catch (issue) {
      setRentalError(issue instanceof Error ? issue.message : 'The rental request could not be submitted.')
    } finally {
      setRentalBusy(false)
    }
  }

  useEffect(() => {
    if (!rentalResult?.reference || !['pending', 'ambiguous'].includes(rentalPaymentStatus)) return
    const controller = new AbortController()
    const timer = window.setInterval(async () => {
      try {
        const response = await marketplaceFetch(`/api/v1/marketplace/rental-requests/${encodeURIComponent(rentalResult.reference)}/status`, { signal: controller.signal })
        const payload = await response.json().catch(() => ({})) as { data?: { payment?: { status?: string } | null } }
        const status = payload.data?.payment?.status
        if (status === 'succeeded') setRentalPaymentStatus('succeeded')
        else if (status === 'failed' || status === 'cancelled' || status === 'expired') setRentalPaymentStatus('failed')
        else if (status === 'ambiguous') setRentalPaymentStatus('ambiguous')
      } catch {
        // Keep the payment prompt visible while temporary status checks recover.
      }
    }, 3000)
    return () => { controller.abort(); window.clearInterval(timer) }
  }, [rentalResult?.reference, rentalPaymentStatus])

  return <main className="marketplace-shell matrix-marketplace matrix-marketplace-shops rental-shopfront">
    <RentalShopHeader />
    <section className="rental-product-detail">
      <Link className="rental-shop-back" to={`/shops/${encodeURIComponent(shop?.slug ?? '')}`}><ArrowLeft size={15} /> {shop?.name ?? 'Back to shop'}</Link>
      {error ? <div className="catalogue-message" role="alert"><CircleAlert /><strong>Product unavailable</strong><span>{error}</span></div>
        : !product ? <div className="catalogue-message"><strong>Loading product</strong></div>
          : <article className="rental-product-detail-content"><div className="rental-product-detail-image">{product.imageUrl && <img src={product.imageUrl} alt={product.title} />}</div><div><span className="hero-eyebrow">{shop?.name ?? 'MATRIX RENTAL SHOP'}</span><h1>{product.title}</h1><p className="rental-product-price">{product.rentalAvailable ? `KSh ${new Intl.NumberFormat('en-KE').format(product.rentalDailyRateKes ?? product.priceKes)} / day` : `KSh ${new Intl.NumberFormat('en-KE').format(product.priceKes)}`}</p><p>{product.description || (product.rentalAvailable ? 'Request this product from the shop for your preferred rental period.' : 'This product is listed by the shop.')}</p><dl><div><dt>Category</dt><dd>{product.category}</dd></div><div><dt>Condition</dt><dd>{product.condition.replaceAll('_', ' ')}</dd></div><div><dt>Location</dt><dd>{[product.town, product.county].filter(Boolean).join(', ') || 'Kenya'}</dd></div><div><dt>Pricing</dt><dd>{product.negotiable ? 'Negotiable price' : product.rentalAvailable ? 'Fixed rental rate' : 'Fixed price'}</dd></div></dl>
            <div className="kits-detail-actions shop-detail-actions"><button type="button" onClick={() => setRentalCheckoutOpen(true)}><Zap size={18} fill="currentColor" />Buy Now</button>{ownerWhatsappHref ? <a href={ownerWhatsappHref} target="_blank" rel="noreferrer"><FaWhatsapp size={20} />Chat on WhatsApp</a> : <button type="button" disabled><FaWhatsapp size={20} />Chat on WhatsApp</button>}</div>
            {rentalCheckoutOpen && <div className="rental-checkout-overlay" role="dialog" aria-modal="true" aria-label="Shop M-Pesa checkout" onMouseDown={(event) => { if (event.target === event.currentTarget) setRentalCheckoutOpen(false) }}><div className="rental-checkout-modal"><button className="rental-checkout-close" type="button" aria-label="Close rental checkout" onClick={() => setRentalCheckoutOpen(false)}>×</button><div className="rental-checkout-heading"><span>SECURE RENTAL CHECKOUT</span><h2>{product.title}</h2><p>{`KSh ${new Intl.NumberFormat('en-KE').format(product.rentalDailyRateKes ?? product.priceKes)} / day`}</p></div><form className="rental-product-request-form" onSubmit={submitRentalRequest}>
              <h2>Request this product</h2>
              <div className="rental-request-fields">{product.rentalAvailable && <><label>Start date<input type="date" required min={today} value={rentalStart} onChange={(event) => setRentalStart(event.target.value)} /></label><label>End date<input type="date" required min={rentalStart} value={rentalEnd} onChange={(event) => setRentalEnd(event.target.value)} /></label></>}<label>Quantity<input type="number" required min="1" max="5" value={rentalQuantity} onChange={(event) => setRentalQuantity(Math.max(1, Math.min(5, Number(event.target.value))))} /></label></div>
              <label>Full name<input required minLength={2} maxLength={160} value={customerName} onChange={(event) => setCustomerName(event.target.value)} /></label><label>Phone number<input required type="tel" minLength={7} maxLength={16} value={customerPhone} onChange={(event) => setCustomerPhone(event.target.value)} placeholder="0712 345 678" /></label><label>Email address<input required type="email" maxLength={254} value={customerEmail} onChange={(event) => setCustomerEmail(event.target.value)} /></label><label>Delivery or collection location{(shop?.deliveryLocations?.length ?? 0) > 0 ? <select required value={rentalArea} onChange={(event) => setRentalArea(event.target.value)}><option value="">Select a shop location</option>{shop?.deliveryLocations?.map((location) => <option key={location} value={location}>{location}</option>)}</select> : <input required maxLength={160} value={rentalArea} onChange={(event) => setRentalArea(event.target.value)} placeholder="The shop has not listed a location" />}</label>
              {rentalError && <p className="rental-request-error" role="alert">{rentalError}</p>}<button className="seller-primary-button" type="submit" disabled={rentalBusy}>{rentalBusy ? 'Submitting payment…' : 'Pay with M-Pesa'} <ArrowRight size={16} /></button>
              {rentalResult && <div className="rental-request-success" role="status"><Check size={18} /><div><strong>{rentalPaymentStatus === 'succeeded' ? 'Payment succeeded' : rentalPaymentStatus === 'pending' ? 'Approve the M-Pesa prompt' : rentalPaymentStatus === 'failed' ? 'M-Pesa payment failed' : 'Rental request submitted'}</strong><span>Reference {rentalResult.reference} · Estimate KSh {new Intl.NumberFormat('en-KE').format(rentalResult.estimatedTotalKes)}{rentalPaymentStatus === 'pending' ? ' · Enter your M-Pesa PIN on your phone' : ''}</span></div></div>}
            </form></div></div>}
            <Link className="seller-primary-button rental-more-products" to={`/shops/${encodeURIComponent(shop?.slug ?? '')}`}>View more from this shop <ArrowRight size={16} /></Link></div></article>}
    </section>
    <RentalShopFooter />
  </main>
}

export function RentalShopLegalPage({ kind }: { kind: 'privacy' | 'terms' }) {
  const isPrivacy = kind === 'privacy'
  return <main className="marketplace-shell matrix-marketplace matrix-marketplace-shops rental-shopfront rental-shop-legal">
    <RentalShopHeader />
    <article className="rental-shop-legal-content"><span className="hero-eyebrow">MATRIX RENTAL SHOPS</span><h1>{isPrivacy ? 'Rental Shop Privacy' : 'Rental Shop Terms'}</h1>{isPrivacy
      ? <><p>Rental shop applications and accounts are handled separately from second-hand marketplace seller accounts.</p><h2>Application and account information</h2><p>We use the details you provide to review your rental application, assign an available shop, administer your tenancy, and contact you about your account.</p><h2>Access and retention</h2><p>Only authorized rental administrators and personnel involved in operating the rental service can access application and tenancy information. Information is retained for operational and legal requirements.</p><h2>Contact</h2><p>Contact MATRIX through the details supplied during your application to request access or correction of your information.</p></>
      : <><p>These terms apply to rental shop applications, assigned rental shops, and rental seller accounts.</p><h2>Applications and assignments</h2><p>Submitting an application does not guarantee approval or a specific shop. Rental administrators review applications and assign available shops. Account access is issued after approval and assignment.</p><h2>Rental seller accounts</h2><p>Keep your account credentials secure and provide accurate business and shop information. Rental seller access is separate from second-hand marketplace seller access.</p><h2>Shop operations</h2><p>Use your assigned shop in accordance with its rental agreement and applicable policies. Shop availability, fees, and tenancy conditions are set out in the agreement provided to you.</p></>}
      <Link className="rental-shop-back" to="/shops"><ArrowLeft size={15} /> Return to MATRIX Shops</Link></article>
    <RentalShopFooter />
  </main>
}

type KitzProduct = {
  id: number
  name: string
  slug: string
  description: string
  price: string
  salePrice: string | null
  season: string | null
  productType: string | null
  imageUrl: string | null
  images?: { imageUrl: string; isPrimary: boolean; sortOrder: number }[]
  featured: boolean
  category?: { name: string; slug: string } | null
  team: { name: string } | null
  league: { name: string; slug: string } | null
  jerseyCategory: { name: string } | null
  variants: { id: number; size: string; stock: number; price: string | null }[]
  reviews?: { id: number; rating: number; body: string; createdAt: string; reviewerName: string }[]
  ratingAverage?: number
  reviewCount?: number
}

type KitzLeagueDirectory = {
  leagues: { id: number; name: string; slug: string; sortOrder: number }[]
  jerseyCategories: { id: number; name: string; slug: string; sortOrder: number }[]
}

type KitzProductPage = { data?: KitzProduct[]; pagination?: { page: number; limit: number; total?: number; hasMore: boolean }; error?: { message?: string } }

type KitzDeliveryZone = { id: number; name: string; fee: string }

type KitzCartItem = {
  productId: number
  variantId: number
  productName: string
  size: string
  quantity: number
  unitPrice: number
  imageUrl?: string | null
}

const kitsCartStorageKey = 'matrix-kits-cart'

function readKitsCart(): KitzCartItem[] {
  try {
    const value = JSON.parse(localStorage.getItem(kitsCartStorageKey) ?? '[]') as unknown
    return Array.isArray(value) ? value.filter((item): item is KitzCartItem => Boolean(item && typeof item === 'object' && 'variantId' in item && 'quantity' in item)) : []
  } catch {
    return []
  }
}

function persistKitsCart(cart: KitzCartItem[]) {
  localStorage.setItem(kitsCartStorageKey, JSON.stringify(cart))
  window.dispatchEvent(new Event('matrix-kits-cart-updated'))
}

function mergeKitsCart(current: KitzCartItem[], item: KitzCartItem, stockLimit = 5) {
  const existing = current.find((entry) => entry.variantId === item.variantId)
  const productQuantity = current.filter((entry) => entry.productId === item.productId).reduce((sum, entry) => sum + entry.quantity, 0)
  const availableQuantity = Math.max(0, Math.min(5 - productQuantity, stockLimit - (existing?.quantity ?? 0)))
  const quantity = Math.min(item.quantity, availableQuantity)
  if (!quantity) return current
  if (!existing) return [...current, { ...item, quantity }]
  return current.map((entry) => entry.variantId === item.variantId ? { ...entry, quantity: entry.quantity + quantity } : entry)
}

async function loadKitzData<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(`${kitzOrigin}${path}`, { signal, credentials: 'omit' })
  const payload = await response.json().catch(() => ({})) as { data?: T; error?: { message?: string } }
  if (!response.ok || payload.data === undefined) throw new Error(payload.error?.message ?? 'Football kits are unavailable.')
  return payload.data
}

function normalizeWhatsAppNumber(value: string) {
  const digits = value.replace(/\D/g, '')
  if (digits.startsWith('254') && digits.length === 12) return digits
  if (digits.startsWith('0') && digits.length === 10) return `254${digits.slice(1)}`
  if (digits.length === 9 && /^[17]/.test(digits)) return `254${digits}`
  return ''
}

function footballCrestUrl(teamName?: string) {
  const crests: Record<string, number> = {
    arsenal: 57, liverpool: 64, 'manchester city': 65, 'manchester united': 66, chelsea: 61,
    'tottenham hotspur': 73, 'real madrid': 86, barcelona: 81, 'atletico madrid': 78,
    'bayern munich': 5, 'borussia dortmund': 4, 'bayer leverkusen': 3,
    'paris saint-germain': 524, inter: 108, juventus: 109, milan: 98, napoli: 113, roma: 100,
  }
  const id = teamName ? crests[teamName.toLowerCase()] : undefined
  return id ? `https://crests.football-data.org/${id}.png` : null
}

function KitsProductCard({ product, onAdd, onBuyNow, whatsappNumber }: { product: KitzProduct; onAdd: (item: KitzCartItem, stockLimit: number) => void; onBuyNow: (product: KitzProduct) => void; whatsappNumber: string }) {
  const gallery = [...(product.images ?? [])].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder)
  const imageUrls = gallery.length ? gallery.map((image) => image.imageUrl) : product.imageUrl ? [product.imageUrl] : []
  const [imageIndex, setImageIndex] = useState(0)
  const [imageError, setImageError] = useState(false)
  const imageUrl = imageUrls[imageIndex] ?? null
  const basePrice = Number(product.price)
  const currentPrice = Number(product.salePrice ?? product.price)
  const discount = product.salePrice && basePrice > 0 ? Math.max(0, Math.round((1 - currentPrice / basePrice) * 100)) : 0
  const availableVariants = product.variants.filter((variant) => variant.stock > 0)
  const teamName = product.team?.name ?? product.league?.name ?? 'Football kit'
  const leagueName = product.league?.name ?? 'League not listed'
  const whatsappHref = whatsappNumber
    ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(`Hello MATRIX, I am interested in ${product.name} (${product.season ?? 'current season'}).`)}`
    : null
  function addToCart() {
    const variant = availableVariants[0]
    if (!variant) return
    onAdd({
      productId: product.id,
      variantId: variant.id,
      productName: product.name,
      size: variant.size,
      quantity: 1,
      unitPrice: Number(variant.price ?? product.salePrice ?? product.price),
      imageUrl: product.imageUrl,
    }, variant.stock)
  }

  return <article className="kits-product-card">
    <div className="kits-product-media">
      {imageUrl && !imageError ? <Link className="kits-product-image-link" to={`/kits/products/${encodeURIComponent(product.slug)}`}><img src={imageUrl} alt={product.name} loading="lazy" onError={() => setImageError(true)} /></Link> : <div className="kits-product-image-empty"><Store size={32} /><span>Image unavailable</span></div>}
      <span className="kits-condition-badge">{leagueName}</span>
      <Link className="kits-wishlist-button" to="/kits/login" aria-label={`Sign in to save ${product.name} to your wishlist`} title="Sign in to save to wishlist"><Heart size={22} /></Link>
      {imageUrls.length > 1 && <><button className="kits-gallery-previous" type="button" aria-label="Previous kit image" onClick={() => { setImageError(false); setImageIndex((index) => (index - 1 + imageUrls.length) % imageUrls.length) }}><ArrowLeft size={17} /></button><button className="kits-gallery-next" type="button" aria-label="Next kit image" onClick={() => { setImageError(false); setImageIndex((index) => (index + 1) % imageUrls.length) }}><ArrowRight size={17} /></button></>}
      <span className="kits-image-count"><ImageIcon size={16} /> {imageUrls.length ? imageIndex + 1 : 0} / {imageUrls.length}</span>
    </div>
    <div className="kits-product-body">
      <h3><Link to={`/kits/products/${encodeURIComponent(product.slug)}`}>{product.name}</Link></h3>
      <div className="kits-product-club">{footballCrestUrl(product.team?.name) && <img src={footballCrestUrl(product.team?.name)!} alt="" loading="lazy" />}<span>{teamName}</span></div>
      <div className="kits-product-prices"><strong>KSh {new Intl.NumberFormat('en-KE').format(currentPrice)}</strong>{discount > 0 && <><del>KSh {new Intl.NumberFormat('en-KE').format(basePrice)}</del><span className="kits-discount">-{discount}%</span></>}</div>
      <div className="kits-sizes"><strong>Sizes:</strong>{['S', 'M', 'L', 'XL', 'XXL'].map((size) => <span className={availableVariants.some((variant) => variant.size.toUpperCase() === size) ? '' : 'is-unavailable'} key={size}>{size}</span>)}</div>
      <div className="kits-product-condition"><span className={availableVariants.length ? 'kits-stock is-available' : 'kits-stock'}>{availableVariants.length > 0 && <Check size={15} />} {availableVariants.length > 0 ? 'In Stock' : 'Out of Stock'}</span><i /><span className="kits-condition-label"><Tag size={15} /> League: {leagueName}</span></div>
      <div className="kits-product-actions"><button className="kits-add-cart" type="button" disabled={!availableVariants.length} onClick={addToCart}><ShoppingCart size={18} />Add to Cart</button><button className="kits-buy-now" type="button" disabled={!availableVariants.length} onClick={() => onBuyNow(product)}><Zap size={17} fill="currentColor" />Buy Now</button></div>
      {whatsappHref ? <a className="kits-whatsapp" href={whatsappHref} target="_blank" rel="noreferrer"><FaWhatsapp size={23} /> Chat on WhatsApp</a> : <button className="kits-whatsapp" type="button" disabled title="WhatsApp number is not configured"><FaWhatsapp size={23} /> Chat on WhatsApp</button>}
    </div>
  </article>
}

function KitsCheckoutOverlay({ product, cartLines = [], onClose }: {
  product: KitzProduct
  cartLines?: KitzCartItem[]
  onClose: () => void
}) {
  const availableVariants = product.variants.filter((variant) => variant.stock > 0)
  const matchingCartLine = cartLines.find((item) => availableVariants.some((variant) => variant.id === item.variantId))
  const [selectedVariantId, setSelectedVariantId] = useState(matchingCartLine?.variantId ?? availableVariants[0]?.id ?? 0)
  const [quantity, setQuantity] = useState(matchingCartLine?.quantity ?? 1)
  const [step, setStep] = useState<'selection' | 'delivery' | 'payment'>('selection')
  const [zones, setZones] = useState<KitzDeliveryZone[]>([])
  const [locationMode, setLocationMode] = useState<'zone' | 'pin'>('zone')
  const [selectedZoneId, setSelectedZoneId] = useState(0)
  const [latitude, setLatitude] = useState<number | null>(null)
  const [longitude, setLongitude] = useState<number | null>(null)
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [landmark, setLandmark] = useState('')
  const [paymentPhone, setPaymentPhone] = useState('')
  const [orderNumber, setOrderNumber] = useState('')
  const [paymentStatus, setPaymentStatus] = useState<'idle' | 'pending' | 'succeeded' | 'failed' | 'requires_review'>('idle')
  const [paymentWaitRemaining, setPaymentWaitRemaining] = useState(90)
  const [paymentNotice, setPaymentNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [idempotencyKey] = useState(() => crypto.randomUUID())
  const selectedVariant = availableVariants.find((variant) => variant.id === selectedVariantId)
  const selectedZone = zones.find((zone) => zone.id === selectedZoneId)
  const quantityLimit = Math.min(5, selectedVariant?.stock ?? 1)
  const unitPrice = Number(selectedVariant?.price ?? product.salePrice ?? product.price)
  const subtotal = cartLines.length
    ? cartLines.reduce((sum, item) => {
        const variant = availableVariants.find((entry) => entry.id === item.variantId)
        return sum + Number(variant?.price ?? product.salePrice ?? product.price) * item.quantity
      }, 0)
    : unitPrice * quantity
  const deliveryFee = locationMode === 'zone' ? Number(selectedZone?.fee ?? 0) : 0
  const total = subtotal + deliveryFee

  useEffect(() => {
    const controller = new AbortController()
    loadKitzData<KitzDeliveryZone[]>('/api/v1/delivery/zones', controller.signal).then(setZones).catch((issue) => {
      if (!controller.signal.aborted) setError(issue instanceof Error ? issue.message : 'Delivery locations are unavailable.')
    })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (paymentStatus !== 'pending') return
    setPaymentWaitRemaining(90)
    const deadline = Date.now() + 90_000
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      setPaymentWaitRemaining(remaining)
      if (remaining === 0) {
        window.clearInterval(timer)
        setPaymentStatus('failed')
        setPaymentNotice('M-Pesa PIN entry expired after 90 seconds. Send a new prompt to try again.')
      }
    }, 250)
    return () => window.clearInterval(timer)
  }, [paymentStatus])

  useEffect(() => {
    if (step !== 'payment' || !orderNumber || paymentStatus !== 'pending') return
    let cancelled = false
    const poll = async () => {
      try {
        const response = await fetch(`${kitzOrigin}/api/v1/orders/guest/${encodeURIComponent(orderNumber)}/status`, { credentials: 'omit' })
        const payload = await response.json().catch(() => ({})) as { data?: { payment?: { status?: string } }; error?: { message?: string } }
        if (!response.ok || !payload.data) throw new Error(payload.error?.message ?? 'Payment status is unavailable.')
        const status = payload.data.payment?.status
        if (!cancelled && status === 'succeeded') setPaymentStatus('succeeded')
        else if (!cancelled && status === 'requires_review') setPaymentStatus('requires_review')
        else if (!cancelled && ['failed', 'cancelled', 'expired'].includes(status ?? '')) setPaymentStatus('failed')
      } catch {
        // Keep polling; a temporary status failure should not end the payment screen.
      }
    }
    void poll()
    const interval = window.setInterval(() => void poll(), 3_000)
    return () => { cancelled = true; window.clearInterval(interval) }
  }, [orderNumber, paymentStatus, step])

  function continueToDelivery() {
    if (!selectedVariant) {
      setError('Choose an available size before continuing.')
      return
    }
    setError('')
    setStep('delivery')
  }

  function pinLocation() {
    setError('')
    if (!navigator.geolocation) {
      setError('Location pinning is not supported by this browser.')
      return
    }
    navigator.geolocation.getCurrentPosition((position) => {
      setLatitude(position.coords.latitude)
      setLongitude(position.coords.longitude)
      setLocationMode('pin')
    }, () => setError('We could not access your location. Check browser permission and try again.'))
  }

  function continueToPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedVariant || quantity < 1) {
      setError('Choose a kit size and quantity before continuing.')
      return
    }
    if (locationMode === 'zone' && !selectedZone) {
      setError('Choose a delivery location from the Sales Admin list.')
      return
    }
    if (locationMode === 'pin' && (latitude === null || longitude === null)) {
      setError('Pin your location before continuing.')
      return
    }
    setPaymentPhone(phone)
    setError('')
    setStep('payment')
  }

  async function submitPayment() {
    if (!selectedVariant || quantity < 1 || !paymentPhone.trim()) {
      setError('Choose a kit size and enter the phone number that should receive the M-Pesa prompt.')
      return
    }
    setBusy(true)
    setError('')
    let failureCode = ''
    let failureMessage = ''
    try {
      let currentOrderNumber = orderNumber
      if (!currentOrderNumber) {
        const location = {
          recipientName: fullName,
          phone,
          ...(landmark ? { landmark } : {}),
          ...(locationMode === 'pin' && latitude !== null && longitude !== null ? { latitude, longitude } : {}),
        }
        const body = {
          items: cartLines.length
            ? cartLines.map((item) => ({ variantId: item.variantId, quantity: item.quantity }))
            : [{ variantId: selectedVariant.id, quantity }],
          ...(locationMode === 'zone' ? { deliveryZoneId: selectedZoneId } : {}),
          email,
          payerPhone: paymentPhone,
          address: location,
        }
        const response = await fetch(`${kitzOrigin}/api/v1/orders/guest`, {
          method: 'POST', credentials: 'omit',
          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
          body: JSON.stringify(body),
        })
        const payload = await response.json().catch(() => ({})) as { data?: { orderNumber?: string }; error?: { code?: string; message?: string } }
        if (!response.ok || !payload.data?.orderNumber) {
          failureCode = payload.error?.code ?? ''
          failureMessage = payload.error?.message ?? 'The order could not be created.'
          throw new Error(failureMessage)
        }
        currentOrderNumber = payload.data.orderNumber
        setOrderNumber(currentOrderNumber)
      }
      const response = await fetch(`${kitzOrigin}/api/v1/orders/guest/${encodeURIComponent(currentOrderNumber)}/mpesa/stk-push`, {
        method: 'POST', credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: paymentPhone }),
      })
      const payload = await response.json().catch(() => ({})) as { data?: { message?: string }; error?: { code?: string; message?: string } }
      if (response.ok && response.status === 202 && payload.data) {
        setPaymentStatus('pending')
        setPaymentWaitRemaining(90)
        setPaymentNotice(payload.data.message ?? 'The existing M-Pesa prompt is still active. Enter your PIN.')
      } else if (!response.ok && payload.error?.code !== 'MPESA_REQUEST_ALREADY_EXISTS') {
        failureCode = payload.error?.code ?? ''
        failureMessage = payload.error?.message ?? 'The M-Pesa prompt could not be sent.'
        throw new Error(failureMessage)
      } else if (!response.ok && payload.error?.code === 'MPESA_REQUEST_ALREADY_EXISTS') {
        setPaymentStatus('pending')
        setPaymentWaitRemaining(90)
        setPaymentNotice(payload.error.message ?? 'The existing M-Pesa prompt is still active. Enter your PIN.')
      }
    } catch (issue) {
      const message = issue instanceof Error ? issue.message : 'The payment prompt could not be sent.'
      if (failureCode === 'INSUFFICIENT_STOCK' || /(?:insufficient stock|no longer has enough stock|no longer available)/i.test(message)) {
        setPaymentStatus('failed')
        setPaymentNotice(message)
        setError('')
      } else {
        setError(message)
      }
    } finally {
      setBusy(false)
    }
  }

  return <div className="kits-checkout-backdrop" role="presentation">
    <section className="kits-checkout-panel" role="dialog" aria-modal="true" aria-label="Football kit checkout">
      <header><div><span>MATRIX FOOTBALL KITS</span><h2>{step === 'selection' ? 'Choose kit options' : step === 'delivery' ? 'Delivery details' : 'M-Pesa payment'}</h2></div><button type="button" aria-label="Close checkout" onClick={onClose}>×</button></header>
      {error && <div className="kits-checkout-error" role="alert"><CircleAlert size={16} />{error}</div>}
      {step === 'selection' && <div className="kits-checkout-selection">
        {cartLines.length ? <div className="kits-cart-summary"><h3>Review cart</h3>{cartLines.map((item) => { const variant = availableVariants.find((entry) => entry.id === item.variantId); const linePrice = Number(variant?.price ?? product.salePrice ?? product.price); return <div className="kits-cart-item" key={item.variantId}><span><strong>{product.name}</strong><small>Size {item.size} × {item.quantity}</small></span><strong>KSh {new Intl.NumberFormat('en-KE').format(linePrice * item.quantity)}</strong></div> })}<div className="kits-cart-total"><span>Cart total</span><strong>KSh {new Intl.NumberFormat('en-KE').format(cartLines.reduce((sum, item) => { const variant = availableVariants.find((entry) => entry.id === item.variantId); return sum + Number(variant?.price ?? product.salePrice ?? product.price) * item.quantity }, 0))}</strong></div></div> : <><div className="kits-selection-product"><strong>{product.name}</strong><span>{product.team?.name ?? product.league?.name ?? 'Football kit'}</span></div><label>Size<select value={selectedVariantId} onChange={(event) => setSelectedVariantId(Number(event.target.value))}>{availableVariants.map((variant) => <option key={variant.id} value={variant.id}>{variant.size} · {variant.stock} in stock</option>)}</select></label><div className="kits-quantity-row"><span>Quantity</span><div><button type="button" aria-label="Decrease quantity" onClick={() => setQuantity((current) => Math.max(1, current - 1))}>−</button><strong>{quantity}</strong><button type="button" aria-label="Increase quantity" disabled={quantity >= quantityLimit} onClick={() => setQuantity((current) => Math.min(quantityLimit, current + 1))}>+</button></div></div><div className="kits-selection-price"><span>Total</span><strong>KSh {new Intl.NumberFormat('en-KE').format(unitPrice * quantity)}</strong></div></>}
        <div className="kits-checkout-actions"><button type="button" onClick={onClose}>Cancel</button><button className="kits-checkout-primary" type="button" onClick={continueToDelivery}>{cartLines.length ? 'Continue to delivery' : 'Pay'}</button></div>
      </div>}
      {step === 'delivery' && <form className="kits-checkout-form" onSubmit={continueToPayment}>
        <div className="kits-location-toggle"><button type="button" className={locationMode === 'zone' ? 'active' : ''} onClick={() => setLocationMode('zone')}>Choose listed location</button><button type="button" className={locationMode === 'pin' ? 'active' : ''} onClick={() => setLocationMode('pin')}>Pin my location</button></div>
        {locationMode === 'zone' ? <label>Delivery location<select required value={selectedZoneId} onChange={(event) => setSelectedZoneId(Number(event.target.value))}><option value="0">Select a Sales Admin location</option>{zones.map((zone) => <option key={zone.id} value={zone.id}>{zone.name}</option>)}</select></label> : <div className="kits-pin-location"><button type="button" onClick={pinLocation}>Pin location</button><span>{latitude !== null && longitude !== null ? `Pinned: ${latitude.toFixed(5)}, ${longitude.toFixed(5)}` : 'No location pinned yet.'}</span></div>}
        <label>Full name<input required minLength={2} value={fullName} onChange={(event) => setFullName(event.target.value)} /></label>
        <label>Email address<input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        <label>Mobile number<input required type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} /></label>
        <label>Landmark<input value={landmark} onChange={(event) => setLandmark(event.target.value)} /></label>
        <div className="kits-cart-total"><span>Total</span><strong>KSh {new Intl.NumberFormat('en-KE').format(total)}</strong></div>
        <div className="kits-checkout-actions"><button type="button" onClick={() => setStep('selection')}>Back to cart</button><button className="kits-checkout-primary" type="submit">Continue to M-Pesa</button></div>
      </form>}
      {step === 'payment' && <div className="kits-payment-step">
        {paymentStatus === 'succeeded' ? <div className="kits-payment-success"><Check size={42} /><h3>Payment confirmed</h3><p>Your order and payment are now visible to the Sales Admin.</p></div>
          : paymentStatus === 'requires_review' ? <div className="kits-payment-review"><CircleAlert size={42} /><h3>Payment needs review</h3><p>The provider outcome is uncertain. The Sales Admin can see this payment record.</p></div>
            : paymentStatus === 'failed' ? <div className="kits-payment-review"><CircleAlert size={42} /><h3>Payment was not completed</h3><p>Check the number and try the prompt again.</p></div>
              : <><div className="kits-payment-summary"><span>Order total</span><strong>KSh {new Intl.NumberFormat('en-KE').format(total)}</strong></div><label>M-Pesa phone number<input required type="tel" value={paymentPhone} onChange={(event) => setPaymentPhone(event.target.value)} placeholder="0712 345 678" /></label>{paymentStatus === 'pending' && <div className="kits-payment-countdown" role="status" aria-live="polite"><span>Enter PIN on your phone</span><strong aria-label={`${paymentWaitRemaining} seconds remaining`}>{Math.floor(paymentWaitRemaining / 60)}:{String(paymentWaitRemaining % 60).padStart(2, '0')}</strong></div>}<button className="kits-checkout-primary" type="button" disabled={busy || paymentStatus === 'pending'} onClick={() => void submitPayment()}>{busy ? 'Sending prompt…' : paymentStatus === 'pending' ? 'Prompt sent' : 'Send M-Pesa prompt'}</button>{paymentNotice && <p className="kits-payment-notice" role="status">{paymentNotice}</p>}</>}
        {paymentStatus === 'failed' && <button className="kits-checkout-primary" type="button" disabled={busy} onClick={() => { setPaymentStatus('idle'); setError('') }}>Try payment again</button>}
        {paymentStatus === 'succeeded' && <button className="kits-checkout-primary" type="button" onClick={onClose}>Finish</button>}
      </div>}
    </section>
  </div>
}

function KitsHeader() {
  const [cartCount, setCartCount] = useState(() => readKitsCart().reduce((sum, item) => sum + item.quantity, 0))
  useEffect(() => {
    const update = () => setCartCount(readKitsCart().reduce((sum, item) => sum + item.quantity, 0))
    window.addEventListener('matrix-kits-cart-updated', update)
    window.addEventListener('storage', update)
    return () => {
      window.removeEventListener('matrix-kits-cart-updated', update)
      window.removeEventListener('storage', update)
    }
  }, [])
  return <header className="marketplace-header rental-shop-header kits-header">
    <Link to="/kits" className="market-brand" aria-label="MATRIX Football Kits home"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /></Link>
    <nav aria-label="Football kits navigation"><Link className="market-home" to="/kits">Football Kits</Link><Link to="/marketplace">Second-Hand</Link><Link to="/rental-shop">Shops</Link></nav>
    <div className="market-actions"><Link className="kits-cart-link" to="/kits/cart" aria-label={`Shopping cart, ${cartCount} items`}><ShoppingCart size={20} /><b>{cartCount}</b></Link></div>
  </header>
}

function KitsFooter() {
  const [social, setSocial] = useState<{ facebookUrl: string; instagramUrl: string; whatsappUrl: string; xUrl: string }>({ facebookUrl: '', instagramUrl: '', whatsappUrl: '', xUrl: '' })
  useEffect(() => {
    const controller = new AbortController()
    loadKitzData<{ facebookUrl: string; instagramUrl: string; whatsappNumber: string; xUrl: string }>('/api/v1/store/contact', controller.signal)
      .then((content) => {
        const whatsapp = normalizeWhatsAppNumber(content.whatsappNumber ?? '')
        setSocial({
          facebookUrl: content.facebookUrl ?? '',
          instagramUrl: content.instagramUrl ?? '',
          whatsappUrl: whatsapp ? `https://wa.me/${whatsapp}` : '',
          xUrl: content.xUrl ?? '',
        })
      })
      .catch(() => { if (!controller.signal.aborted) setSocial({ facebookUrl: '', instagramUrl: '', whatsappUrl: '', xUrl: '' }) })
    return () => controller.abort()
  }, [])
  return <footer className="market-footer rental-shop-footer kits-footer">
    <Link to="/" className="market-footer-brand" aria-label="MATRIX home"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /></Link>
    <span className="market-footer-links"><Link to="/rental-shop">Shops</Link><Link to="/marketplace">Second-Hand Marketplace</Link></span>
    <div className="kits-footer-social" role="group" aria-label="MATRIX social networks">{social.facebookUrl && <a className="kits-social-facebook" href={social.facebookUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on Facebook"><FaFacebookF /></a>}{social.instagramUrl && <a className="kits-social-instagram" href={social.instagramUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on Instagram"><FaInstagram /></a>}{social.xUrl && <a className="kits-social-x" href={social.xUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on X"><FaXTwitter /></a>}{social.whatsappUrl && <a className="kits-social-whatsapp" href={social.whatsappUrl} target="_blank" rel="noreferrer" aria-label="Message MATRIX on WhatsApp"><FaWhatsapp /></a>}</div>
    <small>© {currentYear} MATRIX Football Kits</small>
  </footer>
}

export function KitsPage() {
  const [products, setProducts] = useState<KitzProduct[]>([])
  const [leagues, setLeagues] = useState<KitzLeagueDirectory['leagues']>([])
  const [jerseyCategories, setJerseyCategories] = useState<KitzLeagueDirectory['jerseyCategories']>([])
  const [search, setSearch] = useState('')
  const [searchDraft, setSearchDraft] = useState('')
  const [league, setLeague] = useState('')
  const [jerseyCategory, setJerseyCategory] = useState('')
  const [sort, setSort] = useState('newest')
  const [page, setPage] = useState(1)
  const [pagination, setPagination] = useState<KitzProductPage['pagination'] | null>(null)
  const [checkoutProduct, setCheckoutProduct] = useState<KitzProduct | null>(null)
  const [cart, setCart] = useState<KitzCartItem[]>(readKitsCart)
  const [retry, setRetry] = useState(0)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [whatsappNumber, setWhatsappNumber] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    loadKitzData<KitzLeagueDirectory>('/api/v1/marketplace', controller.signal).then((directory) => {
      setLeagues(directory.leagues)
      setJerseyCategories(directory.jerseyCategories)
    }).catch((issue) => {
      if (!controller.signal.aborted) setError(issue instanceof Error ? issue.message : 'Football kit filters are unavailable.')
    })
    return () => controller.abort()
  }, [retry])

  useEffect(() => {
    const controller = new AbortController()
    loadKitzData<{ whatsappNumber: string }>('/api/v1/store/contact', controller.signal)
      .then((contact) => setWhatsappNumber(normalizeWhatsAppNumber(contact.whatsappNumber)))
      .catch(() => setWhatsappNumber(''))
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({ page: String(page), limit: '24', sort })
    if (search.trim()) params.set('q', search.trim())
    if (league) params.set('league', league)
    if (jerseyCategory) params.set('jerseyCategory', jerseyCategory)
    setLoading(true)
    setError('')
    fetch(`${kitzOrigin}/api/v1/products?${params}`, { signal: controller.signal, credentials: 'omit' }).then(async (response) => {
      const payload = await response.json().catch(() => ({})) as KitzProductPage
      if (!response.ok || !payload.data) throw new Error(payload.error?.message ?? 'Football kits are unavailable.')
      setProducts(payload.data)
      setPagination(payload.pagination ?? null)
    }).catch((issue) => {
      if (!controller.signal.aborted) setError(issue instanceof Error ? issue.message : 'Football kits are unavailable.')
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [jerseyCategory, league, page, retry, search, sort])

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPage(1)
    setSearch(searchDraft)
  }

  useEffect(() => persistKitsCart(cart), [cart])

  function addToCart(item: KitzCartItem, stockLimit: number) {
    setCart((current) => mergeKitsCart(current, item, stockLimit))
  }

  return <main className="marketplace-shell matrix-marketplace matrix-marketplace-shops rental-shopfront rental-home-page kits-page">
    <KitsHeader />
    <section className="market-hero shop-directory-hero"><div className="market-hero-copy"><span className="hero-eyebrow"><Store size={14} /> MATRIX FOOTBALL KITS</span><h1>Football <em>Kits</em></h1><p>Browse club colours, national team shirts and matchday favourites.</p><form className="market-search" role="search" onSubmit={submitSearch}><Search size={18} /><input aria-label="Search football kits" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Search clubs, leagues or kits..." /><button type="submit">Search</button></form></div></section>
    <section className="category-select-section shop-directory-filters" aria-label="Filter football kits"><label>Browse</label><select aria-label="League" value={league} onChange={(event) => { setLeague(event.target.value); setPage(1) }}><option value="">All leagues</option>{leagues.map((item) => <option key={item.id} value={item.slug}>{item.name}</option>)}</select><select aria-label="Jersey style" value={jerseyCategory} onChange={(event) => { setJerseyCategory(event.target.value); setPage(1) }}><option value="">All styles</option>{jerseyCategories.map((item) => <option key={item.id} value={item.slug}>{item.name}</option>)}</select><label className="kits-sort-control"><span>Sort</span><select aria-label="Sort kits" value={sort} onChange={(event) => { setSort(event.target.value); setPage(1) }}><option value="newest">Recently added</option><option value="featured">Featured</option><option value="price-low">Price: low to high</option><option value="price-high">Price: high to low</option></select></label><span>{pagination?.total ?? products.length} {pagination?.total === 1 || (!pagination?.total && products.length === 1) ? 'kit' : 'kits'}</span></section>
    <section className="rental-shop-list"><div className="section-title"><span /><h2>{leagues.find((item) => item.slug === league)?.name ?? 'All Football Kits'}</h2></div>
      {error ? <div className="catalogue-message" role="alert"><CircleAlert /><strong>Football kits are unavailable</strong><span>{error}</span><button type="button" className="kits-retry" onClick={() => setRetry((current) => current + 1)}>Retry</button></div>
        : loading ? <div className="listing-grid" role="status" aria-label="Loading football kits">{Array.from({ length: 6 }, (_, index) => <div className="listing-skeleton" key={index} />)}</div>
          : <div className="kits-card-grid">{products.map((product) => <KitsProductCard key={product.id} product={product} onAdd={addToCart} onBuyNow={setCheckoutProduct} whatsappNumber={whatsappNumber} />)}</div>}
      {pagination && (page > 1 || pagination.hasMore) && <nav className="catalogue-pagination" aria-label="Football kit pages"><button type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button><span>Page {page}</span><button type="button" disabled={!pagination.hasMore} onClick={() => setPage((current) => current + 1)}>Next</button></nav>}
    </section>
    {checkoutProduct && <KitsCheckoutOverlay product={checkoutProduct} onClose={() => setCheckoutProduct(null)} />}
    <KitsFooter />
  </main>
}

export function KitsCartPage() {
  const [cart, setCart] = useState<KitzCartItem[]>(readKitsCart)
  const [checkoutProduct, setCheckoutProduct] = useState<KitzProduct | null>(null)
  const [checkoutError, setCheckoutError] = useState('')

  useEffect(() => {
    let active = true
    void refreshKitsCartPrices(cart, async () => {
      const response = await fetch(`${kitzOrigin}/api/v1/products?limit=60&page=1&sort=name`, { credentials: 'omit' })
      const payload = await response.json().catch(() => ({})) as { data?: Array<{ price: string; salePrice?: string | null; variants: Array<{ id: number; price?: string | null; stock: number }> }> }
      if (!response.ok || !payload.data) throw new Error('Live prices unavailable')
      return payload.data.flatMap((product) => product.variants.map((variant) => ({
        id: variant.id,
        price: variant.price,
        productPrice: product.price,
        productSalePrice: product.salePrice,
        stock: variant.stock,
      })))
    }).then((refreshed) => { if (active) setCart(refreshed) })
    return () => { active = false }
  }, [])

  useEffect(() => persistKitsCart(cart), [cart])

  const itemCount = cart.reduce((sum, item) => sum + item.quantity, 0)
  const subtotal = cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)

  async function buyCart() {
    setCheckoutError('')
    if (!cart.length) return
    try {
      const response = await fetch(`${kitzOrigin}/api/v1/products?limit=60&page=1&sort=name`, { credentials: 'omit' })
      const payload = await response.json().catch(() => ({})) as KitzProductPage
      if (!response.ok || !payload.data) throw new Error('The cart could not be opened for checkout.')
      const cartVariantIds = new Set(cart.map((item) => item.variantId))
      const product = payload.data.find((item) => item.variants.some((variant) => cartVariantIds.has(variant.id)))
      if (!product) throw new Error('One or more selected kit variants are no longer available.')
      setCheckoutProduct({
        ...product,
        variants: product.variants.map((variant) => {
          const line = cart.find((item) => item.variantId === variant.id)
          return line ? { ...variant, stock: Math.max(variant.stock, line.quantity) } : variant
        }),
      })
    } catch (issue) {
      setCheckoutError(issue instanceof Error ? issue.message : 'Checkout could not be opened.')
    }
  }

  function updateQuantity(item: KitzCartItem, quantity: number) {
    setCart((current) => quantity > 0
      ? current.map((entry) => entry.variantId === item.variantId ? { ...entry, quantity: Math.min(5, quantity) } : entry)
      : current.filter((entry) => entry.variantId !== item.variantId))
  }

  return <main className="marketplace-shell matrix-marketplace matrix-marketplace-shops rental-shopfront rental-home-page">
    <KitsHeader />
    <section className="kits-cart-page">
      <div className="kits-cart-heading"><div><span className="hero-eyebrow">MATRIX FOOTBALL KITS</span><h1>Shopping cart</h1></div><span>{itemCount} {itemCount === 1 ? 'kit' : 'kits'}</span></div>
      {cart.length === 0 ? <div className="kits-cart-empty"><ShoppingCart size={34} /><strong>Your cart is empty</strong><span>Add a kit size before checkout.</span><Link className="kits-checkout-primary" to="/kits">Continue shopping</Link></div> : <div className="kits-cart-layout">
        <div className="kits-cart-list">{cart.map((item) => <article className="kits-cart-row" key={item.variantId}>{item.imageUrl ? <img className="kits-cart-row-image" src={item.imageUrl} alt={item.productName} /> : <div className="kits-cart-row-image kits-cart-row-image-empty">KC</div>}<div className="kits-cart-row-main"><strong>{item.productName}</strong><small>Size {item.size}</small><strong>KSh {new Intl.NumberFormat('en-KE').format(item.unitPrice * item.quantity)}</strong></div><div className="kits-cart-controls"><button type="button" aria-label={`Decrease ${item.productName} quantity`} onClick={() => updateQuantity(item, item.quantity - 1)}>−</button><span>{item.quantity}</span><button type="button" aria-label={`Increase ${item.productName} quantity`} onClick={() => updateQuantity(item, item.quantity + 1)}>+</button></div><button type="button" className="kits-cart-remove" onClick={() => updateQuantity(item, 0)}>Remove</button></article>)}</div>
        <aside className="kits-cart-summary-panel"><h3>Cart total</h3><div className="kits-cart-total"><span>Subtotal</span><strong>KSh {new Intl.NumberFormat('en-KE').format(subtotal)}</strong></div>{checkoutError && <p className="kits-checkout-error" role="alert">{checkoutError}</p>}<button type="button" className="kits-checkout-primary" onClick={() => setCart([])}>Clear cart</button><button type="button" className="kits-checkout-primary" onClick={() => void buyCart()}>Buy now · KSh {new Intl.NumberFormat('en-KE').format(subtotal)}</button><Link className="kits-checkout-primary" to="/kits">Continue shopping</Link></aside>
      </div>}
    </section>
    {checkoutProduct && <KitsCheckoutOverlay product={checkoutProduct} cartLines={cart} onClose={() => setCheckoutProduct(null)} />}
    <KitsFooter />
  </main>
}

export function KitsProductDetailPage() {
  const { slug } = useParams<{ slug: string }>()
  const [product, setProduct] = useState<KitzProduct | null>(null)
  const [related, setRelated] = useState<KitzProduct[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [imageIndex, setImageIndex] = useState(0)
  const [imageError, setImageError] = useState(false)
  const [selectedVariantId, setSelectedVariantId] = useState(0)
  const [quantity, setQuantity] = useState(1)
  const [cart, setCart] = useState<KitzCartItem[]>(readKitsCart)
  const [checkoutProduct, setCheckoutProduct] = useState<KitzProduct | null>(null)
  const [whatsappNumber, setWhatsappNumber] = useState('')
  const [added, setAdded] = useState(false)
  const [detailTab, setDetailTab] = useState<'description' | 'specifications' | 'reviews'>('description')

  useLayoutEffect(() => {
    window.scrollTo(0, 0)
  }, [slug])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    fetch(`${kitzOrigin}/api/v1/products/${encodeURIComponent(slug ?? '')}`, { signal: controller.signal, credentials: 'omit' })
      .then(async (response) => {
        const payload = await response.json().catch(() => ({})) as { data?: KitzProduct; error?: { message?: string } }
        if (!response.ok || !payload.data) throw new Error(payload.error?.message ?? 'This football kit is unavailable.')
        setProduct(payload.data)
        setSelectedVariantId(payload.data.variants.find((variant) => variant.stock > 0)?.id ?? 0)
        setImageIndex(0)
        setImageError(false)
      })
      .catch((issue) => { if (!controller.signal.aborted) setError(issue instanceof Error ? issue.message : 'This football kit is unavailable.') })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [slug])

  useEffect(() => {
    const controller = new AbortController()
    loadKitzData<{ whatsappNumber: string }>('/api/v1/store/contact', controller.signal)
      .then((contact) => setWhatsappNumber(normalizeWhatsAppNumber(contact.whatsappNumber)))
      .catch(() => setWhatsappNumber(''))
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${kitzOrigin}/api/v1/products?page=1&limit=4&sort=featured`, { signal: controller.signal, credentials: 'omit' })
      .then(async (response) => {
        const payload = await response.json().catch(() => ({})) as KitzProductPage
        if (response.ok && payload.data) setRelated(payload.data.filter((item) => item.slug !== slug).slice(0, 4))
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [slug])

  useEffect(() => persistKitsCart(cart), [cart])

  const gallery = product ? [...(product.images ?? [])].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder) : []
  const imageUrls = gallery.length ? gallery.map((image) => image.imageUrl) : product?.imageUrl ? [product.imageUrl] : []
  const imageUrl = imageUrls[imageIndex] ?? null
  const availableVariants = product?.variants.filter((variant) => variant.stock > 0) ?? []
  const selectedVariant = availableVariants.find((variant) => variant.id === selectedVariantId)
  const quantityLimit = Math.min(5, selectedVariant?.stock ?? 1)
  const unitPrice = Number(selectedVariant?.price ?? product?.salePrice ?? product?.price ?? 0)
  const basePrice = Number(product?.price ?? 0)
  const currentPrice = Number(product?.salePrice ?? product?.price ?? 0)
  const discount = product?.salePrice && basePrice > 0 ? Math.max(0, Math.round((1 - currentPrice / basePrice) * 100)) : 0
  const leagueName = product?.league?.name ?? 'League not listed'
  const clubName = product?.team?.name ?? leagueName
  const relatedProducts = related.length ? related : product ? [product] : []
  const whatsappHref = whatsappNumber && product
    ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(`Hello MATRIX, I am interested in ${product.name} (${product.season ?? 'current season'}).`)}`
    : null

  function addSelectedToCart() {
    if (!product || !selectedVariant) return
    setCart((current) => mergeKitsCart(current, {
      productId: product.id,
      variantId: selectedVariant.id,
      productName: product.name,
      size: selectedVariant.size,
      quantity,
      unitPrice,
    }, selectedVariant.stock))
    setAdded(true)
  }

  function addFromOverlay(item: KitzCartItem, stockLimit: number) {
    setCart((current) => mergeKitsCart(current, item, stockLimit))
  }

  return <main className="marketplace-shell matrix-marketplace matrix-marketplace-shops rental-shopfront rental-home-page kits-detail-page">
    <KitsHeader />
    <section className="kits-detail-breadcrumb"><Link to="/kits">Football Kits</Link><ArrowRight size={14} /><span>{product?.name ?? 'Product details'}</span></section>
    {loading ? <section className="kits-detail-state" role="status">Loading football kit…</section>
      : error ? <section className="kits-detail-state" role="alert"><CircleAlert size={30} /><h1>Football kit unavailable</h1><p>{error}</p><Link to="/kits">Return to football kits</Link></section>
        : product && <>
          <section className="kits-detail-layout">
            <div className="kits-detail-gallery">
              <div className="kits-detail-thumbs">{imageUrls.map((url, index) => <button type="button" key={`${url}-${index}`} className={index === imageIndex ? 'is-active' : ''} onClick={() => { setImageIndex(index); setImageError(false) }}><img src={url} alt={`${product.name} view ${index + 1}`} /></button>)}</div>
              <div className="kits-detail-main-image">{imageUrl && !imageError ? <img src={imageUrl} alt={product.name} onError={() => setImageError(true)} /> : <div className="kits-product-image-empty"><Store size={40} /><span>Image unavailable</span></div>}<span>{imageUrls.length ? `${imageIndex + 1} / ${imageUrls.length}` : '0 / 0'}</span></div>
            </div>
            <article className="kits-detail-info">
              <div className="kits-detail-status"><span className="kits-detail-league">{leagueName}</span>{availableVariants.length > 0 ? <span className="kits-detail-stock"><Check size={14} /> In Stock</span> : <span className="kits-detail-stock is-out-of-stock">Out of Stock</span>}</div>
              <h1>{product.name}</h1>
              <div className="kits-detail-club"><span>{clubName}</span>{product.season && <i>{product.season}</i>}</div>
              <div className="kits-detail-price"><strong>KSh {new Intl.NumberFormat('en-KE').format(currentPrice)}</strong>{discount > 0 && <><del>KSh {new Intl.NumberFormat('en-KE').format(basePrice)}</del><span>-{discount}%</span></>}</div>
              <p className="kits-detail-description">{product.description || 'Official football kit selected for matchday and everyday wear.'}</p>
              <div className="kits-detail-meta"><span><strong>League</strong>{leagueName}</span><span><strong>Club</strong>{clubName}</span><span><strong>Season</strong>{product.season ?? 'Current season'}</span></div>
              <div className="kits-detail-size"><strong>Select Size</strong><div>{availableVariants.map((variant) => <button type="button" key={variant.id} className={selectedVariantId === variant.id ? 'is-active' : ''} onClick={() => setSelectedVariantId(variant.id)}>{variant.size}</button>)}</div></div>
              <div className="kits-detail-quantity"><span>Quantity</span><div><button type="button" aria-label="Decrease quantity" onClick={() => setQuantity((current) => Math.max(1, current - 1))}>−</button><strong>{quantity}</strong><button type="button" aria-label="Increase quantity" disabled={quantity >= quantityLimit} onClick={() => setQuantity((current) => Math.min(quantityLimit, current + 1))}>+</button></div></div>
              <div className="kits-detail-actions"><button type="button" disabled={!selectedVariant} onClick={addSelectedToCart}><ShoppingCart size={18} />{added ? 'Added to Cart' : 'Add to Cart'}</button><button type="button" disabled={!selectedVariant} onClick={() => setCheckoutProduct(product)}><Zap size={18} fill="currentColor" />Buy Now</button></div>
              {whatsappHref ? <a className="kits-detail-whatsapp" href={whatsappHref} target="_blank" rel="noreferrer"><FaWhatsapp size={22} />Chat on WhatsApp</a> : <button className="kits-detail-whatsapp" type="button" disabled><FaWhatsapp size={22} />Chat on WhatsApp</button>}
              <div className="kits-detail-benefits"><span><Check size={16} /> Fast Delivery</span><span><Check size={16} /> Secure Payment</span><span><Check size={16} /> 24/7 Support</span></div>
            </article>
          </section>
          <section className="kits-detail-copy">
            <span className="kits-detail-eyebrow">PRODUCT DETAILS</span>
            <div className="kits-detail-tabs" role="tablist" aria-label="Product details">
              <button type="button" role="tab" aria-selected={detailTab === 'description'} className={detailTab === 'description' ? 'is-active' : ''} onClick={() => setDetailTab('description')}>Description</button>
              <button type="button" role="tab" aria-selected={detailTab === 'specifications'} className={detailTab === 'specifications' ? 'is-active' : ''} onClick={() => setDetailTab('specifications')}>Specifications</button>
              <button type="button" role="tab" aria-selected={detailTab === 'reviews'} className={detailTab === 'reviews' ? 'is-active' : ''} onClick={() => setDetailTab('reviews')}>Reviews ({product.reviewCount ?? product.reviews?.length ?? 0})</button>
            </div>
            {detailTab === 'description' && <div className="kits-detail-tab-panel"><h2>About this football kit</h2><p>{product.description || 'Official football kit selected for matchday and everyday wear.'}</p></div>}
            {detailTab === 'specifications' && <dl className="kits-detail-specs"><div><dt>League</dt><dd>{leagueName}</dd></div><div><dt>Club</dt><dd>{clubName}</dd></div><div><dt>Season</dt><dd>{product.season ?? 'Current season'}</dd></div><div><dt>Kit type</dt><dd>{product.jerseyCategory?.name ?? 'Football kit'}</dd></div><div><dt>Category</dt><dd>{product.category?.name ?? 'Football Kits'}</dd></div><div><dt>Available sizes</dt><dd>{availableVariants.map((variant) => variant.size).join(', ') || 'Unavailable'}</dd></div></dl>}
            {detailTab === 'reviews' && <div className="kits-detail-reviews"><div className="kits-detail-rating"><strong>{Number(product.ratingAverage ?? 0).toFixed(1)}</strong><span>{product.reviewCount ?? product.reviews?.length ?? 0} reviews</span></div>{product.reviews?.length ? product.reviews.map((review) => <article key={review.id}><strong>{review.reviewerName}</strong><span>{'★'.repeat(Math.max(1, Math.min(5, review.rating)))}</span><p>{review.body}</p></article>) : <p>No customer reviews yet.</p>}</div>}
          </section>
          {relatedProducts.length > 0 && <section className="kits-detail-related"><div><span className="kits-detail-eyebrow">YOU MAY ALSO LIKE</span><h2>Related football kits</h2></div><div className="kits-card-grid">{relatedProducts.map((item) => <KitsProductCard key={item.id} product={item} onAdd={addFromOverlay} onBuyNow={setCheckoutProduct} whatsappNumber={whatsappNumber} />)}</div></section>}
        </>}
    <KitsFooter />
    {checkoutProduct && <KitsCheckoutOverlay product={checkoutProduct} onClose={() => setCheckoutProduct(null)} />}
  </main>
}

export function KitsAuthPage({ mode }: { mode: 'login' | 'signup' | 'forgot' }) {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState(searchParams.get('email') ?? '')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(searchParams.get('registered') === '1' ? 'If verification is required, check your inbox for the next step.' : '')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    if (mode === 'signup' && password !== confirmPassword) {
      setBusy(false)
      setError('Your passwords do not match.')
      return
    }
    const endpoint = mode === 'signup' ? 'register' : mode === 'forgot' ? 'forgot-password' : 'login'
    const body = mode === 'signup'
      ? { email: email.trim().toLowerCase(), fullName: fullName.trim(), password, marketingConsent: false }
      : mode === 'forgot' ? { email: email.trim().toLowerCase() } : { email: email.trim().toLowerCase(), password }
    try {
      const response = await fetch(`${kitzOrigin}/api/v1/auth/${endpoint}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const payload = await response.json().catch(() => ({})) as { data?: { authenticated?: boolean; registrationRequested?: boolean }; error?: { message?: string } }
      if (!response.ok || !payload.data) throw new Error(payload.error?.message ?? 'Your account request could not be completed.')
      if (mode === 'login') {
        if (!payload.data.authenticated) throw new Error('Sign in could not be completed.')
        navigate('/kits', { replace: true })
      } else if (mode === 'signup') {
        navigate(`/kits/login?registered=1&email=${encodeURIComponent(email.trim().toLowerCase())}`, { replace: true })
      } else {
        setNotice('If an account matches that email, password reset instructions will be sent.')
      }
    } catch (issue) {
      setError(issue instanceof TypeError ? 'Could not reach the customer account service.' : issue instanceof Error ? issue.message : 'Your account request could not be completed.')
    } finally {
      setBusy(false)
    }
  }

  const heading = mode === 'signup' ? 'Create your account' : mode === 'forgot' ? 'Reset your password' : 'Customer Sign In'
  const description = mode === 'signup' ? 'Create an account to shop football kits.' : mode === 'forgot' ? 'We will send reset instructions if the email matches an account.' : 'Sign in to continue to football kits.'

  return <main className="seller-auth-page seller-signin-page kits-auth-page">
    <Link className="kits-auth-back" to="/kits">Back to Football Kits</Link>
    <section className="seller-auth-card">
      <div className="seller-auth-card-brand"><img src="/images/matrix-logo-optimized.png" alt="MATRIX" /></div>
      <span className="seller-eyebrow">MATRIX FOOTBALL KITS</span>
      <h1>{heading}</h1>
      <p>{description}</p>
      {notice && <p className="kits-auth-notice" role="status">{notice}</p>}
      {error && <div className="seller-error" role="alert"><CircleAlert size={16} />{error}</div>}
      <form className="seller-account-form" onSubmit={(event) => void submit(event)}>
        {mode === 'signup' && <label>Full name<input required minLength={2} maxLength={160} autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} /></label>}
        <label>Email address<input required type="email" maxLength={254} autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
        {mode !== 'forgot' && <label>Password<input required type="password" minLength={mode === 'signup' ? 14 : 1} maxLength={128} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={password} onChange={(event) => setPassword(event.target.value)} /></label>}
        {mode === 'signup' && <label>Confirm password<input required type="password" minLength={14} maxLength={128} autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>}
        {mode === 'signup' && <label className="seller-terms-acceptance"><input type="checkbox" required checked={acceptedTerms} onChange={(event) => setAcceptedTerms(event.target.checked)} /><span>I agree to the <Link to="/terms">Terms and Conditions</Link> and <Link to="/privacy">Privacy Statement</Link>.</span></label>}
        <button className="seller-primary-button" type="submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : mode === 'forgot' ? 'Send reset instructions' : 'Sign in'} <ArrowRight size={16} /></button>
      </form>
      <p className="seller-auth-switch">{mode === 'signup' ? <>Already registered? <Link to="/kits/login">Sign in</Link></> : mode === 'forgot' ? <Link to="/kits/login">Back to sign in</Link> : <>New to MATRIX? <Link to="/kits/signup">Create an account</Link></>}</p>
      {mode === 'login' && <p className="kits-auth-forgot"><Link to="/kits/forgot-password">Forgot password?</Link></p>}
      <footer className="seller-auth-legal"><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link></footer>
    </section>
  </main>
}
