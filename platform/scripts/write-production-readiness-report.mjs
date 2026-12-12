import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { verifyLiveReconciliationChecksum } from './write-live-reconciliation-report.mjs'

function argument(name) {
  const index = process.argv.indexOf(name)
  return index < 0 ? undefined : process.argv[index + 1]
}

async function readJson(filePath) {
  if (!filePath) return null
  try { return JSON.parse(await fs.readFile(filePath, 'utf8')) } catch { return null }
}

function check(name, passed, verified, detail) {
  return { name, status: passed ? 'passed' : verified ? 'failed' : 'not_verified', detail }
}

function checksumMatches(report) {
  if (!/^[a-f0-9]{64}$/i.test(report?.reportChecksum ?? '')) return false
  const { reportChecksum, ...payload } = report
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex') === reportChecksum
}

function timestampFresh(value, now, maxAgeMs) {
  const timestamp = Date.parse(value ?? '')
  return Number.isFinite(timestamp) && timestamp <= now + 5 * 60_000 && now - timestamp <= maxAgeMs
}

export async function buildProductionReadinessReport({
  environmentReport,
  reconciliationReport,
  backupManifest,
  recoveryReport,
  backupArchivePath,
  expectedProject,
  expectedHost,
  protectedEnvironmentVerified = false,
  renderDeploymentVerified = false,
  now = Date.now(),
}) {
  const checks = []
  checks.push(check('preflight environment', environmentReport?.passed === true && environmentReport?.status === 'passed' && checksumMatches(environmentReport), Boolean(environmentReport), 'Configuration must pass secret-safe URL, TLS CA, project, reviewer, and public-key checks with an intact checksum.'))
  checks.push(check('live reconciliation integrity', reconciliationReport?.liveEvidenceAvailable === true && verifyLiveReconciliationChecksum(reconciliationReport), Boolean(reconciliationReport), 'Requires a matching report checksum and passed live database, role, RLS, TLS, inventory, and ledger checks.'))
  checks.push(check('manifest and signed approvals', reconciliationReport?.checks?.find((item) => item.name === 'migration manifest validation')?.status === 'passed', Array.isArray(reconciliationReport?.checks), 'Requires all migration approval records and signatures to validate against the current SQL checksums and project.'))

  let archiveVerified = false
  let archiveDetail = 'Backup manifest or archive file is unavailable.'
  if (backupManifest && backupArchivePath) {
    try {
      const stat = await fs.stat(backupArchivePath)
      const digest = createHash('sha256')
      for await (const chunk of (await import('node:fs')).createReadStream(backupArchivePath)) digest.update(chunk)
      const actualHash = digest.digest('hex')
      const identity = backupManifest.databaseIdentity
      archiveVerified = backupManifest.status === 'BACKUP_VERIFIED'
        && backupManifest.evidenceVerification?.status === 'verified'
        && checksumMatches(backupManifest)
        && backupManifest.backupId === process.env.MARKETHUB_BACKUP_IDENTITY
        && identity?.projectReference === expectedProject
        && identity?.database === 'postgres'
        && identity?.endpointHost === expectedHost
        && backupManifest.archive?.sizeBytes === stat.size
        && backupManifest.archive?.sha256?.toLowerCase() === actualHash
        && timestampFresh(backupManifest.completedAt, now, 7 * 24 * 60 * 60_000)
      archiveDetail = archiveVerified ? 'Archive checksum, size, target identity, backup ID, and freshness match the manifest.' : 'Backup manifest identity, archive size/checksum, or freshness does not match.'
    } catch {
      archiveDetail = 'Backup archive could not be statted and hashed at the supplied path.'
    }
  }
  checks.push(check('backup archive evidence', archiveVerified, Boolean(backupManifest && backupArchivePath), archiveDetail))

  const recoveryVerified = recoveryReport?.status === 'verified'
    && checksumMatches(recoveryReport)
    && recoveryReport?.restoreVerified === true
    && recoveryReport?.BACKUP_RESTORE_VERIFIED === true
    && recoveryReport?.archive?.sha256?.toLowerCase() === backupManifest?.archive?.sha256?.toLowerCase()
    && recoveryReport?.productionIdentity?.projectReference === expectedProject
    && recoveryReport?.restoreIdentity?.projectReference
    && recoveryReport.restoreIdentity.projectReference !== expectedProject
    && timestampFresh(recoveryReport.completedAt, now, 30 * 24 * 60 * 60_000)
  checks.push(check('isolated restore and recovery evidence', recoveryVerified, Boolean(recoveryReport), 'Requires a successful restore report for a separate confirmed project, matching the verified archive and completion timestamp.'))
  checks.push(check('GitHub production environment protection', protectedEnvironmentVerified === true, false, 'Required reviewers and deployment branch restrictions must be verified in GitHub repository settings; a workflow run cannot prove these settings.'))
  checks.push(check('Render deployment readiness', renderDeploymentVerified === true, false, 'Render configuration and service health require read-only Render account verification; deployment is not performed by preflight.'))

  const issues = checks.filter((item) => item.status !== 'passed').map((item) => `${item.name}: ${item.detail}`)
  const report = {
    version: 1,
    checkedAt: new Date(now).toISOString(),
    status: issues.length ? 'NOT READY - ACTIONS REQUIRED' : 'READY FOR FINAL PREFLIGHT',
    passed: issues.length === 0,
    readOnly: true,
    target: { projectRef: expectedProject ?? null, databaseName: 'postgres', schema: 'marketplace', host: expectedHost ?? null },
    checks,
    issues,
  }
  report.reportChecksum = createHash('sha256').update(JSON.stringify(report)).digest('hex')
  return report
}

