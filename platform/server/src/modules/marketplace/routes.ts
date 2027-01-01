import { and, asc, count, desc, eq, gte, gt, ilike, inArray, isNull, lte, lt, ne, or, sql } from 'drizzle-orm'
import { Router } from 'express'
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { createSecurityRateLimiter } from '../../security/distributed-rate-limit.js'
import { database } from '../../database/connection.js'
import { safeDatabaseError } from '../../database/diagnostics.js'
import { marketplaceAdminUsers, marketplaceCategories, marketplaceContactUnlocks, marketplaceCounties, marketplacePayments, marketplaceProductImages, marketplaceProductRentalRequests, marketplaceProductReports, marketplaceProductReviews, marketplaceProductViews, marketplaceProducts, marketplaceSellers, marketplaceSettings, marketplaceShopCategories, marketplaceShops, marketplaceSubcategories } from '../../database/schema.js'
import { hashSecret, parseMarketplaceFeeRanges, resolveFeeForPrice } from './security.js'
import { parseMarketplaceSocialLinks } from './social-links.js'
import { enqueueMarketplaceEmail } from '../email/outbox.js'
import { downloadMarketplaceShareImage, marketplaceImageDeliveryUrl } from './images.js'
import { DarajaRequestError, DarajaUnavailableError, initiateStkPush } from '../payments/daraja.js'

export const marketplaceRouter = Router()
const productViewLimiter = createSecurityRateLimiter('marketplace.product-view', { windowMs: 60_000, limit: 30 })
const productReportLimiter = createSecurityRateLimiter('marketplace.product-report', { windowMs: 60 * 60_000, limit: 5 })
const productShareImageLimiter = createSecurityRateLimiter('marketplace.product-share-image', { windowMs: 60_000, limit: 12 })
const productSearchLimiter = createSecurityRateLimiter('marketplace.product-search', { windowMs: 60_000, limit: 30 })
const rentalRequestLimiter = createSecurityRateLimiter('marketplace.rental-request', { windowMs: 15 * 60_000, limit: 10 })

const rentalRequestSchema = z.object({
  productSlug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(180),
  customerName: z.string().trim().min(2).max(160),
  customerPhone: z.string().trim().min(7).max(16),
  customerEmail: z.string().trim().email().max(254),
  county: z.string().trim().max(100).optional(),
  town: z.string().trim().max(100).optional(),
  area: z.string().trim().max(160).optional(),
  startAt: z.string().datetime().optional(),
  endAt: z.string().datetime().optional(),
  quantity: z.number().int().min(1).max(5).default(1),
  purchaseMode: z.boolean().default(false),
}).refine((value) => value.purchaseMode || (value.startAt && value.endAt && new Date(value.endAt).getTime() > new Date(value.startAt).getTime()), { message: 'End date must be after start date.', path: ['endAt'] })

marketplaceRouter.post('/rental-requests', rentalRequestLimiter, async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'RENTAL_REQUESTS_UNAVAILABLE', message: 'Rental requests are temporarily unavailable.' } })
  const input = rentalRequestSchema.safeParse(request.body)
  if (!input.success) return response.status(400).json({ error: { code: 'INVALID_RENTAL_REQUEST', message: 'Check the rental dates and customer details.', details: input.error.issues } })
  try {
    const [product] = await database.select({
      id: marketplaceProducts.id,
      shopId: marketplaceProducts.shopId,
      priceKes: marketplaceProducts.priceKes,
      rentalAvailable: marketplaceProducts.rentalAvailable,
      rentalDailyRateKes: marketplaceProducts.rentalDailyRateKes,
      rentalAvailableFrom: marketplaceProducts.rentalAvailableFrom,
      rentalAvailableTo: marketplaceProducts.rentalAvailableTo,
      status: marketplaceProducts.status,
      expiresAt: marketplaceProducts.expiresAt,
    }).from(marketplaceProducts).where(and(eq(marketplaceProducts.slug, input.data.productSlug), eq(marketplaceProducts.status, 'published'), gt(marketplaceProducts.expiresAt, new Date()))).limit(1)
    if (!product?.shopId || (!input.data.purchaseMode && !product.rentalAvailable)) return response.status(404).json({ error: { code: 'RENTAL_PRODUCT_NOT_FOUND', message: 'This shop product is not available.' } })

    const now = new Date()
    const startAt = input.data.startAt ? new Date(input.data.startAt) : now
    const endAt = input.data.endAt ? new Date(input.data.endAt) : new Date(now.getTime() + 86_400_000)
    if (!input.data.purchaseMode && product.rentalAvailableFrom && startAt < product.rentalAvailableFrom) return response.status(409).json({ error: { code: 'RENTAL_DATES_UNAVAILABLE', message: 'The rental period starts before this product is available.' } })
    if (!input.data.purchaseMode && product.rentalAvailableTo && endAt > product.rentalAvailableTo) return response.status(409).json({ error: { code: 'RENTAL_DATES_UNAVAILABLE', message: 'The rental period extends beyond this product availability.' } })
    let conflict: { id: string } | undefined
    if (!input.data.purchaseMode) {
      [conflict] = await database.select({ id: marketplaceProductRentalRequests.id })
        .from(marketplaceProductRentalRequests)
        .where(and(
          eq(marketplaceProductRentalRequests.productId, product.id),
          inArray(marketplaceProductRentalRequests.status, ['pending', 'accepted', 'active']),
          lt(marketplaceProductRentalRequests.startAt, endAt),
          gt(marketplaceProductRentalRequests.endAt, startAt),
        )).limit(1)
    }
    if (conflict) return response.status(409).json({ error: { code: 'RENTAL_DATES_UNAVAILABLE', message: 'This product is unavailable for part or all of the selected rental period.' } })

    const days = input.data.purchaseMode ? 1 : Math.max(1, Math.ceil((endAt.getTime() - startAt.getTime()) / 86_400_000))
    const dailyRateKes = input.data.purchaseMode ? product.priceKes : (product.rentalDailyRateKes ?? product.priceKes)
    const estimatedTotalKes = input.data.purchaseMode ? product.priceKes * input.data.quantity : dailyRateKes * days * input.data.quantity
    const reference = `RR-${randomBytes(7).toString('hex').toUpperCase()}`
    const [requestRow] = await database.insert(marketplaceProductRentalRequests).values({
      reference,
      productId: product.id,
      shopId: product.shopId,
      customerName: input.data.customerName,
      customerPhone: input.data.customerPhone,
      customerEmail: input.data.customerEmail,
      county: input.data.county,
      town: input.data.town,
      area: input.data.area,
      startAt,
      endAt,
      quantity: input.data.quantity,
      dailyRateKes,
      estimatedTotalKes,

      status: 'pending',
    }).returning({ reference: marketplaceProductRentalRequests.reference, status: marketplaceProductRentalRequests.status, estimatedTotalKes: marketplaceProductRentalRequests.estimatedTotalKes })
    response.status(201).json({ data: { ...requestRow, startAt: startAt.toISOString(), endAt: endAt.toISOString(), quantity: input.data.quantity } })
  } catch (error) {
    if (safeDatabaseError(error)?.failureKind === 'missing_relation') return response.status(503).json({ error: { code: 'RENTAL_REQUESTS_NOT_MIGRATED', message: 'Rental requests are not enabled until the database migration is approved and applied.' } })
    next(error)
  }
})

