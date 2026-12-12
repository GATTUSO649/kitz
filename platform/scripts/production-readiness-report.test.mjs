import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { buildProductionReadinessReport, resolveBackupArchivePath, sanitizeReadinessError } from './write-production-readiness-report.mjs'

const project = 'qpfrobbaqblamgrbhjup'
const host = 'aws-0-eu-west-1.pooler.supabase.com'

function baseInput(overrides = {}) {
  const now = Date.now()
  const report = {
    reportVersion: 1,
    reportDateUtc: new Date(now).toISOString(),
    commitSha: 'a'.repeat(40),
    githubRunId: '1234',
    targetEnvironment: 'production',
    expectedProjectReference: project,
    liveEvidenceAvailable: true,
    checks: [{ name: 'migration manifest validation', status: 'passed' }],
    reportChecksum: 'placeholder',
  }
  delete report.reportChecksum
  report.reportChecksum = createHash('sha256').update(JSON.stringify(report)).digest('hex')
  return {
    environmentReport: withChecksum({ reportVersion: 1, commitSha: 'a'.repeat(40), githubRunId: '1234', targetEnvironment: 'production', expectedProjectReference: project, passed: true, status: 'passed' }),
    reconciliationReport: report,
    backupManifest: null,
    recoveryReport: null,
    backupArchivePath: null,
    expectedProject: project,
    expectedHost: host,
    now,
    commitSha: 'a'.repeat(40),
    githubRunId: '1234',
    targetEnvironment: 'production',
    ...overrides,
  }
}

function withChecksum(report) {
  report.reportChecksum = createHash('sha256').update(JSON.stringify(report)).digest('hex')
  return report
}

test('preflight workflow stages actual backup and recovery evidence without direct backup credentials', async () => {
  const workflow = await readFile(new URL('../../.github/workflows/markethub-preflight.yml', import.meta.url), 'utf8')
  assert.match(workflow, /Stage actual backup and recovery evidence/)
  assert.match(workflow, /--backup-manifest/)
  assert.match(workflow, /--recovery-report/)
  assert.match(workflow, /--backup-id/)
  assert.match(workflow, /MARKETHUB_R2_ACCOUNT_ID/)
  assert.match(workflow, /MARKETHUB_R2_BUCKET/)
  assert.match(workflow, /MARKETHUB_R2_REGION/)
  assert.match(workflow, /MARKETHUB_R2_ENDPOINT/)
  assert.match(workflow, /secrets\.MARKETHUB_R2_ACCESS_KEY_ID/)
  assert.match(workflow, /secrets\.MARKETHUB_R2_SECRET_ACCESS_KEY/)
  assert.match(workflow, /::add-mask::\$MARKETHUB_R2_ACCESS_KEY_ID/)
  assert.match(workflow, /Install repository dependencies/)
  assert.match(workflow, /MARKETPLACE_BACKUP_DIRECT_DATABASE_URL: \$\{\{ secrets\.MARKETPLACE_BACKUP_DIRECT_DATABASE_URL \}\}/)
})

