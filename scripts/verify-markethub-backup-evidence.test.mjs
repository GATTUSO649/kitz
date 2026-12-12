import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { buildBackupEvidenceReport } from './verify-markethub-backup-evidence.mjs'

const projectReference = 'qpfrobbaqblamgrbhjup'
const host = 'aws-0-eu-west-1.pooler.supabase.com'
const archivePath = 'C:\\protected\\markethub.dump'
const archiveSha256 = createHash('sha256').update('archive bytes').digest('hex')

function manifest(overrides = {}) {
  return {
    backupId: '7bf1458c-7649-4e76-b219-f8faf79e704c',
    status: 'BACKUP_VERIFIED',
    completedAt: new Date().toISOString(),
    databaseIdentity: { projectReference, database: 'postgres', endpointHost: host, role: 'postgres' },
    archive: { path: archivePath, sizeBytes: 13, sha256: archiveSha256 },
    ...overrides,
  }
}

function verify(overrides = {}) {
  return buildBackupEvidenceReport({
    manifest: manifest(),
    archivePath,
    archiveSize: 13,
    archiveSha256,
    expectedSha256: archiveSha256,
    projectReference,
    host,
    pgRestoreListExitCode: 0,
    pgRestoreTocEntries: 12,
    ...overrides,
  })
}

test('backup evidence passes only when manifest, target, archive hash, size, age, and TOC agree', () => {
  const report = verify()
  assert.equal(report.status, 'BACKUP_VERIFIED')
  assert.equal(report.evidenceVerification.status, 'verified')
  assert.equal(report.reportChecksum.length, 64)
})

test('backup evidence blocks mismatched hashes, identity, stale manifests, and unreadable TOCs', () => {
  assert.equal(verify({ expectedSha256: '0'.repeat(64) }).status, 'BACKUP_EVIDENCE_BLOCKED')
  assert.equal(verify({ manifest: manifest({ databaseIdentity: { projectReference: 'wrongproject00000000', database: 'postgres', endpointHost: host, role: 'postgres' } }) }).status, 'BACKUP_EVIDENCE_BLOCKED')
  assert.equal(verify({ manifest: manifest({ completedAt: '2020-01-01T00:00:00.000Z' }) }).status, 'BACKUP_EVIDENCE_BLOCKED')
  assert.equal(verify({ pgRestoreListExitCode: 1, pgRestoreTocEntries: 0 }).status, 'BACKUP_EVIDENCE_BLOCKED')
})