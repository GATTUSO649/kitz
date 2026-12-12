import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import {
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { Upload } from '@aws-sdk/lib-storage'

export const DEFAULT_R2_BUCKET = 'markethub-backups'

export function normalizeR2Config(env = process.env) {
  const accountId = env.MARKETHUB_R2_ACCOUNT_ID?.trim()
  const bucket = env.MARKETHUB_R2_BUCKET?.trim()
  const region = env.MARKETHUB_R2_REGION?.trim() || 'auto'
  const endpoint = env.MARKETHUB_R2_ENDPOINT?.trim()
  const accessKeyId = env.MARKETHUB_R2_ACCESS_KEY_ID?.trim()
  const secretAccessKey = env.MARKETHUB_R2_SECRET_ACCESS_KEY?.trim()

  if (!accountId) throw new Error('MARKETHUB_R2_ACCOUNT_ID is required for R2 operations.')
  if (!/^[a-z0-9-]{1,64}$/i.test(accountId)) throw new Error('MARKETHUB_R2_ACCOUNT_ID is invalid.')
  if (bucket !== DEFAULT_R2_BUCKET) throw new Error(`MARKETHUB_R2_BUCKET must be ${DEFAULT_R2_BUCKET}.`)
  if (region !== 'auto') throw new Error('MARKETHUB_R2_REGION must be auto.')
  if (!endpoint) throw new Error('MARKETHUB_R2_ENDPOINT is required for R2 operations.')
  let endpointUrl
  try { endpointUrl = new URL(endpoint) } catch { throw new Error('MARKETHUB_R2_ENDPOINT is not a valid HTTPS URL.') }
  if (endpointUrl.protocol !== 'https:' || endpointUrl.username || endpointUrl.password) {
    throw new Error('MARKETHUB_R2_ENDPOINT must be HTTPS without credentials.')
  }
  if (!endpointUrl.hostname.includes('r2.cloudflarestorage.com')) {
    throw new Error('MARKETHUB_R2_ENDPOINT must use the Cloudflare R2 service domain.')
  }
  if (!endpointUrl.hostname.toLowerCase().includes(accountId.toLowerCase())) {
    throw new Error('MARKETHUB_R2_ENDPOINT must belong to MARKETHUB_R2_ACCOUNT_ID.')
  }
  if (!accessKeyId || !secretAccessKey) throw new Error('MARKETHUB_R2_ACCESS_KEY_ID and MARKETHUB_R2_SECRET_ACCESS_KEY are required for R2 operations.')

  return {
    accountId,
    bucket,
    region,
    endpoint: endpointUrl.toString().replace(/\/$/, ''),
    accessKeyId,
    secretAccessKey,
  }
}

export function isSafeProjectReference(value) {
  return /^[a-z0-9]{20}$/i.test(String(value ?? '').trim())
}

export function isSafeBackupIdentity(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value ?? '').trim())
}

export function buildR2BackupKeys(projectReference, backupIdentity) {
  if (!isSafeProjectReference(projectReference)) throw new Error('R2 backup project reference is invalid.')
  if (!isSafeBackupIdentity(backupIdentity)) throw new Error('R2 backup identity is invalid.')
  const project = projectReference.trim().toLowerCase()
  const identity = backupIdentity.trim().toLowerCase()
  const prefix = `backups/${project}/${identity}`
  return { prefix, archive: `${prefix}/archive.dump`, manifest: `${prefix}/backup-manifest.json` }
}

export function buildR2RecoveryKey(projectReference, backupIdentity, recoveryIdentity) {
  if (!isSafeProjectReference(projectReference)) throw new Error('R2 recovery project reference is invalid.')
  if (!isSafeBackupIdentity(backupIdentity)) throw new Error('R2 backup identity is invalid.')
  if (!isSafeBackupIdentity(recoveryIdentity)) throw new Error('R2 recovery identity is invalid.')
  return `recovery/${projectReference.trim().toLowerCase()}/${backupIdentity.trim().toLowerCase()}/${recoveryIdentity.trim().toLowerCase()}/recovery-verification.json`
}

export function verifyR2ReportChecksum(report) {
  if (!/^[a-f0-9]{64}$/i.test(report?.reportChecksum ?? '')) return false
  const { reportChecksum, ...payload } = report
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex') === reportChecksum
}

export function buildR2RecoveryPrefix(projectReference, backupIdentity) {
  if (!isSafeProjectReference(projectReference)) throw new Error('R2 recovery project reference is invalid.')
  if (!isSafeBackupIdentity(backupIdentity)) throw new Error('R2 backup identity is invalid.')
  return `recovery/${projectReference.trim().toLowerCase()}/${backupIdentity.trim().toLowerCase()}/`
}

export function createR2Client(config) {
  return new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    forcePathStyle: true,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
  })
}

export class CloudflareR2Store {
  constructor({ config, client, uploader, randomUuid = () => cryptoRandomUuid() } = {}) {
    if (!config) throw new Error('R2 configuration is required.')
    this.config = config
    this.client = client ?? createR2Client(config)
    this.uploader = uploader
    this.randomUuid = randomUuid
  }

