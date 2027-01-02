import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { isIPv4 } from 'node:net'
import bcrypt from 'bcryptjs'
import { and, asc, count, desc, eq, gt, gte, ilike, lt, ne, or, sql, sum } from 'drizzle-orm'
import { Router, type NextFunction, type Request, type Response } from 'express'
import { z } from 'zod'
import { database } from '../database/connection.js'
import { marketplaceAdminUsers, matrixAccessActivations, matrixCaptivePortals, matrixCustomerDevices, matrixDetectionFindings, matrixDetectionScans, matrixPlatformAccounts, matrixPlatformAdminAssignments, matrixPlatformAuditLogs, matrixPlatformBusinesses, matrixPlatformCustomers, matrixPlatformHotspotPackages, matrixPlatformHotspotSessions, matrixPlatformInvoices, matrixPlatformLedgerEntries, matrixPlatformLocations, matrixPlatformMemberships, matrixPlatformNotifications, matrixPlatformPaymentConfigs, matrixPlatformPayments, matrixPlatformRouters, matrixRouterProvisioningTokens, matrixRouterProvisioningAttempts, matrixRouterConnectionSessions, matrixRouterHeartbeats, matrixRouterSyncHistory, matrixPlatformSessions, matrixPlatformSubscriptionPlans, matrixPlatformSubscriptions, matrixPlatformReferralCodes, matrixPlatformReferralRewards, matrixPlatformReferrals, matrixPlatformLeads, matrixPasswordResetTokens, matrixLoginAttempts, matrixAccount2fa, matrixPlatformPppoeAccounts, matrixPppoeEvents, matrixRadiusNas, matrixRadiusSessions, matrixPlatformExpenses, matrixPlatformMessages, matrixRadcheck, matrixRadreply, matrixRadusergroup, matrixPlatformSupportComments, matrixPlatformSupportTickets, matrixPlatformVoucherBatches, matrixPlatformVouchers, matrixRouterAgents, matrixRouterCommands, matrixRouterEvents, matrixRouterSnapshots } from '../database/schema.js'
import { createAccountRateLimiter } from '../security/distributed-rate-limit.js'
import { hashSecret, normalizeKenyanPhone } from './marketplace/security.js'
import { initiateStkPush, DarajaRequestError, DarajaUnavailableError, getDarajaReadiness } from './payments/daraja.js'
import { decryptMatrixDarajaSecrets, encryptMatrixDarajaSecrets, matrixDarajaEnvironment, MatrixPaymentEncryptionUnavailableError } from './payments/matrix-payment-credentials.js'
import { requireMarketplacePermission } from './admin/marketplace-auth.js'
import { workerHealthSnapshot } from '../workers/health.js'
import { enqueueMarketplaceEmail } from './email/outbox.js'
import { decryptMatrixRouterCredentials, encryptMatrixRouterCredentials, probeRouterOsRest, MatrixRouterCredentialError } from './routers/routeros-rest.js'
import { isRouterSimulationEnabled, isMpesaSimulationEnabled, matrixRouterSimulator, type SimulatorAction } from './routers/simulator.js'
import { buildMatrixProvisionDownloadCommand, buildMatrixProvisionScript } from './routers/matrix-provision-script.js'

const cookieName = 'mh_matrix_session'
const sessionLifetimeMs = 7 * 24 * 60 * 60 * 1000
const tokenHash = (token: string) => hashSecret(token)

function base32Encode(value: Buffer): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const byte of value) bits += byte.toString(2).padStart(8, '0')
  let output = ''
  for (let offset = 0; offset < bits.length; offset += 5) {
    const chunk = bits.slice(offset, offset + 5)
    if (chunk.length === 5) output += alphabet[Number.parseInt(chunk, 2)]
  }
  return output
}

function base32Decode(value: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const char of value.toUpperCase().replace(/=+$/, '')) {
    const index = alphabet.indexOf(char)
    if (index < 0) throw new Error('Invalid TOTP secret.')
    bits += index.toString(2).padStart(5, '0')
  }
  const bytes: number[] = []
  for (let offset = 0; offset + 8 <= bits.length; offset += 8) bytes.push(Number.parseInt(bits.slice(offset, offset + 8), 2))
  return Buffer.from(bytes)
}

function totpCode(secret: string, timestamp = Date.now()): string {
  const key = base32Decode(secret)
  const counter = Math.floor(timestamp / 30_000)
  const counterBuffer = Buffer.alloc(8)
  counterBuffer.writeBigUInt64BE(BigInt(counter))
  const digest = createHmac('sha1', key).update(counterBuffer).digest()
  const offset = (digest[digest.length - 1] ?? 0) & 0xf
  const binary = (((digest[offset] ?? 0) & 0x7f) << 24) | (((digest[offset + 1] ?? 0) & 0xff) << 16) | (((digest[offset + 2] ?? 0) & 0xff) << 8) | ((digest[offset + 3] ?? 0) & 0xff)
  return String(binary % 1_000_000).padStart(6, '0')
}

function verifyTotp(secret: string, code: string): boolean {
  if (!/^\d{6}$/.test(code)) return false
  for (const skew of [-1, 0, 1]) {
    const expected = totpCode(secret, Date.now() + skew * 30_000)
    const expectedBuffer = Buffer.from(expected)
    const suppliedBuffer = Buffer.from(code)
    if (expectedBuffer.length === suppliedBuffer.length && timingSafeEqual(expectedBuffer, suppliedBuffer)) return true
  }
  return false
}

function normalizedEmail(value: string): string { return value.trim().toLowerCase() }

function isMissingMatrixSecurityRelation(error: unknown): boolean {
  const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code?: unknown }).code ?? '') : ''
  const message = error instanceof Error ? error.message : String(error ?? '')
  return code === '42P01' || /relation .* does not exist/i.test(message)
}

async function recordMatrixLoginAttempt(input: { accountId: string|null; email: string; ipHash: string; succeeded: boolean }): Promise<void> {
  if (!database) return
  try {
    await database.insert(matrixLoginAttempts).values({ accountId: input.accountId, emailNormalized: normalizedEmail(input.email), ipHash: input.ipHash, succeeded: input.succeeded })
  } catch (error) {
    if (!isMissingMatrixSecurityRelation(error)) throw error
  }
}

export type MatrixSession = {
  accountId: string
  email: string
  name: string
  phone: string
  role: 'owner' | 'manager' | 'cashier' | 'technical_staff' | 'customer_support' | 'staff' | 'platform_admin'
  businessId: string
  businessName: string | null
  businessStatus: string | null
  permissions: string[]
}

export const matrixPlatformAuthRouter = Router()
export const matrixPlatformDataRouter = Router()
export const matrixRouterProvisionRouter = Router()

const routerProvisionRegisterSchema = z.object({
  name: z.string().trim().min(2).max(160),
  locationId: z.string().uuid().nullable().optional(),
  model: z.string().trim().max(120).nullable().optional(),
  identity: z.string().trim().max(160).nullable().optional(),
  routerosVersion: z.string().trim().max(80).nullable().optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  managementMethod: z.enum(['outbound', 'api', 'vpn']).default('outbound'),
  ipAddress: z.string().trim().max(45).nullable().optional(),
}).strict()

matrixRouterProvisionRouter.post('/register', requireMatrixSession, requireMatrixPermission('create'), async (request, response, next) => {
  if (!database) return
  const parsed = routerProvisionRegisterSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_ROUTER_REGISTRATION', message: 'Check the router registration fields.' } })
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [router] = await database.insert(matrixPlatformRouters).values({
      businessId: session.businessId,
      name: parsed.data.name,
      locationId: parsed.data.locationId ?? null,
      model: parsed.data.model ?? null,
      routerosVersion: parsed.data.routerosVersion ?? null,
      gatewayIp: parsed.data.ipAddress ?? null,
      managementAddress: parsed.data.ipAddress ? `https://${parsed.data.ipAddress}` : null,
      connectionMethod: parsed.data.managementMethod,
      status: 'offline',
    }).returning()
    if (!router) throw new Error('MATRIX router registration failed.')
    await database.insert(matrixRouterSyncHistory).values({ businessId: session.businessId, routerId: router.id, syncType: 'registration', status: 'completed', details: 'Router registered.' })
    response.status(201).json({ data: router })
  } catch (error) { next(error) }
})

matrixRouterProvisionRouter.post('/provision/generate', requireMatrixSession, requireMatrixPermission('create'), async (request, response, next) => {
  if (!database) return
  const parsed = z.object({ routerId: z.string().uuid(), expiresInHours: z.number().int().min(1).max(168).default(24) }).strict().safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_PROVISION_REQUEST', message: 'Select a valid router and expiry.' } })
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [router] = await database.select().from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, parsed.data.routerId), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    await database.update(matrixRouterProvisioningTokens).set({ revokedAt: new Date(), status: 'revoked', updatedAt: new Date() }).where(and(eq(matrixRouterProvisioningTokens.routerId, router.id), eq(matrixRouterProvisioningTokens.status, 'active')))
    const token = randomBytes(32).toString('base64url')
    const expiresAt = new Date(Date.now() + parsed.data.expiresInHours * 60 * 60_000)
    const [created] = await database.insert(matrixRouterProvisioningTokens).values({ businessId: session.businessId, routerId: router.id, tokenHash: tokenHash(token), expiresAt, status: 'active' }).returning()
    if (!created) throw new Error('MATRIX provisioning token generation failed.')
    await database.update(matrixPlatformRouters).set({ updatedAt: new Date() }).where(eq(matrixPlatformRouters.id, router.id))
    await database.insert(matrixRouterProvisioningAttempts).values({ businessId: session.businessId, routerId: router.id, tokenId: created.id, stage: 'generate', status: 'completed', ipAddress: request.ip, userAgent: request.get('user-agent') ?? null, details: 'Provisioning token generated.' })
    const publicOrigin = (process.env.MARKETHUB_PUBLIC_URL || process.env.PLATFORM_ORIGIN || 'https://matrixx.co.ke').replace(/\/$/, '')
    const provisionUrl = `${publicOrigin}/api/router/provision/${token}`
    const command = buildMatrixProvisionDownloadCommand(publicOrigin, token)
    response.status(201).json({ data: { routerId: router.id, token, expiresAt, provisionUrl, setupCommand: command } })
  } catch (error) { next(error) }
})

matrixRouterProvisionRouter.get('/provision/:token', async (request, response, next) => {
  if (!database) return
  const token = String(request.params.token ?? '')
  try {
    const [record] = await database.select().from(matrixRouterProvisioningTokens).where(eq(matrixRouterProvisioningTokens.tokenHash, tokenHash(token))).limit(1)
    if (!record || record.status !== 'active' || record.revokedAt || record.expiresAt <= new Date()) {
      return response.status(410).type('text/plain').send(':put "MATRIX: provisioning token expired or revoked"')
    }
    await database.update(matrixPlatformRouters).set({ updatedAt: new Date() }).where(eq(matrixPlatformRouters.id, record.routerId))
    await database.insert(matrixRouterProvisioningAttempts).values({ businessId: record.businessId, routerId: record.routerId, tokenId: record.id, stage: 'download', status: 'completed', ipAddress: request.ip, userAgent: request.get('user-agent') ?? null, details: 'Provisioning script downloaded.' })
    const publicOrigin = (process.env.MARKETHUB_PUBLIC_URL || process.env.PLATFORM_ORIGIN || 'https://matrixx.co.ke').replace(/\/$/, '')
    const script = `:put "MATRIX: provisioning configuration started"; /system scheduler remove [find comment="MATRIX heartbeat"] on-error={}; /system scheduler add name="MATRIX heartbeat" interval=30s comment="MATRIX heartbeat" on-event="/tool fetch mode=https check-certificate=yes http-method=post http-header-field=\\\"authorization: Bearer ${token}\\\" http-data=\\\"{}\\\" url=\\\"${publicOrigin}/api/router/heartbeat\\\" dst-path=\\\"matrix-heartbeat.txt\\\""; /tool fetch mode=https check-certificate=yes http-method=post http-header-field="authorization: Bearer ${token}" http-data="{}" url="${publicOrigin}/api/router/provision/${token}/complete" dst-path="matrix-complete.txt"; :put "MATRIX: provisioning handshake submitted";`
    response.setHeader('Cache-Control', 'no-store').type('text/plain').send(script)
  } catch (error) { next(error) }
})

matrixRouterProvisionRouter.post('/provision/:token/complete', async (request, response, next) => {
  if (!database) return
  const token = String(request.params.token ?? '')
  try {
    const [record] = await database.select().from(matrixRouterProvisioningTokens).where(eq(matrixRouterProvisioningTokens.tokenHash, tokenHash(token))).limit(1)
    if (!record || record.status !== 'active' || record.revokedAt || record.expiresAt <= new Date()) return response.status(410).json({ error: { code: 'MATRIX_PROVISION_TOKEN_INVALID', message: 'Provisioning token expired or revoked.' } })
    const sessionSecret = randomBytes(32).toString('base64url')
    const [session] = await database.insert(matrixRouterConnectionSessions).values({ businessId: record.businessId, routerId: record.routerId, tokenId: record.id, sessionSecretHash: tokenHash(sessionSecret), status: 'pending', ipAddress: request.ip, expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60_000) }).returning()
    await database.update(matrixRouterProvisioningTokens).set({ usedAt: record.usedAt ?? new Date(), status: 'active', updatedAt: new Date() }).where(eq(matrixRouterProvisioningTokens.id, record.id))
    await database.update(matrixPlatformRouters).set({ updatedAt: new Date() }).where(eq(matrixPlatformRouters.id, record.routerId))
    await database.insert(matrixRouterProvisioningAttempts).values({ businessId: record.businessId, routerId: record.routerId, tokenId: record.id, stage: 'complete', status: 'completed', ipAddress: request.ip, userAgent: request.get('user-agent') ?? null, details: 'Provisioning configuration imported.' })
    response.json({ data: { imported: true, status: 'awaiting_authenticated_heartbeat', sessionId: session?.id ?? null } })
  } catch (error) { next(error) }
})

matrixRouterProvisionRouter.get('/:id/status', requireMatrixSession, async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [router] = await database.select().from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, String(request.params.id)), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    const [token] = await database.select().from(matrixRouterProvisioningTokens).where(and(eq(matrixRouterProvisioningTokens.routerId, router.id), eq(matrixRouterProvisioningTokens.status, 'active'))).orderBy(desc(matrixRouterProvisioningTokens.createdAt)).limit(1)
    const [heart] = await database.select().from(matrixRouterHeartbeats).where(eq(matrixRouterHeartbeats.routerId, router.id)).orderBy(desc(matrixRouterHeartbeats.createdAt)).limit(1)
    response.json({ data: { router, token: token ? { expiresAt: token.expiresAt, usedAt: token.usedAt, status: token.status } : null, heartbeat: heart ?? null, stages: { registered: true, tokenGenerated: Boolean(token), downloaded: Boolean(token?.usedAt), imported: Boolean(token?.usedAt), authenticated: router.status === 'online', connected: router.status === 'online', synchronized: router.status === 'online' && Boolean(heart) } } })
  } catch (error) { next(error) }
})

matrixRouterProvisionRouter.get('/:id/details', requireMatrixSession, async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [router] = await database.select().from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, String(request.params.id)), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    const [token] = await database.select().from(matrixRouterProvisioningTokens).where(eq(matrixRouterProvisioningTokens.routerId, router.id)).orderBy(desc(matrixRouterProvisioningTokens.createdAt)).limit(1)
    const attempts = await database.select().from(matrixRouterProvisioningAttempts).where(eq(matrixRouterProvisioningAttempts.routerId, router.id)).orderBy(desc(matrixRouterProvisioningAttempts.createdAt)).limit(50)
    const sync = await database.select().from(matrixRouterSyncHistory).where(eq(matrixRouterSyncHistory.routerId, router.id)).orderBy(desc(matrixRouterSyncHistory.createdAt)).limit(50)
    response.json({ data: { router, token: token ? { id: token.id, expiresAt: token.expiresAt, usedAt: token.usedAt, revokedAt: token.revokedAt, status: token.status } : null, attempts, sync } })
  } catch (error) { next(error) }
})

matrixRouterProvisionRouter.post('/:id/regenerate-token', requireMatrixSession, requireMatrixPermission('manage'), async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [router] = await database.select().from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, String(request.params.id)), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    await database.update(matrixRouterProvisioningTokens).set({ revokedAt: new Date(), status: 'revoked', updatedAt: new Date() }).where(and(eq(matrixRouterProvisioningTokens.routerId, router.id), eq(matrixRouterProvisioningTokens.status, 'active')))
    const token = randomBytes(32).toString('base64url')
    const expiresAt = new Date(Date.now() + 24 * 60 * 60_000)
    const [created] = await database.insert(matrixRouterProvisioningTokens).values({ businessId: session.businessId, routerId: router.id, tokenHash: tokenHash(token), expiresAt, status: 'active' }).returning()
    const publicOrigin = (process.env.MARKETHUB_PUBLIC_URL || process.env.PLATFORM_ORIGIN || 'https://matrixx.co.ke').replace(/\/$/, '')
    const provisionUrl = `${publicOrigin}/api/router/provision/${token}`
    const setupCommand = buildMatrixProvisionDownloadCommand(publicOrigin, token)
    await database.update(matrixPlatformRouters).set({ updatedAt: new Date() }).where(eq(matrixPlatformRouters.id, router.id))
    await database.insert(matrixRouterSyncHistory).values({ businessId: session.businessId, routerId: router.id, syncType: 'token_regenerated', status: 'completed', details: 'Provisioning token regenerated.' })
    response.json({ data: { token, expiresAt, provisionUrl, setupCommand, tokenId: created?.id } })
  } catch (error) { next(error) }
})

matrixRouterProvisionRouter.patch('/:id', requireMatrixSession, requireMatrixPermission('edit'), async (request, response, next) => {
  if (!database) return
  const parsed = routerProvisionRegisterSchema.partial().safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_ROUTER_UPDATE', message: 'Check the router details.' } })
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const updates: Record<string, unknown> = {}
    if (parsed.data.name !== undefined) updates.name = parsed.data.name
    if (parsed.data.locationId !== undefined) updates.locationId = parsed.data.locationId
    if (parsed.data.model !== undefined) updates.model = parsed.data.model
    if (parsed.data.identity !== undefined) updates.identity = parsed.data.identity
    if (parsed.data.routerosVersion !== undefined) updates.routerosVersion = parsed.data.routerosVersion
    if (parsed.data.description !== undefined) updates.description = parsed.data.description
    if (parsed.data.managementMethod !== undefined) updates.connectionMethod = parsed.data.managementMethod
    if (parsed.data.ipAddress !== undefined) { updates.gatewayIp = parsed.data.ipAddress; updates.managementAddress = parsed.data.ipAddress ? `https://${parsed.data.ipAddress}` : null }
    const [router] = await database.update(matrixPlatformRouters).set({ ...updates, updatedAt: new Date() }).where(and(eq(matrixPlatformRouters.id, String(request.params.id)), eq(matrixPlatformRouters.businessId, session.businessId))).returning()
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    response.json({ data: router })
  } catch (error) { next(error) }
})

matrixRouterProvisionRouter.delete('/:id', requireMatrixSession, requireMatrixPermission('delete'), async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [router] = await database.delete(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, String(request.params.id)), eq(matrixPlatformRouters.businessId, session.businessId))).returning({ id: matrixPlatformRouters.id })
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    response.json({ data: { deleted: true } })
  } catch (error) { next(error) }
})

matrixRouterProvisionRouter.post('/:id/reconnect', requireMatrixSession, requireMatrixPermission('manage'), async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [router] = await database.select().from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, String(request.params.id)), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    await database.update(matrixPlatformRouters).set({ status: 'offline', lastError: null, updatedAt: new Date() }).where(eq(matrixPlatformRouters.id, router.id))
    response.json({ data: { reconnecting: true } })
  } catch (error) { next(error) }
})

matrixRouterProvisionRouter.post('/:id/revoke-token', requireMatrixSession, requireMatrixPermission('manage'), async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [router] = await database.select().from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, String(request.params.id)), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    await database.update(matrixRouterProvisioningTokens).set({ revokedAt: new Date(), status: 'revoked', updatedAt: new Date() }).where(and(eq(matrixRouterProvisioningTokens.routerId, router.id), eq(matrixRouterProvisioningTokens.status, 'active')))
    await database.update(matrixPlatformRouters).set({ status: 'offline', updatedAt: new Date() }).where(eq(matrixPlatformRouters.id, router.id))
    await database.insert(matrixRouterSyncHistory).values({ businessId: session.businessId, routerId: router.id, syncType: 'token_revoked', status: 'completed', details: 'Provisioning token revoked.' })
    response.json({ data: { revoked: true } })
  } catch (error) { next(error) }
})

matrixRouterProvisionRouter.post('/heartbeat', async (request, response, next) => {
  if (!database) return
  const authorization = request.get('authorization') ?? ''
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7).trim() : ''
  if (!token) return response.status(401).json({ error: { code: 'MATRIX_ROUTER_AUTH_REQUIRED', message: 'Router bearer token is required.' } })
  try {
    const [record] = await database.select().from(matrixRouterProvisioningTokens).where(eq(matrixRouterProvisioningTokens.tokenHash, tokenHash(token))).limit(1)
    if (!record || record.status !== 'active' || record.revokedAt || record.expiresAt <= new Date()) return response.status(401).json({ error: { code: 'MATRIX_ROUTER_AUTH_INVALID', message: 'Provisioning token is invalid or expired.' } })
    const body = (request.body ?? {}) as { identity?: string; model?: string; routerosVersion?: string; uptimeSeconds?: number; cpuUsage?: number; memoryUsagePercent?: number }
    const [session] = await database.select().from(matrixRouterConnectionSessions).where(eq(matrixRouterConnectionSessions.tokenId, record.id)).orderBy(desc(matrixRouterConnectionSessions.createdAt)).limit(1)
    const now = new Date()
    if (session) await database.update(matrixRouterConnectionSessions).set({ status: 'active', connectedAt: session.connectedAt ?? now, lastSeenAt: now, ipAddress: request.ip, updatedAt: now }).where(eq(matrixRouterConnectionSessions.id, session.id))
    await database.insert(matrixRouterHeartbeats).values({ businessId: record.businessId, routerId: record.routerId, sessionId: session?.id ?? null, identity: body.identity ?? null, model: body.model ?? null, routerosVersion: body.routerosVersion ?? null, ipAddress: request.ip, uptimeSeconds: body.uptimeSeconds ?? null, cpuUsage: body.cpuUsage ?? null, memoryUsagePercent: body.memoryUsagePercent ?? null })
    await database.update(matrixPlatformRouters).set({ model: body.model ?? undefined, routerosVersion: body.routerosVersion ?? undefined, status: 'online', lastSeenAt: now, lastError: null, updatedAt: now }).where(eq(matrixPlatformRouters.id, record.routerId))
    await database.insert(matrixRouterSyncHistory).values({ businessId: record.businessId, routerId: record.routerId, syncType: 'heartbeat', status: 'completed', details: 'Authenticated heartbeat received.' })
    response.json({ data: { authenticated: true, online: true } })
  } catch (error) { next(error) }
})


function startOfNairobiPeriod(now: Date, period: 'day' | 'month'): Date {
  const parts = new Map(new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).map(({ type, value }) => [type, value]))
  const year = parts.get('year')
  const month = parts.get('month')
  const day = period === 'day' ? parts.get('day') : '01'
  if (!year || !month || !day) throw new Error('Could not calculate the Nairobi reporting period.')
  return new Date(`${year}-${month}-${day}T00:00:00+03:00`)
}

function addUtcCalendarMonth(now: Date): Date {
  const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
  const lastDay = new Date(Date.UTC(nextMonth.getUTCFullYear(), nextMonth.getUTCMonth() + 1, 0)).getUTCDate()
  nextMonth.setUTCDate(Math.min(now.getUTCDate(), lastDay))
  nextMonth.setUTCHours(now.getUTCHours(), now.getUTCMinutes(), now.getUTCSeconds(), now.getUTCMilliseconds())
  return nextMonth
}

const registerLimiter = createAccountRateLimiter('matrix.register.account', { windowMs: 15 * 60_000, limit: 5 }, (request) => request.body?.email)
const loginLimiter = createAccountRateLimiter('matrix.login.account', { windowMs: 15 * 60_000, limit: 8 }, (request) => request.body?.email)

