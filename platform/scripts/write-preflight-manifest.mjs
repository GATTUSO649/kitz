import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const outputDirectory = process.argv[2]
if (!outputDirectory) throw new Error('Provide the preflight artifact directory.')
const manifest = {
  workflow: 'MarketHub migration preflight',
  target: process.env.MARKETHUB_TARGET ?? 'unknown',
  commit: process.env.GITHUB_SHA ?? 'unknown',
  runId: process.env.GITHUB_RUN_ID ?? 'unknown',
  status: process.env.MARKETHUB_PREFLIGHT_STATUS ?? 'unknown',
  generatedAt: new Date().toISOString(),
}

async function readJson(filename) {
  try { return JSON.parse(await readFile(path.join(outputDirectory, filename), 'utf8')) } catch { return null }
}

function sanitizeDiagnostic(value) {
  return String(value ?? '')
    .replace(/-----BEGIN [^-]+-----[\s\S]*?-----END [^-]+-----/g, '[REDACTED CERTIFICATE]')
    .replace(/\bpostgres(?:ql)?:\/\/[^\s"'<>]+/gi, '[REDACTED DATABASE URL]')
    .replace(/((?:password|passwd|token|access[_-]?key|secret)\s*[=:]\s*)[^\s,;]+/gi, '$1[REDACTED]')
    .replace(/\bBearer\s+[^\s"'<>]+/gi, 'Bearer [REDACTED]')
}

const migrationPlan = await readJson('migration-plan.json')
if (migrationPlan) {
  const approvalData = {
    commit: migrationPlan.commit,
    migrationCount: migrationPlan.migrationCount,
    pendingVersions: migrationPlan.pendingVersions ?? [],
    remoteOnlyVersions: migrationPlan.remoteOnlyVersions ?? [],
    problems: migrationPlan.problems ?? [],
    warnings: migrationPlan.warnings ?? [],
    migrationSummary: migrationPlan.migrationSummary ?? [],
  }
  await writeFile(path.join(outputDirectory, 'migration-plan.json'), `${JSON.stringify({
    passed: !approvalData.problems.length,
    planFingerprint: createHash('sha256').update(JSON.stringify(approvalData)).digest('hex'),
  }, null, 2)}\n`, 'utf8')
}

const manifestValidation = await readJson('manifest-validation.json')
if (manifestValidation) {
  const approvalData = {
    pendingMigrationIds: manifestValidation.pendingMigrationIds ?? [],
    approvedPendingMigrationIds: manifestValidation.approvedPendingMigrationIds ?? [],
    plannedChanges: manifestValidation.plannedChanges ?? {},
    errors: manifestValidation.errors ?? [],
    valid: manifestValidation.valid === true,
  }
  await writeFile(path.join(outputDirectory, 'manifest-validation.json'), `${JSON.stringify({
    valid: approvalData.valid && !approvalData.errors.length,
    manifestFingerprint: createHash('sha256').update(JSON.stringify(approvalData)).digest('hex'),
    pendingMigrationIds: approvalData.pendingMigrationIds,
    approvedPendingMigrationIds: approvalData.approvedPendingMigrationIds,
    errors: approvalData.errors.map(sanitizeDiagnostic),
  }, null, 2)}\n`, 'utf8')
}

for (const filename of ['database-preflight.json', 'database-baseline.json']) {
  const database = await readJson(filename)
  if (database) {
    await writeFile(path.join(outputDirectory, filename), `${JSON.stringify({
      passed: database.passed === true,
      status: database.status,
      publicSchemaFingerprint: database.publicSchemaFingerprint ?? null,
    }, null, 2)}\n`, 'utf8')
  }
}

await writeFile(path.join(outputDirectory, 'preflight-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')