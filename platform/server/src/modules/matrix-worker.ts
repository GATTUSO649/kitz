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
    .where(and(or(eq(matrixAccessActivations.status, 'active'), eq(matrixAccessActivations.status, 'provisioning')), lte(matrixAccessActivations.expiresAt, now)))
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

  const failedProvisioning = await database.select({ id: matrixRouterCommands.id, payload: matrixRouterCommands.payload, updatedAt: matrixRouterCommands.updatedAt }).from(matrixRouterCommands)
    .where(and(eq(matrixRouterCommands.commandType, 'hotspot.provision.user'), eq(matrixRouterCommands.status, 'failed'), lt(matrixRouterCommands.updatedAt, new Date(now.getTime() - 60_000))))
    .limit(50)
  for (const command of failedProvisioning) {
    const activationId = command.payload && typeof command.payload === 'object' && typeof command.payload.activationId === 'string' ? command.payload.activationId : null
    if (!activationId) continue
    const [activation] = await database.select({ id: matrixAccessActivations.id, businessId: matrixAccessActivations.businessId, routerId: matrixAccessActivations.routerId, paymentId: matrixAccessActivations.paymentId, provisionAttempts: matrixAccessActivations.provisionAttempts }).from(matrixAccessActivations).where(eq(matrixAccessActivations.id, activationId)).limit(1)
    if (!activation || activation.provisionAttempts >= 3) {
      if (activation) {
        await database.update(matrixAccessActivations).set({ status: 'failed', lastError: 'Automatic provisioning retry limit reached.', updatedAt: now }).where(eq(matrixAccessActivations.id, activation.id))
        if (activation.paymentId) await database.update(matrixPlatformPayments).set({ provisioningStatus: 'failed', provisioningError: 'Automatic provisioning retry limit reached.', updatedAt: now }).where(eq(matrixPlatformPayments.id, activation.paymentId))
        await database.insert(matrixPlatformNotifications).values({ businessId: activation.businessId, recipientAccountId: null, type: 'provisioning.failed', title: 'Internet activation requires attention', body: 'M-PESA payment was successful, but the router could not create the HotSpot user after automatic retries.', readAt: null })
      }
      continue
    }
    await database.update(matrixRouterCommands).set({ status: 'queued', error: null, result: null, startedAt: null, completedAt: null, expiresAt: new Date(now.getTime() + 10 * 60_000), updatedAt: now }).where(eq(matrixRouterCommands.id, command.id))
    await database.update(matrixAccessActivations).set({ status: 'queued', provisionAttempts: activation.provisionAttempts + 1, lastError: null, updatedAt: now }).where(eq(matrixAccessActivations.id, activation.id))
    if (activation.paymentId) await database.update(matrixPlatformPayments).set({ provisioningStatus: 'queued', provisioningError: null, updatedAt: now }).where(eq(matrixPlatformPayments.id, activation.paymentId))
    processed += 1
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

  const timedOutCommands = await database.update(matrixRouterCommands)
    .set({ status: 'failed', error: 'Connector stopped before the command acknowledgment was received.', completedAt: now, updatedAt: now })
    .where(and(eq(matrixRouterCommands.status, 'running'), lt(matrixRouterCommands.startedAt, new Date(now.getTime() - 10 * 60_000))))
    .returning({ id: matrixRouterCommands.id })
  processed += timedOutCommands.length

  const stalePayments = await database.update(matrixPlatformPayments)
    .set({ status: 'ambiguous', provisioningError: 'No provider result was received before the reconciliation timeout.', updatedAt: now })
    .where(and(eq(matrixPlatformPayments.status, 'pending'), lt(matrixPlatformPayments.createdAt, new Date(now.getTime() - 10 * 60_000))))
    .returning({ id: matrixPlatformPayments.id })
  processed += stalePayments.length

  return processed
}

export function startMatrixWorker() {
  return startScheduledWorker('matrix_platform', { intervalMs: 60_000, maximumBackoffMs: 300_000 }, runMatrixWorkerJobs)
}
