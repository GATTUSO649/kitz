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

test('MATRIX app login authenticates credentials separately from business authorization', async () => {
  const source = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const loginStart = source.indexOf("matrixPlatformAuthRouter.post('/login'")
  const loginEnd = source.indexOf("matrixPlatformAuthRouter.get('/me'")
  const sessionStart = source.indexOf('async function loadMatrixSession')
  const sessionEnd = source.indexOf('export async function requireMatrixSession')
  const loginRoute = source.slice(loginStart, loginEnd)
  const sessionLoader = source.slice(sessionStart, sessionEnd)

  assert.ok(loginStart >= 0 && loginEnd > loginStart)
  assert.ok(sessionStart >= 0 && sessionEnd > sessionStart)
  assert.match(loginRoute, /bcrypt\.compare\(parsed\.data\.password, account\.passwordHash\)/)
  assert.doesNotMatch(loginRoute, /account\.status|MATRIX_ACCOUNT_NOT_ACTIVE/)
  assert.match(sessionLoader, /eq\(matrixPlatformAccounts\.status, 'active'\)/)
  assert.match(sessionLoader, /matrixPlatformMemberships\.status, 'active'/)
  assert.match(sessionLoader, /eq\(matrixPlatformBusinesses\.ownerAccountId, matrixPlatformAccounts\.id\)/)
  assert.match(sessionLoader, /businessId: ''/)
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
  const gateway = await readFile(new URL('supabase/migrations/20261222000000_matrix_router_gateway.sql', workspace), 'utf8')
  assert.match(foundation, /matrix_platform_accounts/)
  assert.match(connector, /matrix_router_agents/)
  assert.match(connector, /matrix_router_commands/)
  assert.match(connector, /ENABLE ROW LEVEL SECURITY/)
  assert.match(gateway, /gateway_ip/)
})

test('Matrix billing exposes paying-customer states and stores the verified amount', async () => {
  const platform = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const payments = await readFile(new URL('platform/server/src/modules/payments/routes.ts', workspace), 'utf8')
  assert.match(platform, /deviceMacAddress: matrixCustomerDevices\.macAddress/)
  assert.match(platform, /where\(eq\(matrixPlatformPayments\.businessId, session\.businessId\)\)/)
  assert.match(payments, /status: 'succeeded', amountKes: amount/)
  assert.match(payments, /duplicate_receipt|callback_verification_failed/)
})

test('Matrix router overview uses real tenant scoped router and session records', async () => {
  const platform = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  assert.match(platform, /\/router-overview/)
  assert.match(platform, /latestSnapshots/)
  assert.match(platform, /connectorAvailable/)
  assert.match(platform, /latestSnapshots/)
})

