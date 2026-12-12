import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign as signApproval } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { sha256, validateExecutionGate, validateManifest } from './marketplace-migration-manifest.mjs'

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
  return JSON.stringify(value)
}

const migrationId = '20261109000000'
const migrationFile = `supabase/migrations/${migrationId}_marketplace_test.sql`
const safeSql = 'ALTER TABLE "marketplace"."marketplace_example" ADD COLUMN "verified_at" timestamptz;\n'

async function createFixture(t, sql = safeSql) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'markethub-manifest-'))
  const absoluteMigrationPath = path.join(root, migrationFile)
  await mkdir(path.dirname(absoluteMigrationPath), { recursive: true })
  await writeFile(absoluteMigrationPath, sql)
  t.after(() => rm(root, { recursive: true, force: true }))
  const entry = {
    id: migrationId,
    owner: 'marketplace',
    file: migrationFile,
    sha256: sha256(sql),
    targetSchema: 'marketplace',
    reviewStatus: 'reviewed',
    approvalStatus: 'approved',
    approvalReference: 'CHANGE-APPROVAL-TEST',
    executionStatus: 'pending',
    dependencies: [],
  }
  return { root, entry }
}

test('accepts a reviewed and approved Marketplace-only pending migration with matching checksum', async (t) => {
  const { root, entry } = await createFixture(t)
  const approvalRecordId = '550e8400-e29b-41d4-a716-446655440000'
  const approvalKeys = generateKeyPairSync('ed25519')
  const approvalPublicKey = approvalKeys.publicKey.export({ type: 'spki', format: 'pem' }).toString()
  entry.approvalReference = approvalRecordId
  const approvalRecord = {
    requestKey: `${migrationId}:standard`,
    approvalRecordId,
    migrationId,
    checksum: entry.sha256.toUpperCase(),
    projectReference: 'abcdefghijklmnopqrst',
    targetSchema: 'marketplace',
    reviewer: { id: 42, email: 'reviewer@example.com' },
    approvedAt: '2026-12-10T12:00:00.000Z',
    rejectedAt: null,
    approvalType: 'standard',
    scope: { operations: [], affectedTables: ['marketplace_example'] },
    decision: 'approved',
    evidenceReference: 'CHANGE-2026-1234',
  }
  const approvalRegistry = {
    version: 1,
    approvals: [{ ...approvalRecord, signature: signApproval(null, Buffer.from(canonicalJson(approvalRecord)), approvalKeys.privateKey).toString('base64') }],
  }
  const result = await validateManifest({ version: 1, migrations: [entry] }, {
    root,
    pendingIds: [migrationId],
    approvalRegistry,
    projectReference: 'abcdefghijklmnopqrst',
    authorizedReviewerEmails: ['reviewer@example.com'],
    approvalPublicKey,
  })
  assert.deepEqual(result.errors, [])
  assert.deepEqual(result.approvedPending.map(({ id }) => id), [migrationId])
  assert.deepEqual(result.plannedChanges, { createdTables: [], addedColumns: ['marketplace_example.verified_at'] })
})

test('rejects public-schema SQL even when manifest metadata claims Marketplace', async (t) => {
  const { root, entry } = await createFixture(t, 'ALTER TABLE public.payments ADD COLUMN note text;\n')
  const result = await validateManifest({ version: 1, migrations: [entry] }, { root, pendingIds: [migrationId] })
  assert.ok(result.errors.some((error) => /public-schema reference/.test(error)))
  assert.ok(result.errors.some((error) => /not provably confined/.test(error)))
})

test('rejects pending migrations absent from the approved manifest and unknown dependencies', async (t) => {
  const { root, entry } = await createFixture(t)
  entry.dependencies = ['20261108000000']
  const result = await validateManifest({ version: 1, migrations: [entry] }, { root, pendingIds: [migrationId, '20261110000000'] })
  assert.ok(result.errors.some((error) => /unknown dependency/.test(error)))
  assert.ok(result.errors.some((error) => /not explicitly approved/.test(error)))
})

