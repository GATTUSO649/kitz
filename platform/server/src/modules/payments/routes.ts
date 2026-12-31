import { randomBytes } from 'node:crypto'
import { and, desc, eq, gt, inArray, ne, sql } from 'drizzle-orm'
import { Router } from 'express'
import { z } from 'zod'
import { database } from '../../database/connection.js'
import { marketplaceAdminUsers, marketplaceContactUnlocks, marketplaceCounties, marketplacePaymentCallbacks, marketplacePayments, marketplaceProductAccess, marketplaceProducts, marketplaceProductRentalRequests, marketplaceRentalInvoices, marketplaceRentalPayments, marketplaceRentalPlans, marketplaceSellers, marketplaceSettings, marketplaceShopSubscriptionPayments, marketplaceShopSubscriptions, matrixPlatformPayments, matrixAccessActivations, matrixRouterCommands, matrixPlatformHotspotPackages, matrixPlatformRouters, matrixPlatformSubscriptions, matrixPlatformAuditLogs, matrixPlatformPaymentConfigs, matrixPlatformInvoices, matrixPlatformLedgerEntries } from '../../database/schema.js'
import { optionalMarketplaceSeller, type MarketplaceSellerSession } from '../marketplace/seller-portal.js'
import { createListingReference, createSecret, hashSecret, normalizeKenyanPhone, parseMarketplaceFeeRanges, resolveFeeForPrice } from '../marketplace/security.js'
import { enqueueMarketplaceEmail } from '../email/outbox.js'
import { listingExpiryAt } from '../marketplace/expiry.js'
import { assertDarajaConfigured, callbackFailureStatus, DarajaRequestError, DarajaUnavailableError, initiateStkPush, parseDarajaTimestamp, paymentCallbackFingerprint, queryStkPayment, verifyCallbackToken, verifyMarketplaceStkCallback } from './daraja.js'
import { createAccountRateLimiter, createSecurityRateLimiter } from '../../security/distributed-rate-limit.js'
import { decryptMatrixDarajaSecrets, matrixDarajaEnvironment } from './matrix-payment-credentials.js'

export const paymentRouter = Router()

const paymentInitiationLimiter = createAccountRateLimiter('payments.initiation.account', {
  windowMs: 10 * 60_000,
  limit: 8,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: (_request, response) => response.status(429).json({
    error: { code: 'PAYMENT_RATE_LIMITED', message: 'Too many payment requests. Please try again later.' },
  }),
}, (request) => request.body?.reference ?? request.body?.slug ?? request.body?.phone)
const paymentStatusLimiter = createSecurityRateLimiter('payments.status', { windowMs: 60_000, limit: 30 })

const publicationInput = z.object({ reference: z.string().regex(/^MH-[A-F0-9]{16}$/), phone: z.string().max(24).default(''), submissionToken: z.string().min(20).max(100).optional() })
const unlockInput = z.object({ slug: z.string().min(1).max(180), name: z.string().trim().min(2).max(120), phone: z.string().max(24), email: z.string().trim().email().max(254) })
const callbackSchema = z.object({
  Body: z.object({ stkCallback: z.object({
    MerchantRequestID: z.string().min(1).max(100),
    CheckoutRequestID: z.string().min(1).max(100),
    ResultCode: z.union([z.string().regex(/^\d{1,10}$/), z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)]),
    ResultDesc: z.string().max(500).optional(),
    CallbackMetadata: z.object({ Item: z.array(z.object({ Name: z.string().max(80), Value: z.union([z.string(), z.number()]).optional() })).optional() }).optional(),
  }) }),
})

async function getMarketplaceFeeRanges() {
  if (!database) return parseMarketplaceFeeRanges(undefined)
  const [setting] = await database.select({ value: marketplaceSettings.value }).from(marketplaceSettings).where(eq(marketplaceSettings.key, 'marketplace_fee_ranges')).limit(1)
  return parseMarketplaceFeeRanges(setting?.value)
}

function sendPaymentError(response: import('express').Response, error: unknown): void {
  if (error instanceof Error && /valid Kenyan mobile number/.test(error.message)) {
    response.status(400).json({ error: { code: 'INVALID_PHONE', message: error.message } })
    return
  }
  if (error instanceof DarajaUnavailableError) {
    response.status(503).json({ error: { code: 'PAYMENTS_UNAVAILABLE', message: error.message } })
    return
  }
  response.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Payment could not be initiated.' } })
}

function safeCallbackDescription(value: string | undefined): string | null {
  if (!value) return null
  const description = value.replace(/[\r\n\t]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!description || /consumer[\s_-]*(?:key|secret)|passkey|password|authorization|access[\s_-]*token/i.test(description)) return null
  return description.replace(/(?:\+?254|0)[17]\d{8}/g, '[phone redacted]').slice(0, 240)
}

type PaymentReservationInput = {
  purpose: 'PRODUCT_PUBLICATION' | 'CONTACT_UNLOCK' | 'RENTAL_REQUEST'
  productId: string
  phone: string
  amountKes: number
  accessToken: string
  customerEmail: string | null
  recipientName?: string
  payerName?: string
}

type PaymentReservation =
  | { kind: 'created'; id: string; paymentReference: string }
  | { kind: 'existing'; paymentReference: string; status: string; amountKes: number }
  | { kind: 'not_payable' }

async function reservePayment(input: PaymentReservationInput): Promise<PaymentReservation> {
  if (!database) throw new Error('Marketplace data is unavailable.')
  const paymentReference = `MP-${createListingReference().slice(3)}`
  const merchantRequestId = createListingReference()
  return database.transaction(async (transaction) => {
    const [lockedProduct] = await transaction.select({ status: marketplaceProducts.status, expiresAt: marketplaceProducts.expiresAt })
      .from(marketplaceProducts).where(eq(marketplaceProducts.id, input.productId)).for('update')
    const eligible = input.purpose === 'PRODUCT_PUBLICATION'
      ? lockedProduct?.status === 'pending_payment'
      : lockedProduct?.status === 'published' && lockedProduct.expiresAt !== null && lockedProduct.expiresAt > new Date()
    if (!eligible) return { kind: 'not_payable' }

    const activeFilters = [
      eq(marketplacePayments.productId, input.productId),
      eq(marketplacePayments.purpose, input.purpose),
      inArray(marketplacePayments.status, ['initiated', 'pending', 'processing', 'ambiguous']),
    ]
    if (input.purpose === 'CONTACT_UNLOCK') {
      activeFilters.push(eq(marketplacePayments.phone, input.phone))
    }
    const [existingPayment] = await transaction.select({
      paymentReference: marketplacePayments.paymentReference,
      status: marketplacePayments.status,
      amountKes: marketplacePayments.amountKes,
    }).from(marketplacePayments).where(and(...activeFilters)).orderBy(desc(marketplacePayments.createdAt)).limit(1)
    if (existingPayment) return { kind: 'existing', ...existingPayment }

    const [payment] = await transaction.insert(marketplacePayments).values({
      applicationId: 'MARKETHUB',
      paymentReference,
      merchantRequestId,
      purpose: input.purpose,
      productId: input.productId,
      amountKes: input.amountKes,
      phone: input.phone,
      customerEmail: input.customerEmail,
      providerDetails: input.payerName ? { payerName: input.payerName } : null,
      accessTokenHash: hashSecret(input.accessToken),
      status: 'initiated',
    }).returning({ id: marketplacePayments.id })
    if (!payment) throw new Error('Marketplace payment record was not created.')
    return { kind: 'created', id: payment.id, paymentReference }
  })
}

