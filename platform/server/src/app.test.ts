import assert from 'node:assert/strict'
import { X509Certificate } from 'node:crypto'
import express from 'express'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { rootCertificates } from 'node:tls'
import { after, before, test } from 'node:test'

delete process.env.MARKETPLACE_DATABASE_URL
process.env.KITCULTURE_MARKETPLACE_AUTH_URL = 'https://kitz.example.test/api/v1/admin/marketplace/authenticate'
const { app, checkControlPlaneReadiness, marketplaceApplicationReadinessStatus } = await import('./app.js')
await import('./modules/public-seo.test.js')
const { createMarketplaceAdminLoginHandler } = await import('./modules/admin/marketplace-auth.js')
const { database } = await import('./database/connection.js')
const { marketplaceAdminDataRouter } = await import('./modules/admin/marketplace-routes.js')
const { rentalAdminRouter } = await import('./modules/marketplace/rental-applications.js')
const { getMarketplaceDatabaseConfig, marketplaceDatabaseStartupDiagnostic, marketplacePostgresSslOptions } = await import('./database/connection.js')
const server = app.listen(0, '127.0.0.1')
let origin = ''

before(async () => {
  await new Promise<void>((resolve) => server.once('listening', resolve))
  const address = server.address()
  if (address && typeof address !== 'string') origin = `http://127.0.0.1:${address.port}`
})

after(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
})