marketplaceRouter.post('/rental-requests/:reference/payment', rentalRequestLimiter, async (request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'RENTAL_PAYMENT_UNAVAILABLE', message: 'Rental payments are temporarily unavailable.' } })
  const reference = z.string().regex(/^RR-[A-F0-9]{14}$/).safeParse(request.params.reference)
  const input = z.object({ phone: z.string().trim().min(7).max(16) }).safeParse(request.body)
  if (!reference.success || !input.success) return response.status(400).json({ error: { code: 'INVALID_RENTAL_PAYMENT', message: 'Choose a valid rental request and phone number.' } })
  try {
    const [rentalRequest] = await database.select({
      id: marketplaceProductRentalRequests.id,
      reference: marketplaceProductRentalRequests.reference,
      productId: marketplaceProductRentalRequests.productId,
      estimatedTotalKes: marketplaceProductRentalRequests.estimatedTotalKes,
      customerPhone: marketplaceProductRentalRequests.customerPhone,
      customerEmail: marketplaceProductRentalRequests.customerEmail,
      status: marketplaceProductRentalRequests.status,
    }).from(marketplaceProductRentalRequests).where(eq(marketplaceProductRentalRequests.reference, reference.data)).limit(1)
    if (!rentalRequest) return response.status(404).json({ error: { code: 'RENTAL_REQUEST_NOT_FOUND', message: 'Rental request not found.' } })
    const [rentalShop] = await database.select({ mpesaTillNumber: marketplaceShops.mpesaTillNumber })
      .from(marketplaceProductRentalRequests)
      .innerJoin(marketplaceProducts, eq(marketplaceProducts.id, marketplaceProductRentalRequests.productId))
      .innerJoin(marketplaceShops, eq(marketplaceShops.id, marketplaceProducts.shopId))
      .where(eq(marketplaceProductRentalRequests.id, rentalRequest.id)).limit(1)
    if (!rentalShop?.mpesaTillNumber) return response.status(409).json({ error: { code: 'RENTAL_PAYMENT_TILL_NOT_CONFIGURED', message: 'This shop has not configured its M-Pesa Till number yet.' } })

    const digits = input.data.phone.replace(/\D/g, '')
    const phone = digits.startsWith('254') && digits.length === 12
      ? digits
      : digits.startsWith('0') && digits.length === 10
        ? `254${digits.slice(1)}`
        : digits.length === 9 && /^[17]/.test(digits)
          ? `254${digits}`
          : ''
    if (!phone) return response.status(400).json({ error: { code: 'INVALID_PHONE', message: 'Enter a valid Kenyan M-Pesa phone number.' } })

    const [existing] = await database.select({
      id: marketplacePayments.id,
      paymentReference: marketplacePayments.paymentReference,
      status: marketplacePayments.status,
      amountKes: marketplacePayments.amountKes,
    }).from(marketplacePayments).where(and(
      eq(marketplacePayments.productId, rentalRequest.productId),
      eq(marketplacePayments.purpose, 'RENTAL_REQUEST'),
      sql`COALESCE(${marketplacePayments.providerDetails}->>'rentalRequestReference', '') = ${reference.data}`,
      inArray(marketplacePayments.status, ['initiated', 'pending', 'processing', 'ambiguous']),
    )).orderBy(desc(marketplacePayments.createdAt)).limit(1)
    if (existing) return response.status(202).json({ data: { paymentReference: existing.paymentReference, status: existing.status, amountKes: existing.amountKes, currency: 'KES', paymentPurpose: 'RENTAL_REQUEST' } })

    const paymentReference = `RRP-${randomBytes(7).toString('hex').toUpperCase()}`
    const merchantRequestId = `RRM-${randomBytes(7).toString('hex').toUpperCase()}`
    const [payment] = await database.insert(marketplacePayments).values({
      applicationId: 'MARKETHUB',
      paymentReference,
      merchantRequestId,
      purpose: 'RENTAL_REQUEST',
      productId: rentalRequest.productId,
      amountKes: rentalRequest.estimatedTotalKes,
      phone,
      customerEmail: rentalRequest.customerEmail,
      providerDetails: { rentalRequestReference: reference.data },
      status: 'initiated',
    }).returning({ id: marketplacePayments.id })
    if (!payment) throw new Error('Rental payment record could not be created.')

    try {
      const stk = await initiateStkPush({ phone, amountKes: rentalRequest.estimatedTotalKes, paymentReference, description: 'MATRIX rental booking', tillNumber: rentalShop.mpesaTillNumber })
      await database.update(marketplacePayments).set({
        checkoutRequestId: stk.CheckoutRequestID,
        merchantRequestId: stk.MerchantRequestID,
        status: 'pending',
        stkPushSubmittedAt: new Date(),
        stkPushResponseAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(marketplacePayments.id, payment.id))
      response.status(202).json({ data: { paymentReference, status: 'pending', amountKes: rentalRequest.estimatedTotalKes, currency: 'KES', paymentPurpose: 'RENTAL_REQUEST' } })
    } catch (issue) {
      const failedStatus = issue instanceof DarajaRequestError && issue.outcome === 'rejected' ? 'failed' : 'ambiguous'
      await database.update(marketplacePayments).set({
        status: failedStatus,
        failureCategory: issue instanceof DarajaRequestError ? `${issue.stage}_${issue.outcome}` : 'local_persistence_error',
        failureReason: issue instanceof DarajaRequestError ? issue.providerDescription ?? 'Safaricom did not confirm the STK request.' : 'Rental payment initiation could not be fully recorded.',
        finalizedAt: failedStatus === 'failed' ? new Date() : null,
        updatedAt: new Date(),
      }).where(eq(marketplacePayments.id, payment.id))
      if (issue instanceof DarajaUnavailableError) return response.status(503).json({ error: { code: 'RENTAL_PAYMENT_PROVIDER_UNAVAILABLE', message: 'M-Pesa payment is temporarily unavailable.' } })
      return response.status(502).json({ error: { code: 'RENTAL_PAYMENT_PROVIDER_FAILED', message: 'M-Pesa could not initiate this rental payment.' } })
    }
  } catch (error) { next(error) }
})

