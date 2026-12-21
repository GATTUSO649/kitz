import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { and, count, desc, eq, gt, gte, ilike, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm'
import { Router, type Response } from 'express'
import { z } from 'zod'
import { database } from '../../database/connection.js'
import { marketplaceAdminUsers, marketplaceAuditLogs, marketplaceCategories, marketplaceCounties, marketplaceNotifications, marketplaceProductImages, marketplaceProductRentalRequests, marketplaceProductViews, marketplaceProducts, marketplaceRentalAssignments, marketplaceRentalInvoices, marketplaceRentalMaintenance, marketplaceRentalNotifications, marketplaceRentalPayments, marketplaceRentalPlans, marketplaceRentalTenancies, marketplaceRentalUnits, marketplaceSellerAccounts, marketplaceSellerSessions, marketplaceSellers, marketplaceSettings, marketplaceShopActivationTokens, marketplaceShopCategories, marketplaceShopRentalApplicationHistory, marketplaceShopRentalApplications, marketplaceShops, marketplaceShopSubscriptionPayments, marketplaceShopSubscriptions } from '../../database/schema.js'
import { normalizeKenyanPhone } from './security.js'
import { rentalProductDisplayStatus } from './rental-seller.js'
import { enqueueMarketplaceEmail } from '../email/outbox.js'
import { requireMarketplacePermission, type MarketplaceAdminSession } from '../admin/marketplace-auth.js'

export const rentalApplicationRouter = Router()
export const rentalAdminRouter = Router()

export function rentalMaintenanceStatusAllowed(status: string): boolean {
  return ['open', 'assigned', 'in_progress', 'completed', 'rejected'].includes(status)
}

const requireRentalAdmin = () => requireMarketplacePermission(['support:manage', 'settings:manage'], 'rental_admin')

const applicationSchema = z.object({
  sourceSubmissionId: z.string().trim().min(8).max(120),
  fullName: z.string().trim().min(2).max(160),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  phone: z.string().trim().min(7).max(24),
  alternativePhone: z.string().trim().max(24).optional(),
  county: z.string().trim().min(2).max(100),
  town: z.string().trim().min(2).max(120),
  businessName: z.string().trim().min(2).max(160),
  businessCategory: z.string().trim().min(2).max(120),
  businessDescription: z.string().trim().min(20).max(4000),
  hasPhysicalShop: z.boolean(),
  businessLocation: z.string().trim().min(2).max(240),
  preferredShopName: z.string().trim().min(2).max(160),
  preferredSlug: z.string().trim().lowercase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(180),
  businessPhone: z.string().trim().min(7).max(24),
  businessEmail: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  preferredPlanCode: z.string().trim().min(1).max(80).default('standard'),
  launchDate: z.string().datetime({ offset: true }).optional(),
  productCategories: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
  estimatedProductCount: z.number().int().min(0).max(100000).default(0),
  additionalInformation: z.string().trim().max(4000).optional(),
  documents: z.record(z.string(), z.string().url()).default({}),
  declarations: z.record(z.string(), z.boolean()).refine((value) => value.terms === true && value.accuracy === true && value.rentalConditions === true).optional(),
}).strict()

function secretMatchesHeader(header: string | undefined): boolean {
  const secret = process.env.MARKETPLACE_SHOP_APPLICATION_INTAKE_SECRET?.trim()
  if (!secret || !header) return false
  const actual = createHash('sha256').update(header).digest()
  const expected = createHash('sha256').update(secret).digest()
  return timingSafeEqual(actual, expected)
}

export function applicationReference() {
  return `MR-${randomBytes(8).toString('hex').toUpperCase()}`
}

export function shopSlugFromName(name: string) {
  return name.trim().toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 180)
}

export function shopApplicationDuplicateKey(email: string, preferredSlug: string) {
  return `native-${createHash('sha256').update(`${email.trim().toLowerCase()}|${preferredSlug}`).digest('hex')}`
}

function tokenHash(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

function adminSession(response: Response) {
  return response.locals.marketplaceAdmin as MarketplaceAdminSession
}

rentalApplicationRouter.get('/shop-rental/configuration', (_request, response) => {
  const url = process.env.MARKETPLACE_SHOP_RENTAL_GOOGLE_FORM_URL?.trim()
  let formUrl: string | null = null
  try {
    if (url) {
      const parsed = new URL(url)
      if (parsed.protocol === 'https:' && parsed.username === '' && parsed.password === '' && parsed.hostname === 'docs.google.com') formUrl = parsed.toString()
    }
  } catch { /* Configuration remains unavailable. */ }
  response.setHeader('Cache-Control', 'no-store')
  response.json({ data: { formUrl, intakeConfigured: Boolean(process.env.MARKETPLACE_SHOP_APPLICATION_INTAKE_SECRET) } })
})

rentalApplicationRouter.post('/shop-rental/applications', async (request, response, next) => {
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Shop rental applications are temporarily unavailable.' } })
    return
  }
  const parsed = applicationSchema.safeParse({
    ...request.body,
    sourceSubmissionId: 'native-pending',
  })
  if (!parsed.success) {
    response.status(400).json({ error: { code: 'INVALID_SHOP_APPLICATION', message: 'Check the shop application fields and declarations.' } })
    return
  }
  try {
    const phone = normalizeKenyanPhone(parsed.data.phone)
    const businessPhone = normalizeKenyanPhone(parsed.data.businessPhone)
    const alternativePhone = parsed.data.alternativePhone ? normalizeKenyanPhone(parsed.data.alternativePhone) : null
    const duplicateKey = shopApplicationDuplicateKey(parsed.data.email, parsed.data.preferredSlug)
    const [existing] = await database.select({ id: marketplaceShopRentalApplications.id, applicationReference: marketplaceShopRentalApplications.applicationReference, status: marketplaceShopRentalApplications.status })
      .from(marketplaceShopRentalApplications)
      .where(and(eq(marketplaceShopRentalApplications.sourceSubmissionId, duplicateKey), inArray(marketplaceShopRentalApplications.status, ['pending', 'submitted', 'under_review', 'additional_info_required', 'approved'])))
      .limit(1)
    if (existing) {
      response.status(200).json({ data: { id: existing.id, applicationReference: existing.applicationReference, status: existing.status, duplicate: true } })
      return
    }
    const created = await database.transaction(async (transaction) => {
      const [application] = await transaction.insert(marketplaceShopRentalApplications).values({
        applicationReference: applicationReference(),
        sourceSubmissionId: duplicateKey,
        fullName: parsed.data.fullName,
        email: parsed.data.email,
        phone,
        alternativePhone,
        county: parsed.data.county,
        town: parsed.data.town,
        businessName: parsed.data.businessName,
        businessCategory: parsed.data.businessCategory,
        businessDescription: parsed.data.businessDescription,
        hasPhysicalShop: parsed.data.hasPhysicalShop,
        businessLocation: parsed.data.businessLocation,
        preferredShopName: parsed.data.preferredShopName,
        preferredSlug: parsed.data.preferredSlug,
        businessPhone,
        businessEmail: parsed.data.businessEmail,
        preferredPlanCode: parsed.data.preferredPlanCode,
        launchDate: parsed.data.launchDate ? new Date(parsed.data.launchDate) : null,
        productCategories: parsed.data.productCategories,
        estimatedProductCount: parsed.data.estimatedProductCount,
        additionalInformation: parsed.data.additionalInformation ?? null,
        documents: parsed.data.documents,
        declarations: parsed.data.declarations ?? {},
        status: 'submitted',
      }).returning({ id: marketplaceShopRentalApplications.id, applicationReference: marketplaceShopRentalApplications.applicationReference })
      if (!application) throw new Error('Shop application was not created.')
      await transaction.insert(marketplaceShopRentalApplicationHistory).values({ applicationId: application.id, fromStatus: null, toStatus: 'submitted', note: 'Received through the MarketHub native application form.' })
      try {
        await enqueueMarketplaceEmail(transaction, {
          eventKey: `shop-rental:${application.id}:received`,
          to: parsed.data.email,
          kind: 'shop_rental_application_received',
          data: { name: parsed.data.fullName, businessName: parsed.data.businessName, applicationReference: application.applicationReference },
        })
      } catch (emailError) {
        console.error('Shop application receipt email could not be queued', emailError instanceof Error ? emailError.message : String(emailError))
      }
      return application
    })
    response.status(201).json({
      data: {
        id: created.id,
        applicationReference: created.applicationReference,
        status: 'submitted',
        duplicate: false,
      },
    })
  } catch (error) {
    const databaseError = error && typeof error === 'object'
      ? { name: 'name' in error ? error.name : undefined, code: 'code' in error ? error.code : undefined, detail: 'detail' in error ? error.detail : undefined, constraint: 'constraint' in error ? error.constraint : undefined, message: error instanceof Error ? error.message : undefined }
      : { message: String(error) }
    console.error('Shop application submission failed', databaseError)
    if (error instanceof Error && /valid Kenyan mobile number/.test(error.message)) {
      response.status(400).json({ error: { code: 'INVALID_PHONE', message: error.message } })
      return
    }
    next(error)
  }
})

rentalApplicationRouter.get('/shop-rental/applications/:reference/status', async (request, response, next) => {
  const reference = z.string().regex(/^MR-[A-F0-9]{16}$/).safeParse(request.params.reference)
  const query = z.object({ email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()) }).safeParse(request.query)
  if (!reference.success || !query.success) {
    response.status(404).json({ error: { code: 'SHOP_APPLICATION_NOT_FOUND', message: 'The application could not be found.' } })
    return
  }
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Application tracking is temporarily unavailable.' } })
    return
  }
  try {
    const [application] = await database.select({
      applicationReference: marketplaceShopRentalApplications.applicationReference,
      status: marketplaceShopRentalApplications.status,
      adminNotes: marketplaceShopRentalApplications.adminNotes,
      createdAt: marketplaceShopRentalApplications.createdAt,
      updatedAt: marketplaceShopRentalApplications.updatedAt,
    }).from(marketplaceShopRentalApplications)
      .where(and(eq(marketplaceShopRentalApplications.applicationReference, reference.data), eq(marketplaceShopRentalApplications.email, query.data.email)))
      .limit(1)
    if (!application) {
      response.status(404).json({ error: { code: 'SHOP_APPLICATION_NOT_FOUND', message: 'The application could not be found.' } })
      return
    }
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: application })
  } catch (error) { next(error) }
})

rentalApplicationRouter.post('/shop-rental/applications/intake', async (request, response, next) => {
  if (!secretMatchesHeader(request.get('X-MarketHub-Application-Secret') ?? undefined)) {
    response.status(401).json({ error: { code: 'INVALID_APPLICATION_INTAKE', message: 'Application intake authentication failed.' } })
    return
  }
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Shop rental applications are temporarily unavailable.' } })
    return
  }
  const parsed = applicationSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: { code: 'INVALID_SHOP_APPLICATION', message: 'Check the shop application fields and declarations.' } })
    return
  }
  try {
    const phone = normalizeKenyanPhone(parsed.data.phone)
    const businessPhone = normalizeKenyanPhone(parsed.data.businessPhone)
    const alternativePhone = parsed.data.alternativePhone ? normalizeKenyanPhone(parsed.data.alternativePhone) : null
    const existing = await database.select({ id: marketplaceShopRentalApplications.id, applicationReference: marketplaceShopRentalApplications.applicationReference, status: marketplaceShopRentalApplications.status })
      .from(marketplaceShopRentalApplications).where(eq(marketplaceShopRentalApplications.sourceSubmissionId, parsed.data.sourceSubmissionId)).limit(1)
    if (existing[0]) {
      response.status(200).json({ data: { id: existing[0].id, applicationReference: existing[0].applicationReference, status: existing[0].status, duplicate: true } })
      return
    }
    const created = await database.transaction(async (transaction) => {
      const [application] = await transaction.insert(marketplaceShopRentalApplications).values({
        applicationReference: applicationReference(),
        sourceSubmissionId: parsed.data.sourceSubmissionId,
        fullName: parsed.data.fullName,
        email: parsed.data.email,
        phone,
        alternativePhone,
        county: parsed.data.county,
        town: parsed.data.town,
        businessName: parsed.data.businessName,
        businessCategory: parsed.data.businessCategory,
        businessDescription: parsed.data.businessDescription,
        hasPhysicalShop: parsed.data.hasPhysicalShop,
        businessLocation: parsed.data.businessLocation,
        preferredShopName: parsed.data.preferredShopName,
        preferredSlug: parsed.data.preferredSlug,
        businessPhone,
        businessEmail: parsed.data.businessEmail,
        preferredPlanCode: parsed.data.preferredPlanCode,
        launchDate: parsed.data.launchDate ? new Date(parsed.data.launchDate) : null,
        productCategories: parsed.data.productCategories,
        estimatedProductCount: parsed.data.estimatedProductCount,
        additionalInformation: parsed.data.additionalInformation ?? null,
        documents: parsed.data.documents,
        declarations: parsed.data.declarations ?? {},
        status: 'submitted',
      }).returning({ id: marketplaceShopRentalApplications.id, applicationReference: marketplaceShopRentalApplications.applicationReference })
      if (!application) throw new Error('Shop application was not created.')
      await transaction.insert(marketplaceShopRentalApplicationHistory).values({ applicationId: application.id, fromStatus: null, toStatus: 'submitted', note: 'Received through secure Google Forms intake.' })
      try {
        await enqueueMarketplaceEmail(transaction, {
          eventKey: `shop-rental:${application.id}:received`,
          to: parsed.data.email,
          kind: 'shop_rental_application_received',
          data: { name: parsed.data.fullName, businessName: parsed.data.businessName, applicationReference: application.applicationReference },
        })
      } catch (emailError) {
        console.error('Shop application receipt email could not be queued', emailError instanceof Error ? emailError.message : String(emailError))
      }
      return application
    })
    response.status(201).json({
      data: {
        id: created.id,
        applicationReference: created.applicationReference,
        status: 'submitted',
        duplicate: false,
      },
    })
  } catch (error) {
    next(error)
  }
})

rentalAdminRouter.get('/shop-rental/rental-requests', requireRentalAdmin(), async (_request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'RENTAL_REQUESTS_UNAVAILABLE', message: 'Rental requests are temporarily unavailable.' } })
  try {
    const rows = await database.select({
      id: marketplaceProductRentalRequests.id,
      reference: marketplaceProductRentalRequests.reference,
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
      status: marketplaceProductRentalRequests.status,
      notes: marketplaceProductRentalRequests.notes,
      sellerResponse: marketplaceProductRentalRequests.sellerResponse,
      createdAt: marketplaceProductRentalRequests.createdAt,
      productTitle: marketplaceProducts.title,
      shopName: marketplaceShops.name,
    }).from(marketplaceProductRentalRequests)
      .innerJoin(marketplaceProducts, eq(marketplaceProducts.id, marketplaceProductRentalRequests.productId))
      .innerJoin(marketplaceShops, eq(marketplaceShops.id, marketplaceProductRentalRequests.shopId))
      .orderBy(desc(marketplaceProductRentalRequests.createdAt)).limit(500)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: rows })
  } catch (error) { next(error) }
})