async function startPayment(input: PaymentReservationInput & { id: string; paymentReference: string }): Promise<{ paymentReference: string; status: string }> {
  if (!database) throw new Error('Marketplace data is unavailable.')
  let stkPushSubmittedAt: Date | null = null
  let stkPushResponseAt: Date | null = null
  let providerResponseCode: string | null = null
  let providerResponseDescription: string | null = null
  try {
    const provider = await initiateStkPush({
      phone: input.phone,
      amountKes: input.amountKes,
      paymentReference: input.paymentReference,
      description: input.purpose === 'PRODUCT_PUBLICATION' ? 'Marketplace listing fee' : input.purpose === 'RENTAL_REQUEST' ? 'MATRIX rental booking' : 'Marketplace contact fee',
    }, {
      onStkPushSubmitted: (at) => { stkPushSubmittedAt = at },
      onStkPushResponse: (at, result) => {
        stkPushResponseAt = at
        providerResponseCode = result.code ?? null
        providerResponseDescription = result.description ?? null
      },
    })
    await database.transaction(async (transaction) => {
      await transaction.update(marketplacePayments).set({
        checkoutRequestId: provider.CheckoutRequestID,
        merchantRequestId: provider.MerchantRequestID,
        providerDetails: { ...(input.payerName ? { payerName: input.payerName } : {}), merchantRequestId: provider.MerchantRequestID },
        status: 'pending',
        stkPushSubmittedAt,
        stkPushResponseAt,
        providerResponseCode,
        providerResponseDescription,
        failureCategory: null,
        failureReason: null,
        updatedAt: new Date(),
      }).where(and(eq(marketplacePayments.id, input.id), eq(marketplacePayments.status, 'initiated')))
      if (input.customerEmail && input.purpose === 'PRODUCT_PUBLICATION') await enqueueMarketplaceEmail(transaction, {
        eventKey: `payment:${input.paymentReference}:initiated:${input.purpose}`,
        to: input.customerEmail,
        kind: input.purpose === 'PRODUCT_PUBLICATION' ? 'publication_payment_initiated' : 'contact_unlock_payment_initiated',
        data: { name: input.recipientName, reference: input.paymentReference, amountKes: input.amountKes },
      })
    })
    return { paymentReference: input.paymentReference, status: 'pending' }
  } catch (error) {
    const rejected = error instanceof DarajaRequestError && error.outcome === 'rejected'
    const status = rejected ? 'failed' : 'ambiguous'
    const failureCategory = error instanceof DarajaRequestError ? `${error.stage}_${error.outcome}` : 'local_persistence_error'
    const failureReason = error instanceof DarajaRequestError ? error.providerDescription ?? 'Safaricom did not confirm the STK request.' : 'Payment initiation could not be fully recorded.'
    await database.transaction(async (transaction) => {
      await transaction.update(marketplacePayments).set({
        status,
        stkPushSubmittedAt,
        stkPushResponseAt,
        providerResponseCode: error instanceof DarajaRequestError ? error.providerCode ?? providerResponseCode : providerResponseCode,
        providerResponseDescription: error instanceof DarajaRequestError ? error.providerDescription ?? providerResponseDescription : providerResponseDescription,
        failureCategory,
        failureReason,
        finalizedAt: rejected ? new Date() : null,
        updatedAt: new Date(),
        providerDetails: { ...(input.payerName ? { payerName: input.payerName } : {}), initiationOutcome: status, ...(error instanceof DarajaRequestError && error.httpStatus ? { httpStatus: error.httpStatus } : {}) },
      }).where(and(eq(marketplacePayments.id, input.id), eq(marketplacePayments.status, 'initiated')))
      if (!rejected) return
      if (input.customerEmail && input.purpose === 'PRODUCT_PUBLICATION') await enqueueMarketplaceEmail(transaction, {
        eventKey: `payment:${input.paymentReference}:initiation-failed`,
        to: input.customerEmail,
        kind: input.purpose === 'PRODUCT_PUBLICATION' ? 'product_publication_failed' : 'payment_unsuccessful',
        data: { name: input.recipientName, reference: input.paymentReference, amountKes: input.amountKes },
      })
      const admins = await transaction.select({ email: marketplaceAdminUsers.email }).from(marketplaceAdminUsers)
        .where(and(eq(marketplaceAdminUsers.active, true), inArray(marketplaceAdminUsers.role, ['super_admin', 'marketplace_finance_admin'])))
      for (const admin of admins) await enqueueMarketplaceEmail(transaction, {
        eventKey: `payment:${input.paymentReference}:initiation-failed-admin:${admin.email}`,
        to: admin.email,
        kind: 'admin_payment_failure',
        data: { reference: input.paymentReference, amountKes: input.amountKes },
      })
    })
    return { paymentReference: input.paymentReference, status }
  }
}

paymentRouter.post('/publication', paymentInitiationLimiter, optionalMarketplaceSeller, async (request, response, next) => {
  const parsed = publicationInput.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: { code: 'INVALID_PAYMENT_REQUEST', message: 'The payment request is invalid.' } })
    return
  }
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace data is temporarily unavailable.' } })
    return
  }
  try {
    const sellerSession = response.locals.marketplaceSeller as MarketplaceSellerSession | undefined
    if (!sellerSession && !parsed.data.submissionToken) {
      response.status(400).json({ error: { code: 'SUBMISSION_TOKEN_REQUIRED', message: 'The secure submission token is required to pay for this listing.' } })
      return
    }
    const [product] = await database.select({ id: marketplaceProducts.id, reference: marketplaceProducts.reference, title: marketplaceProducts.title, status: marketplaceProducts.status, priceKes: marketplaceProducts.priceKes, sellerName: marketplaceSellers.name, sellerEmail: marketplaceSellers.email, sellerAccountId: marketplaceSellers.accountId, tokenHash: marketplaceProductAccess.tokenHash, tokenExpiresAt: marketplaceProductAccess.expiresAt })
      .from(marketplaceProducts)
      .innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
      .leftJoin(marketplaceProductAccess, eq(marketplaceProductAccess.productId, marketplaceProducts.id))
      .where(eq(marketplaceProducts.reference, parsed.data.reference))
      .limit(1)
    const authorized = product && (sellerSession
      ? product.sellerAccountId === sellerSession.id
      : product.tokenHash === hashSecret(parsed.data.submissionToken!) && Boolean(product.tokenExpiresAt && product.tokenExpiresAt > new Date()))
    if (!authorized || !product) {
      response.status(404).json({ error: { code: 'SUBMISSION_NOT_FOUND', message: 'The submission could not be found.' } })
      return
    }
    if (product.status !== 'pending_payment') {
      response.status(409).json({ error: { code: 'SUBMISSION_NOT_PAYABLE', message: 'This listing is not awaiting publication payment.' } })
      return
    }
    let fee: number | null
    try { fee = resolveFeeForPrice(product.priceKes, (await getMarketplaceFeeRanges()).publication) }
    catch { return response.status(503).json({ error: { code: 'FEE_RANGES_UNAVAILABLE', message: 'Publication fee ranges are unavailable.' } }) }
    if (fee === null) return response.status(503).json({ error: { code: 'FEE_RANGE_UNCONFIGURED', message: 'A publication fee has not been configured for this product price.' } })
    if (fee === 0) {
      const now = new Date()
      const published = await database.transaction(async (transaction) => {
        const [expirySetting] = await transaction.select({ value: marketplaceSettings.value }).from(marketplaceSettings).where(eq(marketplaceSettings.key, 'listing_expiry_days')).limit(1)
        const [updated] = await transaction.update(marketplaceProducts).set({ status: 'published', publishedAt: now, expiresAt: listingExpiryAt(now, expirySetting?.value), updatedAt: now })
          .where(and(eq(marketplaceProducts.id, product.id), eq(marketplaceProducts.status, 'pending_payment'))).returning({ id: marketplaceProducts.id })
        if (!updated) return false
        if (product.sellerEmail) await enqueueMarketplaceEmail(transaction, { eventKey: `listing:${product.reference}:published-free`, to: product.sellerEmail, kind: 'product_published', data: { name: product.sellerName, title: product.title, reference: product.reference, amountKes: 0 } })
        return true
      })
      if (!published) return response.status(409).json({ error: { code: 'SUBMISSION_NOT_PAYABLE', message: 'This listing is no longer awaiting publication.' } })
      return response.json({ data: { status: 'succeeded', amountKes: 0, currency: 'KES', paymentPurpose: 'PRODUCT_PUBLICATION', free: true } })
    }
    assertDarajaConfigured()
    const phone = normalizeKenyanPhone(parsed.data.phone)
    const paymentStatusToken = parsed.data.submissionToken ?? createSecret()
    const reservation = await reservePayment({ purpose: 'PRODUCT_PUBLICATION', productId: product.id, phone, amountKes: fee, accessToken: paymentStatusToken, customerEmail: product.sellerEmail, recipientName: product.sellerName })
    if (reservation.kind === 'not_payable') {
      response.status(409).json({ error: { code: 'SUBMISSION_NOT_PAYABLE', message: 'This listing is not awaiting publication payment.' } })
      return
    }
    if (reservation.kind === 'existing') {
      response.json({ data: { paymentReference: reservation.paymentReference, status: reservation.status, amountKes: reservation.amountKes, currency: 'KES', paymentPurpose: 'PRODUCT_PUBLICATION', existing: true } })
      return
    }
    const result = await startPayment({ id: reservation.id, paymentReference: reservation.paymentReference, purpose: 'PRODUCT_PUBLICATION', productId: product.id, phone, amountKes: fee, accessToken: paymentStatusToken, customerEmail: product.sellerEmail, recipientName: product.sellerName })
    response.status(202).json({ data: { ...result, amountKes: fee, currency: 'KES', paymentPurpose: 'PRODUCT_PUBLICATION' } })
  } catch (error) {
    if (error instanceof DarajaUnavailableError || (error instanceof Error && /valid Kenyan mobile number/.test(error.message))) {
      sendPaymentError(response, error)
      return
    }
    next(error)
  }
})

