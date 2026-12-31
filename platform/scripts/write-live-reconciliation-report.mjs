import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { verifyDatabaseReportChecksum } from './database-preflight.mjs'
import { parseSupabaseMigrationLedger } from './migration-audit.mjs'

function argument(name) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

async function readJson(filePath) {
  if (!filePath) return null
  try { return JSON.parse(await fs.readFile(filePath, 'utf8')) } catch { return null }
}

export function evidenceEnvelopeIssues(reports, { commit, runId, targetEnvironment, projectReference }) {
  const issues = []
  if (!/^[a-f0-9]{40}$/i.test(commit ?? '')) issues.push('workflow commit SHA is missing or malformed')
  if (!/^\d+$/.test(runId ?? '')) issues.push('workflow run ID is missing or malformed')
  if (!['staging', 'production'].includes(targetEnvironment ?? '')) issues.push('target environment is missing or unsupported')
  for (const [name, report] of Object.entries(reports)) {
    if (!report || typeof report !== 'object') {
      issues.push(`${name} report is missing`)
      continue
    }
    if (report.reportVersion !== 1) issues.push(`${name} report version is missing or unsupported`)
    if (report.commitSha !== commit) issues.push(`${name} commit SHA does not match this workflow run`)
    if (report.githubRunId !== runId) issues.push(`${name} GitHub run ID does not match this workflow run`)
    if (report.targetEnvironment !== targetEnvironment) issues.push(`${name} target environment does not match this workflow run`)
    if (report.expectedProjectReference !== projectReference) issues.push(`${name} project reference does not match the owner-confirmed target`)
    if (!/^[a-f0-9]{64}$/i.test(report.reportChecksum ?? '')
      || createHash('sha256').update(JSON.stringify(Object.fromEntries(Object.entries(report).filter(([key]) => key !== 'reportChecksum')))).digest('hex') !== report.reportChecksum) {
      issues.push(`${name} report checksum is missing or invalid`)
    }
  }
  return [...new Set(issues)]
}

export function buildMarketplaceSchemaProvenance(auditReport) {
  const inventory = auditReport?.marketplaceSchemaInventory ?? []
  const rootCoverage = auditReport?.rootSchemaCoverage ?? {}
  const rootCreatedTables = new Set((auditReport?.migrationSummary ?? []).flatMap((migration) => migration.tableCreates ?? []))
  const missingRootCreates = new Set(rootCoverage.missingRootSupabaseCreates ?? [])
  const documentedRentalTables = new Set([
    'marketplace_rental_assignments', 'marketplace_rental_invoices', 'marketplace_rental_maintenance',
    'marketplace_rental_notifications', 'marketplace_rental_payments', 'marketplace_rental_tenancies', 'marketplace_rental_units',
  ])
  const tables = inventory.map((item) => {
    const creationMigrations = item.creationMigrations ?? []
    const rootHistory = rootCreatedTables.has(item.table)
    const source = rootHistory ? 'root-supabase-history'
      : creationMigrations.length ? 'historical-drizzle-provenance-only' : 'unmapped'
    return {
      table: item.table,
      source,
      creationMigrations,
      rootSupabaseHistoryGap: missingRootCreates.has(item.table),
      documentedRentalHistoryGap: documentedRentalTables.has(item.table),
      columns: item.columns,
      primaryKey: item.primaryKey,
      foreignKeys: item.foreignKeys,
      indexes: item.indexes,
      checkConstraints: item.checkConstraints,
      uniqueConstraints: item.uniqueConstraints,
      rls: item.rowLevelSecurity,
    }
  }).sort((left, right) => left.table.localeCompare(right.table))
  const issues = []
  const rootHistoryGaps = new Set(tables.filter((table) => !rootCreatedTables.has(table.table)).map((table) => table.table))
  if (rootCoverage.expectedTables !== inventory.length) issues.push('Static schema inventory count does not match its declared table count.')
  if (rootHistoryGaps.size !== missingRootCreates.size || [...rootHistoryGaps].some((table) => !missingRootCreates.has(table))) {
    issues.push('Root Supabase history gap summary does not match the declared table provenance.')
  }
  if ((rootCoverage.missingDrizzleCreates ?? []).length) issues.push('One or more declared Marketplace tables have no current Drizzle creation provenance.')
  for (const table of tables) if (table.source === 'unmapped') issues.push(`Marketplace table ${table.table} has no declared migration source; classify it before release.`)
  for (const table of documentedRentalTables) {
    if (!tables.some((item) => item.table === table)) issues.push(`Documented rental table ${table} is absent from the current Drizzle contract inventory.`)
  }
  return { tables, rootHistoryGapCount: missingRootCreates.size, documentedRentalTables: [...documentedRentalTables].sort(), issues }
}