marketplaceRouter.get('/rental-requests/:reference/status', async (request, response, next) => {
  const reference = z.string().regex(/^RR-[A-F0-9]{14}$/).safeParse(request.params.reference)
  if (!reference.success) return response.status(404).json({ error: { code: 'RENTAL_REQUEST_NOT_FOUND', message: 'Rental request not found.' } })
  if (!database) return response.status(503).json({ error: { code: 'RENTAL_REQUESTS_UNAVAILABLE', message: 'Rental requests are temporarily unavailable.' } })
  try {
    const [row] = await database.select({ reference: marketplaceProductRentalRequests.reference, status: marketplaceProductRentalRequests.status, startAt: marketplaceProductRentalRequests.startAt, endAt: marketplaceProductRentalRequests.endAt, estimatedTotalKes: marketplaceProductRentalRequests.estimatedTotalKes, sellerResponse: marketplaceProductRentalRequests.sellerResponse }).from(marketplaceProductRentalRequests).where(eq(marketplaceProductRentalRequests.reference, reference.data)).limit(1)
    if (!row) return response.status(404).json({ error: { code: 'RENTAL_REQUEST_NOT_FOUND', message: 'Rental request not found.' } })
    const [payment] = await database.select({ status: marketplacePayments.status, paymentReference: marketplacePayments.paymentReference, amountKes: marketplacePayments.amountKes }).from(marketplacePayments).where(sql`COALESCE(${marketplacePayments.providerDetails}->>'rentalRequestReference', '') = ${reference.data}`).orderBy(desc(marketplacePayments.createdAt)).limit(1)
    response.json({ data: { ...row, payment: payment ? { status: payment.status, reference: payment.paymentReference, amountKes: payment.amountKes } : null } })
  } catch (error) { next(error) }
})

marketplaceRouter.get('/settings/footer-social-links', async (_request, response, next) => {
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace settings are temporarily unavailable.' } })
    return
  }
  try {
    const [setting] = await database.select({ value: marketplaceSettings.value }).from(marketplaceSettings).where(eq(marketplaceSettings.key, 'footer_social_links')).limit(1)
    const result = parseMarketplaceSocialLinks(setting?.value ?? {})
    response.setHeader('Cache-Control', 'public, max-age=300')
    response.json({ data: result.success ? result.data : { facebookUrl: null, instagramUrl: null, tiktokUrl: null, xUrl: null, youtubeUrl: null, telegramUrl: null, whatsappPhone: null, whatsappUrl: null, contactEmail: null, contactPhone: null } })
  } catch (error) {
    next(error)
  }
})

const listingQuery = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.string().trim().max(120).optional(),
  shop: z.string().trim().lowercase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(180).optional(),
  subcategory: z.string().trim().max(120).optional(),
  county: z.string().trim().max(100).optional(),
  subcounty: z.string().trim().max(100).optional(),
  town: z.string().trim().max(100).optional(),
  condition: z.enum(['new', 'like_new', 'good', 'fair', 'used']).optional(),
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  publishedAfter: z.coerce.date().optional(),
  publishedBefore: z.coerce.date().optional(),
  negotiable: z.enum(['true', 'false']).optional(),
  featured: z.enum(['true', 'false', 'all']).optional(),
  sort: z.enum(['newest', 'oldest', 'price_low', 'price_high', 'updated']).default('newest'),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(24),
}).refine((value) => value.minPrice === undefined || value.maxPrice === undefined || value.minPrice <= value.maxPrice, {
  message: 'Minimum price cannot exceed maximum price.',
  path: ['minPrice'],
})

marketplaceRouter.get('/categories', async (_request, response, next) => {
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace data is temporarily unavailable.' } })
    return
  }
  try {
    const categories = await database.select({ id: marketplaceCategories.id, name: marketplaceCategories.name, slug: marketplaceCategories.slug })
      .from(marketplaceCategories)
      .where(and(eq(marketplaceCategories.active, true), isNull(marketplaceCategories.parentId)))
      .orderBy(asc(marketplaceCategories.sortOrder), asc(marketplaceCategories.name))
    const subcategories = categories.length
      ? await database.select({ id: marketplaceSubcategories.id, categoryId: marketplaceSubcategories.categoryId, name: marketplaceSubcategories.name, slug: marketplaceSubcategories.slug })
        .from(marketplaceSubcategories)
        .where(and(eq(marketplaceSubcategories.active, true), inArray(marketplaceSubcategories.categoryId, categories.map(({ id }) => id))))
        .orderBy(asc(marketplaceSubcategories.sortOrder), asc(marketplaceSubcategories.name))
      : []
    response.json({ data: categories.map((item) => ({ ...item, subcategories: subcategories.filter((subcategory) => subcategory.categoryId === item.id).map(({ id, name, slug }) => ({ id, name, slug })) })) })
  } catch (error) {
    next(error)
  }
})

