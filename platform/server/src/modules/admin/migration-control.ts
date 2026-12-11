import { createHash, createPrivateKey, randomBytes, randomUUID, sign as signApproval, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { eq } from 'drizzle-orm'
import { Router } from 'express'
import { z } from 'zod'
import { database } from '../../database/connection.js'
import { marketplaceAuditLogs, marketplaceSettings } from '../../database/schema.js'
import { requireMarketplacePermission, type MarketplaceAdminSession } from './marketplace-auth.js'

export const migrationControlRouter = Router()

const stateKey = 'marketplace_migration_control_v1'
const approvalTtlMs = 30 * 60_000
const challengeTtlMs = 10 * 60_000

export function migrationControlPaths(moduleUrl: string = import.meta.url) {
  const scriptDir = path.dirname(fileURLToPath(moduleUrl))
  const platformDir = path.resolve(scriptDir, '..', '..', '..', '..')
  const repositoryDir = path.resolve(platformDir, '..')
  return {
    platformDir,
    repositoryDir,
    migrationsDir: path.join(repositoryDir, 'supabase', 'migrations'),
    manifestPath: path.join(platformDir, 'migrations', 'marketplace-manifest.json'),
    defaultReconciliationPath: path.join(repositoryDir, 'docs', 'MARKETHUB_LIVE_RECONCILIATION_BLOCKED.json'),
  }
}

export function migrationAffectedTables(sql: string) {
  return [...new Set([...sql.matchAll(/"?marketplace"?\s*\.\s*"?([a-z0-9_]+)"?/gi)]
    .map((match) => match[1])
    .filter((table): table is string => Boolean(table)))].sort()
}

export function migrationRisk(sql: string) {
  return {
    destructive: /\b(?:DROP\s+(?:TABLE|SCHEMA)|TRUNCATE|DELETE\s+FROM|ALTER\s+TABLE.*DROP)\b/i.test(sql),
    permissionChanging: /^\s*(?:GRANT|REVOKE)\b/im.test(sql),
  }
}

export function migrationApprovalScope(sql: string) {
  const operations = new Set<string>()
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
  return {
    operations: [...operations].sort(),
    affectedTables: migrationAffectedTables(sql).filter((table) => table.startsWith('marketplace_')),
  }
}

export type MigrationGateStatus = 'passed' | 'awaiting' | 'blocked'
export type MigrationGate = { name: string; status: MigrationGateStatus; detail: string }

type DurableApprovalRecord = {
  requestKey: string
  approvalRecordId: string
  migrationId: string
  checksum: string
  projectReference: string
  targetSchema: string
  reviewer: { id: number; email: string }
  approvedAt: string | null
  rejectedAt: string | null
  approvalType: 'retrospective' | 'permission_change'
  scope: { operations: string[]; affectedTables: string[] }
  decision: 'approved' | 'rejected'
  evidenceReference: string
  signature: string
}

type ApprovalState = {
  approval?: { migrationId: string; checksum: string; projectIdentity: string; schema: string; approverId: number; approverEmail: string; approvedAt: string; expiresAt: string; nonce: string }
  executionAuthorization?: { migrationId: string; checksum: string; projectIdentity: string; schema: string; authorizerId: number; authorizerEmail: string; authorizedAt: string; expiresAt: string; nonce: string }
  approvalRecords: DurableApprovalRecord[]
  challenges: Record<string, { nonce: string; expiresAt: string }>
  executionLock?: { migrationId: string; ownerId: number; acquiredAt: string; expiresAt: string }
}

function emptyState(): ApprovalState { return { approvalRecords: [], challenges: {} } }

function canonicalApprovalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalApprovalJson).join(',')}]`
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalApprovalJson(record[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function signDurableApproval(record: Omit<DurableApprovalRecord, 'signature'>): string {
  const privateKey = process.env.MARKETHUB_APPROVAL_SIGNING_PRIVATE_KEY
  if (!privateKey?.includes('PRIVATE KEY')) throw new Error('MARKETHUB_APPROVAL_SIGNING_PRIVATE_KEY is not configured.')
  return signApproval(null, Buffer.from(canonicalApprovalJson(record)), createPrivateKey(privateKey.replaceAll('\\n', '\n'))).toString('base64')
}

async function readState(): Promise<ApprovalState> {
  if (!database) return emptyState()
  const [row] = await database.select({ value: marketplaceSettings.value }).from(marketplaceSettings).where(eq(marketplaceSettings.key, stateKey)).limit(1)
  if (!row?.value || typeof row.value !== 'object') return emptyState()
  const value = row.value as Partial<ApprovalState>
  return { approval: value.approval, executionAuthorization: value.executionAuthorization, approvalRecords: value.approvalRecords ?? [], challenges: value.challenges ?? {}, executionLock: value.executionLock }
}

async function writeState(state: ApprovalState): Promise<void> {
  if (!database) throw new Error('Migration approval state is unavailable.')
  await database.insert(marketplaceSettings).values({ key: stateKey, value: state }).onConflictDoUpdate({ target: marketplaceSettings.key, set: { value: state, updatedAt: new Date() } })
}

export function migrationChecksum(value: string): string {
  return createHash('sha256').update(value.replace(/\r\n/g, '\n')).digest('hex').toUpperCase()
}

function projectIdentity(): string {
  const url = process.env.DATABASE_URL?.trim()
  if (!url) return 'unconfigured'
  try {
    const parsed = new URL(url)
    const direct = /^db\.([a-z0-9-]+)\.supabase\.co$/i.exec(parsed.hostname)?.[1]
    const pooler = /^[a-z_][a-z0-9_]*\.([a-z0-9-]+)$/i.exec(decodeURIComponent(parsed.username))?.[1]
    return `supabase:${(direct ?? pooler ?? 'unknown').toLowerCase()}`
  } catch { return 'unconfigured' }
}

export function isMigrationApprovalExpired(value: string | undefined, now = Date.now()) {
  if (!value) return true
  const time = Date.parse(value)
  return !Number.isFinite(time) || time <= now
}

export function migrationApprovalMatches(actualChecksum: string, manifestChecksum: string, projectIdentity: string, expectedProjectIdentity: string, schema: string, expectedSchema: string): boolean {
  return /^[A-F0-9]{64}$/.test(actualChecksum)
    && actualChecksum === manifestChecksum
    && projectIdentity === expectedProjectIdentity
    && schema === expectedSchema
}

export function migrationExecutionLockBlocks(lock: { migrationId: string; expiresAt: string } | undefined, migrationId: string, now = Date.now()) {
  return Boolean(lock && lock.migrationId === migrationId && !isMigrationApprovalExpired(lock.expiresAt, now))
}

export function migrationOwnerGatesPassed(gates: MigrationGate[]) {
  return gates.filter((gate) => gate.name !== 'GitHub approval').every((gate) => gate.status === 'passed')
}

function approvalScopeGatesPassed(gates: MigrationGate[]) {
  const approvalGates = new Set(['GitHub approval', 'Manifest approval', 'Execution eligibility', 'Destructive/permission approval'])
  return gates.filter((gate) => !approvalGates.has(gate.name)).every((gate) => gate.status === 'passed')
}

function durableApprovalType(migrationId: string): DurableApprovalRecord['approvalType'] {
  return migrationId === '20261122000001' ? 'retrospective' : 'permission_change'
}

function authorizedMigrationApprovers(): Set<string> {
  return new Set((process.env.MARKETHUB_MIGRATION_APPROVER_EMAILS ?? '').split(',').map((email) => email.trim().toLowerCase()).filter(Boolean))
}

function durableApprovalRecord(input: {
  migrationId: string
  checksum: string
  projectReference: string
  scope: { operations: string[]; affectedTables: string[] }
  reviewer: MarketplaceAdminSession
  decision: 'approved' | 'rejected'
  evidenceReference: string
}): DurableApprovalRecord {
  const approvalType = durableApprovalType(input.migrationId)
  const record: Omit<DurableApprovalRecord, 'signature'> = {
    requestKey: `${input.migrationId}:${approvalType}`,
    approvalRecordId: randomUUID(),
    migrationId: input.migrationId,
    checksum: input.checksum,
    projectReference: input.projectReference,
    targetSchema: 'marketplace',
    reviewer: { id: input.reviewer.kitzAdminId, email: input.reviewer.email },
    approvedAt: input.decision === 'approved' ? new Date().toISOString() : null,
    rejectedAt: input.decision === 'rejected' ? new Date().toISOString() : null,
    approvalType,
    scope: input.scope,
    decision: input.decision,
    evidenceReference: input.evidenceReference,
  }
  return { ...record, signature: signDurableApproval(record) }
}

function requireOwner() {
  return requireMarketplacePermission(['admins:manage'], 'super_admin')
}

async function readMigrationFile(filename: string) {
  const { migrationsDir } = migrationControlPaths()
  const file = path.join(migrationsDir, filename)
  const sql = await readFile(file, 'utf8')
  return { file, sql, checksum: migrationChecksum(sql) }
}

function safeFileName(filename: string) {
  return /^\d{14}_[a-z0-9][a-z0-9_-]*\.sql$/i.test(filename)
}

async function getManifest() {
  const { manifestPath } = migrationControlPaths()
  const text = await readFile(manifestPath, 'utf8')
  return JSON.parse(text) as { version: number; migrations: Array<{ id: string; owner: string; file: string; sha256: string; targetSchema: string; reviewStatus: string; approvalStatus: string; executionStatus: string; approvalReference: string | null; destructiveApproval?: { status: string; reference: string | null }; dependencies: string[]; description: string }> }
}

async function getLiveReconciliation() {
  const { defaultReconciliationPath } = migrationControlPaths()
  const reportPath = process.env.MARKETHUB_LIVE_RECONCILIATION_REPORT?.trim()
    || defaultReconciliationPath
  try {
    const report = JSON.parse(await readFile(reportPath, 'utf8')) as {
      status?: string
      liveEvidenceAvailable?: boolean
      reason?: string
      unresolvedLiveEvidence?: string[]
    }
    return {
      status: typeof report.status === 'string' ? report.status : 'BLOCKED - LIVE EVIDENCE UNAVAILABLE',
      liveEvidenceAvailable: report.liveEvidenceAvailable === true,
      reason: typeof report.reason === 'string' ? report.reason : 'Live reconciliation evidence was not established.',
      unresolvedLiveEvidence: Array.isArray(report.unresolvedLiveEvidence) ? report.unresolvedLiveEvidence : [],
    }
  } catch {
    return {
      status: 'BLOCKED - LIVE EVIDENCE UNAVAILABLE',
      liveEvidenceAvailable: false,
      reason: 'The live reconciliation artifact could not be read.',
      unresolvedLiveEvidence: ['Live reconciliation artifact'],
    }
  }
}

async function migrationOverview() {
  const manifest = await getManifest()
  const targetIdentity = projectIdentity()
  const liveReconciliation = await getLiveReconciliation()
  const items = []
  for (const entry of manifest.migrations) {
    const filename = entry.file.split('/').at(-1) ?? entry.file
    let sql = ''
    let actualChecksum = ''
    let validationDetail = 'Migration file could not be read.'
    let validationStatus: MigrationGateStatus = 'blocked'
    if (safeFileName(filename)) {
      try {
        const migration = await readMigrationFile(filename)
        sql = migration.sql
        actualChecksum = migration.checksum
        validationStatus = actualChecksum === entry.sha256 ? 'passed' : 'blocked'
        validationDetail = validationStatus === 'passed' ? 'Checksum and migration file are consistent.' : 'Manifest checksum does not match the migration file.'
      } catch { validationStatus = 'blocked' }
    }

    const { destructive, permissionChanging } = migrationRisk(sql)
    const affectedTables = migrationAffectedTables(sql)
    const approvalScope = migrationApprovalScope(sql)
    const preflightReportPath = process.env.MARKETHUB_PREFLIGHT_REPORT?.trim()
    let preflightStatus: MigrationGateStatus = 'awaiting'
    let preflightDetail = 'No signed read-only preflight report is configured.'
    if (preflightReportPath) {
      try {
        const reportText = await readFile(preflightReportPath, 'utf8')
        const report = JSON.parse(reportText) as { status?: string; readOnly?: boolean; issues?: string[]; target?: { projectRef?: string; schema?: string } }
        if (report.status === 'passed' && report.readOnly === true && !report.issues?.length && report.target?.schema === 'marketplace' && report.target?.projectRef === targetIdentity.replace(/^supabase:/, '')) {
          preflightStatus = 'passed'; preflightDetail = 'Read-only preflight report passed.'
        } else { preflightStatus = 'blocked'; preflightDetail = 'Preflight report is missing, stale, or failed.' }
      } catch { preflightStatus = 'blocked'; preflightDetail = 'Preflight report could not be read.' }
    }

    const backupVerified = process.env.BACKUP_RESTORE_VERIFIED === 'YES' || process.env.BACKUP_RESTORE_VERIFIED === 'true'
    const backupIdentity = process.env.MARKETHUB_BACKUP_IDENTITY?.trim()
    const backupCompletedAt = process.env.MARKETHUB_BACKUP_COMPLETED_AT?.trim()
    const backupStorageReference = process.env.MARKETHUB_BACKUP_STORAGE_REFERENCE?.trim()
    const restoreRehearsalReference = process.env.MARKETHUB_RESTORE_REHEARSAL_REFERENCE?.trim()
    const restoreCompletedAt = process.env.MARKETHUB_RESTORE_COMPLETED_AT?.trim()
    const recoveryVerificationReference = process.env.MARKETHUB_RECOVERY_VERIFICATION_REFERENCE?.trim()
    const backupEvidenceComplete = backupVerified && backupIdentity && backupCompletedAt && backupStorageReference
    const restoreEvidenceComplete = restoreRehearsalReference && restoreCompletedAt && recoveryVerificationReference
    const backupStatus: MigrationGateStatus = backupEvidenceComplete && restoreEvidenceComplete ? 'passed' : 'awaiting'
    const backupDetail = backupStatus === 'passed'
      ? 'Backup identity, completion, storage, restore rehearsal, and recovery evidence are recorded.'
      : 'Backup identity, completion timestamp, storage reference, restore rehearsal, restore timestamp, and recovery verification are required.'

    items.push({
      migrationId: entry.id,
      filename,
      description: entry.description,
      targetDatabase: 'Supabase postgres',
      targetSchema: entry.targetSchema,
      projectIdentity: targetIdentity,
      checksum: actualChecksum || entry.sha256,
      manifestChecksum: entry.sha256,
      manifestStatus: validationStatus,
      destructive,
      permissionChanging,
      affectedTables,
      approvalType: durableApprovalType(entry.id),
      approvalScope,
      executionStatus: entry.executionStatus,
      approvalStatus: entry.approvalStatus,
      reviewStatus: entry.reviewStatus,
      sql,
      gates: [
        { name: 'Migration validation', status: validationStatus, detail: validationDetail },
        { name: 'Live database reconciliation', status: liveReconciliation.liveEvidenceAvailable ? 'passed' : 'blocked', detail: liveReconciliation.reason },
        { name: 'Database reconciliation', status: preflightStatus, detail: preflightDetail },
        { name: 'RLS and role verification', status: preflightStatus, detail: preflightDetail },
        { name: 'Manifest checksum', status: validationStatus, detail: validationDetail },
        { name: 'Backup and recovery evidence', status: backupStatus, detail: backupDetail },
        { name: 'Restore rehearsal', status: restoreEvidenceComplete ? 'passed' : 'awaiting', detail: restoreEvidenceComplete ? 'Isolated restore and recovery evidence are recorded.' : 'Isolated restore rehearsal and recovery verification references are required.' },
        { name: 'GitHub approval', status: 'awaiting', detail: 'Authorized protected-environment reviewer approval is required for staging or production.' },
        { name: 'Manifest approval', status: validationStatus === 'passed' && entry.approvalStatus === 'approved' && entry.approvalReference ? 'passed' : 'awaiting', detail: entry.approvalStatus === 'approved' && entry.approvalReference ? 'Manifest registration is approved.' : 'Manifest review and explicit approval reference are pending.' },
        { name: 'Destructive/permission approval', status: !destructive && !permissionChanging ? 'passed' : entry.destructiveApproval?.status === 'approved' && entry.destructiveApproval?.reference ? 'passed' : 'awaiting', detail: destructive ? 'Separate owner approval is required for destructive/data operations.' : permissionChanging ? 'Separate owner approval is required for runtime permission changes.' : 'No separate hazardous-operation approval is required.' },
        { name: 'Execution eligibility', status: validationStatus === 'passed' && entry.reviewStatus === 'reviewed' && entry.approvalStatus === 'approved' && Boolean(entry.approvalReference) && liveReconciliation.liveEvidenceAvailable && preflightStatus === 'passed' && backupStatus === 'passed' && entry.executionStatus === 'pending' ? 'passed' : 'blocked', detail: 'Execution requires exact manifest approval, live reconciliation, database preflight, backup and restore evidence, and protected GitHub review.' },
      ] as MigrationGate[],
    })
  }
  return { projectIdentity: targetIdentity, liveReconciliation, migrations: items }
}

function migrationServiceAuthorized(request: { get(name: string): string | undefined }) {
  const candidate = request.get('x-markethub-service-token')?.trim() ?? ''
  const configured = process.env.KITCULTURE_MARKETPLACE_SERVICE_TOKEN?.trim() || process.env.MARKETHUB_SERVICE_TOKEN?.trim() || ''
  if (!candidate || !configured) return false
  const candidateHash = createHash('sha256').update(candidate).digest()
  const configuredHash = createHash('sha256').update(configured).digest()
  return candidateHash.length === configuredHash.length && timingSafeEqual(candidateHash, configuredHash)
}

migrationControlRouter.get('/service/overview', async (request, response, next) => {
  if (!migrationServiceAuthorized(request)) return response.status(401).json({ error: { code: 'MARKETHUB_SERVICE_UNAUTHORIZED', message: 'Migration service authentication is required.' } })
  try {
    const overview = await migrationOverview()
    const state = await readState()
    const now = Date.now()
    const nonce = randomBytes(24).toString('base64url')
    state.challenges.approval = { nonce, expiresAt: new Date(now + challengeTtlMs).toISOString() }
    await writeState(state)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: { ...overview, approval: state.approval && !isMigrationApprovalExpired(state.approval.expiresAt, now) ? state.approval : undefined, durableApprovalRecords: state.approvalRecords, challenge: { nonce, expiresAt: state.challenges.approval.expiresAt }, executionLock: state.executionLock && !isMigrationApprovalExpired(state.executionLock.expiresAt, now) ? state.executionLock : null } })
  } catch (error) { next(error) }
})

migrationControlRouter.post('/service/:migrationId/approve', async (request, response, next) => {
  if (!migrationServiceAuthorized(request)) return response.status(401).json({ error: { code: 'MARKETHUB_SERVICE_UNAUTHORIZED', message: 'Migration service authentication is required.' } })
  const migrationId = z.string().regex(/^\d{14}$/).safeParse(request.params.migrationId)
  const input = z.object({ checksum: z.string().regex(/^[A-F0-9]{64}$/), nonce: z.string().min(32).max(64), projectIdentity: z.string().min(1), approvalType: z.enum(['retrospective', 'permission_change']), decision: z.enum(['approved', 'rejected']), evidenceReference: z.string().min(6).max(240), scopeAcknowledged: z.literal(true) }).strict().safeParse(request.body)
  if (!migrationId.success || !input.success) return response.status(400).json({ error: { code: 'INVALID_MIGRATION_APPROVAL', message: 'The migration approval request is incomplete.' } })
  try {
    const state = await readState()
    const challenge = state.challenges.approval
    if (!challenge || isMigrationApprovalExpired(challenge.expiresAt) || challenge.nonce !== input.data.nonce) return response.status(409).json({ error: { code: 'APPROVAL_CHALLENGE_INVALID', message: 'Refresh the migration approval challenge and retry.' } })
    const overview = await migrationOverview()
    const migration = overview.migrations.find((item) => item.migrationId === migrationId.data)
    if (!migration) return response.status(404).json({ error: { code: 'MIGRATION_NOT_FOUND', message: 'The migration is not registered.' } })
    if (!['20261122000001', '20261208120000', '20261210180000'].includes(migrationId.data)) return response.status(409).json({ error: { code: 'MIGRATION_APPROVAL_NOT_REQUESTED', message: 'This migration has no outstanding durable approval request.' } })
    if (input.data.approvalType !== durableApprovalType(migrationId.data)) return response.status(400).json({ error: { code: 'MIGRATION_APPROVAL_TYPE_INVALID', message: 'Approval type does not match the migration request.' } })
    if (migration.checksum !== input.data.checksum || migration.manifestChecksum !== input.data.checksum) return response.status(409).json({ error: { code: 'MIGRATION_CHECKSUM_CHANGED', message: 'The migration SQL or manifest checksum changed.' } })
    if (migration.projectIdentity !== input.data.projectIdentity || migration.projectIdentity !== overview.projectIdentity) return response.status(409).json({ error: { code: 'MIGRATION_TARGET_CHANGED', message: 'The database target changed.' } })
    if (!approvalScopeGatesPassed(migration.gates)) return response.status(409).json({ error: { code: 'MIGRATION_APPROVAL_BLOCKED', message: 'Live reconciliation, read-only database preflight, backup, and restore gates must pass before owner review.' } })
    const priorRequest = state.approvalRecords.find((record) => record.requestKey === `${migrationId.data}:${input.data.approvalType}`)
    if (priorRequest) return response.status(409).json({ error: { code: 'MIGRATION_APPROVAL_ALREADY_RECORDED', message: 'This request already has a durable approval decision.' } })
    const adminId = Number(request.get('x-kitz-admin-id'))
    const email = request.get('x-kitz-admin-email')?.trim().toLowerCase()
    if (!Number.isInteger(adminId) || adminId <= 0 || !email || !authorizedMigrationApprovers().has(email)) return response.status(403).json({ error: { code: 'MIGRATION_REVIEWER_UNAUTHORIZED', message: 'The central Kitz reviewer is not authorized for migration approvals.' } })
    const reviewer: MarketplaceAdminSession = { id: String(adminId), kitzAdminId: adminId, email, role: 'super_admin', permissions: ['admins:manage'] }
    const durableRecord = durableApprovalRecord({ migrationId: migrationId.data, checksum: input.data.checksum, projectReference: overview.projectIdentity.replace(/^supabase:/, ''), scope: migration.approvalScope, reviewer, decision: input.data.decision, evidenceReference: input.data.evidenceReference })
    const now = new Date()
    if (input.data.decision === 'approved') {
      state.approval = { migrationId: migrationId.data, checksum: input.data.checksum, projectIdentity: overview.projectIdentity, schema: migration.targetSchema, approverId: adminId, approverEmail: email, approvedAt: now.toISOString(), expiresAt: new Date(now.getTime() + approvalTtlMs).toISOString(), nonce: randomBytes(24).toString('base64url') }
    } else state.approval = undefined
    state.approvalRecords.push(durableRecord)
    delete state.challenges.approval
    await writeState(state)
    await database?.insert(marketplaceAuditLogs).values({ action: input.data.decision === 'approved' ? 'migration.durable_approval_recorded' : 'migration.durable_approval_rejected', resourceType: 'marketplace_migration', resourceId: migrationId.data, metadata: { kitzAdminId: adminId, kitzAdminEmail: email, approvalRecordId: durableRecord.approvalRecordId, checksum: durableRecord.checksum, projectReference: durableRecord.projectReference, approvalType: durableRecord.approvalType, scope: durableRecord.scope, evidenceReference: durableRecord.evidenceReference, decision: durableRecord.decision } })
    response.json({ data: { approvalRecord: durableRecord, temporaryExecutionApprovalExpiresAt: state.approval?.expiresAt ?? null, manifestUpdateRequired: true } })
  } catch (error) { next(error) }
})

migrationControlRouter.use(requireOwner())

migrationControlRouter.get('/overview', async (_request, response, next) => {
  try {
    const overview = await migrationOverview()
    const state = await readState()
    const now = Date.now()
    const approval = state.approval && !isMigrationApprovalExpired(state.approval.expiresAt, now) ? state.approval : undefined
    const executionAuthorization = state.executionAuthorization && !isMigrationApprovalExpired(state.executionAuthorization.expiresAt, now) ? state.executionAuthorization : undefined
    const nonce = randomBytes(24).toString('base64url')
    state.challenges.approval = { nonce, expiresAt: new Date(now + challengeTtlMs).toISOString() }
    await writeState(state)
    response.setHeader('Cache-Control', 'no-store')
    response.json({ data: { ...overview, approval, executionAuthorization, durableApprovalRecords: state.approvalRecords, challenge: { nonce, expiresAt: state.challenges.approval.expiresAt }, executionLock: state.executionLock && !isMigrationApprovalExpired(state.executionLock.expiresAt, now) ? state.executionLock : null } })
  } catch (error) { next(error) }
})

migrationControlRouter.get('/approval-records/export', async (_request, response, next) => {
  try {
    const state = await readState()
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('Content-Type', 'application/json; charset=utf-8')
    response.setHeader('Content-Disposition', 'attachment; filename="marketplace-approval-records.json"')
    response.json({ version: 1, approvals: state.approvalRecords })
  } catch (error) { next(error) }
})

migrationControlRouter.post('/:migrationId/approve', async (request, response, next) => {
  const migrationId = z.string().regex(/^\d{14}$/).safeParse(request.params.migrationId)
  const input = z.object({
    checksum: z.string().regex(/^[A-F0-9]{64}$/),
    nonce: z.string().min(32).max(64),
    projectIdentity: z.string().min(1),
    approvalType: z.enum(['retrospective', 'permission_change']),
    decision: z.enum(['approved', 'rejected']),
    evidenceReference: z.string().min(6).max(240),
    scopeAcknowledged: z.literal(true),
  }).strict().safeParse(request.body)
  if (!migrationId.success || !input.success) return response.status(400).json({ error: { code: 'INVALID_MIGRATION_APPROVAL', message: 'The migration approval request is incomplete.' } })
  try {
    const state = await readState()
    const challenge = state.challenges.approval
    if (!challenge || isMigrationApprovalExpired(challenge.expiresAt) || challenge.nonce !== input.data.nonce) return response.status(409).json({ error: { code: 'APPROVAL_CHALLENGE_INVALID', message: 'Refresh the approval challenge and retry.' } })
    const overview = await migrationOverview()
    const migration = overview.migrations.find((item) => item.migrationId === migrationId.data)
    if (!migration) return response.status(404).json({ error: { code: 'MIGRATION_NOT_FOUND', message: 'The migration is not registered.' } })
    if (!['20261122000001', '20261208120000', '20261210180000'].includes(migrationId.data)) return response.status(409).json({ error: { code: 'MIGRATION_APPROVAL_NOT_REQUESTED', message: 'This migration has no outstanding durable approval request.' } })
    if (input.data.approvalType !== durableApprovalType(migrationId.data)) return response.status(400).json({ error: { code: 'MIGRATION_APPROVAL_TYPE_INVALID', message: 'Approval type does not match the migration request.' } })
    if (migration.checksum !== input.data.checksum || migration.manifestChecksum !== input.data.checksum) return response.status(409).json({ error: { code: 'MIGRATION_CHECKSUM_CHANGED', message: 'The migration SQL or manifest checksum changed.' } })
    if (migration.projectIdentity !== input.data.projectIdentity || migration.projectIdentity !== overview.projectIdentity) return response.status(409).json({ error: { code: 'MIGRATION_TARGET_CHANGED', message: 'The database target changed.' } })
    if (input.data.evidenceReference.trim().length < 6 || /placeholder|todo|pending|unknown|example|sample|fake|test-only/i.test(input.data.evidenceReference)) {
      return response.status(400).json({ error: { code: 'APPROVAL_EVIDENCE_INVALID', message: 'Provide a real owner-approved evidence reference; placeholders are rejected.' } })
    }
    const projectReference = process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF?.trim().toLowerCase()
    if (!projectReference || overview.projectIdentity !== `supabase:${projectReference}`) return response.status(409).json({ error: { code: 'MIGRATION_TARGET_UNCONFIRMED', message: 'Owner-confirmed production project identity is unavailable or mismatched.' } })
    const approverEmails = authorizedMigrationApprovers()
    const admin = response.locals.marketplaceAdmin as MarketplaceAdminSession
    if (!approverEmails.has(admin.email.trim().toLowerCase())) return response.status(403).json({ error: { code: 'MIGRATION_REVIEWER_UNAUTHORIZED', message: 'Your identity is not in the protected migration-approver allowlist.' } })
    if (!approvalScopeGatesPassed(migration.gates)) return response.status(409).json({ error: { code: 'MIGRATION_APPROVAL_BLOCKED', message: 'Live reconciliation, read-only database preflight, backup, and restore gates must pass before owner review.' } })
    const expectedScope = migration.approvalScope
    const requestKey = `${migrationId.data}:${input.data.approvalType}`
    const priorRequest = state.approvalRecords.find((record) => record.requestKey === requestKey)
    if (priorRequest) return response.status(409).json({ error: { code: 'MIGRATION_APPROVAL_ALREADY_RECORDED', message: 'This request already has a durable approval decision.' } })
    const now = new Date()
    const durableRecord = durableApprovalRecord({
      migrationId: migrationId.data,
      checksum: input.data.checksum,
      projectReference,
      scope: expectedScope,
      reviewer: admin,
      decision: input.data.decision,
      evidenceReference: input.data.evidenceReference,
    })
    if (input.data.decision === 'approved') {
      state.approval = { migrationId: migrationId.data, checksum: input.data.checksum, projectIdentity: overview.projectIdentity, schema: migration.targetSchema, approverId: admin.kitzAdminId, approverEmail: admin.email, approvedAt: now.toISOString(), expiresAt: new Date(now.getTime() + approvalTtlMs).toISOString(), nonce: randomBytes(24).toString('base64url') }
    } else {
      state.approval = undefined
    }
    state.approvalRecords.push(durableRecord)
    delete state.challenges.approval
    state.executionAuthorization = undefined
    await writeState(state)
    await database?.insert(marketplaceAuditLogs).values({ adminUserId: admin.id, action: input.data.decision === 'approved' ? 'migration.durable_approval_recorded' : 'migration.durable_approval_rejected', resourceType: 'marketplace_migration', resourceId: migrationId.data, metadata: { approvalRecordId: durableRecord.approvalRecordId, checksum: durableRecord.checksum, projectReference, schema: durableRecord.targetSchema, approvalType: durableRecord.approvalType, scope: durableRecord.scope, evidenceReference: durableRecord.evidenceReference, approvedAt: durableRecord.approvedAt, rejectedAt: durableRecord.rejectedAt, decision: durableRecord.decision, signature: durableRecord.signature } })
    response.json({ data: { approvalRecord: durableRecord, temporaryExecutionApprovalExpiresAt: state.approval?.expiresAt ?? null, manifestUpdateRequired: true } })
  } catch (error) { next(error) }
})

migrationControlRouter.post('/:migrationId/execution-authorize', async (request, response, next) => {
  const migrationId = z.string().regex(/^\d{14}$/).safeParse(request.params.migrationId)
  const input = z.object({ checksum: z.string().regex(/^[A-F0-9]{64}$/), nonce: z.string().min(32).max(64) }).strict().safeParse(request.body)
  if (!migrationId.success || !input.success) return response.status(400).json({ error: { code: 'INVALID_EXECUTION_AUTHORIZATION', message: 'Execution authorization is incomplete.' } })
  try {
    const state = await readState()
    const approval = state.approval
    if (!approval || isMigrationApprovalExpired(approval.expiresAt) || approval.migrationId !== migrationId.data || approval.checksum !== input.data.checksum) return response.status(409).json({ error: { code: 'APPROVAL_REQUIRED', message: 'A current migration approval is required.' } })
    if (state.executionLock && !isMigrationApprovalExpired(state.executionLock.expiresAt)) return response.status(409).json({ error: { code: 'MIGRATION_EXECUTION_LOCKED', message: 'A migration execution is already locked.' } })
    const overview = await migrationOverview()
    const migration = overview.migrations.find((item) => item.migrationId === migrationId.data)
    if (migration?.executionStatus === 'applied') return response.status(409).json({ error: { code: 'MIGRATION_ALREADY_APPLIED', message: 'Applied migrations cannot be authorized for execution again.' } })
    if (!migration || !migrationOwnerGatesPassed(migration.gates) || migration.checksum !== input.data.checksum) return response.status(409).json({ error: { code: 'EXECUTION_REVALIDATION_FAILED', message: 'The local migration gates changed or failed revalidation.' } })
    const challenge = state.challenges.approval
    if (!challenge || isMigrationApprovalExpired(challenge.expiresAt) || challenge.nonce !== input.data.nonce) return response.status(409).json({ error: { code: 'EXECUTION_CHALLENGE_INVALID', message: 'Refresh the execution challenge and retry.' } })
    const admin = response.locals.marketplaceAdmin as MarketplaceAdminSession
    const now = new Date()
    state.executionAuthorization = { migrationId: migrationId.data, checksum: input.data.checksum, projectIdentity: overview.projectIdentity, schema: migration.targetSchema, authorizerId: admin.kitzAdminId, authorizerEmail: admin.email, authorizedAt: now.toISOString(), expiresAt: new Date(now.getTime() + 10 * 60_000).toISOString(), nonce: randomBytes(24).toString('base64url') }
    state.executionLock = { migrationId: migrationId.data, ownerId: admin.kitzAdminId, acquiredAt: now.toISOString(), expiresAt: new Date(now.getTime() + 15 * 60_000).toISOString() }
    delete state.challenges.approval
    await writeState(state)
    await database?.insert(marketplaceAuditLogs).values({ adminUserId: admin.id, action: 'migration.production_authorized', resourceType: 'marketplace_migration', resourceId: migrationId.data, metadata: { checksum: input.data.checksum, projectIdentity: overview.projectIdentity, schema: migration.targetSchema, expiresAt: state.executionAuthorization.expiresAt } })
    response.json({ data: { authorized: true, executionBlocked: true, reason: 'Production execution is disabled from the browser. Use the protected migration executor with the issued authorization record.', expiresAt: state.executionAuthorization.expiresAt } })
  } catch (error) { next(error) }
})