export function buildLiveReconciliationReport({ ledgerRows, databaseReport, internalReport, projectReference, expectedHost, migrationAuditReport, manifestValidationReport, commit, runId, targetEnvironment, ledgerName, databaseReportName, now = Date.now() }) {
  const preflight = internalReport?.preflight
  const identity = preflight?.identity
  const runtimeRole = preflight?.runtimeRole
  const migrationRole = preflight?.migrationRole
  const schemaOwner = preflight?.schemaOwner
  const schemaInventory = preflight?.schemaInventory
  const preflightRoleEscalation = preflight?.preflightRoleEscalation
  const localVersions = new Set((ledgerRows ?? []).map((row) => row.local).filter(Boolean))
  const remoteVersions = new Set((ledgerRows ?? []).map((row) => row.remote).filter(Boolean))
  const pendingVersions = [...localVersions].filter((version) => !remoteVersions.has(version)).sort()
  const remoteOnlyVersions = [...remoteVersions].filter((version) => !localVersions.has(version)).sort()
  const appliedVersions = [...localVersions].filter((version) => remoteVersions.has(version)).sort()
  const ledgerParsed = (ledgerRows ?? []).length > 0
  const cliRemoteVersions = [...new Set((ledgerRows ?? []).map((row) => row.remote).filter(Boolean))].sort()
  const databaseLedgerRows = preflight?.supabaseMigrationLedger?.rows ?? []
  const databaseRemoteVersions = [...new Set(databaseLedgerRows.map((row) => row.version).filter(Boolean))].sort()
  const databaseLedgerMatchesCli = Array.isArray(preflight?.supabaseMigrationLedger?.rows)
    && JSON.stringify(cliRemoteVersions) === JSON.stringify(databaseRemoteVersions)
  const recent = (value) => {
    const timestamp = Date.parse(value ?? '')
    return Number.isFinite(timestamp) && timestamp <= now + 5 * 60_000 && now - timestamp <= 24 * 60 * 60_000
  }
  const envelopeIssues = evidenceEnvelopeIssues({ databasePreflight: databaseReport, internalDatabase: internalReport, migrationAudit: migrationAuditReport, manifestValidation: manifestValidationReport }, {
    commit, runId, targetEnvironment, projectReference,
  })
  for (const [name, report] of Object.entries({ databasePreflight: databaseReport, internalDatabase: internalReport, migrationAudit: migrationAuditReport, manifestValidation: manifestValidationReport })) {
    if (report && !recent(report.checkedAt)) envelopeIssues.push(`${name} report is stale or has an invalid timestamp`)
  }
  const sameEvidenceRun = envelopeIssues.length === 0
  const check = (name, passed, verified, detail) => ({ name, status: passed ? 'passed' : verified ? 'failed' : 'not_verified', detail })
  const targetMatched = /^[a-z0-9]{20}$/i.test(projectReference ?? '')
    && internalReport?.target?.projectRef === projectReference
    && internalReport?.target?.databaseName === 'postgres'
    && internalReport?.target?.schema === 'marketplace'
    && internalReport?.target?.host === expectedHost
    && identity?.database === 'postgres'
    && identity?.role === 'markethub_preflight'
    && identity?.host?.toLowerCase() === expectedHost?.toLowerCase()
  const databaseReportPassed = databaseReport?.passed === true && databaseReport?.status === 'passed'
    && verifyDatabaseReportChecksum(databaseReport)
  const internalPassed = internalReport?.readOnly === true && internalReport?.status === 'passed'
    && Array.isArray(internalReport?.issues) && internalReport.issues.length === 0
    && verifyDatabaseReportChecksum(internalReport)
  const publicAclClear = Array.isArray(preflight?.marketplaceTableAccess)
    && preflight.marketplaceTableAccess.every((table) => !(table.acl ?? []).some((grant) => grant.startsWith('PUBLIC:')))
    && Array.isArray(preflight?.marketplaceSchemaPublicPrivileges)
    && preflight.marketplaceSchemaPublicPrivileges.length === 0
  const preflightRoleSafe = identity?.role === 'markethub_preflight'
    && identity?.marketplaceCreate === false && identity?.publicCreate === false
    && Number(identity?.marketplaceTablePrivilegeCount) === 0
    && preflightRoleEscalation?.can_set_migration_role === false
    && preflightRoleEscalation?.can_set_schema_owner === false
    && preflightRoleEscalation?.can_set_postgres === false
    && identity?.publicTablePrivilegeCount === 0 && identity?.superuser === false
    && identity?.createDatabase === false && identity?.createRole === false
    && identity?.replication === false && identity?.bypassRls === false
  const runtimeRoleSafe = runtimeRole?.rolname === 'markethub_runtime'
    && !runtimeRole.rolsuper && !runtimeRole.rolcreatedb && !runtimeRole.rolcreaterole
    && !runtimeRole.rolreplication && !runtimeRole.rolbypassrls
    && !runtimeRole.marketplace_create && !runtimeRole.public_create
    && runtimeRole.can_set_migration_role === false && runtimeRole.can_set_schema_owner === false
    && runtimeRole.can_set_postgres === false
    && Number(runtimeRole.marketplace_table_privilege_count) >= 0
    && Number(runtimeRole.public_table_privilege_count) === 0
  const migrationRoleSafe = migrationRole?.role_exists === true
    && !migrationRole.rolsuper && !migrationRole.rolcreatedb && !migrationRole.rolcreaterole
    && !migrationRole.rolreplication && !migrationRole.rolbypassrls
    && !migrationRole.marketplace_create && !migrationRole.public_create
    && migrationRole.can_set_postgres === false
    && Number(migrationRole.marketplace_table_privilege_count) === 0
    && Number(migrationRole.public_table_privilege_count) === 0
    && migrationRole.can_set_schema_owner === true
    && migrationRole.ledger_exists === true && migrationRole.can_read_ledger === true
    && migrationRole.can_write_ledger === false
  const schemaOwnerSafe = schemaOwner?.role_exists === true && schemaOwner.role_safe === true
    && schemaOwner.migration_can_set === true && Number(schemaOwner.table_count) === 41
    && (schemaOwner.ownership_mismatches ?? []).length === 0
  const inventoryComplete = Array.isArray(schemaInventory?.tables) && schemaInventory.tables.length > 0
    && Array.isArray(schemaInventory?.columns) && schemaInventory.columns.length > 0
    && Array.isArray(schemaInventory?.sequences) && Array.isArray(schemaInventory?.functions)
  const rlsVerified = Array.isArray(preflight?.rls) && preflight.rls.length > 0
    && preflight.rls.every((table) => typeof table.rls_enabled === 'boolean'
      && typeof table.force_rls === 'boolean' && Array.isArray(table.policies))
  const databaseFresh = recent(databaseReport?.checkedAt) && recent(internalReport?.checkedAt)
  const ledgerConsistent = ledgerParsed && pendingVersions.length === 0 && remoteOnlyVersions.length === 0
    && preflight?.supabaseMigrationLedger?.exists === true && databaseLedgerMatchesCli
  const databaseEvidencePassed = databaseReportPassed && internalPassed && databaseFresh
  const schemaProvenance = buildMarketplaceSchemaProvenance(migrationAuditReport)
  const checks = [
    check('project, database, schema, and host identity', targetMatched, Boolean(internalReport?.target && identity), `expected project=${projectReference || 'unconfigured'}, database=postgres, schema=marketplace, host=${expectedHost || 'unconfigured'}; observed role=${identity?.role || 'unavailable'}`),
    check('read-only database preflight', databaseEvidencePassed, Boolean(databaseReport && internalReport), 'Requires fresh public and internal reports with status passed and zero issues.'),
    check('TLS certificate verification', preflight?.connectionSecurity?.tls === true && preflight?.connectionSecurity?.certificateAuthorized === true, Boolean(preflight?.connectionSecurity), 'Requires a connected TLS socket with an authorized certificate.'),
    check('preflight role privileges', preflightRoleSafe, Boolean(identity), 'Requires markethub_preflight without schema creation, table DML, elevated role flags, or BYPASSRLS.'),
    check('runtime role privileges', runtimeRoleSafe, Boolean(runtimeRole), 'Requires a non-elevated runtime role with no schema CREATE or Kitz public-schema DML.'),
    check('migrator role privileges', migrationRoleSafe, Boolean(migrationRole), 'Requires a non-elevated migrator with no application DML, read-only ledger access, and SET-only owner access.'),
    check('schema-owner privileges', schemaOwnerSafe, Boolean(schemaOwner), 'Requires a safe non-login owner of all 41 Marketplace application tables and migrator SET access.'),
    check('Marketplace schema inventory', inventoryComplete, Boolean(schemaInventory), 'Requires catalog results for tables, columns, sequences, and functions.'),
    check('RLS enabled, forced status, and policies', rlsVerified, Array.isArray(preflight?.rls), 'Requires live RLS, FORCE RLS, and policy catalog rows for Marketplace tables.'),
    check('unexpected PUBLIC grants', publicAclClear, Array.isArray(preflight?.marketplaceTableAccess) && Array.isArray(preflight?.marketplaceSchemaPublicPrivileges), 'Requires no PUBLIC privileges on Marketplace tables or schema.'),
    check('migration ledger consistency', ledgerConsistent, ledgerParsed && preflight?.supabaseMigrationLedger?.exists === true, `parsed rows=${ledgerRows?.length ?? 0}; local-only=${pendingVersions.join(',') || 'none'}; remote-only=${remoteOnlyVersions.join(',') || 'none'}`),
    check('evidence run, commit, target, and project alignment', sameEvidenceRun, Boolean(databaseReport && internalReport && migrationAuditReport && manifestValidationReport), sameEvidenceRun ? 'All required reports belong to this workflow run and owner-confirmed project.' : envelopeIssues.join('; ')),
    check('migration audit', Array.isArray(migrationAuditReport?.problems) && migrationAuditReport.problems.length === 0, Boolean(migrationAuditReport), 'Requires a completed migration audit with no problems.'),
    check('Marketplace source provenance', schemaProvenance.issues.length === 0, Boolean(migrationAuditReport?.marketplaceSchemaInventory), schemaProvenance.issues.join(' ') || 'All 41 tables have explicit root Supabase or historical Drizzle provenance.'),
    check('migration manifest validation', manifestValidationReport?.valid === true && Array.isArray(manifestValidationReport.errors) && manifestValidationReport.errors.length === 0, Boolean(manifestValidationReport), 'Requires a valid manifest and durable approval registry.'),
  ]
  const failedChecks = checks.filter((item) => item.status === 'failed')
  const unresolvedChecks = checks.filter((item) => item.status !== 'passed')
  const liveCheckNames = new Set([
    'project, database, schema, and host identity', 'read-only database preflight', 'TLS certificate verification',
    'preflight role privileges', 'runtime role privileges', 'migrator role privileges', 'schema-owner privileges',
    'Marketplace schema inventory', 'RLS enabled, forced status, and policies', 'unexpected PUBLIC grants', 'migration ledger consistency',
    'evidence run, commit, target, and project alignment',
  ])
  const liveEvidenceAvailable = checks.filter((item) => liveCheckNames.has(item.name)).every((item) => item.status === 'passed')

  const report = {
    version: 1,
    reportVersion: 1,
    reportDateUtc: new Date().toISOString(),
    commitSha: commit,
    githubRunId: runId,
    targetEnvironment,
    status: checks.every((item) => item.status === 'passed') ? 'PASSED - LIVE RECONCILIATION VERIFIED' : 'BLOCKED - READINESS EVIDENCE INCOMPLETE',
    readOnly: true,
    liveEvidenceAvailable,
    dataModified: false,
    migrationsExecuted: false,
    migrationsMarkedApproved: false,
    migrationsMarkedApplied: false,
    projectReference: /^[a-z0-9]{20}$/i.test(projectReference ?? '') ? projectReference : null,
    expectedProjectReference: /^[a-z0-9]{20}$/i.test(projectReference ?? '') ? projectReference : null,
    targetHost: expectedHost ?? null,
    targetDatabase: 'postgres',
    targetSchema: 'marketplace',
    roleUsed: 'markethub_preflight',
    databaseIdentity: internalReport?.target ?? null,
    ledgerSummary: {
      parsedRows: ledgerRows.length,
      localVersions: [...localVersions].sort(),
      remoteVersions: [...remoteVersions].sort(),
      appliedVersions,
      pendingVersions,
      remoteOnlyVersions,
      cliRemoteVersions,
      databaseRemoteVersions,
      directLedgerMatchesCli: databaseLedgerMatchesCli,
      localChecksumProvenance: migrationAuditReport?.marketplaceSchemaInventory?.map((table) => ({
        table: table.table,
        creationMigrations: table.creationMigrations,
      })) ?? [],
      remoteSqlChecksum: 'not-provided-by-supabase-migration-ledger',
    },
    schemaInventory: schemaInventory ?? null,
    schemaProvenance,
    databaseSecurityEvidence: preflight ? {
      connectionSecurity: preflight.connectionSecurity ?? null,
      preflightRole: identity ?? null,
      runtimeRole: runtimeRole ?? null,
      migrationRole: migrationRole ?? null,
      schemaOwner: schemaOwner ?? null,
      marketplaceTableAccess: preflight.marketplaceTableAccess ?? null,
      marketplaceSchemaPublicPrivileges: preflight.marketplaceSchemaPublicPrivileges ?? null,
      rlsPolicies: preflight.rls ?? null,
      supabaseRoles: preflight.supabaseRoles ?? null,
      migrationLedger: preflight.supabaseMigrationLedger ?? null,
    } : null,
    checks,
    failedChecks,
    unresolvedLiveEvidence: unresolvedChecks.map((item) => item.name),
    evidenceReferences: { commit, githubRunId: runId, ledger: ledgerName, databasePreflightReport: databaseReportName },
  }

  report.reportChecksum = createHash('sha256').update(JSON.stringify(report)).digest('hex')
  return report
}

