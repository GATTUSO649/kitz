import { ArrowRight, BadgeCheck, CalendarDays, CheckCircle2, CircleHelp, Clock3, Compass, House, LayoutGrid, List as ListIcon, LoaderCircle, Mail, MapPin, PackageCheck, Phone, Search, ShieldCheck, ShoppingBag, Shirt, SlidersHorizontal, Sparkles, Store, Truck, X, Zap } from 'lucide-react'
import { FaFacebookF, FaWhatsapp, FaXTwitter, FaYoutube } from 'react-icons/fa6'
import { useEffect, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import { Link, Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { marketplaceFetch, marketplaceUnavailableEvent } from './api'
import { SiteContentParagraphs, SiteContentValue, SiteImage, usePlatformSiteContent, type SiteContentOverrides } from './SiteImages'
import { SellListingPage, SubmissionStatusPage } from './SellListingPage'
import { MarketplaceAdminPage } from './MarketplaceAdmin'
import { SellerForgotPasswordPage, SellerLoginPage, SellerPortalPage, SellerResetPasswordPage, SellerSignupPage, SellerVerifyPage } from './SellerPortal'
import { RentalSellerPortalPage } from './RentalSellerPortal'
import { setMarketHubPageMetadata } from './seo'
import { marketplaceCategoryDescriptions, marketplaceEmptyState } from './marketplace-landing-content'

const kitzOrigin = import.meta.env.VITE_KITZ_ORIGIN || 'https://kitz.onrender.com'
const matrixIntroStorageKey = 'matrix-intro-seen'
const laundrySettingsStorageKey = 'laundry-page-settings'
const laundryBookingsStorageKey = 'laundry-bookings'
const marketHubCurrentYear = new Date().getFullYear()
const formatKes = (value: number) => `KSh ${new Intl.NumberFormat('en-KE').format(value)}`
const normalizeWhatsAppNumber = (value: string) => {
  const digits = value.replace(/\D/g, '')
  const international = digits.startsWith('0') ? `254${digits.slice(1)}` : digits
  return /^254[17]\d{8}$/.test(international) ? international : null
}

type Listing = {
  reference: string
  slug: string
  title: string
  description: string
  condition: string
  priceKes: number
  negotiable: boolean
  featured: boolean
  publishedAt: string | null
  category: string
  categorySlug: string
  county: string
  subcounty: string
  town: string
  imageUrl: string | null
  shopId?: string | null
  shopName?: string | null
  shopSlug?: string | null
  shop?: { id: string; name: string; slug: string } | null
  contactUnlockFeeKes?: number | null
}

type LaundryPageSettings = {
  title: string
  subtitle: string
  description: string
  heroImage: string
  locationLabel: string
  locationQuery: string
  locations: string[]
  phone: string
  email: string
}

type LaundryBooking = {
  id: string
  name: string
  phone: string
  location: string
  locationLatitude?: number
  locationLongitude?: number
  createdAt: string
  status: 'new' | 'confirmed' | 'ready'
}

type PersistedLaundryBooking = {
  id: number
  reference: string
  name: string
  phone: string
  location: string
  locationLatitude?: number
  locationLongitude?: number
  createdAt: string
  status: 'new' | 'confirmed' | 'pickup_scheduled' | 'collected' | 'washing' | 'drying' | 'ironing_folding' | 'ready_for_delivery' | 'out_for_delivery' | 'completed' | 'cancelled'
}

type LaundryLocation = { id: number; name: string }

type MarketplaceCategory = { id: string; name: string; slug: string; subcategories?: { id: string; name: string; slug: string }[] }
type MarketplaceCounty = { code: string; name: string }
type FooterSocialLinks = { facebookUrl: string | null; xUrl: string | null; youtubeUrl: string | null; whatsappUrl: string | null; whatsappPhone: string | null; contactEmail: string | null; contactPhone: string | null }
type CatalogueFilters = { county: string; subcounty: string; town: string; condition: string; minPrice: string; maxPrice: string; publishedAfter: string; publishedBefore: string; negotiable: string; sort: string; featured: string; subcategory: string; shop: string }
type CategoryResultCount = { key: string; total: number }

const defaultLaundrySettings: LaundryPageSettings = {
  title: 'Laundry & Dry Cleaning',
  subtitle: 'Reliable washing, pickup, and delivery for busy households and professionals.',
  description: 'From daily wear to weekend essentials, we help families and individuals keep their clothes fresh, neatly folded, and ready to wear. Choose a service, share your pickup details, and our team will schedule a pickup from your preferred location.',
  heroImage: '/e34880c5-f9b0-4d1d-9056-d3c2d8d50ffc.png',
  locationLabel: 'Machakos Town',
  locationQuery: 'Machakos Town, Kenya',
  locations: ['Machakos Town'],
  phone: '',
  email: '',
}

function readStoredValue<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback
  try {
    const value = window.localStorage.getItem(key)
    return value ? JSON.parse(value) as T : fallback
  } catch {
    return fallback
  }
}

function writeStoredValue<T>(key: string, value: T) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // storage may be disabled
  }
}

function safeSocialProfile(value: string, hosts: string[]): string | null {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password && !url.port
      && hosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`)) ? url.toString() : null
  } catch {
    return null
  }
}

function contentValue(value: string | undefined, fallback: string | null, validate: (input: string) => string | null) {
  return value === undefined ? fallback : value.trim() ? validate(value.trim()) : null
}

function resolveFooterSocial(content: SiteContentOverrides, fallback: FooterSocialLinks): FooterSocialLinks {
  const whatsappPhone = content.platformWhatsappPhone === undefined
    ? fallback.whatsappPhone
    : normalizeWhatsAppNumber(content.platformWhatsappPhone)
  const contactEmail = contentValue(content.platformContactEmail, fallback.contactEmail, (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value.toLowerCase() : null)
  const contactPhone = contentValue(content.platformContactPhone, fallback.contactPhone, normalizeWhatsAppNumber)
  return {
    facebookUrl: contentValue(content.platformFacebookUrl, fallback.facebookUrl, (value) => safeSocialProfile(value, ['facebook.com', 'fb.com'])),
    xUrl: contentValue(content.platformXUrl, fallback.xUrl, (value) => safeSocialProfile(value, ['x.com', 'twitter.com'])),
    youtubeUrl: contentValue(content.platformYoutubeUrl, fallback.youtubeUrl, (value) => safeSocialProfile(value, ['youtube.com', 'youtu.be'])),
    whatsappPhone,
    whatsappUrl: content.platformWhatsappPhone === undefined ? fallback.whatsappUrl : whatsappPhone ? `https://wa.me/${whatsappPhone}` : null,
    contactEmail,
    contactPhone,
  }
}

function ProductResults({ search, category, filterQuery, page, view, onPageChange, onResultCount }: { search: string; category: string; filterQuery: string; page: number; view: 'grid' | 'list'; onPageChange: (page: number) => void; onResultCount?: Dispatch<SetStateAction<CategoryResultCount | null>> }) {
  const [listings, setListings] = useState<Listing[]>([])
  const [pagination, setPagination] = useState<{ page: number; limit: number; total: number; hasMore: boolean } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams(filterQuery)
    params.set('limit', '12')
    params.set('page', String(page))
    if (search) params.set('q', search)
    if (category) params.set('category', category)
    setLoading(true)
    setError('')
    marketplaceFetch(`/api/v1/marketplace/products?${params}`, { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json() as { data?: Listing[]; pagination?: { page: number; limit: number; total: number; hasMore: boolean }; error?: { message?: string } }
        if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Listings could not be loaded.')
        setListings(result.data)
        setPagination(result.pagination ?? null)
        onResultCount?.({
          key: `${category}|${new URLSearchParams(filterQuery).get('subcategory') ?? ''}`,
          total: result.pagination?.total ?? result.data.length,
        })
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setError('Listings could not be loaded.')
          onResultCount?.({ key: `${category}|${new URLSearchParams(filterQuery).get('subcategory') ?? ''}`, total: 0 })
        }
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [search, category, filterQuery, page, retry, onResultCount])

  if (loading) return <div className={`listing-grid ${view === 'list' ? 'list-view' : ''}`} aria-label="Loading listings">{Array.from({ length: 4 }, (_, index) => <div className="listing-skeleton" key={index} />)}</div>
  if (error) return <div className="catalogue-message" role="alert"><strong>Listings are unavailable.</strong><span>{error}</span><button type="button" onClick={() => setRetry((value) => value + 1)}>Retry</button></div>
  if (!listings.length) return <div className="catalogue-message catalogue-empty-state"><strong>{marketplaceEmptyState.title}</strong><span>{marketplaceEmptyState.description}</span><div><Link to="/marketplace#category-guide">Browse categories</Link><Link to="/marketplace#products">View all listings</Link></div></div>
  return <>
    <div className={`listing-grid ${view === 'list' ? 'list-view' : ''}`}>{listings.map((listing, index) => <article className="listing-card" key={listing.reference}>
      <Link to={`/marketplace/products/${encodeURIComponent(listing.slug)}`} className="listing-image">
        {listing.imageUrl ? <img src={listing.imageUrl} alt={listing.title} loading={index < 4 ? 'eager' : 'lazy'} decoding="async" fetchPriority={index === 0 ? 'high' : 'auto'} width="640" height="480" /> : <span aria-label="No product image">No image</span>}
        {listing.featured && <b>Featured</b>}
      </Link>
      <div className="listing-info"><small><MapPin size={11} /> {listing.town}, {listing.county}</small><Link to={`/marketplace/products/${encodeURIComponent(listing.slug)}`}><strong>{listing.title}</strong></Link>{listing.shopName && listing.shopSlug && <Link to={`/marketplace/shops/${encodeURIComponent(listing.shopSlug)}`}><small>{listing.shopName}</small></Link>}<div><b>KSh {new Intl.NumberFormat('en-KE').format(listing.priceKes)}</b><span>{listing.negotiable ? 'Negotiable' : listing.condition.replaceAll('_', ' ')}</span></div></div>
      <Link className="listing-whatsapp-cta" to={`/marketplace/products/${encodeURIComponent(listing.slug)}?intent=whatsapp`} aria-label={`Pay contact fee to reach the seller of ${listing.title} on WhatsApp`}><FaWhatsapp size={15} /> WhatsApp seller</Link>
    </article>)}</div>
    {pagination && pagination.total > pagination.limit && <nav className="catalogue-pagination" aria-label="Product pages"><button type="button" disabled={pagination.page <= 1} onClick={() => onPageChange(pagination.page - 1)}>Previous</button><span>Page {pagination.page} · {pagination.total} listings</span><button type="button" disabled={!pagination.hasMore} onClick={() => onPageChange(pagination.page + 1)}>Next</button></nav>}
  </>
}

type LaundryRoutePage = 'home' | 'services' | 'pricing' | 'book' | 'track' | 'how-it-works' | 'gallery' | 'about' | 'contact' | 'faqs'

const laundryNavigation: { label: string; path: string; page: LaundryRoutePage }[] = [
  { label: 'Home', path: '/laundry', page: 'home' },
  { label: 'Services', path: '/laundry/services', page: 'services' },
  { label: 'Pricing', path: '/laundry/pricing', page: 'pricing' },
  { label: 'Book Pickup', path: '/laundry/book', page: 'book' },
  { label: 'Track Booking', path: '/laundry/track', page: 'track' },
  { label: 'Gallery', path: '/laundry/gallery', page: 'gallery' },
  { label: 'About', path: '/laundry/about', page: 'about' },
  { label: 'Contact', path: '/laundry/contact', page: 'contact' },
]

const laundryPageIntro: Partial<Record<LaundryRoutePage, { title: string; description: string; image: string }>> = {
  services: { title: 'Laundry Services', description: 'Careful cleaning and dependable collection for everyday clothes and home essentials.', image: '/images/laundry-ironing.jpg' },
  pricing: { title: 'Simple, Clear Pricing', description: 'Tell us what you need and get a confirmed quote before any service begins.', image: '/images/laundry-bedding.jpg' },
  book: { title: 'Book a Pickup', description: 'Share your contact details and pickup location. Our team will confirm the collection with you.', image: '/images/laundry-pickup.jpg' },
  track: { title: 'Track Your Laundry', description: 'Check the latest status of a pickup request using your booking reference.', image: '/images/laundry-express.jpg' },
  'how-it-works': { title: 'Fresh Laundry, Made Simple', description: 'From pickup to return, MATRIX keeps your laundry routine straightforward.', image: '/images/laundry-wash-fold.jpg' },
  gallery: { title: 'Our Laundry Services', description: 'A closer look at the care and finishing behind every service.', image: '/images/laundry-dry-cleaning.jpg' },
  about: { title: 'About MATRIX Laundry', description: 'Convenient local laundry care built around quality, communication and your time.', image: '/images/laundry-ironing.jpg' },
  contact: { title: 'Contact MATRIX', description: 'Questions about a booking or service? Get in touch with our team.', image: '/images/laundry-pickup.jpg' },
  faqs: { title: 'How Can We Help?', description: 'Answers to common questions about pickups, laundry care and booking status.', image: '/images/laundry-bedding.jpg' },
}

