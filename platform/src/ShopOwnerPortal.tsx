import { useEffect, useState } from 'react'
import { ArrowRight, ExternalLink, LogOut, Package, Plus, ShieldCheck, Store } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { marketplaceFetch } from './api'
import { SiteImage } from './SiteImages'

type ShopProduct = {
  id: string
  reference: string
  slug: string
  title: string
  status: string
  priceKes: number
  createdAt: string
  publishedAt: string | null
  category: string
  imageUrl: string | null
}

type ShopWorkspace = {
  shop: { id: string; name: string; slug: string; description: string | null; status: string; logoUrl: string | null; coverUrl: string | null; category: string | null }
  subscription: { status: string; startsAt: string | null; expiresAt: string | null; planName: string; listingAllowance: number; monthlyPriceKes: number } | null
  products: ShopProduct[]
}

const money = (value: number) => `KSh ${new Intl.NumberFormat('en-KE').format(value)}`

export function ShopOwnerPortalPage() {
  const navigate = useNavigate()
  const [workspace, setWorkspace] = useState<ShopWorkspace | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    marketplaceFetch('/api/v1/marketplace/seller/shop', { signal: controller.signal }).then(async (response) => {
      const result = await response.json().catch(() => ({})) as { data?: ShopWorkspace; error?: { message?: string } }
      if (response.status === 401) {
        navigate('/marketplace/shop-owner/login', { replace: true })
        return
      }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Your rented shop could not be loaded.')
      setWorkspace(result.data)
    }).catch((issue: unknown) => {
      if (!controller.signal.aborted) setError(issue instanceof Error ? issue.message : 'Your shop workspace is unavailable.')
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [navigate])

  async function logout() {
    setBusy(true)
    try {
      await marketplaceFetch('/api/v1/marketplace/seller/logout', { method: 'POST' })
    } finally {
      navigate('/marketplace/shop-owner/login', { replace: true })
    }
  }

  const publishedCount = workspace?.products.filter((product) => product.status === 'published').length ?? 0
  const pendingCount = workspace?.products.filter((product) => product.status === 'pending_payment').length ?? 0

  return <main className="shop-owner-portal">
    <header className="shop-owner-header"><Link to="/marketplace" aria-label="Market Hub rental shop home"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /></Link><nav><Link to="/marketplace">Marketplace</Link><button type="button" title="Sign out" aria-label="Sign out" disabled={busy} onClick={() => void logout()}><LogOut size={17} /></button></nav></header>
    <div className="shop-owner-content">
      {error && <p className="seller-error" role="alert">{error}</p>}
      {loading ? <div className="seller-loading" role="status">Loading your shop…</div> : workspace && <>
        <section className="shop-owner-heading"><div><span className="seller-eyebrow">SHOP SELLER WORKSPACE</span><h1>{workspace.shop.name}</h1><p>{workspace.shop.description || workspace.shop.category || 'Your approved Market Hub rental shop'}</p><a href={`/marketplace/shops/${encodeURIComponent(workspace.shop.slug)}`}><ExternalLink size={14} /> View public shop</a></div><Link className="seller-primary-button" to="/marketplace/sell?shop=1"><Plus size={16} /> Add product</Link></section>
        <section className="shop-owner-metrics" aria-label="Shop summary"><article><span><Package size={17} /></span><small>Total products</small><strong>{workspace.products.length}</strong></article><article><span><Store size={17} /></span><small>Published</small><strong>{publishedCount}</strong></article><article><span><ShieldCheck size={17} /></span><small>Pending payment</small><strong>{pendingCount}</strong></article><article><span><Store size={17} /></span><small>Shop status</small><strong className={`shop-owner-status status-${workspace.shop.status}`}>{workspace.shop.status}</strong></article></section>
        <section className="shop-owner-plan"><div><span className="seller-eyebrow">RENTAL PLAN</span><h2>{workspace.subscription?.planName ?? 'Plan not assigned'}</h2><p>{workspace.subscription ? `${workspace.subscription.listingAllowance} product allowance · ${money(workspace.subscription.monthlyPriceKes)} / month` : 'Contact Market Hub support to confirm your rental plan.'}</p></div><span className={`seller-status status-${workspace.subscription?.status ?? 'pending'}`}>{workspace.subscription?.status ?? 'not assigned'}</span><p>{workspace.subscription?.expiresAt ? `Renews or expires ${new Date(workspace.subscription.expiresAt).toLocaleDateString('en-KE')}` : 'Rental dates will appear here when the subscription is activated.'}</p></section>
        <section className="shop-owner-products"><header><div><span className="seller-eyebrow">SHOP CATALOGUE</span><h2>Your products</h2></div><Link className="seller-outline-button" to="/marketplace/sell?shop=1"><Plus size={15} /> Add product</Link></header>
          {workspace.products.length ? <div className="shop-owner-product-list">{workspace.products.map((product) => <article key={product.id}><span className="shop-owner-product-image">{product.imageUrl ? <img src={product.imageUrl} alt="" loading="lazy" /> : <Package size={21} />}</span><div><strong>{product.title}</strong><small>{product.category} · {product.reference}</small><small>{new Date(product.createdAt).toLocaleDateString('en-KE')}</small></div><b>{money(product.priceKes)}</b><span className={`seller-status status-${product.status}`}>{product.status.replaceAll('_', ' ')}</span>{product.status === 'published' && <Link to={`/marketplace/products/${encodeURIComponent(product.slug)}`} aria-label={`View ${product.title}`}><ExternalLink size={16} /></Link>}</article>)}</div> : <div className="shop-owner-empty"><Package size={24} /><strong>Your shop is ready for its first product</strong><p>Post a product to begin building your shop catalogue.</p><Link className="seller-primary-button" to="/marketplace/sell?shop=1">Add your first product <ArrowRight size={15} /></Link></div>}
        </section>
      </>}
    </div>
  </main>
}