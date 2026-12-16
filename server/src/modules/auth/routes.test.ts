import assert from 'node:assert/strict'
import { X509Certificate } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { rootCertificates } from 'node:tls'
import test from 'node:test'
import express from 'express'

process.env.NODE_ENV = 'development'
process.env.CLIENT_ORIGIN = 'http://localhost:5173'

const { adminPostgresSslOptions, kitzPostgresSslOptions, mysqlSslOptions, supabaseSslOptions } = await import('../../config/database.js')
const { createAdminMigrationSslOptions, createPostgresSslOptions, normalizeCaPem } = await import('../../config/postgres-ssl.mjs')
const { env, isAllowedClientOrigin, isAllowedSiteImageOrigin, productionDatabaseTlsConfigurationErrors, productionDarajaConfigurationErrors, resolveDarajaEnvironment, resolveDarajaTransactionType } = await import('../../config/env.js')
const { bcryptPasswordSchema, verifyPassword } = await import('../../config/password-policy.js')
const { adminIdleTimeoutMs, adminLoginSchema, invalidAdminCredentialsMessage, matchesAdminSignupSecret } = await import('../admin/auth.js')
const { classifyOperationsDatabaseFailure, operationsAuditDetails, operationsAuditIdentity, probeDatabase } = await import('../operations/routes.js')
const { adminSessionAbsoluteLifetimeMs, customerSessionAbsoluteLifetimeMs, customerSessionIdleTimeoutMs, nextSessionExpiry, operationsSessionIdleTimeoutMs, shouldRefreshSession } = await import('../../config/session-policy.js')
const { attemptPasswordResetDelivery, loginSchema, registerSchema } = await import('./routes.js')
const { createOrderSchema, createTemporaryOrderNumber, exceedsProductQuantityLimit, guestOrderSchema, ordersRouter, supportLocationFields } = await import('../orders/routes.js')
const { combinedRating, quickProductRatingSchema } = await import('../catalogue/routes.js')
const { buildDarajaCallbackUrl, callbackFailureStatus, canVerifySuccessfulStkPayment, DarajaRequestError, darajaCallbackRoute, initiateStkPush, isFinalDarajaPaymentStatus, isValidDarajaPaymentAmount, matchesCallbackToken, normalizeKenyanPhone, parseDarajaTimestamp, parseStkCallback, resolveDarajaShortcodes } = await import('../orders/daraja.js')
const { createAddressSchema, passwordSchema, productReviewSchema, profileSchema, supportMessageSchema, supportRequestSchema } = await import('../account/routes.js')
const { adminNotificationSchema, canTransitionOrderStatus, createProductSchema, hasOperationsIdentityConflict, homepageSlideBatchSchema, homepageSlideSchema, isDuplicateKeyError, settingsSchema, supportUpdateSchema } = await import('../admin/routes.js')
const { canUseOperationsIdentityBridge, hasItPermission, hasOperationsRoutePermission, operationsPermissionForRoute, operationsRoleForIdentityBridge } = await import('../admin/it-access.js')
const { detectImageFormat } = await import('../admin/image-storage.js')
const { isSiteImageUrl, siteImageSlotKeys } = await import('../site-images.js')
const { siteContentSchema } = await import('../site-content.js')

test('registration normalizes email and accepts a long password', () => {
  const result = registerSchema.safeParse({
    fullName: 'Supporter Name',
    email: '  FAN@example.com ',
    password: 'a-long-test-password',
  })

  assert.equal(result.success, true)
  if (result.success) assert.equal(result.data.email, 'fan@example.com')
})

test('customer registration requires a 14-character password', () => {
  const base = {
    fullName: 'Supporter Name',
    email: 'fan@example.com',
  }

  assert.equal(registerSchema.safeParse({ ...base, password: 'fourteen-char!' }).success, true)
  assert.equal(registerSchema.safeParse({ ...base, password: 'thirteen-char' }).success, false)
  assert.equal(registerSchema.safeParse({ ...base, email: 'not-an-email', password: 'fourteen-char!' }).success, false)
})

test('login rejects an empty password', () => {
  const result = loginSchema.safeParse({ email: 'fan@example.com', password: '' })
  assert.equal(result.success, false)
  assert.equal(loginSchema.safeParse({ email: 'fan@example.com', password: 'é'.repeat(40) }).success, true)
})

test('administrator login failure message describes the credentials that are actually checked', () => {
  assert.equal(invalidAdminCredentialsMessage, 'The email address or password is incorrect. Please try again.')
})