rentalAdminRouter.patch('/shop-rental/rental-requests/:reference/status', requireRentalAdmin(), async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'RENTAL_REQUESTS_UNAVAILABLE', message: 'Rental requests are temporarily unavailable.' } })
  const reference = z.string().regex(/^RR-[A-F0-9]{14}$/).safeParse(request.params.reference)
  const input = z.object({ status: z.enum(['accepted', 'declined', 'cancelled', 'active', 'completed', 'expired']), response: z.string().trim().max(2000).optional() }).safeParse(request.body)
  if (!reference.success || !input.success) return response.status(400).json({ error: { code: 'INVALID_RENTAL_REQUEST_ACTION', message: 'Choose a valid rental request status.' } })
  try {
    const [row] = await database.select().from(marketplaceProductRentalRequests).where(eq(marketplaceProductRentalRequests.reference, reference.data)).limit(1)
    if (!row) return response.status(404).json({ error: { code: 'RENTAL_REQUEST_NOT_FOUND', message: 'Rental request not found.' } })
    const now = new Date()
    await database.update(marketplaceProductRentalRequests).set({
      status: input.data.status,
      sellerResponse: input.data.response ?? row.sellerResponse,
      acceptedAt: input.data.status === 'accepted' || input.data.status === 'active' ? now : row.acceptedAt,
      declinedAt: input.data.status === 'declined' ? now : row.declinedAt,
      cancelledAt: input.data.status === 'cancelled' ? now : row.cancelledAt,
      completedAt: input.data.status === 'completed' ? now : row.completedAt,
      updatedAt: now,
    }).where(eq(marketplaceProductRentalRequests.id, row.id))
    response.json({ data: { reference: row.reference, status: input.data.status } })
  } catch (error) { next(error) }
})

rentalAdminRouter.get('/shop-rental/dashboard', requireRentalAdmin(), async (_request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Rental administration is temporarily unavailable.' } })
  try {
    const [shopStates, applicationStates, tenancyStates, invoiceStates, maintenanceStates, paymentStates, unitStates, productStates, subscriptionStates, revenueRows, categoryRows] = await Promise.all([
      database.select({ status: marketplaceShops.status, total: count() }).from(marketplaceShops).groupBy(marketplaceShops.status),
      database.select({ status: marketplaceShopRentalApplications.status, total: count() }).from(marketplaceShopRentalApplications).groupBy(marketplaceShopRentalApplications.status),
      database.select({ status: marketplaceRentalTenancies.status, total: count() }).from(marketplaceRentalTenancies).groupBy(marketplaceRentalTenancies.status),
      database.select({ status: marketplaceRentalInvoices.status, total: count() }).from(marketplaceRentalInvoices).groupBy(marketplaceRentalInvoices.status),
      database.select({ status: marketplaceRentalMaintenance.status, total: count() }).from(marketplaceRentalMaintenance).groupBy(marketplaceRentalMaintenance.status),
      database.select({ status: marketplaceRentalPayments.status, total: count(), amount: sql<string>`coalesce(sum(${marketplaceRentalPayments.amountKes}), 0)` }).from(marketplaceRentalPayments).groupBy(marketplaceRentalPayments.status),
      database.select({ status: marketplaceRentalUnits.status, total: count() }).from(marketplaceRentalUnits).groupBy(marketplaceRentalUnits.status),
      database.select({ status: marketplaceProducts.status, shopId: marketplaceProducts.shopId, total: count() }).from(marketplaceProducts).where(ne(marketplaceProducts.status, 'removed')).groupBy(marketplaceProducts.status, marketplaceProducts.shopId),
      database.select({ status: marketplaceShopSubscriptions.status, expiresAt: marketplaceShopSubscriptions.expiresAt, total: count() }).from(marketplaceShopSubscriptions).groupBy(marketplaceShopSubscriptions.status, marketplaceShopSubscriptions.expiresAt),
      database.select({ purpose: marketplaceRentalPayments.status, amount: sql<string>`coalesce(sum(${marketplaceRentalPayments.amountKes}), 0)` }).from(marketplaceRentalPayments).where(eq(marketplaceRentalPayments.status, 'succeeded')).groupBy(marketplaceRentalPayments.status),
      database.select({ category: marketplaceShopCategories.name, total: count() }).from(marketplaceShops).leftJoin(marketplaceShopCategories, eq(marketplaceShops.categoryId, marketplaceShopCategories.id)).groupBy(marketplaceShopCategories.name).orderBy(desc(count())).limit(12),
    ])
    const shopCount = (status: string) => Number(shopStates.find((item) => item.status === status)?.total ?? 0)
    const applicationCount = (status: string) => Number(applicationStates.find((item) => item.status === status)?.total ?? 0)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: {
      shops: {
        total: shopStates.reduce((total, item) => total + Number(item.total), 0),
        active: shopCount('active'),
        suspended: shopCount('suspended'),
      },
      applications: {
        total: applicationStates.reduce((total, item) => total + Number(item.total), 0),
        pending: ['submitted', 'under_review', 'additional_info_required'].reduce((total, status) => total + applicationCount(status), 0),
      },
      tenancies: {
        total: tenancyStates.reduce((total, item) => total + Number(item.total), 0),
        active: Number(tenancyStates.find((item) => item.status === 'active')?.total ?? 0),
        expiring: Number(tenancyStates.find((item) => item.status === 'expiring')?.total ?? 0),
      },
      invoices: {
        total: invoiceStates.reduce((total, item) => total + Number(item.total), 0),
        unpaid: ['pending', 'partially_paid', 'overdue'].reduce((total, status) => total + Number(invoiceStates.find((item) => item.status === status)?.total ?? 0), 0),
        overdue: Number(invoiceStates.find((item) => item.status === 'overdue')?.total ?? 0),
      },
      maintenance: {
        total: maintenanceStates.reduce((total, item) => total + Number(item.total), 0),
        open: ['open', 'assigned', 'in_progress'].reduce((total, status) => total + Number(maintenanceStates.find((item) => item.status === status)?.total ?? 0), 0),
      },
      payments: {
        total: paymentStates.reduce((total, item) => total + Number(item.total), 0),
        pending: ['initiated', 'pending', 'processing', 'ambiguous'].reduce((total, status) => total + Number(paymentStates.find((item) => item.status === status)?.total ?? 0), 0),
        succeeded: Number(paymentStates.find((item) => item.status === 'succeeded')?.total ?? 0),
        revenueKes: revenueRows.reduce((total, row) => total + Number(row.amount), 0),
      },
      units: {
        total: unitStates.reduce((total, item) => total + Number(item.total), 0),
        available: Number(unitStates.find((item) => item.status === 'available')?.total ?? 0),
        occupied: Number(unitStates.find((item) => item.status === 'occupied')?.total ?? 0),
      },
      products: {
        total: productStates.reduce((total, item) => total + Number(item.total), 0),
        published: productStates.filter((item) => item.status === 'published').reduce((total, item) => total + Number(item.total), 0),
        pendingApproval: productStates.filter((item) => ['pending_payment', 'pending_approval'].includes(item.status)).reduce((total, item) => total + Number(item.total), 0),
        suspended: productStates.filter((item) => item.status === 'suspended').reduce((total, item) => total + Number(item.total), 0),
      },
      subscriptions: {
        active: subscriptionStates.filter((item) => item.status === 'active').reduce((total, item) => total + Number(item.total), 0),
        expired: subscriptionStates.filter((item) => item.status === 'expired').reduce((total, item) => total + Number(item.total), 0),
      },
      categories: categoryRows.map((row) => ({ category: row.category ?? 'Uncategorised', total: Number(row.total) })),
    } })
  } catch (error) { next(error) }
})

rentalAdminRouter.get('/shop-rental/plans', requireRentalAdmin(), async (_request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Rental plans are temporarily unavailable.' } })
  try {
    const plans = await database.select().from(marketplaceRentalPlans).orderBy(marketplaceRentalPlans.monthlyPriceKes)
    response.json({ data: plans })
  } catch (error) { next(error) }
})

const rentalPlanSchema = z.object({
  code: z.string().trim().min(2).max(80).optional(),
  name: z.string().trim().min(2).max(120),
  monthlyPriceKes: z.number().int().min(0).max(100_000_000),
  annualPriceKes: z.number().int().min(0).max(1_200_000_000).optional().default(0),
  description: z.string().trim().max(1000).nullable().optional(),
  freePlan: z.boolean().optional().default(false),
  recommended: z.boolean().optional().default(false),
  gracePeriodDays: z.number().int().min(0).max(365).optional().default(0),
  sortOrder: z.number().int().min(0).max(1000).optional().default(0),
  listingAllowance: z.number().int().min(1).max(100_000),
  imageAllowance: z.number().int().min(1).max(100),
  features: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
  active: z.boolean().default(true),
}).strict()

rentalAdminRouter.post('/shop-rental/plans', requireRentalAdmin(), async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Rental plans are temporarily unavailable.' } })
  const input = rentalPlanSchema.safeParse(request.body)
  if (!input.success) return response.status(400).json({ error: { code: 'INVALID_RENTAL_PLAN', message: 'Check the plan details and try again.' } })
  const code = input.data.code ?? input.data.name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  try {
    const actor = response.locals.marketplaceAdmin as MarketplaceAdminSession
    const [plan] = await database.insert(marketplaceRentalPlans).values({ code, name: input.data.name, monthlyPriceKes: input.data.monthlyPriceKes, annualPriceKes: input.data.annualPriceKes, description: input.data.description ?? null, listingAllowance: input.data.listingAllowance, imageAllowance: input.data.imageAllowance, features: input.data.features, freePlan: input.data.freePlan, recommended: input.data.recommended, gracePeriodDays: input.data.gracePeriodDays, sortOrder: input.data.sortOrder, active: input.data.active }).returning()
    if (!plan) return response.status(500).json({ error: { code: 'RENTAL_PLAN_CREATE_FAILED', message: 'The rental plan could not be created.' } })
    await database.insert(marketplaceAuditLogs).values({ adminUserId: actor.id, action: 'subscription.plan.created', resourceType: 'marketplace_rental_plan', resourceId: plan.id, metadata: { code, name: plan.name, monthlyPriceKes: plan.monthlyPriceKes, annualPriceKes: plan.annualPriceKes } })
    response.status(201).json({ data: plan })
  } catch (error) { next(error) }
})

rentalAdminRouter.get('/shop-rental/subscriptions', requireRentalAdmin(), async (_request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Subscriptions are temporarily unavailable.' } })
  try {
    const subscriptions = await database.select({ id: marketplaceShopSubscriptions.id, shopId: marketplaceShopSubscriptions.shopId, planId: marketplaceShopSubscriptions.planId, status: marketplaceShopSubscriptions.status, billingCycle: marketplaceShopSubscriptions.billingCycle, billingAmountKes: marketplaceShopSubscriptions.billingAmountKes, startsAt: marketplaceShopSubscriptions.startsAt, expiresAt: marketplaceShopSubscriptions.expiresAt, nextRenewalAt: marketplaceShopSubscriptions.nextRenewalAt, gracePeriodEndsAt: marketplaceShopSubscriptions.gracePeriodEndsAt, autoRenew: marketplaceShopSubscriptions.autoRenew, createdAt: marketplaceShopSubscriptions.createdAt, shopName: marketplaceShops.name, shopSlug: marketplaceShops.slug, planName: marketplaceRentalPlans.name, listingAllowance: marketplaceRentalPlans.listingAllowance, sellerEmail: marketplaceSellerAccounts.email, phone: marketplaceSellers.phone }).from(marketplaceShopSubscriptions).innerJoin(marketplaceShops, eq(marketplaceShops.id, marketplaceShopSubscriptions.shopId)).innerJoin(marketplaceSellerAccounts, eq(marketplaceSellerAccounts.id, marketplaceShops.sellerAccountId)).innerJoin(marketplaceRentalPlans, eq(marketplaceRentalPlans.id, marketplaceShopSubscriptions.planId)).leftJoin(marketplaceSellers, eq(marketplaceSellers.accountId, marketplaceSellerAccounts.id)).orderBy(desc(marketplaceShopSubscriptions.createdAt)).limit(500)
    response.json({ data: subscriptions })
  } catch (error) { next(error) }
})

rentalAdminRouter.get('/shop-rental/subscription-payments', requireRentalAdmin(), async (_request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Subscription payments are temporarily unavailable.' } })
  try {
    const payments = await database.select({ id: marketplaceShopSubscriptionPayments.id, paymentReference: marketplaceShopSubscriptionPayments.paymentReference, amountKes: marketplaceShopSubscriptionPayments.amountKes, billingCycle: marketplaceShopSubscriptionPayments.billingCycle, status: marketplaceShopSubscriptionPayments.status, transactionCode: marketplaceShopSubscriptionPayments.transactionCode, verifiedAt: marketplaceShopSubscriptionPayments.verifiedAt, callbackReceivedAt: marketplaceShopSubscriptionPayments.callbackReceivedAt, failureReason: marketplaceShopSubscriptionPayments.failureReason, phone: marketplaceShopSubscriptionPayments.phone, merchantRequestId: marketplaceShopSubscriptionPayments.merchantRequestId, checkoutRequestId: marketplaceShopSubscriptionPayments.checkoutRequestId, createdAt: marketplaceShopSubscriptionPayments.createdAt, shopName: marketplaceShops.name, planName: marketplaceRentalPlans.name, sellerEmail: marketplaceSellerAccounts.email }).from(marketplaceShopSubscriptionPayments).innerJoin(marketplaceShops, eq(marketplaceShops.id, marketplaceShopSubscriptionPayments.shopId)).innerJoin(marketplaceSellerAccounts, eq(marketplaceSellerAccounts.id, marketplaceShopSubscriptionPayments.sellerAccountId)).innerJoin(marketplaceRentalPlans, eq(marketplaceRentalPlans.id, marketplaceShopSubscriptionPayments.planId)).orderBy(desc(marketplaceShopSubscriptionPayments.createdAt)).limit(500)
    response.json({ data: payments })
  } catch (error) { next(error) }
})

