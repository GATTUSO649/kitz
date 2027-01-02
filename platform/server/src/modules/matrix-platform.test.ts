import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { isRouterSimulationEnabled, MatrixRouterSimulator } from './routers/simulator.js'

const workspace = new URL('../../../../', import.meta.url)

test('Matrix API rewrites target the Marketplace service', async () => {
  const vercel = JSON.parse(await readFile(new URL('vercel.json', workspace), 'utf8'))
  const rewrites = vercel.rewrites as Array<{ source: string; destination: { service?: string } }>
  assert.ok(rewrites.some((rewrite) => rewrite.source === '/api/v1/matrix/(.*)' && rewrite.destination.service === 'marketplace_api'))
  assert.ok(rewrites.some((rewrite) => rewrite.source === '/api/router/(.*)' && rewrite.destination.service === 'marketplace_api'))
})

test('MATRIX owner navigation groups existing pages and expands the active parent', async () => {
  const source = await readFile(new URL('platform/src/MatrixPortals.tsx', workspace), 'utf8')
  for (const id of ['nas', 'radius-sessions', 'devices', 'fiber', 'services', 'packages', 'hotspot-packages', 'pppoe-packages', 'subscribers', 'pppoe-users', 'sessions', 'vouchers', 'portal', 'payments', 'transactions', 'invoices', 'expenses', 'reports', 'staff', 'business', 'settings', 'profile', 'referrals', 'subscription', 'communications', 'notifications', 'support', 'audit', 'system-status']) {
    assert.match(source, new RegExp(`id: '${id}'`))
  }
  assert.match(source, /aria-expanded=\{expanded\}/)
  assert.match(source, /key=\{active\} active=\{active\}/)
  assert.match(source, /ownerNavigationGroups\.filter\(\(group\) => ownerNavigationGroupContainsActive\(group, active\)\)/)
  assert.match(source, /navigate\('\/network-map'\)/)
  assert.match(source, /if \(id === 'devices'\) return active === 'devices'/)
  assert.match(source, /active === 'packages'\) return <MatrixWifiPackages key=\{active\} initialType="all"/)
  assert.match(source, /active === 'hotspot-packages'\) return <MatrixWifiPackages key=\{active\} initialType="hotspot"/)
  assert.match(source, /active === 'pppoe-packages'\) return <MatrixWifiPackages key=\{active\} initialType="pppoe"/)
})

test('MATRIX hotspot session disconnect queues tenant-scoped RouterOS work and reconciles only verified acknowledgements', async () => {
  const source = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const disconnectStart = source.indexOf("matrixPlatformDataRouter.post('/sessions/:id/disconnect'")
  const vouchersStart = source.indexOf("matrixPlatformDataRouter.get('/vouchers'", disconnectStart)
  const disconnectRoute = source.slice(disconnectStart, vouchersStart)
  assert.match(disconnectRoute, /eq\(matrixPlatformHotspotSessions\.businessId, session\.businessId\)/)
  assert.match(disconnectRoute, /commandType: 'hotspot\.disconnect\.user'/)
  assert.match(disconnectRoute, /matrixPlatformAuditLogs/)
  const ackStart = source.indexOf("matrixPlatformDataRouter.post('/connector/commands/:id/ack'")
  const ackEnd = source.indexOf("matrixPlatformDataRouter.get('/captive/:businessSlug/status/", ackStart)
  const acknowledgement = source.slice(ackStart, ackEnd)
  assert.match(acknowledgement, /MATRIX_DISCONNECT_ACK_UNVERIFIED/)
  assert.match(acknowledgement, /parsed\.data\.result\?\.disconnected === true/)
  assert.match(acknowledgement, /eq\(matrixPlatformHotspotSessions\.businessId, agent\.businessId\)/)
})

