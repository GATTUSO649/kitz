import { useState } from 'react'
import { Heart, ShoppingCart, Zap } from 'lucide-react'
import { Link } from 'react-router-dom'
import { leagueLogoUrl, teamCrestUrl } from '../footballLogos'
import { KitRating } from './KitRating'
import { StoreImage } from './StoreImage'
import { WhatsAppProductLink } from './WhatsAppProductLink'

type CardVariant = { id: number; size: string; stock: number; price?: string | null }
export type KitProductCardProduct = {
  id: number
  name: string
  slug: string
  season?: string | null
  price: string
  salePrice?: string | null
  imageUrl: string | null
  ratingAverage?: number
  reviewCount?: number
  featured?: boolean
  trending?: boolean
  category?: { name: string } | null
  team?: { name: string; slug?: string; logoUrl?: string | null } | null
  league?: { name: string; slug?: string; logoUrl?: string | null } | null
  jerseyCategory?: { name: string } | null
  images?: { imageUrl: string; isPrimary: boolean; sortOrder?: number }[]
  variants: CardVariant[]
}

const money = new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', maximumFractionDigits: 0 })
const sizeOrder = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', '3XL', '4XL']

export function KitProductCard<Product extends KitProductCardProduct>({ product, onAdd, onSave, whatsappNumber, portalMode = false }: {
  product: Product
  onAdd: (product: Product, variant: Product['variants'][number]) => void
  onSave: (productId: number) => void
  whatsappNumber: string
  portalMode?: boolean
}) {
  const [selectedVariantId, setSelectedVariantId] = useState<number | null>(() => (product.variants.find((variant) => variant.size.toLowerCase() === 'l' && variant.stock > 0) ?? product.variants.find((variant) => variant.stock > 0))?.id ?? null)
  const selectedVariant = product.variants.find((variant) => variant.id === selectedVariantId && variant.stock > 0)
  const productPath = `${portalMode ? '/account/marketplace' : ''}/products/${product.slug}`
  const basePrice = Number(product.price)
  const salePrice = product.salePrice === null || product.salePrice === undefined ? null : Number(product.salePrice)
  const currentPrice = Number(selectedVariant?.price ?? salePrice ?? product.price)
  const discount = salePrice !== null && basePrice > 0 ? Math.round((1 - salePrice / basePrice) * 100) : 0
  const teamName = product.team?.name ?? 'Football kit'
  const teamMonogram = teamName.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase() || 'FC'
  const leagueName = product.league?.name ?? product.jerseyCategory?.name ?? product.category?.name ?? 'Matchday collection'
  const jerseyName = product.jerseyCategory?.name ?? ''
  const jerseyType = /kit|jersey/i.test(jerseyName) ? jerseyName : `${jerseyName ? `${jerseyName} ` : ''}Kit`
  const displayName = product.name.trim().toLowerCase() === teamName.trim().toLowerCase()
    ? `${teamName} ${jerseyType}${product.season ? ` ${product.season} Season` : ''}`
    : product.name
  const teamLogo = product.team?.logoUrl ?? teamCrestUrl(product.team?.slug)
  const leagueLogo = product.league?.logoUrl ?? leagueLogoUrl(product.league?.slug)
  const orderedVariants = [...product.variants].sort((left, right) => {
    const leftOrder = sizeOrder.indexOf(left.size.toUpperCase())
    const rightOrder = sizeOrder.indexOf(right.size.toUpperCase())
    return (leftOrder < 0 ? sizeOrder.length : leftOrder) - (rightOrder < 0 ? sizeOrder.length : rightOrder)
  })
  const inStock = product.variants.some((variant) => variant.stock > 0)

  return <article className={`product-card kitz-kit-card${portalMode ? ' portal-kit-card' : ''}`}>
    <div className="product-media kit-card-media">
      <Link className="shop-product-link" to={productPath} aria-label={`View ${product.name}`}>
        {product.imageUrl ? <StoreImage src={product.imageUrl} alt={product.name} width={640} height={440} /> : <div className="product-image-empty"><span>KC</span><small>IMAGE TO BE ADDED</small></div>}
      </Link>
      {(salePrice !== null || product.trending) && <span className={`product-tag${salePrice !== null ? ' product-tag-sale' : ''}`}>{salePrice !== null ? 'SALE' : 'TRENDING'}</span>}
      <button className="product-favourite" type="button" aria-label={`Save ${product.name} to your wishlist`} onClick={() => onSave(product.id)}><Heart size={16} /></button>
    </div>
    <div className="kit-card-body">
      <div className="kit-card-identity">
        <span className={`kit-card-club-mark${teamLogo ? '' : ' is-fallback'}`} aria-hidden="true">{teamLogo ? <><img src={teamLogo} alt="" loading="lazy" onError={(event) => { event.currentTarget.hidden = true; event.currentTarget.parentElement?.classList.add('is-fallback') }} /><small>{teamMonogram}</small></> : <small>{teamMonogram}</small>}</span>
        <span className="kit-card-identity-divider" aria-hidden="true" />
        <span className="kit-card-team-copy"><strong>{teamName}</strong><small>{leagueLogo && <img src={leagueLogo} alt="" loading="lazy" onError={(event) => { event.currentTarget.hidden = true }} />}{leagueName}</small></span>
      </div>
      <Link className="kit-card-name" to={productPath}>{displayName}</Link>
      <div className="kit-card-price-review">
        <div className="kit-card-price-row">
          <strong>{money.format(currentPrice)}</strong>
          {salePrice !== null && <><del>{money.format(basePrice)}</del><span className="kit-card-discount">-{discount}%</span></>}
        </div>
        {!portalMode && <div className="kit-card-rating"><KitRating productId={product.id} productName={product.name} rating={product.ratingAverage} count={product.reviewCount} reviewLabel />{!product.reviewCount && <span className="kit-card-new-rating">New kit</span>}</div>}
      </div>
      <div className="kit-card-size-picker">
        <strong>Select Size:</strong>
        <div className="product-sizes" role="group" aria-label={`Select size for ${product.name}`}>
          {orderedVariants.map((variant) => <button className={`kit-card-size-button${variant.id === selectedVariantId ? ' is-selected' : ''}${!variant.stock ? ' is-sold-out' : ''}`} type="button" key={variant.id} aria-pressed={variant.id === selectedVariantId} disabled={!variant.stock} onClick={() => setSelectedVariantId(variant.id)}>{variant.size}</button>)}
        </div>
      </div>
      <span className={`stock-label${inStock ? '' : ' sold-out'}`}>{inStock ? 'In Stock' : 'Out of Stock'}</span>
      <div className="product-card-actions kit-card-actions">
        {portalMode ? <Link className="product-card-buy kit-card-buy" to={productPath} state={{ openBuyFlow: true, selectedVariantId: selectedVariant?.id }} aria-disabled={!selectedVariant}><Zap size={15} fill="currentColor" />Buy Now</Link> : <>
          <button className="quick-add kit-card-add" type="button" disabled={!selectedVariant} onClick={() => selectedVariant && onAdd(product, selectedVariant)}><ShoppingCart size={16} />Add to Cart</button>
          <Link className="product-card-buy kit-card-buy" to={productPath} state={{ openBuyFlow: true, selectedVariantId: selectedVariant?.id }} aria-disabled={!selectedVariant} onClick={(event) => { if (!selectedVariant) event.preventDefault() }}><Zap size={15} fill="currentColor" />Buy Now</Link>
        </>}
        {whatsappNumber && <div className="kit-card-whatsapp"><WhatsAppProductLink phone={whatsappNumber} product={product} label="Contact on WhatsApp" /></div>}
      </div>
    </div>
  </article>
}