rentalAdminRouter.get('/shop-rental/subscription-overview', requireRentalAdmin(), async (_request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Subscription analytics are temporarily unavailable.' } })
  try {
    const now = new Date()
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
    const monthEnd = new Date(now)
    monthEnd.setDate(monthEnd.getDate() + 30)
    const [[sellerCount], [freeCount], [monthlyCount], [annualCount], [pendingCount], [expiredCount], [suspendedCount], paymentRows, subscriptionRows, planRows, auditRows] = await Promise.all([
      database.select({ total: count() }).from(marketplaceSellerAccounts),
      database.select({ total: count() }).from(marketplaceShopSubscriptions).innerJoin(marketplaceRentalPlans, eq(marketplaceRentalPlans.id, marketplaceShopSubscriptions.planId)).where(and(eq(marketplaceShopSubscriptions.status, 'active'), eq(marketplaceRentalPlans.freePlan, true))),
      database.select({ total: count() }).from(marketplaceShopSubscriptions).where(and(eq(marketplaceShopSubscriptions.status, 'active'), eq(marketplaceShopSubscriptions.billingCycle, 'monthly'))),
      database.select({ total: count() }).from(marketplaceShopSubscriptions).where(and(eq(marketplaceShopSubscriptions.status, 'active'), eq(marketplaceShopSubscriptions.billingCycle, 'annual'))),
      database.select({ total: count() }).from(marketplaceShopSubscriptionPayments).where(eq(marketplaceShopSubscriptionPayments.status, 'pending')),
      database.select({ total: count() }).from(marketplaceShopSubscriptions).where(or(eq(marketplaceShopSubscriptions.status, 'expired'), and(eq(marketplaceShopSubscriptions.status, 'active'), lte(marketplaceShopSubscriptions.expiresAt, now)))),
      database.select({ total: count() }).from(marketplaceShopSubscriptions).where(eq(marketplaceShopSubscriptions.status, 'suspended')),
      database.select({ amountKes: marketplaceShopSubscriptionPayments.amountKes, status: marketplaceShopSubscriptionPayments.status, verifiedAt: marketplaceShopSubscriptionPayments.verifiedAt, createdAt: marketplaceShopSubscriptionPayments.createdAt }).from(marketplaceShopSubscriptionPayments).orderBy(desc(marketplaceShopSubscriptionPayments.createdAt)).limit(5000),
      database.select({ billingCycle: marketplaceShopSubscriptions.billingCycle, status: marketplaceShopSubscriptions.status, createdAt: marketplaceShopSubscriptions.createdAt, expiresAt: marketplaceShopSubscriptions.expiresAt }).from(marketplaceShopSubscriptions).orderBy(desc(marketplaceShopSubscriptions.createdAt)).limit(5000),
      database.select({ id: marketplaceRentalPlans.id, name: marketplaceRentalPlans.name, active: marketplaceRentalPlans.active }).from(marketplaceRentalPlans).orderBy(marketplaceRentalPlans.sortOrder),
      database.select({ id: marketplaceAuditLogs.id, action: marketplaceAuditLogs.action, resourceId: marketplaceAuditLogs.resourceId, createdAt: marketplaceAuditLogs.createdAt }).from(marketplaceAuditLogs).where(or(ilike(marketplaceAuditLogs.action, 'subscription.%'), ilike(marketplaceAuditLogs.action, 'rental_seller.subscription.%'))).orderBy(desc(marketplaceAuditLogs.createdAt)).limit(12),
    ])
    const confirmed = paymentRows.filter((payment) => payment.status === 'succeeded')
    const totalRevenueKes = confirmed.reduce((sum, payment) => sum + Number(payment.amountKes || 0), 0)
    const monthRevenueKes = confirmed.filter((payment) => payment.verifiedAt && payment.verifiedAt >= monthStart).reduce((sum, payment) => sum + Number(payment.amountKes || 0), 0)
    const upcomingRenewals = subscriptionRows.filter((subscription) => subscription.status === 'active' && subscription.expiresAt && subscription.expiresAt >= now && subscription.expiresAt <= monthEnd).length
    const planDistribution = await Promise.all(planRows.map(async (plan) => {
      const [row] = await (database as NonNullable<typeof database>).select({ total: count() }).from(marketplaceShopSubscriptions).where(eq(marketplaceShopSubscriptions.planId, plan.id))
      return { name: plan.name, active: plan.active, total: Number(row?.total ?? 0) }
    }))
    const growthMap = new Map<string, number>()
    for (const subscription of subscriptionRows) {
      const date = subscription.createdAt
      if (!date) continue
      const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
      growthMap.set(key, (growthMap.get(key) ?? 0) + 1)
    }
    const revenueMap = new Map<string, number>()
    for (const payment of confirmed) {
      const date = payment.verifiedAt ?? payment.createdAt
      if (!date) continue
      const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
      revenueMap.set(key, (revenueMap.get(key) ?? 0) + Number(payment.amountKes || 0))
    }
    const monthKeys = Array.from({ length: 6 }, (_, index) => {
      const date = new Date(now.getFullYear(), now.getMonth() - (5 - index), 1)
      return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
    })
    response.json({ data: {
      totals: { sellers: Number(sellerCount?.total ?? 0), free: Number(freeCount?.total ?? 0), monthly: Number(monthlyCount?.total ?? 0), annual: Number(annualCount?.total ?? 0), pendingPayments: Number(pendingCount?.total ?? 0), expired: Number(expiredCount?.total ?? 0), suspended: Number(suspendedCount?.total ?? 0), totalRevenueKes, monthRevenueKes, upcomingRenewals },
      charts: { growth: monthKeys.map((key) => ({ label: key, value: growthMap.get(key) ?? 0 })), revenue: monthKeys.map((key) => ({ label: key, value: revenueMap.get(key) ?? 0 })), planDistribution },
      recentActivities: auditRows,
    } })
  } catch (error) { next(error) }
})

rentalAdminRouter.post('/shop-rental/subscriptions/:id/action', requireRentalAdmin(), async (request, response, next) => {
  const id = z.string().uuid().safeParse(request.params.id)
  const input = z.object({ action: z.enum(['activate','suspend','cancel','extend','change-plan','complimentary','renew','reset','remind']), planId: z.string().uuid().optional(), days: z.number().int().min(1).max(365).optional(), billingCycle: z.enum(['monthly','annual']).optional(), note: z.string().trim().min(3).max(1000) }).strict().safeParse(request.body)
  if (!id.success || !input.success) return response.status(400).json({ error: { code: 'INVALID_SUBSCRIPTION_ACTION', message: 'Provide a valid subscription action and note.' } })
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Subscriptions are temporarily unavailable.' } })
  try {
    const actor = response.locals.marketplaceAdmin as MarketplaceAdminSession
    const [subscription] = await database.select({ id: marketplaceShopSubscriptions.id, shopId: marketplaceShopSubscriptions.shopId, planId: marketplaceShopSubscriptions.planId, status: marketplaceShopSubscriptions.status, billingCycle: marketplaceShopSubscriptions.billingCycle, startsAt: marketplaceShopSubscriptions.startsAt, expiresAt: marketplaceShopSubscriptions.expiresAt }).from(marketplaceShopSubscriptions).where(eq(marketplaceShopSubscriptions.id, id.data)).limit(1)
    if (!subscription) return response.status(404).json({ error: { code: 'SUBSCRIPTION_NOT_FOUND', message: 'The subscription could not be found.' } })
    if (input.data.action === 'remind') {
      const [shop] = await database.select({ sellerId: marketplaceShops.sellerId }).from(marketplaceShops).where(eq(marketplaceShops.id, subscription.shopId)).limit(1)
      await database.transaction(async (transaction) => {
        await transaction.insert(marketplaceNotifications).values({ sellerId: shop?.sellerId ?? null, kind: 'subscription_renewal_reminder', status: 'pending', providerReference: subscription.id })
        await transaction.insert(marketplaceAuditLogs).values({ adminUserId: actor.id, action: 'subscription.reminder.sent', resourceType: 'marketplace_shop_subscription', resourceId: subscription.id, metadata: { shopId: subscription.shopId, note: input.data.note } })
      })
      return response.json({ data: { updated: true, status: subscription.status, expiresAt: subscription.expiresAt?.toISOString() ?? null } })
    }
    const now = new Date()
    let planId = subscription.planId
    let billingCycle = subscription.billingCycle
    let billingAmountKes = 0
    let expiresAt: Date | null = subscription.expiresAt
    if (input.data.planId) {
      const [plan] = await database.select({ id: marketplaceRentalPlans.id, monthlyPriceKes: marketplaceRentalPlans.monthlyPriceKes, annualPriceKes: marketplaceRentalPlans.annualPriceKes, freePlan: marketplaceRentalPlans.freePlan }).from(marketplaceRentalPlans).where(eq(marketplaceRentalPlans.id, input.data.planId)).limit(1)
      if (!plan) return response.status(404).json({ error: { code: 'RENTAL_PLAN_NOT_FOUND', message: 'The selected plan could not be found.' } })
      planId = plan.id
      billingCycle = input.data.billingCycle ?? billingCycle
      billingAmountKes = plan.freePlan ? 0 : billingCycle === 'annual' ? (plan.annualPriceKes || plan.monthlyPriceKes * 12) : plan.monthlyPriceKes
    }
    let nextStatus = subscription.status
    if (input.data.action === 'suspend') nextStatus = 'suspended'
    if (input.data.action === 'cancel' || input.data.action === 'reset') nextStatus = 'cancelled'
    if (input.data.action === 'activate' || input.data.action === 'renew' || input.data.action === 'complimentary') nextStatus = 'active'
    if (input.data.action === 'reset') { planId = subscription.planId; billingAmountKes = 0; expiresAt = null }
    if (input.data.action === 'extend') {
      const base = expiresAt && expiresAt > now ? expiresAt : now
      expiresAt = new Date(base.getTime() + (input.data.days ?? 30) * 86400000)
      nextStatus = 'active'
    }
    if (input.data.action === 'renew') {
      const base = expiresAt && expiresAt > now ? expiresAt : now
      const days = billingCycle === 'annual' ? 365 : 30
      expiresAt = new Date(base.getTime() + days * 86400000)
    }
    if (input.data.action === 'complimentary') {
      const days = billingCycle === 'annual' ? 365 : input.data.days ?? 30
      expiresAt = new Date(now.getTime() + days * 86400000)
      billingAmountKes = 0
    }
    await database.transaction(async (transaction) => {
      await transaction.update(marketplaceShopSubscriptions).set({ planId, status: nextStatus, billingCycle, billingAmountKes, startsAt: nextStatus === 'active' ? (subscription.status === 'active' ? subscription.startsAt ?? now : now) : null, expiresAt, nextRenewalAt: expiresAt, updatedAt: now }).where(eq(marketplaceShopSubscriptions.id, subscription.id))
      await transaction.insert(marketplaceAuditLogs).values({ adminUserId: actor.id, action: `subscription.${input.data.action}`, resourceType: 'marketplace_shop_subscription', resourceId: subscription.id, metadata: { shopId: subscription.shopId, planId, billingCycle, billingAmountKes, expiresAt: expiresAt?.toISOString() ?? null, note: input.data.note } })
    })
    response.json({ data: { updated: true, status: nextStatus, expiresAt: expiresAt?.toISOString() ?? null } })
  } catch (error) { next(error) }
})

rentalAdminRouter.get('/shop-rental/subscription-payments/:id/detail', requireRentalAdmin(), async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Subscription payments are temporarily unavailable.' } })
  const id = z.string().uuid().safeParse(request.params.id)
  if (!id.success) return response.status(400).json({ error: { code: 'INVALID_PAYMENT', message: 'The payment identifier is invalid.' } })
  try {
    const [payment] = await database.select({ id: marketplaceShopSubscriptionPayments.id, paymentReference: marketplaceShopSubscriptionPayments.paymentReference, amountKes: marketplaceShopSubscriptionPayments.amountKes, billingCycle: marketplaceShopSubscriptionPayments.billingCycle, status: marketplaceShopSubscriptionPayments.status, transactionCode: marketplaceShopSubscriptionPayments.transactionCode, phone: marketplaceShopSubscriptionPayments.phone, merchantRequestId: marketplaceShopSubscriptionPayments.merchantRequestId, checkoutRequestId: marketplaceShopSubscriptionPayments.checkoutRequestId, providerDetails: marketplaceShopSubscriptionPayments.providerDetails, failureReason: marketplaceShopSubscriptionPayments.failureReason, callbackReceivedAt: marketplaceShopSubscriptionPayments.callbackReceivedAt, verifiedAt: marketplaceShopSubscriptionPayments.verifiedAt, receiptUrl: marketplaceShopSubscriptionPayments.receiptUrl, createdAt: marketplaceShopSubscriptionPayments.createdAt, shopName: marketplaceShops.name, planName: marketplaceRentalPlans.name, sellerEmail: marketplaceSellerAccounts.email }).from(marketplaceShopSubscriptionPayments).innerJoin(marketplaceShops, eq(marketplaceShops.id, marketplaceShopSubscriptionPayments.shopId)).innerJoin(marketplaceSellerAccounts, eq(marketplaceSellerAccounts.id, marketplaceShopSubscriptionPayments.sellerAccountId)).innerJoin(marketplaceRentalPlans, eq(marketplaceRentalPlans.id, marketplaceShopSubscriptionPayments.planId)).where(eq(marketplaceShopSubscriptionPayments.id, id.data)).limit(1)
    if (!payment) return response.status(404).json({ error: { code: 'PAYMENT_NOT_FOUND', message: 'The subscription payment could not be found.' } })
    response.json({ data: payment })
  } catch (error) { next(error) }
})

rentalAdminRouter.get('/shop-rental/subscription-settings', requireRentalAdmin(), async (_request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Subscription settings are temporarily unavailable.' } })
  try {
    const rows = await database.select({ key: marketplaceSettings.key, value: marketplaceSettings.value }).from(marketplaceSettings).limit(500)
    const settings = Object.fromEntries(rows.filter((row) => row.key.startsWith('subscription.')).map((row) => [row.key.replace('subscription.', ''), row.value]))
    response.json({ data: { defaultPlan: 'standard', gracePeriodDays: 7, automaticRenewal: true, reminderDays: 7, expirationBehaviour: 'suspend_paid_privileges', paymentVerification: 'server_verified', notifications: true, currency: 'KES', billing: 'monthly_or_annual', ...settings } })
  } catch (error) { next(error) }
})

rentalAdminRouter.put('/shop-rental/subscription-settings', requireRentalAdmin(), async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Subscription settings are temporarily unavailable.' } })
  const input = z.object({ defaultPlan: z.string().trim().min(1).max(80).optional(), gracePeriodDays: z.number().int().min(0).max(365).optional(), automaticRenewal: z.boolean().optional(), reminderDays: z.number().int().min(0).max(90).optional(), expirationBehaviour: z.enum(['suspend_paid_privileges','retain_readonly','cancel']).optional(), paymentVerification: z.enum(['server_verified','manual_review']).optional(), notifications: z.boolean().optional(), currency: z.literal('KES').optional(), billing: z.enum(['monthly','annual','monthly_or_annual']).optional() }).strict().safeParse(request.body)
  if (!input.success) return response.status(400).json({ error: { code: 'INVALID_SUBSCRIPTION_SETTINGS', message: 'Check the subscription settings.' } })
  try {
    const actor = response.locals.marketplaceAdmin as MarketplaceAdminSession
    await database.transaction(async (transaction) => {
      for (const [field, value] of Object.entries(input.data)) {
        await transaction.insert(marketplaceSettings).values({ key: `subscription.${field}`, value }).onConflictDoUpdate({ target: marketplaceSettings.key, set: { value, updatedAt: new Date() } })
      }
      await transaction.insert(marketplaceAuditLogs).values({ adminUserId: actor.id, action: 'subscription.settings.updated', resourceType: 'subscription_settings', resourceId: 'subscription', metadata: input.data })
    })
    response.json({ data: { updated: true, ...input.data } })
  } catch (error) { next(error) }
})

