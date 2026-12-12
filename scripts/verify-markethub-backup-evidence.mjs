import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

function argument(name) {
  const index = process.argv.indexOf(name)
  return index < 0 ? undefined : process.argv[index + 1]
}

export async function sha256File(filePath) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(filePath)) hash.update(chunk)
  return hash.digest('hex')
}

function addCheck(checks, name, passed, verified, detail) {
  checks.push({ name, status: passed ? 'passed' : verified ? 'failed' : 'not_verified', detail })
}

export function buildBackupEvidenceReport({ manifest, archivePath, archiveSize, archiveSha256, expectedSha256, projectReference, host, pgRestoreListExitCode, pgRestoreTocEntries, now = Date.now() }) {
  const checks = []
  const identity = manifest?.databaseIdentity
  const archive = manifest?.archive
  const completionTime = Date.parse(manifest?.completedAt ?? '')
  const checksummed = typeof archive?.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(archive.sha256)
  addCheck(checks, 'backup manifest status', manifest?.status === 'BACKUP_VERIFIED', Boolean(manifest), 'The source backup manifest must record BACKUP_VERIFIED.')
  addCheck(checks, 'backup target identity', identity?.projectReference === projectReference && identity?.database === 'postgres' && identity?.endpointHost?.toLowerCase() === host?.toLowerCase() && typeof identity?.role === 'string' && identity.role.length > 0, Boolean(identity), 'Project, database, endpoint host, and backup role must match the confirmed target.')
  addCheck(checks, 'archive file identity', archive?.path === archivePath && archive?.sizeBytes === archiveSize && archiveSize > 0, Boolean(archive), 'Archive path and non-empty size must match the existing file.')
  addCheck(checks, 'archive SHA-256', checksummed && archive.sha256.toLowerCase() === archiveSha256 && (!expectedSha256 || expectedSha256.toLowerCase() === archiveSha256), Boolean(checksummed), 'Manifest, actual file, and supplied SHA-256 values must match.')
  addCheck(checks, 'backup timestamp freshness', Number.isFinite(completionTime) && completionTime <= now + 5 * 60_000 && now - completionTime <= 7 * 24 * 60 * 60_000, Boolean(manifest?.completedAt), 'Backup completion must be a valid UTC timestamp within seven days.')
  addCheck(checks, 'archive TOC readability', pgRestoreListExitCode === 0 && pgRestoreTocEntries > 0, Number.isInteger(pgRestoreListExitCode), 'A local pg_restore --list must return at least one archive entry.')

  const passed = checks.every((check) => check.status === 'passed')
  const report = {
    ...manifest,
    status: passed ? 'BACKUP_VERIFIED' : 'BACKUP_EVIDENCE_BLOCKED',
    evidenceVerification: {
      checkedAt: new Date(now).toISOString(),
      status: passed ? 'verified' : 'blocked',
      actualArchiveSizeBytes: archiveSize,
      actualArchiveSha256: archiveSha256,
      pgRestoreListExitCode,
      pgRestoreTocEntries,
      checks,
    },
  }
  report.reportChecksum = createHash('sha256').update(JSON.stringify(report)).digest('hex')
  return report
}

function resolvePgRestore() {
  const candidates = [
    process.env.PG_BIN_DIR ? path.join(process.env.PG_BIN_DIR, process.platform === 'win32' ? 'pg_restore.exe' : 'pg_restore') : null,
    process.platform === 'win32' ? path.join(process.env.ProgramFiles || 'C:\\Program Files', 'PostgreSQL', '19', 'bin', 'pg_restore.exe') : null,
    process.platform === 'win32' ? path.join(process.env.ProgramFiles || 'C:\\Program Files', 'PostgreSQL', '17', 'bin', 'pg_restore.exe') : null,
  ].filter(Boolean)
  for (const candidate of candidates) {
    const result = spawnSync(candidate, ['--version'], { encoding: 'utf8', windowsHide: true })
    if (result.status === 0) return candidate
  }
  const probe = spawnSync('pg_restore', ['--version'], { encoding: 'utf8', windowsHide: true })
  if (probe.status === 0) return 'pg_restore'
  throw new Error('PostgreSQL pg_restore is unavailable; set PG_BIN_DIR or install PostgreSQL client tools.')
}

async function main() {
  const manifestPath = argument('--manifest')
  const archivePath = path.resolve(argument('--archive') ?? '')
  const projectReference = (argument('--project-ref') || process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF || '').trim().toLowerCase()
  const host = (argument('--host') || process.env.MARKETPLACE_DATABASE_HOST || '').trim().toLowerCase()
  const expectedSha256 = argument('--expected-sha256')
  if (!manifestPath || !archivePath || !/^[a-z0-9]{20}$/i.test(projectReference) || !host) {
    throw new Error('Provide --manifest, --archive, confirmed --project-ref, and expected --host.')
  }
  const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'))
  const stat = await fs.stat(archivePath)
  const archiveSha256 = await sha256File(archivePath)
  const pgRestore = resolvePgRestore()
  const toc = spawnSync(pgRestore, ['--list', archivePath], { encoding: 'utf8', windowsHide: true, maxBuffer: 20 * 1024 * 1024 })
  const entries = (String(toc.stdout ?? '').match(/^\s*\d+;/gm) ?? []).length
  const report = buildBackupEvidenceReport({
    manifest,
    archivePath,
    archiveSize: stat.size,
    archiveSha256,
    expectedSha256,
    projectReference,
    host,
    pgRestoreListExitCode: toc.status ?? 1,
    pgRestoreTocEntries: entries,
  })
  const outputPath = path.resolve(argument('--output') ?? path.join(path.dirname(manifestPath), `backup-evidence-verification-${new Date().toISOString().replace(/[:.]/g, '-')}.json`))
  await fs.writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600, flag: 'wx' })
  process.stdout.write(`MarketHub backup evidence: ${report.evidenceVerification.status}\n`)
  process.stdout.write(`Archive SHA-256: ${archiveSha256}\n`)
  process.stdout.write(`Evidence report: ${outputPath}\n`)
  if (!report.evidenceVerification || report.evidenceVerification.status !== 'verified') process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : 'Backup evidence verification failed.'}\n`)
    process.exitCode = 1
  })
}