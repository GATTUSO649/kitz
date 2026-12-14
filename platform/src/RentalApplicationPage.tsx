import { useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, CircleAlert, Store } from 'lucide-react'
import { Link } from 'react-router-dom'
import { marketplaceFetch } from './api'

const rentalCategories = [
  'Clothing & Fashion', 'Electronics', 'Phones & Accessories', 'Home & Living', 'Furniture',
  'Beauty & Personal Care', 'Grocery & Food', 'Books & Stationery', 'Hardware & Tools',
  'Automotive', 'Sports & Outdoors', 'Toys & Baby', 'Health & Wellness', 'Agriculture',
  'Building Materials', 'Art & Crafts', 'Jewellery & Accessories', 'Other',
]
const currentYear = new Date().getFullYear()

const initialValues = {
  fullName: '', email: '', phone: '', county: '', town: '', businessName: '', businessCategory: '',
  businessDescription: '', hasPhysicalShop: false, businessLocation: '', preferredShopName: '',
  businessPhone: '', businessEmail: '', estimatedProductCount: '0', additionalInformation: '',
  productCategories: [] as string[],
}

export function RentalApplicationPage() {
  const [values, setValues] = useState(initialValues)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [submitted, setSubmitted] = useState('')
  const update = (key: keyof typeof initialValues, value: string | boolean | string[]) => setValues((current) => ({ ...current, [key]: value }))

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const preferredSlug = values.preferredShopName.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-+$/g, '')
    try {
      const response = await marketplaceFetch('/api/v1/marketplace/shop-rental/applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...values,
          preferredSlug,
          alternativePhone: '',
          preferredPlanCode: 'standard',
          estimatedProductCount: Number(values.estimatedProductCount),
          documents: {},
          declarations: { terms: true, accuracy: true, rentalConditions: true },
        }),
      })
      const payload = await response.json().catch(() => ({})) as { data?: { applicationReference: string }; error?: { message?: string } }
      if (!response.ok || !payload.data) throw new Error(payload.error?.message ?? 'Your rental shop application could not be submitted.')
      setSubmitted(payload.data.applicationReference)
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Your rental shop application could not be submitted.')
    } finally {
      setBusy(false)
    }
  }

  return <main className="seller-auth-page rent-shop-page rental-application-page">
    <Link to="/shops" className="seller-auth-brand" aria-label="MATRIX Shops"><Store size={42} /><span><strong>MATRIX RENTAL SHOPS</strong><small>Independent rental shop applications</small></span></Link>
    <section className="seller-auth-card rent-shop-card rental-application-card">
      <Link className="rental-shop-back" to="/rental-shop/signin"><ArrowLeft size={15} /> Rental shop sign in</Link>
      <span className="seller-eyebrow">RENTAL SHOP APPLICATION</span>
      {submitted ? <><h1>Application received</h1><p>Your reference is <strong>{submitted}</strong>. A rental administrator will review your application and contact you.</p><Link className="seller-primary-button" to="/shops">Back to MATRIX Shops</Link></> : <>
        <h1>Apply for a rental shop</h1><p>Tell us about your business. An administrator will review your application and assign an available shop if approved.</p>
        {error && <div className="seller-error" role="alert"><CircleAlert size={16} />{error}</div>}
        <form className="seller-account-form" onSubmit={submit}>
          <div className="seller-form-pair"><label>Full name<input required minLength={2} maxLength={160} autoComplete="name" value={values.fullName} onChange={(event) => update('fullName', event.target.value)} /></label><label>Email<input required type="email" maxLength={254} autoComplete="email" value={values.email} onChange={(event) => update('email', event.target.value)} /></label></div>
          <div className="seller-form-pair"><label>Phone<input required minLength={7} maxLength={24} value={values.phone} onChange={(event) => update('phone', event.target.value)} /></label><label>County<input required minLength={2} maxLength={100} value={values.county} onChange={(event) => update('county', event.target.value)} /></label></div>
          <div className="seller-form-pair"><label>Town<input required minLength={2} maxLength={120} value={values.town} onChange={(event) => update('town', event.target.value)} /></label><label>Preferred shop name<input required minLength={2} maxLength={160} value={values.preferredShopName} onChange={(event) => update('preferredShopName', event.target.value)} /></label></div>
          <div className="seller-form-pair"><label>Business name<input required minLength={2} maxLength={160} value={values.businessName} onChange={(event) => update('businessName', event.target.value)} /></label><label>Business category<details className="market-category-menu"><summary><span>{values.businessCategory || 'Select a category'}</span><ArrowRight size={14} /></summary><div className="market-category-options" role="group" aria-label="Rental business categories">{rentalCategories.map((category) => <button type="button" key={category} aria-pressed={values.businessCategory === category} onClick={(event) => { update('businessCategory', category); event.currentTarget.closest('details')?.removeAttribute('open') }}>{category}</button>)}</div></details></label></div>
          <label>Business description<textarea required minLength={20} maxLength={4000} rows={4} value={values.businessDescription} onChange={(event) => update('businessDescription', event.target.value)} /></label>
          <fieldset className="rental-application-categories"><legend>Product categories</legend><div>{rentalCategories.map((category) => <label key={category}><input type="checkbox" checked={values.productCategories.includes(category)} onChange={(event) => update('productCategories', event.target.checked ? [...values.productCategories, category] : values.productCategories.filter((item) => item !== category))} /><span>{category}</span></label>)}</div></fieldset>
          <label className="rental-application-check"><input type="checkbox" checked={values.hasPhysicalShop} onChange={(event) => update('hasPhysicalShop', event.target.checked)} /> I currently operate a physical shop</label>
          <div className="seller-form-pair"><label>Business location<input required minLength={2} maxLength={240} value={values.businessLocation} onChange={(event) => update('businessLocation', event.target.value)} /></label><label>Estimated product count<input type="number" min="0" max="100000" value={values.estimatedProductCount} onChange={(event) => update('estimatedProductCount', event.target.value)} /></label></div>
          <div className="seller-form-pair"><label>Business phone<input required minLength={7} maxLength={24} value={values.businessPhone} onChange={(event) => update('businessPhone', event.target.value)} /></label><label>Business email<input required type="email" maxLength={254} value={values.businessEmail} onChange={(event) => update('businessEmail', event.target.value)} /></label></div>
          <label>Additional information<textarea maxLength={4000} rows={3} value={values.additionalInformation} onChange={(event) => update('additionalInformation', event.target.value)} /></label>
          <button className="seller-primary-button" type="submit" disabled={busy}>{busy ? 'Submitting application…' : <>Submit application <ArrowRight size={16} /></>}</button>
        </form>
      </>}
    </section>
    <footer className="seller-auth-legal"><Link to="/rental-shop/privacy">Privacy</Link><Link to="/rental-shop/terms">Terms</Link><span>© {currentYear} MATRIX Shops</span></footer>
  </main>
}