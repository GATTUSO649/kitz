import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { BarChart3, Bell, Boxes, Building2, ChevronRight, CircleAlert, LayoutDashboard, LogOut, MapPin, Megaphone, MessageCircle, Package, Receipt, Search, Settings, Shirt, ShoppingBag, Tags, Trophy, Users } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import '../kits-admin.css'

const modules = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'products', label: 'Football kits', icon: Shirt },
  { id: 'categories', label: 'Categories', icon: Tags },
  { id: 'leagues', label: 'Leagues', icon: Trophy },
  { id: 'clubs', label: 'Clubs', icon: Building2 },
  { id: 'inventory', label: 'Inventory', icon: Boxes },
  { id: 'orders', label: 'Orders', icon: ShoppingBag },
  { id: 'payments', label: 'M-Pesa', icon: Receipt },
  { id: 'customers', label: 'Guest customers', icon: Users },
  { id: 'support', label: 'Customer support', icon: MessageCircle },
  { id: 'delivery', label: 'Delivery', icon: MapPin },
  { id: 'promotions', label: 'Promotions', icon: Megaphone },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'settings', label: 'Store settings', icon: Settings },

] as const

type ModuleId = typeof modules[number]['id']
type ApiPayload<T> = { data?: T; error?: { message?: string } }
type DashboardData = Record<string, unknown>
type ProductRecord = {
  id: number
  name: string
  slug: string
  price: string
  salePrice: string | null
  season: string | null
  productType: string | null
  description?: string
  cost?: string | null
  newArrival: boolean
  addToCartEnabled: boolean
  buyNowEnabled: boolean
  whatsappEnabled: boolean
  categoryId?: number | null
  teamId?: number | null
  leagueId?: number | null
  jerseyCategoryId?: number | null
  imageUrl?: string | null
  featured: boolean
  published: boolean
  team?: { name: string } | null
  league?: { name: string } | null
  variants?: { id: number; size: string; stock: number; price: string | null }[]
  images?: { id: number; imageUrl: string; isPrimary: boolean }[]
}

type CatalogueOptions = {
  leagues: { id: number; name: string }[]
  teams: { id: number; name: string; leagueId: number }[]
  jerseyCategories: { id: number; name: string }[]
}

type CategoryRecord = { id: number; name: string; slug: string; sortOrder: number; active: boolean }
type DeliveryZoneRecord = { id: number; name: string; fee: string; active: boolean }
type CouponRecord = { id: number; code: string; discountType: 'percent' | 'fixed'; value: string; minimumSubtotal: string; maxRedemptions: number | null; startsAt: string | null; endsAt: string | null; active: boolean }
type NotificationRecord = { id: number; title: string; body: string; href: string | null; audienceType: string; recipientCount: number; unreadCount: number; createdAt: string }

async function kitsAdminRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const dedicatedPath = path.startsWith('/api/v1/admin/')
    ? `/api/v1/admin/kits/${path.slice('/api/v1/admin/'.length)}`
    : path
  const response = await fetch(dedicatedPath, {
    ...init,
    credentials: 'include',
    headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers },
  })
  if (response.status === 204) return undefined as T
  const payload = await response.json().catch(() => ({})) as ApiPayload<T>
  if (!response.ok || payload.data === undefined) throw new Error(payload.error?.message ?? 'The Kits Admin request could not be completed.')
  return payload.data
}

function KitsAdminError({ message }: { message: string }) {
  return <div className="kits-admin-error" role="alert"><CircleAlert size={18} /><span>{message}</span></div>
}

export function KitsAdminLoginPage() {
  const navigate = useNavigate()
  const [identity, setIdentity] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/v1/admin/kits-admin/login', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identity, password, expectedRole: 'kits_admin' }),
      })
      const payload = await response.json().catch(() => ({})) as ApiPayload<{ portal?: string }>
      if (!response.ok || !payload.data) throw new Error(payload.error?.message ?? 'Kits Admin sign in failed.')
      navigate(payload.data.portal ?? '/kits-admin/dashboard', { replace: true })
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Kits Admin sign in failed.')
    } finally {
      setBusy(false)
    }
  }

  return <main className="kits-admin-login-page">
    <section className="kits-admin-login-card">
      <div className="kits-admin-login-brand"><span className="kits-admin-brand-mark"><img src="/matrix-logo.png" alt="MATRIX" /></span></div>
      <div className="kits-admin-login-heading"><span>SECURE MANAGEMENT ACCESS</span><h1>Sign in to Kits Admin</h1><p>Use your assigned Kits Admin role number or email.</p></div>
      <form onSubmit={(event) => void submit(event)}>
        <label>Role number or email<input value={identity} onChange={(event) => setIdentity(event.target.value)} autoComplete="username" required /></label>
        <label>Password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" required /></label>
        {error && <KitsAdminError message={error} />}
        <button type="submit" disabled={busy}>{busy ? 'Checking access…' : 'Open Kits Admin'}<ChevronRight size={18} /></button>
      </form>
      <Link className="kits-admin-login-link" to="/admin/access">Return to administrator portals</Link>
    </section>
  </main>
}

