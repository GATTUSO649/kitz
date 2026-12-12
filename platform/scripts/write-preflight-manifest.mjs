import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const outputDirectory = process.argv[2]
if (!outputDirectory) throw new Error('Provide the preflight artifact directory.')
const manifest = {
  reportVersion: 1,
  workflow: 'MarketHub migration preflight',
  target: process.env.MARKETHUB_TARGET ?? 'unknown',
  commit: process.env.GITHUB_SHA ?? 'unknown',
  runId: process.env.GITHUB_RUN_ID ?? 'unknown',
  status: process.env.MARKETHUB_PREFLIGHT_STATUS ?? 'unknown',
  generatedAt: new Date().toISOString(),
  expectedProjectReference: process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF ?? null,
}

async function readJson(filename) {
  try { return JSON.parse(await readFile(path.join(outputDirectory, filename), 'utf8')) } catch { return null }
}

async function writeChecksummedJson(filename, report) {
  report.reportChecksum = createHash('sha256').update(JSON.stringify(report)).digest('hex')
  await writeFile(path.join(outputDirectory, filename), `${JSON.stringify(report, null, 2)}\n`, 'utf8')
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
    githubRunId: migrationPlan.githubRunId ?? process.env.GITHUB_RUN_ID ?? 'unknown',
    targetEnvironment: migrationPlan.targetEnvironment ?? process.env.MARKETHUB_TARGET ?? 'unknown',
    expectedProjectReference: migrationPlan.expectedProjectReference ?? process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF ?? null,
    migrationCount: migrationPlan.migrationCount,
    pendingVersions: migrationPlan.pendingVersions ?? [],
    remoteOnlyVersions: migrationPlan.remoteOnlyVersions ?? [],
    problems: migrationPlan.problems ?? [],
    warnings: migrationPlan.warnings ?? [],
    migrationSummary: migrationPlan.migrationSummary ?? [],
  }
  await writeChecksummedJson('migration-plan.json', {
    reportVersion: 1,
    checkedAt: migrationPlan.checkedAt ?? new Date().toISOString(),
    commitSha: migrationPlan.commitSha ?? migrationPlan.commit ?? process.env.GITHUB_SHA ?? 'unknown',
    githubRunId: approvalData.githubRunId,
    targetEnvironment: approvalData.targetEnvironment,
    expectedProjectReference: approvalData.expectedProjectReference,
    passed: !approvalData.problems.length,
    planFingerprint: createHash('sha256').update(JSON.stringify(approvalData)).digest('hex'),
  })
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
  await writeChecksummedJson('manifest-validation.json', {
    reportVersion: 1,
    checkedAt: manifestValidation.checkedAt ?? new Date().toISOString(),
    commitSha: manifestValidation.commitSha ?? process.env.GITHUB_SHA ?? 'unknown',
    githubRunId: manifestValidation.githubRunId ?? process.env.GITHUB_RUN_ID ?? 'unknown',
    targetEnvironment: manifestValidation.targetEnvironment ?? process.env.MARKETHUB_TARGET ?? 'unknown',
    expectedProjectReference: manifestValidation.expectedProjectReference ?? process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF ?? null,
    valid: approvalData.valid && !approvalData.errors.length,
    manifestFingerprint: createHash('sha256').update(JSON.stringify(approvalData)).digest('hex'),
    pendingMigrationIds: approvalData.pendingMigrationIds,
    approvedPendingMigrationIds: approvalData.approvedPendingMigrationIds,
    errors: approvalData.errors.map(sanitizeDiagnostic),
  })
}

for (const filename of ['database-preflight.json', 'database-baseline.json']) {
  const database = await readJson(filename)
  if (database) {
    await writeChecksummedJson(filename, {
      reportVersion: 1,
      startedAt: database.startedAt,
      checkedAt: database.checkedAt,
      commitSha: database.commitSha ?? process.env.GITHUB_SHA ?? 'unknown',
      githubRunId: database.githubRunId ?? process.env.GITHUB_RUN_ID ?? 'unknown',
      targetEnvironment: typeof database.targetEnvironment === 'string' ? database.targetEnvironment : process.env.MARKETHUB_TARGET ?? 'unknown',
      expectedProjectReference: database.expectedProjectReference ?? process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF ?? null,
      passed: database.passed === true,
      status: database.status,
      databaseIdentity: null,
      checks: (database.checks ?? []).map((check) => ({ ...check, message: check.message ? sanitizeDiagnostic(check.message) : undefined })),
      issues: (database.issues ?? []).map(sanitizeDiagnostic),
      errors: (database.errors ?? []).map((error) => ({ ...error, message: sanitizeDiagnostic(error.message) })),
      publicSchemaFingerprint: database.publicSchemaFingerprint ?? null,
      expectedPublicSchemaFingerprint: database.expectedPublicSchemaFingerprint ?? null,
      schemaProvenance: database.schemaProvenance ?? undefined,
      evidenceReferences: database.evidenceReferences ?? undefined,
    })
  }
}

await writeChecksummedJson('preflight-manifest.json', manifest)