function LaundryPage({ page }: { page: LaundryRoutePage }) {
  const [settings, setSettings] = useState<LaundryPageSettings>(() => readStoredValue(laundrySettingsStorageKey, defaultLaundrySettings))
  const [form, setForm] = useState({ name: '', phone: '', location: '', locationLatitude: null as number | null, locationLongitude: null as number | null })
  const [bookingLocations, setBookingLocations] = useState<LaundryLocation[]>([])
  const [locationsError, setLocationsError] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState('')
  const [bookingError, setBookingError] = useState('')
  const [bookingConfirmation, setBookingConfirmation] = useState<PersistedLaundryBooking | null>(null)
  const [trackingReference, setTrackingReference] = useState('')
  const [trackingPhone, setTrackingPhone] = useState('')
  const [trackedBooking, setTrackedBooking] = useState<PersistedLaundryBooking | LaundryBooking | null>(null)
  const [trackingError, setTrackingError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const siteContent = usePlatformSiteContent()
  const whatsappNumber = normalizeWhatsAppNumber(siteContent.platformWhatsappPhone ?? '')
  const whatsappUrl = whatsappNumber ? `https://wa.me/${whatsappNumber}` : null
  const supportPhone = siteContent.platformContactPhone || settings.phone
  const supportEmail = siteContent.platformContactEmail || settings.email
  useEffect(() => {
    setSettings(readStoredValue(laundrySettingsStorageKey, defaultLaundrySettings))
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    fetch(new URL('/api/v1/laundry/locations', kitzOrigin), { signal: controller.signal, credentials: 'omit' })
      .then(async (response) => {
        const result = await response.json() as { data?: LaundryLocation[]; error?: { message?: string } }
        if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Pickup locations are unavailable.')
        setBookingLocations(result.data)
        setLocationsError('')
      })
      .catch(() => {
        if (!controller.signal.aborted) setLocationsError('Pickup locations could not be loaded. You can still pin your location.')
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const titles: Record<LaundryRoutePage, string> = {
      home: 'MATRIX Laundry | Fresh care, collected and returned',
      services: 'Laundry Services | MATRIX Laundry',
      pricing: 'Pricing & Quotations | MATRIX Laundry',
      book: 'Book a Pickup | MATRIX Laundry',
      track: 'Track a Booking | MATRIX Laundry',
      'how-it-works': 'How It Works | MATRIX Laundry',
      gallery: 'Laundry Gallery | MATRIX Laundry',
      about: 'About MATRIX Laundry',
      contact: 'Contact MATRIX Laundry',
      faqs: 'Laundry FAQs | MATRIX Laundry',
    }
    const descriptions: Record<LaundryRoutePage, string> = {
      home: 'Convenient laundry pickup and garment care from MATRIX Laundry in Machakos.',
      services: 'Explore wash and fold, dry cleaning, ironing, bedding care and pickup services.',
      pricing: 'Request a laundry quotation from MATRIX. Current service prices are not yet published.',
      book: 'Request laundry pickup with your name, phone number and pickup location.',
      track: 'Check the latest recorded status for your MATRIX Laundry booking.',
      'how-it-works': 'See how MATRIX Laundry pickup, garment care and return works.',
      gallery: 'View the MATRIX Laundry service and garment care gallery.',
      about: 'Learn about MATRIX Laundry and our approach to convenient local garment care.',
      contact: 'Contact MATRIX Laundry for booking, quotation and customer support.',
      faqs: 'Answers to common MATRIX Laundry booking and service questions.',
    }
    document.title = titles[page]
    let description = document.querySelector<HTMLMetaElement>('meta[name="description"]')
    if (!description) {
      description = document.createElement('meta')
      description.name = 'description'
      document.head.append(description)
    }
    description.content = descriptions[page]
    window.scrollTo(0, 0)
  }, [page])

  useEffect(() => {
    if (!menuOpen) return
    const previousOverflow = document.body.style.overflow
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuOpen(false) }
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [menuOpen])

  const serviceCards = [
    { title: 'Wash & Fold', description: 'Freshly washed and neatly folded clothes.', icon: Shirt, image: '/images/laundry-ironing.jpg' },
    { title: 'Ironing Service', description: 'Crisp and wrinkle-free clothes.', icon: CheckCircle2, image: '/images/laundry-pickup.jpg' },
    { title: 'Dry Cleaning', description: 'Premium cleaning for delicate fabrics.', icon: Sparkles, image: '/images/laundry-wash-fold.jpg' },
    { title: 'Bedding Service', description: 'Clean and fresh bedding for better sleep.', icon: PackageCheck, image: '/images/laundry-bedding.jpg' },
    { title: 'Express Laundry', description: 'Quick turnaround for time-sensitive requests when you need items back fast.', icon: Clock3, image: '/images/laundry-express.jpg' },
    { title: 'Pickup & Delivery', description: 'Convenient collection and return service for busy homes and offices.', icon: Truck, image: '/images/laundry-wash-fold.jpg' },
  ]

  const steps = [
    { title: 'Choose Your Service', description: 'Select the care option that fits your laundry needs and schedule.' },
    { title: 'Schedule Your Pickup', description: 'Tell us when and where we should collect your clothes.' },
    { title: 'We Clean Your Clothes', description: 'Our team washes, dries and finishes everything with care.' },
    { title: 'Receive Your Fresh Laundry', description: 'We return your garments clean, folded and ready to wear.' },
  ]

  const benefits = [
    { title: 'Convenient Pickup and Delivery', description: 'Simple collection and return scheduling for busy households and offices.', icon: Truck },
    { title: 'Professional Garment Care', description: 'Careful handling to keep your clothes fresh, neat and in great condition.', icon: ShieldCheck },
    { title: 'Reliable Service', description: 'Punctual support from a team focused on dependable results.', icon: BadgeCheck },
    { title: 'Customer Support', description: 'Friendly assistance whenever you need help with timing or service details.', icon: Phone },
  ]

  const gallery = serviceCards.map((service) => ({ src: service.image, alt: `${service.title} laundry service` }))
  const homeNavigation = laundryNavigation.filter((item) => ['home', 'services', 'pricing', 'about', 'contact'].includes(item.page))
  const visibleLaundryNavigation = page === 'home' ? homeNavigation : laundryNavigation

  const validateForm = () => {
    const nextErrors: Record<string, string> = {}
    const cleanedName = form.name.trim()
    const cleanedPhone = form.phone.trim()

    if (!cleanedName) nextErrors.name = 'Please enter your full name.'
    if (!cleanedPhone) nextErrors.phone = 'Phone number is required.'
    else {
      const digits = cleanedPhone.replace(/\D/g, '')
      const normalized = digits.startsWith('0') ? `254${digits.slice(1)}` : digits
      if (!/^254[17]\d{8}$/.test(normalized)) nextErrors.phone = 'Use a valid Kenyan mobile number, for example 0712 345 678.'
    }
    const hasPinnedLocation = Number.isFinite(form.locationLatitude) && Number.isFinite(form.locationLongitude)
    if (!hasPinnedLocation && !bookingLocations.some((location) => location.name === form.location)) nextErrors.location = 'Choose an admin-listed location or pin your current location.'
    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setNotice('')
    setBookingError('')
    setBookingConfirmation(null)
    if (!validateForm()) return
    setSubmitting(true)
    try {
      const selectedLocation = bookingLocations.find((location) => location.name === form.location)
      const payload = {
        name: form.name.trim(),
        phone: form.phone.trim(),
        ...(form.locationLatitude !== null && form.locationLongitude !== null
          ? { locationLatitude: form.locationLatitude, locationLongitude: form.locationLongitude }
          : { areaId: selectedLocation!.id }),
      }
      const response = await fetch(new URL('/api/v1/laundry/bookings', kitzOrigin), {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': crypto.randomUUID() },
        body: JSON.stringify(payload),
      })
      const result = await response.json() as { data?: Pick<PersistedLaundryBooking, 'id' | 'reference' | 'status' | 'createdAt'>; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Your pickup request could not be saved.')
      setBookingConfirmation({
        ...result.data,
        name: form.name.trim(),
        phone: form.phone.trim(),
        location: form.locationLatitude !== null ? 'Pinned location' : form.location,
        ...(form.locationLatitude !== null && form.locationLongitude !== null ? { locationLatitude: form.locationLatitude, locationLongitude: form.locationLongitude } : {}),
      })
      setNotice('Your pickup request has been received. Our team will contact you shortly to confirm the collection time.')
      setForm({ name: '', phone: '', location: '', locationLatitude: null, locationLongitude: null })
      setErrors({})
    } catch (issue) {
      setBookingError(issue instanceof Error ? issue.message : 'Your pickup request could not be saved.')
    } finally {
      setSubmitting(false)
    }
  }

  const trackLaundryBooking = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setTrackedBooking(null)
    setTrackingError('')
    const normalizedPhone = normalizeWhatsAppNumber(trackingPhone)
    if (!normalizedPhone || !trackingReference.trim()) {
      setTrackingError('Enter the booking reference and the Kenyan mobile number used to book.')
      return
    }
    try {
      const response = await fetch(new URL('/api/v1/laundry/track', kitzOrigin), {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference: trackingReference.trim(), phone: trackingPhone.trim() }),
      })
      const result = await response.json() as { data?: PersistedLaundryBooking; error?: { message?: string } }
      if (response.ok && result.data) {
        setTrackedBooking(result.data)
        return
      }
      if (response.status !== 404) throw new Error(result.error?.message ?? 'Booking tracking is unavailable.')
    } catch {
      // Fall through to locally stored references created before database booking was connected.
    }
    const legacy = readStoredValue<LaundryBooking[]>(laundryBookingsStorageKey, []).find((booking) => booking.id.toLowerCase() === trackingReference.trim().toLowerCase() && normalizeWhatsAppNumber(booking.phone) === normalizedPhone)
    if (!legacy) return setTrackingError('No matching booking was found. Check the details or contact support.')
    setTrackedBooking(legacy)
  }

  const statusLabel = (status: LaundryBooking['status'] | PersistedLaundryBooking['status']) => ({ new: 'Pickup requested', confirmed: 'Confirmed', pickup_scheduled: 'Pickup scheduled', collected: 'Collected', washing: 'Washing', drying: 'Drying', ironing_folding: 'Ironing and folding', ready: 'Ready for delivery', ready_for_delivery: 'Ready for delivery', out_for_delivery: 'Out for delivery', completed: 'Completed', cancelled: 'Cancelled' })[status]
  const laundryTimeline = ['new', 'confirmed', 'pickup_scheduled', 'collected', 'washing', 'drying', 'ironing_folding', 'ready_for_delivery', 'out_for_delivery', 'completed'] as const

  const mapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(settings.locationQuery)}`
  const pageIntro = laundryPageIntro[page]

  return <main className={`laundry-page-shell${page === 'home' ? ' laundry-shell-home' : ''}`}>
    <header className="laundry-header">
      <div className="laundry-header-inner">
        <Link to="/laundry" className="laundry-brand" aria-label="MATRIX Laundry home">
          <SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /><span className="laundry-brand-label">LAUNDRY</span>
        </Link>

        <button className="laundry-menu-toggle" type="button" aria-expanded={menuOpen} aria-controls="laundry-navigation" onClick={() => setMenuOpen((open) => !open)}>
          <LayoutGrid size={18} /><span>{menuOpen ? 'Close menu' : 'Menu'}</span>
        </button>
        {menuOpen && <button className="laundry-menu-backdrop" type="button" aria-label="Close laundry navigation" onClick={() => setMenuOpen(false)} />}
        <nav id="laundry-navigation" className={`laundry-nav${menuOpen ? ' is-open' : ''}`} aria-label="Laundry navigation">
          {visibleLaundryNavigation.map((item) => <Link key={item.path} className={`laundry-nav-link${page === item.page ? ' is-active' : ''}`} to={item.path} aria-current={page === item.page ? 'page' : undefined} onClick={() => setMenuOpen(false)}>{item.label}</Link>)}
        </nav>
        <Link className="laundry-header-cta" to="/laundry/book"><CalendarDays size={16} /><span>Book a Pickup</span><ArrowRight size={15} /></Link>

      </div>
    </header>

    <main className={`laundry-main laundry-page-${page}`}>
      {pageIntro && <section className={`laundry-subpage-hero laundry-subpage-hero-${page}`}>
        <img src={pageIntro.image} alt="" aria-hidden="true" loading="eager" decoding="async" />
        <div className="laundry-subpage-hero-shade" />
        <div className="laundry-subpage-hero-copy"><span className="hero-kicker"><Sparkles size={14} /> MATRIX LAUNDRY</span><h1>{pageIntro.title}</h1><p>{pageIntro.description}</p></div>
        <Link className="laundry-subpage-hero-cta" to="/laundry/book"><CalendarDays size={16} />Book a Pickup <ArrowRight size={15} /></Link>
      </section>}
      {page === 'home' && <section className="laundry-hero">
        <div className="laundry-hero-copy">
          <span className="hero-kicker"><Sparkles size={14} /> PREMIUM LAUNDRY SERVICES</span>
          <h1>Clean Clothes.<br /><em>Fresh You.</em></h1>
          <p>Professional laundry services in {settings.locationLabel} and beyond. Wash, dry, iron and deliver — fast, fresh and reliable.</p>
          <div className="laundry-hero-actions">
            <Link className="primary-action" to="/laundry/book"><CalendarDays size={17} />Book a Pickup <ArrowRight size={16} /></Link>
            <Link className="secondary-action" to="/laundry/how-it-works"><CircleHelp size={17} />How It Works</Link>
          </div>
          <div className="laundry-hero-badges" aria-label="Service highlights">
            <div><ShieldCheck size={18} /><span><strong>Trusted Service</strong><small>Care you can count on</small></span></div>
            <div><Zap size={18} /><span><strong>Fast Turnaround</strong><small>Fresh without the wait</small></span></div>
            <div><BadgeCheck size={18} /><span><strong>100% Satisfaction</strong><small>Made for your routine</small></span></div>
          </div>
        </div>

        <div className="laundry-hero-media" aria-hidden="true">
          <img src="/e34880c5-f9b0-4d1d-9056-d3c2d8d50ffc.png" alt="" loading="eager" fetchPriority="high" decoding="async" />
        </div>
      </section>}

      {(page === 'home' || page === 'services') && <section id="services" className="laundry-section">
        <div className="section-heading">
          <div>
            <span className="section-kicker">OUR SERVICES</span>
            <h2>{page === 'home' ? 'Our Laundry Services' : 'Everything you need for clean, fresh clothes'}</h2>
            {page === 'home' && <p>Choose the service that fits your needs</p>}
          </div>
        </div>

        <div className="service-grid">
          {(page === 'home' ? serviceCards.slice(0, 4) : serviceCards).map(({ title, description, icon: Icon, image }) => (
            <article className="service-card" key={title}>
              <img className="service-card-image" src={image} alt={`${title} service`} loading="lazy" decoding="async" />
              <div className="service-card-copy">
                <div className="service-icon"><Icon size={22} /></div>
                <div><h3>{title}</h3><p>{description}</p></div>
                <Link to={`/laundry/book?service=${encodeURIComponent(title)}`} aria-label={`Book ${title}`}>Book Now <ArrowRight size={14} /></Link>
              </div>
            </article>
          ))}
        </div>
        {page === 'home' && <section className="laundry-booking-cta">
          <PackageCheck size={40} aria-hidden="true" />
          <div><h2>Need laundry services today?</h2><p>Book now and let MATRIX Laundry take care of the rest.</p></div>
          <Link className="laundry-booking-cta-button" to="/laundry/book">Book a Pickup <ArrowRight size={16} /></Link>
          {whatsappUrl && <a className="laundry-booking-whatsapp" href={`${whatsappUrl}?text=${encodeURIComponent('Hello MATRIX Laundry, I would like to book a pickup.')}`} target="_blank" rel="noreferrer"><FaWhatsapp size={19} /> Chat with us</a>}
        </section>}
      </section>}

      {page === 'pricing' && <section id="pricing" className="laundry-section laundry-pricing-section">
        <div className="section-heading">
          <div>
            <span className="section-kicker">PRICING</span>
            <h2>Clear quote before we begin</h2>
          </div>
        </div>
        <div className="pricing-notice">
          <div className="service-icon"><BadgeCheck size={24} /></div>
          <div><h3>We confirm the price with you first</h3><p>Current service rates have not been published. Send a pickup request or contact us for a quote; no charge is taken through this form.</p></div>
          <Link className="text-action" to="/laundry/book">Request a quotation <ArrowRight size={15} /></Link>
          {whatsappUrl && <a className="primary-action" href={`${whatsappUrl}?text=${encodeURIComponent('Hello MATRIX Laundry, please share your current service prices.')}`} target="_blank" rel="noreferrer"><FaWhatsapp size={17} /> Request prices</a>}
        </div>
      </section>}

      {page === 'how-it-works' && <section className="laundry-section how-it-works">
        <div className="section-heading center-heading">
          <div>
            <span className="section-kicker">HOW IT WORKS</span>
            <h2>Simple steps to fresh laundry</h2>
          </div>
        </div>

        <div className="steps-grid">
          {steps.map((step, index) => (
            <article className="step-card" key={step.title}>
              <span className="step-number">0{index + 1}</span>
              <h3>{step.title}</h3>
              <p>{step.description}</p>
            </article>
          ))}
        </div>
      </section>}

      {page === 'book' && <section id="booking" className="laundry-booking-section">
        <div className="booking-copy">
          <span className="section-kicker">BOOKING</span>
          <h2>Schedule Your Laundry Pickup</h2>
          <p>Enter your name and phone number, then choose a listed pickup location or pin your current location.</p>
          <div className="booking-summary">
            <div><MapPin size={18} /><span>{settings.locationLabel}</span></div>
            {supportPhone && <div><Phone size={18} /><span>{supportPhone}</span></div>}
            <div><CalendarDays size={18} /><span>Flexible pickup scheduling</span></div>
          </div>
        </div>

        <form className="laundry-booking-form" onSubmit={handleSubmit} noValidate>
          <div className="booking-fields">
            <div className="field-group">
              <label htmlFor="laundry-name">Full Name</label>
              <input id="laundry-name" name="name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="Your full name" aria-invalid={Boolean(errors.name)} />
              {errors.name && <small className="field-error">{errors.name}</small>}
            </div>

            <div className="field-group">
              <label htmlFor="laundry-phone">Phone Number</label>
              <input id="laundry-phone" name="phone" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} placeholder="0712 345 678" inputMode="tel" aria-invalid={Boolean(errors.phone)} />
              {errors.phone && <small className="field-error">{errors.phone}</small>}
            </div>

            <div className="field-group wide">
              <label htmlFor="laundry-location">Pickup location</label>
              <select id="laundry-location" value={form.locationLatitude !== null ? '' : form.location} onChange={(event) => setForm({ ...form, location: event.target.value, locationLatitude: null, locationLongitude: null })} aria-invalid={Boolean(errors.location)}>
                <option value="">Choose an admin-listed location</option>
                {bookingLocations.map((location) => <option key={location.id} value={location.name}>{location.name}</option>)}
              </select>
              {locationsError && <small>{locationsError}</small>}
              <button type="button" className="secondary-action" onClick={() => {
                if (!navigator.geolocation) {
                  setErrors({ ...errors, location: 'Location pinning is not supported by this browser.' })
                  return
                }
                navigator.geolocation.getCurrentPosition(
                  ({ coords }) => {
                    setForm((current) => ({ ...current, location: '', locationLatitude: coords.latitude, locationLongitude: coords.longitude }))
                    setErrors((current) => ({ ...current, location: '' }))
                  },
                  () => setErrors((current) => ({ ...current, location: 'Could not get your location. Allow location access or choose a listed location.' })),
                  { enableHighAccuracy: true, timeout: 10000 },
                )
              }}><MapPin size={16} /> Pin my current location</button>
              {form.locationLatitude !== null && form.locationLongitude !== null && <small>Location pinned: {form.locationLatitude.toFixed(5)}, {form.locationLongitude.toFixed(5)}</small>}
              {errors.location && <small className="field-error">{errors.location}</small>}
            </div>
          </div>

          <div className="booking-submit-row">
            <button type="submit" className="booking-button" disabled={submitting}>
              {submitting ? <><LoaderCircle size={16} className="spinner" /> Sending request...</> : 'Request Laundry Pickup'}
            </button>
          </div>
          {bookingError && <p className="field-error" role="alert">{bookingError}</p>}

          {notice && bookingConfirmation && <div className="booking-message booking-confirmation" role="status" aria-live="polite">
            <span className="status-pill confirmation-status">{statusLabel(bookingConfirmation.status)}</span>
            <strong>Booking {bookingConfirmation.reference}</strong>
            <span>{notice}</span>
            <dl>
              <div><dt>Customer</dt><dd>{bookingConfirmation.name}</dd></div>
              <div><dt>Pickup location</dt><dd>{bookingConfirmation.location}</dd></div>
            </dl>
            {whatsappUrl && <a className="booking-support-link" href={`${whatsappUrl}?text=${encodeURIComponent(`Hello MATRIX Laundry, I need help with booking ${bookingConfirmation.reference}.`)}`} target="_blank" rel="noreferrer"><FaWhatsapp size={16} /> Contact support</a>}
            <small>Keep this reference. Your booking is saved in the laundry system; email and SMS confirmations are not configured.</small>
          </div>}
        </form>
      </section>}

      {page === 'track' && <section id="track-booking" className="laundry-section tracking-section">
        <div className="section-heading">
          <div><span className="section-kicker">ORDER STATUS</span><h2>Track a laundry request</h2></div>
        </div>
        <div className="tracking-layout">
          <form className="tracking-form" onSubmit={trackLaundryBooking}>
            <p>Look up the latest status recorded by the laundry team using your booking reference and phone number.</p>
            <div className="field-group"><label htmlFor="tracking-reference">Booking reference</label><input id="tracking-reference" value={trackingReference} onChange={(event) => setTrackingReference(event.target.value)} placeholder="LAUN-..." autoComplete="off" /></div>
            <div className="field-group"><label htmlFor="tracking-phone">Booking phone number</label><input id="tracking-phone" type="tel" inputMode="tel" value={trackingPhone} onChange={(event) => setTrackingPhone(event.target.value)} placeholder="0712 345 678" /></div>
            <button type="submit" className="booking-button">Check status</button>
            <small>Use the booking reference and phone number provided when the request was saved.</small>
            {trackingError && <p className="field-error" role="alert">{trackingError}</p>}
          </form>
          {trackedBooking && <article className="tracking-result" aria-live="polite">
            <span className="status-pill tracking-status">{statusLabel(trackedBooking.status)}</span>
            <h3>{'reference' in trackedBooking ? trackedBooking.reference : trackedBooking.id}</h3>
            <p>Pickup location: {trackedBooking.location}</p>
            <ol className="status-timeline">
              {laundryTimeline.map((status) => <li className={laundryTimeline.indexOf(trackedBooking.status === 'ready' ? 'ready_for_delivery' : trackedBooking.status as typeof laundryTimeline[number]) >= laundryTimeline.indexOf(status) ? 'is-complete' : ''} key={status}><span />{statusLabel(status)}</li>)}
            </ol>
            {whatsappUrl && <a className="booking-support-link" href={`${whatsappUrl}?text=${encodeURIComponent(`Hello MATRIX Laundry, I need an update on booking ${'reference' in trackedBooking ? trackedBooking.reference : trackedBooking.id}.`)}`} target="_blank" rel="noreferrer"><FaWhatsapp size={16} /> Contact support</a>}
          </article>}
        </div>
      </section>}

      {page === 'about' && <section className="laundry-section">
        <div className="section-heading">
          <div>
            <span className="section-kicker">WHY CHOOSE US</span>
            <h2>Service built around convenience and care</h2>
          </div>
        </div>

        <div className="benefits-grid">
          {benefits.map(({ title, description, icon: Icon }) => (
            <article className="benefit-card" key={title}>
              <div className="benefit-icon"><Icon size={22} /></div>
              <h3>{title}</h3>
              <p>{description}</p>
            </article>
          ))}
        </div>
        {page === 'about' && <div className="about-story-grid">
          <article><span className="section-kicker">OUR MISSION</span><h3>Make laundry day feel lighter.</h3><p>We help homes and professionals reclaim time through convenient collection and attentive care for everyday clothing and household essentials.</p></article>
          <article><span className="section-kicker">OUR APPROACH</span><h3>Care, clarity, and dependable service.</h3><p>We listen to your instructions, confirm the pickup plan, and keep communication straightforward from request to return.</p></article>
        </div>}
      </section>}

      {page === 'gallery' && <section className="laundry-section gallery-section">
        <div className="section-heading">
          <div>
            <span className="section-kicker">GALLERY</span>
            <h2>Clean, cared-for clothes and spotless essentials</h2>
          </div>
        </div>

        <div className="gallery-grid">
          {gallery.map((image, index) => (
            <figure className="gallery-item" key={image.src + index}>
              <img src={image.src} alt={image.alt} loading="lazy" decoding="async" />
            </figure>
          ))}
        </div>
      </section>}

      {page === 'contact' && <section className="laundry-location-section">
        <div className="location-card">
          <div className="section-heading compact-heading">
            <div>
              <span className="section-kicker">LOCATION & CONTACT</span>
              <h2>Serving {settings.locationLabel}</h2>
            </div>
          </div>

          <div className="location-details">
            <div className="detail-row"><MapPin size={18} /><span>{settings.locationLabel}</span></div>
            {supportPhone && <div className="detail-row"><Phone size={18} /><a href={`tel:${supportPhone}`}>{supportPhone}</a></div>}
            {supportEmail && <div className="detail-row"><Mail size={18} /><a href={`mailto:${supportEmail}`}>{supportEmail}</a></div>}
            {!supportPhone && !supportEmail && !whatsappUrl && <p>Customer support contact details are not yet configured.</p>}
          </div>

          <div className="location-actions">
            <a href={mapUrl} target="_blank" rel="noreferrer" className="primary-action">View location</a>
            {supportPhone && <a href={`tel:${supportPhone}`} className="secondary-action">Call us</a>}
          </div>
        </div>

        <div className="info-card">
          <h3>Pickup coverage</h3>
          <p>Our service is tailored to homes, apartments and businesses in and around {settings.locationLabel}.</p>
          <ul>
            <li>Reliable weekly or on-demand pickup</li>
            <li>Flexible scheduling for busy routines</li>
            <li>We use your contact details to coordinate pickup and answer booking questions.</li>
          </ul>
          <div className="laundry-privacy-note"><strong>Privacy for pickup requests</strong><p>Requests are currently saved in this browser on this device, not sent to a shared laundry system. Avoid adding sensitive information to your instructions.</p><Link to="/privacy">Read the Privacy Statement <ArrowRight size={14} /></Link></div>
        </div>
      </section>}

      {page === 'faqs' && <section className="laundry-section faq-section">
        <div className="section-heading">
          <div>
            <span className="section-kicker">TRUST & SUPPORT</span>
            <h2>Helpful answers before you book</h2>
          </div>
        </div>

        <div className="faq-grid">
          <details className="faq-card"><summary>How do I schedule a pickup?</summary><p>Fill in the booking form with your service, pickup area and preferred timing. We will confirm the collection details shortly.</p></details>
          <details className="faq-card"><summary>Do you offer flexible timing?</summary><p>Share your preferred date and time in the form to help us plan the pickup around your schedule.</p></details>
          <details className="faq-card"><summary>How do you handle delicate items?</summary><p>Tell us about delicate fabrics or special pieces in your booking instructions so the team can discuss suitable care.</p></details>
          <details className="faq-card"><summary>Where can I see your prices?</summary><p>Rates have not yet been published online. Request a quotation before confirming service.</p><Link to="/laundry/pricing">Pricing &amp; quotations <ArrowRight size={14} /></Link></details>
          <details className="faq-card"><summary>How can I follow my booking?</summary><p>Use your booking reference and booking phone number on the tracking page. Status is shown when the laundry team updates it.</p><Link to="/laundry/track">Track a booking <ArrowRight size={14} /></Link></details>
          <details className="faq-card"><summary>How do I contact support?</summary><p>Call, email or message us using the contact details on our support page.</p><Link to="/laundry/contact">Contact support <ArrowRight size={14} /></Link></details>
        </div>
      </section>}
    </main>

    <footer className="laundry-footer">
      <div className="laundry-footer-brand">
        <Link to="/laundry" className="brand-lockup" aria-label="MATRIX Laundry home">
          <SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" />
        </Link>
        <p>Fresh, reliable laundry care for busy households and professionals in Machakos.</p>
      </div>

      <div className="laundry-footer-links">
        <div>
          <h3>Quick links</h3>
          <Link to="/laundry">Home</Link>
          <Link to="/laundry/how-it-works">How it works</Link>
          <Link to="/laundry/faqs">FAQs</Link>
          <Link to="/privacy">Privacy statement</Link>
        </div>
        <div>
          <h3>Services</h3>
          <Link to="/laundry/services">All services</Link>
          <Link to="/laundry/pricing">Pricing &amp; quotations</Link>
          <Link to="/laundry/track">Track booking</Link>
        </div>
        <div>
          <h3>Contact</h3>
          {supportPhone && <a href={`tel:${supportPhone}`}>{supportPhone}</a>}
          {supportEmail && <a href={`mailto:${supportEmail}`}>{supportEmail}</a>}
          <span>{settings.locationLabel}</span>
        </div>
      </div>
    </footer>
    {whatsappUrl && <a className="laundry-whatsapp-float" href={`${whatsappUrl}?text=${encodeURIComponent('Hello MATRIX Laundry, I have a question about your laundry service.')}`} target="_blank" rel="noreferrer" aria-label="Contact MATRIX Laundry on WhatsApp"><FaWhatsapp size={22} /><span>Chat with us</span></a>}
  </main>
}

function LaundryHomePage() { return <LaundryPage page="home" /> }
function LaundryServicesPage() { return <LaundryPage page="services" /> }
function LaundryPricingPage() { return <LaundryPage page="pricing" /> }
function LaundryBookingPage() { return <LaundryPage page="book" /> }
function LaundryTrackingPage() { return <LaundryPage page="track" /> }
function LaundryHowItWorksPage() { return <LaundryPage page="how-it-works" /> }
function LaundryGalleryPage() { return <LaundryPage page="gallery" /> }
function LaundryAboutPage() { return <LaundryPage page="about" /> }
function LaundryContactPage() { return <LaundryPage page="contact" /> }
function LaundryFaqsPage() { return <LaundryPage page="faqs" /> }

function LaundryNotFoundPage() {
  useEffect(() => { document.title = 'Page Not Found | MATRIX Laundry' }, [])
  return <main className="laundry-page-shell laundry-not-found"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /><span className="section-kicker">MATRIX LAUNDRY</span><h1>We could not find that page.</h1><p>The page may have moved. Choose a section to continue.</p><Link className="primary-action" to="/laundry">Back to laundry home</Link></main>
}

function LaundryAdminPage() {
  const [settings, setSettings] = useState<LaundryPageSettings>(() => readStoredValue(laundrySettingsStorageKey, defaultLaundrySettings))
  const [bookings, setBookings] = useState<LaundryBooking[]>(() => readStoredValue(laundryBookingsStorageKey, []))
  const [notice, setNotice] = useState('')

  useEffect(() => {
    setSettings(readStoredValue(laundrySettingsStorageKey, defaultLaundrySettings))
    setBookings(readStoredValue(laundryBookingsStorageKey, []))
  }, [])

  const updateSetting = <K extends keyof LaundryPageSettings>(key: K, value: LaundryPageSettings[K]) => {
    const next = { ...settings, [key]: value }
    setSettings(next)
    writeStoredValue(laundrySettingsStorageKey, next)
  }

  const saveSettings = () => {
    writeStoredValue(laundrySettingsStorageKey, settings)
    setNotice('Laundry page updated successfully.')
  }

  const toggleStatus = (bookingId: string) => {
    const next: LaundryBooking[] = bookings.map((booking) => {
      if (booking.id !== bookingId) return booking
      const status: LaundryBooking['status'] = booking.status === 'new' ? 'confirmed' : booking.status === 'confirmed' ? 'ready' : 'new'
      return { ...booking, status }
    })
    setBookings(next)
    writeStoredValue(laundryBookingsStorageKey, next)
  }

  return <main className="laundry-admin-shell">
    <header className="admin-topbar laundry-admin-header"><div><span className="admin-kicker">LAUNDRY ADMIN</span><h1>Service management</h1></div><Link to="/laundry" className="laundry-preview-link">Preview page</Link></header>

    <section className="laundry-admin-grid">
      <div className="admin-panel laundry-edit-panel">
        <header><h2>Page content</h2></header>
        <div className="laundry-form-grid">
          <label><span>Page title</span><input value={settings.title} onChange={(event) => updateSetting('title', event.target.value)} /></label>
          <label><span>Subtitle</span><input value={settings.subtitle} onChange={(event) => updateSetting('subtitle', event.target.value)} /></label>
          <label className="full-width"><span>Page description</span><textarea value={settings.description} onChange={(event) => updateSetting('description', event.target.value)} rows={4} /></label>
          <label className="full-width"><span>Hero photo URL</span><input value={settings.heroImage} onChange={(event) => updateSetting('heroImage', event.target.value)} /></label>
          <label><span>Service location</span><input value={settings.locationLabel} onChange={(event) => updateSetting('locationLabel', event.target.value)} /></label>
          <label><span>Map query</span><input value={settings.locationQuery} onChange={(event) => updateSetting('locationQuery', event.target.value)} /></label>
          <label className="full-width"><span>Booking locations (one per line)</span><textarea value={(settings.locations ?? [settings.locationLabel]).join('\n')} onChange={(event) => updateSetting('locations', event.target.value.split('\n').map((location) => location.trim()).filter(Boolean))} rows={4} /></label>
          <label><span>Phone</span><input value={settings.phone} onChange={(event) => updateSetting('phone', event.target.value)} /></label>
          <label><span>Email</span><input value={settings.email} onChange={(event) => updateSetting('email', event.target.value)} /></label>
        </div>
        <button type="button" className="laundry-admin-save" onClick={saveSettings}>Save page content</button>
        {notice && <p className="laundry-notice">{notice}</p>}
      </div>

      <div className="admin-panel laundry-bookings-panel">
        <header><h2>Pickup bookings</h2></header>
        <div className="laundry-bookings-list">
          {bookings.length === 0 ? <p className="empty-state">No pickup requests yet.</p> : bookings.map((booking) => <article key={booking.id} className="laundry-booking-item">
            <div className="laundry-booking-header">
              <strong>{booking.name}</strong>
              <span className={`booking-status ${booking.status}`}>{booking.status}</span>
            </div>
            <p><Phone size={12} /> {booking.phone}</p>
            <p><MapPin size={12} /> {booking.location}</p>
            <div className="booking-actions"><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(booking.locationLatitude !== undefined && booking.locationLongitude !== undefined ? `${booking.locationLatitude},${booking.locationLongitude}` : booking.location || settings.locationQuery)}`} target="_blank" rel="noreferrer">View location</a><button type="button" onClick={() => toggleStatus(booking.id)}>{booking.status === 'ready' ? 'Reset status' : 'Mark ready'}</button></div>
          </article>)}
        </div>
      </div>
    </section>
  </main>
}

