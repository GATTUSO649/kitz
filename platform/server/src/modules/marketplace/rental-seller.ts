import { randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { and, asc, count, desc, eq, gt, inArray, isNull, lt, ne } from 'drizzle-orm'
import { raw, Router, type NextFunction, type Request, type Response } from 'express'
import { z } from 'zod'
import { database } from '../../database/connection.js'
import { marketplaceAuditLogs, marketplaceCategories, marketplaceCounties, marketplaceProductImages, marketplaceProductRentalRequests, marketplaceProductViews, marketplaceProducts, marketplaceRentalAssignments, marketplaceRentalInvoices, marketplaceRentalMaintenance, marketplaceRentalNotifications, marketplaceRentalPayments, marketplaceRentalPlans, marketplaceRentalTenancies, marketplaceRentalUnits, marketplaceSellerAccounts, marketplaceSellerSessions, marketplaceSellers, marketplaceShopSubscriptionPayments, marketplaceShops, marketplaceShopSubscriptions, marketplaceSubcategories } from '../../database/schema.js'
import { getMarketplaceImageStorageReadiness, isShareableMarketplaceImageUrl, MarketplaceImageStorageError, marketplaceImageDeliveryUrl } from './images.js'
import { currentSeller, type MarketplaceSellerSession } from './seller-portal.js'
import { createListingReference, createListingSlug, hashSecret, normalizeKenyanPhone } from './security.js'
import { uploadMarketplaceImage } from './images.js'
import { createAccountRateLimiter } from '../../security/distributed-rate-limit.js'
import { initiateStkPush, DarajaRequestError, DarajaUnavailableError } from '../payments/daraja.js'

export function rentalPaymentReference(): string {
  return `MR-${randomBytes(8).toString('hex').toUpperCase()}`
}

export function rentalPaymentPhone(phone: string): string {
  return normalizeKenyanPhone(phone)
}

export const rentalProductSubmissionStatus = 'published' as const
const legacyRentalProductPendingReviewStatus = 'pending_payment'

export function isRentalProductPendingApproval(status: string): boolean {
  return status === legacyRentalProductPendingReviewStatus || status === 'pending_approval'
}

export function rentalProductDisplayStatus(status: string): string {
  return isRentalProductPendingApproval(status) ? 'pending_approval' : status
}

type RentalContext = {
  assignmentId: string
  assignmentReference: string
  sellerAccountId: string
  unitId: string
  unitNumber: string
  unitName: string
  building: string
  market: string
  town: string
  exactLocation: string
  floor: string | null
  sizeSqm: number | null
  photographs: string[]
  monthlyRentKes: number
  securityDepositKes: number
  unitStatus: string
  tenancyId: string
  tenancyReference: string
  startsAt: Date
  endsAt: Date
  tenancyStatus: string
  agreementDocumentUrl: string | null
}

export function rentalSubscriptionAllowsPublish(subscriptionStatus: string | null, expiresAt: Date | null, listingAllowance: number, publishedProducts: number, now = new Date()) {
  if (!subscriptionStatus || subscriptionStatus !== 'active' || !expiresAt || expiresAt <= now) return false
  return Number.isFinite(listingAllowance) && listingAllowance > publishedProducts
}

export function rentalShopLoginEligible(accountStatus: string, emailVerifiedAt: Date | null, shopStatus: string, subscriptionStatus: string | null, subscriptionExpiresAt: Date | null, now = new Date()) {
  if (accountStatus !== 'active' || !emailVerifiedAt || shopStatus !== 'active') return false
  if (subscriptionStatus && ['expired', 'suspended', 'cancelled'].includes(subscriptionStatus)) return false
  if (subscriptionExpiresAt && subscriptionExpiresAt <= now) return false
  return true
}

declare global {
  namespace Express {
    interface Locals {
      rentalSellerContext?: RentalContext
    }
  }
}

export const rentalSellerRouter = Router()
const rentalCookieName = 'mh_rental_seller'
const rentalTokenHash = (token: string) => hashSecret(token)
const productReferenceSchema = z.string().regex(/^MH-[A-F0-9]{16}$/)
const rentalLoginLimiter = createAccountRateLimiter('rental.seller.login.account', { windowMs: 15 * 60_000, limit: 8 }, (request) => request.body?.email)
const rentalProductImageBody = raw({ type: ['image/jpeg', 'image/png', 'image/webp', 'application/octet-stream'], limit: '8mb' })
const rentalShopProfileImageBody = raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '8mb' })
const rentalShopProfileImageLimiter = createAccountRateLimiter('rental.seller.shop-profile-image.account', { windowMs: 60_000, limit: 6 }, (request) => readRentalSessionToken(request))

function formatRentalShopNumber(value: string): string {
  const trimmed = value.trim()
  const digits = trimmed.match(/^(?:SHOP-)?(\d+)$/i)?.[1]
  return digits ? `SHOP-${digits.padStart(4, '0')}` : trimmed.toUpperCase()
}

async function getOnlineShopNumber(shopId: string): Promise<string | null> {
  if (!database) return null
  const shops = await database.select({ id: marketplaceShops.id }).from(marketplaceShops)
    .orderBy(asc(marketplaceShops.createdAt), asc(marketplaceShops.id))
  const index = shops.findIndex((shop) => shop.id === shopId)
  return index < 0 ? null : `SHOP-${String(index + 1).padStart(4, '0')}`
}

async function getRentalContext(sellerAccountId: string): Promise<RentalContext | null> {
  if (!database) return null
  const rows = await database.select({
    assignmentId: marketplaceRentalAssignments.id,
    assignmentReference: marketplaceRentalAssignments.assignmentReference,
    sellerAccountId: marketplaceRentalAssignments.sellerAccountId,
    unitId: marketplaceRentalUnits.id,
    unitNumber: marketplaceRentalUnits.unitNumber,
    unitName: marketplaceRentalUnits.name,
    building: marketplaceRentalUnits.building,
    market: marketplaceRentalUnits.market,
    town: marketplaceRentalUnits.town,
    exactLocation: marketplaceRentalUnits.exactLocation,
    floor: marketplaceRentalUnits.floor,
    sizeSqm: marketplaceRentalUnits.sizeSqm,
    photographs: marketplaceRentalUnits.photographs,
    monthlyRentKes: marketplaceRentalTenancies.monthlyRentKes,
    securityDepositKes: marketplaceRentalTenancies.securityDepositKes,
    unitStatus: marketplaceRentalUnits.status,
    tenancyId: marketplaceRentalTenancies.id,
    tenancyReference: marketplaceRentalTenancies.tenancyReference,
    startsAt: marketplaceRentalTenancies.startsAt,
    endsAt: marketplaceRentalTenancies.endsAt,
    tenancyStatus: marketplaceRentalTenancies.status,
    agreementDocumentUrl: marketplaceRentalTenancies.agreementDocumentUrl,
  }).from(marketplaceRentalAssignments)
    .innerJoin(marketplaceRentalTenancies, eq(marketplaceRentalTenancies.assignmentId, marketplaceRentalAssignments.id))
    .innerJoin(marketplaceRentalUnits, eq(marketplaceRentalUnits.id, marketplaceRentalAssignments.unitId))
    .where(and(
      eq(marketplaceRentalAssignments.sellerAccountId, sellerAccountId),
      eq(marketplaceRentalAssignments.status, 'active'),
      inArray(marketplaceRentalTenancies.status, ['active', 'expiring']),
    )).orderBy(desc(marketplaceRentalTenancies.updatedAt)).limit(2)
  if (rows.length === 1 && rows[0]) return { ...rows[0], unitNumber: formatRentalShopNumber(rows[0].unitNumber) }

  const [shop] = await database.select({
    id: marketplaceShops.id,
    name: marketplaceShops.name,
    status: marketplaceShops.status,
    createdAt: marketplaceShops.createdAt,
  }).from(marketplaceShops).where(eq(marketplaceShops.sellerAccountId, sellerAccountId)).limit(1)
  if (!shop || shop.status !== 'active') return null
  const shopNumber = await getOnlineShopNumber(shop.id)
  if (!shopNumber) return null

  const [subscription] = await database.select({
    status: marketplaceShopSubscriptions.status,
    startsAt: marketplaceShopSubscriptions.startsAt,
    expiresAt: marketplaceShopSubscriptions.expiresAt,
    monthlyPriceKes: marketplaceRentalPlans.monthlyPriceKes,
  }).from(marketplaceShopSubscriptions)
    .innerJoin(marketplaceRentalPlans, eq(marketplaceShopSubscriptions.planId, marketplaceRentalPlans.id))
    .where(eq(marketplaceShopSubscriptions.shopId, shop.id)).orderBy(desc(marketplaceShopSubscriptions.createdAt)).limit(1)
  const startsAt = subscription?.startsAt ?? shop.createdAt
  const expiresAt = subscription?.expiresAt ?? new Date(startsAt.getTime() + 30 * 24 * 60 * 60 * 1000)
  const zeroId = '00000000-0000-0000-0000-000000000000'
  return {
    assignmentId: zeroId,
    assignmentReference: 'ONLINE-SHOP',
    sellerAccountId,
    unitId: zeroId,
    unitNumber: shopNumber,
    unitName: shop.name,
    building: 'Online storefront',
    market: 'Marketplace',
    town: 'Online',
    exactLocation: 'Online storefront',
    floor: null,
    sizeSqm: null,
    photographs: [],
    monthlyRentKes: subscription?.monthlyPriceKes ?? 0,
    securityDepositKes: 0,
    unitStatus: 'active',
    tenancyId: zeroId,
    tenancyReference: 'ONLINE-SHOP-SUBSCRIPTION',
    startsAt,
    endsAt: expiresAt,
    tenancyStatus: 'active',
    agreementDocumentUrl: null,
  }
}