rentalAdminRouter.post('/shop-rental/subscriptions/:id/extend', requireRentalAdmin(), async (request, response, next) => {
  const id = z.string().uuid().safeParse(request.params.id)
  const input = z.object({ days: z.number().int().min(1).max(365), note: z.string().trim().min(3).max(1000) }).strict().safeParse(request.body)
  if (!id.success || !input.success) return response.status(400).json({ error: { code: 'INVALID_SUBSCRIPTION_EXTENSION', message: 'Provide a valid extension period and note.' } })
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Subscriptions are temporarily unavailable.' } })
  try {
    const actor = response.locals.marketplaceAdmin as MarketplaceAdminSession
    const [subscription] = await database.select({ id: marketplaceShopSubscriptions.id, expiresAt: marketplaceShopSubscriptions.expiresAt }).from(marketplaceShopSubscriptions).where(eq(marketplaceShopSubscriptions.id, id.data)).limit(1)
    if (!subscription) return response.status(404).json({ error: { code: 'SUBSCRIPTION_NOT_FOUND', message: 'The subscription could not be found.' } })
    const base = subscription.expiresAt && subscription.expiresAt > new Date() ? subscription.expiresAt : new Date()
    const expiresAt = new Date(base.getTime() + input.data.days * 86400000)
    await database.transaction(async (transaction) => {
      await transaction.update(marketplaceShopSubscriptions).set({ status: 'active', expiresAt, nextRenewalAt: expiresAt, updatedAt: new Date() }).where(eq(marketplaceShopSubscriptions.id, subscription.id))
      await transaction.insert(marketplaceAuditLogs).values({ adminUserId: actor.id, action: 'subscription.extended', resourceType: 'marketplace_shop_subscription', resourceId: subscription.id, metadata: { days: input.data.days, note: input.data.note, expiresAt: expiresAt.toISOString() } })
    })
    response.json({ data: { extended: true, expiresAt: expiresAt.toISOString() } })
  } catch (error) { next(error) }
})

rentalAdminRouter.patch('/shop-rental/plans/:id', requireRentalAdmin(), async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Rental plans are temporarily unavailable.' } })
  const id = z.string().uuid().safeParse(request.params.id)
  const input = rentalPlanSchema.partial().safeParse(request.body)
  if (!id.success || !input.success) return response.status(400).json({ error: { code: 'INVALID_RENTAL_PLAN', message: 'Check the rental plan and changes.' } })
  try {
    const [plan] = await database.update(marketplaceRentalPlans).set({ ...input.data, updatedAt: new Date() }).where(eq(marketplaceRentalPlans.id, id.data)).returning()
    if (!plan) return response.status(404).json({ error: { code: 'RENTAL_PLAN_NOT_FOUND', message: 'The rental plan could not be found.' } })
    const actor = response.locals.marketplaceAdmin as MarketplaceAdminSession
    await database.insert(marketplaceAuditLogs).values({ adminUserId: actor.id, action: 'subscription.plan.updated', resourceType: 'marketplace_rental_plan', resourceId: plan.id, metadata: input.data })
    response.json({ data: plan })
  } catch (error) { next(error) }
})

rentalAdminRouter.delete('/shop-rental/plans/:id', requireRentalAdmin(), async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Rental plans are temporarily unavailable.' } })
  const id = z.string().uuid().safeParse(request.params.id)
  if (!id.success) return response.status(400).json({ error: { code: 'INVALID_RENTAL_PLAN', message: 'The rental plan identifier is invalid.' } })
  try {
    const actor = response.locals.marketplaceAdmin as MarketplaceAdminSession
    const [subscriptionUse] = await database.select({ total: count() }).from(marketplaceShopSubscriptions).where(eq(marketplaceShopSubscriptions.planId, id.data))
    const [paymentUse] = await database.select({ total: count() }).from(marketplaceShopSubscriptionPayments).where(eq(marketplaceShopSubscriptionPayments.planId, id.data))
    if (Number(subscriptionUse?.total ?? 0) + Number(paymentUse?.total ?? 0) > 0) {
      await database.update(marketplaceRentalPlans).set({ active: false, updatedAt: new Date() }).where(eq(marketplaceRentalPlans.id, id.data))
      await database.insert(marketplaceAuditLogs).values({ adminUserId: actor.id, action: 'subscription.plan.disabled_for_history', resourceType: 'marketplace_rental_plan', resourceId: id.data, metadata: { reason: 'Plan has subscription or payment history.' } })
      return response.json({ data: { deleted: false, disabled: true } })
    }
    await database.transaction(async (transaction) => {
      await transaction.delete(marketplaceRentalPlans).where(eq(marketplaceRentalPlans.id, id.data))
      await transaction.insert(marketplaceAuditLogs).values({ adminUserId: actor.id, action: 'subscription.plan.deleted', resourceType: 'marketplace_rental_plan', resourceId: id.data, metadata: {} })
    })
    response.json({ data: { deleted: true, disabled: false } })
  } catch (error) { next(error) }
})

rentalAdminRouter.get('/shop-rental/owners', requireRentalAdmin(), async (_request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Rental shop owners are temporarily unavailable.' } })
  try {
    const owners = await database.select({
      id: marketplaceSellerAccounts.id,
      email: marketplaceSellerAccounts.email,
      status: marketplaceSellerAccounts.status,
      emailVerifiedAt: marketplaceSellerAccounts.emailVerifiedAt,
      createdAt: marketplaceSellerAccounts.createdAt,
      sellerId: marketplaceSellers.id,
      sellerName: marketplaceSellers.name,
      phone: marketplaceSellers.phone,
      whatsapp: marketplaceSellers.whatsapp,
      town: marketplaceSellers.town,
      county: marketplaceCounties.name,
    }).from(marketplaceSellerAccounts)
      .innerJoin(marketplaceRentalAssignments, eq(marketplaceRentalAssignments.sellerAccountId, marketplaceSellerAccounts.id))
      .leftJoin(marketplaceSellers, eq(marketplaceSellers.accountId, marketplaceSellerAccounts.id))
      .leftJoin(marketplaceCounties, eq(marketplaceCounties.id, marketplaceSellers.countyId))
      .groupBy(marketplaceSellerAccounts.id, marketplaceSellerAccounts.email, marketplaceSellerAccounts.status, marketplaceSellerAccounts.emailVerifiedAt, marketplaceSellerAccounts.createdAt, marketplaceSellers.id, marketplaceSellers.name, marketplaceSellers.phone, marketplaceSellers.whatsapp, marketplaceSellers.town, marketplaceCounties.name)
      .orderBy(desc(marketplaceSellerAccounts.createdAt)).limit(100)
    const accountIds = owners.map((owner) => owner.id)
    const [shops, assignments] = await Promise.all([
      accountIds.length ? database.select({ sellerAccountId: marketplaceShops.sellerAccountId, id: marketplaceShops.id, name: marketplaceShops.name, slug: marketplaceShops.slug, status: marketplaceShops.status }).from(marketplaceShops).where(inArray(marketplaceShops.sellerAccountId, accountIds)) : Promise.resolve([]),
      accountIds.length ? database.select({ sellerAccountId: marketplaceRentalAssignments.sellerAccountId, status: marketplaceRentalAssignments.status, total: count() }).from(marketplaceRentalAssignments).where(inArray(marketplaceRentalAssignments.sellerAccountId, accountIds)).groupBy(marketplaceRentalAssignments.sellerAccountId, marketplaceRentalAssignments.status) : Promise.resolve([]),
    ])
    const shopsByOwner = new Map<string, typeof shops[number][]>()
    for (const shop of shops) shopsByOwner.set(shop.sellerAccountId, [...(shopsByOwner.get(shop.sellerAccountId) ?? []), shop])
    const assignmentsByOwner = new Map<string, number>()
    for (const assignment of assignments) assignmentsByOwner.set(assignment.sellerAccountId, (assignmentsByOwner.get(assignment.sellerAccountId) ?? 0) + Number(assignment.total))
    response.json({ data: owners.map((owner) => ({ ...owner, shops: shopsByOwner.get(owner.id) ?? [], assignmentCount: assignmentsByOwner.get(owner.id) ?? 0 })) })
  } catch (error) { next(error) }
})

rentalAdminRouter.get('/shop-rental/products', requireRentalAdmin(), async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Rental shop products are temporarily unavailable.' } })
  const input = z.object({ q: z.string().trim().max(120).optional(), status: z.enum(['pending_payment', 'pending_approval', 'published', 'sold', 'expired', 'suspended', 'removed']).optional(), page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(50).default(25) }).safeParse(request.query)
  if (!input.success) return response.status(400).json({ error: { code: 'INVALID_RENTAL_PRODUCT_QUERY', message: 'Product filters are invalid.' } })
  try {
    const conditions = [ne(marketplaceProducts.status, 'removed')]
    if (input.data.status === 'pending_approval') conditions[0] = inArray(marketplaceProducts.status, ['pending_payment', 'pending_approval'])
    else if (input.data.status) conditions[0] = eq(marketplaceProducts.status, input.data.status)
    if (input.data.q) conditions.push(or(ilike(marketplaceProducts.title, `%${input.data.q}%`), ilike(marketplaceShops.name, `%${input.data.q}%`), ilike(marketplaceSellers.name, `%${input.data.q}%`))!)
    const where = and(...conditions)
    const [rows, totals] = await Promise.all([
      database.select({ id: marketplaceProducts.id, reference: marketplaceProducts.reference, slug: marketplaceProducts.slug, title: marketplaceProducts.title, status: marketplaceProducts.status, featured: marketplaceProducts.featured, priceKes: marketplaceProducts.priceKes, condition: marketplaceProducts.condition, createdAt: marketplaceProducts.createdAt, category: marketplaceCategories.name, shopName: marketplaceShops.name, sellerName: marketplaceSellers.name })
        .from(marketplaceProducts).innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id)).innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id)).innerJoin(marketplaceShops, eq(marketplaceProducts.shopId, marketplaceShops.id)).where(where)
        .orderBy(desc(marketplaceProducts.createdAt)).limit(input.data.limit).offset((input.data.page - 1) * input.data.limit),
      database.select({ total: count() }).from(marketplaceProducts).innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id)).innerJoin(marketplaceShops, eq(marketplaceProducts.shopId, marketplaceShops.id)).where(where),
    ])
    const productIds = rows.map((row) => row.id)
    const images = productIds.length ? await database.select({ productId: marketplaceProductImages.productId, imageUrl: marketplaceProductImages.imageUrl, isPrimary: marketplaceProductImages.isPrimary }).from(marketplaceProductImages).where(inArray(marketplaceProductImages.productId, productIds)).orderBy(desc(marketplaceProductImages.isPrimary), marketplaceProductImages.sortOrder) : []
    const imageByProduct = new Map<string, string>()
    for (const image of images) if (!imageByProduct.has(image.productId)) imageByProduct.set(image.productId, image.imageUrl)
    response.json({ data: rows.map((row) => ({ ...row, status: rentalProductDisplayStatus(row.status), imageUrl: imageByProduct.get(row.id) ?? null })), pagination: { page: input.data.page, limit: input.data.limit, total: Number(totals[0]?.total ?? 0), hasMore: input.data.page * input.data.limit < Number(totals[0]?.total ?? 0) } })
  } catch (error) { next(error) }
})

rentalAdminRouter.patch('/shop-rental/products/:reference/status', requireRentalAdmin(), async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Rental shop products are temporarily unavailable.' } })
  const reference = z.string().regex(/^MH-[A-F0-9]{16}$/).safeParse(request.params.reference)
  const input = z.object({ status: z.enum(['published', 'suspended', 'sold', 'removed']).optional(), featured: z.boolean().optional() }).refine((value) => value.status !== undefined || value.featured !== undefined).safeParse(request.body)
  if (!reference.success || !input.success) return response.status(400).json({ error: { code: 'INVALID_RENTAL_PRODUCT_ACTION', message: 'Choose a valid product action.' } })
  try {
    const [product] = await database.select({ id: marketplaceProducts.id }).from(marketplaceProducts).where(eq(marketplaceProducts.reference, reference.data)).limit(1)
    if (!product) return response.status(404).json({ error: { code: 'RENTAL_PRODUCT_NOT_FOUND', message: 'The rental shop product could not be found.' } })
    await database.update(marketplaceProducts).set({ ...(input.data.status ? { status: input.data.status, ...(input.data.status === 'published' ? { publishedAt: new Date() } : {}) } : {}), ...(input.data.featured !== undefined ? { featured: input.data.featured } : {}), updatedAt: new Date() }).where(eq(marketplaceProducts.id, product.id))
    await database.insert(marketplaceAuditLogs).values({ adminUserId: adminSession(response).id, action: 'rental_product.status_changed', resourceType: 'marketplace_product', resourceId: product.id, metadata: input.data })
    response.json({ data: { reference: reference.data, ...input.data } })
  } catch (error) { next(error) }
})

const physicalAssignmentSchema = z.object({
  sellerAccountId: z.string().uuid().optional(),
  applicationId: z.string().uuid().optional(),
  startsAt: z.string().datetime({ offset: true }),
  billingStartsAt: z.string().datetime({ offset: true }),
  rentDueDay: z.number().int().min(1).max(28).default(1),
  agreementDurationMonths: z.number().int().min(1).max(120).default(12),
  specialConditions: z.string().trim().max(4000).optional(),
}).strict().refine((value) => Boolean(value.sellerAccountId || value.applicationId))

const physicalUnitSchema = z.object({
  unitNumber: z.string().trim().max(13).regex(/^(?:SHOP-)?\d{1,8}$/i, 'Use the SHOP-0001 number format.').transform((value) => `SHOP-${value.replace(/^SHOP-/i, '').padStart(4, '0')}`),
  name: z.string().trim().min(2).max(160),
  building: z.string().trim().min(2).max(160),
  market: z.string().trim().min(2).max(160),
  countyId: z.string().uuid().nullable().optional(),
  town: z.string().trim().min(2).max(120),
  exactLocation: z.string().trim().min(2).max(240),
  floor: z.string().trim().max(40).nullable().optional(),
  sizeSqm: z.number().int().positive().max(100_000).nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  monthlyRentKes: z.number().int().positive().max(100_000_000),
  securityDepositKes: z.number().int().min(0).max(100_000_000).default(0),
  description: z.string().trim().max(4000).nullable().optional(),
  facilities: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
  photographs: z.array(z.string().url().max(2048)).max(10).default([]),
}).strict()

rentalAdminRouter.get('/shop-rental/tenancies', requireRentalAdmin(), async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Rental tenancies are temporarily unavailable.' } })
  const parsed = z.object({ status: z.enum(['draft', 'active', 'expiring', 'expired', 'terminated']).optional(), page: z.coerce.number().int().min(1).default(1) }).safeParse(request.query)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_TENANCY_QUERY', message: 'Tenancy filters are invalid.' } })
  try {
    const conditions = parsed.data.status ? [eq(marketplaceRentalTenancies.status, parsed.data.status)] : []
    const rows = await database.select({
      id: marketplaceRentalTenancies.id,
      tenancyReference: marketplaceRentalTenancies.tenancyReference,
      status: marketplaceRentalTenancies.status,
      startsAt: marketplaceRentalTenancies.startsAt,
      endsAt: marketplaceRentalTenancies.endsAt,
      monthlyRentKes: marketplaceRentalTenancies.monthlyRentKes,
      securityDepositKes: marketplaceRentalTenancies.securityDepositKes,
      unitNumber: marketplaceRentalUnits.unitNumber,
      unitName: marketplaceRentalUnits.name,
      sellerEmail: marketplaceSellerAccounts.email,
      sellerStatus: marketplaceSellerAccounts.status,
    }).from(marketplaceRentalTenancies)
      .innerJoin(marketplaceRentalUnits, eq(marketplaceRentalTenancies.unitId, marketplaceRentalUnits.id))
      .innerJoin(marketplaceSellerAccounts, eq(marketplaceRentalTenancies.sellerAccountId, marketplaceSellerAccounts.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(marketplaceRentalTenancies.createdAt)).limit(50).offset((parsed.data.page - 1) * 50)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: rows, pagination: { page: parsed.data.page, limit: 50 } })
  } catch (error) { next(error) }
})

