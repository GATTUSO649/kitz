import { createPublicKey, verify as verifySignature } from 'node:crypto'
import { inspectMigration } from './migration-audit.mjs'

const approvalIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const projectReferencePattern = /^[a-z0-9]{20}$/i
const placeholderPattern = /placeholder|todo|pending|unknown|example|sample|fake|test-only/i

function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

export function verifyApprovalRecordSignature(record, approvalPublicKey) {
  if (typeof record?.signature !== 'string') return false
  if (typeof approvalPublicKey !== 'string' || !approvalPublicKey.includes('PUBLIC KEY')) return false
  try {
    const { signature: _signature, ...unsignedRecord } = record
    return verifySignature(
      null,
      Buffer.from(canonicalJson(unsignedRecord)),
      createPublicKey(approvalPublicKey.replaceAll('\\n', '\n')),
      Buffer.from(record.signature, 'base64'),
    )
  } catch {
    return false
  }
}

function sqlScope(filename, sql) {
  const operations = new Set()
  const audit = inspectMigration(filename, sql)
  const tables = new Set(audit.targets
    .filter(({ schema, name }) => schema === 'marketplace' && name.startsWith('marketplace_'))
    .map(({ name }) => name))

  for (const statement of sql.replace(/--[^\r\n]*/g, ' ').split(';').map((part) => part.trim()).filter(Boolean)) {
    if (/^ALTER\s+TABLE\b[\s\S]*\bDROP\s+CONSTRAINT\b/i.test(statement)) operations.add('drop_constraint')
    if (/^ALTER\s+TABLE\b[\s\S]*\bADD\s+CONSTRAINT\b/i.test(statement)) operations.add('add_constraint')
    if (/^UPDATE\b/i.test(statement)) operations.add('data_update')
    if (/^GRANT\b/i.test(statement)) {
      const upper = statement.toUpperCase()
      for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'USAGE', 'CREATE']) {
        if (new RegExp(`\\b${privilege}\\b`).test(upper)) operations.add(`grant_${privilege.toLowerCase()}`)
      }
    }
    if (/^REVOKE\b/i.test(statement)) operations.add('revoke')
  }
  return { operations: [...operations].sort(), affectedTables: [...tables].sort() }
}

