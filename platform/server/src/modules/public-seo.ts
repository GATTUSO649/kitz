import { and, count, eq, gt, isNull, sql } from 'drizzle-orm'
import { Router } from 'express'
import type { Response } from 'express'
import { database } from '../database/connection.js'
import { marketplaceCategories, marketplaceCounties, marketplaceProducts, marketplaceSellers, marketplaceShopCategories, marketplaceShops, marketplaceSubcategories } from '../database/schema.js'

const origin = 'https://matrixx.co.ke'
const cacheDurationMs = 15 * 60_000
const staticPublicPaths = [
  '/',
  '/kitz/',
  '/marketplace',
  '/rental-shop',
  '/shops',
  '/laundry',
  '/laundry/services',
  '/laundry/pricing',
  '/laundry/how-it-works',
  '/laundry/gallery',
  '/laundry/about',
  '/laundry/contact',
  '/laundry/faqs',
  '/terms',
  '/privacy',
]
const robotsText = [
  'User-agent: *',
  'Allow: /',
  'Disallow: /admin/',
  'Disallow: /api/admin/',
  'Disallow: /api/auth/',
  'Disallow: /manage/',
  'Disallow: /marketplace/seller/',
  'Disallow: /marketplace/sell',
  'Disallow: /marketplace/shop-owner/',
  'Disallow: /marketplace/shop-owner',
  'Disallow: /marketplace/status',
  'Disallow: /marketplace/shops/activate',
  'Disallow: /marketplace/shops/rent',
  'Disallow: /rental-shop/signin',
  'Disallow: /rental-shop/apply',
  'Disallow: /rental-shop/seller/',
  'Disallow: /rental-seller',
  'Disallow: /rental-shop/products/new',
  'Disallow: /shops/activate',
  'Disallow: /api/v1/admin/',
  'Disallow: /kitz/admin/',
  'Disallow: /kitz/super-admin/',
  'Disallow: /kitz/finance-admin/',
  'Disallow: /kitz/inventory-admin/',
  'Disallow: /kitz/marketing-admin/',
  'Disallow: /kitz/content-admin/',
  'Disallow: /kitz/laundry-admin/',
  'Disallow: /kitz/it-admin/',
  'Disallow: /kitz/operations/',
  'Disallow: /kitz/account/',
  'Disallow: /kitz/login',
  'Disallow: /kitz/signup',
  'Disallow: /kitz/forgot-password',
  'Disallow: /kitz/reset-password',
  'Disallow: /kitz/verify-email',
  'Disallow: /kitz/cart',
  'Disallow: /kitz/checkout',
  'Disallow: /api/v1/marketplace/seller',
  'Disallow: /api/v1/marketplace/shop-owner',
  'Disallow: /api/v1/marketplace/payments/',
  'Disallow: /api/v1/marketplace/submissions/',
  '',
  `Sitemap: ${origin}/sitemap.xml`,
  '',
].join('\n')

type SitemapEntry = { path: string; lastModified?: Date | string | null }
type SitemapLoader = () => Promise<SitemapEntry[]>
type RobotsDirective = 'index,follow' | 'noindex,follow' | 'noindex,nofollow'
type RouteMetadata = { title: string; description: string; path: string; indexable: boolean; robots: RobotsDirective }

export function marketHubRobotsDirective(indexable: boolean, followWhenNoindex = false): RobotsDirective {
  if (indexable) return 'index,follow'
  return followWhenNoindex ? 'noindex,follow' : 'noindex,nofollow'
}

function xmlEscape(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;')
}

