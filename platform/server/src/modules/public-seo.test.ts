import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import express from 'express'
import { test } from 'node:test'
import { createMarketHubSeoRouter, marketHubCollectionIsIndexable, marketHubListingIsIndexable, marketHubPublicCollectionSitemapEntries, marketHubRobotsDirective, marketHubRouteMetadata, renderMarketHubDocument } from './public-seo.js'

const landingContentSource = readFileSync(new URL('../../../src/marketplace-landing-content.ts', import.meta.url), 'utf8')
const landingPageSource = readFileSync(new URL('../../../src/App.tsx', import.meta.url), 'utf8')

async function withRouter(router: express.Router, run: (origin: string) => Promise<void>) {
  const app = express()
  app.use(router)
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', resolve))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  try {
    await run(`http://127.0.0.1:${address.port}`)
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
}

test('MarketHub robots and sitemap use the apex domain and contain public URLs only', async () => {
  await withRouter(createMarketHubSeoRouter(async () => [
    { path: '/marketplace/products/used-bike', lastModified: '2026-12-02T12:30:00.000Z' },
    { path: '/marketplace?category=home-goods' },
    { path: '/marketplace/shops/directory' },
    { path: '/marketplace/shops/local-store', lastModified: '2026-11-20T08:00:00.000Z' },
    { path: '/admin/dashboard' },
    { path: '/marketplace/seller/dashboard' },
  ]), async (origin) => {
    const robots = await fetch(`${origin}/robots.txt`)
    const text = await robots.text()
    assert.equal(robots.status, 200)
    assert.match(robots.headers.get('content-type') ?? '', /^text\/plain/)
    assert.match(text, /Allow: \/\nDisallow: \/admin\//)
    assert.match(text, /Disallow: \/api\/admin\//)
    assert.match(text, /Disallow: \/api\/auth\//)
    assert.match(text, /Disallow: \/api\/v1\/marketplace\/payments\//)
    assert.doesNotMatch(text, /Disallow: \/api\/$/m)
    assert.match(text, /Disallow: \/manage\//)
    assert.match(text, /Sitemap: https:\/\/matrixx\.co\.ke\/sitemap\.xml/)

    const sitemap = await fetch(`${origin}/sitemap.xml`)
    const xml = await sitemap.text()
    assert.equal(sitemap.status, 200)
    assert.match(sitemap.headers.get('content-type') ?? '', /^application\/xml/)
    assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?><urlset[^>]+>/)
    assert.match(xml, /https:\/\/matrixx\.co\.ke\/marketplace\/products\/used-bike/)
    assert.match(xml, /https:\/\/matrixx\.co\.ke\/marketplace\?category=home-goods/)
    assert.match(xml, /https:\/\/matrixx\.co\.ke\/marketplace\/shops\/directory/)
    assert.match(xml, /https:\/\/matrixx\.co\.ke\/marketplace\/shops\/local-store/)
    assert.match(xml, /<lastmod>2026-12-02T12:30:00\.000Z<\/lastmod>/)
    assert.doesNotMatch(xml, /kitz\.onrender\.com|\/admin\/|\/api\/|\/seller\/|unpublished|phone|email|payment/)
    const locations = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1])
    assert.equal(locations.length, new Set(locations).size)
  })
})

test('MarketHub sitemap is valid and useful with empty data or a database failure', async () => {
  for (const loader of [async () => [], async () => { throw new Error('private database details') }]) {
    await withRouter(createMarketHubSeoRouter(loader), async (origin) => {
      const response = await fetch(`${origin}/sitemap.xml`)
      const xml = await response.text()
      assert.equal(response.status, 200)
      assert.match(xml, /<urlset/)
      assert.match(xml, /https:\/\/matrixx\.co\.ke\/marketplace/)
      assert.match(xml, /https:\/\/matrixx\.co\.ke\/marketplace\/shops\/directory/)
      assert.doesNotMatch(xml, /\/marketplace\?category=|\/marketplace\/shops\/(?!directory)[^<]+/)
      assert.doesNotMatch(xml, /private database details/)
    })
  }
})

test('MarketHub indexing predicate excludes unpublished, expired, inactive-category, and shop-owned listings', () => {
  const now = new Date('2026-12-10T00:00:00.000Z')
  const publicListing = { status: 'published', expiresAt: new Date('2026-12-11T00:00:00.000Z'), categoryActive: true, shopId: null }
  assert.equal(marketHubListingIsIndexable(publicListing, now), true)
  assert.equal(marketHubListingIsIndexable({ ...publicListing, status: 'pending_payment' }, now), false)
  assert.equal(marketHubListingIsIndexable({ ...publicListing, expiresAt: new Date('2026-12-09T00:00:00.000Z') }, now), false)
  assert.equal(marketHubListingIsIndexable({ ...publicListing, categoryActive: false }, now), false)
  assert.equal(marketHubListingIsIndexable({ ...publicListing, shopId: 'private-shop-id' }, now), false)
})

test('MarketHub collection indexing requires at least one currently public product', () => {
  assert.equal(marketHubCollectionIsIndexable(2), true)
  assert.equal(marketHubCollectionIsIndexable(1), true)
  assert.equal(marketHubCollectionIsIndexable(0), false)
  assert.equal(marketHubCollectionIsIndexable(-1), false)
  assert.equal(marketHubCollectionIsIndexable(Number.NaN), false)
})

test('MarketHub sitemap mapping drops empty categories and shops and timestamps eligible content', () => {
  const updatedAt = new Date('2026-12-09T15:00:00.000Z')
  const entries = marketHubPublicCollectionSitemapEntries({
    categories: [
      { slug: 'empty-category', updatedAt, publicProductCount: 0 },
      { slug: 'used-books', updatedAt, publicProductCount: 2 },
    ],
    subcategories: [
      { slug: 'empty-subcategory', categorySlug: 'used-books', updatedAt, publicProductCount: 0 },
      { slug: 'fiction', categorySlug: 'used-books', updatedAt, publicProductCount: 1 },
    ],
    shops: [
      { slug: 'empty-shop', updatedAt, publicProductCount: 0 },
      { slug: 'bookshop', updatedAt, publicProductCount: 3 },
    ],
  })

  assert.deepEqual(entries.map(({ path }) => path), [
    '/marketplace?category=used-books',
    '/marketplace?category=used-books&subcategory=fiction',
    '/marketplace/shops/bookshop',
  ])
  assert.ok(entries.every((entry) => entry.lastModified === updatedAt))
})

test('MarketHub initial HTML metadata has route canonicals and safe noindex defaults', async () => {
  const shell = '<!doctype html><html><head><title>Old title</title><link rel="canonical" href="https://matrixx.co.ke/" /></head><body><div id="root"></div></body></html>'
  const landing = marketHubRouteMetadata('/marketplace')
  const landingHtml = renderMarketHubDocument(shell, landing)
  assert.equal(landing.title, 'Second-Hand Marketplace in Kenya | MATRIX Market Hub')
  assert.equal(landing.path, '/marketplace')
  assert.equal(landing.indexable, true)
  assert.match(landingHtml, /<title>Second-Hand Marketplace in Kenya \| MATRIX Market Hub<\/title>/)
  assert.match(landingHtml, /name="description" content="Browse second-hand products across 16 categories on MATRIX Market Hub in Kenya\. Unlock seller contacts with a 5% buyer fee, or publish an item for a 10% seller listing fee\."/)
  assert.match(landingHtml, /rel="canonical" href="https:\/\/matrixx\.co\.ke\/marketplace"/)
  assert.match(landingHtml, /property="og:title" content="Second-Hand Marketplace in Kenya \| MATRIX Market Hub"/)
  assert.match(landingHtml, /property="og:description" content="Browse second-hand products across 16 categories/)
  assert.match(landingHtml, /property="og:url" content="https:\/\/matrixx\.co\.ke\/marketplace"/)
  assert.match(landingHtml, /name="twitter:card" content="summary_large_image"/)
  assert.match(landingHtml, /name="twitter:title" content="Second-Hand Marketplace in Kenya \| MATRIX Market Hub"/)
  assert.match(landingHtml, /name="twitter:description" content="Browse second-hand products across 16 categories/)

  const categoryContentSource = landingContentSource.split('export const marketplaceEmptyState')[0] ?? ''
  const categoryEntries = [...categoryContentSource.matchAll(/^  (?:'([^']+)'|([a-z][\w-]*)): '([^']+)',?$/gm)]
  const categorySlugs = categoryEntries.map((match) => match[1] ?? match[2])
  assert.equal(categoryEntries.length, 16)
  assert.ok(categoryEntries.every((match) => (match[3]?.length ?? 0) <= 60))
  assert.deepEqual(categorySlugs, [
    'phones-and-accessories', 'computers-and-laptops', 'electronics', 'furniture', 'home-appliances', 'vehicles',
    'motorcycles-and-spare-parts', 'fashion-and-clothing', 'shoes-and-bags', 'property', 'construction-equipment',
    'agriculture-and-farming-equipment', 'sports-and-fitness', 'musical-instruments', 'business-equipment', 'other-products',
  ])
  assert.match(landingContentSource, /Used phones, chargers, cases and accessories/)
  assert.match(landingContentSource, /other listed categories/)
  assert.match(landingContentSource, /No matching published listings are available right now/)
  assert.match(landingContentSource, /Try another search or category/)
  assert.match(landingContentSource, /check back later/)
  assert.match(landingPageSource, /if \(!listings\.length\).*marketplaceEmptyState\.title/)
  assert.match(landingPageSource, /path === '\/marketplace' \? 'Second-Hand Marketplace in Kenya \| MATRIX Market Hub'/)
  assert.match(landingPageSource, /className="market-category-descriptions"/)
  assert.doesNotMatch(landingPageSource, /market-introduction|market-process/)
  assert.match(landingPageSource, /5% buyer fee/)
  assert.match(landingPageSource, /sellers pay a 10% listing fee/)
  assert.match(landingPageSource, /to="\/marketplace\/shops\/directory"/)

  const category = marketHubRouteMetadata('/marketplace', '?category=phones-and-accessories')
  const categoryHtml = renderMarketHubDocument(shell, { ...category, indexable: false, robots: 'noindex,follow' })
  assert.match(categoryHtml, /<title>Phones and accessories \| MATRIX Marketplace<\/title>/)
  assert.match(categoryHtml, /name="robots" content="noindex,follow"/)
  assert.match(categoryHtml, /rel="canonical" href="https:\/\/matrixx\.co\.ke\/marketplace\?category=phones-and-accessories"/)
  assert.match(categoryHtml, /property="og:url" content="https:\/\/matrixx\.co\.ke\/marketplace\?category=phones-and-accessories"/)

  const malicious = marketHubRouteMetadata('/marketplace/products/<script>')
  const safeHtml = renderMarketHubDocument(shell, malicious)
  assert.doesNotMatch(safeHtml, /<script>/)
  assert.match(safeHtml, /&lt;script&gt;/)
  const directory = marketHubRouteMetadata('/marketplace/shops/directory')
  assert.equal(directory.indexable, true)
  assert.equal(directory.path, '/marketplace/shops/directory')
  const privateRoute = marketHubRouteMetadata('/marketplace/seller/login')
  assert.equal(privateRoute.robots, 'noindex,nofollow')
  assert.equal(marketHubRobotsDirective(true), 'index,follow')
  assert.equal(marketHubRobotsDirective(false, true), 'noindex,follow')
  assert.equal(marketHubRobotsDirective(false), 'noindex,nofollow')
})