rentalAdminRouter.get('/shop-rental/invoices', requireRentalAdmin(), async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Rental invoices are temporarily unavailable.' } })
  const parsed = z.object({ status: z.enum(['pending', 'paid', 'partially_paid', 'overdue', 'reversed', 'cancelled']).optional(), page: z.coerce.number().int().min(1).default(1) }).safeParse(request.query)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_INVOICE_QUERY', message: 'Invoice filters are invalid.' } })
  try {
    const conditions = parsed.data.status ? [eq(marketplaceRentalInvoices.status, parsed.data.status)] : []
    const rows = await database.select({
      id: marketplaceRentalInvoices.id,
      invoiceReference: marketplaceRentalInvoices.invoiceReference,
      billingPeriod: marketplaceRentalInvoices.billingPeriod,
      dueAt: marketplaceRentalInvoices.dueAt,
      amountKes: marketplaceRentalInvoices.amountKes,
      paidKes: marketplaceRentalInvoices.paidKes,
      balanceKes: marketplaceRentalInvoices.balanceKes,
      status: marketplaceRentalInvoices.status,
      tenancyReference: marketplaceRentalTenancies.tenancyReference,
      sellerEmail: marketplaceSellerAccounts.email,
    }).from(marketplaceRentalInvoices)
      .innerJoin(marketplaceRentalTenancies, eq(marketplaceRentalInvoices.tenancyId, marketplaceRentalTenancies.id))
      .innerJoin(marketplaceSellerAccounts, eq(marketplaceRentalInvoices.sellerAccountId, marketplaceSellerAccounts.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(marketplaceRentalInvoices.dueAt)).limit(50).offset((parsed.data.page - 1) * 50)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: rows, pagination: { page: parsed.data.page, limit: 50 } })
  } catch (error) { next(error) }
})

rentalAdminRouter.post('/shop-rental/payments/:id/reconcile', requireRentalAdmin(), async (request, response, next) => {
  const id = z.string().uuid().safeParse(request.params.id)
  const input = z.object({ status: z.enum(['pending', 'succeeded', 'failed', 'reversed', 'refunded']), transactionCode: z.string().trim().min(3).max(64).nullable().optional(), receiptUrl: z.string().url().max(2048).nullable().optional(), paidAmountKes: z.number().int().min(0).max(100_000_000).optional(), note: z.string().trim().min(5).max(1000).optional() }).strict().safeParse(request.body)
  if (!id.success || !input.success) return response.status(400).json({ error: { code: 'INVALID_RENTAL_RECONCILIATION', message: 'Provide a valid payment state and reconciliation details.' } })
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Rental payment reconciliation is temporarily unavailable.' } })
  try {
    const actor = adminSession(response)
    const reconciled = await database.transaction(async (transaction) => {
      const [payment] = await transaction.select({ id: marketplaceRentalPayments.id, invoiceId: marketplaceRentalPayments.invoiceId, amountKes: marketplaceRentalPayments.amountKes, status: marketplaceRentalPayments.status }).from(marketplaceRentalPayments).where(eq(marketplaceRentalPayments.id, id.data)).for('update').limit(1)
      if (!payment) return null
      const verifiedAt = input.data.status === 'succeeded' ? new Date() : null
      await transaction.update(marketplaceRentalPayments).set({ status: input.data.status, transactionCode: input.data.transactionCode ?? null, receiptUrl: input.data.receiptUrl ?? null, verifiedAt, updatedAt: new Date() }).where(eq(marketplaceRentalPayments.id, payment.id))
      if (input.data.status === 'succeeded') {
        const paidAmount = input.data.paidAmountKes ?? Number(payment.amountKes)
        const [invoice] = await transaction.select({ amountKes: marketplaceRentalInvoices.amountKes, paidKes: marketplaceRentalInvoices.paidKes }).from(marketplaceRentalInvoices).where(eq(marketplaceRentalInvoices.id, payment.invoiceId)).for('update').limit(1)
        if (invoice) {
          const paidKes = Math.min(Number(invoice.amountKes), Number(invoice.paidKes) + paidAmount)
          const balanceKes = Math.max(0, Number(invoice.amountKes) - paidKes)
          await transaction.update(marketplaceRentalInvoices).set({ paidKes, balanceKes, status: balanceKes === 0 ? 'paid' : 'partially_paid', updatedAt: new Date() }).where(eq(marketplaceRentalInvoices.id, payment.invoiceId))
        }
      }
      await transaction.insert(marketplaceAuditLogs).values({ adminUserId: actor.id, action: 'rental.payment_reconciled', resourceType: 'marketplace_rental_payment', resourceId: payment.id, metadata: { status: input.data.status, previousStatus: payment.status, transactionCode: input.data.transactionCode ?? null, paidAmountKes: input.data.paidAmountKes ?? null, note: input.data.note ?? null } })
      return payment
    })
    if (!reconciled) return response.status(404).json({ error: { code: 'RENTAL_PAYMENT_NOT_FOUND', message: 'The rental payment could not be found.' } })
    response.json({ data: { id: id.data, reconciled: true, status: input.data.status } })
  } catch (error) { next(error) }
})

rentalAdminRouter.get('/shop-rental/payments', requireRentalAdmin(), async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Rental payments are temporarily unavailable.' } })
  const parsed = z.object({ status: z.enum(['pending', 'succeeded', 'failed', 'reversed', 'refunded']).optional(), page: z.coerce.number().int().min(1).default(1) }).safeParse(request.query)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_PAYMENT_QUERY', message: 'Payment filters are invalid.' } })
  try {
    const conditions = parsed.data.status ? [eq(marketplaceRentalPayments.status, parsed.data.status)] : []
    const rows = await database.select({
      id: marketplaceRentalPayments.id,
      paymentReference: marketplaceRentalPayments.paymentReference,
      amountKes: marketplaceRentalPayments.amountKes,
      paymentMethod: marketplaceRentalPayments.paymentMethod,
      transactionCode: marketplaceRentalPayments.transactionCode,
      status: marketplaceRentalPayments.status,
      verifiedAt: marketplaceRentalPayments.verifiedAt,
      receiptUrl: marketplaceRentalPayments.receiptUrl,
      createdAt: marketplaceRentalPayments.createdAt,
      invoiceReference: marketplaceRentalInvoices.invoiceReference,
      sellerEmail: marketplaceSellerAccounts.email,
    }).from(marketplaceRentalPayments)
      .innerJoin(marketplaceRentalInvoices, eq(marketplaceRentalPayments.invoiceId, marketplaceRentalInvoices.id))
      .innerJoin(marketplaceSellerAccounts, eq(marketplaceRentalPayments.sellerAccountId, marketplaceSellerAccounts.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(marketplaceRentalPayments.createdAt)).limit(50).offset((parsed.data.page - 1) * 50)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: rows, pagination: { page: parsed.data.page, limit: 50 } })
  } catch (error) { next(error) }
})

rentalAdminRouter.get('/shop-rental/maintenance', requireRentalAdmin(), async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Rental maintenance requests are temporarily unavailable.' } })
  const parsed = z.object({ status: z.enum(['open', 'assigned', 'in_progress', 'completed', 'rejected']).optional(), page: z.coerce.number().int().min(1).default(1) }).safeParse(request.query)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_MAINTENANCE_QUERY', message: 'Maintenance filters are invalid.' } })
  try {
    const conditions = parsed.data.status ? [eq(marketplaceRentalMaintenance.status, parsed.data.status)] : []
    const rows = await database.select({
      id: marketplaceRentalMaintenance.id,
      requestReference: marketplaceRentalMaintenance.requestReference,
      description: marketplaceRentalMaintenance.description,
      priority: marketplaceRentalMaintenance.priority,
      status: marketplaceRentalMaintenance.status,
      assignedPersonnel: marketplaceRentalMaintenance.assignedPersonnel,
      repairCostKes: marketplaceRentalMaintenance.repairCostKes,
      resolutionNotes: marketplaceRentalMaintenance.resolutionNotes,
      createdAt: marketplaceRentalMaintenance.createdAt,
      unitNumber: marketplaceRentalUnits.unitNumber,
      unitName: marketplaceRentalUnits.name,
      sellerEmail: marketplaceSellerAccounts.email,
    }).from(marketplaceRentalMaintenance)
      .innerJoin(marketplaceRentalUnits, eq(marketplaceRentalMaintenance.unitId, marketplaceRentalUnits.id))
      .innerJoin(marketplaceSellerAccounts, eq(marketplaceRentalMaintenance.sellerAccountId, marketplaceSellerAccounts.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(marketplaceRentalMaintenance.createdAt)).limit(50).offset((parsed.data.page - 1) * 50)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: rows, pagination: { page: parsed.data.page, limit: 50 } })
  } catch (error) { next(error) }
})

rentalAdminRouter.patch('/shop-rental/maintenance/:id', requireRentalAdmin(), async (request, response, next) => {
  const id = z.string().uuid().safeParse(request.params.id)
  const input = z.object({ status: z.enum(['open', 'assigned', 'in_progress', 'completed', 'rejected']), assignedPersonnel: z.string().trim().min(1).max(160).nullable().optional(), repairCostKes: z.number().int().min(0).max(100_000_000).optional(), resolutionNotes: z.string().trim().max(4000).nullable().optional() }).strict().safeParse(request.body)
  if (!id.success || !input.success) return response.status(400).json({ error: { code: 'INVALID_MAINTENANCE_UPDATE', message: 'Check the maintenance status and details.' } })
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Rental maintenance is temporarily unavailable.' } })
  try {
    const actor = adminSession(response)
    const [updated] = await database.transaction(async (transaction) => {
      const result = await transaction.update(marketplaceRentalMaintenance).set({
        status: input.data.status,
        assignedPersonnel: input.data.assignedPersonnel ?? null,
        repairCostKes: input.data.repairCostKes ?? 0,
        resolutionNotes: input.data.resolutionNotes ?? null,
        resolvedAt: ['completed', 'rejected'].includes(input.data.status) ? new Date() : null,
        updatedAt: new Date(),
      }).where(eq(marketplaceRentalMaintenance.id, id.data)).returning({ id: marketplaceRentalMaintenance.id })
      if (result[0]) await transaction.insert(marketplaceAuditLogs).values({ adminUserId: actor.id, action: 'rental.maintenance_updated', resourceType: 'marketplace_rental_maintenance', resourceId: id.data, metadata: { status: input.data.status } })
      return result
    })
    if (!updated) return response.status(404).json({ error: { code: 'MAINTENANCE_REQUEST_NOT_FOUND', message: 'The maintenance request could not be found.' } })
    response.json({ data: { id: id.data, status: input.data.status, updated: true } })
  } catch (error) { next(error) }
})

rentalAdminRouter.post('/shop-rental/tenancies/:id/renew', requireRentalAdmin(), async (request, response, next) => {
  const id = z.string().uuid().safeParse(request.params.id)
  const input = z.object({ months: z.number().int().min(1).max(120).default(12) }).strict().safeParse(request.body)
  if (!id.success || !input.success) return response.status(400).json({ error: { code: 'INVALID_TENANCY_RENEWAL', message: 'Provide a valid tenancy and renewal period.' } })
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Tenancy renewal is temporarily unavailable.' } })
  try {
    const actor = adminSession(response)
    const renewed = await database.transaction(async (transaction) => {
      const [tenancy] = await transaction.select({ id: marketplaceRentalTenancies.id, endsAt: marketplaceRentalTenancies.endsAt, status: marketplaceRentalTenancies.status, sellerAccountId: marketplaceRentalTenancies.sellerAccountId }).from(marketplaceRentalTenancies).where(eq(marketplaceRentalTenancies.id, id.data)).for('update').limit(1)
      if (!tenancy || !['active', 'expiring'].includes(tenancy.status)) return null
      const base = tenancy.endsAt > new Date() ? tenancy.endsAt : new Date()
      const endsAt = new Date(base)
      endsAt.setUTCMonth(endsAt.getUTCMonth() + input.data.months)
      await transaction.update(marketplaceRentalTenancies).set({ endsAt, status: 'active', updatedAt: new Date() }).where(eq(marketplaceRentalTenancies.id, tenancy.id))
      await transaction.insert(marketplaceRentalNotifications).values({ recipientRole: 'rental_seller', recipientAccountId: tenancy.sellerAccountId, type: 'tenancy_renewed', title: 'Tenancy renewed', body: `Your tenancy has been renewed until ${endsAt.toISOString().slice(0, 10)}.` })
      await transaction.insert(marketplaceAuditLogs).values({ adminUserId: actor.id, action: 'rental.tenancy_renewed', resourceType: 'marketplace_rental_tenancy', resourceId: tenancy.id, metadata: { months: input.data.months, endsAt: endsAt.toISOString() } })
      return endsAt
    })
    if (!renewed) return response.status(409).json({ error: { code: 'TENANCY_NOT_RENEWABLE', message: 'Only active or expiring tenancies can be renewed.' } })
    response.json({ data: { id: id.data, endsAt: renewed.toISOString(), renewed: true } })
  } catch (error) { next(error) }
})

rentalAdminRouter.post('/shop-rental/tenancies/:id/terminate', requireRentalAdmin(), async (request, response, next) => {
  const id = z.string().uuid().safeParse(request.params.id)
  const input = z.object({ reason: z.string().trim().min(5).max(1000) }).strict().safeParse(request.body)
  if (!id.success || !input.success) return response.status(400).json({ error: { code: 'INVALID_TENANCY_TERMINATION', message: 'Provide a valid tenancy and termination reason.' } })
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Tenancy termination is temporarily unavailable.' } })
  try {
    const actor = adminSession(response)
    const terminated = await database.transaction(async (transaction) => {
      const [tenancy] = await transaction.select({ id: marketplaceRentalTenancies.id, assignmentId: marketplaceRentalTenancies.assignmentId, unitId: marketplaceRentalTenancies.unitId, sellerAccountId: marketplaceRentalTenancies.sellerAccountId, status: marketplaceRentalTenancies.status }).from(marketplaceRentalTenancies).where(eq(marketplaceRentalTenancies.id, id.data)).for('update').limit(1)
      if (!tenancy || ['expired', 'terminated'].includes(tenancy.status)) return null
      const now = new Date()
      await transaction.update(marketplaceRentalTenancies).set({ status: 'terminated', updatedAt: now }).where(eq(marketplaceRentalTenancies.id, tenancy.id))
      await transaction.update(marketplaceRentalAssignments).set({ status: 'terminated', terminatedAt: now, terminationReason: input.data.reason, updatedAt: now }).where(eq(marketplaceRentalAssignments.id, tenancy.assignmentId))
      await transaction.update(marketplaceRentalUnits).set({ status: 'available', updatedAt: now }).where(eq(marketplaceRentalUnits.id, tenancy.unitId))
      await transaction.insert(marketplaceRentalNotifications).values({ recipientRole: 'rental_seller', recipientAccountId: tenancy.sellerAccountId, type: 'tenancy_terminated', title: 'Tenancy terminated', body: `Your tenancy was terminated: ${input.data.reason}` })
      await transaction.insert(marketplaceAuditLogs).values({ adminUserId: actor.id, action: 'rental.tenancy_terminated', resourceType: 'marketplace_rental_tenancy', resourceId: tenancy.id, metadata: { reason: input.data.reason, unitId: tenancy.unitId } })
      return tenancy
    })
    if (!terminated) return response.status(409).json({ error: { code: 'TENANCY_NOT_TERMINABLE', message: 'This tenancy is already closed.' } })
    response.json({ data: { id: id.data, terminated: true } })
  } catch (error) { next(error) }
})

