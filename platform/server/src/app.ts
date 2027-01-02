import { randomUUID } from 'node:crypto'
import compression from 'compression'
import cors from 'cors'
import express, { type ErrorRequestHandler } from 'express'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import helmet from 'helmet'
import type { Pool } from 'pg'
import { marketplaceDatabaseConnectionState, pool } from './database/connection.js'
import { databaseErrorResponseCode, isMarketplaceDatabaseUnavailable } from './database/diagnostics.js'
import { getMarketplaceEmailProviderStatus } from './modules/email/service.js'
import { getKitzAdminServiceStatus, marketplaceAdminRouter } from './modules/admin/marketplace-auth.js'
import { marketplaceAdminDataRouter } from './modules/admin/marketplace-routes.js'
import { marketplaceSecurityFeedRouter } from './modules/admin/marketplace-security-feed.js'
import { marketplaceSellerPasswordRecoveryRouter } from './modules/marketplace/seller-password-recovery.js'
import { marketplaceSellerAuthRouter, marketplaceSellerDataRouter } from './modules/marketplace/seller-portal.js'
import { rentalSellerRouter } from './modules/marketplace/rental-seller.js'
import { submissionRouter } from './modules/marketplace/submission.js'
import { marketplaceRouter } from './modules/marketplace/routes.js'
import { matrixPlatformAuthRouter, matrixPlatformDataRouter, matrixRouterProvisionRouter } from './modules/matrix-platform.js'
import { paymentRouter } from './modules/payments/routes.js'
import { rentalAdminRouter, rentalApplicationRouter } from './modules/marketplace/rental-applications.js'
import { safeWorkerError, workerHealthSnapshot } from './workers/health.js'
import { createSecurityRateLimiter, isRateLimitStorageUnavailable } from './security/distributed-rate-limit.js'
import { publicSeoRouter, renderMarketHubDocument, resolveMarketHubRouteMetadata } from './modules/public-seo.js'