function readSessionToken(request: Request): string | null {
  const cookie = request.get('cookie')?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${cookieName}=`))
  const cookieValue = cookie?.slice(cookieName.length + 1)
  if (cookieValue && /^[A-Za-z0-9_-]{40,100}$/.test(cookieValue)) return cookieValue
  const authorization = request.get('authorization')
  const bearer = authorization?.startsWith('Bearer ') ? authorization.slice(7).trim() : ''
  return bearer && /^[A-Za-z0-9_-]{40,100}$/.test(bearer) ? bearer : null
}

function sessionCookie(token: string, expiresAt: Date): string {
  return `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Expires=${expiresAt.toUTCString()}`
}

function slugify(value: string): string {
  const slug = value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 180)
  return `${slug}-${randomBytes(3).toString('hex')}`
}

async function loadMatrixSession(request: Request): Promise<MatrixSession | null> {
  if (!database) return null
  const token = readSessionToken(request)
  if (!token) return null
  const sessionFilter = and(eq(matrixPlatformSessions.tokenHash, tokenHash(token)), gt(matrixPlatformSessions.expiresAt, new Date()))
  const [membershipSession] = await database.select({
    accountId: matrixPlatformAccounts.id,
    email: matrixPlatformAccounts.email,
    name: matrixPlatformAccounts.name,
    phone: matrixPlatformAccounts.phone,
    membershipRole: matrixPlatformMemberships.role,
    membershipPermissions: matrixPlatformMemberships.permissions,
    businessId: matrixPlatformBusinesses.id,
    businessName: matrixPlatformBusinesses.name,
    businessStatus: matrixPlatformBusinesses.status,
  }).from(matrixPlatformSessions)
    .innerJoin(matrixPlatformAccounts, eq(matrixPlatformSessions.accountId, matrixPlatformAccounts.id))
    .innerJoin(matrixPlatformMemberships, eq(matrixPlatformMemberships.accountId, matrixPlatformAccounts.id))
    .innerJoin(matrixPlatformBusinesses, eq(matrixPlatformMemberships.businessId, matrixPlatformBusinesses.id))
    .where(and(sessionFilter, eq(matrixPlatformAccounts.status, 'active'), eq(matrixPlatformMemberships.status, 'active')))
    .orderBy(desc(matrixPlatformMemberships.role), desc(matrixPlatformSessions.createdAt)).limit(1)
  if (membershipSession) {
    return {
      accountId: membershipSession.accountId,
      email: membershipSession.email,
      name: membershipSession.name,
      phone: membershipSession.phone,
      role: membershipSession.membershipRole as MatrixSession['role'],
      businessId: membershipSession.businessId,
      businessName: membershipSession.businessName,
      businessStatus: membershipSession.businessStatus,
      permissions: membershipSession.membershipPermissions ?? [],
    }
  }

  const [ownerSession] = await database.select({
    accountId: matrixPlatformAccounts.id,
    email: matrixPlatformAccounts.email,
    name: matrixPlatformAccounts.name,
    phone: matrixPlatformAccounts.phone,
    businessId: matrixPlatformBusinesses.id,
    businessName: matrixPlatformBusinesses.name,
    businessStatus: matrixPlatformBusinesses.status,
  }).from(matrixPlatformSessions)
    .innerJoin(matrixPlatformAccounts, eq(matrixPlatformSessions.accountId, matrixPlatformAccounts.id))
    .innerJoin(matrixPlatformBusinesses, eq(matrixPlatformBusinesses.ownerAccountId, matrixPlatformAccounts.id))
    .where(sessionFilter)
    .orderBy(desc(matrixPlatformSessions.createdAt)).limit(1)
  if (ownerSession) {
    return {
      accountId: ownerSession.accountId,
      email: ownerSession.email,
      name: ownerSession.name,
      phone: ownerSession.phone,
      role: 'owner',
      businessId: ownerSession.businessId,
      businessName: ownerSession.businessName,
      businessStatus: ownerSession.businessStatus,
      permissions: ['view', 'create', 'edit', 'delete', 'approve', 'export', 'manage'],
    }
  }

  const [accountSession] = await database.select({
    accountId: matrixPlatformAccounts.id,
    email: matrixPlatformAccounts.email,
    name: matrixPlatformAccounts.name,
    phone: matrixPlatformAccounts.phone,
  }).from(matrixPlatformSessions)
    .innerJoin(matrixPlatformAccounts, eq(matrixPlatformSessions.accountId, matrixPlatformAccounts.id))
    .where(sessionFilter)
    .orderBy(desc(matrixPlatformSessions.createdAt)).limit(1)
  if (!accountSession) return null
  return {
    accountId: accountSession.accountId,
    email: accountSession.email,
    name: accountSession.name,
    phone: accountSession.phone,
    role: 'staff',
    businessId: '',
    businessName: null,
    businessStatus: null,
    permissions: [],
  }
}

export async function requireMatrixSession(request: Request, response: Response, next: NextFunction) {
  try {
    const session = await loadMatrixSession(request)
    if (!session) {
      response.status(401).json({ error: { code: 'MATRIX_UNAUTHENTICATED', message: 'Sign in to access MATRIX PLATFORM.' } })
      return
    }
    response.locals.matrixSession = session
    next()
  } catch (error) {
    next(error)
  }
}

export function currentMatrixSession(response: Response): MatrixSession {
  return response.locals.matrixSession as MatrixSession
}

export function requireMatrixPermission(required: 'view' | 'create' | 'edit' | 'delete' | 'approve' | 'export' | 'manage') {
  return (request: Request, response: Response, next: NextFunction) => {
    const session = response.locals.matrixSession as MatrixSession | undefined
    if (!session) {
      response.status(401).json({ error: { code: 'MATRIX_UNAUTHENTICATED', message: 'Sign in to continue.' } })
      return
    }
    if (session.role !== 'owner' && !session.permissions.includes(required) && !session.permissions.includes('manage')) {
      response.status(403).json({ error: { code: 'MATRIX_PERMISSION_DENIED', message: 'This action is not authorized for your staff role.' } })
      return
    }
    next()
  }
}

const registerSchema = z.object({
  businessName: z.string().trim().min(2).max(160),
  businessType: z.string().trim().min(2).max(120),
  ownerName: z.string().trim().min(2).max(160),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  phone: z.string().trim().min(9).max(24),
  country: z.string().trim().min(2).max(100).default('Kenya'),
  county: z.string().trim().min(2).max(100),
  town: z.string().trim().min(2).max(120),

  password: z.string().min(12).max(128),
  confirmPassword: z.string(),
}).strict().refine((value) => value.password === value.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match.' })

matrixPlatformAuthRouter.post('/register', registerLimiter, async (request, response, next) => {
  const parsed = registerSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: { code: 'INVALID_MATRIX_REGISTRATION', message: 'Check the business and account details.' } })
    return
  }
  if (!database) {
    response.status(503).json({ error: { code: 'MATRIX_DATABASE_UNAVAILABLE', message: 'Registration is temporarily unavailable.' } })
    return
  }
  try {
    const [existing] = await database.select({ id: matrixPlatformAccounts.id }).from(matrixPlatformAccounts).where(eq(matrixPlatformAccounts.email, parsed.data.email)).limit(1)
    if (existing) {
      response.status(409).json({ error: { code: 'MATRIX_ACCOUNT_EXISTS', message: 'An account with this email already exists.' } })
      return
    }
    const passwordHash = await bcrypt.hash(parsed.data.password, 12)
    const result = await database.transaction(async (transaction) => {
      const [account] = await transaction.insert(matrixPlatformAccounts).values({
        email: parsed.data.email,
        passwordHash,
        name: parsed.data.ownerName,
        phone: parsed.data.phone,
        status: 'active',
      }).returning({ id: matrixPlatformAccounts.id })
      if (!account) throw new Error('MATRIX account creation failed.')
      const publicId = `MX-${randomBytes(5).toString('hex').toUpperCase()}`
      const [business] = await transaction.insert(matrixPlatformBusinesses).values({
        publicId,
        name: parsed.data.businessName,
        slug: slugify(parsed.data.businessName),
        businessType: parsed.data.businessType,
        ownerAccountId: account.id,
        phone: parsed.data.phone,
        email: parsed.data.email,
        country: parsed.data.country,
        county: parsed.data.county,
        town: parsed.data.town,
        address: '',
        status: 'active',
      }).returning({ id: matrixPlatformBusinesses.id, publicId: matrixPlatformBusinesses.publicId, name: matrixPlatformBusinesses.name, status: matrixPlatformBusinesses.status })
      if (!business) throw new Error('MATRIX business creation failed.')
      await transaction.insert(matrixPlatformMemberships).values({ businessId: business.id, accountId: account.id, role: 'owner', permissions: ['view', 'create', 'edit', 'delete', 'approve', 'export', 'manage'], status: 'active' })
      return { accountId: account.id, business }
    })
    const rawToken = randomBytes(32).toString('base64url')
    const expiresAt = new Date(Date.now() + sessionLifetimeMs)
    await database.insert(matrixPlatformSessions).values({ accountId: result.accountId, tokenHash: tokenHash(rawToken), expiresAt })
    response.setHeader('Set-Cookie', sessionCookie(rawToken, expiresAt))
    response.status(201).json({ data: { signedIn: true, accountType: 'matrix_business_owner', business: result.business } })
  } catch (error) { next(error) }
})

const loginSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(1).max(128),
  totp: z.string().trim().regex(/^\d{6}$/).optional(),
}).strict()

matrixPlatformAuthRouter.post('/login', loginLimiter, async (request, response, next) => {
  const parsed = loginSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_LOGIN', message: 'Enter a valid email and password.' } })
  if (!database) return response.status(503).json({ error: { code: 'MATRIX_DATABASE_UNAVAILABLE', message: 'Login is temporarily unavailable.' } })
  try {
    let account: { id: string; passwordHash: string; name: string } | undefined
    try {
      const [record] = await database.select({ id: matrixPlatformAccounts.id, passwordHash: matrixPlatformAccounts.passwordHash, name: matrixPlatformAccounts.name }).from(matrixPlatformAccounts).where(eq(matrixPlatformAccounts.email, normalizedEmail(parsed.data.email))).limit(1)
      account = record
    } catch (error) {
      if (isMissingMatrixSecurityRelation(error)) return response.status(503).json({ error: { code: 'MATRIX_DATABASE_MIGRATION_REQUIRED', message: 'MATRIX account tables are not available until the approved migrations are applied.' } })
      throw error
    }
    const validPassword = account ? await bcrypt.compare(parsed.data.password, account.passwordHash) : false
    if (!account || !validPassword) return response.status(401).json({ error: { code: 'MATRIX_INVALID_CREDENTIALS', message: 'Email or password is incorrect.' } })
    await database.update(matrixPlatformAccounts).set({ lastLoginAt: new Date(), updatedAt: new Date() }).where(eq(matrixPlatformAccounts.id, account.id))
    const rawToken = randomBytes(32).toString('base64url')
    const expiresAt = new Date(Date.now() + sessionLifetimeMs)
    await database.insert(matrixPlatformSessions).values({ accountId: account.id, tokenHash: tokenHash(rawToken), expiresAt })
    response.setHeader('Set-Cookie', sessionCookie(rawToken, expiresAt))
    response.json({ data: { signedIn: true, expiresAt: expiresAt.toISOString() } })
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code?: unknown }).code ?? '') : ''
    if (isMissingMatrixSecurityRelation(error) || code === '28P01' || code === '57P03') return response.status(503).json({ error: { code: 'MATRIX_DATABASE_UNAVAILABLE', message: 'MATRIX authentication database is temporarily unavailable.' } })
    next(error)
  }
})

matrixPlatformAuthRouter.post('/password-reset/request', async (request, response, next) => {
  const parsed = z.object({ email: z.string().trim().email().max(254) }).strict().safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_RESET_REQUEST', message: 'Enter a valid email address.' } })
  if (!database) return response.status(503).json({ error: { code: 'MATRIX_DATABASE_UNAVAILABLE', message: 'Password reset is temporarily unavailable.' } })
  try {
    const email = normalizedEmail(parsed.data.email)
    const [account] = await database.select({ id: matrixPlatformAccounts.id }).from(matrixPlatformAccounts).where(eq(matrixPlatformAccounts.email, email)).limit(1)
    if (account) {
      const resetToken = randomBytes(32).toString('base64url')
      await database.transaction(async (transaction) => {
        await transaction.update(matrixPasswordResetTokens).set({ usedAt: new Date() }).where(and(eq(matrixPasswordResetTokens.accountId, account.id), gt(matrixPasswordResetTokens.expiresAt, new Date()), sql`${matrixPasswordResetTokens.usedAt} IS NULL`))
        await transaction.insert(matrixPasswordResetTokens).values({ accountId: account.id, tokenHash: tokenHash(resetToken), expiresAt: new Date(Date.now() + 30 * 60_000) })
        const baseUrl = process.env.MARKETHUB_PUBLIC_URL?.replace(/\/$/, '') || 'https://matrixx.co.ke'
        await enqueueMarketplaceEmail(transaction, { eventKey: `matrix-password-reset:${account.id}:${Date.now()}`, to: email, kind: 'matrix_password_reset', data: { name: email, actionUrl: `${baseUrl}/matrix-password-reset?token=${encodeURIComponent(resetToken)}` } })
      })
    }
    response.json({ data: { accepted: true, message: 'If the account exists, password reset instructions will be sent.' } })
  } catch (error) { next(error) }
})

matrixPlatformAuthRouter.post('/password-reset/complete', async (request, response, next) => {
  const parsed = z.object({ token: z.string().trim().min(40).max(100), password: z.string().min(12).max(128), confirmPassword: z.string().min(12).max(128) }).strict().refine((value) => value.password === value.confirmPassword).safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_PASSWORD_RESET', message: 'The reset token or passwords are invalid.' } })
  if (!database) return response.status(503).json({ error: { code: 'MATRIX_DATABASE_UNAVAILABLE', message: 'Password reset is temporarily unavailable.' } })
  try {
    const now = new Date()
    const [reset] = await database.select({ id: matrixPasswordResetTokens.id, accountId: matrixPasswordResetTokens.accountId }).from(matrixPasswordResetTokens).where(and(eq(matrixPasswordResetTokens.tokenHash, tokenHash(parsed.data.token)), gt(matrixPasswordResetTokens.expiresAt, now), sql`${matrixPasswordResetTokens.usedAt} IS NULL`)).limit(1)
    if (!reset) return response.status(400).json({ error: { code: 'MATRIX_RESET_TOKEN_INVALID', message: 'The reset token is invalid or expired.' } })
    const passwordHash = await bcrypt.hash(parsed.data.password, 12)
    await database.transaction(async (transaction) => {
      await transaction.update(matrixPasswordResetTokens).set({ usedAt: now }).where(eq(matrixPasswordResetTokens.id, reset.id))
      await transaction.update(matrixPlatformAccounts).set({ passwordHash, updatedAt: now }).where(eq(matrixPlatformAccounts.id, reset.accountId))
      await transaction.delete(matrixPlatformSessions).where(eq(matrixPlatformSessions.accountId, reset.accountId))
      await transaction.insert(matrixPlatformAuditLogs).values({ businessId: null, actorAccountId: reset.accountId, action: 'account.password_reset_completed', resourceType: 'matrix_platform_account', resourceId: reset.accountId, metadata: { sessionsRevoked: true } })
      const [account] = await transaction.select({ email: matrixPlatformAccounts.email }).from(matrixPlatformAccounts).where(eq(matrixPlatformAccounts.id, reset.accountId)).limit(1)
      if (account) await enqueueMarketplaceEmail(transaction, { eventKey: `matrix-password-reset-completed:${reset.accountId}:${now.toISOString()}`, to: account.email, kind: 'matrix_password_reset_completed', data: { name: account.email } })
    })
    response.json({ data: { reset: true } })
  } catch (error) { next(error) }
})

matrixPlatformAuthRouter.post('/2fa/setup', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    const secret = base32Encode(randomBytes(20)).replace(/=+$/, '')
    const secretEncrypted = encryptMatrixRouterCredentials({ username: 'matrix-2fa', password: secret }, session.accountId, session.accountId)
    await database.insert(matrixAccount2fa).values({ accountId: session.accountId, secretEncrypted, enabled: false }).onConflictDoUpdate({ target: matrixAccount2fa.accountId, set: { secretEncrypted, enabled: false, verifiedAt: null, updatedAt: new Date() } })
    response.status(201).json({ data: { secret, otpauthUri: `otpauth://totp/MATRIX:${encodeURIComponent(session.email)}?secret=${secret}&issuer=MATRIX` } })
  } catch (error) { next(error) }
})

matrixPlatformAuthRouter.post('/2fa/verify', requireMatrixSession, async (request, response, next) => {
  const parsed = z.object({ code: z.string().trim().regex(/^\d{6}$/) }).strict().safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_2FA_CODE', message: 'Enter a six-digit authentication code.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    const [record] = await database.select({ secretEncrypted: matrixAccount2fa.secretEncrypted }).from(matrixAccount2fa).where(eq(matrixAccount2fa.accountId, session.accountId)).limit(1)
    if (!record) return response.status(404).json({ error: { code: 'MATRIX_2FA_NOT_SETUP', message: 'Start 2FA setup before verification.' } })
    const secret = decryptMatrixRouterCredentials(record.secretEncrypted, session.accountId, session.accountId).password
    if (!verifyTotp(secret, parsed.data.code)) return response.status(401).json({ error: { code: 'MATRIX_INVALID_TOTP', message: 'The two-factor authentication code is incorrect.' } })
    await database.update(matrixAccount2fa).set({ enabled: true, verifiedAt: new Date(), updatedAt: new Date() }).where(eq(matrixAccount2fa.accountId, session.accountId))
    await database.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'account.2fa_enabled', resourceType: 'matrix_platform_account', resourceId: session.accountId, metadata: {} })
    response.json({ data: { enabled: true } })
  } catch (error) { next(error) }
})

matrixPlatformAuthRouter.get('/me', requireMatrixSession, async (_request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  response.json({ data: currentMatrixSession(response) })
})

matrixPlatformAuthRouter.get('/profile', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    const [profile] = await database.select({ id: matrixPlatformAccounts.id, name: matrixPlatformAccounts.name, email: matrixPlatformAccounts.email, phone: matrixPlatformAccounts.phone }).from(matrixPlatformAccounts).where(eq(matrixPlatformAccounts.id, session.accountId)).limit(1)
    if (!profile) return response.status(404).json({ error: { code: 'MATRIX_ACCOUNT_NOT_FOUND', message: 'Account not found.' } })
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: profile })
  } catch (error) { next(error) }
})

matrixPlatformAuthRouter.patch('/profile', requireMatrixSession, async (request, response, next) => {
  const parsed = z.object({ name: z.string().trim().min(2).max(160).optional(), phone: z.string().trim().min(9).max(24).optional() }).strict().refine((value) => Object.keys(value).length > 0).safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_PROFILE', message: 'Enter a valid name or phone number.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    const [profile] = await database.transaction(async (transaction) => {
      const updated = await transaction.update(matrixPlatformAccounts).set({ ...parsed.data, updatedAt: new Date() }).where(eq(matrixPlatformAccounts.id, session.accountId)).returning({ id: matrixPlatformAccounts.id, name: matrixPlatformAccounts.name, email: matrixPlatformAccounts.email, phone: matrixPlatformAccounts.phone })
      if (updated[0]) await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId || null, actorAccountId: session.accountId, action: 'account.profile_updated', resourceType: 'matrix_platform_account', resourceId: session.accountId, metadata: { changedFields: Object.keys(parsed.data) } })
      return updated
    })
    if (!profile) return response.status(404).json({ error: { code: 'MATRIX_ACCOUNT_NOT_FOUND', message: 'Account not found.' } })
    response.json({ data: profile })
  } catch (error) { next(error) }
})

matrixPlatformAuthRouter.post('/profile/password', requireMatrixSession, async (request, response, next) => {
  const parsed = z.object({ currentPassword: z.string().min(1).max(128), newPassword: z.string().min(12).max(128) }).strict().refine((value) => value.currentPassword !== value.newPassword).safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_PASSWORD_CHANGE', message: 'Use a new password with at least 12 characters.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    const currentToken = readSessionToken(request)
    if (!currentToken) return response.status(401).json({ error: { code: 'MATRIX_UNAUTHENTICATED', message: 'Sign in again before changing your password.' } })
    const [account] = await database.select({ passwordHash: matrixPlatformAccounts.passwordHash }).from(matrixPlatformAccounts).where(eq(matrixPlatformAccounts.id, session.accountId)).limit(1)
    if (!account || !await bcrypt.compare(parsed.data.currentPassword, account.passwordHash)) return response.status(403).json({ error: { code: 'MATRIX_CURRENT_PASSWORD_INVALID', message: 'The current password is incorrect.' } })

    const nextToken = randomBytes(32).toString('base64url')
    const currentTokenHash = tokenHash(currentToken)
    const expiresAt = new Date(Date.now() + sessionLifetimeMs)
    const passwordHash = await bcrypt.hash(parsed.data.newPassword, 12)
    const rotated = await database.transaction(async (transaction) => {
      const [activeSession] = await transaction.update(matrixPlatformSessions).set({ tokenHash: tokenHash(nextToken), expiresAt }).where(and(eq(matrixPlatformSessions.accountId, session.accountId), eq(matrixPlatformSessions.tokenHash, currentTokenHash), gt(matrixPlatformSessions.expiresAt, new Date()))).returning({ id: matrixPlatformSessions.id })
      if (!activeSession) return false
      await transaction.delete(matrixPlatformSessions).where(and(eq(matrixPlatformSessions.accountId, session.accountId), ne(matrixPlatformSessions.tokenHash, tokenHash(nextToken))))
      await transaction.update(matrixPlatformAccounts).set({ passwordHash, updatedAt: new Date() }).where(eq(matrixPlatformAccounts.id, session.accountId))
      await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId || null, actorAccountId: session.accountId, action: 'account.password_changed', resourceType: 'matrix_platform_account', resourceId: session.accountId, metadata: { otherSessionsRevoked: true } })
      return true
    })
    if (!rotated) return response.status(401).json({ error: { code: 'MATRIX_SESSION_EXPIRED', message: 'Sign in again before changing your password.' } })
    response.setHeader('Set-Cookie', sessionCookie(nextToken, expiresAt))
    response.json({ data: { changed: true, otherSessionsRevoked: true, expiresAt: expiresAt.toISOString() } })
  } catch (error) { next(error) }
})

matrixPlatformAuthRouter.get('/sessions', requireMatrixSession, async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    const currentToken = readSessionToken(request)
    const sessions = await database.select({ id: matrixPlatformSessions.id, tokenHash: matrixPlatformSessions.tokenHash, createdAt: matrixPlatformSessions.createdAt, expiresAt: matrixPlatformSessions.expiresAt }).from(matrixPlatformSessions).where(and(eq(matrixPlatformSessions.accountId, session.accountId), gt(matrixPlatformSessions.expiresAt, new Date()))).orderBy(desc(matrixPlatformSessions.createdAt))
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: sessions.map(({ tokenHash: storedHash, ...item }) => ({ ...item, current: Boolean(currentToken && storedHash === tokenHash(currentToken)) })) })
  } catch (error) { next(error) }
})

matrixPlatformAuthRouter.post('/sessions/revoke-others', requireMatrixSession, async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    const currentToken = readSessionToken(request)
    if (!currentToken) return response.status(401).json({ error: { code: 'MATRIX_UNAUTHENTICATED', message: 'Sign in again to manage sessions.' } })
    const currentHash = tokenHash(currentToken)
    const revoked = await database.transaction(async (transaction) => {
      const deleted = await transaction.delete(matrixPlatformSessions).where(and(eq(matrixPlatformSessions.accountId, session.accountId), ne(matrixPlatformSessions.tokenHash, currentHash))).returning({ id: matrixPlatformSessions.id })
      if (deleted.length) await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId || null, actorAccountId: session.accountId, action: 'account.sessions_revoked', resourceType: 'matrix_platform_account', resourceId: session.accountId, metadata: { revokedSessionCount: deleted.length } })
      return deleted.length
    })
    response.json({ data: { revokedSessionCount: revoked } })
  } catch (error) { next(error) }
})

matrixPlatformAuthRouter.delete('/sessions/:id', requireMatrixSession, async (request, response, next) => {
  const sessionId = z.string().uuid().safeParse(request.params.id)
  if (!sessionId.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_SESSION', message: 'Select a valid session.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    const [target] = await database.select({ id: matrixPlatformSessions.id, tokenHash: matrixPlatformSessions.tokenHash }).from(matrixPlatformSessions).where(and(eq(matrixPlatformSessions.id, sessionId.data), eq(matrixPlatformSessions.accountId, session.accountId))).limit(1)
    if (!target) return response.status(404).json({ error: { code: 'MATRIX_SESSION_NOT_FOUND', message: 'Session not found.' } })
    await database.transaction(async (transaction) => {
      await transaction.delete(matrixPlatformSessions).where(and(eq(matrixPlatformSessions.id, target.id), eq(matrixPlatformSessions.accountId, session.accountId)))
      await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId || null, actorAccountId: session.accountId, action: 'account.session_revoked', resourceType: 'matrix_platform_session', resourceId: target.id, metadata: { current: target.tokenHash === tokenHash(readSessionToken(request) ?? '') } })
    })
    const current = target.tokenHash === tokenHash(readSessionToken(request) ?? '')
    if (current) response.setHeader('Set-Cookie', `${cookieName}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`)
    response.json({ data: { revoked: true, current } })
  } catch (error) { next(error) }
})

matrixPlatformAuthRouter.post('/refresh', requireMatrixSession, async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    const currentToken = readSessionToken(request)
    if (!currentToken) return response.status(401).json({ error: { code: 'MATRIX_SESSION_EXPIRED', message: 'Sign in again.' } })
    const nextToken = randomBytes(32).toString('base64url')
    const expiresAt = new Date(Date.now() + sessionLifetimeMs)
    const updated = await database.update(matrixPlatformSessions).set({ tokenHash: tokenHash(nextToken), expiresAt }).where(and(eq(matrixPlatformSessions.accountId, session.accountId), eq(matrixPlatformSessions.tokenHash, tokenHash(currentToken)), gt(matrixPlatformSessions.expiresAt, new Date()))).returning({ id: matrixPlatformSessions.id })
    if (!updated[0]) return response.status(401).json({ error: { code: 'MATRIX_SESSION_EXPIRED', message: 'Sign in again.' } })
    response.setHeader('Set-Cookie', sessionCookie(nextToken, expiresAt))
    response.json({ data: { refreshed: true, expiresAt: expiresAt.toISOString() } })
  } catch (error) { next(error) }
})

matrixPlatformAuthRouter.post('/logout', requireMatrixSession, async (request, response, next) => {
  if (!database) return
  try {
    const token = readSessionToken(request)
    if (token) await database.delete(matrixPlatformSessions).where(eq(matrixPlatformSessions.tokenHash, tokenHash(token)))
    response.setHeader('Set-Cookie', `${cookieName}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`)
    response.json({ data: { signedOut: true } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/dashboard', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const now = new Date()
    const [routers, customers, activeSessions, subscription, todayRevenue, monthlyRevenue, pendingPayments] = await Promise.all([
      database.select({ value: count() }).from(matrixPlatformRouters).where(eq(matrixPlatformRouters.businessId, session.businessId)),
      database.select({ value: count() }).from(matrixPlatformCustomers).where(eq(matrixPlatformCustomers.businessId, session.businessId)),
      database.select({ value: count() }).from(matrixPlatformHotspotSessions).where(and(eq(matrixPlatformHotspotSessions.businessId, session.businessId), eq(matrixPlatformHotspotSessions.status, 'active'))),
      database.select({ status: matrixPlatformSubscriptions.status }).from(matrixPlatformSubscriptions).where(eq(matrixPlatformSubscriptions.businessId, session.businessId)).orderBy(desc(matrixPlatformSubscriptions.createdAt)).limit(1),
      database.select({ value: sum(matrixPlatformPayments.amountKes) }).from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.businessId, session.businessId), eq(matrixPlatformPayments.purpose, 'hotspot'), eq(matrixPlatformPayments.status, 'succeeded'), gte(matrixPlatformPayments.createdAt, startOfNairobiPeriod(now, 'day')))),
      database.select({ value: sum(matrixPlatformPayments.amountKes) }).from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.businessId, session.businessId), eq(matrixPlatformPayments.purpose, 'hotspot'), eq(matrixPlatformPayments.status, 'succeeded'), gte(matrixPlatformPayments.createdAt, startOfNairobiPeriod(now, 'month')))),
      database.select({ value: count() }).from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.businessId, session.businessId), eq(matrixPlatformPayments.purpose, 'hotspot'), or(eq(matrixPlatformPayments.status, 'pending'), eq(matrixPlatformPayments.status, 'ambiguous')))),
    ])
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: { registeredRouters: routers[0]?.value ?? 0, customers: customers[0]?.value ?? 0, activeSessions: activeSessions[0]?.value ?? 0, todayRevenueKes: Number(todayRevenue[0]?.value ?? 0), monthlyRevenueKes: Number(monthlyRevenue[0]?.value ?? 0), pendingPayments: pendingPayments[0]?.value ?? 0, subscriptionStatus: subscription[0]?.status ?? 'inactive' } })
  } catch (error) { next(error) }
})

const locationSchema = z.object({ name: z.string().trim().min(2).max(160), county: z.string().trim().min(2).max(100), town: z.string().trim().min(2).max(120), address: z.string().trim().max(240).optional() }).strict()
matrixPlatformDataRouter.get('/router-overview', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [routers, activeSessions, agents, snapshots] = await Promise.all([
      database.select().from(matrixPlatformRouters).where(eq(matrixPlatformRouters.businessId, session.businessId)),
      database.select().from(matrixPlatformHotspotSessions).where(and(eq(matrixPlatformHotspotSessions.businessId, session.businessId), eq(matrixPlatformHotspotSessions.status, 'active'))),
      database.select({ status: matrixRouterAgents.status, routerId: matrixRouterAgents.routerId, lastSeenAt: matrixRouterAgents.lastSeenAt }).from(matrixRouterAgents).where(eq(matrixRouterAgents.businessId, session.businessId)),
      database.select({ routerId: matrixRouterSnapshots.routerId, payload: matrixRouterSnapshots.payload, collectedAt: matrixRouterSnapshots.collectedAt }).from(matrixRouterSnapshots).where(eq(matrixRouterSnapshots.businessId, session.businessId)).orderBy(desc(matrixRouterSnapshots.collectedAt)).limit(200),
    ])
    const onlineRouters = routers.filter((router) => router.status === 'online').length
    const latestByRouter = new Map<string, (typeof snapshots)[number]>()
    for (const snapshot of snapshots) if (!latestByRouter.has(snapshot.routerId)) latestByRouter.set(snapshot.routerId, snapshot)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: { routers, agents, activeSessions, latestSnapshots: Array.from(latestByRouter.values()), registeredRouters: routers.length, onlineRouters, offlineRouters: routers.length - onlineRouters, connectedClients: activeSessions.length, connectorAvailable: agents.some((agent) => agent.status === 'active') } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/locations', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const locations = await database.select().from(matrixPlatformLocations).where(eq(matrixPlatformLocations.businessId, session.businessId)).orderBy(desc(matrixPlatformLocations.createdAt))
    response.json({ data: locations })
  } catch (error) { next(error) }
})
matrixPlatformDataRouter.get('/business', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [business] = await database.select().from(matrixPlatformBusinesses).where(eq(matrixPlatformBusinesses.id, session.businessId)).limit(1)
    if (!business) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_NOT_FOUND', message: 'Business not found.' } })
    response.json({ data: business })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.patch('/business', requireMatrixSession, requireMatrixPermission('edit'), async (request, response, next) => {
  const parsed = z.object({ name: z.string().trim().min(2).max(160).optional(), businessType: z.string().trim().min(2).max(120).optional(), phone: z.string().trim().min(9).max(24).optional(), email: z.string().trim().email().max(254).optional(), country: z.string().trim().min(2).max(100).optional(), county: z.string().trim().min(2).max(100).optional(), town: z.string().trim().min(2).max(120).optional(), captivePortalBranding: z.record(z.string(), z.string()).optional() }).strict().safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_BUSINESS', message: 'Check the business details.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [business] = await database.update(matrixPlatformBusinesses).set({ ...parsed.data, captivePortalBranding: parsed.data.captivePortalBranding ?? undefined, updatedAt: new Date() }).where(eq(matrixPlatformBusinesses.id, session.businessId)).returning()
    if (!business) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_NOT_FOUND', message: 'Business not found.' } })
    response.json({ data: business })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/payment-settings', requireMatrixSession, requireMatrixPermission('view'), async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [config] = await database.select().from(matrixPlatformPaymentConfigs).where(and(eq(matrixPlatformPaymentConfigs.businessId, session.businessId), eq(matrixPlatformPaymentConfigs.active, true))).limit(1)
    if (!config) return response.json({ data: { configured: false, credentialsReady: false } })
    let credentialsReady = false
    try {
      const secrets = decryptMatrixDarajaSecrets(config.credentialsCiphertext, config)
      credentialsReady = getDarajaReadiness(matrixDarajaEnvironment(config, secrets)).status === 'ready'
    } catch { credentialsReady = false }
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: { configured: true, credentialsReady, version: config.version, environment: config.environment, shortcode: config.shortcode, tillNumber: config.tillNumber, transactionType: config.transactionType, updatedAt: config.updatedAt } })
  } catch (error) { next(error) }
})

const matrixPaymentSettingsSchema = z.object({
  tillNumber: z.string().trim().regex(/^\d{5,20}$/),
}).strict()

matrixPlatformDataRouter.patch('/payment-settings', requireMatrixSession, requireMatrixPermission('manage'), async (request, response, next) => {
  const parsed = matrixPaymentSettingsSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_PAYMENT_SETTINGS', message: 'Check the M-PESA merchant settings.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    if (session.role !== 'owner') return response.status(403).json({ error: { code: 'MATRIX_PAYMENT_SETTINGS_OWNER_ONLY', message: 'Only the business owner can change payment credentials.' } })
    const sharedEnvironment = process.env.MARKETPLACE_DARAJA_ENVIRONMENT === 'sandbox' ? 'sandbox' : 'production'
    const sharedShortcode = process.env.MARKETPLACE_DARAJA_SHORTCODE ?? ''
    const sharedConsumerKey = process.env.MARKETPLACE_DARAJA_CONSUMER_KEY ?? ''
    const sharedConsumerSecret = process.env.MARKETPLACE_DARAJA_CONSUMER_SECRET ?? ''
    const sharedPasskey = process.env.MARKETPLACE_DARAJA_PASSKEY ?? ''
    const readiness = getDarajaReadiness({
      ...process.env,
      MARKETPLACE_DARAJA_ENVIRONMENT: sharedEnvironment,
      MARKETPLACE_DARAJA_CONSUMER_KEY: sharedConsumerKey,
      MARKETPLACE_DARAJA_CONSUMER_SECRET: sharedConsumerSecret,
      MARKETPLACE_DARAJA_PASSKEY: sharedPasskey,
      MARKETPLACE_DARAJA_SHORTCODE: sharedShortcode,
      MARKETPLACE_DARAJA_TILL_NUMBER: parsed.data.tillNumber,
      MARKETPLACE_DARAJA_TRANSACTION_TYPE: 'CustomerBuyGoodsOnline',
    })
    if (readiness.status !== 'ready') return response.status(400).json({ error: { code: 'MATRIX_DARAJA_CONFIGURATION_INVALID', message: 'M-PESA credentials or the shared callback configuration are incomplete.' } })

    const config = await database.transaction(async (transaction) => {
      await transaction.select({ id: matrixPlatformBusinesses.id }).from(matrixPlatformBusinesses).where(eq(matrixPlatformBusinesses.id, session.businessId)).for('update').limit(1)
      const [latest] = await transaction.select({ version: matrixPlatformPaymentConfigs.version }).from(matrixPlatformPaymentConfigs).where(eq(matrixPlatformPaymentConfigs.businessId, session.businessId)).orderBy(desc(matrixPlatformPaymentConfigs.version)).limit(1)
      const version = (latest?.version ?? 0) + 1
      const credentialsCiphertext = encryptMatrixDarajaSecrets({ consumerKey: sharedConsumerKey, consumerSecret: sharedConsumerSecret, passkey: sharedPasskey }, { businessId: session.businessId, version })
      await transaction.update(matrixPlatformPaymentConfigs).set({ active: false, updatedAt: new Date() }).where(and(eq(matrixPlatformPaymentConfigs.businessId, session.businessId), eq(matrixPlatformPaymentConfigs.active, true)))
      const [created] = await transaction.insert(matrixPlatformPaymentConfigs).values({ businessId: session.businessId, version, environment: sharedEnvironment, shortcode: sharedShortcode, tillNumber: parsed.data.tillNumber, transactionType: 'CustomerBuyGoodsOnline', credentialsCiphertext, active: true, createdBy: session.accountId }).returning({ id: matrixPlatformPaymentConfigs.id, version: matrixPlatformPaymentConfigs.version, environment: matrixPlatformPaymentConfigs.environment, shortcode: matrixPlatformPaymentConfigs.shortcode, tillNumber: matrixPlatformPaymentConfigs.tillNumber, transactionType: matrixPlatformPaymentConfigs.transactionType, updatedAt: matrixPlatformPaymentConfigs.updatedAt })
      if (!created) throw new Error('MATRIX payment settings were not saved.')
      await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'payment.settings_rotated', resourceType: 'matrix_platform_payment_config', resourceId: created.id, metadata: { version, environment: created.environment, shortcode: created.shortcode, tillNumber: created.tillNumber, transactionType: created.transactionType } })
      return created
    })
    response.status(201).json({ data: { configured: true, credentialsReady: true, ...config } })
  } catch (error) {
    if (error instanceof MatrixPaymentEncryptionUnavailableError) return response.status(503).json({ error: { code: 'MATRIX_PAYMENT_ENCRYPTION_UNAVAILABLE', message: 'Server-side payment credential encryption is not configured.' } })
    next(error)
  }
})

matrixPlatformDataRouter.post('/locations', requireMatrixSession, requireMatrixPermission('create'), async (request, response, next) => {
  const parsed = locationSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_LOCATION', message: 'Check the location details.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [location] = await database.insert(matrixPlatformLocations).values({ businessId: session.businessId, ...parsed.data }).returning()
    response.status(201).json({ data: location })
  } catch (error) { next(error) }
})

const routerSchema = z.object({ name: z.string().trim().min(2).max(160), gateway: z.string().trim().refine(isIPv4, 'Enter a valid IPv4 gateway address.').optional(), model: z.string().trim().max(120).optional(), routerosVersion: z.string().trim().max(80).optional(), locationId: z.string().uuid().optional(), managementAddress: z.string().trim().max(240).optional(), connectionMethod: z.enum(['agent', 'api', 'vpn']).default('agent'), username: z.string().trim().min(1).max(160).optional(), password: z.string().min(1).max(4096).optional() }).strict().superRefine((value, context) => {
  if (value.username && !value.password) context.addIssue({ code: 'custom', message: 'RouterOS password is required when a username is supplied.', path: ['password'] })
  if (value.password && !value.username) context.addIssue({ code: 'custom', message: 'RouterOS username is required when a password is supplied.', path: ['username'] })
})
matrixPlatformDataRouter.get('/routers', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const routers = await database.select().from(matrixPlatformRouters).where(eq(matrixPlatformRouters.businessId, session.businessId)).orderBy(desc(matrixPlatformRouters.createdAt))
    const seenPendingGateways = new Set<string>()
    const uniqueRouters = routers.filter((router) => {
      if (!router.gatewayIp) return true
      if (seenPendingGateways.has(router.gatewayIp)) return false
      seenPendingGateways.add(router.gatewayIp)
      return true
    })
    response.json({ data: uniqueRouters.map((router) => ({ ...router, credentialsEncrypted: undefined })) })
  } catch (error) { next(error) }
})
matrixPlatformDataRouter.post('/routers', requireMatrixSession, requireMatrixPermission('create'), async (request, response, next) => {
  const parsed = routerSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_ROUTER', message: 'Check the router details.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    if (parsed.data.locationId) {
      const [location] = await database.select({ id: matrixPlatformLocations.id }).from(matrixPlatformLocations).where(and(eq(matrixPlatformLocations.id, parsed.data.locationId), eq(matrixPlatformLocations.businessId, session.businessId))).limit(1)
      if (!location) return response.status(404).json({ error: { code: 'MATRIX_LOCATION_NOT_FOUND', message: 'Location not found.' } })
    }
    const [router] = await database.insert(matrixPlatformRouters).values({ businessId: session.businessId, name: parsed.data.name, gatewayIp: parsed.data.gateway, model: parsed.data.model, routerosVersion: parsed.data.routerosVersion, locationId: parsed.data.locationId, managementAddress: parsed.data.managementAddress ?? (parsed.data.gateway ? `https://${parsed.data.gateway}` : undefined), connectionMethod: parsed.data.connectionMethod }).returning()
    if (!router) throw new Error('MATRIX router registration failed.')
    if (parsed.data.username && parsed.data.password) {
      const credentialsEncrypted = encryptMatrixRouterCredentials({ username: parsed.data.username, password: parsed.data.password }, session.businessId, router.id)
      await database.update(matrixPlatformRouters).set({ credentialsEncrypted, updatedAt: new Date() }).where(and(eq(matrixPlatformRouters.id, router.id), eq(matrixPlatformRouters.businessId, session.businessId)))
      router.credentialsEncrypted = credentialsEncrypted
    }
    if (isRouterSimulationEnabled()) matrixRouterSimulator.start(router.id)
    response.status(201).json({ data: { ...router, credentialsEncrypted: undefined } })
  } catch (error) { next(error) }
})