async function getSubscriptionEntitlement(sellerAccountId: string) {
  if (!database) return null
  const [shop] = await database.select({ id: marketplaceShops.id, name: marketplaceShops.name, status: marketplaceShops.status }).from(marketplaceShops).where(eq(marketplaceShops.sellerAccountId, sellerAccountId)).limit(1)
  if (!shop) return null
  let subscription: any = null
  let plan: any = null
  try {
    subscription = (await database.select({
      id: marketplaceShopSubscriptions.id,
      status: marketplaceShopSubscriptions.status,
      billingCycle: marketplaceShopSubscriptions.billingCycle,
      billingAmountKes: marketplaceShopSubscriptions.billingAmountKes,
      startsAt: marketplaceShopSubscriptions.startsAt,
      expiresAt: marketplaceShopSubscriptions.expiresAt,
      gracePeriodEndsAt: marketplaceShopSubscriptions.gracePeriodEndsAt,
      nextRenewalAt: marketplaceShopSubscriptions.nextRenewalAt,
      autoRenew: marketplaceShopSubscriptions.autoRenew,
      planId: marketplaceShopSubscriptions.planId,
    }).from(marketplaceShopSubscriptions).where(eq(marketplaceShopSubscriptions.shopId, shop.id)).orderBy(desc(marketplaceShopSubscriptions.createdAt)).limit(1))[0] ?? null
  } catch {
    subscription = (await database.select({
      id: marketplaceShopSubscriptions.id,
      status: marketplaceShopSubscriptions.status,
      startsAt: marketplaceShopSubscriptions.startsAt,
      expiresAt: marketplaceShopSubscriptions.expiresAt,
      planId: marketplaceShopSubscriptions.planId,
    }).from(marketplaceShopSubscriptions).where(eq(marketplaceShopSubscriptions.shopId, shop.id)).orderBy(desc(marketplaceShopSubscriptions.createdAt)).limit(1))[0] ?? null
  }
  if (subscription) {
    try {
      plan = (await database.select({
        id: marketplaceRentalPlans.id,
        code: marketplaceRentalPlans.code,
        name: marketplaceRentalPlans.name,
        description: marketplaceRentalPlans.description,
        monthlyPriceKes: marketplaceRentalPlans.monthlyPriceKes,
        annualPriceKes: marketplaceRentalPlans.annualPriceKes,
        listingAllowance: marketplaceRentalPlans.listingAllowance,
        imageAllowance: marketplaceRentalPlans.imageAllowance,
        features: marketplaceRentalPlans.features,
        freePlan: marketplaceRentalPlans.freePlan,
        recommended: marketplaceRentalPlans.recommended,
        gracePeriodDays: marketplaceRentalPlans.gracePeriodDays,
        active: marketplaceRentalPlans.active,
      }).from(marketplaceRentalPlans).where(eq(marketplaceRentalPlans.id, subscription.planId)).limit(1))[0] ?? null
    } catch {
      plan = (await database.select({ id: marketplaceRentalPlans.id, code: marketplaceRentalPlans.code, name: marketplaceRentalPlans.name, monthlyPriceKes: marketplaceRentalPlans.monthlyPriceKes, listingAllowance: marketplaceRentalPlans.listingAllowance, imageAllowance: marketplaceRentalPlans.imageAllowance, features: marketplaceRentalPlans.features, active: marketplaceRentalPlans.active }).from(marketplaceRentalPlans).where(eq(marketplaceRentalPlans.id, subscription.planId)).limit(1))[0] ?? null
    }
  }
  const [publishedRow] = await database.select({ total: count() }).from(marketplaceProducts).where(and(eq(marketplaceProducts.shopId, shop.id), eq(marketplaceProducts.status, 'published')))
  const publishedProducts = Number(publishedRow?.total ?? 0)
  const now = new Date()
  const active = Boolean(subscription && plan && subscription.status === 'active' && subscription.expiresAt && subscription.expiresAt > now)
  const allowance = plan?.listingAllowance ?? 0
  return {
    shop,
    subscription: subscription ?? null,
    plan: plan ?? null,
    active,
    publishedProducts,
    remainingCapacity: Math.max(0, allowance - publishedProducts),
    maxImages: plan?.imageAllowance ?? 0,
  }
}