paymentRouter.post('/contact-unlock', paymentInitiationLimiter, async (request, response, next) => {
  const parsed = unlockInput.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ error: { code: 'INVALID_PAYMENT_REQUEST', message: 'The payment request is invalid.' } })
    return
  }
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace data is temporarily unavailable.' } })
    return
  }
  try {
    const [product] = await database.select({ id: marketplaceProducts.id, status: marketplaceProducts.status, priceKes: marketplaceProducts.priceKes, name: marketplaceSellers.name, phone: marketplaceSellers.phone, whatsapp: marketplaceSellers.whatsapp, email: marketplaceSellers.email })
      .from(marketplaceProducts).innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
      .where(and(eq(marketplaceProducts.slug, parsed.data.slug), eq(marketplaceProducts.status, 'published'), gt(marketplaceProducts.expiresAt, new Date()))).limit(1)
    if (!product) {
      response.status(404).json({ error: { code: 'LISTING_NOT_FOUND', message: 'This listing is not available.' } })
      return
    }
    let fee: number | null
    try { fee = resolveFeeForPrice(product.priceKes, (await getMarketplaceFeeRanges()).contactUnlock) }
    catch { return response.status(503).json({ error: { code: 'FEE_RANGES_UNAVAILABLE', message: 'Contact unlock fee ranges are unavailable.' } }) }
    if (fee === null) return response.status(503).json({ error: { code: 'FEE_RANGE_UNCONFIGURED', message: 'A contact unlock fee has not been configured for this product price.' } })
    if (fee === 0) {
      response.setHeader('Cache-Control', 'no-store')
      return response.json({ data: { free: true, contact: { name: product.name, phone: product.phone, whatsapp: product.whatsapp, email: product.email } } })
    }
    assertDarajaConfigured()
    const phone = normalizeKenyanPhone(parsed.data.phone)
    const accessToken = createSecret()
    const reservation = await reservePayment({ purpose: 'CONTACT_UNLOCK', productId: product.id, phone, amountKes: fee, accessToken, customerEmail: parsed.data.email.toLowerCase(), payerName: parsed.data.name })
    if (reservation.kind === 'not_payable') {
      response.status(404).json({ error: { code: 'LISTING_NOT_FOUND', message: 'This listing is not available.' } })
      return
    }
    if (reservation.kind === 'existing') {
      response.status(409).json({ error: { code: 'PAYMENT_ALREADY_PENDING', message: 'A contact-unlock payment is already in progress for this listing and phone.', paymentReference: reservation.paymentReference } })
      return
    }
    const result = await startPayment({ id: reservation.id, paymentReference: reservation.paymentReference, purpose: 'CONTACT_UNLOCK', productId: product.id, phone, amountKes: fee, accessToken, customerEmail: parsed.data.email.toLowerCase(), payerName: parsed.data.name })
    response.status(202).json({ data: { ...result, accessToken, amountKes: fee, currency: 'KES', paymentPurpose: 'CONTACT_UNLOCK' } })
  } catch (error) {
    if (error instanceof DarajaUnavailableError || (error instanceof Error && /valid Kenyan mobile number/.test(error.message))) {
      sendPaymentError(response, error)
      return
    }
    next(error)
  }
})

paymentRouter.get('/:reference/status', paymentStatusLimiter, optionalMarketplaceSeller, async (request, response) => {
  const reference = z.string().regex(/^MP-[A-F0-9]{16}$/).safeParse(request.params.reference)
  const token = request.get('x-payment-token') ?? ''
  const sellerSession = response.locals.marketplaceSeller as MarketplaceSellerSession | undefined
  if (!reference.success || (!sellerSession && token.length < 20)) {
    response.status(404).json({ error: { code: 'PAYMENT_NOT_FOUND', message: 'The payment could not be found.' } })
    return
  }
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace status is temporarily unavailable.' } })
    return
  }
  const [payment] = await database.select({ reference: marketplacePayments.paymentReference, status: marketplacePayments.status, purpose: marketplacePayments.purpose, productId: marketplacePayments.productId, amountKes: marketplacePayments.amountKes, accessTokenHash: marketplacePayments.accessTokenHash })
    .from(marketplacePayments).where(eq(marketplacePayments.paymentReference, reference.data)).limit(1)
  const [product] = payment?.productId ? await database.select({ status: marketplaceProducts.status, reference: marketplaceProducts.reference, sellerAccountId: marketplaceSellers.accountId })
    .from(marketplaceProducts).innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id)).where(eq(marketplaceProducts.id, payment.productId)).limit(1) : []
  const tokenAuthorized = Boolean(payment && token.length >= 20 && payment.accessTokenHash === hashSecret(token))
  const sellerAuthorized = Boolean(payment && sellerSession && payment.purpose === 'PRODUCT_PUBLICATION' && product?.sellerAccountId === sellerSession.id)
  const authorized = tokenAuthorized || sellerAuthorized
  if (!authorized || !payment) {
    response.status(404).json({ error: { code: 'PAYMENT_NOT_FOUND', message: 'The payment could not be found.' } })
    return
  }
  response.json({ data: { reference: payment.reference, status: payment.status, purpose: payment.purpose, amountKes: payment.amountKes, listingStatus: product?.status ?? null, listingReference: product?.reference ?? null } })
})

