import assert from 'node:assert/strict'
import { generateKeyPairSync, sign as signApproval } from 'node:crypto'
import { test } from 'node:test'
import { validateApprovalRegistry } from './marketplace-approval-registry.mjs'

const approvalKeys = generateKeyPairSync('ed25519')
const approvalPublicKey = approvalKeys.publicKey.export({ type: 'spki', format: 'pem' }).toString()
const projectReference = 'abcdefghijklmnopqrst'
const reviewerAllowlist = ['reviewer@example.com']
const permissionMigrationId = '20261208120000'
const permissionRecordId = '550e8400-e29b-41d4-a716-446655440000'
const permissionSql = 'GRANT SELECT ON TABLE marketplace.marketplace_rental_units TO markethub_runtime;\n'

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
  return JSON.stringify(value)
}

function signRecord(record) {
  return signApproval(null, Buffer.from(canonicalJson(record)), approvalKeys.privateKey).toString('base64')
}

function manifestEntry({
  id = permissionMigrationId,
  checksum = 'A'.repeat(64),
  executionStatus = 'applied',
  approvalStatus = 'approved',
  approvalReference = permissionRecordId,
  destructiveStatus = 'approved',
  destructiveReference = permissionRecordId,
  sql = permissionSql,
  file = `supabase/migrations/${permissionMigrationId}_test.sql`,
} = {}) {
  return {
    id,
    sha256: checksum,
    executionStatus,
    executionEvidence: executionStatus === 'applied' ? 'verified-execution-artifact:run-123' : null,
    approvalStatus,
    approvalReference,
    destructiveApproval: { status: destructiveStatus, reference: destructiveReference },
    file,
    sql,
  }
}

function approvedRecord({
  migrationId = permissionMigrationId,
  checksum = 'A'.repeat(64),
  project = projectReference,
  reviewerEmail = 'reviewer@example.com',
  reviewerId = 42,
  approvalType = 'permission_change',
  recordId = permissionRecordId,
  evidenceReference = 'CHANGE-2026-1234',
  scope = { operations: ['grant_select'], affectedTables: ['marketplace_rental_units'] },
} = {}) {
  const record = {
    requestKey: `${migrationId}:${approvalType}`,
    approvalRecordId: recordId,
    migrationId,
    checksum,
    projectReference: project,
    targetSchema: 'marketplace',
    reviewer: { id: reviewerId, email: reviewerEmail },
    approvedAt: '2026-12-10T12:00:00.000Z',
    rejectedAt: null,
    approvalType,
    scope,
    decision: 'approved',
    evidenceReference,
  }
  return { ...record, signature: signRecord(record) }
}

function validate(entries, approvals) {
  return validateApprovalRegistry({ version: 1, approvals }, entries, {
    projectReference,
    authorizedReviewerEmails: reviewerAllowlist,
    approvalPublicKey,
    requiredApprovalRequests: [],
  })
}

test('rejects a manifest approval with no registry record', () => {
  const errors = validate([manifestEntry()], [])
  assert.ok(errors.some((error) => /no matching durable approval record/.test(error)))
})

test('accepts a signed, authorized approval matching checksum, project, type, scope, and applied status', () => {
  assert.deepEqual(validate([manifestEntry()], [approvedRecord()]), [])
})

test('rejects an incorrect approval checksum', () => {
  const record = approvedRecord({ checksum: 'B'.repeat(64) })
  assert.ok(validate([manifestEntry()], [record]).some((error) => /checksum does not match/.test(error)))
})

test('rejects a reviewer outside the authorized allowlist', () => {
  const record = approvedRecord({ reviewerEmail: 'not-authorized@example.com' })
  assert.ok(validate([manifestEntry()], [record]).some((error) => /authorized Marketplace migration approver/.test(error)))
})

test('rejects an approval for a different production project', () => {
  const record = approvedRecord({ project: 'zyxwvutsrqponmlkjihg' })
  assert.ok(validate([manifestEntry()], [record]).some((error) => /project reference does not match/.test(error)))
})

test('rejects a permission approval whose scope omits the SQL grant', () => {
  const record = approvedRecord({ scope: { operations: [], affectedTables: ['marketplace_rental_units'] } })
  assert.ok(validate([manifestEntry()], [record]).some((error) => /scope does not cover SQL/.test(error)))
})

test('rejects missing separate permission approval in the manifest', () => {
  const entry = manifestEntry({ destructiveStatus: 'pending', destructiveReference: null })
  assert.ok(validate([entry], [approvedRecord()]).some((error) => /missing the matching separate destructive/.test(error)))
})

