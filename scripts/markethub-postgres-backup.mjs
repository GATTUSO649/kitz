import 'dotenv/config'
import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'
import { createReadStream } from 'node:fs'
import os from 'node:os'
import { spawn, spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { buildPgDumpArguments, classifyArchiveSchemas, SUPABASE_MANAGED_SCHEMAS } from './postgres-recovery-policy.mjs'
import { CloudflareR2Store, normalizeR2Config } from './cloudflare-r2.mjs'
import {
  createPrivateDirectory,
  parsePgDumpMajorVersion,
  resolvePostgresTlsConfiguration,
  selectBackupConnectionCandidates,
  validateBackupArchiveContents,
  validateBackupClientCompatibility,
  validateBackupRole,
  validateBackupRoleName,
  validateBackupServerIdentity,
  validatePostgresServiceTls,
  writePrivateFile,
  writeTemporaryCaFile,
} from './postgres-tls-config.mjs'

const activeChildren = new Set()
let requestedSignal = null

function forwardSignal(signal) {
  requestedSignal = signal
  for (const child of activeChildren) child.kill(signal)
}

function argument(name, fallback) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : fallback
}

export function redactPostgresSecrets(text, secrets = {}) {
  let result = String(text ?? '')
  result = result.replace(/postgres(?:ql)?:\/\/[^\s"'<>)]+/gi, '[REDACTED DATABASE URL]')
  for (const value of Object.values(secrets)) {
    if (typeof value === 'string' && value.length >= 4) result = result.split(value).join('[REDACTED]')
  }
  return result.replace(/\b(?:password|pass|token|secret)\s*=\s*[^\s]+/gi, '$1=[REDACTED]')
}

export function safeBackupArchiveName(date = new Date(), id = crypto.randomUUID()) {
  return `markethub-shared-postgres-${date.toISOString().replace(/[:.]/g, '-')}-${id}.dump`
}

export function escapePgpass(value) {
  return String(value).replaceAll('\\', '\\\\').replaceAll(':', '\\:').replace(/[\r\n]/g, '')
}

export function isTransientBackupError(message, signal = null) {
  if (signal) return true
  return /unexpected eof|connection.*closed|server closed the connection|could not receive data|connection timed out|timeout expired|connection reset|broken pipe|temporarily unavailable|ssl syscall|econnreset|etimedout|enotfound/i.test(String(message))
}

function runCommandSync(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', windowsHide: true })
  return { exitCode: result.status, stdout: String(result.stdout ?? ''), stderr: String(result.stderr ?? '') }
}

export async function sha256File(filename) {
  const hash = crypto.createHash('sha256')
  for await (const chunk of createReadStream(filename)) hash.update(chunk)
  return hash.digest('hex')
}

export function addBackupReportChecksum(report) {
  delete report.reportChecksum
  report.reportChecksum = crypto.createHash('sha256').update(JSON.stringify(report)).digest('hex')
  return report
}

export function archiveReportFromPgRestoreList(exitCode, stdout) {
  const text = String(stdout ?? '')
  const readable = exitCode === 0 && text.trim().length > 0
  const entries = exitCode === 0 ? (text.match(/^\d+;/gm) ?? []).length : 0
  return { readable, entries }
}

export function isInterruptedBackup(exitCode, archiveSize) {
  return exitCode !== 0 || !Number.isFinite(archiveSize) || archiveSize <= 0
}

export function backupAttemptSucceeded(exitCode, archiveSize, pgRestoreListExitCode) {
  return exitCode === 0 && archiveSize > 0 && pgRestoreListExitCode === 0
}

export function resolveDerivedBackupTarget(configuredHost, primaryHost, configuredMajor, serverMajor) {
  const host = String(configuredHost || primaryHost).trim().toLowerCase()
  if (!host || host !== String(primaryHost).trim().toLowerCase()) {
    throw new Error('MARKETPLACE_BACKUP_DATABASE_URL host differs from MARKETHUB_EXPECTED_BACKUP_HOST.')
  }
  return { host, major: null }
}

export function resolveDerivedPostgresMajor(configuredMajor, serverMajor) {
  const major = configuredMajor ? Number(configuredMajor) : Number(serverMajor)
  if (!Number.isInteger(major) || major <= 0) throw new Error('Could not derive a valid PostgreSQL server major version.')
  if (Number(serverMajor) !== major) throw new Error('Configured PostgreSQL major differs from the live server major.')
  return major
}

export function resolveBackupMode(value = 'full-database') {
  if (!['application-only', 'full-database'].includes(value)) throw new Error('Unsupported --backup-mode. Use application-only or full-database.')
  return value
}

export function validateArchiveForRestore(archiveExists, archiveSize) {
  if (!archiveExists) throw new Error('Backup archive does not exist.')
  if (!Number.isFinite(archiveSize) || archiveSize <= 0) throw new Error('Backup archive is missing or empty.')
  return true
}

export function validateRestoreTarget(restoreIdentity, productionIdentity) {
  const sameDatabase = restoreIdentity.database === productionIdentity.database
  const sameHost = restoreIdentity.host?.toLowerCase() === productionIdentity.host?.toLowerCase()
  const sameProject = restoreIdentity.projectReference && productionIdentity.projectReference
    && restoreIdentity.projectReference.toLowerCase() === productionIdentity.projectReference.toLowerCase()
  if ((sameDatabase && sameHost) || sameProject) throw new Error('Restore target matches the production database or Supabase project. Refuse production restore.')
  if (!restoreIdentity.database || !restoreIdentity.host) throw new Error('Restore target identity is incomplete.')
  return true
}

function parseUrl(raw, variableName) {
  let parsed
  try { parsed = new URL(raw) } catch { throw new Error(`${variableName} is not a valid PostgreSQL URL.`) }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) throw new Error(`${variableName} must use PostgreSQL.`)
  return parsed
}

function projectReference(parsed) {
  const username = decodeURIComponent(parsed.username)
  const direct = /^db\.([a-z0-9-]+)\.supabase\.co$/i.exec(parsed.hostname)?.[1]
  const pooler = /^[a-z_][a-z0-9_]*\.([a-z0-9-]+)$/i.exec(username)?.[1]
  return (direct ?? pooler)?.toLowerCase() ?? null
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
  throw new Error(`PostgreSQL tool ${name} is not available. Add PostgreSQL 19 bin to PATH or set PG_BIN_DIR.`)
}

function runCommand(command, args, env) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    activeChildren.add(child)
    const stdout = []
    const stderr = []
    let launchError = null
    child.stdout.on('data', (chunk) => stdout.push(chunk))
    child.stderr.on('data', (chunk) => stderr.push(chunk))
    child.once('error', (error) => { launchError = error })
    child.once('close', (exitCode, signal) => {
      activeChildren.delete(child)
      resolve({
        exitCode: exitCode ?? 1,
        signal,
        launchError,
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
      })
    })
  })
}