rentalAdminRouter.post('/shop-rental/tenancies/:id/reassign', requireRentalAdmin(), async (request, response, next) => {
  const id = z.string().uuid().safeParse(request.params.id)
  const input = z.object({ unitId: z.string().uuid(), reason: z.string().trim().min(5).max(1000) }).strict().safeParse(request.body)
  if (!id.success || !input.success) return response.status(400).json({ error: { code: 'INVALID_TENANCY_REASSIGNMENT', message: 'Select an available shop and provide a reassignment reason.' } })
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Tenancy reassignment is temporarily unavailable.' } })
  try {
    const actor = adminSession(response)
    const reassigned = await database.transaction(async (transaction) => {
      const [tenancy] = await transaction.select({ id: marketplaceRentalTenancies.id, assignmentId: marketplaceRentalTenancies.assignmentId, unitId: marketplaceRentalTenancies.unitId, sellerAccountId: marketplaceRentalTenancies.sellerAccountId, startsAt: marketplaceRentalTenancies.startsAt, endsAt: marketplaceRentalTenancies.endsAt, monthlyRentKes: marketplaceRentalTenancies.monthlyRentKes, status: marketplaceRentalTenancies.status }).from(marketplaceRentalTenancies).where(eq(marketplaceRentalTenancies.id, id.data)).for('update').limit(1)
      if (!tenancy || !['active', 'expiring'].includes(tenancy.status)) return { kind: 'not-active' as const }
      const [newUnit] = await transaction.select({ id: marketplaceRentalUnits.id, status: marketplaceRentalUnits.status, monthlyRentKes: marketplaceRentalUnits.monthlyRentKes, securityDepositKes: marketplaceRentalUnits.securityDepositKes }).from(marketplaceRentalUnits).where(eq(marketplaceRentalUnits.id, input.data.unitId)).for('update').limit(1)
      if (!newUnit || newUnit.status !== 'available') return { kind: 'unit-unavailable' as const }
      const now = new Date()
      await transaction.update(marketplaceRentalAssignments).set({ status: 'reassigned', terminatedAt: now, terminationReason: input.data.reason, updatedAt: now }).where(eq(marketplaceRentalAssignments.id, tenancy.assignmentId))
      await transaction.update(marketplaceRentalTenancies).set({ status: 'terminated', updatedAt: now }).where(eq(marketplaceRentalTenancies.id, tenancy.id))
      await transaction.update(marketplaceRentalUnits).set({ status: 'available', updatedAt: now }).where(eq(marketplaceRentalUnits.id, tenancy.unitId))
      const assignmentReference = `RA-${randomBytes(8).toString('hex').toUpperCase()}`
      const [assignment] = await transaction.insert(marketplaceRentalAssignments).values({ assignmentReference, unitId: newUnit.id, sellerAccountId: tenancy.sellerAccountId, tenancyStartAt: tenancy.startsAt, billingStartAt: now, rentDueDay: 1, agreementDurationMonths: 12, monthlyRentKes: newUnit.monthlyRentKes, securityDepositKes: newUnit.securityDepositKes, status: 'active', assignedByAdminId: actor.id, specialConditions: input.data.reason }).returning({ id: marketplaceRentalAssignments.id })
      if (!assignment) throw new Error('Reassignment could not create a new assignment.')
      const tenancyReference = `RT-${randomBytes(8).toString('hex').toUpperCase()}`
      await transaction.insert(marketplaceRentalTenancies).values({ tenancyReference, assignmentId: assignment.id, unitId: newUnit.id, sellerAccountId: tenancy.sellerAccountId, startsAt: now, endsAt: tenancy.endsAt, monthlyRentKes: newUnit.monthlyRentKes, securityDepositKes: newUnit.securityDepositKes, status: 'active' })
      await transaction.update(marketplaceRentalUnits).set({ status: 'occupied', updatedAt: now }).where(eq(marketplaceRentalUnits.id, newUnit.id))
      await transaction.insert(marketplaceRentalNotifications).values({ recipientRole: 'rental_seller', recipientAccountId: tenancy.sellerAccountId, type: 'tenancy_reassigned', title: 'Shop reassigned', body: `Your tenancy was reassigned to a different shop: ${input.data.reason}` })
      await transaction.insert(marketplaceAuditLogs).values({ adminUserId: actor.id, action: 'rental.tenancy_reassigned', resourceType: 'marketplace_rental_tenancy', resourceId: tenancy.id, metadata: { reason: input.data.reason, oldUnitId: tenancy.unitId, newUnitId: newUnit.id } })
      return { kind: 'reassigned' as const, assignmentReference, tenancyReference }
    })
    if (reassigned.kind === 'not-active') return response.status(409).json({ error: { code: 'TENANCY_NOT_REASSIGNABLE', message: 'Only active or expiring tenancies can be reassigned.' } })
    if (reassigned.kind === 'unit-unavailable') return response.status(409).json({ error: { code: 'RENTAL_UNIT_UNAVAILABLE', message: 'The selected shop is not available.' } })
    response.status(201).json({ data: reassigned })
  } catch (error) { next(error) }
})

rentalAdminRouter.get('/shop-rental/units', requireRentalAdmin(), async (_request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Physical rental units are temporarily unavailable.' } })
  try {
    const units = await database.select({
      id: marketplaceRentalUnits.id,
      unitNumber: marketplaceRentalUnits.unitNumber,
      name: marketplaceRentalUnits.name,
      building: marketplaceRentalUnits.building,
      market: marketplaceRentalUnits.market,
      town: marketplaceRentalUnits.town,
      exactLocation: marketplaceRentalUnits.exactLocation,
      floor: marketplaceRentalUnits.floor,
      sizeSqm: marketplaceRentalUnits.sizeSqm,
      monthlyRentKes: marketplaceRentalUnits.monthlyRentKes,
      securityDepositKes: marketplaceRentalUnits.securityDepositKes,
      status: marketplaceRentalUnits.status,
    }).from(marketplaceRentalUnits).orderBy(marketplaceRentalUnits.building, marketplaceRentalUnits.unitNumber).limit(500)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: units })
  } catch (error) { next(error) }
})

rentalAdminRouter.post('/shop-rental/units', requireRentalAdmin(), async (request, response, next) => {
  const parsed = physicalUnitSchema.safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_RENTAL_UNIT', message: 'Check the physical shop details and rental terms.' } })
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Physical rental units are temporarily unavailable.' } })
  const actor = adminSession(response)
  try {
    const [unit] = await database.transaction(async (transaction) => {
      const created = await transaction.insert(marketplaceRentalUnits).values({
        unitNumber: parsed.data.unitNumber,
        name: parsed.data.name,
        building: parsed.data.building,
        market: parsed.data.market,
        countyId: parsed.data.countyId ?? null,
        town: parsed.data.town,
        exactLocation: parsed.data.exactLocation,
        floor: parsed.data.floor ?? null,
        sizeSqm: parsed.data.sizeSqm ?? null,
        categoryId: parsed.data.categoryId ?? null,
        monthlyRentKes: parsed.data.monthlyRentKes,
        securityDepositKes: parsed.data.securityDepositKes,
        description: parsed.data.description ?? null,
        facilities: parsed.data.facilities,
        photographs: parsed.data.photographs,
      }).returning({ id: marketplaceRentalUnits.id, unitNumber: marketplaceRentalUnits.unitNumber, status: marketplaceRentalUnits.status })
      if (created[0]) await transaction.insert(marketplaceAuditLogs).values({ adminUserId: actor.id, action: 'rental.unit_created', resourceType: 'marketplace_rental_unit', resourceId: created[0].id, metadata: { unitNumber: parsed.data.unitNumber, building: parsed.data.building, market: parsed.data.market } })
      return created
    })
    response.status(201).json({ data: unit })
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === '23505') return response.status(409).json({ error: { code: 'RENTAL_UNIT_NUMBER_EXISTS', message: 'That shop number is already registered in this building and market.' } })
    next(error)
  }
})

rentalAdminRouter.post('/shop-rental/units/:unitId/assign', requireRentalAdmin(), async (request, response, next) => {
  const unitId = z.string().uuid().safeParse(request.params.unitId)
  const input = physicalAssignmentSchema.safeParse(request.body)
  if (!unitId.success || !input.success) return response.status(400).json({ error: { code: 'INVALID_RENTAL_ASSIGNMENT', message: 'Select an eligible seller and provide valid tenancy dates.' } })
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Rental assignments are temporarily unavailable.' } })
  const actor = adminSession(response)
  try {
    const result = await database.transaction(async (transaction) => {
      const [unit] = await transaction.select({ id: marketplaceRentalUnits.id, unitNumber: marketplaceRentalUnits.unitNumber, name: marketplaceRentalUnits.name, monthlyRentKes: marketplaceRentalUnits.monthlyRentKes, securityDepositKes: marketplaceRentalUnits.securityDepositKes, status: marketplaceRentalUnits.status })
        .from(marketplaceRentalUnits).where(eq(marketplaceRentalUnits.id, unitId.data)).for('update').limit(1)
      if (!unit) return { kind: 'unit-not-found' as const }
      if (unit.status !== 'available') return { kind: 'unit-unavailable' as const }

      let applicationId = input.data.applicationId ?? null
      let sellerAccountId = input.data.sellerAccountId ?? null
      if (applicationId) {
        const [application] = await transaction.select({ id: marketplaceShopRentalApplications.id, status: marketplaceShopRentalApplications.status, sellerAccountId: marketplaceShopRentalApplications.sellerAccountId })
          .from(marketplaceShopRentalApplications).where(eq(marketplaceShopRentalApplications.id, applicationId)).for('update').limit(1)
        if (!application || application.status !== 'approved' || !application.sellerAccountId) return { kind: 'applicant-ineligible' as const }
        if (sellerAccountId && sellerAccountId !== application.sellerAccountId) return { kind: 'seller-mismatch' as const }
        sellerAccountId = application.sellerAccountId
      }
      if (!sellerAccountId) return { kind: 'applicant-ineligible' as const }
      const [account] = await transaction.select({ id: marketplaceSellerAccounts.id, email: marketplaceSellerAccounts.email, status: marketplaceSellerAccounts.status, emailVerifiedAt: marketplaceSellerAccounts.emailVerifiedAt })
        .from(marketplaceSellerAccounts).where(eq(marketplaceSellerAccounts.id, sellerAccountId)).for('update').limit(1)
      if (!account || (account.status !== 'active' && !(account.status === 'pending' && applicationId)) || (account.status === 'active' && !account.emailVerifiedAt)) return { kind: 'seller-ineligible' as const }

      const [existingAssignment] = await transaction.select({ id: marketplaceRentalAssignments.id })
        .from(marketplaceRentalAssignments).innerJoin(marketplaceRentalTenancies, eq(marketplaceRentalTenancies.assignmentId, marketplaceRentalAssignments.id))
        .where(and(eq(marketplaceRentalAssignments.sellerAccountId, account.id), eq(marketplaceRentalAssignments.status, 'active'), inArray(marketplaceRentalTenancies.status, ['active', 'expiring']))).limit(1)
      if (existingAssignment) return { kind: 'seller-already-assigned' as const }
      const [shop] = await transaction.select({ id: marketplaceShops.id }).from(marketplaceShops).where(eq(marketplaceShops.sellerAccountId, account.id)).limit(1)
      if (!shop) return { kind: 'shop-profile-required' as const }

      const startAt = new Date(input.data.startsAt)
      const endsAt = new Date(startAt)
      endsAt.setUTCMonth(endsAt.getUTCMonth() + input.data.agreementDurationMonths)
      const assignmentReference = `RA-${randomBytes(8).toString('hex').toUpperCase()}`
      const tenancyReference = `RT-${randomBytes(8).toString('hex').toUpperCase()}`
      const [assignment] = await transaction.insert(marketplaceRentalAssignments).values({
        assignmentReference,
        unitId: unit.id,
        sellerAccountId: account.id,
        applicationId,
        tenancyStartAt: startAt,
        billingStartAt: new Date(input.data.billingStartsAt),
        rentDueDay: input.data.rentDueDay,
        agreementDurationMonths: input.data.agreementDurationMonths,
        monthlyRentKes: unit.monthlyRentKes,
        securityDepositKes: unit.securityDepositKes,
        specialConditions: input.data.specialConditions ?? null,
        status: 'active',
        assignedByAdminId: actor.id,
      }).returning({ id: marketplaceRentalAssignments.id })
      if (!assignment) throw new Error('Rental assignment could not be created.')
      await transaction.insert(marketplaceRentalTenancies).values({
        tenancyReference,
        assignmentId: assignment.id,
        unitId: unit.id,
        sellerAccountId: account.id,
        startsAt: startAt,
        endsAt,
        monthlyRentKes: unit.monthlyRentKes,
        securityDepositKes: unit.securityDepositKes,
        status: account.status === 'active' ? 'active' : 'draft',
      })
      await transaction.update(marketplaceRentalUnits).set({ status: account.status === 'active' ? 'occupied' : 'reserved', updatedAt: new Date() }).where(eq(marketplaceRentalUnits.id, unit.id))
      await transaction.insert(marketplaceRentalNotifications).values({ recipientRole: 'rental_seller', recipientAccountId: account.id, type: 'shop_assignment', title: 'Rental shop assigned', body: `${unit.unitNumber} at ${unit.name} has been assigned to your account.` })
      await transaction.insert(marketplaceAuditLogs).values({ adminUserId: actor.id, action: 'rental.shop_assigned', resourceType: 'marketplace_rental_assignment', resourceId: assignment.id, metadata: { sellerAccountId: account.id, unitId: unit.id, applicationId, assignmentReference, tenancyReference } })

      let activationEmailQueued = false
      if (account.status === 'pending' && applicationId) {
        const now = new Date()
        const [activeToken] = await transaction.select({ id: marketplaceShopActivationTokens.id }).from(marketplaceShopActivationTokens)
          .where(and(eq(marketplaceShopActivationTokens.sellerAccountId, account.id), eq(marketplaceShopActivationTokens.applicationId, applicationId), isNull(marketplaceShopActivationTokens.consumedAt), gt(marketplaceShopActivationTokens.expiresAt, now))).limit(1)
        if (!activeToken) {
          const rawToken = randomBytes(32).toString('base64url')
          await transaction.insert(marketplaceShopActivationTokens).values({ sellerAccountId: account.id, applicationId, tokenHash: tokenHash(rawToken), expiresAt: new Date(now.getTime() + 72 * 60 * 60_000) })
          const baseUrl = process.env.PLATFORM_ORIGIN || 'http://127.0.0.1:5178'
          await enqueueMarketplaceEmail(transaction, { eventKey: `rental-assignment:${assignment.id}:activation`, to: account.email, kind: 'shop_account_activation', data: { name: account.email, businessName: unit.name, shopName: unit.name, applicationReference: assignmentReference, actionUrl: `${baseUrl}/shops/activate?token=${encodeURIComponent(rawToken)}` } })
          activationEmailQueued = true
        }
      }
      return { kind: 'assigned' as const, assignmentReference, tenancyReference, activationEmailQueued, status: account.status === 'active' ? 'active' : 'pending_activation' }
    })
    if (result.kind === 'unit-not-found') return response.status(404).json({ error: { code: 'RENTAL_UNIT_NOT_FOUND', message: 'The rental shop could not be found.' } })
    if (result.kind === 'unit-unavailable') return response.status(409).json({ error: { code: 'RENTAL_UNIT_UNAVAILABLE', message: 'Only available shops can be assigned.' } })
    if (result.kind === 'applicant-ineligible') return response.status(409).json({ error: { code: 'RENTAL_APPLICANT_INELIGIBLE', message: 'The rental application must be approved and linked to an account first.' } })
    if (result.kind === 'seller-mismatch') return response.status(409).json({ error: { code: 'RENTAL_SELLER_MISMATCH', message: 'The selected account does not belong to this approved application.' } })
    if (result.kind === 'seller-ineligible') return response.status(409).json({ error: { code: 'RENTAL_SELLER_INELIGIBLE', message: 'The seller must have an active verified account or an approved application awaiting activation.' } })
    if (result.kind === 'seller-already-assigned') return response.status(409).json({ error: { code: 'RENTAL_SELLER_ALREADY_ASSIGNED', message: 'This seller already has an active rental assignment.' } })
    if (result.kind === 'shop-profile-required') return response.status(409).json({ error: { code: 'RENTAL_PUBLIC_SHOP_REQUIRED', message: 'Link an existing public MATRIX shop profile before assigning a physical shop.' } })
    response.status(201).json({ data: result })
  } catch (error) { next(error) }
})

