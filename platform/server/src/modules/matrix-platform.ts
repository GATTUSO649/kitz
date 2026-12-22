import { randomBytes } from 'node:crypto'
import { isIPv4 } from 'node:net'
import bcrypt from 'bcryptjs'
import { and, asc, count, desc, eq, gt, or } from 'drizzle-orm'
import { Router, type NextFunction, type Request, type Response } from 'express'
import { z } from 'zod'
import { database } from '../database/connection.js'
import { marketplaceAdminUsers, matrixAccessActivations, matrixCaptivePortals, matrixCustomerDevices, matrixDetectionFindings, matrixDetectionScans, matrixPlatformAccounts, matrixPlatformAdminAssignments, matrixPlatformAuditLogs, matrixPlatformBusinesses, matrixPlatformCustomers, matrixPlatformHotspotPackages, matrixPlatformHotspotSessions, matrixPlatformLocations, matrixPlatformMemberships, matrixPlatformNotifications, matrixPlatformPayments, matrixPlatformRouters, matrixPlatformSessions, matrixPlatformSubscriptionPlans, matrixPlatformSubscriptions, matrixPlatformVouchers, matrixRouterAgents, matrixRouterCommands, matrixRouterEvents, matrixRouterSnapshots } from '../database/schema.js'
import { createAccountRateLimiter } from '../security/distributed-rate-limit.js'
import { hashSecret, normalizeKenyanPhone } from './marketplace/security.js'
import { initiateStkPush, DarajaUnavailableError } from './payments/daraja.js'
import { requireMarketplacePermission } from './admin/marketplace-auth.js'

const cookieName = 'mh_matrix_session'
const sessionLifetimeMs = 7 * 24 * 60 * 60 * 1000
const tokenHash = (token: string) => hashSecret(token)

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

const registerLimiter = createAccountRateLimiter('matrix.register.account', { windowMs: 15 * 60_000, limit: 5 }, (request) => request.body?.email)
const loginLimiter = createAccountRateLimiter('matrix.login.account', { windowMs: 15 * 60_000, limit: 8 }, (request) => request.body?.email)