function DashboardModule() {
  const [data, setData] = useState<DashboardData | null>(null)
  const [period, setPeriod] = useState('last30days')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    setLoading(true)
    kitsAdminRequest<DashboardData>(`/api/v1/admin/dashboard?period=${period}`)
      .then((result) => { if (active) setData(result) })
      .catch((issue) => { if (active) setError(issue instanceof Error ? issue.message : 'Dashboard data is unavailable.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [period])

  const metrics = useMemo(() => {
    if (!data) return []
    const entries = [
      ['Total kits', data.totalProducts], ['Published', data.publishedProducts], ['Available stock', data.inventoryUnits],
      ['Out of stock', data.outOfStockVariants], ['Orders', data.totalOrders], ['Pending', data.pendingOrders],
      ['Paid', data.paidOrderCount], ['Revenue', data.paidRevenue],
    ]
    return entries.filter(([, value]) => value !== undefined).map(([label, value]) => [String(label), String(value)] as [string, string])
  }, [data])

  if (loading) return <div className="kits-admin-loading">Loading business overview…</div>
  if (error) return <KitsAdminError message={error} />
  return <section className="kits-admin-section">
    <div className="kits-admin-section-heading"><div><span>LIVE BUSINESS OVERVIEW</span><h1>Kits Admin overview</h1><p>Current football-kit sales, stock, orders and payment activity.</p></div><label className="kits-admin-period">Period<select value={period} onChange={(event) => setPeriod(event.target.value)}><option value="today">Today</option><option value="last7days">Last 7 days</option><option value="last30days">Last 30 days</option><option value="thisMonth">This month</option><option value="lastMonth">Last month</option><option value="thisYear">This year</option></select></label></div>
    <div className="kits-admin-metrics">{metrics.map(([label, value]) => <article key={label}><span>{label}</span><strong>{label === 'Revenue' ? `KSh ${Number(value).toLocaleString('en-KE')}` : value}</strong></article>)}</div>
    <div className="kits-admin-panel-grid"><article><span>Recent orders</span><strong>{String(data?.recentOrders ? (data.recentOrders as unknown[]).length : 0)}</strong><p>Latest orders from the Kitz database.</p></article><article><span>Low-stock variants</span><strong>{String(data?.lowStockVariants ?? 0)}</strong><p>Variants needing stock attention.</p></article></div>
  </section>
}

function KitsAdminProductForm({ onCreated, onCancel }: { onCreated: () => void; onCancel: () => void }) {
  const [options, setOptions] = useState<CatalogueOptions>({ leagues: [], teams: [], jerseyCategories: [] })
  const [categories, setCategories] = useState<CategoryRecord[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [mainIndex, setMainIndex] = useState(0)
  const [selectedTeamId, setSelectedTeamId] = useState(0)
  const [selectedLeagueId, setSelectedLeagueId] = useState(0)
  const [filePreviews, setFilePreviews] = useState<string[]>([])
  const [imageLinks, setImageLinks] = useState<string[]>([''])
  const [mainLinkIndex, setMainLinkIndex] = useState(0)
  const [mainSource, setMainSource] = useState<'link' | 'upload'>('upload')

  useEffect(() => {
    let active = true
    Promise.all([
      kitsAdminRequest<CatalogueOptions>('/api/v1/admin/catalogue-options'),
      kitsAdminRequest<CategoryRecord[]>('/api/v1/admin/categories'),
    ]).then(([catalogue, categoryRows]) => {
      if (!active) return
      setOptions(catalogue)
      setCategories(categoryRows)
    }).catch((issue) => { if (active) setError(issue instanceof Error ? issue.message : 'Catalogue options are unavailable.') })
    return () => { active = false }
  }, [])

  async function createKit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const form = new FormData(event.currentTarget)
    const selectedTeam = options.teams.find((team) => team.id === selectedTeamId)
    if (!selectedTeam) {
      setError('Select a team as the product name.')
      setBusy(false)
      return
    }
    const name = selectedTeam.name
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    const validLinks = imageLinks.map((link) => link.trim()).filter(Boolean)
    if (!files.length && !validLinks.length) { setError('Add a product image link or upload at least one image.'); setBusy(false); return }
    if (validLinks.some((link) => !/^https:\/\//i.test(link))) { setError('Image links must use HTTPS.'); setBusy(false); return }
    const sizes = ['S', 'M', 'L', 'XL', 'XXL']
    const variants = sizes.map((size) => ({
      sku: `${slug}-${size}`.toUpperCase(),
      size,
      stock: Number(form.get(`stock-${size}`) ?? 0),
      price: null,
    }))
    try {
      const created = await kitsAdminRequest<{ id: number }>('/api/v1/admin/products', {
        method: 'POST',
        body: JSON.stringify({
          name, slug,
          description: String(form.get('description') ?? '').trim(),
          price: String(form.get('salePrice') ?? '').trim() || String(form.get('price') ?? '').trim(),
          salePrice: String(form.get('salePrice') ?? '').trim() ? String(form.get('price') ?? '').trim() : null,
          season: String(form.get('season') ?? '').trim() || null,
          categoryId: Number(form.get('categoryId') ?? 0) || null,
          leagueId: selectedTeam.leagueId,
          teamId: selectedTeam.id,
          jerseyCategoryId: Number(form.get('jerseyCategoryId') ?? 0) || null,
          imageUrl: mainSource === 'link' ? validLinks[mainLinkIndex] ?? null : null,
          featured: form.get('featured') === 'on',
          published: form.get('published') === 'on',
          trending: form.get('newArrival') === 'on',
          newArrival: form.get('newArrival') === 'on',
          addToCartEnabled: form.get('addToCart') === 'on',
          buyNowEnabled: form.get('buyNow') === 'on',
          whatsappEnabled: form.get('whatsapp') === 'on',
          variants,
        }),
      })
      let mainImageId: number | null = null
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index]
        const response = await fetch(`/api/v1/admin/kits/products/${created.id}/images`, {
          method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/octet-stream', 'X-Image-Alt': `${name} football kit` },
          body: await file.arrayBuffer(),
        })
        const payload = await response.json().catch(() => ({})) as ApiPayload<{ id: number }>
        if (!response.ok || !payload.data) throw new Error(payload.error?.message ?? 'Image upload failed.')
        if (index === mainIndex) mainImageId = payload.data.id
      }
      if (mainSource === 'link' && validLinks.length) {
        const linkResponse = await fetch(`/api/v1/admin/kits/products/${created.id}/images/link`, {
          method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ links: validLinks, mainIndex: mainLinkIndex, altText: `${name} football kit` }),
        })
        if (!linkResponse.ok) throw new Error('The product image links could not be saved.')
      } else if (validLinks.length && mainSource !== 'link') {
        const linkResponse = await fetch(`/api/v1/admin/kits/products/${created.id}/images/link`, {
          method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ links: validLinks, mainIndex: null, altText: `${name} football kit` }),
        })
        if (!linkResponse.ok) throw new Error('The product image links could not be saved.')
      }
      if (mainImageId && mainSource === 'upload') {
        const mainResponse = await fetch(`/api/v1/admin/kits/products/${created.id}/images/${mainImageId}`, { method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ isPrimary: true }) })
        if (!mainResponse.ok) throw new Error('The main product image could not be selected.')
      }
      onCreated()
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'The kit could not be created.')
    } finally {
      setBusy(false)
    }
  }

  return <form className="kits-admin-product-form" onSubmit={(event) => void createKit(event)}>
    <div className="kits-admin-form-heading"><div><span>NEW FOOTBALL KIT</span><h2>Create catalogue item</h2></div><button type="button" onClick={onCancel}>Close</button></div>
    {error && <KitsAdminError message={error} />}
    <div className="kits-admin-form-grid">
      <label>Product name * (team name)<select name="teamId" required value={selectedTeamId} onChange={(event) => { const teamId = Number(event.target.value); setSelectedTeamId(teamId); const team = options.teams.find((item) => item.id === teamId); if (team) setSelectedLeagueId(team.leagueId) }}><option value="0">Select team</option>{options.teams.filter((team) => !selectedLeagueId || team.leagueId === selectedLeagueId).map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label>
      <label>Season (optional)<input name="season" placeholder="2025/26" /></label>
      <label>Selling price * (KSh)<input name="price" required inputMode="decimal" pattern="[0-9]+(?:\\.[0-9]{1,2})?" /></label>
      <label>Previous price (KSh)<input name="salePrice" inputMode="decimal" pattern="[0-9]+(?:\\.[0-9]{1,2})?" /></label>
      <label>Category<select name="categoryId"><option value="">Uncategorised</option>{categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>League *<select name="leagueId" required value={selectedLeagueId} onChange={(event) => { setSelectedLeagueId(Number(event.target.value)); setSelectedTeamId(0) }}><option value="0">Select league</option>{options.leagues.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>Kit classification<select name="jerseyCategoryId"><option value="">Not set</option>{options.jerseyCategories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label className="kits-admin-form-wide">Description *<textarea name="description" required minLength={5} maxLength={10000} rows={4} /></label>
    </div>
    <div className="kits-admin-form-grid">
      <section className="kits-admin-image-section kits-admin-form-wide">
        <div className="kits-admin-image-section-heading"><strong>Product images *</strong><small>Choose at least one uploaded image or HTTPS link, then select one main image.</small></div>
        <div className="kits-admin-image-options">
          <div className="kits-admin-image-option"><strong>Image links</strong>{imageLinks.map((link, index) => <div className="kits-admin-image-link-row" key={index}><input type="url" value={link} onChange={(event) => setImageLinks((current) => current.map((item, itemIndex) => itemIndex === index ? event.target.value : item))} placeholder="https://example.com/kit.jpg" /><label><input type="radio" name="main-image-link" checked={mainSource === 'link' && mainLinkIndex === index} disabled={!/^https:\/\//i.test(link)} onChange={() => { setMainLinkIndex(index); setMainSource('link') }} />Main</label><button type="button" onClick={() => setImageLinks((current) => current.length === 1 ? [''] : current.filter((_, itemIndex) => itemIndex !== index))}>Remove</button></div>)}<button type="button" className="kits-admin-action-chip" onClick={() => setImageLinks((current) => [...current, ''])}>Add another link</button></div>
          <label className="kits-admin-image-option"><strong>Upload from device</strong><input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => { const selected = Array.from(event.target.files ?? []); setFiles(selected); setMainIndex(0); if (selected.length) setMainSource('upload'); Promise.all(selected.map((file) => new Promise<string>((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.readAsDataURL(file) }))).then(setFilePreviews).catch(() => setFilePreviews([])) }} /><small>JPEG, PNG or WEBP</small></label>
        </div>
      </section>
    </div>
    {files.length > 0 && <div className="kits-admin-image-list">{files.map((file, index) => <article key={`${file.name}-${index}`}>{filePreviews[index] ? <img src={filePreviews[index]} alt={file.name} /> : <div className="kits-admin-image-empty"><small>{file.name}</small></div>}<label><input type="radio" checked={mainIndex === index} onChange={() => { setMainIndex(index); setMainSource('upload') }} />Main image</label><button type="button" onClick={() => { setFiles((current) => current.filter((_, itemIndex) => itemIndex !== index)); setFilePreviews((current) => current.filter((_, itemIndex) => itemIndex !== index)); setMainIndex((current) => current === index ? 0 : current > index ? current - 1 : current) }}>Remove</button></article>)}</div>}
    <div className="kits-admin-size-grid"><span>Available sizes and stock</span>{['S', 'M', 'L', 'XL', 'XXL'].map((size) => <label key={size}>{size}<input name={`stock-${size}`} type="number" min="0" max="100000" defaultValue="0" /><small>Quantity</small></label>)}</div>
    <div className="kits-admin-form-options"><label><input name="published" type="checkbox" />Published</label><label><input name="featured" type="checkbox" />Featured kit</label><label><input name="newArrival" type="checkbox" />New arrival</label><label><input name="addToCart" type="checkbox" defaultChecked />Add to Cart</label><label><input name="buyNow" type="checkbox" defaultChecked />Buy Now</label><label><input name="whatsapp" type="checkbox" defaultChecked />WhatsApp</label></div>
    <button className="kits-admin-primary" type="submit" disabled={busy}>{busy ? 'Creating kit…' : 'Create football kit'}</button>
  </form>
}

function KitsAdminProductEditForm({ product, onSaved, onCancel }: { product: ProductRecord; onSaved: () => void; onCancel: () => void }) {
  const [options, setOptions] = useState<CatalogueOptions>({ leagues: [], teams: [], jerseyCategories: [] })
  const [categories, setCategories] = useState<CategoryRecord[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [existingImages, setExistingImages] = useState(product.images ?? [])
  const [newFiles, setNewFiles] = useState<File[]>([])
  const [newFilePreviews, setNewFilePreviews] = useState<string[]>([])
  const [primaryImage, setPrimaryImage] = useState<string>(product.images?.find((image) => image.isPrimary)?.id ? `existing-${product.images.find((image) => image.isPrimary)?.id}` : 'existing-first')
  const [selectedTeamId, setSelectedTeamId] = useState(product.teamId ?? 0)
  const [selectedLeagueId, setSelectedLeagueId] = useState(product.leagueId ?? 0)
  const [imageLinks, setImageLinks] = useState<string[]>([''])
  const [mainLinkIndex, setMainLinkIndex] = useState(0)

  useEffect(() => {
    Promise.all([
      kitsAdminRequest<CatalogueOptions>('/api/v1/admin/catalogue-options'),
      kitsAdminRequest<CategoryRecord[]>('/api/v1/admin/categories'),
    ]).then(([catalogue, categoryRows]) => { setOptions(catalogue); setCategories(categoryRows) })
      .catch((issue) => setError(issue instanceof Error ? issue.message : 'Catalogue options are unavailable.'))
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const form = new FormData(event.currentTarget)
    const selectedTeam = options.teams.find((team) => team.id === selectedTeamId)
    if (!selectedTeam) {
      setError('Select a team as the product name.')
      setBusy(false)
      return
    }
    const validLinks = imageLinks.map((link) => link.trim()).filter(Boolean)
    if (!existingImages.length && !newFiles.length && !validLinks.length) {
      setError('Product images *: keep an existing image, add a link, or upload an image.')
      setBusy(false)
      return
    }
    if (validLinks.some((link) => !/^https:\/\//i.test(link))) {
      setError('Image links must use HTTPS.')
      setBusy(false)
      return
    }
    const sizes = ['S', 'M', 'L', 'XL', 'XXL']
    const variants = sizes.map((size) => {
      const existing = product.variants?.find((variant) => variant.size === size)
      return { sku: existing?.id ? `${product.slug}-${size}`.toUpperCase() : `${selectedTeam.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${size}`.toUpperCase(), size, stock: Number(form.get(`stock-${size}`) ?? existing?.stock ?? 0), price: null }
    })
    try {
      await kitsAdminRequest<{ id: number }>(`/api/v1/admin/products/${product.id}`, {
        method: 'PATCH', body: JSON.stringify({
          name: selectedTeam.name,
          description: String(form.get('description')).trim(),
          price: String(form.get('salePrice') ?? '').trim() || String(form.get('price')).trim(),
          salePrice: String(form.get('salePrice') ?? '').trim() ? String(form.get('price')).trim() : null,
          season: String(form.get('season') ?? '').trim() || null,
          categoryId: Number(form.get('categoryId') ?? 0) || null,
          leagueId: selectedTeam.leagueId,
          teamId: selectedTeam.id,
          jerseyCategoryId: Number(form.get('jerseyCategoryId') ?? 0) || null,
          imageUrl: primaryImage === 'link' ? validLinks[mainLinkIndex] ?? undefined : undefined,
          featured: form.get('featured') === 'on',
          published: form.get('published') === 'on',
          trending: form.get('newArrival') === 'on',
          newArrival: form.get('newArrival') === 'on',
          addToCartEnabled: form.get('addToCart') === 'on',
          buyNowEnabled: form.get('buyNow') === 'on',
          whatsappEnabled: form.get('whatsapp') === 'on',
          variants,
        }),
      })

      if (primaryImage !== 'link') {
        for (const image of existingImages) {
          const selectedExisting = primaryImage === `existing-${image.id}`
          await fetch(`/api/v1/admin/kits/products/${product.id}/images/${image.id}`, { method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(selectedExisting ? { sortOrder: existingImages.indexOf(image), isPrimary: true } : { sortOrder: existingImages.indexOf(image) }) })
        }
      }
      let uploadedPrimaryId: number | null = null
      for (let index = 0; index < newFiles.length; index += 1) {
        const file = newFiles[index]
        const response = await fetch(`/api/v1/admin/kits/products/${product.id}/images`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/octet-stream', 'X-Image-Alt': `${selectedTeam.name} football kit` }, body: await file.arrayBuffer() })
        const payload = await response.json().catch(() => ({})) as ApiPayload<{ id: number }>
        if (!response.ok || !payload.data) throw new Error(payload.error?.message ?? 'Image upload failed.')
        if (primaryImage === `new-${index}`) uploadedPrimaryId = payload.data.id
      }
      if (validLinks.length) {
        const linkResponse = await fetch(`/api/v1/admin/kits/products/${product.id}/images/link`, {
          method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ links: validLinks, mainIndex: primaryImage === 'link' ? mainLinkIndex : null, altText: `${selectedTeam.name} football kit` }),
        })
        if (!linkResponse.ok) throw new Error('The product image links could not be saved.')
      }
      if (uploadedPrimaryId) await fetch(`/api/v1/admin/kits/products/${product.id}/images/${uploadedPrimaryId}`, { method: 'PATCH', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ isPrimary: true }) })
      onSaved()
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'The kit could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  async function removeExistingImage(imageId: number) {
    try {
      const response = await fetch(`/api/v1/admin/kits/products/${product.id}/images/${imageId}`, { method: 'DELETE', credentials: 'include' })
      if (!response.ok) throw new Error('The image could not be removed.')
      setExistingImages((current) => current.filter((image) => image.id !== imageId))
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'The image could not be removed.') }
  }

  return <form className="kits-admin-product-form" onSubmit={(event) => void submit(event)}>
    <div className="kits-admin-form-heading"><div><span>EDIT FOOTBALL KIT</span><h2>{product.name}</h2></div><button type="button" onClick={onCancel}>Close</button></div>
    {error && <KitsAdminError message={error} />}
    <div className="kits-admin-form-grid">
      <label>Product name * (team name)<select name="teamId" required value={selectedTeamId} onChange={(event) => { const teamId = Number(event.target.value); setSelectedTeamId(teamId); const team = options.teams.find((item) => item.id === teamId); if (team) setSelectedLeagueId(team.leagueId) }}><option value="0">Select team</option>{options.teams.filter((team) => !selectedLeagueId || team.leagueId === selectedLeagueId).map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label>
      <label>Season (optional)<input name="season" defaultValue={product.season ?? ''} /></label>
      <label>Selling price * (KSh)<input name="price" required defaultValue={product.salePrice ?? product.price} /></label>
      <label>Previous price (KSh)<input name="salePrice" defaultValue={product.salePrice ? product.price : ''} /></label>
      <label>Category<select name="categoryId" defaultValue={product.categoryId ?? ''}><option value="">Uncategorised</option>{categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>League *<select name="leagueId" required value={selectedLeagueId} onChange={(event) => { setSelectedLeagueId(Number(event.target.value)); setSelectedTeamId(0) }}><option value="0">Select league</option>{options.leagues.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>Kit classification<select name="jerseyCategoryId" defaultValue={product.jerseyCategoryId ?? ''}><option value="">Not set</option>{options.jerseyCategories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label className="kits-admin-form-wide">Description *<textarea name="description" required minLength={5} rows={4} defaultValue={product.description ?? ''} /></label>
    </div>
    <section className="kits-admin-image-section kits-admin-form-wide"><div className="kits-admin-image-section-heading"><strong>Product images *</strong><small>Keep existing images, add a link or upload replacements, then select one main image.</small></div>
      {existingImages.length > 0 && <div className="kits-admin-image-list">{existingImages.map((image) => <article key={image.id}><img src={image.imageUrl} alt="Existing product" /><label><input type="radio" checked={primaryImage === `existing-${image.id}`} onChange={() => setPrimaryImage(`existing-${image.id}`)} />Main image</label><button type="button" onClick={() => void removeExistingImage(image.id)}>Remove</button></article>)}</div>}
      <div className="kits-admin-image-options">
        <div className="kits-admin-image-option"><strong>Image links</strong>{imageLinks.map((link, index) => <div className="kits-admin-image-link-row" key={index}><input type="url" value={link} onChange={(event) => setImageLinks((current) => current.map((item, itemIndex) => itemIndex === index ? event.target.value : item))} placeholder="https://example.com/kit.jpg" /><label><input type="radio" name="edit-main-image-link" checked={primaryImage === 'link' && mainLinkIndex === index} disabled={!/^https:\/\//i.test(link)} onChange={() => { setMainLinkIndex(index); setPrimaryImage('link') }} />Main</label><button type="button" onClick={() => setImageLinks((current) => current.length === 1 ? [''] : current.filter((_, itemIndex) => itemIndex !== index))}>Remove</button></div>)}<button type="button" className="kits-admin-action-chip" onClick={() => setImageLinks((current) => [...current, ''])}>Add another link</button></div>
        <label className="kits-admin-image-option"><strong>Upload replacements</strong><input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => { const selected = Array.from(event.target.files ?? []); setNewFiles(selected); Promise.all(selected.map((file) => new Promise<string>((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.readAsDataURL(file) }))).then(setNewFilePreviews).catch(() => setNewFilePreviews([])) }} /><small>JPEG, PNG or WEBP</small></label>
      </div>
    </section>
    {newFiles.length > 0 && <div className="kits-admin-image-list">{newFiles.map((file, index) => <article key={`${file.name}-${index}`}>{newFilePreviews[index] ? <img src={newFilePreviews[index]} alt={file.name} /> : <div className="kits-admin-image-empty"><small>{file.name}</small></div>}<label><input type="radio" checked={primaryImage === `new-${index}`} onChange={() => setPrimaryImage(`new-${index}`)} />Main image</label><button type="button" onClick={() => { setNewFiles((current) => current.filter((_, itemIndex) => itemIndex !== index)); setNewFilePreviews((current) => current.filter((_, itemIndex) => itemIndex !== index)) }}>Remove</button></article>)}</div>}
    <div className="kits-admin-size-grid"><span>Available sizes and stock</span>{['S', 'M', 'L', 'XL', 'XXL'].map((size) => { const variant = product.variants?.find((item) => item.size === size); return <label key={size}>{size}<input name={`stock-${size}`} type="number" min="0" max="100000" defaultValue={variant?.stock ?? 0} /><small>Quantity</small></label> })}</div>
    <div className="kits-admin-form-options"><label><input name="published" type="checkbox" defaultChecked={product.published} />Published</label><label><input name="featured" type="checkbox" defaultChecked={product.featured} />Featured kit</label><label><input name="newArrival" type="checkbox" defaultChecked={product.newArrival} />New arrival</label><label><input name="addToCart" type="checkbox" defaultChecked={product.addToCartEnabled} />Add to Cart</label><label><input name="buyNow" type="checkbox" defaultChecked={product.buyNowEnabled} />Buy Now</label><label><input name="whatsapp" type="checkbox" defaultChecked={product.whatsappEnabled} />WhatsApp</label></div>
    <button className="kits-admin-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save kit changes'}</button>
  </form>
}

function KitsAdminEditPage({ productId }: { productId: number }) {
  const navigate = useNavigate()
  const [product, setProduct] = useState<ProductRecord | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    kitsAdminRequest<ProductRecord[]>('/api/v1/admin/products')
      .then((products) => { if (active) setProduct(products.find((item) => item.id === productId) ?? null) })
      .catch((issue) => { if (active) setError(issue instanceof Error ? issue.message : 'The kit could not be loaded.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [productId])

  if (loading) return <div className="kits-admin-loading">Loading kit…</div>
  if (error) return <KitsAdminError message={error} />
  if (!product) return <section className="kits-admin-section"><KitsAdminError message="The kit could not be found." /></section>

  return <section className="kits-admin-section">
    <div className="kits-admin-form-heading"><div><span>EDIT FOOTBALL KIT</span><h2>{product.name}</h2></div><button type="button" onClick={() => navigate('/kits-admin/dashboard?module=products')}>Back to football kits</button></div>
    <KitsAdminProductEditForm product={product} onSaved={() => navigate('/kits-admin/dashboard?module=products')} onCancel={() => navigate('/kits-admin/dashboard?module=products')} />
  </section>
}

function KitsAdminImageUpload({ product, onUploaded, onCancel }: { product: ProductRecord; onUploaded: () => void; onCancel: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const form = new FormData(event.currentTarget)
    const file = form.get('file') as File | null
    if (!file || file.size === 0) {
      setError('Choose an image file.')
      setBusy(false)
      return
    }
    try {
      const response = await fetch(`/api/v1/admin/kits/products/${product.id}/images`, {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/octet-stream', 'X-Image-Alt': String(form.get('altText')).trim() }, body: await file.arrayBuffer(),
      })
      const payload = await response.json().catch(() => ({})) as ApiPayload<{ id: number }>
      if (!response.ok || !payload.data) throw new Error(payload.error?.message ?? 'Image upload failed.')
      onUploaded()
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Image upload failed.')
    } finally {
      setBusy(false)
    }
  }
  return <form className="kits-admin-product-form" onSubmit={(event) => void submit(event)}><div className="kits-admin-form-heading"><div><span>PRODUCT IMAGE</span><h2>Upload image for {product.name}</h2></div><button type="button" onClick={onCancel}>Close</button></div>{error && <KitsAdminError message={error} />}<div className="kits-admin-form-grid"><label>Image file<input name="file" type="file" accept="image/jpeg,image/png,image/webp" required /></label><label>Descriptive alt text<input name="altText" required minLength={2} maxLength={240} /></label></div><button className="kits-admin-primary" type="submit" disabled={busy}>{busy ? 'Uploading…' : 'Upload product image'}</button></form>
}

function ProductsModule() {
  const [products, setProducts] = useState<ProductRecord[]>([])
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [uploadingProduct, setUploadingProduct] = useState<ProductRecord | null>(null)

  async function loadProducts() {
    setLoading(true)
    setError('')
    try {
      setProducts(await kitsAdminRequest<ProductRecord[]>('/api/v1/admin/products'))
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Products are unavailable.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void loadProducts() }, [])

  async function togglePublished(product: ProductRecord) {
    setError('')
    try {
      await kitsAdminRequest<{ id: number }>(`/api/v1/admin/products/${product.id}`, {
        method: 'PATCH', body: JSON.stringify({ published: !product.published }),
      })
      await loadProducts()
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Product status could not be changed.')
    }
  }

  async function deleteProduct(product: ProductRecord) {
    if (!window.confirm(`Delete ${product.name}? This removes the kit, its images and stock variants.`)) return
    setError('')
    try {
      await kitsAdminRequest<{ id: number }>(`/api/v1/admin/products/${product.id}`, { method: 'DELETE' })
      setProducts((current) => current.filter((item) => item.id !== product.id))
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'The kit could not be deleted.')
    }
  }

  const filtered = products.filter((product) => `${product.name} ${product.team?.name ?? ''} ${product.league?.name ?? ''}`.toLowerCase().includes(query.toLowerCase()))
  if (loading) return <div className="kits-admin-section"><div className="kits-admin-section-heading"><div><span>CATALOGUE CONTROL</span><h1>Football kits</h1></div></div></div>
  return <section className="kits-admin-section">
    <div className="kits-admin-section-heading"><div><span>CATALOGUE CONTROL</span><h1>Football kits</h1><p>Create, search, publish, and manage the products shown on `/kits`.</p></div><button className="kits-admin-primary" type="button" onClick={() => setShowForm(true)}>Create new kit</button></div>
    {showForm && <KitsAdminProductForm onCreated={() => { setShowForm(false); void loadProducts() }} onCancel={() => setShowForm(false)} />}
    {uploadingProduct && <KitsAdminImageUpload product={uploadingProduct} onUploaded={() => { setUploadingProduct(null); void loadProducts() }} onCancel={() => setUploadingProduct(null)} />}
    {error && <KitsAdminError message={error} />}
    <div className="kits-admin-toolbar"><label><Search size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search team, league or category" /></label><span>{filtered.length} products</span></div>
    <div className="kits-admin-table-wrap"><table className="kits-admin-table"><thead><tr><th>Kit</th><th>Club / league</th><th>Price</th><th>Stock</th><th>Status</th><th>Action</th></tr></thead><tbody>{filtered.map((product) => {
      const stock = product.variants?.reduce((sum, variant) => sum + variant.stock, 0) ?? 0
      return <tr key={product.id}><td><strong>{product.name}</strong><small>{product.season ?? 'Season not set'}</small></td><td>{product.team?.name ?? '—'}<small>{product.league?.name ?? 'League not set'}</small></td><td>KSh {Number(product.salePrice ?? product.price).toLocaleString('en-KE')}</td><td>{stock}</td><td><span className={product.published ? 'kits-admin-status is-live' : 'kits-admin-status'}>{product.published ? 'Published' : 'Draft'}</span></td><td><div className="kits-admin-row-actions"><button className="kits-admin-table-action" type="button" onClick={() => window.open(`/kits-admin/dashboard?module=products&edit=${product.id}`, '_blank', 'noopener,noreferrer')}>Edit</button><button className="kits-admin-table-action" type="button" onClick={() => setUploadingProduct(product)}>Upload image</button><button className="kits-admin-table-action" type="button" onClick={() => void togglePublished(product)}>{product.published ? 'Unpublish' : 'Publish'}</button><button className="kits-admin-table-action kits-admin-delete-action" type="button" onClick={() => void deleteProduct(product)}>Delete kit</button></div></td></tr>
    })}</tbody></table></div>
  </section>
}

function displayValue(value: unknown) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'object') return JSON.stringify(value)
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  return String(value)
}

function KitsAdminTable({ rows, columns }: { rows: Record<string, unknown>[]; columns: { key: string; label: string }[] }) {
  return <div className="kits-admin-table-wrap"><table className="kits-admin-table"><thead><tr>{columns.map((column) => <th key={column.key}>{column.label}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={index}>{columns.map((column) => <td key={column.key}>{displayValue(row[column.key])}</td>)}</tr>)}</tbody></table></div>
}

function ApiTableModule({ path, eyebrow, title, description, columns }: { path: string; eyebrow: string; title: string; description: string; columns: { key: string; label: string }[] }) {
  const [rows, setRows] = useState<Record<string, unknown>[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let active = true
    kitsAdminRequest<Record<string, unknown>[]>(path)
      .then((data) => { if (active) setRows(data) })
      .catch((issue) => { if (active) setError(issue instanceof Error ? issue.message : 'Records are unavailable.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [path])
  return <section className="kits-admin-section"><div className="kits-admin-section-heading"><div><span>{eyebrow}</span><h1>{title}</h1><p>{description}</p></div></div>{loading ? <div className="kits-admin-loading">Loading records…</div> : error ? <KitsAdminError message={error} /> : rows.length ? <KitsAdminTable rows={rows} columns={columns} /> : <div className="kits-admin-empty"><Package size={28} /><strong>No records yet</strong><span>New records will appear here when they are created.</span></div>}</section>
}

function InventoryModule() {
  const [products, setProducts] = useState<ProductRecord[]>([])
  const [movements, setMovements] = useState<Record<string, unknown>[]>([])
  const [productId, setProductId] = useState(0)
  const [variantId, setVariantId] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const selectedProduct = products.find((product) => product.id === productId)

  async function load() {
    setLoading(true)
    setError('')
    try {
      const [productRows, movementRows] = await Promise.all([
        kitsAdminRequest<ProductRecord[]>('/api/v1/admin/products'),
        kitsAdminRequest<Record<string, unknown>[]>('/api/v1/admin/inventory/movements'),
      ])
      setProducts(productRows)
      setMovements(movementRows)
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Inventory records are unavailable.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  async function adjust(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')
    const form = new FormData(event.currentTarget)
    try {
      await kitsAdminRequest<{ id: number }>(`/api/v1/admin/products/${productId}/variants/${variantId}/stock`, {
        method: 'POST', body: JSON.stringify({ delta: Number(form.get('delta')), note: String(form.get('note') ?? '').trim() || undefined }),
      })
      setNotice('Stock adjustment recorded.')
      event.currentTarget.reset()
      await load()
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Stock could not be adjusted.')
    }
  }

  return <section className="kits-admin-section"><div className="kits-admin-section-heading"><div><span>STOCK CONTROL</span><h1>Inventory</h1><p>Adjust size-specific stock and review every movement.</p></div></div>
    {error && <KitsAdminError message={error} />}{notice && <div className="kits-admin-notice" role="status">{notice}</div>}
    <form className="kits-admin-inline-form" onSubmit={(event) => void adjust(event)}>
      <label>Product<select required value={productId} onChange={(event) => { setProductId(Number(event.target.value)); setVariantId(0) }}><option value="0">Select product</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select></label>
      <label>Size<select required value={variantId} onChange={(event) => setVariantId(Number(event.target.value))}><option value="0">Select size</option>{selectedProduct?.variants?.map((variant) => <option key={variant.id} value={variant.id}>{variant.size} · stock {variant.stock}</option>)}</select></label>
      <label>Quantity change<input name="delta" required type="number" min="-100000" max="100000" /></label>
      <label>Reason<input name="note" maxLength={500} placeholder="Restock, damage, correction…" /></label>
      <button className="kits-admin-primary" type="submit" disabled={!productId || !variantId}>Record adjustment</button>
    </form>
    {loading ? <div className="kits-admin-loading">Loading inventory…</div> : <><div className="kits-admin-inventory-summary"><article><span>Total products</span><strong>{products.length}</strong></article><article><span>Total stock</span><strong>{products.reduce((sum, product) => sum + (product.variants?.reduce((stock, variant) => stock + variant.stock, 0) ?? 0), 0)}</strong></article><article><span>Low stock products</span><strong>{products.filter((product) => (product.variants?.reduce((stock, variant) => stock + variant.stock, 0) ?? 0) > 0 && (product.variants?.reduce((stock, variant) => stock + variant.stock, 0) ?? 0) <= 10).length}</strong></article><article><span>Out of stock</span><strong>{products.filter((product) => (product.variants?.reduce((stock, variant) => stock + variant.stock, 0) ?? 0) === 0).length}</strong></article></div><div className="kits-admin-inventory-grid">{products.map((product) => { const total = product.variants?.reduce((sum, variant) => sum + variant.stock, 0) ?? 0; return <article className="kits-admin-inventory-card" key={product.id}><div className="kits-admin-inventory-card-heading"><div><strong>{product.name}</strong><small>{product.season ?? 'Season not set'}</small></div><span className={total > 0 ? 'is-in-stock' : 'is-out-of-stock'}>{total > 0 ? 'In stock' : 'Out of stock'}</span></div><div className="kits-admin-stock-sizes">{product.variants?.map((variant) => <button type="button" key={variant.id} className={variant.stock === 0 ? 'is-zero' : ''} onClick={() => { setProductId(product.id); setVariantId(variant.id); window.scrollTo({ top: 0, behavior: 'smooth' }) }}><strong>{variant.size}</strong><span>{variant.stock}</span></button>)}</div><div className="kits-admin-inventory-total"><span>Total stock</span><strong>{total}</strong></div></article> })}</div><div className="kits-admin-movement-panel"><div className="kits-admin-movement-heading"><div><span>RECENT ACTIVITY</span><h2>Stock movements</h2></div><small>{movements.length} records</small></div>{movements.length ? <div className="kits-admin-movement-list">{movements.slice(0, 40).map((movement, index) => { const change = Number(movement.quantityChange ?? 0); const date = movement.createdAt ? new Date(String(movement.createdAt)).toLocaleString() : 'Date unavailable'; return <article key={String(movement.id ?? index)}><div className="kits-admin-movement-product"><strong>{displayValue(movement.productName)}</strong><small>{displayValue(movement.size)} · {displayValue(movement.sku)}</small></div><span className={change >= 0 ? 'is-positive' : 'is-negative'}>{change >= 0 ? '+' : ''}{change}</span><div className="kits-admin-movement-meta"><strong>{displayValue(movement.movementType)}</strong><small>{displayValue(movement.note)} · {date}</small></div></article> })}</div> : <div className="kits-admin-empty"><strong>No movements yet</strong></div>}</div></>}
  </section>
}

function OrdersModule() {
  const [orders, setOrders] = useState<Record<string, unknown>[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  async function load() {
    setLoading(true)
    setError('')
    try { setOrders(await kitsAdminRequest<Record<string, unknown>[]>('/api/v1/admin/guest-orders')) }
    catch (issue) { setError(issue instanceof Error ? issue.message : 'Orders are unavailable.') }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])
  async function updateStatus(id: number, status: string) {
    try {
      await kitsAdminRequest<{ id: number }>(`/api/v1/admin/orders/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) })
      await load()
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Order status could not be changed.') }
  }
  return <section className="kits-admin-section"><div className="kits-admin-section-heading"><div><span>GUEST ORDER WORKFLOW</span><h1>Orders</h1><p>Review customer details, payment state, products and delivery information.</p></div></div>{error && <KitsAdminError message={error} />}{loading ? <div className="kits-admin-loading">Loading orders…</div> : <div className="kits-admin-table-wrap"><table className="kits-admin-table"><thead><tr><th>Order</th><th>Customer</th><th>Phone</th><th>Total</th><th>Payment</th><th>Status</th><th>Update</th></tr></thead><tbody>{orders.map((order) => {
    const payment = order.payment as Record<string, unknown> | null
    return <tr key={String(order.id)}><td><strong>{displayValue(order.orderNumber)}</strong><small>{displayValue(order.createdAt)}</small></td><td>{displayValue(order.customerName)}<small>{displayValue(order.customerEmail)}</small></td><td>{displayValue(order.customerPhone)}</td><td>KSh {Number(order.total ?? 0).toLocaleString('en-KE')}</td><td>{displayValue(payment?.status ?? 'No payment')}</td><td>{displayValue(order.status)}</td><td><select className="kits-admin-table-select" defaultValue="" onChange={(event) => event.target.value && void updateStatus(Number(order.id), event.target.value)}><option value="" disabled>Choose</option><option value="processing">Processing</option><option value="dispatched">Dispatched</option><option value="delivered">Delivered</option><option value="cancelled">Cancelled</option></select></td></tr>
  })}</tbody></table></div>}</section>
}

function PaymentsModule() {
  return <ApiTableModule path="/api/v1/admin/payments" eyebrow="M-PESA RECONCILIATION" title="Payments" description="Successful M-Pesa payments only." columns={[{ key: 'orderNumber', label: 'Order' }, { key: 'providerReceipt', label: 'Receipt' }, { key: 'payerPhone', label: 'Phone' }, { key: 'amount', label: 'Amount' }, { key: 'status', label: 'Status' }, { key: 'transactionAt', label: 'Transaction date' }, { key: 'verificationMessage', label: 'Verification' }]} />
}

function CustomersModule() {
  const [rows, setRows] = useState<Record<string, unknown>[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let active = true
    Promise.all([
      kitsAdminRequest<Record<string, unknown>[]>('/api/v1/admin/customers'),
      kitsAdminRequest<Record<string, unknown>[]>('/api/v1/admin/guest-orders'),
    ]).then(([registered, guest]) => {
      if (!active) return
      const guestCustomers = guest.map((order) => ({ id: `guest-${order.id}`, fullName: order.customerName, phone: order.customerPhone, email: order.customerEmail, source: 'Guest order', orderNumber: order.orderNumber, total: order.total }))
      setRows([...registered.map((row) => ({ ...row, source: 'Registered' })), ...guestCustomers])
    }).catch((issue) => { if (active) setError(issue instanceof Error ? issue.message : 'Customer records are unavailable.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])
  return <section className="kits-admin-section"><div className="kits-admin-section-heading"><div><span>CUSTOMER DIRECTORY</span><h1>Guest customers</h1><p>Guest records are derived from real orders and normalized phone data.</p></div></div>{loading ? <div className="kits-admin-loading">Loading customers…</div> : error ? <KitsAdminError message={error} /> : <KitsAdminTable rows={rows} columns={[{ key: 'fullName', label: 'Name' }, { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email' }, { key: 'source', label: 'Source' }, { key: 'orderNumber', label: 'Latest order' }, { key: 'total', label: 'Order total' }]} />}</section>
}

function CategoriesModule() {
  const [rows, setRows] = useState<CategoryRecord[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  async function load() {
    setLoading(true)
    setError('')
    try { setRows(await kitsAdminRequest<CategoryRecord[]>('/api/v1/admin/categories')) }
    catch (issue) { setError(issue instanceof Error ? issue.message : 'Categories are unavailable.') }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    try {
      await kitsAdminRequest<{ id: number }>('/api/v1/admin/categories', { method: 'POST', body: JSON.stringify({ name: String(form.get('name')).trim(), slug: String(form.get('slug')).trim(), sortOrder: Number(form.get('sortOrder') ?? 0), active: form.get('active') === 'on' }) })
      event.currentTarget.reset()
      await load()
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Category could not be created.') }
  }
  return <section className="kits-admin-section"><div className="kits-admin-section-heading"><div><span>CATALOGUE TAXONOMY</span><h1>Categories</h1><p>Create and activate football-kit categories.</p></div></div>
    {error && <KitsAdminError message={error} />}
    <form className="kits-admin-inline-form" onSubmit={(event) => void create(event)}><label>Name<input name="name" required /></label><label>Slug<input name="slug" required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" /></label><label>Sort order<input name="sortOrder" type="number" min="0" defaultValue="0" /></label><label className="kits-admin-checkbox"><input name="active" type="checkbox" defaultChecked />Active</label><button className="kits-admin-primary" type="submit">Create category</button></form>
    {loading ? <div className="kits-admin-loading">Loading categories…</div> : <KitsAdminTable rows={rows as unknown as Record<string, unknown>[]} columns={[{ key: 'name', label: 'Category' }, { key: 'slug', label: 'Slug' }, { key: 'sortOrder', label: 'Order' }, { key: 'active', label: 'Active' }]} />}

  </section>
}

function LeaguesModule() {
  const [options, setOptions] = useState<CatalogueOptions>({ leagues: [], teams: [], jerseyCategories: [] })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  async function load() {
    setLoading(true)
    setError('')
    try { setOptions(await kitsAdminRequest<CatalogueOptions>('/api/v1/admin/catalogue-options')) }
    catch (issue) { setError(issue instanceof Error ? issue.message : 'Leagues are unavailable.') }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    try {
      await kitsAdminRequest<{ id: number }>('/api/v1/admin/leagues', { method: 'POST', body: JSON.stringify({ name: String(form.get('name')).trim(), slug: String(form.get('slug')).trim(), country: String(form.get('country')).trim(), countryCode: String(form.get('countryCode')).trim().toUpperCase(), season: String(form.get('season')).trim(), sortOrder: Number(form.get('sortOrder') ?? 0), active: form.get('active') === 'on' }) })
      event.currentTarget.reset()
      await load()
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'League could not be created.') }
  }
  return <section className="kits-admin-section"><div className="kits-admin-section-heading"><div><span>COMPETITION DIRECTORY</span><h1>Leagues</h1><p>Create leagues and competitions used by football kits.</p></div></div>{error && <KitsAdminError message={error} />}
    <form className="kits-admin-inline-form" onSubmit={(event) => void create(event)}><label>Name<input name="name" required /></label><label>Slug<input name="slug" required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" /></label><label>Country<input name="country" required /></label><label>Country code<input name="countryCode" required pattern="[A-Za-z]{2}" maxLength={2} /></label><label>Season<input name="season" required /></label><label>Sort order<input name="sortOrder" type="number" min="0" defaultValue="0" /></label><label className="kits-admin-checkbox"><input name="active" type="checkbox" defaultChecked />Active</label><button className="kits-admin-primary" type="submit">Create league</button></form>
    {loading ? <div className="kits-admin-loading">Loading leagues…</div> : <KitsAdminTable rows={options.leagues as unknown as Record<string, unknown>[]} columns={[{ key: 'name', label: 'League' }, { key: 'country', label: 'Country' }, { key: 'season', label: 'Season' }, { key: 'active', label: 'Active' }]} />}
  </section>
}

function ClubsModule() {
  const [options, setOptions] = useState<CatalogueOptions>({ leagues: [], teams: [], jerseyCategories: [] })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  async function load() {
    setLoading(true)
    setError('')
    try { setOptions(await kitsAdminRequest<CatalogueOptions>('/api/v1/admin/catalogue-options')) }
    catch (issue) { setError(issue instanceof Error ? issue.message : 'Clubs are unavailable.') }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const leagueId = Number(form.get('leagueId'))
    try {
      await kitsAdminRequest<{ id: number }>(`/api/v1/admin/leagues/${leagueId}/teams`, { method: 'POST', body: JSON.stringify({ name: String(form.get('name')).trim(), slug: String(form.get('slug')).trim(), sortOrder: Number(form.get('sortOrder') ?? 0), active: form.get('active') === 'on' }) })
      event.currentTarget.reset()
      await load()
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Club could not be created.') }
  }
  return <section className="kits-admin-section"><div className="kits-admin-section-heading"><div><span>CLUB DIRECTORY</span><h1>Clubs</h1><p>Create clubs and connect them to a league.</p></div></div>{error && <KitsAdminError message={error} />}
    <form className="kits-admin-inline-form" onSubmit={(event) => void create(event)}><label>League<select name="leagueId" required><option value="">Select league</option>{options.leagues.map((league) => <option key={league.id} value={league.id}>{league.name}</option>)}</select></label><label>Club name<input name="name" required /></label><label>Slug<input name="slug" required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" /></label><label>Sort order<input name="sortOrder" type="number" min="0" defaultValue="0" /></label><label className="kits-admin-checkbox"><input name="active" type="checkbox" defaultChecked />Active</label><button className="kits-admin-primary" type="submit">Create club</button></form>
    {loading ? <div className="kits-admin-loading">Loading clubs…</div> : <KitsAdminTable rows={options.teams as unknown as Record<string, unknown>[]} columns={[{ key: 'name', label: 'Club' }, { key: 'slug', label: 'Slug' }, { key: 'leagueId', label: 'League ID' }, { key: 'active', label: 'Active' }]} />}
  </section>
}

function DeliveryModule() {
  const [zones, setZones] = useState<DeliveryZoneRecord[]>([])
  const [locationName, setLocationName] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  async function load() {
    setLoading(true)
    setError('')
    try { setZones(await kitsAdminRequest<DeliveryZoneRecord[]>('/api/v1/admin/delivery/zones')) }
    catch (issue) { setError(issue instanceof Error ? issue.message : 'Delivery zones are unavailable.') }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const name = locationName.trim()
    if (!name) return
    try {
      await kitsAdminRequest<{ id: number }>('/api/v1/admin/delivery/zones', { method: 'POST', body: JSON.stringify({ name, fee: '0.00', active: formData.get('active') === 'on' }) })
      setLocationName('')
      await load()
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Delivery zone could not be created.') }
  }
  async function toggle(zone: DeliveryZoneRecord) {
    try {
      await kitsAdminRequest<{ id: number }>(`/api/v1/admin/delivery/zones/${zone.id}`, { method: 'PATCH', body: JSON.stringify({ active: !zone.active }) })
      await load()
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Delivery zone status could not be changed.') }
  }
  return <section className="kits-admin-section"><div className="kits-admin-section-heading"><div><span>DELIVERY CONFIGURATION</span><h1>Delivery locations</h1><p>Manage the listed locations used by `/kits` checkout.</p></div></div>{error && <KitsAdminError message={error} />}
    <form className="kits-admin-inline-form" onSubmit={(event) => void create(event)}><label>Location name<input name="name" value={locationName} onChange={(event) => setLocationName(event.target.value)} required /></label><label className="kits-admin-checkbox"><input name="active" type="checkbox" defaultChecked />Active</label><button className="kits-admin-primary" type="submit">Create location</button></form>
    {loading ? <div className="kits-admin-loading">Loading locations…</div> : <KitsAdminTable rows={zones as unknown as Record<string, unknown>[]} columns={[{ key: 'name', label: 'Location' }, { key: 'active', label: 'Active' }]} />}
    {!loading && zones.map((zone) => <button className="kits-admin-action-chip" type="button" key={zone.id} onClick={() => void toggle(zone)}>{zone.active ? 'Deactivate' : 'Activate'} {zone.name}</button>)}
  </section>
}

function PromotionsModule() {
  const [coupons, setCoupons] = useState<CouponRecord[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  async function load() {
    setLoading(true)
    setError('')
    try { setCoupons(await kitsAdminRequest<CouponRecord[]>('/api/v1/admin/marketing/coupons')) }
    catch (issue) { setError(issue instanceof Error ? issue.message : 'Coupons are unavailable.') }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    try {
      await kitsAdminRequest<{ id: number }>('/api/v1/admin/marketing/coupons', { method: 'POST', body: JSON.stringify({ code: String(form.get('code')).trim(), discountType: String(form.get('discountType')), value: String(form.get('value')).trim(), minimumSubtotal: String(form.get('minimumSubtotal') ?? '0').trim(), maxRedemptions: Number(form.get('maxRedemptions') ?? 0) || null, startsAt: String(form.get('startsAt') ?? '').trim() || null, endsAt: String(form.get('endsAt') ?? '').trim() || null }) })
      event.currentTarget.reset()
      await load()
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Coupon could not be created.') }
  }
  async function toggle(coupon: CouponRecord) {
    try {
      await kitsAdminRequest<{ updated: boolean }>(`/api/v1/admin/marketing/coupons/${coupon.id}`, { method: 'PATCH', body: JSON.stringify({ active: !coupon.active }) })
      await load()
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Coupon status could not be changed.') }
  }
  return <section className="kits-admin-section"><div className="kits-admin-section-heading"><div><span>PROMOTION CONTROL</span><h1>Coupons</h1><p>Create discount codes with backend-validated values and dates.</p></div></div>{error && <KitsAdminError message={error} />}
    <form className="kits-admin-inline-form" onSubmit={(event) => void create(event)}><label>Code<input name="code" required pattern="[A-Za-z0-9_-]+" /></label><label>Discount type<select name="discountType"><option value="percent">Percent</option><option value="fixed">Fixed amount</option></select></label><label>Value<input name="value" required inputMode="decimal" /></label><label>Minimum subtotal<input name="minimumSubtotal" defaultValue="0" inputMode="decimal" /></label><label>Maximum uses<input name="maxRedemptions" type="number" min="1" /></label><label>Starts at<input name="startsAt" type="datetime-local" /></label><label>Ends at<input name="endsAt" type="datetime-local" /></label><button className="kits-admin-primary" type="submit">Create coupon</button></form>
    {loading ? <div className="kits-admin-loading">Loading coupons…</div> : <KitsAdminTable rows={coupons as unknown as Record<string, unknown>[]} columns={[{ key: 'code', label: 'Code' }, { key: 'discountType', label: 'Type' }, { key: 'value', label: 'Value' }, { key: 'minimumSubtotal', label: 'Minimum' }, { key: 'maxRedemptions', label: 'Uses' }, { key: 'active', label: 'Active' }]} />}
    {!loading && coupons.map((coupon) => <button className="kits-admin-action-chip" type="button" key={coupon.id} onClick={() => void toggle(coupon)}>{coupon.active ? 'Deactivate' : 'Activate'} {coupon.code}</button>)}
  </section>
}

function SupportModule() {
  const [rows, setRows] = useState<Record<string, unknown>[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  async function load() {
    setLoading(true)
    setError('')
    try { setRows(await kitsAdminRequest<Record<string, unknown>[]>('/api/v1/admin/support')) }
    catch (issue) { setError(issue instanceof Error ? issue.message : 'Support requests are unavailable.') }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])
  async function update(id: number, status: string, responseText: string) {
    try {
      await kitsAdminRequest<{ id: number }>(`/api/v1/admin/support/${id}`, { method: 'PATCH', body: JSON.stringify({ status, adminResponse: responseText || null }) })
      await load()
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Support request could not be updated.') }
  }
  return <section className="kits-admin-section"><div className="kits-admin-section-heading"><div><span>CUSTOMER SUPPORT</span><h1>Support requests</h1><p>Update customer requests and add an administrator response.</p></div></div>{error && <KitsAdminError message={error} />}{loading ? <div className="kits-admin-loading">Loading support requests…</div> : <div className="kits-admin-table-wrap"><table className="kits-admin-table"><thead><tr><th>Customer</th><th>Category</th><th>Subject</th><th>Message</th><th>Status</th><th>Action</th></tr></thead><tbody>{rows.map((row) => <tr key={String(row.id)}><td>{displayValue(row.customerName)}<small>{displayValue(row.customerEmail)}</small></td><td>{displayValue(row.category)}</td><td>{displayValue(row.subject)}</td><td>{displayValue(row.message)}</td><td>{displayValue(row.status)}</td><td><select className="kits-admin-table-select" defaultValue="" onChange={(event) => event.target.value && void update(Number(row.id), event.target.value, String(row.adminResponse ?? ''))}><option value="" disabled>Update</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select></td></tr>)}</tbody></table></div>}</section>
}

function ReportsModule() {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [report, setReport] = useState<Record<string, unknown> | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  async function load() {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams()
      if (from) params.set('from', from)
      if (to) params.set('to', to)
      setReport(await kitsAdminRequest<Record<string, unknown>>(`/api/v1/admin/reports/financial${params.size ? `?${params}` : ''}`))
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Reports are unavailable.') }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])
  function exportCsv() {
    if (!report) return
    const rows = Object.entries(report).map(([key, value]) => [key, displayValue(value)])
    const csv = [['Metric', 'Value'], ...rows].map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'kits-admin-financial-report.csv'
    link.click()
    URL.revokeObjectURL(url)
  }
  return <section className="kits-admin-section"><div className="kits-admin-section-heading"><div><span>FINANCIAL REPORTS</span><h1>Reports</h1><p>Generate backend-calculated sales, payment, cost, and expense reports.</p></div><button className="kits-admin-primary" type="button" disabled={!report} onClick={exportCsv}>Export CSV</button></div>
    <div className="kits-admin-inline-form"><label>From<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label><label>To<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label><button className="kits-admin-primary" type="button" onClick={() => void load()} disabled={loading}>{loading ? 'Generating…' : 'Generate report'}</button></div>
    {error && <KitsAdminError message={error} />}{report && <div className="kits-admin-metrics">{Object.entries(report).map(([key, value]) => <article key={key}><span>{key.replace(/([A-Z])/g, ' $1')}</span><strong>{key.toLowerCase().includes('profit') ? displayValue(value) : `KSh ${Number(value ?? 0).toLocaleString('en-KE')}`}</strong></article>)}</div>}
  </section>
}

function NotificationsModule() {
  const [rows, setRows] = useState<NotificationRecord[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  async function load() {
    setLoading(true)
    setError('')
    try { setRows(await kitsAdminRequest<NotificationRecord[]>('/api/v1/admin/notifications')) }
    catch (issue) { setError(issue instanceof Error ? issue.message : 'Notifications are unavailable.') }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const audience = String(form.get('audience'))
    try {
      await kitsAdminRequest<{ id: number }>('/api/v1/admin/notifications', { method: 'POST', body: JSON.stringify({ title: String(form.get('title')).trim(), body: String(form.get('body')).trim(), href: String(form.get('href') ?? '').trim() || undefined, audience, customerId: audience === 'customer' ? Number(form.get('customerId')) : undefined }) })
      event.currentTarget.reset()
      await load()
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Notification could not be sent.') }
  }
  async function remove(id: number) {
    try {
      await kitsAdminRequest<{ id: number }>(`/api/v1/admin/notifications/${id}`, { method: 'DELETE' })
      await load()
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Notification could not be deleted.') }
  }
  return <section className="kits-admin-section"><div className="kits-admin-section-heading"><div><span>CUSTOMER COMMUNICATION</span><h1>Notifications</h1><p>Send announcements and remove announcement campaigns.</p></div></div>{error && <KitsAdminError message={error} />}
    <form className="kits-admin-inline-form" onSubmit={(event) => void create(event)}><label>Title<input name="title" required /></label><label>Audience<select name="audience"><option value="all">All customers</option><option value="customer">One customer</option></select></label><label>Customer ID<input name="customerId" type="number" min="1" /></label><label>Link<input name="href" placeholder="/kits" /></label><label className="kits-admin-form-wide">Message<textarea name="body" required rows={3} /></label><button className="kits-admin-primary" type="submit">Send notification</button></form>
    {loading ? <div className="kits-admin-loading">Loading notifications…</div> : <KitsAdminTable rows={rows as unknown as Record<string, unknown>[]} columns={[{ key: 'title', label: 'Title' }, { key: 'audienceType', label: 'Audience' }, { key: 'recipientCount', label: 'Recipients' }, { key: 'unreadCount', label: 'Unread' }, { key: 'createdAt', label: 'Created' }]} />}
    {!loading && rows.map((row) => <button className="kits-admin-action-chip" type="button" key={row.id} onClick={() => void remove(row.id)}>Delete {row.title}</button>)}
  </section>
}

function SettingsModule() {
  const [settings, setSettings] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let active = true
    kitsAdminRequest<Record<string, string>>('/api/v1/admin/settings')
      .then((data) => { if (active) setSettings(data) })
      .catch((issue) => { if (active) setError(issue instanceof Error ? issue.message : 'Settings are unavailable.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setNotice('')
    const form = new FormData(event.currentTarget)
    const body = Object.fromEntries([...form.entries()].filter(([, value]) => String(value).trim()).map(([key, value]) => [key, String(value).trim()]))
    try {
      await kitsAdminRequest<Record<string, string>>('/api/v1/admin/settings', { method: 'PATCH', body: JSON.stringify(body) })
      setNotice('Store settings saved.')
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Settings could not be saved.') }
  }
  if (loading) return <div className="kits-admin-loading">Loading store settings…</div>
  return <section className="kits-admin-section"><div className="kits-admin-section-heading"><div><span>STORE CONFIGURATION</span><h1>Settings</h1><p>Update store, contact, WhatsApp, and M-Pesa display settings.</p></div></div>{error && <KitsAdminError message={error} />}{notice && <div className="kits-admin-notice" role="status">{notice}</div>}
    <form className="kits-admin-product-form" onSubmit={(event) => void save(event)}><div className="kits-admin-form-grid">
      <label>Business name<input name="businessName" defaultValue={settings.businessName ?? ''} /></label><label>Tagline<input name="tagline" defaultValue={settings.tagline ?? ''} /></label>
      <label>Contact email<input name="contactEmail" type="email" defaultValue={settings.contactEmail ?? ''} /></label><label>Contact phone<input name="contactPhone" defaultValue={settings.contactPhone ?? ''} /></label>
      <label>WhatsApp number<input name="whatsappNumber" defaultValue={settings.whatsappNumber ?? ''} /></label><label>Instagram URL<input name="instagramUrl" type="url" defaultValue={settings.instagramUrl ?? ''} /></label>
      <label>Facebook URL<input name="facebookUrl" type="url" defaultValue={settings.facebookUrl ?? ''} /></label><label>X / Twitter URL<input name="xUrl" type="url" defaultValue={settings.xUrl ?? ''} /></label>
      <label>Dispatch town<input name="dispatchTown" defaultValue={settings.dispatchTown ?? ''} /></label><label>M-Pesa Till name<input name="mpesaTillName" defaultValue={settings.mpesaTillName ?? ''} /></label>
      <label>M-Pesa Till number<input name="mpesaTillNumber" defaultValue={settings.mpesaTillNumber ?? ''} /></label><label>M-Pesa mobile number<input name="mpesaMobileNumber" defaultValue={settings.mpesaMobileNumber ?? ''} /></label>
    </div><button className="kits-admin-primary" type="submit">Save settings</button></form>
  </section>
}

export function KitsAdminPortal() {
  const location = useLocation()
  const navigate = useNavigate()
  const moduleId = (new URLSearchParams(location.search).get('module') ?? 'overview') as ModuleId
  const activeModule = modules.some((item) => item.id === moduleId) ? moduleId : 'overview'
  const editProductId = Number(new URLSearchParams(location.search).get('edit') ?? 0) || null

  async function signOut() {
    await fetch('/api/v1/admin/logout', { method: 'POST', credentials: 'include' }).catch(() => undefined)
    navigate('/kits-admin/login', { replace: true })
  }

  return <main className="kits-admin-shell">
    <aside className="kits-admin-sidebar">
      <div className="kits-admin-brand"><span><img src="/matrix-logo.png" alt="MATRIX" /></span></div>
      <nav aria-label="Kits Admin modules">{modules.map((item) => {
        const Icon = item.icon
        return <button type="button" key={item.id} className={activeModule === item.id ? 'active' : ''} onClick={() => navigate(`/kits-admin/dashboard?module=${item.id}`)}><Icon size={18} /><span>{item.label}</span></button>
      })}</nav>
      <button className="kits-admin-signout" type="button" onClick={() => void signOut()}><LogOut size={18} />Sign out</button>
    </aside>
    <section className="kits-admin-main">
      <header className="kits-admin-topbar"><div><span>KITS MANAGEMENT WORKSPACE</span><strong>{modules.find((item) => item.id === activeModule)?.label}</strong></div></header>
      {editProductId && activeModule === 'products' ? <KitsAdminEditPage productId={editProductId} /> : activeModule === 'overview' ? <DashboardModule />
        : activeModule === 'products' ? <ProductsModule />
          : activeModule === 'inventory' ? <InventoryModule />
            : activeModule === 'orders' ? <OrdersModule />
              : activeModule === 'payments' ? <PaymentsModule />
                : activeModule === 'customers' ? <CustomersModule />
                  : activeModule === 'support' ? <SupportModule />
                    : activeModule === 'categories' ? <CategoriesModule />
                    : activeModule === 'leagues' ? <LeaguesModule />
                      : activeModule === 'clubs' ? <ClubsModule />
                        : activeModule === 'delivery' ? <DeliveryModule />
                          : activeModule === 'promotions' ? <PromotionsModule />
                            : activeModule === 'reports' ? <ReportsModule />
                              : activeModule === 'notifications' ? <NotificationsModule />
                                : activeModule === 'settings' ? <SettingsModule />
                                    : <section className="kits-admin-section"><div className="kits-admin-section-heading"><div><span>MODULE BUILD</span><h1>{modules.find((item) => item.id === activeModule)?.label}</h1><p>This dedicated Kits Admin module is being implemented next.</p></div></div><div className="kits-admin-empty"><Package size={28} /><strong>Module is ready for implementation</strong><span>The route, role, and backend API boundary are connected.</span></div></section>}
    </section>
  </main>
}