test('Admin runtime login migration grants only required login privileges without elevated role attributes', () => {
  const migration = readFileSync(new URL('../../database/admin-postgres-migrations/0009_admin_runtime_login_access.sql', import.meta.url), 'utf8')
  const journal = JSON.parse(readFileSync(new URL('../../database/admin-postgres-migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { tag: string }[] }

  assert.ok(journal.entries.some(({ tag }) => tag === '0009_admin_runtime_login_access'))
  assert.match(migration, /GRANT SELECT ON TABLE public\.admin_users TO admin_runtime/)
  assert.match(migration, /GRANT UPDATE \(last_login_at\) ON TABLE public\.admin_users TO admin_runtime/)
  assert.match(migration, /GRANT INSERT \(identity, admin_user_id, success, failure_code, request_id, ip_hash, created_at\)\s+ON TABLE public\.admin_login_attempts TO admin_runtime/)
  assert.match(migration, /GRANT INSERT \(admin_user_id, token_hash, expires_at, created_at\)\s+ON TABLE public\.admin_sessions TO admin_runtime/)
  assert.match(migration, /GRANT SELECT ON TABLE public\.admin_sessions TO admin_runtime/)
  assert.match(migration, /GRANT SELECT, DELETE ON TABLE public\.admin_biometric_challenges TO admin_runtime/)
  assert.match(migration, /GRANT SELECT ON TABLE public\.admin_biometric_events TO admin_runtime/)
  assert.match(migration, /CREATE POLICY admin_runtime_biometric_credentials_insert ON public\.admin_biometric_credentials/)
  assert.match(migration, /GRANT USAGE ON SEQUENCE[\s\S]+TO admin_runtime/)
  assert.match(migration, /CREATE POLICY admin_runtime_login_read ON public\.admin_users/)
  assert.match(migration, /DROP POLICY IF EXISTS admin_runtime_login_read ON public\.admin_users/)
  assert.match(migration, /rolbypassrls/)
  assert.doesNotMatch(migration, /GRANT\s+ALL\s+PRIVILEGES|ALTER ROLE[\s\S]+BYPASSRLS|SUPERUSER/i)
})

test('Admin ecosystem migration grants status changes and the scoped Operations identity bridge', () => {
  const migration = readFileSync(new URL('../../database/admin-postgres-migrations/0010_admin_runtime_ecosystem_status_access.sql', import.meta.url), 'utf8')
  const journal = JSON.parse(readFileSync(new URL('../../database/admin-postgres-migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { tag: string }[] }

  assert.ok(journal.entries.some(({ tag }) => tag === '0010_admin_runtime_ecosystem_status_access'))
  assert.match(migration, /GRANT UPDATE \(status, suspended_at, suspended_reason\)\s+ON TABLE public\.admin_users TO admin_runtime/)
  assert.match(migration, /GRANT DELETE ON TABLE public\.admin_sessions TO admin_runtime/)
  assert.match(migration, /CREATE POLICY admin_runtime_session_delete ON public\.admin_sessions\s+FOR DELETE TO admin_runtime/)
  assert.match(migration, /DROP POLICY IF EXISTS admin_runtime_session_delete ON public\.admin_sessions/)
  assert.match(migration, /GRANT SELECT \(id, email, admin_user_id, disabled_at\)\s+ON TABLE public\.operations_users TO admin_runtime/)
  assert.match(migration, /GRANT INSERT \(email, password_hash, admin_user_id, full_name, role\)\s+ON TABLE public\.operations_users TO admin_runtime/)
  assert.match(migration, /GRANT DELETE ON TABLE public\.operations_sessions TO admin_runtime/)
  assert.match(migration, /CREATE POLICY admin_runtime_operations_audit_insert ON public\.operations_audit_events/)
  assert.doesNotMatch(migration, /GRANT\s+ALL\s+PRIVILEGES|ALTER ROLE[\s\S]+BYPASSRLS|SUPERUSER/i)
})

test('Admin delete migration grants only administrator-row deletion and its RLS policy', () => {
  const migration = readFileSync(new URL('../../database/admin-postgres-migrations/0011_admin_runtime_user_delete_access.sql', import.meta.url), 'utf8')
  const journal = JSON.parse(readFileSync(new URL('../../database/admin-postgres-migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { tag: string }[] }

  assert.ok(journal.entries.some(({ tag }) => tag === '0011_admin_runtime_user_delete_access'))
  assert.match(migration, /GRANT DELETE ON TABLE public\.admin_users TO admin_runtime/)
  assert.match(migration, /CREATE POLICY admin_runtime_user_delete ON public\.admin_users\s+FOR DELETE TO admin_runtime USING \(true\)/)
  assert.doesNotMatch(migration, /GRANT\s+ALL\s+PRIVILEGES|ALTER ROLE[\s\S]+BYPASSRLS|SUPERUSER/i)
})

test('Super Admin console exposes Kits Admin for invitation and role changes', () => {
  const source = readFileSync(new URL('../../../../src/pages/SuperAdminPages.tsx', import.meta.url), 'utf8')

  assert.match(source, /['"]kits_admin['"]/)
  assert.match(source, /kits_admin:\s*['"]Kits Admin['"]/)
})

test('Admin invitation migration grants only administrator and invitation inserts', () => {
  const migration = readFileSync(new URL('../../database/admin-postgres-migrations/0012_admin_runtime_administrator_invite_access.sql', import.meta.url), 'utf8')
  const journal = JSON.parse(readFileSync(new URL('../../database/admin-postgres-migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { tag: string }[] }

  assert.ok(journal.entries.some(({ tag }) => tag === '0012_admin_runtime_administrator_invite_access'))
  assert.match(migration, /GRANT INSERT \(email, password_hash, full_name, role, status\)[\s\S]+ON TABLE public\.admin_users TO admin_runtime/)
  assert.match(migration, /GRANT INSERT \(invitation_id, admin_user_id, email, role, token_hash, expires_at, delivery_status\)[\s\S]+ON TABLE public\.admin_invitations TO admin_runtime/)
  assert.match(migration, /CREATE POLICY admin_runtime_user_insert ON public\.admin_users/)
  assert.match(migration, /CREATE POLICY admin_runtime_invitation_insert ON public\.admin_invitations/)
  assert.doesNotMatch(migration, /GRANT\s+ALL\s+PRIVILEGES|ALTER ROLE[^;]*BYPASSRLS|SUPERUSER/i)
})

test('Kits role constraint migration includes Kits permissions and the role value', () => {
  const migration = readFileSync(new URL('../../database/admin-postgres-migrations/0013_admin_runtime_kits_role_access.sql', import.meta.url), 'utf8')
  const journal = JSON.parse(readFileSync(new URL('../../database/admin-postgres-migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { tag: string }[] }

  assert.ok(journal.entries.some(({ tag }) => tag === '0013_admin_runtime_kits_role_access'))
  assert.match(migration, /'kits_admin'/)
  assert.match(migration, /INSERT INTO public\.admin_role_permissions/)
  assert.match(migration, /sales\.manage_products/)
})

test('Kits Admin permissions are independent from Sales Admin permissions', () => {
  const administration = readFileSync(new URL('../../modules/admin/administration.ts', import.meta.url), 'utf8')
  const migration = readFileSync(new URL('../../database/admin-postgres-migrations/0014_admin_runtime_kits_independent_permissions.sql', import.meta.url), 'utf8')

  assert.match(administration, /kits\.dashboard\.view/)
  assert.match(administration, /kits\.products\.manage/)
  assert.match(migration, /DELETE FROM public\.admin_role_permissions[\s\S]+permission LIKE 'sales\.%'/)
  assert.match(migration, /\('kits_admin', 'kits\.payments\.view'\)/)
})

test('Kits cleanup migration removes every non-Kits role permission', () => {
  const migration = readFileSync(new URL('../../database/admin-postgres-migrations/0015_admin_runtime_kits_only_permissions.sql', import.meta.url), 'utf8')
  assert.match(migration, /WHERE role = 'kits_admin'[\s\S]+permission NOT LIKE 'kits\.%'/) 
})

test('permission read migration grants role and user permission reads', () => {
  const migration = readFileSync(new URL('../../database/admin-postgres-migrations/0016_admin_runtime_permission_read_access.sql', import.meta.url), 'utf8')
  const journal = JSON.parse(readFileSync(new URL('../../database/admin-postgres-migrations/meta/_journal.json', import.meta.url), 'utf8')) as { entries: { tag: string }[] }

  assert.ok(journal.entries.some(({ tag }) => tag === '0016_admin_runtime_permission_read_access'))
  assert.match(migration, /GRANT SELECT ON TABLE public\.admin_role_permissions TO admin_runtime/)
  assert.match(migration, /GRANT SELECT ON TABLE public\.admin_user_permissions TO admin_runtime/)
  assert.match(migration, /FOR SELECT TO admin_runtime USING \(true\)/)
})

test('password reset delivery failures are logged without changing the generic acknowledgement flow', async () => {
  const warnings: { fields: Record<string, unknown>; message: string }[] = []
  await attemptPasswordResetDelivery(
    async () => { throw new Error('provider response includes private diagnostic details') },
    'request-123',
    { warn: (fields, message) => warnings.push({ fields, message }) },
  )
  assert.deepEqual(warnings, [{
    fields: { requestId: 'request-123', operation: 'auth.password-reset-email', errorType: 'Error' },
    message: 'Password reset delivery failed',
  }])
})

test('bcrypt password validation accepts long passphrases but rejects inputs over its UTF-8 byte limit', () => {
  assert.equal(bcryptPasswordSchema(12).safeParse('a'.repeat(72)).success, true)
  assert.equal(bcryptPasswordSchema(12).safeParse('é'.repeat(37)).success, false)
  assert.equal(registerSchema.safeParse({ email: 'fan@example.com', password: 'é'.repeat(37), fullName: 'Fan Name' }).success, false)
  assert.equal(passwordSchema.safeParse({ currentPassword: 'é'.repeat(40), newPassword: 'a-secure-new-passphrase' }).success, true)
})

test('development accepts the configured Vite fallback port 5175', () => {
  assert.equal(isAllowedClientOrigin('http://localhost:5175'), true)
  assert.equal(isAllowedClientOrigin('http://localhost:5176'), false)
})

test('only the configured MarketHub origin can read public site-image settings', () => {
  const previousOrigin = env.MARKETHUB_PUBLIC_URL
  env.MARKETHUB_PUBLIC_URL = 'https://market.example.test'
  try {
    assert.equal(isAllowedClientOrigin('https://market.example.test'), false)
    assert.equal(isAllowedSiteImageOrigin('https://market.example.test'), true)
    assert.equal(isAllowedSiteImageOrigin('https://market.example.test.attacker.invalid'), false)
  } finally {
    env.MARKETHUB_PUBLIC_URL = previousOrigin
  }
})

test('site image overrides accept only HTTPS Cloudinary assets and known image slots', () => {
  assert.ok(siteImageSlotKeys.includes('platform-brand-logo'))
  assert.equal(isSiteImageUrl('https://res.cloudinary.com/demo/image/upload/logo.png'), true)
  assert.equal(isSiteImageUrl('http://res.cloudinary.com/demo/image/upload/logo.png'), false)
  assert.equal(isSiteImageUrl('https://res.cloudinary.com.attacker.invalid/demo/logo.png'), false)
  assert.equal(isSiteImageUrl('https://user:pass@res.cloudinary.com/demo/logo.png'), false)
})

test('editable site content is bounded plain text with a strict field allowlist', () => {
  const content = { terms: 'Terms\n\nSecond paragraph', privacy: 'Privacy', kitzFooterDescription: 'Store copy', kitzFooterCopyright: '© KitCulture', platformFooterNotice: '© MarketHub' }
  assert.equal(siteContentSchema.safeParse(content).success, true)
  assert.equal(siteContentSchema.safeParse({ ...content, platformFacebookUrl: 'https://facebook.com/markethub' }).success, true)
  assert.equal(siteContentSchema.safeParse({ ...content, platformFacebookUrl: 'javascript:alert(1)' }).success, false)
  assert.equal(siteContentSchema.safeParse({ ...content, platformContactEmail: 'not-an-email' }).success, false)
  assert.equal(siteContentSchema.safeParse({ ...content, platformWhatsappPhone: '12345' }).success, false)
  assert.equal(siteContentSchema.safeParse({ ...content, injectedField: 'ignored' }).success, false)
  assert.equal(siteContentSchema.safeParse({ ...content, terms: 'x'.repeat(20_001) }).success, false)
})

test('database sessions use bounded customer, administrator, and operations idle policies', () => {
  assert.equal(customerSessionIdleTimeoutMs, 60 * 60_000)
  assert.equal(adminIdleTimeoutMs, 10 * 60_000)
  assert.equal(operationsSessionIdleTimeoutMs, 20 * 60_000)
  assert.equal(customerSessionAbsoluteLifetimeMs, 30 * 24 * 60 * 60_000)
  assert.equal(adminSessionAbsoluteLifetimeMs, 8 * 60 * 60_000)
  const createdAt = new Date('2026-10-30T00:00:00.000Z')
  const now = new Date(createdAt.getTime() + 7 * 60 * 60_000)
  assert.equal(nextSessionExpiry(createdAt, now, adminIdleTimeoutMs, adminSessionAbsoluteLifetimeMs)?.toISOString(), '2026-10-30T07:10:00.000Z')
  assert.equal(nextSessionExpiry(createdAt, new Date(createdAt.getTime() + adminSessionAbsoluteLifetimeMs), adminIdleTimeoutMs, adminSessionAbsoluteLifetimeMs), null)
  assert.equal(shouldRefreshSession(new Date(now.getTime() + adminIdleTimeoutMs / 4), now, adminIdleTimeoutMs), true)
  assert.equal(shouldRefreshSession(new Date(now.getTime() + adminIdleTimeoutMs), now, adminIdleTimeoutMs), false)
})

test('production MySQL connections require verified TLS and accept a custom CA', () => {
  assert.deepEqual(mysqlSslOptions('production'), { rejectUnauthorized: true })
  assert.deepEqual(mysqlSslOptions('production', 'test-ca'), { rejectUnauthorized: true, ca: 'test-ca' })
  assert.equal(mysqlSslOptions('development'), undefined)
})

test('Supabase PostgreSQL TLS requires a CA in production and always verifies certificates', () => {
  const certificate = rootCertificates.find((pem) => {
    const parsedCertificate = new X509Certificate(pem)
    return parsedCertificate.ca && Date.parse(parsedCertificate.validFrom) <= Date.now() && Date.parse(parsedCertificate.validTo) > Date.now()
  })
  assert.ok(certificate)
  assert.deepEqual(supabaseSslOptions(), { rejectUnauthorized: true })
  assert.throws(() => kitzPostgresSslOptions({ ...env, NODE_ENV: 'production', SUPABASE_CA_CERT: undefined, SUPABASE_CA_CERT_FILE: undefined }), /Kitz DATABASE_URL.*SUPABASE_CA_CERT/)
  assert.deepEqual(createPostgresSslOptions({ caContents: certificate }, { requireCa: true }), { ca: certificate, rejectUnauthorized: true })
  assert.equal(normalizeCaPem('-----BEGIN CERTIFICATE-----\\nline\\r\\n-----END CERTIFICATE-----'), '-----BEGIN CERTIFICATE-----\nline\n-----END CERTIFICATE-----')
  assert.throws(() => supabaseSslOptions(undefined, '-----BEGIN CERTIFICATE-----\\nline\\n-----END CERTIFICATE-----', true), /valid X.509 certificate/)
  assert.throws(() => supabaseSslOptions(undefined, 'not-a-certificate'), /must contain a PEM CA certificate/)
  assert.throws(() => createPostgresSslOptions({ caFile: 'missing-ca.pem' }, { requireCa: true, connectionName: 'Kitz DATABASE_URL' }), /Kitz DATABASE_URL.*SUPABASE_CA_CERT_FILE could not be read/)
})

test('Kitz and Admin database pools select distinct CA settings and always verify certificates', () => {
  const certificates = rootCertificates.filter((pem) => {
    const certificate = new X509Certificate(pem)
    return certificate.ca && Date.parse(certificate.validFrom) <= Date.now() && Date.parse(certificate.validTo) > Date.now()
  })
  assert.ok(certificates.length >= 2)
  const kitzCertificate = certificates[0]
  const adminCertificate = certificates.find((certificate) => certificate !== kitzCertificate)
  assert.ok(adminCertificate)

  const configuration = {
    ...env,
    NODE_ENV: 'production' as const,
    SUPABASE_CA_CERT: kitzCertificate,
    SUPABASE_CA_CERT_FILE: undefined,
    ADMIN_SUPABASE_CA_CERT: adminCertificate,
    ADMIN_SUPABASE_CA_CERT_FILE: undefined,
  }
  const kitzSsl = kitzPostgresSslOptions(configuration)
  const adminSsl = adminPostgresSslOptions(configuration)
  assert.equal(kitzSsl.ca, kitzCertificate)
  assert.equal(adminSsl.ca, adminCertificate)
  assert.equal(kitzSsl.rejectUnauthorized, true)
  assert.equal(adminSsl.rejectUnauthorized, true)
  assert.notEqual(kitzSsl.ca, adminSsl.ca)

  assert.throws(() => adminPostgresSslOptions({
    ...configuration,
    ADMIN_SUPABASE_CA_CERT: undefined,
    ADMIN_SUPABASE_CA_CERT_FILE: undefined,
  }), /Admin ADMIN_DATABASE_URL.*ADMIN_SUPABASE_CA_CERT/)

  const directory = mkdtempSync(join(tmpdir(), 'kitculture-postgres-ca-'))
  const certificatePath = join(directory, 'ca.pem')
  try {
    writeFileSync(certificatePath, adminCertificate, { mode: 0o600 })
    assert.equal(readFileSync(certificatePath, 'utf8'), adminCertificate)
    assert.equal(createPostgresSslOptions({ caFile: certificatePath }, { requireCa: true, connectionName: 'Admin ADMIN_DATABASE_URL' }).ca, adminCertificate)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('Admin migration shares runtime Admin CA only for the same verified Supabase project', () => {
  const certificates = rootCertificates.filter((pem) => {
    const certificate = new X509Certificate(pem)
    return certificate.ca && Date.parse(certificate.validFrom) <= Date.now() && Date.parse(certificate.validTo) > Date.now()
  })
  assert.ok(certificates.length >= 2)
  const runtimeAdminCa = certificates[0]
  const migrationCa = certificates.find((certificate) => certificate !== runtimeAdminCa)
  assert.ok(migrationCa)

  const sameProjectOptions = createAdminMigrationSslOptions({
    migrationUrl: 'postgresql://postgres.admin-project@aws-0-region.pooler.supabase.com:5432/postgres',
    runtimeAdminUrl: 'postgresql://postgres.admin-project:secret@db.admin-project.supabase.co:5432/postgres',
    adminCaContents: runtimeAdminCa,
    requireCa: true,
  })
  assert.equal(sameProjectOptions.ca, runtimeAdminCa)
  assert.equal(sameProjectOptions.rejectUnauthorized, true)

  const customRuntimeOptions = createAdminMigrationSslOptions({
    migrationUrl: 'postgresql://postgres.admin-project@aws-0-region.pooler.supabase.com:5432/postgres',
    runtimeAdminUrl: 'postgresql://admin_runtime.admin-project@aws-0-region.pooler.supabase.com:5432/postgres',
    adminCaContents: runtimeAdminCa,
    requireCa: true,
  })
  assert.equal(customRuntimeOptions.ca, runtimeAdminCa)

  const migrationSpecificOptions = createAdminMigrationSslOptions({
    migrationUrl: 'postgresql://postgres.admin-project:secret@db.admin-project.supabase.co:5432/postgres',
    runtimeAdminUrl: 'postgresql://postgres.admin-project:secret@db.admin-project.supabase.co:5432/postgres',
    migrationCaContents: migrationCa,
    adminCaContents: runtimeAdminCa,
    requireCa: true,
  })
  assert.equal(migrationSpecificOptions.ca, migrationCa)

  assert.throws(() => createAdminMigrationSslOptions({
    migrationUrl: 'postgresql://postgres.other-project:secret@db.other-project.supabase.co:5432/postgres',
    runtimeAdminUrl: 'postgresql://postgres.admin-project:secret@db.admin-project.supabase.co:5432/postgres',
    adminCaContents: runtimeAdminCa,
    requireCa: true,
  }), /same Supabase project/)
})

test('production rejects disabled MySQL TLS certificate verification', () => {
  assert.deepEqual(productionDatabaseTlsConfigurationErrors({ NODE_ENV: 'production', MYSQL_SSL_VERIFY: false }), ['MYSQL_SSL_VERIFY must be true in production'])
  assert.deepEqual(productionDatabaseTlsConfigurationErrors({ NODE_ENV: 'production', MYSQL_SSL_VERIFY: true }), [])
  assert.deepEqual(productionDatabaseTlsConfigurationErrors({ NODE_ENV: 'development', MYSQL_SSL_VERIFY: false }), [])
})

test('customer order mutations reject cross-origin requests before authentication', async () => {
  const app = express()
  app.use(express.json())
  app.use('/api/v1', ordersRouter)
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', resolve))
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  try {
    for (const path of [
      '/api/v1/orders',
      '/api/v1/orders/KC-2026-000001/mpesa/stk-push',
      '/api/v1/orders/KC-2026-000001/cancel',
    ]) {
      const response = await fetch(`http://127.0.0.1:${address.port}${path}`, {
        method: 'POST',
        headers: { Origin: 'https://attacker.invalid', 'Content-Type': 'application/json' },
        body: '{}',
      })
      assert.equal(response.status, 403, path)
    }
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  }
})

test('order input accepts zone-only delivery and validates optional coordinate pairs', () => {
  const input = {
    items: [{ variantId: 3, quantity: 2 }],
    deliveryZoneId: 1,
    address: { recipientName: 'Supporter Name', phone: '0712345678', address: 'Main Street', county: 'Machakos', town: 'Machakos', latitude: -1.5 },
  }
  assert.equal(createOrderSchema.safeParse({ ...input, address: { recipientName: 'Supporter Name', phone: '0712345678' } }).success, true)
  assert.equal(createOrderSchema.safeParse(input).success, false)
  assert.equal(createOrderSchema.safeParse({
    ...input,
    address: { ...input.address, longitude: 37.2 },
  }).success, true)
  const defaultPayment = createOrderSchema.safeParse({
    ...input,
    address: { ...input.address, longitude: 37.2 },
  })
  assert.equal(defaultPayment.success, true)
  if (defaultPayment.success) assert.equal(defaultPayment.data.paymentMethod, 'pay_on_delivery')
  assert.equal(createOrderSchema.safeParse({
    ...input,
    address: { ...input.address, latitude: 95, longitude: 37.2 },
  }).success, false)
  assert.equal(createOrderSchema.safeParse({ ...input, address: { ...input.address, longitude: undefined } }).success, false)
  assert.equal(createOrderSchema.safeParse({ ...input, address: { ...input.address, phone: '' } }).success, false)
  assert.equal(createOrderSchema.safeParse({ ...input, address: { ...input.address, longitude: 37.2, accuracy: 12.5 } }).success, true)
  assert.equal(createOrderSchema.safeParse({ ...input, address: { ...input.address, longitude: 37.2, accuracy: -1 } }).success, false)
})

test('guest order input accepts either a listed zone or pinned coordinates', () => {
  const base = {
    items: [{ variantId: 3, quantity: 1 }],
    email: 'fan@example.com',
    payerPhone: '0712345678',
    address: { recipientName: 'Supporter Name', phone: '0712345678', address: 'Main Street', county: 'Machakos', town: 'Machakos' },
  }
  assert.equal(guestOrderSchema.safeParse({ ...base, deliveryZoneId: 1 }).success, true)
  assert.equal(guestOrderSchema.safeParse({ ...base, address: { ...base.address, latitude: -1.5, longitude: 37.2 } }).success, true)
  assert.equal(guestOrderSchema.safeParse({ ...base, deliveryZoneId: 1, address: { ...base.address, latitude: -1.5, longitude: 37.2 } }).success, false)
  assert.equal(guestOrderSchema.safeParse(base).success, false)
})

test('order input rejects duplicate variants and invalid quantities', () => {
  const base = {
    items: [{ variantId: 3, quantity: 1 }, { variantId: 3, quantity: 1 }],
    deliveryZoneId: 1,
    address: { recipientName: 'Supporter Name', phone: '0712345678', address: 'Main Street', county: 'Machakos', town: 'Machakos', latitude: -1.5, longitude: 37.2 },
  }
  assert.equal(createOrderSchema.safeParse(base).success, false)
  assert.equal(createOrderSchema.safeParse({
    ...base,
    items: [{ variantId: 3, quantity: 6 }],
  }).success, false)
  assert.equal(createOrderSchema.safeParse({ ...base, items: [{ variantId: 3, quantity: 5 }] }).success, true)
  assert.equal(createOrderSchema.safeParse({ ...base, items: [{ variantId: 3, quantity: 1 }], paymentMethod: 'mpesa' }).success, true)
})

test('customer profile updates cannot assign roles or account permissions', () => {
  assert.equal(profileSchema.safeParse({ role: 'admin' }).success, false)
  const result = profileSchema.safeParse({ fullName: 'Supporter Name', role: 'admin', isAdmin: true })
  assert.equal(result.success, true)
  if (result.success) {
    assert.deepEqual(result.data, { fullName: 'Supporter Name' })
  }
})

test('saved delivery addresses require paired, valid GPS coordinates', () => {
  const base = {
    label: 'Home',
    recipientName: 'Supporter Name',
    phone: '+254700000000',
    address: 'Main Street',
    county: 'Machakos',
    town: 'Machakos',
  }
  assert.equal(createAddressSchema.safeParse({ ...base, latitude: -1.5 }).success, false)
  assert.equal(createAddressSchema.safeParse({ ...base, latitude: -1.5, longitude: 37.2 }).success, true)
})

test('password security requires a strong new password distinct from the current password', () => {
  assert.equal(passwordSchema.safeParse({ currentPassword: 'short', newPassword: 'short' }).success, false)
  assert.equal(passwordSchema.safeParse({ currentPassword: 'old-password-123', newPassword: 'thirteen-char' }).success, false)
  assert.equal(passwordSchema.safeParse({ currentPassword: 'old-password-123', newPassword: 'new-password-123' }).success, true)
})

test('product creation rejects duplicate variant sizes and SKUs', () => {
  const product = {
    name: 'Match jersey',
    slug: 'match-jersey',
    description: 'A test jersey description.',
    price: '1200.00',
    variants: [
      { sku: 'MATCH-S', size: 'S', stock: 0 },
      { sku: 'MATCH-M', size: 'M', stock: 0 },
    ],
  }
  assert.equal(createProductSchema.safeParse(product).success, true)
  const variantPrice = createProductSchema.safeParse({ ...product, variants: [{ sku: 'MATCH-S-PRICE', size: 'S', stock: 3, price: '1350.00' }] })
  assert.equal(variantPrice.success, true)
  if (variantPrice.success) assert.equal(variantPrice.data.variants[0]?.price, '1350.00')
  const stockedProduct = createProductSchema.safeParse({ ...product, variants: [{ sku: 'MATCH-S', size: 'S', stock: 4 }] })
  assert.equal(stockedProduct.success, true)
  if (stockedProduct.success) assert.equal(stockedProduct.data.variants[0]?.stock, 4)
  assert.equal(createProductSchema.safeParse({
    ...product,
    variants: [product.variants[0], { sku: 'MATCH-M', size: 'S', stock: 0 }],
  }).success, false)
  assert.equal(createProductSchema.safeParse({
    ...product,
    variants: [product.variants[0], { sku: 'MATCH-S', size: 'M', stock: 0 }],
  }).success, false)
  assert.equal(createProductSchema.safeParse({
    ...product,
    variants: [{ sku: 'A'.repeat(81), size: 'S', stock: 0 }],
  }).success, false)
})

test('jersey products can be classified by league, team and jersey category', () => {
  const product = {
    name: 'North London home jersey',
    slug: 'north-london-home-jersey',
    description: 'A test club jersey description.',
    price: '1200.00',
    leagueId: 1,
    teamId: 3,
    jerseyCategoryId: 1,
    variants: [{ sku: 'NORTH-LONDON-S', size: 'S', stock: 0 }],
  }
  assert.equal(createProductSchema.safeParse(product).success, true)
  assert.equal(createProductSchema.safeParse({ ...product, leagueId: 0 }).success, false)
  assert.equal(createProductSchema.safeParse({ ...product, teamId: -1 }).success, false)
  assert.equal(createProductSchema.safeParse({ ...product, jerseyCategoryId: 0 }).success, false)
})

test('kit publishing actions are validated as product settings', () => {
  const product = {
    name: 'Real Madrid',
    slug: 'real-madrid-home',
    description: 'Real Madrid home football kit.',
    price: '2500.00',
    salePrice: '2200.00',
    leagueId: 1,
    jerseyCategoryId: 1,
    featured: true,
    published: true,
    newArrival: true,
    addToCartEnabled: true,
    buyNowEnabled: true,
    whatsappEnabled: true,
    variants: [{ sku: 'REAL-MADRID-S', size: 'S', stock: 10 }],
  }
  assert.equal(createProductSchema.safeParse(product).success, true)
})

test('product sale pricing stays below the regular price', () => {
  const product = {
    name: 'Match jersey',
    slug: 'match-jersey-sale',
    description: 'A test jersey description.',
    price: '1200.00',
    variants: [{ sku: 'MATCH-SALE-S', size: 'S', stock: 0 }],
  }
  assert.equal(createProductSchema.safeParse({ ...product, salePrice: '900.00' }).success, true)
  assert.equal(createProductSchema.safeParse({ ...product, price: '0.00' }).success, false)
  assert.equal(createProductSchema.safeParse({ ...product, salePrice: '0.00' }).success, false)
  assert.equal(createProductSchema.safeParse({ ...product, salePrice: '1200.00' }).success, false)
  assert.equal(createProductSchema.safeParse({ ...product, salePrice: '1300.00' }).success, false)
})

test('homepage slides require HTTPS imagery, same-site destinations and valid display timing', () => {
  const slide = {
    imageUrl: 'https://images.example.test/home.jpg',
    title: 'New season',
    subtitle: 'Find your colours.',
    ctaLabel: 'Shop now',
    destinationUrl: '/shop',
  }
  assert.equal(homepageSlideSchema.safeParse(slide).success, true)
  assert.equal(homepageSlideSchema.parse(slide).displayDurationSeconds, 5)
  assert.equal(homepageSlideSchema.safeParse({ ...slide, displayDurationSeconds: 1 }).success, false)
  assert.equal(homepageSlideSchema.safeParse({ ...slide, displayDurationSeconds: 31 }).success, false)
  assert.equal(homepageSlideSchema.safeParse({ ...slide, imageUrl: 'javascript:alert(1)' }).success, false)
  assert.equal(homepageSlideSchema.safeParse({ ...slide, destinationUrl: '//attacker.example' }).success, false)
  assert.equal(homepageSlideBatchSchema.safeParse([slide, { ...slide, title: 'Away kit' }]).success, true)
  assert.equal(homepageSlideBatchSchema.safeParse([]).success, false)
  assert.equal(homepageSlideBatchSchema.safeParse(Array.from({ length: 21 }, (_, index) => ({ ...slide, title: `Slide ${index}` }))).success, false)
})

test('product image format detection recognizes supported file signatures only', () => {
  assert.equal(detectImageFormat(Buffer.from([0xff, 0xd8, 0xff, 0x00])), 'jpg')
  assert.equal(detectImageFormat(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), 'png')
  assert.equal(detectImageFormat(Buffer.from('RIFFxxxxWEBP')), 'webp')
  assert.equal(detectImageFormat(Buffer.from('not an image')), null)
})

test('customer support requests validate fields and optional order references', () => {
  const request = {
    category: 'delivery',
    subject: 'Where is my order?',
    message: 'Could you please share the latest delivery update?',
  }
  assert.equal(supportRequestSchema.safeParse(request).success, true)
  assert.equal(supportRequestSchema.safeParse({ ...request, orderNumber: 'KC-2026-001' }).success, true)
  assert.equal(supportRequestSchema.safeParse({ ...request, category: 'refund' }).success, false)
  assert.equal(supportRequestSchema.safeParse({ ...request, message: 'Help' }).success, false)
  assert.equal(supportRequestSchema.safeParse({ ...request, orderNumber: '' }).success, false)
})

test('support chat location pins require complete valid coordinates', () => {
  assert.equal(supportMessageSchema.safeParse({ body: 'Here is my delivery location.', latitude: -1.5, longitude: 37.2 }).success, true)
  assert.equal(supportMessageSchema.safeParse({ body: 'Here is my delivery location.', latitude: -1.5 }).success, false)
  assert.equal(supportMessageSchema.safeParse({ body: 'Here is my delivery location.', latitude: 95, longitude: 37.2 }).success, false)
})

test('chat kit previews require secure imagery and a local product link', () => {
  const message = {
    body: 'I am interested in this kit.',
    productName: 'Manchester United Home Kit',
    productPrice: 8500,
    productImageUrl: 'https://cdn.example.com/manchester-home.jpg',
    productUrl: '/account/marketplace/products/manchester-united-home',
  }
  assert.equal(supportMessageSchema.safeParse(message).success, true)
  assert.equal(supportMessageSchema.safeParse({ ...message, productImageUrl: 'http://cdn.example.com/manchester-home.jpg' }).success, false)
  assert.equal(supportMessageSchema.safeParse({ ...message, productUrl: 'https://example.com/' }).success, false)
  assert.equal(supportMessageSchema.safeParse({ ...message, productPrice: -1 }).success, false)
})

test('admin support updates require a meaningful status or response', () => {
  assert.equal(supportUpdateSchema.safeParse({ status: 'in_progress' }).success, true)
  assert.equal(supportUpdateSchema.safeParse({ adminResponse: 'We are checking this for you.' }).success, true)
  assert.equal(supportUpdateSchema.safeParse({ adminResponse: null }).success, true)
  assert.equal(supportUpdateSchema.safeParse({ status: 'pending' }).success, false)
  assert.equal(supportUpdateSchema.safeParse({ adminResponse: '' }).success, false)
  assert.equal(supportUpdateSchema.safeParse({}).success, false)
})

test('admin notifications validate audience and same-site destinations', () => {
  const notification = { title: 'Delivery update', body: 'Your order is on the way.', audience: 'all' }
  assert.equal(adminNotificationSchema.safeParse(notification).success, true)
  assert.equal(adminNotificationSchema.safeParse({ ...notification, audience: 'customer', customerId: 12 }).success, true)
  assert.equal(adminNotificationSchema.safeParse({ ...notification, audience: 'customer' }).success, false)
  assert.equal(adminNotificationSchema.safeParse({ ...notification, customerId: 12 }).success, false)
  assert.equal(adminNotificationSchema.safeParse({ ...notification, href: '/account/orders/KC-2026-000001' }).success, true)
  assert.equal(adminNotificationSchema.safeParse({ ...notification, href: '//example.com' }).success, false)
  assert.equal(adminNotificationSchema.safeParse({ ...notification, href: 'https://example.com' }).success, false)
  assert.equal(adminNotificationSchema.safeParse({ ...notification, href: '/\\example.com' }).success, false)
})

test('duplicate MySQL and PostgreSQL key errors are detected through wrapped query errors', () => {
  const driverError = Object.assign(new Error('duplicate entry'), { code: 'ER_DUP_ENTRY', errno: 1062 })
  const queryError = Object.assign(new Error('database query failed'), { cause: driverError })
  assert.equal(isDuplicateKeyError(queryError), true)
  assert.equal(isDuplicateKeyError(Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' })), true)
  assert.equal(isDuplicateKeyError(new Error('connection unavailable')), false)
})

test('product reviews require a valid star rating and useful review text', () => {
  assert.equal(productReviewSchema.safeParse({ rating: 5, body: 'The fit and fabric are excellent.' }).success, true)
  assert.equal(productReviewSchema.safeParse({ rating: 6, body: 'The fit and fabric are excellent.' }).success, false)
  assert.equal(productReviewSchema.safeParse({ rating: 4, body: 'Too short' }).success, false)
})

test('product quantity cap applies across multiple selected sizes', () => {
  assert.equal(exceedsProductQuantityLimit([{ productId: 4, quantity: 2 }, { productId: 4, quantity: 3 }]), false)
  assert.equal(exceedsProductQuantityLimit([{ productId: 4, quantity: 3 }, { productId: 4, quantity: 3 }]), true)
  assert.equal(exceedsProductQuantityLimit([{ productId: 4, quantity: 4 }, { productId: 5, quantity: 4 }]), false)
})

test('temporary order numbers fit the database column', () => {
  const orderNumber = createTemporaryOrderNumber()
  assert.equal(orderNumber.length, 32)
  assert.match(orderNumber, /^pending-[a-f0-9]{24}$/)
})

test('M-Pesa Till settings accept valid digits and reject malformed numbers', () => {
  assert.equal(settingsSchema.safeParse({ mpesaTillName: 'KitCulture', mpesaTillNumber: '1234567' }).success, true)
  assert.equal(settingsSchema.safeParse({ mpesaTillNumber: '12-34567' }).success, false)
  assert.equal(settingsSchema.safeParse({ mpesaMobileNumber: '0712345678' }).success, true)
  assert.equal(settingsSchema.safeParse({ mpesaMobileNumber: '+254712345678' }).success, true)
  assert.equal(settingsSchema.safeParse({ mpesaMobileNumber: '07123' }).success, false)
})

test('M-Pesa verification normalizes Kenyan phones and Nairobi transaction times', () => {
  assert.equal(normalizeKenyanPhone('0712 345 678'), '254712345678')
  assert.equal(normalizeKenyanPhone('+254 712 345 678'), '254712345678')
  assert.equal(normalizeKenyanPhone('0612 345 678'), null)
  assert.equal(parseDarajaTimestamp('20261231235959')?.toISOString(), '2026-12-31T20:59:59.000Z')
  assert.equal(parseDarajaTimestamp('20260229010101'), null)
  assert.equal(parseDarajaTimestamp('bad-time'), null)
})

test('Daraja callback URL matches the mounted application route', () => {
  const token = 'a'.repeat(40)
  const expectedPath = `/api/v1${darajaCallbackRoute.replace(':token', token)}`
  const expected = `https://payments.example.org${expectedPath}`
  assert.equal(darajaCallbackRoute, '/orders/mpesa/callback/:token')
  assert.equal(buildDarajaCallbackUrl('https://payments.example.org', token), expected)
  assert.equal(buildDarajaCallbackUrl(expected, token), expected)
  assert.throws(() => buildDarajaCallbackUrl('https://payments.example.org/callback', token))
  assert.throws(() => buildDarajaCallbackUrl('http://payments.example.org', token))
})

test('Daraja callback tokens require an exact constant-time match', () => {
  const expectedToken = 'a'.repeat(40)
  assert.equal(matchesCallbackToken(expectedToken, expectedToken), true)
  assert.equal(matchesCallbackToken('b'.repeat(40), expectedToken), false)
  assert.equal(matchesCallbackToken('a'.repeat(39), expectedToken), false)
  assert.equal(matchesCallbackToken(expectedToken, undefined), false)
})

test('Daraja callback processing treats completed payment states as final', () => {
  assert.equal(isFinalDarajaPaymentStatus('succeeded'), true)
  assert.equal(isFinalDarajaPaymentStatus('failed'), true)
  assert.equal(isFinalDarajaPaymentStatus('cancelled'), true)
  assert.equal(isFinalDarajaPaymentStatus('expired'), true)
  assert.equal(isFinalDarajaPaymentStatus('requires_review'), true)
  assert.equal(isFinalDarajaPaymentStatus('pending'), false)
  assert.equal(isFinalDarajaPaymentStatus('initiated'), false)
})

test('Daraja payment amount validation requires matching KES amounts', () => {
  assert.equal(isValidDarajaPaymentAmount('KES', 1250, '1250.00', '1250.00'), true)
  assert.equal(isValidDarajaPaymentAmount('USD', 1250, '1250.00', '1250.00'), false)
  assert.equal(isValidDarajaPaymentAmount('KES', 1249, '1250.00', '1250.00'), false)
  assert.equal(isValidDarajaPaymentAmount('KES', 1250, '1249.00', '1250.00'), false)
})

test('successful STK verification requires matching order, amount, payer, and time', () => {
  const valid = {
    orderStatus: 'pending_payment',
    currency: 'KES',
    callbackAmount: 1250,
    paymentAmount: '1250.00',
    orderTotal: '1250.00',
    callbackPhone: '254712345678',
    payerPhone: '254712345678',
    transactionAt: new Date('2026-10-23T07:00:00.000Z'),
    paymentCreatedAt: new Date('2026-10-23T06:59:00.000Z'),
    now: new Date('2026-10-23T07:01:00.000Z'),
  }
  assert.equal(canVerifySuccessfulStkPayment(valid), true)
  assert.equal(canVerifySuccessfulStkPayment({ ...valid, orderStatus: 'cancelled' }), false)
  assert.equal(canVerifySuccessfulStkPayment({ ...valid, currency: 'USD' }), false)
  assert.equal(canVerifySuccessfulStkPayment({ ...valid, callbackAmount: 1249 }), false)
  assert.equal(canVerifySuccessfulStkPayment({ ...valid, payerPhone: '254711111111' }), false)
  assert.equal(canVerifySuccessfulStkPayment({ ...valid, transactionAt: new Date('2026-10-23T05:00:00.000Z') }), false)
})

test('order status transitions allow Pay on Delivery and reject invalid jumps', () => {
  assert.equal(canTransitionOrderStatus('pending_payment', 'processing', 'pay_on_delivery'), true)
  assert.equal(canTransitionOrderStatus('pending_payment', 'processing', 'mpesa'), false)
  assert.equal(canTransitionOrderStatus('paid', 'processing', 'mpesa'), true)
  assert.equal(canTransitionOrderStatus('processing', 'dispatched', 'pay_on_delivery'), true)
  assert.equal(canTransitionOrderStatus('pending_payment', 'delivered', 'pay_on_delivery'), false)
  assert.equal(canTransitionOrderStatus('delivered', 'cancelled', 'pay_on_delivery'), false)
})

test('production honors an explicit Daraja environment and never silently selects sandbox', () => {
  assert.equal(resolveDarajaEnvironment('development'), 'sandbox')
  assert.equal(resolveDarajaEnvironment('test'), 'sandbox')
  assert.equal(resolveDarajaEnvironment('production'), undefined)
  assert.equal(resolveDarajaEnvironment('production', 'sandbox'), 'sandbox')
  assert.equal(resolveDarajaEnvironment('production', 'production'), 'production')
})

test('production Daraja configuration fails closed when credentials or live settings are missing', () => {
  assert.deepEqual(productionDarajaConfigurationErrors({ NODE_ENV: 'development' }), [])
  const missing = productionDarajaConfigurationErrors({ NODE_ENV: 'production' })
  assert.ok(missing.includes('MPESA_ENV or DARAJA_ENV must be production'))
  assert.ok(missing.includes('MPESA_CONSUMER_KEY or DARAJA_CONSUMER_KEY is required'))
  assert.ok(missing.includes('MPESA_CONSUMER_SECRET or DARAJA_CONSUMER_SECRET is required'))
  assert.ok(missing.includes('MPESA_PASSKEY or DARAJA_PASSKEY is required'))
  assert.ok(missing.includes('MPESA_TRANSACTION_TYPE or DARAJA_TRANSACTION_TYPE is required'))
  assert.ok(missing.includes('MPESA_SHORTCODE or DARAJA_SHORTCODE is required'))
  assert.ok(missing.includes('MPESA_CALLBACK_TOKEN or DARAJA_CALLBACK_TOKEN is required'))
  assert.ok(missing.includes('MPESA_CALLBACK_URL, DARAJA_CALLBACK_BASE_URL, or APP_URL is required'))
})

test('production Daraja configuration requires a public HTTPS callback matching the token route', () => {
  const token = 'a'.repeat(40)
  const complete = {
    NODE_ENV: 'production',
    DARAJA_ENV: 'production' as const,
    DARAJA_CONSUMER_KEY: 'test-consumer-key',
    DARAJA_CONSUMER_SECRET: 'test-consumer-secret',
    DARAJA_PASSKEY: 'test-passkey',
    DARAJA_TRANSACTION_TYPE: 'CustomerPayBillOnline' as const,
    DARAJA_SHORTCODE: '600001',
    DARAJA_CALLBACK_BASE_URL: 'https://payments.kitculture.co.ke',
    DARAJA_CALLBACK_TOKEN: token,
  }
  assert.deepEqual(productionDarajaConfigurationErrors(complete), [])
  assert.ok(productionDarajaConfigurationErrors({ ...complete, DARAJA_ENV: 'sandbox' }).includes('MPESA_ENV or DARAJA_ENV must be production'))
  assert.ok(productionDarajaConfigurationErrors({ ...complete, DARAJA_CALLBACK_BASE_URL: 'http://payments.kitculture.co.ke' }).some((error) => error.includes('public HTTPS')))
  assert.ok(productionDarajaConfigurationErrors({ ...complete, MPESA_CALLBACK_URL: 'https://payments.kitculture.co.ke/wrong-path' }).some((error) => error.includes('public HTTPS')))
})

test('sandbox uses its Daraja shortcode instead of the production Till setting', () => {
  assert.deepEqual(resolveDarajaShortcodes('sandbox', 'CustomerPayBillOnline', '174379', '4682146'), { businessShortcode: '174379', partyB: '174379' })
  assert.deepEqual(resolveDarajaShortcodes('sandbox', 'CustomerPayBillOnline', undefined, '4682146'), { businessShortcode: '', partyB: '' })
})

test('production keeps business shortcode separate from receiving Till', () => {
  assert.deepEqual(resolveDarajaShortcodes('production', 'CustomerBuyGoodsOnline', '600001', '4682146'), { businessShortcode: '600001', partyB: '4682146' })
  assert.deepEqual(resolveDarajaShortcodes('production', 'CustomerBuyGoodsOnline', '600001', undefined), { businessShortcode: '600001', partyB: '' })
  assert.deepEqual(resolveDarajaShortcodes('production', 'CustomerPayBillOnline', '600001', '4682146'), { businessShortcode: '600001', partyB: '600001' })
})

test('Daraja accepts supported Kenyan payer phone formats and rejects malformed numbers', () => {
  for (const phone of ['0712345678', '0112345678', '+254712345678', '254112345678']) {
    assert.ok(normalizeKenyanPhone(phone), phone)
  }
  for (const phone of ['0612345678', '254612345678', '071234567', '07123456789', '07abc1234567', '07+12345678']) {
    assert.equal(normalizeKenyanPhone(phone), null, phone)
  }
})

const mockDarajaConfiguration = {
  DARAJA_ENV: 'sandbox' as const,
  DARAJA_CONSUMER_KEY: 'test-consumer-key',
  DARAJA_CONSUMER_SECRET: 'test-consumer-secret',
  DARAJA_PASSKEY: 'test-passkey',
  DARAJA_CALLBACK_BASE_URL: 'https://payments.example.test',
  DARAJA_CALLBACK_TOKEN: 'a'.repeat(40),
  DARAJA_TRANSACTION_TYPE: 'CustomerBuyGoodsOnline' as const,
  MPESA_ACCOUNT_REFERENCE: 'KitCulture',
  MPESA_TRANSACTION_DESC: 'Jersey Purchase',
}

test('STK Push uses the business shortcode for password and PartyB for the receiving Till', async () => {
  const requests: { url: string; init?: RequestInit }[] = []
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input)
    requests.push({ url, init })
    return url.includes('/oauth/')
      ? new Response(JSON.stringify({ access_token: 'mock-access-token', expires_in: 3600 }), { status: 200 })
      : new Response(JSON.stringify({ ResponseCode: '0', MerchantRequestID: 'merchant-id', CheckoutRequestID: 'checkout-id', CustomerMessage: 'Prompt sent' }), { status: 200 })
  }

  const productionConfiguration = { ...mockDarajaConfiguration, DARAJA_ENV: 'production' as const }
  const result = await initiateStkPush({ businessShortcode: '600001', partyB: '4682146', phone: '254712345678', amount: 1250, accountReference: 'KC-2026-000001' }, {
    configuration: productionConfiguration,
    fetcher,
    now: new Date('2026-10-23T07:00:00.000Z'),
  })
  const body = JSON.parse(String(requests[1]?.init?.body)) as Record<string, unknown>
  assert.equal(requests[0]?.url, 'https://api.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials')
  assert.equal(requests[1]?.url, 'https://api.safaricom.co.ke/mpesa/stkpush/v1/processrequest')
  assert.equal(body.BusinessShortCode, '600001')
  assert.equal(body.PartyB, '4682146')
  assert.equal(body.Timestamp, '20261023100000')
  assert.equal(body.Password, Buffer.from(`600001test-passkey${body.Timestamp}`).toString('base64'))
  assert.equal(body.TransactionType, 'CustomerBuyGoodsOnline')
  assert.equal(body.AccountReference, 'KitCulture')
  assert.equal(body.TransactionDesc, 'Jersey Purcha')
  assert.equal(body.Amount, 1250)
  assert.equal(body.PartyA, '254712345678')
  assert.equal(body.PhoneNumber, '254712345678')
  assert.equal(body.CallBackURL, `https://payments.example.test/api/v1${darajaCallbackRoute.replace(':token', mockDarajaConfiguration.DARAJA_CALLBACK_TOKEN)}`)
  assert.equal(result.checkoutRequestId, 'checkout-id')
})

test('Sandbox STK Push uses the 174379 PayBill merchant configuration', async () => {
  const requests: { url: string; init?: RequestInit }[] = []
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input)
    requests.push({ url, init })
    return url.includes('/oauth/')
      ? new Response(JSON.stringify({ access_token: 'mock-access-token', expires_in: 3600 }), { status: 200 })
      : new Response(JSON.stringify({ ResponseCode: '0', MerchantRequestID: 'sandbox-merchant', CheckoutRequestID: 'sandbox-checkout' }), { status: 200 })
  }
  const result = await initiateStkPush({ businessShortcode: '174379', partyB: '174379', phone: '254712345678', amount: 1200, accountReference: 'KC-2026-000001' }, {
    configuration: { ...mockDarajaConfiguration, DARAJA_ENV: 'sandbox', DARAJA_TRANSACTION_TYPE: 'CustomerPayBillOnline' },
    fetcher,
    now: new Date('2026-10-23T07:00:00.000Z'),
  })
  const body = JSON.parse(String(requests[1]?.init?.body)) as Record<string, unknown>
  assert.equal(requests[0]?.url, 'https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials')
  assert.equal(requests[1]?.url, 'https://sandbox.safaricom.co.ke/mpesa/stkpush/v1/processrequest')
  assert.equal(body.BusinessShortCode, '174379')
  assert.equal(body.PartyB, '174379')
  assert.equal(body.TransactionType, 'CustomerPayBillOnline')
  assert.equal(body.PartyA, '254712345678')
  assert.equal(body.PhoneNumber, '254712345678')
  assert.equal(body.Amount, 1200)
  assert.equal(result.checkoutRequestId, 'sandbox-checkout')
  assert.equal(result.customerMessage, 'M-PESA request accepted. Payment is pending until verified confirmation.')
})

test('missing Daraja credentials fail before any provider request', async () => {
  let fetchCalled = false
  const fetcher: typeof fetch = async () => { fetchCalled = true; return new Response('{}') }
  await assert.rejects(
    initiateStkPush({ businessShortcode: '174379', partyB: '174379', phone: '254712345678', amount: 1200, accountReference: 'KC-1' }, {
      configuration: { ...mockDarajaConfiguration, DARAJA_CONSUMER_KEY: undefined },
      fetcher,
    }),
    (error: unknown) => error instanceof DarajaRequestError && error.stage === 'oauth' && error.outcome === 'not_submitted',
  )
  assert.equal(fetchCalled, false)
})

test('invalid Daraja credentials fail safely at OAuth', async () => {
  const fetcher: typeof fetch = async () => new Response(JSON.stringify({ errorCode: 'invalid_client' }), { status: 401 })
  await assert.rejects(
    initiateStkPush({ businessShortcode: '174379', partyB: '174379', phone: '254712345678', amount: 1200, accountReference: 'KC-1' }, { configuration: { ...mockDarajaConfiguration, DARAJA_CONSUMER_KEY: 'invalid-test-consumer-key' }, fetcher }),
    (error: unknown) => error instanceof DarajaRequestError && error.stage === 'oauth' && error.outcome === 'not_submitted' && error.httpStatus === 401,
  )
})

test('Safaricom HTTP 400 rejection preserves safe provider diagnostics', async () => {
  let calls = 0
  const fetcher: typeof fetch = async () => {
    calls += 1
    return calls === 1
      ? new Response(JSON.stringify({ access_token: 'mock-access-token', expires_in: 3600 }), { status: 200 })
      : new Response(JSON.stringify({ errorCode: '400.002.02', errorMessage: 'Invalid transaction type', requestId: 'sandbox-request-400' }), { status: 400 })
  }
  await assert.rejects(
    initiateStkPush({ businessShortcode: '600001', partyB: '4682146', phone: '254712345678', amount: 1200, accountReference: 'KC-1' }, {
      configuration: { ...mockDarajaConfiguration, DARAJA_ENV: 'production', DARAJA_CONSUMER_KEY: 'http-400-test-consumer-key' },
      fetcher,
    }),
    (error: unknown) => error instanceof DarajaRequestError
      && error.stage === 'stk_push'
      && error.outcome === 'rejected'
      && error.providerCode === '400.002.02'
      && error.providerMessage === 'Invalid transaction type'
      && error.providerRequestId === 'sandbox-request-400'
      && error.httpStatus === 400
      && typeof error.durationMs === 'number',
  )
  assert.equal(calls, 2)
})

test('Safaricom HTTP 502 remains an unknown outcome and must not be retried automatically', async () => {
  let calls = 0
  const fetcher: typeof fetch = async () => {
    calls += 1
    return calls === 1
      ? new Response(JSON.stringify({ access_token: 'mock-access-token', expires_in: 3600 }), { status: 200 })
      : new Response(JSON.stringify({ errorCode: 'GatewayError' }), { status: 502 })
  }
  await assert.rejects(
    initiateStkPush({ businessShortcode: '600001', partyB: '4682146', phone: '254712345678', amount: 1200, accountReference: 'KC-1' }, {
      configuration: { ...mockDarajaConfiguration, DARAJA_ENV: 'production', DARAJA_CONSUMER_KEY: 'http-502-test-consumer-key' },
      fetcher,
    }),
    (error: unknown) => error instanceof DarajaRequestError
      && error.stage === 'stk_push'
      && error.outcome === 'unknown'
      && error.httpStatus === 502,
  )
  assert.equal(calls, 2)
})

test('STK Push provider rejection is safe to retry', async () => {
  const fetcher: typeof fetch = async (input) => String(input).includes('/oauth/')
    ? new Response(JSON.stringify({ access_token: 'mock-access-token', expires_in: 3600 }), { status: 200 })
    : new Response(JSON.stringify({ ResponseCode: '1', ResponseDescription: 'Rejected' }), { status: 200 })
  await assert.rejects(
    initiateStkPush({ businessShortcode: '174379', partyB: '174379', phone: '254712345678', amount: 1200, accountReference: 'KC-1' }, {
      configuration: { ...mockDarajaConfiguration, DARAJA_CONSUMER_KEY: 'rejected-test-consumer-key' },
      fetcher,
    }),
    (error: unknown) => error instanceof DarajaRequestError && error.stage === 'stk_push' && error.outcome === 'rejected',
  )
})

test('ambiguous STK timeout is not classified as a safe retry', async () => {
  let calls = 0
  const fetcher: typeof fetch = async () => {
    calls += 1
    if (calls === 1) return new Response(JSON.stringify({ access_token: 'mock-access-token', expires_in: 3600 }), { status: 200 })
    throw new TypeError('network timeout')
  }
  await assert.rejects(
    initiateStkPush({ businessShortcode: '174379', partyB: '174379', phone: '254712345678', amount: 1200, accountReference: 'KC-1' }, { configuration: { ...mockDarajaConfiguration, DARAJA_CONSUMER_KEY: 'timeout-test-consumer-key' }, fetcher }),
    (error: unknown) => error instanceof DarajaRequestError && error.stage === 'stk_push' && error.outcome === 'unknown',
  )
})

test('callback parser validates required identifiers and maps cancellation and expiry', () => {
  const parsed = parseStkCallback({ Body: { stkCallback: {
    CheckoutRequestID: 'checkout-id', MerchantRequestID: 'merchant-id', ResultCode: 0, ResultDesc: 'Success',
    CallbackMetadata: { Item: [{ Name: 'Amount', Value: 1250 }, { Name: 'MpesaReceiptNumber', Value: 'QWE123' }] },
  } } })
  assert.equal(parsed?.resultCode, 0)
  assert.equal(parsed?.metadata.MpesaReceiptNumber, 'QWE123')
  assert.equal(parseStkCallback({ Body: { stkCallback: { ResultCode: 0 } } }), null)
  assert.equal(parseStkCallback({ Body: { stkCallback: { CheckoutRequestID: 'c', MerchantRequestID: 'm', ResultCode: null } } }), null)
  assert.equal(callbackFailureStatus(1032), 'cancelled')
  assert.equal(callbackFailureStatus(1037), 'expired')
  assert.equal(callbackFailureStatus(1), 'failed')
})

test('development defaults to Sandbox PayBill and production requires explicit transaction type', () => {
  assert.equal(resolveDarajaTransactionType('development'), 'CustomerPayBillOnline')
  assert.equal(resolveDarajaTransactionType('production'), undefined)
  assert.equal(resolveDarajaTransactionType('production', 'CustomerPayBillOnline'), 'CustomerPayBillOnline')
})

test('administrator sessions use a 10-minute idle timeout', () => {
  assert.equal(adminIdleTimeoutMs, 10 * 60_000)
})

test('administrator signup requires an exact configured setup secret', () => {
  const configuredSecret = 'render-generated-admin-setup-secret-0123456789'
  assert.equal(matchesAdminSignupSecret(configuredSecret, configuredSecret), true)
  assert.equal(matchesAdminSignupSecret(`${configuredSecret}x`, configuredSecret), false)
  assert.equal(matchesAdminSignupSecret(configuredSecret, undefined), false)
})

test('administrator login uses email and password without the signup secret', () => {
  const credentials = { email: 'admin@example.com', password: 'test-password' }
  assert.equal(adminLoginSchema.safeParse(credentials).success, true)
  assert.equal(adminLoginSchema.safeParse({ ...credentials, password: '' }).success, false)
})

test('quick product ratings validate stars and combine with written reviews', () => {
  assert.equal(quickProductRatingSchema.safeParse({ rating: 5, visitorId: '550e8400-e29b-41d4-a716-446655440000' }).success, true)
  assert.equal(quickProductRatingSchema.safeParse({ rating: 0, visitorId: '550e8400-e29b-41d4-a716-446655440000' }).success, false)
  assert.deepEqual(combinedRating(4, 2, 3, 2), { ratingAverage: 3.5, reviewCount: 4 })
  assert.deepEqual(combinedRating(null, 0, null, 0), { ratingAverage: 0, reviewCount: 0 })
})

test('operations missing-table failures identify incomplete schema without exposing SQL', () => {
  const failure = classifyOperationsDatabaseFailure(Object.assign(
    new Error("Table 'railway.operations_users' doesn't exist; mysql://user:secret@db.example/railway"),
    { code: 'ER_NO_SUCH_TABLE' },
  ))
  assert.equal(failure?.status, 503)
  assert.equal(failure?.code, 'OPERATIONS_SCHEMA_UNAVAILABLE')
  assert.match(failure?.message ?? '', /schema is incomplete/)
  assert.ok(failure?.diagnostics.errors.every(({ message }) => !message.includes('secret')))
})

test('operations connection failures use a separate safe diagnostic code', () => {
  const failure = classifyOperationsDatabaseFailure(Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:3306'), { code: 'ECONNREFUSED' }))
  assert.equal(failure?.status, 503)
  assert.equal(failure?.code, 'OPERATIONS_DATABASE_UNAVAILABLE')
})

test('operations database probe reports a successful connection', async () => {
  const result = await probeDatabase({ query: async () => [[{ ok: 1 }]] }, 'admin')
  assert.equal(result.name, 'admin')
  assert.equal(result.status, 'healthy')
  assert.equal(typeof result.latencyMs, 'number')
})

test('password verification compares unknown accounts against a dummy bcrypt hash', async () => {
  const { hash } = await import('bcryptjs')
  const passwordHash = await hash('correct-test-passphrase', 4)
  assert.equal(await verifyPassword('correct-test-passphrase', passwordHash), true)
  assert.equal(await verifyPassword('wrong-test-passphrase', passwordHash), false)
  assert.equal(await verifyPassword('wrong-test-passphrase', undefined), false)
})

test('IT roles follow least privilege and viewer access is read-only overview', () => {
  assert.equal(hasItPermission('super_admin', 'security.read'), true)
  assert.equal(hasItPermission('security_analyst', 'security.read'), true)
  assert.equal(hasItPermission('security_analyst', 'database.read'), false)
  assert.equal(hasItPermission('database_admin', 'database.read'), true)
  assert.equal(hasItPermission('database_admin', 'infrastructure.read'), false)
  assert.equal(hasItPermission('infrastructure_admin', 'infrastructure.read'), true)
  assert.equal(hasItPermission('it_support', 'incidents.write'), true)
  assert.equal(hasItPermission('it_support', 'audit.read'), false)
  assert.equal(hasItPermission('viewer', 'overview.read'), true)
  assert.equal(hasItPermission('viewer', 'incidents.write'), false)
})

test('Chief Security Operator receives security operations without administrator role management', () => {
  assert.equal(hasItPermission('chief_security_operator', 'security.firewall.manage'), true)
  assert.equal(hasItPermission('chief_security_operator', 'security.overview'), true)
  assert.equal(hasItPermission('chief_security_operator', 'payments.reconciliation.manage'), true)
  assert.equal(hasItPermission('chief_security_operator', 'dependencies.scan'), true)
  assert.equal(hasOperationsRoutePermission('chief_security_operator', 'GET', '/security/scans'), true)
  assert.equal(hasOperationsRoutePermission('chief_security_operator', 'GET', '/incidents'), true)
  assert.equal(operationsPermissionForRoute('PUT', '/security/schedule'), 'dependencies.manage')
  assert.equal(hasOperationsRoutePermission('chief_security_operator', 'PUT', '/security/schedule'), true)
  assert.equal(operationsPermissionForRoute('GET', '/payments'), 'payments.operations.read')
  assert.equal(operationsPermissionForRoute('PATCH', '/payments/1'), null)
  assert.equal(operationsPermissionForRoute('POST', '/events'), null)
  assert.equal(operationsPermissionForRoute('DELETE', '/security/configuration'), null)
  assert.equal(hasOperationsRoutePermission('chief_security_operator', 'GET', '/payments'), true)
  assert.equal(hasOperationsRoutePermission('security_analyst', 'GET', '/payments'), false)
  assert.equal(hasOperationsRoutePermission('security_analyst', 'PUT', '/security/schedule'), false)
  assert.equal(hasOperationsRoutePermission('chief_security_operator', 'GET', '/operators'), false)
  assert.equal(hasItPermission('security_analyst', 'security.firewall.manage'), false)
})

test('Operations API routes enforce their least-privilege permission map', () => {
  assert.equal(operationsPermissionForRoute('GET', '/overview'), 'overview.read')
  assert.equal(operationsPermissionForRoute('GET', '/database-performance'), 'database.read')
  assert.equal(operationsPermissionForRoute('POST', '/security/scans'), 'security.scan')
  assert.equal(operationsPermissionForRoute('PATCH', '/security/findings/scan-1/status'), 'security.findings.write')
  assert.equal(operationsPermissionForRoute('GET', '/unreviewed-route'), null)
  assert.equal(hasOperationsRoutePermission('viewer', 'GET', '/overview'), true)
  assert.equal(hasOperationsRoutePermission('viewer', 'GET', '/incidents'), false)
  assert.equal(hasOperationsRoutePermission('security_analyst', 'GET', '/security/scans'), true)
  assert.equal(hasOperationsRoutePermission('security_analyst', 'GET', '/database-performance'), false)
  assert.equal(hasOperationsRoutePermission('database_admin', 'GET', '/database-performance'), true)
  assert.equal(hasOperationsRoutePermission('database_admin', 'POST', '/security/scans'), false)
  assert.equal(hasOperationsRoutePermission('viewer', 'GET', '/operators'), false)
  assert.equal(hasOperationsRoutePermission('super_admin', 'GET', '/operators'), true)
  const protectedRoutes = [
    ['GET', '/me'], ['GET', '/operators'], ['GET', '/permissions'], ['PATCH', '/permissions/users/1/role'],
    ['GET', '/telemetry'], ['GET', '/detections'], ['GET', '/workers'], ['GET', '/health'],
    ['GET', '/events'], ['GET', '/alerts'], ['PATCH', '/alerts/1'], ['GET', '/metrics'],
    ['GET', '/database-performance'], ['GET', '/database-performance/events'], ['GET', '/runtime-performance'],
    ['GET', '/provider-performance'], ['GET', '/overview'], ['GET', '/incidents'], ['POST', '/incidents'],
    ['GET', '/incidents/1/events'], ['POST', '/incidents/1/events'], ['GET', '/audit'],
    ['GET', '/security/overview'], ['GET', '/security/scanners'], ['GET', '/security/scans'],
    ['GET', '/security/waf'],
    ['GET', '/security/sbom'],
    ['GET', '/security/notifications/status'],
    ['GET', '/security/scans/scan-1'], ['POST', '/security/scans'], ['POST', '/security/scans/scan-1/cancel'],
    ['GET', '/security/findings'], ['PATCH', '/security/findings/finding-1/status'], ['GET', '/security/reports'],
  ] as const
  for (const [method, path] of protectedRoutes) assert.notEqual(operationsPermissionForRoute(method, path), null, `${method} ${path}`)
})

test('checkout support records preserve an omitted delivery pin as null coordinates', () => {
  assert.deepEqual(supportLocationFields({}), { latitude: null, longitude: null, label: 'not shared' })
  assert.deepEqual(supportLocationFields({ latitude: -1.2864, longitude: 36.8172 }), {
    latitude: '-1.2864',
    longitude: '36.8172',
    label: '-1.2864, 36.8172',
  })
})

test('Operations identity bridge accepts active verified IT and Super Admin accounts', () => {
  assert.equal(operationsRoleForIdentityBridge('it_admin'), 'chief_security_operator')
  assert.equal(operationsRoleForIdentityBridge('super_admin'), 'super_admin')
  assert.equal(operationsRoleForIdentityBridge('sales_admin'), null)
  assert.equal(canUseOperationsIdentityBridge('chief_security_operator', 'active', true), true)
  assert.equal(canUseOperationsIdentityBridge('super_admin', 'active', true), true)
  assert.equal(canUseOperationsIdentityBridge('security_analyst', 'active', true), false)
  assert.equal(canUseOperationsIdentityBridge('chief_security_operator', 'suspended', true), false)
  assert.equal(canUseOperationsIdentityBridge('chief_security_operator', 'pending', true), false)
  assert.equal(canUseOperationsIdentityBridge('chief_security_operator', 'rejected', true), false)
  assert.equal(canUseOperationsIdentityBridge('chief_security_operator', 'active', false), false)
  assert.equal(canUseOperationsIdentityBridge(null, 'active', true), false)
})

test('Operations audit attribution preserves central identity and source session for bridged actions', () => {
  const bridgedActor = { id: 21, adminUserId: 7, adminSessionId: 301, email: 'security@example.test', fullName: 'Security Operator', role: 'chief_security_operator' as const }
  assert.deepEqual(operationsAuditIdentity(bridgedActor), {
    actorAdminUserId: 7,
    actorOperationsUserId: 21,
    actorType: 'admin',
  })
  assert.deepEqual(JSON.parse(operationsAuditDetails(bridgedActor, { action: 'incident.created' })!), {
    sourceSessionId: 301,
    details: { action: 'incident.created' },
  })

  const legacyActor = { id: 22, email: 'legacy@example.test', fullName: 'Legacy Operator', role: 'viewer' as const }
  assert.deepEqual(operationsAuditIdentity(legacyActor), {
    actorAdminUserId: null,
    actorOperationsUserId: 22,
    actorType: 'operations_user',
  })
  assert.equal(operationsAuditDetails(legacyActor, { action: 'incident.created' }), '{"action":"incident.created"}')
})

test('Operations identity linking rejects ambiguous email and central-account matches', () => {
  assert.equal(hasOperationsIdentityConflict([], 7, 'security@example.test'), false)
  assert.equal(hasOperationsIdentityConflict([{ email: 'legacy@example.test', adminUserId: null, disabledAt: null }], 7, 'security@example.test'), true)
  assert.equal(hasOperationsIdentityConflict([{ email: 'security@example.test', adminUserId: null, disabledAt: null }], 7, 'security@example.test'), false)
  assert.equal(hasOperationsIdentityConflict([{ email: 'security@example.test', adminUserId: null, disabledAt: new Date() }], 7, 'security@example.test'), true)
  assert.equal(hasOperationsIdentityConflict([{ email: 'old@example.test', adminUserId: 7, disabledAt: null }], 7, 'security@example.test'), true)
  assert.equal(hasOperationsIdentityConflict([{ email: 'security@example.test', adminUserId: 7, disabledAt: null }], 7, 'security@example.test'), false)
  assert.equal(hasOperationsIdentityConflict([
    { email: 'security@example.test', adminUserId: null, disabledAt: null },
    { email: 'old@example.test', adminUserId: 7, disabledAt: null },
  ], 7, 'security@example.test'), true)
})