import { ArrowLeft, ArrowRight, BarChart3, CheckCircle2, CircleDollarSign, KeyRound, MapPin, RadioTower, Router, ShieldCheck, TicketCheck, Users, Wifi } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { FaFacebookF, FaInstagram, FaTelegram, FaTiktok, FaWhatsapp, FaXTwitter, FaYoutube } from 'react-icons/fa6'
import { marketplaceFetch } from './api'
import { SiteImage } from './SiteImages'

const features: Array<{ icon: ReactNode; title: string; text: string }> = [
  { icon: <Router />, title: 'MikroTik router integration', text: 'Prepare for secure outbound MikroTik connectivity without exposing RouterOS management ports.' },
  { icon: <Wifi />, title: 'Automated hotspot management', text: 'Structure hotspot packages and plan tenant-owned access activation.' },
  { icon: <CircleDollarSign />, title: 'M-PESA STK Push payments', text: 'Separate customer hotspot collections from MATRIXX subscription revenue.' },
  { icon: <Users />, title: 'Customer management', text: 'Maintain tenant-isolated customer records and purchase history.' },
  { icon: <RadioTower />, title: 'Live connection monitoring', text: 'Display actual router-reported sessions after WinBox provisioning and RouterOS heartbeat.' },
  { icon: <TicketCheck />, title: 'Voucher generation', text: 'Generate secure vouchers with package assignment and print-ready layouts.' },
  { icon: <MapPin />, title: 'Multiple locations', text: 'Group routers, packages and reports beneath each business location.' },
  { icon: <BarChart3 />, title: 'Revenue analytics', text: 'Compare verified transactions, packages and location performance.' },
  { icon: <KeyRound />, title: 'Staff management', text: 'Assign owner, manager, cashier, technical and support permissions.' },
]

const steps = ['Register your business', 'Select a subscription', 'Connect your MikroTik router', 'Configure your internet packages', 'Activate customer payments', 'Start managing your Wi-Fi business']
const plans = [
  { name: 'Starter', price: 'KSh 500', period: '/ month', routers: '1 router', features: ['Basic hotspot management', 'Basic reporting', 'Email support'] },
  { name: 'Growth', price: 'KSh 1,500', period: '/ month', routers: 'Up to 5 routers', features: ['Advanced customer management', 'Voucher generation', 'Revenue reports'] },
  { name: 'Professional', price: 'KSh 3,000', period: '/ month', routers: 'Up to 15 routers', features: ['Multiple locations', 'Staff accounts', 'Advanced analytics'] },
]
const faqs = [
  ['Do I need to expose my RouterOS API publicly?', 'No. The provisioning script is run once in WinBox and uses a secure outbound heartbeat, so public RouterOS management ports are not required.'],
  ['Is M-PESA ready for live use?', 'M-PESA integration is a separate production gate requiring Daraja credentials, callback verification and hardware testing.'],
  ['Can one business manage multiple locations?', 'Yes. The target architecture associates routers, packages and reports with business-owned locations.'],
  ['Can businesses see each other data?', 'No. Every tenant record must be server-authorized through authenticated business membership.'],
]

export function MatrixPlatformHeader({ active }: { active?: string }) {
  const location = useLocation()
  const links = [
    ['Home', '/mikrotik-management'],
    ['Features', '/features'],
    ['How It Works', '/how-it-works'],

    ['FAQs', '/faq'],
  ]
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'auto' }) }, [location.pathname])
  return <header className="matrix-platform-header">
    <Link className="matrix-platform-brand" to="/" aria-label="MATRIX home"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /><span>MATRIX PLATFORM</span></Link>
    <nav aria-label="MATRIX Platform navigation">{links.map(([label, path]) => <Link key={path} className={active === path || location.pathname === path ? 'active' : ''} to={path}>{label}</Link>)}</nav>

  </header>
}