rentalAdminRouter.get('/shop-rental/shops', requireRentalAdmin(), async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Shop accounts are temporarily unavailable.' } })
  const parsed = z.object({ q: z.string().trim().max(160).optional(), page: z.coerce.number().int().min(1).default(1) }).safeParse(request.query)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_SHOP_QUERY', message: 'Shop account filters are invalid.' } })
  try {
    const conditions = parsed.data.q ? [or(
      ilike(marketplaceShops.name, `%${parsed.data.q}%`),
      ilike(marketplaceSellerAccounts.email, `%${parsed.data.q}%`),
      ilike(marketplaceSellers.name, `%${parsed.data.q}%`),
    )!] : []
    const shops = await database.select({
      id: marketplaceShops.id,
      name: marketplaceShops.name,
      slug: marketplaceShops.slug,
      status: marketplaceShops.status,
      createdAt: marketplaceShops.createdAt,
      sellerAccountId: marketplaceSellerAccounts.id,
      accountEmail: marketplaceSellerAccounts.email,
      accountStatus: marketplaceSellerAccounts.status,
      emailVerifiedAt: marketplaceSellerAccounts.emailVerifiedAt,
      sellerName: marketplaceSellers.name,
      phone: marketplaceSellers.phone,
      county: marketplaceCounties.name,
      town: marketplaceSellers.town,
    }).from(marketplaceShops)
      .innerJoin(marketplaceSellerAccounts, eq(marketplaceShops.sellerAccountId, marketplaceSellerAccounts.id))
      .leftJoin(marketplaceSellers, eq(marketplaceShops.sellerId, marketplaceSellers.id))
      .leftJoin(marketplaceCounties, eq(marketplaceSellers.countyId, marketplaceCounties.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(marketplaceShops.createdAt)).limit(50).offset((parsed.data.page - 1) * 50)
    const shopIds = shops.map((shop) => shop.id)
    const subscriptions = shopIds.length ? await database.select({ shopId: marketplaceShopSubscriptions.shopId, status: marketplaceShopSubscriptions.status, startsAt: marketplaceShopSubscriptions.startsAt, expiresAt: marketplaceShopSubscriptions.expiresAt, planName: marketplaceRentalPlans.name, monthlyPriceKes: marketplaceRentalPlans.monthlyPriceKes, listingAllowance: marketplaceRentalPlans.listingAllowance })
        .from(marketplaceShopSubscriptions).innerJoin(marketplaceRentalPlans, eq(marketplaceShopSubscriptions.planId, marketplaceRentalPlans.id))
        .where(inArray(marketplaceShopSubscriptions.shopId, shopIds)).orderBy(desc(marketplaceShopSubscriptions.createdAt)) : []
    const subscriptionByShop = new Map<string, typeof subscriptions[number]>()
    for (const subscription of subscriptions) if (!subscriptionByShop.has(subscription.shopId)) subscriptionByShop.set(subscription.shopId, subscription)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: shops.map((shop) => ({ ...shop, subscription: subscriptionByShop.get(shop.id) ?? null })), pagination: { page: parsed.data.page, limit: 50 } })
  } catch (error) { next(error) }
})

rentalAdminRouter.patch('/shop-rental/shops/:id/status', requireRentalAdmin(), async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Shop accounts are temporarily unavailable.' } })
  const id = z.string().uuid().safeParse(request.params.id)
  const input = z.object({ status: z.enum(['active', 'suspended']) }).strict().safeParse(request.body)
  if (!id.success || !input.success) return response.status(400).json({ error: { code: 'INVALID_SHOP_STATUS', message: 'Choose a valid shop account status.' } })
  const actor = adminSession(response)
  try {
    const updated = await database.transaction(async (transaction) => {
      const [shop] = await transaction.select({ id: marketplaceShops.id, name: marketplaceShops.name, status: marketplaceShops.status, sellerAccountId: marketplaceSellerAccounts.id, accountStatus: marketplaceSellerAccounts.status, emailVerifiedAt: marketplaceSellerAccounts.emailVerifiedAt })
        .from(marketplaceShops).innerJoin(marketplaceSellerAccounts, eq(marketplaceShops.sellerAccountId, marketplaceSellerAccounts.id))
        .where(eq(marketplaceShops.id, id.data)).for('update').limit(1)
      if (!shop) return { kind: 'not-found' as const }
      if (input.data.status === 'active' && !shop.emailVerifiedAt) return { kind: 'unverified' as const }
      await transaction.update(marketplaceShops).set({ status: input.data.status, updatedAt: new Date() }).where(eq(marketplaceShops.id, id.data))
      await transaction.update(marketplaceSellerAccounts).set({ status: input.data.status, updatedAt: new Date() }).where(eq(marketplaceSellerAccounts.id, shop.sellerAccountId))
      await transaction.insert(marketplaceAuditLogs).values({ adminUserId: actor.id, action: `shop_account.${input.data.status === 'active' ? 'reactivated' : 'suspended'}`, resourceType: 'marketplace_shop', resourceId: id.data, metadata: { name: shop.name, previousShopStatus: shop.status, previousAccountStatus: shop.accountStatus } })
      return { kind: 'updated' as const }
    })
    if (updated.kind === 'not-found') return response.status(404).json({ error: { code: 'SHOP_NOT_FOUND', message: 'The shop account could not be found.' } })
    if (updated.kind === 'unverified') return response.status(409).json({ error: { code: 'SHOP_ACCOUNT_UNVERIFIED', message: 'The seller must verify their email before the account can be reactivated.' } })
    response.json({ data: { id: id.data, status: input.data.status } })
  } catch (error) { next(error) }
})

rentalAdminRouter.get('/shop-rental/applications', requireRentalAdmin(), async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Shop applications are temporarily unavailable.' } })
  const parsed = z.object({ status: z.enum(['draft', 'submitted', 'under_review', 'additional_info_required', 'approved', 'rejected', 'withdrawn']).optional(), q: z.string().trim().max(160).optional(), page: z.coerce.number().int().min(1).default(1) }).safeParse(request.query)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_APPLICATION_QUERY', message: 'Shop application filters are invalid.' } })
  try {
    const conditions = []
    if (parsed.data.status) conditions.push(eq(marketplaceShopRentalApplications.status, parsed.data.status))
    if (parsed.data.q) conditions.push(or(ilike(marketplaceShopRentalApplications.fullName, `%${parsed.data.q}%`), ilike(marketplaceShopRentalApplications.businessName, `%${parsed.data.q}%`), ilike(marketplaceShopRentalApplications.email, `%${parsed.data.q}%`))!)
    const rows = await database.select().from(marketplaceShopRentalApplications).where(conditions.length ? and(...conditions) : undefined).orderBy(desc(marketplaceShopRentalApplications.createdAt)).limit(50).offset((parsed.data.page - 1) * 50)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: rows, pagination: { page: parsed.data.page, limit: 50 } })
  } catch (error) { next(error) }
})

rentalAdminRouter.get('/shop-rental/applications/:id', requireRentalAdmin(), async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Shop applications are temporarily unavailable.' } })
  const id = z.string().uuid().safeParse(request.params.id)
  if (!id.success) return response.status(400).json({ error: { code: 'INVALID_APPLICATION', message: 'The application identifier is invalid.' } })
  try {
    const [application] = await database.select().from(marketplaceShopRentalApplications).where(eq(marketplaceShopRentalApplications.id, id.data)).limit(1)
    if (!application) return response.status(404).json({ error: { code: 'SHOP_APPLICATION_NOT_FOUND', message: 'The shop application could not be found.' } })
    const history = await database.select().from(marketplaceShopRentalApplicationHistory).where(eq(marketplaceShopRentalApplicationHistory.applicationId, id.data)).orderBy(desc(marketplaceShopRentalApplicationHistory.createdAt))
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: { application, history } })
  } catch (error) { next(error) }
})

rentalAdminRouter.post('/shop-rental/applications/:id/review', requireRentalAdmin(), async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Shop applications are temporarily unavailable.' } })
  const id = z.string().uuid().safeParse(request.params.id)
  if (!id.success) return response.status(400).json({ error: { code: 'INVALID_APPLICATION', message: 'The application identifier is invalid.' } })
  const actor = adminSession(response)
  try {
    const updated = await database.transaction(async (transaction) => {
      const [application] = await transaction.select().from(marketplaceShopRentalApplications).where(eq(marketplaceShopRentalApplications.id, id.data)).for('update').limit(1)
      if (!application || !['submitted', 'under_review', 'additional_info_required'].includes(application.status)) return null
      await transaction.update(marketplaceShopRentalApplications).set({ status: 'under_review', updatedAt: new Date() }).where(eq(marketplaceShopRentalApplications.id, id.data))
      await transaction.insert(marketplaceShopRentalApplicationHistory).values({ applicationId: id.data, adminUserId: actor.id, fromStatus: application.status, toStatus: 'under_review', note: 'Application moved into administrator review.' })
      await transaction.insert(marketplaceAuditLogs).values({ adminUserId: actor.id, action: 'shop_rental.application_under_review', resourceType: 'shop_rental_application', resourceId: id.data, metadata: {} })
      return application
    })
    if (!updated) return response.status(409).json({ error: { code: 'SHOP_APPLICATION_NOT_REVIEWABLE', message: 'This application cannot be moved into review.' } })
    response.json({ data: { id: id.data, status: 'under_review' } })
  } catch (error) { next(error) }
})

rentalAdminRouter.post('/shop-rental/applications/:id/request-information', requireRentalAdmin(), async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Shop applications are temporarily unavailable.' } })
  const id = z.string().uuid().safeParse(request.params.id)
  const input = z.object({ message: z.string().trim().min(5).max(1000) }).strict().safeParse(request.body)
  if (!id.success || !input.success) return response.status(400).json({ error: { code: 'INVALID_INFORMATION_REQUEST', message: 'Provide a valid application and request message.' } })
  const actor = adminSession(response)
  try {
    const updated = await database.transaction(async (transaction) => {
      const [application] = await transaction.select().from(marketplaceShopRentalApplications).where(eq(marketplaceShopRentalApplications.id, id.data)).for('update').limit(1)
      if (!application || ['approved', 'rejected', 'withdrawn'].includes(application.status)) return null
      await transaction.update(marketplaceShopRentalApplications).set({ status: 'additional_info_required', adminNotes: input.data.message, updatedAt: new Date() }).where(eq(marketplaceShopRentalApplications.id, id.data))
      await transaction.insert(marketplaceShopRentalApplicationHistory).values({ applicationId: id.data, adminUserId: actor.id, fromStatus: application.status, toStatus: 'additional_info_required', note: input.data.message })
      await transaction.insert(marketplaceAuditLogs).values({ adminUserId: actor.id, action: 'shop_rental.application_information_requested', resourceType: 'shop_rental_application', resourceId: id.data, metadata: { message: input.data.message } })
      await enqueueMarketplaceEmail(transaction, {
        eventKey: `shop-rental:${id.data}:information-required`,
        to: application.email,
        kind: 'shop_rental_application_information_required',
        data: { name: application.fullName, businessName: application.businessName, applicationReference: application.applicationReference, message: input.data.message },
      })
      return application
    })
    if (!updated) return response.status(409).json({ error: { code: 'SHOP_APPLICATION_NOT_REVIEWABLE', message: 'This application cannot request additional information.' } })
    response.json({ data: { id: id.data, status: 'additional_info_required' } })
  } catch (error) { next(error) }
})

rentalAdminRouter.post('/shop-rental/applications/:id/decline', requireRentalAdmin(), async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Shop applications are temporarily unavailable.' } })
  const id = z.string().uuid().safeParse(request.params.id)
  const input = z.object({ reason: z.string().trim().max(1000).optional().default('No reason provided') }).strict().safeParse(request.body)
  if (!id.success || !input.success) return response.status(400).json({ error: { code: 'INVALID_DECLINE', message: 'Provide a valid application and decline reason.' } })
  const actor = adminSession(response)
  try {
    const updated = await database.transaction(async (transaction) => {
      const [application] = await transaction.select().from(marketplaceShopRentalApplications).where(eq(marketplaceShopRentalApplications.id, id.data)).for('update').limit(1)
      if (!application || application.status === 'approved' || application.status === 'withdrawn') return null
      if (application.status === 'rejected') return application
      await transaction.update(marketplaceShopRentalApplications).set({ status: 'rejected', adminNotes: input.data.reason, updatedAt: new Date() }).where(eq(marketplaceShopRentalApplications.id, id.data))
      await transaction.insert(marketplaceShopRentalApplicationHistory).values({ applicationId: id.data, adminUserId: actor.id, fromStatus: application.status, toStatus: 'rejected', note: input.data.reason })
      await transaction.insert(marketplaceAuditLogs).values({ adminUserId: actor.id, action: 'shop_rental.application_declined', resourceType: 'shop_rental_application', resourceId: id.data, metadata: { reason: input.data.reason } })
      await enqueueMarketplaceEmail(transaction, { eventKey: `shop-rental:${id.data}:declined`, to: application.email, kind: 'shop_rental_application_declined', data: { name: application.fullName, businessName: application.businessName, applicationReference: application.applicationReference, reason: input.data.reason } })
      return application
    })
    if (!updated) return response.status(409).json({ error: { code: 'SHOP_APPLICATION_NOT_REVIEWABLE', message: 'This application is already approved or could not be found.' } })
    response.json({ data: { id: id.data, status: 'rejected' } })
  } catch (error) { next(error) }
})

