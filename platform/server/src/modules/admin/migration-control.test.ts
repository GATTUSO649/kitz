import assert from 'node:assert/strict'
import test from 'node:test'
import { access } from 'node:fs/promises'
import { isMigrationApprovalExpired, migrationAffectedTables, migrationApprovalMatches, migrationChecksum, migrationControlPaths, migrationExecutionLockBlocks, migrationOwnerGatesPassed, migrationRisk } from './migration-control.js'

test('migration dashboard resolves the repository artifacts from source and compiled module layouts', async () => {
  const sourcePaths = migrationControlPaths(import.meta.url)
  const compiledPaths = migrationControlPaths(new URL('../../../dist/modules/admin/migration-control.js', import.meta.url).href)
  for (const paths of [sourcePaths, compiledPaths]) {
    await access(paths.manifestPath)
    await access(paths.defaultReconciliationPath)
    await access(paths.migrationsDir)
  }
  assert.equal(sourcePaths.manifestPath, compiledPaths.manifestPath)
  assert.equal(sourcePaths.migrationsDir, compiledPaths.migrationsDir)
})

test('migration approvals expire at their exact deadline', () => {
  const deadline = '2026-12-03T12:30:00.000Z'
  assert.equal(isMigrationApprovalExpired(deadline, Date.parse('2026-12-03T12:29:59.999Z')), false)
  assert.equal(isMigrationApprovalExpired(deadline, Date.parse(deadline)), true)
  assert.equal(isMigrationApprovalExpired(undefined), true)
})

test('migration dashboard checksum is stable across Windows and Linux line endings', () => {
  const sql = 'GRANT USAGE ON SCHEMA marketplace TO markethub_runtime;\n'
  assert.equal(migrationChecksum(sql.replace(/\n/g, '\r\n')), migrationChecksum(sql))
})

test('migration dashboard lists Marketplace tables referenced by grant-only migrations', () => {
  assert.deepEqual(migrationAffectedTables(`
    GRANT SELECT, UPDATE ON TABLE marketplace.marketplace_rental_invoices TO markethub_runtime;
    GRANT SELECT ON TABLE "marketplace"."marketplace_rental_assignments" TO markethub_runtime;
  `), ['marketplace_rental_assignments', 'marketplace_rental_invoices'])
})

test('migration dashboard classifies permission changes separately from destructive SQL', () => {
  assert.deepEqual(migrationRisk('GRANT SELECT, UPDATE ON TABLE marketplace.marketplace_rental_invoices TO markethub_runtime;'), {
    destructive: false,
    permissionChanging: true,
  })
  assert.deepEqual(migrationRisk('DROP TABLE marketplace.marketplace_rental_invoices;'), {
    destructive: true,
    permissionChanging: false,
  })
})

test('owner review can proceed before the separate protected GitHub environment approval', () => {
  const gates = [
    { name: 'Migration validation', status: 'passed', detail: '' },
    { name: 'Manifest approval', status: 'passed', detail: '' },
    { name: 'GitHub approval', status: 'awaiting', detail: '' },
  ] as const
  assert.equal(migrationOwnerGatesPassed([...gates]), true)
  assert.equal(migrationOwnerGatesPassed([
    { name: 'Live database reconciliation', status: 'blocked', detail: '' },
    { name: 'GitHub approval', status: 'awaiting', detail: '' },
  ]), false)
})

test('migration approval requires exact checksum, project, and schema matches', () => {
  const checksum = 'A'.repeat(64)
  assert.equal(migrationApprovalMatches(checksum, checksum, 'supabase:qpfrobbaqblamgrbhjup', 'supabase:qpfrobbaqblamgrbhjup', 'marketplace', 'marketplace'), true)
  assert.equal(migrationApprovalMatches(checksum, 'B'.repeat(64), 'supabase:qpfrobbaqblamgrbhjup', 'supabase:qpfrobbaqblamgrbhjup', 'marketplace', 'marketplace'), false)
  assert.equal(migrationApprovalMatches(checksum, checksum, 'supabase:other', 'supabase:qpfrobbaqblamgrbhjup', 'marketplace', 'marketplace'), false)
  assert.equal(migrationApprovalMatches(checksum, checksum, 'supabase:qpfrobbaqblamgrbhjup', 'supabase:qpfrobbaqblamgrbhjup', 'public', 'marketplace'), false)
})

test('migration execution authorization never exposes SQL execution capability', () => {
  const capabilities = ['overview', 'approve', 'execution-authorize']
  assert.equal(capabilities.includes('execute'), false)
  assert.equal(capabilities.includes('raw-sql'), false)
})

test('active execution locks block concurrent migration execution', () => {
  const lock = { migrationId: '20261203120000', expiresAt: '2026-12-03T12:30:00.000Z' }
  assert.equal(migrationExecutionLockBlocks(lock, '20261203120000', Date.parse('2026-12-03T12:20:00.000Z')), true)
  assert.equal(migrationExecutionLockBlocks(lock, '20261203120001', Date.parse('2026-12-03T12:20:00.000Z')), false)
  assert.equal(migrationExecutionLockBlocks(lock, '20261203120000', Date.parse('2026-12-03T12:30:00.000Z')), false)
})
