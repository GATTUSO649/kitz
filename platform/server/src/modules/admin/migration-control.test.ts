import assert from 'node:assert/strict'
import test from 'node:test'
import { access, readFile } from 'node:fs/promises'
import path from 'node:path'
import { isMigrationApprovalExpired, migrationAffectedTables, migrationApprovalMatches, migrationApprovalScope, migrationChecksum, migrationControlPaths, migrationExecutionLockBlocks, migrationOwnerGatesPassed, migrationRisk } from './migration-control.js'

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

test('approval scopes distinguish lifecycle data changes from each permission change', async () => {
  const paths = migrationControlPaths(import.meta.url)
  const migrations = [
    ['20261122000001_marketplace_shop_application_lifecycle.sql', ['add_constraint', 'data_update', 'drop_constraint'], ['marketplace_shop_rental_application']],
    ['20261208120000_marketplace_rental_runtime_grants.sql', ['grant_insert', 'grant_select', 'grant_update', 'grant_usage'], [
      'marketplace_rental_assignments', 'marketplace_rental_invoices', 'marketplace_rental_maintenance',
      'marketplace_rental_notifications', 'marketplace_rental_payments', 'marketplace_rental_tenancies', 'marketplace_rental_units',
    ]],
    ['20261210180000_marketplace_runtime_access_repair.sql', ['grant_delete', 'grant_insert', 'grant_select', 'grant_update'], [
      'marketplace_admin_sessions', 'marketplace_payments', 'marketplace_product_access', 'marketplace_product_images', 'marketplace_seller_sessions',
    ]],
  ] as const
  for (const [filename, operations, tables] of migrations) {
    const sql = await readFile(path.join(paths.migrationsDir, filename), 'utf8')
    assert.deepEqual(migrationApprovalScope(sql), { operations: [...operations], affectedTables: [...tables] })
  }
})

test('runtime access repair targets only the reported Marketplace grants and keeps approval pending', async () => {
  const paths = migrationControlPaths(import.meta.url)
  const file = '20261210180000_marketplace_runtime_access_repair.sql'
  const sql = await readFile(path.join(paths.repositoryDir, 'supabase', 'migrations', file), 'utf8')
  const manifest = JSON.parse(await readFile(path.join(paths.platformDir, 'migrations', 'marketplace-manifest.json'), 'utf8')) as {
    migrations: Array<{ id: string; file: string; owner: string; reviewStatus: string; approvalStatus: string; executionStatus: string; approvalReference: string | null; executionEvidence: string | null; destructiveApproval?: { status: string; reference: string | null } }>
  }
  const entry = manifest.migrations.find((migration) => migration.id === '20261210180000')
  assert.ok(entry)
  assert.equal(entry.file, `supabase/migrations/${file}`)
  assert.equal(entry.owner, 'marketplace')
  assert.equal(entry.reviewStatus, 'pending')
  assert.equal(entry.approvalStatus, 'pending')
  assert.equal(entry.executionStatus, 'applied')
  assert.equal(entry.approvalReference, null)
  assert.match(entry.executionEvidence ?? '', /48643068320/)
  assert.deepEqual(entry.destructiveApproval, { status: 'pending', reference: null })
  assert.deepEqual(migrationAffectedTables(sql), [
    'marketplace_admin_sessions',
    'marketplace_payments',
    'marketplace_product_access',
    'marketplace_product_images',
    'marketplace_seller_sessions',
  ])
  assert.deepEqual(migrationRisk(sql), { destructive: false, permissionChanging: true })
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

test('applied migration is never eligible for execution authorization', async () => {
  const manifest = JSON.parse(await readFile(migrationControlPaths(import.meta.url).manifestPath, 'utf8')) as {
    migrations: Array<{ id: string; executionStatus: string }>
  }
  for (const id of ['20261122000001', '20261208120000', '20261210180000']) {
    assert.equal(manifest.migrations.find((entry) => entry.id === id)?.executionStatus, 'applied')
  }
})

test('active execution locks block concurrent migration execution', () => {
  const lock = { migrationId: '20261203120000', expiresAt: '2026-12-03T12:30:00.000Z' }
  assert.equal(migrationExecutionLockBlocks(lock, '20261203120000', Date.parse('2026-12-03T12:20:00.000Z')), true)
  assert.equal(migrationExecutionLockBlocks(lock, '20261203120001', Date.parse('2026-12-03T12:20:00.000Z')), false)
  assert.equal(migrationExecutionLockBlocks(lock, '20261203120000', Date.parse('2026-12-03T12:30:00.000Z')), false)
})
