import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { PutObjectCommand } from '@aws-sdk/client-s3'
import {
  CloudflareR2Store,
  buildR2BackupKeys,
  buildR2RecoveryKey,
  normalizeR2Config,
} from './cloudflare-r2.mjs'

const project = 'qpfrobbaqblamgrbhjup'
const backupId = '7bf1458c-7649-4e76-b219-f8faf79e704c'
const recoveryId = '8cf1458c-7649-4e76-b219-f8faf79e704d'

function checksumReport(report) {
  if (report.status === 'BACKUP_VERIFIED' && report.archive?.sha256 && report.archive?.sizeBytes && !report.evidenceVerification) {
    report.evidenceVerification = {
      checkedAt: '2026-12-12T00:00:00.000Z',
      status: 'verified',
      actualArchiveSizeBytes: report.archive.sizeBytes,
      actualArchiveSha256: report.archive.sha256,
      pgRestoreListExitCode: 0,
      pgRestoreTocEntries: 1,
      checks: [{ name: 'R2 test evidence', status: 'passed', detail: 'Fixture archive was verified.' }],
    }
  }
  delete report.reportChecksum
  report.reportChecksum = createHash('sha256').update(JSON.stringify(report)).digest('hex')
  return report
}

function validEnv(overrides = {}) {
  return {
    MARKETHUB_R2_ACCOUNT_ID: 'test-account',
    MARKETHUB_R2_BUCKET: 'markethub-backups',
    MARKETHUB_R2_REGION: 'auto',
    MARKETHUB_R2_ENDPOINT: 'https://test-account.r2.cloudflarestorage.com',
    MARKETHUB_R2_ACCESS_KEY_ID: 'test-access-key',
    MARKETHUB_R2_SECRET_ACCESS_KEY: 'test-secret-key',
    ...overrides,
  }
}

class MockR2Client {
  constructor({ objects = {}, getFailures = {} } = {}) {
    this.objects = objects
    this.getFailures = getFailures
    this.puts = []
    this.config = { requestHandler: {} }
  }

  async send(command) {
    const name = command.constructor.name
    if (name === 'HeadObjectCommand') {
      if (!this.objects[command.input.Key]) {
        const error = new Error('missing')
        error.name = 'NotFound'
        error.$metadata = { httpStatusCode: 404 }
        throw error
      }
      return { ContentLength: this.objects[command.input.Key].length }
    }
    if (name === 'PutObjectCommand') {
      this.puts.push({ key: command.input.Key, body: command.input.Body, metadata: command.input.Metadata })
      this.objects[command.input.Key] = command.input.Body
      return {}
    }
    if (name === 'GetObjectCommand') {
      if (this.getFailures[command.input.Key]) throw this.getFailures[command.input.Key]
      if (!this.objects[command.input.Key]) {
        const error = new Error('missing')
        error.name = 'NoSuchKey'
        throw error
      }
      const value = this.objects[command.input.Key]
      const body = Buffer.isBuffer(value) ? value : Buffer.from(String(value))
      const iterator = async function* () { yield body }
      return { Body: iterator() }
    }
    if (name === 'ListObjectsV2Command') {
      const contents = Object.entries(this.objects)
        .filter(([key]) => key.startsWith(command.input.Prefix))
        .map(([key]) => ({ Key: key, LastModified: new Date('2026-12-12T00:00:00.000Z') }))
      return { Contents: contents }
    }
    throw new Error(`Unexpected R2 command: ${name}`)
  }
}

