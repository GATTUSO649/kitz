import { Heart, ShoppingCart, Zap } from 'lucide-react'
import { Link } from 'react-router-dom'
import { KitRating } from './KitRating'
import { StoreImage } from './StoreImage'
import { WhatsAppProductLink } from './WhatsAppProductLink'

type CardVariant = { id: number; size: string; stock: number; price?: string | null }
export type KitProductCardProduct = {
  id: number
  name: string
  slug: string
  season?: string | null
  productType?: string | null
  price: string
  salePrice?: string | null
  imageUrl: string | null
  ratingAverage?: number
  reviewCount?: number
  featured?: boolean
  trending?: boolean
  newArrival?: boolean
  addToCartEnabled?: boolean
  buyNowEnabled?: boolean
  whatsappEnabled?: boolean
  category?: { name: string } | null
  team?: { name: string; slug?: string; logoUrl?: string | null } | null
  league?: { name: string; slug?: string; logoUrl?: string | null } | null
  jerseyCategory?: { name: string } | null
  images?: { imageUrl: string; isPrimary: boolean; sortOrder?: number }[]
  variants: CardVariant[]
}

const money = new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', maximumFractionDigits: 0 })

export function KitProductCard<Product extends KitProductCardProduct>({ product, onAdd, onSave, whatsappNumber, portalMode = false }: {
  product: Product
  onAdd: (product: Product, variant: Product['variants'][number]) => void
  onSave: (productId: number) => void
  whatsappNumber: string
  portalMode?: boolean
}) {
  const selectedVariant = product.variants.find((variant) => variant.size.toLowerCase() === 'l' && variant.stock > 0) ?? product.variants.find((variant) => variant.stock > 0)
  const productPath = `${portalMode ? '/account/marketplace' : ''}/products/${product.slug}`
  const basePrice = Number(product.price)
  const salePrice = product.salePrice === null || product.salePrice === undefined ? null : Number(product.salePrice)
  const currentPrice = Number(selectedVariant?.price ?? salePrice ?? product.price)
  const discount = salePrice !== null && basePrice > 0 ? Math.round((1 - salePrice / basePrice) * 100) : 0
  const teamName = product.team?.name ?? 'Football kit'
  const displayName = product.name || `${teamName} Home Jersey`
  const clubLabel = product.team?.name ?? 'Football kit'
  const inStock = product.variants.some((variant) => variant.stock > 0)
  const normalizedProductType = product.productType?.toLowerCase().replaceAll('_', '-').replaceAll(' ', '-') ?? ''
  const knownSecondHand = normalizedProductType.includes('second-hand') || normalizedProductType === 'used'
  const knownNew = normalizedProductType === 'new' || normalizedProductType.includes('brand-new')

  return <article className={`product-card kitz-kit-card${portalMode ? ' portal-kit-card' : ''}`}>
    <div className="product-media kit-card-media">
      <Link className="shop-product-link" to={productPath} aria-label={`View ${product.name}`}>
        {product.imageUrl ? <StoreImage src={product.imageUrl} alt={product.name} width={640} height={440} /> : <div className="product-image-empty"><span>KC</span><small>IMAGE TO BE ADDED</small></div>}
      </Link>
      {(salePrice !== null || product.trending) && <span className={`product-tag${salePrice !== null ? ' product-tag-sale' : ''}`}>{salePrice !== null ? `-${discount}%` : 'TRENDING'}</span>}
      <button className="product-favourite" type="button" aria-label={`Save ${product.name} to your wishlist`} onClick={() => onSave(product.id)}><Heart size={16} /></button>
    </div>
    <div className="kit-card-body">
      <div className="kit-card-copy">
        <Link className="kit-card-name" to={productPath}>{displayName}</Link>
        {portalMode && <small className="kit-card-club">{clubLabel}</small>}
        {portalMode && <div className="portal-kit-meta"><span className={`portal-condition-badge${knownSecondHand ? ' is-used' : ''}${!knownSecondHand && !knownNew ? ' is-unlisted' : ''}`}>{knownSecondHand ? 'Second hand' : knownNew ? 'New' : 'Condition not listed'}</span><span>{product.season || 'Current season'}</span></div>}
      </div>
      <div className="kit-card-price-review">
        <div className="kit-card-price-row">
          <strong>{money.format(currentPrice)}</strong>
          {salePrice !== null && <><del>{money.format(basePrice)}</del><span className="kit-card-discount">-{discount}%</span></>}
        </div>
        {!portalMode && <div className="kit-card-rating"><KitRating productId={product.id} productName={product.name} rating={product.ratingAverage} count={product.reviewCount} reviewLabel />{!product.reviewCount && <span className="kit-card-new-rating">New kit</span>}</div>}
      </div>
      <span className={`stock-label${inStock ? '' : ' sold-out'}`}>{inStock ? 'In Stock' : 'Out of Stock'}</span>
      {portalMode && <div className="portal-kit-sizes"><span>Sizes:</span> {product.variants.map((variant) => variant.size).join(', ') || 'Unavailable'}</div>}
      <div className="product-card-actions kit-card-actions">
        {portalMode ? <>
          {product.addToCartEnabled !== false && <button className="quick-add kit-card-add" type="button" disabled={!selectedVariant} onClick={() => selectedVariant && onAdd(product, selectedVariant)}><ShoppingCart size={15} />Add to Cart</button>}
          {product.buyNowEnabled !== false && <Link className="product-card-buy kit-card-buy" to={productPath} state={{ openBuyFlow: true, selectedVariantId: selectedVariant?.id }} aria-disabled={!selectedVariant} onClick={(event) => { if (!selectedVariant) event.preventDefault() }}><Zap size={15} fill="currentColor" />Buy Now</Link>}
        </> : <>
          {product.addToCartEnabled !== false && <button className="quick-add kit-card-add" type="button" disabled={!selectedVariant} onClick={() => selectedVariant && onAdd(product, selectedVariant)}><ShoppingCart size={16} />Add to Cart</button>}
          {product.buyNowEnabled !== false && <Link className="product-card-buy kit-card-buy" to={productPath} state={{ openBuyFlow: true, selectedVariantId: selectedVariant?.id }} aria-disabled={!selectedVariant} onClick={(event) => { if (!selectedVariant) event.preventDefault() }}><Zap size={15} fill="currentColor" />Buy Now</Link>}
        </>}
        {whatsappNumber && product.whatsappEnabled !== false && <div className="kit-card-whatsapp"><WhatsAppProductLink phone={whatsappNumber} product={product} label={portalMode ? 'WhatsApp' : 'Contact on WhatsApp'} /></div>}
      </div>
    </div>
  </article>
}