marketplaceRouter.get('/products', productSearchLimiter, async (request, response, next) => {
  const parsed = listingQuery.safeParse(request.query)
  if (!parsed.success) {
    response.status(400).json({ error: { code: 'INVALID_QUERY', message: 'Search filters are invalid.', details: parsed.error.issues.map(({ path, message }) => ({ field: path.join('.'), message })) } })
    return
  }
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace data is temporarily unavailable.' } })
    return
  }
  const filters = parsed.data
  if (filters.minPrice !== undefined && filters.maxPrice !== undefined && filters.minPrice > filters.maxPrice) {
    response.status(400).json({ error: { code: 'INVALID_QUERY', message: 'Minimum price cannot exceed maximum price.' } })
    return
  }
  try {
    const conditions = [eq(marketplaceProducts.status, 'published'), gt(marketplaceProducts.expiresAt, new Date()), isNull(marketplaceProducts.shopId)]
    if (filters.q) conditions.push(or(ilike(marketplaceProducts.title, `%${filters.q}%`), ilike(marketplaceProducts.description, `%${filters.q}%`))!)
    if (filters.category) conditions.push(eq(marketplaceCategories.slug, filters.category))
    if (filters.shop) conditions.push(eq(marketplaceShops.slug, filters.shop))
    if (filters.subcategory) conditions.push(eq(marketplaceSubcategories.slug, filters.subcategory))
    if (filters.county) conditions.push(eq(marketplaceCounties.name, filters.county))
    if (filters.subcounty) conditions.push(eq(marketplaceSellers.subcounty, filters.subcounty))
    if (filters.town) conditions.push(eq(marketplaceSellers.town, filters.town))
    if (filters.condition) conditions.push(eq(marketplaceProducts.condition, filters.condition))
    if (filters.minPrice !== undefined) conditions.push(gte(marketplaceProducts.priceKes, filters.minPrice))
    if (filters.maxPrice !== undefined) conditions.push(lte(marketplaceProducts.priceKes, filters.maxPrice))
    if (filters.publishedAfter) conditions.push(gt(marketplaceProducts.publishedAt, filters.publishedAfter))
    if (filters.publishedBefore) conditions.push(lt(marketplaceProducts.publishedAt, filters.publishedBefore))
    if (filters.negotiable !== undefined) conditions.push(eq(marketplaceProducts.negotiable, filters.negotiable === 'true'))
    if (filters.featured !== undefined && filters.featured !== 'all') conditions.push(eq(marketplaceProducts.featured, filters.featured === 'true'))
    const orderBy = filters.sort === 'oldest' ? asc(marketplaceProducts.publishedAt)
      : filters.sort === 'price_low' ? asc(marketplaceProducts.priceKes)
        : filters.sort === 'price_high' ? desc(marketplaceProducts.priceKes)
          : filters.sort === 'updated' ? desc(marketplaceProducts.updatedAt)
            : desc(marketplaceProducts.publishedAt)
    const where = and(...conditions)
    const offset = (filters.page - 1) * filters.limit
    const [rows, countRows] = await Promise.all([
      database.select({
        id: marketplaceProducts.id,
        reference: marketplaceProducts.reference,
        slug: marketplaceProducts.slug,
        title: marketplaceProducts.title,
        description: marketplaceProducts.description,
        condition: marketplaceProducts.condition,
        priceKes: marketplaceProducts.priceKes,
        negotiable: marketplaceProducts.negotiable,
        featured: marketplaceProducts.featured,
        publishedAt: marketplaceProducts.publishedAt,
        category: marketplaceCategories.name,
        categorySlug: marketplaceCategories.slug,
        subcategory: marketplaceSubcategories.name,
        subcategorySlug: marketplaceSubcategories.slug,
        county: marketplaceCounties.name,
        subcounty: marketplaceSellers.subcounty,
        town: marketplaceSellers.town,
        sellerWhatsapp: marketplaceSellers.whatsapp,
        shopId: marketplaceShops.id,
        shopName: marketplaceShops.name,
        shopSlug: marketplaceShops.slug,
      }).from(marketplaceProducts)
        .innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
        .leftJoin(marketplaceSubcategories, eq(marketplaceProducts.subcategoryId, marketplaceSubcategories.id))
        .innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
        .innerJoin(marketplaceCounties, eq(marketplaceSellers.countyId, marketplaceCounties.id))
        .leftJoin(marketplaceShops, eq(marketplaceProducts.shopId, marketplaceShops.id))
        .where(where).orderBy(orderBy).limit(filters.limit).offset(offset),
      database.select({ total: count() }).from(marketplaceProducts)
        .innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
        .leftJoin(marketplaceSubcategories, eq(marketplaceProducts.subcategoryId, marketplaceSubcategories.id))
        .innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
        .innerJoin(marketplaceCounties, eq(marketplaceSellers.countyId, marketplaceCounties.id))
        .leftJoin(marketplaceShops, eq(marketplaceProducts.shopId, marketplaceShops.id))
        .where(where),
    ])
    const images = rows.length
      ? await database.select({ productId: marketplaceProductImages.productId, imageUrl: marketplaceProductImages.imageUrl, isPrimary: marketplaceProductImages.isPrimary, sortOrder: marketplaceProductImages.sortOrder })
        .from(marketplaceProductImages)
        .where(inArray(marketplaceProductImages.productId, rows.map((row) => row.id)))
        .orderBy(desc(marketplaceProductImages.isPrimary), asc(marketplaceProductImages.sortOrder))
      : []
    const primaryImageByProduct = new Map<string, string>()
    for (const image of images) if (!primaryImageByProduct.has(image.productId)) primaryImageByProduct.set(image.productId, marketplaceImageDeliveryUrl(image.imageUrl, 640))
    const total = Number(countRows[0]?.total ?? 0)
    response.json({
      data: rows.map(({ id, ...row }) => ({ ...row, imageUrl: primaryImageByProduct.get(id) ?? null })),
      pagination: { page: filters.page, limit: filters.limit, total, hasMore: offset + rows.length < total },
    })
  } catch (error) {
    next(error)
  }
})