function MarketplaceProductPage() {
  const { slug = '' } = useParams()
  const [searchParams] = useSearchParams()
  const whatsappIntent = searchParams.get('intent') === 'whatsapp'
  const [listing, setListing] = useState<(Listing & { images: string[]; contactUnlockFeeKes: number | null }) | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [selectedImage, setSelectedImage] = useState(0)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [contact, setContact] = useState<{ name: string; phone: string; whatsapp: string | null; email: string | null } | null>(null)
  const [unlockToken, setUnlockToken] = useState(() => sessionStorage.getItem(`mh_unlock_token_${slug}`) ?? '')
  const [unlockMessage, setUnlockMessage] = useState('')
  const [unlocking, setUnlocking] = useState(false)
  const [paymentPanelOpen, setPaymentPanelOpen] = useState(whatsappIntent)
  const [reportOpen, setReportOpen] = useState(false)
  const [reportMessage, setReportMessage] = useState('')
  const sellerWhatsAppNumber = contact ? normalizeWhatsAppNumber(contact.whatsapp || contact.phone) : null
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    marketplaceFetch(`/api/v1/marketplace/products/${encodeURIComponent(slug)}`, { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json() as { data?: Listing & { images: string[]; contactUnlockFeeKes: number | null }; error?: { message?: string } }
        if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'This listing is unavailable.')
        setListing(result.data)
        setSelectedImage(0)
        void marketplaceFetch(`/api/v1/marketplace/products/${encodeURIComponent(slug)}/views`, { method: 'POST', signal: controller.signal }).catch(() => undefined)
        const savedToken = sessionStorage.getItem(`mh_unlock_token_${slug}`)
        if (savedToken) {
          setUnlockToken(savedToken)
          const contactResponse = await marketplaceFetch(`/api/v1/marketplace/payments/products/${encodeURIComponent(slug)}/contact`, { method: 'POST', headers: { 'X-Unlock-Token': savedToken }, signal: controller.signal })
          if (contactResponse.ok) {
            const contactResult = await contactResponse.json() as { data: { name: string; phone: string; whatsapp: string | null; email: string | null } }
            setContact(contactResult.data)
          }
        }
      })
      .catch(() => { if (!controller.signal.aborted) setError('This listing is unavailable.') })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [slug])
  useEffect(() => {
    if (!slug) return
    setMarketHubPageMetadata({
      title: listing ? `${listing.title} in ${listing.town}, ${listing.county} | MATRIX` : 'Second-Hand Listing | MATRIX',
      description: listing
        ? `${listing.title}, ${listing.condition.replaceAll('_', ' ')} condition, listed in ${listing.town}, ${listing.county}. Browse this public listing on MATRIX Market Hub.`
        : 'Browse public second-hand listings from Kenya on MATRIX Market Hub.',
      path: `/marketplace/products/${encodeURIComponent(slug)}`,
      indexable: Boolean(listing),
    })
  }, [listing, slug])

  async function unlockSellerContact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!listing) return
    setUnlocking(true)
    setUnlockMessage('')
    try {
      const response = await marketplaceFetch('/api/v1/marketplace/payments/contact-unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, name, phone, email }),
      })
      const result = await response.json() as { data?: { free?: boolean; contact?: { name: string; phone: string; whatsapp: string | null; email: string | null }; paymentReference?: string; accessToken?: string; status?: string }; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Contact unlock could not be started.')
      if (result.data.free && result.data.contact) {
        setContact(result.data.contact)
        setUnlockMessage('Contact details are free for this product price range.')
        setPaymentPanelOpen(false)
        return
      }
      const { accessToken, paymentReference } = result.data
      if (!accessToken || !paymentReference) throw new Error('Contact unlock could not be started.')
      setUnlockToken(accessToken)
      sessionStorage.setItem(`mh_unlock_token_${slug}`, accessToken)
      sessionStorage.setItem(`mh_unlock_payment_${slug}`, paymentReference)
      setUnlockMessage('Approve the M-Pesa prompt on your phone.')
      for (let attempt = 0; attempt < 36; attempt += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 2500))
        const statusResponse = await marketplaceFetch(`/api/v1/marketplace/payments/${paymentReference}/status`, { headers: { 'X-Payment-Token': accessToken } })
        const statusResult = await statusResponse.json() as { data?: { status: string }; error?: { message?: string } }
        if (!statusResponse.ok || !statusResult.data) throw new Error(statusResult.error?.message ?? 'Payment status could not be checked.')
        if (statusResult.data.status === 'succeeded') {
          const contactResponse = await marketplaceFetch(`/api/v1/marketplace/payments/products/${encodeURIComponent(slug)}/contact`, { method: 'POST', headers: { 'X-Unlock-Token': accessToken } })
          const contactResult = await contactResponse.json() as { data?: { name: string; phone: string; whatsapp: string | null; email: string | null }; error?: { message?: string } }
          if (!contactResponse.ok || !contactResult.data) throw new Error(contactResult.error?.message ?? 'Verified contact could not be retrieved.')
          setContact(contactResult.data)
          setUnlockMessage('Payment verified. WhatsApp is ready.')
          setPaymentPanelOpen(false)
          return
        }
        if (['failed', 'cancelled', 'expired', 'reversed', 'refunded'].includes(statusResult.data.status)) {
          setUnlockMessage('Payment was not completed.')
          return
        }
      }
      setUnlockMessage('Payment is still being verified.')
    } catch {
      setUnlockMessage('Contact unlock could not be completed. Please try again.')
    } finally {
      setUnlocking(false)
    }
  }

  async function checkExistingUnlock() {
    const paymentReference = sessionStorage.getItem(`mh_unlock_payment_${slug}`)
    if (!unlockToken || !paymentReference) return
    setUnlocking(true)
    try {
      const response = await marketplaceFetch(`/api/v1/marketplace/payments/${paymentReference}/status`, { headers: { 'X-Payment-Token': unlockToken } })
      const result = await response.json() as { data?: { status: string }; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Payment status could not be checked.')
      if (result.data.status !== 'succeeded') {
        setUnlockMessage('Payment is still being verified.')
        return
      }
      const contactResponse = await marketplaceFetch(`/api/v1/marketplace/payments/products/${encodeURIComponent(slug)}/contact`, { method: 'POST', headers: { 'X-Unlock-Token': unlockToken } })
      const contactResult = await contactResponse.json() as { data?: { name: string; phone: string; whatsapp: string | null; email: string | null }; error?: { message?: string } }
      if (!contactResponse.ok || !contactResult.data) throw new Error(contactResult.error?.message ?? 'Verified contact could not be retrieved.')
      setContact(contactResult.data)
      setUnlockMessage('Payment verified. WhatsApp is ready.')
      setPaymentPanelOpen(false)
    } catch {
      setUnlockMessage('Payment status could not be checked. Please try again.')
    } finally {
      setUnlocking(false)
    }
  }

  async function reportListing(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    setReportMessage('')
    try {
      const response = await marketplaceFetch(`/api/v1/marketplace/products/${encodeURIComponent(slug)}/reports`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: formData.get('reason'), details: formData.get('details'), email: formData.get('email') }),
      })
      const result = await response.json() as { data?: { reportReference: string }; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'The report could not be sent.')
      setReportMessage('Thanks. The marketplace support team will review this listing.')
      setReportOpen(false)
    } catch {
      setReportMessage('The report could not be sent. Please try again.')
    }
  }

  const productHeader = <header>
    <Link className="market-brand" to="/marketplace" aria-label="MATRIX marketplace"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /></Link>
    <Link to="/">Platform home</Link>
  </header>
  if (loading) return <div className="product-page">{productHeader}<main><div className="catalogue-message">Loading listing…</div></main></div>
  if (!listing) return <div className="product-page">{productHeader}<main><div className="catalogue-message" role="alert">{error || 'This listing is unavailable.'}</div></main></div>

  return <div className="product-page">
    {productHeader}
    <main>
      <Link className="back-link" to="/marketplace">← Marketplace</Link>
      <div className="product-detail">
        <div className="product-gallery"><div className="product-detail-image">{listing.images[selectedImage] ? <img src={listing.images[selectedImage]} alt={`${listing.title}, image ${selectedImage + 1}`} /> : <span>No image provided</span>}</div>{listing.images.length > 1 && <div className="image-thumbnails" aria-label="Product images">{listing.images.map((image, index) => <button type="button" key={image} className={selectedImage === index ? 'active' : ''} aria-label={`View image ${index + 1}`} aria-pressed={selectedImage === index} onClick={() => setSelectedImage(index)}><img src={image} alt="" loading="lazy" /></button>)}</div>}</div>
        <section>
          <small>{listing.category} · {listing.town}, {listing.county}</small>
          {listing.shop && <Link className="seller-outline-button" to={`/marketplace/shops/${encodeURIComponent(listing.shop.slug)}`}>Visit {listing.shop.name}</Link>}
          <h1>{listing.title}</h1>
          <p className="detail-price">{formatKes(listing.priceKes)} {listing.negotiable && <span>Negotiable</span>}</p>
          <p>{listing.description}</p>
          <dl>
            <div><dt>Condition</dt><dd>{listing.condition.replaceAll('_', ' ')}</dd></div>
            <div><dt>Listing reference</dt><dd>{listing.reference}</dd></div>
            <div><dt>Published</dt><dd>{listing.publishedAt ? new Date(listing.publishedAt).toLocaleDateString('en-KE') : '—'}</dd></div>
          </dl>
          {contact !== null ? <aside className="contact-protection is-unlocked">
            <div>
              <strong>{contact.name}</strong>
              <p><Phone size={14} /> <a href={`tel:${contact.phone}`}>{contact.phone}</a></p>
              {sellerWhatsAppNumber && <a className="whatsapp-contact-button" href={`https://wa.me/${sellerWhatsAppNumber}`} target="_blank" rel="noreferrer"><FaWhatsapp size={17} /> Proceed to WhatsApp</a>}
              {contact.email && <p><a href={`mailto:${contact.email}`}>{contact.email}</a></p>}
            </div>
          </aside> : <>
            <div className="contact-unlock-actions">
              <button className="whatsapp-contact-button" type="button" disabled={listing.contactUnlockFeeKes === null} onClick={() => setPaymentPanelOpen(true)}><FaWhatsapp size={17} /> Proceed to WhatsApp</button>
              {unlockMessage && <p role="status">{unlockMessage}</p>}
              {unlockToken && <button className="check-unlock" type="button" onClick={() => { setPaymentPanelOpen(true); void checkExistingUnlock() }} disabled={unlocking}>Check payment status</button>}
            </div>
            {paymentPanelOpen && <div className="payment-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !unlocking) setPaymentPanelOpen(false) }}>
              <section className="payment-dialog" role="dialog" aria-modal="true" aria-labelledby="contact-payment-title">
                <header><div><span className="seller-eyebrow">M-PESA CHECKOUT</span><h2 id="contact-payment-title">Continue to WhatsApp</h2></div><button className="payment-dialog-close" type="button" aria-label="Close payment" disabled={unlocking} onClick={() => setPaymentPanelOpen(false)}><X size={18} /></button></header>
                <p className="payment-dialog-amount">{listing.contactUnlockFeeKes === null ? 'Fee not configured' : listing.contactUnlockFeeKes === 0 ? 'Free' : formatKes(listing.contactUnlockFeeKes)} <span>one-time contact unlock</span></p>
                {unlocking ? <div className="payment-waiting" role="status" aria-live="polite"><LoaderCircle size={28} aria-hidden="true" /><strong>Waiting for M-PESA confirmation</strong><span>Approve the prompt on your phone. Market Hub is verifying the payment securely.</span></div> : <form className="unlock-form" onSubmit={unlockSellerContact}>
                  <label>Your full name<input required autoComplete="name" minLength={2} maxLength={120} value={name} onChange={(event) => setName(event.target.value)} /></label>
                  <label>M-Pesa phone number<input required inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="0712 345 678" /></label>
                  <label>Email for payment confirmation<input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
                  <button className="pay-button" type="submit" disabled={listing.contactUnlockFeeKes === null}>{listing.contactUnlockFeeKes === 0 ? 'Unlock contact for free' : `Pay ${formatKes(listing.contactUnlockFeeKes ?? 0)} with M-Pesa`}</button>
                  {unlockMessage && <p className="payment-message" role="status">{unlockMessage}</p>}
                </form>}
              </section>
            </div>}
          </>}
          <button type="button" className="report-listing-toggle" onClick={() => setReportOpen((open) => !open)}>{reportOpen ? 'Cancel report' : 'Report this listing'}</button>
          {reportOpen && <form className="report-listing-form" onSubmit={reportListing}><label>Reason<select name="reason" required><option value="">Select a reason</option><option value="fraud">Suspected fraud</option><option value="prohibited">Prohibited item</option><option value="misleading">Misleading description</option><option value="duplicate">Duplicate listing</option><option value="other">Other concern</option></select></label><label>Details (optional)<textarea name="details" maxLength={1000} rows={3} /></label><label>Email for follow-up (optional)<input name="email" type="email" maxLength={254} /></label><button type="submit">Send report</button></form>}
          {reportMessage && <p className="report-message" role="status">{reportMessage}</p>}
        </section>
      </div>
    </main>
  </div>
}

