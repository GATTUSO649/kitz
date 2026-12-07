import { useEffect, useState, type FormEvent } from 'react'
import { Activity, ArrowRight, Bell, Check, ExternalLink, FileText, LayoutDashboard, LogOut, Package, Pencil, Plus, ReceiptText, Search, ShieldCheck, Store, Trash2, UserRound, WalletCards, Wrench } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { marketplaceFetch } from './api'
import { SiteImage } from './SiteImages'

type Section = 'dashboard' | 'shop' | 'products' | 'finance' | 'agreement' | 'maintenance' | 'notifications' | 'account'
type SellerProfile = { id: string; email: string; sellerId: string; name: string; phone: string; whatsapp: string | null; countyCode: string; county: string; subcounty: string; town: string; area: string | null }
type Product = { id: string; reference: string; slug: string; title: string; description: string; condition: string; priceKes: number; negotiable: boolean; status: string; categoryId: string; category: string; subcategoryId: string | null; createdAt: string; publishedAt: string | null; imageUrl: string | null }
type Category = { id: string; name: string }
type Invoice = { id: string; invoiceReference: string; billingPeriod: string; dueAt: string; amountKes: number; paidKes: number; balanceKes: number; status: string; createdAt: string }
type Payment = { paymentReference: string; invoiceReference: string; billingPeriod: string; amountKes: number; paymentMethod: string; transactionCode: string | null; status: string; verifiedAt: string | null; receiptUrl: string | null }
type MaintenanceRequest = { id: string; requestReference: string; description: string; priority: string; status: string; assignedPersonnel: string | null; repairCostKes: number; resolutionNotes: string | null; createdAt: string }
type RentalNotification = { id: string; type: string; title: string; body: string; readAt: string | null; createdAt: string }
type RentalDashboard = {
  shop: { id: string; number: string; name: string; status: string; publicShop: { id: string; name: string; slug: string; status: string } | null }
  tenancy: { reference: string; status: string; startsAt: string; endsAt: string; monthlyRentKes: number; securityDepositKes: number }
  products: { total: number; active: number; drafts: number; unavailable: number; views: number }
  rent: { outstandingBalanceKes: number; nextDueAt: string | null; nextBillingPeriod: string | null }
  invoices: Pick<Invoice, 'invoiceReference' | 'billingPeriod' | 'dueAt' | 'amountKes' | 'balanceKes' | 'status'>[]
  recentPayments: { paymentReference: string; amountKes: number; status: string; createdAt: string }[]
  recentMaintenance: Pick<MaintenanceRequest, 'id' | 'requestReference' | 'status' | 'priority' | 'createdAt'>[]
}
type RentalShop = {
  physicalShop: { id: string; number: string; name: string; building: string; market: string; town: string; location: string; floor: string | null; sizeSqm: number | null; photographs: string[] }
  profile: { id: string; name: string; slug: string; description: string | null; status: string; logoUrl: string | null; coverUrl: string | null; category: string | null } | null
  tenancy: RentalDashboard['tenancy']
}
type Agreement = { tenancyReference: string; assignmentReference: string; shopNumber: string; shopName: string; startsAt: string; endsAt: string; monthlyRentKes: number; securityDepositKes: number; status: string; documentUrl: string | null }
type TenancyHistory = { assignmentReference: string; assignmentStatus: string; tenancyReference: string; tenancyStatus: string; startsAt: string; endsAt: string; monthlyRentKes: number; unitNumber: string; unitName: string }

const root = '/api/v1/marketplace/rental-seller'
const formatKes = (value: number) => `KSh ${new Intl.NumberFormat('en-KE').format(value)}`
const formatDate = (value: string | null | undefined) => value ? new Intl.DateTimeFormat('en-KE', { dateStyle: 'medium' }).format(new Date(value)) : 'Not recorded'
const sections: { id: Section; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'shop', label: 'My Shop', icon: Store },
  { id: 'products', label: 'My Products', icon: Package },
  { id: 'finance', label: 'Rental Payments', icon: WalletCards },
  { id: 'agreement', label: 'Rental Agreement', icon: FileText },
  { id: 'maintenance', label: 'Maintenance', icon: Wrench },
  { id: 'notifications', label: 'Notifications', icon: Bell },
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