marketplaceRouter.get('/products/:slug', async (request, response, next) => {
  const slug = z.string().min(1).max(180).safeParse(request.params.slug)
  if (!slug.success) {
    response.status(400).json({ error: { code: 'INVALID_LISTING', message: 'The listing reference is invalid.' } })
    return
  }
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace data is temporarily unavailable.' } })
    return
  }
  try {
    const [product] = await database.select({
      id: marketplaceProducts.id,
      reference: marketplaceProducts.reference,
      slug: marketplaceProducts.slug,
      title: marketplaceProducts.title,
      description: marketplaceProducts.description,
      condition: marketplaceProducts.condition,
      priceKes: marketplaceProducts.priceKes,
      negotiable: marketplaceProducts.negotiable,
      publishedAt: marketplaceProducts.publishedAt,
      category: marketplaceCategories.name,
      subcategory: marketplaceSubcategories.name,
      county: marketplaceCounties.name,
      subcounty: marketplaceSellers.subcounty,
      town: marketplaceSellers.town,
      sellerWhatsapp: marketplaceSellers.whatsapp,
      shopId: marketplaceShops.id,
      shopName: marketplaceShops.name,
      shopSlug: marketplaceShops.slug,
    }).from(marketplaceProducts)
      .innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
      .leftJoin(marketplaceSubcategories, eq(marketplaceProducts.subcategoryId, marketplaceSubcategories.id))
      .innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
      .innerJoin(marketplaceCounties, eq(marketplaceSellers.countyId, marketplaceCounties.id))
      .leftJoin(marketplaceShops, eq(marketplaceProducts.shopId, marketplaceShops.id))
      .where(and(eq(marketplaceProducts.slug, slug.data), eq(marketplaceProducts.status, 'published'), gt(marketplaceProducts.expiresAt, new Date()), eq(marketplaceCategories.active, true), isNull(marketplaceProducts.shopId)))
      .limit(1)
    if (!product) {
      response.status(404).json({ error: { code: 'LISTING_NOT_FOUND', message: 'This listing is not available.' } })
      return
    }
    const images = await database.select({ imageUrl: marketplaceProductImages.imageUrl, isPrimary: marketplaceProductImages.isPrimary, sortOrder: marketplaceProductImages.sortOrder })
      .from(marketplaceProductImages)
      .where(eq(marketplaceProductImages.productId, product.id))
      .orderBy(desc(marketplaceProductImages.isPrimary), asc(marketplaceProductImages.sortOrder))
    const [feeSetting] = await database.select({ value: marketplaceSettings.value }).from(marketplaceSettings).where(eq(marketplaceSettings.key, 'marketplace_fee_ranges')).limit(1)
    let contactUnlockFeeKes: number | null
    try { contactUnlockFeeKes = resolveFeeForPrice(product.priceKes, parseMarketplaceFeeRanges(feeSetting?.value).contactUnlock) }
    catch { return response.status(503).json({ error: { code: 'FEE_RANGES_UNAVAILABLE', message: 'Contact unlock fee ranges are unavailable.' } }) }
    const publicProduct = {
      reference: product.reference,
      slug: product.slug,
      title: product.title,
      description: product.description,
      condition: product.condition,
      priceKes: product.priceKes,
      negotiable: product.negotiable,
      publishedAt: product.publishedAt,
      category: product.category,
      subcategory: product.subcategory,
      county: product.county,
      subcounty: product.subcounty,
      town: product.town,
      specifications: {},
      whatsapp: product.sellerWhatsapp,
      shop: product.shopId && product.shopName && product.shopSlug ? { id: product.shopId, name: product.shopName, slug: product.shopSlug } : null,
    }
    response.json({ data: { ...publicProduct, contactUnlockFeeKes, images: images.map(({ imageUrl }) => marketplaceImageDeliveryUrl(imageUrl, 1200)) } })
  } catch (error) {
    next(error)
  }
})

marketplaceRouter.get('/products/:slug/images/:imageIndex/share', productShareImageLimiter, async (request, response, next) => {
  const slug = z.string().min(1).max(180).safeParse(request.params.slug)
  const imageIndex = z.coerce.number().int().min(0).max(4).safeParse(request.params.imageIndex)
  if (!slug.success || !imageIndex.success) {
    response.status(400).json({ error: { code: 'INVALID_LISTING_IMAGE', message: 'The listing image is unavailable.' } })
    return
  }
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace data is temporarily unavailable.' } })
    return
  }
  try {
    const [product] = await database.select({ id: marketplaceProducts.id }).from(marketplaceProducts)
      .innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
      .where(and(eq(marketplaceProducts.slug, slug.data), eq(marketplaceProducts.status, 'published'), gt(marketplaceProducts.expiresAt, new Date()), eq(marketplaceCategories.active, true), isNull(marketplaceProducts.shopId)))
      .limit(1)
    if (!product) {
      response.status(404).json({ error: { code: 'LISTING_NOT_FOUND', message: 'This listing is not available.' } })
      return
    }
    const images = await database.select({ imageUrl: marketplaceProductImages.imageUrl, isPrimary: marketplaceProductImages.isPrimary, sortOrder: marketplaceProductImages.sortOrder })
      .from(marketplaceProductImages)
      .where(eq(marketplaceProductImages.productId, product.id))
      .orderBy(desc(marketplaceProductImages.isPrimary), asc(marketplaceProductImages.sortOrder))
    const selectedImage = images[imageIndex.data]
    const image = selectedImage ? await downloadMarketplaceShareImage(selectedImage.imageUrl) : null
    if (!image) {
      response.status(422).json({ error: { code: 'LISTING_IMAGE_NOT_AVAILABLE', message: 'This listing image cannot be shared right now.' } })
      return
    }
    response.setHeader('Cache-Control', 'public, max-age=900')
    response.setHeader('Content-Type', image.contentType)
    response.setHeader('Content-Length', image.bytes.byteLength)
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.send(image.bytes)
  } catch (error) {
    next(error)
  }
})

const rentalShopProductQuery = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.string().trim().max(120).optional(),
  rentalOnly: z.enum(['true', 'false']).optional().default('false'),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(24),
})

