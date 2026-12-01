import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

const approvedDirectory = process.env.MARKETHUB_PREFLIGHT_ARTIFACT_DIRECTORY
const currentPlanPath = process.env.MARKETHUB_CURRENT_PLAN
const currentDatabasePath = process.env.MARKETHUB_CURRENT_DATABASE_REPORT
const currentManifestPath = process.env.MARKETHUB_CURRENT_MANIFEST_REPORT
if (!approvedDirectory || !currentPlanPath || !currentDatabasePath || !currentManifestPath) throw new Error('Migration plan comparison is missing report paths.')

const [approvedPlan, currentPlan, approvedManifest, currentManifest, approvedDatabase, currentDatabase] = await Promise.all([
  readFile(`${approvedDirectory}/migration-plan.json`, 'utf8').then(JSON.parse),
  readFile(currentPlanPath, 'utf8').then(JSON.parse),
  readFile(`${approvedDirectory}/manifest-validation.json`, 'utf8').then(JSON.parse),
  readFile(currentManifestPath, 'utf8').then(JSON.parse),
  readFile(`${approvedDirectory}/database-preflight.json`, 'utf8').then(JSON.parse),
  readFile(currentDatabasePath, 'utf8').then(JSON.parse),
])

const planApproval = {
  commit: currentPlan.commit,
  migrationCount: currentPlan.migrationCount,
  pendingVersions: currentPlan.pendingVersions ?? [],
  remoteOnlyVersions: currentPlan.remoteOnlyVersions ?? [],
  problems: currentPlan.problems ?? [],
  warnings: currentPlan.warnings ?? [],
  migrationSummary: currentPlan.migrationSummary ?? [],
}
if (approvedPlan.passed !== true || planApproval.problems.length) throw new Error('A migration plan contains unresolved blockers.')
if (approvedPlan.planFingerprint !== createHash('sha256').update(JSON.stringify(planApproval)).digest('hex')) throw new Error('The approved migration plan changed after preflight; generate and review a new plan.')
if (!approvedManifest.valid || !currentManifest.valid) throw new Error('A MarketHub migration manifest validation did not pass.')
const manifestApproval = {
  pendingMigrationIds: currentManifest.pendingMigrationIds ?? [],
  approvedPendingMigrationIds: currentManifest.approvedPendingMigrationIds ?? [],
  plannedChanges: currentManifest.plannedChanges ?? {},
  errors: currentManifest.errors ?? [],
  valid: currentManifest.valid === true,
}
if (approvedManifest.manifestFingerprint !== createHash('sha256').update(JSON.stringify(manifestApproval)).digest('hex')) throw new Error('The approved migration manifest changed after preflight; generate and review a new plan.')
if (approvedDatabase.passed !== true || currentDatabase.passed !== true) throw new Error('Database identity or permission checks failed.')
if (!approvedDatabase.publicSchemaFingerprint || approvedDatabase.publicSchemaFingerprint !== currentDatabase.publicSchemaFingerprint) {
  throw new Error('Kitz public-schema fingerprint changed after preflight; abort MarketHub migration.')
}
process.stdout.write('Approved migration plan, ledger, target and public-schema fingerprint are unchanged.\n')