function readSessionToken(request: Request): string | null {
  const cookie = request.get('cookie')?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${cookieName}=`))
  const value = cookie?.slice(cookieName.length + 1)
  return value && /^[A-Za-z0-9_-]{40,100}$/.test(value) ? value : null
}

function sessionCookie(token: string, expiresAt: Date): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  return `${cookieName}=${token}; Path=/api/v1/matrix; HttpOnly; SameSite=Strict; Expires=${expiresAt.toUTCString()}${secure}`
}

function slugify(value: string): string {
  const slug = value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 180)
  return `${slug}-${randomBytes(3).toString('hex')}`
}

async function loadMatrixSession(request: Request): Promise<MatrixSession | null> {
  if (!database) return null
  const token = readSessionToken(request)
  if (!token) return null
  const [session] = await database.select({
    accountId: matrixPlatformAccounts.id,
    email: matrixPlatformAccounts.email,
    name: matrixPlatformAccounts.name,
    phone: matrixPlatformAccounts.phone,
    status: matrixPlatformAccounts.status,
    membershipRole: matrixPlatformMemberships.role,
    membershipPermissions: matrixPlatformMemberships.permissions,
    membershipStatus: matrixPlatformMemberships.status,
    businessId: matrixPlatformBusinesses.id,
    businessName: matrixPlatformBusinesses.name,
    businessStatus: matrixPlatformBusinesses.status,
  }).from(matrixPlatformSessions)
    .innerJoin(matrixPlatformAccounts, eq(matrixPlatformSessions.accountId, matrixPlatformAccounts.id))
    .leftJoin(matrixPlatformMemberships, eq(matrixPlatformMemberships.accountId, matrixPlatformAccounts.id))
    .leftJoin(matrixPlatformBusinesses, eq(matrixPlatformMemberships.businessId, matrixPlatformBusinesses.id))
    .where(and(eq(matrixPlatformSessions.tokenHash, tokenHash(token)), gt(matrixPlatformSessions.expiresAt, new Date()), eq(matrixPlatformAccounts.status, 'active'), eq(matrixPlatformMemberships.status, 'active')))
    .orderBy(desc(matrixPlatformMemberships.role), desc(matrixPlatformSessions.createdAt)).limit(1)
  if (!session) return null
  return {
    accountId: session.accountId,
    email: session.email,
    name: session.name,
    phone: session.phone,
    role: (session.membershipRole as MatrixSession['role']) ?? 'staff',
    businessId: session.businessId ?? '',
    businessName: session.businessName,
    businessStatus: session.businessStatus,
    permissions: session.membershipPermissions ?? [],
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
}).strict()

matrixPlatformAuthRouter.post('/login', loginLimiter, async (request, response, next) => {
  const parsed = loginSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: { code: 'INVALID_MATRIX_LOGIN', message: 'Enter a valid email and password.' } })
    return
  }
  if (!database) {
    response.status(503).json({ error: { code: 'MATRIX_DATABASE_UNAVAILABLE', message: 'Login is temporarily unavailable.' } })
    return
  }
  try {
    const [account] = await database.select({ id: matrixPlatformAccounts.id, passwordHash: matrixPlatformAccounts.passwordHash, status: matrixPlatformAccounts.status, name: matrixPlatformAccounts.name }).from(matrixPlatformAccounts).where(eq(matrixPlatformAccounts.email, parsed.data.email)).limit(1)
    const validPassword = account ? await bcrypt.compare(parsed.data.password, account.passwordHash) : false
    if (!account || !validPassword) {
      response.status(401).json({ error: { code: 'MATRIX_INVALID_CREDENTIALS', message: 'Email or password is incorrect.' } })
      return
    }
    if (account.status !== 'active') {
      response.status(403).json({ error: { code: 'MATRIX_ACCOUNT_NOT_ACTIVE', message: 'This account is not active.' } })
      return
    }
    await database.update(matrixPlatformAccounts).set({ lastLoginAt: new Date(), updatedAt: new Date() }).where(eq(matrixPlatformAccounts.id, account.id))
    const rawToken = randomBytes(32).toString('base64url')
    const expiresAt = new Date(Date.now() + sessionLifetimeMs)
    await database.insert(matrixPlatformSessions).values({ accountId: account.id, tokenHash: tokenHash(rawToken), expiresAt })
    response.setHeader('Set-Cookie', sessionCookie(rawToken, expiresAt))
    response.json({ data: { signedIn: true, expiresAt: expiresAt.toISOString() } })
  } catch (error) { next(error) }
})

matrixPlatformAuthRouter.get('/me', requireMatrixSession, async (_request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  response.json({ data: currentMatrixSession(response) })
})

matrixPlatformAuthRouter.post('/logout', requireMatrixSession, async (request, response, next) => {
  if (!database) return
  try {
    const token = readSessionToken(request)
    if (token) await database.delete(matrixPlatformSessions).where(eq(matrixPlatformSessions.tokenHash, tokenHash(token)))
    response.setHeader('Set-Cookie', `${cookieName}=; Path=/api/v1/matrix; HttpOnly; SameSite=Strict; Max-Age=0${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`)
    response.json({ data: { signedOut: true } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/dashboard', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [routers, customers, activeSessions, subscription] = await Promise.all([
      database.select({ value: count() }).from(matrixPlatformRouters).where(eq(matrixPlatformRouters.businessId, session.businessId)),
      database.select({ value: count() }).from(matrixPlatformCustomers).where(eq(matrixPlatformCustomers.businessId, session.businessId)),
      database.select({ value: count() }).from(matrixPlatformHotspotSessions).where(and(eq(matrixPlatformHotspotSessions.businessId, session.businessId), eq(matrixPlatformHotspotSessions.status, 'active'))),
      database.select({ status: matrixPlatformSubscriptions.status }).from(matrixPlatformSubscriptions).where(eq(matrixPlatformSubscriptions.businessId, session.businessId)).orderBy(desc(matrixPlatformSubscriptions.createdAt)).limit(1),
    ])
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: { registeredRouters: routers[0]?.value ?? 0, customers: customers[0]?.value ?? 0, activeSessions: activeSessions[0]?.value ?? 0, todayRevenueKes: 0, monthlyRevenueKes: 0, pendingPayments: 0, subscriptionStatus: subscription[0]?.status ?? 'inactive' } })
  } catch (error) { next(error) }
})

const locationSchema = z.object({ name: z.string().trim().min(2).max(160), county: z.string().trim().min(2).max(100), town: z.string().trim().min(2).max(120), address: z.string().trim().max(240).optional() }).strict()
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

const routerPairSchema = z.object({ gatewayIp: z.string().trim().refine(isIPv4, 'Enter a valid IPv4 gateway address.'), connectionMethod: z.enum(['agent', 'api', 'vpn']).default('agent') }).strict()
matrixPlatformDataRouter.post('/routers/pair', requireMatrixSession, requireMatrixPermission('create'), async (request, response, next) => {
  const parsed = routerPairSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_ROUTER_PAIR', message: 'Select a valid connection method.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [router] = await database.insert(matrixPlatformRouters).values({ businessId: session.businessId, name: 'Pending router discovery', gatewayIp: parsed.data.gatewayIp, connectionMethod: parsed.data.connectionMethod, status: 'offline' }).returning()
    if (!router) throw new Error('MATRIX router pairing failed.')
    let credentials: { agentId: string; enrollmentToken: string } | null = null
    if (parsed.data.connectionMethod === 'agent') {
      const agentId = `MXA-${randomBytes(12).toString('hex').toUpperCase()}`
      const enrollmentToken = randomBytes(32).toString('base64url')
      await database.insert(matrixRouterAgents).values({ businessId: session.businessId, routerId: router.id, agentId, tokenHash: tokenHash(enrollmentToken), status: 'pending' })
      credentials = { agentId, enrollmentToken }
    }
    await database.insert(matrixRouterEvents).values({ businessId: session.businessId, routerId: router.id, eventType: 'connector.pairing_created', payload: { connectionMethod: parsed.data.connectionMethod }, severity: 'info' })
    response.status(201).json({ data: { router, credentials } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/routers/discovered', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const pendingRouters = await database.select().from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.businessId, session.businessId), eq(matrixPlatformRouters.name, 'Pending router discovery')))
    const candidates: Array<{ routerId: string; candidateId: string; name: string; identity: string | null; ipAddress: string | null; macAddress: string | null; model: string | null; routerosVersion: string | null; managementAddress: string | null; gatewayIp: string | null; source: string; status: string; connectionStatus: string; connectionMethod: string; registrationEligible: boolean; hotspotStatus: string | null; internetStatus: string | null; networkStatus: string | null }> = []
    for (const router of pendingRouters) {
      const [snapshot] = await database.select({ payload: matrixRouterSnapshots.payload }).from(matrixRouterSnapshots).where(and(eq(matrixRouterSnapshots.businessId, session.businessId), eq(matrixRouterSnapshots.routerId, router.id), eq(matrixRouterSnapshots.snapshotType, 'router'))).orderBy(desc(matrixRouterSnapshots.collectedAt)).limit(1)
      const payload = snapshot?.payload ?? {}
      const detected = Array.isArray(payload.detectedRouters) ? payload.detectedRouters.filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object' && !Array.isArray(item))) : []
      const routerEvidence = payload.router && typeof payload.router === 'object' && !Array.isArray(payload.router) ? payload.router as Record<string, unknown> : null
      const evidence = detected.length ? detected : routerEvidence ? [routerEvidence] : []
      const [latestScan] = await database.select({ status: matrixDetectionScans.status, hotspotStatus: matrixDetectionScans.hotspotStatus, internetStatus: matrixDetectionScans.internetStatus, networkStatus: matrixDetectionScans.networkStatus }).from(matrixDetectionScans).where(and(eq(matrixDetectionScans.businessId, session.businessId), eq(matrixDetectionScans.routerId, router.id))).orderBy(desc(matrixDetectionScans.createdAt)).limit(1)
      evidence.forEach((item, index) => {
        const source = typeof item.source === 'string' ? item.source : 'routeros'
        const identity = typeof item.identity === 'string' ? item.identity : typeof item.name === 'string' ? item.name : typeof item.hostname === 'string' ? item.hostname : null
        const ipAddress = typeof item.ipAddress === 'string' ? item.ipAddress : typeof item.address === 'string' ? item.address : typeof item['ip-address'] === 'string' ? item['ip-address'] : null
        const macAddress = typeof item.macAddress === 'string' ? item.macAddress : typeof item['mac-address'] === 'string' ? item['mac-address'] : typeof item.mac === 'string' ? item.mac : null
        candidates.push({
          routerId: router.id,
          candidateId: `${router.id}:${index}`,
          name: identity ?? 'MikroTik router',
          identity,
          ipAddress,
          macAddress,
          model: typeof item.model === 'string' ? item.model : null,
          routerosVersion: typeof item.routerosVersion === 'string' ? item.routerosVersion : null,
          managementAddress: typeof item.managementAddress === 'string' ? item.managementAddress : ipAddress,
          gatewayIp: router.gatewayIp,
          source,
          status: router.status,
          connectionStatus: router.status,
          connectionMethod: router.connectionMethod,
          registrationEligible: source === 'routeros_resource',
          hotspotStatus: latestScan?.hotspotStatus ?? null,
          internetStatus: latestScan?.internetStatus ?? null,
          networkStatus: latestScan?.networkStatus ?? null,
        })
      })
    }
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
    const [router] = await database.select().from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, String(request.params.id ?? '')), eq(matrixPlatformRouters.businessId, session.businessId), eq(matrixPlatformRouters.name, 'Pending router discovery'))).limit(1)
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_DISCOVERED_ROUTER_NOT_FOUND', message: 'Discovered router not found.' } })
    if (router.status !== 'online') return response.status(409).json({ error: { code: 'MATRIX_ROUTER_NOT_CONNECTED', message: 'Wait for the MATRIX Connector heartbeat before confirming this router.' } })
    const [updated] = await database.update(matrixPlatformRouters).set({ name: parsed.data.name, locationId: parsed.data.locationId ?? undefined, model: parsed.data.model ?? undefined, routerosVersion: parsed.data.routerosVersion ?? undefined, managementAddress: parsed.data.managementAddress ?? undefined, lastError: null, updatedAt: new Date() }).where(eq(matrixPlatformRouters.id, router.id)).returning()
    await database.insert(matrixRouterEvents).values({ businessId: session.businessId, routerId: router.id, eventType: 'router.registration_confirmed', payload: { source: 'discovery', name: parsed.data.name }, severity: 'info' })
    response.json({ data: updated })
  } catch (error) { next(error) }
})

const routerSchema = z.object({ name: z.string().trim().min(2).max(160), model: z.string().trim().max(120).optional(), routerosVersion: z.string().trim().max(80).optional(), locationId: z.string().uuid().optional(), managementAddress: z.string().trim().max(240).optional(), connectionMethod: z.enum(['agent', 'api', 'vpn']).default('agent') }).strict()
matrixPlatformDataRouter.get('/routers', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const routers = await database.select().from(matrixPlatformRouters).where(eq(matrixPlatformRouters.businessId, session.businessId)).orderBy(desc(matrixPlatformRouters.createdAt))
    response.json({ data: routers.map((router) => ({ ...router, credentialsEncrypted: undefined })) })
  } catch (error) { next(error) }
})
matrixPlatformDataRouter.post('/routers', requireMatrixSession, requireMatrixPermission('create'), async (request, response, next) => {
  const parsed = routerSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_ROUTER', message: 'Check the router details.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [router] = await database.insert(matrixPlatformRouters).values({ businessId: session.businessId, name: parsed.data.name, model: parsed.data.model, routerosVersion: parsed.data.routerosVersion, locationId: parsed.data.locationId, managementAddress: parsed.data.managementAddress, connectionMethod: parsed.data.connectionMethod }).returning()
    response.status(201).json({ data: { ...router, credentialsEncrypted: undefined } })
  } catch (error) { next(error) }
})

async function queuePackageSync(businessId: string, accountId: string, packageId: string, commandType: 'hotspot.sync.package' | 'hotspot.delete.package' = 'hotspot.sync.package') {
  if (!database) throw new Error('MATRIX database unavailable')
  const [packageRow] = await database.select().from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.id, packageId), eq(matrixPlatformHotspotPackages.businessId, businessId))).limit(1)
  if (!packageRow) return null
  const profileName = `matrix-${packageRow.id.slice(0, 12)}`
  const [router] = packageRow.routerId ? await database.select({ id: matrixPlatformRouters.id, status: matrixPlatformRouters.status }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, packageRow.routerId), eq(matrixPlatformRouters.businessId, businessId))).limit(1) : []
  if (!router || router.status !== 'online') {
    await database.update(matrixPlatformHotspotPackages).set({ syncStatus: 'router_offline', syncError: 'Assigned router is offline or unavailable.', routerProfileName: profileName, updatedAt: new Date() }).where(eq(matrixPlatformHotspotPackages.id, packageRow.id))
    return null
  }
  await database.update(matrixPlatformHotspotPackages).set({ syncStatus: 'pending', syncError: null, routerProfileName: profileName, updatedAt: new Date() }).where(eq(matrixPlatformHotspotPackages.id, packageRow.id))
  await database.insert(matrixRouterCommands).values({ businessId, routerId: router.id, commandType, payload: { packageId: packageRow.id, profileName, name: packageRow.name, durationSeconds: packageRow.durationSeconds, dataLimitMb: packageRow.dataLimitMb, downloadSpeedKbps: packageRow.downloadSpeedKbps, uploadSpeedKbps: packageRow.uploadSpeedKbps, deviceLimit: packageRow.deviceLimit, status: packageRow.status }, status: 'queued', expiresAt: new Date(Date.now() + 10 * 60_000), createdBy: accountId })
  return router.id
}

const packageSchema = z.object({ name: z.string().trim().min(2).max(160), description: z.string().trim().max(2000).optional(), priceKes: z.number().int().min(0).max(1000000), durationSeconds: z.number().int().min(60).max(315360000), dataLimitMb: z.number().int().min(1).max(1000000).nullable().optional(), downloadSpeedKbps: z.number().int().min(1).max(100000000).nullable().optional(), uploadSpeedKbps: z.number().int().min(1).max(100000000).nullable().optional(), deviceLimit: z.number().int().min(1).max(100).default(1), locationId: z.string().uuid().nullable().optional(), routerId: z.string().uuid().nullable().optional(), status: z.enum(['active', 'inactive']).default('active') }).strict()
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
    if (parsed.data.routerId) {
      const [router] = await database.select({ id: matrixPlatformRouters.id }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, parsed.data.routerId), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
      if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'The selected router does not belong to this business.' } })
    }
    const [existing] = await database.select({ id: matrixPlatformHotspotPackages.id }).from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.businessId, session.businessId), eq(matrixPlatformHotspotPackages.name, parsed.data.name), parsed.data.routerId ? eq(matrixPlatformHotspotPackages.routerId, parsed.data.routerId) : undefined)).limit(1)
    if (existing) return response.status(409).json({ error: { code: 'MATRIX_PACKAGE_DUPLICATE', message: 'A package with this name already exists for the selected router.' } })
    const [item] = await database.insert(matrixPlatformHotspotPackages).values({ businessId: session.businessId, name: parsed.data.name, description: parsed.data.description, priceKes: parsed.data.priceKes, durationSeconds: parsed.data.durationSeconds, dataLimitMb: parsed.data.dataLimitMb, downloadSpeedKbps: parsed.data.downloadSpeedKbps, uploadSpeedKbps: parsed.data.uploadSpeedKbps, deviceLimit: parsed.data.deviceLimit, locationId: parsed.data.locationId, routerId: parsed.data.routerId, status: parsed.data.status, syncStatus: parsed.data.routerId ? 'pending' : 'not_assigned' }).returning()
    if (!item) throw new Error('MATRIX package creation failed.')
    if (item.routerId) await queuePackageSync(session.businessId, session.accountId, item.id)
    await database.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'package.created', resourceType: 'matrix_hotspot_package', resourceId: item.id, metadata: { name: item.name, routerId: item.routerId, status: item.status } })
    response.status(201).json({ data: item })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/captive/:businessSlug/packages', async (request, response, next) => {
  if (!database) return
  try {
    const [business] = await database.select({ id: matrixPlatformBusinesses.id, name: matrixPlatformBusinesses.name, slug: matrixPlatformBusinesses.slug, status: matrixPlatformBusinesses.status, captivePortalBranding: matrixPlatformBusinesses.captivePortalBranding }).from(matrixPlatformBusinesses).where(eq(matrixPlatformBusinesses.slug, request.params.businessSlug)).limit(1)
    if (!business || business.status !== 'active') return response.status(404).json({ error: { code: 'MATRIX_CAPTIVE_UNAVAILABLE', message: 'This Wi-Fi portal is unavailable.' } })
    const [portal] = await database.select({ enabled: matrixCaptivePortals.enabled, primaryColor: matrixCaptivePortals.primaryColor, welcomeMessage: matrixCaptivePortals.welcomeMessage, supportPhone: matrixCaptivePortals.supportPhone, supportEmail: matrixCaptivePortals.supportEmail, externalLoginUrl: matrixCaptivePortals.externalLoginUrl }).from(matrixCaptivePortals).where(eq(matrixCaptivePortals.businessId, business.id)).limit(1)
    if (!portal?.enabled) return response.status(404).json({ error: { code: 'MATRIX_CAPTIVE_UNAVAILABLE', message: 'This Wi-Fi portal is unavailable.' } })
    const externalLoginUrl = portal.externalLoginUrl ?? `https://matrixx.co.ke/wifi-portal/${business.slug}`
    if (!portal.externalLoginUrl) {
      await database.update(matrixCaptivePortals).set({ externalLoginUrl, updatedAt: new Date() }).where(eq(matrixCaptivePortals.businessId, business.id))
    }
    const activePackages = await database.select({ id: matrixPlatformHotspotPackages.id, name: matrixPlatformHotspotPackages.name, priceKes: matrixPlatformHotspotPackages.priceKes, durationSeconds: matrixPlatformHotspotPackages.durationSeconds, downloadSpeedKbps: matrixPlatformHotspotPackages.downloadSpeedKbps, uploadSpeedKbps: matrixPlatformHotspotPackages.uploadSpeedKbps, routerId: matrixPlatformHotspotPackages.routerId }).from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.businessId, business.id), eq(matrixPlatformHotspotPackages.status, 'active'))).orderBy(desc(matrixPlatformHotspotPackages.priceKes))
    const onlineRouters = await database.select({ id: matrixPlatformRouters.id }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.businessId, business.id), eq(matrixPlatformRouters.status, 'online')))
    const onlineRouterIds = new Set(onlineRouters.map((router) => router.id))
    const packages = activePackages.filter((packageRow) => packageRow.routerId && onlineRouterIds.has(packageRow.routerId))
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: { business: { name: business.name, branding: business.captivePortalBranding }, portal: { primaryColor: portal.primaryColor, welcomeMessage: portal.welcomeMessage, supportPhone: portal.supportPhone, supportEmail: portal.supportEmail, externalLoginUrl }, packages } })
  } catch (error) { next(error) }
})

