import { and, eq, inArray, lte } from 'drizzle-orm'
import { database } from '../../database/connection.js'
import { marketplaceRentalAssignments, marketplaceRentalInvoices, marketplaceRentalTenancies, marketplaceSellerAccounts, marketplaceRentalNotifications } from '../../database/schema.js'
import { enqueueMarketplaceEmail } from '../email/outbox.js'
import { setWorkerEnabled } from '../../workers/health.js'
import { startScheduledWorker } from '../../workers/scheduler.js'

export function rentalBillingPeriod(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

export function rentalInvoiceDueAt(billingStart: Date, rentDueDay: number, now = billingStart): Date {
  const safeDueDay = Number.isSafeInteger(rentDueDay) && rentDueDay >= 1 && rentDueDay <= 28 ? rentDueDay : 1
  const period = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  return new Date(Date.UTC(period.getUTCFullYear(), period.getUTCMonth(), safeDueDay, 23, 59, 59, 999))
}

export function rentalInvoiceReference(tenancyReference: string, period: string): string {
  return `INV-${tenancyReference.replace(/[^A-Z0-9]/gi, '').slice(-12)}-${period.replace('-', '')}`
}

export async function generateAndMarkRentalBilling(now = new Date(), databaseClient = database): Promise<{ generated: number; overdue: number }> {
  if (!databaseClient) return { generated: 0, overdue: 0 }
  const period = rentalBillingPeriod(now)

  const overdue = await databaseClient.update(marketplaceRentalInvoices)
    .set({ status: 'overdue', updatedAt: now })
    .where(and(inArray(marketplaceRentalInvoices.status, ['pending', 'partially_paid']), lte(marketplaceRentalInvoices.dueAt, now)))
    .returning({ id: marketplaceRentalInvoices.id })

  const tenancies = await databaseClient.select({
    tenancyId: marketplaceRentalTenancies.id,
    tenancyReference: marketplaceRentalTenancies.tenancyReference,
    assignmentId: marketplaceRentalAssignments.id,
    sellerAccountId: marketplaceRentalTenancies.sellerAccountId,
    unitId: marketplaceRentalTenancies.unitId,
    monthlyRentKes: marketplaceRentalTenancies.monthlyRentKes,
    status: marketplaceRentalTenancies.status,
    billingStartAt: marketplaceRentalAssignments.billingStartAt,
    rentDueDay: marketplaceRentalAssignments.rentDueDay,
  }).from(marketplaceRentalTenancies)
    .innerJoin(marketplaceRentalAssignments, eq(marketplaceRentalAssignments.id, marketplaceRentalTenancies.assignmentId))
    .where(inArray(marketplaceRentalTenancies.status, ['active', 'expiring']))

  let generated = 0
  for (const tenancy of tenancies) {
    const billingStart = tenancy.billingStartAt
    const firstBillingPeriod = rentalBillingPeriod(billingStart)
    if (period < firstBillingPeriod) continue

    await databaseClient.transaction(async (transaction) => {
      const [existing] = await transaction.select({ id: marketplaceRentalInvoices.id })
        .from(marketplaceRentalInvoices)
        .where(and(eq(marketplaceRentalInvoices.tenancyId, tenancy.tenancyId), eq(marketplaceRentalInvoices.billingPeriod, period)))
        .limit(1)
      if (existing) return

      const amountKes = Number(tenancy.monthlyRentKes)
      const [invoice] = await transaction.insert(marketplaceRentalInvoices).values({
        invoiceReference: rentalInvoiceReference(tenancy.tenancyReference, period),
        tenancyId: tenancy.tenancyId,
        unitId: tenancy.unitId,
        sellerAccountId: tenancy.sellerAccountId,
        billingPeriod: period,
        dueAt: rentalInvoiceDueAt(billingStart, tenancy.rentDueDay, now),
        amountKes,
        paidKes: 0,
        balanceKes: amountKes,
        status: 'pending',
      }).returning({ id: marketplaceRentalInvoices.id })
      if (!invoice) return

      generated += 1
      await transaction.insert(marketplaceRentalNotifications).values({
        recipientRole: 'rental_seller',
        recipientAccountId: tenancy.sellerAccountId,
        type: 'rental_invoice_created',
        title: 'Monthly rental invoice',
        body: `${period} rent invoice for KSh ${amountKes.toLocaleString('en-KE')} is due ${rentalInvoiceDueAt(billingStart, tenancy.rentDueDay, now).toISOString().slice(0, 10)}.`,
      })

      const [seller] = await transaction.select({ email: marketplaceSellerAccounts.email }).from(marketplaceSellerAccounts).where(eq(marketplaceSellerAccounts.id, tenancy.sellerAccountId)).limit(1)
      if (seller) {
        await enqueueMarketplaceEmail(transaction, {
          eventKey: `rental-invoice:${invoice.id}:created`,
          to: seller.email,
          kind: 'rental_invoice_created',
          data: { name: seller.email, reference: rentalInvoiceReference(tenancy.tenancyReference, period), period, amountKes },
        })
      }
    })
  }

  return { generated, overdue: overdue.length }
}

export function startMarketplaceRentalBillingWorker(): () => void {
  if (!database) {
    setWorkerEnabled('marketplace_rental_billing', false)
    return () => undefined
  }
  return startScheduledWorker('marketplace_rental_billing', { intervalMs: 60 * 60_000, maximumBackoffMs: 6 * 60 * 60_000 }, async () => {
    const result = await generateAndMarkRentalBilling()
    return result.generated + result.overdue
  })
}
