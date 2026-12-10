import assert from 'node:assert/strict'
import express from 'express'
import { test } from 'node:test'
import { createMarketHubSeoRouter, marketHubListingIsIndexable } from './public-seo.js'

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