const captivePaymentSchema = z.object({ phone: z.string().trim().min(9).max(24), packageId: z.string().uuid() }).strict()
matrixPlatformDataRouter.post('/captive/:businessSlug/payments', async (request, response, next) => {
  const parsed = captivePaymentSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_PAYMENT', message: 'Enter a valid M-PESA phone number and package.' } })
  if (!database) return
  try {
    const [business] = await database.select({ id: matrixPlatformBusinesses.id, status: matrixPlatformBusinesses.status }).from(matrixPlatformBusinesses).where(eq(matrixPlatformBusinesses.slug, request.params.businessSlug)).limit(1)
    if (!business || business.status !== 'active') return response.status(404).json({ error: { code: 'MATRIX_CAPTIVE_UNAVAILABLE', message: 'This Wi-Fi portal is unavailable.' } })
    const [packageRow] = await database.select().from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.id, parsed.data.packageId), eq(matrixPlatformHotspotPackages.businessId, business.id), eq(matrixPlatformHotspotPackages.status, 'active'))).limit(1)
    if (!packageRow) return response.status(404).json({ error: { code: 'MATRIX_PACKAGE_NOT_FOUND', message: 'The selected package is unavailable.' } })
    let phone: string
    try { phone = normalizeKenyanPhone(parsed.data.phone) } catch { return response.status(400).json({ error: { code: 'INVALID_MATRIX_PHONE', message: 'Enter a valid Kenyan M-PESA phone number.' } }) }
    const [customer] = await database.select({ id: matrixPlatformCustomers.id }).from(matrixPlatformCustomers).where(and(eq(matrixPlatformCustomers.businessId, business.id), eq(matrixPlatformCustomers.phone, phone))).limit(1)
    let customerId = customer?.id
    if (!customerId) {
      const [created] = await database.insert(matrixPlatformCustomers).values({ businessId: business.id, phone }).returning({ id: matrixPlatformCustomers.id })
      customerId = created?.id
    }
    const paymentReference = `MX-${randomBytes(8).toString('hex').toUpperCase()}`
    const [payment] = await database.insert(matrixPlatformPayments).values({ businessId: business.id, purpose: 'hotspot', packageId: packageRow.id, customerId, phone, amountKes: packageRow.priceKes, status: 'pending' }).returning({ id: matrixPlatformPayments.id })
    if (!payment) throw new Error('MATRIX payment record creation failed.')
    try {
      const stk = await initiateStkPush({ phone, amountKes: packageRow.priceKes, paymentReference, description: `MATRIX ${packageRow.name}` })
      await database.update(matrixPlatformPayments).set({ checkoutRequestId: stk.CheckoutRequestID, merchantRequestId: stk.MerchantRequestID, updatedAt: new Date() }).where(eq(matrixPlatformPayments.id, payment.id))
      response.status(202).json({ data: { status: 'pending', paymentReference: payment.id, paymentId: payment.id, displayReference: paymentReference, message: 'Check your phone and enter your M-PESA PIN.' } })
    } catch (error) {
      await database.update(matrixPlatformPayments).set({ status: 'failed', callbackPayload: { reason: error instanceof Error ? error.message : 'Daraja unavailable' }, updatedAt: new Date() }).where(eq(matrixPlatformPayments.id, payment.id))
      if (error instanceof DarajaUnavailableError) return response.status(503).json({ error: { code: 'DARAJA_UNAVAILABLE', message: 'M-PESA is not configured for live payment initiation.' } })
      throw error
    }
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
  const parsed = z.object({ name: z.string().trim().min(2).max(160).optional(), model: z.string().trim().max(120).nullable().optional(), routerosVersion: z.string().trim().max(80).nullable().optional(), locationId: z.string().uuid().nullable().optional(), managementAddress: z.string().trim().max(240).nullable().optional(), connectionMethod: z.enum(['agent', 'api', 'vpn']).optional() }).strict().safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_ROUTER', message: 'Check the router details.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [updated] = await database.update(matrixPlatformRouters).set({ ...parsed.data, updatedAt: new Date() }).where(and(eq(matrixPlatformRouters.id, String(request.params.id ?? '')), eq(matrixPlatformRouters.businessId, session.businessId))).returning()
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
    const [router] = await database.select({ id: matrixPlatformRouters.id }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, String(request.params.id ?? '')), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
    if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'Router not found.' } })
    await database.update(matrixPlatformRouters).set({ lastError: 'Pending secure outbound agent or RouterOS API connector.', updatedAt: new Date() }).where(eq(matrixPlatformRouters.id, router.id))
    response.status(202).json({ data: { status: 'pending_connector', connected: false, message: 'Router test requires a secure outbound agent or configured RouterOS API connector.' } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.patch('/packages/:id', requireMatrixSession, requireMatrixPermission('edit'), async (request, response, next) => {
  const parsed = z.object({ name: z.string().trim().min(2).max(160).optional(), description: z.string().trim().max(2000).nullable().optional(), priceKes: z.number().int().min(0).max(1000000).optional(), durationSeconds: z.number().int().min(60).max(315360000).optional(), dataLimitMb: z.number().int().min(1).max(1000000).nullable().optional(), downloadSpeedKbps: z.number().int().min(1).max(100000000).nullable().optional(), uploadSpeedKbps: z.number().int().min(1).max(100000000).nullable().optional(), deviceLimit: z.number().int().min(1).max(100).optional(), locationId: z.string().uuid().nullable().optional(), routerId: z.string().uuid().nullable().optional(), status: z.enum(['active', 'inactive']).optional() }).strict().safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_PACKAGE', message: 'Check the package details.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [existingPackage] = await database.select({ routerId: matrixPlatformHotspotPackages.routerId }).from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.id, String(request.params.id ?? '')), eq(matrixPlatformHotspotPackages.businessId, session.businessId))).limit(1)
    if (!existingPackage) return response.status(404).json({ error: { code: 'MATRIX_PACKAGE_NOT_FOUND', message: 'Package not found.' } })
    const assignedRouterId = parsed.data.routerId === undefined ? existingPackage.routerId : parsed.data.routerId
    if (assignedRouterId) {
      const [router] = await database.select({ id: matrixPlatformRouters.id }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, assignedRouterId), eq(matrixPlatformRouters.businessId, session.businessId))).limit(1)
      if (!router) return response.status(404).json({ error: { code: 'MATRIX_ROUTER_NOT_FOUND', message: 'The selected router does not belong to this business.' } })
    }
    const [updated] = await database.update(matrixPlatformHotspotPackages).set({ ...parsed.data, syncStatus: assignedRouterId ? 'pending' : 'not_assigned', syncError: null, updatedAt: new Date() }).where(and(eq(matrixPlatformHotspotPackages.id, String(request.params.id ?? '')), eq(matrixPlatformHotspotPackages.businessId, session.businessId))).returning()
    if (!updated) return response.status(404).json({ error: { code: 'MATRIX_PACKAGE_NOT_FOUND', message: 'Package not found.' } })
    if (updated.routerId) await queuePackageSync(session.businessId, session.accountId, updated.id)
    await database.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'package.updated', resourceType: 'matrix_hotspot_package', resourceId: updated.id, metadata: { changes: parsed.data, routerId: updated.routerId, status: updated.status } })
    response.json({ data: updated })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.post('/packages/:id/sync', requireMatrixSession, requireMatrixPermission('edit'), async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const packageId = String(request.params.id ?? '')
    const [packageRow] = await database.select({ id: matrixPlatformHotspotPackages.id, routerId: matrixPlatformHotspotPackages.routerId }).from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.id, packageId), eq(matrixPlatformHotspotPackages.businessId, session.businessId))).limit(1)
    if (!packageRow) return response.status(404).json({ error: { code: 'MATRIX_PACKAGE_NOT_FOUND', message: 'Package not found.' } })
    if (!packageRow.routerId) return response.status(409).json({ error: { code: 'MATRIX_PACKAGE_ROUTER_REQUIRED', message: 'Assign this package to a router before synchronization.' } })
    const routerId = await queuePackageSync(session.businessId, session.accountId, packageRow.id)
    if (!routerId) return response.status(409).json({ error: { code: 'MATRIX_PACKAGE_ROUTER_OFFLINE', message: 'The assigned router is offline or unavailable.' } })
    response.status(202).json({ data: { syncQueued: true, routerId } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.delete('/packages/:id', requireMatrixSession, requireMatrixPermission('delete'), async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const packageId = String(request.params.id ?? '')
    const [activeActivation] = await database.select({ id: matrixAccessActivations.id }).from(matrixAccessActivations).where(and(eq(matrixAccessActivations.businessId, session.businessId), eq(matrixAccessActivations.packageId, packageId), or(eq(matrixAccessActivations.status, 'active'), eq(matrixAccessActivations.status, 'queued'), eq(matrixAccessActivations.status, 'pending')))).limit(1)
    if (activeActivation) return response.status(409).json({ error: { code: 'MATRIX_PACKAGE_HAS_ACTIVE_SUBSCRIPTIONS', message: 'Deactivate or safely expire active subscriptions before deleting this package.' } })
    const [deleted] = await database.update(matrixPlatformHotspotPackages).set({ status: 'deleted', syncStatus: 'pending', syncError: null, updatedAt: new Date() }).where(and(eq(matrixPlatformHotspotPackages.id, packageId), eq(matrixPlatformHotspotPackages.businessId, session.businessId))).returning({ id: matrixPlatformHotspotPackages.id, routerId: matrixPlatformHotspotPackages.routerId })
    if (!deleted) return response.status(404).json({ error: { code: 'MATRIX_PACKAGE_NOT_FOUND', message: 'Package not found.' } })
    if (deleted.routerId) await queuePackageSync(session.businessId, session.accountId, deleted.id, 'hotspot.delete.package')
    await database.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'package.deleted', resourceType: 'matrix_hotspot_package', resourceId: deleted.id, metadata: { routerId: deleted.routerId } })
    response.json({ data: { deleted: true } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/customers', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const customers = await database.select().from(matrixPlatformCustomers).where(eq(matrixPlatformCustomers.businessId, session.businessId)).orderBy(desc(matrixPlatformCustomers.createdAt))
    response.json({ data: customers })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.patch('/customers/:id', requireMatrixSession, async (request, response, next) => {
  const parsed = z.object({ name: z.string().trim().max(160).nullable().optional(), status: z.enum(['active', 'suspended']).optional() }).strict().safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_CUSTOMER', message: 'Check the customer details.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [updated] = await database.update(matrixPlatformCustomers).set({ ...parsed.data, updatedAt: new Date() }).where(and(eq(matrixPlatformCustomers.id, String(request.params.id ?? '')), eq(matrixPlatformCustomers.businessId, session.businessId))).returning()
    if (!updated) return response.status(404).json({ error: { code: 'MATRIX_CUSTOMER_NOT_FOUND', message: 'Customer not found.' } })
    response.json({ data: updated })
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
    const [updated] = await database.update(matrixPlatformHotspotSessions).set({ status: 'disconnect_pending', endedAt: new Date() }).where(and(eq(matrixPlatformHotspotSessions.id, String(request.params.id ?? '')), eq(matrixPlatformHotspotSessions.businessId, session.businessId))).returning({ id: matrixPlatformHotspotSessions.id })
    if (!updated) return response.status(404).json({ error: { code: 'MATRIX_SESSION_NOT_FOUND', message: 'Session not found.' } })
    response.status(202).json({ data: { disconnectRequested: true, executed: false, message: 'Disconnect requires the live MikroTik agent.' } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/vouchers', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const vouchers = await database.select({ id: matrixPlatformVouchers.id, codeHint: matrixPlatformVouchers.codeHint, status: matrixPlatformVouchers.status, expiresAt: matrixPlatformVouchers.expiresAt, redeemedAt: matrixPlatformVouchers.redeemedAt, createdAt: matrixPlatformVouchers.createdAt }).from(matrixPlatformVouchers).where(eq(matrixPlatformVouchers.businessId, session.businessId)).orderBy(desc(matrixPlatformVouchers.createdAt))
    response.json({ data: vouchers })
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
    const plainCodes: string[] = []
    const rows = []
    for (let index = 0; index < parsed.data.quantity; index += 1) {
      const plain = randomBytes(6).toString('base64url').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10)
      plainCodes.push(plain)
      rows.push({ businessId: session.businessId, packageId: packageRow.id, codeHash: tokenHash(plain), codeHint: plain.slice(-4), status: 'unused', expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null })
    }
    await database.insert(matrixPlatformVouchers).values(rows)
    response.status(201).json({ data: { created: plainCodes.length, codes: plainCodes } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/payments', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const payments = await database.select().from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.businessId, session.businessId), eq(matrixPlatformPayments.status, 'succeeded'))).orderBy(desc(matrixPlatformPayments.createdAt))
    response.json({ data: payments.map((payment) => ({ ...payment, callbackPayload: undefined, checkoutRequestId: undefined, merchantRequestId: undefined })) })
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
    const [existing] = await database.select({ id: matrixPlatformSubscriptions.id }).from(matrixPlatformSubscriptions).where(eq(matrixPlatformSubscriptions.businessId, session.businessId)).limit(1)
    let subscription
    if (existing) [subscription] = await database.update(matrixPlatformSubscriptions).set({ planId: plan.id, status: 'pending', expiresAt: null, updatedAt: new Date() }).where(eq(matrixPlatformSubscriptions.id, existing.id)).returning()
    else [subscription] = await database.insert(matrixPlatformSubscriptions).values({ businessId: session.businessId, planId: plan.id, status: 'pending' }).returning()
    if (!subscription) throw new Error('MATRIX subscription creation failed.')
    await database.insert(matrixPlatformAuditLogs).values({ businessId: session.businessId, actorAccountId: session.accountId, action: 'subscription.plan_selected', resourceType: 'matrix_platform_subscription', resourceId: subscription.id, metadata: { planId: plan.id, planCode: plan.code } })
    response.status(202).json({ data: { subscription, plan, paymentRequired: true } })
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
    const [updated] = await database.update(matrixPlatformMemberships).set({ ...parsed.data, updatedAt: new Date() }).where(and(eq(matrixPlatformMemberships.id, String(request.params.membershipId ?? '')), eq(matrixPlatformMemberships.businessId, session.businessId))).returning()
    if (!updated) return response.status(404).json({ error: { code: 'MATRIX_STAFF_NOT_FOUND', message: 'Staff membership not found.' } })
    response.json({ data: updated })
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

matrixPlatformDataRouter.get('/reports', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [customerCount, sessionCount, paymentCount] = await Promise.all([
      database.select({ value: count() }).from(matrixPlatformCustomers).where(eq(matrixPlatformCustomers.businessId, session.businessId)),
      database.select({ value: count() }).from(matrixPlatformHotspotSessions).where(eq(matrixPlatformHotspotSessions.businessId, session.businessId)),
      database.select({ value: count() }).from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.businessId, session.businessId), eq(matrixPlatformPayments.purpose, 'hotspot'), eq(matrixPlatformPayments.status, 'succeeded'))),
    ])
    response.json({ data: { customers: customerCount[0]?.value ?? 0, sessions: sessionCount[0]?.value ?? 0, payments: paymentCount[0]?.value ?? 0 } })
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

matrixPlatformDataRouter.post('/connector/heartbeat', async (request, response, next) => {
  const parsed = z.object({ agentId: z.string().min(12).max(128), routerId: z.string().uuid().optional(), model: z.string().max(120).optional(), routerosVersion: z.string().max(80).optional(), cpuUsage: z.number().min(0).max(100).optional(), memoryUsagePercent: z.number().min(0).max(100).optional(), uptimeSeconds: z.number().int().min(0).optional(), activeUsers: z.number().int().min(0).optional() }).strict().safeParse(request.body)
  const token = readConnectorToken(request)
  if (!parsed.success || !token) return response.status(401).json({ error: { code: 'MATRIX_CONNECTOR_UNAUTHENTICATED', message: 'Valid connector identity and token are required.' } })
  if (!database) return
  try {
    const [agent] = await database.select().from(matrixRouterAgents).where(and(eq(matrixRouterAgents.agentId, parsed.data.agentId), eq(matrixRouterAgents.tokenHash, tokenHash(token)), eq(matrixRouterAgents.status, 'pending'))).limit(1)
    if (!agent) {
      const [activeAgent] = await database.select().from(matrixRouterAgents).where(and(eq(matrixRouterAgents.agentId, parsed.data.agentId), eq(matrixRouterAgents.tokenHash, tokenHash(token)), eq(matrixRouterAgents.status, 'active'))).limit(1)
      if (!activeAgent) return response.status(401).json({ error: { code: 'MATRIX_CONNECTOR_UNAUTHENTICATED', message: 'Connector enrollment is invalid or revoked.' } })
      await database.update(matrixRouterAgents).set({ lastSeenAt: new Date(), updatedAt: new Date() }).where(eq(matrixRouterAgents.id, activeAgent.id))
      await database.update(matrixPlatformRouters).set({ status: 'online', model: parsed.data.model ?? undefined, routerosVersion: parsed.data.routerosVersion ?? undefined, lastSeenAt: new Date(), lastError: null, updatedAt: new Date() }).where(and(eq(matrixPlatformRouters.id, activeAgent.routerId), eq(matrixPlatformRouters.businessId, activeAgent.businessId)))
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
    await database.update(matrixRouterAgents).set({ lastSeenAt: new Date(), updatedAt: new Date() }).where(eq(matrixRouterAgents.id, agent.id))
    response.status(201).json({ data: { accepted: true } })
  } catch (error) { next(error) }
})

const connectorSessionSchema = z.object({
  sessions: z.array(z.object({
    username: z.string().trim().min(1).max(160),
    ipAddress: z.string().trim().max(64).optional(),
    macAddress: z.string().trim().max(32).optional(),
    startedAt: z.string().datetime().optional(),
    expiresAt: z.string().datetime().optional(),
    status: z.enum(['active', 'ended']).default('active'),
    bytesIn: z.number().int().min(0).optional(),
    bytesOut: z.number().int().min(0).optional(),
  }).strict()).max(500),
}).strict()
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
      const [activation] = await database.select({ id: matrixAccessActivations.id, packageId: matrixAccessActivations.packageId, customerId: matrixAccessActivations.customerId, expiresAt: matrixAccessActivations.expiresAt }).from(matrixAccessActivations).where(and(eq(matrixAccessActivations.businessId, agent.businessId), eq(matrixAccessActivations.routerId, agent.routerId), eq(matrixAccessActivations.username, item.username))).limit(1)
      if (!activation) continue
      const [existing] = await database.select({ id: matrixPlatformHotspotSessions.id }).from(matrixPlatformHotspotSessions).where(and(eq(matrixPlatformHotspotSessions.activationId, activation.id), eq(matrixPlatformHotspotSessions.status, 'active'))).limit(1)
      const startedAt = item.startedAt ? new Date(item.startedAt) : new Date()
      const expiresAt = item.expiresAt ? new Date(item.expiresAt) : activation.expiresAt
      if (existing) {
        await database.update(matrixPlatformHotspotSessions).set({ ipAddress: item.ipAddress ?? null, macAddress: item.macAddress ?? null, expiresAt, status: item.status, endedAt: item.status === 'ended' ? new Date() : null, bytesIn: item.bytesIn ?? 0, bytesOut: item.bytesOut ?? 0 }).where(eq(matrixPlatformHotspotSessions.id, existing.id))
      } else {
        await database.insert(matrixPlatformHotspotSessions).values({ businessId: agent.businessId, routerId: agent.routerId, customerId: activation.customerId, packageId: activation.packageId, activationId: activation.id, username: item.username, ipAddress: item.ipAddress, macAddress: item.macAddress, startedAt, expiresAt, status: item.status, endedAt: item.status === 'ended' ? new Date() : null, bytesIn: item.bytesIn ?? 0, bytesOut: item.bytesOut ?? 0 })
      }
      reported += 1
    }
    await database.update(matrixRouterAgents).set({ lastSeenAt: new Date(), updatedAt: new Date() }).where(eq(matrixRouterAgents.id, agent.id))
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
    const [command] = await database.select().from(matrixRouterCommands).where(and(eq(matrixRouterCommands.businessId, agent.businessId), eq(matrixRouterCommands.routerId, agent.routerId), eq(matrixRouterCommands.status, 'queued'))).orderBy(asc(matrixRouterCommands.queuedAt)).limit(1)
    if (!command) return response.json({ data: { command: null } })
    if (command.expiresAt <= now) {
      await database.update(matrixRouterCommands).set({ status: 'expired', completedAt: now, updatedAt: now }).where(eq(matrixRouterCommands.id, command.id))
      return response.json({ data: { command: null } })
    }
    await database.update(matrixRouterCommands).set({ status: 'sent', startedAt: now, agentId: agent.id, updatedAt: now }).where(eq(matrixRouterCommands.id, command.id))
    response.json({ data: { command: { id: command.id, type: command.commandType, payload: command.payload } } })
  } catch (error) { next(error) }
})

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
    const [updated] = await database.update(matrixRouterCommands).set({ status: parsed.data.status, result: parsed.data.result ?? null, error: parsed.data.error ?? null, completedAt: now, updatedAt: now }).where(and(eq(matrixRouterCommands.id, String(request.params.id ?? '')), eq(matrixRouterCommands.businessId, agent.businessId), eq(matrixRouterCommands.routerId, agent.routerId))).returning({ id: matrixRouterCommands.id, commandType: matrixRouterCommands.commandType, payload: matrixRouterCommands.payload })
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
    } else if ((updated.commandType === 'hotspot.sync.package' || updated.commandType === 'hotspot.delete.package') && updated.payload && typeof updated.payload === 'object') {
      const packageId = 'packageId' in updated.payload && typeof updated.payload.packageId === 'string' ? updated.payload.packageId : null
      if (packageId) {
        await database.update(matrixPlatformHotspotPackages).set({
          syncStatus: parsed.data.status === 'succeeded' ? 'synced' : 'failed',
          syncError: parsed.data.status === 'failed' ? parsed.data.error ?? 'Router package synchronization failed.' : null,
          syncedAt: parsed.data.status === 'succeeded' ? now : null,
          updatedAt: now,
        }).where(and(eq(matrixPlatformHotspotPackages.id, packageId), eq(matrixPlatformHotspotPackages.businessId, agent.businessId)))
      }
    } else if (updated.commandType === 'hotspot.provision.user' && updated.payload && typeof updated.payload === 'object') {
      const activationId = 'activationId' in updated.payload && typeof updated.payload.activationId === 'string' ? updated.payload.activationId : null
      if (activationId) {
        const [activation] = await database.update(matrixAccessActivations).set({
          status: parsed.data.status === 'succeeded' ? 'active' : 'failed',
          activatedAt: parsed.data.status === 'succeeded' ? now : null,
          lastError: parsed.data.status === 'failed' ? parsed.data.error ?? 'Router provisioning failed.' : null,
          updatedAt: now,
        }).where(and(eq(matrixAccessActivations.id, activationId), eq(matrixAccessActivations.businessId, agent.businessId), eq(matrixAccessActivations.routerId, agent.routerId))).returning({ paymentId: matrixAccessActivations.paymentId })
        if (activation?.paymentId) {
          await database.update(matrixPlatformPayments).set({
            provisioningStatus: parsed.data.status === 'succeeded' ? 'succeeded' : 'failed',
            provisioningError: parsed.data.status === 'failed' ? parsed.data.error ?? 'Router provisioning failed.' : null,
            updatedAt: now,
          }).where(and(eq(matrixPlatformPayments.id, activation.paymentId), eq(matrixPlatformPayments.businessId, agent.businessId)))
        }
      }
    } else if (updated.commandType === 'hotspot.revoke.user' && updated.payload && typeof updated.payload === 'object') {
      const activationId = 'activationId' in updated.payload && typeof updated.payload.activationId === 'string' ? updated.payload.activationId : null
      if (activationId) {
        await database.update(matrixAccessActivations).set({
          status: parsed.data.status === 'succeeded' ? 'revoked' : 'expired',
          lastError: parsed.data.status === 'failed' ? parsed.data.error ?? 'Router revoke failed.' : null,
          updatedAt: now,
        }).where(and(eq(matrixAccessActivations.id, activationId), eq(matrixAccessActivations.businessId, agent.businessId), eq(matrixAccessActivations.routerId, agent.routerId)))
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
    const [payment] = await database.select({ id: matrixPlatformPayments.id, status: matrixPlatformPayments.status, provisioningStatus: matrixPlatformPayments.provisioningStatus, provisioningError: matrixPlatformPayments.provisioningError, receiptNumber: matrixPlatformPayments.receiptNumber }).from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.businessId, business.id), or(eq(matrixPlatformPayments.id, String(request.params.paymentReference)), eq(matrixPlatformPayments.checkoutRequestId, String(request.params.paymentReference)), eq(matrixPlatformPayments.receiptNumber, String(request.params.paymentReference))))).limit(1)
    if (!payment) {
      const [activation] = await database.select({ status: matrixAccessActivations.status, expiresAt: matrixAccessActivations.expiresAt, lastError: matrixAccessActivations.lastError }).from(matrixAccessActivations).where(eq(matrixAccessActivations.businessId, business.id)).orderBy(desc(matrixAccessActivations.createdAt)).limit(1)
      return response.json({ data: { status: activation?.status === 'active' ? 'connected' : activation?.status === 'failed' ? 'failed' : 'pending', provisioningStatus: activation?.status ?? 'pending', expiresAt: activation?.expiresAt ?? null, error: activation?.lastError ?? null } })
    }
    const [activation] = await database.select({ status: matrixAccessActivations.status, expiresAt: matrixAccessActivations.expiresAt, lastError: matrixAccessActivations.lastError }).from(matrixAccessActivations).where(and(eq(matrixAccessActivations.businessId, business.id), eq(matrixAccessActivations.paymentId, payment.id))).limit(1)
    response.json({ data: { status: payment.status === 'succeeded' ? (activation?.status === 'active' ? 'connected' : 'activating') : payment.status, provisioningStatus: payment.provisioningStatus, expiresAt: activation?.expiresAt ?? null, receiptNumber: payment.receiptNumber, error: payment.provisioningError ?? activation?.lastError ?? null } })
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
    const [packageRow] = await database.select().from(matrixPlatformHotspotPackages).where(eq(matrixPlatformHotspotPackages.id, voucher.packageId)).limit(1)
    if (!packageRow) return response.status(404).json({ error: { code: 'MATRIX_PACKAGE_NOT_FOUND', message: 'Voucher package is unavailable.' } })
    const [customer] = await database.select({ id: matrixPlatformCustomers.id }).from(matrixPlatformCustomers).where(eq(matrixPlatformCustomers.businessId, business.id)).limit(1)
    const now = new Date()
    const expiresAt = new Date(now.getTime() + packageRow.durationSeconds * 1000)
    const [redeemed] = await database.update(matrixPlatformVouchers).set({ status: 'active', redeemedAt: now, updatedAt: now }).where(and(eq(matrixPlatformVouchers.id, voucher.id), eq(matrixPlatformVouchers.status, 'unused'))).returning()
    if (!redeemed) return response.status(409).json({ error: { code: 'MATRIX_VOUCHER_ALREADY_REDEEMED', message: 'Voucher was redeemed concurrently.' } })
    const [router] = packageRow.routerId ? await database.select({ id: matrixPlatformRouters.id }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, packageRow.routerId), eq(matrixPlatformRouters.businessId, business.id), eq(matrixPlatformRouters.status, 'online'))).limit(1) : []
    if (!router) return response.status(503).json({ error: { code: 'MATRIX_ROUTER_OFFLINE', message: 'The package router is offline or unavailable.' } })
    const username = `V-${randomBytes(6).toString('hex').toUpperCase()}`
    const profileName = packageRow.routerProfileName ?? `matrix-${packageRow.id.slice(0, 12)}`
    const [activation] = await database.insert(matrixAccessActivations).values({ businessId: business.id, routerId: router.id, packageId: packageRow.id, customerId: customer?.id, voucherId: voucher.id, username, status: 'queued', activationType: 'voucher', expiresAt }).returning()
    if (!activation) throw new Error('MATRIX voucher activation failed.')
    if (packageRow.syncStatus !== 'synced') {
      await database.update(matrixPlatformHotspotPackages).set({ syncStatus: 'pending', syncError: null, routerProfileName: profileName, updatedAt: now }).where(eq(matrixPlatformHotspotPackages.id, packageRow.id))
      await database.insert(matrixRouterCommands).values({ businessId: business.id, routerId: router.id, commandType: 'hotspot.sync.package', payload: { packageId: packageRow.id, profileName, name: packageRow.name, durationSeconds: packageRow.durationSeconds, dataLimitMb: packageRow.dataLimitMb, downloadSpeedKbps: packageRow.downloadSpeedKbps, uploadSpeedKbps: packageRow.uploadSpeedKbps, deviceLimit: packageRow.deviceLimit, status: packageRow.status }, status: 'queued', expiresAt: new Date(now.getTime() + 5 * 60_000) })
    }
    await database.insert(matrixRouterCommands).values({ businessId: business.id, routerId: router.id, commandType: 'hotspot.provision.user', payload: { activationId: activation.id, username, profileName, expiresAt: expiresAt.toISOString(), durationSeconds: packageRow.durationSeconds, dataLimitMb: packageRow.dataLimitMb, downloadSpeedKbps: packageRow.downloadSpeedKbps, uploadSpeedKbps: packageRow.uploadSpeedKbps, deviceLimit: packageRow.deviceLimit }, status: 'queued', expiresAt: new Date(now.getTime() + 5 * 60_000) })
    response.status(201).json({ data: { status: 'activating', activationId: activation.id, expiresAt: expiresAt.toISOString() } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/portal/:businessSlug/config', requireMatrixSession, async (request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [business] = await database.select({ id: matrixPlatformBusinesses.id }).from(matrixPlatformBusinesses).where(and(eq(matrixPlatformBusinesses.id, session.businessId), eq(matrixPlatformBusinesses.slug, String(request.params.businessSlug ?? '')))).limit(1)
    if (!business) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_NOT_FOUND', message: 'Portal not found.' } })
    const [portal] = await database.select().from(matrixCaptivePortals).where(eq(matrixCaptivePortals.businessId, business.id)).limit(1)
    response.json({ data: portal ?? null })
  } catch (error) { next(error) }
})

