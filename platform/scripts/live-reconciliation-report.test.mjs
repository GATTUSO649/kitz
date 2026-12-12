import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { buildLiveReconciliationReport, renderLiveReconciliationMarkdown, verifyLiveReconciliationChecksum } from './write-live-reconciliation-report.mjs'

const projectReference = 'qpfrobbaqblamgrbhjup'
const host = 'aws-0-eu-west-1.pooler.supabase.com'

function checksumReport(report) {
  report.reportChecksum = createHash('sha256').update(JSON.stringify(report)).digest('hex')
  return report
}

function baseArgs(overrides = {}) {
  const checkedAt = new Date().toISOString()
  const input = {
    ledgerRows: [{ local: '20261122000001', remote: '20261122000001' }],
    databaseReport: { checkedAt, passed: true, status: 'passed' },
    internalReport: {
      checkedAt,
      readOnly: true,
      status: 'passed',
      issues: [],
      target: { projectRef: projectReference, databaseName: 'postgres', schema: 'marketplace', host },
      preflight: {
        identity: {
          database: 'postgres', role: 'markethub_preflight', host,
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
        supabaseMigrationLedger: { exists: true, count: 1, latest: '20261122000001' },
      },
    },
    projectReference,
    expectedHost: host,
    migrationAuditReport: { problems: [], warnings: [] },
    manifestValidationReport: { valid: true, errors: [] },
    commit: 'abc123',
    runId: '42',
    ledgerName: 'migration-ledger.log',
    databaseReportName: 'database-preflight.json',
  }
  Object.assign(input, overrides)
  if (input.databaseReport) checksumReport(input.databaseReport)
  if (input.internalReport) checksumReport(input.internalReport)
  return input
}

test('live reconciliation passes only with matching database and ledger evidence', () => {
  const report = buildLiveReconciliationReport(baseArgs())
  assert.equal(report.liveEvidenceAvailable, true)
  assert.equal(report.status, 'PASSED - LIVE RECONCILIATION VERIFIED')
  assert.equal(report.dataModified, false)
  assert.equal(verifyLiveReconciliationChecksum(report), true)
  assert.deepEqual(report.ledgerSummary.appliedVersions, ['20261122000001'])
  assert.deepEqual(report.schemaInventory.tables, ['marketplace_products'])
  assert.equal(report.databaseSecurityEvidence.preflightRole.role, 'markethub_preflight')
  assert.match(renderLiveReconciliationMarkdown(report), /Evidence SHA-256:/)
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

test('migration manifest approval failure blocks overall report without falsifying live database evidence', () => {
  const report = buildLiveReconciliationReport(baseArgs({
    manifestValidationReport: { valid: false, errors: ['approval pending'] },
  }))
  assert.equal(report.liveEvidenceAvailable, true)
  assert.equal(report.status, 'BLOCKED - READINESS EVIDENCE INCOMPLETE')
  assert.equal(report.checks.find((item) => item.name === 'migration manifest validation').status, 'failed')
})