async function requestWithMarketplaceRole(router: express.Router, role: 'rental_admin' | 'second_hand_admin', paths: string[]) {
  const isolatedApp = express()
  isolatedApp.use((_request, response, next) => {
    response.locals.marketplaceAdmin = {
      id: '00000000-0000-4000-8000-000000000001',
      kitzAdminId: 1,
      email: 'admin@example.test',
      role,
      permissions: ['dashboard:read', 'listings:read', 'support:manage', 'settings:manage'],
    }
    next()
  })
  isolatedApp.use('/api/v1/admin/marketplace', router)
  const isolatedServer = isolatedApp.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => isolatedServer.once('listening', resolve))
  const address = isolatedServer.address()
  if (!address || typeof address === 'string') throw new Error('Test server did not bind to a TCP port.')
  try {
    return await Promise.all(paths.map(async (path) => {
      const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/admin/marketplace${path}`)
      return { status: response.status, body: await response.json() as { error?: { code?: string } } }
    }))
  } finally {
    await new Promise<void>((resolve, reject) => isolatedServer.close((error) => error ? reject(error) : resolve()))
  }
}

test('rental and second-hand admin API routers reject cross-portal access', async () => {
  const secondHandData = await requestWithMarketplaceRole(marketplaceAdminDataRouter, 'rental_admin', ['/dashboard', '/listings', '/buyers'])
  for (const response of secondHandData) {
    assert.equal(response.status, 403)
    assert.equal(response.body.error?.code, 'ADMIN_FORBIDDEN')
  }

  const rentalData = await requestWithMarketplaceRole(rentalAdminRouter, 'second_hand_admin', ['/shop-rental/dashboard', '/shop-rental/shops'])
  for (const response of rentalData) {
    assert.equal(response.status, 403)
    assert.equal(response.body.error?.code, 'ADMIN_FORBIDDEN')
  }
})

test('security rejection logs are correlated and omit the requested API path', async () => {
  const messages: string[] = []
  const originalWarn = console.warn
  console.warn = (message?: unknown) => { messages.push(String(message)) }
  try {
    const response = await fetch(`${origin}/api/v1/private-probe-route`)
    const requestId = response.headers.get('x-request-id')
    assert.equal(response.status, 404)
    assert.match(requestId ?? '', /^[0-9a-f-]{36}$/)
    await response.arrayBuffer()
    await new Promise<void>((resolve) => setImmediate(resolve))
    const event = JSON.parse(messages[0] ?? '{}') as Record<string, unknown>
    assert.equal(event.category, 'api.route_not_found')
    assert.equal(event.requestId, requestId)
    assert.equal(event.outcome, 'rejected')
    assert.equal(event.severity, 'warning')
    assert.equal(Object.hasOwn(event, 'path'), false)
    assert.equal(messages.join(' ' ).includes('private-probe-route'), false)
  } finally {
    console.warn = originalWarn
  }
})

test('public catalogue fails closed when the marketplace database is not configured', async () => {
  const response = await fetch(`${origin}/api/v1/marketplace/products`)
  assert.equal(response.status, 503)
  assert.equal((await response.json()).error.code, 'MARKETPLACE_UNAVAILABLE')
})

test('serves MarketHub robots and sitemap and redirects WWW to the apex without a loop', async () => {
  const [robots, sitemap, www] = await Promise.all([
    fetch(`${origin}/robots.txt`, { headers: { Host: 'matrixx.co.ke' } }),
    fetch(`${origin}/sitemap.xml`, { headers: { Host: 'matrixx.co.ke' } }),
    fetch(`${origin}/marketplace?category=home-goods`, { headers: { 'X-Forwarded-Host': 'www.matrixx.co.ke' }, redirect: 'manual' }),
  ])
  const robotsBody = await robots.text()
  const sitemapBody = await sitemap.text()
  assert.equal(robots.status, 200)
  assert.match(robots.headers.get('content-type') ?? '', /^text\/plain/)
  assert.match(robotsBody, /Sitemap: https:\/\/matrixx\.co\.ke\/sitemap\.xml/)
  assert.equal(sitemap.status, 200)
  assert.match(sitemap.headers.get('content-type') ?? '', /^application\/xml/)
  assert.match(sitemapBody, /https:\/\/matrixx\.co\.ke\/marketplace/)
  assert.doesNotMatch(sitemapBody, /kitz\.onrender\.com|\/admin\/|\/api\//)
  assert.equal(www.status, 301)
  assert.equal(www.headers.get('location'), 'https://matrixx.co.ke/marketplace?category=home-goods')
})

test('server-renders route-specific canonical and robots metadata before SPA hydration', { skip: !existsSync(new URL('../../dist/index.html', import.meta.url)) }, async () => {
  const [landing, category, shop, directory, privateSeller] = await Promise.all([
    fetch(`${origin}/marketplace`, { headers: { accept: 'text/html' } }),
    fetch(`${origin}/marketplace?category=phones-and-accessories`, { headers: { accept: 'text/html' } }),
    fetch(`${origin}/marketplace/shops/genesis`, { headers: { accept: 'text/html' } }),
    fetch(`${origin}/marketplace/shops/directory`, { headers: { accept: 'text/html' } }),
    fetch(`${origin}/marketplace/seller/login`, { headers: { accept: 'text/html' } }),
  ])
  const [landingHtml, categoryHtml, shopHtml, directoryHtml, privateHtml] = await Promise.all([landing.text(), category.text(), shop.text(), directory.text(), privateSeller.text()])
  assert.equal(landing.status, 200)
  assert.match(landing.headers.get('content-type') ?? '', /text\/html/)
  assert.match(landingHtml, /<title>Second-Hand Marketplace in Kenya \| MATRIX Market Hub<\/title>/)
  assert.match(landingHtml, /name="description" content="Browse second-hand products across 16 categories/)
  assert.match(landingHtml, /name="robots" content="index,follow"/)
  assert.match(landingHtml, /rel="canonical" href="https:\/\/matrixx\.co\.ke\/marketplace"/)
  assert.match(landingHtml, /property="og:title" content="Second-Hand Marketplace in Kenya \| MATRIX Market Hub"/)
  assert.match(landingHtml, /property="og:description" content="Browse second-hand products across 16 categories/)
  assert.match(landingHtml, /property="og:url" content="https:\/\/matrixx\.co\.ke\/marketplace"/)
  assert.match(landingHtml, /name="twitter:card" content="summary_large_image"/)
  assert.match(landingHtml, /name="twitter:title" content="Second-Hand Marketplace in Kenya \| MATRIX Market Hub"/)
  assert.match(landingHtml, /name="twitter:description" content="Browse second-hand products across 16 categories/)
  assert.equal(category.status, 200)
  assert.match(category.headers.get('content-type') ?? '', /text\/html/)
  assert.match(categoryHtml, /<title>Phones and accessories \| MATRIX Marketplace<\/title>/)
  assert.match(categoryHtml, /rel="canonical" href="https:\/\/matrixx\.co\.ke\/marketplace\?category=phones-and-accessories"/)
  assert.match(categoryHtml, /name="robots" content="noindex,follow"/)
  assert.equal(shop.status, 200)
  assert.match(shopHtml, /rel="canonical" href="https:\/\/matrixx\.co\.ke\/marketplace\/shops\/genesis"/)
  assert.match(shopHtml, /name="robots" content="noindex,follow"/)
  assert.equal(directory.status, 200)
  assert.match(directoryHtml, /rel="canonical" href="https:\/\/matrixx\.co\.ke\/marketplace\/shops\/directory"/)
  assert.match(directoryHtml, /name="robots" content="index,follow"/)
  assert.match(privateHtml, /name="robots" content="noindex,nofollow"/)
  assert.doesNotMatch(categoryHtml, /kitz\.onrender\.com/)
})

test('dedicated Rental Seller login route is mounted separately from shared seller routes', async () => {
  const [dedicatedRoute, legacyRoute, incorrectRoute] = await Promise.all([
    fetch(`${origin}/api/v1/marketplace/rental-seller/login`, { method: 'POST', headers: { Origin: 'http://127.0.0.1:5174', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'seller@example.test', password: 'correct-password' }) }),
    fetch(`${origin}/api/v1/marketplace/shop-owner/login`, { method: 'POST', headers: { Origin: 'http://127.0.0.1:5174', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'seller@example.test', password: 'correct-password' }) }),
    fetch(`${origin}/api/v1/marketplace/seller/shop-owner/login`, { method: 'POST', headers: { Origin: 'http://127.0.0.1:5174', 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'seller@example.test', password: 'correct-password' }) }),
  ])
  assert.equal(dedicatedRoute.status, 503)
  assert.equal((await dedicatedRoute.json()).error.code, 'MARKETPLACE_UNAVAILABLE')
  assert.equal(legacyRoute.status, 503)
  assert.equal((await legacyRoute.json()).error.code, 'MARKETPLACE_UNAVAILABLE')
  assert.equal(incorrectRoute.status, 404)
})

test('rental seller and physical shop APIs fail closed when the marketplace database is unavailable', async () => {
  const paths = [
    '/api/v1/marketplace/rental-seller/dashboard',
    '/api/v1/marketplace/rental-seller/invoices',
    '/api/v1/marketplace/rental-seller/agreement',
    '/api/v1/marketplace/rental-seller/maintenance',
    '/api/v1/admin/marketplace/shop-rental/units',
  ]
  const responses = await Promise.all(paths.map((path) => fetch(`${origin}${path}`)))
  for (const response of responses) {
    assert.equal(response.status, 503)
    assert.equal((await response.json()).error.code, 'MARKETPLACE_UNAVAILABLE')
  }
})

test('content security policy allows seller previews and HTTPS product images', async () => {
  const response = await fetch(`${origin}/health/live`)
  const policy = response.headers.get('content-security-policy') ?? ''
  assert.match(policy, /img-src[^;]*'self'[^;]*data:[^;]*blob:/)
  assert.match(policy, /img-src[^;]*https:/)
  assert.doesNotMatch(policy, /img-src[^;]*https:\/\/;/)
  assert.match(policy, /connect-src[^;]*'self'[^;]*https:\/\/kitz\.example\.test/)
  assert.match(policy, /frame-ancestors[^;]*'self'[^;]*https:\/\/kitz\.example\.test/)
  assert.equal(response.headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=(self), usb=()')
})

test('marketplace public GET endpoints fail closed without a database', async () => {
  const paths = [
    '/api/v1/marketplace/settings/footer-social-links',
    '/api/v1/marketplace/categories',
    '/api/v1/marketplace/locations/counties',
    '/api/v1/marketplace/rental-shop/products',
    '/api/v1/marketplace/products/test-item/images/0/share',
  ]
  const responses = await Promise.all(paths.map((path) => fetch(`${origin}${path}`)))
  for (const response of responses) {
    assert.equal(response.status, 503)
    assert.equal((await response.json()).error.code, 'MARKETPLACE_UNAVAILABLE')
  }
})

test('public readiness reports failure without exposing database configuration', async () => {
  const [controlPlane, application] = await Promise.all([
    fetch(`${origin}/health/control-plane-ready`),
    fetch(`${origin}/health/ready`),
  ])
  assert.equal(controlPlane.status, 503)
  assert.deepEqual(await controlPlane.json(), { status: 'not_ready' })
  assert.equal(application.status, 503)
  assert.deepEqual(await application.json(), { status: 'not_ready' })
})

test('authenticated Super Admin login works while full application readiness is blocked by runtime grants', async () => {
  const fullReadiness = marketplaceApplicationReadinessStatus({
    schemaAccess: true,
    missingRelations: [],
    missingPrivileges: ['marketplace_payments:SELECT'],
    emailProviderConfigured: true,
    centralAdminAuthConfigured: true,
    workerFailure: false,
  })
  assert.equal(fullReadiness, 'not_ready')
  assert.equal(await checkControlPlaneReadiness({ query: async () => ({ rows: [{ '?column?': 1 }] }) } as never, true), true)

  let transactionCount = 0
  let insertCount = 0
  let updateCount = 0
  const fakeTransaction = {
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [{ id: 'marketplace-admin-id', kitzAdminId: 73 }] }) }) }),
    update: () => ({ set: () => ({ where: async () => { updateCount += 1 } }) }),
    insert: () => ({ values: async () => { insertCount += 1 } }),
  }
  const fakeDatabase = {
    transaction: async (callback: (transaction: never) => Promise<unknown>) => {
      transactionCount += 1
      return callback(fakeTransaction as never)
    },
  } as unknown as NonNullable<typeof database>
  const loginApp = express()
  loginApp.use(express.json())
  loginApp.post('/api/v1/admin/marketplace/login', createMarketplaceAdminLoginHandler(fakeDatabase, async (email, password) => {
    assert.equal(email, 'owner@example.test')
    assert.equal(password, 'correct-password')
    return {
      kind: 'authenticated',
      admin: {
        id: 73,
        email: 'owner@example.test',
        fullName: 'Marketplace Owner',
        role: 'super_admin',
        emailVerifiedAt: new Date().toISOString(),
        permissions: ['administrators.manage', 'marketplace.dashboard.read'],
      },
    }
  }))
  const loginServer = loginApp.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => loginServer.once('listening', resolve))
  const address = loginServer.address()
  assert.ok(address && typeof address !== 'string')
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/admin/marketplace/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@example.test', password: 'correct-password' }),
    })
    const result = await response.json() as { data?: { role: string; permissions: string[] }; error?: unknown }
    assert.equal(response.status, 200)
    assert.equal(result.data?.role, 'super_admin')
    assert.ok(result.data?.permissions.includes('admins:manage'))
    assert.match(response.headers.get('set-cookie') ?? '', /HttpOnly; SameSite=Strict/)
    assert.equal(transactionCount, 2)
    assert.equal(updateCount, 1)
    assert.equal(insertCount, 2)
  } finally {
    await new Promise<void>((resolve, reject) => loginServer.close((error) => error ? reject(error) : resolve()))
  }
})

test('public worker health endpoint does not expose operational diagnostics', async () => {
  const response = await fetch(`${origin}/health/workers`)
  const result = await response.json()
  assert.equal(response.status, 200)
  assert.deepEqual(result, { status: 'ok' })
})

test('worker diagnostics are not exposed through the public health endpoint', async () => {
  const response = await fetch(`${origin}/api/v1/admin/marketplace/diagnostics/workers`)
  const result = await response.json()
  assert.notEqual(response.status, 200)
  assert.equal('workers' in result, false)
  assert.equal('marketplacePayments' in result, false)
})

test('catalogue rejects invalid pagination before accessing the database', async () => {
  const response = await fetch(`${origin}/api/v1/marketplace/products?limit=999`)
  assert.equal(response.status, 400)
  assert.equal((await response.json()).error.code, 'INVALID_QUERY')
})

test('rental shop catalogue rejects invalid pagination before accessing the database', async () => {
  const response = await fetch(`${origin}/api/v1/marketplace/rental-shop/products?limit=999`)
  assert.equal(response.status, 400)
  assert.equal((await response.json()).error.code, 'INVALID_QUERY')
})

test('catalogue accepts the all-listings collection without applying a featured filter', async () => {
  const response = await fetch(`${origin}/api/v1/marketplace/products?featured=all`)
  assert.equal(response.status, 503)
  assert.equal((await response.json()).error.code, 'MARKETPLACE_UNAVAILABLE')
})

test('catalogue rejects an inverted price range before accessing the database', async () => {
  const response = await fetch(`${origin}/api/v1/marketplace/products?minPrice=20000&maxPrice=10000`)
  assert.equal(response.status, 400)
  assert.equal((await response.json()).error.code, 'INVALID_QUERY')
})

test('catalogue rejects malformed publication-date filters', async () => {
  const response = await fetch(`${origin}/api/v1/marketplace/products?publishedAfter=not-a-date`)
  assert.equal(response.status, 400)
  assert.equal((await response.json()).error.code, 'INVALID_QUERY')
})

test('unknown platform routes return a safe not-found response', async () => {
  const response = await fetch(`${origin}/not-a-route`)
  if (response.headers.get('content-type')?.includes('text/html')) {
    assert.equal(response.status, 200)
    assert.match(await response.text(), /<div id="root"><\/div>/)
  } else {
    assert.equal(response.status, 404)
    assert.equal((await response.json()).error.code, 'NOT_FOUND')
  }
})

test('browser mutations reject cross-origin requests', async () => {
  const response = await fetch(`${origin}/api/v1/marketplace/submissions`, {
    method: 'POST',
    headers: { Origin: 'https://attacker.invalid', 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  assert.equal(response.status, 403)
  assert.equal((await response.json()).error.code, 'ORIGIN_REJECTED')
})

test('public MATRIX X origin is allowed for seller login mutations', async () => {
  const response = await fetch(`${origin}/api/v1/marketplace/seller/login`, {
    method: 'POST',
    headers: { Origin: 'https://matrixx.co.ke', 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'invalid@example.test', password: 'test-password' }),
  })
  assert.ok([401, 503].includes(response.status))
  const body = await response.json()
  assert.ok(['SELLER_INVALID_LOGIN', 'MARKETPLACE_UNAVAILABLE'].includes(body.error.code))
})

test('development Vite fallback origin is allowed for mutations', async () => {
  for (const port of [5174, 5180]) {
    const response = await fetch(`${origin}/api/v1/marketplace/submissions`, {
      method: 'POST',
      headers: { Origin: `http://127.0.0.1:${port}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    assert.equal(response.status, 400)
    assert.equal((await response.json()).error.code, 'INVALID_SUBMISSION')
  }
})

test('server-to-router provisioning requests reach bearer authentication without an Origin header', async () => {
  for (const path of ['/api/router/heartbeat', '/api/router/provision/test-token/complete']) {
    const response = await fetch(`${origin}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    assert.ok([401, 410].includes(response.status))
  }
})

test('server-side MATRIX connector requests reach connector authentication without an Origin header', async () => {
  const response = await fetch(`${origin}/api/v1/matrix/connector/heartbeat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-matrix-agent-id': 'MXA-TEST',
      'x-matrix-agent-token': 'invalid-token',
    },
    body: JSON.stringify({}),
  })
  assert.equal(response.status, 401)
  assert.equal((await response.json()).error.code, 'MATRIX_CONNECTOR_UNAUTHENTICATED')
})

