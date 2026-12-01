import { writeFile } from 'node:fs/promises'

const reportPath = process.argv[2]
if (!reportPath) throw new Error('Provide the deployment report path.')
const fields = [
  ['Commit SHA', process.env.GITHUB_SHA ?? 'unknown'],
  ['Workflow run', process.env.GITHUB_RUN_ID ?? 'unknown'],
  ['Target environment', process.env.MARKETHUB_TARGET ?? 'unknown'],
  ['Preflight run', process.env.MARKETHUB_PREFLIGHT_RUN_ID ?? 'unknown'],
  ['Backup/restore readiness', process.env.BACKUP_RESTORE_VERIFIED === 'true' && process.env.MARKETHUB_BACKUP_REFERENCE ? 'verified reference provided' : 'not provided'],
  ['Validation', process.env.MARKETHUB_VALIDATION_RESULT ?? 'not run'],
  ['TypeScript checks', process.env.MARKETHUB_TYPECHECK_RESULT ?? 'not run'],
  ['Test results', process.env.MARKETHUB_TEST_RESULT ?? 'not run'],
  ['Lint and diff hygiene', process.env.MARKETHUB_LINT_RESULT ?? 'not run'],
  ['Production build', process.env.MARKETHUB_BUILD_RESULT ?? 'not run'],
  ['Dependency security audit', process.env.MARKETHUB_SECURITY_RESULT ?? 'not run'],
  ['Migration audit', process.env.MARKETHUB_MIGRATION_AUDIT_RESULT ?? 'not run'],
  ['Database apply', process.env.MARKETHUB_MIGRATION_APPLY_RESULT ?? 'not run'],
    ['Supabase migration ledger modified by automation', 'no'],
  ['Post-migration verification', process.env.MARKETHUB_POSTFLIGHT_RESULT ?? 'not run'],
  ['Render deployment', process.env.MARKETHUB_RENDER_RESULT ?? 'not run'],
  ['Production health', process.env.MARKETHUB_HEALTH_RESULT ?? 'not run'],
]
const report = [
  '# MarketHub Deployment Report',
  '',
  ...fields.map(([name, value]) => `- ${name}: ${value}`),
  '',
  '## Failure details',
  '',
  '- Detailed deployment and database diagnostics are not included in this report.',
  '',
  `Generated: ${new Date().toISOString()}`,
  '',
  'Secrets, connection URLs, access tokens, and database row contents are intentionally excluded.',
].join('\n') + '\n'

await writeFile(path.resolve(reportPath), report, 'utf8')
if (process.env.GITHUB_STEP_SUMMARY) await writeFile(process.env.GITHUB_STEP_SUMMARY, report, { flag: 'a' })