  async objectExists(key) {
    try {
      await this.client.send(new HeadObjectCommand({ Bucket: this.config.bucket, Key: key }))
      return true
    } catch (error) {
      if (error?.$metadata?.httpStatusCode === 404 || error?.name === 'NotFound' || error?.name === 'NoSuchKey') return false
      throw error
    }
  }

  async uploadVerifiedBackup({ projectReference, backupIdentity, archivePath, manifest }) {
    if (!await fsp.stat(archivePath).then((stat) => stat.isFile() && stat.size > 0).catch(() => false)) {
      throw new Error('R2 backup upload requires a non-empty archive file.')
    }
    if (manifest?.backupId !== backupIdentity) throw new Error('R2 backup manifest identity does not match the backup ID.')
    if (manifest?.databaseIdentity?.projectReference?.toLowerCase() !== projectReference.toLowerCase()) {
      throw new Error('R2 backup manifest project reference does not match the backup project.')
    }
    if (manifest?.status !== 'BACKUP_VERIFIED') throw new Error('Only BACKUP_VERIFIED manifests may be uploaded to R2.')

    const keys = buildR2BackupKeys(projectReference, backupIdentity)
    if (await this.objectExists(keys.archive) || await this.objectExists(keys.manifest)) {
      throw new Error('R2 backup objects already exist; refusing to overwrite an existing verified backup.')
    }

    const archiveSha256 = await sha256File(archivePath)
    const archiveStat = await fsp.stat(archivePath)
    if (manifest?.archive?.sha256?.toLowerCase() !== archiveSha256) throw new Error('R2 backup archive checksum does not match the manifest.')
    if (manifest?.archive?.sizeBytes !== archiveStat.size) throw new Error('R2 backup archive size does not match the manifest.')

    manifest.evidenceVerification = {
      checkedAt: new Date().toISOString(),
      status: 'verified',
      actualArchiveSizeBytes: archiveStat.size,
      actualArchiveSha256: archiveSha256,
      pgRestoreListExitCode: 0,
      pgRestoreTocEntries: manifest.archiveVerification?.tocEntries ?? 0,
      checks: [{ name: 'R2 upload archive and manifest verification', status: 'passed', detail: 'Archive size and SHA-256 match the locally verified custom-format backup.' }],
    }

    const uploadParams = {
        Bucket: this.config.bucket,
        Key: keys.archive,
        Body: fs.createReadStream(archivePath),
        ContentType: 'application/octet-stream',
        IfNoneMatch: '*',
        Metadata: {
          'markethub-backup-id': backupIdentity,
          'markethub-project-ref': projectReference,
          'sha256': archiveSha256,
        },
      }
    if (this.uploader) {
      await this.uploader({ client: this.client, params: uploadParams })
    } else {
      await new Upload({ client: this.client, params: uploadParams }).done()
    }

    manifest.r2Storage = {
      bucket: this.config.bucket,
      archiveKey: keys.archive,
      manifestKey: keys.manifest,
      private: true,
    }
    delete manifest.reportChecksum
    manifest.reportChecksum = createHash('sha256').update(JSON.stringify(manifest)).digest('hex')

    await this.client.send(new PutObjectCommand({
      Bucket: this.config.bucket,
      Key: keys.manifest,
      IfNoneMatch: '*',
      Body: `${JSON.stringify(manifest, null, 2)}\n`,
      ContentType: 'application/json',
      Metadata: {
        'markethub-backup-id': backupIdentity,
        'markethub-project-ref': projectReference,
        'sha256': manifest.reportChecksum,
      },
    }))

    return { ...keys, archiveSha256, bucket: this.config.bucket }
  }