function readRentalSessionToken(request: Request): string | null {
  const cookie = request.get('cookie')?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${rentalCookieName}=`))
  const value = cookie?.slice(rentalCookieName.length + 1)
  return value && /^[A-Za-z0-9_-]{40,100}$/.test(value) ? value : null
}

function setRentalSessionCookie(token: string, expiresAt: Date) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
  return `${rentalCookieName}=${token}; Path=/api/v1/marketplace/rental-seller; HttpOnly; SameSite=Strict; Expires=${expiresAt.toUTCString()}${secure}`
}

async function loadRentalSeller(request: Request): Promise<MarketplaceSellerSession | null> {
  if (!database) return null
  const token = readRentalSessionToken(request)
  if (!token) return null
  const [seller] = await database.select({
    id: marketplaceSellerAccounts.id,
    email: marketplaceSellerAccounts.email,
    sellerId: marketplaceSellers.id,
    name: marketplaceSellers.name,
    phone: marketplaceSellers.phone,
    whatsapp: marketplaceSellers.whatsapp,
    countyCode: marketplaceCounties.code,
    county: marketplaceCounties.name,
    subcounty: marketplaceSellers.subcounty,
    town: marketplaceSellers.town,
    area: marketplaceSellers.area,
  }).from(marketplaceSellerSessions)
    .innerJoin(marketplaceSellerAccounts, eq(marketplaceSellerSessions.sellerAccountId, marketplaceSellerAccounts.id))
    .innerJoin(marketplaceSellers, eq(marketplaceSellers.accountId, marketplaceSellerAccounts.id))
    .innerJoin(marketplaceCounties, eq(marketplaceSellers.countyId, marketplaceCounties.id))
    .where(and(eq(marketplaceSellerSessions.tokenHash, rentalTokenHash(token)), gt(marketplaceSellerSessions.expiresAt, new Date()), eq(marketplaceSellerAccounts.status, 'active')))
    .orderBy(desc(marketplaceSellers.createdAt)).limit(1)
  return seller ?? null
}

function rentalContext(response: Response): RentalContext {
  return response.locals.rentalSellerContext as RentalContext
}

function requireRentalSeller(request: Request, response: Response, next: NextFunction) {
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Rental seller services are temporarily unavailable.' } })
    return
  }
  loadRentalSeller(request).then(async (seller) => {
    if (!seller) {
      response.status(401).json({ error: { code: 'RENTAL_SELLER_UNAUTHENTICATED', message: 'Sign in to your rental seller account.' } })
      return
    }
    const context = await getRentalContext(seller.id)
    if (!context) {
      response.status(403).json({ error: { code: 'ACTIVE_RENTAL_SHOP_REQUIRED', message: 'Your rental shop is not active or your subscription has expired.' } })
      return
    }
    response.locals.marketplaceSeller = seller
    response.locals.rentalSellerContext = context
    next()
  }).catch(next)
}

function unavailable(response: Response) {
  response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Rental seller services are temporarily unavailable.' } })
}

const rentalLoginSchema = z.object({ email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()), password: z.string().min(1).max(128) }).strict()
rentalSellerRouter.post('/login', rentalLoginLimiter, async (request, response, next) => {
  const parsed = rentalLoginSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_RENTAL_SELLER_LOGIN', message: 'Enter a valid email address and password.' } })
  if (!database) return unavailable(response)
  try {
    const [account] = await database.select({ id: marketplaceSellerAccounts.id, passwordHash: marketplaceSellerAccounts.passwordHash, status: marketplaceSellerAccounts.status, emailVerifiedAt: marketplaceSellerAccounts.emailVerifiedAt })
      .from(marketplaceSellerAccounts).where(eq(marketplaceSellerAccounts.email, parsed.data.email)).limit(1)
    const validPassword = account ? await bcrypt.compare(parsed.data.password, account.passwordHash) : false
    if (!account || !validPassword) return response.status(401).json({ error: { code: 'RENTAL_SELLER_INVALID_LOGIN', message: 'Email or password is incorrect.' } })
    if (account.status !== 'active' || !account.emailVerifiedAt) return response.status(403).json({ error: { code: 'RENTAL_SELLER_ACCOUNT_NOT_ACTIVE', message: 'Verify your rental seller account before signing in.' } })
    const context = await getRentalContext(account.id)
    if (!context) return response.status(403).json({ error: { code: 'RENTAL_PUBLIC_SHOP_REQUIRED', message: 'An active rental shop is required before signing in.' } })
    const token = randomBytes(32).toString('base64url')
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    await database.transaction(async (transaction) => {
      await transaction.delete(marketplaceSellerSessions).where(eq(marketplaceSellerSessions.sellerAccountId, account.id))
      await transaction.insert(marketplaceSellerSessions).values({ sellerAccountId: account.id, tokenHash: rentalTokenHash(token), expiresAt })
    })
    response.setHeader('Set-Cookie', setRentalSessionCookie(token, expiresAt))
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: { signedIn: true, accountType: 'rental_seller', expiresAt: expiresAt.toISOString() } })
  } catch (error) { next(error) }
})

rentalSellerRouter.get('/session', requireRentalSeller, (_request, response) => {
  response.setHeader('Cache-Control', 'no-store')
  response.json({ data: currentSeller(response) })
})

rentalSellerRouter.patch('/profile', requireRentalSeller, async (request, response, next) => {
  const parsed = z.object({
    name: z.string().trim().min(2).max(120),
    phone: z.string().trim().max(24),
    whatsapp: z.string().trim().max(24).optional().or(z.literal('')),
    countyCode: z.string().regex(/^\d{3}$/),
    subcounty: z.string().trim().min(2).max(100),
    town: z.string().trim().min(2).max(100),
    area: z.string().trim().max(120).optional(),
  }).strict().safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_RENTAL_SELLER_PROFILE', message: 'Check your rental seller profile details and try again.' } })
  if (!database) return unavailable(response)
  try {
    const seller = currentSeller(response)
    const [county] = await database.select({ id: marketplaceCounties.id }).from(marketplaceCounties)
      .where(and(eq(marketplaceCounties.code, parsed.data.countyCode), eq(marketplaceCounties.active, true))).limit(1)
    if (!county) return response.status(400).json({ error: { code: 'INVALID_RENTAL_SELLER_LOCATION', message: 'Choose an active county.' } })
    const [updated] = await database.transaction(async (transaction) => {
      const rows = await transaction.update(marketplaceSellers).set({
        name: parsed.data.name,
        phone: normalizeKenyanPhone(parsed.data.phone),
        whatsapp: parsed.data.whatsapp ? normalizeKenyanPhone(parsed.data.whatsapp) : null,
        countyId: county.id,
        subcounty: parsed.data.subcounty,
        town: parsed.data.town,
        area: parsed.data.area || null,
      }).where(and(eq(marketplaceSellers.id, seller.sellerId), eq(marketplaceSellers.accountId, seller.id))).returning({ id: marketplaceSellers.id })
      if (rows[0]) await transaction.insert(marketplaceAuditLogs).values({ action: 'rental_seller.profile.updated', resourceType: 'marketplace_seller_account', resourceId: seller.id })
      return rows
    })
    if (!updated) return response.status(404).json({ error: { code: 'RENTAL_SELLER_PROFILE_NOT_FOUND', message: 'Rental seller profile could not be found.' } })
    response.json({ data: { updated: true } })
  } catch (error) { next(error) }
})

rentalSellerRouter.post('/logout', async (request, response, next) => {
  const token = readRentalSessionToken(request)
  try {
    if (token && database) await database.delete(marketplaceSellerSessions).where(eq(marketplaceSellerSessions.tokenHash, rentalTokenHash(token)))
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : ''
    response.setHeader('Set-Cookie', `${rentalCookieName}=; Path=/api/v1/marketplace/rental-seller; HttpOnly; SameSite=Strict; Max-Age=0${secure}`)
    response.json({ data: { signedOut: true } })
  } catch (error) { next(error) }
})

rentalSellerRouter.patch('/password', requireRentalSeller, async (request, response, next) => {
  const parsed = z.object({ currentPassword: z.string().min(1).max(128), password: z.string().min(12).max(128), confirmPassword: z.string().min(12).max(128) })
    .strict().refine((value) => value.password === value.confirmPassword, { path: ['confirmPassword'], message: 'Passwords do not match.' }).safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_RENTAL_SELLER_PASSWORD', message: 'Check the password fields and try again.' } })
  if (!database) return unavailable(response)
  try {
    const seller = currentSeller(response)
    const [account] = await database.select({ passwordHash: marketplaceSellerAccounts.passwordHash }).from(marketplaceSellerAccounts).where(eq(marketplaceSellerAccounts.id, seller.id)).limit(1)
    if (!account || !await bcrypt.compare(parsed.data.currentPassword, account.passwordHash)) return response.status(401).json({ error: { code: 'RENTAL_SELLER_PASSWORD_MISMATCH', message: 'Current password is incorrect.' } })
    const token = readRentalSessionToken(request)
    if (!token) return response.status(401).json({ error: { code: 'RENTAL_SELLER_UNAUTHENTICATED', message: 'Sign in to update your password.' } })
    const passwordHash = await bcrypt.hash(parsed.data.password, 12)
    await database.transaction(async (transaction) => {
      await transaction.update(marketplaceSellerAccounts).set({ passwordHash, updatedAt: new Date() }).where(eq(marketplaceSellerAccounts.id, seller.id))
      await transaction.delete(marketplaceSellerSessions).where(and(eq(marketplaceSellerSessions.sellerAccountId, seller.id), ne(marketplaceSellerSessions.tokenHash, rentalTokenHash(token))))
      await transaction.insert(marketplaceAuditLogs).values({ action: 'rental_seller.password_changed', resourceType: 'marketplace_seller_account', resourceId: seller.id })
    })
    response.json({ data: { updated: true, otherSessionsRevoked: true } })
  } catch (error) { next(error) }
})

rentalSellerRouter.get('/dashboard', requireRentalSeller, async (_request, response, next) => {
  if (!database) return unavailable(response)
  try {
    const context = rentalContext(response)
    const seller = currentSeller(response)
    const [invoices, payments, productStates, productViews, recentMaintenance, shop] = await Promise.all([
      database.select({ status: marketplaceRentalInvoices.status, balanceKes: marketplaceRentalInvoices.balanceKes, dueAt: marketplaceRentalInvoices.dueAt, period: marketplaceRentalInvoices.billingPeriod })
        .from(marketplaceRentalInvoices).where(eq(marketplaceRentalInvoices.tenancyId, context.tenancyId)).orderBy(desc(marketplaceRentalInvoices.dueAt)).limit(12),
      database.select({ paymentReference: marketplaceRentalPayments.paymentReference, amountKes: marketplaceRentalPayments.amountKes, status: marketplaceRentalPayments.status, createdAt: marketplaceRentalPayments.createdAt })
        .from(marketplaceRentalPayments).where(eq(marketplaceRentalPayments.tenancyId, context.tenancyId)).orderBy(desc(marketplaceRentalPayments.createdAt)).limit(5),
      database.select({ status: marketplaceProducts.status, total: count() }).from(marketplaceProducts)
        .innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
        .innerJoin(marketplaceShops, eq(marketplaceProducts.shopId, marketplaceShops.id))
        .where(and(eq(marketplaceSellers.accountId, seller.id), eq(marketplaceShops.sellerAccountId, seller.id))).groupBy(marketplaceProducts.status),
      database.select({ total: count() }).from(marketplaceProductViews)
        .innerJoin(marketplaceProducts, eq(marketplaceProductViews.productId, marketplaceProducts.id))
        .innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
        .innerJoin(marketplaceShops, eq(marketplaceProducts.shopId, marketplaceShops.id))
        .where(and(eq(marketplaceSellers.accountId, seller.id), eq(marketplaceShops.sellerAccountId, seller.id))),
      database.select({ id: marketplaceRentalMaintenance.id, requestReference: marketplaceRentalMaintenance.requestReference, status: marketplaceRentalMaintenance.status, priority: marketplaceRentalMaintenance.priority, createdAt: marketplaceRentalMaintenance.createdAt })
        .from(marketplaceRentalMaintenance).where(and(eq(marketplaceRentalMaintenance.unitId, context.unitId), eq(marketplaceRentalMaintenance.sellerAccountId, seller.id))).orderBy(desc(marketplaceRentalMaintenance.createdAt)).limit(5),
      database.select({ id: marketplaceShops.id, name: marketplaceShops.name, slug: marketplaceShops.slug, status: marketplaceShops.status }).from(marketplaceShops).where(eq(marketplaceShops.sellerAccountId, seller.id)).limit(1),
    ])
    const outstandingBalanceKes = invoices.reduce((total, invoice) => total + (['pending', 'partially_paid', 'overdue'].includes(invoice.status) ? Number(invoice.balanceKes) : 0), 0)
    const nextInvoice = invoices.filter((invoice) => ['pending', 'partially_paid', 'overdue'].includes(invoice.status)).sort((left, right) => left.dueAt.getTime() - right.dueAt.getTime())[0]
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: {
      shop: { id: context.unitId, number: context.unitNumber, name: context.unitName, status: context.unitStatus, publicShop: shop[0] ?? null },
      tenancy: { reference: context.tenancyReference, status: context.tenancyStatus, startsAt: context.startsAt, endsAt: context.endsAt, monthlyRentKes: context.monthlyRentKes, securityDepositKes: context.securityDepositKes },
      products: {
        total: productStates.reduce((total, row) => total + Number(row.total), 0),
        active: Number(productStates.find((row) => row.status === 'published')?.total ?? 0),
        pendingApproval: productStates.filter((row) => isRentalProductPendingApproval(row.status)).reduce((total, row) => total + Number(row.total), 0),
        drafts: Number(productStates.find((row) => row.status === 'draft')?.total ?? 0),
        unavailable: productStates.filter((row) => ['suspended', 'expired', 'sold'].includes(row.status)).reduce((total, row) => total + Number(row.total), 0),
        views: Number(productViews[0]?.total ?? 0),
      },
      rent: { outstandingBalanceKes, nextDueAt: nextInvoice?.dueAt ?? null, nextBillingPeriod: nextInvoice?.period ?? null },
      invoices,
      recentPayments: payments,
      recentMaintenance,
    } })
  } catch (error) { next(error) }
})

rentalSellerRouter.get('/shop', requireRentalSeller, async (_request, response, next) => {
  if (!database) return unavailable(response)
  try {
    const context = rentalContext(response)
    const seller = currentSeller(response)
    const [profile] = await database.select({ id: marketplaceShops.id, name: marketplaceShops.name, slug: marketplaceShops.slug, description: marketplaceShops.description, status: marketplaceShops.status, logoUrl: marketplaceShops.logoUrl, coverUrl: marketplaceShops.coverUrl, category: marketplaceShops.category, mpesaTillNumber: marketplaceShops.mpesaTillNumber, deliveryLocations: marketplaceShops.deliveryLocations })
      .from(marketplaceShops).where(eq(marketplaceShops.sellerAccountId, seller.id)).limit(1)
    let deliveryLocations: string[] = []
    try { const parsedLocations = JSON.parse(profile?.deliveryLocations || '[]'); deliveryLocations = Array.isArray(parsedLocations) ? parsedLocations : [] } catch { deliveryLocations = [] }
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: {
      physicalShop: { id: context.unitId, number: context.unitNumber, name: context.unitName, building: context.building, market: context.market, town: context.town, location: context.exactLocation, floor: context.floor, sizeSqm: context.sizeSqm, photographs: context.photographs },
      profile: profile ? { ...profile, deliveryLocations, whatsapp: seller.whatsapp } : null,
      tenancy: { reference: context.tenancyReference, status: context.tenancyStatus, startsAt: context.startsAt, endsAt: context.endsAt, monthlyRentKes: context.monthlyRentKes, securityDepositKes: context.securityDepositKes },
    } })
  } catch (error) { next(error) }
})

const profileImageSchema = z.string().url().max(2048).nullable().refine((value) => value === null || isShareableMarketplaceImageUrl(value))
const profileSchema = z.object({
  name: z.string().trim().min(2).max(160),
  description: z.string().trim().max(4000).nullable(),
  category: z.string().trim().max(120).nullable(),
  logoUrl: profileImageSchema,
  coverUrl: profileImageSchema,
  mpesaTillNumber: z.string().trim().nullable().refine((value) => value === null || /^\d{5,20}$/.test(value), { message: 'Enter a valid 5 to 20 digit M-Pesa Till number.' }),
  deliveryLocations: z.array(z.string().trim().min(2).max(160)).max(30).optional().default([]),
  whatsapp: z.string().trim().max(24).optional().or(z.literal('')).nullable(),
}).strict()

rentalSellerRouter.patch('/shop/profile', requireRentalSeller, async (request, response, next) => {
  const parsed = profileSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_RENTAL_SHOP_PROFILE', message: 'Check the shop profile fields and try again.' } })
  if (!database) return unavailable(response)
  try {
    const seller = currentSeller(response)
    const { mpesaTillNumber, deliveryLocations, whatsapp, ...shopProfile } = parsed.data
    const [profile] = await database.transaction(async (transaction) => {
      const updated = await transaction.update(marketplaceShops).set({ ...shopProfile, mpesaTillNumber: mpesaTillNumber || null, deliveryLocations: JSON.stringify(deliveryLocations), updatedAt: new Date() })
        .where(eq(marketplaceShops.sellerAccountId, seller.id)).returning({ id: marketplaceShops.id })
      if (updated[0] && whatsapp !== undefined) {
        await transaction.update(marketplaceSellers).set({ whatsapp: whatsapp ? normalizeKenyanPhone(whatsapp) : null })
          .where(and(eq(marketplaceSellers.accountId, seller.id), eq(marketplaceSellers.id, seller.sellerId)))
      }
      return updated
    })
    if (!profile) return response.status(404).json({ error: { code: 'RENTAL_SHOP_PROFILE_NOT_FOUND', message: 'The assigned public shop profile is unavailable.' } })
    await database.insert(marketplaceAuditLogs).values({ action: 'rental_seller.shop_profile_updated', resourceType: 'marketplace_shop', resourceId: profile.id, metadata: { sellerAccountId: seller.id } })
    response.json({ data: { updated: true } })
  } catch (error) { next(error) }
})

rentalSellerRouter.post('/shop/profile/images/:slot', rentalShopProfileImageLimiter, rentalShopProfileImageBody, requireRentalSeller, async (request, response, next) => {
  const slot = z.enum(['logo', 'cover']).safeParse(request.params.slot)
  if (!slot.success || !Buffer.isBuffer(request.body)) return response.status(400).json({ error: { code: 'INVALID_SHOP_PROFILE_IMAGE', message: 'Choose a JPEG, PNG or WebP image for the shop profile.' } })
  if (!database) return unavailable(response)
  try {
    const seller = currentSeller(response)
    const [shop] = await database.select({ id: marketplaceShops.id }).from(marketplaceShops)
      .where(eq(marketplaceShops.sellerAccountId, seller.id)).limit(1)
    if (!shop) return response.status(404).json({ error: { code: 'RENTAL_SHOP_PROFILE_NOT_FOUND', message: 'The assigned public shop profile is unavailable.' } })
    const uploaded = await uploadMarketplaceImage({ buffer: request.body, reference: shop.id, order: slot.data === 'logo' ? 0 : 1, folder: 'marketplace/shop-profiles' })
    const [updated] = await database.update(marketplaceShops).set({
      ...(slot.data === 'logo' ? { logoUrl: uploaded.imageUrl } : { coverUrl: uploaded.imageUrl }),
      updatedAt: new Date(),
    }).where(eq(marketplaceShops.id, shop.id)).returning({ id: marketplaceShops.id })
    if (!updated) return response.status(404).json({ error: { code: 'RENTAL_SHOP_PROFILE_NOT_FOUND', message: 'The assigned public shop profile is unavailable.' } })
    await database.insert(marketplaceAuditLogs).values({ action: 'rental_seller.shop_profile_image_uploaded', resourceType: 'marketplace_shop', resourceId: shop.id, metadata: { sellerAccountId: seller.id, slot: slot.data } })
    response.status(201).json({ data: { imageUrl: uploaded.imageUrl } })
  } catch (error) {
    if (error instanceof Error && /valid JPEG/.test(error.message)) return response.status(400).json({ error: { code: 'INVALID_SHOP_PROFILE_IMAGE', message: error.message } })
    if (error instanceof Error && /persistent image storage is not configured/.test(error.message)) {
      const readiness = getMarketplaceImageStorageReadiness()
      return response.status(503).json({ error: { code: 'IMAGE_STORAGE_UNAVAILABLE', message: 'Shop image storage is not configured. Contact marketplace support.', missingVariables: readiness.missingVariables } })
    }
    if (error instanceof MarketplaceImageStorageError) return response.status(502).json({ error: { code: 'IMAGE_STORAGE_FAILED', message: 'The shop image could not be stored. Please try again.' } })
    next(error)
  }
})

rentalSellerRouter.get('/invoices', requireRentalSeller, async (_request, response, next) => {
  if (!database) return unavailable(response)
  try {
    const context = rentalContext(response)
    const rows = await database.select({ id: marketplaceRentalInvoices.id, invoiceReference: marketplaceRentalInvoices.invoiceReference, billingPeriod: marketplaceRentalInvoices.billingPeriod, dueAt: marketplaceRentalInvoices.dueAt, amountKes: marketplaceRentalInvoices.amountKes, paidKes: marketplaceRentalInvoices.paidKes, balanceKes: marketplaceRentalInvoices.balanceKes, status: marketplaceRentalInvoices.status, createdAt: marketplaceRentalInvoices.createdAt })
      .from(marketplaceRentalInvoices).where(eq(marketplaceRentalInvoices.tenancyId, context.tenancyId)).orderBy(desc(marketplaceRentalInvoices.dueAt)).limit(100)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: rows })
  } catch (error) { next(error) }
})

rentalSellerRouter.post('/invoices/:id/pay', requireRentalSeller, async (request, response, next) => {
  const id = z.string().uuid().safeParse(request.params.id)
  const input = z.object({ phone: z.string().trim().min(9).max(24) }).strict().safeParse(request.body)
  if (!id.success || !input.success) return response.status(400).json({ error: { code: 'INVALID_RENTAL_PAYMENT', message: 'Choose a valid invoice and phone number.' } })
  if (!database) return unavailable(response)
  try {
    const context = rentalContext(response)
    const seller = currentSeller(response)
    const phone = rentalPaymentPhone(input.data.phone)
    const result = await database.transaction(async (transaction) => {
      const [invoice] = await transaction.select().from(marketplaceRentalInvoices)
        .where(and(eq(marketplaceRentalInvoices.id, id.data), eq(marketplaceRentalInvoices.sellerAccountId, seller.id), eq(marketplaceRentalInvoices.tenancyId, context.tenancyId)))
        .for('update').limit(1)
      if (!invoice) return { kind: 'not-found' as const }
      if (!['pending', 'partially_paid', 'overdue'].includes(invoice.status)) return { kind: 'not-payable' as const }
      const amountKes = Number(invoice.balanceKes)
      const [active] = await transaction.select({ paymentReference: marketplaceRentalPayments.paymentReference, status: marketplaceRentalPayments.status })
        .from(marketplaceRentalPayments)
        .where(and(eq(marketplaceRentalPayments.invoiceId, invoice.id), inArray(marketplaceRentalPayments.status, ['pending'])))
        .orderBy(desc(marketplaceRentalPayments.createdAt)).limit(1)
      if (active) return { kind: 'existing' as const, paymentReference: active.paymentReference, status: active.status, amountKes }
      const paymentReference = rentalPaymentReference()
      const merchantRequestId = createListingReference()
      const [payment] = await transaction.insert(marketplaceRentalPayments).values({
        paymentReference,
        invoiceId: invoice.id,
        tenancyId: invoice.tenancyId,
        sellerAccountId: seller.id,
        amountKes,
        paymentMethod: 'mpesa',
        merchantRequestId,
        phone,
        status: 'pending',
      }).returning({ id: marketplaceRentalPayments.id, paymentReference: marketplaceRentalPayments.paymentReference })
      if (!payment) throw new Error('Rental payment record could not be created.')
      return { kind: 'created' as const, id: payment.id, paymentReference: payment.paymentReference, merchantRequestId, amountKes }
    })
    if (result.kind === 'not-found') return response.status(404).json({ error: { code: 'RENTAL_INVOICE_NOT_FOUND', message: 'The invoice is not available to this rental seller.' } })
    if (result.kind === 'not-payable') return response.status(409).json({ error: { code: 'RENTAL_INVOICE_NOT_PAYABLE', message: 'This invoice is already paid or cancelled.' } })
    if (result.kind === 'existing') return response.json({ data: { paymentReference: result.paymentReference, status: result.status, amountKes: result.amountKes, existing: true } })
    try {
      const stk = await initiateStkPush({ phone, amountKes: result.amountKes, paymentReference: result.paymentReference, description: 'Rental shop payment' })
      await database.update(marketplaceRentalPayments).set({ checkoutRequestId: stk.CheckoutRequestID, merchantRequestId: stk.MerchantRequestID, updatedAt: new Date() }).where(eq(marketplaceRentalPayments.id, result.id))
      response.status(201).json({ data: { paymentReference: result.paymentReference, status: 'pending', amountKes: result.amountKes, existing: false } })
    } catch (error) {
      await database.update(marketplaceRentalPayments).set({ status: 'failed', failureReason: error instanceof DarajaRequestError || error instanceof DarajaUnavailableError ? error.message : 'M-Pesa initiation failed.', updatedAt: new Date() }).where(eq(marketplaceRentalPayments.id, result.id))
      if (error instanceof DarajaUnavailableError) return response.status(503).json({ error: { code: 'PAYMENTS_UNAVAILABLE', message: error.message } })
      return response.status(502).json({ error: { code: 'RENTAL_PAYMENT_PROVIDER_FAILED', message: 'M-Pesa could not initiate this rental payment.' } })
    }
  } catch (error) {
    if (error instanceof Error && /valid Kenyan mobile number/.test(error.message)) return response.status(400).json({ error: { code: 'INVALID_PHONE', message: error.message } })
    next(error)
  }
})

rentalSellerRouter.get('/payments', requireRentalSeller, async (_request, response, next) => {
  if (!database) return unavailable(response)
  try {
    const context = rentalContext(response)
    const rows = await database.select({ paymentReference: marketplaceRentalPayments.paymentReference, invoiceReference: marketplaceRentalInvoices.invoiceReference, billingPeriod: marketplaceRentalInvoices.billingPeriod, amountKes: marketplaceRentalPayments.amountKes, paymentMethod: marketplaceRentalPayments.paymentMethod, transactionCode: marketplaceRentalPayments.transactionCode, status: marketplaceRentalPayments.status, verifiedAt: marketplaceRentalPayments.verifiedAt, receiptUrl: marketplaceRentalPayments.receiptUrl })
      .from(marketplaceRentalPayments).innerJoin(marketplaceRentalInvoices, eq(marketplaceRentalInvoices.id, marketplaceRentalPayments.invoiceId))
      .where(and(eq(marketplaceRentalPayments.tenancyId, context.tenancyId), eq(marketplaceRentalPayments.sellerAccountId, context.sellerAccountId)))
      .orderBy(desc(marketplaceRentalPayments.createdAt)).limit(100)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: rows })
  } catch (error) { next(error) }
})

rentalSellerRouter.get('/tenancy-history', requireRentalSeller, async (_request, response, next) => {
  if (!database) return unavailable(response)
  try {
    const seller = currentSeller(response)
    const rows = await database.select({
      assignmentReference: marketplaceRentalAssignments.assignmentReference,
      assignmentStatus: marketplaceRentalAssignments.status,
      tenancyReference: marketplaceRentalTenancies.tenancyReference,
      tenancyStatus: marketplaceRentalTenancies.status,
      startsAt: marketplaceRentalTenancies.startsAt,
      endsAt: marketplaceRentalTenancies.endsAt,
      monthlyRentKes: marketplaceRentalTenancies.monthlyRentKes,
      unitNumber: marketplaceRentalUnits.unitNumber,
      unitName: marketplaceRentalUnits.name,
    }).from(marketplaceRentalAssignments)
      .innerJoin(marketplaceRentalTenancies, eq(marketplaceRentalTenancies.assignmentId, marketplaceRentalAssignments.id))
      .innerJoin(marketplaceRentalUnits, eq(marketplaceRentalTenancies.unitId, marketplaceRentalUnits.id))
      .where(eq(marketplaceRentalAssignments.sellerAccountId, seller.id))
      .orderBy(desc(marketplaceRentalTenancies.createdAt)).limit(100)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: rows })
  } catch (error) { next(error) }
})

rentalSellerRouter.get('/agreement', requireRentalSeller, async (_request, response) => {
  const context = rentalContext(response)
  response.setHeader('Cache-Control', 'no-store')
  response.json({ data: {
    tenancyReference: context.tenancyReference,
    assignmentReference: context.assignmentReference,
    shopNumber: context.unitNumber,
    shopName: context.unitName,
    startsAt: context.startsAt,
    endsAt: context.endsAt,
    monthlyRentKes: context.monthlyRentKes,
    securityDepositKes: context.securityDepositKes,
    status: context.tenancyStatus,
    documentUrl: context.agreementDocumentUrl,
  } })
})

const maintenanceSchema = z.object({
  description: z.string().trim().min(10).max(4000),
  priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
  photographs: z.array(z.string().url().max(2048).refine(isShareableMarketplaceImageUrl)).max(5).default([]),
}).strict()

rentalSellerRouter.get('/categories', requireRentalSeller, async (_request, response, next) => {
  if (!database) return unavailable(response)
  try {
    const categories = await database.select({ id: marketplaceCategories.id, name: marketplaceCategories.name })
      .from(marketplaceCategories).where(eq(marketplaceCategories.active, true)).orderBy(marketplaceCategories.name)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: categories })
  } catch (error) { next(error) }
})

const createRentalProductSchema = z.object({
  title: z.string().trim().min(5).max(160),
  description: z.string().trim().min(30).max(5000),
  categoryId: z.string().uuid(),
  subcategoryId: z.string().uuid().nullable().optional(),
  condition: z.enum(['new', 'like_new', 'good', 'fair', 'used']),
  priceKes: z.number().int().positive().max(100_000_000),
  negotiable: z.boolean(),
  rentalAvailable: z.boolean().default(false),
  rentalDailyRateKes: z.number().int().positive().max(100_000_000).nullable().optional(),
  rentalAvailableFrom: z.string().datetime().nullable().optional(),
  rentalAvailableTo: z.string().datetime().nullable().optional(),
  specifications: z.record(z.string(), z.union([z.string().trim().max(500), z.number(), z.boolean(), z.array(z.string().trim().max(500)).max(50)])).optional().default({}),
}).strict()

rentalSellerRouter.get('/subscription/plans', requireRentalSeller, async (_request, response, next) => {
  if (!database) return unavailable(response)
  try {
    let plans: any[]
    try {
      plans = await database.select({ id: marketplaceRentalPlans.id, code: marketplaceRentalPlans.code, name: marketplaceRentalPlans.name, description: marketplaceRentalPlans.description, monthlyPriceKes: marketplaceRentalPlans.monthlyPriceKes, annualPriceKes: marketplaceRentalPlans.annualPriceKes, listingAllowance: marketplaceRentalPlans.listingAllowance, imageAllowance: marketplaceRentalPlans.imageAllowance, features: marketplaceRentalPlans.features, freePlan: marketplaceRentalPlans.freePlan, recommended: marketplaceRentalPlans.recommended, gracePeriodDays: marketplaceRentalPlans.gracePeriodDays, sortOrder: marketplaceRentalPlans.sortOrder, active: marketplaceRentalPlans.active }).from(marketplaceRentalPlans).where(eq(marketplaceRentalPlans.active, true)).orderBy(marketplaceRentalPlans.sortOrder, marketplaceRentalPlans.monthlyPriceKes)
      const codes = new Set(plans.map((plan) => String(plan.code).toLowerCase()))
      const defaults = [
        !codes.has('standard') ? { code: 'standard', name: 'Standard', description: 'Perfect for small sellers', monthlyPriceKes: 0, annualPriceKes: 0, listingAllowance: 20, imageAllowance: 8, features: ['Approved shop account','Product listings'], freePlan: true, recommended: false, gracePeriodDays: 0, sortOrder: 0, active: true } : null,
        !codes.has('monthly') ? { code: 'monthly', name: 'Monthly', description: 'Good for growing business', monthlyPriceKes: 500, annualPriceKes: 6000, listingAllowance: 100, imageAllowance: 8, features: ['Advanced rental features','Priority support','Analytics & insights'], freePlan: false, recommended: true, gracePeriodDays: 7, sortOrder: 1, active: true } : null,
        !codes.has('annual') ? { code: 'annual', name: 'Annual', description: 'Best value for long-term growth', monthlyPriceKes: 500, annualPriceKes: 6000, listingAllowance: 500, imageAllowance: 8, features: ['All premium features','Dedicated support','Advanced analytics'], freePlan: false, recommended: false, gracePeriodDays: 14, sortOrder: 2, active: true } : null,
      ].filter(Boolean) as any[]
      if (defaults.length) {
        const created = await database.insert(marketplaceRentalPlans).values(defaults).returning()
        plans = [...plans, ...created]
        plans.sort((left, right) => (left.sortOrder ?? 0) - (right.sortOrder ?? 0))
      }
    } catch {
      plans = await database.select({ id: marketplaceRentalPlans.id, code: marketplaceRentalPlans.code, name: marketplaceRentalPlans.name, monthlyPriceKes: marketplaceRentalPlans.monthlyPriceKes, listingAllowance: marketplaceRentalPlans.listingAllowance, imageAllowance: marketplaceRentalPlans.imageAllowance, features: marketplaceRentalPlans.features, active: marketplaceRentalPlans.active }).from(marketplaceRentalPlans).where(eq(marketplaceRentalPlans.active, true)).orderBy(marketplaceRentalPlans.monthlyPriceKes)
      plans = plans.map((plan) => ({ ...plan, description: null, annualPriceKes: plan.monthlyPriceKes * 12, freePlan: plan.monthlyPriceKes === 0, recommended: false, gracePeriodDays: 0, sortOrder: 0 }))
    }
    response.json({ data: plans })
  } catch (error) { next(error) }
})

rentalSellerRouter.get('/subscription/status', requireRentalSeller, async (_request, response, next) => {
  if (!database) return unavailable(response)
  try {
    const seller = currentSeller(response)
    const entitlement = await getSubscriptionEntitlement(seller.id)
    if (!entitlement) return response.status(404).json({ error: { code: 'RENTAL_SHOP_NOT_FOUND', message: 'Your rental shop could not be found.' } })
    let payments: any[] = []
    try {
      payments = await database.select({ paymentReference: marketplaceShopSubscriptionPayments.paymentReference, amountKes: marketplaceShopSubscriptionPayments.amountKes, billingCycle: marketplaceShopSubscriptionPayments.billingCycle, status: marketplaceShopSubscriptionPayments.status, transactionCode: marketplaceShopSubscriptionPayments.transactionCode, verifiedAt: marketplaceShopSubscriptionPayments.verifiedAt, createdAt: marketplaceShopSubscriptionPayments.createdAt }).from(marketplaceShopSubscriptionPayments).where(eq(marketplaceShopSubscriptionPayments.sellerAccountId, seller.id)).orderBy(desc(marketplaceShopSubscriptionPayments.createdAt)).limit(100)
    } catch { payments = [] }
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: { active: entitlement.active, shop: entitlement.shop, subscription: entitlement.subscription, plan: entitlement.plan, publishedProducts: entitlement.publishedProducts, remainingCapacity: entitlement.remainingCapacity, maxImages: entitlement.maxImages, payments } })
  } catch (error) { next(error) }
})

const subscriptionSelectionSchema = z.object({ planId: z.string().uuid(), billingCycle: z.enum(['monthly', 'annual']).default('monthly'), phone: z.string().trim().max(24).optional() }).strict()

rentalSellerRouter.post('/subscription/select', requireRentalSeller, async (request, response, next) => {
  const parsed = subscriptionSelectionSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_SUBSCRIPTION_SELECTION', message: 'Choose a valid plan and billing cycle.' } })
  if (!database) return unavailable(response)
  try {
    const seller = currentSeller(response)
    const entitlement = await getSubscriptionEntitlement(seller.id)
    if (!entitlement) return response.status(404).json({ error: { code: 'RENTAL_SHOP_NOT_FOUND', message: 'Your rental shop could not be found.' } })
    let plan: any
    try {
      plan = (await database.select({ id: marketplaceRentalPlans.id, name: marketplaceRentalPlans.name, monthlyPriceKes: marketplaceRentalPlans.monthlyPriceKes, annualPriceKes: marketplaceRentalPlans.annualPriceKes, listingAllowance: marketplaceRentalPlans.listingAllowance, imageAllowance: marketplaceRentalPlans.imageAllowance, features: marketplaceRentalPlans.features, freePlan: marketplaceRentalPlans.freePlan, active: marketplaceRentalPlans.active, gracePeriodDays: marketplaceRentalPlans.gracePeriodDays }).from(marketplaceRentalPlans).where(and(eq(marketplaceRentalPlans.id, parsed.data.planId), eq(marketplaceRentalPlans.active, true))).limit(1))[0]
    } catch {
      plan = (await database.select({ id: marketplaceRentalPlans.id, name: marketplaceRentalPlans.name, monthlyPriceKes: marketplaceRentalPlans.monthlyPriceKes, listingAllowance: marketplaceRentalPlans.listingAllowance, imageAllowance: marketplaceRentalPlans.imageAllowance, features: marketplaceRentalPlans.features, active: marketplaceRentalPlans.active }).from(marketplaceRentalPlans).where(and(eq(marketplaceRentalPlans.id, parsed.data.planId), eq(marketplaceRentalPlans.active, true))).limit(1))[0]
      if (plan) plan = { ...plan, annualPriceKes: plan.monthlyPriceKes * 12, freePlan: plan.monthlyPriceKes === 0, gracePeriodDays: 0 }
    }
    if (!plan) return response.status(400).json({ error: { code: 'INVALID_SUBSCRIPTION_PLAN', message: 'Choose an active subscription plan.' } })
    const now = new Date()
    const amountKes = parsed.data.billingCycle === 'annual' ? (plan.annualPriceKes || plan.monthlyPriceKes * 12) : plan.monthlyPriceKes
    let subscriptionId = entitlement.subscription?.id as string | undefined
    await database.transaction(async (transaction) => {
      if (subscriptionId) {
        await transaction.update(marketplaceShopSubscriptions).set({ planId: plan.id, status: 'pending', billingCycle: parsed.data.billingCycle, billingAmountKes: amountKes, startsAt: entitlement.subscription?.startsAt ?? null, expiresAt: entitlement.subscription?.expiresAt ?? null, gracePeriodEndsAt: null, nextRenewalAt: null, updatedAt: now }).where(eq(marketplaceShopSubscriptions.id, subscriptionId))
      } else {
        const [created] = await transaction.insert(marketplaceShopSubscriptions).values({ shopId: entitlement.shop.id, planId: plan.id, status: 'pending', billingCycle: parsed.data.billingCycle, billingAmountKes: amountKes }).returning({ id: marketplaceShopSubscriptions.id })
        subscriptionId = created?.id
      }
    })
    if (!subscriptionId) return response.status(500).json({ error: { code: 'SUBSCRIPTION_CREATE_FAILED', message: 'The subscription could not be created.' } })
    if (plan.freePlan || amountKes === 0) {
      const expiresAt = new Date(now)
      if (parsed.data.billingCycle === 'annual') expiresAt.setUTCFullYear(expiresAt.getUTCFullYear() + 1)
      else expiresAt.setUTCMonth(expiresAt.getUTCMonth() + 1)
      await database.update(marketplaceShopSubscriptions).set({ status: 'active', startsAt: now, expiresAt, nextRenewalAt: expiresAt, billingAmountKes: 0, gracePeriodEndsAt: null, updatedAt: now }).where(eq(marketplaceShopSubscriptions.id, subscriptionId))
      return response.json({ data: { subscriptionId, status: 'active', free: true, amountKes: 0, expiresAt: expiresAt.toISOString() } })
    }
    if (!parsed.data.phone) return response.status(400).json({ error: { code: 'PAYMENT_PHONE_REQUIRED', message: 'Enter the M-Pesa phone number to pay for this subscription.' } })
    let phone: string
    try { phone = rentalPaymentPhone(parsed.data.phone) } catch (error) { return response.status(400).json({ error: { code: 'INVALID_PHONE', message: (error as Error).message } }) }
    let existingPayment: any = null
    try {
      existingPayment = (await database.select({ paymentReference: marketplaceShopSubscriptionPayments.paymentReference, status: marketplaceShopSubscriptionPayments.status }).from(marketplaceShopSubscriptionPayments).where(and(eq(marketplaceShopSubscriptionPayments.subscriptionId, subscriptionId), eq(marketplaceShopSubscriptionPayments.planId, plan.id), eq(marketplaceShopSubscriptionPayments.billingCycle, parsed.data.billingCycle), eq(marketplaceShopSubscriptionPayments.status, 'pending'))).orderBy(desc(marketplaceShopSubscriptionPayments.createdAt)).limit(1))[0]
    } catch { existingPayment = null }
    if (existingPayment) return response.json({ data: { subscriptionId, paymentReference: existingPayment.paymentReference, status: existingPayment.status, amountKes, existing: true } })
    const paymentReference = `MS-${randomBytes(8).toString('hex').toUpperCase()}`
    let paymentId: string
    try {
      const [payment] = await database.insert(marketplaceShopSubscriptionPayments).values({ paymentReference, subscriptionId, shopId: entitlement.shop.id, sellerAccountId: seller.id, planId: plan.id, billingCycle: parsed.data.billingCycle, amountKes, phone, status: 'pending' }).returning({ id: marketplaceShopSubscriptionPayments.id })
      if (!payment) throw new Error('Subscription payment record was not created.')
      paymentId = payment.id
    } catch {
      return response.status(503).json({ error: { code: 'SUBSCRIPTION_PAYMENT_UNAVAILABLE', message: 'Subscription payment records are unavailable until the subscription migration is applied.' } })
    }
    try {
      const stk = await initiateStkPush({ phone, amountKes, paymentReference, description: 'MATRIX rental subscription' })
      await database.update(marketplaceShopSubscriptionPayments).set({ checkoutRequestId: stk.CheckoutRequestID, merchantRequestId: stk.MerchantRequestID, updatedAt: new Date() }).where(eq(marketplaceShopSubscriptionPayments.id, paymentId))
      response.status(201).json({ data: { subscriptionId, paymentReference, status: 'pending', amountKes, existing: false } })
    } catch (error) {
      await database.update(marketplaceShopSubscriptionPayments).set({ status: 'failed', failureReason: error instanceof DarajaRequestError || error instanceof DarajaUnavailableError ? error.message : 'M-Pesa initiation failed.', updatedAt: new Date() }).where(eq(marketplaceShopSubscriptionPayments.id, paymentId))
      if (error instanceof DarajaUnavailableError) return response.status(503).json({ error: { code: 'PAYMENTS_UNAVAILABLE', message: error.message } })
      return response.status(502).json({ error: { code: 'SUBSCRIPTION_PAYMENT_FAILED', message: 'M-Pesa could not initiate the subscription payment.' } })
    }
  } catch (error) { next(error) }
})

rentalSellerRouter.get('/subscription/payments/:reference/status', requireRentalSeller, async (request, response, next) => {
  const reference = z.string().regex(/^MS-[A-F0-9]{16}$/).safeParse(request.params.reference)
  if (!reference.success) return response.status(400).json({ error: { code: 'INVALID_SUBSCRIPTION_PAYMENT', message: 'The payment reference is invalid.' } })
  if (!database) return unavailable(response)
  try {
    const seller = currentSeller(response)
    const [payment] = await database.select({ paymentReference: marketplaceShopSubscriptionPayments.paymentReference, status: marketplaceShopSubscriptionPayments.status, amountKes: marketplaceShopSubscriptionPayments.amountKes, transactionCode: marketplaceShopSubscriptionPayments.transactionCode, verifiedAt: marketplaceShopSubscriptionPayments.verifiedAt }).from(marketplaceShopSubscriptionPayments).where(and(eq(marketplaceShopSubscriptionPayments.paymentReference, reference.data), eq(marketplaceShopSubscriptionPayments.sellerAccountId, seller.id))).limit(1)
    if (!payment) return response.status(404).json({ error: { code: 'SUBSCRIPTION_PAYMENT_NOT_FOUND', message: 'The subscription payment could not be found.' } })
    const entitlement = await getSubscriptionEntitlement(seller.id)
    response.json({ data: { ...payment, subscriptionActive: entitlement?.active ?? false, listingAllowance: entitlement?.plan?.listingAllowance ?? 0 } })
  } catch (error) { next(error) }
})

rentalSellerRouter.post('/subscription/cancel-renewal', requireRentalSeller, async (_request, response, next) => {
  if (!database) return unavailable(response)
  try {
    const seller = currentSeller(response)
    const entitlement = await getSubscriptionEntitlement(seller.id)
    if (!entitlement?.subscription) return response.status(404).json({ error: { code: 'SUBSCRIPTION_NOT_FOUND', message: 'No subscription record exists.' } })
    await database.update(marketplaceShopSubscriptions).set({ autoRenew: false, cancelRenewalAt: new Date(), updatedAt: new Date() }).where(eq(marketplaceShopSubscriptions.id, entitlement.subscription.id))
    response.json({ data: { cancelled: true } })
  } catch (error) { next(error) }
})

rentalSellerRouter.post('/products', requireRentalSeller, async (request, response, next) => {
  const parsed = createRentalProductSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_RENTAL_PRODUCT', message: 'Check the product details and try again.' } })
  if (!database) return unavailable(response)
  try {
    const seller = currentSeller(response)
    const [shop] = await database.select({ id: marketplaceShops.id, mpesaTillNumber: marketplaceShops.mpesaTillNumber, deliveryLocations: marketplaceShops.deliveryLocations }).from(marketplaceShops)
      .where(and(eq(marketplaceShops.sellerAccountId, seller.id), eq(marketplaceShops.status, 'active'))).limit(1)
    if (!shop) return response.status(409).json({ error: { code: 'RENTAL_PUBLIC_SHOP_REQUIRED', message: 'An active rental shop profile is required to add products.' } })
    if (!shop.mpesaTillNumber) return response.status(409).json({ error: { code: 'RENTAL_PAYMENT_TILL_REQUIRED', message: 'Add your M-Pesa Till number in the shop profile before posting products.' } })
    let deliveryLocations: string[] = []
    try { const parsedLocations = JSON.parse(shop.deliveryLocations || '[]'); deliveryLocations = Array.isArray(parsedLocations) ? parsedLocations : [] } catch { deliveryLocations = [] }
    if (!deliveryLocations.length) return response.status(409).json({ error: { code: 'RENTAL_DELIVERY_LOCATIONS_REQUIRED', message: 'Add at least one delivery or collection location in the shop profile before posting products.' } })
    const entitlement = await getSubscriptionEntitlement(seller.id)
    if (!entitlement?.active) return response.status(402).json({ error: { code: 'SUBSCRIPTION_REQUIRED', message: 'Select an active subscription plan before publishing products.' } })
    if (!rentalSubscriptionAllowsPublish(entitlement.subscription?.status ?? null, entitlement.subscription?.expiresAt ?? null, entitlement.plan?.listingAllowance ?? 0, entitlement.publishedProducts)) return response.status(402).json({ error: { code: 'SUBSCRIPTION_PRODUCT_LIMIT', message: 'You have reached the maximum number of active products allowed by your current plan. Upgrade your subscription to publish more products.' } })
    if (entitlement.remainingCapacity <= 0) return response.status(402).json({ error: { code: 'SUBSCRIPTION_PRODUCT_LIMIT', message: 'You have reached the maximum number of active products allowed by your current plan. Upgrade your subscription to publish more products.' } })
    const [category] = await database.select({ id: marketplaceCategories.id }).from(marketplaceCategories)
      .where(and(eq(marketplaceCategories.id, parsed.data.categoryId), eq(marketplaceCategories.active, true))).limit(1)
    if (!category) return response.status(400).json({ error: { code: 'INVALID_LISTING_CATEGORY', message: 'Choose an active category.' } })
    const reference = createListingReference()
    const now = new Date()
    const expiresAt = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000)
    const [product] = await database.transaction(async (transaction) => {
      const rows = await transaction.insert(marketplaceProducts).values({
        reference,
        slug: createListingSlug(parsed.data.title, reference),
        title: parsed.data.title,
        description: parsed.data.description,
        categoryId: parsed.data.categoryId,
        subcategoryId: parsed.data.subcategoryId ?? null,
        condition: parsed.data.condition,
        priceKes: parsed.data.priceKes,
        negotiable: parsed.data.negotiable,
        rentalAvailable: parsed.data.rentalAvailable,
        rentalDailyRateKes: parsed.data.rentalAvailable ? (parsed.data.rentalDailyRateKes ?? parsed.data.priceKes) : null,
        rentalAvailableFrom: parsed.data.rentalAvailable && parsed.data.rentalAvailableFrom ? new Date(parsed.data.rentalAvailableFrom) : null,
        rentalAvailableTo: parsed.data.rentalAvailable && parsed.data.rentalAvailableTo ? new Date(parsed.data.rentalAvailableTo) : null,
        sellerId: seller.sellerId,
        shopId: shop.id,
        status: rentalProductSubmissionStatus,
        publishedAt: now,
        expiresAt,
      }).returning({ reference: marketplaceProducts.reference, slug: marketplaceProducts.slug })
      if (rows[0]) await transaction.insert(marketplaceAuditLogs).values({ action: 'rental_seller.product_created', resourceType: 'marketplace_product', resourceId: rows[0].reference, metadata: { sellerAccountId: seller.id, shopId: shop.id } })
      return rows
    })
    if (!product) return response.status(500).json({ error: { code: 'RENTAL_PRODUCT_CREATE_FAILED', message: 'The product could not be added to your rental shop.' } })
    response.status(201).json({ data: { created: true, reference: product.reference, slug: product.slug } })
  } catch (error) { next(error) }
})

rentalSellerRouter.post('/products/:reference/images', rentalProductImageBody, requireRentalSeller, async (request, response, next) => {
  const reference = productReferenceSchema.safeParse(request.params.reference)
  if (!reference.success) return response.status(400).json({ error: { code: 'INVALID_RENTAL_PRODUCT', message: 'The product reference is invalid.' } })
  if (!database) return unavailable(response)
  if (!Buffer.isBuffer(request.body)) return response.status(400).json({ error: { code: 'INVALID_IMAGE_BODY', message: 'Send a JPEG, PNG or WebP image file.' } })
  try {
    const seller = currentSeller(response)
    const [product] = await database.select({ id: marketplaceProducts.id }).from(marketplaceProducts)
      .innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
      .innerJoin(marketplaceShops, eq(marketplaceProducts.shopId, marketplaceShops.id))
      .where(and(eq(marketplaceProducts.reference, reference.data), eq(marketplaceSellers.accountId, seller.id), eq(marketplaceShops.sellerAccountId, seller.id))).limit(1)
    if (!product) return response.status(404).json({ error: { code: 'RENTAL_PRODUCT_NOT_FOUND', message: 'The product is not part of your assigned shop.' } })
    const existing = await database.select({ id: marketplaceProductImages.id }).from(marketplaceProductImages).where(eq(marketplaceProductImages.productId, product.id))
    const entitlement = await getSubscriptionEntitlement(seller.id)
    const imageLimit = entitlement?.maxImages || 8
    if (existing.length >= imageLimit) return response.status(413).json({ error: { code: 'RENTAL_IMAGE_LIMIT_REACHED', message: `This product can have at most ${imageLimit} images.` } })
    const uploaded = await uploadMarketplaceImage({ buffer: request.body, reference: reference.data, order: existing.length })
    const makePrimary = request.get('x-primary-image') === 'true' || existing.length === 0
    await database.transaction(async (transaction) => {
      if (makePrimary) await transaction.update(marketplaceProductImages).set({ isPrimary: false }).where(eq(marketplaceProductImages.productId, product.id))
      await transaction.insert(marketplaceProductImages).values({ productId: product.id, storageKey: uploaded.storageKey, imageUrl: uploaded.imageUrl, contentType: uploaded.contentType, byteSize: uploaded.byteSize, width: uploaded.width, height: uploaded.height, isPrimary: makePrimary, sortOrder: existing.length })
    })
    response.status(201).json({ data: { imageUrl: uploaded.imageUrl, isPrimary: makePrimary } })
  } catch (error) { next(error) }
})

rentalSellerRouter.get('/rental-requests', requireRentalSeller, async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'RENTAL_REQUESTS_UNAVAILABLE', message: 'Rental requests are temporarily unavailable.' } })
  try {
    const context = request.res?.locals.rentalSellerContext as RentalContext | undefined
    if (!context?.assignmentId) return response.status(403).json({ error: { code: 'SHOP_ASSIGNMENT_REQUIRED', message: 'An assigned shop is required.' } })
    const [shop] = await database.select({ id: marketplaceShops.id }).from(marketplaceShops).where(eq(marketplaceShops.sellerAccountId, context.sellerAccountId)).limit(1)
    if (!shop) return response.status(403).json({ error: { code: 'SHOP_ASSIGNMENT_REQUIRED', message: 'A public shop must be linked to this account.' } })
    const rows = await database.select({
      id: marketplaceProductRentalRequests.id,
      reference: marketplaceProductRentalRequests.reference,
      productId: marketplaceProductRentalRequests.productId,
      customerName: marketplaceProductRentalRequests.customerName,
      customerPhone: marketplaceProductRentalRequests.customerPhone,
      customerEmail: marketplaceProductRentalRequests.customerEmail,
      county: marketplaceProductRentalRequests.county,
      town: marketplaceProductRentalRequests.town,
      area: marketplaceProductRentalRequests.area,
      startAt: marketplaceProductRentalRequests.startAt,
      endAt: marketplaceProductRentalRequests.endAt,
      quantity: marketplaceProductRentalRequests.quantity,
      dailyRateKes: marketplaceProductRentalRequests.dailyRateKes,
      estimatedTotalKes: marketplaceProductRentalRequests.estimatedTotalKes,
      notes: marketplaceProductRentalRequests.notes,
      status: marketplaceProductRentalRequests.status,
      sellerResponse: marketplaceProductRentalRequests.sellerResponse,
      createdAt: marketplaceProductRentalRequests.createdAt,
      productTitle: marketplaceProducts.title,
      productSlug: marketplaceProducts.slug,
    }).from(marketplaceProductRentalRequests)
      .innerJoin(marketplaceProducts, eq(marketplaceProducts.id, marketplaceProductRentalRequests.productId))
      .where(eq(marketplaceProductRentalRequests.shopId, shop.id))
      .orderBy(desc(marketplaceProductRentalRequests.createdAt))
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: rows })
  } catch (error) { next(error) }
})

const rentalRequestStatusSchema = z.object({ status: z.enum(['accepted', 'declined', 'cancelled', 'completed']), response: z.string().trim().max(2000).optional() })
rentalSellerRouter.patch('/rental-requests/:reference/status', requireRentalSeller, async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'RENTAL_REQUESTS_UNAVAILABLE', message: 'Rental requests are temporarily unavailable.' } })
  const reference = z.string().regex(/^RR-[A-F0-9]{14}$/).safeParse(request.params.reference)
  const input = rentalRequestStatusSchema.safeParse(request.body)
  if (!reference.success || !input.success) return response.status(400).json({ error: { code: 'INVALID_RENTAL_REQUEST_ACTION', message: 'Choose a valid rental request status.' } })
  try {
    const context = request.res?.locals.rentalSellerContext as RentalContext | undefined
    if (!context?.assignmentId) return response.status(403).json({ error: { code: 'SHOP_ASSIGNMENT_REQUIRED', message: 'An assigned shop is required.' } })
    const [shop] = await database.select({ id: marketplaceShops.id }).from(marketplaceShops).where(eq(marketplaceShops.sellerAccountId, context.sellerAccountId)).limit(1)
    if (!shop) return response.status(403).json({ error: { code: 'SHOP_ASSIGNMENT_REQUIRED', message: 'A public shop must be linked to this account.' } })
    const [row] = await database.select().from(marketplaceProductRentalRequests).where(and(eq(marketplaceProductRentalRequests.reference, reference.data), eq(marketplaceProductRentalRequests.shopId, shop.id))).limit(1)
    if (!row) return response.status(404).json({ error: { code: 'RENTAL_REQUEST_NOT_FOUND', message: 'Rental request not found.' } })

    if (input.data.status === 'accepted') {
      const [conflict] = await database.select({ id: marketplaceProductRentalRequests.id })
        .from(marketplaceProductRentalRequests)
        .where(and(
          eq(marketplaceProductRentalRequests.productId, row.productId),
          ne(marketplaceProductRentalRequests.id, row.id),
          inArray(marketplaceProductRentalRequests.status, ['pending', 'accepted', 'active']),
          gt(marketplaceProductRentalRequests.endAt, row.startAt),
          lt(marketplaceProductRentalRequests.startAt, row.endAt),
        )).limit(1)
      if (conflict) return response.status(409).json({ error: { code: 'RENTAL_DATES_UNAVAILABLE', message: 'Another rental request already occupies this period.' } })
    }

    const now = new Date()
    const updates = {
      status: input.data.status,
      sellerResponse: input.data.response,
      acceptedAt: input.data.status === 'accepted' ? now : row.acceptedAt,
      declinedAt: input.data.status === 'declined' ? now : row.declinedAt,
      cancelledAt: input.data.status === 'cancelled' ? now : row.cancelledAt,
      completedAt: input.data.status === 'completed' ? now : row.completedAt,
      updatedAt: now,
    }
    await database.update(marketplaceProductRentalRequests).set(updates).where(eq(marketplaceProductRentalRequests.id, row.id))
    response.json({ data: { reference: row.reference, status: input.data.status, sellerResponse: input.data.response ?? null } })
  } catch (error) { next(error) }
})

rentalSellerRouter.get('/maintenance', requireRentalSeller, async (_request, response, next) => {
  if (!database) return unavailable(response)
  try {
    const context = rentalContext(response)
    const seller = currentSeller(response)
    const rows = await database.select().from(marketplaceRentalMaintenance)
      .where(and(eq(marketplaceRentalMaintenance.unitId, context.unitId), eq(marketplaceRentalMaintenance.sellerAccountId, seller.id)))
      .orderBy(desc(marketplaceRentalMaintenance.createdAt)).limit(100)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: rows })
  } catch (error) { next(error) }
})

rentalSellerRouter.post('/maintenance', requireRentalSeller, async (request, response, next) => {
  const parsed = maintenanceSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MAINTENANCE_REQUEST', message: 'Describe the issue and check the attached images.' } })
  if (!database) return unavailable(response)
  try {
    const context = rentalContext(response)
    const seller = currentSeller(response)
    const reference = `RM-${randomBytes(8).toString('hex').toUpperCase()}`
    const [created] = await database.transaction(async (transaction) => {
      const result = await transaction.insert(marketplaceRentalMaintenance).values({ requestReference: reference, unitId: context.unitId, sellerAccountId: seller.id, description: parsed.data.description, priority: parsed.data.priority, photographs: parsed.data.photographs }).returning({ id: marketplaceRentalMaintenance.id, requestReference: marketplaceRentalMaintenance.requestReference, status: marketplaceRentalMaintenance.status, createdAt: marketplaceRentalMaintenance.createdAt })
      await transaction.insert(marketplaceRentalNotifications).values({ recipientRole: 'rental_admin', recipientAccountId: null, type: 'maintenance_request', title: 'New maintenance request', body: `${reference} for shop ${context.unitNumber}` })
      return result
    })
    response.status(201).json({ data: created })
  } catch (error) { next(error) }
})

rentalSellerRouter.get('/notifications', requireRentalSeller, async (_request, response, next) => {
  if (!database) return unavailable(response)
  try {
    const seller = currentSeller(response)
    const rows = await database.select().from(marketplaceRentalNotifications)
      .where(and(eq(marketplaceRentalNotifications.recipientRole, 'rental_seller'), eq(marketplaceRentalNotifications.recipientAccountId, seller.id)))
      .orderBy(desc(marketplaceRentalNotifications.createdAt)).limit(100)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: rows, unreadCount: rows.filter((row) => row.readAt === null).length })
  } catch (error) { next(error) }
})

rentalSellerRouter.patch('/notifications/:id/read', requireRentalSeller, async (request, response, next) => {
  const id = z.string().uuid().safeParse(request.params.id)
  if (!id.success) return response.status(400).json({ error: { code: 'INVALID_NOTIFICATION', message: 'The notification identifier is invalid.' } })
  if (!database) return unavailable(response)
  try {
    const seller = currentSeller(response)
    const [updated] = await database.update(marketplaceRentalNotifications).set({ readAt: new Date() })
      .where(and(eq(marketplaceRentalNotifications.id, id.data), eq(marketplaceRentalNotifications.recipientRole, 'rental_seller'), eq(marketplaceRentalNotifications.recipientAccountId, seller.id), isNull(marketplaceRentalNotifications.readAt)))
      .returning({ id: marketplaceRentalNotifications.id })
    if (!updated) return response.status(404).json({ error: { code: 'RENTAL_NOTIFICATION_NOT_FOUND', message: 'The notification could not be found.' } })
    response.json({ data: { id: updated.id, read: true } })
  } catch (error) { next(error) }
})

rentalSellerRouter.get('/products', requireRentalSeller, async (_request, response, next) => {
  if (!database) return unavailable(response)
  try {
    const seller = currentSeller(response)
    const products = await database.select({
      id: marketplaceProducts.id,
      reference: marketplaceProducts.reference,
      slug: marketplaceProducts.slug,
      title: marketplaceProducts.title,
      description: marketplaceProducts.description,
      condition: marketplaceProducts.condition,
      priceKes: marketplaceProducts.priceKes,
      negotiable: marketplaceProducts.negotiable,
      rentalAvailable: marketplaceProducts.rentalAvailable,
      rentalDailyRateKes: marketplaceProducts.rentalDailyRateKes,
      rentalAvailableFrom: marketplaceProducts.rentalAvailableFrom,
      rentalAvailableTo: marketplaceProducts.rentalAvailableTo,
      status: marketplaceProducts.status,
      expiresAt: marketplaceProducts.expiresAt,
      categoryId: marketplaceProducts.categoryId,
      category: marketplaceCategories.name,
      subcategoryId: marketplaceProducts.subcategoryId,
      createdAt: marketplaceProducts.createdAt,
      publishedAt: marketplaceProducts.publishedAt,
      updatedAt: marketplaceProducts.updatedAt,
    }).from(marketplaceProducts)
      .innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
      .innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
      .innerJoin(marketplaceShops, eq(marketplaceProducts.shopId, marketplaceShops.id))
      .where(and(eq(marketplaceSellers.accountId, seller.id), eq(marketplaceShops.sellerAccountId, seller.id)))
      .orderBy(desc(marketplaceProducts.createdAt)).limit(200)
    const images = products.length ? await database.select({ productId: marketplaceProductImages.productId, imageUrl: marketplaceProductImages.imageUrl, isPrimary: marketplaceProductImages.isPrimary, sortOrder: marketplaceProductImages.sortOrder })
      .from(marketplaceProductImages).where(inArray(marketplaceProductImages.productId, products.map((product) => product.id)))
      .orderBy(desc(marketplaceProductImages.isPrimary), marketplaceProductImages.sortOrder) : []
    const primaryImage = new Map<string, string>()
    for (const image of images) if (!primaryImage.has(image.productId)) primaryImage.set(image.productId, marketplaceImageDeliveryUrl(image.imageUrl, 320))
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: products.map((product) => ({ ...product, status: rentalProductDisplayStatus(product.status), imageUrl: primaryImage.get(product.id) ?? null })) })
  } catch (error) { next(error) }
})

const editProductSchema = z.object({
  title: z.string().trim().min(5).max(160),
  description: z.string().trim().min(30).max(5000),
  categoryId: z.string().uuid(),
  subcategoryId: z.string().uuid().nullable().optional(),
  condition: z.enum(['new', 'like_new', 'good', 'fair', 'used']),
  priceKes: z.number().int().positive().max(100_000_000),
  negotiable: z.boolean(),
  rentalAvailable: z.boolean().default(false),
  rentalDailyRateKes: z.number().int().positive().max(100_000_000).nullable().optional(),
  rentalAvailableFrom: z.string().datetime().nullable().optional(),
  rentalAvailableTo: z.string().datetime().nullable().optional(),
  specifications: z.record(z.string(), z.union([z.string().trim().max(500), z.number(), z.boolean(), z.array(z.string().trim().max(500)).max(50)])).optional().default({}),
}).strict()

rentalSellerRouter.patch('/products/:reference', requireRentalSeller, async (request, response, next) => {
  const reference = productReferenceSchema.safeParse(request.params.reference)
  const parsed = editProductSchema.safeParse(request.body)
  if (!reference.success || !parsed.success) return response.status(400).json({ error: { code: 'INVALID_RENTAL_PRODUCT', message: 'Check the product details and try again.' } })
  if (!database) return unavailable(response)
  try {
    const seller = currentSeller(response)
    const [product] = await database.select({ id: marketplaceProducts.id, status: marketplaceProducts.status })
      .from(marketplaceProducts).innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
      .innerJoin(marketplaceShops, eq(marketplaceProducts.shopId, marketplaceShops.id))
      .where(and(eq(marketplaceProducts.reference, reference.data), eq(marketplaceSellers.accountId, seller.id), eq(marketplaceShops.sellerAccountId, seller.id))).limit(1)
    if (!product) return response.status(404).json({ error: { code: 'RENTAL_PRODUCT_NOT_FOUND', message: 'The product is not part of your assigned shop.' } })
    if (!['pending_approval', 'published', 'pending_payment', 'expired'].includes(product.status)) return response.status(409).json({ error: { code: 'RENTAL_PRODUCT_NOT_EDITABLE', message: 'This product cannot be edited in its current state.' } })
    const [category] = await database.select({ id: marketplaceCategories.id }).from(marketplaceCategories)
      .where(and(eq(marketplaceCategories.id, parsed.data.categoryId), eq(marketplaceCategories.active, true))).limit(1)
    if (!category) return response.status(400).json({ error: { code: 'INVALID_LISTING_CATEGORY', message: 'Choose an active category.' } })
    if (parsed.data.subcategoryId) {
      const [subcategory] = await database.select({ id: marketplaceSubcategories.id }).from(marketplaceSubcategories)
        .where(and(eq(marketplaceSubcategories.id, parsed.data.subcategoryId), eq(marketplaceSubcategories.categoryId, category.id), eq(marketplaceSubcategories.active, true))).limit(1)
      if (!subcategory) return response.status(400).json({ error: { code: 'INVALID_LISTING_SUBCATEGORY', message: 'Choose a subcategory within the selected category.' } })
    }
    await database.transaction(async (transaction) => {
      await transaction.update(marketplaceProducts).set({ title: parsed.data.title, description: parsed.data.description, categoryId: parsed.data.categoryId, subcategoryId: parsed.data.subcategoryId ?? null, condition: parsed.data.condition, priceKes: parsed.data.priceKes, negotiable: parsed.data.negotiable, rentalAvailable: parsed.data.rentalAvailable, rentalDailyRateKes: parsed.data.rentalAvailable ? (parsed.data.rentalDailyRateKes ?? parsed.data.priceKes) : null, rentalAvailableFrom: parsed.data.rentalAvailable && parsed.data.rentalAvailableFrom ? new Date(parsed.data.rentalAvailableFrom) : null, rentalAvailableTo: parsed.data.rentalAvailable && parsed.data.rentalAvailableTo ? new Date(parsed.data.rentalAvailableTo) : null, updatedAt: new Date() }).where(eq(marketplaceProducts.id, product.id))
      await transaction.insert(marketplaceAuditLogs).values({ action: 'rental_seller.product_updated', resourceType: 'marketplace_product', resourceId: product.id, metadata: { sellerAccountId: seller.id, reference: reference.data } })
    })
    response.json({ data: { reference: reference.data, updated: true } })
  } catch (error) { next(error) }
})

rentalSellerRouter.delete('/products/:reference', requireRentalSeller, async (request, response, next) => {
  const reference = productReferenceSchema.safeParse(request.params.reference)
  if (!reference.success) return response.status(400).json({ error: { code: 'INVALID_RENTAL_PRODUCT', message: 'The product reference is invalid.' } })
  if (!database) return unavailable(response)
  try {
    const seller = currentSeller(response)
    const [product] = await database.select({ id: marketplaceProducts.id }).from(marketplaceProducts)
      .innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
      .innerJoin(marketplaceShops, eq(marketplaceProducts.shopId, marketplaceShops.id))
      .where(and(eq(marketplaceProducts.reference, reference.data), eq(marketplaceSellers.accountId, seller.id), eq(marketplaceShops.sellerAccountId, seller.id))).limit(1)
    if (!product) return response.status(404).json({ error: { code: 'RENTAL_PRODUCT_NOT_FOUND', message: 'The product is not part of your assigned shop.' } })
    await database.transaction(async (transaction) => {
      await transaction.update(marketplaceProducts).set({ status: 'removed', updatedAt: new Date() }).where(eq(marketplaceProducts.id, product.id))
      await transaction.insert(marketplaceAuditLogs).values({ action: 'rental_seller.product_removed', resourceType: 'marketplace_product', resourceId: product.id, metadata: { sellerAccountId: seller.id, reference: reference.data } })
    })
    response.json({ data: { reference: reference.data, status: 'removed' } })
  } catch (error) { next(error) }
})
