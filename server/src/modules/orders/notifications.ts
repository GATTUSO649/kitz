import { desc, eq } from 'drizzle-orm'
import { db } from '../../config/database.js'
import { env } from '../../config/env.js'
import { renderOrderEmail, sendTransactionalEmail, type OrderEmailDetails, type OrderEmailKind } from '../../config/email.js'
import { logger } from '../../config/logger.js'
import { orderItems, orders, payments, users } from '../../database/schema.js'

function parseAddressSnapshot(value: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(value)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

function snapshotText(snapshot: Record<string, unknown>, key: string) {
  const value = snapshot[key]
  return typeof value === 'string' ? value.trim() : ''
}

async function loadOrderEmailDetails(orderId: number) {
  if (!db) return null
  const [order] = await db.select({
    id: orders.id,
    userId: orders.userId,
    orderNumber: orders.orderNumber,
    status: orders.status,
    paymentMethod: orders.paymentMethod,
    subtotal: orders.subtotal,
    deliveryFee: orders.deliveryFee,
    discount: orders.discount,
    total: orders.total,
    deliveryAddressSnapshot: orders.deliveryAddressSnapshot,
    accountEmail: users.email,
  }).from(orders).leftJoin(users, eq(orders.userId, users.id)).where(eq(orders.id, orderId)).limit(1)
  if (!order) return null

  const [items, paymentRows] = await Promise.all([
    db.select({ name: orderItems.productNameSnapshot, size: orderItems.sizeSnapshot, quantity: orderItems.quantity, unitPrice: orderItems.unitPrice })
      .from(orderItems).where(eq(orderItems.orderId, order.id)),
    db.select({ status: payments.status, providerReceipt: payments.providerReceipt, payerPhone: payments.payerPhone })
      .from(payments).where(eq(payments.orderId, order.id)).orderBy(desc(payments.createdAt)).limit(1),
  ])
  const snapshot = parseAddressSnapshot(order.deliveryAddressSnapshot)
  const payment = paymentRows[0]
  const deliveryAddress = ['address', 'estate', 'town', 'county', 'landmark']
    .map((key) => snapshotText(snapshot, key)).filter(Boolean).join(', ')
  const details: OrderEmailDetails = {
    orderNumber: order.orderNumber,
    customerName: snapshotText(snapshot, 'recipientName') || 'Customer',
    customerEmail: snapshotText(snapshot, 'email') || order.accountEmail || '',
    customerPhone: snapshotText(snapshot, 'phone') || payment?.payerPhone || '',
    deliveryAddress: deliveryAddress || 'Address provided at checkout',
    deliveryZone: snapshotText(snapshot, 'deliveryZone') || 'Pinned delivery location',
    status: order.status,
    paymentMethod: order.paymentMethod === 'mpesa' ? 'M-Pesa' : 'Pay on delivery',
    paymentStatus: payment?.status ?? 'not started',
    paymentReceipt: payment?.providerReceipt ?? '',
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    discount: order.discount,
    total: order.total,
    items: items.map((item) => ({ name: item.name, size: item.size, quantity: item.quantity, unitPrice: item.unitPrice })),
  }
  return { details, userId: order.userId }
}

async function dispatchOrderEmail(orderId: number, kind: OrderEmailKind) {
  try {
    const loaded = await loadOrderEmailDetails(orderId)
    if (!loaded) return
    if (kind === 'admin_order_placed' && loaded.details.paymentMethod === 'M-Pesa' && loaded.details.paymentStatus !== 'succeeded') return
    if (kind === 'order_update' && !['succeeded', 'paid', 'processing', 'pending'].includes(loaded.details.paymentStatus)) return
    const message = renderOrderEmail(kind, loaded.details)
    const deliveries = []
    if (kind === 'admin_order_placed') {
      if (env.ADMIN_NOTIFICATION_EMAIL) deliveries.push(sendTransactionalEmail({
        to: env.ADMIN_NOTIFICATION_EMAIL,
        ...message,
        notificationType: 'admin_order_placed',
        orderId,
      }))
    } else if (loaded.details.customerEmail) {
      deliveries.push(sendTransactionalEmail({
        to: loaded.details.customerEmail,
        ...message,
        notificationType: kind,
        userId: loaded.userId ?? undefined,
        orderId,
      }))
    }
    await Promise.all(deliveries)
  } catch (error) {
    logger.warn({ orderId, kind, errorName: error instanceof Error ? error.name : 'UnknownError' }, 'Order notification could not be dispatched')
  }
}

export function notifyOrderPlaced(orderId: number) {
  return dispatchOrderEmail(orderId, 'admin_order_placed')
}

export function notifyOrderPaid(orderId: number) {
  return dispatchOrderEmail(orderId, 'order_paid')
}

export function notifyOrderStatusChanged(orderId: number) {
  return dispatchOrderEmail(orderId, 'order_update')
}