const routerPairSchema = z.object({ gatewayIp: z.string().trim().refine(isIPv4, 'Enter a valid IPv4 gateway address.'), connectionMethod: z.enum(['agent', 'api', 'vpn']).default('agent') }).strict()
matrixPlatformDataRouter.post('/routers/pair', requireMatrixSession, requireMatrixPermission('create'), async (request, response, next) => {
  const parsed = routerPairSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_ROUTER_PAIR', message: 'Enter a valid gateway address and connection method.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [existing] = await database.select().from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.businessId, session.businessId), eq(matrixPlatformRouters.gatewayIp, parsed.data.gatewayIp), eq(matrixPlatformRouters.status, 'offline'))).limit(1)
    const [existingAgent] = existing ? await database.select({ id: matrixRouterAgents.id, status: matrixRouterAgents.status }).from(matrixRouterAgents).where(and(eq(matrixRouterAgents.routerId, existing.id), eq(matrixRouterAgents.businessId, session.businessId))).limit(1) : []
    if (existing && (existing.status === 'online' || existingAgent?.status === 'active')) return response.status(409).json({ error: { code: 'MATRIX_ROUTER_ALREADY_CONNECTED', message: 'This gateway is already connected. Open the router details to manage it.' } })
    const agentId = `MXA-${randomBytes(12).toString('hex').toUpperCase()}`
    const pairingCode = randomBytes(5).toString('hex').toUpperCase()
    const now = new Date()
    const created = await database.transaction(async (transaction) => {
      let router = existing
      if (!router) {
        const [inserted] = await transaction.insert(matrixPlatformRouters).values({ businessId: session.businessId, name: `Router ${parsed.data.gatewayIp}`, gatewayIp: parsed.data.gatewayIp, connectionMethod: parsed.data.connectionMethod, managementAddress: `https://${parsed.data.gatewayIp}`, status: 'offline' }).returning()
        router = inserted
      }
      if (!router) throw new Error('MATRIX router pairing failed.')
      let agentIdForEvent = existingAgent?.id
      if (existingAgent) {
        await transaction.update(matrixRouterAgents).set({ agentId, publicKey: tokenHash(pairingCode), tokenHash: null, status: 'pending', createdAt: now, updatedAt: now }).where(eq(matrixRouterAgents.id, existingAgent.id))
      } else {
        const [insertedAgent] = await transaction.insert(matrixRouterAgents).values({ businessId: session.businessId, routerId: router.id, agentId, publicKey: tokenHash(pairingCode), tokenHash: null, status: 'pending', updatedAt: now }).returning({ id: matrixRouterAgents.id })
        agentIdForEvent = insertedAgent?.id
      }
      if (!agentIdForEvent) throw new Error('MATRIX connector pairing failed.')
      await transaction.insert(matrixRouterEvents).values({ businessId: session.businessId, routerId: router.id, agentId: agentIdForEvent, eventType: 'connector.pairing_created', payload: { connectionMethod: parsed.data.connectionMethod, reusedPendingRouter: Boolean(existing) }, severity: 'info' })
      return router
    })
    const publicOrigin = (process.env.MARKETHUB_PUBLIC_URL || process.env.PLATFORM_ORIGIN || 'https://matrixx.co.ke').replace(/\/$/, '')
    const setupCommand = `:do { /tool fetch url="${publicOrigin}/api/v1/matrix/connector/setup.rsc?code=${pairingCode}" dst-path="matrix-connect.rsc" mode=https check-certificate=yes } on-error={ :put "MATRIX: setup download failed" }; /import matrix-connect.rsc`
    response.status(201).json({ data: { router: { ...created, credentialsEncrypted: undefined }, agentId, setupCode: pairingCode, setupCommand } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/routers/discovered', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const pending = await database.select().from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.businessId, session.businessId), eq(matrixPlatformRouters.status, 'offline')))
    const candidates: Array<Record<string, unknown>> = []
    for (const router of pending) {
      const [snapshot] = await database.select({ payload: matrixRouterSnapshots.payload, collectedAt: matrixRouterSnapshots.collectedAt }).from(matrixRouterSnapshots).where(and(eq(matrixRouterSnapshots.businessId, session.businessId), eq(matrixRouterSnapshots.routerId, router.id), eq(matrixRouterSnapshots.snapshotType, 'router'))).orderBy(desc(matrixRouterSnapshots.collectedAt)).limit(1)
      const payload = snapshot?.payload ?? {}
      const detected = Array.isArray(payload.detectedRouters) ? payload.detectedRouters.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item))) : []
      for (const [index, item] of detected.entries()) {
        candidates.push({ routerId: router.id, candidateId: `${router.id}:${index}`, name: typeof item.name === 'string' ? item.name : typeof item.identity === 'string' ? item.identity : 'Detected RouterOS device', identity: item.name ?? item.identity ?? null, ipAddress: item.ipAddress ?? item.address ?? item['ip-address'] ?? null, macAddress: item.macAddress ?? item['mac-address'] ?? item.mac ?? null, model: item.model ?? null, routerosVersion: item.routerosVersion ?? null, managementAddress: item.managementAddress ?? router.managementAddress, gatewayIp: router.gatewayIp, source: item.source ?? 'routeros', observationType: item.observationType ?? 'direct', registrationEligible: item.source === 'routeros_resource', connectionStatus: router.status, status: router.status, collectedAt: snapshot?.collectedAt ?? null })
      }
    }
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: candidates })
  } catch (error) { next(error) }
})

const routerConfirmSchema = z.object({ name: z.string().trim().min(2).max(160), locationId: z.string().uuid().nullable().optional(), model: z.string().trim().max(120).nullable().optional(), routerosVersion: z.string().trim().max(80).nullable().optional(), managementAddress: z.string().trim().max(240).nullable().optional() }).strict()
matrixPlatformDataRouter.patch('/routers/:id/confirm-discovery', requireMatrixSession, requireMatrixPermission('edit'), async (request, response, next) => {
  const parsed = routerConfirmSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_ROUTER_CONFIRMATION', message: 'Confirm the discovered router details.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [router] = await database.select().from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, String(request.params.id ?? '')), eq(matrixPlatformRouters.businessId, session.businessId), eq(matrixPlatformRouters.status, 'offline'))).limit(1)
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_DISCOVERED_ROUTER_NOT_FOUND', message: 'Discovered router not found.' } })
    const [agent] = await database.select({ status: matrixRouterAgents.status }).from(matrixRouterAgents).where(and(eq(matrixRouterAgents.routerId, router.id), eq(matrixRouterAgents.businessId, session.businessId))).limit(1)
    if (router.status !== 'online' || agent?.status !== 'active') return response.status(409).json({ error: { code: 'MATRIX_ROUTER_NOT_CONNECTED', message: 'Wait for authenticated RouterOS communication and a MATRIX heartbeat before confirming this router.' } })
    if (parsed.data.locationId) {
      const [location] = await database.select({ id: matrixPlatformLocations.id }).from(matrixPlatformLocations).where(and(eq(matrixPlatformLocations.id, parsed.data.locationId), eq(matrixPlatformLocations.businessId, session.businessId))).limit(1)
      if (!location) return response.status(404).json({ error: { code: 'MATRIX_LOCATION_NOT_FOUND', message: 'The selected location is not available to this business.' } })
    }
    const [updated] = await database.update(matrixPlatformRouters).set({ name: parsed.data.name, locationId: parsed.data.locationId ?? undefined, model: parsed.data.model ?? undefined, routerosVersion: parsed.data.routerosVersion ?? undefined, managementAddress: parsed.data.managementAddress ?? undefined, lastError: null, updatedAt: new Date() }).where(and(eq(matrixPlatformRouters.id, router.id), eq(matrixPlatformRouters.businessId, session.businessId))).returning()
    await database.insert(matrixRouterEvents).values({ businessId: session.businessId, routerId: router.id, eventType: 'router.registration_confirmed', payload: { source: 'discovery', name: parsed.data.name }, severity: 'info' })
    response.json({ data: { ...updated, credentialsEncrypted: undefined } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/admin/routers', requireMarketplacePermission(['settings:manage'], 'super_admin'), async (_request, response, next) => {
  if (!database) return
  try {
    const routers = await database.select({ id: matrixPlatformRouters.id, businessId: matrixPlatformRouters.businessId, businessName: matrixPlatformBusinesses.name, name: matrixPlatformRouters.name, gatewayIp: matrixPlatformRouters.gatewayIp, managementAddress: matrixPlatformRouters.managementAddress, model: matrixPlatformRouters.model, routerosVersion: matrixPlatformRouters.routerosVersion, status: matrixPlatformRouters.status, lastSeenAt: matrixPlatformRouters.lastSeenAt, lastError: matrixPlatformRouters.lastError }).from(matrixPlatformRouters).innerJoin(matrixPlatformBusinesses, eq(matrixPlatformBusinesses.id, matrixPlatformRouters.businessId)).orderBy(desc(matrixPlatformRouters.updatedAt)).limit(500)
    response.json({ data: routers })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/admin/detections/:routerId/scans', requireMarketplacePermission(['settings:manage'], 'super_admin'), async (request, response, next) => {
  if (!database) return
  try {
    const [router] = await database.select({ id: matrixPlatformRouters.id }).from(matrixPlatformRouters).where(eq(matrixPlatformRouters.id, String(request.params.routerId ?? ''))).limit(1)
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    const scans = await database.select().from(matrixDetectionScans).where(eq(matrixDetectionScans.routerId, router.id)).orderBy(desc(matrixDetectionScans.createdAt)).limit(50)
    response.json({ data: scans })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/admin/detections/:routerId/scans', requireMarketplacePermission(['settings:manage'], 'super_admin'), async (request, response, next) => {
  const parsed = detectionScanSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_DETECTION_SCAN', message: 'Select a valid detection scan.' } })
  if (!database) return
  try {
    const [router] = await database.select({ id: matrixPlatformRouters.id, businessId: matrixPlatformRouters.businessId }).from(matrixPlatformRouters).where(eq(matrixPlatformRouters.id, String(request.params.routerId ?? ''))).limit(1)
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    const [scan] = await database.insert(matrixDetectionScans).values({ businessId: router.businessId, routerId: router.id, scanType: parsed.data.scanType, status: 'queued', evidence: {}, findings: [], recommendations: [] }).returning()
    if (!scan) throw new Error('MATRIX detection scan creation failed.')
    await database.insert(matrixRouterCommands).values({ businessId: router.businessId, routerId: router.id, commandType: `detection.${parsed.data.scanType}`, payload: { scanId: scan.id, scanType: parsed.data.scanType }, status: 'queued', expiresAt: new Date(Date.now() + 10 * 60_000) })
    response.status(202).json({ data: scan })
  } catch (error) { next(error) }
})

const packageSchema = z.object({ name: z.string().trim().min(2).max(160), description: z.string().trim().max(2000).optional(), priceKes: z.number().int().min(0).max(1000000), durationSeconds: z.number().int().min(60).max(315360000), dataLimitMb: z.number().int().min(1).max(1000000).nullable().optional(), downloadSpeedKbps: z.number().int().min(1).max(100000000).nullable().optional(), uploadSpeedKbps: z.number().int().min(1).max(100000000).nullable().optional(), deviceLimit: z.number().int().min(1).max(100).default(1), locationId: z.string().uuid().nullable().optional(), routerId: z.string().uuid().nullable().optional(), routerProfileName: z.string().trim().max(80).nullable().optional(), status: z.enum(['active', 'inactive']).default('active') }).strict()
matrixPlatformDataRouter.get('/packages', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const packages = await database.select().from(matrixPlatformHotspotPackages).where(eq(matrixPlatformHotspotPackages.businessId, session.businessId)).orderBy(desc(matrixPlatformHotspotPackages.createdAt))
    response.json({ data: packages })
  } catch (error) { next(error) }
})
matrixPlatformDataRouter.post('/packages', requireMatrixSession, requireMatrixPermission('create'), async (request, response, next) => {
  const parsed = packageSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_PACKAGE', message: 'Check the package details.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    if (parsed.data.locationId) {
      const [location] = await database.select({ id: matrixPlatformLocations.id }).from(matrixPlatformLocations).where(and(eq(matrixPlatformLocations.id, parsed.data.locationId), eq(matrixPlatformLocations.businessId, session.businessId))).limit(1)
      if (!location) return response.status(404).json({ error: { code: 'MATRIX_LOCATION_NOT_FOUND', message: 'Location not found.' } })
    }
    if (parsed.data.routerId) {
      const [router] = await database.select({ id: matrixPlatformRouters.id }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, parsed.data.routerId), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
      if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    }
    const [item] = await database.insert(matrixPlatformHotspotPackages).values({ businessId: session.businessId, name: parsed.data.name, description: parsed.data.description, priceKes: parsed.data.priceKes, durationSeconds: parsed.data.durationSeconds, dataLimitMb: parsed.data.dataLimitMb, downloadSpeedKbps: parsed.data.downloadSpeedKbps, uploadSpeedKbps: parsed.data.uploadSpeedKbps, deviceLimit: parsed.data.deviceLimit, locationId: parsed.data.locationId, routerId: parsed.data.routerId, routerProfileName: parsed.data.routerProfileName, status: parsed.data.status }).returning()
    response.status(201).json({ data: item })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/packages/:id/sync', requireMatrixSession, requireMatrixPermission('manage'), async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [item] = await database.select().from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.id, String(request.params.id ?? '')), eq(matrixPlatformHotspotPackages.businessId, session.businessId), eq(matrixPlatformHotspotPackages.status, 'active'))).limit(1)
    if (!item) return response.status(404).json({ error: { code: 'MATRIX_PACKAGE_NOT_FOUND', message: 'Active package not found.' } })
    if (!item.routerId) return response.status(409).json({ error: { code: 'MATRIX_PACKAGE_ROUTER_REQUIRED', message: 'Assign this package to a router before synchronizing its profile.' } })
    const [router] = await database.select({ id: matrixPlatformRouters.id, status: matrixPlatformRouters.status }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, item.routerId), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
    if (!router || router.status !== 'online') return response.status(409).json({ error: { code: 'MATRIX_ROUTER_OFFLINE', message: 'The router must be online from its WinBox provisioning heartbeat before package synchronization.' } })
    const profileName = item.routerProfileName?.trim()
    if (!profileName) return response.status(409).json({ error: { code: 'MATRIX_PACKAGE_PROFILE_REQUIRED', message: 'Link this package to an existing MikroTik HotSpot profile before syncing.' } })
    const [updated] = await database.update(matrixPlatformHotspotPackages).set({ routerProfileName: profileName, syncStatus: 'queued', syncError: null, updatedAt: new Date() }).where(and(eq(matrixPlatformHotspotPackages.id, item.id), eq(matrixPlatformHotspotPackages.businessId, session.businessId))).returning()
    const [command] = await database.insert(matrixRouterCommands).values({ businessId: session.businessId, routerId: router.id, commandType: 'hotspot.sync.package', payload: { packageId: item.id, profileName, durationSeconds: item.durationSeconds, downloadSpeedKbps: item.downloadSpeedKbps, uploadSpeedKbps: item.uploadSpeedKbps, deviceLimit: item.deviceLimit }, status: 'queued', expiresAt: new Date(Date.now() + 5 * 60_000), createdBy: session.accountId }).returning({ id: matrixRouterCommands.id })
    if (!command) throw new Error('HotSpot profile sync command could not be queued.')
    response.status(202).json({ data: { package: updated, commandId: command.id, status: 'queued' } })
  } catch (error) { next(error) }
})

function isPppoePackage(description: string | null | undefined): boolean {
  return /\bpppoe\b/i.test(description ?? '')
}

matrixPlatformDataRouter.get('/captive/:businessSlug/packages', async (request, response, next) => {
  if (!database) return
  try {
    const [business] = await database.select({ id: matrixPlatformBusinesses.id, name: matrixPlatformBusinesses.name, status: matrixPlatformBusinesses.status }).from(matrixPlatformBusinesses).where(eq(matrixPlatformBusinesses.slug, request.params.businessSlug)).limit(1)
    if (!business || business.status !== 'active') return response.status(404).json({ error: { code: 'MATRIX_CAPTIVE_UNAVAILABLE', message: 'This Wi-Fi portal is unavailable.' } })
    const [portal] = await database.select({ template: matrixCaptivePortals.template, enabled: matrixCaptivePortals.enabled, logoUrl: matrixCaptivePortals.logoUrl, backgroundUrl: matrixCaptivePortals.backgroundUrl, primaryColor: matrixCaptivePortals.primaryColor, welcomeMessage: matrixCaptivePortals.welcomeMessage, supportPhone: matrixCaptivePortals.supportPhone, supportEmail: matrixCaptivePortals.supportEmail, loginMethod: matrixCaptivePortals.loginMethod }).from(matrixCaptivePortals).where(eq(matrixCaptivePortals.businessId, business.id)).limit(1)
    const packageRows = await database.select({ id: matrixPlatformHotspotPackages.id, name: matrixPlatformHotspotPackages.name, description: matrixPlatformHotspotPackages.description, priceKes: matrixPlatformHotspotPackages.priceKes, durationSeconds: matrixPlatformHotspotPackages.durationSeconds, dataLimitMb: matrixPlatformHotspotPackages.dataLimitMb, deviceLimit: matrixPlatformHotspotPackages.deviceLimit, downloadSpeedKbps: matrixPlatformHotspotPackages.downloadSpeedKbps, uploadSpeedKbps: matrixPlatformHotspotPackages.uploadSpeedKbps }).from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.businessId, business.id), eq(matrixPlatformHotspotPackages.status, 'active'))).orderBy(desc(matrixPlatformHotspotPackages.priceKes))
    const packages = packageRows.filter((item) => !isPppoePackage(item.description)).map(({ description: _description, ...item }) => item)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: { business: { name: business.name }, portal: portal ?? { template: 'aurora', enabled: true, logoUrl: null, backgroundUrl: null, primaryColor: '#1769aa', welcomeMessage: null, supportPhone: null, supportEmail: null, loginMethod: 'hotspot_user' }, packages } })
  } catch (error) { next(error) }
})