export function RentalSellerPortalPage() {
  const navigate = useNavigate()
  const [section, setSection] = useState<Section>('dashboard')
  const [dashboard, setDashboard] = useState<RentalDashboard | null>(null)
  const [shop, setShop] = useState<RentalShop | null>(null)
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [payments, setPayments] = useState<Payment[]>([])
  const [agreement, setAgreement] = useState<Agreement | null>(null)
  const [tenancyHistory, setTenancyHistory] = useState<TenancyHistory[]>([])
  const [maintenance, setMaintenance] = useState<MaintenanceRequest[]>([])
  const [notifications, setNotifications] = useState<RentalNotification[]>([])
  const [seller, setSeller] = useState<SellerProfile | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [maintenanceDescription, setMaintenanceDescription] = useState('')
  const [maintenancePriority, setMaintenancePriority] = useState('normal')
  const [maintenancePhotos, setMaintenancePhotos] = useState('')
  const [passwords, setPasswords] = useState({ currentPassword: '', password: '', confirmPassword: '' })
  const [rentalPaymentPhone, setRentalPaymentPhone] = useState('')

  useEffect(() => {
    let active = true
    setError('')
    const load = async () => {
      try {
        if (section === 'dashboard') setDashboard(await rentalRequest<RentalDashboard>(`${root}/dashboard`))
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
        if (section === 'notifications') setNotifications(await rentalRequest<RentalNotification[]>(`${root}/notifications`))
        if (section === 'account') setSeller(await rentalRequest<SellerProfile>(`${root}/session`))
      } catch (issue) {
        if (!active) return
        const status = issue && typeof issue === 'object' && 'status' in issue ? issue.status : null
        if (status === 401) {
          navigate('/marketplace/shop-owner/login', { replace: true })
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
      navigate('/marketplace/shop-owner/login', { replace: true })
    }
  }

  async function saveShopProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    await mutate(`${root}/shop/profile`, 'PATCH', {
      name: form.get('name'),
      description: form.get('description') || null,
      category: form.get('category') || null,
      logoUrl: form.get('logoUrl') || null,
      coverUrl: form.get('coverUrl') || null,
    }, 'Shop profile saved.')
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

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    await mutate(`${root}/password`, 'PATCH', passwords, 'Password updated.', () => setPasswords({ currentPassword: '', password: '', confirmPassword: '' }))
  }

  async function saveSellerProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!seller) return
    const form = new FormData(event.currentTarget)
    await mutate('/api/v1/marketplace/seller/profile', 'PATCH', {
      name: form.get('name'),
      phone: form.get('phone'),
      whatsapp: form.get('whatsapp'),
      countyCode: seller.countyCode,
      subcounty: form.get('subcounty'),
      town: form.get('town'),
      area: form.get('area'),
    }, 'Business details saved.')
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
  const visibleProducts = products.filter((product) => `${product.title} ${product.reference} ${product.category}`.toLowerCase().includes(search.toLowerCase()))
  const unreadCount = notifications.filter((item) => !item.readAt).length

  return <main className="rental-seller-portal">
    <header className="rental-seller-header">
      <Link to="/marketplace" className="rental-seller-brand" aria-label="MATRIX Marketplace"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /><span>RENTAL SELLER</span></Link>
      <div className="rental-seller-header-actions"><Link to="/marketplace">Marketplace</Link><button type="button" title="Sign out" aria-label="Sign out" disabled={busy} onClick={() => void signOut()}><LogOut size={17} /></button></div>
    </header>
    <div className="rental-seller-layout">
      <aside className="rental-seller-sidebar"><span className="rental-seller-section-label">MY BUSINESS</span><nav aria-label="Rental seller portal">{sections.map(({ id, label, icon: Icon }) => <button type="button" key={id} className={section === id ? 'active' : ''} onClick={() => { setSection(id); setEditingProduct(null) }}><Icon size={17} /><span>{label}</span>{id === 'notifications' && unreadCount > 0 && <b>{unreadCount}</b>}</button>)}</nav><div className="rental-seller-sidebar-footer"><ShieldCheck size={16} /><span>Assigned shop access</span></div></aside>
      <section className="rental-seller-main">
        <div className="rental-seller-title"><div><span>MATRIX RENTAL SHOP</span><h1>{pageTitle}</h1></div>{dashboard?.shop && <span className="rental-seller-shop-badge">Shop {dashboard.shop.number}</span>}</div>
        {error && <p className="seller-error" role="alert">{error}</p>}
        {notice && <p className="rental-seller-notice" role="status">{notice}</p>}
        {section === 'dashboard' && <RentalDashboardView dashboard={dashboard} onNavigate={setSection} />}
        {section === 'shop' && shop && <section className="rental-seller-panel"><header><div><span className="seller-eyebrow">OFFICIAL ASSIGNMENT</span><h2>{shop.physicalShop.name}</h2></div><span className={`rental-status status-${shop.tenancy.status}`}>{shop.tenancy.status}</span></header><dl className="rental-shop-facts"><div><dt>Shop number</dt><dd>{shop.physicalShop.number}</dd></div><div><dt>Building / market</dt><dd>{shop.physicalShop.building} · {shop.physicalShop.market}</dd></div><div><dt>Location</dt><dd>{shop.physicalShop.location}, {shop.physicalShop.town}</dd></div><div><dt>Floor / size</dt><dd>{shop.physicalShop.floor ?? 'Not recorded'} · {shop.physicalShop.sizeSqm ? `${shop.physicalShop.sizeSqm} m²` : 'Size not recorded'}</dd></div><div><dt>Monthly rent</dt><dd>{formatKes(shop.tenancy.monthlyRentKes)}</dd></div><div><dt>Tenancy term</dt><dd>{formatDate(shop.tenancy.startsAt)} to {formatDate(shop.tenancy.endsAt)}</dd></div></dl><div className="rental-shop-photo-strip">{shop.physicalShop.photographs.map((photo) => <img key={photo} src={photo} alt="Assigned shop" loading="lazy" />)}</div><h3>Public shop profile</h3>{shop.profile ? <form className="rental-seller-form" onSubmit={(event) => void saveShopProfile(event)}><label>Display name<input name="name" defaultValue={shop.profile.name} required minLength={2} maxLength={160} /></label><label>Business category<input name="category" defaultValue={shop.profile.category ?? ''} maxLength={120} /></label><label className="wide">Description<textarea name="description" defaultValue={shop.profile.description ?? ''} maxLength={4000} rows={4} /></label><label>Logo image URL<input name="logoUrl" type="url" defaultValue={shop.profile.logoUrl ?? ''} /></label><label>Cover image URL<input name="coverUrl" type="url" defaultValue={shop.profile.coverUrl ?? ''} /></label><button className="seller-primary-button" type="submit" disabled={busy}>Save public profile</button><a className="seller-outline-button" href={`/marketplace/shops/${encodeURIComponent(shop.profile.slug)}`} target="_blank" rel="noreferrer">Preview public shop <ExternalLink size={14} /></a></form> : <p className="rental-empty">A public MATRIX shop profile has not been linked to this rental account.</p>}</section>}
        {section === 'products' && <section className="rental-seller-panel"><header><div><span className="seller-eyebrow">YOUR ASSIGNED SHOP ONLY</span><h2>Products</h2></div><Link className="seller-primary-button" to="/marketplace/sell?shop=1"><Plus size={15} /> Add product</Link></header><div className="rental-product-toolbar"><label><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search your products" /></label><span>{visibleProducts.length} products</span></div>{editingProduct && <form className="rental-seller-form" onSubmit={(event) => void saveProduct(event)}><label>Product name<input name="title" defaultValue={editingProduct.title} required minLength={5} maxLength={160} /></label><label>Category<select name="categoryId" defaultValue={editingProduct.categoryId} required>{categories.map((category) => <option value={category.id} key={category.id}>{category.name}</option>)}</select></label><label>Condition<select name="condition" defaultValue={editingProduct.condition}><option value="new">New</option><option value="like_new">Like new</option><option value="good">Good</option><option value="fair">Fair</option><option value="used">Used</option></select></label><label>Price (KES)<input name="priceKes" type="number" min="1" max="100000000" defaultValue={editingProduct.priceKes} required /></label><label className="wide">Description<textarea name="description" defaultValue={editingProduct.description} required minLength={30} maxLength={5000} rows={4} /></label><label className="rental-checkbox"><input name="negotiable" type="checkbox" defaultChecked={editingProduct.negotiable} /> Price negotiable</label><div className="rental-form-actions"><button className="seller-primary-button" type="submit" disabled={busy}>Save changes</button><button className="seller-outline-button" type="button" onClick={() => setEditingProduct(null)}>Cancel</button></div></form>}{visibleProducts.length ? <div className="rental-product-list">{visibleProducts.map((product) => <article key={product.id}><span className="rental-product-image">{product.imageUrl ? <img src={product.imageUrl} alt="" loading="lazy" /> : <Package size={20} />}</span><div className="rental-product-copy"><strong>{product.title}</strong><small>{product.category} · {product.reference}</small><small>{formatDate(product.createdAt)}</small></div><b>{formatKes(product.priceKes)}</b><span className={`rental-status status-${product.status}`}>{product.status.replaceAll('_', ' ')}</span><button type="button" aria-label={`Edit ${product.title}`} title="Edit product" onClick={() => setEditingProduct(product)}><Pencil size={15} /></button><button type="button" aria-label={`Remove ${product.title}`} title="Remove product" onClick={() => void removeProduct(product)}><Trash2 size={15} /></button></article>)}</div> : <p className="rental-empty">No products match this view. Add a product to your assigned shop.</p>}</section>}
        {section === 'finance' && <div className="rental-data-grid"><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">M-PESA PHONE</span><h2>Rent payment</h2></div><WalletCards size={19} /></header><form className="rental-seller-form" onSubmit={(event) => event.preventDefault()}><label className="wide">M-Pesa phone number<input type="tel" value={rentalPaymentPhone} onChange={(event) => setRentalPaymentPhone(event.target.value)} placeholder="0712 345 678" required /></label></form></section><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">MONTHLY RENT</span><h2>Invoices</h2></div><ReceiptText size={19} /></header><div className="rental-table-wrap"><table><thead><tr><th>Invoice</th><th>Period</th><th>Due</th><th>Amount</th><th>Balance</th><th>Status</th></tr></thead><tbody>{invoices.map((item) => <tr key={item.id}><td>{item.invoiceReference}</td><td>{item.billingPeriod}</td><td>{formatDate(item.dueAt)}</td><td>{formatKes(item.amountKes)}</td><td>{formatKes(item.balanceKes)}</td><td><span className={`rental-status status-${item.status}`}>{item.status.replaceAll('_', ' ')}</span>{['pending', 'partially_paid', 'overdue'].includes(item.status) && <button className="seller-outline-button" type="button" disabled={busy} onClick={() => void payRentalInvoice(item)}>Pay by M-Pesa</button>}</td></tr>)}{!invoices.length && <tr><td colSpan={6}>No rental invoices are recorded.</td></tr>}</tbody></table></div></section><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">VERIFIED TRANSACTIONS</span><h2>Payment history</h2></div><WalletCards size={19} /></header><div className="rental-table-wrap"><table><thead><tr><th>Reference</th><th>Invoice</th><th>Amount</th><th>Status</th><th>Receipt</th></tr></thead><tbody>{payments.map((item) => <tr key={item.paymentReference}><td>{item.paymentReference}<small>{item.transactionCode ?? ''}</small></td><td>{item.invoiceReference}</td><td>{formatKes(item.amountKes)}</td><td>{item.status}</td><td>{item.receiptUrl ? <a href={item.receiptUrl} target="_blank" rel="noreferrer">Download</a> : 'Not available'}</td></tr>)}{!payments.length && <tr><td colSpan={5}>No rental payments are recorded.</td></tr>}</tbody></table></div><p className="rental-note">Payments can only be recorded after provider verification. Rental invoice payment initiation is not configured in this portal yet.</p></section></div>}
        {section === 'agreement' && agreement && <div className="rental-data-grid"><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">TENANCY RECORD</span><h2>{agreement.tenancyReference}</h2></div><FileText size={19} /></header><dl className="rental-shop-facts"><div><dt>Assignment reference</dt><dd>{agreement.assignmentReference}</dd></div><div><dt>Assigned shop</dt><dd>{agreement.shopNumber} · {agreement.shopName}</dd></div><div><dt>Agreement status</dt><dd>{agreement.status}</dd></div><div><dt>Start date</dt><dd>{formatDate(agreement.startsAt)}</dd></div><div><dt>End date</dt><dd>{formatDate(agreement.endsAt)}</dd></div><div><dt>Monthly rent</dt><dd>{formatKes(agreement.monthlyRentKes)}</dd></div><div><dt>Security deposit</dt><dd>{formatKes(agreement.securityDepositKes)}</dd></div></dl>{agreement.documentUrl ? <a className="seller-primary-button" href={agreement.documentUrl} target="_blank" rel="noreferrer">View or download agreement <ExternalLink size={14} /></a> : <p className="rental-empty">A signed agreement document has not been uploaded.</p>}</section><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">TENANCY HISTORY</span><h2>Past and current assignments</h2></div><Activity size={19} /></header><div className="rental-request-list">{tenancyHistory.map((item) => <article key={item.tenancyReference}><div><strong>{item.tenancyReference} · Shop {item.unitNumber}</strong><small>{item.unitName}</small><small>{formatDate(item.startsAt)} to {formatDate(item.endsAt)}</small></div><span className={`rental-status status-${item.tenancyStatus}`}>{item.tenancyStatus}</span></article>)}{!tenancyHistory.length && <p className="rental-empty">No tenancy history is recorded.</p>}</div></section></div>}
        {section === 'maintenance' && <div className="rental-data-grid"><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">SHOP CARE</span><h2>Submit a request</h2></div><Wrench size={19} /></header><form className="rental-seller-form" onSubmit={(event) => void createMaintenance(event)}><label className="wide">Describe the issue<textarea value={maintenanceDescription} onChange={(event) => setMaintenanceDescription(event.target.value)} required minLength={10} maxLength={4000} rows={5} /></label><label>Priority<select value={maintenancePriority} onChange={(event) => setMaintenancePriority(event.target.value)}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label><label className="wide">Image URLs, one per line<input value={maintenancePhotos} onChange={(event) => setMaintenancePhotos(event.target.value)} placeholder="Use an approved MATRIX image URL" /></label><button className="seller-primary-button" disabled={busy}>Submit maintenance request</button></form></section><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">REQUEST HISTORY</span><h2>Your requests</h2></div><Activity size={19} /></header><div className="rental-request-list">{maintenance.map((item) => <article key={item.id}><div><strong>{item.requestReference} · {item.priority}</strong><small>{item.description}</small><small>{formatDate(item.createdAt)}{item.assignedPersonnel ? ` · ${item.assignedPersonnel}` : ''}</small>{item.resolutionNotes && <p>{item.resolutionNotes}</p>}</div><span className={`rental-status status-${item.status}`}>{item.status.replaceAll('_', ' ')}</span></article>)}{!maintenance.length && <p className="rental-empty">No maintenance requests yet.</p>}</div></section></div>}
        {section === 'notifications' && <section className="rental-seller-panel"><header><div><span className="seller-eyebrow">ACCOUNT UPDATES</span><h2>Notifications</h2></div><Bell size={19} /></header><div className="rental-notification-list">{notifications.map((item) => <article key={item.id} className={item.readAt ? '' : 'unread'}><div><strong>{item.title}</strong><p>{item.body}</p><small>{formatDate(item.createdAt)} · {item.type.replaceAll('_', ' ')}</small></div>{!item.readAt && <button className="seller-outline-button" type="button" onClick={() => void mutate(`${root}/notifications/${item.id}/read`, 'PATCH', {}, 'Notification marked as read.')}>Mark read <Check size={14} /></button>}</article>)}{!notifications.length && <p className="rental-empty">No notifications.</p>}</div></section>}
        {section === 'account' && seller && <div className="rental-data-grid"><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">BUSINESS CONTACT</span><h2>Profile</h2></div><UserRound size={19} /></header><form className="rental-seller-form" onSubmit={(event) => void saveSellerProfile(event)}><label>Full name<input name="name" defaultValue={seller.name} required minLength={2} maxLength={120} /></label><label>Email<input value={seller.email} disabled /></label><label>Phone<input name="phone" defaultValue={seller.phone} required /></label><label>WhatsApp<input name="whatsapp" defaultValue={seller.whatsapp ?? ''} /></label><label>County<input value={seller.county} disabled /></label><label>Town<input name="town" defaultValue={seller.town} required /></label><label>Sub-county<input name="subcounty" defaultValue={seller.subcounty} required /></label><label>Area<input name="area" defaultValue={seller.area ?? ''} /></label><button className="seller-primary-button" type="submit" disabled={busy}>Save profile</button></form></section><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">ACCOUNT SECURITY</span><h2>Change password</h2></div><ShieldCheck size={19} /></header><form className="rental-seller-form" onSubmit={(event) => void changePassword(event)}><label className="wide">Current password<input type="password" autoComplete="current-password" value={passwords.currentPassword} onChange={(event) => setPasswords((current) => ({ ...current, currentPassword: event.target.value }))} required /></label><label>New password<input type="password" autoComplete="new-password" minLength={12} value={passwords.password} onChange={(event) => setPasswords((current) => ({ ...current, password: event.target.value }))} required /></label><label>Confirm password<input type="password" autoComplete="new-password" minLength={12} value={passwords.confirmPassword} onChange={(event) => setPasswords((current) => ({ ...current, confirmPassword: event.target.value }))} required /></label><button className="seller-primary-button" type="submit" disabled={busy}>Update password</button></form></section></div>}
        {busy && <p className="rental-loading" role="status">Saving…</p>}
      </section>
    </div>
  </main>
}

function RentalDashboardView({ dashboard, onNavigate }: { dashboard: RentalDashboard | null; onNavigate: (section: Section) => void }) {
  if (!dashboard) return <p className="rental-loading" role="status">Loading assigned shop data…</p>
  const metrics = [
    ['My shop', `${dashboard.shop.number} · ${dashboard.shop.name}`, Store],
    ['Monthly rent', formatKes(dashboard.tenancy.monthlyRentKes), WalletCards],
    ['Next due date', formatDate(dashboard.rent.nextDueAt), ReceiptText],
    ['Outstanding balance', formatKes(dashboard.rent.outstandingBalanceKes), Activity],
    ['Total products', String(dashboard.products.total), Package],
    ['Active listings', String(dashboard.products.active), Check],
    ['Draft products', String(dashboard.products.drafts), Pencil],
    ['Product views', String(dashboard.products.views), Search],
  ] as const
  return <>
    <div className="rental-seller-metrics">{metrics.map(([label, value, Icon]) => <article key={label}><span><Icon size={18} /></span><small>{label}</small><strong>{value}</strong></article>)}</div>
    <div className="rental-dashboard-grid"><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">UPCOMING RENT</span><h2>{dashboard.rent.nextBillingPeriod ?? 'No unpaid invoice'}</h2></div><ReceiptText size={19} /></header>{dashboard.rent.nextDueAt ? <p>Payment due {formatDate(dashboard.rent.nextDueAt)} · balance {formatKes(dashboard.rent.outstandingBalanceKes)}</p> : <p>There are no unpaid rent invoices on your tenancy.</p>}<button className="rental-text-action" type="button" onClick={() => onNavigate('finance')}>View invoices <ArrowRight size={14} /></button></section><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">TENANCY</span><h2>{dashboard.tenancy.reference}</h2></div><FileText size={19} /></header><p>Shop {dashboard.shop.number} · {dashboard.tenancy.status}</p><p>{formatDate(dashboard.tenancy.startsAt)} to {formatDate(dashboard.tenancy.endsAt)}</p>{dashboard.shop.publicShop ? <a href={`/marketplace/shops/${encodeURIComponent(dashboard.shop.publicShop.slug)}`}>Open public shop <ExternalLink size={14} /></a> : <span className="rental-note">Public shop not linked</span>}</section></div>
    <div className="rental-dashboard-grid"><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">RECENT RENT ACTIVITY</span><h2>Invoices</h2></div></header><div className="rental-request-list">{dashboard.invoices.slice(0, 5).map((invoice) => <article key={invoice.invoiceReference}><div><strong>{invoice.invoiceReference} · {invoice.billingPeriod}</strong><small>Due {formatDate(invoice.dueAt)}</small></div><span className={`rental-status status-${invoice.status}`}>{invoice.status}</span></article>)}{!dashboard.invoices.length && <p className="rental-empty">No invoices have been generated.</p>}</div></section><section className="rental-seller-panel"><header><div><span className="seller-eyebrow">RECENT PAYMENTS</span><h2>Transactions</h2></div></header><div className="rental-request-list">{dashboard.recentPayments.map((payment) => <article key={payment.paymentReference}><div><strong>{payment.paymentReference}</strong><small>{formatDate(payment.createdAt)}</small></div><span>{formatKes(payment.amountKes)} · {payment.status}</span></article>)}{!dashboard.recentPayments.length && <p className="rental-empty">No payments recorded.</p>}</div></section></div>
  </>
}