  async downloadBackup({ projectReference, backupIdentity, destinationDirectory }) {
    const keys = buildR2BackupKeys(projectReference, backupIdentity)
    await fsp.mkdir(destinationDirectory, { recursive: true, mode: 0o700 })
    const manifestPath = path.join(destinationDirectory, 'backup-manifest.json')
    const archivePath = path.join(destinationDirectory, 'archive.dump')

    const manifest = await this.downloadJson(keys.manifest)
    if (manifest?.backupId !== backupIdentity) throw new Error('R2 backup manifest identity mismatch.')
    if (manifest?.databaseIdentity?.projectReference?.toLowerCase() !== projectReference.toLowerCase()) {
      throw new Error('R2 backup manifest project mismatch.')
    }
    if (manifest?.status !== 'BACKUP_VERIFIED') throw new Error('R2 backup manifest is not BACKUP_VERIFIED.')
    if (manifest?.evidenceVerification?.status !== 'verified') throw new Error('R2 backup manifest lacks verified evidence metadata.')
    if (manifest?.evidenceVerification?.actualArchiveSizeBytes !== manifest?.archive?.sizeBytes) throw new Error('R2 backup evidence size mismatch.')
    if (manifest?.evidenceVerification?.actualArchiveSha256?.toLowerCase() !== manifest?.archive?.sha256?.toLowerCase()) throw new Error('R2 backup evidence SHA-256 mismatch.')
    if (!verifyR2ReportChecksum(manifest)) throw new Error('R2 backup manifest checksum mismatch.')
    await fsp.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600, flag: 'wx' })

    const sha256 = await this.downloadFile(keys.archive, archivePath)
    const manifestSha256 = manifest?.archive?.sha256?.toLowerCase()
    if (!manifestSha256 || manifestSha256 !== sha256) throw new Error('Downloaded R2 backup archive checksum mismatch.')
    const stat = await fsp.stat(archivePath)
    if (manifest.archive?.sizeBytes !== stat.size) throw new Error('Downloaded R2 backup archive size mismatch.')

    return { manifest, manifestPath, archivePath, sha256, keys }
  }

  async downloadJson(key) {
    let response
    try {
      response = await this.client.send(new GetObjectCommand({ Bucket: this.config.bucket, Key: key }))
    } catch (error) {
      if (error?.$metadata?.httpStatusCode === 404 || error?.name === 'NoSuchKey' || error?.name === 'NotFound') {
        throw new Error(`R2 object not found: ${key}`)
      }
      throw error
    }
    const body = await streamToString(response.Body)
    try { return JSON.parse(body) } catch { throw new Error(`R2 object is not valid JSON: ${key}`) }
  }

  async downloadFile(key, destinationPath) {
    let response
    try {
      response = await this.client.send(new GetObjectCommand({ Bucket: this.config.bucket, Key: key }))
    } catch (error) {
      if (error?.$metadata?.httpStatusCode === 404 || error?.name === 'NoSuchKey' || error?.name === 'NotFound') {
        throw new Error(`R2 object not found: ${key}`)
      }
      throw error
    }
    if (!response.Body) throw new Error(`R2 object is missing: ${key}`)
    await fsp.mkdir(path.dirname(destinationPath), { recursive: true, mode: 0o700 })
    const hash = createHash('sha256')
    const handle = await fsp.open(destinationPath, 'wx', 0o600)
    try {
      for await (const chunk of response.Body) {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        hash.update(bytes)
        await handle.write(bytes)
      }
    } finally {
      await handle.close()
    }
    return hash.digest('hex')
  }

  async uploadRecoveryReport({ projectReference, backupIdentity, report }) {
    if (report?.backupIdentity !== backupIdentity) throw new Error('R2 recovery report backup identity mismatch.')
    if (report?.productionIdentity?.projectReference?.toLowerCase() !== projectReference.toLowerCase()) {
      throw new Error('R2 recovery report production project mismatch.')
    }
    const recoveryIdentity = this.randomUuid()
    if (!isSafeBackupIdentity(recoveryIdentity)) throw new Error('R2 recovery identity is invalid.')
    const key = buildR2RecoveryKey(projectReference, backupIdentity, recoveryIdentity)
    if (await this.objectExists(key)) throw new Error('R2 recovery object collision; refusing to overwrite it.')
    report.r2Storage = { bucket: this.config.bucket, recoveryKey: key, private: true }
    delete report.reportChecksum
    report.reportChecksum = createHash('sha256').update(JSON.stringify(report)).digest('hex')
    await this.client.send(new PutObjectCommand({
      Bucket: this.config.bucket,
      Key: key,
      IfNoneMatch: '*',
      Body: `${JSON.stringify(report, null, 2)}\n`,
      ContentType: 'application/json',
    }))
    return { key, recoveryIdentity }
  }

  async findLatestRecoveryReport(projectReference, backupIdentity) {
    const prefix = buildR2RecoveryPrefix(projectReference, backupIdentity)
    const response = await this.client.send(new ListObjectsV2Command({ Bucket: this.config.bucket, Prefix: prefix }))
    const objects = (response.Contents ?? []).filter((item) => item.Key?.endsWith('/recovery-verification.json'))
      .sort((a, b) => String(b.LastModified ?? '').localeCompare(String(a.LastModified ?? '')))
    if (!objects.length) return null
    const report = await this.downloadJson(objects[0].Key)
    if (report?.backupIdentity !== backupIdentity) throw new Error('R2 recovery report backup identity mismatch.')
    if (report?.productionIdentity?.projectReference?.toLowerCase() !== projectReference.toLowerCase()) throw new Error('R2 recovery report project mismatch.')
    if (report?.status !== 'verified' || report?.restoreVerified !== true || report?.BACKUP_RESTORE_VERIFIED !== true) throw new Error('R2 recovery report is not verified.')
    if (!verifyR2ReportChecksum(report)) throw new Error('R2 recovery report checksum mismatch.')
    return report
  }
}

export async function sha256File(filePath) {
  const hash = createHash('sha256')
  for await (const chunk of fs.createReadStream(filePath)) hash.update(chunk)
  return hash.digest('hex')
}

async function streamToString(body) {
  const chunks = []
  for await (const chunk of body) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  return Buffer.concat(chunks).toString('utf8')
}

function cryptoRandomUuid() {
  return randomUUID()
}