export const app = express()
export default app
app.disable('x-powered-by')
app.set('trust proxy', 1)
app.use((request, response, next) => {
  if (request.hostname.toLowerCase() === 'www.matrixx.co.ke' && ['GET', 'HEAD'].includes(request.method)) {
    response.redirect(301, `https://matrixx.co.ke${request.originalUrl}`)
    return
  }
  next()
})
const publicPlatformOrigin = (() => {
  const deploymentOrigin = process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL.replace(/^https?:\/\//, '')}` : 'https://matrixx.co.ke'
  try { return new URL(process.env.PLATFORM_ORIGIN || deploymentOrigin).origin } catch { return 'https://matrixx.co.ke' }
})()
const marketHubControlPlaneOrigin = (() => {
  try { return process.env.KITCULTURE_MARKETPLACE_AUTH_URL ? new URL(process.env.KITCULTURE_MARKETPLACE_AUTH_URL).origin : null } catch { return null }
})()
const contentSecurityOrigins = [...new Set([publicPlatformOrigin, marketHubControlPlaneOrigin].filter((origin): origin is string => Boolean(origin)))]
app.use(helmet({ contentSecurityPolicy: { directives: {
  connectSrc: ["'self'", ...contentSecurityOrigins],
  frameAncestors: ["'self'", ...contentSecurityOrigins],
  imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
} }, frameguard: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }))
app.use((_request, response, next) => {
  response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self), usb=()')
  next()
})
app.use(compression())
const platformOrigin = process.env.PLATFORM_ORIGIN || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL.replace(/^https?:\/\//, '')}` : 'http://127.0.0.1:5178')
const allowedOrigins = new Set([platformOrigin, 'https://matrixx.co.ke', 'https://www.matrixx.co.ke'])
for (const additionalOrigin of (process.env.PLATFORM_ALLOWED_ORIGINS ?? '').split(',').map((value) => value.trim()).filter(Boolean)) {
  allowedOrigins.add(additionalOrigin)
}
if (process.env.NODE_ENV !== 'production') {
  for (const host of ['127.0.0.1', 'localhost']) for (const port of [5173, 5174, 5178, 5180]) allowedOrigins.add(`http://${host}:${port}`)
}
app.use(cors({ origin: (origin, callback) => callback(null, !origin || allowedOrigins.has(origin)), credentials: true, methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'] }))
app.use((request, response, next) => {
  const requestId = randomUUID()
  const requestPath = request.path
  response.locals.requestId = requestId
  response.setHeader('X-Request-Id', requestId)
  response.on('finish', () => {
    if (!requestPath.startsWith('/api/')) return
    const callback = /^\/api\/v1\/marketplace\/payments\/callback(?:\/|$)/.test(requestPath)
    const fileUpload = ['POST', 'PATCH'].includes(request.method) && /\/(?:images|videos)(?:\/|$)/.test(requestPath)
    const status = response.statusCode
    if (![401, 403, 404, 413, 429].includes(status) && !(fileUpload && status >= 400) && !(callback && status >= 400)) return
    const category = callback ? 'payment.callback.rejected'
      : fileUpload ? 'file_upload.rejected'
        : status === 401 ? 'auth.failed'
          : status === 403 ? 'authorization.denied'
            : status === 429 ? 'rate_limit.exceeded'
              : status === 413 ? 'request.payload_rejected' : 'api.route_not_found'
    const adminId = response.locals.marketplaceAdmin?.id
    console.warn(JSON.stringify({
      timestamp: new Date().toISOString(),
      category,
      requestId,
      method: request.method,
      routeGroup: callback ? 'payment.callback' : requestPath.startsWith('/api/v1/admin/') ? 'admin' : 'public_api',
      ...(typeof adminId === 'number' || typeof adminId === 'string' ? { userId: String(adminId) } : {}),
      severity: status >= 500 ? 'error' : 'warning',
      outcome: 'rejected',
      status,
    }))
  })
  next()
})
app.use(express.json({ limit: '100kb', strict: true }))
app.use((request, response, next) => {
  if (!['POST', 'PATCH', 'DELETE'].includes(request.method)) return next()
  if (request.path.startsWith('/api/v1/marketplace/payments/callback/')) return next()
  const connectorBootstrap = request.path === '/api/v1/matrix/connector/bootstrap'
    && Boolean(request.get('x-matrix-pairing-code'))
  const connectorRequest = request.path.startsWith('/api/v1/matrix/connector/')
    && Boolean(request.get('x-matrix-agent-id'))
    && (Boolean(request.get('x-matrix-agent-token')) || Boolean(request.get('x-matrix-pairing-code')))
  const matrixDesktopAuth = request.path.startsWith('/api/v1/matrix/auth/')
    && request.get('x-matrix-client') === 'matrix-network-connector'
  const routerProvisionRequest = request.path === '/api/router/heartbeat'
    || /^\/api\/router\/provision\/[^/]+\/complete$/.test(request.path)
  if (connectorBootstrap || connectorRequest || matrixDesktopAuth || routerProvisionRequest) return next()
  const origin = request.get('Origin')?.trim() ?? ''
  const sameHostOrigin = `${request.protocol}://${request.get('Host')}`
  if (!allowedOrigins.has(origin) && origin !== sameHostOrigin) {
    response.status(403).json({ error: { code: 'ORIGIN_REJECTED', message: 'The request origin is not allowed.' } })
    return
  }
  next()
})
app.use('/api/v1', createSecurityRateLimiter('api.global', { windowMs: 60_000, limit: process.env.NODE_ENV === 'production' ? 120 : 600 }))
app.use('/api/v1/admin/marketplace', createSecurityRateLimiter('admin.api', { windowMs: 60_000, limit: 60 }))

app.get('/health/live', (_request, response) => response.json({ status: 'ok' }))
app.get('/health/workers', (_request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  response.json({ status: 'ok' })
})
export async function checkControlPlaneReadiness(databaseClient: Pick<Pool, 'query'> | null, centralAdminAuthConfigured: boolean) {
  if (!databaseClient || !centralAdminAuthConfigured) return false
  try {
    await databaseClient.query('SELECT 1')
    return true
  } catch {
    return false
  }
}

export function marketplaceApplicationReadinessStatus({
  schemaAccess,
  missingRelations,
  missingPrivileges,
  emailProviderConfigured,
  centralAdminAuthConfigured,
  workerFailure,
}: {
  schemaAccess: boolean
  missingRelations: readonly string[]
  missingPrivileges: readonly string[]
  emailProviderConfigured: boolean
  centralAdminAuthConfigured: boolean
  workerFailure: boolean
}): 'ready' | 'degraded' | 'not_ready' {
  if (!schemaAccess || missingRelations.length || missingPrivileges.length) return 'not_ready'
  return emailProviderConfigured && centralAdminAuthConfigured && !workerFailure ? 'ready' : 'degraded'
}

app.get('/health/control-plane-ready', async (_request, response) => {
  const ready = await checkControlPlaneReadiness(pool, getKitzAdminServiceStatus().configured)
  response.setHeader('Cache-Control', 'no-store')
  response.status(ready ? 200 : 503).json(ready ? { status: 'ready', database: 'ok' } : { status: 'not_ready' })
})

app.get('/health/ready', async (request, response) => {
  const workers = workerHealthSnapshot()
  const emailProvider = getMarketplaceEmailProviderStatus()
  const centralAdminAuth = getKitzAdminServiceStatus()
  if (!pool) {
    response.status(503).json({ status: 'not_ready' })
    return
  }
  try {
    const result = await pool.query(`
      WITH required_tables(name) AS (VALUES
        ('marketplace_admin_invitations'), ('marketplace_admin_sessions'), ('marketplace_admin_users'),
        ('marketplace_admin_verification_tokens'), ('marketplace_audit_logs'), ('marketplace_categories'),
        ('marketplace_contact_unlocks'), ('marketplace_counties'), ('marketplace_email_events'),
        ('marketplace_featured_products'), ('marketplace_notifications'), ('marketplace_payment_callbacks'),
        ('marketplace_payments'), ('marketplace_product_access'), ('marketplace_product_images'),
        ('marketplace_product_reports'), ('marketplace_product_reviews'), ('marketplace_product_views'), ('marketplace_products'),
        ('marketplace_product_rental_requests'),
        ('marketplace_seller_accounts'), ('marketplace_seller_password_reset_tokens'), ('marketplace_seller_sessions'),
        ('marketplace_seller_verification_tokens'), ('marketplace_sellers'), ('marketplace_rental_plans'),
        ('marketplace_rental_assignments'), ('marketplace_rental_invoices'), ('marketplace_rental_maintenance'),
        ('marketplace_rental_notifications'), ('marketplace_rental_payments'), ('marketplace_rental_tenancies'), ('marketplace_rental_units'),
        ('marketplace_shop_rental_application'), ('marketplace_shop_rental_application_history'), ('marketplace_shops'),
        ('marketplace_shop_subscriptions'), ('marketplace_shop_activation_tokens'), ('marketplace_shop_categories'), ('marketplace_settings'),
        ('marketplace_shop_subscription_payments'),
        ('marketplace_subcategories'),
        ('matrix_platform_accounts'), ('matrix_platform_sessions'), ('matrix_platform_businesses'),
        ('matrix_platform_memberships'), ('matrix_platform_locations'), ('matrix_platform_routers'),
        ('matrix_platform_hotspot_packages'), ('matrix_platform_customers'), ('matrix_platform_hotspot_sessions'),
        ('matrix_platform_vouchers'), ('matrix_platform_payments'), ('matrix_platform_subscription_plans'),
        ('matrix_platform_subscriptions'), ('matrix_platform_notifications'), ('matrix_platform_audit_logs'),
        ('matrix_router_agents'), ('matrix_router_commands'), ('matrix_router_events'),
        ('matrix_worker_jobs'), ('matrix_worker_locks'), ('matrix_platform_admin_assignments'),
        ('matrix_captive_portals'), ('matrix_customer_devices'), ('matrix_access_activations'),
        ('matrix_detection_scans'), ('matrix_detection_findings'), ('matrix_router_snapshots'),
        ('matrix_account_2fa'), ('matrix_login_attempts'), ('matrix_password_reset_tokens'),
        ('matrix_platform_expenses'), ('matrix_platform_invoices'), ('matrix_platform_leads'),
        ('matrix_platform_ledger_entries'), ('matrix_platform_messages'), ('matrix_platform_payment_configs'),
        ('matrix_platform_pppoe_accounts'), ('matrix_platform_referral_codes'),
        ('matrix_platform_referral_rewards'), ('matrix_platform_referrals'),
        ('matrix_platform_support_comments'), ('matrix_platform_support_tickets'),
        ('matrix_platform_voucher_batches'), ('matrix_pppoe_events'), ('matrix_radius_nas'),
        ('matrix_radius_sessions'), ('matrix_router_connection_sessions'), ('matrix_router_heartbeats'),
        ('matrix_router_provisioning_attempts'), ('matrix_router_provisioning_tokens'),
        ('matrix_router_sync_history'), ('radcheck'), ('radreply'), ('radusergroup')
      ), required_privileges(name, privilege) AS (VALUES
        ('marketplace_admin_invitations', 'SELECT'), ('marketplace_admin_invitations', 'INSERT'), ('marketplace_admin_invitations', 'UPDATE'),
        ('marketplace_admin_users', 'SELECT'), ('marketplace_admin_users', 'INSERT'), ('marketplace_admin_users', 'UPDATE'),
        ('marketplace_admin_sessions', 'SELECT'), ('marketplace_admin_sessions', 'INSERT'), ('marketplace_admin_sessions', 'DELETE'),
        ('marketplace_admin_verification_tokens', 'SELECT'), ('marketplace_admin_verification_tokens', 'INSERT'), ('marketplace_admin_verification_tokens', 'UPDATE'),
        ('marketplace_audit_logs', 'SELECT'), ('marketplace_audit_logs', 'INSERT'),
        ('marketplace_categories', 'SELECT'), ('marketplace_categories', 'INSERT'), ('marketplace_categories', 'UPDATE'),
        ('marketplace_subcategories', 'SELECT'), ('marketplace_subcategories', 'INSERT'), ('marketplace_subcategories', 'UPDATE'),
        ('marketplace_counties', 'SELECT'),
        ('marketplace_contact_unlocks', 'SELECT'), ('marketplace_contact_unlocks', 'INSERT'),
        ('marketplace_email_events', 'SELECT'), ('marketplace_email_events', 'INSERT'), ('marketplace_email_events', 'UPDATE'),
        ('marketplace_notifications', 'SELECT'), ('marketplace_notifications', 'INSERT'), ('marketplace_notifications', 'UPDATE'),
        ('marketplace_payments', 'SELECT'), ('marketplace_payments', 'INSERT'), ('marketplace_payments', 'UPDATE'),
        ('marketplace_payment_callbacks', 'SELECT'), ('marketplace_payment_callbacks', 'INSERT'), ('marketplace_payment_callbacks', 'UPDATE'),
        ('marketplace_product_access', 'SELECT'), ('marketplace_product_access', 'INSERT'), ('marketplace_product_access', 'DELETE'),
        ('marketplace_product_rental_requests', 'SELECT'), ('marketplace_product_rental_requests', 'INSERT'), ('marketplace_product_rental_requests', 'UPDATE'),
        ('marketplace_product_images', 'SELECT'), ('marketplace_product_images', 'INSERT'), ('marketplace_product_images', 'DELETE'),
        ('marketplace_product_reports', 'SELECT'), ('marketplace_product_reports', 'INSERT'), ('marketplace_product_reports', 'UPDATE'),
        ('marketplace_product_reviews', 'SELECT'), ('marketplace_product_reviews', 'INSERT'), ('marketplace_product_reviews', 'UPDATE'),
        ('marketplace_product_views', 'INSERT'),
        ('marketplace_products', 'SELECT'), ('marketplace_products', 'INSERT'), ('marketplace_products', 'UPDATE'),
        ('marketplace_seller_accounts', 'SELECT'), ('marketplace_seller_accounts', 'INSERT'), ('marketplace_seller_accounts', 'UPDATE'),
        ('marketplace_seller_sessions', 'SELECT'), ('marketplace_seller_sessions', 'INSERT'), ('marketplace_seller_sessions', 'DELETE'),
        ('marketplace_seller_verification_tokens', 'SELECT'), ('marketplace_seller_verification_tokens', 'INSERT'), ('marketplace_seller_verification_tokens', 'UPDATE'),
        ('marketplace_seller_password_reset_tokens', 'SELECT'), ('marketplace_seller_password_reset_tokens', 'INSERT'), ('marketplace_seller_password_reset_tokens', 'UPDATE'),
        ('marketplace_sellers', 'SELECT'), ('marketplace_sellers', 'INSERT'), ('marketplace_sellers', 'UPDATE'),
        ('marketplace_rental_plans', 'SELECT'), ('marketplace_rental_plans', 'INSERT'), ('marketplace_rental_plans', 'UPDATE'),
        ('marketplace_rental_assignments', 'SELECT'), ('marketplace_rental_assignments', 'INSERT'), ('marketplace_rental_assignments', 'UPDATE'),
        ('marketplace_rental_invoices', 'SELECT'), ('marketplace_rental_invoices', 'INSERT'), ('marketplace_rental_invoices', 'UPDATE'),
        ('marketplace_rental_maintenance', 'SELECT'), ('marketplace_rental_maintenance', 'INSERT'), ('marketplace_rental_maintenance', 'UPDATE'),
        ('marketplace_rental_notifications', 'SELECT'), ('marketplace_rental_notifications', 'INSERT'), ('marketplace_rental_notifications', 'UPDATE'),
        ('marketplace_rental_payments', 'SELECT'), ('marketplace_rental_payments', 'INSERT'), ('marketplace_rental_payments', 'UPDATE'),
        ('marketplace_rental_tenancies', 'SELECT'), ('marketplace_rental_tenancies', 'INSERT'), ('marketplace_rental_tenancies', 'UPDATE'),
        ('marketplace_rental_units', 'SELECT'), ('marketplace_rental_units', 'INSERT'), ('marketplace_rental_units', 'UPDATE'),
        ('marketplace_shop_rental_application', 'SELECT'), ('marketplace_shop_rental_application', 'INSERT'), ('marketplace_shop_rental_application', 'UPDATE'),
        ('marketplace_shop_rental_application_history', 'SELECT'), ('marketplace_shop_rental_application_history', 'INSERT'),
        ('marketplace_shops', 'SELECT'), ('marketplace_shops', 'INSERT'), ('marketplace_shops', 'UPDATE'),
        ('marketplace_shop_subscriptions', 'SELECT'), ('marketplace_shop_subscriptions', 'INSERT'), ('marketplace_shop_subscriptions', 'UPDATE'),
        ('marketplace_shop_activation_tokens', 'SELECT'), ('marketplace_shop_activation_tokens', 'INSERT'), ('marketplace_shop_activation_tokens', 'UPDATE'),
        ('marketplace_shop_categories', 'SELECT'), ('marketplace_shop_categories', 'INSERT'), ('marketplace_shop_categories', 'UPDATE'),
        ('marketplace_shop_subscription_payments', 'SELECT'), ('marketplace_shop_subscription_payments', 'INSERT'), ('marketplace_shop_subscription_payments', 'UPDATE'),
        ('marketplace_settings', 'SELECT'), ('marketplace_settings', 'INSERT'), ('marketplace_settings', 'UPDATE'),
        ('radcheck', 'SELECT'), ('radreply', 'SELECT'), ('radusergroup', 'SELECT')
        UNION ALL
        SELECT table_name, privilege
        FROM (VALUES
          ('matrix_platform_accounts'), ('matrix_platform_sessions'), ('matrix_platform_businesses'),
          ('matrix_platform_memberships'), ('matrix_platform_locations'), ('matrix_platform_routers'),
          ('matrix_platform_hotspot_packages'), ('matrix_platform_customers'), ('matrix_platform_hotspot_sessions'),
          ('matrix_platform_vouchers'), ('matrix_platform_payments'), ('matrix_platform_subscription_plans'),
          ('matrix_platform_subscriptions'), ('matrix_platform_notifications'), ('matrix_platform_audit_logs'),
          ('matrix_router_agents'), ('matrix_router_commands'), ('matrix_router_events'),
          ('matrix_worker_jobs'), ('matrix_worker_locks'), ('matrix_platform_admin_assignments'),
          ('matrix_captive_portals'), ('matrix_customer_devices'), ('matrix_access_activations'),
          ('matrix_detection_scans'), ('matrix_detection_findings'), ('matrix_router_snapshots'),
          ('matrix_platform_payment_configs'), ('matrix_platform_pppoe_accounts'),
          ('matrix_account_2fa'), ('matrix_password_reset_tokens'), ('matrix_platform_leads'),
          ('matrix_platform_expenses'), ('radcheck'), ('radreply'), ('radusergroup')
        ) AS full_matrix_access(table_name)
        CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) AS full_matrix_privileges(privilege)
        UNION ALL
        SELECT table_name, privilege
        FROM (VALUES
          ('matrix_platform_support_tickets'), ('matrix_platform_referral_codes'),
          ('matrix_platform_referrals'), ('matrix_platform_referral_rewards'),
          ('matrix_platform_messages'), ('matrix_radius_nas'), ('matrix_radius_sessions'),
          ('matrix_router_connection_sessions'), ('matrix_router_provisioning_tokens')
        ) AS matrix_update_access(table_name)
        CROSS JOIN (VALUES ('SELECT'), ('INSERT'), ('UPDATE')) AS matrix_update_privileges(privilege)
        UNION ALL
        SELECT table_name, privilege
        FROM (VALUES
          ('matrix_platform_support_comments'), ('matrix_platform_invoices'),
          ('matrix_platform_ledger_entries'), ('matrix_platform_voucher_batches'),
          ('matrix_pppoe_events'), ('matrix_login_attempts'),
          ('matrix_router_provisioning_attempts'), ('matrix_router_heartbeats'),
          ('matrix_router_sync_history')
        ) AS matrix_append_access(table_name)
        CROSS JOIN (VALUES ('SELECT'), ('INSERT')) AS matrix_append_privileges(privilege)
      )
      SELECT EXISTS (
        SELECT 1
        FROM pg_namespace
        WHERE nspname = 'marketplace'
          AND has_schema_privilege(current_user, oid, 'USAGE')
      ) AS schema_access,
      ARRAY(
        SELECT name FROM required_tables
        WHERE to_regclass(format('%I.%I', 'marketplace', name)) IS NULL
        ORDER BY name
      ) AS missing_relations,
      ARRAY(
        SELECT name || ':' || privilege FROM required_privileges
        WHERE to_regclass(format('%I.%I', 'marketplace', name)) IS NOT NULL
          AND NOT has_table_privilege(current_user, format('%I.%I', 'marketplace', name), privilege)
        ORDER BY name, privilege
      ) AS missing_privileges
    `)
    const schemaState = result.rows[0]
    const missingRelations = schemaState?.missing_relations as string[] | undefined
    const missingPrivileges = schemaState?.missing_privileges as string[] | undefined
    const workerFailure = Object.values(workers).some((worker) => worker.enabled && worker.consecutiveFailures > 0)
    const status = marketplaceApplicationReadinessStatus({
      schemaAccess: schemaState?.schema_access === true,
      missingRelations: missingRelations ?? [],
      missingPrivileges: missingPrivileges ?? [],
      emailProviderConfigured: emailProvider.configured,
      centralAdminAuthConfigured: centralAdminAuth.configured,
      workerFailure,
    })
    if (schemaState?.schema_access !== true) throw Object.assign(new Error('Required marketplace schema is missing or not accessible.'), { code: '3F000', schema: 'marketplace' })
    if (missingRelations?.length) throw Object.assign(new Error(`Required marketplace relations are missing: ${missingRelations.join(', ')}.`), { code: '42P01', table: missingRelations.join(',') })
    if (missingPrivileges?.length) throw Object.assign(new Error(`Required marketplace privileges are unavailable: ${missingPrivileges.join(', ')}.`), { code: '42501', table: missingPrivileges.join(',') })
    response.json({ status })
  } catch (error) {
    console.error('MarketHub readiness check failed', { requestId: response.locals.requestId, operation: 'health.application_ready.database_check', ...safeWorkerError(error) })
    response.status(503).json({ status: 'not_ready' })
  }
})

app.use('/api/v1/store', (_request, response) => response.status(503).json({ data: {}, error: { code: 'STORE_SERVICE_UNAVAILABLE', message: 'The separate store service is not available in this MATRIX API process.' } }))
app.use('/api/v1/products', (_request, response) => response.status(503).json({ data: [], error: { code: 'CATALOGUE_SERVICE_UNAVAILABLE', message: 'The separate catalogue service is not available in this MATRIX API process.' } }))
app.use('/api/v1/marketplace', (request, response, next) => {
  if (request.path === '' || request.path === '/') return response.status(503).json({ data: {}, error: { code: 'CATALOGUE_SERVICE_UNAVAILABLE', message: 'The separate catalogue service is not available in this MATRIX API process.' } })
  return next()
})
app.use('/api/v1/marketplace', marketplaceRouter)
app.use(marketplaceSecurityFeedRouter)
app.use('/api/v1/marketplace', marketplaceSellerAuthRouter)
app.use('/api/v1/marketplace/rental-seller', rentalSellerRouter)
app.use('/api/v1/marketplace', marketplaceSellerPasswordRecoveryRouter)
app.use('/api/v1/marketplace', marketplaceSellerDataRouter)
app.use('/api/v1/matrix/auth', matrixPlatformAuthRouter)
app.use('/api/v1/matrix', matrixPlatformDataRouter)
app.use('/api/v1/marketplace', submissionRouter)
app.use('/api/v1/marketplace/payments', paymentRouter)
app.use('/api/v1/admin/marketplace', marketplaceAdminRouter)
app.use('/api/v1/admin/marketplace', marketplaceAdminDataRouter)
app.use('/api/v1/admin/marketplace/matrix', matrixPlatformDataRouter)
app.use('/api/router', matrixRouterProvisionRouter)
app.use('/api/v1/marketplace', rentalApplicationRouter)
app.use('/api/v1/admin/marketplace', rentalAdminRouter)
app.use(publicSeoRouter)
app.use('/api', (_request, response) => response.status(404).json({ error: { code: 'NOT_FOUND', message: 'The requested API resource was not found.' } }))
const clientDist = fileURLToPath(new URL('../../dist', import.meta.url))
if (existsSync(clientDist)) {
  const clientIndexPath = fileURLToPath(new URL('../../dist/index.html', import.meta.url))
  let clientShell: Promise<string> | null = null
  app.use(express.static(clientDist, {
    index: false,
    setHeaders: (response, filePath) => {
      const immutableAsset = /[\\/]assets[\\/]/.test(filePath)
      response.setHeader('Cache-Control', immutableAsset ? 'public, max-age=31536000, immutable' : 'public, max-age=3600')
    },
  }))
  app.get(/^(?!\/api(?:\/|$)|\/health(?:\/|$)).*/, (_request, response, next) => {
    const request = _request
    clientShell ??= readFile(clientIndexPath, 'utf8')
    void clientShell.then(async (html) => {
      const metadata = await resolveMarketHubRouteMetadata(request.path, request.originalUrl.includes('?') ? request.originalUrl.slice(request.originalUrl.indexOf('?')) : '')
      response.status(200).type('html').set('Cache-Control', 'no-cache').send(renderMarketHubDocument(html, metadata))
    }).catch(next)
  })
}
app.use((_request, response) => response.status(404).json({ error: { code: 'NOT_FOUND', message: 'The requested resource was not found.' } }))

const errorHandler: ErrorRequestHandler = (error, request, response, _next) => {
  if (isRateLimitStorageUnavailable(error)) {
    console.error('MarketHub request rejected because shared rate-limit storage is unavailable.', { requestId: response.locals.requestId, routeGroup: request.path.startsWith('/api/v1/admin/') ? 'admin' : 'api' })
    response.status(503).json({ error: { code: 'RATE_LIMIT_UNAVAILABLE', message: 'Request protection is temporarily unavailable.' } })
    return
  }
  if (error && typeof error === 'object' && 'type' in error && error.type === 'entity.parse.failed') {
    response.status(400).json({ error: { code: 'INVALID_JSON', message: 'The request body must contain valid JSON.' } })
    return
  }
  if (error && typeof error === 'object' && 'type' in error && error.type === 'entity.too.large') {
    response.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'The uploaded file exceeds the 8 MB limit.' } })
    return
  }
  const diagnostics = safeWorkerError(error)
  const databaseFailure = diagnostics.category === 'database'
  console.error('Unhandled MarketHub request error', {
    requestId: response.locals.requestId,
    method: request.method,
    ...diagnostics,
  })
  if (databaseFailure) {
    if (isMarketplaceDatabaseUnavailable(diagnostics.databaseError)) {
      response.status(503).json({ error: { code: databaseErrorResponseCode(diagnostics.databaseError), message: 'Marketplace database is temporarily unavailable.' } })
      return
    }
    if (diagnostics.databaseError?.failureKind === 'missing_schema' || diagnostics.databaseError?.failureKind === 'missing_relation') {
      response.status(409).json({ error: { code: databaseErrorResponseCode(diagnostics.databaseError), message: 'A required Marketplace database table or schema is not available.' } })
      return
    }
    if (diagnostics.databaseError?.failureKind === 'permission_denied') {
      response.status(409).json({ error: { code: databaseErrorResponseCode(diagnostics.databaseError), message: 'The Marketplace database role lacks a required permission.' } })
      return
    }
    response.status(500).json({ error: { code: 'DATABASE_OPERATION_FAILED', message: 'The Marketplace database request could not be completed.' } })
    return
  }
  response.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong. Please try again.' } })
}
app.use(errorHandler)