export function renderMarketHubSitemap(entries: SitemapEntry[]) {
  const unique = new Map<string, SitemapEntry>()
  for (const entry of entries) {
    if (!entry.path.startsWith('/') || entry.path.startsWith('//')) continue
    const url = new URL(entry.path, origin)
    if (url.origin !== origin || /\/(?:admin|api|manage|seller|shop-owner|status|activate|rent|apply|login|signin|signup|forgot-password|reset-password|verify|payments)(?:\/|$)/i.test(url.pathname)) continue
    const key = url.toString()
    const previous = unique.get(key)
    if (!previous?.lastModified || entry.lastModified) unique.set(key, entry)
  }
  const urls = [...unique.entries()].map(([loc, entry]) => {
    const modified = entry.lastModified ? new Date(entry.lastModified) : null
    const lastmod = modified && Number.isFinite(modified.getTime()) ? `<lastmod>${modified.toISOString()}</lastmod>` : ''
    return `<url><loc>${xmlEscape(loc)}</loc>${lastmod}</url>`
  }).join('')
  return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`
}

export function marketHubListingIsIndexable(
  listing: { status: string; expiresAt: Date | null; categoryActive: boolean; shopId: string | null },
  now = new Date(),
) {
  return listing.status === 'published'
    && listing.expiresAt instanceof Date
    && listing.expiresAt > now
    && listing.categoryActive
    && listing.shopId === null
}

export function marketHubCollectionIsIndexable(publicProductCount: number) {
  return Number.isFinite(publicProductCount) && publicProductCount > 0
}

export function marketHubRouteMetadata(pathname: string, search = '') {
  const path = pathname.replace(/\/+$/, '') || '/'
  const params = new URLSearchParams(search)
  const category = params.get('category')
  const subcategory = params.get('subcategory')
  const productSlug = /^\/marketplace\/products\/([^/]+)$/.exec(path)?.[1]
  const rentalProductSlug = /^\/shops\/[^/]+\/products\/([^/]+)$/.exec(path)?.[1]
  const rentalShopSlug = /^\/shops\/([^/]+)$/.exec(path)?.[1]
  const legacyShopSlug = /^\/marketplace\/shops\/([^/]+)$/.exec(path)?.[1]
    && !['directory', 'activate', 'rent'].includes(path.split('/').at(-1) ?? '')
    ? path.split('/').at(-1)
    : undefined
  const shopSlug = rentalShopSlug ?? legacyShopSlug
  const privateRoute = /^\/(?:admin|manage)(?:\/|$)/.test(path)
    || /^\/marketplace\/(?:seller|shop-owner|sell|status)(?:\/|$)/.test(path)
    || /^\/marketplace\/shops\/(?:activate|rent)(?:\/|$)/.test(path)
    || /^\/rental-shop\/(?:seller|signin|apply|products\/new)(?:\/|$)/.test(path)
    || path === '/shops/activate'
    || /^\/laundry\/(?:book|track)(?:\/|$)/.test(path)
  const categoryTitle = (value: string) => value.split('-').filter(Boolean).map((part, index) => {
    const word = part.toLowerCase()
    return index === 0 ? `${word[0]?.toUpperCase() ?? ''}${word.slice(1)}` : word
  }).join(' ')
  const title = path === '/' ? 'MATRIX | Shop. Discover. Trade.'
    : path === '/marketplace' && category ? `${subcategory ? `${categoryTitle(subcategory)} | ` : ''}${categoryTitle(category)} | MATRIX Marketplace`
      : path === '/marketplace' ? 'Second-Hand Marketplace in Kenya | MATRIX Market Hub'
        : path === '/rental-shop' ? 'Rental Shop Products in Kenya | MATRIX'
          : path === '/shops' ? 'Browse Independent Shops | MATRIX'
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
                                  : rentalProductSlug ? `${categoryTitle(rentalProductSlug)} | MATRIX Rental Shops`
                                : productSlug ? `${categoryTitle(productSlug)} | MATRIX Market Hub`
                                  : shopSlug ? `${categoryTitle(shopSlug)} | MATRIX Shops`
                                    : 'MATRIX Market Hub'
  const description = path === '/' ? 'Discover MATRIX: a Kenyan platform for second-hand marketplace finds, local shops, laundry services and football kits.'
    : path === '/marketplace' && category ? `Browse ${subcategory ? `${categoryTitle(subcategory)} in ` : ''}${categoryTitle(category)} listings on MATRIX Market Hub in Kenya.`
      : path === '/marketplace' ? 'Browse second-hand products across 16 categories on MATRIX Market Hub in Kenya. Unlock seller contacts with a 5% buyer fee, or publish an item for a 10% seller listing fee.'
        : path === '/rental-shop' ? 'Browse published products from active MATRIX rental shops across Kenya.'
          : path === '/shops' ? 'Browse active MATRIX shops and open their public storefronts.'
            : path === '/marketplace/shops/directory' ? 'Browse active independent shops and their public storefronts on MATRIX Market Hub.'
          : path === '/marketplace/shops' ? 'Browse published products from independent shops on MATRIX Market Hub.'
            : path.startsWith('/laundry') ? 'Explore local laundry pickup, garment care and delivery services from MATRIX in Machakos.'
              : path === '/terms' ? 'Read the terms that apply to MATRIX products and services.'
                : path === '/privacy' ? 'Learn how MATRIX handles personal information and privacy.'
                  : rentalProductSlug ? 'View this product from an active MATRIX rental shop.'
                  : productSlug ? 'View this published second-hand listing on MATRIX Market Hub.'
                    : shopSlug ? `Browse public products from ${categoryTitle(shopSlug)} on MATRIX Shops.`
                      : 'Discover local second-hand listings, independent shops and services on MATRIX.'
  const onlyCanonicalFilters = [...params.keys()].every((key) => key === 'category' || key === 'subcategory')
  const indexable = !privateRoute && (
    path === '/' || path === '/marketplace' && (!params.size || Boolean(category && onlyCanonicalFilters))
    || ['/rental-shop', '/shops', '/marketplace/shops/directory'].includes(path)
    || Boolean(productSlug)
    || ['/laundry', '/laundry/services', '/laundry/pricing', '/laundry/how-it-works', '/laundry/gallery', '/laundry/about', '/laundry/contact', '/laundry/faqs', '/terms', '/privacy'].includes(path)
  )
  const canonicalQuery = path === '/marketplace' && category && onlyCanonicalFilters
    ? `?category=${encodeURIComponent(category)}${subcategory ? `&subcategory=${encodeURIComponent(subcategory)}` : ''}`
    : ''
  const robots = marketHubRobotsDirective(indexable, !privateRoute && path === '/marketplace' && Boolean(category))
  return { title, description, path: `${path}${canonicalQuery}`, indexable, robots }
}

export async function resolveMarketHubRouteMetadata(pathname: string, search = '') {
  const metadata = marketHubRouteMetadata(pathname, search)
  if (!database) {
    const shopPath = /^\/marketplace\/shops\/([^/]+)$/.exec(pathname)?.[1]
    const dataRoute = pathname === '/marketplace' && new URLSearchParams(search).has('category')
      || /^\/marketplace\/products\/[^/]+$/.test(pathname)
      || Boolean(shopPath && !['directory', 'activate', 'rent'].includes(shopPath))
    const indexable = metadata.indexable && !dataRoute
    return { ...metadata, indexable, robots: marketHubRobotsDirective(indexable, dataRoute && !/^\/marketplace\/products\//.test(pathname)) }
  }
  const params = new URLSearchParams(search)
  const now = new Date()

  if (pathname === '/marketplace' && params.has('category')) {
    const categorySlug = params.get('category') ?? ''
    const subcategorySlug = params.get('subcategory')
    try {
      const baseFilters = [
        eq(marketplaceProducts.status, 'published'),
        gt(marketplaceProducts.expiresAt, now),
        eq(marketplaceCategories.active, true),
        isNull(marketplaceProducts.shopId),
        eq(marketplaceCategories.slug, categorySlug),
      ]
      const [result] = subcategorySlug
        ? await database.select({ total: count() }).from(marketplaceProducts)
          .innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
          .innerJoin(marketplaceSubcategories, eq(marketplaceProducts.subcategoryId, marketplaceSubcategories.id))
          .where(and(...baseFilters, eq(marketplaceSubcategories.active, true), eq(marketplaceSubcategories.slug, subcategorySlug)))
        : await database.select({ total: count() }).from(marketplaceProducts)
          .innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
          .where(and(...baseFilters))
      const indexable = metadata.indexable && Number(result?.total ?? 0) > 0
      return { ...metadata, indexable, robots: marketHubRobotsDirective(indexable, true) }
    } catch {
      return { ...metadata, indexable: false, robots: marketHubRobotsDirective(false, true) }
    }
  }

  const productSlug = /^\/marketplace\/products\/([^/]+)$/.exec(pathname)?.[1]
  if (productSlug) {
    try {
      const [product] = await database.select({
        title: marketplaceProducts.title,
        condition: marketplaceProducts.condition,
        category: marketplaceCategories.name,
        town: marketplaceSellers.town,
        county: marketplaceCounties.name,
      }).from(marketplaceProducts)
        .innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
        .innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
        .innerJoin(marketplaceCounties, eq(marketplaceSellers.countyId, marketplaceCounties.id))
        .where(and(
          eq(marketplaceProducts.slug, productSlug),
          eq(marketplaceProducts.status, 'published'),
          gt(marketplaceProducts.expiresAt, now),
          eq(marketplaceCategories.active, true),
          isNull(marketplaceProducts.shopId),
        )).limit(1)
      if (!product) return { ...metadata, indexable: false, robots: marketHubRobotsDirective(false, true) }
      return {
        ...metadata,
        title: `${product.title} in ${product.town}, ${product.county} | MATRIX`,
        description: `${product.title}, ${product.condition.replaceAll('_', ' ')} condition in ${product.category}, ${product.county}. View this public listing on MATRIX Market Hub.`,
        indexable: true,
        robots: marketHubRobotsDirective(true),
      }
    } catch {
      return { ...metadata, indexable: false, robots: marketHubRobotsDirective(false, true) }
    }
  }

  const candidateShopSlug = /^\/marketplace\/shops\/([^/]+)$/.exec(pathname)?.[1]
  const shopSlug = candidateShopSlug && !['directory', 'activate', 'rent'].includes(candidateShopSlug)
    ? candidateShopSlug
    : undefined
  if (shopSlug) {
    try {
      const [shop] = await database.select({
        name: marketplaceShops.name,
        category: sql<string | null>`coalesce(${marketplaceShopCategories.name}, ${marketplaceShops.category})`,
        productCount: count(marketplaceProducts.id),
      }).from(marketplaceShops)
        .leftJoin(marketplaceShopCategories, eq(marketplaceShops.categoryId, marketplaceShopCategories.id))
        .leftJoin(marketplaceProducts, and(
          eq(marketplaceProducts.shopId, marketplaceShops.id),
          eq(marketplaceProducts.status, 'published'),
          gt(marketplaceProducts.expiresAt, now),
        ))
        .where(and(eq(marketplaceShops.slug, shopSlug), eq(marketplaceShops.status, 'active')))
        .groupBy(marketplaceShops.id, marketplaceShops.name, marketplaceShops.category, marketplaceShopCategories.name)
      if (!shop) return { ...metadata, indexable: false, robots: marketHubRobotsDirective(false) }
      const indexable = Number(shop.productCount) > 0
      return {
        ...metadata,
        title: `${shop.name} | MATRIX Market Hub`,
        description: shop.productCount
          ? `Explore active listings from ${shop.name}${shop.category ? `, a ${shop.category.toLowerCase()} shop` : ''} on MATRIX Market Hub.`
          : `This shop has no active listings at the moment. Browse other independent shops on MATRIX Market Hub.`,
        indexable,
        robots: marketHubRobotsDirective(indexable, true),
      }
    } catch {
      return { ...metadata, indexable: false, robots: marketHubRobotsDirective(false, true) }
    }
  }

  return metadata
}

function escapeHtml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

export function renderMarketHubDocument(html: string, metadata: RouteMetadata) {
  const title = escapeHtml(metadata.title)
  const description = escapeHtml(metadata.description)
  const canonical = escapeHtml(`${origin}${metadata.path}`)
  const robots = metadata.robots
  const meta = [
    `<meta name="description" content="${description}" />`,
    `<meta name="robots" content="${robots}" />`,
    '<meta property="og:type" content="website" />',
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${description}" />`,
    `<meta property="og:url" content="${canonical}" />`,
    '<meta name="twitter:card" content="summary_large_image" />',
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${description}" />`,
    `<link rel="canonical" href="${canonical}" />`,
  ].join('\n    ')
  return html
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${title}</title>`)
    .replace(/<meta\s+name="description"[^>]*>/i, '')
    .replace(/<meta\s+name="robots"[^>]*>/i, '')
    .replace(/<meta\s+property="og:[^"]+"[^>]*>/gi, '')
    .replace(/<meta\s+name="twitter:[^"]+"[^>]*>/gi, '')
    .replace(/<link\s+rel="canonical"[^>]*>/i, '')
    .replace(/<\/head>/i, `    ${meta}\n  </head>`)
}

type PublicCollection = { slug: string; updatedAt: Date; publicProductCount: number }
type PublicSubcategory = PublicCollection & { categorySlug: string }

export function marketHubPublicCollectionSitemapEntries({
  categories,
  subcategories,
  shops,
}: {
  categories: PublicCollection[]
  subcategories: PublicSubcategory[]
  shops: PublicCollection[]
}): SitemapEntry[] {
  return [
    ...categories.filter(({ publicProductCount }) => marketHubCollectionIsIndexable(publicProductCount))
      .map(({ slug, updatedAt }) => ({ path: `/marketplace?category=${encodeURIComponent(slug)}`, lastModified: updatedAt })),
    ...subcategories.filter(({ publicProductCount }) => marketHubCollectionIsIndexable(publicProductCount))
      .map(({ slug, categorySlug, updatedAt }) => ({ path: `/marketplace?category=${encodeURIComponent(categorySlug)}&subcategory=${encodeURIComponent(slug)}`, lastModified: updatedAt })),
    ...shops.filter(({ publicProductCount }) => marketHubCollectionIsIndexable(publicProductCount))
      .map(({ slug, updatedAt }) => ({ path: `/shops/${encodeURIComponent(slug)}`, lastModified: updatedAt })),
  ]
}

function setSitemap(response: Response, body: string) {
  response.status(200).type('application/xml').set('Cache-Control', 'public, max-age=900, stale-while-revalidate=3600').send(body)
}

export function createMarketHubSeoRouter(loadEntries: SitemapLoader) {
  const router = Router()
  let cachedBody: string | null = null
  let cachedAt = 0

  router.get('/robots.txt', (_request, response) => {
    response.status(200).type('text/plain').set('Cache-Control', 'public, max-age=3600').send(robotsText)
  })

  router.get('/sitemap.xml', async (_request, response) => {
    if (cachedBody && Date.now() - cachedAt < cacheDurationMs) {
      setSitemap(response, cachedBody)
      return
    }
    try {
      const entries = await loadEntries()
      cachedBody = renderMarketHubSitemap([
        ...entries,
        ...staticPublicPaths.map((path) => ({ path })),
      ])
      cachedAt = Date.now()
      setSitemap(response, cachedBody)
    } catch {
      setSitemap(response, renderMarketHubSitemap(staticPublicPaths.map((path) => ({ path }))))
    }
  })
  return router
}

async function loadMarketHubPublicSitemapEntries(): Promise<SitemapEntry[]> {
  if (!database) return []
  const now = new Date()
  const [products, categories, subcategories, shops] = await Promise.all([
    database.select({ slug: marketplaceProducts.slug, updatedAt: marketplaceProducts.updatedAt,
      status: marketplaceProducts.status, expiresAt: marketplaceProducts.expiresAt,
      categoryActive: marketplaceCategories.active, shopId: marketplaceProducts.shopId })
      .from(marketplaceProducts)
      .innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
      .where(and(eq(marketplaceProducts.status, 'published'), gt(marketplaceProducts.expiresAt, now), eq(marketplaceCategories.active, true), isNull(marketplaceProducts.shopId))),
    database.select({
      slug: marketplaceCategories.slug,
      updatedAt: sql<Date>`greatest(${marketplaceCategories.updatedAt}, max(${marketplaceProducts.updatedAt}))`,
      publicProductCount: count(marketplaceProducts.id),
    }).from(marketplaceCategories)
      .innerJoin(marketplaceProducts, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
      .where(and(
        eq(marketplaceCategories.active, true),
        isNull(marketplaceCategories.parentId),
        eq(marketplaceProducts.status, 'published'),
        gt(marketplaceProducts.expiresAt, now),
        isNull(marketplaceProducts.shopId),
      ))
      .groupBy(marketplaceCategories.id, marketplaceCategories.slug, marketplaceCategories.updatedAt),
    database.select({
      slug: marketplaceSubcategories.slug,
      categorySlug: marketplaceCategories.slug,
      updatedAt: sql<Date>`max(${marketplaceProducts.updatedAt})`,
      publicProductCount: count(marketplaceProducts.id),
    })
      .from(marketplaceSubcategories)
      .innerJoin(marketplaceCategories, eq(marketplaceSubcategories.categoryId, marketplaceCategories.id))
      .innerJoin(marketplaceProducts, eq(marketplaceProducts.subcategoryId, marketplaceSubcategories.id))
      .where(and(
        eq(marketplaceSubcategories.active, true),
        eq(marketplaceCategories.active, true),
        eq(marketplaceProducts.status, 'published'),
        gt(marketplaceProducts.expiresAt, now),
        isNull(marketplaceProducts.shopId),
      ))
      .groupBy(marketplaceSubcategories.id, marketplaceSubcategories.slug, marketplaceCategories.slug),
    database.select({
      slug: marketplaceShops.slug,
      updatedAt: sql<Date>`greatest(${marketplaceShops.updatedAt}, max(${marketplaceProducts.updatedAt}))`,
      publicProductCount: count(marketplaceProducts.id),
    })
      .from(marketplaceShops)
      .innerJoin(marketplaceProducts, eq(marketplaceProducts.shopId, marketplaceShops.id))
      .where(and(
        eq(marketplaceShops.status, 'active'),
        eq(marketplaceProducts.status, 'published'),
        gt(marketplaceProducts.expiresAt, now),
      ))
      .groupBy(marketplaceShops.id, marketplaceShops.slug, marketplaceShops.updatedAt),
  ])
  return [
    ...products.filter((product) => marketHubListingIsIndexable(product, now))
      .map(({ slug, updatedAt }) => ({ path: `/marketplace/products/${encodeURIComponent(slug)}`, lastModified: updatedAt })),
    ...marketHubPublicCollectionSitemapEntries({ categories, subcategories, shops }),
  ]
}

export const publicSeoRouter = createMarketHubSeoRouter(loadMarketHubPublicSitemapEntries)
