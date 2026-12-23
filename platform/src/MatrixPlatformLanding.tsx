import { ArrowRight, Wifi } from 'lucide-react'
import { Link } from 'react-router-dom'
import { FaWhatsapp } from 'react-icons/fa6'
import { SiteImage } from './SiteImages'

export function MatrixPlatformLandingPage() {
  return <main className="matrix-platform-page">
    <header className="matrix-platform-header">
      <Link className="matrix-platform-brand" to="/" aria-label="MATRIX home"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /><span>MATRIX PLATFORM</span></Link>
      <nav aria-label="MATRIX Platform navigation"><Link to="/features">Features</Link><Link to="/how-it-works">How it works</Link><Link to="/pricing">Pricing</Link><Link to="/connector">Connector</Link><Link to="/security">Security</Link><Link to="/faq">FAQs</Link></nav>
    </header>

    <section className="matrix-platform-hero">
      <div className="matrix-platform-hero-copy">
        <span className="matrix-platform-kicker"><Wifi size={16} /> Wi-Fi business management</span>
        <h1>Manage Your Wi-Fi Business <em>From Anywhere.</em></h1>
        <p>A powerful platform for managing MikroTik routers, hotspot packages, customers, payments and multiple internet locations.</p>
        <div className="matrix-platform-hero-actions"><Link className="matrix-platform-primary" to="/matrix-login">Login <ArrowRight size={17} /></Link><Link className="matrix-platform-secondary" to="/matrix-register">Create Account</Link></div>
      </div>
      <div className="matrix-platform-hero-network" aria-label="Connected Wi-Fi devices and network equipment">
        <img src="/matrix-wifi-network.png" alt="Connected Wi-Fi devices and network equipment" />
      </div>
    </section>


    <footer className="matrix-platform-footer"><Link to="/" aria-label="MATRIX home"><SiteImage slot="platform-brand-logo" fallback="/images/Glossy%20Blue%20and%20Gold%20Matrix%20Logo.png" alt="MATRIX" /></Link><span>© {new Date().getFullYear()} MATRIX PLATFORM</span><a href="https://wa.me/254768755779" target="_blank" rel="noreferrer"><FaWhatsapp /> WhatsApp</a></footer>
  </main>
}