export function validateApprovalRegistry(registry, manifestEntries, {
  projectReference,
  authorizedReviewerEmails = [],
  approvalPublicKey,
  requiredApprovalRequests = [
    ['20261122000001', 'retrospective'],
    ['20261208120000', 'permission_change'],
    ['20261210180000', 'permission_change'],
  ],
} = {}) {
  const errors = []
  if (registry?.version !== 1 || !Array.isArray(registry.approvals)) {
    return ['Approval registry must have version 1 and an approvals array.']
  }

  const approvalsById = new Map()
  const approvalsByMigration = new Map()
  const seenApprovalRecordIds = new Set()
  const seenRequestKeys = new Set()
  const allowedReviewers = new Set(authorizedReviewerEmails.map((email) => String(email).trim().toLowerCase()).filter(Boolean))
  for (const [index, record] of registry.approvals.entries()) {
    const label = `Approval record ${index + 1}`
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      errors.push(`${label} must be an object.`)
      continue
    }
    if (!['pending', 'approved', 'rejected'].includes(record.decision)) {
      errors.push(`${label} decision must be pending, approved, or rejected.`)
      continue
    }
    if (typeof record.requestKey !== 'string' || seenRequestKeys.has(record.requestKey)) {
      errors.push(`${label} requestKey is missing or duplicated.`)
    } else {
      seenRequestKeys.add(record.requestKey)
    }
    if (record.decision !== 'pending') {
      if (typeof record.approvalRecordId !== 'string' || !approvalIdPattern.test(record.approvalRecordId)) {
        errors.push(`${label} requires a genuine UUIDv4 approvalRecordId.`)
      } else if (seenApprovalRecordIds.has(record.approvalRecordId)) {
        errors.push(`Duplicate approval record ID ${record.approvalRecordId}.`)
      } else {
        seenApprovalRecordIds.add(record.approvalRecordId)
        if (record.decision === 'approved') approvalsById.set(record.approvalRecordId, record)
      }
      if (approvalsByMigration.has(record.migrationId)) errors.push(`${label} duplicates an approval for migration ${record.migrationId}.`)
      else approvalsByMigration.set(record.migrationId, record)
    }
    const manifestEntry = manifestEntries.find((entry) => entry?.id === record.migrationId)
    if (!manifestEntry) {
      errors.push(`${label} references an unregistered migration ${record.migrationId}.`)
      continue
    }
    if (typeof record.checksum !== 'string' || record.checksum.toLowerCase() !== manifestEntry.sha256?.toLowerCase()) {
      errors.push(`${label} checksum does not match migration ${record.migrationId}.`)
    }
    const expectedApprovalType = record.migrationId === '20261122000001'
      ? 'retrospective'
      : record.migrationId === '20261208120000' || record.migrationId === '20261210180000'
        ? 'permission_change'
        : 'standard'
    if (record.approvalType !== expectedApprovalType) errors.push(`${label} approvalType must be ${expectedApprovalType}.`)
    if (record.requestKey !== `${record.migrationId}:${expectedApprovalType}`) errors.push(`${label} requestKey does not match its migration and approvalType.`)
    if (record.targetSchema !== 'marketplace') errors.push(`${label} target schema must be marketplace.`)

    let sql = ''
    try { sql = manifestEntry.sql ?? '' } catch { sql = '' }
    if (!sql) {
      errors.push(`${label} cannot be checked against migration SQL.`)
      continue
    }
    const expectedScope = sqlScope(manifestEntry.file.split('/').at(-1), sql)
    const approvedOperations = new Set(record.scope?.operations ?? [])
    const approvedTables = new Set(record.scope?.affectedTables ?? [])
    const missingOperations = expectedScope.operations.filter((operation) => !approvedOperations.has(operation))
    const missingTables = expectedScope.affectedTables.filter((table) => !approvedTables.has(table))
    const extraOperations = [...approvedOperations].filter((operation) => !expectedScope.operations.includes(operation))
    const extraTables = [...approvedTables].filter((table) => !expectedScope.affectedTables.includes(table))
    if (missingOperations.length || missingTables.length || extraOperations.length || extraTables.length) {
      errors.push(`${label} scope does not cover SQL operations/tables; missing operations: ${missingOperations.join(', ') || 'none'}; missing tables: ${missingTables.join(', ') || 'none'}.`)
    }
    const requiresSeparateApproval = expectedScope.operations.some((operation) => ['drop_constraint', 'data_update', 'grant_usage', 'grant_select', 'grant_insert', 'grant_update', 'grant_delete', 'revoke'].includes(operation))

    if (record.decision === 'pending') {
      if (record.approvalRecordId !== null || record.reviewer !== null || record.approvedAt !== null || record.evidenceReference !== null || record.projectReference !== null) {
        errors.push(`${label} pending request must not contain fabricated approval metadata.`)
      }
      if (manifestEntry.approvalStatus === 'approved' || manifestEntry.approvalReference) {
        errors.push(`${label} is pending but the manifest claims approval.`)
      }
      continue
    }
    if (record.decision === 'rejected') {
      const reviewerEmail = typeof record.reviewer?.email === 'string' ? record.reviewer.email.trim().toLowerCase() : ''
      if (!reviewerEmail || !Number.isInteger(record.reviewer?.id) || record.reviewer.id <= 0 || !allowedReviewers.has(reviewerEmail)) {
        errors.push(`${label} reviewer must be an authorized Marketplace migration approver.`)
      }
      if (!projectReferencePattern.test(projectReference ?? '') || record.projectReference !== projectReference) {
        errors.push(`${label} project reference does not match the independently owner-confirmed production project.`)
      }
      if (record.approvedAt !== null || typeof record.rejectedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(record.rejectedAt) || !Number.isFinite(Date.parse(record.rejectedAt))) {
        errors.push(`${label} rejected decision requires rejectedAt and must not contain approvedAt.`)
      }
      if (typeof record.evidenceReference !== 'string' || record.evidenceReference.trim().length < 6 || placeholderPattern.test(record.evidenceReference)) {
        errors.push(`${label} requires a non-placeholder evidence reference.`)
      }
      if (!verifyApprovalRecordSignature(record, approvalPublicKey)) {
        errors.push(`${label} signature is missing or invalid; rejection provenance cannot be verified.`)
      }
      if (manifestEntry.approvalStatus === 'approved' || manifestEntry.approvalReference) {
        errors.push(`${label} is rejected but the manifest claims approval.`)
      }
      continue
    }
    if (manifestEntry.executionStatus === 'applied' && record.approvalType !== 'retrospective' && record.migrationId === '20261122000001') {
      errors.push(`${label} must identify the already-applied lifecycle migration as retrospective.`)
    }
    if (record.approvalType === 'retrospective' && manifestEntry.executionStatus !== 'applied') {
      errors.push(`${label} retrospective approval is only valid for an already-applied migration.`)
    }
    const reviewerEmail = typeof record.reviewer?.email === 'string' ? record.reviewer.email.trim().toLowerCase() : ''
    if (!reviewerEmail || !Number.isInteger(record.reviewer?.id) || record.reviewer.id <= 0 || !allowedReviewers.has(reviewerEmail)) {
      errors.push(`${label} reviewer must be an authorized Marketplace migration approver.`)
    }
    if (!projectReferencePattern.test(projectReference ?? '') || record.projectReference !== projectReference) {
      errors.push(`${label} project reference does not match the independently owner-confirmed production project.`)
    }
    if (typeof record.approvedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(record.approvedAt) || !Number.isFinite(Date.parse(record.approvedAt))) {
      errors.push(`${label} requires an ISO 8601 UTC approval timestamp.`)
    }
    if (record.rejectedAt !== null) errors.push(`${label} approved decision must not contain rejectedAt.`)
    if (typeof record.evidenceReference !== 'string' || record.evidenceReference.trim().length < 6 || placeholderPattern.test(record.evidenceReference)) {
      errors.push(`${label} requires a non-placeholder evidence reference.`)
    }
    if (!verifyApprovalRecordSignature(record, approvalPublicKey)) {
      errors.push(`${label} signature is missing or invalid; approval provenance cannot be verified.`)
    }
    if (manifestEntry.approvalReference !== record.approvalRecordId) {
      errors.push(`${label} approvalRecordId does not match the manifest approvalReference.`)
    }
    if (requiresSeparateApproval && (manifestEntry.destructiveApproval?.status !== 'approved'
      || manifestEntry.destructiveApproval?.reference !== record.approvalRecordId)) {
      errors.push(`${label} is missing the matching separate destructive/data/permission approval reference in the manifest.`)
    }
  }

  const manifestIds = new Set(manifestEntries.map((entry) => entry?.id).filter(Boolean))
  for (const [migrationId, approvalType] of requiredApprovalRequests) {
    if (manifestIds.has(migrationId)
      && !registry.approvals.some((record) => record?.migrationId === migrationId && record?.approvalType === approvalType)) {
      errors.push(`Approval request ${migrationId}:${approvalType} is missing from the registry.`)
    }
  }

  for (const entry of manifestEntries) {
    if (entry?.approvalStatus !== 'approved') continue
    const record = approvalsById.get(entry.approvalReference)
    if (!record || record.migrationId !== entry.id) errors.push(`Manifest migration ${entry.id} has no matching durable approval record.`)
  }
  return [...new Set(errors)]
}