const captivePortalConfigSchema = z.object({
  enabled: z.boolean().optional(),
  logoUrl: z.string().url().max(2048).nullable().optional(),
  backgroundUrl: z.string().url().max(2048).nullable().optional(),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  welcomeMessage: z.string().trim().max(1000).nullable().optional(),
  supportPhone: z.string().trim().max(24).nullable().optional(),
  supportEmail: z.string().trim().email().max(254).nullable().optional(),
  externalLoginUrl: z.string().url().max(2048).nullable().optional(),
  loginMethod: z.enum(['hotspot_user', 'radius', 'voucher']).optional(),
}).strict()
matrixPlatformDataRouter.patch('/portal/:businessSlug/config', requireMatrixSession, requireMatrixPermission('edit'), async (request, response, next) => {
  const parsed = captivePortalConfigSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MATRIX_PORTAL_CONFIG', message: 'Check the captive portal configuration.' } })
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const [business] = await database.select({ id: matrixPlatformBusinesses.id }).from(matrixPlatformBusinesses).where(and(eq(matrixPlatformBusinesses.id, session.businessId), eq(matrixPlatformBusinesses.slug, String(request.params.businessSlug ?? '')))).limit(1)
    if (!business) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_NOT_FOUND', message: 'Portal not found.' } })
    if (parsed.data.enabled && !parsed.data.externalLoginUrl) {
      const [existing] = await database.select({ externalLoginUrl: matrixCaptivePortals.externalLoginUrl }).from(matrixCaptivePortals).where(eq(matrixCaptivePortals.businessId, business.id)).limit(1)
      if (!existing?.externalLoginUrl) return response.status(409).json({ error: { code: 'MATRIX_PORTAL_LOGIN_URL_REQUIRED', message: 'Configure the RouterOS HotSpot login URL before enabling the portal.' } })
    }
    const [portal] = await database.insert(matrixCaptivePortals).values({ businessId: business.id, ...parsed.data }).onConflictDoUpdate({ target: matrixCaptivePortals.businessId, set: { ...parsed.data, updatedAt: new Date() } }).returning()
    response.json({ data: portal })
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

matrixPlatformDataRouter.get('/admin/packages', requireMarketplacePermission(['settings:manage'], 'super_admin'), async (_request, response, next) => {
  if (!database) return
  try {
    const [packages, businesses] = await Promise.all([
      database.select().from(matrixPlatformHotspotPackages).orderBy(desc(matrixPlatformHotspotPackages.createdAt)),
      database.select({ id: matrixPlatformBusinesses.id, name: matrixPlatformBusinesses.name, slug: matrixPlatformBusinesses.slug }).from(matrixPlatformBusinesses),
    ])
    const businessNames = new Map(businesses.map((business) => [business.id, business]))
    response.json({ data: packages.map((packageRow) => ({ ...packageRow, businessName: businessNames.get(packageRow.businessId)?.name ?? 'Unknown business', businessSlug: businessNames.get(packageRow.businessId)?.slug ?? null })) })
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
