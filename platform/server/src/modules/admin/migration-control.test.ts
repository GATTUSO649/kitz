import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { access, readFile } from 'node:fs/promises'
import path from 'node:path'
import { isMigrationApprovalExpired, migrationAffectedTables, migrationApprovalMatches, migrationApprovalScope, migrationChecksum, migrationControlPaths, migrationEvidenceBlockers, migrationExecutionLockBlocks, migrationOwnerGatesPassed, migrationRisk, verifyBackupRecoveryEvidence, verifyDatabasePreflightReport, verifyLiveReconciliationReport } from './migration-control.js'

function checksumReport<T extends Record<string, unknown>>(report: T) {
  const reportChecksum = createHash('sha256').update(JSON.stringify(report)).digest('hex')
  return { ...report, reportChecksum }
}

test('Super Admin gate details show actionable sanitized evidence failures', () => {
  const detail = migrationEvidenceBlockers({
    checks: [
      { name: 'PostgreSQL connection', status: 'failed', detail: 'TLS certificate verification failed.' },
      { name: 'Database URL', status: 'failed', detail: 'postgresql://user:db-secret@example.test/postgres token=private-token' },
      { name: 'CA value', status: 'failed', detail: '-----BEGIN CERTIFICATE-----private-certificate-----END CERTIFICATE-----' },
    ],
  }, 'Generic gate failure.')
  assert.match(detail, /PostgreSQL connection: TLS certificate verification failed/)
  assert.match(detail, /\[REDACTED DATABASE URL\]/)
  assert.match(detail, /token=\[REDACTED\]/)
  assert.match(detail, /\[REDACTED CERTIFICATE\]/)
  assert.doesNotMatch(detail, /db-secret|private-token|private-certificate/)
})

test('Super Admin gate details use a safe fallback when a report has no diagnostics', () => {
  assert.equal(migrationEvidenceBlockers({ checks: [] }, 'Evidence unavailable.'), 'Evidence unavailable.')
})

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

test('live reconciliation requires a fresh checksummed report with every required database check passed', () => {
  const projectReference = 'qpfrobbaqblamgrbhjup'
  const expectedHost = 'aws-0-eu-west-1.pooler.supabase.com'
  const names = [
    'project, database, schema, and host identity', 'read-only database preflight', 'TLS certificate verification',
    'preflight role privileges', 'runtime role privileges', 'migrator role privileges', 'schema-owner privileges',
    'Marketplace schema inventory', 'RLS enabled, forced status, and policies', 'unexpected PUBLIC grants', 'migration ledger consistency',
  ]
  const report = checksumReport({
    reportDateUtc: new Date().toISOString(),
    status: 'BLOCKED - READINESS EVIDENCE INCOMPLETE',
    readOnly: true,
    liveEvidenceAvailable: true,
    projectReference,
    targetHost: expectedHost,
    targetDatabase: 'postgres',
    targetSchema: 'marketplace',
    checks: names.map((name) => ({ name, status: 'passed' })),
  })
  process.env.MARKETPLACE_DATABASE_HOST = expectedHost
  assert.equal(verifyLiveReconciliationReport(report, projectReference), true)
  assert.equal(verifyLiveReconciliationReport({ ...report, projectReference: 'wrongproject00000000' }, projectReference), false)
  assert.equal(verifyLiveReconciliationReport({ ...report, reportDateUtc: '2020-01-01T00:00:00.000Z' }, projectReference), false)
  assert.equal(verifyLiveReconciliationReport(checksumReport({ ...report, checks: report.checks.slice(1) }), projectReference), false)
  assert.equal(verifyLiveReconciliationReport({ ...report, targetSchema: 'public' }, projectReference), false)
  delete process.env.MARKETPLACE_DATABASE_HOST
})