test('short-code MATRIX bootstrap reaches authentication without an Origin header', async () => {
  const response = await fetch(`${origin}/api/v1/matrix/connector/bootstrap`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-matrix-pairing-code': 'BAD' },
    body: JSON.stringify({}),
  })
  assert.equal(response.status, 401)
  assert.equal((await response.json()).error.code, 'MATRIX_PAIRING_INVALID')
})

test('MATRIX desktop owner login reaches authentication without a browser Origin header', async () => {
  const response = await fetch(`${origin}/api/v1/matrix/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-matrix-client': 'matrix-network-connector' },
    body: JSON.stringify({ email: 'desktop-origin-probe@example.test', password: 'invalid-password' }),
  })
  assert.ok([401, 503].includes(response.status))
  const body = await response.json()
  assert.ok(['MATRIX_INVALID_CREDENTIALS', 'MATRIX_DATABASE_UNAVAILABLE'].includes(body.error.code))
})

test('Daraja callbacks reject requests without the configured secret path', async () => {
  const response = await fetch(`${origin}/api/v1/marketplace/payments/callback/not-a-secret`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  assert.equal(response.status, 404)
})

test('payment initiation endpoints apply a stricter abuse limit than the general API limit', async () => {
  const headers = { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json' }
  const body = JSON.stringify({ slug: 'rate-limit-test', name: 'Test User', phone: '0712345678', email: 'test@example.test' })
  const responses = []
  for (let attempt = 0; attempt < 9; attempt += 1) {
    responses.push(await fetch(`${origin}/api/v1/marketplace/payments/contact-unlock`, { method: 'POST', headers, body }))
  }
  const limitedResponse = responses.at(-1)
  assert.ok(limitedResponse)
  assert.ok(responses.slice(0, 8).every((response) => response.status === 503))
  assert.equal(limitedResponse.status, 429)
  assert.equal((await limitedResponse.json()).error.code, 'PAYMENT_RATE_LIMITED')
})

test('marketplace administration never serves dashboard data without its isolated database', async () => {
  const response = await fetch(`${origin}/api/v1/admin/marketplace/dashboard`)
  assert.equal(response.status, 503)
  assert.equal((await response.json()).error.code, 'MARKETPLACE_UNAVAILABLE')
})

test('MarketHub security payment feed rejects requests without the Kitz service token', async () => {
  const response = await fetch(`${origin}/api/v1/admin/marketplace/security-payments`)
  assert.equal(response.status, 401)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.equal((await response.json()).error.code, 'MARKETHUB_SERVICE_UNAUTHORIZED')
})

test('MarketHub security payment feed validates the service token before checking its database', async () => {
  const previous = process.env.KITCULTURE_MARKETPLACE_SERVICE_TOKEN
  process.env.KITCULTURE_MARKETPLACE_SERVICE_TOKEN = 'a'.repeat(48)
  try {
    const response = await fetch(`${origin}/api/v1/admin/marketplace/security-payments`, {
      headers: { 'x-markethub-service-token': 'a'.repeat(48), 'x-operations-actor-id': '12', 'x-operations-actor-type': 'central_admin' },
    })
    assert.equal(response.status, 503)
    assert.equal((await response.json()).error.code, 'MARKETHUB_DATABASE_UNAVAILABLE')
  } finally {
    if (previous === undefined) delete process.env.KITCULTURE_MARKETPLACE_SERVICE_TOKEN
    else process.env.KITCULTURE_MARKETPLACE_SERVICE_TOKEN = previous
  }
})

test('seller account management fails closed when the marketplace database is unavailable', async () => {
  const response = await fetch(`${origin}/api/v1/marketplace/seller/products`)
  assert.equal(response.status, 503)
  assert.equal((await response.json()).error.code, 'MARKETPLACE_UNAVAILABLE')
})

test('seller signup accepts county-only location details', async () => {
  const response = await fetch(`${origin}/api/v1/marketplace/seller/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:5173' },
    body: JSON.stringify({ name: 'Test Seller', email: 'seller@example.test', phone: '0712345678', countyCode: '001', password: 'secure-password-123', confirmPassword: 'secure-password-123', acceptedTerms: true }),
  })
  assert.equal(response.status, 503)
  assert.equal((await response.json()).error.code, 'MARKETPLACE_UNAVAILABLE')
})