marketplaceRouter.get('/rental-shop/products', productSearchLimiter, async (request, response, next) => {
  const parsed = rentalShopProductQuery.safeParse(request.query)
  if (!parsed.success) return response.status(400).json({ error: { code: 'INVALID_QUERY', message: 'Rental shop product filters are invalid.' } })
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Rental shop products are temporarily unavailable.' } })
  try {
    const { q, category, rentalOnly, page, limit } = parsed.data
    const conditions = [eq(marketplaceProducts.status, 'published'), gt(marketplaceProducts.expiresAt, new Date()), eq(marketplaceShops.status, 'active')]
    if (rentalOnly === 'true') conditions.push(eq(marketplaceProducts.rentalAvailable, true))
    if (q) conditions.push(or(ilike(marketplaceProducts.title, `%${q}%`), ilike(marketplaceProducts.description, `%${q}%`), ilike(marketplaceShops.name, `%${q}%`))!)
    if (category) conditions.push(eq(marketplaceCategories.slug, category))
    const where = and(...conditions)
    const offset = (page - 1) * limit
    const [products, totalRows, categoryRows] = await Promise.all([
      database.select({
        id: marketplaceProducts.id,
        reference: marketplaceProducts.reference,
        slug: marketplaceProducts.slug,
        title: marketplaceProducts.title,
        description: marketplaceProducts.description,
        condition: marketplaceProducts.condition,
        priceKes: marketplaceProducts.priceKes,
        negotiable: marketplaceProducts.negotiable,
        featured: marketplaceProducts.featured,
        publishedAt: marketplaceProducts.publishedAt,
        category: marketplaceCategories.name,
        categorySlug: marketplaceCategories.slug,
        subcategory: sql<string | null>`case when ${marketplaceSubcategories.name} is null then null else ${marketplaceSubcategories.name} end`,
        specifications: marketplaceProducts.specifications,
        sellerWhatsapp: marketplaceSellers.whatsapp,
        county: marketplaceCounties.name,
        town: marketplaceSellers.town,
        rentalAvailable: marketplaceProducts.rentalAvailable,
        rentalDailyRateKes: marketplaceProducts.rentalDailyRateKes,
        rentalAvailableFrom: marketplaceProducts.rentalAvailableFrom,
        rentalAvailableTo: marketplaceProducts.rentalAvailableTo,
        shopName: marketplaceShops.name,
        shopSlug: marketplaceShops.slug,
      }).from(marketplaceProducts)
        .innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
        .leftJoin(marketplaceSubcategories, eq(marketplaceProducts.subcategoryId, marketplaceSubcategories.id))
        .innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
        .innerJoin(marketplaceCounties, eq(marketplaceSellers.countyId, marketplaceCounties.id))
        .innerJoin(marketplaceShops, eq(marketplaceProducts.shopId, marketplaceShops.id))
        .where(where).orderBy(desc(marketplaceProducts.publishedAt)).limit(limit).offset(offset),
      database.select({ total: count() }).from(marketplaceProducts)
        .innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
        .innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
        .innerJoin(marketplaceShops, eq(marketplaceProducts.shopId, marketplaceShops.id))
        .where(where),
      database.selectDistinct({ name: marketplaceCategories.name }).from(marketplaceProducts)
        .innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
        .innerJoin(marketplaceShops, eq(marketplaceProducts.shopId, marketplaceShops.id))
        .where(and(eq(marketplaceProducts.status, 'published'), ...(rentalOnly === 'true' ? [eq(marketplaceProducts.rentalAvailable, true)] : []), gt(marketplaceProducts.expiresAt, new Date()), eq(marketplaceShops.status, 'active'), eq(marketplaceCategories.active, true)))
        .orderBy(asc(marketplaceCategories.name)),
    ])
    const images = products.length ? await database.select({ productId: marketplaceProductImages.productId, imageUrl: marketplaceProductImages.imageUrl, isPrimary: marketplaceProductImages.isPrimary, sortOrder: marketplaceProductImages.sortOrder })
      .from(marketplaceProductImages).where(inArray(marketplaceProductImages.productId, products.map((product) => product.id)))
      .orderBy(desc(marketplaceProductImages.isPrimary), asc(marketplaceProductImages.sortOrder)) : []
    const imageByProduct = new Map<string, string>()
    const imagesByProduct = new Map<string, { imageUrl: string; isPrimary: boolean; sortOrder: number }[]>()
    for (const image of images) {
      if (!imageByProduct.has(image.productId)) imageByProduct.set(image.productId, marketplaceImageDeliveryUrl(image.imageUrl, 640))
      const list = imagesByProduct.get(image.productId) ?? []
      list.push({ imageUrl: marketplaceImageDeliveryUrl(image.imageUrl, 640), isPrimary: image.isPrimary, sortOrder: image.sortOrder })
      imagesByProduct.set(image.productId, list)
    }
    const total = Number(totalRows[0]?.total ?? 0)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: products.map(({ id, ...product }) => ({ ...product, imageUrl: imageByProduct.get(id) ?? null, images: imagesByProduct.get(id) ?? [] })), categories: categoryRows.map(({ name }) => name), pagination: { page, limit, total, hasMore: offset + products.length < total } })
  } catch (error) {
    const dbError = safeDatabaseError(error)
    if (dbError?.failureKind === 'missing_relation' || dbError?.code === '42703') return response.status(200).json({ data: [], categories: [], pagination: { page: parsed.data.page, limit: parsed.data.limit, total: 0, hasMore: false } })
    next(error)
  }
})

marketplaceRouter.get('/shops', async (_request, response, next) => {
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace shops are temporarily unavailable.' } })
  try {
    const shops = await database.select({
      id: marketplaceShops.id,
      name: marketplaceShops.name,
      slug: marketplaceShops.slug,
      description: marketplaceShops.description,
      logoUrl: marketplaceShops.logoUrl,
      coverUrl: marketplaceShops.coverUrl,
      categoryName: sql<string | null>`coalesce(${marketplaceShopCategories.name}, ${marketplaceShops.category})`,
      categorySlug: marketplaceShopCategories.slug,
    }).from(marketplaceShops)
      .leftJoin(marketplaceShopCategories, eq(marketplaceShops.categoryId, marketplaceShopCategories.id))
      .where(and(eq(marketplaceShops.status, 'active'), or(isNull(marketplaceShopCategories.id), eq(marketplaceShopCategories.active, true))))
      .orderBy(desc(marketplaceShops.createdAt)).limit(100)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: shops })
  } catch (error) { next(error) }
})

marketplaceRouter.get('/shops/:slug', async (request, response, next) => {
  const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(180).safeParse(request.params.slug)
  if (!slug.success) return response.status(400).json({ error: { code: 'INVALID_SHOP', message: 'The shop URL is invalid.' } })
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace shops are temporarily unavailable.' } })
  try {
    const [shop] = await database.select({
      id: marketplaceShops.id,
      name: marketplaceShops.name,
      slug: marketplaceShops.slug,
      description: marketplaceShops.description,
      logoUrl: marketplaceShops.logoUrl,
      coverUrl: marketplaceShops.coverUrl,
      categoryName: sql<string | null>`coalesce(${marketplaceShopCategories.name}, ${marketplaceShops.category})`,
      categorySlug: marketplaceShopCategories.slug,
      deliveryLocations: marketplaceShops.deliveryLocations,
      status: marketplaceShops.status,
    }).from(marketplaceShops)
      .leftJoin(marketplaceShopCategories, eq(marketplaceShops.categoryId, marketplaceShopCategories.id))
      .where(and(eq(marketplaceShops.slug, slug.data), eq(marketplaceShops.status, 'active')))
      .limit(1)
    if (!shop) return response.status(404).json({ error: { code: 'SHOP_NOT_FOUND', message: 'This shop is not available.' } })
    let deliveryLocations: string[] = []
    try { const parsedLocations = JSON.parse(typeof shop.deliveryLocations === 'string' ? shop.deliveryLocations : '[]'); deliveryLocations = Array.isArray(parsedLocations) ? parsedLocations : [] } catch { deliveryLocations = [] }
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: { ...shop, deliveryLocations } })
  } catch (error) {
    const dbError = safeDatabaseError(error)
    if (dbError?.code === '42703') {
      const [shop] = await database.select({
        id: marketplaceShops.id,
        name: marketplaceShops.name,
        slug: marketplaceShops.slug,
        description: marketplaceShops.description,
        logoUrl: marketplaceShops.logoUrl,
        coverUrl: marketplaceShops.coverUrl,
        categoryName: sql<string | null>`coalesce(${marketplaceShopCategories.name}, ${marketplaceShops.category})`,
        categorySlug: marketplaceShopCategories.slug,
        status: marketplaceShops.status,
      }).from(marketplaceShops)
        .leftJoin(marketplaceShopCategories, eq(marketplaceShops.categoryId, marketplaceShopCategories.id))
        .where(and(eq(marketplaceShops.slug, slug.data), eq(marketplaceShops.status, 'active')))
        .limit(1)
      if (!shop) return response.status(404).json({ error: { code: 'SHOP_NOT_FOUND', message: 'This shop is not available.' } })
      response.setHeader('Cache-Control', 'no-store')
      response.json({ data: { ...shop, deliveryLocations: [] } })
      return
    }
    next(error)
  }
})

