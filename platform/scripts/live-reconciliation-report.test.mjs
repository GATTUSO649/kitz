import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { buildReport } from './migration-audit.mjs'
import { buildLiveReconciliationReport, buildMarketplaceSchemaProvenance, evidenceEnvelopeIssues, renderLiveReconciliationMarkdown, verifyLiveReconciliationChecksum } from './write-live-reconciliation-report.mjs'

const projectReference = 'qpfrobbaqblamgrbhjup'
const host = 'aws-0-eu-west-1.pooler.supabase.com'
const commitSha = 'a'.repeat(40)
const githubRunId = '42'
const targetEnvironment = 'production'
const staticAudit = await buildReport()

function checksumReport(report) {
  delete report.reportChecksum
  report.reportChecksum = createHash('sha256').update(JSON.stringify(report)).digest('hex')
  return report
}

function baseArgs(overrides = {}) {
  const checkedAt = new Date().toISOString()
  const input = {
    ledgerRows: [{ local: '20261122000001', remote: '20261122000001' }],
    databaseReport: { reportVersion: 1, checkedAt, commitSha, githubRunId, target: targetEnvironment, targetEnvironment, expectedProjectReference: projectReference, passed: true, status: 'passed' },
    internalReport: {
      reportVersion: 1,
      checkedAt,
      commitSha,
      githubRunId,
      targetEnvironment,
      expectedProjectReference: projectReference,
      readOnly: true,
      status: 'passed',
      issues: [],
      target: { projectRef: projectReference, databaseName: 'postgres', schema: 'marketplace', host },
      preflight: {
          identity: {
          database: 'postgres', role: 'markethub_preflight', host, projectReference,
          marketplaceCreate: false, marketplaceTablePrivilegeCount: 0,
          publicCreate: false, publicTablePrivilegeCount: 0,
          superuser: false, createDatabase: false, createRole: false,
          replication: false, bypassRls: false,
        },
        connectionSecurity: { tls: true, certificateAuthorized: true },
        runtimeRole: {
          rolname: 'markethub_runtime', rolsuper: false, rolcreatedb: false, rolcreaterole: false,
          rolreplication: false, rolbypassrls: false,
          marketplace_create: false, public_create: false,
          can_set_migration_role: false, can_set_schema_owner: false, can_set_postgres: false,
          marketplace_table_privilege_count: 7, public_table_privilege_count: 0,
        },
        migrationRole: {
          role_exists: true, rolsuper: false, rolcreatedb: false, rolcreaterole: false,
          rolreplication: false, rolbypassrls: false,
          marketplace_usage: true, marketplace_create: false, public_create: false,
          marketplace_table_privilege_count: 0, public_table_privilege_count: 0,
          can_set_schema_owner: true, can_set_postgres: false,
          ledger_exists: true, can_read_ledger: true, can_write_ledger: false,
        },
        schemaOwner: { role_exists: true, role_safe: true, migration_can_set: true, table_count: 39, ownership_mismatches: [] },
        schemaInventory: { tables: ['marketplace_products'], columns: [{ table: 'marketplace_products', column: 'id' }], sequences: [], functions: [] },
        rls: [{ table_name: 'marketplace_products', rls_enabled: true, force_rls: true, policies: ['products_owner'] }],
        marketplaceTableAccess: [{ table_name: 'marketplace_products', acl: ['markethub_runtime:SELECT'] }],
        marketplaceSchemaPublicPrivileges: [],
        preflightRoleEscalation: { can_set_migration_role: false, can_set_schema_owner: false, can_set_postgres: false },
        supabaseMigrationLedger: { exists: true, count: 1, latest: '20261122000001', rows: [{ version: '20261122000001', name: 'migration', statement_count: 1 }] },
      },
    },
    projectReference,
    expectedHost: host,
    migrationAuditReport: {
      reportVersion: 1, checkedAt, commitSha, githubRunId, targetEnvironment, expectedProjectReference: projectReference,
      problems: [], warnings: [], migrationSummary: staticAudit.migrationSummary,
      rootSchemaCoverage: staticAudit.rootSchemaCoverage, marketplaceSchemaInventory: staticAudit.marketplaceSchemaInventory,
    },
    manifestValidationReport: { reportVersion: 1, checkedAt, commitSha, githubRunId, targetEnvironment, expectedProjectReference: projectReference, valid: true, errors: [] },
    commit: commitSha,
    runId: githubRunId,
    targetEnvironment,
    ledgerName: 'migration-ledger.log',
    databaseReportName: 'database-preflight.json',
  }
  Object.assign(input, overrides)
  if (input.databaseReport) checksumReport(input.databaseReport)
  if (input.internalReport) checksumReport(input.internalReport)
  if (input.migrationAuditReport) checksumReport(input.migrationAuditReport)
  if (input.manifestValidationReport) checksumReport(input.manifestValidationReport)
  return input
}

test('live reconciliation passes only with matching database and ledger evidence', () => {
  const report = buildLiveReconciliationReport(baseArgs())
  assert.equal(report.liveEvidenceAvailable, true, JSON.stringify(report.checks.filter((check) => check.status !== 'passed')))
  assert.equal(report.status, 'PASSED - LIVE RECONCILIATION VERIFIED')
  assert.equal(report.dataModified, false)
  assert.equal(verifyLiveReconciliationChecksum(report), true)
  assert.deepEqual(report.ledgerSummary.appliedVersions, ['20261122000001'])
  assert.deepEqual(report.schemaInventory.tables, ['marketplace_products'])
  assert.equal(report.databaseSecurityEvidence.preflightRole.role, 'markethub_preflight')
  assert.match(renderLiveReconciliationMarkdown(report), /Evidence SHA-256:/)
})

