import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createNoOpExecutionReport, resolveZeroPendingExecution } from './apply-approved-marketplace-migrations.mjs'

test('zero-pending Marketplace execution returns a no-op report without migration IDs', () => {
  const report = createNoOpExecutionReport({
    projectRef: 'owner-confirmed-project',
    databaseName: 'postgres',
    host: 'db.example.supabase.co',
    schema: 'marketplace',
    role: 'markethub_migrator',
    schemaOwnerRole: 'markethub_schema_owner',
    preflightCheckedAt: '2026-12-11T00:00:00.000Z',
    completedAt: '2026-12-11T00:01:00.000Z',
  })

  assert.equal(report.status, 'passed')
  assert.equal(report.stage, 'no-op')
  assert.deepEqual(report.migrationIds, [])
  assert.equal(report.noMigrationsPending, true)
  assert.equal(report.supabaseMigrationLedgerUpdated, false)
})

test('zero-pending guard rejects pending migrations and ledger drift', () => {
  assert.equal(resolveZeroPendingExecution({
    preflightRemoteIds: ['20261108000000', '20261121000001'],
    liveRemoteIds: ['20261108000000', '20261121000001'],
  }), true)

  assert.throws(() => resolveZeroPendingExecution({
    preflightRemoteIds: ['20261108000000'],
    liveRemoteIds: ['20261108000000'],
    approvedPendingIds: ['20261122000001'],
  }), /cannot enter no-op mode with approved pending migrations/)

  assert.throws(() => resolveZeroPendingExecution({
    preflightRemoteIds: ['20261108000000'],
    liveRemoteIds: ['20261108000000', '20261122000001'],
  }), /ledger differs from the protected preflight ledger/)
})