marketplaceRouter.get('/shops/:slug/products', async (request, response, next) => {
  const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(180).safeParse(request.params.slug)
  if (!slug.success) return response.status(400).json({ error: { code: 'INVALID_SHOP', message: 'The shop URL is invalid.' } })
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Shop products are temporarily unavailable.' } })
  try {
    const [shop] = await database.select({ id: marketplaceShops.id }).from(marketplaceShops).where(and(eq(marketplaceShops.slug, slug.data), eq(marketplaceShops.status, 'active'))).limit(1)
    if (!shop) return response.status(404).json({ error: { code: 'SHOP_NOT_FOUND', message: 'This shop is not available.' } })
    const products = await database.select({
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
      featured: marketplaceProducts.featured,
      publishedAt: marketplaceProducts.publishedAt,
      category: marketplaceCategories.name,
      categorySlug: marketplaceCategories.slug,
      subcategory: sql<string | null>`case when ${marketplaceSubcategories.name} is null then null else ${marketplaceSubcategories.name} end`,
      specifications: marketplaceProducts.specifications,
      sellerWhatsapp: marketplaceSellers.whatsapp,
      county: marketplaceCounties.name,
      town: marketplaceSellers.town,
    }).from(marketplaceProducts)
      .innerJoin(marketplaceCategories, eq(marketplaceProducts.categoryId, marketplaceCategories.id))
      .leftJoin(marketplaceSubcategories, eq(marketplaceProducts.subcategoryId, marketplaceSubcategories.id))
      .innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
      .innerJoin(marketplaceCounties, eq(marketplaceSellers.countyId, marketplaceCounties.id))
      .where(and(eq(marketplaceProducts.shopId, shop.id), eq(marketplaceProducts.status, 'published'), gt(marketplaceProducts.expiresAt, new Date())))
      .orderBy(desc(marketplaceProducts.publishedAt)).limit(100)
    const images = products.length ? await database.select({ productReference: marketplaceProducts.reference, imageUrl: marketplaceProductImages.imageUrl, isPrimary: marketplaceProductImages.isPrimary, sortOrder: marketplaceProductImages.sortOrder })
      .from(marketplaceProductImages).innerJoin(marketplaceProducts, eq(marketplaceProductImages.productId, marketplaceProducts.id))
      .where(inArray(marketplaceProducts.reference, products.map((product) => product.reference)))
      .orderBy(desc(marketplaceProductImages.isPrimary), asc(marketplaceProductImages.sortOrder)) : []
    const imageByReference = new Map<string, string>()
    const imagesByReference = new Map<string, { imageUrl: string; isPrimary: boolean; sortOrder: number }[]>()
    for (const image of images) {
      if (!imageByReference.has(image.productReference)) imageByReference.set(image.productReference, marketplaceImageDeliveryUrl(image.imageUrl, 640))
      const list = imagesByReference.get(image.productReference) ?? []
      list.push({ imageUrl: marketplaceImageDeliveryUrl(image.imageUrl, 640), isPrimary: image.isPrimary, sortOrder: image.sortOrder })
      imagesByReference.set(image.productReference, list)
    }
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: products.map((product) => ({ ...product, imageUrl: imageByReference.get(product.reference) ?? null, images: imagesByReference.get(product.reference) ?? [] })) })
  } catch (error) {
    const dbError = safeDatabaseError(error)
    if (dbError?.failureKind === 'missing_relation' || dbError?.code === '42703') return response.status(200).json({ data: [] })
    next(error)
  }
})

marketplaceRouter.post('/products/:slug/views', productViewLimiter, async (request, response) => {
  const slug = z.string().min(1).max(180).safeParse(request.params.slug)
  if (!slug.success) {
    response.status(400).json({ error: { code: 'INVALID_LISTING', message: 'The listing reference is invalid.' } })
    return
  }
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace data is temporarily unavailable.' } })
    return
  }
  const [product] = await database.select({ id: marketplaceProducts.id }).from(marketplaceProducts)
    .where(and(eq(marketplaceProducts.slug, slug.data), eq(marketplaceProducts.status, 'published'), gt(marketplaceProducts.expiresAt, new Date()), isNull(marketplaceProducts.shopId))).limit(1)
  if (product) await database.insert(marketplaceProductViews).values({ productId: product.id })
  response.status(202).json({ data: { recorded: Boolean(product) } })
})