test('rejects a migration whose SQL checksum changed', async (t) => {
  const { root, entry } = await createFixture(t)
  entry.sha256 = '0'.repeat(64)
  const result = await validateManifest({ version: 1, migrations: [entry] }, { root, pendingIds: [migrationId] })
  assert.ok(result.errors.some((error) => /checksum does not match/.test(error)))
})

test('does not require approval metadata when no migration is pending', async (t) => {
  const { root, entry } = await createFixture(t)
  entry.reviewStatus = 'pending'
  entry.approvalStatus = 'pending'
  const result = await validateManifest({ version: 1, migrations: [entry] }, { root, pendingIds: [] })
  assert.deepEqual(result.errors, [])
})

test('blocks a remote-applied migration still marked pending in the manifest', async (t) => {
  const { root, entry } = await createFixture(t)
  const result = await validateManifest({ version: 1, migrations: [entry] }, { root, pendingIds: [], remoteIds: [migrationId] })
  assert.ok(result.errors.some((error) => /already exists in the remote migration ledger/.test(error)))
})

test('blocks remote-applied Marketplace migrations missing from the manifest', async (t) => {
  const { root } = await createFixture(t)
  const result = await validateManifest({ version: 1, migrations: [] }, { root, remoteIds: [migrationId] })
  assert.ok(result.errors.some((error) => /Remote-applied Marketplace migration .* is missing from the manifest/.test(error)))
})

test('rejects duplicate migration identifiers', async (t) => {
  const { root, entry } = await createFixture(t)
  const result = await validateManifest({ version: 1, migrations: [entry, { ...entry }] }, { root, pendingIds: [migrationId] })
  assert.ok(result.errors.some((error) => /Duplicate migration identifier/.test(error)))
})

test('rejects a migration registered under a non-Marketplace owner', async (t) => {
  const { root, entry } = await createFixture(t)
  entry.owner = 'kitz'
  const result = await validateManifest({ version: 1, migrations: [entry] }, { root, pendingIds: [] })
  assert.ok(result.errors.some((error) => /must declare owner "marketplace"/.test(error)))
})

test('requires a database credential and complete protected-environment evidence', () => {
  const missing = validateExecutionGate({})
  assert.ok(missing.includes('MARKETPLACE_MIGRATION_DATABASE_URL is required.'))
  assert.ok(missing.includes('Production environment approval reference is required.'))
  assert.ok(missing.includes('Backup and recovery verification must be confirmed.'))

  const complete = validateExecutionGate({
    databaseUrl: 'postgresql://configured',
    approvalReference: 'CHANGE-123',
    backupVerified: 'true',
    backupIdentity: 'backup-123',
    backupCompletedAt: '2026-12-05T10:00:00Z',
    backupStorageReference: 'protected-storage://backup-123',
    restoreRehearsalReference: 'restore-123',
    restoreCompletedAt: '2026-12-05T11:00:00Z',
    recoveryVerificationReference: 'recovery-123',
  })
  assert.deepEqual(complete, [])
})

test('rejects an entry that is not explicitly approved', async (t) => {
  const { root, entry } = await createFixture(t)
  entry.approvalStatus = 'pending'
  const result = await validateManifest({ version: 1, migrations: [entry] }, { root, pendingIds: [migrationId] })
  assert.ok(result.errors.some((error) => /not been explicitly approved/.test(error)))
})

test('blocks a destructive Marketplace migration without a separate approval reference', async (t) => {
  const destructiveSql = 'DROP TABLE "marketplace"."marketplace_example";\n'
  const { root, entry } = await createFixture(t, destructiveSql)
  const result = await validateManifest({ version: 1, migrations: [entry] }, { root, pendingIds: [migrationId] })
  assert.ok(result.errors.some((error) => /without explicit approval reference/.test(error)))
})

test('requires separate approval evidence for an already-applied permission migration', async (t) => {
  const permissionSql = 'GRANT SELECT ON TABLE marketplace.marketplace_example TO app_runtime;\n'
  const { root, entry } = await createFixture(t, permissionSql)
  entry.executionStatus = 'applied'
  entry.executionEvidence = 'verified-ledger-and-execution-record'
  const result = await validateManifest({ version: 1, migrations: [entry] }, { root, pendingIds: [], remoteIds: [migrationId] })
  assert.ok(result.errors.some((error) => /without explicit approval reference: data\/permission change/.test(error)))
})