test('MATRIX subscriber device directory is business-scoped, searchable and paginated', async () => {
  const source = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const routeStart = source.indexOf("matrixPlatformDataRouter.get('/devices'")
  const routeEnd = source.indexOf("matrixPlatformDataRouter.get('/sessions'", routeStart)
  const route = source.slice(routeStart, routeEnd)
  assert.match(route, /requireMatrixPermission\('view'\)/)
  assert.match(route, /eq\(matrixCustomerDevices\.businessId, session\.businessId\)/)
  assert.match(route, /eq\(matrixPlatformCustomers\.businessId, session\.businessId\)/)
  assert.match(route, /limit\(parsed\.data\.limit\)\.offset\(parsed\.data\.offset\)/)
  const uiSource = await readFile(new URL('platform/src/MatrixPortals.tsx', workspace), 'utf8')
  assert.match(uiSource, /if \(active === 'devices'\) return <MatrixCustomerDevicesModule \/>/)
  assert.match(uiSource, /\/api\/v1\/matrix\/devices\?/)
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

test('MATRIX profile and password changes persist safely and revoke other sessions', async () => {
  const source = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const profileStart = source.indexOf("matrixPlatformAuthRouter.get('/profile'")
  const logoutStart = source.indexOf("matrixPlatformAuthRouter.post('/logout'")
  const profileRoutes = source.slice(profileStart, logoutStart)

  assert.ok(profileStart >= 0 && logoutStart > profileStart)
  assert.match(profileRoutes, /where\(eq\(matrixPlatformAccounts\.id, session\.accountId\)\)/)
  assert.match(profileRoutes, /account\.profile_updated/)
  assert.match(profileRoutes, /account\.password_changed/)
  assert.match(profileRoutes, /bcrypt\.compare\(parsed\.data\.currentPassword, account\.passwordHash\)/)
  assert.match(profileRoutes, /transaction\.delete\(matrixPlatformSessions\)/)
  assert.match(profileRoutes, /response\.setHeader\('Set-Cookie', sessionCookie\(nextToken, expiresAt\)\)/)
  assert.match(profileRoutes, /otherSessionsRevoked: true/)
  assert.doesNotMatch(profileRoutes, /response\.json\(\{ data: \{[^}]*passwordHash/)
})

test('MATRIX session management is account-scoped and never returns token hashes', async () => {
  const source = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const start = source.indexOf("matrixPlatformAuthRouter.get('/sessions'")
  const end = source.indexOf("matrixPlatformAuthRouter.post('/logout'", start)
  assert.ok(start >= 0 && end > start)
  const routes = source.slice(start, end)

  assert.match(routes, /eq\(matrixPlatformSessions\.accountId, session\.accountId\)/)
  assert.match(routes, /storedHash === tokenHash\(currentToken\)/)
  assert.match(routes, /matrixPlatformAuthRouter\.post\('\/sessions\/revoke-others'/)
  assert.match(routes, /matrixPlatformAuthRouter\.delete\('\/sessions\/:id'/)
  assert.match(routes, /account\.sessions_revoked/)
  assert.match(routes, /account\.session_revoked/)
  assert.doesNotMatch(routes, /response\.json\(\{ data: sessions \}\)/)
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
  assert.match(source, /MATRIX_STAFF_SELF_CHANGE_DENIED/)
  assert.match(source, /action: 'staff\.membership_updated'/)
})

test('MATRIX PPPoE and RADIUS records are tenant-scoped and secrets remain encrypted', async () => {
  const platform = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  assert.match(platform, /matrixPlatformPppoeAccounts/)
  assert.match(platform, /matrixRadiusSessions/)
  assert.match(platform, /passwordEncrypted/)
  assert.ok(platform.includes('where(eq(matrixPlatformPppoeAccounts.businessId, session.businessId))'))
  assert.ok(platform.includes('const { passwordEncrypted: _password, ...safeAccount } = account'))
  assert.ok(platform.includes('const { passwordEncrypted: _password, ...safeAccount } = updated'))
})

test('MATRIX referrals are tenant-scoped and reward payouts remain approval-based', async () => {
  const source = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  assert.match(source, /matrixPlatformReferralCodes/)
  assert.match(source, /MATRIX_REFERRAL_OWNER_REQUIRED/)
  assert.match(source, /status: 'pending'/)
})

test('Matrix migrations include connector worker and RLS tables', async () => {
  const foundation = await readFile(new URL('supabase/migrations/20261221000000_matrix_platform_foundation.sql', workspace), 'utf8')
  const connector = await readFile(new URL('supabase/migrations/20261221010000_matrix_platform_connector_worker.sql', workspace), 'utf8')
  const gateway = await readFile(new URL('supabase/migrations/20261222000000_matrix_router_gateway.sql', workspace), 'utf8')
  const payments = await readFile(new URL('supabase/migrations/20261225000000_matrix_business_payment_configs.sql', workspace), 'utf8')
  const support = await readFile(new URL('supabase/migrations/20261225010000_matrix_support_feedback.sql', workspace), 'utf8')
  const finance = await readFile(new URL('supabase/migrations/20261225020000_matrix_internet_invoices_ledger.sql', workspace), 'utf8')
  const vouchers = await readFile(new URL('supabase/migrations/20261225030000_matrix_voucher_batches.sql', workspace), 'utf8')
  const manifest = JSON.parse(await readFile(new URL('platform/migrations/marketplace-manifest.json', workspace), 'utf8')) as { migrations: Array<{ id: string; file: string; executionStatus: string; approvalStatus: string }> }
  assert.match(foundation, /matrix_platform_accounts/)
  assert.match(connector, /matrix_router_agents/)
  assert.match(connector, /matrix_router_commands/)
  assert.match(connector, /ENABLE ROW LEVEL SECURITY/)
  assert.match(gateway, /gateway_ip/)
  assert.match(payments, /credentials_ciphertext text NOT NULL/)
  assert.match(payments, /matrix_platform_payments_business_config_fk/)
  assert.match(payments, /ENABLE ROW LEVEL SECURITY/)
  assert.ok(manifest.migrations.some((entry) => entry.id === '20261221030000' && entry.executionStatus === 'applied'))
  assert.ok(manifest.migrations.some((entry) => entry.id === '20261225000000' && entry.file.endsWith('20261225000000_matrix_business_payment_configs.sql') && entry.executionStatus === 'applied' && entry.approvalStatus === 'pending'))
  assert.match(support, /matrix_platform_support_tickets/)
  assert.match(finance, /matrix_platform_invoices/)
  assert.match(finance, /matrix_platform_ledger_entries/)
  assert.match(vouchers, /matrix_platform_voucher_batches/)
  assert.match(vouchers, /matrix_platform_vouchers_business_batch_fk/)
  assert.ok(manifest.migrations.some((entry) => entry.id === '20261225010000' && entry.executionStatus === 'applied'))
  assert.ok(manifest.migrations.some((entry) => entry.id === '20261225020000' && entry.executionStatus === 'applied'))
  assert.ok(manifest.migrations.some((entry) => entry.id === '20261225030000' && entry.executionStatus === 'applied'))
})

test('Matrix router and package writes validate related records within the active business', async () => {
  const source = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const routeCases = [
    ["matrixPlatformDataRouter.post('/routers',", 'const routerPairSchema', ['matrixPlatformLocations.businessId']],
    ["matrixPlatformDataRouter.patch('/routers/:id',", "matrixPlatformDataRouter.delete('/routers/:id',", ['matrixPlatformLocations.businessId']],
    ["matrixPlatformDataRouter.post('/packages',", "matrixPlatformDataRouter.post('/packages/:id/sync',", ['matrixPlatformLocations.businessId', 'matrixPlatformRouters.businessId']],
    ["matrixPlatformDataRouter.patch('/packages/:id',", "matrixPlatformDataRouter.delete('/packages/:id',", ['matrixPlatformLocations.businessId', 'matrixPlatformRouters.businessId']],
  ] as const

  for (const [startMarker, endMarker, ownershipChecks] of routeCases) {
    const start = source.indexOf(startMarker)
    const end = source.indexOf(endMarker, start + startMarker.length)
    assert.ok(start >= 0 && end > start, `Expected route block: ${startMarker}`)
    const route = source.slice(start, end)
    for (const ownershipCheck of ownershipChecks) {
      assert.match(route, new RegExp(`eq\\(${ownershipCheck}, session\\.businessId\\)`))
    }
  }
})

  test('MATRIX customer create, search, edit and deactivation are permissioned and audited', async () => {
    const source = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
    const start = source.indexOf("matrixPlatformDataRouter.get('/customers'")
    const end = source.indexOf("matrixPlatformDataRouter.get('/sessions'", start)
    assert.ok(start >= 0 && end > start)
    const routes = source.slice(start, end)

    assert.match(routes, /requireMatrixPermission\('view'\)/)
    assert.match(routes, /requireMatrixPermission\('create'\)/)
    assert.match(routes, /requireMatrixPermission\('edit'\)/)
    assert.match(routes, /requireMatrixPermission\('delete'\)/)
    assert.match(routes, /normalizeKenyanPhone\(parsed\.data\.phone\)/)
    assert.match(routes, /eq\(matrixPlatformCustomers\.businessId, session\.businessId\)/)
    assert.match(routes, /customer\.created/)
    assert.match(routes, /customer\.updated/)
    assert.match(routes, /customer\.deactivated/)
    assert.match(routes, /status: 'suspended'/)
  })

  test('MATRIX voucher creation records tenant-scoped batches and one-time codes', async () => {
    const source = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
    const start = source.indexOf("matrixPlatformDataRouter.get('/vouchers'")
    const end = source.indexOf("matrixPlatformDataRouter.get('/payments'", start)
    assert.ok(start >= 0 && end > start)
    const routes = source.slice(start, end)

    assert.match(routes, /matrixPlatformDataRouter\.get\('\/voucher-batches'/)
    assert.match(routes, /eq\(matrixPlatformVoucherBatches\.businessId, session\.businessId\)/)
    assert.match(routes, /eq\(matrixPlatformHotspotPackages\.businessId, session\.businessId\)/)
    assert.match(routes, /createdBy: session\.accountId/)
    assert.match(routes, /batchId: created\.id/)
    assert.match(routes, /voucher\.batch_created/)
    assert.match(routes, /expiresAt <= new Date\(\)/)
    assert.match(routes, /codes: plainCodes/)
  })

  test('MATRIX voucher page selects packages, sets expiry and displays batch history', async () => {
    const source = await readFile(new URL('platform/src/MatrixPortals.tsx', workspace), 'utf8')
    assert.match(source, /function MatrixVouchersModule\(\)/)
    assert.match(source, /\/api\/v1\/matrix\/voucher-batches/)
    assert.match(source, /type="datetime-local"/)
    assert.match(source, /result\.batchReference/)
    assert.match(source, /result\.codes/)
    assert.match(source, /This is the only time the full codes are shown/)
  })

test('MATRIX dashboard revenue uses verified tenant-scoped payments and Nairobi boundaries', async () => {
  const source = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const start = source.indexOf("matrixPlatformDataRouter.get('/dashboard'")
  const end = source.indexOf('const locationSchema', start)
  assert.ok(start >= 0 && end > start)
  const route = source.slice(start, end)

  assert.match(route, /sum\(matrixPlatformPayments\.amountKes\)/)
  assert.match(route, /eq\(matrixPlatformPayments\.businessId, session\.businessId\)/)
  assert.match(route, /eq\(matrixPlatformPayments\.purpose, 'hotspot'\)/)
  assert.match(route, /eq\(matrixPlatformPayments\.status, 'succeeded'\)/)
  assert.match(route, /startOfNairobiPeriod\(now, 'day'\)/)
  assert.match(route, /startOfNairobiPeriod\(now, 'month'\)/)
  assert.doesNotMatch(route, /todayRevenueKes: 0|monthlyRevenueKes: 0|pendingPayments: 0/)
})

test('MATRIX reports expose verified Internet revenue and scoped payment states', async () => {
  const source = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const start = source.indexOf("matrixPlatformDataRouter.get('/reports'")
  const end = source.indexOf("matrixPlatformDataRouter.post('/routers/:id/connector/enrol'", start)
  assert.ok(start >= 0 && end > start)
  const route = source.slice(start, end)

  assert.match(route, /eq\(matrixPlatformPayments\.businessId, session\.businessId\)/)
  assert.match(route, /eq\(matrixPlatformPayments\.purpose, 'hotspot'\)/)
  assert.match(route, /eq\(matrixPlatformPayments\.status, 'succeeded'\)/)
  assert.match(route, /verifiedRevenueKes: Number\(verifiedRevenue\[0\]\?\.value \?\? 0\)/)
  assert.match(route, /successfulPayments:/)
  assert.match(route, /pendingPayments:/)
  assert.match(route, /failedPayments:/)
})

test('MATRIX system status uses current router and worker evidence without secret details', async () => {
  const source = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const start = source.indexOf("matrixPlatformDataRouter.get('/system/status'")
  const end = source.indexOf("matrixPlatformDataRouter.post('/routers/:id/connector/enrol'", start)
  assert.ok(start >= 0 && end > start)
  const route = source.slice(start, end)

  assert.match(route, /requireMatrixPermission\('view'\)/)
  assert.match(route, /eq\(matrixPlatformRouters\.businessId, session\.businessId\)/)
  assert.match(route, /checkedAt\.getTime\(\) - 5 \* 60_000/)
  assert.match(route, /workerHealthSnapshot\(\)\.matrix_platform/)
  assert.match(route, /getDarajaReadiness\(\)\.status/)
  assert.doesNotMatch(route, /consumerSecret|passkey|access_token|98%|97%/)
})

test('MATRIX global search is bounded and business-scoped across operational records', async () => {
  const source = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const start = source.indexOf("matrixPlatformDataRouter.get('/search'")
  const end = source.indexOf("matrixPlatformDataRouter.get('/reports'", start)
  assert.ok(start >= 0 && end > start)
  const route = source.slice(start, end)

  assert.match(route, /requireMatrixPermission\('view'\)/)
  assert.match(source, /const matrixSearchSchema = z\.object\(\{ q: z\.string\(\)\.trim\(\)\.min\(2\)\.max\(100\)/)
  assert.match(route, /eq\(matrixPlatformCustomers\.businessId, session\.businessId\)/)
  assert.match(route, /eq\(matrixPlatformRouters\.businessId, session\.businessId\)/)
  assert.match(route, /eq\(matrixPlatformHotspotPackages\.businessId, session\.businessId\)/)
  assert.match(route, /eq\(matrixPlatformPayments\.businessId, session\.businessId\)/)
  assert.match(route, /eq\(matrixPlatformPayments\.purpose, 'hotspot'\)/)
  assert.match(route, /\.limit\(10\)/)
})

test('MATRIX audit history is permission-checked, business-scoped and bounded', async () => {
  const source = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const start = source.indexOf("matrixPlatformDataRouter.get('/audit-logs'")
  const end = source.indexOf("matrixPlatformDataRouter.get('/notifications'", start)
  assert.ok(start >= 0 && end > start)
  const route = source.slice(start, end)

  assert.match(route, /requireMatrixPermission\('view'\)/)
  assert.match(route, /eq\(matrixPlatformAuditLogs\.businessId, session\.businessId\)/)
  assert.match(route, /eq\(matrixPlatformAuditLogs\.actorAccountId, session\.accountId\)/)
  assert.match(route, /lt\(matrixPlatformAuditLogs\.createdAt, new Date\(cursor\.createdAt\)\)/)
  assert.match(route, /lt\(matrixPlatformAuditLogs\.id, cursor\.id\)/)
  assert.match(route, /orderBy\(desc\(matrixPlatformAuditLogs\.createdAt\), desc\(matrixPlatformAuditLogs\.id\)\)/)
  assert.match(route, /\.limit\(parsed\.data\.limit\)/)
  assert.match(source, /max\(100\)\.default\(50\)/)
})

test('MATRIX support tickets and comments enforce business ownership and audited management', async () => {
  const source = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const routesStart = source.indexOf("matrixPlatformDataRouter.get('/support/tickets'")
  const routesEnd = source.indexOf('const auditLogQuerySchema', routesStart)
  const schema = await readFile(new URL('platform/server/src/database/schema.ts', workspace), 'utf8')
  const migration = await readFile(new URL('supabase/migrations/20261225010000_matrix_support_feedback.sql', workspace), 'utf8')
  assert.ok(routesStart >= 0 && routesEnd > routesStart)
  const routes = source.slice(routesStart, routesEnd)

  assert.match(routes, /eq\(matrixPlatformSupportTickets\.businessId, session\.businessId\)/)
  assert.match(routes, /eq\(matrixPlatformSupportComments\.businessId, session\.businessId\)/)
  assert.match(routes, /support\.ticket_created/)
  assert.match(routes, /support\.ticket_updated/)
  assert.match(routes, /'owner', 'manager', 'customer_support'/)
  assert.match(schema, /matrix_platform_support_comment_ticket_fk/)
  assert.match(migration, /FOREIGN KEY \(business_id, ticket_id\)/)
  assert.match(migration, /matrix_platform_support_comments ENABLE ROW LEVEL SECURITY/)
})

test('MATRIX platform plans charge separately and activate only after verified payment', async () => {
  const platform = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const payments = await readFile(new URL('platform/server/src/modules/payments/routes.ts', workspace), 'utf8')
  const selectStart = platform.indexOf("matrixPlatformDataRouter.post('/subscriptions/select'")
  const selectEnd = platform.indexOf("matrixPlatformDataRouter.get('/staff'", selectStart)
  const callbackStart = payments.indexOf('const [matrixPayment]')
  const callbackEnd = payments.indexOf("if (callback.MerchantRequestID !== rentalPayment.merchantRequestId)", callbackStart)
  assert.ok(selectStart >= 0 && selectEnd > selectStart)
  assert.ok(callbackStart >= 0 && callbackEnd > callbackStart)
  const selectRoute = platform.slice(selectStart, selectEnd)
  const callbackRoute = payments.slice(callbackStart, callbackEnd)

  assert.match(selectRoute, /purpose: 'subscription'/)
  assert.match(selectRoute, /amountKes: plan\.monthlyPriceKes/)
  assert.match(selectRoute, /initiateStkPush/)
  assert.match(selectRoute, /MATRIX_SUBSCRIPTION_PAYMENT_PENDING/)
  assert.match(selectRoute, /reconciliationRequired: true/)
  assert.match(callbackRoute, /if \(matrixPayment\.purpose === 'subscription'\)/)
  assert.match(callbackRoute, /queryStkPayment\(callback\.CheckoutRequestID, darajaEnvironment \? \{ env: darajaEnvironment \} : \{\}\)/)
  assert.match(callbackRoute, /verifyMarketplaceStkCallback/)
  assert.match(callbackRoute, /status: 'active', startsAt: now, expiresAt/)
  assert.match(callbackRoute, /hotspot\.provision\.user/)
})

test('MATRIX payment timeouts remain reconcilable and preserve callback context', async () => {
  const worker = await readFile(new URL('platform/server/src/modules/matrix-worker.ts', workspace), 'utf8')
  const payments = await readFile(new URL('platform/server/src/modules/payments/routes.ts', workspace), 'utf8')
  const platform = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')

  assert.match(worker, /\.set\(\{ status: 'ambiguous', provisioningError:/)
  assert.doesNotMatch(worker, /Pending payment reconciliation timeout.*callbackPayload/)
  assert.match(payments, /inArray\(matrixPlatformPayments\.status, \['pending', 'ambiguous'\]\)/)
  assert.match(platform, /eq\(matrixPlatformPayments\.status, 'ambiguous'\)/)
})

test('MATRIX merchant settings are owner-only, encrypted and captured by each Hotspot payment', async () => {
  const platform = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const payments = await readFile(new URL('platform/server/src/modules/payments/routes.ts', workspace), 'utf8')
  const settingsStart = platform.indexOf("matrixPlatformDataRouter.get('/payment-settings'")
  const settingsEnd = platform.indexOf("matrixPlatformDataRouter.post('/locations'", settingsStart)
  const captiveStart = platform.indexOf("matrixPlatformDataRouter.post('/captive/:businessSlug/payments'")
  const captiveEnd = platform.indexOf("matrixPlatformDataRouter.patch('/locations/:id'", captiveStart)
  assert.ok(settingsStart >= 0 && settingsEnd > settingsStart)
  assert.ok(captiveStart >= 0 && captiveEnd > captiveStart)
  const settingsRoutes = platform.slice(settingsStart, settingsEnd)
  const captiveRoute = platform.slice(captiveStart, captiveEnd)

  assert.match(settingsRoutes, /session\.role !== 'owner'/)
  assert.match(settingsRoutes, /encryptMatrixDarajaSecrets/)
  assert.match(settingsRoutes, /credentialsCiphertext/)
  assert.match(settingsRoutes, /payment\.settings_rotated/)
  assert.doesNotMatch(settingsRoutes, /response\.json\(\{[^}]*consumerSecret|response\.json\(\{[^}]*passkey/)
  assert.match(captiveRoute, /eq\(matrixPlatformPaymentConfigs\.businessId, business\.id\)/)
  assert.match(captiveRoute, /decryptMatrixDarajaSecrets/)
  assert.match(captiveRoute, /paymentConfigId: mpesaSimulation \? null : paymentConfig!\.id/)
  assert.match(captiveRoute, /isMpesaSimulationEnabled/)
  assert.match(captiveRoute, /initiateStkPush\([\s\S]*?\{ env: merchantEnvironment \}\)/)
  assert.match(captiveRoute, /existingPayment\.status === 'ambiguous'/)
  assert.match(captiveRoute, /status: definitelyFailed \? 'failed' : 'ambiguous'/)
  assert.doesNotMatch(captiveRoute, /callbackPayload: \{ reason:/)
  assert.match(payments, /eq\(matrixPlatformPaymentConfigs\.businessId, matrixPayment\.businessId\)/)
  assert.match(payments, /queryStkPayment\(callback\.CheckoutRequestID, darajaEnvironment \? \{ env: darajaEnvironment \} : \{\}\)/)
})

test('MATRIX invoices and ledger entries are created once from verified Hotspot payments', async () => {
  const source = await readFile(new URL('platform/server/src/modules/payments/routes.ts', workspace), 'utf8')
  const start = source.indexOf('const [matrixPayment]')
  const end = source.indexOf("if (callback.MerchantRequestID !== rentalPayment.merchantRequestId)", start)
  assert.ok(start >= 0 && end > start)
  const callback = source.slice(start, end)

  assert.match(callback, /verifyMarketplaceStkCallback/)
  assert.match(callback, /if \(matrixPayment\.purpose === 'subscription'\)/)
  assert.match(callback, /matrixPlatformInvoices\)\.values\(/)
  assert.match(callback, /onConflictDoNothing\(\{ target: matrixPlatformInvoices\.paymentId \}\)/)
  assert.match(callback, /matrixPlatformLedgerEntries\)\.values\(/)
  assert.match(callback, /internet-payment:\$\{matrixPayment\.id\}/)
  assert.match(callback, /entryType: 'internet_payment'/)
})

test('Matrix billing exposes paying-customer states and stores the verified amount', async () => {
  const platform = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const payments = await readFile(new URL('platform/server/src/modules/payments/routes.ts', workspace), 'utf8')
  assert.match(platform, /deviceMacAddress: matrixCustomerDevices\.macAddress/)
  assert.match(platform, /where\(and\(eq\(matrixPlatformPayments\.businessId, session\.businessId\), eq\(matrixPlatformPayments\.purpose, 'hotspot'\)\)\)/)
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
  assert.ok(source.includes("navigate('/matrix-portal?section=profile&profile=hotspot')"))
  assert.match(source, /activeTab === 'hotspot' && <MatrixHotspotSettingsPage/)
  assert.match(source, /\/api\/v1\/matrix\/routers\/pair/)
  assert.match(source, /portal\/\$\{encodeURIComponent\(businessSlug\)\}\/config/)
})

test('Matrix package synchronization and captive portal wiring are implemented', async () => {
  const platform = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const payments = await readFile(new URL('platform/server/src/modules/payments/routes.ts', workspace), 'utf8')
  const ui = await readFile(new URL('platform/src/MatrixPortals.tsx', workspace), 'utf8')
  assert.match(platform, /hotspot\.sync\.package/)
  assert.match(platform, /hotspot\.delete\.package/)
  assert.match(payments, /packageRow\.routerId/)
  assert.match(platform, /https:\/\/matrixx\.co\.ke\/wifi-portal/)
  const captivePackagesStart = platform.indexOf("matrixPlatformDataRouter.get('/captive/:businessSlug/packages'")
  const captivePaymentStart = platform.indexOf("matrixPlatformDataRouter.post('/captive/:businessSlug/payments'")
  const captivePaymentEnd = platform.indexOf("matrixPlatformDataRouter.patch('/locations/:id'", captivePaymentStart)
  const captivePackages = platform.slice(captivePackagesStart, captivePaymentStart)
  const captivePayment = platform.slice(captivePaymentStart, captivePaymentEnd)
  assert.match(captivePackages, /matrixCaptivePortals\.template/)
  assert.match(captivePackages, /packageRows\.filter\(\(item\) => !isPppoePackage\(item\.description\)\)/)
  assert.match(captivePayment, /isPppoePackage\(packageRow\.description\)/)
  assert.match(ui, /matrix-package-filters/)
  assert.match(ui, /Hotspot for captive portal/)
  assert.match(ui, /data-template=\{template\}/)
  assert.match(ui, /role="radiogroup" aria-label="Payment method"/)
  assert.match(ui, /setPaymentMethod\('voucher'\)/)
  assert.match(ui, /setPaymentMethod\('mpesa'\)/)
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
  assert.match(source, /\['nas', 'NAS \/ Routers'/)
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
  assert.match(source, /Paying Customers/)
  assert.match(source, /Internet Activation/)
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
  assert.ok(source.includes("navigate(section === 'routers' ? `${base}/router/router-overview` : `${base}?section=${encodeURIComponent(section)}`)"))
  assert.match(source, /export function MatrixNetworkDiscoveryPage/)
})

test('Fresh connector pairing codes are refreshed for reused pending agents', async () => {
  const platform = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  assert.match(platform, /createdAt: now, updatedAt: now/)
  assert.match(platform, /24 \* 60 \* 60_000/)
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

test('Development hEX simulator exposes five ports, deterministic traffic, and a downstream topology', () => {
  const simulator = new MatrixRouterSimulator()
  const routerId = 'c0a80123-0000-4000-8000-000000000001'
  assert.equal(simulator.get(routerId, 1000), null)
  const started = simulator.start(routerId, 1000)
  assert.equal(started.simulated, true)
  assert.equal(started.router.model, 'MikroTik hEX RB750Gr3')
  assert.equal(started.interfaces.length, 5)
  assert.equal(started.devices.filter((device) => device.deviceType === 'access-point').length, 2)
  assert.equal(started.devices.filter((device) => device.deviceType === 'switch').length, 1)
  assert.equal(started.devices.filter((device) => ['laptop', 'smartphone', 'desktop'].includes(device.deviceType)).length, 3)

  simulator.act(routerId, 'generate-upload', undefined, 1000)
  const traffic = simulator.get(routerId, 2000)
  assert.ok(traffic)
  assert.equal(traffic.wan.uploadBps, 2_400_000)
  assert.ok(traffic.interfaces.find((item) => item.name === 'ether1')!.txBytes > 0)

  const disconnectedWan = simulator.act(routerId, 'disconnect-wan', undefined, 3000)
  assert.equal(disconnectedWan.wan.status, 'disconnected')
  assert.equal(disconnectedWan.interfaces.find((item) => item.name === 'ether1')!.state, 'disconnected')

  const disabledUplink = simulator.act(routerId, 'interface-disable', 'ether2', 4000)
  assert.equal(disabledUplink.interfaces.find((item) => item.name === 'ether2')!.state, 'disabled')
  assert.equal(disabledUplink.devices.find((item) => item.id === 'sim-ap-1')!.status, 'offline')
  assert.equal(disabledUplink.devices.find((item) => item.id === 'sim-client-1')!.status, 'offline')

  const errorState = simulator.act(routerId, 'port-errors', 'ether2', 5000)
  assert.equal(errorState.interfaces.find((item) => item.name === 'ether2')!.state, 'error')
  const overload = simulator.act(routerId, 'overload', undefined, 6000)
  assert.equal(overload.router.cpuUsage, 96)
  const authFailure = simulator.act(routerId, 'authentication-failure', undefined, 7000)
  assert.equal(authFailure.router.connectionStatus, 'authentication_failure')
  simulator.act(routerId, 'clear-fault', undefined, 7500)
  const timeout = simulator.act(routerId, 'timeout', undefined, 8000)
  assert.equal(timeout.router.connectionStatus, 'connection_timeout')
  const stopped = simulator.stop(routerId, 9000)
  assert.equal(stopped?.running, false)
  const restarted = simulator.act(routerId, 'restart', undefined, 10000)
  assert.equal(restarted.running, true)
  assert.equal(restarted.router.uptimeSeconds, 0)
})

test('Router simulation is unavailable in production and requires an explicit development flag', () => {
  assert.equal(isRouterSimulationEnabled({ NODE_ENV: 'production', MATRIX_ROUTER_SIMULATION_ENABLED: 'true' } as NodeJS.ProcessEnv), false)
  assert.equal(isRouterSimulationEnabled({ NODE_ENV: 'development' } as NodeJS.ProcessEnv), false)
  assert.equal(isRouterSimulationEnabled({ NODE_ENV: 'development', MATRIX_ROUTER_SIMULATION_ENABLED: 'true' } as NodeJS.ProcessEnv), true)
})

test('Router topology interface controls use backend-supported simulator actions', async () => {
  const source = await readFile(new URL('platform/src/RouterTopology.tsx', workspace), 'utf8')
  assert.match(source, /interface-enable/)
  assert.match(source, /interface-disable/)
  assert.doesNotMatch(source, /'port-enable'|'port-disable'/)
})

test('Router registration starts a development simulation without exposing it in production', async () => {
  const backendSource = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const frontendSource = await readFile(new URL('platform/src/MatrixPortals.tsx', workspace), 'utf8')
  assert.match(backendSource, /if \(isRouterSimulationEnabled\(\)\) matrixRouterSimulator\.start\(router\.id\)/)
  assert.match(frontendSource, /workspaceFetchSimulationStart/)
  assert.match(frontendSource, /\/matrix-portal\/router\/\$\{encodeURIComponent\(router\.id\)\}/)
})

test('Local M-PESA simulation creates and expires package activations only in development', async () => {
  const backendSource = await readFile(new URL('platform/server/src/modules/matrix-platform.ts', workspace), 'utf8')
  const simulatorSource = await readFile(new URL('platform/server/src/modules/routers/simulator.ts', workspace), 'utf8')
  assert.match(simulatorSource, /isMpesaSimulationEnabled/)
  assert.match(backendSource, /\/captive\/\:businessSlug\/payments\/\:paymentId\/simulate-success/)
  assert.match(backendSource, /\/captive\/\:businessSlug\/payments\/\:paymentId\/simulate-expire/)
  assert.match(backendSource, /hotspot\.provision\.user/)
  assert.match(backendSource, /hotspot\.revoke\.user/)
  assert.match(backendSource, /TILL-1865761/)
})
