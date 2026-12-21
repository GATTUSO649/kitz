import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const workspace = new URL('../../../../', import.meta.url)

test('Matrix API rewrites target the Marketplace service', async () => {
  const vercel = JSON.parse(await readFile(new URL('vercel.json', workspace), 'utf8'))
  const rewrites = vercel.rewrites as Array<{ source: string; destination: { service?: string } }>
  assert.ok(rewrites.some((rewrite) => rewrite.source === '/api/v1/matrix/(.*)' && rewrite.destination.service === 'marketplace_api'))
})

test('Matrix registration UI has no business address field and no action arrows', async () => {
  const source = await readFile(new URL('platform/src/MatrixAuthPages.tsx', workspace), 'utf8')
  assert.doesNotMatch(source, /Business address|form\.address|Address/)
  assert.doesNotMatch(source, /ArrowRight/)
})

test('Matrix banner asset is served from the Vite public directory', async () => {
  const source = await readFile(new URL('platform/src/MatrixPlatformLanding.tsx', workspace), 'utf8')
  assert.match(source, /\/matrix-wifi-network\.png/)
  await assert.doesNotReject(() => readFile(new URL('platform/public/matrix-wifi-network.png', workspace)))
})

test('Matrix uses staff route and central assignment authorization', async () => {
  const app = await readFile(new URL('platform/src/App.tsx', workspace), 'utf8')
  const source = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  assert.match(app, /\/matrix-staff/)
  assert.doesNotMatch(source, /MATRIX_SUPER_ADMIN_EMAILS/)
  assert.match(source, /matrixPlatformAdminAssignments/)
})

test('Matrix migrations include connector worker and RLS tables', async () => {
  const foundation = await readFile(new URL('supabase/migrations/20261221000000_matrix_platform_foundation.sql', workspace), 'utf8')
  const connector = await readFile(new URL('supabase/migrations/20261221010000_matrix_platform_connector_worker.sql', workspace), 'utf8')
  assert.match(foundation, /matrix_platform_accounts/)
  assert.match(connector, /matrix_router_agents/)
  assert.match(connector, /matrix_router_commands/)
  assert.match(connector, /ENABLE ROW LEVEL SECURITY/)
})

test('Matrix billing exposes only successful payments and stores verified amount', async () => {
  const platform = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const payments = await readFile(new URL('platform/server/src/modules/payments/routes.ts', workspace), 'utf8')
  assert.match(platform, /matrixPlatformPayments\.status, 'succeeded'/)
  assert.match(payments, /status: 'succeeded', amountKes: amount/)
})

test('Matrix owner flow links router pairing and captive portal setup', async () => {
  const source = await readFile(new URL('platform/src/MatrixPortals.tsx', workspace), 'utf8')
  assert.match(source, /\['portal', 'Captive Portal'/)
  assert.match(source, /\/api\/v1\/matrix\/routers\/pair/)
  assert.match(source, /portal\/\$\{encodeURIComponent\(businessSlug\)\}\/config/)
})

test('Matrix router onboarding is discovery-first and has no manual router form', async () => {
  const source = await readFile(new URL('platform/src/MatrixPortals.tsx', workspace), 'utf8')
  const platform = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  assert.match(source, /Discover Local Routers/)
  assert.match(source, /Connect Remote Router/)
  assert.match(source, /Register Selected Router/)
  assert.doesNotMatch(source, /active === 'routers' && <><input value=\{form\.name/)
  assert.match(platform, /\/routers\/pair/)
  assert.match(platform, /\/routers\/discovered/)
  assert.match(platform, /\/routers\/\:id\/confirm-discovery/)
})

test('Matrix discovery modules navigate back to the owning portal route', async () => {
  const source = await readFile(new URL('platform/src/MatrixPortals.tsx', workspace), 'utf8')
  assert.match(source, /navigate\(`\$\{admin \? '\/matrix-admin' : staff \? '\/matrix-staff' : '\/matrix-portal'\}\?section=/)
})