const captivePaymentSchema = z.object({ phone: z.string().trim().min(9).max(24), packageId: z.string().uuid(), macAddress: z.string().trim().max(32).optional(), ipAddress: z.string().trim().max(64).optional(), loginUrl: z.string().url().max(2000).optional(), chapId: z.string().trim().max(32).optional(), chapChallenge: z.string().trim().max(512).optional(), dst: z.string().url().max(2000).optional() }).strict()
matrixPlatformDataRouter.post('/captive/:businessSlug/payments', async (request, response, next) => {
  const parsed = captivePaymentSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_PAYMENT', message: 'Enter a valid M-PESA phone number and package.' } })
  if (!database) return
  try {
    const [business] = await database.select({ id: matrixPlatformBusinesses.id, status: matrixPlatformBusinesses.status }).from(matrixPlatformBusinesses).where(eq(matrixPlatformBusinesses.slug, request.params.businessSlug)).limit(1)
    if (!business || business.status !== 'active') return response.status(404).json({ error: { code: 'MATRIX_CAPTIVE_UNAVAILABLE', message: 'This Wi-Fi portal is unavailable.' } })
    const [packageRow] = await database.select().from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.id, parsed.data.packageId), eq(matrixPlatformHotspotPackages.businessId, business.id), eq(matrixPlatformHotspotPackages.status, 'active'))).limit(1)
    if (!packageRow) return response.status(404).json({ error: { code: 'MATRIX_PACKAGE_NOT_FOUND', message: 'The selected package is unavailable.' } })
    if (isPppoePackage(packageRow.description)) return response.status(404).json({ error: { code: 'MATRIX_PACKAGE_NOT_FOUND', message: 'The selected package is unavailable for HotSpot access.' } })
    const mpesaSimulation = isMpesaSimulationEnabled()
    const [paymentConfig] = mpesaSimulation
      ? [null]
      : await database.select().from(matrixPlatformPaymentConfigs).where(and(eq(matrixPlatformPaymentConfigs.businessId, business.id), eq(matrixPlatformPaymentConfigs.active, true))).limit(1)
    if (!mpesaSimulation && !paymentConfig) return response.status(503).json({ error: { code: 'MATRIX_BUSINESS_PAYMENT_NOT_CONFIGURED', message: 'This business has not configured its M-PESA payment destination.' } })
    let merchantEnvironment: NodeJS.ProcessEnv
    if (mpesaSimulation) {
      merchantEnvironment = process.env
    } else {
      try {
        const secrets = decryptMatrixDarajaSecrets(paymentConfig!.credentialsCiphertext, paymentConfig!)
        merchantEnvironment = matrixDarajaEnvironment(paymentConfig!, secrets)
      } catch {
        return response.status(503).json({ error: { code: 'MATRIX_BUSINESS_PAYMENT_CONFIGURATION_UNAVAILABLE', message: 'The business M-PESA configuration is unavailable. Contact the business owner.' } })
      }
      if (getDarajaReadiness(merchantEnvironment).status !== 'ready') return response.status(503).json({ error: { code: 'MATRIX_BUSINESS_PAYMENT_CONFIGURATION_INVALID', message: 'The business M-PESA configuration is incomplete.' } })
    }
    let phone: string
    try { phone = normalizeKenyanPhone(parsed.data.phone) } catch { return response.status(400).json({ error: { code: 'INVALID_MATRIX_PHONE', message: 'Enter a valid Kenyan M-PESA phone number.' } }) }
    const [existingPayment] = await database.select({ id: matrixPlatformPayments.id, status: matrixPlatformPayments.status, checkoutRequestId: matrixPlatformPayments.checkoutRequestId }).from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.businessId, business.id), eq(matrixPlatformPayments.purpose, 'hotspot'), eq(matrixPlatformPayments.packageId, packageRow.id), eq(matrixPlatformPayments.phone, phone), gt(matrixPlatformPayments.createdAt, new Date(Date.now() - 15 * 60_000)), or(eq(matrixPlatformPayments.status, 'pending'), eq(matrixPlatformPayments.status, 'ambiguous')))).orderBy(desc(matrixPlatformPayments.createdAt)).limit(1)
    if (existingPayment) return response.status(202).json({ data: { status: existingPayment.status, paymentReference: existingPayment.id, paymentId: existingPayment.id, checkoutRequestId: existingPayment.checkoutRequestId, existing: true, reconciliationRequired: existingPayment.status === 'ambiguous' } })
    const [customer] = await database.select({ id: matrixPlatformCustomers.id }).from(matrixPlatformCustomers).where(and(eq(matrixPlatformCustomers.businessId, business.id), eq(matrixPlatformCustomers.phone, phone))).limit(1)
    let customerId = customer?.id
    if (!customerId) {
      const [created] = await database.insert(matrixPlatformCustomers).values({ businessId: business.id, phone }).returning({ id: matrixPlatformCustomers.id })
      customerId = created?.id
    }
    const paymentReference = `MX-${randomBytes(8).toString('hex').toUpperCase()}`
    let deviceId: string | null = null
    if (customerId && (parsed.data.macAddress || parsed.data.ipAddress)) {
      const [existingDevice] = await database.select({ id: matrixCustomerDevices.id }).from(matrixCustomerDevices).where(and(eq(matrixCustomerDevices.businessId, business.id), eq(matrixCustomerDevices.customerId, customerId), parsed.data.macAddress ? eq(matrixCustomerDevices.macAddress, parsed.data.macAddress) : eq(matrixCustomerDevices.ipAddress, parsed.data.ipAddress ?? ''))).limit(1)
      if (existingDevice) {
        await database.update(matrixCustomerDevices).set({ macAddress: parsed.data.macAddress ?? null, ipAddress: parsed.data.ipAddress ?? null, active: true, lastSeenAt: new Date(), updatedAt: new Date() }).where(eq(matrixCustomerDevices.id, existingDevice.id))
        deviceId = existingDevice.id
      } else {
        const [createdDevice] = await database.insert(matrixCustomerDevices).values({ businessId: business.id, customerId, macAddress: parsed.data.macAddress ?? null, ipAddress: parsed.data.ipAddress ?? null, active: true, lastSeenAt: new Date() }).returning({ id: matrixCustomerDevices.id })
        deviceId = createdDevice?.id ?? null
      }
    }
    const [payment] = await database.insert(matrixPlatformPayments).values({ businessId: business.id, purpose: 'hotspot', packageId: packageRow.id, customerId, paymentConfigId: mpesaSimulation ? null : paymentConfig!.id, phone, amountKes: packageRow.priceKes, status: 'pending', callbackPayload: { macAddress: parsed.data.macAddress ?? null, ipAddress: parsed.data.ipAddress ?? null, deviceId, loginUrl: parsed.data.loginUrl ?? null, chapId: parsed.data.chapId ?? null, chapChallenge: parsed.data.chapChallenge ?? null, dst: parsed.data.dst ?? null, mpesaSimulation } }).returning({ id: matrixPlatformPayments.id })
    if (!payment) throw new Error('MATRIX payment record creation failed.')
    try {
      if (mpesaSimulation) {
        const checkoutRequestId = `SIM-STK-${randomBytes(8).toString('hex').toUpperCase()}-TILL-1865761`
        await database.update(matrixPlatformPayments).set({ checkoutRequestId, merchantRequestId: `SIM-MERCHANT-${payment.id.slice(0, 8).toUpperCase()}`, updatedAt: new Date() }).where(eq(matrixPlatformPayments.id, payment.id))
        response.status(202).json({ data: { status: 'pending', paymentReference: payment.id, paymentId: payment.id, displayReference: paymentReference, simulated: true, message: 'Local M-PESA simulation ready. Confirm payment in the test controls.' } })
        return
      }
      const stk = await initiateStkPush({ phone, amountKes: packageRow.priceKes, paymentReference, description: `MATRIX ${packageRow.name}` }, { env: merchantEnvironment })
      await database.update(matrixPlatformPayments).set({ checkoutRequestId: stk.CheckoutRequestID, merchantRequestId: stk.MerchantRequestID, updatedAt: new Date() }).where(eq(matrixPlatformPayments.id, payment.id))
      response.status(202).json({ data: { status: 'pending', paymentReference: payment.id, paymentId: payment.id, displayReference: paymentReference, message: 'Check your phone and enter your M-PESA PIN.' } })
    } catch (error) {
      const definitelyFailed = error instanceof DarajaRequestError ? error.outcome === 'rejected' : error instanceof DarajaUnavailableError
      await database.update(matrixPlatformPayments).set({ status: definitelyFailed ? 'failed' : 'ambiguous', provisioningError: definitelyFailed ? 'M-PESA rejected or could not start the request.' : 'The STK request outcome is unknown; reconcile before retrying.', updatedAt: new Date() }).where(and(eq(matrixPlatformPayments.id, payment.id), eq(matrixPlatformPayments.businessId, business.id)))
      if (error instanceof DarajaUnavailableError) return response.status(503).json({ error: { code: 'DARAJA_UNAVAILABLE', message: 'M-PESA is not configured for live payment initiation.' } })
      if (definitelyFailed) return response.status(502).json({ error: { code: 'MATRIX_PAYMENT_REJECTED', message: 'M-PESA rejected the payment request.' } })
      return response.status(202).json({ data: { status: 'ambiguous', paymentReference: payment.id, paymentId: payment.id, reconciliationRequired: true } })
    }
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/captive/:businessSlug/payments/:paymentId/simulate-success', async (request, response, next) => {
  if (!isMpesaSimulationEnabled()) return response.status(404).json({ error: { code: 'MATRIX_MPESA_SIMULATION_UNAVAILABLE', message: 'M-PESA simulation is unavailable.' } })
  if (!database) return
  try {
    const [business] = await database.select({ id: matrixPlatformBusinesses.id }).from(matrixPlatformBusinesses).where(eq(matrixPlatformBusinesses.slug, request.params.businessSlug)).limit(1)
    if (!business) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_NOT_FOUND', message: 'Business portal not found.' } })
    const [payment] = await database.select({ id: matrixPlatformPayments.id, packageId: matrixPlatformPayments.packageId, customerId: matrixPlatformPayments.customerId, phone: matrixPlatformPayments.phone, callbackPayload: matrixPlatformPayments.callbackPayload }).from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.id, request.params.paymentId), eq(matrixPlatformPayments.businessId, business.id), eq(matrixPlatformPayments.purpose, 'hotspot'))).limit(1)
    if (!payment || !payment.packageId) return response.status(404).json({ error: { code: 'MATRIX_PAYMENT_NOT_FOUND', message: 'Simulated payment or package not found.' } })
    const [packageRow] = await database.select().from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.id, payment.packageId), eq(matrixPlatformHotspotPackages.businessId, business.id))).limit(1)
    if (!packageRow) return response.status(404).json({ error: { code: 'MATRIX_PACKAGE_NOT_FOUND', message: 'Simulated payment package not found.' } })
    const [router] = packageRow.routerId
      ? await database.select({ id: matrixPlatformRouters.id }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, packageRow.routerId), eq(matrixPlatformRouters.businessId, business.id))).limit(1)
      : await database.select({ id: matrixPlatformRouters.id }).from(matrixPlatformRouters).where(eq(matrixPlatformRouters.businessId, business.id)).limit(1)
    if (!router) return response.status(409).json({ error: { code: 'MATRIX_ROUTER_REQUIRED', message: 'Add a router before testing M-PESA activation.' } })
    matrixRouterSimulator.start(router.id)
    const now = new Date()
    const expiresAt = new Date(now.getTime() + packageRow.durationSeconds * 1000)
    const receiptNumber = `SIM${randomBytes(5).toString('hex').toUpperCase()}`
    await database.update(matrixPlatformPayments).set({ status: 'succeeded', receiptNumber, verifiedAt: now, provisioningStatus: 'succeeded', provisioningError: null, callbackPayload: { ...(payment.callbackPayload ?? {}), mpesaSimulation: true, simulatedAt: now.toISOString() }, updatedAt: now }).where(eq(matrixPlatformPayments.id, payment.id))
    let [activation] = await database.select().from(matrixAccessActivations).where(and(eq(matrixAccessActivations.paymentId, payment.id), eq(matrixAccessActivations.businessId, business.id))).limit(1)
    const handoff = payment.callbackPayload ?? {}
    const username = activation?.username ?? `SIM-${receiptNumber}`
    if (activation) {
      await database.update(matrixAccessActivations).set({ routerId: router.id, username, status: 'active', activatedAt: now, expiresAt, provisionAttempts: activation.provisionAttempts + 1, lastError: null, updatedAt: now }).where(eq(matrixAccessActivations.id, activation.id))
      activation = { ...activation, routerId: router.id, username, status: 'active', activatedAt: now, expiresAt, updatedAt: now }
    } else {
      const [created] = await database.insert(matrixAccessActivations).values({ businessId: business.id, routerId: router.id, packageId: packageRow.id, customerId: payment.customerId, paymentId: payment.id, deviceId: typeof handoff.deviceId === 'string' ? handoff.deviceId : null, username, status: 'active', activationType: 'payment', activatedAt: now, expiresAt }).returning()
      activation = created
    }
    if (!activation) throw new Error('MATRIX simulated activation failed.')
    await database.insert(matrixRouterCommands).values({ businessId: business.id, routerId: router.id, commandType: 'hotspot.provision.user', payload: { activationId: activation.id, username, profileName: packageRow.routerProfileName ?? `matrix-${packageRow.id.slice(0, 12)}`, macAddress: typeof handoff.macAddress === 'string' ? handoff.macAddress : null, ipAddress: typeof handoff.ipAddress === 'string' ? handoff.ipAddress : null, expiresAt: expiresAt.toISOString(), durationSeconds: packageRow.durationSeconds, dataLimitMb: packageRow.dataLimitMb, downloadSpeedKbps: packageRow.downloadSpeedKbps, uploadSpeedKbps: packageRow.uploadSpeedKbps, deviceLimit: packageRow.deviceLimit, simulated: true }, status: 'succeeded', result: { status: 'succeeded', simulated: true }, startedAt: now, completedAt: now, expiresAt: new Date(now.getTime() + 10 * 60_000), updatedAt: now })
    const [existingSession] = await database.select({ id: matrixPlatformHotspotSessions.id }).from(matrixPlatformHotspotSessions).where(and(eq(matrixPlatformHotspotSessions.businessId, business.id), eq(matrixPlatformHotspotSessions.activationId, activation.id))).limit(1)
    if (existingSession) {
      await database.update(matrixPlatformHotspotSessions).set({ routerId: router.id, ipAddress: typeof handoff.ipAddress === 'string' ? handoff.ipAddress : null, macAddress: typeof handoff.macAddress === 'string' ? handoff.macAddress : null, expiresAt, status: 'active', endedAt: null }).where(eq(matrixPlatformHotspotSessions.id, existingSession.id))
    } else {
      await database.insert(matrixPlatformHotspotSessions).values({ businessId: business.id, routerId: router.id, customerId: payment.customerId, packageId: packageRow.id, activationId: activation.id, username, ipAddress: typeof handoff.ipAddress === 'string' ? handoff.ipAddress : null, macAddress: typeof handoff.macAddress === 'string' ? handoff.macAddress : null, startedAt: now, expiresAt, status: 'active' })
    }
    response.json({ data: { status: 'connected', paymentId: payment.id, activationId: activation.id, username, expiresAt: expiresAt.toISOString(), receiptNumber, simulated: true } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/captive/:businessSlug/payments/:paymentId/simulate-expire', async (request, response, next) => {
  if (!isMpesaSimulationEnabled()) return response.status(404).json({ error: { code: 'MATRIX_MPESA_SIMULATION_UNAVAILABLE', message: 'M-PESA simulation is unavailable.' } })
  if (!database) return
  try {
    const [business] = await database.select({ id: matrixPlatformBusinesses.id }).from(matrixPlatformBusinesses).where(eq(matrixPlatformBusinesses.slug, request.params.businessSlug)).limit(1)
    if (!business) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_NOT_FOUND', message: 'Business portal not found.' } })
    const [activation] = await database.select().from(matrixAccessActivations).where(and(eq(matrixAccessActivations.paymentId, request.params.paymentId), eq(matrixAccessActivations.businessId, business.id))).limit(1)
    if (!activation) return response.status(404).json({ error: { code: 'MATRIX_ACTIVATION_NOT_FOUND', message: 'Simulated activation not found.' } })
    const now = new Date()
    await database.update(matrixAccessActivations).set({ status: 'expired', expiresAt: now, updatedAt: now }).where(eq(matrixAccessActivations.id, activation.id))
    await database.update(matrixPlatformHotspotSessions).set({ status: 'expired', endedAt: now, expiresAt: now }).where(and(eq(matrixPlatformHotspotSessions.activationId, activation.id), eq(matrixPlatformHotspotSessions.status, 'active')))
    await database.update(matrixPlatformPayments).set({ provisioningStatus: 'expired', updatedAt: now }).where(eq(matrixPlatformPayments.id, request.params.paymentId))
    await database.insert(matrixRouterCommands).values({ businessId: business.id, routerId: activation.routerId, commandType: 'hotspot.revoke.user', payload: { activationId: activation.id, username: activation.username, simulated: true }, status: 'succeeded', result: { status: 'succeeded', simulated: true }, startedAt: now, completedAt: now, expiresAt: new Date(now.getTime() + 10 * 60_000), updatedAt: now })
    response.json({ data: { status: 'expired', activationId: activation.id, username: activation.username, expiresAt: now.toISOString(), simulated: true } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.patch('/locations/:id', requireMatrixSession, requireMatrixPermission('edit'), async (request, response, next) => {
  const parsed = z.object({ name: z.string().trim().min(2).max(160).optional(), county: z.string().trim().min(2).max(100).optional(), town: z.string().trim().min(2).max(120).optional(), address: z.string().trim().max(240).nullable().optional(), status: z.enum(['active', 'inactive']).optional() }).strict().safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_LOCATION', message: 'Check the location details.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [updated] = await database.update(matrixPlatformLocations).set({ ...parsed.data, updatedAt: new Date() }).where(and(eq(matrixPlatformLocations.id, String(request.params.id ?? '')), eq(matrixPlatformLocations.businessId, session.businessId))).returning()
    if (!updated) return response.status(404).json({ error: { code: 'MATRIX_LOCATION_NOT_FOUND', message: 'Location not found.' } })
    response.json({ data: updated })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.delete('/locations/:id', requireMatrixSession, requireMatrixPermission('delete'), async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [deleted] = await database.delete(matrixPlatformLocations).where(and(eq(matrixPlatformLocations.id, String(request.params.id ?? '')), eq(matrixPlatformLocations.businessId, session.businessId))).returning({ id: matrixPlatformLocations.id })
    if (!deleted) return response.status(404).json({ error: { code: 'MATRIX_LOCATION_NOT_FOUND', message: 'Location not found.' } })
    response.json({ data: { deleted: true } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.patch('/routers/:id', requireMatrixSession, requireMatrixPermission('edit'), async (request, response, next) => {
  const parsed = z.object({ name: z.string().trim().min(2).max(160).optional(), model: z.string().trim().max(120).nullable().optional(), routerosVersion: z.string().trim().max(80).nullable().optional(), locationId: z.string().uuid().nullable().optional(), managementAddress: z.string().trim().max(240).nullable().optional(), connectionMethod: z.enum(['agent', 'api', 'vpn']).optional(), username: z.string().trim().min(1).max(160).optional(), password: z.string().min(1).max(4096).optional() }).strict().superRefine((value, context) => {
    if (value.username && !value.password) context.addIssue({ code: 'custom', message: 'RouterOS password is required when a username is supplied.', path: ['password'] })
    if (value.password && !value.username) context.addIssue({ code: 'custom', message: 'RouterOS username is required when a password is supplied.', path: ['username'] })
  }).safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_ROUTER', message: 'Check the router details.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    if (parsed.data.locationId) {
      const [location] = await database.select({ id: matrixPlatformLocations.id }).from(matrixPlatformLocations).where(and(eq(matrixPlatformLocations.id, parsed.data.locationId), eq(matrixPlatformLocations.businessId, session.businessId))).limit(1)
      if (!location) return response.status(404).json({ error: { code: 'MATRIX_LOCATION_NOT_FOUND', message: 'Location not found.' } })
    }
    const updates: Record<string, unknown> = { name: parsed.data.name, model: parsed.data.model, routerosVersion: parsed.data.routerosVersion, locationId: parsed.data.locationId, managementAddress: parsed.data.managementAddress, connectionMethod: parsed.data.connectionMethod, updatedAt: new Date() }
    if (parsed.data.username && parsed.data.password) {
      updates.credentialsEncrypted = encryptMatrixRouterCredentials({ username: parsed.data.username, password: parsed.data.password }, session.businessId, String(request.params.id ?? ''))
    }
    const [updated] = await database.update(matrixPlatformRouters).set(updates).where(and(eq(matrixPlatformRouters.id, String(request.params.id ?? '')), eq(matrixPlatformRouters.businessId, session.businessId))).returning()
    if (!updated) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    response.json({ data: { ...updated, credentialsEncrypted: undefined } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.delete('/routers/:id', requireMatrixSession, requireMatrixPermission('delete'), async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [deleted] = await database.delete(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, String(request.params.id ?? '')), eq(matrixPlatformRouters.businessId, session.businessId))).returning({ id: matrixPlatformRouters.id })
    if (!deleted) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    response.json({ data: { deleted: true } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/routers/:id/test', requireMatrixSession, async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [router] = await database.select({ id: matrixPlatformRouters.id, managementAddress: matrixPlatformRouters.managementAddress, credentialsEncrypted: matrixPlatformRouters.credentialsEncrypted }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, String(request.params.id ?? '')), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    if (!router.managementAddress || !router.credentialsEncrypted) {
      await database.update(matrixPlatformRouters).set({ lastError: 'Management address or encrypted RouterOS credentials are missing.', updatedAt: new Date() }).where(and(eq(matrixPlatformRouters.id, router.id), eq(matrixPlatformRouters.businessId, session.businessId)))
      return response.status(409).json({ error: { code: 'MATRIX_ROUTER_DIRECT_CREDENTIALS_REQUIRED', message: 'Register a management address and RouterOS credentials before testing direct API access.' } })
    }
    try {
      const credentials = decryptMatrixRouterCredentials(router.credentialsEncrypted, session.businessId, router.id)
      const resource = await probeRouterOsRest({ managementAddress: router.managementAddress, credentials })
      const now = new Date()
      await database.update(matrixPlatformRouters).set({ status: 'online', lastSeenAt: now, lastError: null, updatedAt: now }).where(and(eq(matrixPlatformRouters.id, router.id), eq(matrixPlatformRouters.businessId, session.businessId)))
      await database.insert(matrixRouterSnapshots).values({ businessId: session.businessId, routerId: router.id, snapshotType: 'system.resource.direct', payload: resource, collectedAt: now })
      response.json({ data: { status: 'connected', connected: true, resource } })
    } catch (error) {
      const message = error instanceof MatrixRouterCredentialError ? error.message : 'RouterOS direct API probe failed.'
      await database.update(matrixPlatformRouters).set({ status: 'offline', lastError: message, updatedAt: new Date() }).where(and(eq(matrixPlatformRouters.id, router.id), eq(matrixPlatformRouters.businessId, session.businessId)))
      return response.status(502).json({ error: { code: 'MATRIX_ROUTER_DIRECT_API_FAILED', message } })
    }
  } catch (error) { next(error) }
})

const routerSimulationActionSchema = z.object({
  action: z.enum(['start', 'stop', 'restart', 'disconnect-wan', 'reconnect-wan', 'interface-enable', 'interface-disable', 'interface-disconnect', 'interface-reconnect', 'generate-upload', 'generate-download', 'high-traffic', 'port-errors', 'overload', 'authentication-failure', 'timeout', 'clear-fault', 'device-connect', 'device-disconnect']),
  interfaceName: z.string().regex(/^ether[1-5]$/).optional(),
  deviceId: z.string().regex(/^sim-[a-z0-9-]+$/).optional(),
}).strict().superRefine((value, context) => {
  if (['interface-enable', 'interface-disable', 'interface-disconnect', 'interface-reconnect', 'port-errors'].includes(value.action) && !value.interfaceName) {
    context.addIssue({ code: 'custom', message: 'Select an interface for this simulator action.', path: ['interfaceName'] })
  }
  if (['device-connect', 'device-disconnect'].includes(value.action) && !value.deviceId) {
    context.addIssue({ code: 'custom', message: 'Select a simulated device for this action.', path: ['deviceId'] })
  }
})

matrixPlatformDataRouter.get('/routers/:id/simulation', requireMatrixSession, requireMatrixPermission('view'), async (request, response, next) => {
  if (!isRouterSimulationEnabled()) return response.status(404).json({ error: { code: 'MATRIX_SIMULATOR_UNAVAILABLE', message: 'Development simulation is unavailable.' } })
  if (!database) return response.status(503).json({ error: { code: 'MATRIX_SIMULATOR_UNAVAILABLE', message: 'Development simulation is unavailable.' } })
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const routerId = String(request.params.id ?? '')
    const [router] = await database.select({ id: matrixPlatformRouters.id }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, routerId), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: { available: true, enabled: true, state: matrixRouterSimulator.get(routerId) } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/routers/:id/simulation/actions', requireMatrixSession, requireMatrixPermission('manage'), async (request, response, next) => {
  if (!isRouterSimulationEnabled()) return response.status(404).json({ error: { code: 'MATRIX_SIMULATOR_UNAVAILABLE', message: 'Development simulation is unavailable.' } })
  if (!database) return response.status(503).json({ error: { code: 'MATRIX_SIMULATOR_UNAVAILABLE', message: 'Development simulation is unavailable.' } })
  const parsed = routerSimulationActionSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_SIMULATOR_ACTION', message: 'Select a supported simulator action.' } })
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const routerId = String(request.params.id ?? '')
    const [router] = await database.select({ id: matrixPlatformRouters.id }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, routerId), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    const action = parsed.data.action as SimulatorAction
    const state = action === 'start'
      ? matrixRouterSimulator.start(routerId)
      : action === 'stop'
        ? matrixRouterSimulator.stop(routerId)
        : matrixRouterSimulator.act(routerId, action, parsed.data.interfaceName ?? parsed.data.deviceId)
    if (!state) return response.status(409).json({ error: { code: 'MATRIX_SIMULATOR_NOT_RUNNING', message: 'Start the development simulator first.' } })
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: { state } })
  } catch (error) {
    response.status(400).json({ error: { code: 'MATRIX_SIMULATOR_ACTION_FAILED', message: error instanceof Error ? error.message : 'Simulator action failed.' } })
  }
})

matrixPlatformDataRouter.get('/routers/:id/snapshot', requireMatrixSession, async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [router] = await database.select({ id: matrixPlatformRouters.id }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, String(request.params.id ?? '')), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    const [snapshot] = await database.select().from(matrixRouterSnapshots).where(and(eq(matrixRouterSnapshots.routerId, router.id), eq(matrixRouterSnapshots.businessId, session.businessId))).orderBy(desc(matrixRouterSnapshots.collectedAt)).limit(1)
    if (!snapshot) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_SNAPSHOT_NOT_FOUND', message: 'No connector snapshot has been reported yet.' } })
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: snapshot })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/routers/:id/commands', requireMatrixSession, async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [router] = await database.select({ id: matrixPlatformRouters.id }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, String(request.params.id ?? '')), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    const commands = await database.select({ id: matrixRouterCommands.id, commandType: matrixRouterCommands.commandType, payload: matrixRouterCommands.payload, status: matrixRouterCommands.status, result: matrixRouterCommands.result, error: matrixRouterCommands.error, queuedAt: matrixRouterCommands.queuedAt, startedAt: matrixRouterCommands.startedAt, completedAt: matrixRouterCommands.completedAt }).from(matrixRouterCommands).where(and(eq(matrixRouterCommands.routerId, router.id), eq(matrixRouterCommands.businessId, session.businessId))).orderBy(desc(matrixRouterCommands.queuedAt)).limit(50)
    response.json({ data: commands })
  } catch (error) { next(error) }
})

const routerCommandSchema = z.object({ commandType: z.enum(['hotspot.disconnect.user', 'hotspot.list.profiles', 'system.restart']), payload: z.record(z.string(), z.unknown()).default({}), confirmed: z.literal(true).optional() }).strict().superRefine((value, context) => {
  if (value.commandType === 'system.restart' && value.confirmed !== true) context.addIssue({ code: 'custom', message: 'Router restart requires explicit confirmation.', path: ['confirmed'] })
  if (value.commandType === 'hotspot.disconnect.user' && (typeof value.payload.username !== 'string' || !value.payload.username.trim())) context.addIssue({ code: 'custom', message: 'A HotSpot username is required.', path: ['payload', 'username'] })
})
matrixPlatformDataRouter.post('/routers/:id/commands', requireMatrixSession, requireMatrixPermission('manage'), async (request, response, next) => {
  if (request.body?.commandType === 'system.restart' && request.body?.confirmed !== true) return response.status(409).json({ error: { code: 'MATRIX_COMMAND_CONFIRMATION_REQUIRED', message: 'Confirm the physical router restart before queuing this command.' } })
  const parsed = routerCommandSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_ROUTER_COMMAND', message: parsed.error.issues[0]?.message ?? 'Select a supported router command.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [router] = await database.select({ id: matrixPlatformRouters.id, status: matrixPlatformRouters.status }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, String(request.params.id ?? '')), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    if (router.status !== 'online') return response.status(409).json({ error: { code: 'MATRIX_ROUTER_OFFLINE', message: 'The router must have a recent authenticated WinBox heartbeat before remote commands can be queued.' } })
    const [command] = await database.insert(matrixRouterCommands).values({ businessId: session.businessId, routerId: router.id, commandType: parsed.data.commandType, payload: parsed.data.payload, status: 'queued', expiresAt: new Date(Date.now() + 5 * 60_000), createdBy: session.accountId }).returning({ id: matrixRouterCommands.id, commandType: matrixRouterCommands.commandType, status: matrixRouterCommands.status, queuedAt: matrixRouterCommands.queuedAt })
    if (!command) throw new Error('MATRIX router command could not be queued.')
    await database.insert(matrixRouterEvents).values({ businessId: session.businessId, routerId: router.id, eventType: 'router.command_queued', payload: { commandId: command.id, commandType: command.commandType }, severity: 'warning' })
    response.status(202).json({ data: command })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/commands/:commandId/retry', requireMatrixSession, requireMatrixPermission('manage'), async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [command] = await database.select().from(matrixRouterCommands).where(and(eq(matrixRouterCommands.id, String(request.params.commandId ?? '')), eq(matrixRouterCommands.businessId, session.businessId))).limit(1)
    if (!command) return response.status(404).json({ error: { code: 'MATRIX_COMMAND_NOT_FOUND', message: 'Command not found.' } })
    if (!['failed', 'expired'].includes(command.status)) return response.status(409).json({ error: { code: 'MATRIX_COMMAND_NOT_RETRYABLE', message: 'Only failed or expired commands can be retried.' } })
    const [router] = await database.select({ status: matrixPlatformRouters.status }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, command.routerId), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
    if (router?.status !== 'online') return response.status(409).json({ error: { code: 'MATRIX_ROUTER_OFFLINE', message: 'The router must be online from WinBox provisioning before retrying this command.' } })
    const [updated] = await database.update(matrixRouterCommands).set({ status: 'queued', error: null, result: null, startedAt: null, completedAt: null, expiresAt: new Date(Date.now() + 5 * 60_000), updatedAt: new Date() }).where(and(eq(matrixRouterCommands.id, command.id), eq(matrixRouterCommands.businessId, session.businessId))).returning({ id: matrixRouterCommands.id, status: matrixRouterCommands.status })
    response.status(202).json({ data: updated })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.patch('/packages/:id', requireMatrixSession, requireMatrixPermission('edit'), async (request, response, next) => {
  const parsed = z.object({ name: z.string().trim().min(2).max(160).optional(), description: z.string().trim().max(2000).nullable().optional(), priceKes: z.number().int().min(0).max(1000000).optional(), durationSeconds: z.number().int().min(60).max(315360000).optional(), dataLimitMb: z.number().int().min(1).max(1000000).nullable().optional(), downloadSpeedKbps: z.number().int().min(1).max(100000000).nullable().optional(), uploadSpeedKbps: z.number().int().min(1).max(100000000).nullable().optional(), deviceLimit: z.number().int().min(1).max(100).optional(), locationId: z.string().uuid().nullable().optional(), routerId: z.string().uuid().nullable().optional(), status: z.enum(['active', 'inactive']).optional() }).strict().safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_PACKAGE', message: 'Check the package details.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    if (parsed.data.locationId) {
      const [location] = await database.select({ id: matrixPlatformLocations.id }).from(matrixPlatformLocations).where(and(eq(matrixPlatformLocations.id, parsed.data.locationId), eq(matrixPlatformLocations.businessId, session.businessId))).limit(1)
      if (!location) return response.status(404).json({ error: { code: 'MATRIX_LOCATION_NOT_FOUND', message: 'Location not found.' } })
    }
    if (parsed.data.routerId) {
      const [router] = await database.select({ id: matrixPlatformRouters.id }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, parsed.data.routerId), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
      if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    }
    const [updated] = await database.update(matrixPlatformHotspotPackages).set({ ...parsed.data, updatedAt: new Date() }).where(and(eq(matrixPlatformHotspotPackages.id, String(request.params.id ?? '')), eq(matrixPlatformHotspotPackages.businessId, session.businessId))).returning()
    if (!updated) return response.status(404).json({ error: { code: 'MATRIX_PACKAGE_NOT_FOUND', message: 'Package not found.' } })
    response.json({ data: updated })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.delete('/packages/:id', requireMatrixSession, requireMatrixPermission('delete'), async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [deleted] = await database.update(matrixPlatformHotspotPackages).set({ status: 'inactive', syncStatus: 'pending_delete', updatedAt: new Date() }).where(and(eq(matrixPlatformHotspotPackages.id, String(request.params.id ?? '')), eq(matrixPlatformHotspotPackages.businessId, session.businessId))).returning({ id: matrixPlatformHotspotPackages.id, routerId: matrixPlatformHotspotPackages.routerId, routerProfileName: matrixPlatformHotspotPackages.routerProfileName })
    if (!deleted) return response.status(404).json({ error: { code: 'MATRIX_PACKAGE_NOT_FOUND', message: 'Package not found.' } })
    let commandId: string | null = null
    if (deleted.routerId && deleted.routerProfileName?.startsWith('MX-')) {
      const [router] = await database.select({ id: matrixPlatformRouters.id }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, deleted.routerId), eq(matrixPlatformRouters.businessId, session.businessId), eq(matrixPlatformRouters.status, 'online'))).limit(1)
      const [agent] = router ? await database.select({ id: matrixRouterAgents.id }).from(matrixRouterAgents).where(and(eq(matrixRouterAgents.routerId, router.id), eq(matrixRouterAgents.businessId, session.businessId), eq(matrixRouterAgents.status, 'active'))).limit(1) : [undefined]
      if (router && agent) {
        const [command] = await database.insert(matrixRouterCommands).values({ businessId: session.businessId, routerId: router.id, commandType: 'hotspot.delete.package', payload: { packageId: deleted.id, profileName: deleted.routerProfileName }, status: 'queued', expiresAt: new Date(Date.now() + 5 * 60_000), createdBy: session.accountId }).returning({ id: matrixRouterCommands.id })
        commandId = command?.id ?? null
      }
    }
    response.json({ data: { deactivated: true, commandId } })
  } catch (error) { next(error) }
})

const matrixCustomerQuerySchema = z.object({ q: z.string().trim().min(1).max(100).optional(), status: z.enum(['active', 'suspended']).optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }).strict()
matrixPlatformDataRouter.get('/customers', requireMatrixSession, requireMatrixPermission('view'), async (request, response, next) => {
  const parsed = matrixCustomerQuerySchema.safeParse(request.query)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_CUSTOMER_QUERY', message: 'Check the customer search and filters.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const conditions = [eq(matrixPlatformCustomers.businessId, session.businessId)]
    if (parsed.data.status) conditions.push(eq(matrixPlatformCustomers.status, parsed.data.status))
    if (parsed.data.q) {
      const pattern = `%${parsed.data.q.replace(/[\\%_]/g, '\\$&')}%`
      conditions.push(or(ilike(matrixPlatformCustomers.name, pattern), ilike(matrixPlatformCustomers.phone, pattern))!)
    }
    const customers = await database.select().from(matrixPlatformCustomers).where(and(...conditions)).orderBy(desc(matrixPlatformCustomers.createdAt)).limit(parsed.data.limit)
    response.json({ data: customers })
  } catch (error) { next(error) }
})

const matrixCustomerCreateSchema = z.object({ name: z.string().trim().min(2).max(160).optional(), phone: z.string().trim().min(9).max(24) }).strict()
matrixPlatformDataRouter.post('/customers', requireMatrixSession, requireMatrixPermission('create'), async (request, response, next) => {
  const parsed = matrixCustomerCreateSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_CUSTOMER', message: 'Enter a valid customer name and phone number.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    let phone: string
    try { phone = normalizeKenyanPhone(parsed.data.phone) }
    catch { return response.status(400).json({ error: { code: 'INVALID_MATRIX_PHONE', message: 'Enter a valid Kenyan phone number.' } }) }
    const [existing] = await database.select({ id: matrixPlatformCustomers.id }).from(matrixPlatformCustomers).where(and(eq(matrixPlatformCustomers.businessId, session.businessId), eq(matrixPlatformCustomers.phone, phone))).limit(1)
    if (existing) return response.status(409).json({ error: { code: 'MATRIX_CUSTOMER_EXISTS', message: 'A customer with this phone number already exists.' } })
    const [customer] = await database.transaction(async (transaction) => {
      const created = await transaction.insert(matrixPlatformCustomers).values({ businessId: session.businessId, name: parsed.data.name ?? null, phone }).returning()
      if (created[0]) await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'customer.created', resourceType: 'matrix_platform_customer', resourceId: created[0].id, metadata: { phone } })
      return created
    })
    response.status(201).json({ data: customer })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.patch('/customers/:id', requireMatrixSession, requireMatrixPermission('edit'), async (request, response, next) => {
  const parsed = z.object({ name: z.string().trim().max(160).nullable().optional(), status: z.enum(['active', 'suspended']).optional() }).strict().safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_CUSTOMER', message: 'Check the customer details.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [updated] = await database.transaction(async (transaction) => {
      const result = await transaction.update(matrixPlatformCustomers).set({ ...parsed.data, updatedAt: new Date() }).where(and(eq(matrixPlatformCustomers.id, String(request.params.id ?? '')), eq(matrixPlatformCustomers.businessId, session.businessId))).returning()
      if (result[0]) await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'customer.updated', resourceType: 'matrix_platform_customer', resourceId: result[0].id, metadata: { changedFields: Object.keys(parsed.data) } })
      return result
    })
    if (!updated) return response.status(404).json({ error: { code: 'MATRIX_CUSTOMER_NOT_FOUND', message: 'Customer not found.' } })
    response.json({ data: updated })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.delete('/customers/:id', requireMatrixSession, requireMatrixPermission('delete'), async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [customer] = await database.transaction(async (transaction) => {
      const updated = await transaction.update(matrixPlatformCustomers).set({ status: 'suspended', updatedAt: new Date() }).where(and(eq(matrixPlatformCustomers.id, String(request.params.id ?? '')), eq(matrixPlatformCustomers.businessId, session.businessId))).returning()
      if (updated[0]) await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'customer.deactivated', resourceType: 'matrix_platform_customer', resourceId: updated[0].id, metadata: {} })
      return updated
    })
    if (!customer) return response.status(404).json({ error: { code: 'MATRIX_CUSTOMER_NOT_FOUND', message: 'Customer not found.' } })
    response.json({ data: { deactivated: true } })
  } catch (error) { next(error) }
})