rentalAdminRouter.post('/shop-rental/applications/:id/approve', requireRentalAdmin(), async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Shop applications are temporarily unavailable.' } })
  const id = z.string().uuid().safeParse(request.params.id)
  const input = z.object({ planCode: z.string().trim().min(1).max(80).optional(), shopName: z.string().trim().min(2).max(160).optional(), slug: z.string().trim().lowercase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(180).optional().or(z.literal('')) }).strict().safeParse(request.body)
  if (!id.success || !input.success) return response.status(400).json({ error: { code: 'INVALID_APPROVAL', message: 'The approval fields are invalid.' } })
  const actor = adminSession(response)
  try {
    const result = await database.transaction(async (transaction) => {
      const [application] = await transaction.select().from(marketplaceShopRentalApplications).where(eq(marketplaceShopRentalApplications.id, id.data)).for('update').limit(1)
      if (!application) return { kind: 'not-found' as const }
      if (application.status === 'approved') {
        const [existingShop] = await transaction.select({ id: marketplaceShops.id }).from(marketplaceShops).where(eq(marketplaceShops.sellerAccountId, application.sellerAccountId ?? '00000000-0000-0000-0000-000000000000')).limit(1)
        return { kind: 'already-approved' as const, shopId: existingShop?.id ?? application.shopId }
      }
      if (application.status === 'rejected' || application.status === 'withdrawn') return { kind: 'declined' as const }
      const planCode = input.data.planCode ?? application.preferredPlanCode
      let [plan] = await transaction.select().from(marketplaceRentalPlans).where(and(eq(marketplaceRentalPlans.code, planCode), eq(marketplaceRentalPlans.active, true))).limit(1)
      if (!plan) {
        const [createdPlan] = await transaction.insert(marketplaceRentalPlans).values({
          code: planCode,
          name: 'Standard',
          monthlyPriceKes: 0,
          listingAllowance: 20,
          imageAllowance: 8,
          features: ['Approved shop account', 'Product listings'],
          active: true,
        }).onConflictDoNothing({ target: marketplaceRentalPlans.code }).returning()
        plan = createdPlan ?? (await transaction.select().from(marketplaceRentalPlans).where(and(eq(marketplaceRentalPlans.code, planCode), eq(marketplaceRentalPlans.active, true))).limit(1))[0]
      }
      if (!plan) return { kind: 'plan-not-found' as const }
      const countyName = application.county.trim().toLowerCase() === 'nairobi' ? 'Nairobi City' : application.county
      let [county] = await transaction.select({ id: marketplaceCounties.id }).from(marketplaceCounties).where(ilike(marketplaceCounties.name, countyName)).limit(1)
      if (!county) {
        county = (await transaction.select({ id: marketplaceCounties.id }).from(marketplaceCounties).where(ilike(marketplaceCounties.name, `%${countyName}%`)).limit(1))[0]
      }
      if (!county) {
        const countyCodeSeed = [...countyName].reduce((total, character) => (total + character.charCodeAt(0)) % 1000, 0)
        const countyCode = String(countyCodeSeed).padStart(3, '0')
        const [createdCounty] = await transaction.insert(marketplaceCounties).values({ code: countyCode, name: application.county.trim(), active: true }).onConflictDoNothing({ target: marketplaceCounties.code }).returning({ id: marketplaceCounties.id })
        county = createdCounty ?? (await transaction.select({ id: marketplaceCounties.id }).from(marketplaceCounties).where(ilike(marketplaceCounties.name, `%${countyName}%`)).limit(1))[0]
        if (!county) {
          const [fallbackCounty] = await transaction.select({ id: marketplaceCounties.id }).from(marketplaceCounties).where(eq(marketplaceCounties.active, true)).limit(1)
          county = fallbackCounty
        }
      }
      if (!county) throw new Error('At least one active marketplace county is required.')
      let account = await transaction.select({ id: marketplaceSellerAccounts.id, status: marketplaceSellerAccounts.status, passwordHash: marketplaceSellerAccounts.passwordHash }).from(marketplaceSellerAccounts).where(eq(marketplaceSellerAccounts.email, application.email)).limit(1)
      let accountId: string
      if (account[0]) {
        accountId = account[0].id
      } else {
        const passwordHash = await bcrypt.hash(randomBytes(32).toString('hex'), 12)
        const [createdAccount] = await transaction.insert(marketplaceSellerAccounts).values({ email: application.email, passwordHash, status: 'pending', termsAcceptedAt: null }).returning({ id: marketplaceSellerAccounts.id })
        if (!createdAccount) throw new Error('Seller account was not created.')
        accountId = createdAccount.id
      }
      const shopName = input.data.shopName?.trim() || application.preferredShopName?.trim() || application.businessName
      const slug = input.data.slug?.trim() || application.preferredSlug?.trim() || shopSlugFromName(shopName)
      let uniqueSlug = slug
      const [existingSlug] = await transaction.select({ id: marketplaceShops.id }).from(marketplaceShops).where(eq(marketplaceShops.slug, uniqueSlug)).limit(1)
      if (existingSlug) {
        const suffix = application.applicationReference.toLowerCase().replace(/[^a-z0-9]/g, '').slice(-6) || String(Date.now()).slice(-6)
        uniqueSlug = `${slug}-${suffix}`.slice(0, 180)
        const [suffixConflict] = await transaction.select({ id: marketplaceShops.id }).from(marketplaceShops).where(eq(marketplaceShops.slug, uniqueSlug)).limit(1)
        if (suffixConflict) throw new Error('A unique shop URL could not be generated.')
      }
      const [existingShop] = await transaction.select({ id: marketplaceShops.id, name: marketplaceShops.name, slug: marketplaceShops.slug }).from(marketplaceShops).where(eq(marketplaceShops.sellerAccountId, accountId)).limit(1)
      if (existingShop) {
        await transaction.update(marketplaceShopRentalApplications).set({ status: 'approved', sellerAccountId: accountId, shopId: existingShop.id, preferredSlug: existingShop.slug, preferredShopName: existingShop.name, updatedAt: new Date() }).where(eq(marketplaceShopRentalApplications.id, application.id))
        await transaction.insert(marketplaceShopRentalApplicationHistory).values({ applicationId: application.id, adminUserId: actor.id, fromStatus: application.status, toStatus: 'approved', note: `Approved with existing shop ${existingShop.name}.` })
        await transaction.insert(marketplaceAuditLogs).values({ adminUserId: actor.id, action: 'shop_rental.application_approved', resourceType: 'shop_rental_application', resourceId: application.id, metadata: { shopId: existingShop.id, accountId, duplicate: true } })
        return { kind: 'already-approved' as const, shopId: existingShop.id }
      }
      let [shopCategory] = await transaction.select({ id: marketplaceShopCategories.id }).from(marketplaceShopCategories).where(and(eq(marketplaceShopCategories.name, application.businessCategory), eq(marketplaceShopCategories.active, true))).limit(1)
      if (!shopCategory) {
        const categoryName = application.businessCategory.trim() || 'General'
        const categorySlug = categoryName.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 180) || 'general'
        const [createdCategory] = await transaction.insert(marketplaceShopCategories).values({ name: categoryName, slug: categorySlug, active: true }).onConflictDoNothing({ target: marketplaceShopCategories.slug }).returning({ id: marketplaceShopCategories.id })
        shopCategory = createdCategory ?? (await transaction.select({ id: marketplaceShopCategories.id }).from(marketplaceShopCategories).where(eq(marketplaceShopCategories.slug, categorySlug)).limit(1))[0]
      }
      const [seller] = await transaction.insert(marketplaceSellers).values({ accountId, name: application.fullName, phone: application.phone, whatsapp: application.alternativePhone ?? application.phone, email: application.email, countyId: county.id, subcounty: application.town, town: application.town, area: application.businessLocation }).onConflictDoNothing().returning({ id: marketplaceSellers.id })
      let sellerId = seller?.id
      if (!sellerId) {
        const [existingSeller] = await transaction.select({ id: marketplaceSellers.id }).from(marketplaceSellers).where(eq(marketplaceSellers.accountId, accountId)).limit(1)
        sellerId = existingSeller?.id
      }
      const [shop] = await transaction.insert(marketplaceShops).values({ sellerAccountId: accountId, sellerId: sellerId ?? null, name: shopName, slug: uniqueSlug, description: application.businessDescription, categoryId: shopCategory?.id ?? null, category: application.businessCategory, status: 'active' }).returning({ id: marketplaceShops.id })
      if (!shop) throw new Error('Shop was not created.')
      await transaction.insert(marketplaceShopSubscriptions).values({ shopId: shop.id, planId: plan.id, status: 'pending', startsAt: null, expiresAt: null })
      const rawToken = randomBytes(32).toString('base64url')
      await transaction.insert(marketplaceShopActivationTokens).values({ sellerAccountId: accountId, applicationId: application.id, tokenHash: tokenHash(rawToken), expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000) })
      await transaction.update(marketplaceShopRentalApplications).set({ status: 'approved', sellerAccountId: accountId, shopId: shop.id, preferredSlug: uniqueSlug, preferredShopName: shopName, updatedAt: new Date() }).where(eq(marketplaceShopRentalApplications.id, application.id))
      await transaction.insert(marketplaceShopRentalApplicationHistory).values({ applicationId: application.id, adminUserId: actor.id, fromStatus: application.status, toStatus: 'approved', note: `Approved with plan ${plan.code} and shop ${shopName}.` })
      await transaction.insert(marketplaceAuditLogs).values({ adminUserId: actor.id, action: 'shop_rental.application_approved', resourceType: 'shop_rental_application', resourceId: application.id, metadata: { shopId: shop.id, planCode: plan.code, accountId } })
      const baseUrl = process.env.PLATFORM_ORIGIN || 'http://127.0.0.1:5178'
      await enqueueMarketplaceEmail(transaction, { eventKey: `shop-rental:${application.id}:approved`, to: application.email, kind: 'shop_rental_application_approved', data: { name: application.fullName, businessName: application.businessName, shopName, applicationReference: application.applicationReference, actionUrl: `${baseUrl}/shops/activate?token=${encodeURIComponent(rawToken)}` } })
      return { kind: 'approved' as const, accountId, shopId: shop.id }
    })
    if (result.kind === 'not-found') return response.status(404).json({ error: { code: 'SHOP_APPLICATION_NOT_FOUND', message: 'The shop application could not be found.' } })
    if (result.kind === 'declined') return response.status(409).json({ error: { code: 'SHOP_APPLICATION_DECLINED', message: 'This application was declined.' } })
    if (result.kind === 'plan-not-found') return response.status(409).json({ error: { code: 'RENTAL_PLAN_NOT_FOUND', message: 'The selected rental plan is unavailable.' } })
    if (result.kind === 'already-approved') return response.status(200).json({ data: { id: id.data, status: 'approved', shopId: result.shopId, duplicate: true } })
    response.json({ data: { id: id.data, status: 'approved', shopId: result.shopId, accountProvisioned: true, duplicate: false } })
  } catch (error) { next(error) }
})

rentalApplicationRouter.post('/shop-rental/activate', async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Shop activation is temporarily unavailable.' } })
  const parsed = z.object({ token: z.string().min(32).max(128), password: z.string().min(12).max(128), confirmPassword: z.string().min(12).max(128) }).strict().refine((value) => value.password === value.confirmPassword).safeParse(request.body)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_SHOP_ACTIVATION', message: 'Check the activation link and password.' } })
  try {
    const activated = await database.transaction(async (transaction) => {
      const [activation] = await transaction.select().from(marketplaceShopActivationTokens).where(eq(marketplaceShopActivationTokens.tokenHash, tokenHash(parsed.data.token))).for('update').limit(1)
      if (!activation || activation.consumedAt || activation.expiresAt.getTime() <= Date.now()) return false
      const passwordHash = await bcrypt.hash(parsed.data.password, 12)
      const verifiedAt = new Date()
      await transaction.update(marketplaceSellerAccounts).set({ passwordHash, status: 'active', emailVerifiedAt: verifiedAt, updatedAt: verifiedAt }).where(eq(marketplaceSellerAccounts.id, activation.sellerAccountId))
      const [activeShop] = await transaction.select({ id: marketplaceShops.id }).from(marketplaceShops).where(eq(marketplaceShops.sellerAccountId, activation.sellerAccountId)).limit(1)
      if (activeShop) {
        await transaction.update(marketplaceShops).set({ status: 'active', updatedAt: verifiedAt }).where(eq(marketplaceShops.id, activeShop.id))
        const [subscription] = await transaction.select({ id: marketplaceShopSubscriptions.id }).from(marketplaceShopSubscriptions).where(eq(marketplaceShopSubscriptions.shopId, activeShop.id)).limit(1)
        if (subscription) {
          await transaction.update(marketplaceShopSubscriptions).set({ status: 'active', startsAt: verifiedAt, expiresAt: new Date(verifiedAt.getTime() + 30 * 24 * 60 * 60 * 1000), updatedAt: verifiedAt }).where(eq(marketplaceShopSubscriptions.id, subscription.id))
        }
      }
      await transaction.update(marketplaceShopRentalApplications).set({ updatedAt: new Date() }).where(eq(marketplaceShopRentalApplications.id, activation.applicationId))
      const draftTenancies = await transaction.select({ id: marketplaceRentalTenancies.id, unitId: marketplaceRentalTenancies.unitId })
        .from(marketplaceRentalTenancies).innerJoin(marketplaceRentalAssignments, eq(marketplaceRentalAssignments.id, marketplaceRentalTenancies.assignmentId))
        .where(and(eq(marketplaceRentalAssignments.sellerAccountId, activation.sellerAccountId), eq(marketplaceRentalAssignments.status, 'active'), eq(marketplaceRentalTenancies.status, 'draft'))).for('update')
      for (const tenancy of draftTenancies) {
        await transaction.update(marketplaceRentalTenancies).set({ status: 'active', updatedAt: verifiedAt }).where(eq(marketplaceRentalTenancies.id, tenancy.id))
        await transaction.update(marketplaceRentalUnits).set({ status: 'occupied', updatedAt: verifiedAt }).where(and(eq(marketplaceRentalUnits.id, tenancy.unitId), eq(marketplaceRentalUnits.status, 'reserved')))
      }
      const [consumed] = await transaction.update(marketplaceShopActivationTokens).set({ consumedAt: verifiedAt }).where(and(eq(marketplaceShopActivationTokens.id, activation.id), isNull(marketplaceShopActivationTokens.consumedAt))).returning({ id: marketplaceShopActivationTokens.id })
      if (!consumed) return false
      return true
    })
    if (!activated) return response.status(400).json({ error: { code: 'SHOP_ACTIVATION_INVALID', message: 'The activation link is invalid, expired, or already used.' } })
    response.json({ data: { activated: true, loginPath: '/marketplace/shop-owner/login' } })
  } catch (error) { next(error) }
})
