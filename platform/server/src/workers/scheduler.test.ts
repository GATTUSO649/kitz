import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startScheduledWorker, workerRetryDelay } from './scheduler.js'
import { setWorkerEnabled, workerHealthSnapshot } from './health.js'

test('PostgreSQL authentication failures disable workers without scheduling retries', async () => {
  setWorkerEnabled('marketplace_listing_expiry', true)
  const stop = startScheduledWorker(
    'marketplace_listing_expiry',
    { intervalMs: 60_000, maximumBackoffMs: 15 * 60_000 },
    async () => { throw Object.assign(new Error('password authentication failed for user "markethub_runtime"'), { code: '28P01' }) },
  )
  await new Promise((resolve) => setTimeout(resolve, 25))
  const state = workerHealthSnapshot().marketplace_listing_expiry
  assert.equal(state.enabled, false)
  assert.equal(state.nextRunAt, null)
  assert.equal(state.consecutiveFailures, 1)
  stop()
})

test('worker database retry delay grows exponentially and is bounded', () => {
  assert.equal(workerRetryDelay(5_000, 1, 300_000), 5_000)
  assert.equal(workerRetryDelay(5_000, 2, 300_000), 10_000)
  assert.equal(workerRetryDelay(5_000, 3, 300_000), 20_000)
  assert.equal(workerRetryDelay(5_000, 20, 300_000), 300_000)
})