test('seller signup requires explicit terms acceptance', async () => {
  const response = await fetch(`${origin}/api/v1/marketplace/seller/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:5173' },
    body: JSON.stringify({ name: 'Test Seller', email: 'seller@example.test', phone: '0712345678', countyCode: '001', password: 'secure-password-123', confirmPassword: 'secure-password-123' }),
  })
  assert.equal(response.status, 400)
  assert.equal((await response.json()).error.code, 'INVALID_SELLER_SIGNUP')
})

test('guest listing submission accepts county-only location details', async () => {
  const response = await fetch(`${origin}/api/v1/marketplace/submissions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:5173' },
    body: JSON.stringify({
      title: 'A valid marketplace item',
      description: 'This is a sufficiently detailed description for the seller listing.',
      categoryId: '00000000-0000-4000-8000-000000000001',
      condition: 'good',
      priceKes: 1000,
      negotiable: false,
      seller: { name: 'Test Seller', phone: '0712345678', countyCode: '001' },
    }),
  })
  assert.equal(response.status, 503)
  assert.equal((await response.json()).error.code, 'MARKETPLACE_UNAVAILABLE')
})

test('second-hand admin assignment is managed by KitCulture Super Admin', async () => {
  const response = await fetch(`${origin}/api/v1/admin/marketplace/admins/invitations`, {
    method: 'POST',
    headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fullName: 'Marketplace Admin', email: 'admin@example.test' }),
  })
  assert.equal(response.status, 410)
  assert.equal((await response.json()).error.code, 'CENTRAL_ADMIN_MANAGEMENT_REQUIRED')
})

