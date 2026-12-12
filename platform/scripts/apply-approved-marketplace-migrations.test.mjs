import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { createNoOpExecutionReport, resolveZeroPendingExecution, validatePreflightReport } from './apply-approved-marketplace-migrations.mjs'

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

test('migration executor requires checksummed, fresh, target-bound read-only preflight', () => {
  const expected = {
    projectReference: 'qpfrobbaqblamgrbhjup',
    databaseName: 'postgres',
    host: 'aws-0-eu-west-1.pooler.supabase.com',
  }
  const report = {
    checkedAt: new Date().toISOString(),
    status: 'passed',
    readOnly: true,
    issues: [],
    target: { projectRef: expected.projectReference, databaseName: expected.databaseName, host: expected.host, schema: 'marketplace' },
  }
  report.reportChecksum = createHash('sha256').update(JSON.stringify(report)).digest('hex')
  assert.equal(validatePreflightReport(report, expected), true)
  assert.equal(validatePreflightReport({ ...report, status: 'warning' }, expected), false)
  assert.equal(validatePreflightReport({ ...report, target: { ...report.target, projectRef: 'wrongproject00000000' } }, expected), false)
  assert.equal(validatePreflightReport({ ...report, checkedAt: '2020-01-01T00:00:00.000Z' }, expected), false)
})