test('live provenance distinguishes the 25 root-history gaps and seven rental tables without declaring them present', () => {
  const provenance = buildMarketplaceSchemaProvenance({
    migrationSummary: staticAudit.migrationSummary,
    rootSchemaCoverage: staticAudit.rootSchemaCoverage,
    marketplaceSchemaInventory: staticAudit.marketplaceSchemaInventory,
  })
  assert.equal(provenance.issues.length, 0)
  assert.equal(provenance.rootHistoryGapCount, 25)
  assert.equal(provenance.tables.filter((table) => table.rootSupabaseHistoryGap).length, 25)
  assert.equal(provenance.documentedRentalTables.length, 7)
  assert.ok(provenance.tables.filter((table) => table.documentedRentalHistoryGap).every((table) => table.creationMigrations.length === 1))
  assert.equal(provenance.tables.some((table) => table.source === 'unmapped'), false)
})

test('live reconciliation stays blocked when database report is missing', () => {
  const report = buildLiveReconciliationReport(baseArgs({ databaseReport: null }))
  assert.equal(report.liveEvidenceAvailable, false)
  assert.equal(report.status, 'BLOCKED - READINESS EVIDENCE INCOMPLETE')
})

test('live reconciliation stays blocked for unresolved migration ledger versions', () => {
  const report = buildLiveReconciliationReport(baseArgs({
    ledgerRows: [{ local: '20261122000001', remote: null }],
  }))
  assert.equal(report.liveEvidenceAvailable, false)
  assert.deepEqual(report.ledgerSummary.pendingVersions, ['20261122000001'])
})

test('live reconciliation rejects wrong identity, stale reports, and checksum tampering', () => {
  const mismatched = buildLiveReconciliationReport(baseArgs({
    internalReport: { ...baseArgs().internalReport, target: { projectRef: 'wrongproject00000000', databaseName: 'postgres', schema: 'marketplace', host } },
  }))
  assert.equal(mismatched.liveEvidenceAvailable, false)

  const stale = buildLiveReconciliationReport(baseArgs({
    now: Date.now(),
    databaseReport: { checkedAt: '2020-01-01T00:00:00.000Z', passed: true, status: 'passed' },
  }))
  assert.equal(stale.liveEvidenceAvailable, false)

  const valid = buildLiveReconciliationReport(baseArgs())
  assert.equal(verifyLiveReconciliationChecksum({ ...valid, projectReference: 'changed' }), false)
})

test('live reconciliation rejects cross-run evidence and direct-ledger version disagreement', () => {
  const args = baseArgs()
  const crossRun = buildLiveReconciliationReport(baseArgs({
    databaseReport: { ...args.databaseReport, githubRunId: 'other-run' },
  }))
  assert.equal(crossRun.liveEvidenceAvailable, false)
  assert.match(crossRun.checks.find((item) => item.name === 'evidence run, commit, target, and project alignment').detail, /run ID does not match/)

  const ledgerMismatch = buildLiveReconciliationReport(baseArgs({
    internalReport: {
      ...args.internalReport,
      preflight: {
        ...args.internalReport.preflight,
        supabaseMigrationLedger: { exists: true, rows: [{ version: '20261121000001' }] },
      },
    },
  }))
  assert.equal(ledgerMismatch.liveEvidenceAvailable, false)
  assert.equal(ledgerMismatch.ledgerSummary.directLedgerMatchesCli, false)
})

test('evidence envelope rejects missing, stale-version, or cross-target report metadata', () => {
  const report = checksumReport({ reportVersion: 1, commitSha, githubRunId, targetEnvironment, expectedProjectReference: projectReference })
  assert.deepEqual(evidenceEnvelopeIssues({ database: report }, { commit: commitSha, runId: githubRunId, targetEnvironment, projectReference }), [])
  const issues = evidenceEnvelopeIssues({ database: { ...report, githubRunId: '7', targetEnvironment: 'staging' } }, { commit: commitSha, runId: githubRunId, targetEnvironment, projectReference })
  assert.ok(issues.some((issue) => /run ID/.test(issue)))
  assert.ok(issues.some((issue) => /target environment/.test(issue)))
  assert.ok(evidenceEnvelopeIssues({ database: null }, { commit: commitSha, runId: githubRunId, targetEnvironment, projectReference }).some((issue) => /report is missing/.test(issue)))
})

test('migration manifest approval failure blocks overall report without falsifying live database evidence', () => {
  const report = buildLiveReconciliationReport(baseArgs({
    manifestValidationReport: { ...baseArgs().manifestValidationReport, valid: false, errors: ['approval pending'] },
  }))
  assert.equal(report.liveEvidenceAvailable, true, JSON.stringify(report.checks.filter((check) => check.status !== 'passed')))
  assert.equal(report.status, 'BLOCKED - READINESS EVIDENCE INCOMPLETE')
  assert.equal(report.checks.find((item) => item.name === 'migration manifest validation').status, 'failed')
})