export function verifyLiveReconciliationChecksum(report) {
  if (!/^[a-f0-9]{64}$/i.test(report?.reportChecksum ?? '')) return false
  const { reportChecksum, ...payload } = report
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex') === reportChecksum
}

export function renderLiveReconciliationMarkdown(report) {
  const lines = [
    '# MarketHub Live Reconciliation',
    '',
    `- Status: ${report.status}`,
    `- Live evidence available: ${report.liveEvidenceAvailable}`,
    `- Verification timestamp (UTC): ${report.reportDateUtc}`,
    `- Project: ${report.projectReference ?? 'unverified'}`,
    `- Database/schema: ${report.targetDatabase}/${report.targetSchema}`,
    `- Host: ${report.targetHost ?? 'unverified'}`,
    `- Read-only role: ${report.roleUsed}`,
    `- Evidence SHA-256: ${report.reportChecksum}`,
    '',
    '| Check | Status | Detail |',
    '|---|---|---|',
    ...report.checks.map((item) => `| ${item.name} | ${item.status} | ${item.detail.replaceAll('|', '\\|')} |`),
    '',
    'This report is read-only evidence. It does not execute migrations or approve migration records.',
  ]
  return `${lines.join('\n')}\n`
}

async function main() {
  const ledgerPath = argument('--ledger')
  const databaseReportPath = argument('--database-preflight')
  const internalReportPath = argument('--internal-report')
  const outputPath = argument('--output')
  const markdownPath = argument('--markdown')
  const projectReference = (argument('--project-ref') || process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF || '').trim().toLowerCase()
  const expectedHost = (argument('--host') || process.env.MARKETPLACE_DATABASE_HOST || '').trim().toLowerCase()
  const commit = (argument('--commit') || process.env.GITHUB_SHA || 'local').trim()
  const runId = (argument('--run-id') || process.env.GITHUB_RUN_ID || 'local').trim()
  const targetEnvironment = (argument('--target') || process.env.MARKETHUB_TARGET || 'unknown').trim().toLowerCase()

  if (!outputPath) throw new Error('Provide --output.')

  const ledgerText = ledgerPath ? await fs.readFile(ledgerPath, 'utf8').catch(() => '') : ''
  const ledgerRows = parseSupabaseMigrationLedger(ledgerText)
  const databaseReport = await readJson(databaseReportPath)
  const internalReport = await readJson(internalReportPath)
  const migrationAuditReport = await readJson(argument('--migration-audit'))
  const manifestValidationReport = await readJson(argument('--manifest-validation'))
  const report = buildLiveReconciliationReport({
    ledgerRows,
    databaseReport,
    internalReport,
    migrationAuditReport,
    manifestValidationReport,
    projectReference,
    expectedHost,
    commit,
    runId,
    targetEnvironment,
    ledgerName: ledgerPath ? path.basename(ledgerPath) : null,
    databaseReportName: databaseReportPath ? path.basename(databaseReportPath) : null,
  })

  await fs.mkdir(path.dirname(outputPath), { recursive: true })
  await fs.writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 })
  const markdownOutput = markdownPath || path.join(path.dirname(outputPath), 'live-reconciliation.md')
  await fs.writeFile(markdownOutput, renderLiveReconciliationMarkdown(report), { mode: 0o600 })
  process.stdout.write(`Live reconciliation report: ${report.status}\n`)
  process.stdout.write(`Report: ${outputPath}\n`)
  process.stdout.write(`Human-readable report: ${markdownOutput}\n`)
  if (report.status !== 'PASSED - LIVE RECONCILIATION VERIFIED') process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
}