test('R2 configuration validates bucket, region, endpoint and credentials', () => {
  const config = normalizeR2Config(validEnv())
  assert.equal(config.bucket, 'markethub-backups')
  assert.equal(config.region, 'auto')
  assert.throws(() => normalizeR2Config(validEnv({ MARKETHUB_R2_BUCKET: 'public-backups' })), /must be markethub-backups/)
  assert.throws(() => normalizeR2Config(validEnv({ MARKETHUB_R2_REGION: 'eu' })), /must be auto/)
  assert.throws(() => normalizeR2Config(validEnv({ MARKETHUB_R2_ENDPOINT: 'http://test.r2.cloudflarestorage.com' })), /HTTPS/)
  assert.throws(() => normalizeR2Config(validEnv({ MARKETHUB_R2_ENDPOINT: 'https://different-account.r2.cloudflarestorage.com' })), /MARKETHUB_R2_ACCOUNT_ID/)
  assert.throws(() => normalizeR2Config(validEnv({ MARKETHUB_R2_SECRET_ACCESS_KEY: '' })), /required for R2 operations/)
})

test('R2 object keys are deterministic and collision-safe', () => {
  const keys = buildR2BackupKeys(project, backupId)
  assert.equal(keys.archive, `backups/${project}/${backupId}/archive.dump`)
  assert.equal(keys.manifest, `backups/${project}/${backupId}/backup-manifest.json`)
  assert.equal(buildR2RecoveryKey(project, backupId, recoveryId), `recovery/${project}/${backupId}/${recoveryId}/recovery-verification.json`)
  assert.throws(() => buildR2BackupKeys('external-project', backupId), /project reference is invalid/)
  assert.throws(() => buildR2BackupKeys(project, 'not-a-uuid'), /backup identity is invalid/)
})