paymentRouter.post('/callback/:token', async (request, response) => {
  const expectedToken = process.env.MARKETPLACE_DARAJA_CALLBACK_TOKEN ?? ''
  if (!expectedToken || !verifyCallbackToken(request.params.token, expectedToken)) {
    response.status(404).json({ ResultCode: 1, ResultDesc: 'Not found' })
    return
  }
  const parsed = callbackSchema.safeParse(request.body)
  if (!parsed.success) {
    response.status(400).json({ ResultCode: 1, ResultDesc: 'Invalid callback' })
    return
  }
  if (!database) {
    response.status(503).json({ ResultCode: 1, ResultDesc: 'Payment services are unavailable.' })
    return
  }
  const callback = parsed.data.Body.stkCallback
  const resultCode = String(callback.ResultCode)
  const [payment] = await database.select({ id: marketplacePayments.id, applicationId: marketplacePayments.applicationId, reference: marketplacePayments.paymentReference, checkoutRequestId: marketplacePayments.checkoutRequestId, merchantRequestId: marketplacePayments.merchantRequestId, purpose: marketplacePayments.purpose, productId: marketplacePayments.productId, amountKes: marketplacePayments.amountKes, phone: marketplacePayments.phone, customerEmail: marketplacePayments.customerEmail, providerDetails: marketplacePayments.providerDetails, status: marketplacePayments.status, accessTokenHash: marketplacePayments.accessTokenHash, createdAt: marketplacePayments.createdAt, productTitle: marketplaceProducts.title, sellerEmail: marketplaceSellers.email, sellerName: marketplaceSellers.name, sellerPhone: marketplaceSellers.phone, sellerWhatsApp: marketplaceSellers.whatsapp, sellerCounty: marketplaceCounties.name, sellerSubcounty: marketplaceSellers.subcounty, sellerTown: marketplaceSellers.town, sellerArea: marketplaceSellers.area })
    .from(marketplacePayments).leftJoin(marketplaceProducts, eq(marketplacePayments.productId, marketplaceProducts.id))
    .leftJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
    .leftJoin(marketplaceCounties, eq(marketplaceSellers.countyId, marketplaceCounties.id))
    .where(eq(marketplacePayments.checkoutRequestId, callback.CheckoutRequestID)).limit(1)
  if (!payment) {
    const [subscriptionPayment] = await database.select({
      id: marketplaceShopSubscriptionPayments.id,
      paymentReference: marketplaceShopSubscriptionPayments.paymentReference,
      subscriptionId: marketplaceShopSubscriptionPayments.subscriptionId,
      shopId: marketplaceShopSubscriptionPayments.shopId,
      planId: marketplaceShopSubscriptionPayments.planId,
      billingCycle: marketplaceShopSubscriptionPayments.billingCycle,
      amountKes: marketplaceShopSubscriptionPayments.amountKes,
      phone: marketplaceShopSubscriptionPayments.phone,
      merchantRequestId: marketplaceShopSubscriptionPayments.merchantRequestId,
      checkoutRequestId: marketplaceShopSubscriptionPayments.checkoutRequestId,
      status: marketplaceShopSubscriptionPayments.status,
      createdAt: marketplaceShopSubscriptionPayments.createdAt,
    }).from(marketplaceShopSubscriptionPayments).where(eq(marketplaceShopSubscriptionPayments.checkoutRequestId, callback.CheckoutRequestID)).limit(1)
    if (subscriptionPayment) {
      if (callback.MerchantRequestID !== subscriptionPayment.merchantRequestId) {
        response.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' })
        return
      }
      if (resultCode === '0') {
        const values = new Map((callback.CallbackMetadata?.Item ?? []).map(({ Name, Value }) => [Name, Value]))
        const amount = Number(values.get('Amount'))
        const callbackPhone = normalizeKenyanPhone(String(values.get('PhoneNumber') ?? ''))
        const receiptValue = values.get('MpesaReceiptNumber')
        const receipt = typeof receiptValue === 'string' ? receiptValue : ''
        const transactionAt = parseDarajaTimestamp(values.get('TransactionDate'))
        try {
          const verified = await queryStkPayment(callback.CheckoutRequestID)
          const matches = verifyMarketplaceStkCallback({
            callbackResultCode: resultCode,
            callbackCheckoutRequestId: callback.CheckoutRequestID,
            callbackMerchantRequestId: callback.MerchantRequestID,
            queryCheckoutRequestId: verified.checkoutRequestId,
            queryMerchantRequestId: verified.merchantRequestId,
            queryResultCode: verified.resultCode,
            callbackAmount: amount,
            expectedAmount: subscriptionPayment.amountKes,
            callbackPhone,
            expectedPhone: subscriptionPayment.phone ?? '',
            receipt,
            transactionAt,
            paymentCreatedAt: subscriptionPayment.createdAt,
          })
          if (matches) {
            const now = new Date()
            await database.transaction(async (transaction) => {
              const updated = await transaction.update(marketplaceShopSubscriptionPayments).set({ status: 'succeeded', transactionCode: receipt || null, verifiedAt: now, callbackReceivedAt: now, providerDetails: { receipt, checkoutRequestId: callback.CheckoutRequestID, merchantRequestId: callback.MerchantRequestID }, updatedAt: now }).where(and(eq(marketplaceShopSubscriptionPayments.id, subscriptionPayment.id), eq(marketplaceShopSubscriptionPayments.status, 'pending'))).returning({ id: marketplaceShopSubscriptionPayments.id })
              if (!updated.length) return
              const [plan] = await transaction.select({ gracePeriodDays: marketplaceRentalPlans.gracePeriodDays }).from(marketplaceRentalPlans).where(eq(marketplaceRentalPlans.id, subscriptionPayment.planId)).limit(1)
              const startsAt = now
              const expiresAt = new Date(now)
              if (subscriptionPayment.billingCycle === 'annual') expiresAt.setUTCFullYear(expiresAt.getUTCFullYear() + 1)
              else expiresAt.setUTCMonth(expiresAt.getUTCMonth() + 1)
              const gracePeriodDays = plan?.gracePeriodDays ?? 0
              await transaction.update(marketplaceShopSubscriptions).set({ status: 'active', planId: subscriptionPayment.planId, billingCycle: subscriptionPayment.billingCycle, billingAmountKes: subscriptionPayment.amountKes, startsAt, expiresAt, gracePeriodEndsAt: gracePeriodDays > 0 ? new Date(expiresAt.getTime() + gracePeriodDays * 86400000) : null, nextRenewalAt: expiresAt, autoRenew: true, cancelRenewalAt: null, updatedAt: now }).where(eq(marketplaceShopSubscriptions.id, subscriptionPayment.subscriptionId))
            })
            response.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' })
            return
          }
          response.status(503).json({ ResultCode: 1, ResultDesc: 'Payment verification did not match the subscription payment.' })
          return
        } catch {
          response.status(503).json({ ResultCode: 1, ResultDesc: 'Payment verification is temporarily unavailable' })
          return
        }
      }
      const failedStatus = callbackFailureStatus(resultCode)
      await database.update(marketplaceShopSubscriptionPayments).set({ status: failedStatus, callbackReceivedAt: new Date(), failureReason: safeCallbackDescription(callback.ResultDesc), updatedAt: new Date() }).where(and(eq(marketplaceShopSubscriptionPayments.id, subscriptionPayment.id), eq(marketplaceShopSubscriptionPayments.status, 'pending')))
      response.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' })
      return
    }
    const [rentalPayment] = await database.select({
      id: marketplaceRentalPayments.id,
      reference: marketplaceRentalPayments.paymentReference,
      invoiceId: marketplaceRentalPayments.invoiceId,
      amountKes: marketplaceRentalPayments.amountKes,
      phone: marketplaceRentalPayments.phone,
      merchantRequestId: marketplaceRentalPayments.merchantRequestId,
      checkoutRequestId: marketplaceRentalPayments.checkoutRequestId,
      status: marketplaceRentalPayments.status,
      createdAt: marketplaceRentalPayments.createdAt,
    }).from(marketplaceRentalPayments).where(eq(marketplaceRentalPayments.checkoutRequestId, callback.CheckoutRequestID)).limit(1)
    if (!rentalPayment) {
      const [matrixPayment] = await database.select({ id: matrixPlatformPayments.id, businessId: matrixPlatformPayments.businessId, purpose: matrixPlatformPayments.purpose, paymentConfigId: matrixPlatformPayments.paymentConfigId, customerId: matrixPlatformPayments.customerId, packageId: matrixPlatformPayments.packageId, amountKes: matrixPlatformPayments.amountKes, phone: matrixPlatformPayments.phone, merchantRequestId: matrixPlatformPayments.merchantRequestId, checkoutRequestId: matrixPlatformPayments.checkoutRequestId, status: matrixPlatformPayments.status, callbackPayload: matrixPlatformPayments.callbackPayload, createdAt: matrixPlatformPayments.createdAt }).from(matrixPlatformPayments).where(and(eq(matrixPlatformPayments.checkoutRequestId, callback.CheckoutRequestID), eq(matrixPlatformPayments.merchantRequestId, callback.MerchantRequestID))).limit(1)
      if (!matrixPayment) {
        response.status(503).json({ ResultCode: 1, ResultDesc: 'Payment request is not ready for verification; retry callback.' })
        return
      }
      if (resultCode === '0') {
        const values = new Map((callback.CallbackMetadata?.Item ?? []).map(({ Name, Value }) => [Name, Value]))
        const amount = Number(values.get('Amount'))
        const callbackPhone = normalizeKenyanPhone(String(values.get('PhoneNumber') ?? ''))
        const receiptValue = values.get('MpesaReceiptNumber')
        const receipt = typeof receiptValue === 'string' ? receiptValue : ''
        const transactionAt = parseDarajaTimestamp(values.get('TransactionDate'))
        try {
          let darajaEnvironment: NodeJS.ProcessEnv | undefined
          if (matrixPayment.paymentConfigId) {
            const [paymentConfig] = await database.select().from(matrixPlatformPaymentConfigs).where(and(eq(matrixPlatformPaymentConfigs.id, matrixPayment.paymentConfigId), eq(matrixPlatformPaymentConfigs.businessId, matrixPayment.businessId))).limit(1)
            if (!paymentConfig) return response.status(503).json({ ResultCode: 1, ResultDesc: 'Business payment configuration is unavailable; retry callback.' })
            darajaEnvironment = matrixDarajaEnvironment(paymentConfig, decryptMatrixDarajaSecrets(paymentConfig.credentialsCiphertext, paymentConfig))
          }
          const verified = await queryStkPayment(callback.CheckoutRequestID, darajaEnvironment ? { env: darajaEnvironment } : {})
          const matches = verifyMarketplaceStkCallback({
            callbackResultCode: resultCode,
            callbackCheckoutRequestId: callback.CheckoutRequestID,
            callbackMerchantRequestId: callback.MerchantRequestID,
            queryCheckoutRequestId: verified.checkoutRequestId,
            queryMerchantRequestId: verified.merchantRequestId,
            queryResultCode: verified.resultCode,
            callbackAmount: amount,
            expectedAmount: matrixPayment.amountKes,
            callbackPhone,
            expectedPhone: matrixPayment.phone,
            receipt,
            transactionAt,
            paymentCreatedAt: matrixPayment.createdAt,
          })
          if (matches) {
            const now = new Date()
            const devicePayload = matrixPayment.callbackPayload && typeof matrixPayment.callbackPayload === 'object' ? matrixPayment.callbackPayload : {}
            await database.transaction(async (transaction) => {
              const [settledPayment] = await transaction.update(matrixPlatformPayments).set({ status: 'succeeded', amountKes: amount, receiptNumber: receipt || null, verifiedAt: now, provisioningStatus: 'pending', callbackPayload: { ...devicePayload, checkoutRequestId: callback.CheckoutRequestID, merchantRequestId: callback.MerchantRequestID, receipt }, updatedAt: now }).where(and(eq(matrixPlatformPayments.id, matrixPayment.id), inArray(matrixPlatformPayments.status, ['pending', 'ambiguous']))).returning({ id: matrixPlatformPayments.id })
              if (!settledPayment) return
              if (matrixPayment.purpose === 'subscription') {
                const subscriptionId = typeof devicePayload.subscriptionId === 'string' ? devicePayload.subscriptionId : ''
                const planId = typeof devicePayload.planId === 'string' ? devicePayload.planId : ''
                const expiresAt = new Date(now)
                expiresAt.setUTCMonth(expiresAt.getUTCMonth() + 1)
                const [activated] = subscriptionId && planId ? await transaction.update(matrixPlatformSubscriptions).set({ status: 'active', startsAt: now, expiresAt, gracePeriodEndsAt: null, updatedAt: now }).where(and(eq(matrixPlatformSubscriptions.id, subscriptionId), eq(matrixPlatformSubscriptions.businessId, matrixPayment.businessId), eq(matrixPlatformSubscriptions.planId, planId), eq(matrixPlatformSubscriptions.status, 'pending'))).returning({ id: matrixPlatformSubscriptions.id }) : []
                if (!activated) {
                  await transaction.update(matrixPlatformPayments).set({ provisioningStatus: 'failed', provisioningError: 'Verified payment has no matching pending MATRIX subscription.', updatedAt: now }).where(eq(matrixPlatformPayments.id, matrixPayment.id))
                  await transaction.insert(matrixPlatformAuditLogs).values({ businessId: matrixPayment.businessId, actorAccountId: null, action: 'subscription.activation_failed', resourceType: 'matrix_platform_payment', resourceId: matrixPayment.id, metadata: { receipt, reason: 'pending_subscription_not_found' } })
                  return
                }
                await transaction.update(matrixPlatformSubscriptions).set({ status: 'cancelled', updatedAt: now }).where(and(eq(matrixPlatformSubscriptions.businessId, matrixPayment.businessId), ne(matrixPlatformSubscriptions.id, activated.id), inArray(matrixPlatformSubscriptions.status, ['active', 'grace'])))
                await transaction.update(matrixPlatformPayments).set({ provisioningStatus: 'activated', provisioningError: null, updatedAt: now }).where(eq(matrixPlatformPayments.id, matrixPayment.id))
                await transaction.insert(matrixPlatformAuditLogs).values({ businessId: matrixPayment.businessId, actorAccountId: null, action: 'subscription.payment_verified', resourceType: 'matrix_platform_subscription', resourceId: activated.id, metadata: { receipt, amountKes: amount } })
                return
              }
              const [packageSnapshot] = matrixPayment.packageId ? await transaction.select({ name: matrixPlatformHotspotPackages.name }).from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.id, matrixPayment.packageId), eq(matrixPlatformHotspotPackages.businessId, matrixPayment.businessId))).limit(1) : []
              const invoiceReference = `MXI-${matrixPayment.id.replace(/-/g, '').toUpperCase()}`
              const [invoice] = await transaction.insert(matrixPlatformInvoices).values({
                businessId: matrixPayment.businessId,
                paymentId: matrixPayment.id,
                customerId: matrixPayment.customerId,
                invoiceReference,
                customerPhone: matrixPayment.phone,
                subtotalKes: amount,
                taxKes: 0,
                totalKes: amount,
                status: 'paid',
                snapshot: { description: packageSnapshot?.name ?? 'Internet package', packageId: matrixPayment.packageId, receipt, verifiedAt: now.toISOString() },
                issuedAt: now,
                paidAt: now,
              }).onConflictDoNothing({ target: matrixPlatformInvoices.paymentId }).returning({ id: matrixPlatformInvoices.id })
              if (invoice) await transaction.insert(matrixPlatformLedgerEntries).values({
                businessId: matrixPayment.businessId,
                invoiceId: invoice.id,
                paymentId: matrixPayment.id,
                entryType: 'internet_payment',
                amountKes: amount,
                idempotencyKey: `internet-payment:${matrixPayment.id}`,
                metadata: { receipt, phone: matrixPayment.phone, packageId: matrixPayment.packageId },
              }).onConflictDoNothing({ target: [matrixPlatformLedgerEntries.businessId, matrixPlatformLedgerEntries.idempotencyKey] })
              const [existing] = await transaction.select({ id: matrixAccessActivations.id }).from(matrixAccessActivations).where(eq(matrixAccessActivations.paymentId, matrixPayment.id)).limit(1)
              if (!existing) {
                const [packageRow] = matrixPayment.packageId ? await transaction.select().from(matrixPlatformHotspotPackages).where(and(eq(matrixPlatformHotspotPackages.id, matrixPayment.packageId), eq(matrixPlatformHotspotPackages.businessId, matrixPayment.businessId))).limit(1) : [undefined]
                const [router] = packageRow?.routerId ? await transaction.select({ id: matrixPlatformRouters.id }).from(matrixPlatformRouters).where(and(eq(matrixPlatformRouters.id, packageRow.routerId), eq(matrixPlatformRouters.businessId, matrixPayment.businessId), eq(matrixPlatformRouters.status, 'online'))).limit(1) : []
                if (!packageRow || !router) {
                  await transaction.update(matrixPlatformPayments).set({ provisioningStatus: 'failed', provisioningError: !router ? 'The package router is offline or unavailable.' : 'Purchased package is unavailable.', updatedAt: now }).where(eq(matrixPlatformPayments.id, matrixPayment.id))
                } else {
                  const expiresAt = new Date(now.getTime() + packageRow.durationSeconds * 1000)
                  const username = `MX-${receipt.replace(/[^A-Z0-9]/gi, '').slice(0, 12).toUpperCase() || randomBytes(6).toString('hex').toUpperCase()}`
                  const profileName = packageRow.routerProfileName ?? `matrix-${packageRow.id.slice(0, 12)}`
                  const deviceId = typeof devicePayload.deviceId === 'string' ? devicePayload.deviceId : null
                  const macAddress = typeof devicePayload.macAddress === 'string' ? devicePayload.macAddress : undefined
                  const ipAddress = typeof devicePayload.ipAddress === 'string' ? devicePayload.ipAddress : undefined
                  const [activation] = await transaction.insert(matrixAccessActivations).values({ businessId: matrixPayment.businessId, routerId: router.id, packageId: packageRow.id, customerId: matrixPayment.customerId, paymentId: matrixPayment.id, deviceId, username, status: 'queued', activationType: 'payment', expiresAt }).returning()
                  if (activation) {
                    if (packageRow.syncStatus !== 'synced') {
                      await transaction.update(matrixPlatformHotspotPackages).set({ syncStatus: 'pending', syncError: null, routerProfileName: profileName, updatedAt: now }).where(eq(matrixPlatformHotspotPackages.id, packageRow.id))
                      await transaction.insert(matrixRouterCommands).values({ businessId: matrixPayment.businessId, routerId: router.id, commandType: 'hotspot.sync.package', payload: { packageId: packageRow.id, profileName, name: packageRow.name, durationSeconds: packageRow.durationSeconds, dataLimitMb: packageRow.dataLimitMb, downloadSpeedKbps: packageRow.downloadSpeedKbps, uploadSpeedKbps: packageRow.uploadSpeedKbps, deviceLimit: packageRow.deviceLimit, status: packageRow.status }, status: 'queued', expiresAt: new Date(now.getTime() + 10 * 60_000) })
                    }
                    await transaction.insert(matrixRouterCommands).values({ businessId: matrixPayment.businessId, routerId: router.id, commandType: 'hotspot.provision.user', payload: { activationId: activation.id, username, profileName, macAddress, ipAddress, expiresAt: expiresAt.toISOString(), durationSeconds: packageRow.durationSeconds, dataLimitMb: packageRow.dataLimitMb, downloadSpeedKbps: packageRow.downloadSpeedKbps, uploadSpeedKbps: packageRow.uploadSpeedKbps, deviceLimit: packageRow.deviceLimit }, status: 'queued', expiresAt: new Date(now.getTime() + 10 * 60_000) })
                    await transaction.update(matrixPlatformPayments).set({ provisioningStatus: 'queued', updatedAt: now }).where(eq(matrixPlatformPayments.id, matrixPayment.id))
                  }
                }
              }
            })
            response.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' })
            return
          }
        } catch {
          response.status(503).json({ ResultCode: 1, ResultDesc: 'Payment verification is temporarily unavailable' })
          return
        }
      }
      await database.update(matrixPlatformPayments).set({ status: 'failed', provisioningStatus: 'failed', provisioningError: 'Payment verification did not match the selected package amount, phone number or Daraja callback.', callbackPayload: { resultCode, resultDesc: safeCallbackDescription(callback.ResultDesc), mismatch: 'callback_verification_failed' }, updatedAt: new Date() }).where(and(eq(matrixPlatformPayments.id, matrixPayment.id), inArray(matrixPlatformPayments.status, ['pending', 'ambiguous'])))
      response.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' })
      return
    }
    if (callback.MerchantRequestID !== rentalPayment.merchantRequestId) {
      response.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' })
      return
    }
    if (resultCode === '0') {
      const values = new Map((callback.CallbackMetadata?.Item ?? []).map(({ Name, Value }) => [Name, Value]))
      const amount = Number(values.get('Amount'))
      const callbackPhone = normalizeKenyanPhone(String(values.get('PhoneNumber') ?? ''))
      const receiptValue = values.get('MpesaReceiptNumber')
      const receipt = typeof receiptValue === 'string' ? receiptValue : ''
      const transactionAt = parseDarajaTimestamp(values.get('TransactionDate'))
      try {
        const verified = await queryStkPayment(callback.CheckoutRequestID)
        const matches = verifyMarketplaceStkCallback({
          callbackResultCode: resultCode,
          callbackCheckoutRequestId: callback.CheckoutRequestID,
          callbackMerchantRequestId: callback.MerchantRequestID,
          queryCheckoutRequestId: verified.checkoutRequestId,
          queryMerchantRequestId: verified.merchantRequestId,
          queryResultCode: verified.resultCode,
          callbackAmount: amount,
          expectedAmount: rentalPayment.amountKes,
          callbackPhone,
          expectedPhone: rentalPayment.phone ?? '',
          receipt,
          transactionAt,
          paymentCreatedAt: rentalPayment.createdAt,
        })
        if (matches) {
          const now = new Date()
          await database.transaction(async (transaction) => {
            const updated = await transaction.update(marketplaceRentalPayments).set({
              status: 'succeeded', transactionCode: receipt || null, verifiedAt: now, callbackReceivedAt: now, updatedAt: now,
            }).where(and(eq(marketplaceRentalPayments.id, rentalPayment.id), inArray(marketplaceRentalPayments.status, ['pending']))).returning({ id: marketplaceRentalPayments.id })
            if (!updated.length) return
            await transaction.update(marketplaceRentalInvoices).set({
              paidKes: rentalPayment.amountKes,
              balanceKes: 0,
              status: 'paid',
              updatedAt: now,
            }).where(eq(marketplaceRentalInvoices.id, rentalPayment.invoiceId))
          })
          response.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' })
          return
        }
      } catch {
        response.status(503).json({ ResultCode: 1, ResultDesc: 'Payment verification is temporarily unavailable' })
        return
      }
    }
    const failedStatus = callbackFailureStatus(resultCode)
    await database.update(marketplaceRentalPayments).set({
      status: 'failed',
      callbackReceivedAt: new Date(),
      failureReason: safeCallbackDescription(callback.ResultDesc),
      updatedAt: new Date(),
    }).where(and(eq(marketplaceRentalPayments.id, rentalPayment.id), eq(marketplaceRentalPayments.status, 'pending')))
    response.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' })
    return
  }
  if (payment.applicationId !== 'MARKETHUB') {
    response.status(503).json({ ResultCode: 1, ResultDesc: 'Payment application is invalid.' })
    return
  }
  if (callback.MerchantRequestID !== payment.merchantRequestId) {
    response.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' })
    return
  }
  const fingerprint = paymentCallbackFingerprint(request.body)
  const [insertedCallback] = await database.insert(marketplacePaymentCallbacks).values({
    paymentId: payment.id,
    payloadHash: fingerprint,
    payload: request.body as Record<string, unknown>,
    outcome: 'received',
  }).onConflictDoNothing({ target: marketplacePaymentCallbacks.payloadHash }).returning({ id: marketplacePaymentCallbacks.id })
  const [callbackEvent] = insertedCallback
    ? [insertedCallback]
    : await database.select({ id: marketplacePaymentCallbacks.id }).from(marketplacePaymentCallbacks).where(eq(marketplacePaymentCallbacks.payloadHash, fingerprint)).limit(1)
  if (!callbackEvent) {
    response.status(503).json({ ResultCode: 1, ResultDesc: 'Callback could not be recorded; retry.' })
    return
  }
  const callbackReceivedAt = new Date()
  await database.update(marketplacePayments).set({
    callbackReceivedAt: sql`coalesce(${marketplacePayments.callbackReceivedAt}, ${callbackReceivedAt})`,
    updatedAt: callbackReceivedAt,
  }).where(eq(marketplacePayments.id, payment.id))
  let callbackOutcome = 'verified_failure'
  let shouldSettle = false
  let verificationCompletedAt: Date | null = null
  let failureStatus: 'failed' | 'cancelled' | 'expired' | 'ambiguous' = 'failed'
  if (resultCode === '0') {
    const values = new Map((callback.CallbackMetadata?.Item ?? []).map(({ Name, Value }) => [Name, Value]))
    const amount = Number(values.get('Amount'))
    const callbackPhone = normalizeKenyanPhone(String(values.get('PhoneNumber') ?? ''))
    const receiptValue = values.get('MpesaReceiptNumber')
    const receipt = typeof receiptValue === 'string' ? receiptValue : ''
    const transactionAt = parseDarajaTimestamp(values.get('TransactionDate'))
    try {
      const verified = await queryStkPayment(callback.CheckoutRequestID)
      verificationCompletedAt = new Date()
      const callbackMatches = verifyMarketplaceStkCallback({
        callbackResultCode: resultCode,
        callbackCheckoutRequestId: callback.CheckoutRequestID,
        callbackMerchantRequestId: callback.MerchantRequestID,
        queryCheckoutRequestId: verified.checkoutRequestId,
        queryMerchantRequestId: verified.merchantRequestId,
        queryResultCode: verified.resultCode,
        callbackAmount: amount,
        expectedAmount: payment.amountKes,
        callbackPhone,
        expectedPhone: payment.phone,
        receipt,
        transactionAt,
        paymentCreatedAt: payment.createdAt,
      })
      if (callbackMatches) {
        callbackOutcome = 'verified_success'
        shouldSettle = true
      } else {
        callbackOutcome = 'verification_mismatch'
        failureStatus = 'ambiguous'
      }
    } catch {
      response.status(503).json({ ResultCode: 1, ResultDesc: 'Payment verification is temporarily unavailable' })
      return
    }
    if (shouldSettle) {
      const now = new Date()
      await database.transaction(async (transaction) => {
        await transaction.update(marketplacePaymentCallbacks).set({ outcome: callbackOutcome, processedAt: now }).where(eq(marketplacePaymentCallbacks.id, callbackEvent.id))
        const updated = await transaction.update(marketplacePayments).set({
          status: 'succeeded',
          callbackProcessedAt: now,
          verificationCompletedAt,
          finalizedAt: now,
          providerReceipt: receipt,
          transactionAt,
          verifiedAt: now,
          providerDetails: { ...(payment.providerDetails ?? {}), verification: 'stk_query_and_callback_match', resultCode, checkoutRequestId: callback.CheckoutRequestID, merchantRequestId: callback.MerchantRequestID },
          updatedAt: now,
        }).where(and(eq(marketplacePayments.id, payment.id), inArray(marketplacePayments.status, ['initiated', 'pending', 'processing', 'ambiguous']))).returning({ id: marketplacePayments.id })
        if (!updated.length || !payment.productId) return
        if (payment.purpose === 'PRODUCT_PUBLICATION') {
          const [expirySetting] = await transaction.select({ value: marketplaceSettings.value }).from(marketplaceSettings)
            .where(eq(marketplaceSettings.key, 'listing_expiry_days')).limit(1)
          await transaction.update(marketplaceProducts).set({ status: 'published', publishedAt: now, expiresAt: listingExpiryAt(now, expirySetting?.value), updatedAt: now })
            .where(and(eq(marketplaceProducts.id, payment.productId), eq(marketplaceProducts.status, 'pending_payment')))
          if (payment.customerEmail) {
            await enqueueMarketplaceEmail(transaction, { eventKey: `payment:${payment.reference}:verified`, to: payment.customerEmail, kind: 'publication_payment_success', data: { name: payment.sellerName, title: payment.productTitle, reference: payment.reference, amountKes: payment.amountKes } })
            await enqueueMarketplaceEmail(transaction, { eventKey: `listing:${payment.reference}:published`, to: payment.customerEmail, kind: 'product_published', data: { name: payment.sellerName, title: payment.productTitle, reference: payment.reference, amountKes: payment.amountKes } })
            await enqueueMarketplaceEmail(transaction, { eventKey: `payment:${payment.reference}:receipt`, to: payment.customerEmail, kind: 'payment_receipt', data: { name: payment.sellerName, title: payment.productTitle, reference: payment.reference, amountKes: payment.amountKes } })
          }
          const admins = await transaction.select({ email: marketplaceAdminUsers.email }).from(marketplaceAdminUsers)
            .where(and(eq(marketplaceAdminUsers.active, true), inArray(marketplaceAdminUsers.role, ['super_admin', 'marketplace_finance_admin'])))
          for (const admin of admins) await enqueueMarketplaceEmail(transaction, { eventKey: `payment:${payment.reference}:admin-success:${admin.email}`, to: admin.email, kind: 'admin_publication_success', data: { title: payment.productTitle, reference: payment.reference, amountKes: payment.amountKes } })
        } else if (payment.purpose === 'RENTAL_REQUEST') {
          const rentalReference = typeof payment.providerDetails?.rentalRequestReference === 'string' ? payment.providerDetails.rentalRequestReference : ''
          if (rentalReference) {
            await transaction.update(marketplaceProductRentalRequests).set({ status: 'accepted', acceptedAt: now, updatedAt: now }).where(and(eq(marketplaceProductRentalRequests.reference, rentalReference), eq(marketplaceProductRentalRequests.status, 'pending')))
          }
        } else if (payment.purpose === 'CONTACT_UNLOCK' && payment.accessTokenHash) {
          await transaction.insert(marketplaceContactUnlocks).values({ productId: payment.productId, paymentId: payment.id, tokenHash: payment.accessTokenHash, expiresAt: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000) }).onConflictDoNothing()
          if (payment.customerEmail) {
            const payerName = typeof payment.providerDetails?.payerName === 'string' ? payment.providerDetails.payerName : ''
            await enqueueMarketplaceEmail(transaction, { eventKey: `payment:${payment.reference}:verified`, to: payment.customerEmail, kind: 'contact_unlock_payment_success', data: {
              payerName,
              title: payment.productTitle,
              reference: payment.reference,
              amountKes: payment.amountKes,
              sellerName: payment.sellerName,
              sellerPhone: payment.sellerPhone,
              sellerWhatsApp: payment.sellerWhatsApp,
              sellerEmail: payment.sellerEmail,
              sellerLocation: [payment.sellerArea, payment.sellerTown, payment.sellerSubcounty, payment.sellerCounty].filter(Boolean).join(', '),
            } })
          }
        }
      })
      response.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' })
      return
    }
  } else {
    failureStatus = callbackFailureStatus(resultCode)
  }
  const now = new Date()
  await database.transaction(async (transaction) => {
    await transaction.update(marketplacePaymentCallbacks).set({ outcome: callbackOutcome, processedAt: now }).where(eq(marketplacePaymentCallbacks.id, callbackEvent.id))
    const updated = await transaction.update(marketplacePayments).set({
      status: failureStatus,
      callbackProcessedAt: now,
      verificationCompletedAt,
      ...(failureStatus === 'ambiguous' ? {} : { finalizedAt: now }),
      failureCategory: failureStatus === 'ambiguous' ? 'callback_verification_mismatch' : `callback_${failureStatus}`,
      failureReason: failureStatus === 'ambiguous' ? 'Callback details did not match Daraja verification.' : safeCallbackDescription(callback.ResultDesc) ?? `Daraja reported ${failureStatus}.`,
      providerResponseCode: resultCode,
      providerResponseDescription: safeCallbackDescription(callback.ResultDesc),
      updatedAt: now,
    })
      .where(and(eq(marketplacePayments.id, payment.id), inArray(marketplacePayments.status, ['initiated', 'pending', 'processing', 'ambiguous'])))
      .returning({ id: marketplacePayments.id })
    if (!updated.length) return
    if (failureStatus === 'ambiguous') {
      const admins = await transaction.select({ email: marketplaceAdminUsers.email }).from(marketplaceAdminUsers)
        .where(and(eq(marketplaceAdminUsers.active, true), inArray(marketplaceAdminUsers.role, ['super_admin', 'marketplace_finance_admin'])))
      for (const admin of admins) await enqueueMarketplaceEmail(transaction, {
        eventKey: `payment:${payment.reference}:verification-review:${admin.email}`,
        to: admin.email,
        kind: 'admin_marketplace_activity',
        data: { reference: payment.reference, amountKes: payment.amountKes, reason: 'Daraja verification requires review' },
      })
      return
    }
    if (payment.customerEmail && payment.purpose === 'PRODUCT_PUBLICATION') await enqueueMarketplaceEmail(transaction, {
      eventKey: `payment:${payment.reference}:not-completed:${failureStatus}`,
      to: payment.customerEmail,
      kind: payment.purpose === 'PRODUCT_PUBLICATION' ? 'product_publication_failed' : 'payment_unsuccessful',
      data: { name: payment.sellerName, title: payment.productTitle, reference: payment.reference, amountKes: payment.amountKes },
    })
    const admins = await transaction.select({ email: marketplaceAdminUsers.email }).from(marketplaceAdminUsers)
      .where(and(eq(marketplaceAdminUsers.active, true), inArray(marketplaceAdminUsers.role, ['super_admin', 'marketplace_finance_admin'])))
    for (const admin of admins) await enqueueMarketplaceEmail(transaction, {
      eventKey: `payment:${payment.reference}:admin-failure:${admin.email}`,
      to: admin.email,
      kind: 'admin_payment_failure',
      data: { title: payment.productTitle, reference: payment.reference, amountKes: payment.amountKes, reason: failureStatus },
    })
  })
  response.status(200).json({ ResultCode: 0, ResultDesc: 'Accepted' })
})

