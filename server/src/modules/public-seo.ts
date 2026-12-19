import { and, count, eq } from 'drizzle-orm'
import { Router } from 'express'
import type { Response } from 'express'
import { db } from '../config/database.js'
import { categories, jerseyCategories, leagues, products, teams } from '../database/schema.js'

const origin = 'https://matrixx.co.ke'
const publicBasePath = '/kitz'
const kitzPublicPath = (path: string) => `${publicBasePath}${path === '/' ? '/' : path}`
const cacheDurationMs = 15 * 60_000
const robotsText = [
  'User-agent: *',
  'Allow: /kitz/',
  'Disallow: /kitz/admin/',
  'Disallow: /kitz/super-admin/',
  'Disallow: /kitz/super-admin',
  'Disallow: /kitz/finance-admin/',
  'Disallow: /kitz/inventory-admin/',
  'Disallow: /kitz/marketing-admin/',
  'Disallow: /kitz/content-admin/',
  'Disallow: /kitz/laundry-admin/',
  'Disallow: /kitz/it-admin/',
  'Disallow: /kitz/operations/',
  'Disallow: /kitz/operations',
  'Disallow: /kitz/account/',
  'Disallow: /kitz/access/',
  'Disallow: /kitz/login',
  'Disallow: /kitz/signup',
  'Disallow: /kitz/forgot-password',
  'Disallow: /kitz/reset-password',
  'Disallow: /kitz/verify-email',
  'Disallow: /kitz/cart',
  'Disallow: /kitz/checkout',
  'Disallow: /api/v1/auth/',
  'Disallow: /api/v1/account/',
  'Disallow: /api/v1/admin/',
  'Disallow: /api/v1/operations/',
  'Disallow: /api/v1/super-admin/',
  'Disallow: /api/v1/orders/',
  '',
  `Sitemap: ${origin}${publicBasePath}/sitemap.xml`,
  '',
].join('\n')

type SitemapEntry = { path: string; lastModified?: Date | string | null }
type SitemapLoader = () => Promise<SitemapEntry[]>

function xmlEscape(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;')
}

export function renderKitzSitemap(entries: SitemapEntry[]) {
  const unique = new Map<string, SitemapEntry>()
  for (const entry of entries) {
    if (!entry.path.startsWith('/') || entry.path.startsWith('//')) continue
    const url = new URL(kitzPublicPath(entry.path), origin)
    if (url.origin !== origin || /\/kitz\/(?:admin|account|api|checkout|cart)(?:\/|$)/i.test(url.pathname)) continue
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

function setSitemap(response: Response, body: string) {
  response.status(200).type('application/xml').set('Cache-Control', 'public, max-age=900, stale-while-revalidate=3600').send(body)
}

export function createKitzSeoRouter(loadEntries: SitemapLoader) {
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
        { path: '/shop' },
        { path: '/marketplace' },
      )
      cachedBody = renderKitzSitemap(entries)
      cachedAt = Date.now()
      setSitemap(response, cachedBody)
    } catch {
      setSitemap(response, cachedBody ?? renderKitzSitemap([
        { path: '/' }, { path: '/shop' }, { path: '/marketplace' },
      ]))
    }
  })
  return router
}

async function loadKitzPublicSitemapEntries(): Promise<SitemapEntry[]> {
  if (!db) return []
  const [publicProducts, activeCategories, activeJerseyCategories, activeTeams] = await Promise.all([
    db.select({ slug: products.slug, updatedAt: products.updatedAt })
      .from(products)
      .where(eq(products.published, true)),
    db.select({ slug: categories.slug }).from(categories).where(eq(categories.active, true)),
    db.select({ slug: jerseyCategories.slug }).from(jerseyCategories).where(eq(jerseyCategories.active, true)),
    db.select({ leagueSlug: leagues.slug, teamSlug: teams.slug, productCount: count(products.id) })
      .from(teams)
      .innerJoin(leagues, eq(teams.leagueId, leagues.id))
      .leftJoin(products, and(eq(products.teamId, teams.id), eq(products.published, true)))
      .where(and(eq(teams.active, true), eq(leagues.active, true)))
      .groupBy(leagues.slug, teams.slug),
  ])
  return [
    ...publicProducts.map(({ slug, updatedAt }) => ({ path: `/products/${encodeURIComponent(slug)}`, lastModified: updatedAt })),
    ...activeCategories.map(({ slug }) => ({ path: `/categories/${encodeURIComponent(slug)}` })),
    ...activeJerseyCategories.map(({ slug }) => ({ path: `/shop?category=${encodeURIComponent(slug)}` })),
    ...activeTeams.filter(({ productCount }) => Number(productCount) > 0)
      .map(({ leagueSlug, teamSlug }) => ({ path: `/marketplace/teams/${encodeURIComponent(leagueSlug)}/${encodeURIComponent(teamSlug)}` })),
  ]
}

export const publicSeoRouter = createKitzSeoRouter(loadKitzPublicSitemapEntries)