test('email event recovery fails closed when the marketplace database is unavailable', async () => {
  const response = await fetch(`${origin}/api/v1/admin/marketplace/email-events/00000000-0000-4000-8000-000000000001/retry`, {
    method: 'POST',
    headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json' },
    body: '{}',
  })
  assert.equal(response.status, 503)
  assert.equal((await response.json()).error.code, 'MARKETPLACE_UNAVAILABLE')
})

test('MarketHub-local administrator provisioning and management are disabled', async () => {
  const responses = await Promise.all([
    fetch(`${origin}/api/v1/admin/marketplace/admins/invitations`, {
      method: 'POST',
      headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName: 'Local Admin', email: 'local-admin@example.com' }),
    }),
    fetch(`${origin}/api/v1/admin/marketplace/invitations/activate`, {
      method: 'POST',
      headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'x'.repeat(32), password: 'a-secure-passphrase-2026', confirmPassword: 'a-secure-passphrase-2026' }),
    }),
    fetch(`${origin}/api/v1/admin/marketplace/admins`),
  ])

  for (const response of responses) {
    assert.equal(response.status, 410)
    assert.equal((await response.json()).error.code, 'CENTRAL_ADMIN_MANAGEMENT_REQUIRED')
  }
})

test('seller password recovery validates requests and fails closed without the marketplace database', async () => {
  const invalidRequest = await fetch(`${origin}/api/v1/marketplace/seller/password/forgot`, {
    method: 'POST',
    headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'not-an-email' }),
  })
  assert.equal(invalidRequest.status, 400)

  const forgot = await fetch(`${origin}/api/v1/marketplace/seller/password/forgot`, {
    method: 'POST',
    headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'seller@example.test' }),
  })
  assert.equal(forgot.status, 503)
  assert.equal((await forgot.json()).error.code, 'MARKETPLACE_UNAVAILABLE')

  const reset = await fetch(`${origin}/api/v1/marketplace/seller/password/reset`, {
    method: 'POST',
    headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: 'x'.repeat(32), password: 'a-secure-passphrase-2026', confirmPassword: 'a-secure-passphrase-2026' }),
  })
  assert.equal(reset.status, 503)
  assert.equal((await reset.json()).error.code, 'MARKETPLACE_UNAVAILABLE')
})