test('missing read-only preflight credentials produce a sanitized structured failure without connecting', async (t) => {
  const reportPath = path.join(await mkdtemp(path.join(os.tmpdir(), 'markethub-preflight-')), 'blocked.json')
  t.after(() => rm(path.dirname(reportPath), { recursive: true, force: true }))
  const testDirectory = path.dirname(fileURLToPath(import.meta.url))
  const scriptPath = path.join(testDirectory, 'database-preflight.mjs')
  const env = { ...process.env,
    MARKETHUB_PREFLIGHT_ONLY: 'true',
    MARKETPLACE_DATABASE_NAME: 'postgres',
    MARKETPLACE_DATABASE_HOST: 'configured-host.example',
    MARKETPLACE_DATABASE_USER: 'runtime_role',
    MARKETPLACE_DATABASE_SCHEMA: 'marketplace',
    MARKETPLACE_DATABASE_CA: 'credential-marker-must-not-leak',
  }
  delete env.MARKETHUB_PREFLIGHT_DATABASE_URL
  delete env.MARKETPLACE_DATABASE_URL
  delete env.MARKETPLACE_MIGRATION_DATABASE_URL
  const result = spawnSync(process.execPath, [scriptPath, '--report', reportPath], { cwd: path.resolve(testDirectory, '..'), env, encoding: 'utf8' })
  assert.notEqual(result.status, 0)
  const report = JSON.parse(await (await import('node:fs/promises')).readFile(reportPath, 'utf8'))
  assert.equal(report.status, 'blocked')
  assert.equal(report.readOnly, true)
  assert.equal(report.passed, false)
  assert.equal(Object.hasOwn(report, 'databaseIdentity'), true)
  assert.ok(report.startedAt && report.checkedAt)
  assert.ok(report.checks.some((check) => check.name === 'protected environment configuration' && check.status === 'failed'))
  assert.ok(report.issues.length)
  assert.ok(report.errors.length)
  assert.doesNotMatch(`${result.stdout}\n${result.stderr}\n${JSON.stringify(report)}`, /credential-marker-must-not-leak/)
})

test('preflight artifact sanitizer retains safe approval blockers and omits private details', async (t) => {
  const outputDirectory = await mkdtemp(path.join(os.tmpdir(), 'markethub-artifact-sanitizer-'))
  t.after(() => rm(outputDirectory, { recursive: true, force: true }))
  const files = {
    'migration-plan.json': { commit: 'a'.repeat(40), migrationCount: 1, pendingVersions: ['20261109000000'], remoteOnlyVersions: [], problems: [], warnings: [], migrationSummary: [{ id: '20261109000000', privateDetail: 'private-migration-detail' }] },
    'manifest-validation.json': { checkedAt: '2026-01-01T00:00:00Z', pendingMigrationIds: ['20261109000000'], approvedPendingMigrationIds: [], plannedChanges: { table: 'private_table_name' }, errors: ['Manifest entry 3 requires a separate approval reference.', 'postgresql://user:db-secret@private-host/postgres token=private-token -----BEGIN CERTIFICATE-----certificate-secret-----END CERTIFICATE-----'], valid: false },
    'database-preflight.json': { passed: true, status: 'passed', target: { host: 'private-db-host.example', databaseName: 'private_db' }, runtime: { identity: { role: 'private_runtime_role' } }, publicSchemaFingerprint: 'public-fingerprint' },
    'database-baseline.json': { passed: true, target: { host: 'private-db-host.example' }, publicSchemaFingerprint: 'public-fingerprint' },
  }
  for (const [filename, value] of Object.entries(files)) await writeFile(path.join(outputDirectory, filename), JSON.stringify(value))
  const scriptPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'write-preflight-manifest.mjs')
  const result = spawnSync(process.execPath, [scriptPath, outputDirectory], {
    env: { ...process.env, MARKETHUB_TARGET: 'production', MARKETHUB_PREFLIGHT_STATUS: 'success', MARKETHUB_BACKUP_REFERENCE: 'private-backup-reference', GITHUB_SHA: 'a'.repeat(40), GITHUB_RUN_ID: '1234' },
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, result.stderr)
  const output = {}
  for (const filename of [...Object.keys(files), 'preflight-manifest.json']) {
    output[filename] = await (await import('node:fs/promises')).readFile(path.join(outputDirectory, filename), 'utf8')
  }
  const serialized = JSON.stringify(output)
  for (const marker of ['private-db-host', 'private_db', 'private_runtime_role', 'private_table_name', 'private-migration-detail', 'private-backup-reference', 'db-secret', 'private-token', 'certificate-secret', 'private-host']) {
    assert.doesNotMatch(serialized, new RegExp(marker))
  }
  const manifestReport = JSON.parse(output['manifest-validation.json'])
  assert.equal(manifestReport.valid, false)
  assert.deepEqual(manifestReport.pendingMigrationIds, ['20261109000000'])
  assert.match(manifestReport.errors[0], /separate approval reference/)
  assert.match(manifestReport.errors[1], /REDACTED DATABASE URL/)
  assert.match(manifestReport.errors[1], /token=\[REDACTED\]/)
  assert.match(manifestReport.errors[1], /REDACTED CERTIFICATE/)
  assert.match(output['migration-plan.json'], /planFingerprint/)
  assert.match(output['manifest-validation.json'], /manifestFingerprint/)
  assert.match(output['database-preflight.json'], /public-fingerprint/)
})