test('accepts a correctly scoped retrospective approval for an applied lifecycle migration', () => {
  const id = '20261122000001'
  const recordId = '550e8400-e29b-41d4-a716-446655440011'
  const sql = `ALTER TABLE marketplace.marketplace_shop_rental_application DROP CONSTRAINT IF EXISTS marketplace_shop_rental_application_status_ck;
UPDATE marketplace.marketplace_shop_rental_application SET status = 'submitted' WHERE status = 'pending';
UPDATE marketplace.marketplace_shop_rental_application SET status = 'rejected' WHERE status = 'declined';
ALTER TABLE marketplace.marketplace_shop_rental_application ADD CONSTRAINT marketplace_shop_rental_application_status_ck CHECK (status IN ('submitted', 'rejected'));`
  const scope = { operations: ['add_constraint', 'data_update', 'drop_constraint'], affectedTables: ['marketplace_shop_rental_application'] }
  const checksum = 'C'.repeat(64)
  const entry = manifestEntry({ id, checksum, approvalReference: recordId, destructiveReference: recordId, sql, file: `supabase/migrations/${id}_lifecycle.sql` })
  const record = approvedRecord({ migrationId: id, checksum, approvalType: 'retrospective', recordId, scope })
  assert.deepEqual(validate([entry], [record]), [])
})

test('rejects retrospective approval for a migration not recorded as applied', () => {
  const entry = manifestEntry({ executionStatus: 'pending' })
  const record = approvedRecord({ approvalType: 'retrospective' })
  assert.ok(validate([entry], [record]).some((error) => /only valid for an already-applied migration/.test(error)))
})

test('rejects duplicate approval record IDs', () => {
  const record = approvedRecord()
  const duplicate = { ...approvedRecord({ migrationId: '20261210180000' }), approvalRecordId: record.approvalRecordId }
  assert.ok(validate([manifestEntry()], [record, duplicate]).some((error) => /Duplicate approval record ID/.test(error)))
})

test('rejects fabricated approval IDs, evidence, and invalid signatures', () => {
  const record = approvedRecord({ recordId: 'placeholder', evidenceReference: 'test' })
  record.signature = '0'.repeat(64)
  const errors = validate([manifestEntry()], [record])
  assert.ok(errors.some((error) => /genuine UUIDv4/.test(error)))
  assert.ok(errors.some((error) => /non-placeholder evidence/.test(error)))
  assert.ok(errors.some((error) => /signature is missing or invalid/.test(error)))
})

test('rejects approved records when reviewer allowlist is empty', () => {
  const record = approvedRecord()
  const errors = validateApprovalRegistry({ version: 1, approvals: [record] }, [manifestEntry()], {
    projectReference,
    authorizedReviewerEmails: [],
    approvalPublicKey,
  })
  assert.ok(errors.some((error) => /authorized Marketplace migration approver/.test(error)))
})

test('records a signed rejection without satisfying manifest approval', () => {
  const record = approvedRecord({ recordId: '550e8400-e29b-41d4-a716-446655440099' })
  record.decision = 'rejected'
  record.approvedAt = null
  record.rejectedAt = '2026-12-10T13:00:00.000Z'
  record.signature = signRecord(Object.fromEntries(Object.entries(record).filter(([key]) => key !== 'signature')))
  const entry = manifestEntry({ approvalStatus: 'pending', approvalReference: null, destructiveStatus: 'pending', destructiveReference: null })
  const errors = validate([entry], [record])
  assert.ok(!errors.some((error) => /approved migration/.test(error)))
  assert.ok(!errors.some((error) => /no matching durable approval record/.test(error)))
})

test('requires all three production approval requests in the registry', () => {
  const entries = [
    manifestEntry({ id: '20261122000001', checksum: 'B'.repeat(64), approvalStatus: 'pending', approvalReference: null, destructiveStatus: 'pending', destructiveReference: null, file: 'supabase/migrations/20261122000001_lifecycle.sql' }),
    manifestEntry({ id: '20261208120000', checksum: 'C'.repeat(64), approvalStatus: 'pending', approvalReference: null, destructiveStatus: 'pending', destructiveReference: null, file: 'supabase/migrations/20261208120000_rental_grants.sql' }),
    manifestEntry({ id: '20261210180000', checksum: 'D'.repeat(64), approvalStatus: 'pending', approvalReference: null, destructiveStatus: 'pending', destructiveReference: null, file: 'supabase/migrations/20261210180000_runtime_access.sql' }),
  ]
  const errors = validateApprovalRegistry({ version: 1, approvals: [] }, entries, {
    projectReference,
    authorizedReviewerEmails: reviewerAllowlist,
    approvalPublicKey,
  })
  assert.equal(errors.filter((error) => /Approval request .* is missing from the registry/.test(error)).length, 3)
})