test('production readiness module does not eagerly require the R2 SDK', async () => {
  const source = await readFile(new URL('./write-production-readiness-report.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /^import .*cloudflare-r2/m)
  assert.match(source, /await import\(['"]\.\.\/\.\.\/scripts\/cloudflare-r2\.mjs['"]\)/)
})

test('readiness error diagnostics redact database URLs and PEM secrets', () => {
  const detail = sanitizeReadinessError(new Error('postgresql://user:secret@db.example.supabase.co/postgres\n-----BEGIN PRIVATE KEY-----\nsecret\n-----END PRIVATE KEY-----'))
  assert.doesNotMatch(detail, /secret@|BEGIN PRIVATE|postgresql:\/\//)
  assert.match(detail, /REDACTED DATABASE URL|REDACTED PEM/)
})

test('preflight workflow creates a fresh backup before considering stale R2 backup IDs', async () => {
  const workflow = await readFile(new URL('../../.github/workflows/markethub-preflight.yml', import.meta.url), 'utf8')
  const backupBranch = workflow.indexOf('if [ -n "$MARKETPLACE_BACKUP_DATABASE_URL" ]')
  const staleIdBranch = workflow.indexOf('elif [ -n "$MARKETHUB_BACKUP_IDENTITY" ]')
  assert.ok(backupBranch >= 0 && staleIdBranch > backupBranch)
  assert.match(workflow, /node \.\.\/scripts\/markethub-postgres-backup\.mjs/)
  assert.doesNotMatch(workflow, /node scripts\/markethub-postgres-backup\.mjs/)
  assert.match(workflow, /PG_BIN_DIR: \/usr\/lib\/postgresql\/17\/bin/)
  assert.match(workflow, /echo "MARKETHUB_BACKUP_IDENTITY=\$backup_id" >> "\$GITHUB_ENV"/)
  assert.match(workflow, /r2-verified\/archive\.dump/)
  assert.match(workflow, /staged_backup_id=.*backupId/)
  assert.doesNotMatch(workflow, /node scripts\/markethub-postgres-backup\.mjs/)
})

test('preflight workflow creates or retrieves backup and performs or retrieves recovery evidence', async () => {
  const workflow = await readFile(new URL('../../.github/workflows/markethub-preflight.yml', import.meta.url), 'utf8')
  assert.match(workflow, /Create or retrieve verified R2 backup evidence/)
  assert.match(workflow, /Perform or retrieve isolated recovery evidence/)
  assert.match(workflow, /markethub-postgres-backup\.mjs/)
  assert.match(workflow, /r2-backup-evidence\.mjs download-backup/)
  assert.match(workflow, /markethub-recovery-verification\.mjs/)
  assert.match(workflow, /continue-on-error: true/)
  assert.match(workflow, /recovery-verification-\*\.json/)
  assert.match(workflow, /evidence\/recovery-verification\.json/)
  assert.match(workflow, /r2-backup-evidence\.mjs download-latest-recovery/)
  assert.match(workflow, /Genuine R2 backup evidence is missing/)
})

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
      reportVersion: 1,
      commitSha: 'a'.repeat(40),
      githubRunId: '1234',
      targetEnvironment: 'production',
      expectedProjectReference: project,
      backupId: process.env.MARKETHUB_BACKUP_IDENTITY,
      status: 'BACKUP_VERIFIED',
      completedAt: new Date().toISOString(),
      databaseIdentity: { projectReference: project, database: 'postgres', endpointHost: host },
      archive: { path: archivePath, sizeBytes: archive.length, sha256 },
      evidenceVerification: { status: 'verified' },
      r2Storage: {
        bucket: 'markethub-backups', private: true,
        archiveKey: `backups/${project}/7bf1458c-7649-4e76-b219-f8faf79e704c/archive.dump`,
        manifestKey: `backups/${project}/7bf1458c-7649-4e76-b219-f8faf79e704c/backup-manifest.json`,
      },
    })
    const report = await buildProductionReadinessReport(baseInput({ backupManifest, backupArchivePath: archivePath }))
    assert.equal(report.checks.find((item) => item.name === 'backup archive evidence').status, 'passed')
    assert.equal(report.checks.find((item) => item.name === 'isolated restore and recovery evidence').status, 'not_verified')
  } finally {
    delete process.env.MARKETHUB_BACKUP_IDENTITY
    await rm(directory, { recursive: true, force: true })
  }
})

test('backup archive path resolves only from an explicit archive, storage reference, or manifest', () => {
  const manifest = { archive: { path: '/runner/evidence/backup.dump' } }
  assert.equal(resolveBackupArchivePath({ manifest, backupArchivePath: '/runner/staged/backup.dump' }), '/runner/staged/backup.dump')
  assert.equal(resolveBackupArchivePath({ manifest, backupStorageReference: '/secure/backup.dump' }), '/secure/backup.dump')
  assert.equal(resolveBackupArchivePath({ manifest }), '/runner/evidence/backup.dump')
  assert.equal(resolveBackupArchivePath({ manifest: {}, backupArchivePath: '  ' }), null)
})

test('readiness report requires the exact manifest backup identity', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'markethub-readiness-identity-'))
  try {
    const archivePath = path.join(directory, 'backup.dump')
    await writeFile(archivePath, 'identity-test')
    const archiveSha = createHash('sha256').update('identity-test').digest('hex')
    const manifest = withChecksum({
      backupId: 'correct-id', status: 'BACKUP_VERIFIED', completedAt: new Date().toISOString(),
      databaseIdentity: { projectReference: project, database: 'postgres', endpointHost: host },
      archive: { sizeBytes: 12, sha256: archiveSha }, evidenceVerification: { status: 'verified' },
    })
    const report = await buildProductionReadinessReport(baseInput({
      backupManifest: manifest, backupArchivePath: archivePath, backupIdentity: 'wrong-id',
    }))
    assert.equal(report.checks.find((item) => item.name === 'backup archive evidence').status, 'failed')
  } finally {
    await rm(directory, { recursive: true })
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