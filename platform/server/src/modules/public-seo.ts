import { and, eq, gt, isNull } from 'drizzle-orm'
import { Router } from 'express'
import type { Response } from 'express'
import { database } from '../database/connection.js'
import { marketplaceCategories, marketplaceProducts, marketplaceShops, marketplaceSubcategories } from '../database/schema.js'

const origin = 'https://matrixx.co.ke'
const cacheDurationMs = 15 * 60_000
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
  'Disallow: /api/v1/admin/',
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

function xmlEscape(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;')
}

export function renderMarketHubSitemap(entries: SitemapEntry[]) {
  const unique = new Map<string, SitemapEntry>()
  for (const entry of entries) {
    if (!entry.path.startsWith('/') || entry.path.startsWith('//')) continue
    const url = new URL(entry.path, origin)
    if (url.origin !== origin || /\/(?:admin|api|manage|seller|shop-owner|status|activate|rent|login|signup|forgot-password|reset-password|verify|payments)(?:\/|$)/i.test(url.pathname)) continue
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
      entries.push(
        { path: '/' },
        { path: '/marketplace' },
        { path: '/marketplace/shops' },
        { path: '/laundry' },
        { path: '/laundry/services' },
        { path: '/laundry/pricing' },
        { path: '/laundry/how-it-works' },
        { path: '/laundry/gallery' },
        { path: '/laundry/about' },
        { path: '/laundry/contact' },
        { path: '/laundry/faqs' },
        { path: '/terms' },
        { path: '/privacy' },
      )
      cachedBody = renderMarketHubSitemap(entries)
      cachedAt = Date.now()
      setSitemap(response, cachedBody)
    } catch {
      setSitemap(response, cachedBody ?? renderMarketHubSitemap([
        { path: '/' }, { path: '/marketplace' }, { path: '/marketplace/shops' }, { path: '/laundry' },
        { path: '/laundry/services' }, { path: '/laundry/pricing' }, { path: '/laundry/how-it-works' }, { path: '/laundry/gallery' },
        { path: '/laundry/about' }, { path: '/laundry/contact' }, { path: '/laundry/faqs' },
        { path: '/terms' }, { path: '/privacy' },
      ]))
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
    database.select({ slug: marketplaceCategories.slug, updatedAt: marketplaceCategories.updatedAt })
      .from(marketplaceCategories)
      .where(and(eq(marketplaceCategories.active, true), isNull(marketplaceCategories.parentId))),
    database.select({ slug: marketplaceSubcategories.slug, categorySlug: marketplaceCategories.slug })
      .from(marketplaceSubcategories)
      .innerJoin(marketplaceCategories, eq(marketplaceSubcategories.categoryId, marketplaceCategories.id))
      .where(and(eq(marketplaceSubcategories.active, true), eq(marketplaceCategories.active, true))),
    database.select({ slug: marketplaceShops.slug, updatedAt: marketplaceShops.updatedAt })
      .from(marketplaceShops)
      .where(eq(marketplaceShops.status, 'active')),
  ])
  return [
    ...products.filter((product) => marketHubListingIsIndexable(product, now))
      .map(({ slug, updatedAt }) => ({ path: `/marketplace/products/${encodeURIComponent(slug)}`, lastModified: updatedAt })),
    ...categories.map(({ slug, updatedAt }) => ({ path: `/marketplace?category=${encodeURIComponent(slug)}`, lastModified: updatedAt })),
    ...subcategories.map(({ slug, categorySlug }) => ({ path: `/marketplace?category=${encodeURIComponent(categorySlug)}&subcategory=${encodeURIComponent(slug)}` })),
    ...shops.map(({ slug, updatedAt }) => ({ path: `/marketplace/shops/${encodeURIComponent(slug)}`, lastModified: updatedAt })),
  ]
}

export const publicSeoRouter = createMarketHubSeoRouter(loadMarketHubPublicSitemapEntries)