function MatrixIntro({ exiting }: { exiting: boolean }) {
  return <div className={`matrix-intro${exiting ? ' is-exiting' : ''}`} role="dialog" aria-modal="true" aria-label="MATRIX introduction">
    <div className="matrix-intro-content">
      <span className="matrix-intro-eyebrow">KITCULTURE + MATRIX</span>
      <div className="matrix-intro-logo-wrap">
        <SiteImage className="matrix-intro-monogram" slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="" aria-hidden="true" />
        <SiteImage className="matrix-intro-full-logo" slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" />
      </div>
      <p className="matrix-intro-tagline">Shop <i /> Connect <i /> Trade</p>
      <div className="matrix-intro-statement">
        <h1>ONE DESTINATION. TWO WORLDS.</h1>
        <p>Discover football culture and second-hand finds with Matrix.</p>
      </div>
    </div>
  </div>
}

function LandingPage() {
  const siteContent = usePlatformSiteContent()
  const [footerSocial, setFooterSocial] = useState<FooterSocialLinks>({ facebookUrl: null, xUrl: null, youtubeUrl: null, whatsappUrl: null, whatsappPhone: null, contactEmail: null, contactPhone: null })
  const publicFooterSocial = resolveFooterSocial(siteContent, footerSocial)
  const [introActive, setIntroActive] = useState(() => {
    if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false
    try { return window.sessionStorage.getItem(matrixIntroStorageKey) !== 'true' } catch { return false }
  })
  const [introExiting, setIntroExiting] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    marketplaceFetch('/api/v1/marketplace/settings/footer-social-links', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return
        const result = await response.json() as { data?: FooterSocialLinks }
        if (result.data) setFooterSocial(result.data)
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [])
  useEffect(() => {
    if (!introActive) return
    try { window.sessionStorage.setItem(matrixIntroStorageKey, 'true') } catch { /* session storage is optional */ }
    setIntroExiting(false)
    const duration = 5999
    const exitTimer = window.setTimeout(() => setIntroExiting(true), duration - 550)
    const finishTimer = window.setTimeout(() => setIntroActive(false), duration)
    return () => {
      window.clearTimeout(exitTimer)
      window.clearTimeout(finishTimer)
    }
  }, [introActive])

  return <div className="platform-shell landing-shell">
    <header className="platform-header" inert={introActive} aria-hidden={introActive}>
      <Link to="/" className="brand-lockup" aria-label="MATRIX home">
        <SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" />
      </Link>
      <nav className="landing-nav" aria-label="Main navigation">
        <a className="nav-current" href="#home"><House size={15} />Home</a>
        <a href="#about"><CircleHelp size={15} />About</a>
        <a href={publicFooterSocial.contactEmail ? `mailto:${publicFooterSocial.contactEmail}` : '#about'}><Compass size={15} />Contact</a>
        <Link className="nav-cta" to="/marketplace">Get Started <ArrowRight size={15} /></Link>
      </nav>
    </header>

    <main id="home" className="landing-main" inert={introActive} aria-hidden={introActive}>
      <div className="landscape-backdrop" aria-hidden="true" />
      <section className="landing-intro" aria-labelledby="landing-title">
        <p className="intro-kicker">YOUR NEXT GREAT FIND STARTS HERE</p>
        <h1 id="landing-title">Everything You Need.<br /><span>One Destination.</span></h1>
        <p className="landing-subtitle"><i />Choose your shopping experience and explore more possibilities.<i /></p>
      </section>

      <section className="destination-grid" aria-label="Choose a website">
        <article className="destination-card kits-card">
          <SiteImage slot="platform-kits-card" fallback="/images/the%20kits.png" alt="Football shirts in a stadium under match lights" loading="eager" decoding="async" fetchPriority="high" width="640" height="480" />
          <div className="card-shade" />
          <div className="destination-content">
            <span className="destination-tag"><span className="football-mark">●</span> Football Kits</span>
            <h2>Selling<br /><em>Kits</em></h2>
            <p>Discover football jerseys, club collections and your favourite kits.</p>
            <a className="destination-button orange-button" href="/kits">
              Explore Selling Kits <ArrowRight size={17} />
            </a>
          </div>
          <span className="card-index">01 / 03</span>
        </article>

        <article className="destination-card market-card">
          <SiteImage slot="platform-marketplace-card" fallback="/images/second%20hand.png" alt="A collection of second-hand products for sale" loading="eager" decoding="async" fetchPriority="high" width="640" height="480" />
          <div className="card-shade" />
          <div className="destination-content">
            <span className="destination-tag"><ShoppingBag size={14} /> Second-Hand</span>
            <h2>Second-Hand<br /><em>Marketplace</em></h2>
            <p>Discover, advertise and connect with buyers and sellers of pre-loved finds.</p>
            <Link className="destination-button green-button" to="/marketplace">
              Explore Second-Hand <ArrowRight size={17} />
            </Link>
          </div>
          <span className="card-index">02 / 03</span>
        </article>

        <article className="destination-card shops-card">
          <img src="/77df92c0-f593-4578-a44d-146baa104138.png" alt="A neighbourhood shop with a bright storefront sign" loading="lazy" decoding="async" width="1672" height="943" />
          <div className="card-shade shops-card-shade" />
          <div className="destination-content">
            <span className="destination-tag"><Store size={14} /> Shops</span>
            <h2><em>Shops</em></h2>
            <p>Discover active businesses and browse products from online shops.</p>
            <Link className="destination-button blue-button" to="/marketplace/shops/directory">
              Explore Shops <ArrowRight size={17} />
            </Link>
          </div>
          <span className="card-index">03 / 04</span>
        </article>

        <article className="destination-card laundry-card">
          <img src="/images/laundry-wash-fold.jpg" alt="A clean laundry with professional washing machines" loading="eager" decoding="async" fetchPriority="high" width="640" height="480" />
          <div className="card-shade laundry-card-shade" />
          <div className="destination-content">
            <span className="destination-tag"><Sparkles size={14} /> Laundry</span>
            <h2>Laundry &amp;<br /><em>Dry Cleaning</em></h2>
            <p>Book pickup, washing, ironing and reliable delivery for everyday essentials.</p>
            <Link className="destination-button purple-button" to="/laundry">
              Book Laundry <ArrowRight size={17} />
            </Link>
          </div>
          <span className="card-index">04 / 04</span>
        </article>
      </section>

      <section className="trust-strip" aria-label="Marketplace values">
        <div><ShieldCheck /><span><strong>Secure &amp; Trusted</strong><small>Shop with confidence</small></span></div>
        <div><Zap /><span><strong>Fast &amp; Easy</strong><small>Find what you need</small></span></div>
        <div><MapPin /><span><strong>Local Focus</strong><small>Machakos and beyond</small></span></div>
        <div><BadgeCheck /><span><strong>Connect Directly</strong><small>Buy and sell with ease</small></span></div>
      </section>
    </main>

    <footer id="about" className="landing-footer" inert={introActive} aria-hidden={introActive}>
      <Link to="/" className="footer-brand" aria-label="MATRIX home"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /></Link>
      <p><i />Two Amazing Shopping Experiences.<br />One Powerful Platform.<i /></p>
      <div className="footer-right">
        <div className="footer-contact-links">{publicFooterSocial.contactEmail && <a href={`mailto:${publicFooterSocial.contactEmail}`}><Mail size={14} />{publicFooterSocial.contactEmail}</a>}{publicFooterSocial.contactPhone && <a href={`tel:${publicFooterSocial.contactPhone}`}><Phone size={14} />{publicFooterSocial.contactPhone}</a>}</div>
        <div className="footer-social" role="group" aria-label="MATRIX social networks">
          {publicFooterSocial.facebookUrl ? <a className="social-facebook" href={publicFooterSocial.facebookUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on Facebook"><FaFacebookF /></a> : <span className="social-facebook" role="img" aria-label="Facebook link not configured"><FaFacebookF /></span>}
          {publicFooterSocial.xUrl ? <a className="social-x" href={publicFooterSocial.xUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on X"><FaXTwitter /></a> : <span className="social-x" role="img" aria-label="X link not configured"><FaXTwitter /></span>}
          {publicFooterSocial.youtubeUrl ? <a className="social-youtube" href={publicFooterSocial.youtubeUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on YouTube"><FaYoutube /></a> : <span className="social-youtube" role="img" aria-label="YouTube link not configured"><FaYoutube /></span>}
          {publicFooterSocial.whatsappUrl ? <a className="social-whatsapp" href={publicFooterSocial.whatsappUrl} target="_blank" rel="noreferrer" aria-label="Message MATRIX on WhatsApp"><FaWhatsapp /></a> : <span className="social-whatsapp" role="img" aria-label="Kenyan WhatsApp number not configured"><FaWhatsapp /></span>}
        </div>
        <span className="footer-divider" aria-hidden="true" />
        <div className="footer-meta"><img className="kenya-flag" src="/images/kenya-flag.svg" alt="Flag of Kenya" /><span>Kenya</span></div>
      </div>
    </footer>
    {introActive && <MatrixIntro exiting={introExiting} />}
  </div>
}

function MarketplaceHome() {
  const siteContent = usePlatformSiteContent()
  const [searchParams, setSearchParams] = useSearchParams()
  const search = searchParams.get('q') ?? ''
  const category = searchParams.get('category') ?? ''
  const subcategory = searchParams.get('subcategory') ?? ''
  const requestedPage = Number(searchParams.get('page') ?? '1')
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1
  const [categories, setCategories] = useState<MarketplaceCategory[]>([])
  const [categoryResultCount, setCategoryResultCount] = useState<CategoryResultCount | null>(null)
  const [counties, setCounties] = useState<MarketplaceCounty[]>([])
  const [footerSocial, setFooterSocial] = useState<FooterSocialLinks>({ facebookUrl: null, xUrl: null, youtubeUrl: null, whatsappUrl: null, whatsappPhone: null, contactEmail: null, contactPhone: null })
  const publicFooterSocial = resolveFooterSocial(siteContent, footerSocial)
  const [categoryError, setCategoryError] = useState('')
  const [categoryRetry, setCategoryRetry] = useState(0)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [view, setView] = useState<'grid' | 'list'>('grid')
  const [searchDraft, setSearchDraft] = useState({ query: search, value: search })
  const searchText = searchDraft.query === search ? searchDraft.value : search
  useEffect(() => {
    const controller = new AbortController()
    marketplaceFetch('/api/v1/marketplace/settings/footer-social-links', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return
        const result = await response.json() as { data?: FooterSocialLinks }
        if (result.data) setFooterSocial(result.data)
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [])
  const filters: CatalogueFilters = {
    county: searchParams.get('county') ?? '',
    subcategory: searchParams.get('subcategory') ?? '',
    subcounty: searchParams.get('subcounty') ?? '',
    town: searchParams.get('town') ?? '',
    condition: searchParams.get('condition') ?? '',
    minPrice: searchParams.get('minPrice') ?? '',
    maxPrice: searchParams.get('maxPrice') ?? '',
    publishedAfter: searchParams.get('publishedAfter') ?? '',
    publishedBefore: searchParams.get('publishedBefore') ?? '',
    negotiable: searchParams.get('negotiable') ?? '',
    sort: searchParams.get('sort') ?? 'newest',
    featured: searchParams.get('featured') ?? 'all',
    shop: searchParams.get('shop') ?? '',
  }
  const filterQuery = new URLSearchParams(Object.entries(filters).filter(([key, value]) => value !== '' && (value !== 'false' || key === 'featured'))).toString()
  const selectedCategory = categories.find((item) => item.slug === category)
  useEffect(() => {
    const controller = new AbortController()
    marketplaceFetch('/api/v1/marketplace/categories', { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json() as { data?: MarketplaceCategory[]; error?: { message?: string } }
        if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Categories could not be loaded.')
        setCategories(result.data)
      })
      .catch(() => { if (!controller.signal.aborted) setCategoryError('Categories could not be loaded.') })
    return () => controller.abort()
  }, [categoryRetry])
  useEffect(() => {
    if (!category) return
    const subcategoryName = selectedCategory?.subcategories?.find((item) => item.slug === subcategory)?.name
    const title = selectedCategory ? `${subcategoryName ? `${subcategoryName} | ` : ''}${selectedCategory.name} | MATRIX Marketplace` : 'Category Not Found | MATRIX Marketplace'
    const description = selectedCategory
      ? `Browse ${subcategoryName ? `${subcategoryName.toLowerCase()} in ` : ''}${selectedCategory.name.toLowerCase()} listings on MATRIX Market Hub in Kenya.`
      : 'Browse published second-hand listings on MATRIX Market Hub.'
    const query = `?category=${encodeURIComponent(category)}${subcategoryName ? `&subcategory=${encodeURIComponent(subcategory)}` : ''}`
    const resultKey = `${category}|${subcategory}`
    const hasExtraFilters = [...searchParams.keys()].some((key) => !['category', 'subcategory'].includes(key))
    const hasResults = categoryResultCount?.key === resultKey && categoryResultCount.total > 0
    const indexable = Boolean(selectedCategory && hasResults && !hasExtraFilters)
    setMarketHubPageMetadata({
      title,
      description,
      path: `/marketplace${query}`,
      indexable,
      robots: indexable ? 'index,follow' : 'noindex,follow',
    })
  }, [category, subcategory, selectedCategory, categoryResultCount, searchParams])
  useEffect(() => {
    const controller = new AbortController()
    marketplaceFetch('/api/v1/marketplace/locations/counties', { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json() as { data?: MarketplaceCounty[] }
        if (response.ok && result.data) setCounties(result.data)
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [])
  const setQuery = (values: Record<string, string>) => {
    const next = new URLSearchParams(searchParams)
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    next.delete('page')
    setSearchParams(next)
  }
  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setQuery({ q: searchText.trim() })
  }
  useEffect(() => {
    if (searchText.trim() === search) return
    const timer = window.setTimeout(() => {
      const next = new URLSearchParams(searchParams)
      const value = searchText.trim()
      if (value) next.set('q', value)
      else next.delete('q')
      next.delete('page')
      setSearchParams(next, { replace: true })
    }, 220)
    return () => window.clearTimeout(timer)
  }, [searchText, search, searchParams, setSearchParams])
  const submitFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const values = Object.fromEntries(['county', 'subcounty', 'town', 'condition', 'minPrice', 'maxPrice', 'publishedAfter', 'publishedBefore', 'negotiable', 'sort'].map((key) => [key, String(formData.get(key) ?? '')]))
    values.featured = formData.has('featuredOnly') ? 'true' : searchParams.get('featured') === 'false' ? 'false' : 'all'
    setQuery(values)
    setFiltersOpen(false)
  }
  return <div className="marketplace-shell matrix-marketplace matrix-marketplace-secondhand">
    <header className="marketplace-header">
      <Link to="/" className="market-brand" aria-label="MATRIX home"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /></Link>
      <nav aria-label="Marketplace navigation"><Link className="market-home" to="/marketplace#top"><House size={15} />Home</Link><Link to="/marketplace?featured=all#products" aria-current={!search && filters.featured === 'all' ? 'page' : undefined}>All Products</Link><Link to="/marketplace?featured=false&sort=newest#products" aria-current={filters.featured === 'false' ? 'page' : undefined}>Recently Published</Link><Link to="/marketplace?featured=true#products" aria-current={filters.featured === 'true' ? 'page' : undefined}>Featured</Link></nav>
      <div className="market-actions">
        <Link className="sell-link" to="/marketplace/seller/login">+ <span>Sell item</span></Link>
        <Link className="shops-link" to="/marketplace/shops/directory">Browse Shops</Link>
      </div>
    </header>
    <main>
      <section className="market-hero" id="top">
        <div className="market-hero-photo" aria-hidden="true" />
        <div className="market-hero-copy">
          <span className="hero-eyebrow"><Sparkles size={14} /> MACHAKOS FINDS, BETTER DAYS</span>
          <h1>Second-Hand<br /><em>Marketplace</em></h1>
          <p>Discover, advertise and connect with buyers and sellers of quality second-hand products.</p>
          <form className="market-search" onSubmit={submitSearch}><label className="sr-only" htmlFor="market-search-input">Search products</label><Search size={18} /><input id="market-search-input" value={searchText} onChange={(event) => setSearchDraft({ query: search, value: event.target.value })} placeholder="Search for products..." /><button type="submit">Search</button></form>
        </div>
        <div className="hero-burst">Great<br />Deals!</div>
      </section>
      <section className="market-introduction" aria-label="About MATRIX Market Hub">
        <div><h2>Kenya's second-hand marketplace</h2><p>MATRIX Market Hub brings together published second-hand products advertised by sellers across Kenya. Search listings, browse the available categories, and use location, condition and price filters to narrow your options. Availability depends on what sellers have published, so the catalogue can change over time.</p></div>
        <nav aria-label="Explore Market Hub"><a href="#products">Browse products</a><a href="#category-guide">Explore categories</a><Link to="/marketplace/shops/directory">Browse public shops</Link><Link to="/marketplace/sell">Advertise an item</Link></nav>
      </section>
      <section id="categories" className="category-select-section" aria-label="Browse categories">
        <label htmlFor="market-category">Category</label>
        <select id="market-category" value={category || (filters.subcategory ? `subcategory:${filters.subcategory}` : '')} onChange={(event) => {
          const value = event.target.value
          const isSubcategory = value.startsWith('subcategory:')
          setQuery({ category: isSubcategory ? '' : value, subcategory: isSubcategory ? value.slice('subcategory:'.length) : '' })
        }}>
          <option value="">All categories</option>
          {categories.map((item) => <optgroup key={item.id} label={item.name}>
            <option value={item.slug}>{item.name}</option>
            {item.subcategories?.map((subcategory) => <option key={subcategory.id} value={`subcategory:${subcategory.slug}`}>{subcategory.name}</option>)}
          </optgroup>)}
        </select>
        {categoryError && <button type="button" onClick={() => setCategoryRetry((value) => value + 1)}>Reload categories</button>}
      </section>
      <section className="market-category-guide" id="category-guide" aria-labelledby="market-category-heading">
        <header><h2 id="market-category-heading">Browse second-hand categories</h2><p>Choose a category to view its currently published listings.</p></header>
        <div className="market-category-grid">{categories.map((item) => <Link key={item.id} to={`/marketplace?category=${encodeURIComponent(item.slug)}#products`}><strong>{item.name}</strong><span>{marketplaceCategoryDescriptions[item.slug] ?? `Browse published second-hand listings in ${item.name.toLowerCase()}.`}</span></Link>)}</div>
      </section>

      <section className="market-content">
        <div className="listing-area" id="products">
          <div className="section-title"><span /> <h2>{search ? 'Search Results' : selectedCategory?.name ? `${selectedCategory.name} Listings` : filters.featured === 'false' ? 'Recently Published' : filters.featured === 'true' ? 'Featured Listings' : 'All Listings'}</h2></div>
          <div className="listing-tabs" role="group" aria-label="Listing collection"><button type="button" aria-pressed={filters.featured === 'all'} onClick={() => setQuery({ featured: 'all' })}>All</button><button type="button" aria-pressed={filters.featured === 'true'} onClick={() => setQuery({ featured: 'true' })}>Featured</button><button type="button" aria-pressed={filters.featured === 'false'} onClick={() => setQuery({ featured: 'false' })}>Recently Published</button></div>
          <div className="listing-tools"><button type="button" className={filtersOpen ? 'filter-button is-open' : 'filter-button'} aria-expanded={filtersOpen} onClick={() => setFiltersOpen((open) => !open)}><SlidersHorizontal size={14} /> Filters</button><span>{counties.length ? `${counties.length} counties` : 'Kenya'}</span><div className="view-toggle" role="group" aria-label="Listing view"><button type="button" aria-label="Grid view" aria-pressed={view === 'grid'} onClick={() => setView('grid')}><LayoutGrid size={15} /></button><button type="button" aria-label="List view" aria-pressed={view === 'list'} onClick={() => setView('list')}><ListIcon size={15} /></button></div></div>
          {filtersOpen && <button type="button" className="filter-panel-backdrop" aria-label="Close filters" onClick={() => setFiltersOpen(false)} />}
          <form className={`filter-panel${filtersOpen ? ' is-open' : ''}`} onSubmit={submitFilters}>
            <label>County<select name="county" defaultValue={filters.county}><option value="">All counties</option>{counties.map((county) => <option value={county.name} key={county.code}>{county.name}</option>)}</select></label>
            <label>Subcounty<input name="subcounty" defaultValue={filters.subcounty} /></label>
            <label>Town<input name="town" defaultValue={filters.town} /></label>
            <label>Condition<select name="condition" defaultValue={filters.condition}><option value="">Any condition</option><option value="new">New</option><option value="like_new">Like new</option><option value="good">Good</option><option value="fair">Fair</option><option value="used">Used</option></select></label>
            <label>Min KSh<input name="minPrice" type="number" min="0" step="1" defaultValue={filters.minPrice} /></label>
            <label>Max KSh<input name="maxPrice" type="number" min="0" step="1" defaultValue={filters.maxPrice} /></label>
            <label>Published after<input name="publishedAfter" type="date" defaultValue={filters.publishedAfter} /></label>
            <label>Published before<input name="publishedBefore" type="date" defaultValue={filters.publishedBefore} /></label>
            <label>Sort<select name="sort" defaultValue={filters.sort}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="price_low">Lowest price</option><option value="price_high">Highest price</option><option value="updated">Recently updated</option></select></label>
            <label className="filter-check"><input name="negotiable" type="checkbox" value="true" defaultChecked={filters.negotiable === 'true'} /> Negotiable</label>
            <label className="filter-check"><input name="featuredOnly" type="checkbox" value="true" defaultChecked={filters.featured === 'true'} /> Featured only</label>
            <button type="submit">Apply filters</button><button type="button" className="filter-reset" onClick={() => { setQuery({ county: '', subcounty: '', town: '', condition: '', minPrice: '', maxPrice: '', publishedAfter: '', publishedBefore: '', negotiable: '', sort: '', featured: '', shop: '' }); setFiltersOpen(false) }}>Reset</button>
          </form>
          <ProductResults search={search} category={category} filterQuery={filterQuery} page={page} view={view} onPageChange={(nextPage) => setQuery({ page: String(nextPage) })} onResultCount={setCategoryResultCount} />
        </div>
        <aside id="buyer-steps" className="how-panel"><h2>For Buyers</h2><ol><li><b>1</b><span><strong>Browse Products</strong><small>Search by product, category, location, condition or price.</small></span></li><li><b>2</b><span><strong>Unlock Seller Contact</strong><small>A 5% buyer fee is required to reveal the seller's contact options. The amount is shown before payment.</small></span></li><li><b>3</b><span><strong>Connect Directly</strong><small>After a successful unlock, use the displayed contact option to discuss the item with the seller.</small></span></li></ol><Link to="/marketplace/shops/directory">Browse Public Shops <ArrowRight size={15} /></Link></aside>
      </section>
      <section className="market-process" id="how-it-works" aria-labelledby="market-process-heading">
        <header><h2 id="market-process-heading">How buying and selling works</h2><p>Market Hub helps buyers discover listings and connect with sellers; discuss the item directly after contact is unlocked.</p></header>
        <div className="market-process-grid">
          <article><h3>Buying on Market Hub</h3><p>Browse published products or search by name. Category, county, town, condition and price filters help narrow the catalogue. Open a listing to review its details, then pay the required 5% buyer contact-unlock fee to reveal the seller's contact options. The fee amount is displayed before you confirm payment. Once unlocked, contact the seller directly to ask questions and arrange any next steps.</p></article>
          <article><h3>Advertising an item</h3><p>Sellers can start from the Advertise an item link, sign in or create a seller account, and submit the product's details, category, condition, price, location and photos. A 10% seller listing fee is required for publication. Published listings can then be discovered through search and category browsing.</p><Link to="/marketplace/sell">Start advertising an item <ArrowRight size={15} /></Link></article>
        </div>
      </section>
      <section id="locations" className="market-trust"><span><ShieldCheck /><b>Secure &amp; Trusted</b><small>Your safety comes first</small></span><span><Zap /><b>Fast &amp; Easy</b><small>List or find items quickly</small></span><span><MapPin /><b>Across Kenya</b><small>From Machakos to all counties</small></span><span><BadgeCheck /><b>Direct Connections</b><small>Connect with confidence</small></span></section>
    </main>
    <footer className="market-footer"><Link to="/" className="market-footer-brand" aria-label="MATRIX home"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /></Link><span className="market-footer-links"><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link>{publicFooterSocial.contactEmail && <a href={`mailto:${publicFooterSocial.contactEmail}`}><Mail size={14} /> Email</a>}{publicFooterSocial.contactPhone && <a href={`tel:${publicFooterSocial.contactPhone}`}><Phone size={14} /> {publicFooterSocial.contactPhone}</a>}</span><span className="market-footer-social" aria-label="MATRIX social accounts">{publicFooterSocial.facebookUrl && <a href={publicFooterSocial.facebookUrl} target="_blank" rel="noreferrer" aria-label="Facebook"><FaFacebookF /></a>}{publicFooterSocial.xUrl && <a href={publicFooterSocial.xUrl} target="_blank" rel="noreferrer" aria-label="X"><FaXTwitter /></a>}{publicFooterSocial.youtubeUrl && <a href={publicFooterSocial.youtubeUrl} target="_blank" rel="noreferrer" aria-label="YouTube"><FaYoutube /></a>}{publicFooterSocial.whatsappUrl && <a href={publicFooterSocial.whatsappUrl} target="_blank" rel="noreferrer" aria-label="WhatsApp"><FaWhatsapp /></a>}</span><small><SiteContentValue field="platformFooterNotice" fallback={`© ${new Date().getFullYear()} Market Hub Kenya`} /></small></footer>
  </div>
}

function LegalPage({ kind }: { kind: 'terms' | 'privacy' }) {
  const isTerms = kind === 'terms'
  return <main className="marketplace-shell legal-page">
    <header className="marketplace-header"><Link to="/marketplace" className="market-brand" aria-label="MATRIX marketplace"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /></Link><Link to="/marketplace">Back to marketplace</Link></header>
    <article>
      <p className="hero-eyebrow">MARKET HUB</p>
      <h1>{isTerms ? 'Terms & Conditions' : 'Privacy Statement'}</h1>
      <p className="legal-updated">Last updated: 8 November 2026</p>
      {isTerms ? <SiteContentParagraphs field="terms" fallback={<>
        <p>These terms apply when you browse Market Hub, publish a listing, contact a seller, or use a MATRIX account. By using the service, you agree to these terms. If you do not agree, please do not use the service.</p>
        <h2>How Market Hub works</h2>
        <p>Market Hub helps people in Kenya discover second-hand goods and connect with sellers. Sellers create listings; buyers decide whether to contact a seller and arrange a transaction. Unless we expressly say otherwise, Market Hub is not the seller, buyer, owner, or delivery provider for listed goods. Buyers and sellers are responsible for checking goods, agreeing on price and delivery, and completing their transaction safely.</p>
        <h2>Accounts and listings</h2>
        <p>Provide accurate account and listing information, keep your sign-in details secure, and promptly correct information that changes. You must be legally able to use the service. You are responsible for the content you submit and must have the rights needed to publish your text and images.</p>
        <p>Listings must be lawful, truthful, and for goods you are entitled to sell. Do not list stolen, counterfeit, unsafe, restricted, or otherwise unlawful goods; impersonate another person; post misleading information; or misuse another person’s personal information. Market Hub may edit, limit, decline, or remove content and may restrict accounts when reasonably needed to protect users or comply with law.</p>
        <h2>Fees and contacting sellers</h2>
        <p>Any applicable listing or contact fee will be shown before you confirm the relevant action. Contact details made available through a paid contact feature are for discussing the associated listing. Do not misuse those details, send unsolicited bulk messages, or share them without permission. A payment for access to contact information does not guarantee a response, sale, product quality, or delivery.</p>
        <h2>Safe transactions and reports</h2>
        <p>Verify an item and seller before paying, meet in a safe place where practical, and use your own judgment when arranging delivery. Report suspected fraud, prohibited goods, or misleading listings through the listing report control or by contacting us. We may review reports but cannot guarantee that every listing or user has been independently verified.</p>
        <h2>Availability and changes</h2>
        <p>We work to keep Market Hub available, but features may occasionally be interrupted or changed. Listings may be hidden or removed, and the period a listing remains visible may vary. We may update these terms by posting a revised version here. Continued use after an update means you accept the revised terms.</p>
        <h2>Contact</h2>
        <p>Questions about these terms can be sent to <a href="mailto:hello@matrix.co.ke">hello@matrix.co.ke</a>.</p>
      </>} /> : <SiteContentParagraphs field="privacy" fallback={<>
        <p>This statement explains what information Market Hub Kenya collects when you browse, create an account, publish or respond to a listing, make a payment, or contact us.</p>
        <h2>Information you provide</h2>
        <p>Depending on how you use Market Hub, this may include your name, email address, phone or WhatsApp number, general location, account details, listing descriptions and images, messages or reports you submit, and information needed to verify or support a payment.</p>
        <h2>Laundry pickup requests</h2>
        <p>Until a shared laundry booking service is available, a pickup request created on this site is stored in this browser on this device. It is not sent to a central laundry database and will not be available on another device. Browser data can be removed by clearing this site's storage. Do not include sensitive information in pickup instructions.</p>
        <h2>Information shown to other users</h2>
        <p>Published listings can show the item details, images, price, and general location supplied by the seller. Seller contact details are provided only through the contact feature when its stated requirements have been met. Do not include private or sensitive information in a public listing.</p>
        <h2>How information is used</h2>
        <p>We use information to operate accounts and listings, help buyers and sellers connect, process and confirm requested payments, respond to questions and reports, prevent fraud and abuse, protect the service, and meet legal obligations. Essential browser storage may be used to keep sign-in or a requested contact-access flow working.</p>
        <h2>When information is shared</h2>
        <p>Information may be shared with the other party when you use a marketplace feature that connects you, with payment and communications providers needed to deliver a requested service, with service providers that help operate and protect Market Hub, or when disclosure is required by law. We do not publish buyer payment details as part of a listing.</p>
        <h2>Storage and protection</h2>
        <p>We use reasonable measures to protect personal information. No online service can promise absolute security. We keep information for as long as it is needed for the purposes described here, to resolve issues, and to meet applicable legal requirements, then delete or de-identify it where appropriate.</p>
        <h2>Your choices and requests</h2>
        <p>You may ask to access or correct personal information associated with you, or raise a privacy concern, by emailing <a href="mailto:hello@matrix.co.ke">hello@matrix.co.ke</a>. We may need to verify your identity before acting on a request. Some information may need to be retained where the law requires it or where it is necessary to resolve a transaction or dispute.</p>
        <h2>Changes and contact</h2>
        <p>We may update this statement as our practices or legal obligations change. The latest version will be posted on this page. For privacy questions, contact <a href="mailto:hello@matrix.co.ke">hello@matrix.co.ke</a>.</p>
      </>} />}
      <Link className="legal-back" to="/marketplace">Return to MATRIX Marketplace</Link>
    </article>
  </main>
}

function ShopProductsDirectoryPage() {
  const navigate = useNavigate()
  const [categories, setCategories] = useState<MarketplaceCategory[]>([])
  const [categoryError, setCategoryError] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('')
  const [search, setSearch] = useState('')
  const [featuredOnly, setFeaturedOnly] = useState(false)
  const [page, setPage] = useState(1)

  useEffect(() => {
    const controller = new AbortController()
    marketplaceFetch('/api/v1/marketplace/categories', { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json() as { data?: MarketplaceCategory[]; error?: { message?: string } }
        if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Product categories could not be loaded.')
        setCategories(result.data)
        setCategoryError('')
      })
      .catch(() => {
        if (!controller.signal.aborted) setCategoryError('Product categories are unavailable.')
      })
    return () => controller.abort()
  }, [])

  const openRentalApplication = () => {
    void marketplaceFetch('/api/v1/marketplace/shop-rental/configuration').then(async (response) => {
      const payload = await response.json() as { data?: { formUrl: string | null } }
      if (payload.data?.formUrl) window.open(payload.data.formUrl, '_blank', 'noopener,noreferrer')
      else navigate('/marketplace/shops/rent')
    }).catch(() => navigate('/marketplace/shops/rent'))
  }

  return <div className="marketplace-shell matrix-marketplace matrix-marketplace-shops">
    <header className="marketplace-header">
      <Link to="/marketplace" className="market-brand" aria-label="MATRIX marketplace home"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /></Link>
      <nav aria-label="Shop product navigation">
        <Link className="market-home" to="/marketplace">Marketplace Home</Link>
        <Link to="/marketplace/shops">Shop Products</Link>
        <Link to="/marketplace/shops/directory">Browse Shops</Link>
        <a href="#categories">Categories</a>
        <a href="#products">Browse Products</a>
      </nav>
      <div className="market-actions"><Link className="rental-login-link" to="/marketplace/shop-owner/login">Rental Seller Login</Link><button className="rent-shop-link" type="button" onClick={openRentalApplication}>Rent a Shop</button></div>
    </header>

    <main>
      <section className="market-hero" id="top">
        <div className="market-hero-copy">
          <span className="hero-eyebrow">PRODUCTS FROM LOCAL SHOPS</span>
          <h1>Discover <em>Shop Products</em></h1>
          <p>Browse products listed by independent MATRIX shops and local sellers.</p>
          <form className="market-search" onSubmit={(event) => { event.preventDefault(); setPage(1) }}>
            <label className="sr-only" htmlFor="shop-product-search">Search products</label>
            <Search size={18} />
            <input id="shop-product-search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1) }} placeholder="Search products..." />
            <button type="submit">Search</button>
          </form>
        </div>
      </section>

      <section id="categories" className="category-select-section" aria-label="Filter products by category">
        <label htmlFor="shop-product-category">Category</label>
        <select id="shop-product-category" value={selectedCategory} onChange={(event) => { setSelectedCategory(event.target.value); setPage(1) }}>
          <option value="">All categories</option>
          {categories.map((category) => <option key={category.id} value={category.slug}>{category.name}</option>)}
        </select>
        {categoryError && <span role="status">{categoryError}</span>}
      </section>

      <section className="market-content">
        <div className="listing-area" id="products">
          <div className="section-title"><span /><h2>Explore Products</h2></div>
          <div className="listing-tabs" role="group" aria-label="Product collection">
            <button type="button" aria-pressed={!featuredOnly} onClick={() => { setFeaturedOnly(false); setPage(1) }}>All products</button>
            <button type="button" aria-pressed={featuredOnly} onClick={() => { setFeaturedOnly(true); setPage(1) }}>Featured</button>
          </div>
          <ProductResults search={search} category={selectedCategory} filterQuery={featuredOnly ? 'featured=true' : ''} page={page} view="grid" onPageChange={setPage} />
        </div>
        <aside className="how-panel">
          <h2>Find What You Need</h2>
          <ol>
            <li><b>1</b><span><strong>Browse Products</strong><small>Explore listings across product categories.</small></span></li>
            <li><b>2</b><span><strong>Open a Listing</strong><small>Check the price, condition and location.</small></span></li>
            <li><b>3</b><span><strong>Contact the Seller</strong><small>Connect directly about the product.</small></span></li>
          </ol>
        </aside>
      </section>
    </main>
    <footer className="market-footer"><Link to="/marketplace" className="market-footer-brand" aria-label="MATRIX marketplace home"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /></Link><span className="market-footer-links"><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link></span><small>© {marketHubCurrentYear} Market Hub Kenya</small></footer>
  </div>
}

function ShopsDirectoryPage() {
  const navigate = useNavigate()
  const [shops, setShops] = useState<Array<{ id: string; name: string; slug: string; description: string | null; logoUrl: string | null; coverUrl: string | null; categoryName: string | null; categorySlug: string | null }>>([])
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    marketplaceFetch('/api/v1/marketplace/shops', { signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json() as { data?: typeof shops; error?: { message?: string } }
        if (!response.ok || !payload.data) throw new Error(payload.error?.message ?? 'Shops could not be loaded.')
        setShops(payload.data)
      })
      .catch((issue) => { if (!controller.signal.aborted) setError(issue instanceof Error ? issue.message : 'Shops could not be loaded.') })
    return () => controller.abort()
  }, [])
  const openRentalApplication = () => {
    void marketplaceFetch('/api/v1/marketplace/shop-rental/configuration').then(async (response) => {
      const payload = await response.json() as { data?: { formUrl: string | null } }
      if (payload.data?.formUrl) window.open(payload.data.formUrl, '_blank', 'noopener,noreferrer')
      else navigate('/marketplace/shops/rent')
    }).catch(() => navigate('/marketplace/shops/rent'))
  }
  const categoryNames = [...new Set(shops.map((shop) => shop.categoryName).filter((name): name is string => Boolean(name)))]
  const [selectedCategory, setSelectedCategory] = useState('')
  const visibleShops = shops.filter((shop) => (!selectedCategory || shop.categoryName === selectedCategory) && (!search.trim() || `${shop.name} ${shop.description ?? ''} ${shop.categoryName ?? ''}`.toLowerCase().includes(search.trim().toLowerCase())))
  return <main className="marketplace-shell matrix-marketplace matrix-marketplace-shops"><header className="marketplace-header"><Link to="/marketplace" className="market-brand"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /></Link><nav aria-label="Shops navigation"><Link className="market-home" to="/marketplace/shops/directory">Home</Link><Link to="/marketplace/shops/directory">All Shops</Link><Link to="/marketplace/shops/directory">Featured Shops</Link><Link to="/marketplace">Browse Products</Link></nav><div className="market-actions"><Link className="rental-login-link" to="/marketplace/shop-owner/login">Rental Login</Link><button className="rent-shop-link" type="button" onClick={openRentalApplication}>Rent a Shop</button></div></header><section className="market-hero" id="top"><div className="market-hero-copy"><span className="hero-eyebrow">INDEPENDENT MATRIX STORES</span><h1>Discover <em>MATRIX Shops</em></h1><p>Browse independent stores, discover real products and connect with shopkeepers.</p><form className="market-search" onSubmit={(event) => event.preventDefault()}><Search size={18} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search for shops..." /><button type="submit">Search</button></form></div></section><section className="category-select-section" aria-label="Browse shop categories"><label htmlFor="shop-category">Category</label><select id="shop-category" value={selectedCategory} onChange={(event) => setSelectedCategory(event.target.value)}><option value="">All categories</option>{categoryNames.map((category) => <option key={category} value={category}>{category}</option>)}</select></section><section className="market-content"><div className="listing-area"><div className="section-title"><span /><h2>Explore Shops</h2></div><div className="listing-tabs" role="group"><button type="button" aria-pressed={!selectedCategory} onClick={() => setSelectedCategory('')}>All</button><button type="button" aria-pressed={Boolean(selectedCategory)} onClick={() => setSelectedCategory(categoryNames[0] ?? '')}>Featured</button></div>{error ? <div className="catalogue-message" role="alert"><strong>Shops unavailable.</strong><span>{error}</span></div> : !visibleShops.length ? <div className="catalogue-message"><strong>No shops found.</strong><span>Try another search or category.</span></div> : <div className="listing-grid">{visibleShops.map((shop) => <article className="listing-card" key={shop.id}><Link to={`/marketplace/shops/${encodeURIComponent(shop.slug)}`} className="listing-image">{shop.logoUrl ? <img src={shop.logoUrl} alt={shop.name} /> : <span>{shop.name}</span>}</Link><div className="listing-info"><small>{shop.categoryName ?? 'Independent shop'}</small><Link to={`/marketplace/shops/${encodeURIComponent(shop.slug)}`}><strong>{shop.name}</strong></Link><p>{shop.description || 'Visit this independent shop.'}</p></div></article>)}</div>}</div><aside className="how-panel"><h2>How It Works?</h2><ol><li><b>1</b><span><strong>Discover Shops</strong><small>Browse independent MATRIX stores.</small></span></li><li><b>2</b><span><strong>Browse Products</strong><small>Find products from shopkeepers.</small></span></li><li><b>3</b><span><strong>Contact Shopkeepers</strong><small>Connect and close the deal.</small></span></li></ol><button type="button" onClick={openRentalApplication}>Rent a Shop <ArrowRight size={15} /></button></aside></section></main>
}

function PublicShopPage() {
  const navigate = useNavigate()
  const { slug = '' } = useParams()
  const [shop, setShop] = useState<{ id: string; name: string; slug: string; description: string | null; logoUrl: string | null; coverUrl: string | null; categoryName: string | null; categorySlug: string | null } | null>(null)
  const [products, setProducts] = useState<Array<{ reference: string; slug: string; title: string; condition: string; priceKes: number; negotiable: boolean; featured: boolean; publishedAt: string | null; category: string; county: string; town: string; imageUrl: string | null }>>([])
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      marketplaceFetch(`/api/v1/marketplace/shops/${encodeURIComponent(slug)}`, { signal: controller.signal }),
      marketplaceFetch(`/api/v1/marketplace/shops/${encodeURIComponent(slug)}/products`, { signal: controller.signal }),
    ]).then(async ([shopResponse, productsResponse]) => {
      const shopPayload = await shopResponse.json() as { data?: typeof shop; error?: { message?: string } }
      const productsPayload = await productsResponse.json() as { data?: typeof products; error?: { message?: string } }
      if (!shopResponse.ok || !shopPayload.data) throw new Error(shopPayload.error?.message ?? 'This shop is unavailable.')
      if (!productsResponse.ok) throw new Error(productsPayload.error?.message ?? 'Shop products could not be loaded.')
      setShop(shopPayload.data)
      setProducts(productsPayload.data ?? [])
    }).catch((issue) => { if (!controller.signal.aborted) setError(issue instanceof Error ? issue.message : 'This shop is unavailable.') })
    return () => controller.abort()
  }, [slug])
  useEffect(() => {
    if (!slug) return
    setMarketHubPageMetadata({
      title: shop ? `${shop.name} | MATRIX Market Hub` : 'Local Shop | MATRIX Market Hub',
      description: shop && products.length
        ? `Explore active listings from ${shop.name}${shop.categoryName ? `, a ${shop.categoryName.toLowerCase()} shop` : ''} on MATRIX Market Hub.`
        : 'This shop has no active listings at the moment. Browse other independent shops on MATRIX Market Hub.',
      path: `/marketplace/shops/${encodeURIComponent(slug)}`,
      indexable: Boolean(shop && products.length),
      robots: shop ? products.length ? 'index,follow' : 'noindex,follow' : 'noindex,nofollow',
    })
  }, [shop, products.length, slug])
  const visibleProducts = products.filter((product) => !search || `${product.title} ${product.category}`.toLowerCase().includes(search.toLowerCase()))
  const openRentalApplication = () => {
    void marketplaceFetch('/api/v1/marketplace/shop-rental/configuration').then(async (response) => {
      const payload = await response.json() as { data?: { formUrl: string | null } }
      if (payload.data?.formUrl) window.open(payload.data.formUrl, '_blank', 'noopener,noreferrer')
      else navigate('/marketplace/shops/rent')
    }).catch(() => navigate('/marketplace/shops/rent'))
  }
  return <main className="marketplace-shell matrix-marketplace matrix-marketplace-shops"><header className="marketplace-header"><Link to="/marketplace" className="market-brand" aria-label="MATRIX marketplace"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /></Link><nav aria-label="Shop navigation"><Link className="market-home" to="/marketplace/shops/directory">All Shops</Link><Link to="/marketplace/shops">Shop Products</Link><Link to="/marketplace">Browse Products</Link></nav><div className="market-actions"><Link className="rental-login-link" to="/marketplace/shop-owner/login">Rental Login</Link><button className="rent-shop-link" type="button" onClick={openRentalApplication}>Rent a Shop</button></div></header><section className="market-hero shop-public-hero" id="top" style={{ backgroundImage: shop?.coverUrl ? `linear-gradient(90deg,#071f3df2,#071f3d55), url(${JSON.stringify(shop.coverUrl)})` : undefined }}><div className="market-hero-copy"><span className="hero-eyebrow">MATRIX SHOP</span><h1>{shop?.name ?? 'Loading shop'}</h1><p>{shop?.description || 'Browse products from this independent shop.'}</p><form className="market-search" onSubmit={(event) => event.preventDefault()}><Search size={18} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search this shop..." /></form></div></section><section className="market-content" style={{ maxWidth: 1180, margin: '0 auto' }}><div className="listing-area" id="products"><div className="section-title"><span /><h2>{shop?.name ? `${shop.name} Products` : 'Shop Products'}</h2></div>{error ? <div className="catalogue-message" role="alert"><strong>Shop unavailable.</strong><span>{error}</span></div> : !visibleProducts.length ? <div className="catalogue-message"><strong>No products found.</strong><span>This shop has no matching active products.</span></div> : <div className="listing-grid">{visibleProducts.map((product) => <article className="listing-card" key={product.reference}><Link to={`/marketplace/products/${encodeURIComponent(product.slug)}`} className="listing-image">{product.imageUrl ? <img src={product.imageUrl} alt={product.title} /> : <span>No image</span>}</Link><div className="listing-info"><small><MapPin size={11} /> {product.town}, {product.county}</small><Link to={`/marketplace/products/${encodeURIComponent(product.slug)}`}><strong>{product.title}</strong></Link><div><b>KSh {new Intl.NumberFormat('en-KE').format(product.priceKes)}</b><span>{product.negotiable ? 'Negotiable' : product.condition.replaceAll('_', ' ')}</span></div></div></article>)}</div>}</div></section></main>
}

function ServiceUnavailablePage() {
  return <main className="service-error-page"><ShoppingBag size={30} aria-hidden="true" /><h1>Error 503</h1><p>Market Hub is temporarily unavailable. Please try again later.</p><Link to="/marketplace">Return to MATRIX Marketplace</Link></main>
}

function KitsRedirect() {
  useEffect(() => { window.location.replace(kitzOrigin) }, [])
  return <p className="redirect-message">Opening Selling Kits…</p>
}

const shopBusinessCategories = ['Phones and accessories', 'Computers and laptops', 'Electronics', 'Furniture', 'Home appliances', 'Vehicles', 'Motorcycles and spare parts', 'Fashion and clothing', 'Shoes and bags', 'Property', 'Construction equipment', 'Agriculture and farming equipment', 'Sports and fitness', 'Musical instruments', 'Business equipment', 'Other products']

function RentShopPage() {
  const [values, setValues] = useState({ fullName: '', email: '', phone: '', county: '', town: '', businessCategory: '', hasPhysicalShop: false, businessLocation: '', preferredShopName: '' })
  const [counties, setCounties] = useState<MarketplaceCounty[]>([])
  const [countiesLoading, setCountiesLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [submitted, setSubmitted] = useState<string | null>(null)
  const update = (key: keyof typeof values, value: string | boolean) => setValues((current) => ({ ...current, [key]: value }))

  useEffect(() => {
    const controller = new AbortController()
    marketplaceFetch('/api/v1/marketplace/locations/counties', { signal: controller.signal }).then(async (response) => {
      const result = await response.json() as { data?: MarketplaceCounty[]; error?: { message?: string } }
      if (!response.ok || !result.data?.length) throw new Error(result.error?.message ?? 'Kenya counties could not be loaded.')
      setCounties(result.data)
    }).catch((issue: unknown) => {
      if (!controller.signal.aborted) setError(issue instanceof Error ? issue.message : 'Kenya counties could not be loaded.')
    }).finally(() => {
      if (!controller.signal.aborted) setCountiesLoading(false)
    })
    return () => controller.abort()
  }, [])

  async function submitApplication(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const preferredSlug = values.preferredShopName.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    try {
      const response = await marketplaceFetch('/api/v1/marketplace/shop-rental/applications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...values,
          businessName: values.preferredShopName,
          businessDescription: `Online shop rental application for ${values.preferredShopName}.`,
          businessPhone: values.phone,
          businessEmail: values.email,
          preferredSlug,
          alternativePhone: '',
          preferredPlanCode: 'standard',
          productCategories: values.businessCategory ? [values.businessCategory] : [],
          estimatedProductCount: 0,
          additionalInformation: '',
          documents: {},
          declarations: { terms: true, accuracy: true, rentalConditions: true },
        }),
      })
      const result = await response.json() as { data?: { applicationReference: string }; error?: { message?: string } }
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? 'Your shop application could not be submitted.')
      setSubmitted(result.data.applicationReference)
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Your shop application could not be submitted.')
    } finally {
      setBusy(false)
    }
  }

  return <main className="seller-auth-page rent-shop-page"><Link to="/marketplace/shops" className="seller-auth-brand" aria-label="MATRIX rental shops"><ShoppingBag size={52} /><span><strong>MARKET HUB</strong><small>Rent an online shop</small></span></Link><section className="seller-auth-card rent-shop-card"><span className="seller-eyebrow">SHOP RENTAL APPLICATION</span>{submitted ? <><h1>Application received</h1><p>Your reference is <strong>{submitted}</strong>. The MATRIX rental team will review it and contact you.</p><Link className="seller-primary-button" to="/marketplace/shops">Back to shops</Link></> : <><h1>Apply to rent a shop</h1><p>Choose your location and shop category, then provide your contact and shop name.</p><form className="seller-account-form" onSubmit={submitApplication}><div className="seller-form-pair"><label>Full name<input required minLength={2} maxLength={160} value={values.fullName} onChange={(event) => update('fullName', event.target.value)} /></label><label>Email<input required type="email" maxLength={254} value={values.email} onChange={(event) => update('email', event.target.value)} /></label></div><div className="seller-form-pair"><label>Phone<input required minLength={7} maxLength={24} value={values.phone} onChange={(event) => update('phone', event.target.value)} /></label><label>County<select required value={values.county} onChange={(event) => update('county', event.target.value)} disabled={countiesLoading || !counties.length}><option value="">{countiesLoading ? 'Loading counties…' : 'Select a county'}</option>{counties.map((county) => <option value={county.name} key={county.code}>{county.name}</option>)}</select></label></div><div className="seller-form-pair"><label>Town<input required minLength={2} maxLength={120} value={values.town} onChange={(event) => update('town', event.target.value)} /></label><label>Preferred shop name<input required minLength={2} maxLength={160} value={values.preferredShopName} onChange={(event) => update('preferredShopName', event.target.value)} /></label></div><label>Shop category<select required value={values.businessCategory} onChange={(event) => update('businessCategory', event.target.value)}><option value="">Choose a category</option>{shopBusinessCategories.map((category) => <option key={category} value={category}>{category}</option>)}</select></label><label>Business location<input required minLength={2} maxLength={240} value={values.businessLocation} onChange={(event) => update('businessLocation', event.target.value)} /></label><label className="seller-negotiable"><input type="checkbox" checked={values.hasPhysicalShop} onChange={(event) => update('hasPhysicalShop', event.target.checked)} /> I operate a physical shop</label>{error && <p className="seller-error" role="alert">{error}</p>}<button className="seller-primary-button" type="submit" disabled={busy || countiesLoading || !counties.length}>{busy ? 'Submitting…' : 'Submit shop application'}</button></form></>}</section></main>
}

function ShopActivationPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [activated, setActivated] = useState(false)
  const token = searchParams.get('token') ?? ''

  async function activate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const response = await marketplaceFetch('/api/v1/marketplace/shop-rental/activate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, password, confirmPassword }) })
      const result = await response.json() as { data?: { activated?: boolean }; error?: { message?: string } }
      if (!response.ok || !result.data?.activated) throw new Error(result.error?.message ?? 'Shop account activation failed.')
      setActivated(true)
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Shop account activation failed.')
    } finally {
      setBusy(false)
    }
  }

  return <main className="seller-auth-page"><Link to="/marketplace" className="seller-auth-brand" aria-label="MATRIX marketplace"><ShoppingBag size={52} /><span><strong>MARKET HUB</strong><small>Buy · Sell · Reuse · Save</small></span></Link><section className="seller-auth-card rental-activation-card"><span className="seller-eyebrow">RENTAL SELLER VERIFICATION</span><h1>{activated ? 'Rental seller account verified' : 'Verify email and set a new password'}</h1>{activated ? <><p>Your email has been verified and your new password is active. You can now sign in to the separate rental seller portal.</p><button className="seller-primary-button" type="button" onClick={() => navigate('/marketplace/shop-owner/login')}>Open rental seller sign in</button></> : <form className="seller-account-form" onSubmit={activate}><label>Password<input type="password" required minLength={12} maxLength={128} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} /></label><label>Confirm password<input type="password" required minLength={12} maxLength={128} autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>{error && <p className="seller-error" role="alert">{error}</p>}<button className="seller-primary-button" type="submit" disabled={busy || !token}>{busy ? 'Activating…' : 'Activate shop account'}</button></form>}</section></main>
}