test('Matrix owner flow keeps captive portal setup and router management', async () => {
  const source = await readFile(new URL('platform/src/MatrixPortals.tsx', workspace), 'utf8')
  assert.match(source, /\['portal', 'Captive Portal'/)
  assert.match(source, /\/api\/v1\/matrix\/routers\/pair/)
  assert.match(source, /portal\/\$\{encodeURIComponent\(businessSlug\)\}\/config/)
})

test('Matrix package synchronization and captive portal wiring are implemented', async () => {
  const platform = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const payments = await readFile(new URL('platform/server/src/modules/payments/routes.ts', workspace), 'utf8')
  assert.match(platform, /hotspot\.sync\.package/)
  assert.match(platform, /hotspot\.delete\.package/)
  assert.match(payments, /packageRow\.routerId/)
  assert.match(platform, /https:\/\/matrixx\.co\.ke\/wifi-portal/)
})

test('Matrix network topology uses real discovery evidence', async () => {
  const source = await readFile(new URL('platform/src/MatrixPortals.tsx', workspace), 'utf8')
  assert.match(source, /function TopologyView/)
  assert.match(source, /evidenceRecords\(evidence, \['gateways'/)
  assert.match(source, /Verified lines come from direct RouterOS evidence/)
})

test('Matrix router management uses gateway discovery and selected registration', async () => {
  const source = await readFile(new URL('platform/src/MatrixPortals.tsx', workspace), 'utf8')
  const platform = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  assert.match(source, /\['routers', 'Router Management'/)
  assert.match(source, /Network gateway IP/)
  assert.match(source, /Register Selected Routers/)
  assert.match(source, /Assign packages to routers/)
  assert.match(platform, /gatewayIp: z\.string/)
  assert.match(platform, /\/routers\/pair/)
  assert.match(platform, /\/routers\/discovered/)
  assert.match(platform, /\/routers\/\:id\/confirm-discovery/)
})

test('Matrix remote management queues confirmed commands and executes RouterOS actions', async () => {
  const platform = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const source = await readFile(new URL('platform/src/MatrixPortals.tsx', workspace), 'utf8')
  assert.match(platform, /\/routers\/\:id\/commands/)
  assert.match(platform, /\/routers\/\:id\/snapshot/)
  assert.match(platform, /\/connector\/bootstrap/)
  assert.match(platform, /x-matrix-pairing-code/)
  assert.match(platform, /MATRIX_COMMAND_CONFIRMATION_REQUIRED/)
  assert.match(platform, /status: 'running'/)
  assert.match(platform, /commands\/\:commandId\/retry/)
  assert.match(platform, /Connector stopped before the command acknowledgment was received/)
  assert.match(source, /Remote management and live health/)
  assert.match(source, /Remote command audit trail/)
  assert.match(source, /Restart router/)
})

test('M-PESA payment provisioning is verified, retryable and reconciled', async () => {
  const platform = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const source = await readFile(new URL('platform/src/MatrixPortals.tsx', workspace), 'utf8')
  assert.match(platform, /\/payments\/\:id\/retry-provisioning/)
  assert.match(platform, /\/payments\/\:id\/check-router/)
  assert.match(platform, /\/payments\/\:id\/reconcile/)
  assert.match(platform, /status: parsed\.data\.status === 'succeeded' \? 'provisioning' : 'failed'/)
  assert.match(platform, /provisioningStatus: 'succeeded'/)
  assert.match(source, /Paying Customers & Internet Activation/)
  assert.match(source, /Retry/)
})

test('MikroTik profiles are discovered without overwriting RouterOS settings', async () => {
  const platform = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const source = await readFile(new URL('platform/src/MatrixPortals.tsx', workspace), 'utf8')
  assert.match(platform, /hotspot\.list\.profiles/)
  assert.match(platform, /routerProfileName: profileName/)
  assert.match(platform, /status: 'inactive'/)
  assert.match(source, /Discover RouterOS profiles/)
  assert.match(source, /existing MikroTik profile was not changed/)
})

test('Matrix discovery modules navigate back to the owning portal route', async () => {
  const source = await readFile(new URL('platform/src/MatrixPortals.tsx', workspace), 'utf8')
  assert.match(source, /const base = admin \? '\/matrix-admin' : staff \? '\/matrix-staff' : '\/matrix-portal'/)
  assert.match(source, /navigate\(`\$\{base\}\/router\/\$\{subId\}`\)/)
  assert.match(source, /export function MatrixNetworkDiscoveryPage/)
})

test('Fresh connector pairing codes are refreshed for reused pending agents', async () => {
  const platform = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  assert.match(platform, /createdAt: now, updatedAt: now/)
  assert.match(platform, /24 \* 60 \* 60_000/)
})

test('Connector provisioning acknowledgements never return generated hotspot passwords', async () => {
  const desktopSource = await readFile(new URL('platform/Matrix.NetworkConnector/src/MATRIX.Desktop/Services/MatrixConnectorWorker.cs', workspace), 'utf8')
  assert.doesNotMatch(desktopSource, /\["password"\]\s*=\s*password/)
  assert.match(desktopSource, /hotspot\.provision\.user/)
  assert.match(desktopSource, /\["verified"\]\s*=\s*true/)
})

test('Connector acknowledgements reject mismatched replay and do not reprocess terminal commands', async () => {
  const source = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  assert.match(source, /MATRIX_COMMAND_ACK_CONFLICT/)
  assert.match(source, /replay: true/)
  assert.match(source, /existing\.status === 'succeeded' \|\| existing\.status === 'failed'/)
  assert.match(source, /or\(eq\(matrixRouterCommands\.status, 'queued'\), eq\(matrixRouterCommands\.status, 'running'\)\)/)
})

test('Connector revocation is bound to the authenticated tenant agent', async () => {
  const source = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  assert.match(source, /post\('\/connector\/revoke'/)
  assert.match(source, /eq\(matrixRouterAgents\.agentId, agentId\), eq\(matrixRouterAgents\.tokenHash, tokenHash\(token\)\)/)
  assert.match(source, /status: 'revoked', tokenHash: null/)
})