async function main() {
  const retries = Math.max(1, Math.min(5, Number(argument('--retries', '3')) || 3))
  const r2UploadRequested = argument('--r2-upload', 'false').toLowerCase() === 'true'
  const backupMode = resolveBackupMode(argument('--backup-mode', 'full-database'))
  const outputBase = path.resolve(argument('--output-dir', path.join(process.env.USERPROFILE || os.homedir(), 'Documents', 'MarketHub-Backups')))
  await fs.mkdir(outputBase, { recursive: true })

  const urls = selectBackupConnectionCandidates(process.env)
  if (!urls.length) throw new Error('Set MARKETPLACE_BACKUP_DATABASE_URL. Runtime DATABASE_URL is never used for backups.')

  const tls = resolvePostgresTlsConfiguration(process.env, { connectionName: 'MarketHub backup PostgreSQL connection' })
  const pgDumpTool = resolvePostgresTool('pg_dump')
  const pgRestoreTool = resolvePostgresTool('pg_restore')
  const psqlTool = resolvePostgresTool('psql')
  const pgDumpVersion = runCommandSync(pgDumpTool, ['--version'])
  const pgDumpMajor = parsePgDumpMajorVersion(pgDumpVersion.stdout)
  if (!pgDumpMajor) throw new Error('Could not determine pg_dump version.')

  const confirmedProject = (process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF || '').trim().toLowerCase()
  const configuredProject = (process.env.MARKETHUB_SUPABASE_PROJECT_REF || '').trim().toLowerCase()
  const ownerProject = (process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF || '').trim().toLowerCase()
  if (!confirmedProject || !configuredProject || configuredProject !== ownerProject) {
    throw new Error('Set matching MARKETHUB_SUPABASE_PROJECT_REF and owner-confirmed MARKETHUB_OWNER_CONFIRMED_PROJECT_REF before backup.')
  }
  const primaryBackupHost = parseUrl(urls.at(-1), 'MARKETPLACE_BACKUP_DATABASE_URL').hostname.toLowerCase()
  const configuredBackupHost = (process.env.MARKETHUB_EXPECTED_BACKUP_HOST || '').trim().toLowerCase()
  const derivedTarget = resolveDerivedBackupTarget(configuredBackupHost, primaryBackupHost, null, null)
  const expectedBackupHost = derivedTarget.host

  const outputRun = await createPrivateDirectory(outputBase, { prefix: 'marketplace-backup-' })
  const credentialRun = await createPrivateDirectory(os.tmpdir(), { prefix: 'markethub-credentials-' })
  const onSignal = (signal) => forwardSignal(signal)
  process.once('SIGINT', onSignal)
  process.once('SIGTERM', onSignal)
  let finalArchivePath = null
  let finalManifestPath = null
  let manifestWritten = false
  const backupId = crypto.randomUUID()
  const startedAt = new Date().toISOString()
  const reportMetadata = {
    reportVersion: 1,
    commitSha: process.env.GITHUB_SHA ?? 'local',
    githubRunId: process.env.GITHUB_RUN_ID ?? 'local',
    targetEnvironment: process.env.MARKETHUB_TARGET ?? 'unknown',
    expectedProjectReference: confirmedProject,
  }

  try {
    const rootCertSetting = tls.mode === 'system-trust'
      ? 'system'
      : writeTemporaryCaFile(credentialRun.directory, tls.caContents, 'supabase-ca.pem').replaceAll('\\', '/')
    const serviceFile = path.join(credentialRun.directory, 'pg_service.conf')
    const passFile = path.join(credentialRun.directory, 'pgpass.conf')
    const serviceEntries = []
    const passEntries = []
    const candidates = []

    for (let index = 0; index < urls.length; index += 1) {
      const parsed = parseUrl(urls[index], index === 0 ? 'MARKETPLACE_BACKUP_DATABASE_URL' : 'MARKETPLACE_BACKUP_DIRECT_DATABASE_URL')
      const role = validateBackupRole(urls[index])
      const projectRef = projectReference(parsed)
      const database = decodeURIComponent(parsed.pathname.replace(/^\//, '') || 'postgres')
      const username = decodeURIComponent(parsed.username)
      const password = decodeURIComponent(parsed.password)
      const expectedPort = Number(parsed.port || '5432')
      if (projectRef !== confirmedProject) throw new Error('Backup URL Supabase project does not match the owner-confirmed project reference.')
      if (index < urls.length - 1) {
        const expectedDirectHost = (process.env.MARKETHUB_EXPECTED_DIRECT_BACKUP_HOST || '').trim().toLowerCase()
        if (!expectedDirectHost || parsed.hostname.toLowerCase() !== expectedDirectHost) throw new Error('Optional direct backup URL host must match MARKETHUB_EXPECTED_DIRECT_BACKUP_HOST.')
      } else if (parsed.hostname.toLowerCase() !== expectedBackupHost) {
        throw new Error('Primary backup URL host does not match MARKETHUB_EXPECTED_BACKUP_HOST.')
      }
      if (database !== (process.env.MARKETPLACE_DATABASE_NAME || 'postgres')) throw new Error('Backup URL database does not match MARKETPLACE_DATABASE_NAME.')
      if (!parsed.password) throw new Error('Backup URL must include a password without printing it to the terminal.')
      const serviceName = `backup-${index}`
      const serviceValues = [
        `host=${parsed.hostname}`,
        `port=${expectedPort}`,
        `dbname=${database}`,
        `user=${username}`,
        `sslmode=${tls.sslMode}`,
        `sslrootcert=${rootCertSetting}`,
        'connect_timeout=30',
      ]
      serviceEntries.push(`[${serviceName}]\n${serviceValues.join('\n')}\n`)
      passEntries.push(`${parsed.hostname}:${expectedPort}:${database}:${username}:${escapePgpass(password)}`)
      candidates.push({ serviceName, parsed, role, projectRef, database, username, expectedPort })
    }

    await writePrivateFile(serviceFile, `# Per-run private libpq services\n${serviceEntries.join('\n')}`)
    await writePrivateFile(passFile, `${passEntries.join('\n')}\n`)
    const baseEnv = { ...process.env, PGSERVICEFILE: serviceFile, PGPASSFILE: passFile, PGCONNECT_TIMEOUT: '30', PGSSLMODE: tls.sslMode, PGSSLROOTCERT: rootCertSetting }
    validatePostgresServiceTls(await fs.readFile(serviceFile, 'utf8'), candidates.map(({ serviceName }) => serviceName), { ...tls, sslRootCert: rootCertSetting })

    let selected = null
    let selectedIdentity = null
    let applicationInventory = null
    let lastConnectionError = null
    for (const candidate of candidates) {
      const probe = await runCommand(psqlTool, [`--dbname=service=${candidate.serviceName}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', '--field-separator=|', '--command=SELECT current_database(), current_user, inet_server_port(), current_setting(\'server_version\'), current_setting(\'server_version_num\'), inet_server_addr()::text, (SELECT count(*) FROM public.monitoring_events), (SELECT rolsuper OR pg_has_role(rolname, \'pg_read_all_data\', \'USAGE\') FROM pg_roles WHERE rolname=current_user)'], baseEnv)
      if (probe.exitCode !== 0) {
        lastConnectionError = redactPostgresSecrets(probe.stderr, process.env)
        continue
      }
      const [database, role, serverPortText, serverVersion, serverVersionNumText, serverAddress, monitoringRowsText, backupPrivilegeText] = probe.stdout.trim().split('|')
      const serverMajor = Math.floor(Number(serverVersionNumText) / 10000)
      const derivedMajor = resolveDerivedPostgresMajor(process.env.MARKETHUB_EXPECTED_POSTGRES_MAJOR, serverMajor)
      const expectedMajor = derivedMajor
      validateBackupServerIdentity({
        database,
        role,
        serverPort: Number(serverPortText),
        projectReference: candidate.projectRef,
        serverMajor,
        endpointHost: candidate.parsed.hostname.toLowerCase(),
      }, {
        database: process.env.MARKETPLACE_DATABASE_NAME || 'postgres',
        role: candidate.role,
        serverPort: candidate.expectedPort,
        projectReference: confirmedProject,
        serverMajor: expectedMajor,
        endpointHost: candidate.parsed.hostname.toLowerCase(),
      })
      validateBackupClientCompatibility(pgDumpMajor, serverMajor)
      validateBackupRoleName(role)
      if (String(backupPrivilegeText).trim().toLowerCase() !== 't') {
        throw new Error(`Backup role ${role} lacks superuser or pg_read_all_data read privileges; refusing backup.`)
      }
      const monitoringRows = Number(monitoringRowsText)
      if (!Number.isSafeInteger(monitoringRows) || monitoringRows < 0) {
        throw new Error('Monitoring events row count is not visible to the backup role; refusing to certify a complete backup.')
      }
      const schemaProbe = await runCommand(psqlTool, [`--dbname=service=${candidate.serviceName}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', '--field-separator=|', "--command=SELECT n.nspname || '|' || CASE WHEN has_schema_privilege(current_user,n.oid,'USAGE') THEN 'true' ELSE 'false' END FROM pg_namespace n WHERE n.nspname NOT LIKE 'pg_%' AND n.nspname <> 'information_schema' ORDER BY n.nspname"], baseEnv)
      const tableProbe = await runCommand(psqlTool, [`--dbname=service=${candidate.serviceName}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', '--field-separator=|', "--command=SELECT n.nspname || '|' || c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','marketplace') AND c.relkind IN ('r','p','f','m') ORDER BY n.nspname,c.relname"], baseEnv)
      const sequenceProbe = await runCommand(psqlTool, [`--dbname=service=${candidate.serviceName}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', '--field-separator=|', "--command=SELECT n.nspname || '|' || c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','marketplace') AND c.relkind='S' ORDER BY n.nspname,c.relname"], baseEnv)
      const functionProbe = await runCommand(psqlTool, [`--dbname=service=${candidate.serviceName}`, '--set=ON_ERROR_STOP=1', '--tuples-only', '--no-align', "--command=SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','marketplace')"], baseEnv)
      if ([schemaProbe, tableProbe, sequenceProbe, functionProbe].some((result) => result.exitCode !== 0)) {
        throw new Error('Could not discover the live application schema inventory required for backup verification.')
      }

      const systemSchemas = new Set(['auth','drizzle','extensions','graphql','graphql_public','pgbouncer','realtime','storage','supabase_migrations','vault','information_schema'])
      const visibleSchemas = schemaProbe.stdout.split(/\r?\n/).map((row) => row.trim()).filter(Boolean).map((row) => {
        const [name, accessible] = row.split('|')
        return { name, accessible: accessible === 'true' }
      })
      const inaccessibleSchemas = visibleSchemas.filter((schema) => !schema.accessible).map((schema) => schema.name)
      if (inaccessibleSchemas.includes('public') || inaccessibleSchemas.includes('marketplace')) {
        throw new Error(`Backup role cannot access required application schemas: ${inaccessibleSchemas.filter((name) => ['public','marketplace'].includes(name)).join(', ')}.`)
      }
      const applicationSchemas = visibleSchemas.map((schema) => schema.name).filter((name) => !systemSchemas.has(name))
      for (const requiredSchema of ['public','marketplace']) {
        if (!visibleSchemas.some((schema) => schema.name === requiredSchema && schema.accessible)) {
          throw new Error(`Required application schema ${requiredSchema} is missing or inaccessible.`)
        }
        if (!applicationSchemas.includes(requiredSchema)) applicationSchemas.push(requiredSchema)
      }
      const tables = tableProbe.stdout.split(/\r?\n/).map((row) => row.trim()).filter(Boolean).map((row) => {
        const [schema, table] = row.split('|')
        return `${schema}.${table}`
      })
      const sequences = sequenceProbe.stdout.split(/\r?\n/).map((row) => row.trim()).filter(Boolean).map((row) => {
        const [schema, sequence] = row.split('|')
        return `${schema}.${sequence}`
      })
      const functionCount = Number(functionProbe.stdout.trim())
      if (!Number.isSafeInteger(functionCount) || functionCount < 0) throw new Error('Could not determine live application function count.')
      applicationInventory = {
        schemas: [...new Set(applicationSchemas)].sort(),
        excludedSystemSchemas: visibleSchemas.map((schema) => schema.name).filter((name) => systemSchemas.has(name)).sort(),
        inaccessibleSchemas,
        tables,
        sequences,
        functionCount,
      }

      selected = candidate
      selectedIdentity = {
        projectReference: candidate.projectRef,
        database,
        endpointHost: candidate.parsed.hostname,
        serverAddress,
        serverPort: Number(serverPortText),
        role,
        serverVersion,
        serverMajor,
        pgDumpVersion: pgDumpVersion.stdout.trim(),
        monitoringEventsRows: monitoringRows,
        applicationInventory,
        tlsMode: tls.mode,
      }
      break
    }
    if (!selected) throw new Error(`Could not connect to any explicitly configured backup URL: ${lastConnectionError || 'connection failed'}`)

    finalArchivePath = path.join(outputRun.directory, safeBackupArchiveName())
    finalManifestPath = path.join(outputRun.directory, 'backup-manifest.json')
    if (await fs.stat(finalArchivePath).then(() => true).catch(() => false)) throw new Error('Unique backup archive path unexpectedly exists; refusing to overwrite it.')
    const attemptResults = []
    for (let attempt = 1; attempt <= retries; attempt += 1) {
      if (requestedSignal) throw new Error(`Backup interrupted by ${requestedSignal}.`)
      const pgDumpArgs = buildPgDumpArguments(backupMode, applicationInventory.schemas)
      const dump = await runCommand(pgDumpTool, [
        ...pgDumpArgs,
        `--file=${finalArchivePath}`, `--dbname=service=${selected.serviceName}`,
      ], baseEnv)
      const archiveSize = await fs.stat(finalArchivePath).then((stat) => stat.size).catch(() => 0)
      let list = { exitCode: 1, stdout: '', stderr: 'pg_dump did not complete successfully.' }
      let archiveContents = null
      if (dump.exitCode === 0 && archiveSize > 0) {
        list = await runCommand(pgRestoreTool, ['--list', finalArchivePath], baseEnv)
        if (list.exitCode === 0) archiveContents = validateBackupArchiveContents(list.stdout, applicationInventory)
      }
      if (dump.exitCode === 0 && archiveSize > 0 && list.exitCode === 0 && archiveContents) {
        const digest = await sha256File(finalArchivePath)
        const completedAt = new Date().toISOString()
        const archiveClassification = classifyArchiveSchemas(archiveContents.schemas)
        const report = {
          ...reportMetadata,
          backupId,
          status: 'BACKUP_VERIFIED',
          finalRecoveryStatus: 'BACKUP VERIFIED — RESTORE PENDING',
          startedAt,
          completedAt,
          databaseIdentity: selectedIdentity,
          archive: { path: finalArchivePath, format: 'custom', sizeBytes: archiveSize, sha256: digest },
          backupMode,
          applicationSchemasIncluded: backupMode === 'application-only'
            ? ['public', 'marketplace']
            : archiveClassification.applicationSchemas,
          supabaseManagedSchemasPresent: archiveClassification.supabaseManagedSchemas,
          otherSchemasPresent: archiveClassification.otherSchemas,
          deliberatelyExcludedFromApplicationBackup: backupMode === 'application-only'
            ? SUPABASE_MANAGED_SCHEMAS
            : [],
          archiveVerification: {
            pgRestoreListPassed: true,
            tocEntries: archiveContents.entries,
            requiredEntries: archiveContents.requiredEntries,
            schemas: archiveContents.schemas,
            tables: archiveContents.tables,
            tableData: archiveContents.tableData,
            sequences: archiveContents.sequences,
            functions: archiveContents.functions,
          },
          schemaDiscovery: {
            applicationSchemas: applicationInventory.schemas,
            excludedSystemSchemas: applicationInventory.excludedSystemSchemas,
            inaccessibleSchemas: applicationInventory.inaccessibleSchemas,
            liveTableCount: applicationInventory.tables.length,
            liveSequenceCount: applicationInventory.sequences.length,
            liveFunctionCount: applicationInventory.functionCount,
          },
          attempts: attemptResults.concat({ attempt, result: 'success' }),
          restoreRehearsal: { performed: false, verified: false },
        }
        addBackupReportChecksum(report)

        const r2Configured = ['MARKETHUB_R2_ACCOUNT_ID','MARKETHUB_R2_BUCKET','MARKETHUB_R2_REGION','MARKETHUB_R2_ENDPOINT','MARKETHUB_R2_ACCESS_KEY_ID','MARKETHUB_R2_SECRET_ACCESS_KEY'].some((name) => process.env[name]?.trim())
        if (r2UploadRequested || r2Configured) {
          const r2Config = normalizeR2Config(process.env)
          const r2Store = new CloudflareR2Store({ config: r2Config })
          const r2Upload = await r2Store.uploadVerifiedBackup({
            projectReference: confirmedProject,
            backupIdentity: backupId,
            archivePath: finalArchivePath,
            manifest: report,
          })
          addBackupReportChecksum(report)
          process.stdout.write(`R2 verified backup uploaded. Archive key: ${r2Upload.archive}\n`)
          process.stdout.write(`R2 verified manifest uploaded. Manifest key: ${r2Upload.manifest}\n`)
        }
        await writePrivateFile(finalManifestPath, `${JSON.stringify(report, null, 2)}\n`)
        manifestWritten = true
        process.stdout.write(JSON.stringify(report, null, 2) + '\n')
        return
      }

      const errorText = redactPostgresSecrets(`${dump.stderr}\n${list.stderr}`, process.env)
      attemptResults.push({ attempt, dumpExitCode: dump.exitCode, dumpSignal: dump.signal, archiveSizeBytes: archiveSize, pgRestoreListExitCode: list.exitCode, error: errorText })
      await fs.rm(finalArchivePath, { force: true })
      if (!isTransientBackupError(errorText, dump.signal) || attempt === retries) break
    }

    const failure = {
      ...reportMetadata,
      backupId,
      status: 'BACKUP_FAILED',
      finalRecoveryStatus: 'NOT READY',
      startedAt,
      completedAt: new Date().toISOString(),
      databaseIdentity: selectedIdentity,
      archive: { path: finalArchivePath, sizeBytes: 0, sha256: null },
      partialArchiveRemoved: !(await fs.stat(finalArchivePath).then(() => true).catch(() => false)),
      attempts: attemptResults,
      restoreRehearsal: { performed: false, verified: false },
    }
    addBackupReportChecksum(failure)
    await writePrivateFile(finalManifestPath, `${JSON.stringify(failure, null, 2)}\n`)
    manifestWritten = true
    throw new Error(`Backup failed after ${attemptResults.length} attempt(s). Failure evidence: ${finalManifestPath}`)
  } catch (error) {
    if (finalArchivePath && !manifestWritten) await fs.rm(finalArchivePath, { force: true }).catch(() => {})
    if (!manifestWritten) {
      finalManifestPath ||= path.join(outputRun.directory, 'backup-manifest.json')
      const failure = {
        ...reportMetadata,
        backupId,
        status: 'BACKUP_FAILED',
        finalRecoveryStatus: 'NOT READY',
        startedAt,
        completedAt: new Date().toISOString(),
        failure: redactPostgresSecrets(error instanceof Error ? error.message : String(error), process.env),
        archive: { path: finalArchivePath, sizeBytes: 0, sha256: null },
        restoreRehearsal: { performed: false, verified: false },
      }
      addBackupReportChecksum(failure)
      await writePrivateFile(finalManifestPath, `${JSON.stringify(failure, null, 2)}\n`).catch(() => {})
      manifestWritten = true
    }
    throw error
  } finally {
    process.removeListener('SIGINT', onSignal)
    process.removeListener('SIGTERM', onSignal)
    await credentialRun.cleanup().catch((error) => {
      process.stderr.write(`Credential temporary directory cleanup failed: ${redactPostgresSecrets(error.message, process.env)}\n`)
    })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    process.stderr.write(`${redactPostgresSecrets(error instanceof Error ? error.message : String(error), process.env)}\n`)
    process.exitCode = 1
  })
}
