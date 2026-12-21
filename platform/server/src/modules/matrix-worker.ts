import { and, eq, lt, lte, or } from 'drizzle-orm'
import { database } from '../database/connection.js'
import { matrixAccessActivations, matrixPlatformBusinesses, matrixPlatformHotspotPackages, matrixPlatformHotspotSessions, matrixPlatformNotifications, matrixPlatformPayments, matrixPlatformRouters, matrixPlatformSubscriptions, matrixPlatformVouchers, matrixRouterCommands } from '../database/schema.js'
import { startScheduledWorker } from '../workers/scheduler.js'

export async function runMatrixWorkerJobs(): Promise<number> {
  if (!database) throw new Error('MATRIX database unavailable')
  const now = new Date()
  let processed = 0

  const expiredSessions = await database.update(matrixPlatformHotspotSessions)
    .set({ status: 'expired', endedAt: now })
    .where(and(eq(matrixPlatformHotspotSessions.status, 'active'), lte(matrixPlatformHotspotSessions.expiresAt, now)))
    .returning({ id: matrixPlatformHotspotSessions.id })
  processed += expiredSessions.length

  const expiredActivations = await database.update(matrixAccessActivations)
    .set({ status: 'expired', updatedAt: now })
    .where(and(eq(matrixAccessActivations.status, 'active'), lte(matrixAccessActivations.expiresAt, now)))
    .returning({ id: matrixAccessActivations.id, businessId: matrixAccessActivations.businessId, routerId: matrixAccessActivations.routerId, username: matrixAccessActivations.username })
  processed += expiredActivations.length

  if (expiredActivations.length) {
    await database.insert(matrixRouterCommands).values(expiredActivations.map((activation) => ({
      businessId: activation.businessId,
      routerId: activation.routerId,
      commandType: 'hotspot.revoke.user',
      payload: { activationId: activation.id, username: activation.username, reason: 'subscription_expired' },
      status: 'queued',
      expiresAt: new Date(now.getTime() + 10 * 60_000),
    })))
  }

  const expiredVouchers = await database.update(matrixPlatformVouchers)
    .set({ status: 'expired', updatedAt: now })
    .where(and(or(eq(matrixPlatformVouchers.status, 'unused'), eq(matrixPlatformVouchers.status, 'active')), lt(matrixPlatformVouchers.expiresAt, now)))
    .returning({ id: matrixPlatformVouchers.id })
  processed += expiredVouchers.length

  const expiredSubscriptions = await database.update(matrixPlatformSubscriptions)
    .set({ status: 'expired', updatedAt: now })
    .where(and(or(eq(matrixPlatformSubscriptions.status, 'active'), eq(matrixPlatformSubscriptions.status, 'grace')), lt(matrixPlatformSubscriptions.expiresAt, now)))
    .returning({ id: matrixPlatformSubscriptions.id })
  processed += expiredSubscriptions.length

  const staleRouters = await database.update(matrixPlatformRouters)
    .set({ status: 'offline', lastError: 'No recent connector heartbeat', updatedAt: now })
    .where(and(eq(matrixPlatformRouters.status, 'online'), lt(matrixPlatformRouters.lastSeenAt, new Date(now.getTime() - 5 * 60_000))))
    .returning({ id: matrixPlatformRouters.id, businessId: matrixPlatformRouters.businessId })
  processed += staleRouters.length

  if (staleRouters.length) {
    await database.insert(matrixPlatformNotifications).values(staleRouters.map((router) => ({
      businessId: router.businessId,
      recipientAccountId: null,
      type: 'router_offline',
      title: 'Router offline',
      body: 'A registered router has not reported a heartbeat within five minutes.',
    })))
  }

  const stalePayments = await database.update(matrixPlatformPayments)
    .set({ status: 'failed', callbackPayload: { reason: 'Pending payment reconciliation timeout' }, updatedAt: now })
    .where(and(eq(matrixPlatformPayments.status, 'pending'), lt(matrixPlatformPayments.createdAt, new Date(now.getTime() - 10 * 60_000))))
    .returning({ id: matrixPlatformPayments.id })
  processed += stalePayments.length

  return processed
}

export function startMatrixWorker() {
  return startScheduledWorker('matrix_platform', { intervalMs: 60_000, maximumBackoffMs: 300_000 }, runMatrixWorkerJobs)
}
