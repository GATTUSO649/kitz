import 'dotenv/config'
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import {
  buildSelectiveRestoreList,
  isRestoreRequiredSupabaseHelper,
  isSupabaseManagedFunctionSignature,
  resolveRestoreConnectionTarget,
  SUPABASE_MANAGED_SCHEMAS,
  validateArchiveSha256,
  validateRestoreTargetIdentity,
} from './postgres-recovery-policy.mjs'
import { CloudflareR2Store, normalizeR2Config } from './cloudflare-r2.mjs'
import {
  escapePgpass,
  redactPostgresSecrets,
  sha256File,
  validateRestoreTarget,
} from './markethub-postgres-backup.mjs'
import {
  createPrivateDirectory,
  resolvePostgresTlsConfiguration,
  selectBackupDatabaseUrl,
  validateBackupRole,
  validateBackupRoleName,
  validatePostgresServiceTls,
  writePrivateFile,
  writeTemporaryCaFile,
} from './postgres-tls-config.mjs'

function argument(name, fallback) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : fallback
}

function resolvePostgresTool(name) {
  const candidates = [
    process.env.PG_BIN_DIR ? path.join(process.env.PG_BIN_DIR, process.platform === 'win32' ? `${name}.exe` : name) : null,
    process.platform === 'win32' ? path.join(process.env['ProgramFiles'] || 'C:\\Program Files', 'PostgreSQL', '19', 'bin', `${name}.exe`) : null,
  ].filter(Boolean)
  for (const candidate of candidates) {
    try {
      const result = spawnSync(candidate, ['--version'], { encoding: 'utf8', windowsHide: true })
      if (result.status === 0) return candidate
    } catch {}
  }
  const probe = spawnSync(name, ['--version'], { encoding: 'utf8', windowsHide: true })
  if (probe.status === 0) return name
  throw new Error(`PostgreSQL tool ${name} is unavailable.`)
}

function runCommand(command, args, env) {
  const result = spawnSync(command, args, { env, encoding: 'utf8', windowsHide: true, maxBuffer: 20 * 1024 * 1024 })
  return { exitCode: result.status, signal: result.signal, stdout: String(result.stdout ?? ''), stderr: String(result.stderr ?? '') }
}

function supabaseProjectReference(url) {
  const direct = /^db\.([a-z0-9-]+)\.supabase\.co$/i.exec(url.hostname)?.[1]
  const pooled = /^[a-z_][a-z0-9_]*\.([a-z0-9-]+)$/i.exec(decodeURIComponent(url.username))?.[1]
  return (direct ?? pooled)?.toLowerCase() ?? null
}

function serviceValue(value, label) {
  const text = String(value)
  if (/[\r\n]/.test(text)) throw new Error(`${label} contains a newline and cannot be placed in a libpq service file.`)
  return text.replaceAll('\\', '\\\\')
}

export function restoreVerificationPassed({ mismatches, missingSequences, missingFunctions, managedSchemasChanged, restoreIdentityMatches, roleIssues = [] }) {
  return Array.isArray(mismatches) && mismatches.length === 0
    && Array.isArray(missingSequences) && missingSequences.length === 0
    && Array.isArray(missingFunctions) && missingFunctions.length === 0
    && Array.isArray(roleIssues) && roleIssues.length === 0
    && managedSchemasChanged === false
    && restoreIdentityMatches === true
}

const requiredRestoreRoles = ['admin_runtime', 'kitz_runtime']

function postgresBoolean(value) {
  return value === true || value === 't' || value === 'true'
}

export function verifyRestoreRuntimeRoles(rows, { requirePrivileges = true } = {}) {
  const issues = []
  const byName = new Map((rows ?? []).map((row) => [row.role_name, row]))
  for (const roleName of requiredRestoreRoles) {
    const role = byName.get(roleName)
    if (!role || !postgresBoolean(role.role_exists)) {
      issues.push(`Required isolated restore role ${roleName} does not exist.`)
      continue
    }
    if (postgresBoolean(role.can_login)) issues.push(`Isolated restore role ${roleName} must be NOLOGIN.`)
    for (const attribute of ['superuser', 'create_database', 'create_role', 'replication', 'bypass_rls', 'inherited_elevation', 'public_create', 'marketplace_create']) {
      if (postgresBoolean(role[attribute])) issues.push(`Isolated restore role ${roleName} has disallowed ${attribute.replaceAll('_', ' ')} privileges.`)
    }
    if (Number(role.owned_application_objects ?? 0) > 0) issues.push(`Isolated restore role ${roleName} owns application objects.`)
    if (requirePrivileges && !postgresBoolean(role.public_usage)) issues.push(`Isolated restore role ${roleName} lacks USAGE on public.`)
    if (requirePrivileges && !postgresBoolean(role.required_privileges)) issues.push(`Isolated restore role ${roleName} lacks its required minimum table or sequence privileges.`)
  }
  return issues
}