export function App() {
  const navigate = useNavigate()
  const location = useLocation()
  useEffect(() => {
    const handleUnavailable = () => navigate('/error-503', { replace: true })
    window.addEventListener(marketplaceUnavailableEvent, handleUnavailable)
    return () => window.removeEventListener(marketplaceUnavailableEvent, handleUnavailable)
  }, [navigate])
  useEffect(() => {
    const path = location.pathname
    const privateRoute = /^\/(?:admin|manage)(?:\/|$)/.test(path)
      || /^\/marketplace\/(?:seller|shop-owner|sell|status)(?:\/|$)/.test(path)
      || /^\/marketplace\/shops\/(?:activate|rent)(?:\/|$)/.test(path)
      || /^\/laundry\/(?:book|track)(?:\/|$)/.test(path)
    const productPath = /^\/marketplace\/products\/[^/]+\/?$/.test(path)
    const shopPath = /^\/marketplace\/shops\/[^/]+\/?$/.test(path) && !/^\/marketplace\/shops\/(?:directory|activate|rent)\/?$/.test(path)
    const title = path === '/' ? 'MATRIX | Shop. Discover. Trade.'
      : path === '/marketplace' ? 'Second-Hand Marketplace in Kenya | MATRIX Market Hub'
        : path === '/marketplace/shops/directory' ? 'Browse Independent Shops | MATRIX Market Hub'
          : path === '/marketplace/shops' ? 'Shop Products | MATRIX Market Hub'
          : path === '/laundry' ? 'Laundry Pickup and Delivery in Machakos | MATRIX'
            : path === '/laundry/services' ? 'Laundry and Dry Cleaning Services | MATRIX'
              : path === '/laundry/pricing' ? 'Laundry Service Pricing | MATRIX'
                : path === '/laundry/how-it-works' ? 'How MATRIX Laundry Works'
                  : path === '/laundry/gallery' ? 'Laundry Care Gallery | MATRIX'
                    : path === '/laundry/about' ? 'About MATRIX Laundry'
                      : path === '/laundry/contact' ? 'Contact MATRIX Laundry'
                        : path === '/laundry/faqs' ? 'Laundry Service FAQs | MATRIX'
                          : path === '/terms' ? 'Terms of Service | MATRIX'
                            : path === '/privacy' ? 'Privacy Policy | MATRIX'
                              : productPath ? 'Marketplace Listing | MATRIX'
                                : shopPath ? 'Local Shop | MATRIX Market Hub' : 'MATRIX Market Hub'
    const description = path === '/' ? 'Discover MATRIX: a Kenyan platform for second-hand marketplace finds, local shops, laundry services and football kits.'
      : path === '/marketplace' ? 'Browse second-hand products across 16 categories on MATRIX Market Hub in Kenya. Unlock seller contacts with a 5% buyer fee, or publish an item for a 10% seller listing fee.'
        : path === '/marketplace/shops/directory' ? 'Browse active independent shops and their public storefronts on MATRIX Market Hub.'
          : path === '/marketplace/shops' ? 'Browse published products from independent shops on MATRIX Market Hub.'
            : path.startsWith('/marketplace/shops/') ? 'Explore products from an independent shop on MATRIX Market Hub.'
          : path.startsWith('/laundry') ? 'Explore local laundry pickup, garment care and delivery services from MATRIX in Machakos.'
            : path === '/terms' ? 'Read the terms that apply to MATRIX products and services.'
              : path === '/privacy' ? 'Learn how MATRIX handles personal information and privacy.'
                : 'Discover local second-hand listings, independent shops and services on MATRIX.'
    const params = new URLSearchParams(location.search)
    const category = params.get('category')
    const subcategory = params.get('subcategory')
    const canonicalQuery = path === '/marketplace' && category
      ? `?category=${encodeURIComponent(category)}${subcategory ? `&subcategory=${encodeURIComponent(subcategory)}` : ''}` : ''
    setMarketHubPageMetadata({
      title,
      description,
      path: `${path}${canonicalQuery}`,
      indexable: !privateRoute && (path === '/' || path === '/marketplace' && !location.search || path === '/marketplace/shops/directory' || productPath || path.startsWith('/laundry/') && !privateRoute || path === '/laundry' || path === '/terms' || path === '/privacy'),
    })
  }, [location.pathname, location.search])
  return <Routes>
    <Route path="/" element={<LandingPage />} />
    <Route path="/kits/*" element={<KitsRedirect />} />
    <Route path="/marketplace" element={<MarketplaceHome />} />
    <Route path="/laundry" element={<LaundryHomePage />} />
    <Route path="/laundry/services" element={<LaundryServicesPage />} />
    <Route path="/laundry/pricing" element={<LaundryPricingPage />} />
    <Route path="/laundry/book" element={<LaundryBookingPage />} />
    <Route path="/laundry/track" element={<LaundryTrackingPage />} />
    <Route path="/laundry/how-it-works" element={<LaundryHowItWorksPage />} />
    <Route path="/laundry/gallery" element={<LaundryGalleryPage />} />
    <Route path="/laundry/about" element={<LaundryAboutPage />} />
    <Route path="/laundry/contact" element={<LaundryContactPage />} />
    <Route path="/laundry/faqs" element={<LaundryFaqsPage />} />
    <Route path="/laundry/*" element={<LaundryNotFoundPage />} />
    <Route path="/admin/laundry" element={<LaundryAdminPage />} />
    <Route path="/marketplace/sell" element={<SellListingPage />} />
    <Route path="/marketplace/seller/signup" element={<SellerSignupPage />} />
    <Route path="/marketplace/seller/login" element={<SellerLoginPage />} />
    <Route path="/marketplace/shop-owner/login" element={<SellerLoginPage shopOwner />} />
    <Route path="/marketplace/seller/forgot-password" element={<SellerForgotPasswordPage />} />
    <Route path="/marketplace/seller/reset-password" element={<SellerResetPasswordPage />} />
    <Route path="/marketplace/seller/verify" element={<SellerVerifyPage />} />
    <Route path="/marketplace/shops" element={<ShopProductsDirectoryPage />} />
    <Route path="/marketplace/shops/directory" element={<ShopsDirectoryPage />} />
    <Route path="/marketplace/shops/activate" element={<ShopActivationPage />} />
    <Route path="/marketplace/shops/rent" element={<RentShopPage />} />
    <Route path="/marketplace/seller" element={<SellerPortalPage />} />
    <Route path="/marketplace/shop-owner" element={<RentalSellerPortalPage />} />
    <Route path="/marketplace/status" element={<SubmissionStatusPage />} />
    <Route path="/marketplace/products/:slug" element={<MarketplaceProductPage />} />
    <Route path="/marketplace/shops/:slug" element={<PublicShopPage />} />
    <Route path="/terms" element={<LegalPage kind="terms" />} />
    <Route path="/privacy" element={<LegalPage kind="privacy" />} />
    <Route path="/error-503" element={<ServiceUnavailablePage />} />
    <Route path="/admin/marketplace/login" element={<MarketplaceAdminPage />} />
    <Route path="/admin/marketplace/rental/login" element={<MarketplaceAdminPage />} />
    <Route path="/admin/marketplace/rental/dashboard" element={<MarketplaceAdminPage />} />
    <Route path="/admin/marketplace/activate" element={<MarketplaceAdminPage />} />
    <Route path="/admin/marketplace/verify" element={<MarketplaceAdminPage />} />
    <Route path="/admin/marketplace/dashboard" element={<MarketplaceAdminPage />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>
}