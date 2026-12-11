import { randomUUID } from 'node:crypto'
import { readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { validateManifest } from './marketplace-migration-manifest.mjs'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const platformDir = path.resolve(scriptDir, '..')
const repositoryDir = path.resolve(platformDir, '..')
const manifestPath = path.join(platformDir, 'migrations', 'marketplace-manifest.json')
const registryPath = path.resolve(process.argv[2] ?? path.join(platformDir, 'migrations', 'approval-records.json'))
const requiredTypes = new Map([
  ['20261122000001', 'retrospective'],
  ['20261208120000', 'permission_change'],
  ['20261210180000', 'permission_change'],
])

async function main() {
  const [manifest, registry] = await Promise.all([
    readFile(manifestPath, 'utf8').then(JSON.parse),
    readFile(registryPath, 'utf8').then(JSON.parse),
  ])
  const records = registry?.approvals
  if (registry?.version !== 1 || !Array.isArray(records)) throw new Error('Approval registry is invalid.')
  const approvedByMigration = new Map()
  for (const record of records) {
    if (record.decision !== 'approved') continue
    if (!requiredTypes.has(record.migrationId)) continue
    if (approvedByMigration.has(record.migrationId)) throw new Error(`Duplicate approval for migration ${record.migrationId}.`)
    approvedByMigration.set(record.migrationId, record)
  }
  const missing = [...requiredTypes.keys()].filter((id) => !approvedByMigration.has(id))
  if (missing.length) throw new Error(`Cannot update manifest; genuine approved records are still missing for: ${missing.join(', ')}.`)

  const candidate = structuredClone(manifest)
  for (const [migrationId, approvalType] of requiredTypes) {
    const entry = candidate.migrations.find((migration) => migration.id === migrationId)
    const record = approvedByMigration.get(migrationId)
    if (!entry || !record) throw new Error(`Manifest or approval record is missing for migration ${migrationId}.`)
    if (record.approvalType !== approvalType) throw new Error(`Migration ${migrationId} requires approvalType ${approvalType}.`)
    entry.reviewStatus = 'reviewed'
    entry.approvalStatus = 'approved'
    entry.approvalReference = record.approvalRecordId
    const requiresSeparateApproval = record.scope?.operations?.some((operation) => ['drop_constraint', 'data_update', 'grant_usage', 'grant_select', 'grant_insert', 'grant_update', 'grant_delete', 'revoke'].includes(operation))
    if (requiresSeparateApproval) entry.destructiveApproval = { status: 'approved', reference: record.approvalRecordId }
  }

  const validation = await validateManifest(candidate, {
    root: repositoryDir,
    pendingIds: [],
    approvalRegistry: registry,
  })
  if (validation.errors.length) throw new Error(`Approved registry failed manifest validation:\n${validation.errors.join('\n')}`)
  for (const entry of candidate.migrations) delete entry.sql

  const temporaryPath = `${manifestPath}.${randomUUID()}.tmp`
  await writeFile(temporaryPath, `${JSON.stringify(candidate, null, 2)}\n`, { flag: 'wx' })
  await rename(temporaryPath, manifestPath)
  process.stdout.write(`Updated ${path.relative(repositoryDir, manifestPath)} from ${missing.length ? 'unavailable' : 'verified'} signed approval records.\n`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    process.stderr.write(`Marketplace approval reconciliation blocked: ${error instanceof Error ? error.message : 'unknown failure'}\n`)
    process.exitCode = 1
  })
}