export function restoreIdentityMatchesExpected({ initial, final, expectedDatabase, expectedProjectReference }) {
  return Boolean(initial && final
    && initial.database === expectedDatabase
    && final.database === expectedDatabase
    && initial.host && final.host === initial.host
    && initial.role && final.role === initial.role
    && initial.projectReference === expectedProjectReference
    && final.projectReference === expectedProjectReference)
}

const restoreRoleInspectionQuery = `
WITH RECURSIVE required(role_name) AS (
  VALUES ('admin_runtime'::name), ('kitz_runtime'::name)
), memberships(member_oid, role_oid) AS (
  SELECT member, roleid FROM pg_auth_members
  UNION
  SELECT memberships.member_oid, parent.roleid
  FROM memberships
  JOIN pg_auth_members AS parent ON parent.member = memberships.role_oid
)
SELECT required.role_name::text AS role_name,
       role.oid IS NOT NULL AS role_exists,
       COALESCE(role.rolcanlogin, false) AS can_login,
       COALESCE(role.rolsuper, false) AS superuser,
       COALESCE(role.rolcreatedb, false) AS create_database,
       COALESCE(role.rolcreaterole, false) AS create_role,
       COALESCE(role.rolreplication, false) AS replication,
       COALESCE(role.rolbypassrls, false) AS bypass_rls,
       CASE WHEN role.oid IS NULL OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'public') THEN false
            ELSE has_schema_privilege(role.oid, 'public', 'USAGE') END AS public_usage,
       CASE WHEN role.oid IS NULL OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'public') THEN false
            ELSE has_schema_privilege(role.oid, 'public', 'CREATE') END AS public_create,
       CASE WHEN role.oid IS NULL OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'marketplace') THEN false
            ELSE has_schema_privilege(role.oid, 'marketplace', 'CREATE') END AS marketplace_create,
       EXISTS (
         SELECT 1 FROM memberships
         JOIN pg_roles AS inherited ON inherited.oid = memberships.role_oid
         WHERE memberships.member_oid = role.oid
           AND (inherited.rolsuper OR inherited.rolcreatedb OR inherited.rolcreaterole
             OR inherited.rolreplication OR inherited.rolbypassrls)
       ) AS inherited_elevation,
       (SELECT count(*)::integer FROM pg_class AS relation
         JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
         WHERE namespace.nspname IN ('public', 'marketplace') AND relation.relowner = role.oid) AS owned_application_objects,
       CASE
         WHEN role.rolname = 'admin_runtime'
           THEN CASE WHEN to_regclass('public.admin_users') IS NULL
             OR to_regclass('public.admin_sessions') IS NULL
             OR to_regclass('public.admin_login_attempts') IS NULL
             OR to_regclass('public.admin_login_attempts_id_seq') IS NULL THEN false
             ELSE has_table_privilege(role.oid, 'public.admin_users', 'SELECT')
               AND has_table_privilege(role.oid, 'public.admin_sessions', 'SELECT')
               AND has_any_column_privilege(role.oid, 'public.admin_login_attempts', 'INSERT')
               AND has_sequence_privilege(role.oid, 'public.admin_login_attempts_id_seq', 'USAGE')
             END
         WHEN role.rolname = 'kitz_runtime'
           THEN CASE WHEN to_regclass('public.monitoring_events') IS NULL
             OR to_regclass('public.monitoring_events_id_seq') IS NULL THEN false
             ELSE has_table_privilege(role.oid, 'public.monitoring_events', 'SELECT')
               AND has_table_privilege(role.oid, 'public.monitoring_events', 'INSERT')
               AND has_table_privilege(role.oid, 'public.monitoring_events', 'UPDATE')
               AND has_table_privilege(role.oid, 'public.monitoring_events', 'DELETE')
               AND has_sequence_privilege(role.oid, 'public.monitoring_events_id_seq', 'USAGE')
             END
         ELSE false
       END AS required_privileges
FROM required
LEFT JOIN pg_roles AS role ON role.rolname = required.role_name
ORDER BY required.role_name
`

function parseRoleInspection(text) {
  const columns = ['role_name', 'role_exists', 'can_login', 'superuser', 'create_database', 'create_role', 'replication', 'bypass_rls', 'public_usage', 'public_create', 'marketplace_create', 'inherited_elevation', 'owned_application_objects', 'required_privileges']
  return String(text ?? '').trim().split(/\r?\n/).filter(Boolean).map((line) => {
    const values = line.split('|')
    return Object.fromEntries(columns.map((column, index) => [column, index === 12 ? Number(values[index]) : values[index]]))
  })
}

