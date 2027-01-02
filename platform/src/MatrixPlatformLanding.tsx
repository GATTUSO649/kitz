import { useEffect, useState } from 'react'
import { ArrowRight, Wifi } from 'lucide-react'
import { Link } from 'react-router-dom'
import { marketplaceFetch } from './api'
import { FaFacebookF, FaInstagram, FaTelegram, FaTiktok, FaWhatsapp, FaXTwitter, FaYoutube } from 'react-icons/fa6'
import { SiteImage } from './SiteImages'

export function MatrixPlatformLandingPage() {
  const [social, setSocial] = useState({ facebookUrl: null as string|null, instagramUrl: null as string|null, tiktokUrl: null as string|null, xUrl: null as string|null, youtubeUrl: null as string|null, telegramUrl: null as string|null, whatsappUrl: null as string|null })

  useEffect(() => {
    const controller = new AbortController()
    marketplaceFetch('/api/v1/marketplace/settings/footer-social-links', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return
        const payload = await response.json() as { data?: typeof social }
        if (payload.data) setSocial(payload.data)
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [])

  return <main className="matrix-platform-page">
    <header className="matrix-platform-header">
      <Link className="matrix-platform-brand" to="/" aria-label="MATRIX home"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /><span>MATRIX PLATFORM</span></Link>
      <nav aria-label="MATRIX Platform navigation"><Link to="/features">Features</Link><Link to="/how-it-works">How it works</Link><Link to="/faq">FAQs</Link></nav>
    </header>

    <section className="matrix-platform-hero">
      <div className="matrix-platform-hero-copy">
        <span className="matrix-platform-kicker"><Wifi size={16} /> Wi-Fi business management</span>
        <h1>Manage Your Wi-Fi Business <em>From Anywhere.</em></h1>
        <p>A powerful platform for managing MikroTik routers, hotspot packages, customers, payments and multiple internet locations.</p>
        <div className="matrix-platform-hero-actions"><Link className="matrix-platform-primary" to="/matrix-login">Login <ArrowRight size={17} /></Link><Link className="matrix-platform-secondary" to="/matrix-register">Create Account</Link></div>
      </div>

    </section>


    <footer className="matrix-platform-footer"><Link to="/" aria-label="MATRIX home"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /></Link><span>© {new Date().getFullYear()} MATRIX PLATFORM</span><div className="market-footer-social kits-footer-social" role="group" aria-label="MATRIX social accounts">
      {social.facebookUrl ? <a className="kits-social-facebook" href={social.facebookUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on Facebook"><FaFacebookF /></a> : <span className="kits-social-disabled" aria-label="Facebook link not configured"><FaFacebookF /></span>}
      {social.instagramUrl ? <a className="kits-social-instagram" href={social.instagramUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on Instagram"><FaInstagram /></a> : <span className="kits-social-disabled" aria-label="Instagram link not configured"><FaInstagram /></span>}
      {social.tiktokUrl ? <a className="kits-social-tiktok" href={social.tiktokUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on TikTok"><FaTiktok /></a> : <span className="kits-social-disabled" aria-label="TikTok link not configured"><FaTiktok /></span>}
      {social.xUrl ? <a className="kits-social-x" href={social.xUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on X"><FaXTwitter /></a> : <span className="kits-social-disabled" aria-label="X link not configured"><FaXTwitter /></span>}
      {social.youtubeUrl ? <a className="kits-social-youtube" href={social.youtubeUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on YouTube"><FaYoutube /></a> : <span className="kits-social-disabled" aria-label="YouTube link not configured"><FaYoutube /></span>}
      {social.telegramUrl ? <a className="kits-social-telegram" href={social.telegramUrl} target="_blank" rel="noreferrer" aria-label="MATRIX on Telegram"><FaTelegram /></a> : <span className="kits-social-disabled" aria-label="Telegram link not configured"><FaTelegram /></span>}
      {social.whatsappUrl ? <a className="kits-social-whatsapp" href={social.whatsappUrl} target="_blank" rel="noreferrer" aria-label="Message MATRIX on WhatsApp"><FaWhatsapp /></a> : <span className="kits-social-disabled" aria-label="WhatsApp link not configured"><FaWhatsapp /></span>}
    </div></footer>
  </main>
}
