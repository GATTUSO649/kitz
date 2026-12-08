import assert from 'node:assert/strict'
import test from 'node:test'
import { assertMigrationTargetOwnership, createPreflightReport, validateAdminMigrationLedger, validateMigrationGates, validateRequestedProjectRef, verifiedTargets } from './admin-migration-preflight.mjs'

const priorEntries = Array.from({ length: 9 }, (_, idx) => ({
  idx,
  tag: `${String(idx).padStart(4, '0')}_prior_migration`,
  when: 1_000 + idx,
}))
const targetEntry = { idx: 9, tag: '0009_admin_runtime_login_access', when: 2_000 }
const entries = [...priorEntries, targetEntry]
const hashes = new Map(entries.map(({ tag }) => [tag, `${tag}-hash`]))
const appliedPrior = priorEntries.map(({ tag, when }) => ({ hash: hashes.get(tag), created_at: String(when) }))
const appliedAll = entries.map(({ tag, when }) => ({ hash: hashes.get(tag), created_at: String(when) }))
const approvedEnvironment = {
  ADMIN_MIGRATION_CONFIRMATION: 'APPLY ADMIN MIGRATION 0009',
  ADMIN_MIGRATION_APPROVED: 'YES',
  ADMIN_BACKUP_VERIFIED: 'YES',
  ADMIN_STAGING_VERIFIED: 'YES',
  ADMIN_MIGRATION_APPROVAL_REFERENCE: 'CHANGE-123',
  ADMIN_BACKUP_REFERENCE: 'backup-123',
  ADMIN_RESTORE_TEST_REFERENCE: 'restore-123',
  ADMIN_STAGING_VERIFICATION_REFERENCE: 'staging-run-123',
}
const targetEnvironment = {
  DATABASE_URL: 'postgresql://kitz_runtime.kitzref@aws-region.pooler.supabase.com:5432/postgres',
  ADMIN_DATABASE_URL: 'postgresql://admin_runtime.adminref@aws-region.pooler.supabase.com:5432/postgres',
  ADMIN_MIGRATION_DATABASE_URL: 'postgresql://admin_migrator.adminref@aws-region.pooler.supabase.com:5432/postgres',
  MARKETPLACE_DATABASE_URL: 'postgresql://markethub_runtime.marketref@aws-region.pooler.supabase.com:5432/postgres',
  ADMIN_MIGRATION_TARGET_IDENTITY: 'supabase:adminref',
  ADMIN_MIGRATION_REQUESTED_PROJECT_REF: 'adminref',
}

test('requires exact one-shot confirmation and explicit backup/staging evidence', () => {
  assert.doesNotThrow(() => validateMigrationGates(approvedEnvironment))
  assert.throws(() => validateMigrationGates({ ...approvedEnvironment, ADMIN_MIGRATION_CONFIRMATION: 'yes' }), /exact confirmation/)
  assert.throws(() => validateMigrationGates({ ...approvedEnvironment, ADMIN_BACKUP_VERIFIED: 'NO' }), /ADMIN_BACKUP_VERIFIED=YES/)
  assert.throws(() => validateMigrationGates({ ...approvedEnvironment, ADMIN_RESTORE_TEST_REFERENCE: '' }), /ADMIN_RESTORE_TEST_REFERENCE is required/)
})

test('requires a typed Admin project reference that matches the protected target identity', () => {
  assert.doesNotThrow(() => validateRequestedProjectRef('supabase:adminref', 'adminref'))
  assert.throws(() => validateRequestedProjectRef('supabase:adminref', 'kitzref'), /does not match/)
  assert.throws(() => validateRequestedProjectRef('unrecognized-target', 'adminref'), /does not match/)
})

test('requires ownership of every Admin table and sequence changed by migration 0009', () => {
  assert.doesNotThrow(() => assertMigrationTargetOwnership([]))
  assert.throws(() => assertMigrationTargetOwnership([{ relname: 'admin_users' }]), /must own every table and sequence/)
})

test('requires distinct Kitz, Admin, and MarketHub targets and a separate migration login', () => {
  assert.equal(verifiedTargets(targetEnvironment).targetIdentity, 'supabase:adminref')
  assert.throws(() => verifiedTargets({
    ...targetEnvironment,
    ADMIN_DATABASE_URL: targetEnvironment.DATABASE_URL,
    ADMIN_MIGRATION_DATABASE_URL: 'postgresql://admin_migrator.kitzref@aws-region.pooler.supabase.com:5432/postgres',
    ADMIN_MIGRATION_TARGET_IDENTITY: 'supabase:kitzref',
    ADMIN_MIGRATION_REQUESTED_PROJECT_REF: 'kitzref',
  }), /separate from Kitz and MarketHub/)
  assert.throws(() => verifiedTargets({
    ...targetEnvironment,
    ADMIN_DATABASE_URL: targetEnvironment.MARKETPLACE_DATABASE_URL,
    ADMIN_MIGRATION_DATABASE_URL: 'postgresql://admin_migrator.marketref@aws-region.pooler.supabase.com:5432/postgres',
    ADMIN_MIGRATION_TARGET_IDENTITY: 'supabase:marketref',
    ADMIN_MIGRATION_REQUESTED_PROJECT_REF: 'marketref',
  }), /separate from Kitz and MarketHub/)
  assert.throws(() => verifiedTargets({
    ...targetEnvironment,
    ADMIN_MIGRATION_DATABASE_URL: targetEnvironment.ADMIN_DATABASE_URL,
  }), /distinct from admin_runtime/)
})

test('preflight permits only migration 0009 to be pending after exact prior history', () => {
  assert.deepEqual(validateAdminMigrationLedger(entries, hashes, appliedPrior), {
    status: 'ready',
    pendingMigrationTags: ['0009_admin_runtime_login_access'],
  })
})

test('preflight blocks prior pending, unexpected, reordered, or checksum-divergent history', () => {
  assert.throws(() => validateAdminMigrationLedger(entries, hashes, appliedPrior.slice(0, -1)), /unexpected set/)
  assert.throws(() => validateAdminMigrationLedger(entries, hashes, [...appliedPrior, { hash: 'unrecognized', created_at: '1999' }]), /unexpected set/)
  assert.throws(() => validateAdminMigrationLedger(entries, hashes, [{ ...appliedPrior[0], hash: 'changed' }, ...appliedPrior.slice(1)]), /does not match local migration/)
  assert.throws(() => validateAdminMigrationLedger([...entries, { idx: 10, tag: '0010_unreviewed', when: 3000 }], hashes, appliedPrior), /must be the final Admin journal entry/)
})

test('post-migration verification requires all journal entries to match', () => {
  assert.deepEqual(validateAdminMigrationLedger(entries, hashes, appliedAll, true), {
    status: 'applied',
    migrationTag: '0009_admin_runtime_login_access',
  })
  assert.throws(() => validateAdminMigrationLedger(entries, hashes, appliedPrior, true), /unexpected set/)
})

test('preflight report names only the target migration and marks its connection read-only', () => {
  assert.deepEqual(createPreflightReport({
    phase: 'pre-migration',
    targetIdentity: 'supabase:adminref',
    ledger: { pendingMigrationTags: ['0009_admin_runtime_login_access'] },
  }), {
    status: 'passed',
    phase: 'pre-migration',
    targetIdentity: 'supabase:adminref',
    migrationTag: '0009_admin_runtime_login_access',
    ledgerMigrationsVerified: 9,
    pendingMigrationTags: ['0009_admin_runtime_login_access'],
    readOnly: true,
  })
})
