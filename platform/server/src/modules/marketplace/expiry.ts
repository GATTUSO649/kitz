import { and, eq, lte, sql } from 'drizzle-orm'
import { database } from '../../database/connection.js'
import { marketplaceRentalNotifications, marketplaceShopSubscriptions, marketplaceShops, marketplaceProducts } from '../../database/schema.js'
import { setWorkerEnabled } from '../../workers/health.js'
import { startScheduledWorker } from '../../workers/scheduler.js'

export const DEFAULT_LISTING_EXPIRY_DAYS = 7
export const MAX_LISTING_EXPIRY_DAYS = 365

export function resolveListingExpiryDays(value: unknown): number {
  const days = Number(value)
  return Number.isSafeInteger(days) && days >= 1 && days <= MAX_LISTING_EXPIRY_DAYS
    ? days
    : DEFAULT_LISTING_EXPIRY_DAYS
}

export function listingExpiryAt(publishedAt: Date, durationDays: unknown): Date {
  return new Date(publishedAt.getTime() + resolveListingExpiryDays(durationDays) * 24 * 60 * 60 * 1000)
}

type ExpiryDatabase = NonNullable<typeof database>

export async function expireDueMarketplaceListings(now = new Date(), databaseClient: ExpiryDatabase | null = database): Promise<number> {
  if (!databaseClient) return 0
  try {
    const expired = await databaseClient.update(marketplaceProducts)
      .set({ status: 'expired', updatedAt: now })
      .where(and(eq(marketplaceProducts.status, 'published'), lte(marketplaceProducts.expiresAt, now)))
      .returning({ id: marketplaceProducts.id })
    return expired.length
  } catch (error) {
    throw Object.assign(new Error('Listing expiry database operation failed.', { cause: error }), { operation: 'expire_due_listings', category: 'database' as const })
  }
}

export async function expireDueSubscriptions(now = new Date(), databaseClient: ExpiryDatabase | null = database): Promise<number> {
  if (!databaseClient) return 0
  try {
    const expired = await databaseClient.update(marketplaceShopSubscriptions)
      .set({ status: 'expired', autoRenew: false, updatedAt: now })
      .where(and(eq(marketplaceShopSubscriptions.status, 'active'), sql`coalesce(${marketplaceShopSubscriptions.gracePeriodEndsAt}, ${marketplaceShopSubscriptions.expiresAt}, ${now}) <= ${now}`))
      .returning({ id: marketplaceShopSubscriptions.id, shopId: marketplaceShopSubscriptions.shopId })
    for (const subscription of expired) {
      const [shop] = await databaseClient.select({ sellerAccountId: marketplaceShops.sellerAccountId }).from(marketplaceShops).where(eq(marketplaceShops.id, subscription.shopId)).limit(1)
      if (shop?.sellerAccountId) {
        await databaseClient.insert(marketplaceRentalNotifications).values({ recipientRole: 'rental_seller', recipientAccountId: shop.sellerAccountId, type: 'subscription_expired', title: 'Subscription expired', body: 'Renew or upgrade your subscription to publish rental products again.' })
      }
    }
    return expired.length
  } catch (error) {
    throw Object.assign(new Error('Subscription expiry database operation failed.', { cause: error }), { operation: 'expire_due_subscriptions', category: 'database' as const })
  }
}

export function startMarketplaceExpiryWorker(): () => void {
  if (!database) {
    setWorkerEnabled('marketplace_listing_expiry', false)
    return () => undefined
  }
  return startScheduledWorker('marketplace_listing_expiry', { intervalMs: 60_000, maximumBackoffMs: 15 * 60_000 }, async () => {
    const [expiredListingCount, expiredSubscriptionCount] = await Promise.all([expireDueMarketplaceListings(), expireDueSubscriptions()])
    const expiredCount = expiredListingCount + expiredSubscriptionCount
    if (expiredCount > 0) console.info('MarketHub listings and subscriptions expired', { worker: 'marketplace_listing_expiry', listingCount: expiredListingCount, subscriptionCount: expiredSubscriptionCount, processedCount: expiredCount })
    return expiredCount
  })
}