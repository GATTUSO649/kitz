import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { buildProductionReadinessReport } from './write-production-readiness-report.mjs'

const project = 'qpfrobbaqblamgrbhjup'
const host = 'aws-0-eu-west-1.pooler.supabase.com'

function baseInput(overrides = {}) {
  const now = Date.now()
  const report = {
    liveEvidenceAvailable: true,
    checks: [{ name: 'migration manifest validation', status: 'passed' }],
    reportChecksum: 'placeholder',
  }
  delete report.reportChecksum
  report.reportChecksum = createHash('sha256').update(JSON.stringify(report)).digest('hex')
  return {
    environmentReport: withChecksum({ passed: true, status: 'passed' }),
    reconciliationReport: report,
    backupManifest: null,
    recoveryReport: null,
    backupArchivePath: null,
    expectedProject: project,
    expectedHost: host,
    now,
    ...overrides,
  }
}

function withChecksum(report) {
  report.reportChecksum = createHash('sha256').update(JSON.stringify(report)).digest('hex')
  return report
}

test('readiness report never passes without actual backup and restore evidence', async () => {
  const report = await buildProductionReadinessReport(baseInput())
  assert.equal(report.passed, false)
  assert.equal(report.status, 'NOT READY - ACTIONS REQUIRED')
  assert.equal(report.checks.find((item) => item.name === 'backup archive evidence').status, 'not_verified')
  assert.equal(report.checks.find((item) => item.name === 'isolated restore and recovery evidence').status, 'not_verified')
})

test('readiness report verifies backup archive identity and digest but requires separate restore proof', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'markethub-readiness-'))
  try {
    const archivePath = path.join(directory, 'backup.dump')
    const archive = Buffer.from('archive-test-content')
    await writeFile(archivePath, archive)
    const sha256 = createHash('sha256').update(archive).digest('hex')
    process.env.MARKETHUB_BACKUP_IDENTITY = '7bf1458c-7649-4e76-b219-f8faf79e704c'
    const backupManifest = withChecksum({
      backupId: process.env.MARKETHUB_BACKUP_IDENTITY,
      status: 'BACKUP_VERIFIED',
      completedAt: new Date().toISOString(),
      databaseIdentity: { projectReference: project, database: 'postgres', endpointHost: host },
      archive: { path: archivePath, sizeBytes: archive.length, sha256 },
      evidenceVerification: { status: 'verified' },
    })
    const report = await buildProductionReadinessReport(baseInput({ backupManifest, backupArchivePath: archivePath }))
    assert.equal(report.checks.find((item) => item.name === 'backup archive evidence').status, 'passed')
    assert.equal(report.checks.find((item) => item.name === 'isolated restore and recovery evidence').status, 'not_verified')
  } finally {
    delete process.env.MARKETHUB_BACKUP_IDENTITY
    await rm(directory, { recursive: true, force: true })
  }
})

test('readiness report rejects an archive checksum mismatch', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'markethub-readiness-'))
  try {
    const archivePath = path.join(directory, 'backup.dump')
    await writeFile(archivePath, 'changed archive')
    process.env.MARKETHUB_BACKUP_IDENTITY = 'backup-id'
    const report = await buildProductionReadinessReport(baseInput({
      backupManifest: withChecksum({
        backupId: 'backup-id', status: 'BACKUP_VERIFIED', completedAt: new Date().toISOString(),
        databaseIdentity: { projectReference: project, database: 'postgres', endpointHost: host },
        archive: { sizeBytes: 14, sha256: 'a'.repeat(64) },
        evidenceVerification: { status: 'verified' },
      }),
      backupArchivePath: archivePath,
    }))
    assert.equal(report.checks.find((item) => item.name === 'backup archive evidence').status, 'failed')
  } finally {
    delete process.env.MARKETHUB_BACKUP_IDENTITY
    await rm(directory, { recursive: true, force: true })
  }
})