test('release gate accepts an unchanged fingerprinted preflight and blocks plan changes', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'markethub-plan-fingerprint-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const plan = {
    commit: 'a'.repeat(40),
    migrationCount: 1,
    pendingVersions: ['20261109000000'],
    remoteOnlyVersions: [],
    problems: [],
    warnings: [],
    migrationSummary: [{ version: '20261109000000', name: 'reviewed-migration.sql' }],
  }
  const manifest = {
    pendingMigrationIds: ['20261109000000'],
    approvedPendingMigrationIds: ['20261109000000'],
    plannedChanges: { createdTables: [], addedColumns: [] },
    errors: [],
    valid: true,
  }
  const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
  const artifactDirectory = path.join(directory, 'approved')
  await mkdir(artifactDirectory)
  await writeFile(path.join(artifactDirectory, 'migration-plan.json'), JSON.stringify({ passed: true, planFingerprint: digest(plan) }))
  await writeFile(path.join(artifactDirectory, 'manifest-validation.json'), JSON.stringify({ valid: true, manifestFingerprint: digest(manifest) }))
  await writeFile(path.join(artifactDirectory, 'database-preflight.json'), JSON.stringify({ passed: true, publicSchemaFingerprint: 'public-fingerprint' }))
  const currentPlanPath = path.join(directory, 'current-plan.json')
  const currentManifestPath = path.join(directory, 'current-manifest.json')
  const currentDatabasePath = path.join(directory, 'current-database.json')
  await writeFile(currentPlanPath, JSON.stringify(plan))
  await writeFile(currentManifestPath, JSON.stringify({ checkedAt: '2026-01-01T00:00:00Z', ...manifest }))
  await writeFile(currentDatabasePath, JSON.stringify({ passed: true, publicSchemaFingerprint: 'public-fingerprint' }))
  const scriptPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'compare-migration-plan.mjs')
  const env = {
    ...process.env,
    MARKETHUB_PREFLIGHT_ARTIFACT_DIRECTORY: artifactDirectory,
    MARKETHUB_CURRENT_PLAN: currentPlanPath,
    MARKETHUB_CURRENT_MANIFEST_REPORT: currentManifestPath,
    MARKETHUB_CURRENT_DATABASE_REPORT: currentDatabasePath,
  }
  assert.equal(spawnSync(process.execPath, [scriptPath], { env, encoding: 'utf8' }).status, 0)
  await writeFile(currentPlanPath, JSON.stringify({ ...plan, migrationSummary: [{ version: '20261109000000', name: 'changed-migration.sql' }] }))
  assert.notEqual(spawnSync(process.execPath, [scriptPath], { env, encoding: 'utf8' }).status, 0)
})