function normalizedFunctionSignature(signature) {
  return String(signature ?? '').trim().toLowerCase().replace(/^public\./, '').replace(/\s+/g, '')
}

export function addRecoveryReportChecksum(report) {
  delete report.reportChecksum
  report.reportChecksum = createHash('sha256').update(JSON.stringify(report)).digest('hex')
  return report
}

async function main() {
  let archivePath = argument('--archive')
  const r2DownloadRequested = argument('--r2-download', 'false').toLowerCase() === 'true'
  const r2UploadRequested = argument('--r2-upload', 'false').toLowerCase() === 'true'
  const outputDirectory = path.resolve(argument('--output-dir', path.join(process.env.USERPROFILE || os.homedir(), 'Documents', 'MarketHub-Backups')))
  const reportMetadata = {
    reportVersion: 1,
    commitSha: process.env.GITHUB_SHA ?? 'local',
    githubRunId: process.env.GITHUB_RUN_ID ?? 'local',
    targetEnvironment: process.env.MARKETHUB_TARGET ?? 'unknown',
    expectedProjectReference: (process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF || '').trim().toLowerCase() || null,
    expectedRestoreProjectReference: (process.env.MARKETHUB_OWNER_CONFIRMED_RESTORE_PROJECT_REF || process.env.MARKETPLACE_OWNER_CONFIRMED_RESTORE_PROJECT_REF || '').trim().toLowerCase() || null,
  }

  await fs.mkdir(outputDirectory, { recursive: true, mode: 0o700 })

  const r2VarsConfigured = ['MARKETHUB_R2_ACCOUNT_ID','MARKETHUB_R2_BUCKET','MARKETHUB_R2_REGION','MARKETHUB_R2_ENDPOINT','MARKETHUB_R2_ACCESS_KEY_ID','MARKETHUB_R2_SECRET_ACCESS_KEY'].some((name) => process.env[name]?.trim())
  const uploadRecoveryReportToR2 = async (report) => {
    if (!r2UploadRequested && !r2VarsConfigured) return null
    const r2Config = normalizeR2Config(process.env)
    const r2Store = new CloudflareR2Store({ config: r2Config })
    const projectReference = (process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF || '').trim().toLowerCase()
    const uploaded = await r2Store.uploadRecoveryReport({ projectReference, backupIdentity: report.backupIdentity, report })
    addRecoveryReportChecksum(report)
    return uploaded
  }
  if (r2DownloadRequested) {
    const r2BackupIdentity = (argument('--r2-backup-id') || process.env.MARKETHUB_BACKUP_IDENTITY || '').trim().toLowerCase()
    const r2ProjectReference = (process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF || '').trim().toLowerCase()
    if (r2DownloadRequested && (!r2BackupIdentity || !r2ProjectReference)) {
      throw new Error('R2 recovery download requires MARKETHUB_BACKUP_IDENTITY and MARKETHUB_OWNER_CONFIRMED_PROJECT_REF.')
    }
    if (r2DownloadRequested || r2BackupIdentity) {
      const r2Config = normalizeR2Config(process.env)
      const r2Store = new CloudflareR2Store({ config: r2Config })
      const downloadDirectory = await createPrivateDirectory(outputDirectory, { prefix: 'r2-recovery-download-' }).then((result) => result.directory)
      const downloaded = await r2Store.downloadBackup({ projectReference: r2ProjectReference, backupIdentity: r2BackupIdentity, destinationDirectory: downloadDirectory })
      archivePath = downloaded.archivePath
    }
  }

  if (!archivePath) throw new Error('Provide --archive or --r2-download with an R2 backup identity.')
  const sourceUrlRaw = selectBackupDatabaseUrl(process.env)
  const restoreUrlRaw = process.env.MARKETPLACE_RESTORE_DATABASE_URL?.trim()
  if (!sourceUrlRaw) throw new Error('Set MARKETPLACE_BACKUP_DATABASE_URL for the verified backup source.')
  if (!restoreUrlRaw) throw new Error('Set MARKETPLACE_RESTORE_DATABASE_URL for a separate isolated restore database.')

  await fs.mkdir(outputDirectory, { recursive: true })
  const credentialRun = await createPrivateDirectory(os.tmpdir(), { prefix: 'markethub-recovery-credentials-' })
  try {
  const tls = resolvePostgresTlsConfiguration(process.env, {
    connectionName: 'MarketHub recovery PostgreSQL connection',
  })
  let rootCertSetting = tls.sslRootCert
  if (tls.mode === 'explicit-ca' && !rootCertSetting) {
    rootCertSetting = writeTemporaryCaFile(credentialRun.directory, tls.caContents, 'recovery-supabase-ca.pem').replaceAll('\\', '/')
  }
  const sourceUrl = new URL(sourceUrlRaw)
  const restoreUrl = new URL(restoreUrlRaw)
  validateBackupRole(sourceUrlRaw)
  validateBackupRole(restoreUrlRaw)
  const sourceProject = supabaseProjectReference(sourceUrl)
  const restoreProject = supabaseProjectReference(restoreUrl)
  const ownerProject = (process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF || '').trim().toLowerCase()
  const configuredProject = (process.env.MARKETHUB_SUPABASE_PROJECT_REF || '').trim().toLowerCase()
  if (!ownerProject || ownerProject !== configuredProject || ownerProject !== sourceProject) {
    throw new Error('Backup source project does not match the matching owner-confirmed Supabase project references.')
  }
  const confirmedRestoreProject = (process.env.MARKETHUB_OWNER_CONFIRMED_RESTORE_PROJECT_REF || process.env.MARKETPLACE_OWNER_CONFIRMED_RESTORE_PROJECT_REF || '').trim().toLowerCase()
  const restoreProjectSetting = (process.env.MARKETPLACE_RESTORE_PROJECT_REF || '').trim().toLowerCase()
  if (!restoreProjectSetting || !confirmedRestoreProject || restoreProjectSetting !== confirmedRestoreProject) {
    throw new Error('Set matching MARKETPLACE_RESTORE_PROJECT_REF and MARKETHUB_OWNER_CONFIRMED_RESTORE_PROJECT_REF for the isolated project.')
  }
  const confirmedRestoreHost = (process.env.MARKETHUB_OWNER_CONFIRMED_RESTORE_DATABASE_HOST || process.env.MARKETPLACE_OWNER_CONFIRMED_RESTORE_DATABASE_HOST || '').trim().toLowerCase()
  const restoreHostSetting = (process.env.MARKETPLACE_RESTORE_DATABASE_HOST || '').trim().toLowerCase()
  validateRestoreTargetIdentity({
    sourceProjectRef: sourceProject,
    restoreProjectRef: restoreProject,
    ownerConfirmedRestoreProjectRef: confirmedRestoreProject,
    sourceHost: sourceUrl.hostname,
    restoreHost: restoreUrl.hostname,
    ownerConfirmedRestoreHost: confirmedRestoreHost,
    restoreDatabase: decodeURIComponent(restoreUrl.pathname.replace(/^\//, '') || 'postgres'),
  })
  if (restoreHostSetting && restoreHostSetting !== restoreUrl.hostname.toLowerCase()) {
    throw new Error('MARKETPLACE_RESTORE_DATABASE_HOST differs from the restore URL host.')
  }
  const sourceDatabase = decodeURIComponent(sourceUrl.pathname.replace(/^\//, '') || 'postgres')
  const restoreDatabase = decodeURIComponent(restoreUrl.pathname.replace(/^\//, '') || 'postgres')
  const restoreConnection = resolveRestoreConnectionTarget({
    restoreUrl,
    confirmedRestoreHost: confirmedRestoreHost,
    poolerHost: process.env.MARKETPLACE_RESTORE_POOLER_HOST || process.env.MARKETPLACE_DATABASE_HOST,
  })
  if (sourceDatabase !== 'postgres') throw new Error('Backup source database must be postgres.')
  const productionService = 'markethub-recovery-source'
  const restoreService = 'markethub-isolated-restore'
  const sourcePort = sourceUrl.port || '5432'
  const restorePort = restoreUrl.port || '5432'
  const serviceFile = path.join(credentialRun.directory, 'pg_service.conf')
  const passFile = path.join(credentialRun.directory, 'pgpass.conf')
  const serviceConfig = [
    `[${productionService}]`,
    `host=${serviceValue(sourceUrl.hostname, 'Source host')}`,
    `port=${sourcePort}`,
    `dbname=${serviceValue(sourceDatabase, 'Source database')}`,
    `user=${serviceValue(decodeURIComponent(sourceUrl.username), 'Source login')}`,
    `sslmode=${tls.sslMode}`,
    `sslrootcert=${rootCertSetting}`,
    'connect_timeout=30',
    '',
    `[${restoreService}]`,
    `host=${serviceValue(restoreConnection.connectionHost, 'Restore host')}`,
    `port=${restorePort}`,
    `dbname=${serviceValue(restoreDatabase, 'Restore database')}`,
    `user=${serviceValue(restoreConnection.connectionUsername, 'Restore login')}`,
    `sslmode=${tls.sslMode}`,
    `sslrootcert=${rootCertSetting}`,
    'connect_timeout=30',
    '',
  ].join('\n')
  const passConfig = [
    `${sourceUrl.hostname}:${sourcePort}:${sourceDatabase}:${decodeURIComponent(sourceUrl.username)}:${escapePgpass(decodeURIComponent(sourceUrl.password))}`,
    `${restoreConnection.connectionHost}:${restorePort}:${restoreDatabase}:${restoreConnection.connectionUsername}:${escapePgpass(decodeURIComponent(restoreConnection.connectionUrl.password))}`,
    '',
  ].join('\n')
  await writePrivateFile(serviceFile, serviceConfig)
  await writePrivateFile(passFile, passConfig)
  const baseEnv = {
    ...process.env,
    PGSERVICEFILE: serviceFile,
    PGPASSFILE: passFile,
    PGCONNECT_TIMEOUT: '30',
    PGSSLMODE: tls.sslMode,
    PGSSLROOTCERT: rootCertSetting,
  }
  validatePostgresServiceTls(serviceConfig, [productionService, restoreService], {
    ...tls,
    sslRootCert: rootCertSetting,
  })
  let archiveStat
  try { archiveStat = await fs.stat(archivePath) } catch { throw new Error('Backup archive does not exist.') }
  if (!archiveStat.isFile() || archiveStat.size === 0) throw new Error('Backup archive is missing or empty.')

  const psqlTool = resolvePostgresTool('psql')
  const pgRestoreTool = resolvePostgresTool('pg_restore')
  const archiveList = runCommand(pgRestoreTool, ['--list', archivePath], baseEnv)
  if (archiveList.exitCode !== 0 || !archiveList.stdout.trim()) throw new Error('Backup archive is unreadable by pg_restore --list.')

  const identityQuery = `SELECT current_database() AS database, inet_server_addr()::text AS host, current_user AS role_name`
  const sourceIdentityResult = runCommand(psqlTool, [`--dbname=service=${productionService}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', '--field-separator=|', `--command=${identityQuery}`], baseEnv)
  const restoreIdentityResult = runCommand(psqlTool, [`--dbname=service=${restoreService}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', '--field-separator=|', `--command=${identityQuery}`], baseEnv)
  if (sourceIdentityResult.exitCode !== 0 || restoreIdentityResult.exitCode !== 0) {
    const sourceDetail = redactPostgresSecrets(sourceIdentityResult.stderr, process.env)
    const restoreDetail = redactPostgresSecrets(restoreIdentityResult.stderr, process.env)
    throw new Error(`Could not verify source or restore database identity. source=${sourceDetail || 'no stderr'}; restore=${restoreDetail || 'no stderr'}`)
  }

  const parseIdentity = (text) => {
    const parts = text.trim().split('|')
    return { database: parts[0] || null, host: parts[1] || null, role: parts[2] || null }
  }
  const productionIdentity = parseIdentity(sourceIdentityResult.stdout)
  const restoreIdentity = parseIdentity(restoreIdentityResult.stdout)
  productionIdentity.projectReference = sourceProject
  restoreIdentity.projectReference = restoreProject
  if (productionIdentity.role) validateBackupRoleName(productionIdentity.role)
  if (restoreIdentity.role) validateBackupRoleName(restoreIdentity.role)
  if (productionIdentity.database !== sourceDatabase || restoreIdentity.database !== restoreDatabase) {
    throw new Error('Connected database identity does not match the configured source or isolated restore database.')
  }
  validateRestoreTarget(restoreIdentity, productionIdentity)

  const initialRoleInspection = runCommand(psqlTool, [`--dbname=service=${restoreService}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', '--field-separator=|', `--command=${restoreRoleInspectionQuery}`], baseEnv)
  if (initialRoleInspection.exitCode !== 0) throw new Error('Could not inspect required roles on the isolated restore project.')
  const initialRoleRows = parseRoleInspection(initialRoleInspection.stdout)
  const initialRoleIssues = verifyRestoreRuntimeRoles(initialRoleRows, { requirePrivileges: false })
  if (initialRoleIssues.length) throw new Error(`Isolated restore role validation failed: ${initialRoleIssues.join(' ')}`)

  const sha256 = await sha256File(archivePath)
  let manifestSha256 = null
  let backupIdentity = null
  const manifestPath = path.join(path.dirname(archivePath), 'backup-manifest.json')
  try {
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'))
    manifestSha256 = manifest?.archive?.sha256 ?? null
    backupIdentity = manifest?.backupId ?? null
    if (manifest.status !== 'BACKUP_VERIFIED'
      || manifest.reportVersion !== 1
      || manifest.commitSha !== (process.env.GITHUB_SHA ?? 'local')
      || manifest.githubRunId !== (process.env.GITHUB_RUN_ID ?? 'local')
      || manifest.targetEnvironment !== (process.env.MARKETHUB_TARGET ?? 'unknown')
      || manifest.expectedProjectReference !== ownerProject
      || manifest.databaseIdentity?.projectReference !== sourceProject
      || manifest.databaseIdentity?.database !== sourceDatabase
      || manifest.databaseIdentity?.endpointHost?.toLowerCase() !== sourceUrl.hostname.toLowerCase()
      || manifest.archive?.sizeBytes !== archiveStat.size
      || !Number.isFinite(Date.parse(manifest.completedAt))) {
      throw new Error('Backup manifest status, identity, size, or completion time does not match the selected archive and source.')
    }
  } catch {}
  if (!manifestSha256 || !backupIdentity) throw new Error('A verified backup-manifest.json with backup identity and archive checksum is required for restore rehearsal.')
  const expectedSha256 = argument('--expected-sha256')
  validateArchiveSha256(sha256, manifestSha256, expectedSha256)

  const tableInventoryResult = runCommand(psqlTool, [`--dbname=service=${productionService}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', '--field-separator=|', "--command=SELECT n.nspname || '|' || c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','marketplace') AND c.relkind IN ('r','p','f','m') ORDER BY n.nspname,c.relname"], baseEnv)
  const sequenceInventoryResult = runCommand(psqlTool, [`--dbname=service=${productionService}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', '--field-separator=|', "--command=SELECT n.nspname || '|' || c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','marketplace') AND c.relkind='S' ORDER BY n.nspname,c.relname"], baseEnv)
  const functionInventoryResult = runCommand(psqlTool, [`--dbname=service=${productionService}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', '--field-separator=|', "--command=SELECT n.nspname || '|' || p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','marketplace') ORDER BY n.nspname,p.oid::regprocedure::text"], baseEnv)
  if ([tableInventoryResult, sequenceInventoryResult, functionInventoryResult].some((result) => result.exitCode !== 0)) {
    throw new Error('Could not discover source application table, sequence, or function inventory.')
  }
  const sourceTables = tableInventoryResult.stdout.trim().split(/\r?\n/).filter(Boolean).map((row) => row.replace('|', '.'))
  const sourceSequences = sequenceInventoryResult.stdout.trim().split(/\r?\n/).filter(Boolean).map((row) => row.replace('|', '.'))
  const sourceFunctions = functionInventoryResult.stdout.trim().split(/\r?\n/).filter(Boolean).map((row) => row.split('|').slice(1).join('|'))

  const targetFunctionInventoryBefore = runCommand(psqlTool, [`--dbname=service=${restoreService}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', '--field-separator=|', "--command=SELECT n.nspname || '|' || p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','marketplace') ORDER BY n.nspname,p.oid::regprocedure::text"], baseEnv)
  if (targetFunctionInventoryBefore.exitCode !== 0) throw new Error('Could not inspect existing isolated restore functions.')
  const targetFunctionsBefore = targetFunctionInventoryBefore.stdout.trim().split(/\r?\n/).filter(Boolean).map((row) => row.split('|').slice(1).join('|'))
  const targetFunctionsBeforeNormalized = new Set(targetFunctionsBefore.map(normalizedFunctionSignature))
  const functionsToRestore = sourceFunctions.filter((signature) => !isSupabaseManagedFunctionSignature(signature)
    || (isRestoreRequiredSupabaseHelper(signature) && !targetFunctionsBeforeNormalized.has(normalizedFunctionSignature(signature))))

  const existingTargetTables = []
  for (const table of sourceTables) {
    const existing = runCommand(psqlTool, [`--dbname=service=${restoreService}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', `--command=SELECT to_regclass('${table}') IS NOT NULL`], baseEnv)
    if (existing.exitCode === 0 && existing.stdout.trim().toLowerCase() === 't') existingTargetTables.push(table)
  }
  if (existingTargetTables.length) {
    throw new Error(`Refusing restore because isolated target already contains application tables: ${existingTargetTables.slice(0,20).join(', ')}${existingTargetTables.length > 20 ? ` and ${existingTargetTables.length-20} more` : ''}.`)
  }

  const managedBeforeResult = runCommand(psqlTool, [`--dbname=service=${restoreService}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', '--field-separator=|', `--command=SELECT n.nspname || '|' || c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname = ANY(ARRAY['${SUPABASE_MANAGED_SCHEMAS.join("','")}']) AND c.relkind IN ('r','p','v','m','S') ORDER BY n.nspname,c.relname`], baseEnv)
  if (managedBeforeResult.exitCode !== 0) throw new Error('Could not capture isolated target Supabase-managed schema inventory.')
  const managedBefore = managedBeforeResult.stdout.trim()

  const restorePlan = buildSelectiveRestoreList(archiveList.stdout, {
    applicationSchemas: ['public', 'marketplace'],
    applicationFunctions: functionsToRestore,
  })
  const restoreListPath = path.join(credentialRun.directory, 'restore.allowlist.txt')
  await writePrivateFile(restoreListPath, restorePlan.listText)

  const restore = runCommand(pgRestoreTool, ['--exit-on-error', '--single-transaction', '--no-owner', '--no-acl', `--use-list=${restoreListPath}`, `--dbname=service=${restoreService}`, archivePath], baseEnv)
  if (restore.exitCode !== 0) {
    const report = {
      ...reportMetadata,
      status: 'failed',
      completedAt: new Date().toISOString(),
      backupIdentity,
      archive: { path: archivePath, sizeBytes: archiveStat.size, sha256 },
      productionIdentity,
      restoreIdentity,
      restoreRuntimeRoles: initialRoleRows,
      roleIssues: initialRoleIssues,
      restoreExitCode: restore.exitCode,
      restoreSignal: restore.signal,
      failureReason: redactPostgresSecrets(restore.stderr, process.env),
      BACKUP_RESTORE_VERIFIED: false,
    }
    const reportPath = path.join(outputDirectory, `recovery-verification-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
    report.reportReference = reportPath
    addRecoveryReportChecksum(report)
    await uploadRecoveryReportToR2(report)
    addRecoveryReportChecksum(report)
    await fs.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 })
    throw new Error(`Restore rehearsal failed. Report: ${reportPath}`)
  }

  async function tableCounts(tables, service) {
    const counts = {}
    for (const table of tables) {
      const safeTable = table.replace(/'/g, "''")
      const q = `SELECT CASE WHEN to_regclass('${safeTable}') IS NULL THEN NULL ELSE (SELECT count(*)::bigint FROM ${table}) END AS row_count`
      const result = runCommand(psqlTool, [`--dbname=service=${service}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', `--command=${q}`], baseEnv)
      counts[table] = result.exitCode === 0 && /^\d+$/.test(result.stdout.trim()) ? Number(result.stdout.trim()) : null
    }
    return counts
  }

  const sourceCounts = await tableCounts(sourceTables, productionService)
  const restoredCounts = await tableCounts(sourceTables, restoreService)
  const mismatches = sourceTables.filter((table) => {
    const sourceCount = sourceCounts[table]
    const restoredCount = restoredCounts[table]
    return sourceCount === null || restoredCount === null || sourceCount !== restoredCount
  })

  const missingSequences = []
  for (const sequence of sourceSequences) {
    const result = runCommand(psqlTool, [`--dbname=service=${restoreService}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', `--command=SELECT to_regclass('${sequence}') IS NOT NULL`], baseEnv)
    if (result.exitCode !== 0 || result.stdout.trim().toLowerCase() !== 't') missingSequences.push(sequence)
  }

  const targetFunctionResult = runCommand(psqlTool, [`--dbname=service=${restoreService}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', '--field-separator=|', "--command=SELECT n.nspname || '|' || p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','marketplace') ORDER BY n.nspname,p.oid::regprocedure::text"], baseEnv)
  const targetFunctions = targetFunctionResult.exitCode === 0
    ? targetFunctionResult.stdout.trim().split(/\r?\n/).filter(Boolean).map((row) => row.split('|').slice(1).join('|'))
    : []
  const functionsRequiredAfterRestore = sourceFunctions.filter((signature) => !isSupabaseManagedFunctionSignature(signature)
    || isRestoreRequiredSupabaseHelper(signature))
  const targetFunctionSignatures = new Set(targetFunctions.map(normalizedFunctionSignature))
  const missingFunctions = functionsRequiredAfterRestore.filter((signature) => !targetFunctionSignatures.has(normalizedFunctionSignature(signature)))

  const finalRoleInspection = runCommand(psqlTool, [`--dbname=service=${restoreService}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', '--field-separator=|', `--command=${restoreRoleInspectionQuery}`], baseEnv)
  const restoreRuntimeRoles = finalRoleInspection.exitCode === 0 ? parseRoleInspection(finalRoleInspection.stdout) : []
  const roleIssues = finalRoleInspection.exitCode === 0
    ? verifyRestoreRuntimeRoles(restoreRuntimeRoles)
    : ['Could not verify required isolated restore roles and privileges after restore.']

  const managedAfterResult = runCommand(psqlTool, [`--dbname=service=${restoreService}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', '--field-separator=|', `--command=SELECT n.nspname || '|' || c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname = ANY(ARRAY['${SUPABASE_MANAGED_SCHEMAS.join("','")}']) AND c.relkind IN ('r','p','v','m','S') ORDER BY n.nspname,c.relname`], baseEnv)
  const managedAfter = managedAfterResult.exitCode === 0 ? managedAfterResult.stdout.trim() : null
  const managedSchemasChanged = managedBefore !== managedAfter

  const finalRestoreIdentityResult = runCommand(psqlTool, [`--dbname=service=${restoreService}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', '--field-separator=|', `--command=${identityQuery}`], baseEnv)
  const finalRestoreIdentity = finalRestoreIdentityResult.exitCode === 0 ? parseIdentity(finalRestoreIdentityResult.stdout) : null
  if (finalRestoreIdentity) finalRestoreIdentity.projectReference = restoreProject
  const restoreIdentityMatches = restoreIdentityMatchesExpected({
    initial: restoreIdentity,
    final: finalRestoreIdentity,
    expectedDatabase: restoreDatabase,
    expectedProjectReference: confirmedRestoreProject,
  })

  const restoreVerified = restoreVerificationPassed({
    mismatches,
    missingSequences,
    missingFunctions,
    roleIssues,
    managedSchemasChanged,
    restoreIdentityMatches: Boolean(restoreIdentityMatches),
  })
  const report = {
    ...reportMetadata,
    status: restoreVerified ? 'verified' : 'failed',
    completedAt: new Date().toISOString(),
    backupIdentity,
    archive: { path: archivePath, sizeBytes: archiveStat.size, sha256 },
    productionIdentity,
    restoreIdentity,
    pgRestoreListReadable: true,
    pgRestoreExitCode: restore.exitCode,
    sourceCounts,
    restoredCounts,
    mismatches,
    sourceTableCount: sourceTables.length,
    missingSequences,
    missingFunctions,
    restoreRuntimeRoles,
    roleIssues,
    managedSchemasChanged,
    managedSchemaInventoryBefore: managedBefore,
    managedSchemaInventoryAfter: managedAfter,
    finalRestoreIdentity,
    selectiveRestoreEntryCount: restorePlan.includedEntryCount,
    monitoringEvents: { sourceCount: sourceCounts['public.monitoring_events'] ?? null, restoredCount: restoredCounts['public.monitoring_events'] ?? null },
    restoreVerified,
    BACKUP_RESTORE_VERIFIED: restoreVerified,
  }
  const reportPath = path.join(outputDirectory, `recovery-verification-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
  report.reportReference = reportPath
  addRecoveryReportChecksum(report)
  await uploadRecoveryReportToR2(report)
  addRecoveryReportChecksum(report)
  await fs.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 })

  if (!restoreVerified) throw new Error(`Recovery verification failed. Row mismatches: ${mismatches.length}; missing sequences: ${missingSequences.length}; missing functions: ${missingFunctions.length}; managed schemas changed: ${managedSchemasChanged}; identity mismatch: ${!restoreIdentityMatches}. Report: ${reportPath}`)
  process.stdout.write(JSON.stringify(report, null, 2) + '\n')
  process.stdout.write(`Recovery verification report written to ${reportPath}\n`)
  } finally {
    await credentialRun.cleanup().catch((cleanupError) => {
      process.stderr.write(`${redactPostgresSecrets(cleanupError instanceof Error ? cleanupError.message : String(cleanupError), process.env)}\n`)
    })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    const message = redactPostgresSecrets(error instanceof Error ? error.message : String(error), process.env)
    const outputDirectory = path.resolve(argument('--output-dir', path.join(process.env.USERPROFILE || os.homedir(), 'Documents', 'MarketHub-Backups')))
    const failure = addRecoveryReportChecksum({
      reportVersion: 1,
      commitSha: process.env.GITHUB_SHA ?? 'local',
      githubRunId: process.env.GITHUB_RUN_ID ?? 'local',
      targetEnvironment: process.env.MARKETHUB_TARGET ?? 'unknown',
      expectedProjectReference: (process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF || '').trim().toLowerCase() || null,
      expectedRestoreProjectReference: (process.env.MARKETHUB_OWNER_CONFIRMED_RESTORE_PROJECT_REF || process.env.MARKETPLACE_OWNER_CONFIRMED_RESTORE_PROJECT_REF || '').trim().toLowerCase() || null,
      status: 'failed',
      completedAt: new Date().toISOString(),
      restoreVerified: false,
      BACKUP_RESTORE_VERIFIED: false,
      failureReason: message,
    })
    fs.mkdir(outputDirectory, { recursive: true }).then(() => fs.writeFile(
      path.join(outputDirectory, `recovery-verification-startup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`),
      `${JSON.stringify(failure, null, 2)}\n`,
      { mode: 0o600 },
    )).catch(() => {})
    process.stderr.write(`${message}\n`)
    process.exitCode = 1
  })
}
