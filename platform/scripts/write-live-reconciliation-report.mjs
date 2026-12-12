import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseSupabaseMigrationLedger } from './migration-audit.mjs'

function argument(name) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

async function readJson(filePath) {
  if (!filePath) return null
  try { return JSON.parse(await fs.readFile(filePath, 'utf8')) } catch { return null }
}

export function buildLiveReconciliationReport({ ledgerRows, databaseReport, internalReport, projectReference, commit, runId, ledgerName, databaseReportName }) {
  if (!/^[a-z0-9]{20}$/i.test(projectReference)) throw new Error('A confirmed 20-character Supabase project reference is required.')

  const databasePassed = databaseReport?.passed === true && databaseReport?.status === 'passed'
    && internalReport?.readOnly === true
    && Array.isArray(internalReport?.issues) && internalReport.issues.length === 0
    && internalReport?.target?.projectRef === projectReference
    && internalReport?.target?.databaseName === 'postgres'
    && internalReport?.target?.schema === 'marketplace'

  const localVersions = new Set((ledgerRows ?? []).map((row) => row.local).filter(Boolean))
  const remoteVersions = new Set((ledgerRows ?? []).map((row) => row.remote).filter(Boolean))
  const pendingVersions = [...localVersions].filter((version) => !remoteVersions.has(version)).sort()
  const remoteOnlyVersions = [...remoteVersions].filter((version) => !localVersions.has(version)).sort()
  const ledgerParsed = (ledgerRows ?? []).length > 0

  const checks = [
    { name: 'database identity', status: databasePassed ? 'passed' : 'not_verified', detail: databasePassed ? 'Read-only preflight confirmed the expected project, database, and host.' : 'Read-only database report did not pass or is unavailable.' },
    { name: 'migration ledger', status: ledgerParsed ? 'passed' : 'not_verified', detail: ledgerParsed ? `${ledgerRows.length} ledger rows were parsed.` : 'No parseable migration-ledger rows were available.' },
    { name: 'pending migration consistency', status: ledgerParsed && !pendingVersions.length && !remoteOnlyVersions.length ? 'passed' : 'not_verified', detail: ledgerParsed ? `pending=${pendingVersions.join(',') || 'none'}; remoteOnly=${remoteOnlyVersions.join(',') || 'none'}` : 'Migration ledger was not available.' },
    { name: 'read-only role', status: databasePassed ? 'passed' : 'not_verified', detail: databasePassed ? 'Internal report confirms readOnly=true.' : 'Read-only role evidence was not established.' },
    { name: 'marketplace schema', status: databasePassed ? 'passed' : 'not_verified', detail: databasePassed ? 'Preflight target schema is marketplace.' : 'Marketplace schema verification was not established.' },
  ]

  const failedChecks = checks.filter((check) => check.status !== 'passed')
  const liveEvidenceAvailable = databasePassed && ledgerParsed && pendingVersions.length === 0 && remoteOnlyVersions.length === 0

  const report = {
    version: 1,
    reportDateUtc: new Date().toISOString(),
    status: liveEvidenceAvailable ? 'PASSED - LIVE RECONCILIATION VERIFIED' : 'BLOCKED - LIVE EVIDENCE UNAVAILABLE',
    liveEvidenceAvailable,
    dataModified: false,
    migrationsExecuted: false,
    migrationsMarkedApproved: false,
    migrationsMarkedApplied: false,
    projectReference,
    targetDatabase: 'postgres',
    targetSchema: 'marketplace',
    roleUsed: 'markethub_preflight',
    databaseIdentity: databasePassed ? internalReport?.target ?? null : null,
    ledgerSummary: { parsedRows: ledgerRows.length, pendingVersions, remoteOnlyVersions },
    checks,
    failedChecks,
    unresolvedLiveEvidence: failedChecks.map((check) => check.name),
    evidenceReferences: { commit, githubRunId: runId, ledger: ledgerName, databasePreflightReport: databaseReportName },
  }

  report.reportChecksum = createHash('sha256').update(JSON.stringify(report)).digest('hex')
  return report
}

async function main() {
  const ledgerPath = argument('--ledger')
  const databaseReportPath = argument('--database-preflight')
  const internalReportPath = argument('--internal-report')
  const outputPath = argument('--output')
  const projectReference = (argument('--project-ref') || process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF || '').trim().toLowerCase()
  const commit = (argument('--commit') || process.env.GITHUB_SHA || 'local').trim()
  const runId = (argument('--run-id') || process.env.GITHUB_RUN_ID || 'local').trim()

  if (!ledgerPath || !databaseReportPath || !outputPath) throw new Error('Provide --ledger, --database-preflight, and --output.')

  const ledgerText = await fs.readFile(ledgerPath, 'utf8')
  const ledgerRows = parseSupabaseMigrationLedger(ledgerText)
  const databaseReport = await readJson(databaseReportPath)
  const internalReport = await readJson(internalReportPath)
  const report = buildLiveReconciliationReport({
    ledgerRows,
    databaseReport,
    internalReport,
    projectReference,
    commit,
    runId,
    ledgerName: path.basename(ledgerPath),
    databaseReportName: path.basename(databaseReportPath),
  })

  await fs.mkdir(path.dirname(outputPath), { recursive: true })
  await fs.writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 })
  process.stdout.write(`Live reconciliation report: ${report.liveEvidenceAvailable ? 'PASSED' : 'BLOCKED'}\n`)
  process.stdout.write(`Report: ${outputPath}\n`)
  if (!report.liveEvidenceAvailable) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
}