marketplaceRouter.post('/products/:slug/reports', productReportLimiter, async (request, response) => {
  const slug = z.string().min(1).max(180).safeParse(request.params.slug)
  const report = z.object({ reason: z.enum(['fraud', 'prohibited', 'misleading', 'duplicate', 'other']), details: z.string().trim().max(1000).optional(), email: z.string().trim().email().max(254).optional().or(z.literal('')) }).safeParse(request.body)
  if (!slug.success || !report.success) {
    response.status(400).json({ error: { code: 'INVALID_REPORT', message: 'Choose a report reason and check the optional details.' } })
    return
  }
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace reports are temporarily unavailable.' } })
    return
  }
  const [product] = await database.select({ id: marketplaceProducts.id, reference: marketplaceProducts.reference, title: marketplaceProducts.title }).from(marketplaceProducts)
    .where(and(eq(marketplaceProducts.slug, slug.data), eq(marketplaceProducts.status, 'published'), gt(marketplaceProducts.expiresAt, new Date()), isNull(marketplaceProducts.shopId))).limit(1)
  if (!product) {
    response.status(404).json({ error: { code: 'LISTING_NOT_FOUND', message: 'This listing is not available.' } })
    return
  }
  const [created] = await database.transaction(async (transaction) => {
    const [createdReport] = await transaction.insert(marketplaceProductReports).values({ productId: product.id, reason: report.data.reason, details: report.data.details || null, reporterEmail: report.data.email || null }).returning({ id: marketplaceProductReports.id })
    if (!createdReport) return []
    const admins = await transaction.select({ email: marketplaceAdminUsers.email }).from(marketplaceAdminUsers)
      .where(and(eq(marketplaceAdminUsers.active, true), inArray(marketplaceAdminUsers.role, ['super_admin', 'seller_support_admin', 'marketplace_moderator'])))
    for (const admin of admins) await enqueueMarketplaceEmail(transaction, {
      eventKey: `report:${createdReport.id}:admin-notification:${admin.email}`,
      to: admin.email,
      kind: 'admin_product_report',
      data: { title: product.title, reference: product.reference, reason: report.data.reason },
    })
    return [createdReport]
  })
  response.status(201).json({ data: { reportReference: created?.id } })
})

const productReviewLimiter = createSecurityRateLimiter('marketplace.product-review', { windowMs: 60_000, limit: 5 })

marketplaceRouter.get('/products/:slug/reviews', async (request, response, next) => {
  const slug = z.string().min(1).max(180).safeParse(request.params.slug)
  if (!slug.success) return response.status(400).json({ error: { code: 'INVALID_LISTING', message: 'The listing identifier is invalid.' } })
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace reviews are temporarily unavailable.' } })
  try {
    const [product] = await database.select({ id: marketplaceProducts.id }).from(marketplaceProducts).where(and(eq(marketplaceProducts.slug, slug.data), eq(marketplaceProducts.status, 'published'), gt(marketplaceProducts.expiresAt, new Date()))).limit(1)
    if (!product) return response.status(404).json({ error: { code: 'LISTING_NOT_FOUND', message: 'This listing is not available.' } })
    let reviews: { id: string; customerName: string; rating: number; body: string; createdAt: Date }[] = []
    try {
      reviews = await database.select({ id: marketplaceProductReviews.id, customerName: marketplaceProductReviews.customerName, rating: marketplaceProductReviews.rating, body: marketplaceProductReviews.body, createdAt: marketplaceProductReviews.createdAt })
        .from(marketplaceProductReviews).where(and(eq(marketplaceProductReviews.productId, product.id), eq(marketplaceProductReviews.status, 'published'))).orderBy(desc(marketplaceProductReviews.createdAt)).limit(100)
    } catch (error) {
      const code = (error as { databaseError?: { code?: string } }).databaseError?.code
      if (code !== '42P01') throw error
    }
    const average = reviews.length ? reviews.reduce((total, review) => total + review.rating, 0) / reviews.length : 0
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: { averageRating: Number(average.toFixed(1)), reviewCount: reviews.length, reviews } })
  } catch (error) { next(error) }
})

marketplaceRouter.post('/products/:slug/reviews', productReviewLimiter, async (request, response, next) => {
  const slug = z.string().min(1).max(180).safeParse(request.params.slug)
  const input = z.object({ name: z.string().trim().min(2).max(120), rating: z.number().int().min(1).max(5), body: z.string().trim().min(5).max(2000) }).strict().safeParse(request.body)
  const token = request.get('x-review-token')?.trim() ?? ''
  if (!slug.success || !input.success || !/^[A-Za-z0-9_-]{40,100}$/.test(token)) return response.status(400).json({ error: { code: 'INVALID_REVIEW', message: 'A verified purchase token, name, rating and review are required.' } })
  if (!database) return response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace reviews are temporarily unavailable.' } })
  try {
    const [product] = await database.select({ id: marketplaceProducts.id }).from(marketplaceProducts).where(and(eq(marketplaceProducts.slug, slug.data), eq(marketplaceProducts.status, 'published'), gt(marketplaceProducts.expiresAt, new Date()))).limit(1)
    if (!product) return response.status(404).json({ error: { code: 'LISTING_NOT_FOUND', message: 'This listing is not available.' } })
    const [unlock] = await database.select({ paymentId: marketplaceContactUnlocks.paymentId }).from(marketplaceContactUnlocks).innerJoin(marketplacePayments, eq(marketplacePayments.id, marketplaceContactUnlocks.paymentId)).where(and(eq(marketplaceContactUnlocks.productId, product.id), eq(marketplaceContactUnlocks.tokenHash, hashSecret(token)), gt(marketplaceContactUnlocks.expiresAt, new Date()), eq(marketplacePayments.status, 'succeeded'))).limit(1)
    if (!unlock) return response.status(403).json({ error: { code: 'VERIFIED_PURCHASE_REQUIRED', message: 'Reviews require a verified contact unlock for this listing.' } })
    const [existing] = await database.select({ id: marketplaceProductReviews.id }).from(marketplaceProductReviews).where(and(eq(marketplaceProductReviews.productId, product.id), eq(marketplaceProductReviews.paymentId, unlock.paymentId))).limit(1)
    if (existing) return response.status(409).json({ error: { code: 'REVIEW_ALREADY_SUBMITTED', message: 'A review has already been submitted for this verified purchase.' } })
    const [created] = await database.insert(marketplaceProductReviews).values({ productId: product.id, paymentId: unlock.paymentId, customerName: input.data.name, rating: input.data.rating, body: input.data.body }).returning({ id: marketplaceProductReviews.id })
    if (!created) return response.status(500).json({ error: { code: 'REVIEW_CREATE_FAILED', message: 'The review could not be submitted.' } })
    response.status(201).json({ data: { id: created.id, status: 'published' } })
  } catch (error) {
    const code = (error as { databaseError?: { code?: string } }).databaseError?.code
    if (code === '42P01') return response.status(503).json({ error: { code: 'MARKETPLACE_REVIEWS_UNAVAILABLE', message: 'Reviews will be available after the review migration is applied.' } })
    next(error)
  }
})