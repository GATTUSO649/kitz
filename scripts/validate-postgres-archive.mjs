import 'dotenv/config'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs/promises'
import { validateBackupArchiveContents } from './postgres-tls-config.mjs'
import { classifyArchiveSchemas } from './postgres-recovery-policy.mjs'

function argument(name) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

function resolvePostgresTool(name) {
  const candidates = [
    process.env.PG_BIN_DIR ? path.join(process.env.PG_BIN_DIR, process.platform === 'win32' ? `${name}.exe` : name) : null,
    process.platform === 'win32' ? path.join(process.env.ProgramFiles || 'C:\\Program Files', 'PostgreSQL', '19', 'bin', `${name}.exe`) : null,
  ].filter(Boolean)
  for (const candidate of candidates) {
    const result = spawnSync(candidate, ['--version'], { env: process.env, encoding: 'utf8', windowsHide: true })
    if (result.status === 0) return candidate
  }
  const result = spawnSync(name, ['--version'], { env: process.env, encoding: 'utf8', windowsHide: true })
  if (result.status === 0) return name
  throw new Error(`PostgreSQL tool ${name} is unavailable.`)
}

function run(command, args) {
  const result = spawnSync(command, args, { env: process.env, encoding: 'utf8', windowsHide: true, maxBuffer: 20 * 1024 * 1024 })
  return { status: result.status ?? 1, stdout: String(result.stdout ?? ''), stderr: String(result.stderr ?? '') }
}

const archive = argument('--archive')
const service = argument('--service') || 'markethub-pooler'
if (!archive) throw new Error('Provide --archive with the protected custom-format backup path.')
const archiveStat = await fs.stat(archive).catch(() => null)
if (!archiveStat?.isFile() || archiveStat.size <= 0) throw new Error('Backup archive is missing or empty.')

if (!process.env.PGSERVICEFILE || !process.env.PGPASSFILE) {
  throw new Error('Set protected PGSERVICEFILE and PGPASSFILE environment variables before live inventory validation.')
}

const psql = resolvePostgresTool('psql')
const pgRestore = resolvePostgresTool('pg_restore')

const schemaResult = run(psql, [`--dbname=service=${service}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', '--field-separator=|', "--command=SELECT n.nspname || '|' || CASE WHEN has_schema_privilege(current_user,n.oid,'USAGE') THEN 'true' ELSE 'false' END FROM pg_namespace n WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname <> 'information_schema' ORDER BY n.nspname"])
const tableResult = run(psql, [`--dbname=service=${service}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', '--field-separator=|', "--command=SELECT n.nspname || '|' || c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','marketplace') AND c.relkind IN ('r','p','f','m') ORDER BY n.nspname,c.relname"])
const sequenceResult = run(psql, [`--dbname=service=${service}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', '--field-separator=|', "--command=SELECT n.nspname || '|' || c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','marketplace') AND c.relkind='S' ORDER BY n.nspname,c.relname"])
const functionResult = run(psql, [`--dbname=service=${service}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', "--command=SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','marketplace')"])
if ([schemaResult, tableResult, sequenceResult, functionResult].some((result) => result.status !== 0)) {
  throw new Error('Live application inventory discovery failed.')
}

const systemSchemas = new Set(['auth','drizzle','extensions','graphql','graphql_public','pgbouncer','realtime','storage','supabase_migrations','vault','information_schema'])
const visibleSchemas = schemaResult.stdout.trim().split(/\r?\n/).filter(Boolean).map((row) => {
  const [name, accessible] = row.split('|')
  return { name, accessible: accessible === 'true' }
})
for (const required of ['public', 'marketplace']) {
  if (!visibleSchemas.some((schema) => schema.name === required && schema.accessible)) throw new Error(`Required application schema ${required} is missing or inaccessible.`)
}
const applicationSchemas = visibleSchemas.map((schema) => schema.name).filter((name) => !systemSchemas.has(name))
const tables = tableResult.stdout.trim().split(/\r?\n/).filter(Boolean).map((row) => {
  const [schemaName, tableName] = row.split('|')
  return `${schemaName}.${tableName}`
})
const sequences = sequenceResult.stdout.trim().split(/\r?\n/).filter(Boolean).map((row) => {
  const [schemaName, sequenceName] = row.split('|')
  return `${schemaName}.${sequenceName}`
})
const functionCount = Number(functionResult.stdout.trim())
if (!Number.isSafeInteger(functionCount) || functionCount < 0) throw new Error('Live application function count is invalid.')

const listResult = run(pgRestore, ['--list', archive])
if (listResult.status !== 0 || !listResult.stdout.trim()) throw new Error('pg_restore --list failed for the archive.')
const inventory = {
  schemas: [...new Set(applicationSchemas)].sort(),
  excludedSystemSchemas: visibleSchemas.map((schema) => schema.name).filter((name) => systemSchemas.has(name)).sort(),
  tables,
  sequences,
  functionCount,
}
const result = validateBackupArchiveContents(listResult.stdout, inventory)
const schemaClassification = classifyArchiveSchemas(result.schemas)
process.stdout.write(JSON.stringify({
  archive,
  archiveSizeBytes: archiveStat.size,
  readableByPgRestore: true,
  tocEntries: result.entries,
  liveTableCount: tables.length,
  liveSequenceCount: sequences.length,
  liveFunctionCount: functionCount,
  applicationSchemas: inventory.schemas,
  excludedSystemSchemas: inventory.excludedSystemSchemas,
  archiveApplicationSchemas: schemaClassification.applicationSchemas,
  archiveSupabaseManagedSchemas: schemaClassification.supabaseManagedSchemas,
  archiveOtherSchemas: schemaClassification.otherSchemas,
  monitoringEventsTableIncluded: result.tables.includes('public.monitoring_events'),
  monitoringEventsDataIncluded: result.tableData.includes('public.monitoring_events'),
}, null, 2) + '\n')