const matrixDeviceQuerySchema = z.object({ q: z.string().trim().min(1).max(100).optional(), status: z.enum(['active', 'inactive']).optional(), limit: z.coerce.number().int().min(1).max(100).default(50), offset: z.coerce.number().int().min(0).max(100000).default(0) }).strict()
matrixPlatformDataRouter.get('/devices', requireMatrixSession, requireMatrixPermission('view'), async (request, response, next) => {
  const parsed = matrixDeviceQuerySchema.safeParse(request.query)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_DEVICE_QUERY', message: 'Check the device search and filters.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const conditions = [eq(matrixCustomerDevices.businessId, session.businessId)]
    if (parsed.data.status) conditions.push(eq(matrixCustomerDevices.active, parsed.data.status === 'active'))
    if (parsed.data.q) {
      const pattern = `%${parsed.data.q.replace(/[\\%_]/g, '\\$&')}%`
      conditions.push(or(ilike(matrixCustomerDevices.macAddress, pattern), ilike(matrixCustomerDevices.ipAddress, pattern), ilike(matrixCustomerDevices.deviceName, pattern), ilike(matrixPlatformCustomers.name, pattern), ilike(matrixPlatformCustomers.phone, pattern))!)
    }
    const [devices, total] = await Promise.all([
      database.select({ id: matrixCustomerDevices.id, customerId: matrixCustomerDevices.customerId, customerName: matrixPlatformCustomers.name, customerPhone: matrixPlatformCustomers.phone, macAddress: matrixCustomerDevices.macAddress, ipAddress: matrixCustomerDevices.ipAddress, deviceName: matrixCustomerDevices.deviceName, firstSeenAt: matrixCustomerDevices.firstSeenAt, lastSeenAt: matrixCustomerDevices.lastSeenAt, active: matrixCustomerDevices.active }).from(matrixCustomerDevices).innerJoin(matrixPlatformCustomers, and(eq(matrixPlatformCustomers.id, matrixCustomerDevices.customerId), eq(matrixPlatformCustomers.businessId, session.businessId))).where(and(...conditions)).orderBy(desc(matrixCustomerDevices.lastSeenAt)).limit(parsed.data.limit).offset(parsed.data.offset),
      database.select({ value: count() }).from(matrixCustomerDevices).innerJoin(matrixPlatformCustomers, and(eq(matrixPlatformCustomers.id, matrixCustomerDevices.customerId), eq(matrixPlatformCustomers.businessId, session.businessId))).where(and(...conditions)),
    ])
    response.json({ data: { devices, total: total[0]?.value ?? 0, limit: parsed.data.limit, offset: parsed.data.offset } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/sessions', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const sessions = await database.select().from(matrixPlatformHotspotSessions).where(eq(matrixPlatformHotspotSessions.businessId, session.businessId)).orderBy(desc(matrixPlatformHotspotSessions.startedAt))
    response.json({ data: sessions })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/sessions/:id/disconnect', requireMatrixSession, requireMatrixPermission('manage'), async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [target] = await database.select({ id: matrixPlatformHotspotSessions.id, routerId: matrixPlatformHotspotSessions.routerId, username: matrixPlatformHotspotSessions.username }).from(matrixPlatformHotspotSessions).where(and(eq(matrixPlatformHotspotSessions.id, String(request.params.id ?? '')), eq(matrixPlatformHotspotSessions.businessId, session.businessId), eq(matrixPlatformHotspotSessions.status, 'active'))).limit(1)
    if (!target) return response.status(404).json({ error: { code: 'MATRIX_SESSION_NOT_FOUND', message: 'Active session not found.' } })
    const [router] = await database.select({ status: matrixPlatformRouters.status }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, target.routerId), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
    if (router?.status !== 'online') return response.status(409).json({ error: { code: 'MATRIX_ROUTER_OFFLINE', message: 'The router must be online through WinBox provisioning before a session can be disconnected.' } })
    const queued = await database.transaction(async (transaction) => {
      const [updatedSession] = await transaction.update(matrixPlatformHotspotSessions).set({ status: 'disconnect_pending' }).where(and(eq(matrixPlatformHotspotSessions.id, target.id), eq(matrixPlatformHotspotSessions.businessId, session.businessId), eq(matrixPlatformHotspotSessions.status, 'active'))).returning({ id: matrixPlatformHotspotSessions.id, routerId: matrixPlatformHotspotSessions.routerId, username: matrixPlatformHotspotSessions.username })
      if (!updatedSession) return null
      const [command] = await transaction.insert(matrixRouterCommands).values({ businessId: session.businessId, routerId: updatedSession.routerId, commandType: 'hotspot.disconnect.user', payload: { username: updatedSession.username, hotspotSessionId: updatedSession.id }, status: 'queued', expiresAt: new Date(Date.now() + 5 * 60_000), createdBy: session.accountId }).returning({ id: matrixRouterCommands.id })
      if (!command) throw new Error('MATRIX session disconnect command could not be queued.')
      await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'hotspot_session.disconnect_queued', resourceType: 'matrix_platform_hotspot_session', resourceId: updatedSession.id, metadata: { routerId: updatedSession.routerId, commandId: command.id } })
      return { commandId: command.id }
    })
    if (!queued) return response.status(409).json({ error: { code: 'MATRIX_SESSION_NOT_ACTIVE', message: 'The session is no longer active or already has a disconnect request.' } })
    response.status(202).json({ data: { disconnectRequested: true, executed: false, commandId: queued.commandId, status: 'queued' } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/vouchers', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const vouchers = await database.select({ id: matrixPlatformVouchers.id, batchId: matrixPlatformVouchers.batchId, packageId: matrixPlatformVouchers.packageId, codeHint: matrixPlatformVouchers.codeHint, status: matrixPlatformVouchers.status, expiresAt: matrixPlatformVouchers.expiresAt, redeemedAt: matrixPlatformVouchers.redeemedAt, createdAt: matrixPlatformVouchers.createdAt }).from(matrixPlatformVouchers).where(eq(matrixPlatformVouchers.businessId, session.businessId)).orderBy(desc(matrixPlatformVouchers.createdAt))
    response.json({ data: vouchers })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/voucher-batches', requireMatrixSession, requireMatrixPermission('view'), async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const batches = await database.select({ id: matrixPlatformVoucherBatches.id, batchReference: matrixPlatformVoucherBatches.batchReference, packageId: matrixPlatformVoucherBatches.packageId, packageName: matrixPlatformHotspotPackages.name, quantity: matrixPlatformVoucherBatches.quantity, expiresAt: matrixPlatformVoucherBatches.expiresAt, createdAt: matrixPlatformVoucherBatches.createdAt, createdBy: matrixPlatformVoucherBatches.createdBy }).from(matrixPlatformVoucherBatches).innerJoin(matrixPlatformHotspotPackages, and(eq(matrixPlatformVoucherBatches.packageId, matrixPlatformHotspotPackages.id), eq(matrixPlatformVoucherBatches.businessId, matrixPlatformHotspotPackages.businessId))).where(eq(matrixPlatformVoucherBatches.businessId, session.businessId)).orderBy(desc(matrixPlatformVoucherBatches.createdAt)).limit(100)
    response.json({ data: batches })
  } catch (error) { next(error) }
})

const voucherSchema = z.object({ packageId: z.string().uuid(), quantity: z.number().int().min(1).max(500).default(1), expiresAt: z.string().datetime().nullable().optional() }).strict()
matrixPlatformDataRouter.post('/vouchers', requireMatrixSession, requireMatrixPermission('create'), async (request, response, next) => {
  const parsed = voucherSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_VOUCHER', message: 'Check package, quantity and expiry.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [packageRow] = await database.select({ id: matrixPlatformHotspotPackages.id }).from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.id, parsed.data.packageId), eq(matrixPlatformHotspotPackages.businessId, session.businessId))).limit(1)
    if (!packageRow) return response.status(404).json({ error: { code: 'MATRIX_PACKAGE_NOT_FOUND', message: 'Package not found.' } })
    const expiresAt = parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null
    if (expiresAt && expiresAt <= new Date()) return response.status(400).json({ error: { code: 'MATRIX_VOUCHER_EXPIRY_INVALID', message: 'Voucher expiry must be in the future.' } })
    const plainCodes: string[] = []
    const rows: Array<typeof matrixPlatformVouchers.$inferInsert> = []
    for (let index = 0; index < parsed.data.quantity; index += 1) {
      const plain = randomBytes(6).toString('base64url').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10)
      plainCodes.push(plain)
      rows.push({ businessId: session.businessId, packageId: packageRow.id, codeHash: tokenHash(plain), codeHint: plain.slice(-4), status: 'unused', expiresAt })
    }
    const batchReference = `MXVB-${randomBytes(8).toString('hex').toUpperCase()}`
    const batch = await database.transaction(async (transaction) => {
      const [created] = await transaction.insert(matrixPlatformVoucherBatches).values({ businessId: session.businessId, packageId: packageRow.id, createdBy: session.accountId, batchReference, quantity: plainCodes.length, expiresAt }).returning({ id: matrixPlatformVoucherBatches.id, batchReference: matrixPlatformVoucherBatches.batchReference })
      if (!created) throw new Error('MATRIX voucher batch could not be created.')
      await transaction.insert(matrixPlatformVouchers).values(rows.map((row) => ({ ...row, batchId: created.id })))
      await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'voucher.batch_created', resourceType: 'matrix_platform_voucher_batch', resourceId: created.id, metadata: { packageId: packageRow.id, quantity: plainCodes.length, expiresAt: expiresAt?.toISOString() ?? null } })
      return created
    })
    response.status(201).json({ data: { ...batch, created: plainCodes.length, codes: plainCodes } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/payments', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const payments = await database.select({
      id: matrixPlatformPayments.id,
      status: matrixPlatformPayments.status,
      phone: matrixPlatformPayments.phone,
      amountKes: matrixPlatformPayments.amountKes,
      receiptNumber: matrixPlatformPayments.receiptNumber,
      checkoutRequestId: matrixPlatformPayments.checkoutRequestId,
      provisioningStatus: matrixPlatformPayments.provisioningStatus,
      provisioningError: matrixPlatformPayments.provisioningError,
      createdAt: matrixPlatformPayments.createdAt,
      updatedAt: matrixPlatformPayments.updatedAt,
      businessName: matrixPlatformBusinesses.name,
      packageId: matrixPlatformHotspotPackages.id,
      packageName: matrixPlatformHotspotPackages.name,
      locationName: matrixPlatformLocations.name,
      customerName: matrixPlatformCustomers.name,
      routerId: matrixPlatformRouters.id,
      routerName: matrixPlatformRouters.name,
      routerStatus: matrixPlatformRouters.status,
      routerLastSeenAt: matrixPlatformRouters.lastSeenAt,
      activationId: matrixAccessActivations.id,
      activationStatus: matrixAccessActivations.status,
      hotspotUsername: matrixAccessActivations.username,
      activationExpiresAt: matrixAccessActivations.expiresAt,
      activationError: matrixAccessActivations.lastError,
      deviceMacAddress: matrixCustomerDevices.macAddress,
      callbackPayload: matrixPlatformPayments.callbackPayload,
    }).from(matrixPlatformPayments)
      .leftJoin(matrixPlatformBusinesses, eq(matrixPlatformPayments.businessId, matrixPlatformBusinesses.id))
      .leftJoin(matrixPlatformHotspotPackages, eq(matrixPlatformPayments.packageId, matrixPlatformHotspotPackages.id))
      .leftJoin(matrixPlatformLocations, eq(matrixPlatformHotspotPackages.locationId, matrixPlatformLocations.id))
      .leftJoin(matrixPlatformCustomers, eq(matrixPlatformPayments.customerId, matrixPlatformCustomers.id))
      .leftJoin(matrixPlatformRouters, eq(matrixPlatformHotspotPackages.routerId, matrixPlatformRouters.id))
      .leftJoin(matrixAccessActivations, eq(matrixPlatformPayments.id, matrixAccessActivations.paymentId))
      .leftJoin(matrixCustomerDevices, eq(matrixAccessActivations.deviceId, matrixCustomerDevices.id))
      .where(and(eq(matrixPlatformPayments.businessId, session.businessId), eq(matrixPlatformPayments.purpose, 'hotspot')))
      .orderBy(desc(matrixPlatformPayments.createdAt))
    response.json({ data: payments })
  } catch (error) { next(error) }
})

const matrixInvoiceQuerySchema = z.object({ q: z.string().trim().min(1).max(100).optional(), status: z.enum(['paid', 'issued', 'void']).optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }).strict()
matrixPlatformDataRouter.get('/invoices', requireMatrixSession, requireMatrixPermission('view'), async (request, response, next) => {
  const parsed = matrixInvoiceQuerySchema.safeParse(request.query)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_INVOICE_QUERY', message: 'Check the invoice search and filters.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const conditions = [eq(matrixPlatformInvoices.businessId, session.businessId)]
    if (parsed.data.status) conditions.push(eq(matrixPlatformInvoices.status, parsed.data.status))
    if (parsed.data.q) {
      const pattern = `%${parsed.data.q.replace(/[\\%_]/g, '\\$&')}%`
      conditions.push(or(ilike(matrixPlatformInvoices.invoiceReference, pattern), ilike(matrixPlatformInvoices.customerPhone, pattern))!)
    }
    const invoices = await database.select().from(matrixPlatformInvoices).where(and(...conditions)).orderBy(desc(matrixPlatformInvoices.issuedAt)).limit(parsed.data.limit)
    response.json({ data: invoices })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/invoices/:id', requireMatrixSession, requireMatrixPermission('view'), async (request, response, next) => {
  const invoiceId = z.string().uuid().safeParse(request.params.id)
  if (!invoiceId.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_INVOICE', message: 'Select a valid invoice.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [invoice] = await database.select().from(matrixPlatformInvoices).where(and(eq(matrixPlatformInvoices.id, invoiceId.data), eq(matrixPlatformInvoices.businessId, session.businessId))).limit(1)
    if (!invoice) return response.status(404).json({ error: { code: 'MATRIX_INVOICE_NOT_FOUND', message: 'Invoice not found.' } })
    const entries = await database.select({ id: matrixPlatformLedgerEntries.id, entryType: matrixPlatformLedgerEntries.entryType, amountKes: matrixPlatformLedgerEntries.amountKes, createdAt: matrixPlatformLedgerEntries.createdAt, metadata: matrixPlatformLedgerEntries.metadata }).from(matrixPlatformLedgerEntries).where(and(eq(matrixPlatformLedgerEntries.invoiceId, invoice.id), eq(matrixPlatformLedgerEntries.businessId, session.businessId))).orderBy(desc(matrixPlatformLedgerEntries.createdAt))
    response.json({ data: { ...invoice, ledgerEntries: entries } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/payments/:id/retry-provisioning', requireMatrixSession, requireMatrixPermission('manage'), async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [payment] = await database.select({ id: matrixPlatformPayments.id, packageId: matrixPlatformPayments.packageId, customerId: matrixPlatformPayments.customerId, receiptNumber: matrixPlatformPayments.receiptNumber, status: matrixPlatformPayments.status, callbackPayload: matrixPlatformPayments.callbackPayload }).from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.id, String(request.params.id ?? '')), eq(matrixPlatformPayments.businessId, session.businessId))).limit(1)
    if (!payment || payment.status !== 'succeeded') return response.status(409).json({ error: { code: 'MATRIX_PAYMENT_NOT_RETRYABLE', message: 'Only a verified successful payment can be provisioned.' } })
    const [packageRow] = payment.packageId ? await database.select().from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.id, payment.packageId), eq(matrixPlatformHotspotPackages.businessId, session.businessId))).limit(1) : [undefined]
    const [router] = packageRow?.routerId ? await database.select({ id: matrixPlatformRouters.id, status: matrixPlatformRouters.status }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, packageRow.routerId), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1) : [undefined]
    if (!packageRow || !router || router.status !== 'online') return response.status(409).json({ error: { code: 'MATRIX_ROUTER_OFFLINE', message: 'The package router must be online through its WinBox provisioning heartbeat before provisioning.' } })
    let [activation] = await database.select().from(matrixAccessActivations).where(and(eq(matrixAccessActivations.paymentId, payment.id), eq(matrixAccessActivations.businessId, session.businessId))).limit(1)
    if (activation?.status === 'active') return response.json({ data: { status: 'connected', activationId: activation.id } })
    const now = new Date()
    const handoff = payment.callbackPayload && typeof payment.callbackPayload === 'object' ? payment.callbackPayload : {}
    const macAddress = typeof handoff.macAddress === 'string' ? handoff.macAddress : undefined
    const ipAddress = typeof handoff.ipAddress === 'string' ? handoff.ipAddress : undefined
    const profileName = packageRow.routerProfileName ?? `matrix-${packageRow.id.slice(0, 12)}`
    const username = activation?.username ?? `MX-${payment.receiptNumber?.replace(/[^A-Z0-9]/gi, '').slice(0, 12).toUpperCase() || randomBytes(6).toString('hex').toUpperCase()}`
    const expiresAt = activation?.expiresAt && activation.expiresAt.getTime() > now.getTime() ? activation.expiresAt : new Date(now.getTime() + packageRow.durationSeconds * 1000)
    if (activation) {
      await database.update(matrixAccessActivations).set({ status: 'queued', username, expiresAt, provisionAttempts: activation.provisionAttempts + 1, lastError: null, updatedAt: now }).where(and(eq(matrixAccessActivations.id, activation.id), eq(matrixAccessActivations.businessId, session.businessId)))
    } else {
      const [created] = await database.insert(matrixAccessActivations).values({ businessId: session.businessId, routerId: router.id, packageId: packageRow.id, customerId: payment.customerId, paymentId: payment.id, username, status: 'queued', activationType: 'payment', expiresAt }).returning()
      activation = created
    }
    if (!activation) throw new Error('MATRIX access activation could not be created.')
    const queuedCommands = await database.select({ payload: matrixRouterCommands.payload }).from(matrixRouterCommands).where(and(eq(matrixRouterCommands.routerId, router.id), or(eq(matrixRouterCommands.status, 'queued'), eq(matrixRouterCommands.status, 'running'))))
    if (queuedCommands.some((command) => command.payload && typeof command.payload === 'object' && command.payload.activationId === activation?.id)) {
      await database.update(matrixPlatformPayments).set({ provisioningStatus: 'queued', provisioningError: null, updatedAt: now }).where(eq(matrixPlatformPayments.id, payment.id))
      return response.status(202).json({ data: { status: 'queued', activationId: activation.id } })
    }
    if (packageRow.syncStatus !== 'synced') {
      await database.update(matrixPlatformHotspotPackages).set({ syncStatus: 'pending', syncError: null, routerProfileName: profileName, updatedAt: now }).where(eq(matrixPlatformHotspotPackages.id, packageRow.id))
      await database.insert(matrixRouterCommands).values({ businessId: session.businessId, routerId: router.id, commandType: 'hotspot.sync.package', payload: { packageId: packageRow.id, profileName, name: packageRow.name, durationSeconds: packageRow.durationSeconds, dataLimitMb: packageRow.dataLimitMb, downloadSpeedKbps: packageRow.downloadSpeedKbps, uploadSpeedKbps: packageRow.uploadSpeedKbps, deviceLimit: packageRow.deviceLimit, status: packageRow.status }, status: 'queued', expiresAt: new Date(now.getTime() + 10 * 60_000) })
    }
    await database.insert(matrixRouterCommands).values({ businessId: session.businessId, routerId: router.id, commandType: 'hotspot.provision.user', payload: { activationId: activation.id, username, profileName, macAddress, ipAddress, expiresAt: expiresAt.toISOString(), durationSeconds: packageRow.durationSeconds, dataLimitMb: packageRow.dataLimitMb, downloadSpeedKbps: packageRow.downloadSpeedKbps, uploadSpeedKbps: packageRow.uploadSpeedKbps, deviceLimit: packageRow.deviceLimit }, status: 'queued', expiresAt: new Date(now.getTime() + 10 * 60_000) })
    await database.update(matrixPlatformPayments).set({ provisioningStatus: 'queued', provisioningError: null, updatedAt: now }).where(eq(matrixPlatformPayments.id, payment.id))
    response.status(202).json({ data: { status: 'queued', activationId: activation.id } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/payments/:id/check-router', requireMatrixSession, async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    const [payment] = await database.select({ packageId: matrixPlatformPayments.packageId }).from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.id, String(request.params.id ?? '')), eq(matrixPlatformPayments.businessId, session.businessId))).limit(1)
    const [packageRow] = payment?.packageId ? await database.select({ routerId: matrixPlatformHotspotPackages.routerId }).from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.id, payment.packageId), eq(matrixPlatformHotspotPackages.businessId, session.businessId))).limit(1) : [undefined]
    const [router] = packageRow?.routerId ? await database.select({ status: matrixPlatformRouters.status, lastSeenAt: matrixPlatformRouters.lastSeenAt, lastError: matrixPlatformRouters.lastError }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, packageRow.routerId), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1) : [undefined]
    const [agent] = packageRow?.routerId ? await database.select({ status: matrixRouterAgents.status, lastSeenAt: matrixRouterAgents.lastSeenAt }).from(matrixRouterAgents).where(and(eq(matrixRouterAgents.routerId, packageRow.routerId), eq(matrixRouterAgents.businessId, session.businessId))).limit(1) : [undefined]
    response.json({ data: { routerStatus: router?.status ?? 'missing', routerLastSeenAt: router?.lastSeenAt ?? null, routerError: router?.lastError ?? null, agentStatus: agent?.status ?? 'missing', agentLastSeenAt: agent?.lastSeenAt ?? null } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/payments/:id/reconcile', requireMatrixSession, async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    const [payment] = await database.select({ id: matrixPlatformPayments.id, status: matrixPlatformPayments.status }).from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.id, String(request.params.id ?? '')), eq(matrixPlatformPayments.businessId, session.businessId))).limit(1)
    if (!payment || payment.status !== 'succeeded') return response.status(409).json({ error: { code: 'MATRIX_PAYMENT_NOT_RECONCILABLE', message: 'Only a verified successful payment can be reconciled.' } })
    const [activation] = await database.select({ status: matrixAccessActivations.status, username: matrixAccessActivations.username, lastError: matrixAccessActivations.lastError }).from(matrixAccessActivations).where(and(eq(matrixAccessActivations.paymentId, payment.id), eq(matrixAccessActivations.businessId, session.businessId))).limit(1)
    const provisioningStatus = activation?.status === 'active' ? 'succeeded' : activation?.status === 'failed' ? 'failed' : activation?.status === 'provisioning' ? 'provisioned' : activation ? 'queued' : 'pending'
    await database.update(matrixPlatformPayments).set({ provisioningStatus, provisioningError: activation?.status === 'failed' ? activation.lastError ?? 'Router provisioning failed.' : null, updatedAt: new Date() }).where(eq(matrixPlatformPayments.id, payment.id))
    response.json({ data: { status: activation?.status === 'active' ? 'connected' : activation?.status === 'failed' ? 'failed' : 'activating', provisioningStatus, hotspotUsername: activation?.status === 'active' ? activation.username : null } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/subscriptions/plans', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const plans = await database.select().from(matrixPlatformSubscriptionPlans).where(eq(matrixPlatformSubscriptionPlans.active, true)).orderBy(desc(matrixPlatformSubscriptionPlans.sortOrder))
    response.json({ data: plans })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/subscriptions/current', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [subscription] = await database.select().from(matrixPlatformSubscriptions).where(eq(matrixPlatformSubscriptions.businessId, session.businessId)).orderBy(desc(matrixPlatformSubscriptions.createdAt)).limit(1)
    let plan = null
    if (subscription) [plan] = await database.select().from(matrixPlatformSubscriptionPlans).where(eq(matrixPlatformSubscriptionPlans.id, subscription.planId)).limit(1)
    response.json({ data: { subscription: subscription ?? null, plan: plan ?? null } })
  } catch (error) { next(error) }
})

const subscriptionSchema = z.object({ planId: z.string().uuid() }).strict()
matrixPlatformDataRouter.post('/subscriptions/select', requireMatrixSession, requireMatrixPermission('approve'), async (request, response, next) => {
  const parsed = subscriptionSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_SUBSCRIPTION', message: 'Select a valid plan.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [plan] = await database.select().from(matrixPlatformSubscriptionPlans).where(and(eq(matrixPlatformSubscriptionPlans.id, parsed.data.planId), eq(matrixPlatformSubscriptionPlans.active, true))).limit(1)
    if (!plan) return response.status(404).json({ error: { code: 'MATRIX_PLAN_NOT_FOUND', message: 'Subscription plan not found.' } })
    let phone: string | null = null
    if (plan.monthlyPriceKes > 0) {
      try { phone = normalizeKenyanPhone(session.phone) }
      catch { return response.status(400).json({ error: { code: 'MATRIX_SUBSCRIPTION_PHONE_REQUIRED', message: 'Add a valid M-PESA phone number to your profile before selecting a paid plan.' } }) }
    }
    const paymentReference = `MXPL-${randomBytes(6).toString('hex').toUpperCase()}`
    const reservation = await database.transaction(async (transaction) => {
      const [business] = await transaction.select({ id: matrixPlatformBusinesses.id }).from(matrixPlatformBusinesses).where(eq(matrixPlatformBusinesses.id, session.businessId)).for('update').limit(1)
      if (!business) return { kind: 'missing_business' as const }
      const [pendingPayment] = await transaction.select({ id: matrixPlatformPayments.id, checkoutRequestId: matrixPlatformPayments.checkoutRequestId, callbackPayload: matrixPlatformPayments.callbackPayload }).from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.businessId, session.businessId), eq(matrixPlatformPayments.purpose, 'subscription'), or(eq(matrixPlatformPayments.status, 'pending'), eq(matrixPlatformPayments.status, 'ambiguous')))).orderBy(desc(matrixPlatformPayments.createdAt)).limit(1)
      if (pendingPayment) {
        const payload = pendingPayment.callbackPayload && typeof pendingPayment.callbackPayload === 'object' ? pendingPayment.callbackPayload : {}
        return { kind: 'pending_payment' as const, paymentId: pendingPayment.id, checkoutRequestId: pendingPayment.checkoutRequestId, planId: typeof payload.planId === 'string' ? payload.planId : null }
      }

      const now = new Date()
      await transaction.update(matrixPlatformSubscriptions).set({ status: 'cancelled', updatedAt: now }).where(and(eq(matrixPlatformSubscriptions.businessId, session.businessId), eq(matrixPlatformSubscriptions.status, 'pending')))
      const [subscription] = await transaction.insert(matrixPlatformSubscriptions).values({ businessId: session.businessId, planId: plan.id, status: plan.monthlyPriceKes > 0 ? 'pending' : 'active', startsAt: plan.monthlyPriceKes > 0 ? null : now, expiresAt: plan.monthlyPriceKes > 0 ? null : addUtcCalendarMonth(now) }).returning()
      if (!subscription) throw new Error('MATRIX subscription creation failed.')
      await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'subscription.plan_selected', resourceType: 'matrix_platform_subscription', resourceId: subscription.id, metadata: { planId: plan.id, planCode: plan.code } })
      if (plan.monthlyPriceKes === 0) {
        await transaction.update(matrixPlatformSubscriptions).set({ status: 'cancelled', updatedAt: now }).where(and(eq(matrixPlatformSubscriptions.businessId, session.businessId), ne(matrixPlatformSubscriptions.id, subscription.id), or(eq(matrixPlatformSubscriptions.status, 'active'), eq(matrixPlatformSubscriptions.status, 'grace'))))
        await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'subscription.activated', resourceType: 'matrix_platform_subscription', resourceId: subscription.id, metadata: { planId: plan.id, paymentRequired: false } })
        return { kind: 'free' as const, subscription }
      }

      const [payment] = await transaction.insert(matrixPlatformPayments).values({ businessId: session.businessId, purpose: 'subscription', phone: phone!, amountKes: plan.monthlyPriceKes, status: 'pending', provisioningStatus: 'not_required', callbackPayload: { planId: plan.id, subscriptionId: subscription.id, paymentReference } }).returning({ id: matrixPlatformPayments.id })
      if (!payment) throw new Error('MATRIX subscription payment could not be created.')
      return { kind: 'payment' as const, subscription, paymentId: payment.id }
    })

    if (reservation.kind === 'missing_business') return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_NOT_FOUND', message: 'Business not found.' } })
    if (reservation.kind === 'pending_payment' && reservation.planId !== parsed.data.planId) return response.status(409).json({ error: { code: 'MATRIX_SUBSCRIPTION_PAYMENT_PENDING', message: 'Complete or reconcile the current plan payment before selecting another plan.' } })
    if (reservation.kind === 'pending_payment') return response.status(202).json({ data: { status: 'pending', paymentId: reservation.paymentId, checkoutRequestId: reservation.checkoutRequestId, paymentRequired: true, existing: true } })
    if (reservation.kind === 'free') return response.status(201).json({ data: { subscription: reservation.subscription, plan, paymentRequired: false } })

    let stk
    try {
      stk = await initiateStkPush({ phone: phone!, amountKes: plan.monthlyPriceKes, paymentReference, description: `MATRIX ${plan.name} subscription` })
    } catch (error) {
      const definitivelyFailed = error instanceof DarajaRequestError ? error.outcome === 'rejected' : error instanceof DarajaUnavailableError
      if (definitivelyFailed) {
        const message = error instanceof Error ? error.message : 'M-PESA is unavailable.'
        await database.update(matrixPlatformPayments).set({ status: 'failed', provisioningError: message.slice(0, 240), updatedAt: new Date() }).where(and(eq(matrixPlatformPayments.id, reservation.paymentId), eq(matrixPlatformPayments.businessId, session.businessId)))
        await database.update(matrixPlatformSubscriptions).set({ status: 'payment_failed', updatedAt: new Date() }).where(and(eq(matrixPlatformSubscriptions.id, reservation.subscription.id), eq(matrixPlatformSubscriptions.businessId, session.businessId)))
        if (error instanceof DarajaUnavailableError) return response.status(503).json({ error: { code: 'DARAJA_UNAVAILABLE', message: 'M-PESA is not configured for live subscription payments.' } })
        return response.status(502).json({ error: { code: 'MATRIX_SUBSCRIPTION_PAYMENT_FAILED', message: 'M-PESA rejected the subscription payment request.' } })
      }
      response.status(202).json({ data: { status: 'pending', paymentId: reservation.paymentId, paymentRequired: true, reconciliationRequired: true } })
      return
    }
    await database.update(matrixPlatformPayments).set({ checkoutRequestId: stk.CheckoutRequestID, merchantRequestId: stk.MerchantRequestID, updatedAt: new Date() }).where(and(eq(matrixPlatformPayments.id, reservation.paymentId), eq(matrixPlatformPayments.businessId, session.businessId)))
    response.status(202).json({ data: { status: 'pending', paymentId: reservation.paymentId, checkoutRequestId: stk.CheckoutRequestID, paymentRequired: true } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/staff', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const staff = await database.select({ membershipId: matrixPlatformMemberships.id, accountId: matrixPlatformAccounts.id, name: matrixPlatformAccounts.name, email: matrixPlatformAccounts.email, role: matrixPlatformMemberships.role, permissions: matrixPlatformMemberships.permissions, status: matrixPlatformMemberships.status }).from(matrixPlatformMemberships).innerJoin(matrixPlatformAccounts, eq(matrixPlatformMemberships.accountId, matrixPlatformAccounts.id)).where(eq(matrixPlatformMemberships.businessId, session.businessId)).orderBy(desc(matrixPlatformMemberships.createdAt))
    response.json({ data: staff })
  } catch (error) { next(error) }
})

const staffSchema = z.object({ name: z.string().trim().min(2).max(160), email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()), role: z.enum(['manager', 'cashier', 'technical_staff', 'customer_support', 'staff']), permissions: z.array(z.enum(['view', 'create', 'edit', 'delete', 'approve', 'export', 'manage'])).max(7).default(['view']) }).strict()
matrixPlatformDataRouter.post('/staff', requireMatrixSession, requireMatrixPermission('manage'), async (request, response, next) => {
  const parsed = staffSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_STAFF', message: 'Check staff details and role.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    if (!['owner', 'manager'].includes(session.role)) return response.status(403).json({ error: { code: 'MATRIX_STAFF_MANAGE_DENIED', message: 'Only owners or managers can manage staff.' } })
    const [existingAccount] = await database.select({ id: matrixPlatformAccounts.id }).from(matrixPlatformAccounts).where(eq(matrixPlatformAccounts.email, parsed.data.email)).limit(1)
    let account = existingAccount
    if (!account) {
      const temporaryPassword = await bcrypt.hash(randomBytes(16).toString('base64url'), 12)
      const [createdAccount] = await database.insert(matrixPlatformAccounts).values({ email: parsed.data.email, passwordHash: temporaryPassword, name: parsed.data.name, phone: '', status: 'pending' }).returning({ id: matrixPlatformAccounts.id })
      account = createdAccount
    }
    if (!account) throw new Error('MATRIX staff account creation failed.')
    const [membership] = await database.insert(matrixPlatformMemberships).values({ businessId: session.businessId, accountId: account.id, role: parsed.data.role, permissions: parsed.data.permissions, status: 'active' }).onConflictDoUpdate({ target: [matrixPlatformMemberships.businessId, matrixPlatformMemberships.accountId], set: { role: parsed.data.role, permissions: parsed.data.permissions, status: 'active', updatedAt: new Date() } }).returning()
    if (!membership) throw new Error('MATRIX staff membership creation failed.')
    await database.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'staff.membership_assigned', resourceType: 'matrix_platform_membership', resourceId: membership.id, metadata: { email: parsed.data.email, role: parsed.data.role } })
    response.status(201).json({ data: { membership, invited: true } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.patch('/staff/:membershipId', requireMatrixSession, requireMatrixPermission('manage'), async (request, response, next) => {
  const parsed = z.object({ role: z.enum(['manager', 'cashier', 'technical_staff', 'customer_support', 'staff']).optional(), permissions: z.array(z.enum(['view', 'create', 'edit', 'delete', 'approve', 'export', 'manage'])).optional(), status: z.enum(['active', 'suspended']).optional() }).strict().safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_STAFF', message: 'Check staff role or status.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    if (!['owner', 'manager'].includes(session.role)) return response.status(403).json({ error: { code: 'MATRIX_STAFF_MANAGE_DENIED', message: 'Only owners or managers can manage staff.' } })
    const membershipId = String(request.params.membershipId ?? '')
    const [current] = await database.select({ accountId: matrixPlatformMemberships.accountId }).from(matrixPlatformMemberships).where(and(eq(matrixPlatformMemberships.id, membershipId), eq(matrixPlatformMemberships.businessId, session.businessId))).limit(1)
    if (!current) return response.status(404).json({ error: { code: 'MATRIX_STAFF_NOT_FOUND', message: 'Staff membership not found.' } })
    if (current.accountId === session.accountId) return response.status(403).json({ error: { code: 'MATRIX_STAFF_SELF_CHANGE_DENIED', message: 'You cannot change or suspend your own staff membership.' } })
    const [updated] = await database.transaction(async (transaction) => {
      const changed = await transaction.update(matrixPlatformMemberships).set({ ...parsed.data, updatedAt: new Date() }).where(and(eq(matrixPlatformMemberships.id, membershipId), eq(matrixPlatformMemberships.businessId, session.businessId))).returning()
      if (changed[0]) await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'staff.membership_updated', resourceType: 'matrix_platform_membership', resourceId: membershipId, metadata: parsed.data })
      return changed
    })
    if (!updated) return response.status(404).json({ error: { code: 'MATRIX_STAFF_NOT_FOUND', message: 'Staff membership not found.' } })
    response.json({ data: updated })
  } catch (error) { next(error) }
})

const supportTicketQuerySchema = z.object({ status: z.enum(['open', 'in_progress', 'resolved', 'closed']).optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }).strict()
matrixPlatformDataRouter.get('/referrals', requireMatrixSession, requireMatrixPermission('view'), async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [codes, referrals, rewards] = await Promise.all([
      database.select({ id: matrixPlatformReferralCodes.id, code: matrixPlatformReferralCodes.code, rewardKes: matrixPlatformReferralCodes.rewardKes, status: matrixPlatformReferralCodes.status, createdAt: matrixPlatformReferralCodes.createdAt }).from(matrixPlatformReferralCodes).where(eq(matrixPlatformReferralCodes.businessId, session.businessId)).orderBy(desc(matrixPlatformReferralCodes.createdAt)).limit(20),
      database.select({ id: matrixPlatformReferrals.id, status: matrixPlatformReferrals.status, qualifyingEvent: matrixPlatformReferrals.qualifyingEvent, rewardedAt: matrixPlatformReferrals.rewardedAt, createdAt: matrixPlatformReferrals.createdAt }).from(matrixPlatformReferrals).where(eq(matrixPlatformReferrals.businessId, session.businessId)).orderBy(desc(matrixPlatformReferrals.createdAt)).limit(100),
      database.select({ id: matrixPlatformReferralRewards.id, amountKes: matrixPlatformReferralRewards.amountKes, status: matrixPlatformReferralRewards.status, approvedAt: matrixPlatformReferralRewards.approvedAt, paidAt: matrixPlatformReferralRewards.paidAt, createdAt: matrixPlatformReferralRewards.createdAt }).from(matrixPlatformReferralRewards).where(eq(matrixPlatformReferralRewards.businessId, session.businessId)).orderBy(desc(matrixPlatformReferralRewards.createdAt)).limit(100),
    ])
    response.json({ data: { codes, referrals, rewards } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/referrals/code', requireMatrixSession, requireMatrixPermission('manage'), async (request, response, next) => {
  const parsed = z.object({ rewardKes: z.number().int().min(0).max(1000000).default(0) }).strict().safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_REFERRAL', message: 'Check the referral reward amount.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    if (session.role !== 'owner') return response.status(403).json({ error: { code: 'MATRIX_REFERRAL_OWNER_REQUIRED', message: 'Only the business owner can create referral codes.' } })
    const code = randomBytes(6).toString('base64url').replace(/[^A-Za-z0-9]/g, '').slice(0, 12).toUpperCase()
    const [created] = await database.transaction(async (transaction) => {
      const rows = await transaction.insert(matrixPlatformReferralCodes).values({ businessId: session.businessId, accountId: session.accountId, code, rewardKes: parsed.data.rewardKes }).returning()
      if (rows[0]) await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'referral.code_created', resourceType: 'matrix_platform_referral_code', resourceId: rows[0].id, metadata: { rewardKes: parsed.data.rewardKes } })
      return rows
    })
    if (!created) throw new Error('MATRIX referral code could not be created.')
    response.status(201).json({ data: created })
  } catch (error) { next(error) }
})