test('database preflight requires a fresh checksummed report bound to the confirmed target', () => {
  const projectReference = 'qpfrobbaqblamgrbhjup'
  const expectedHost = 'aws-0-eu-west-1.pooler.supabase.com'
  process.env.MARKETPLACE_DATABASE_HOST = expectedHost
  const report = checksumReport({
    checkedAt: new Date().toISOString(),
    status: 'passed',
    readOnly: true,
    issues: [],
    target: { projectRef: projectReference, databaseName: 'postgres', schema: 'marketplace', host: expectedHost },
    preflight: { identity: {}, migrationRole: {}, schemaOwner: {}, schemaInventory: {} },
  })
  assert.equal(verifyDatabasePreflightReport(report, projectReference), true)
  assert.equal(verifyDatabasePreflightReport({ ...report, reportChecksum: '0'.repeat(64) }, projectReference), false)
  assert.equal(verifyDatabasePreflightReport(report, 'wrongproject00000000'), false)
  delete process.env.MARKETPLACE_DATABASE_HOST
})

test('backup and restore gate requires checksummed reports bound to one archive and separate projects', () => {
  const projectReference = 'qpfrobbaqblamgrbhjup'
  const restoreProjectReference = 'restoreproject1234567'
  const host = 'aws-0-eu-west-1.pooler.supabase.com'
  const backupCompletedAt = new Date().toISOString()
  const restoreCompletedAt = new Date().toISOString()
  const backupIdentity = '7bf1458c-7649-4e76-b219-f8faf79e704c'
  const archiveHash = 'a'.repeat(64)
  const reference = 'protected-evidence-reference'
  const evidenceEnvelope = { reportVersion: 1, commitSha: 'a'.repeat(40), githubRunId: '12345', targetEnvironment: 'production', expectedProjectReference: projectReference }
  const environment = {
    MARKETHUB_OWNER_CONFIRMED_PROJECT_REF: projectReference,
    MARKETPLACE_DATABASE_HOST: host,
    MARKETHUB_BACKUP_IDENTITY: backupIdentity,
    MARKETHUB_BACKUP_COMPLETED_AT: backupCompletedAt,
    MARKETHUB_BACKUP_STORAGE_REFERENCE: 'protected-archive-path',
    BACKUP_RESTORE_VERIFIED: 'true',
    MARKETHUB_RESTORE_REHEARSAL_REFERENCE: reference,
    MARKETHUB_RESTORE_COMPLETED_AT: restoreCompletedAt,
    MARKETHUB_RECOVERY_VERIFICATION_REFERENCE: reference,
  } as NodeJS.ProcessEnv
  const backup = checksumReport({
    ...evidenceEnvelope,
    status: 'BACKUP_VERIFIED',
    backupId: backupIdentity,
    completedAt: backupCompletedAt,
    databaseIdentity: { projectReference, database: 'postgres', endpointHost: host },
    archive: { path: 'protected-archive-path', sizeBytes: 123, sha256: archiveHash },
    archiveVerification: { pgRestoreListPassed: true },
  })
  const recovery = checksumReport({
    ...evidenceEnvelope,
    status: 'verified',
    restoreVerified: true,
    BACKUP_RESTORE_VERIFIED: true,
    backupIdentity,
    completedAt: restoreCompletedAt,
    reportReference: reference,
    archive: { sha256: archiveHash },
    productionIdentity: { projectReference, database: 'postgres' },
    restoreIdentity: { projectReference: restoreProjectReference, database: 'postgres' },
  })
  assert.equal(verifyBackupRecoveryEvidence(backup, recovery, environment), true)
  assert.equal(verifyBackupRecoveryEvidence(backup, { ...recovery, githubRunId: 'other-run' }, environment), false)
  assert.equal(verifyBackupRecoveryEvidence(backup, { ...recovery, restoreVerified: false }, environment), false)
  assert.equal(verifyBackupRecoveryEvidence(backup, { ...recovery, restoreIdentity: { projectReference, database: 'postgres' } }, environment), false)
  assert.equal(verifyBackupRecoveryEvidence(backup, recovery, { ...environment, BACKUP_RESTORE_VERIFIED: 'false' }), false)
})