test('seller account support routes fail closed without the marketplace database', async () => {
  const list = await fetch(`${origin}/api/v1/admin/marketplace/seller-accounts`)
  assert.equal(list.status, 503)
  assert.equal((await list.json()).error.code, 'MARKETPLACE_UNAVAILABLE')

  const update = await fetch(`${origin}/api/v1/admin/marketplace/seller-accounts/00000000-0000-4000-8000-000000000001/status`, {
    method: 'PATCH',
    headers: { Origin: 'http://127.0.0.1:5173', 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'suspended' }),
  })
  assert.equal(update.status, 503)
  assert.equal((await update.json()).error.code, 'MARKETPLACE_UNAVAILABLE')
})

test('seller contact endpoint rejects requests without an unlock token', async () => {
  const response = await fetch(`${origin}/api/v1/marketplace/payments/products/private-listing/contact`, {
    method: 'POST',
    headers: { Origin: 'http://127.0.0.1:5173', 'X-Unlock-Token': 'not-valid', 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
  assert.equal(response.status, 404)
  assert.equal((await response.json()).error.code, 'CONTACT_NOT_AVAILABLE')
})

test('database configuration accepts the shared postgres database only with matching host and schema', () => {
  const config = getMarketplaceDatabaseConfig({
    MARKETPLACE_DATABASE_URL: 'postgresql://marketplace_app:secret@db.example.supabase.co:5432/postgres',
    MARKETPLACE_DATABASE_NAME: 'postgres',
    MARKETPLACE_DATABASE_HOST: 'db.example.supabase.co',
    MARKETPLACE_DATABASE_USER: 'marketplace_app',
    MARKETPLACE_DATABASE_SCHEMA: 'marketplace',
    NODE_ENV: 'development',
  })
  assert.equal(config?.connectionString.endsWith('/postgres'), true)
  assert.throws(() => getMarketplaceDatabaseConfig({
    MARKETPLACE_DATABASE_URL: 'postgresql://marketplace_app:secret@db.example.supabase.co:5432/postgres',
    MARKETPLACE_DATABASE_NAME: 'marketplace',
    MARKETPLACE_DATABASE_HOST: 'db.example.supabase.co',
    MARKETPLACE_DATABASE_USER: 'marketplace_app',
    MARKETPLACE_DATABASE_SCHEMA: 'marketplace',
  }), /MARKETPLACE_DATABASE_NAME/)
  assert.throws(() => getMarketplaceDatabaseConfig({
    MARKETPLACE_DATABASE_URL: 'not-a-url-with-secret',
    MARKETPLACE_DATABASE_NAME: 'postgres',
    MARKETPLACE_DATABASE_HOST: 'db.example.supabase.co',
    MARKETPLACE_DATABASE_USER: 'marketplace_app',
    MARKETPLACE_DATABASE_SCHEMA: 'marketplace',
  }), /valid PostgreSQL connection URL/)
  assert.throws(() => getMarketplaceDatabaseConfig({
    MARKETPLACE_DATABASE_URL: 'postgresql://marketplace_app:secret@db.example.supabase.co:5432/postgres',
    MARKETPLACE_DATABASE_NAME: 'postgres',
    MARKETPLACE_DATABASE_HOST: 'db.example.supabase.co',
    MARKETPLACE_DATABASE_USER: 'marketplace_app',
    MARKETPLACE_DATABASE_SCHEMA: 'public',
  }), /MARKETPLACE_DATABASE_SCHEMA/)
})

test('MarketHub prefers its dedicated runtime URL while requiring the same customer database', () => {
  const shared = getMarketplaceDatabaseConfig({
    DATABASE_URL: 'postgresql://kitz_runtime:approved-secret@db.example.supabase.co:5432/postgres',
    MARKETPLACE_DATABASE_URL: 'postgresql://markethub_runtime:marketplace-secret@db.example.supabase.co:5432/postgres',
    MARKETPLACE_DATABASE_NAME: 'postgres',
    MARKETPLACE_DATABASE_HOST: 'db.example.supabase.co',
    MARKETPLACE_DATABASE_SCHEMA: 'marketplace',
    NODE_ENV: 'development',
  })
  assert.equal(shared?.connectionString.startsWith('postgresql://markethub_runtime:marketplace-secret@'), true)
  const fallback = getMarketplaceDatabaseConfig({
    MARKETPLACE_DATABASE_URL: 'postgresql://marketplace_app:approved-secret@db.example.supabase.co:5432/postgres',
    MARKETPLACE_DATABASE_NAME: 'postgres',
    MARKETPLACE_DATABASE_HOST: 'db.example.supabase.co',
    MARKETPLACE_DATABASE_USER: 'marketplace_app',
    MARKETPLACE_DATABASE_SCHEMA: 'marketplace',
    NODE_ENV: 'development',
  })
  assert.equal(fallback?.connectionString.startsWith('postgresql://marketplace_app:approved-secret@'), true)
  assert.throws(() => getMarketplaceDatabaseConfig({
    DATABASE_URL: 'postgresql://marketplace_app:secret@db.other.supabase.co:5432/postgres',
    MARKETPLACE_DATABASE_URL: 'postgresql://marketplace_app:secret@db.example.supabase.co:5432/postgres',
    MARKETPLACE_DATABASE_SCHEMA: 'marketplace',
    NODE_ENV: 'development',
  }), /must target the same customer database/)
})

test('production database configuration requires verified TLS and its CA', () => {
  const certificate = rootCertificates.find((pem) => {
    const parsedCertificate = new X509Certificate(pem)
    return parsedCertificate.ca && Date.parse(parsedCertificate.validFrom) <= Date.now() && Date.parse(parsedCertificate.validTo) > Date.now()
  })
  assert.ok(certificate)
  const config = getMarketplaceDatabaseConfig({
    MARKETPLACE_DATABASE_URL: 'postgresql://marketplace_app:secret@db.example.supabase.co:5432/postgres',
    MARKETPLACE_DATABASE_NAME: 'postgres',
    MARKETPLACE_DATABASE_HOST: 'db.example.supabase.co',
    MARKETPLACE_DATABASE_USER: 'marketplace_app',
    MARKETPLACE_DATABASE_ROLE: 'marketplace_app',
    MARKETPLACE_DATABASE_SCHEMA: 'marketplace',
    MARKETPLACE_DATABASE_CA: certificate,
    NODE_ENV: 'production',
  })
  assert.deepEqual(config?.ssl, { ca: certificate, rejectUnauthorized: true })
  const poolerConfig = getMarketplaceDatabaseConfig({
    MARKETPLACE_DATABASE_URL: 'postgresql://markethub_runtime.project:secret@aws-0-eu-west-1.pooler.supabase.com:5432/postgres',
    MARKETPLACE_DATABASE_NAME: 'postgres',
    MARKETPLACE_DATABASE_HOST: 'aws-0-eu-west-1.pooler.supabase.com',
    MARKETPLACE_DATABASE_USER: 'markethub_runtime.project',
    MARKETPLACE_DATABASE_ROLE: 'markethub_runtime',
    MARKETPLACE_DATABASE_SCHEMA: 'marketplace',
    MARKETPLACE_DATABASE_CA: certificate,
    NODE_ENV: 'production',
  })
  assert.equal(new URL(poolerConfig?.connectionString ?? '').port, '6543')
  assert.throws(() => getMarketplaceDatabaseConfig({ NODE_ENV: 'production' }), /DATABASE_URL/)
  assert.throws(() => getMarketplaceDatabaseConfig({
    DATABASE_URL: 'postgresql://postgres:secret@db.example.supabase.co:5432/postgres',
    MARKETPLACE_DATABASE_NAME: 'postgres',
    MARKETPLACE_DATABASE_HOST: 'db.example.supabase.co',
    MARKETPLACE_DATABASE_SCHEMA: 'marketplace',
    MARKETPLACE_DATABASE_ROLE: 'postgres',
    MARKETPLACE_DATABASE_CA: certificate,
    NODE_ENV: 'production',
  }), /elevated postgres role/)
  assert.throws(() => getMarketplaceDatabaseConfig({
    MARKETPLACE_DATABASE_URL: 'postgresql://marketplace_app:secret@db.example.supabase.co:5432/postgres',
    MARKETPLACE_DATABASE_NAME: 'postgres',
    MARKETPLACE_DATABASE_HOST: 'db.example.supabase.co',
    MARKETPLACE_DATABASE_USER: 'marketplace_app',
    MARKETPLACE_DATABASE_ROLE: 'marketplace_app',
    MARKETPLACE_DATABASE_SCHEMA: 'marketplace',
    NODE_ENV: 'production',
  }), /MarketHub MARKETPLACE_DATABASE_URL.*MARKETPLACE_DATABASE_CA/)
  assert.throws(() => marketplacePostgresSslOptions({
    NODE_ENV: 'production',
    MARKETPLACE_DATABASE_CA: 'invalid-certificate',
  }), /MarketHub MARKETPLACE_DATABASE_URL.*not a valid X.509 certificate/)

  const directory = mkdtempSync(join(tmpdir(), 'markethub-postgres-ca-'))
  const certificatePath = join(directory, 'ca.pem')
  try {
    writeFileSync(certificatePath, certificate, { mode: 0o600 })
    assert.deepEqual(marketplacePostgresSslOptions({ NODE_ENV: 'production', MARKETPLACE_DATABASE_CA_FILE: certificatePath }), {
      ca: certificate,
      rejectUnauthorized: true,
    })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('startup database diagnostic reports safe configuration and connection results', async () => {
  const configuration = {
    MARKETPLACE_DATABASE_URL: 'postgresql://private-user:private-password@db.example.supabase.co/postgres',
    MARKETPLACE_DATABASE_NAME: 'postgres',
    MARKETPLACE_DATABASE_SCHEMA: 'marketplace',
    MARKETPLACE_DATABASE_CA: 'private-certificate',
  }
  const connected = await marketplaceDatabaseStartupDiagnostic({
    query: async () => ({ rows: [{ database_name: 'postgres' }] }),
  } as never, configuration)
  assert.equal(connected.databaseUrlConfigured, true)
  assert.equal(connected.configuredDatabaseName, 'postgres')
  assert.equal(connected.configuredSchema, 'marketplace')
  assert.equal(connected.databaseConnected, true)
  assert.equal(connected.actualDatabaseName, 'postgres')
  assert.doesNotMatch(JSON.stringify(connected), /private-user|private-password|private-certificate|postgresql:\/\//)

  const failed = await marketplaceDatabaseStartupDiagnostic({
    query: async () => { throw Object.assign(new Error('password authentication failed'), { code: '28P01' }) },
  } as never, configuration)
  assert.equal(failed.databaseConnected, false)
  assert.equal(failed.databaseError?.code, '28P01')
  assert.doesNotMatch(JSON.stringify(failed), /private-user|private-password|private-certificate|postgresql:\/\//)
})