export function renderProductionReadinessMarkdown(report) {
  return [
    '# MarketHub Production Readiness',
    '',
    `- Status: ${report.status}`,
    `- Checked (UTC): ${report.checkedAt}`,
    `- Target: ${report.target.projectRef ?? 'unverified'} / ${report.target.databaseName} / ${report.target.schema}`,
    `- Evidence SHA-256: ${report.reportChecksum}`,
    '',
    '| Gate | Status | Detail |',
    '|---|---|---|',
    ...report.checks.map((item) => `| ${item.name} | ${item.status} | ${item.detail.replaceAll('|', '\\|')} |`),
    '',
    ...(report.issues.length ? ['## Required Actions', '', ...report.issues.map((issue) => `- ${issue}`), ''] : []),
    'No production migration, restore, approval, or deployment is performed by this report.',
    '',
  ].join('\n')
}

async function main() {
  const reportPath = argument('--output')
  if (!reportPath) throw new Error('Provide --output.')
  const environmentReport = await readJson(argument('--environment-report'))
  const reconciliationReport = await readJson(argument('--reconciliation'))
  const backupManifestPath = argument('--backup-manifest') || process.env.MARKETPLACE_BACKUP_REPORT_PATH
  const recoveryReportPath = argument('--recovery-report') || process.env.MARKETPLACE_RECOVERY_REPORT_PATH
  const backupManifest = await readJson(backupManifestPath)
  const recoveryReport = await readJson(recoveryReportPath)
  const backupArchivePath = argument('--backup-archive') || backupManifest?.archive?.path
  const report = await buildProductionReadinessReport({
    environmentReport,
    reconciliationReport,
    backupManifest,
    recoveryReport,
    backupArchivePath,
    expectedProject: process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF,
    expectedHost: process.env.MARKETPLACE_DATABASE_HOST,
  })
  await fs.mkdir(path.dirname(reportPath), { recursive: true })
  await fs.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 })
  const markdownPath = argument('--markdown') || path.join(path.dirname(reportPath), 'production-readiness.md')
  await fs.writeFile(markdownPath, renderProductionReadinessMarkdown(report), { mode: 0o600 })
  process.stdout.write(`MarketHub production readiness: ${report.status}\n`)
  if (!report.passed) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(() => {
    process.stderr.write('MarketHub production readiness report could not be generated.\n')
    process.exitCode = 1
  })
}