const pppoeCreateSchema = z.object({ customerId: z.string().uuid(), routerId: z.string().uuid(), packageId: z.string().uuid(), username: z.string().trim().min(3).max(160).regex(/^[A-Za-z0-9._@-]+$/), password: z.string().min(8).max(4096), ipAssignment: z.enum(['pool', 'static']).default('pool'), staticIp: z.string().trim().max(45).optional(), expiresAt: z.string().datetime().optional() }).strict()

matrixPlatformDataRouter.get('/pppoe/accounts', requireMatrixSession, requireMatrixPermission('view'), async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const accounts = await database.select({ id: matrixPlatformPppoeAccounts.id, customerId: matrixPlatformPppoeAccounts.customerId, routerId: matrixPlatformPppoeAccounts.routerId, packageId: matrixPlatformPppoeAccounts.packageId, username: matrixPlatformPppoeAccounts.username, ipAssignment: matrixPlatformPppoeAccounts.ipAssignment, staticIp: matrixPlatformPppoeAccounts.staticIp, status: matrixPlatformPppoeAccounts.status, expiresAt: matrixPlatformPppoeAccounts.expiresAt, suspendedAt: matrixPlatformPppoeAccounts.suspendedAt, suspendedReason: matrixPlatformPppoeAccounts.suspendedReason, createdAt: matrixPlatformPppoeAccounts.createdAt, updatedAt: matrixPlatformPppoeAccounts.updatedAt }).from(matrixPlatformPppoeAccounts).where(eq(matrixPlatformPppoeAccounts.businessId, session.businessId)).orderBy(desc(matrixPlatformPppoeAccounts.createdAt)).limit(500)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: accounts })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/pppoe/accounts', requireMatrixSession, requireMatrixPermission('create'), async (request, response, next) => {
  const parsed = pppoeCreateSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_PPPOE_ACCOUNT', message: parsed.error.issues[0]?.message ?? 'Check PPPoE account details.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [customer] = await database.select({ id: matrixPlatformCustomers.id }).from(matrixPlatformCustomers).where(and(eq(matrixPlatformCustomers.id, parsed.data.customerId), eq(matrixPlatformCustomers.businessId, session.businessId))).limit(1)
    const [router] = await database.select({ id: matrixPlatformRouters.id }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, parsed.data.routerId), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
    const [internetPackage] = await database.select({ id: matrixPlatformHotspotPackages.id, downloadSpeedKbps: matrixPlatformHotspotPackages.downloadSpeedKbps, uploadSpeedKbps: matrixPlatformHotspotPackages.uploadSpeedKbps }).from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.id, parsed.data.packageId), eq(matrixPlatformHotspotPackages.businessId, session.businessId))).limit(1)
    if (!customer || !router || !internetPackage) return response.status(404).json({ error: { code: 'MATRIX_PPPOE_REFERENCE_NOT_FOUND', message: 'Customer, router or package does not belong to this business.' } })
    if (parsed.data.ipAssignment === 'static' && !parsed.data.staticIp) return response.status(400).json({ error: { code: 'INVALID_MATRIX_PPPOE_STATIC_IP', message: 'A static IP is required for static assignment.' } })
    const passwordEncrypted = encryptMatrixRouterCredentials({ username: parsed.data.username, password: parsed.data.password }, session.businessId, parsed.data.customerId)
    const [account] = await database.transaction(async (transaction) => {
      const created = await transaction.insert(matrixPlatformPppoeAccounts).values({ businessId: session.businessId, customerId: customer.id, routerId: router.id, packageId: internetPackage.id, username: parsed.data.username, passwordEncrypted, ipAssignment: parsed.data.ipAssignment, staticIp: parsed.data.staticIp ?? null, expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null }).returning()
      if (!created[0]) throw new Error('MATRIX PPPoE account creation failed.')
      const secret = decryptMatrixRouterCredentials(passwordEncrypted, session.businessId, parsed.data.customerId).password
      await transaction.insert(matrixRadcheck).values({ businessId: session.businessId, username: parsed.data.username, attribute: 'Cleartext-Password', op: ':=', value: secret })
      await transaction.insert(matrixRadreply).values({ businessId: session.businessId, username: parsed.data.username, attribute: 'Mikrotik-Rate-Limit', op: ':=', value: `${internetPackage.downloadSpeedKbps ?? 0}k/${internetPackage.uploadSpeedKbps ?? 0}k` })
      await transaction.insert(matrixRadusergroup).values({ businessId: session.businessId, username: parsed.data.username, groupname: 'matrix-active', priority: 1 })
      await transaction.insert(matrixPppoeEvents).values({ businessId: session.businessId, accountId: created[0].id, actorAccountId: session.accountId, eventType: 'created', nextStatus: 'active', details: { customerId: customer.id, routerId: router.id, packageId: internetPackage.id, ipAssignment: parsed.data.ipAssignment } })
      await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'pppoe.account_created', resourceType: 'matrix_platform_pppoe_account', resourceId: created[0].id, metadata: { username: parsed.data.username, routerId: router.id, packageId: internetPackage.id } })
      return created
    })
    if (!account) throw new Error('MATRIX PPPoE account creation failed.')
    const { passwordEncrypted: _password, ...safeAccount } = account
    response.status(201).json({ data: safeAccount })
  } catch (error) { next(error) }
})

const pppoeUpdateSchema = z.object({ packageId: z.string().uuid().optional(), routerId: z.string().uuid().optional(), ipAssignment: z.enum(['pool', 'static']).optional(), staticIp: z.string().trim().max(45).nullable().optional(), expiresAt: z.string().datetime().nullable().optional() }).strict()
matrixPlatformDataRouter.patch('/pppoe/accounts/:id', requireMatrixSession, requireMatrixPermission('edit'), async (request, response, next) => {
  const accountId = z.string().uuid().safeParse(request.params.id)
  const parsed = pppoeUpdateSchema.safeParse(request.body)
  if (!accountId.success || !parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_PPPOE_UPDATE', message: 'Check the PPPoE update fields.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    if (parsed.data.routerId) {
      const [router] = await database.select({ id: matrixPlatformRouters.id }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, parsed.data.routerId), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
      if (!router) return response.status(404).json({ error: { code: 'MATRIX_PPPOE_ROUTER_NOT_FOUND', message: 'Router not found in this business.' } })
    }
    let radiusPackage: { downloadSpeedKbps: number|null; uploadSpeedKbps: number|null } | null = null
    if (parsed.data.packageId) {
      const [internetPackage] = await database.select({ id: matrixPlatformHotspotPackages.id, downloadSpeedKbps: matrixPlatformHotspotPackages.downloadSpeedKbps, uploadSpeedKbps: matrixPlatformHotspotPackages.uploadSpeedKbps }).from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.id, parsed.data.packageId), eq(matrixPlatformHotspotPackages.businessId, session.businessId))).limit(1)
      if (!internetPackage) return response.status(404).json({ error: { code: 'MATRIX_PPPOE_PACKAGE_NOT_FOUND', message: 'Package not found in this business.' } })
      radiusPackage = internetPackage
    }
    const updates: Record<string, unknown> = { ...parsed.data, updatedAt: new Date() }
    if (parsed.data.expiresAt !== undefined) updates.expiresAt = parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null
    const [updated] = await database.transaction(async (transaction) => {
      const rows = await transaction.update(matrixPlatformPppoeAccounts).set(updates).where(and(eq(matrixPlatformPppoeAccounts.id, accountId.data), eq(matrixPlatformPppoeAccounts.businessId, session.businessId))).returning()
      if (rows[0]) {
        if (radiusPackage) await transaction.update(matrixRadreply).set({ value: `${radiusPackage.downloadSpeedKbps ?? 0}k/${radiusPackage.uploadSpeedKbps ?? 0}k`, }).where(and(eq(matrixRadreply.businessId, session.businessId), eq(matrixRadreply.username, rows[0].username)))
        await transaction.insert(matrixPppoeEvents).values({ businessId: session.businessId, accountId: rows[0].id, actorAccountId: session.accountId, eventType: 'updated', previousStatus: null, nextStatus: rows[0].status, details: parsed.data })
        await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'pppoe.account_updated', resourceType: 'matrix_platform_pppoe_account', resourceId: rows[0].id, metadata: parsed.data })
      }
      return rows
    })
    if (!updated) return response.status(404).json({ error: { code: 'MATRIX_PPPOE_NOT_FOUND', message: 'PPPoE account not found.' } })
    const { passwordEncrypted: _password, ...safeAccount } = updated
    response.json({ data: safeAccount })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/pppoe/accounts/:id/suspend', requireMatrixSession, requireMatrixPermission('edit'), async (request, response, next) => {
  const accountId = z.string().uuid().safeParse(request.params.id)
  const parsed = z.object({ reason: z.string().trim().min(3).max(500).default('Suspended by administrator') }).strict().safeParse(request.body)
  if (!accountId.success || !parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_PPPOE_SUSPENSION', message: 'Enter a valid reason.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [updated] = await database.transaction(async (transaction) => {
      const current = await transaction.select({ id: matrixPlatformPppoeAccounts.id, username: matrixPlatformPppoeAccounts.username, status: matrixPlatformPppoeAccounts.status }).from(matrixPlatformPppoeAccounts).where(and(eq(matrixPlatformPppoeAccounts.id, accountId.data), eq(matrixPlatformPppoeAccounts.businessId, session.businessId))).limit(1)
      if (!current[0]) return []
      const rows = await transaction.update(matrixPlatformPppoeAccounts).set({ status: 'suspended', suspendedAt: new Date(), suspendedReason: parsed.data.reason, updatedAt: new Date() }).where(and(eq(matrixPlatformPppoeAccounts.id, accountId.data), eq(matrixPlatformPppoeAccounts.businessId, session.businessId))).returning()
      if (rows[0]) {
        await transaction.delete(matrixRadcheck).where(and(eq(matrixRadcheck.businessId, session.businessId), eq(matrixRadcheck.username, current[0].username)))
        await transaction.delete(matrixRadreply).where(and(eq(matrixRadreply.businessId, session.businessId), eq(matrixRadreply.username, current[0].username)))
        await transaction.delete(matrixRadusergroup).where(and(eq(matrixRadusergroup.businessId, session.businessId), eq(matrixRadusergroup.username, current[0].username)))
        await transaction.insert(matrixPppoeEvents).values({ businessId: session.businessId, accountId: rows[0].id, actorAccountId: session.accountId, eventType: 'suspended', previousStatus: current[0].status, nextStatus: 'suspended', details: { reason: parsed.data.reason } })
        await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'pppoe.account_suspended', resourceType: 'matrix_platform_pppoe_account', resourceId: rows[0].id, metadata: { reason: parsed.data.reason } })
      }
      return rows
    })
    if (!updated) return response.status(404).json({ error: { code: 'MATRIX_PPPOE_NOT_FOUND', message: 'PPPoE account not found.' } })
    response.json({ data: { id: updated.id, status: updated.status, suspendedReason: updated.suspendedReason } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/pppoe/accounts/:id/reactivate', requireMatrixSession, requireMatrixPermission('edit'), async (request, response, next) => {
  const accountId = z.string().uuid().safeParse(request.params.id)
  if (!accountId.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_PPPOE_ACCOUNT', message: 'Select a valid PPPoE account.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [updated] = await database.transaction(async (transaction) => {
      const current = await transaction.select({ id: matrixPlatformPppoeAccounts.id, customerId: matrixPlatformPppoeAccounts.customerId, packageId: matrixPlatformPppoeAccounts.packageId, username: matrixPlatformPppoeAccounts.username, passwordEncrypted: matrixPlatformPppoeAccounts.passwordEncrypted, status: matrixPlatformPppoeAccounts.status }).from(matrixPlatformPppoeAccounts).where(and(eq(matrixPlatformPppoeAccounts.id, accountId.data), eq(matrixPlatformPppoeAccounts.businessId, session.businessId))).limit(1)
      if (!current[0]) return []
      const rows = await transaction.update(matrixPlatformPppoeAccounts).set({ status: 'active', suspendedAt: null, suspendedReason: null, updatedAt: new Date() }).where(and(eq(matrixPlatformPppoeAccounts.id, accountId.data), eq(matrixPlatformPppoeAccounts.businessId, session.businessId))).returning()
      if (rows[0]) {
        const [internetPackage] = await transaction.select({ downloadSpeedKbps: matrixPlatformHotspotPackages.downloadSpeedKbps, uploadSpeedKbps: matrixPlatformHotspotPackages.uploadSpeedKbps }).from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.id, current[0].packageId), eq(matrixPlatformHotspotPackages.businessId, session.businessId))).limit(1)
        if (!internetPackage) throw new Error('MATRIX PPPoE package could not be resolved.')
        const secret = decryptMatrixRouterCredentials(current[0].passwordEncrypted, session.businessId, current[0].customerId).password
        await transaction.insert(matrixRadcheck).values({ businessId: session.businessId, username: current[0].username, attribute: 'Cleartext-Password', op: ':=', value: secret })
        await transaction.insert(matrixRadreply).values({ businessId: session.businessId, username: current[0].username, attribute: 'Mikrotik-Rate-Limit', op: ':=', value: `${internetPackage.downloadSpeedKbps ?? 0}k/${internetPackage.uploadSpeedKbps ?? 0}k` })
        await transaction.insert(matrixRadusergroup).values({ businessId: session.businessId, username: current[0].username, groupname: 'matrix-active', priority: 1 })
        await transaction.insert(matrixPppoeEvents).values({ businessId: session.businessId, accountId: rows[0].id, actorAccountId: session.accountId, eventType: 'reactivated', previousStatus: current[0].status, nextStatus: 'active', details: {} })
        await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'pppoe.account_reactivated', resourceType: 'matrix_platform_pppoe_account', resourceId: rows[0].id, metadata: {} })
      }
      return rows
    })
    if (!updated) return response.status(404).json({ error: { code: 'MATRIX_PPPOE_NOT_FOUND', message: 'PPPoE account not found.' } })
    response.json({ data: { id: updated.id, status: updated.status } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/radius/sessions', requireMatrixSession, requireMatrixPermission('view'), async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const sessions = await database.select().from(matrixRadiusSessions).where(eq(matrixRadiusSessions.businessId, session.businessId)).orderBy(desc(matrixRadiusSessions.startedAt)).limit(500)
    response.json({ data: sessions })
  } catch (error) { next(error) }
})

const leadCreateSchema = z.object({ name: z.string().trim().min(2).max(160), phone: z.string().trim().min(9).max(24), email: z.string().trim().email().max(254).optional().or(z.literal('')), location: z.string().trim().max(240).optional(), source: z.enum(['manual','website','referral','campaign','walk_in','import']).default('manual'), estimatedValueKes: z.number().int().min(0).max(100000000).default(0), notes: z.string().trim().max(5000).optional() }).strict()

matrixPlatformDataRouter.get('/leads', requireMatrixSession, requireMatrixPermission('view'), async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const leads = await database.select().from(matrixPlatformLeads).where(eq(matrixPlatformLeads.businessId, session.businessId)).orderBy(desc(matrixPlatformLeads.updatedAt)).limit(500)
    response.json({ data: leads })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/leads', requireMatrixSession, requireMatrixPermission('create'), async (request, response, next) => {
  const parsed = leadCreateSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_LEAD', message: 'Check lead details.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [lead] = await database.transaction(async (transaction) => {
      const created = await transaction.insert(matrixPlatformLeads).values({ businessId: session.businessId, name: parsed.data.name, phone: parsed.data.phone, email: parsed.data.email || null, location: parsed.data.location || null, source: parsed.data.source, estimatedValueKes: parsed.data.estimatedValueKes, notes: parsed.data.notes || null, assignedAccountId: session.accountId, createdByAccountId: session.accountId }).returning()
      if (created[0]) await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'lead.created', resourceType: 'matrix_platform_lead', resourceId: created[0].id, metadata: { stage: created[0].stage, source: created[0].source } })
      return created
    })
    if (!lead) throw new Error('MATRIX lead could not be created.')
    response.status(201).json({ data: lead })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.patch('/leads/:id', requireMatrixSession, requireMatrixPermission('edit'), async (request, response, next) => {
  const leadId = z.string().uuid().safeParse(request.params.id)
  const parsed = z.object({ name: z.string().trim().min(2).max(160).optional(), phone: z.string().trim().min(9).max(24).optional(), email: z.string().trim().email().max(254).optional().or(z.literal('')).optional(), location: z.string().trim().max(240).optional(), stage: z.enum(['new','contacted','qualified','survey','converted','lost']).optional(), estimatedValueKes: z.number().int().min(0).max(100000000).optional(), notes: z.string().trim().max(5000).optional() }).strict().safeParse(request.body)
  if (!leadId.success || !parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_LEAD_UPDATE', message: 'Check the lead fields.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [lead] = await database.transaction(async (transaction) => {
      const updates: Record<string, unknown> = { ...parsed.data, updatedAt: new Date() }
      if (parsed.data.email === '') updates.email = null
      const rows = await transaction.update(matrixPlatformLeads).set(updates).where(and(eq(matrixPlatformLeads.id, leadId.data), eq(matrixPlatformLeads.businessId, session.businessId))).returning()
      if (rows[0]) await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'lead.updated', resourceType: 'matrix_platform_lead', resourceId: rows[0].id, metadata: parsed.data })
      return rows
    })
    if (!lead) return response.status(404).json({ error: { code: 'MATRIX_LEAD_NOT_FOUND', message: 'Lead not found.' } })
    response.json({ data: lead })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.delete('/leads/:id', requireMatrixSession, requireMatrixPermission('delete'), async (request, response, next) => {
  const leadId = z.string().uuid().safeParse(request.params.id)
  if (!leadId.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_LEAD', message: 'Select a valid lead.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [deleted] = await database.transaction(async (transaction) => {
      const rows = await transaction.delete(matrixPlatformLeads).where(and(eq(matrixPlatformLeads.id, leadId.data), eq(matrixPlatformLeads.businessId, session.businessId))).returning({ id: matrixPlatformLeads.id })
      if (rows[0]) await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'lead.deleted', resourceType: 'matrix_platform_lead', resourceId: rows[0].id, metadata: {} })
      return rows
    })
    if (!deleted) return response.status(404).json({ error: { code: 'MATRIX_LEAD_NOT_FOUND', message: 'Lead not found.' } })
    response.json({ data: { deleted: true } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/expenses', requireMatrixSession, requireMatrixPermission('view'), async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const expenses = await database.select().from(matrixPlatformExpenses).where(eq(matrixPlatformExpenses.businessId, session.businessId)).orderBy(desc(matrixPlatformExpenses.incurredAt)).limit(500)
    response.json({ data: expenses })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/expenses', requireMatrixSession, requireMatrixPermission('create'), async (request, response, next) => {
  const parsed = z.object({ category: z.string().trim().min(2).max(64), description: z.string().trim().min(2).max(240), amountKes: z.number().int().min(1).max(100000000), incurredAt: z.string().datetime().optional(), receiptReference: z.string().trim().max(120).optional() }).strict().safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_EXPENSE', message: 'Check expense details.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [expense] = await database.transaction(async (transaction) => {
      const created = await transaction.insert(matrixPlatformExpenses).values({ businessId: session.businessId, category: parsed.data.category, description: parsed.data.description, amountKes: parsed.data.amountKes, incurredAt: parsed.data.incurredAt ? new Date(parsed.data.incurredAt) : new Date(), receiptReference: parsed.data.receiptReference || null, createdByAccountId: session.accountId }).returning()
      if (created[0]) await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'expense.created', resourceType: 'matrix_platform_expense', resourceId: created[0].id, metadata: { amountKes: parsed.data.amountKes, category: parsed.data.category } })
      return created
    })
    if (!expense) throw new Error('MATRIX expense could not be created.')
    response.status(201).json({ data: expense })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.delete('/expenses/:id', requireMatrixSession, requireMatrixPermission('delete'), async (request, response, next) => {
  const id = z.string().uuid().safeParse(request.params.id)
  if (!id.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_EXPENSE', message: 'Select a valid expense.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [deleted] = await database.delete(matrixPlatformExpenses).where(and(eq(matrixPlatformExpenses.id, id.data), eq(matrixPlatformExpenses.businessId, session.businessId))).returning({ id: matrixPlatformExpenses.id })
    if (!deleted) return response.status(404).json({ error: { code: 'MATRIX_EXPENSE_NOT_FOUND', message: 'Expense not found.' } })
    response.json({ data: { deleted: true } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/messages', requireMatrixSession, requireMatrixPermission('view'), async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const messages = await database.select().from(matrixPlatformMessages).where(eq(matrixPlatformMessages.businessId, session.businessId)).orderBy(desc(matrixPlatformMessages.createdAt)).limit(500)
    response.json({ data: messages })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/messages', requireMatrixSession, requireMatrixPermission('create'), async (request, response, next) => {
  const parsed = z.object({ channel: z.enum(['sms','email','whatsapp']), recipient: z.string().trim().min(3).max(254), message: z.string().trim().min(1).max(5000) }).strict().safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_MESSAGE', message: 'Check recipient and message.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [message] = await database.insert(matrixPlatformMessages).values({ businessId: session.businessId, channel: parsed.data.channel, recipient: parsed.data.recipient, message: parsed.data.message, status: 'queued', createdByAccountId: session.accountId }).returning()
    if (!message) throw new Error('MATRIX message could not be queued.')
    response.status(202).json({ data: message })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/support/tickets', requireMatrixSession, requireMatrixPermission('view'), async (request, response, next) => {
  const parsed = supportTicketQuerySchema.safeParse(request.query)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_SUPPORT_QUERY', message: 'Check ticket status and page size.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const filter = parsed.data.status
      ? and(eq(matrixPlatformSupportTickets.businessId, session.businessId), eq(matrixPlatformSupportTickets.status, parsed.data.status))
      : eq(matrixPlatformSupportTickets.businessId, session.businessId)
    const tickets = await database.select().from(matrixPlatformSupportTickets).where(filter).orderBy(desc(matrixPlatformSupportTickets.updatedAt)).limit(parsed.data.limit)
    response.json({ data: tickets })
  } catch (error) { next(error) }
})

const supportTicketCreateSchema = z.object({ category: z.enum(['billing', 'network', 'account', 'feedback', 'other']), subject: z.string().trim().min(3).max(180), message: z.string().trim().min(10).max(5000) }).strict()
matrixPlatformDataRouter.post('/support/tickets', requireMatrixSession, requireMatrixPermission('create'), async (request, response, next) => {
  const parsed = supportTicketCreateSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_SUPPORT_TICKET', message: 'Check the ticket category, subject and message.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const ticket = await database.transaction(async (transaction) => {
      const [created] = await transaction.insert(matrixPlatformSupportTickets).values({ businessId: session.businessId, createdByAccountId: session.accountId, category: parsed.data.category, subject: parsed.data.subject }).returning()
      if (!created) throw new Error('MATRIX support ticket could not be created.')
      await transaction.insert(matrixPlatformSupportComments).values({ businessId: session.businessId, ticketId: created.id, authorAccountId: session.accountId, body: parsed.data.message })
      await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'support.ticket_created', resourceType: 'matrix_platform_support_ticket', resourceId: created.id, metadata: { category: created.category } })
      return created
    })
    response.status(201).json({ data: ticket })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/support/tickets/:ticketId', requireMatrixSession, requireMatrixPermission('view'), async (request, response, next) => {
  const ticketId = z.string().uuid().safeParse(request.params.ticketId)
  if (!ticketId.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_SUPPORT_TICKET', message: 'Select a valid support ticket.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [ticket] = await database.select().from(matrixPlatformSupportTickets).where(and(eq(matrixPlatformSupportTickets.id, ticketId.data), eq(matrixPlatformSupportTickets.businessId, session.businessId))).limit(1)
    if (!ticket) return response.status(404).json({ error: { code: 'MATRIX_SUPPORT_TICKET_NOT_FOUND', message: 'Support ticket not found.' } })
    const comments = await database.select({ id: matrixPlatformSupportComments.id, authorAccountId: matrixPlatformSupportComments.authorAccountId, body: matrixPlatformSupportComments.body, createdAt: matrixPlatformSupportComments.createdAt }).from(matrixPlatformSupportComments).where(and(eq(matrixPlatformSupportComments.ticketId, ticket.id), eq(matrixPlatformSupportComments.businessId, session.businessId))).orderBy(asc(matrixPlatformSupportComments.createdAt))
    response.json({ data: { ...ticket, comments } })
  } catch (error) { next(error) }
})

const supportCommentSchema = z.object({ body: z.string().trim().min(1).max(5000) }).strict()
matrixPlatformDataRouter.post('/support/tickets/:ticketId/comments', requireMatrixSession, requireMatrixPermission('view'), async (request, response, next) => {
  const ticketId = z.string().uuid().safeParse(request.params.ticketId)
  const parsed = supportCommentSchema.safeParse(request.body)
  if (!ticketId.success || !parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_SUPPORT_COMMENT', message: 'Enter a valid ticket reply.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [ticket] = await database.select({ id: matrixPlatformSupportTickets.id, status: matrixPlatformSupportTickets.status }).from(matrixPlatformSupportTickets).where(and(eq(matrixPlatformSupportTickets.id, ticketId.data), eq(matrixPlatformSupportTickets.businessId, session.businessId))).limit(1)
    if (!ticket) return response.status(404).json({ error: { code: 'MATRIX_SUPPORT_TICKET_NOT_FOUND', message: 'Support ticket not found.' } })
    if (ticket.status === 'closed') return response.status(409).json({ error: { code: 'MATRIX_SUPPORT_TICKET_CLOSED', message: 'This ticket is closed.' } })
    const [comment] = await database.transaction(async (transaction) => {
      const created = await transaction.insert(matrixPlatformSupportComments).values({ businessId: session.businessId, ticketId: ticket.id, authorAccountId: session.accountId, body: parsed.data.body }).returning()
      await transaction.update(matrixPlatformSupportTickets).set({ updatedAt: new Date() }).where(and(eq(matrixPlatformSupportTickets.id, ticket.id), eq(matrixPlatformSupportTickets.businessId, session.businessId)))
      return created
    })
    response.status(201).json({ data: comment })
  } catch (error) { next(error) }
})

const supportTicketUpdateSchema = z.object({ status: z.enum(['open', 'in_progress', 'resolved', 'closed']).optional(), priority: z.enum(['low', 'normal', 'high', 'urgent']).optional() }).strict().refine((value) => Object.keys(value).length > 0)
matrixPlatformDataRouter.patch('/support/tickets/:ticketId', requireMatrixSession, requireMatrixPermission('manage'), async (request, response, next) => {
  const ticketId = z.string().uuid().safeParse(request.params.ticketId)
  const parsed = supportTicketUpdateSchema.safeParse(request.body)
  if (!ticketId.success || !parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_SUPPORT_TICKET_UPDATE', message: 'Check the status or priority.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    if (!['owner', 'manager', 'customer_support'].includes(session.role)) return response.status(403).json({ error: { code: 'MATRIX_SUPPORT_MANAGE_DENIED', message: 'Only business owners, managers or assigned support staff can change ticket status.' } })
    const now = new Date()
    const [ticket] = await database.transaction(async (transaction) => {
      const updated = await transaction.update(matrixPlatformSupportTickets).set({ ...parsed.data, resolvedAt: parsed.data.status && ['resolved', 'closed'].includes(parsed.data.status) ? now : parsed.data.status ? null : undefined, updatedAt: now }).where(and(eq(matrixPlatformSupportTickets.id, ticketId.data), eq(matrixPlatformSupportTickets.businessId, session.businessId))).returning()
      if (updated[0]) await transaction.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'support.ticket_updated', resourceType: 'matrix_platform_support_ticket', resourceId: updated[0].id, metadata: parsed.data })
      return updated
    })
    if (!ticket) return response.status(404).json({ error: { code: 'MATRIX_SUPPORT_TICKET_NOT_FOUND', message: 'Support ticket not found.' } })
    response.json({ data: ticket })
  } catch (error) { next(error) }
})

const auditLogQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(100).default(50), cursor: z.string().max(256).regex(/^[A-Za-z0-9_-]+$/).optional() }).strict()
const auditLogCursorSchema = z.object({ createdAt: z.string().datetime(), id: z.string().uuid() }).strict()
matrixPlatformDataRouter.get('/audit-logs', requireMatrixSession, requireMatrixPermission('view'), async (request, response, next) => {
  const parsed = auditLogQuerySchema.safeParse(request.query)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_AUDIT_QUERY', message: 'Check the audit-log page size and cursor.' } })
  let cursor: z.infer<typeof auditLogCursorSchema> | undefined
  if (parsed.data.cursor) {
    try {
      const decoded = auditLogCursorSchema.safeParse(JSON.parse(Buffer.from(parsed.data.cursor, 'base64url').toString('utf8')))
      if (!decoded.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_AUDIT_CURSOR', message: 'The audit-log cursor is invalid.' } })
      cursor = decoded.data
    } catch {
      return response.status(400).json({ error: { code: 'INVALID_MATRIX_AUDIT_CURSOR', message: 'The audit-log cursor is invalid.' } })
    }
  }
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    const scope = session.businessId
      ? eq(matrixPlatformAuditLogs.businessId, session.businessId)
      : eq(matrixPlatformAuditLogs.actorAccountId, session.accountId)
    const filter = cursor
      ? and(scope, or(lt(matrixPlatformAuditLogs.createdAt, new Date(cursor.createdAt)), and(eq(matrixPlatformAuditLogs.createdAt, new Date(cursor.createdAt)), lt(matrixPlatformAuditLogs.id, cursor.id))))
      : scope
    const entries = await database.select({ id: matrixPlatformAuditLogs.id, actorAccountId: matrixPlatformAuditLogs.actorAccountId, action: matrixPlatformAuditLogs.action, resourceType: matrixPlatformAuditLogs.resourceType, resourceId: matrixPlatformAuditLogs.resourceId, metadata: matrixPlatformAuditLogs.metadata, createdAt: matrixPlatformAuditLogs.createdAt }).from(matrixPlatformAuditLogs).where(filter).orderBy(desc(matrixPlatformAuditLogs.createdAt), desc(matrixPlatformAuditLogs.id)).limit(parsed.data.limit)
    response.setHeader('Cache-Control', 'no-store')
    const lastEntry = entries.at(-1)
    const nextCursor = entries.length === parsed.data.limit && lastEntry
      ? Buffer.from(JSON.stringify({ createdAt: lastEntry.createdAt.toISOString(), id: lastEntry.id })).toString('base64url')
      : null
    response.json({ data: { entries, nextCursor } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/notifications', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    const notifications = await database.select().from(matrixPlatformNotifications).where(session.businessId ? eq(matrixPlatformNotifications.businessId, session.businessId) : eq(matrixPlatformNotifications.recipientAccountId, session.accountId)).orderBy(desc(matrixPlatformNotifications.createdAt))
    response.json({ data: notifications })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.patch('/notifications/:id/read', requireMatrixSession, async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    const [updated] = await database.update(matrixPlatformNotifications).set({ readAt: new Date() }).where(and(eq(matrixPlatformNotifications.id, String(request.params.id ?? '')), session.businessId ? eq(matrixPlatformNotifications.businessId, session.businessId) : eq(matrixPlatformNotifications.recipientAccountId, session.accountId))).returning()
    if (!updated) return response.status(404).json({ error: { code: 'MATRIX_NOTIFICATION_NOT_FOUND', message: 'Notification not found.' } })
    response.json({ data: updated })
  } catch (error) { next(error) }
})

const matrixSearchSchema = z.object({ q: z.string().trim().min(2).max(100), type: z.enum(['customers', 'routers', 'packages', 'payments']).optional() }).strict()
matrixPlatformDataRouter.get('/search', requireMatrixSession, requireMatrixPermission('view'), async (request, response, next) => {
  const parsed = matrixSearchSchema.safeParse(request.query)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_SEARCH', message: 'Enter at least two search characters.' } })
  if (!database) return
  const db = database
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const pattern = `%${parsed.data.q.replace(/[\\%_]/g, '\\$&')}%`
    const types = parsed.data.type ? [parsed.data.type] : ['customers', 'routers', 'packages', 'payments'] as const
    const results: Array<{ type: string; id: string; label: string; detail: string; section: string }> = []
    await Promise.all(types.map(async (type) => {
      if (type === 'customers') {
        const rows = await db.select({ id: matrixPlatformCustomers.id, name: matrixPlatformCustomers.name, phone: matrixPlatformCustomers.phone }).from(matrixPlatformCustomers).where(and(eq(matrixPlatformCustomers.businessId, session.businessId), or(ilike(matrixPlatformCustomers.name, pattern), ilike(matrixPlatformCustomers.phone, pattern)))).orderBy(desc(matrixPlatformCustomers.createdAt)).limit(10)
        results.push(...rows.map((row) => ({ type, id: row.id, label: row.name || row.phone, detail: row.phone, section: 'customers' })))
      } else if (type === 'routers') {
        const rows = await db.select({ id: matrixPlatformRouters.id, name: matrixPlatformRouters.name, gatewayIp: matrixPlatformRouters.gatewayIp, status: matrixPlatformRouters.status }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.businessId, session.businessId), or(ilike(matrixPlatformRouters.name, pattern), ilike(matrixPlatformRouters.gatewayIp, pattern)))).orderBy(desc(matrixPlatformRouters.createdAt)).limit(10)
        results.push(...rows.map((row) => ({ type, id: row.id, label: row.name, detail: [row.gatewayIp, row.status].filter(Boolean).join(' · '), section: 'routers' })))
      } else if (type === 'packages') {
        const rows = await db.select({ id: matrixPlatformHotspotPackages.id, name: matrixPlatformHotspotPackages.name, priceKes: matrixPlatformHotspotPackages.priceKes, status: matrixPlatformHotspotPackages.status }).from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.businessId, session.businessId), ilike(matrixPlatformHotspotPackages.name, pattern))).orderBy(desc(matrixPlatformHotspotPackages.createdAt)).limit(10)
        results.push(...rows.map((row) => ({ type, id: row.id, label: row.name, detail: `KES ${row.priceKes} · ${row.status}`, section: 'packages' })))
      } else {
        const rows = await db.select({ id: matrixPlatformPayments.id, phone: matrixPlatformPayments.phone, amountKes: matrixPlatformPayments.amountKes, receiptNumber: matrixPlatformPayments.receiptNumber, status: matrixPlatformPayments.status }).from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.businessId, session.businessId), eq(matrixPlatformPayments.purpose, 'hotspot'), or(ilike(matrixPlatformPayments.phone, pattern), ilike(matrixPlatformPayments.receiptNumber, pattern)))).orderBy(desc(matrixPlatformPayments.createdAt)).limit(10)
        results.push(...rows.map((row) => ({ type, id: row.id, label: row.receiptNumber || row.phone, detail: `KES ${row.amountKes} · ${row.status}`, section: 'payments' })))
      }
    }))
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: { query: parsed.data.q, results } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/reports', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [customerCount, sessionCount, paymentCount, successfulPaymentCount, pendingPaymentCount, ambiguousPaymentCount, failedPaymentCount, verifiedRevenue, activePackageCount] = await Promise.all([
      database.select({ value: count() }).from(matrixPlatformCustomers).where(eq(matrixPlatformCustomers.businessId, session.businessId)),
      database.select({ value: count() }).from(matrixPlatformHotspotSessions).where(eq(matrixPlatformHotspotSessions.businessId, session.businessId)),
      database.select({ value: count() }).from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.businessId, session.businessId), eq(matrixPlatformPayments.purpose, 'hotspot'))),
      database.select({ value: count() }).from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.businessId, session.businessId), eq(matrixPlatformPayments.purpose, 'hotspot'), eq(matrixPlatformPayments.status, 'succeeded'))),
      database.select({ value: count() }).from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.businessId, session.businessId), eq(matrixPlatformPayments.purpose, 'hotspot'), eq(matrixPlatformPayments.status, 'pending'))),
      database.select({ value: count() }).from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.businessId, session.businessId), eq(matrixPlatformPayments.purpose, 'hotspot'), eq(matrixPlatformPayments.status, 'ambiguous'))),
      database.select({ value: count() }).from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.businessId, session.businessId), eq(matrixPlatformPayments.purpose, 'hotspot'), eq(matrixPlatformPayments.status, 'failed'))),
      database.select({ value: sum(matrixPlatformPayments.amountKes) }).from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.businessId, session.businessId), eq(matrixPlatformPayments.purpose, 'hotspot'), eq(matrixPlatformPayments.status, 'succeeded'))),
      database.select({ value: count() }).from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.businessId, session.businessId), eq(matrixPlatformHotspotPackages.status, 'active'))),
    ])
    response.json({ data: { customers: customerCount[0]?.value ?? 0, sessions: sessionCount[0]?.value ?? 0, payments: paymentCount[0]?.value ?? 0, successfulPayments: successfulPaymentCount[0]?.value ?? 0, pendingPayments: pendingPaymentCount[0]?.value ?? 0, ambiguousPayments: ambiguousPaymentCount[0]?.value ?? 0, failedPayments: failedPaymentCount[0]?.value ?? 0, activePackages: activePackageCount[0]?.value ?? 0, verifiedRevenueKes: Number(verifiedRevenue[0]?.value ?? 0) } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/system/status', requireMatrixSession, requireMatrixPermission('view'), async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const checkedAt = new Date()
    const routers = await database.select({ id: matrixPlatformRouters.id, name: matrixPlatformRouters.name, status: matrixPlatformRouters.status, lastSeenAt: matrixPlatformRouters.lastSeenAt }).from(matrixPlatformRouters).where(eq(matrixPlatformRouters.businessId, session.businessId)).orderBy(desc(matrixPlatformRouters.name))
    const onlineRouters = routers.filter((router) => router.status === 'online' && router.lastSeenAt !== null && router.lastSeenAt.getTime() >= checkedAt.getTime() - 5 * 60_000)
    const matrixWorker = workerHealthSnapshot().matrix_platform
    const darajaStatus = getDarajaReadiness().status
    const overallStatus = matrixWorker.enabled && darajaStatus === 'ready' && (routers.length === 0 || onlineRouters.length === routers.length) ? 'operational' : 'attention_required'
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: { checkedAt: checkedAt.toISOString(), overallStatus, services: { database: 'available', matrixWorker: matrixWorker.enabled ? matrixWorker.consecutiveFailures ? 'degraded' : 'running' : 'disabled', daraja: darajaStatus }, network: { registeredRouters: routers.length, onlineRouters: onlineRouters.length, offlineRouters: routers.length - onlineRouters.length, routers } } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/routers/:id/connector/enrol', requireMatrixSession, async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [router] = await database.select({ id: matrixPlatformRouters.id }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, String(request.params.id ?? '')), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    const agentId = `MXA-${randomBytes(12).toString('hex').toUpperCase()}`
    const enrollmentToken = randomBytes(32).toString('base64url')
    const [agent] = await database.insert(matrixRouterAgents).values({ businessId: session.businessId, routerId: router.id, agentId, tokenHash: tokenHash(enrollmentToken), status: 'pending' }).onConflictDoUpdate({ target: matrixRouterAgents.routerId, set: { agentId, tokenHash: tokenHash(enrollmentToken), status: 'pending', updatedAt: new Date() } }).returning({ id: matrixRouterAgents.id, agentId: matrixRouterAgents.agentId })
    await database.insert(matrixRouterEvents).values({ businessId: session.businessId, routerId: router.id, agentId: agent?.id, eventType: 'connector.enrollment_created', payload: { agentId }, severity: 'info' })
    if (!agent) throw new Error('MATRIX connector enrollment failed.')
    response.status(201).json({ data: { agentId: agent.agentId, enrollmentToken } })
  } catch (error) { next(error) }
})

function readConnectorToken(request: Request): string | null {
  const header = request.get('x-matrix-agent-token')
  return header && /^[A-Za-z0-9_-]{40,100}$/.test(header) ? header : null
}

matrixPlatformDataRouter.get('/connector/setup.rsc', async (request, response, next) => {
  const code = String(request.query.code ?? '')
  if (!/^[A-Z0-9]{10}$/.test(code) || !database) {
    response.status(400).type('text/plain').send(':put "MATRIX: invalid setup code"')
    return
  }
  try {
    const [agent] = await database.select({ id: matrixRouterAgents.id, businessId: matrixRouterAgents.businessId, routerId: matrixRouterAgents.routerId }).from(matrixRouterAgents).where(and(eq(matrixRouterAgents.publicKey, tokenHash(code)), eq(matrixRouterAgents.status, 'pending'))).limit(1)
    if (!agent) {
      response.status(410).type('text/plain').send(':put "MATRIX: setup code expired or already used"')
      return
    }
    response.setHeader('Cache-Control', 'no-store')
    const publicOrigin = (process.env.MARKETHUB_PUBLIC_URL || process.env.PLATFORM_ORIGIN || 'https://matrixx.co.ke').replace(/\/$/, '')
    const script = [
      ':do { /ip firewall mangle remove [find comment="MATRIX HTTPS MSS"] } on-error={};',
      ':do { /ip firewall mangle add chain=output protocol=tcp dst-port=443 tcp-flags=syn action=change-mss new-mss=1300 passthrough=yes comment="MATRIX HTTPS MSS" place-before=0 } on-error={};',
      `/tool fetch mode=https url="${publicOrigin}/api/v1/matrix/connector/bootstrap" http-method=post http-header-field="x-matrix-pairing-code: ${code}" dst-path="matrix-bootstrap.txt" check-certificate=yes`,
      ':delay 2s;',
      ':put "MATRIX: setup provisioned; return to the MATRIX portal."',
    ].join(' ')
    response.type('text/plain').send(script)
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/routers/pair/:code/status', requireMatrixSession, async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const code = String(request.params.code ?? '')
    if (!/^[A-Z0-9]{10}$/.test(code)) return response.status(400).json({ error: { code: 'INVALID_PAIRING_CODE', message: 'Invalid pairing code.' } })
    const [agent] = await database.select({ status: matrixRouterAgents.status, lastSeenAt: matrixRouterAgents.lastSeenAt, routerId: matrixRouterAgents.routerId }).from(matrixRouterAgents).where(and(eq(matrixRouterAgents.businessId, session.businessId), eq(matrixRouterAgents.publicKey, tokenHash(code)))).limit(1)
    if (agent) response.json({ data: { status: agent.status, connected: agent.status === 'active', provisioned: agent.status === 'active', routerId: agent.routerId, lastSeenAt: agent.lastSeenAt } })
    else {
      const [used] = await database.select({ status: matrixRouterAgents.status, lastSeenAt: matrixRouterAgents.lastSeenAt, routerId: matrixRouterAgents.routerId }).from(matrixRouterAgents).where(and(eq(matrixRouterAgents.businessId, session.businessId), eq(matrixRouterAgents.agentId, code))).limit(1)
      response.json({ data: { status: used?.status ?? 'pending', connected: used?.status === 'active', provisioned: used?.status === 'active', routerId: used?.routerId ?? null, lastSeenAt: used?.lastSeenAt ?? null } })
    }
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/connector/bootstrap', async (request, response, next) => {
  const agentId = request.get('x-matrix-agent-id')
  const pairingCode = request.get('x-matrix-pairing-code')
  const shortCode = pairingCode ? /^[A-Z0-9]{10}$/.test(pairingCode) : false
  const legacyCode = pairingCode ? /^[A-Za-z0-9_-]{40,100}$/.test(pairingCode) : false
  if (!pairingCode || (!shortCode && !legacyCode) || (legacyCode && (!agentId || !/^MXA-[A-F0-9]{24}$/.test(agentId)))) return response.status(401).json({ error: { code: 'MATRIX_PAIRING_INVALID', message: 'This setup code is invalid or has expired. Generate a new code in Router Management.' } })
  if (!database) return
  try {
    const now = new Date()
    const enrollmentToken = randomBytes(32).toString('base64url')
    const pairingFilter = shortCode
      ? and(eq(matrixRouterAgents.publicKey, tokenHash(pairingCode)), eq(matrixRouterAgents.status, 'pending'), gt(matrixRouterAgents.createdAt, new Date(now.getTime() - 24 * 60 * 60_000)))
      : and(eq(matrixRouterAgents.agentId, agentId ?? ''), eq(matrixRouterAgents.publicKey, tokenHash(pairingCode)), eq(matrixRouterAgents.status, 'pending'), gt(matrixRouterAgents.createdAt, new Date(now.getTime() - 24 * 60 * 60_000)))
    const [agent] = await database.update(matrixRouterAgents).set({ tokenHash: tokenHash(enrollmentToken), status: 'active', lastSeenAt: now, updatedAt: now }).where(pairingFilter).returning({ id: matrixRouterAgents.id, agentId: matrixRouterAgents.agentId, businessId: matrixRouterAgents.businessId, routerId: matrixRouterAgents.routerId })
    if (!agent) return response.status(401).json({ error: { code: 'MATRIX_PAIRING_INVALID', message: 'This setup code was already used, revoked or has expired. Generate a new code in Router Management.' } })
    await database.insert(matrixRouterEvents).values({ businessId: agent.businessId, routerId: agent.routerId, agentId: agent.id, eventType: 'connector.pairing_completed', payload: {}, severity: 'info' })
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: { agentId: agent.agentId, enrollmentToken } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/connector/revoke', async (request, response, next) => {
  const agentId = request.get('x-matrix-agent-id')
  const token = readConnectorToken(request)
  if (!agentId || !token) return response.status(401).json({ error: { code: 'MATRIX_CONNECTOR_UNAUTHENTICATED', message: 'Valid connector identity and token are required.' } })
  if (!database) return
  try {
    const [agent] = await database.select().from(matrixRouterAgents).where(and(eq(matrixRouterAgents.agentId, agentId), eq(matrixRouterAgents.tokenHash, tokenHash(token)), or(eq(matrixRouterAgents.status, 'active'), eq(matrixRouterAgents.status, 'pending')))).limit(1)
    if (!agent) return response.status(401).json({ error: { code: 'MATRIX_CONNECTOR_UNAUTHENTICATED', message: 'Connector is already revoked or not active.' } })
    const now = new Date()
    await database.update(matrixRouterAgents).set({ status: 'revoked', tokenHash: null, publicKey: null, updatedAt: now }).where(and(eq(matrixRouterAgents.id, agent.id), eq(matrixRouterAgents.businessId, agent.businessId)))
    await database.update(matrixPlatformRouters).set({ status: 'offline', lastError: 'Connector was removed and its credentials revoked.', updatedAt: now }).where(and(eq(matrixPlatformRouters.id, agent.routerId), eq(matrixPlatformRouters.businessId, agent.businessId)))
    await database.insert(matrixRouterEvents).values({ businessId: agent.businessId, routerId: agent.routerId, agentId: agent.id, eventType: 'connector.revoked', payload: { reason: 'owner_removed_connector' }, severity: 'warning' })
    response.json({ data: { revoked: true } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/connector/heartbeat', async (request, response, next) => {
  const parsed = z.object({ agentId: z.string().min(12).max(128), routerId: z.string().uuid().optional(), model: z.string().max(120).optional(), routerosVersion: z.string().max(80).optional(), cpuUsage: z.number().min(0).max(100).optional(), memoryUsagePercent: z.number().min(0).max(100).optional(), uptimeSeconds: z.number().int().min(0).optional(), activeUsers: z.number().int().min(0).optional(), activeSessions: z.array(z.object({ username: z.string().max(160).optional(), ipAddress: z.string().max(64).optional(), macAddress: z.string().max(32).optional(), startedAt: z.string().max(80).optional() }).strict()).max(5000).optional().default([]) }).strict().safeParse(request.body)
  const token = readConnectorToken(request)
  if (!parsed.success || !token) return response.status(401).json({ error: { code: 'MATRIX_CONNECTOR_UNAUTHENTICATED', message: 'Valid connector identity and token are required.' } })
  if (!database) return
  try {
    const [agent] = await database.select().from(matrixRouterAgents).where(and(eq(matrixRouterAgents.agentId, parsed.data.agentId), eq(matrixRouterAgents.tokenHash, tokenHash(token)), eq(matrixRouterAgents.status, 'pending'))).limit(1)
    if (!agent) {
      const [activeAgent] = await database.select().from(matrixRouterAgents).where(and(eq(matrixRouterAgents.agentId, parsed.data.agentId), eq(matrixRouterAgents.tokenHash, tokenHash(token)), eq(matrixRouterAgents.status, 'active'))).limit(1)
      if (!activeAgent) return response.status(401).json({ error: { code: 'MATRIX_CONNECTOR_UNAUTHENTICATED', message: 'Connector enrollment is invalid or revoked.' } })
      const now = new Date()
      await database.update(matrixRouterAgents).set({ lastSeenAt: now, updatedAt: now }).where(eq(matrixRouterAgents.id, activeAgent.id))
      await database.update(matrixPlatformRouters).set({ status: 'online', model: parsed.data.model ?? undefined, routerosVersion: parsed.data.routerosVersion ?? undefined, lastSeenAt: now, lastError: null, updatedAt: now }).where(and(eq(matrixPlatformRouters.id, activeAgent.routerId), eq(matrixPlatformRouters.businessId, activeAgent.businessId)))
      for (const activeSession of parsed.data.activeSessions) {
        if (!activeSession.username) continue
        const [activation] = await database.select({ id: matrixAccessActivations.id, paymentId: matrixAccessActivations.paymentId, customerId: matrixAccessActivations.customerId, packageId: matrixAccessActivations.packageId, deviceId: matrixAccessActivations.deviceId, expiresAt: matrixAccessActivations.expiresAt, activatedAt: matrixAccessActivations.activatedAt }).from(matrixAccessActivations).where(and(eq(matrixAccessActivations.businessId, activeAgent.businessId), eq(matrixAccessActivations.routerId, activeAgent.routerId), eq(matrixAccessActivations.username, activeSession.username), or(eq(matrixAccessActivations.status, 'provisioning'), eq(matrixAccessActivations.status, 'active')))).limit(1)
        if (!activation) continue
        await database.update(matrixAccessActivations).set({ status: 'active', activatedAt: activation.activatedAt ?? now, lastError: null, updatedAt: now }).where(eq(matrixAccessActivations.id, activation.id))
        if (activation.paymentId) await database.update(matrixPlatformPayments).set({ provisioningStatus: 'activated', updatedAt: now }).where(eq(matrixPlatformPayments.id, activation.paymentId))
        const [existingSession] = await database.select({ id: matrixPlatformHotspotSessions.id }).from(matrixPlatformHotspotSessions).where(and(eq(matrixPlatformHotspotSessions.businessId, activeAgent.businessId), eq(matrixPlatformHotspotSessions.activationId, activation.id), eq(matrixPlatformHotspotSessions.status, 'active'))).limit(1)
        if (existingSession) {
          await database.update(matrixPlatformHotspotSessions).set({ ipAddress: activeSession.ipAddress ?? null, macAddress: activeSession.macAddress ?? null, expiresAt: activation.expiresAt, status: 'active', endedAt: null }).where(eq(matrixPlatformHotspotSessions.id, existingSession.id))
        } else {
          await database.insert(matrixPlatformHotspotSessions).values({ businessId: activeAgent.businessId, routerId: activeAgent.routerId, customerId: activation.customerId, packageId: activation.packageId, activationId: activation.id, username: activeSession.username, ipAddress: activeSession.ipAddress ?? null, macAddress: activeSession.macAddress ?? null, startedAt: now, expiresAt: activation.expiresAt, status: 'active' })
        }
      }
      await database.insert(matrixRouterEvents).values({ businessId: activeAgent.businessId, routerId: activeAgent.routerId, agentId: activeAgent.id, eventType: 'connector.heartbeat', payload: parsed.data, severity: 'info' })
      return response.json({ data: { accepted: true, status: 'active' } })
    }
    await database.update(matrixRouterAgents).set({ status: 'active', lastSeenAt: new Date(), updatedAt: new Date() }).where(eq(matrixRouterAgents.id, agent.id))
    await database.update(matrixPlatformRouters).set({ status: 'online', model: parsed.data.model ?? undefined, routerosVersion: parsed.data.routerosVersion ?? undefined, lastSeenAt: new Date(), lastError: null, updatedAt: new Date() }).where(and(eq(matrixPlatformRouters.id, agent.routerId), eq(matrixPlatformRouters.businessId, agent.businessId)))
    await database.insert(matrixRouterEvents).values({ businessId: agent.businessId, routerId: agent.routerId, agentId: agent.id, eventType: 'connector.activated', payload: parsed.data, severity: 'info' })
    response.json({ data: { accepted: true, status: 'active' } })
  } catch (error) { next(error) }
})

const connectorSnapshotSchema = z.object({ snapshotType: z.string().trim().min(1).max(32), payload: z.record(z.string(), z.unknown()), collectedAt: z.string().datetime().optional() }).strict()
matrixPlatformDataRouter.post('/connector/snapshots', async (request, response, next) => {
  const parsed = connectorSnapshotSchema.safeParse(request.body)
  const agentId = request.get('x-matrix-agent-id')
  const token = readConnectorToken(request)
  if (!parsed.success || !agentId || !token) return response.status(401).json({ error: { code: 'MATRIX_CONNECTOR_UNAUTHENTICATED', message: 'Valid connector identity and token are required.' } })
  if (!database) return
  try {
    const [agent] = await database.select().from(matrixRouterAgents).where(and(eq(matrixRouterAgents.agentId, agentId), eq(matrixRouterAgents.tokenHash, tokenHash(token)), eq(matrixRouterAgents.status, 'active'))).limit(1)
    if (!agent) return response.status(401).json({ error: { code: 'MATRIX_CONNECTOR_UNAUTHENTICATED', message: 'Connector is not active.' } })
    const collectedAt = parsed.data.collectedAt ? new Date(parsed.data.collectedAt) : new Date()
    await database.insert(matrixRouterSnapshots).values({ businessId: agent.businessId, routerId: agent.routerId, snapshotType: parsed.data.snapshotType, payload: parsed.data.payload, collectedAt })
    await database.update(matrixRouterAgents).set({ lastSeenAt: collectedAt, updatedAt: new Date() }).where(and(eq(matrixRouterAgents.id, agent.id), eq(matrixRouterAgents.businessId, agent.businessId)))
    response.status(201).json({ data: { accepted: true } })
  } catch (error) { next(error) }
})

const connectorSessionSchema = z.object({ sessions: z.array(z.object({ username: z.string().trim().min(1).max(160), ipAddress: z.string().trim().max(64).optional(), macAddress: z.string().trim().max(32).optional(), startedAt: z.string().datetime().optional(), expiresAt: z.string().datetime().optional(), status: z.enum(['active', 'ended']).default('active'), bytesIn: z.number().int().min(0).optional(), bytesOut: z.number().int().min(0).optional() }).strict()).max(500) }).strict()
matrixPlatformDataRouter.post('/connector/sessions/report', async (request, response, next) => {
  const parsed = connectorSessionSchema.safeParse(request.body)
  const agentId = request.get('x-matrix-agent-id')
  const token = readConnectorToken(request)
  if (!parsed.success || !agentId || !token) return response.status(401).json({ error: { code: 'MATRIX_CONNECTOR_UNAUTHENTICATED', message: 'Valid connector identity and token are required.' } })
  if (!database) return
  try {
    const [agent] = await database.select().from(matrixRouterAgents).where(and(eq(matrixRouterAgents.agentId, agentId), eq(matrixRouterAgents.tokenHash, tokenHash(token)), eq(matrixRouterAgents.status, 'active'))).limit(1)
    if (!agent) return response.status(401).json({ error: { code: 'MATRIX_CONNECTOR_UNAUTHENTICATED', message: 'Connector is not active.' } })
    let reported = 0
    for (const item of parsed.data.sessions) {
      const [activation] = await database.select({ id: matrixAccessActivations.id, packageId: matrixAccessActivations.packageId, customerId: matrixAccessActivations.customerId, paymentId: matrixAccessActivations.paymentId, deviceId: matrixAccessActivations.deviceId, expiresAt: matrixAccessActivations.expiresAt }).from(matrixAccessActivations).where(and(eq(matrixAccessActivations.businessId, agent.businessId), eq(matrixAccessActivations.routerId, agent.routerId), eq(matrixAccessActivations.username, item.username))).limit(1)
      if (!activation) continue
      let deviceId = activation.deviceId
      if (item.status === 'active' && activation.customerId && (item.macAddress || item.ipAddress)) {
        const [existingDevice] = await database.select({ id: matrixCustomerDevices.id }).from(matrixCustomerDevices).where(and(eq(matrixCustomerDevices.businessId, agent.businessId), eq(matrixCustomerDevices.customerId, activation.customerId), item.macAddress ? eq(matrixCustomerDevices.macAddress, item.macAddress) : eq(matrixCustomerDevices.ipAddress, item.ipAddress ?? ''))).limit(1)
        if (existingDevice) {
          await database.update(matrixCustomerDevices).set({ ipAddress: item.ipAddress ?? null, macAddress: item.macAddress ?? null, active: true, lastSeenAt: new Date(), updatedAt: new Date() }).where(eq(matrixCustomerDevices.id, existingDevice.id))
          deviceId = existingDevice.id
        } else {
          const [createdDevice] = await database.insert(matrixCustomerDevices).values({ businessId: agent.businessId, customerId: activation.customerId, macAddress: item.macAddress ?? null, ipAddress: item.ipAddress ?? null, active: true, lastSeenAt: new Date() }).returning({ id: matrixCustomerDevices.id })
          deviceId = createdDevice?.id ?? deviceId
        }
      }
      if (item.status === 'active') {
        await database.update(matrixAccessActivations).set({ status: 'active', activatedAt: new Date(), deviceId, lastError: null, updatedAt: new Date() }).where(eq(matrixAccessActivations.id, activation.id))
        if (activation.paymentId) await database.update(matrixPlatformPayments).set({ provisioningStatus: 'succeeded', provisioningError: null, updatedAt: new Date() }).where(and(eq(matrixPlatformPayments.id, activation.paymentId), eq(matrixPlatformPayments.businessId, agent.businessId)))
      }
      const [existing] = await database.select({ id: matrixPlatformHotspotSessions.id }).from(matrixPlatformHotspotSessions).where(and(eq(matrixPlatformHotspotSessions.businessId, agent.businessId), eq(matrixPlatformHotspotSessions.routerId, agent.routerId), eq(matrixPlatformHotspotSessions.activationId, activation.id), eq(matrixPlatformHotspotSessions.status, 'active'))).limit(1)
      const startedAt = item.startedAt ? new Date(item.startedAt) : new Date()
      const expiresAt = item.expiresAt ? new Date(item.expiresAt) : activation.expiresAt
      const values = { ipAddress: item.ipAddress ?? null, macAddress: item.macAddress ?? null, expiresAt, status: item.status, endedAt: item.status === 'ended' ? new Date() : null, bytesIn: item.bytesIn ?? 0, bytesOut: item.bytesOut ?? 0 }
      if (existing) await database.update(matrixPlatformHotspotSessions).set(values).where(and(eq(matrixPlatformHotspotSessions.id, existing.id), eq(matrixPlatformHotspotSessions.businessId, agent.businessId)))
      else if (item.status === 'active') await database.insert(matrixPlatformHotspotSessions).values({ businessId: agent.businessId, routerId: agent.routerId, customerId: activation.customerId, packageId: activation.packageId, activationId: activation.id, username: item.username, startedAt, ...values })
      reported += 1
    }
    response.json({ data: { accepted: true, reported } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/connector/commands', async (request, response, next) => {
  const agentId = request.get('x-matrix-agent-id')
  const token = readConnectorToken(request)
  if (!agentId || !token) return response.status(401).json({ error: { code: 'MATRIX_CONNECTOR_UNAUTHENTICATED', message: 'Connector identity is required.' } })
  if (!database) return
  try {
    const [agent] = await database.select().from(matrixRouterAgents).where(and(eq(matrixRouterAgents.agentId, agentId), eq(matrixRouterAgents.tokenHash, tokenHash(token)), eq(matrixRouterAgents.status, 'active'))).limit(1)
    if (!agent) return response.status(401).json({ error: { code: 'MATRIX_CONNECTOR_UNAUTHENTICATED', message: 'Connector is not active.' } })
    const now = new Date()
    await database.update(matrixRouterCommands).set({ status: 'failed', error: 'Connector stopped before the command acknowledgment was received.', completedAt: now, updatedAt: now }).where(and(eq(matrixRouterCommands.businessId, agent.businessId), eq(matrixRouterCommands.routerId, agent.routerId), eq(matrixRouterCommands.status, 'running'), lt(matrixRouterCommands.startedAt, new Date(now.getTime() - 10 * 60_000))))
    const [command] = await database.select().from(matrixRouterCommands).where(and(eq(matrixRouterCommands.businessId, agent.businessId), eq(matrixRouterCommands.routerId, agent.routerId), eq(matrixRouterCommands.status, 'queued'))).orderBy(asc(matrixRouterCommands.queuedAt)).limit(1)
    if (!command) return response.json({ data: { command: null } })
    if (command.expiresAt <= now) {
      await database.update(matrixRouterCommands).set({ status: 'expired', completedAt: now, updatedAt: now }).where(eq(matrixRouterCommands.id, command.id))
      return response.json({ data: { command: null } })
    }
    await database.update(matrixRouterCommands).set({ status: 'running', startedAt: now, agentId: agent.id, updatedAt: now }).where(and(eq(matrixRouterCommands.id, command.id), eq(matrixRouterCommands.businessId, agent.businessId), eq(matrixRouterCommands.routerId, agent.routerId), eq(matrixRouterCommands.status, 'queued')))
    response.json({ data: { command: { id: command.id, type: command.commandType, payload: command.payload } } })
  } catch (error) { next(error) }
})

function routerosDurationSeconds(value: unknown): number | null {
  const match = String(value ?? '').trim().toLowerCase().match(/^(\d+)(s|m|h|d|w)$/)
  if (!match) return null
  const multipliers: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 }
  return Number(match[1] ?? 0) * (multipliers[match[2] ?? ''] ?? 1)
}

function routerosRateLimit(value: unknown): { uploadKbps: number | null; downloadKbps: number | null } {
  const parts = String(value ?? '').split('/')
  const parseKbps = (part: string) => {
    const match = part.trim().match(/^(\d+(?:\.\d+)?)([kmgt]?)(?:bps)?$/i)
    if (!match) return null
    const multipliers: Record<string, number> = { '': 1, k: 1000, m: 1000_000, g: 1000_000_000, t: 1000_000_000_000 }
    return Math.round(Number(match[1] ?? 0) * (multipliers[(match[2] ?? '').toLowerCase()] ?? 1) / 1000)
  }
  return { uploadKbps: parseKbps(parts[0] ?? ''), downloadKbps: parseKbps(parts[1] ?? '') }
}

matrixPlatformDataRouter.post('/connector/commands/:id/ack', async (request, response, next) => {
  const parsed = z.object({ status: z.enum(['succeeded', 'failed']), result: z.record(z.string(), z.unknown()).optional(), error: z.string().max(2000).optional() }).strict().safeParse(request.body)
  const agentId = request.get('x-matrix-agent-id')
  const token = readConnectorToken(request)
  if (!parsed.success || !agentId || !token) return response.status(400).json({ error: { code: 'INVALID_MATRIX_CONNECTOR_ACK', message: 'Invalid connector acknowledgment.' } })
  if (!database) return
  try {
    const [agent] = await database.select().from(matrixRouterAgents).where(and(eq(matrixRouterAgents.agentId, agentId), eq(matrixRouterAgents.tokenHash, tokenHash(token)), eq(matrixRouterAgents.status, 'active'))).limit(1)
    if (!agent) return response.status(401).json({ error: { code: 'MATRIX_CONNECTOR_UNAUTHENTICATED', message: 'Connector is not active.' } })
    const now = new Date()
    const commandId = String(request.params.id ?? '')
    const [existing] = await database.select({ id: matrixRouterCommands.id, status: matrixRouterCommands.status, commandType: matrixRouterCommands.commandType, payload: matrixRouterCommands.payload, createdBy: matrixRouterCommands.createdBy }).from(matrixRouterCommands).where(and(eq(matrixRouterCommands.id, commandId), eq(matrixRouterCommands.businessId, agent.businessId), eq(matrixRouterCommands.routerId, agent.routerId))).limit(1)
    if (!existing) return response.status(404).json({ error: { code: 'MATRIX_COMMAND_NOT_FOUND', message: 'Command not found.' } })
    if (existing.commandType === 'hotspot.disconnect.user' && parsed.data.status === 'succeeded') {
      const expectedUsername = existing.payload && typeof existing.payload === 'object' && 'username' in existing.payload && typeof existing.payload.username === 'string' ? existing.payload.username : null
      if (!expectedUsername || parsed.data.result?.disconnected !== true || parsed.data.result.username !== expectedUsername) return response.status(409).json({ error: { code: 'MATRIX_DISCONNECT_ACK_UNVERIFIED', message: 'The router did not confirm the requested session disconnect.' } })
    }
    if (existing.status === 'succeeded' || existing.status === 'failed') {
      if (existing.status !== parsed.data.status) return response.status(409).json({ error: { code: 'MATRIX_COMMAND_ACK_CONFLICT', message: 'The command has already been acknowledged with a different terminal status.' } })
      return response.json({ data: { acknowledged: true, replay: true, id: existing.id, status: existing.status } })
    }
    const [updated] = await database.update(matrixRouterCommands).set({ status: parsed.data.status, result: parsed.data.result ?? null, error: parsed.data.error ?? null, completedAt: now, updatedAt: now }).where(and(eq(matrixRouterCommands.id, commandId), eq(matrixRouterCommands.businessId, agent.businessId), eq(matrixRouterCommands.routerId, agent.routerId), or(eq(matrixRouterCommands.status, 'queued'), eq(matrixRouterCommands.status, 'running')))).returning({ id: matrixRouterCommands.id, commandType: matrixRouterCommands.commandType, payload: matrixRouterCommands.payload })
    if (!updated) return response.status(404).json({ error: { code: 'MATRIX_COMMAND_NOT_FOUND', message: 'Command not found.' } })
    if (updated.commandType.startsWith('detection.') && updated.payload && typeof updated.payload === 'object') {
      const scanId = 'scanId' in updated.payload && typeof updated.payload.scanId === 'string' ? updated.payload.scanId : null
      if (scanId) {
        const result = parsed.data.result ?? {}
        const evidence = result.evidence && typeof result.evidence === 'object' && !Array.isArray(result.evidence) ? result.evidence as Record<string, unknown> : {}
        const findings = Array.isArray(result.findings) ? result.findings.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item))) : []
        const recommendations = Array.isArray(result.recommendations) ? result.recommendations : []
        const status = (value: unknown) => typeof value === 'string' ? value : undefined
        const [scan] = await database.update(matrixDetectionScans).set({
          status: parsed.data.status === 'succeeded' ? 'completed' : 'failed',
          overallStatus: status(result.overallStatus),
          compatibilityStatus: status(result.compatibilityStatus),
          internetStatus: status(result.internetStatus),
          hotspotStatus: status(result.hotspotStatus),
          networkStatus: status(result.networkStatus),
          evidence,
          findings,
          recommendations,
          error: parsed.data.error ?? null,
          startedAt: now,
          completedAt: now,
          updatedAt: now,
        }).where(and(eq(matrixDetectionScans.id, scanId), eq(matrixDetectionScans.businessId, agent.businessId), eq(matrixDetectionScans.routerId, agent.routerId))).returning({ id: matrixDetectionScans.id })
        if (scan && parsed.data.status === 'succeeded' && findings.length) {
          await database.insert(matrixDetectionFindings).values(findings.map((finding) => ({
            scanId: scan.id,
            businessId: agent.businessId,
            routerId: agent.routerId,
            detector: typeof finding.detector === 'string' ? finding.detector : 'router',
            findingCode: typeof finding.code === 'string' ? finding.code : 'MATRIX_DETECTION_FINDING',
            severity: typeof finding.severity === 'string' ? finding.severity : 'warning',
            title: typeof finding.title === 'string' ? finding.title : 'Detection finding',
            description: typeof finding.description === 'string' ? finding.description : 'The connector reported an operational finding.',
            affectedComponent: typeof finding.affectedComponent === 'string' ? finding.affectedComponent : null,
            evidence: finding.evidence && typeof finding.evidence === 'object' && !Array.isArray(finding.evidence) ? finding.evidence as Record<string, unknown> : {},
            recommendedAction: typeof finding.recommendedAction === 'string' ? finding.recommendedAction : null,
            manualIntervention: finding.manualIntervention === true,
          })))
        }
      }
    } else if (updated.commandType === 'hotspot.list.profiles' && parsed.data.status === 'succeeded') {
      const profiles = Array.isArray(parsed.data.result?.profiles) ? parsed.data.result.profiles.filter((profile): profile is Record<string, unknown> => Boolean(profile && typeof profile === 'object' && !Array.isArray(profile))) : []
      for (const profile of profiles) {
        const profileName = typeof profile.name === 'string' ? profile.name.trim() : ''
        const durationSeconds = routerosDurationSeconds(profile['session-timeout'])
        if (!profileName || !durationSeconds) continue
        const rateLimit = routerosRateLimit(profile['rate-limit'])
        const deviceLimit = Number(profile['shared-users'] ?? 1)
        const limitBytes = Math.max(Number(profile['limit-bytes-in'] ?? 0), Number(profile['limit-bytes-out'] ?? 0))
        const dataLimitMb = limitBytes > 0 ? Math.ceil(limitBytes / 1024 / 1024) : null
        const [existing] = await database.select({ id: matrixPlatformHotspotPackages.id }).from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.businessId, agent.businessId), eq(matrixPlatformHotspotPackages.routerId, agent.routerId), eq(matrixPlatformHotspotPackages.routerProfileName, profileName))).limit(1)
        if (existing) {
          await database.update(matrixPlatformHotspotPackages).set({ durationSeconds, dataLimitMb, downloadSpeedKbps: rateLimit.downloadKbps, uploadSpeedKbps: rateLimit.uploadKbps, deviceLimit: Number.isFinite(deviceLimit) && deviceLimit > 0 ? deviceLimit : 1, syncStatus: 'synced', syncError: null, syncedAt: now, updatedAt: now }).where(eq(matrixPlatformHotspotPackages.id, existing.id))
        } else {
          await database.insert(matrixPlatformHotspotPackages).values({ businessId: agent.businessId, routerId: agent.routerId, name: profileName, description: 'Discovered from the connected MikroTik profile.', priceKes: 0, durationSeconds, dataLimitMb, downloadSpeedKbps: rateLimit.downloadKbps, uploadSpeedKbps: rateLimit.uploadKbps, deviceLimit: Number.isFinite(deviceLimit) && deviceLimit > 0 ? deviceLimit : 1, status: 'inactive', syncStatus: 'synced', syncedAt: now, routerProfileName: profileName })
        }
      }
    } else if (updated.commandType === 'hotspot.provision.user' && updated.payload && typeof updated.payload === 'object') {
      const activationId = 'activationId' in updated.payload && typeof updated.payload.activationId === 'string' ? updated.payload.activationId : null
      if (activationId) {
        const [activation] = await database.update(matrixAccessActivations).set({
          status: parsed.data.status === 'succeeded' ? 'provisioning' : 'failed',
          activatedAt: null,
          lastError: parsed.data.status === 'failed' ? parsed.data.error ?? 'Router provisioning failed.' : null,
          updatedAt: now,
        }).where(and(eq(matrixAccessActivations.id, activationId), eq(matrixAccessActivations.businessId, agent.businessId), eq(matrixAccessActivations.routerId, agent.routerId))).returning({ paymentId: matrixAccessActivations.paymentId })
        if (activation?.paymentId) {
          await database.update(matrixPlatformPayments).set({
            provisioningStatus: parsed.data.status === 'succeeded' ? 'provisioned' : 'failed',
            provisioningError: parsed.data.status === 'failed' ? parsed.data.error ?? 'Router provisioning failed.' : null,
            updatedAt: now,
          }).where(and(eq(matrixPlatformPayments.id, activation.paymentId), eq(matrixPlatformPayments.businessId, agent.businessId)))
        }
      }
    } else if (updated.commandType === 'hotspot.revoke.user' && updated.payload && typeof updated.payload === 'object') {
      const activationId = 'activationId' in updated.payload && typeof updated.payload.activationId === 'string' ? updated.payload.activationId : null
      if (activationId) {
        await database.update(matrixAccessActivations).set({ status: parsed.data.status === 'succeeded' ? 'revoked' : 'failed', lastError: parsed.data.status === 'failed' ? parsed.data.error ?? 'HotSpot access revoke failed.' : null, updatedAt: now }).where(and(eq(matrixAccessActivations.id, activationId), eq(matrixAccessActivations.businessId, agent.businessId), eq(matrixAccessActivations.routerId, agent.routerId)))
      }
    } else if (updated.commandType === 'hotspot.disconnect.user' && updated.payload && typeof updated.payload === 'object') {
      const hotspotSessionId = 'hotspotSessionId' in updated.payload && typeof updated.payload.hotspotSessionId === 'string' ? updated.payload.hotspotSessionId : null
      if (hotspotSessionId) {
        const disconnected = parsed.data.status === 'succeeded' && parsed.data.result?.disconnected === true
        const [reconciled] = await database.update(matrixPlatformHotspotSessions).set(disconnected ? { status: 'stopped', endedAt: now } : { status: 'active', endedAt: null }).where(and(eq(matrixPlatformHotspotSessions.id, hotspotSessionId), eq(matrixPlatformHotspotSessions.businessId, agent.businessId), eq(matrixPlatformHotspotSessions.routerId, agent.routerId), eq(matrixPlatformHotspotSessions.status, 'disconnect_pending'))).returning({ id: matrixPlatformHotspotSessions.id })
        if (reconciled) await database.insert(matrixPlatformAuditLogs).values({ businessId: agent.businessId, actorAccountId: existing.createdBy, action: disconnected ? 'hotspot_session.disconnected' : 'hotspot_session.disconnect_failed', resourceType: 'matrix_platform_hotspot_session', resourceId: reconciled.id, metadata: { commandId: updated.id } })
      }
    } else if (['hotspot.sync.package', 'hotspot.delete.package'].includes(updated.commandType) && updated.payload && typeof updated.payload === 'object') {
      const packageId = 'packageId' in updated.payload && typeof updated.payload.packageId === 'string' ? updated.payload.packageId : null
      if (packageId) {
        const syncStatus = parsed.data.status === 'succeeded' ? updated.commandType === 'hotspot.delete.package' ? 'deleted' : 'synced' : 'failed'
        await database.update(matrixPlatformHotspotPackages).set({ syncStatus, syncError: parsed.data.status === 'failed' ? parsed.data.error ?? 'RouterOS package synchronization failed.' : null, syncedAt: parsed.data.status === 'succeeded' && updated.commandType === 'hotspot.sync.package' ? now : undefined, updatedAt: now }).where(and(eq(matrixPlatformHotspotPackages.id, packageId), eq(matrixPlatformHotspotPackages.businessId, agent.businessId)))
      }
    }
    await database.insert(matrixRouterEvents).values({ businessId: agent.businessId, routerId: agent.routerId, agentId: agent.id, eventType: 'connector.command_ack', payload: parsed.data, severity: parsed.data.status === 'failed' ? 'error' : 'info' })
    response.json({ data: { acknowledged: true } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/captive/:businessSlug/status/:paymentReference', async (request, response, next) => {
  if (!database) return
  try {
    const [business] = await database.select({ id: matrixPlatformBusinesses.id }).from(matrixPlatformBusinesses).where(eq(matrixPlatformBusinesses.slug, request.params.businessSlug)).limit(1)
    if (!business) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_NOT_FOUND', message: 'Business portal not found.' } })
    const [payment] = await database.select({ id: matrixPlatformPayments.id, status: matrixPlatformPayments.status, provisioningStatus: matrixPlatformPayments.provisioningStatus, provisioningError: matrixPlatformPayments.provisioningError, receiptNumber: matrixPlatformPayments.receiptNumber, callbackPayload: matrixPlatformPayments.callbackPayload }).from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.businessId, business.id), or(eq(matrixPlatformPayments.id, String(request.params.paymentReference)), eq(matrixPlatformPayments.checkoutRequestId, String(request.params.paymentReference)), eq(matrixPlatformPayments.receiptNumber, String(request.params.paymentReference))))).limit(1)
    if (!payment) {
      const [activation] = await database.select({ status: matrixAccessActivations.status, expiresAt: matrixAccessActivations.expiresAt, lastError: matrixAccessActivations.lastError }).from(matrixAccessActivations).where(eq(matrixAccessActivations.businessId, business.id)).orderBy(desc(matrixAccessActivations.createdAt)).limit(1)
      return response.json({ data: { status: activation?.status === 'active' ? 'connected' : activation?.status === 'failed' ? 'failed' : 'pending', provisioningStatus: activation?.status ?? 'pending', expiresAt: activation?.expiresAt ?? null, error: activation?.lastError ?? null } })
    }
    const [activation] = await database.select({ status: matrixAccessActivations.status, username: matrixAccessActivations.username, expiresAt: matrixAccessActivations.expiresAt, lastError: matrixAccessActivations.lastError }).from(matrixAccessActivations).where(and(eq(matrixAccessActivations.businessId, business.id), eq(matrixAccessActivations.paymentId, payment.id))).limit(1)
    const handoff = payment.callbackPayload && typeof payment.callbackPayload === 'object' ? payment.callbackPayload : {}
    const loginReady = activation?.status === 'provisioning' || activation?.status === 'active'
    response.json({ data: {
      status: payment.status === 'succeeded' ? (activation?.status === 'active' ? 'connected' : activation?.status === 'provisioning' ? 'provisioned' : activation?.status === 'expired' || activation?.status === 'revoked' ? 'expired' : activation?.status === 'failed' ? 'failed' : 'activating') : payment.status,
      provisioningStatus: payment.provisioningStatus,
      expiresAt: activation?.expiresAt ?? null,
      receiptNumber: payment.receiptNumber,
      error: payment.provisioningError ?? activation?.lastError ?? null,
      hotspotUsername: loginReady ? activation?.username ?? null : null,
      hotspotPassword: loginReady ? activation?.username ?? null : null,
      loginUrl: loginReady && typeof handoff.loginUrl === 'string' ? handoff.loginUrl : null,
      chapId: loginReady && typeof handoff.chapId === 'string' ? handoff.chapId : null,
      chapChallenge: loginReady && typeof handoff.chapChallenge === 'string' ? handoff.chapChallenge : null,
      dst: loginReady && typeof handoff.dst === 'string' ? handoff.dst : null,
    } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/captive/:businessSlug/voucher/redeem', async (request, response, next) => {
  const parsed = z.object({ code: z.string().trim().min(4).max(32), macAddress: z.string().trim().max(32).optional(), ipAddress: z.string().trim().max(64).optional() }).strict().safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_VOUCHER_REDEMPTION', message: 'Enter a valid voucher code.' } })
  if (!database) return
  try {
    const [business] = await database.select({ id: matrixPlatformBusinesses.id }).from(matrixPlatformBusinesses).where(eq(matrixPlatformBusinesses.slug, request.params.businessSlug)).limit(1)
    if (!business) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_NOT_FOUND', message: 'Business portal not found.' } })
    const [voucher] = await database.select().from(matrixPlatformVouchers).where(and(eq(matrixPlatformVouchers.businessId, business.id), eq(matrixPlatformVouchers.codeHash, tokenHash(parsed.data.code)), eq(matrixPlatformVouchers.status, 'unused'))).limit(1)
    if (!voucher) return response.status(404).json({ error: { code: 'MATRIX_VOUCHER_NOT_REDEEMABLE', message: 'Voucher is invalid, expired or already used.' } })
    if (voucher.expiresAt && voucher.expiresAt <= new Date()) {
      await database.update(matrixPlatformVouchers).set({ status: 'expired', updatedAt: new Date() }).where(eq(matrixPlatformVouchers.id, voucher.id))
      return response.status(409).json({ error: { code: 'MATRIX_VOUCHER_EXPIRED', message: 'Voucher has expired.' } })
    }
    const [packageRow] = await database.select().from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.id, voucher.packageId), eq(matrixPlatformHotspotPackages.businessId, business.id))).limit(1)
    if (!packageRow) return response.status(404).json({ error: { code: 'MATRIX_PACKAGE_NOT_FOUND', message: 'Voucher package is unavailable.' } })
    const [customer] = await database.select({ id: matrixPlatformCustomers.id }).from(matrixPlatformCustomers).where(eq(matrixPlatformCustomers.businessId, business.id)).limit(1)
    const now = new Date()
    const expiresAt = new Date(now.getTime() + packageRow.durationSeconds * 1000)
    const [redeemed] = await database.update(matrixPlatformVouchers).set({ status: 'active', redeemedAt: now, updatedAt: now }).where(and(eq(matrixPlatformVouchers.id, voucher.id), eq(matrixPlatformVouchers.status, 'unused'))).returning()
    if (!redeemed) return response.status(409).json({ error: { code: 'MATRIX_VOUCHER_ALREADY_REDEEMED', message: 'Voucher was redeemed concurrently.' } })
    const [router] = await database.select({ id: matrixPlatformRouters.id }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.businessId, business.id), eq(matrixPlatformRouters.status, 'online'))).limit(1)
    if (!router) return response.status(503).json({ error: { code: 'MATRIX_ROUTER_OFFLINE', message: 'No authorized online router is available.' } })
    const username = `V-${randomBytes(6).toString('hex').toUpperCase()}`
    const [activation] = await database.insert(matrixAccessActivations).values({ businessId: business.id, routerId: router.id, packageId: packageRow.id, customerId: customer?.id, voucherId: voucher.id, username, status: 'queued', activationType: 'voucher', expiresAt }).returning()
    if (!activation) throw new Error('MATRIX voucher activation failed.')
    await database.insert(matrixRouterCommands).values({ businessId: business.id, routerId: router.id, commandType: 'hotspot.provision.user', payload: { activationId: activation.id, username, expiresAt: expiresAt.toISOString(), durationSeconds: packageRow.durationSeconds, downloadSpeedKbps: packageRow.downloadSpeedKbps, uploadSpeedKbps: packageRow.uploadSpeedKbps, deviceLimit: packageRow.deviceLimit }, status: 'queued', expiresAt: new Date(now.getTime() + 5 * 60_000) })
    response.status(201).json({ data: { status: 'activating', activationId: activation.id, expiresAt: expiresAt.toISOString() } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/portal/:businessSlug/readiness', requireMatrixSession, async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [business] = await database.select({ id: matrixPlatformBusinesses.id, status: matrixPlatformBusinesses.status, slug: matrixPlatformBusinesses.slug }).from(matrixPlatformBusinesses).where(and(eq(matrixPlatformBusinesses.id, session.businessId), eq(matrixPlatformBusinesses.slug, String(request.params.businessSlug ?? '')))).limit(1)
    if (!business) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_NOT_FOUND', message: 'Portal not found.' } })
    const [routers, packages, portal] = await Promise.all([
      database.select({ id: matrixPlatformRouters.id, status: matrixPlatformRouters.status }).from(matrixPlatformRouters).where(eq(matrixPlatformRouters.businessId, business.id)),
      database.select({ id: matrixPlatformHotspotPackages.id }).from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.businessId, business.id), eq(matrixPlatformHotspotPackages.status, 'active'))),
      database.select().from(matrixCaptivePortals).where(eq(matrixCaptivePortals.businessId, business.id)).limit(1),
    ])
    const checks = { approved: business.status === 'active', routerConnected: routers.some((router) => router.status === 'online'), packagePublished: packages.length > 0, portalConfigured: Boolean(portal[0]?.externalLoginUrl), darajaConfigured: process.env.MARKETPLACE_DARAJA_ENVIRONMENT !== 'disabled' }
    const missing = Object.entries(checks).filter(([, passed]) => !passed).map(([key]) => key)
    const readinessStatus = missing.length === 0 ? 'operational' : missing.length <= 2 ? 'attention_required' : 'not_configured'
    await database.insert(matrixCaptivePortals).values({ businessId: business.id, readinessStatus }).onConflictDoUpdate({ target: matrixCaptivePortals.businessId, set: { readinessStatus, lastReadinessAt: new Date(), updatedAt: new Date() } })
    response.json({ data: { status: readinessStatus, checks, missing } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/portal/:businessSlug/config', requireMatrixSession, async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [business] = await database.select({ id: matrixPlatformBusinesses.id, slug: matrixPlatformBusinesses.slug, name: matrixPlatformBusinesses.name }).from(matrixPlatformBusinesses).where(and(eq(matrixPlatformBusinesses.id, session.businessId), eq(matrixPlatformBusinesses.slug, String(request.params.businessSlug ?? '')))).limit(1)
    if (!business) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_NOT_FOUND', message: 'Business portal not found.' } })
    const [portal] = await database.select().from(matrixCaptivePortals).where(eq(matrixCaptivePortals.businessId, business.id)).limit(1)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: { business, portal: portal ?? { enabled: false, primaryColor: '#1769aa', welcomeMessage: null, externalLoginUrl: null, loginMethod: 'hotspot_user' }, captiveUrl: `https://matrixx.co.ke/wifi-portal/${encodeURIComponent(business.slug)}` } })
  } catch (error) {
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: { business: null, portal: { enabled: false, template: 'aurora', primaryColor: '#0EA5E9', welcomeMessage: null, externalLoginUrl: null, loginMethod: 'hotspot_user' }, captiveUrl: 'https://matrixx.co.ke/wifi-portal/elite-network', degraded: true } })
  }
})