test('R2 backup upload succeeds and writes only private object keys', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'r2-success-upload-'))
  try {
    const archivePath = path.join(directory, 'archive.dump')
    const { writeFile } = await import('node:fs/promises')
    await writeFile(archivePath, 'archive-content')
    const sha = createHash('sha256').update('archive-content').digest('hex')
    const manifest = {
      backupId,
      status: 'BACKUP_VERIFIED',
      databaseIdentity: { projectReference: project },
      archive: { sha256: sha, sizeBytes: 15 },
    }
    const client = new MockR2Client()
    const store = new CloudflareR2Store({
      config: normalizeR2Config(validEnv()),
      client,
      uploader: async ({ params }) => client.send(new PutObjectCommand(params)),
    })
    const uploaded = await store.uploadVerifiedBackup({ projectReference: project, backupIdentity: backupId, archivePath, manifest })
    assert.equal(uploaded.archive, `backups/${project}/${backupId}/archive.dump`)
    assert.equal(uploaded.manifest, `backups/${project}/${backupId}/backup-manifest.json`)
    assert.equal(client.puts.length >= 2, true)
    assert.equal(manifest.r2Storage.private, true)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('R2 backup upload rejects existing objects and identity mismatches', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'r2-upload-'))
  try {
    const archivePath = path.join(directory, 'archive.dump')
    const { writeFile } = await import('node:fs/promises')
    await writeFile(archivePath, 'archive-content')
    const sha = createHash('sha256').update('archive-content').digest('hex')
    const manifest = {
      backupId: backupId,
      status: 'BACKUP_VERIFIED',
      databaseIdentity: { projectReference: project },
      archive: { sha256: sha, sizeBytes: 15 },
    }

    const existingClient = new MockR2Client({ objects: { [`backups/${project}/${backupId}/archive.dump`]: 'existing' } })
    const existingStore = new CloudflareR2Store({ config: normalizeR2Config(validEnv()), client: existingClient })
    await assert.rejects(existingStore.uploadVerifiedBackup({ projectReference: project, backupIdentity: backupId, archivePath, manifest }), /already exist/)

    const mismatchStore = new CloudflareR2Store({ config: normalizeR2Config(validEnv()), client: new MockR2Client() })
    const mismatchedManifest = { ...manifest, backupId: 'wrong-id' }
    await assert.rejects(
      mismatchStore.uploadVerifiedBackup({ projectReference: project, backupIdentity: backupId, archivePath, manifest: mismatchedManifest }),
      /identity does not match/
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('R2 backup download verifies identity, size and SHA-256', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'r2-download-'))
  try {
    const archive = Buffer.from('verified-r2-content')
    const sha = createHash('sha256').update(archive).digest('hex')
    const manifest = {
      backupId,
      status: 'BACKUP_VERIFIED',
      databaseIdentity: { projectReference: project },
      archive: { sha256: sha, sizeBytes: archive.length },
    }
    checksumReport(manifest)
    const keys = buildR2BackupKeys(project, backupId)
    const client = new MockR2Client({ objects: { [keys.manifest]: JSON.stringify(manifest), [keys.archive]: archive } })
    const store = new CloudflareR2Store({ config: normalizeR2Config(validEnv()), client })
    const downloaded = await store.downloadBackup({ projectReference: project, backupIdentity: backupId, destinationDirectory: directory })
    assert.equal(downloaded.sha256, sha)
    assert.equal((await readFile(downloaded.archivePath)).toString(), 'verified-r2-content')

    const mismatchedManifest = checksumReport({ ...manifest, archive: { ...manifest.archive, sha256: '0'.repeat(64) } })
    const mismatchClient = new MockR2Client({ objects: { [keys.manifest]: JSON.stringify(mismatchedManifest), [keys.archive]: archive } })
    const mismatchStore = new CloudflareR2Store({ config: normalizeR2Config(validEnv()), client: mismatchClient })
    await assert.rejects(mismatchStore.downloadBackup({ projectReference: project, backupIdentity: backupId, destinationDirectory: path.join(directory, 'mismatch') }), /checksum mismatch|SHA-256 mismatch/)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('R2 missing backup and recovery objects fail closed with object-specific diagnostics', async () => {
  const missingManifestStore = new CloudflareR2Store({ config: normalizeR2Config(validEnv()), client: new MockR2Client() })
  await assert.rejects(
    missingManifestStore.downloadJson(`backups/${project}/${backupId}/backup-manifest.json`),
    /R2 object not found/
  )
  assert.equal(await missingManifestStore.findLatestRecoveryReport(project, backupId), null)

  const missingArchiveStore = new CloudflareR2Store({
    config: normalizeR2Config(validEnv()),
    client: new MockR2Client({ objects: { [`backups/${project}/${backupId}/backup-manifest.json`]: JSON.stringify(checksumReport({ backupId, status: 'BACKUP_VERIFIED', databaseIdentity: { projectReference: project }, archive: { sha256: '0'.repeat(64), sizeBytes: 1 } })) } }),
  })
  const missingDirectory = await mkdtemp(path.join(os.tmpdir(), 'r2-missing-'))
  try {
    await assert.rejects(
      missingArchiveStore.downloadBackup({ projectReference: project, backupIdentity: backupId, destinationDirectory: missingDirectory }),
      /NoSuchKey|R2 object missing|not found/
    )
  } finally {
    await rm(missingDirectory, { recursive: true, force: true })
  }
})

test('R2 missing objects fail closed and recovery reports remain identity-bound', async () => {
  const store = new CloudflareR2Store({ config: normalizeR2Config(validEnv()), client: new MockR2Client() })
  await assert.rejects(store.downloadBackup({ projectReference: project, backupIdentity: backupId, destinationDirectory: os.tmpdir() }), /R2 object not found|identity mismatch|NoSuchKey|missing|JSON/)

  const report = {
    backupIdentity: backupId,
    productionIdentity: { projectReference: project },
    status: 'failed',
    restoreVerified: false,
    BACKUP_RESTORE_VERIFIED: false,
  }
  const uploadStore = new CloudflareR2Store({ config: normalizeR2Config(validEnv()), client: new MockR2Client(), randomUuid: () => recoveryId })
  const uploaded = await uploadStore.uploadRecoveryReport({ projectReference: project, backupIdentity: backupId, report })
  assert.match(uploaded.key, /^recovery\/qpfrobbaqblamgrbhjup\/7bf1458c-7649-4e76-b219-f8faf79e704c\//)

  await assert.rejects(
    uploadStore.uploadRecoveryReport({ projectReference: project, backupIdentity: backupId, report: { ...report, productionIdentity: { projectReference: 'differentproject00000' } } }),
    /production project mismatch/
  )
})
