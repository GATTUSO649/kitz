import { randomBytes } from 'node:crypto'
import { isIPv4 } from 'node:net'
import bcrypt from 'bcryptjs'
import { and, asc, count, desc, eq, gt, lt, or } from 'drizzle-orm'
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
    const [account] = await database.select({ id: matrixPlatformAccounts.id, passwordHash: matrixPlatformAccounts.passwordHash, name: matrixPlatformAccounts.name }).from(matrixPlatformAccounts).where(eq(matrixPlatformAccounts.email, parsed.data.email)).limit(1)
    const validPassword = account ? await bcrypt.compare(parsed.data.password, account.passwordHash) : false
    if (!account || !validPassword) {
      response.status(401).json({ error: { code: 'MATRIX_INVALID_CREDENTIALS', message: 'Email or password is incorrect.' } })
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

const routerSchema = z.object({ name: z.string().trim().min(2).max(160), gateway: z.string().trim().refine(isIPv4, 'Enter a valid IPv4 gateway address.').optional(), model: z.string().trim().max(120).optional(), routerosVersion: z.string().trim().max(80).optional(), locationId: z.string().uuid().optional(), managementAddress: z.string().trim().max(240).optional(), connectionMethod: z.enum(['agent', 'api', 'vpn']).default('agent') }).strict()
matrixPlatformDataRouter.get('/routers', requireMatrixSession, async (_request, response, next) => {
  if (!database) return
  try {
    const session = currentMatrixSession(response)
    if (!session.businessId) return response.status(404).json({ error: { code: 'MATRIX_BUSINESS_REQUIRED', message: 'A business profile is required.' } })
    const routers = await database.select().from(matrixPlatformRouters).where(eq(matrixPlatformRouters.businessId, session.businessId)).orderBy(desc(matrixPlatformRouters.createdAt))
    const seenPendingGateways = new Set<string>()
    const uniqueRouters = routers.filter((router) => {
      const isVerifiedHardware = router.status === 'online' || Boolean(router.lastSeenAt) || Boolean(router.model) || Boolean(router.routerosVersion)
      if (!isVerifiedHardware) return false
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
    const [router] = await database.insert(matrixPlatformRouters).values({ businessId: session.businessId, name: parsed.data.name, gatewayIp: parsed.data.gateway, model: parsed.data.model, routerosVersion: parsed.data.routerosVersion, locationId: parsed.data.locationId, managementAddress: parsed.data.managementAddress ?? (parsed.data.gateway ? `https://${parsed.data.gateway}` : undefined), connectionMethod: parsed.data.connectionMethod }).returning()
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
    response.status(201).json({ data: { router: { ...created, credentialsEncrypted: undefined }, agentId, setupCode: pairingCode } })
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
    const [agent] = router ? await database.select({ id: matrixRouterAgents.id, status: matrixRouterAgents.status }).from(matrixRouterAgents).where(and(eq(matrixRouterAgents.routerId, router.id), eq(matrixRouterAgents.businessId, session.businessId))).limit(1) : [undefined]
    if (!router || router.status !== 'online' || agent?.status !== 'active') return response.status(409).json({ error: { code: 'MATRIX_ROUTER_CONNECTOR_OFFLINE', message: 'An active connector heartbeat is required before package synchronization.' } })
    const profileName = item.routerProfileName?.trim()
    if (!profileName) return response.status(409).json({ error: { code: 'MATRIX_PACKAGE_PROFILE_REQUIRED', message: 'Link this package to an existing MikroTik HotSpot profile before syncing.' } })
    const [updated] = await database.update(matrixPlatformHotspotPackages).set({ routerProfileName: profileName, syncStatus: 'queued', syncError: null, updatedAt: new Date() }).where(and(eq(matrixPlatformHotspotPackages.id, item.id), eq(matrixPlatformHotspotPackages.businessId, session.businessId))).returning()
    const [command] = await database.insert(matrixRouterCommands).values({ businessId: session.businessId, routerId: router.id, commandType: 'hotspot.sync.package', payload: { packageId: item.id, profileName, durationSeconds: item.durationSeconds, downloadSpeedKbps: item.downloadSpeedKbps, uploadSpeedKbps: item.uploadSpeedKbps, deviceLimit: item.deviceLimit }, status: 'queued', expiresAt: new Date(Date.now() + 5 * 60_000), createdBy: session.accountId }).returning({ id: matrixRouterCommands.id })
    if (!command) throw new Error('HotSpot profile sync command could not be queued.')
    response.status(202).json({ data: { package: updated, commandId: command.id, status: 'queued' } })
  } catch (error) { next(error) }
})

matrixPlatformDataRouter.get('/captive/:businessSlug/packages', async (request, response, next) => {
  if (!database) return
  try {
    const [business] = await database.select({ id: matrixPlatformBusinesses.id, name: matrixPlatformBusinesses.name, status: matrixPlatformBusinesses.status }).from(matrixPlatformBusinesses).where(eq(matrixPlatformBusinesses.slug, request.params.businessSlug)).limit(1)
    if (!business || business.status !== 'active') return response.status(404).json({ error: { code: 'MATRIX_CAPTIVE_UNAVAILABLE', message: 'This Wi-Fi portal is unavailable.' } })
    const packages = await database.select({ id: matrixPlatformHotspotPackages.id, name: matrixPlatformHotspotPackages.name, priceKes: matrixPlatformHotspotPackages.priceKes, durationSeconds: matrixPlatformHotspotPackages.durationSeconds, downloadSpeedKbps: matrixPlatformHotspotPackages.downloadSpeedKbps, uploadSpeedKbps: matrixPlatformHotspotPackages.uploadSpeedKbps }).from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.businessId, business.id), eq(matrixPlatformHotspotPackages.status, 'active'))).orderBy(desc(matrixPlatformHotspotPackages.priceKes))
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: { business: { name: business.name }, packages } })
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
    let phone: string
    try { phone = normalizeKenyanPhone(parsed.data.phone) } catch { return response.status(400).json({ error: { code: 'INVALID_MATRIX_PHONE', message: 'Enter a valid Kenyan M-PESA phone number.' } }) }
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
    const [payment] = await database.insert(matrixPlatformPayments).values({ businessId: business.id, purpose: 'hotspot', packageId: packageRow.id, customerId, phone, amountKes: packageRow.priceKes, status: 'pending', callbackPayload: { macAddress: parsed.data.macAddress ?? null, ipAddress: parsed.data.ipAddress ?? null, deviceId, loginUrl: parsed.data.loginUrl ?? null, chapId: parsed.data.chapId ?? null, chapChallenge: parsed.data.chapChallenge ?? null, dst: parsed.data.dst ?? null } }).returning({ id: matrixPlatformPayments.id })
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
    const [agent] = await database.select({ status: matrixRouterAgents.status }).from(matrixRouterAgents).where(and(eq(matrixRouterAgents.routerId, router.id), eq(matrixRouterAgents.businessId, session.businessId))).limit(1)
    if (router.status !== 'online' || agent?.status !== 'active') return response.status(409).json({ error: { code: 'MATRIX_ROUTER_CONNECTOR_OFFLINE', message: 'The router must have a recent authenticated connector heartbeat before remote commands can be queued.' } })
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
    const [agent] = await database.select({ status: matrixRouterAgents.status }).from(matrixRouterAgents).where(and(eq(matrixRouterAgents.routerId, command.routerId), eq(matrixRouterAgents.businessId, session.businessId))).limit(1)
    if (agent?.status !== 'active') return response.status(409).json({ error: { code: 'MATRIX_ROUTER_CONNECTOR_OFFLINE', message: 'The router connector must be active before retrying this command.' } })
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
    }).from(matrixPlatformPayments)
      .leftJoin(matrixPlatformBusinesses, eq(matrixPlatformPayments.businessId, matrixPlatformBusinesses.id))
      .leftJoin(matrixPlatformHotspotPackages, eq(matrixPlatformPayments.packageId, matrixPlatformHotspotPackages.id))
      .leftJoin(matrixPlatformLocations, eq(matrixPlatformHotspotPackages.locationId, matrixPlatformLocations.id))
      .leftJoin(matrixPlatformCustomers, eq(matrixPlatformPayments.customerId, matrixPlatformCustomers.id))
      .leftJoin(matrixPlatformRouters, eq(matrixPlatformHotspotPackages.routerId, matrixPlatformRouters.id))
      .leftJoin(matrixAccessActivations, eq(matrixPlatformPayments.id, matrixAccessActivations.paymentId))
      .leftJoin(matrixCustomerDevices, eq(matrixAccessActivations.deviceId, matrixCustomerDevices.id))
      .where(eq(matrixPlatformPayments.businessId, session.businessId))
      .orderBy(desc(matrixPlatformPayments.createdAt))
    response.json({ data: payments })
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
    const [agent] = router ? await database.select({ id: matrixRouterAgents.id, status: matrixRouterAgents.status }).from(matrixRouterAgents).where(and(eq(matrixRouterAgents.routerId, router.id), eq(matrixRouterAgents.businessId, session.businessId))).limit(1) : [undefined]
    if (!packageRow || !router || router.status !== 'online' || agent?.status !== 'active') return response.status(409).json({ error: { code: 'MATRIX_ROUTER_CONNECTOR_OFFLINE', message: 'The package router must be online with an active connector before provisioning.' } })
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
    const [packageRow] = payment?.packageId ? await database.select({ routerId: matrixPlatformHotspotPackages.routerId }).from(matrixPlatformHotspotPackages).where(eq(matrixPlatformHotspotPackages.id, payment.packageId)).limit(1) : [undefined]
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
      database.select({ value: count() }).from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.businessId, session.businessId), eq(matrixPlatformPayments.purpose, 'hotspot'))),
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
    const [agent] = await database.update(matrixRouterAgents).set({ tokenHash: tokenHash(enrollmentToken), publicKey: null, updatedAt: now }).where(pairingFilter).returning({ id: matrixRouterAgents.id, agentId: matrixRouterAgents.agentId, businessId: matrixRouterAgents.businessId, routerId: matrixRouterAgents.routerId })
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
    const [existing] = await database.select({ id: matrixRouterCommands.id, status: matrixRouterCommands.status, commandType: matrixRouterCommands.commandType, payload: matrixRouterCommands.payload }).from(matrixRouterCommands).where(and(eq(matrixRouterCommands.id, commandId), eq(matrixRouterCommands.businessId, agent.businessId), eq(matrixRouterCommands.routerId, agent.routerId))).limit(1)
    if (!existing) return response.status(404).json({ error: { code: 'MATRIX_COMMAND_NOT_FOUND', message: 'Command not found.' } })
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
      status: payment.status === 'succeeded' ? (activation?.status === 'active' ? 'connected' : activation?.status === 'provisioning' ? 'provisioned' : 'activating') : payment.status,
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
    const [packageRow] = await database.select().from(matrixPlatformHotspotPackages).where(eq(matrixPlatformHotspotPackages.id, voucher.packageId)).limit(1)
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
  } catch (error) { next(error) }
})

const matrixPortalConfigSchema = z.object({ enabled: z.boolean().optional(), logoUrl: z.string().url().max(2000).nullable().optional(), backgroundUrl: z.string().url().max(2000).nullable().optional(), primaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(), welcomeMessage: z.string().trim().max(500).nullable().optional(), supportPhone: z.string().trim().max(24).nullable().optional(), supportEmail: z.string().email().max(254).nullable().optional(), externalLoginUrl: z.string().url().max(2000).nullable().optional(), loginMethod: z.enum(['hotspot_user', 'external_url', 'voucher']).optional() }).strict()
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
