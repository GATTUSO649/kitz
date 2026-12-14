import { useRef, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowRight, CircleAlert } from 'lucide-react'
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
  businessDescription: '', hasPhysicalShop: false, preferredShopName: '', estimatedProductCount: '0',
  additionalInformation: '', productCategories: [] as string[], acceptedTerms: false,
}

export function RentalApplicationPage() {
  const formRef = useRef<HTMLFormElement>(null)
  const [values, setValues] = useState(initialValues)
  const [step, setStep] = useState(1)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [submitted, setSubmitted] = useState('')
  const update = (key: keyof typeof initialValues, value: string | boolean | string[]) => setValues((current) => ({ ...current, [key]: value }))

  function continueToNextStep() {
    if (!formRef.current?.reportValidity()) return
    if (step === 2 && !values.businessCategory) {
      setError('Choose a business category to continue.')
      return
    }
    setError('')
    setStep((current) => Math.min(current + 1, 3))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const preferredSlug = values.preferredShopName.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-+$/g, '')
    const { acceptedTerms, ...applicationDetails } = values
    try {
      const response = await marketplaceFetch('/api/v1/marketplace/shop-rental/applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...applicationDetails,
          preferredSlug,
          alternativePhone: '',
          businessLocation: [values.town, values.county].filter(Boolean).join(', '),
          businessPhone: values.phone,
          businessEmail: values.email,
          preferredPlanCode: 'standard',
          estimatedProductCount: Number(values.estimatedProductCount),
          documents: {},
          declarations: { terms: acceptedTerms, accuracy: acceptedTerms, rentalConditions: acceptedTerms },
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
    <section className="seller-auth-card rent-shop-card rental-application-card">
      <header className="rental-application-header">
        <div className="rental-application-brand">
          <img src="/images/matrix-logo-optimized.png" alt="MATRIX" />
          <div><span>RENTAL SHOP APPLICATION</span><p>Independent rental shop applications</p></div>
        </div>
        <Link className="rental-shop-back" to="/rental-shop/signin"><ArrowLeft size={15} /> Rental shop sign in</Link>
      </header>
      {submitted ? <><h1>Application received</h1><p>Your reference is <strong>{submitted}</strong>. A rental administrator will review your application and contact you.</p><Link className="seller-primary-button" to="/rental-shop">Browse rental products</Link></> : <>
        <h1>Apply for a rental shop</h1><p>Share your contact and business details. A rental administrator will review your request and assign an available shop if approved.</p>
        {error && <div className="seller-error" role="alert"><CircleAlert size={16} />{error}</div>}
        <ol className="rental-application-steps" aria-label="Application steps">
          {['Your details', 'Business', 'Complete'].map((label, index) => <li className={step === index + 1 ? 'is-current' : step > index + 1 ? 'is-complete' : ''} aria-current={step === index + 1 ? 'step' : undefined} key={label}><span>{index + 1}</span><b>{label}</b></li>)}
        </ol>
        <form ref={formRef} className="seller-account-form rental-application-form" onSubmit={(event) => void submit(event)}>
          {step === 1 && <section className="rental-application-step-panel" aria-labelledby="application-step-personal"><div className="rental-application-step-heading"><span>STEP 1 OF 3</span><h2 id="application-step-personal">Your contact details</h2><p>We’ll use these details for application updates.</p></div><div className="rental-application-fields"><label>Full name<input required minLength={2} maxLength={160} autoComplete="name" value={values.fullName} onChange={(event) => update('fullName', event.target.value)} /></label><label>Email address<input required type="email" maxLength={254} autoComplete="email" value={values.email} onChange={(event) => update('email', event.target.value)} /></label><label>Phone number<input required minLength={7} maxLength={24} autoComplete="tel" value={values.phone} onChange={(event) => update('phone', event.target.value)} /></label><label>County<input required minLength={2} maxLength={100} autoComplete="address-level1" value={values.county} onChange={(event) => update('county', event.target.value)} /></label><label>Town<input required minLength={2} maxLength={120} autoComplete="address-level2" value={values.town} onChange={(event) => update('town', event.target.value)} /></label></div></section>}
          {step === 2 && <section className="rental-application-step-panel" aria-labelledby="application-step-business"><div className="rental-application-step-heading"><span>STEP 2 OF 3</span><h2 id="application-step-business">Your business</h2><p>Tell us what you sell and what type of shop you need.</p></div><div className="rental-application-fields"><label>Business name<input required minLength={2} maxLength={160} value={values.businessName} onChange={(event) => update('businessName', event.target.value)} /></label><label>Business category<details className="market-category-menu"><summary><span>{values.businessCategory || 'Select a category'}</span><ArrowRight size={14} /></summary><div className="market-category-options" role="group" aria-label="Rental business categories">{rentalCategories.map((category) => <button type="button" key={category} aria-pressed={values.businessCategory === category} onClick={(event) => { update('businessCategory', category); setError(''); event.currentTarget.closest('details')?.removeAttribute('open') }}>{category}</button>)}</div></details></label><label className="is-wide">Business description<textarea required minLength={20} maxLength={4000} rows={4} value={values.businessDescription} onChange={(event) => update('businessDescription', event.target.value)} /></label><fieldset className="rental-application-categories"><legend>Products you plan to sell <small>(optional)</small></legend><div>{rentalCategories.map((category) => <label key={category}><input type="checkbox" checked={values.productCategories.includes(category)} onChange={(event) => update('productCategories', event.target.checked ? [...values.productCategories, category] : values.productCategories.filter((item) => item !== category))} /><span>{category}</span></label>)}</div></fieldset></div></section>}
          {step === 3 && <section className="rental-application-step-panel" aria-labelledby="application-step-shop"><div className="rental-application-step-heading"><span>STEP 3 OF 3</span><h2 id="application-step-shop">Complete</h2><p>Review your shop request and confirm your details before submitting.</p></div><div className="rental-application-fields"><label>Preferred shop name<input required minLength={2} maxLength={160} value={values.preferredShopName} onChange={(event) => update('preferredShopName', event.target.value)} /></label><label>Estimated products <small>(optional)</small><input type="number" min="0" max="100000" value={values.estimatedProductCount} onChange={(event) => update('estimatedProductCount', event.target.value)} /></label><label className="rental-application-check"><input type="checkbox" checked={values.hasPhysicalShop} onChange={(event) => update('hasPhysicalShop', event.target.checked)} /> I currently operate a physical shop</label><label className="is-wide">Additional information <small>(optional)</small><textarea maxLength={4000} rows={3} value={values.additionalInformation} onChange={(event) => update('additionalInformation', event.target.value)} /></label></div></section>}
          <div className="rental-application-actions">{step > 1 && <button className="seller-outline-button" type="button" onClick={() => setStep((current) => Math.max(current - 1, 1))}><ArrowLeft size={15} /> Back</button>}{step < 3 ? <button className="seller-primary-button" type="button" onClick={continueToNextStep}>Continue <ArrowRight size={16} /></button> : <button className="seller-primary-button" type="submit" disabled={busy}>{busy ? 'Submitting application…' : <>Submit application <ArrowRight size={16} /></>}</button>}</div>
          {step === 3 && <footer className="rental-application-form-footer">
            <label className="rental-application-accept"><input type="checkbox" required checked={values.acceptedTerms} onChange={(event) => update('acceptedTerms', event.target.checked)} /><span>I confirm these details are accurate and agree to the Terms and Conditions.</span></label>
            <div><Link to="/rental-shop/privacy">Privacy</Link><Link to="/rental-shop/terms" target="_blank" rel="noreferrer">Terms and Conditions</Link></div>
          </footer>}
        </form>
      </>}
    </section>
    <footer className="seller-auth-legal"><span>© {currentYear} MATRIX Shops</span></footer>
  </main>
}
