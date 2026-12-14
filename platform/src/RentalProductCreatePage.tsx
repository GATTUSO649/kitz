import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, CircleAlert, Store } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { marketplaceFetch } from './api'

type Category = { id: string; name: string }
const rentalApi = '/api/v1/marketplace/rental-seller'

export function RentalProductCreatePage() {
  const navigate = useNavigate()
  const [categories, setCategories] = useState<Category[]>([])
  const [categoryError, setCategoryError] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [values, setValues] = useState({ title: '', description: '', categoryId: '', condition: 'new', priceKes: '', negotiable: false })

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
    return () => controller.abort()
  }, [navigate])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const response = await marketplaceFetch(`${rentalApi}/products`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...values, priceKes: Number(values.priceKes) }),
      })
      const payload = await response.json().catch(() => ({})) as { data?: { created?: boolean }; error?: { message?: string } }
      if (response.status === 401) {
        navigate('/rental-shop/signin', { replace: true })
        return
      }
      if (!response.ok || !payload.data?.created) throw new Error(payload.error?.message ?? 'The product could not be added to your rental shop.')
      navigate('/rental-shop/seller', { replace: true })
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'The product could not be added to your rental shop.')
    } finally {
      setBusy(false)
    }
  }

  return <main className="seller-auth-page rental-product-create-page">
    <Link className="rental-product-create-brand" to="/rental-shop/seller"><Store size={23} /><span>MATRIX RENTAL SHOP</span></Link>
    <section className="rental-product-create-panel">
      <Link className="rental-shop-back" to="/rental-shop/seller"><ArrowLeft size={15} /> Rental seller portal</Link>
      <span className="seller-eyebrow">ASSIGNED RENTAL SHOP</span><h1>Add a shop product</h1><p>Products added here belong only to your assigned rental shop.</p>
      {error && <div className="seller-error" role="alert"><CircleAlert size={16} />{error}</div>}
      {categoryError && <div className="seller-error" role="alert"><CircleAlert size={16} />{categoryError}</div>}
      <form className="seller-account-form" onSubmit={submit}>
        <label>Product name<input required minLength={5} maxLength={160} value={values.title} onChange={(event) => setValues((current) => ({ ...current, title: event.target.value }))} /></label>
        <label>Category<details className="market-category-menu"><summary><span>{categories.find((category) => category.id === values.categoryId)?.name ?? (categories.length ? 'Select a category' : 'Categories unavailable')}</span><ArrowRight size={14} /></summary><div className="market-category-options" role="group" aria-label="Rental product categories">{categories.map((category) => <button type="button" value={category.id} key={category.id} aria-pressed={values.categoryId === category.id} onClick={(event) => { setValues((current) => ({ ...current, categoryId: category.id })); event.currentTarget.closest('details')?.removeAttribute('open') }}>{category.name}</button>)}</div></details></label>
        <label>Condition<select value={values.condition} onChange={(event) => setValues((current) => ({ ...current, condition: event.target.value }))}><option value="new">New</option><option value="like_new">Like new</option><option value="good">Good</option><option value="fair">Fair</option><option value="used">Used</option></select></label>
        <label>Price (KES)<input type="number" min="1" max="100000000" step="1" required value={values.priceKes} onChange={(event) => setValues((current) => ({ ...current, priceKes: event.target.value }))} /></label>
        <label>Description<textarea required minLength={30} maxLength={5000} rows={5} value={values.description} onChange={(event) => setValues((current) => ({ ...current, description: event.target.value }))} /></label>
        <label className="rental-create-checkbox"><input type="checkbox" checked={values.negotiable} onChange={(event) => setValues((current) => ({ ...current, negotiable: event.target.checked }))} /> Price negotiable</label>
        <button className="seller-primary-button" type="submit" disabled={busy || !categories.length}>{busy ? 'Adding product…' : <>Add product <ArrowRight size={16} /></>}</button>
      </form>
    </section>
  </main>
}