function MatrixPlatformPageFrame({ eyebrow, title, description, children }: { eyebrow: string; title: string; description: string; children: ReactNode }) {
  const [social, setSocial] = useState({ facebookUrl: null as string|null, instagramUrl: null as string|null, tiktokUrl: null as string|null, xUrl: null as string|null, youtubeUrl: null as string|null, telegramUrl: null as string|null, whatsappUrl: null as string|null })
  useEffect(() => {
    const controller = new AbortController()
    marketplaceFetch('/api/v1/marketplace/settings/footer-social-links', { signal: controller.signal })
      .then(async (response) => { if (!response.ok) return; const payload = await response.json() as { data?: typeof social }; if (payload.data) setSocial(payload.data) })
      .catch(() => undefined)
    return () => controller.abort()
  }, [])
  return <main className="matrix-platform-page matrix-platform-subpage"><MatrixPlatformHeader /><section className="matrix-platform-page-hero"><Link to="/mikrotik-management" className="matrix-platform-back"><ArrowLeft size={15} /> Product overview</Link><span>{eyebrow}</span><h1>{title}</h1><p>{description}</p></section>{children}<footer className="matrix-platform-footer"><Link to="/" aria-label="MATRIX home"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /></Link><span>© {new Date().getFullYear()} MATRIX PLATFORM</span><div className="market-footer-social kits-footer-social" role="group" aria-label="MATRIX social accounts">
      {social.facebookUrl ? <a className="kits-social-facebook" href={social.facebookUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on Facebook"><FaFacebookF /></a> : <span className="kits-social-disabled" aria-label="Facebook link not configured"><FaFacebookF /></span>}
      {social.instagramUrl ? <a className="kits-social-instagram" href={social.instagramUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on Instagram"><FaInstagram /></a> : <span className="kits-social-disabled" aria-label="Instagram link not configured"><FaInstagram /></span>}
      {social.tiktokUrl ? <a className="kits-social-tiktok" href={social.tiktokUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on TikTok"><FaTiktok /></a> : <span className="kits-social-disabled" aria-label="TikTok link not configured"><FaTiktok /></span>}
      {social.xUrl ? <a className="kits-social-x" href={social.xUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on X"><FaXTwitter /></a> : <span className="kits-social-disabled" aria-label="X link not configured"><FaXTwitter /></span>}
      {social.youtubeUrl ? <a className="kits-social-youtube" href={social.youtubeUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on YouTube"><FaYoutube /></a> : <span className="kits-social-disabled" aria-label="YouTube link not configured"><FaYoutube /></span>}
      {social.telegramUrl ? <a className="kits-social-telegram" href={social.telegramUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on Telegram"><FaTelegram /></a> : <span className="kits-social-disabled" aria-label="Telegram link not configured"><FaTelegram /></span>}
      {social.whatsappUrl ? <a className="kits-social-whatsapp" href={social.whatsappUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on WhatsApp"><FaWhatsapp /></a> : <span className="kits-social-disabled" aria-label="WhatsApp link not configured"><FaWhatsapp /></span>}
    </div></footer></main>
}

export function MatrixPlatformFeaturesPage() {
  return <MatrixPlatformPageFrame eyebrow="PLATFORM FEATURES" title="Every tool for a connected Wi-Fi business" description="Explore the systems designed for routers, packages, customers, payments and operational reporting."><section className="matrix-platform-section"><div className="matrix-platform-feature-grid">{features.map((feature) => <article key={feature.title}><div className="matrix-platform-feature-icon">{feature.icon}</div><h3>{feature.title}</h3><p>{feature.text}</p></article>)}</div></section></MatrixPlatformPageFrame>
}

export function MatrixPlatformHowItWorksPage() {
  return <MatrixPlatformPageFrame eyebrow="HOW IT WORKS" title="From registration to connected customers" description="A clear onboarding path from business setup to internet service operations."><section className="matrix-platform-section"><div className="matrix-platform-step-grid">{steps.map((step, index) => <article key={step}><span>{String(index + 1).padStart(2, '0')}</span><CheckCircle2 /><h3>{step}</h3></article>)}</div></section></MatrixPlatformPageFrame>
}

export function MatrixPlatformPricingPage() {
  return <MatrixPlatformPageFrame eyebrow="PLATFORM SUBSCRIPTIONS" title="Choose the right scale" description="MATRIXX subscription limits and prices are configurable by the central administration team."><section className="matrix-platform-section"><div className="matrix-platform-pricing-grid">{plans.map((plan, index) => <article className={index === 1 ? 'is-featured' : ''} key={plan.name}><span className="matrix-platform-plan-name">{plan.name}</span><strong>{plan.price}<small>{plan.period}</small></strong><b>{plan.routers}</b><ul>{plan.features.map((feature) => <li key={feature}><CheckCircle2 />{feature}</li>)}</ul><Link to="/matrix-register">Get Started <ArrowRight size={16} /></Link></article>)}</div></section></MatrixPlatformPageFrame>
}

export function MatrixPlatformSecurityPage() {
  const controls = ['Authenticated business memberships', 'Role-based staff permissions', 'Encrypted router credentials', 'Server-verified M-PESA callbacks', 'Audit logs for privileged actions', 'Protected router command access', 'Tenant-owned resource boundaries', 'Rate limiting and origin protection']
  return <MatrixPlatformPageFrame eyebrow="SECURITY & TRUST" title="Tenant-isolated commercial infrastructure" description="MATRIX PLATFORM is designed around strict tenant authorization and protected integration boundaries."><section className="matrix-platform-section"><div className="matrix-platform-security-grid">{controls.map((control) => <article key={control}><ShieldCheck /><span>{control}</span></article>)}</div></section></MatrixPlatformPageFrame>
}

export function MatrixPlatformFaqPage() {
  const [openFaq, setOpenFaq] = useState(0)
  return <MatrixPlatformPageFrame eyebrow="FREQUENTLY ASKED QUESTIONS" title="Clear answers for Wi-Fi operators" description="Understand integration, payments, tenant isolation and platform scale."><section className="matrix-platform-section"><div className="matrix-platform-faq-list">{faqs.map(([question, answer], index) => <article key={question}><button type="button" aria-expanded={openFaq === index} onClick={() => setOpenFaq(openFaq === index ? -1 : index)}><span>{question}</span><span>{openFaq === index ? '-' : '+'}</span></button>{openFaq === index && <p>{answer}</p>}</article>)}</div></section></MatrixPlatformPageFrame>
}