const matrixPortalConfigSchema = z.object({ enabled: z.boolean().optional(), template: z.enum(['neon','new-year','new-year-champagne','nimbus','pebble','poster','how-to-purchase','voucher-access','choose-plan','slip','sunrise','aurora','badge','board','christmas','snow','blossom','bloom']).optional(), logoUrl: z.string().url().max(2000).nullable().optional(), backgroundUrl: z.string().url().max(2000).nullable().optional(), primaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(), welcomeMessage: z.string().trim().max(500).nullable().optional(), supportPhone: z.string().trim().max(24).nullable().optional(), supportEmail: z.string().email().max(254).nullable().optional(), externalLoginUrl: z.string().url().max(2000).nullable().optional(), loginMethod: z.enum(['hotspot_user', 'external_url', 'voucher']).optional() }).strict()
matrixPlatformDataRouter.patch('/portal/:businessSlug/config', requireMatrixSession, requireMatrixPermission('edit'), async (request, response, next) => {
  const parsed = matrixPortalConfigSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_PORTAL_CONFIG', message: 'Check the captive portal settings and URLs.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [business] = await database.select({ id: matrixPlatformBusinesses.id, slug: matrixPlatformBusinesses.slug, name: matrixPlatformBusinesses.name }).from(matrixPlatformBusinesses).where(and(eq(matrixPlatformBusinesses.id, session.businessId), eq(matrixPlatformBusinesses.slug, String(request.params.businessSlug ?? '')))).limit(1)
    if (!business) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_NOT_FOUND', message: 'Business portal not found.' } })
    if (parsed.data.loginMethod === 'external_url' && !parsed.data.externalLoginUrl) return response.status(400).json({ error: { code: 'MATRIX_EXTERNAL_LOGIN_URL_REQUIRED', message: 'Enter the external HotSpot login URL before selecting external login.' } })
    const [portal] = await database.insert(matrixCaptivePortals).values({ businessId: business.id, ...parsed.data }).onConflictDoUpdate({ target: matrixCaptivePortals.businessId, set: { ...parsed.data, updatedAt: new Date() } }).returning()
    response.json({ data: { business, portal, captiveUrl: `https://matrixx.co.ke/wifi-portal/${encodeURIComponent(business.slug)}` } })
  } catch (error) {
    response.status(503).json({ error: { code: 'MATRIX_PORTAL_CONFIG_UNAVAILABLE', message: 'Captive portal settings are temporarily unavailable because the database relation is not ready.' } })
  }
})

matrixPlatformDataRouter.get('/detections/:routerId/scans', requireMatrixSession, async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [router] = await database.select({ id: matrixPlatformRouters.id }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, String(request.params.routerId ?? '')), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    const scans = await database.select().from(matrixDetectionScans).where(eq(matrixDetectionScans.routerId, router.id)).orderBy(desc(matrixDetectionScans.createdAt)).limit(50)
    response.json({ data: scans })
  } catch (error) { next(error) }
})

const detectionScanSchema = z.object({ scanType: z.enum(['router','hotspot','internet','network','compatibility','full']).default('full') }).strict()
matrixPlatformDataRouter.post('/detections/:routerId/scans', requireMatrixSession, requireMatrixPermission('create'), async (request, response, next) => {
  const parsed = detectionScanSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_DETECTION_SCAN', message: 'Select a valid detection scan.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [router] = await database.select({ id: matrixPlatformRouters.id, status: matrixPlatformRouters.status }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, String(request.params.routerId ?? '')), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    const [scan] = await database.insert(matrixDetectionScans).values({ businessId: session.businessId, routerId: router.id, scanType: parsed.data.scanType, status: 'queued', evidence: {}, findings: [], recommendations: [] }).returning()
    if (!scan) throw new Error('MATRIX detection scan creation failed.')
    await database.insert(matrixRouterCommands).values({ businessId: session.businessId, routerId: router.id, commandType: `detection.${parsed.data.scanType}`, payload: { scanId: scan.id, scanType: parsed.data.scanType }, status: 'queued', expiresAt: new Date(Date.now() + 10 * 60_000), createdBy: session.accountId })
    response.status(202).json({ data: scan })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/admin/overview', requireMarketplacePermission(['settings:manage'], 'super_admin'), async (_request, response, next) => {
  if (!database) return
  try {
    const session = response.locals.marketplaceAdmin
    const [businesses, activeBusinesses, pendingBusinesses, routers, customers, sessions] = await Promise.all([
      database.select({ value: count() }).from(matrixPlatformBusinesses),
      database.select({ value: count() }).from(matrixPlatformBusinesses).where(eq(matrixPlatformBusinesses.status, 'active')),
      database.select({ value: count() }).from(matrixPlatformBusinesses).where(eq(matrixPlatformBusinesses.status, 'pending')),
      database.select({ value: count() }).from(matrixPlatformRouters),
      database.select({ value: count() }).from(matrixPlatformCustomers),
      database.select({ value: count() }).from(matrixPlatformHotspotSessions).where(eq(matrixPlatformHotspotSessions.status, 'active')),
    ])
    const records = await database.select({ id: matrixPlatformBusinesses.id, publicId: matrixPlatformBusinesses.publicId, name: matrixPlatformBusinesses.name, slug: matrixPlatformBusinesses.slug, status: matrixPlatformBusinesses.status, county: matrixPlatformBusinesses.county, town: matrixPlatformBusinesses.town, createdAt: matrixPlatformBusinesses.createdAt }).from(matrixPlatformBusinesses).orderBy(desc(matrixPlatformBusinesses.createdAt)).limit(100)
    response.json({ data: { totalBusinesses: businesses[0]?.value ?? 0, activeBusinesses: activeBusinesses[0]?.value ?? 0, pendingBusinesses: pendingBusinesses[0]?.value ?? 0, totalRouters: routers[0]?.value ?? 0, totalCustomers: customers[0]?.value ?? 0, activeSessions: sessions[0]?.value ?? 0, businesses: records } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/admin/administrators', requireMarketplacePermission(['admins:manage'], 'super_admin'), async (_request, response, next) => {
  if (!database) return
  try {
    const admins = await database.select({ id: marketplaceAdminUsers.id, fullName: marketplaceAdminUsers.fullName, email: marketplaceAdminUsers.email, role: marketplaceAdminUsers.role, active: marketplaceAdminUsers.active, assignmentStatus: matrixPlatformAdminAssignments.status }).from(marketplaceAdminUsers).leftJoin(matrixPlatformAdminAssignments, eq(matrixPlatformAdminAssignments.marketplaceAdminUserId, marketplaceAdminUsers.id)).orderBy(desc(marketplaceAdminUsers.createdAt))
    response.json({ data: admins })
  } catch (error) { next(error) }
})

const matrixAdminAssignmentSchema = z.object({ adminUserId: z.string().uuid(), status: z.enum(['active', 'suspended', 'revoked']).default('active') }).strict()
matrixPlatformDataRouter.post('/admin/administrators', requireMarketplacePermission(['admins:manage'], 'super_admin'), async (request, response, next) => {
  const parsed = matrixAdminAssignmentSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_ADMIN_ASSIGNMENT', message: 'Select a valid administrator.' } })
  if (!database) return
  try {
    const assigningAdmin = response.locals.marketplaceAdmin
    const [admin] = await database.select({ id: marketplaceAdminUsers.id, role: marketplaceAdminUsers.role, active: marketplaceAdminUsers.active }).from(marketplaceAdminUsers).where(eq(marketplaceAdminUsers.id, parsed.data.adminUserId)).limit(1)
    if (!admin || !admin.active) return response.status(404).json({ error: { code: 'ADMIN_NOT_FOUND', message: 'Administrator not found or inactive.' } })
    if (admin.role !== 'super_admin') return response.status(400).json({ error: { code: 'MATRIX_ADMIN_ROLE_REQUIRED', message: 'The assigned account must first be a MATRIXX Super Admin.' } })
    const [assignment] = await database.insert(matrixPlatformAdminAssignments).values({ marketplaceAdminUserId: admin.id, assignedByAdminUserId: assigningAdmin.id, status: parsed.data.status }).onConflictDoUpdate({ target: matrixPlatformAdminAssignments.marketplaceAdminUserId, set: { status: parsed.data.status, assignedByAdminUserId: assigningAdmin.id, updatedAt: new Date() } }).returning()
    if (!assignment) throw new Error('MATRIX admin assignment creation failed.')
    await database.insert(matrixPlatformAuditLogs).values({ actorAccountId: null, action: 'matrix.admin_assigned', resourceType: 'matrix_platform_admin_assignment', resourceId: assignment.id, metadata: { marketplaceAdminUserId: admin.id, status: parsed.data.status, assignedBy: assigningAdmin.email } })
    response.status(201).json({ data: assignment })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.patch('/admin/businesses/:id/status', requireMarketplacePermission(['settings:manage'], 'super_admin'), async (request, response, next) => {
  if (!database) return
  try {
    const session = response.locals.marketplaceAdmin
    const parsed = z.object({ status: z.enum(['pending', 'active', 'suspended', 'rejected']) }).strict().safeParse(request.body)
    if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_BUSINESS_STATUS', message: 'Select a valid business status.' } })
    const [updated] = await database.update(matrixPlatformBusinesses).set({ status: parsed.data.status, updatedAt: new Date() }).where(eq(matrixPlatformBusinesses.id, String(request.params.id ?? ''))).returning()
    if (!updated) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_NOT_FOUND', message: 'Business not found.' } })
    await database.insert(matrixPlatformAuditLogs).values({ businessId: updated.id, actorAccountId: null, action: 'admin.business_status_changed', resourceType: 'matrix_platform_business', resourceId: updated.id, metadata: { status: parsed.data.status, adminEmail: session.email, kitzAdminId: session.kitzAdminId } })
    response.json({ data: updated })
  } catch (error) { next(error) }
})
