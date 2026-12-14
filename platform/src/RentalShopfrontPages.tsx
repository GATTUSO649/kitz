import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, ChevronDown, CircleAlert, Search, Store } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import { marketplaceFetch } from './api'
import { SiteImage } from './SiteImages'

const currentYear = new Date().getFullYear()

type Shop = {
  id: string
  name: string
  slug: string
  description: string | null
  logoUrl: string | null
  coverUrl: string | null
  categoryName: string | null
  categorySlug: string | null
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
  county: string
  town: string
  imageUrl: string | null
  shopName?: string
  shopSlug?: string
}

async function load<T>(path: string): Promise<T> {
  const response = await marketplaceFetch(path)
  const payload = await response.json().catch(() => ({})) as { data?: T; error?: { message?: string } }
  if (!response.ok || payload.data === undefined) throw new Error(payload.error?.message ?? 'Shop information is unavailable.')
  return payload.data
}

function RentalShopHeader() {
  return <header className="marketplace-header rental-shop-header">
    <Link to="/rental-shop" className="market-brand" aria-label="MATRIX Rental Shop home"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /></Link>
    <nav aria-label="Rental shop navigation"><Link className="market-home" to="/rental-shop">Home</Link><Link to="/shops">Browse Shops</Link></nav>
    <div className="market-actions"><Link className="rent-shop-link" to="/rental-shop/signin">Rent a Shop</Link><Link className="rental-login-link" to="/rental-shop/signin">Login Shop</Link></div>
  </header>
}

function RentalShopFooter() {
  return <footer className="market-footer rental-shop-footer">
    <Link to="/rental-shop" className="market-footer-brand" aria-label="MATRIX Rental Shop home"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /></Link>
    <span className="market-footer-links"><Link to="/shops/privacy">Privacy</Link><Link to="/shops/terms">Terms</Link></span>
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

export function RentalShopHomePage() {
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
  }, [category, page, search])

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPage(1)
    setSearch(searchDraft)
  }

  return <main className="marketplace-shell matrix-marketplace matrix-marketplace-shops rental-shopfront rental-home-page">
    <RentalShopHeader />
    <section className="market-hero shop-directory-hero"><div className="market-hero-copy"><span className="hero-eyebrow"><Store size={14} /> MATRIX RENTAL SHOPS</span><h1>Rental Shop <em>Products</em></h1><p>Browse products from every active rental shop in one place.</p><form className="market-search" onSubmit={submitSearch}><Search size={18} /><input aria-label="Search rental shop products" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Search products or shops..." /><button type="submit">Search</button></form></div></section>
    <section className="category-select-section shop-directory-filters" aria-label="Filter rental shop products"><label>Products</label><ShopCategoryMenu categories={categories} selected={category} allLabel="All products" onSelect={(value) => { setCategory(value); setPage(1) }} /><span>{pagination?.total ?? 0} products</span></section>
    <section className="rental-shop-list"><div className="section-title"><span /><h2>{category || 'All Rental Shop Products'}</h2></div>
      {error ? <div className="catalogue-message" role="alert"><CircleAlert /><strong>Rental products are unavailable</strong><span>{error}</span></div>
        : loading ? <div className="listing-grid" role="status" aria-label="Loading rental products">{Array.from({ length: 6 }, (_, index) => <div className="listing-skeleton" key={index} />)}</div>
          : !products.length ? <div className="catalogue-message"><Store /><strong>No rental products found</strong><span>Try another search or category.</span></div>
            : <div className="listing-grid">{products.map((product) => <Link className="listing-card rental-product-card" to={`/shops/${encodeURIComponent(product.shopSlug ?? '')}/products/${encodeURIComponent(product.slug)}`} key={product.reference}>
              <span className="listing-image">{product.imageUrl ? <img src={product.imageUrl} alt={product.title} loading="lazy" /> : <Store size={24} />}{product.featured && <b>Featured</b>}</span>
              <span className="listing-info"><small>{product.town}, {product.county}</small><strong>{product.title}</strong><span className="rental-product-category">{product.category} · {product.shopName}</span><span className="rental-product-price">KSh {new Intl.NumberFormat('en-KE').format(product.priceKes)}</span></span>
            </Link>)}</div>}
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
          : <div className="listing-grid">{visible.map((product) => <Link className="listing-card rental-product-card" to={`/shops/${encodeURIComponent(shop?.slug ?? '')}/products/${encodeURIComponent(product.slug)}`} key={product.reference}>
            <span className="listing-image">{product.imageUrl ? <img src={product.imageUrl} alt={product.title} loading="lazy" /> : <Store size={24} />}{product.featured && <b>Featured</b>}</span>
            <span className="listing-info"><small>{product.town}, {product.county}</small><strong>{product.title}</strong><span className="rental-product-category">{product.category}</span><span className="rental-product-price">KSh {new Intl.NumberFormat('en-KE').format(product.priceKes)}</span></span>
          </Link>)}</div>}
    </section>
    <RentalShopFooter />
  </main>
}

export function RentalShopProductPage() {
  const { shop, products, error } = usePublicShop()
  const { productSlug = '' } = useParams()
  const product = products.find((item) => item.slug === productSlug)
  return <main className="marketplace-shell matrix-marketplace matrix-marketplace-shops rental-shopfront">
    <RentalShopHeader />
    <section className="rental-product-detail">
      <Link className="rental-shop-back" to={`/shops/${encodeURIComponent(shop?.slug ?? '')}`}><ArrowLeft size={15} /> {shop?.name ?? 'Back to shop'}</Link>
      {error ? <div className="catalogue-message" role="alert"><CircleAlert /><strong>Product unavailable</strong><span>{error}</span></div>
        : !product ? <div className="catalogue-message"><strong>Loading product</strong></div>
          : <article className="rental-product-detail-content"><div className="rental-product-detail-image">{product.imageUrl && <img src={product.imageUrl} alt={product.title} />}</div><div><span className="hero-eyebrow">{shop?.name ?? 'MATRIX RENTAL SHOP'}</span><h1>{product.title}</h1><p className="rental-product-price">KSh {new Intl.NumberFormat('en-KE').format(product.priceKes)}</p><p>{product.description || 'Contact the shop to learn more about this product.'}</p><dl><div><dt>Category</dt><dd>{product.category}</dd></div><div><dt>Condition</dt><dd>{product.condition.replaceAll('_', ' ')}</dd></div><div><dt>Location</dt><dd>{[product.town, product.county].filter(Boolean).join(', ') || 'Kenya'}</dd></div><div><dt>Price</dt><dd>{product.negotiable ? 'Negotiable' : 'Fixed price'}</dd></div></dl><Link className="seller-primary-button" to={`/shops/${encodeURIComponent(shop?.slug ?? '')}`}>View more from this shop <ArrowRight size={16} /></Link></div></article>}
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