paymentRouter.post('/products/:slug/contact', async (request, response) => {
  const slug = z.string().min(1).max(180).safeParse(request.params.slug)
  const token = request.get('x-unlock-token') ?? ''
  if (!slug.success || token.length < 20) {
    response.status(404).json({ error: { code: 'CONTACT_NOT_AVAILABLE', message: 'Seller contact is not available.' } })
    return
  }
  if (!database) {
    response.status(503).json({ error: { code: 'MARKETPLACE_UNAVAILABLE', message: 'Marketplace data is temporarily unavailable.' } })
    return
  }
  const [contact] = await database.select({ name: marketplaceSellers.name, phone: marketplaceSellers.phone, whatsapp: marketplaceSellers.whatsapp, email: marketplaceSellers.email, county: marketplaceCounties.name, subcounty: marketplaceSellers.subcounty, town: marketplaceSellers.town, area: marketplaceSellers.area })
    .from(marketplaceContactUnlocks)
    .innerJoin(marketplacePayments, eq(marketplaceContactUnlocks.paymentId, marketplacePayments.id))
    .innerJoin(marketplaceProducts, eq(marketplaceContactUnlocks.productId, marketplaceProducts.id))
    .innerJoin(marketplaceSellers, eq(marketplaceProducts.sellerId, marketplaceSellers.id))
    .innerJoin(marketplaceCounties, eq(marketplaceSellers.countyId, marketplaceCounties.id))
    .where(and(eq(marketplaceProducts.slug, slug.data), eq(marketplaceProducts.status, 'published'), gt(marketplaceProducts.expiresAt, new Date()), eq(marketplaceContactUnlocks.tokenHash, hashSecret(token)), gt(marketplaceContactUnlocks.expiresAt, new Date()), eq(marketplacePayments.status, 'succeeded')))
    .limit(1)
  if (!contact) {
    response.status(403).json({ error: { code: 'CONTACT_LOCKED', message: 'A verified contact-unlock payment is required.' } })
    return
  }
  response.setHeader('Cache-Control', 'no-store')
  response.json({ data: contact })
})
