import assert from 'node:assert/strict'
import express from 'express'
import { test } from 'node:test'
import { createKitzSeoRouter } from './public-seo.js'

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

test('Kitz robots and sitemap serve indexable public resources with the Kitz canonical host', async () => {
  await withRouter(createKitzSeoRouter(async () => [
    { path: '/products/blue-kit', lastModified: '2026-12-01T10:00:00.000Z' },
    { path: '/categories/club-kits' },
    { path: '/products/blue-kit' },
    { path: '/account/orders/private' },
    { path: 'https://matrixx.co.ke/marketplace' },
  ]), async (origin) => {
    const robots = await fetch(`${origin}/robots.txt`)
    assert.equal(robots.status, 200)
    assert.match(robots.headers.get('content-type') ?? '', /^text\/plain/)
    const robotsBody = await robots.text()
    assert.match(robotsBody, /Sitemap: https:\/\/kitz\.onrender\.com\/sitemap\.xml/)
    assert.match(robotsBody, /Disallow: \/api\/v1\/auth\//)
    assert.doesNotMatch(robotsBody, /Disallow: \/api\/$/m)

    const sitemap = await fetch(`${origin}/sitemap.xml`)
    const xml = await sitemap.text()
    assert.equal(sitemap.status, 200)
    assert.match(sitemap.headers.get('content-type') ?? '', /^application\/xml/)
    assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?><urlset[^>]+>/)
    assert.match(xml, /https:\/\/kitz\.onrender\.com\/products\/blue-kit/)
    assert.match(xml, /<lastmod>2026-12-01T10:00:00\.000Z<\/lastmod>/)
    assert.match(xml, /https:\/\/kitz\.onrender\.com\/categories\/club-kits/)
    assert.match(xml, /https:\/\/kitz\.onrender\.com\//)
    assert.doesNotMatch(xml, /matrixx\.co\.ke|\/account\/|\/api\/|\/admin\//)
    assert.equal((xml.match(/<loc>/g) ?? []).length, new Set([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1])).size)
  })
})

test('Kitz sitemap handles empty data and database failures without exposing errors', async () => {
  await withRouter(createKitzSeoRouter(async () => []), async (origin) => {
    const response = await fetch(`${origin}/sitemap.xml`)
    const xml = await response.text()
    assert.equal(response.status, 200)
    assert.match(xml, /<urlset/)
    assert.match(xml, /https:\/\/kitz\.onrender\.com\/shop/)
  })
  await withRouter(createKitzSeoRouter(async () => { throw new Error('private db password') }), async (origin) => {
    const response = await fetch(`${origin}/sitemap.xml`)
    const xml = await response.text()
    assert.equal(response.status, 200)
    assert.match(xml, /https:\/\/kitz\.onrender\.com\/shop/)
    assert.doesNotMatch(xml, /private db password/)
  })
})
