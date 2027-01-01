import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, CircleAlert, ImagePlus, Store, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { marketplaceFetch } from './api'

type Category = { id: string; name: string }
const rentalApi = '/api/v1/marketplace/rental-seller'

export function RentalProductCreatePage() {
  const navigate = useNavigate()
  return <RentalProductCreateForm onCancel={() => navigate('/rental-seller?section=products')} onCreated={() => navigate('/rental-seller?section=products&created=pending', { replace: true })} />
}

export function RentalProductCreateForm({ embedded = false, onCancel, onCreated }: { embedded?: boolean; onCancel?: () => void; onCreated?: () => void }) {
  const navigate = useNavigate()
  const [categories, setCategories] = useState<Category[]>([])
  const [categoryError, setCategoryError] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [values, setValues] = useState({ title: '', description: '', categoryId: '', condition: 'new', priceKes: '', negotiable: false, rentalAvailable: false, rentalDailyRateKes: '', rentalAvailableFrom: '', rentalAvailableTo: '' })
  const [profileSetup, setProfileSetup] = useState<{ id: string; name: string; slug: string; description: string | null; category: string | null; logoUrl: string | null; coverUrl: string | null; mpesaTillNumber: string; deliveryLocations: string; whatsapp: string } | null>(null)
  const [checkoutSetup, setCheckoutSetup] = useState({ mpesaTillNumber: '', deliveryLocations: '', whatsapp: '' })
  const [images, setImages] = useState<{ file: File; preview: string }[]>([])
  const [uploadProgress, setUploadProgress] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    marketplaceFetch(`${rentalApi}/categories`, { signal: controller.signal }).then(async (response) => {
      const payload = await response.json().catch(() => ({})) as { data?: Category[]; error?: { message?: string } }
      if (response.status === 401) {
        navigate('/rental-shop/signin', { replace: true })
        return
      }
      if (!response.ok || !payload.data) throw new Error(payload.error?.message ?? 'Rental product categories are unavailable.')
      setCategories(payload.data)
      setValues((current) => ({ ...current, categoryId: current.categoryId || payload.data?.[0]?.id || '' }))
    }).catch((issue) => { if (!controller.signal.aborted) setCategoryError(issue instanceof Error ? issue.message : 'Rental product categories are unavailable.') })
    marketplaceFetch(`${rentalApi}/shop`, { signal: controller.signal }).then(async (response) => {
      const payload = await response.json().catch(() => ({})) as { data?: { profile?: { id: string; name: string; slug: string; description: string | null; category: string | null; logoUrl: string | null; coverUrl: string | null; mpesaTillNumber: string | null; deliveryLocations?: string[]; whatsapp: string | null } }; error?: { message?: string } }
      if (!response.ok || !payload.data?.profile) throw new Error(payload.error?.message ?? 'Shop checkout settings are unavailable.')
      const profile = payload.data.profile
      setProfileSetup({ id: profile.id, name: profile.name, slug: profile.slug, description: profile.description, category: profile.category, logoUrl: profile.logoUrl, coverUrl: profile.coverUrl, mpesaTillNumber: profile.mpesaTillNumber ?? '', deliveryLocations: (profile.deliveryLocations ?? []).join('\n'), whatsapp: profile.whatsapp ?? '' })
      setCheckoutSetup({ mpesaTillNumber: profile.mpesaTillNumber ?? '', deliveryLocations: (profile.deliveryLocations ?? []).join('\n'), whatsapp: profile.whatsapp ?? '' })
    }).catch((issue) => { if (!controller.signal.aborted) setError(issue instanceof Error ? issue.message : 'Shop checkout settings are unavailable.') })
    return () => controller.abort()
  }, [navigate])

  function chooseImages(files: FileList | null) {
    const selected = Array.from(files ?? []).filter((file) => ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)).slice(0, 8)
    setImages((current) => {
      for (const item of current) URL.revokeObjectURL(item.preview)
      return selected.map((file) => ({ file, preview: URL.createObjectURL(file) }))
    })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (!/^\d{5,20}$/.test(checkoutSetup.mpesaTillNumber)) throw new Error('Add a valid M-Pesa Till number before posting a product.')
      const deliveryLocations = checkoutSetup.deliveryLocations.split('\n').map((location) => location.trim()).filter(Boolean)
      if (!deliveryLocations.length) throw new Error('Add at least one delivery or collection location before posting a product.')
      if (profileSetup) {
        const settingsResponse = await marketplaceFetch(`${rentalApi}/shop/profile`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: profileSetup.name,
            description: profileSetup.description,
            category: profileSetup.category,
            logoUrl: profileSetup.logoUrl,
            coverUrl: profileSetup.coverUrl,
            mpesaTillNumber: checkoutSetup.mpesaTillNumber,
            deliveryLocations,
            whatsapp: checkoutSetup.whatsapp || null,
          }),
        })
        if (!settingsResponse.ok) {
          const settingsPayload = await settingsResponse.json().catch(() => ({})) as { error?: { message?: string } }
          throw new Error(settingsPayload.error?.message ?? 'The shop payout and delivery settings could not be saved.')
        }
      }
      const response = await marketplaceFetch(`${rentalApi}/products`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...values, priceKes: Number(values.priceKes), rentalAvailable: values.rentalAvailable, rentalDailyRateKes: values.rentalAvailable ? Number(values.rentalDailyRateKes || values.priceKes) : null, rentalAvailableFrom: values.rentalAvailable && values.rentalAvailableFrom ? new Date(`${values.rentalAvailableFrom}T00:00:00.000Z`).toISOString() : null, rentalAvailableTo: values.rentalAvailable && values.rentalAvailableTo ? new Date(`${values.rentalAvailableTo}T23:59:59.999Z`).toISOString() : null }),
      })
      const payload = await response.json().catch(() => ({})) as { data?: { created?: boolean; reference?: string }; error?: { message?: string } }
      if (response.status === 401) {
        navigate('/rental-shop/signin', { replace: true })
        return
      }
      if (!response.ok || !payload.data?.created || !payload.data.reference) throw new Error(payload.error?.message ?? 'The product could not be added to your rental shop.')
      for (let index = 0; index < images.length; index += 1) {
        setUploadProgress(Math.round(((index + 1) / images.length) * 100))
        const imageResponse = await marketplaceFetch(`${rentalApi}/products/${payload.data.reference}/images`, { method: 'POST', headers: { 'Content-Type': images[index].file.type, 'X-Primary-Image': index === 0 ? 'true' : 'false' }, body: images[index].file })
        if (!imageResponse.ok) throw new Error('The product was created, but one or more images could not be uploaded.')
      }
      setUploadProgress(100)
      if (onCreated) onCreated()
      else navigate('/rental-seller?section=products&created=pending', { replace: true })
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'The product could not be added to your rental shop.')
    } finally {
      setBusy(false)
    }
  }

  const formContent = <form className="seller-account-form" onSubmit={submit}>
    <label>Product name<input required minLength={5} maxLength={160} value={values.title} onChange={(event) => setValues((current) => ({ ...current, title: event.target.value }))} /></label>
    <label>Category<details className="market-category-menu"><summary><span>{categories.find((category) => category.id === values.categoryId)?.name ?? (categories.length ? 'Select a category' : 'Categories unavailable')}</span><ArrowRight size={14} /></summary><div className="market-category-options" role="group" aria-label="Rental product categories">{categories.map((category) => <button type="button" value={category.id} key={category.id} aria-pressed={values.categoryId === category.id} onClick={(event) => { setValues((current) => ({ ...current, categoryId: category.id })); event.currentTarget.closest('details')?.removeAttribute('open') }}>{category.name}</button>)}</div></details></label>
    <label>Condition<select value={values.condition} onChange={(event) => setValues((current) => ({ ...current, condition: event.target.value }))}><option value="new">New</option><option value="like_new">Like new</option><option value="good">Good</option><option value="fair">Fair</option><option value="used">Used</option></select></label>
    <label>Price (KES)<input type="number" min="1" max="100000000" step="1" required value={values.priceKes} onChange={(event) => setValues((current) => ({ ...current, priceKes: event.target.value }))} /></label>
    <fieldset className="rental-create-checkout-settings"><legend>Shop payout and delivery</legend><label>M-Pesa Till number<input type="text" inputMode="numeric" pattern="[0-9]{5,20}" maxLength={20} required value={checkoutSetup.mpesaTillNumber} onChange={(event) => setCheckoutSetup((current) => ({ ...current, mpesaTillNumber: event.target.value.replace(/\D/g, '') }))} placeholder="Example: 174379" /></label><label>Delivery or collection locations<textarea required minLength={2} maxLength={3000} rows={4} value={checkoutSetup.deliveryLocations} onChange={(event) => setCheckoutSetup((current) => ({ ...current, deliveryLocations: event.target.value }))} placeholder={'Machakos Town\nMwala\nAthi River'} /></label><small>Enter one location per line. Customers can choose only these locations at checkout.</small><label>Business WhatsApp<input type="tel" inputMode="tel" maxLength={24} value={checkoutSetup.whatsapp} onChange={(event) => setCheckoutSetup((current) => ({ ...current, whatsapp: event.target.value }))} placeholder="0712 345 678" /></label></fieldset>
    <label>Description<textarea required minLength={30} maxLength={5000} rows={5} value={values.description} onChange={(event) => setValues((current) => ({ ...current, description: event.target.value }))} /></label>
    <label className="rental-create-checkbox"><input type="checkbox" checked={values.negotiable} onChange={(event) => setValues((current) => ({ ...current, negotiable: event.target.checked }))} /> Price negotiable</label>
    <label className="rental-create-checkbox"><input type="checkbox" checked={values.rentalAvailable} onChange={(event) => setValues((current) => ({ ...current, rentalAvailable: event.target.checked }))} /> Make this product available for rent</label>
    {values.rentalAvailable && <><label>Daily rental rate (KES)<input type="number" min="1" max="100000000" step="1" required value={values.rentalDailyRateKes} onChange={(event) => setValues((current) => ({ ...current, rentalDailyRateKes: event.target.value }))} placeholder={values.priceKes || '1000'} /></label><label>Available from<input type="date" value={values.rentalAvailableFrom} onChange={(event) => setValues((current) => ({ ...current, rentalAvailableFrom: event.target.value }))} /></label><label>Available to<input type="date" min={values.rentalAvailableFrom || undefined} value={values.rentalAvailableTo} onChange={(event) => setValues((current) => ({ ...current, rentalAvailableTo: event.target.value }))} /></label></>}
    <fieldset className="rental-image-upload"><legend>Product images</legend><label className="rental-image-picker"><ImagePlus size={20} /><span>{images.length ? `${images.length} image${images.length === 1 ? '' : 's'} selected` : 'Choose up to 8 images'}</span><input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => chooseImages(event.target.files)} /></label>{images.length > 0 && <div className="rental-image-previews">{images.map((item, index) => <article key={item.preview}><img src={item.preview} alt={`Product preview ${index + 1}`} /><button type="button" aria-label="Remove image" onClick={() => setImages((current) => current.filter((_, itemIndex) => itemIndex !== index))}><X size={14} /></button></article>)}</div>}<small>Clear JPG, PNG or WebP images up to 8 MB each.</small>{busy && uploadProgress > 0 && <progress max="100" value={uploadProgress}>{uploadProgress}%</progress>}</fieldset>
    <button className="seller-primary-button" type="submit" disabled={busy || !categories.length}>{busy ? (uploadProgress > 0 ? `Uploading ${uploadProgress}%…` : 'Submitting for approval…') : <>Submit for approval <ArrowRight size={16} /></>}</button>
  </form>

  if (embedded) return <section className="rental-seller-panel rental-product-create-embedded"><header><div><span className="seller-eyebrow">YOUR RENTAL SHOP</span><h2>Add a new product</h2></div><button className="seller-outline-button" type="button" onClick={onCancel}>Cancel</button></header><p>Products are submitted for approval before appearing on your public shop.</p>{error && <div className="seller-error" role="alert"><CircleAlert size={16} />{error}</div>}{categoryError && <div className="seller-error" role="alert"><CircleAlert size={16} />{categoryError}</div>}{formContent}</section>

  return <main className="seller-auth-page rental-product-create-page">
    <Link className="rental-product-create-brand" to="/rental-seller"><Store size={23} /><span>MATRIX RENTAL SHOP</span></Link>
    <section className="rental-product-create-panel">
      <Link className="rental-shop-back" to="/rental-seller"><ArrowLeft size={15} /> Rental seller portal</Link>
      <span className="seller-eyebrow">ASSIGNED RENTAL SHOP</span><h1>Add a shop product</h1><p>Products added here belong only to your assigned rental shop.</p>
      {error && <div className="seller-error" role="alert"><CircleAlert size={16} />{error}</div>}
      {categoryError && <div className="seller-error" role="alert"><CircleAlert size={16} />{categoryError}</div>}
      {formContent}
    </section>
  </main>
}