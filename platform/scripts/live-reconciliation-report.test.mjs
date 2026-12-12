import assert from 'node:assert/strict'
import test from 'node:test'
import { buildLiveReconciliationReport } from './write-live-reconciliation-report.mjs'

const projectReference = 'qpfrobbaqblamgrbhjup'

function baseArgs(overrides = {}) {
  return {
    ledgerRows: [{ local: '20261122000001', remote: '20261122000001' }],
    databaseReport: { passed: true, status: 'passed' },
    internalReport: {
      readOnly: true,
      issues: [],
      target: { projectRef: projectReference, databaseName: 'postgres', schema: 'marketplace' },
    },
    projectReference,
    commit: 'abc123',
    runId: '42',
    ledgerName: 'migration-ledger.log',
    databaseReportName: 'database-preflight.json',
    ...overrides,
  }
}

test('live reconciliation passes only with matching database and ledger evidence', () => {
  const report = buildLiveReconciliationReport(baseArgs())
  assert.equal(report.liveEvidenceAvailable, true)
  assert.equal(report.status, 'PASSED - LIVE RECONCILIATION VERIFIED')
  assert.equal(report.dataModified, false)
})

test('live reconciliation stays blocked when database report is missing', () => {
  const report = buildLiveReconciliationReport(baseArgs({ databaseReport: null }))
  assert.equal(report.liveEvidenceAvailable, false)
  assert.equal(report.status, 'BLOCKED - LIVE EVIDENCE UNAVAILABLE')
})

test('live reconciliation stays blocked for unresolved migration ledger versions', () => {
  const report = buildLiveReconciliationReport(baseArgs({
    ledgerRows: [{ local: '20261122000001', remote: null }],
  }))
  assert.equal(report.liveEvidenceAvailable, false)
  assert.deepEqual(report.ledgerSummary.pendingVersions, ['20261122000001'])
})
