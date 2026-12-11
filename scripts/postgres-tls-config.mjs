import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { X509Certificate } from 'node:crypto'
import { spawnSync } from 'node:child_process'

export function normalizeCaPem(value) {
  if (typeof value !== 'string') return undefined
  const pem = value.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n').trim()
  return pem || undefined
}

export function validateCaPem(pem, connectionName = 'PostgreSQL') {
  if (!pem || !pem.includes('-----BEGIN CERTIFICATE-----') || !pem.includes('-----END CERTIFICATE-----')) {
    throw new Error(`${connectionName}: configured CA must contain a PEM X.509 certificate.`)
  }
  let certificate
  try {
    certificate = new X509Certificate(pem)
  } catch {
    throw new Error(`${connectionName}: configured CA is not a valid X.509 certificate.`)
  }
  if (!certificate.ca) throw new Error(`${connectionName}: configured certificate is not a CA certificate.`)
  const now = Date.now()
  if (Date.parse(certificate.validFrom) > now || Date.parse(certificate.validTo) < now) {
    throw new Error(`${connectionName}: configured CA certificate is outside its validity period.`)
  }
  return pem
}

export function selectBackupDatabaseUrl(env = process.env) {
  return env.MARKETPLACE_BACKUP_DATABASE_URL?.trim()
    || env.MARKETHUB_APPROVED_BACKUP_DATABASE_URL?.trim()
    || null
}

export function selectBackupConnectionCandidates(env = process.env) {
  const primary = selectBackupDatabaseUrl(env)
  if (!primary) return []
  const direct = env.MARKETPLACE_BACKUP_DIRECT_DATABASE_URL?.trim()
  return [...new Set([direct, primary].filter(Boolean))]
}

export function parsePgDumpMajorVersion(versionOutput) {
  const match = /\bpg_dump\s+\(PostgreSQL\)\s+(\d+)\./i.exec(String(versionOutput ?? ''))
    || /\b(\d+)\.(\d+)(?:\.\d+)?\b/.exec(String(versionOutput ?? ''))
  return match ? Number(match[1]) : null
}

export function validateBackupServerIdentity(actual, expected) {
  const mismatches = []
  for (const key of ['database', 'role', 'serverPort', 'projectReference']) {
    if (expected[key] != null && String(actual[key]).toLowerCase() !== String(expected[key]).toLowerCase()) mismatches.push(key)
  }
  if (expected.serverMajor != null && Number(actual.serverMajor) !== Number(expected.serverMajor)) mismatches.push('serverMajor')
  if (expected.endpointHost != null && String(actual.endpointHost).toLowerCase() !== String(expected.endpointHost).toLowerCase()) mismatches.push('endpointHost')
  if (mismatches.length) throw new Error(`Connected PostgreSQL identity differs from approved target (${mismatches.join(', ')}).`)
  return true
}

export function validateBackupClientCompatibility(clientMajor, serverMajor) {
  if (!Number.isInteger(clientMajor) || !Number.isInteger(serverMajor)) throw new Error('Could not determine pg_dump or PostgreSQL server major version.')
  if (clientMajor < serverMajor) throw new Error(`pg_dump major ${clientMajor} is older than PostgreSQL server major ${serverMajor}; install a compatible PostgreSQL client.`)
  return true
}

export function parsePgRestoreToc(listing) {
  const text = String(listing ?? '')
  const schemas = new Set()
  const tables = new Set()
  const tableData = new Set()
  const sequences = new Set()
  const functions = new Set()
  let tocEntries = 0

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!/^\d+;/.test(line)) continue
    tocEntries += 1
    const bodyMatch = /^\d+;\s+(.*)$/s.exec(line)
    const body = bodyMatch?.[1] ?? ''

    let match = /(?:^|\s)SCHEMA\s+-\s+([^\s]+)/.exec(body)
    if (match) { schemas.add(match[1]); continue }

    match = /(?:^|\s)TABLE DATA\s+([^\s]+)\s+([^\s]+)/.exec(body)
    if (match) { tableData.add(`${match[1]}.${match[2]}`); continue }

    match = /(?:^|\s)TABLE\s+([^\s]+)\s+([^\s]+)/.exec(body)
    if (match) { tables.add(`${match[1]}.${match[2]}`); continue }

    match = /(?:^|\s)SEQUENCE(?: SET)?\s+([^\s]+)\s+([^\s]+)/.exec(body)
    if (match) { sequences.add(`${match[1]}.${match[2]}`); continue }

    match = /(?:^|\s)FUNCTION\s+([^\s]+)\s+([^\s]+)\(/.exec(body)
    if (match) functions.add(`${match[1]}.${match[2]}`)
  }

  return { tocEntries, schemas: [...schemas].sort(), tables: [...tables].sort(), tableData: [...tableData].sort(), sequences: [...sequences].sort(), functions: [...functions].sort() }
}

export function validateBackupArchiveContents(listing, inventory = null) {
  const toc = parsePgRestoreToc(listing)
  if (!toc.tocEntries) throw new Error('Backup archive TOC is empty or unreadable.')

  const liveInventory = inventory ?? {
    schemas: ['public', 'marketplace'],
    tables: ['public.monitoring_events'],
    sequences: [],
    functions: [],
  }
  const expectedSchemas = [...new Set(liveInventory.schemas ?? [])].filter((schema) => ['public', 'marketplace'].includes(schema))
  const missingSchemas = expectedSchemas.filter((schema) => {
    if (toc.schemas.includes(schema)) return false
    return !toc.tables.some((qualifiedTable) => qualifiedTable.startsWith(`${schema}.`))
      && !toc.tableData.some((qualifiedTable) => qualifiedTable.startsWith(`${schema}.`))
  })
  if (missingSchemas.length) throw new Error(`Backup archive does not represent application schemas: ${missingSchemas.join(', ')}.`)

  const missingTables = (liveInventory.tables ?? []).filter((qualifiedTable) => !toc.tables.includes(qualifiedTable))
  if (missingTables.length) throw new Error(`Backup archive is missing live application tables: ${missingTables.slice(0, 20).join(', ')}${missingTables.length > 20 ? ` and ${missingTables.length - 20} more` : ''}.`)

  const missingSequences = (liveInventory.sequences ?? []).filter((qualifiedSequence) => !toc.sequences.includes(qualifiedSequence))
  if (missingSequences.length) throw new Error(`Backup archive is missing live sequences: ${missingSequences.slice(0, 20).join(', ')}${missingSequences.length > 20 ? ` and ${missingSequences.length - 20} more` : ''}.`)

  if (!toc.tables.includes('public.monitoring_events')) throw new Error('Backup archive is missing required table public.monitoring_events.')
  if (!toc.tableData.includes('public.monitoring_events')) throw new Error('Backup archive is missing TABLE DATA for public.monitoring_events.')

  const liveFunctionCount = Number(liveInventory.functionCount ?? (liveInventory.functions ?? []).length)
  if (liveFunctionCount > 0) {
    const applicationFunctionEntries = toc.functions.filter((qualifiedFunction) => /^(?:public|marketplace)\./.test(qualifiedFunction))
    if (!applicationFunctionEntries.length) throw new Error('Backup archive does not contain functions from the live public or marketplace application schemas.')
  }

  return {
    entries: toc.tocEntries,
    requiredEntries: expectedSchemas.map((schema) => `${schema} schema or objects`),
    schemas: toc.schemas,
    tables: toc.tables,
    tableData: toc.tableData,
    sequences: toc.sequences,
    functions: toc.functions,
  }
}

export function validateBackupRoleName(role, extraRejectedRoles = []) {
  const rejected = new Set(['kitz_runtime', 'markethub_runtime', 'markethub_migrator', ...extraRejectedRoles])
  if (rejected.has(String(role).trim().toLowerCase())) {
    throw new Error(`Refusing backup with application or migration role ${role}. Configure an owner-approved backup-capable database login.`)
  }
  return role
}

export function validateBackupRole(rawUrl, extraRejectedRoles = []) {
  const parsed = new URL(rawUrl)
  const username = decodeURIComponent(parsed.username)
  const role = username.includes('.') ? username.split('.')[0] : username
  return validateBackupRoleName(role, extraRejectedRoles)
}

export function libpqMajorVersion(environment = process.env) {
  const candidates = []
  if (environment.PG_BIN_DIR) {
    candidates.push(path.join(environment.PG_BIN_DIR, process.platform === 'win32' ? 'psql.exe' : 'psql'))
  }
  if (process.platform === 'win32') {
    candidates.push(path.join(environment.ProgramFiles || 'C:\\Program Files', 'PostgreSQL', '19', 'bin', 'psql.exe'))
  }
  candidates.push('psql')
  for (const candidate of candidates) {
    const result = spawnSync(candidate, ['--version'], { encoding: 'utf8', windowsHide: true })
    if (result.status === 0) {
      const match = /\b(\d+)\.(\d+)(?:\.\d+)?\b/.exec(`${result.stdout}${result.stderr}`)
      if (match) return Number(match[1])
    }
  }
  return null
}

export function supportsSslRootCertSystem(libpqMajor) {
  return Number.isInteger(libpqMajor) && libpqMajor >= 17
}

export function windowsAclArguments(directory, sid) {
  if (!/^S-1-\d+(?:-\d+)+$/.test(String(sid))) throw new Error('Current Windows user SID could not be validated.')
  return [directory, '/inheritance:r', '/grant:r', `*${sid}:(OI)(CI)F`]
}

export function isCurrentUserOnlyWindowsAclArguments(args) {
  return Array.isArray(args)
    && args.includes('/inheritance:r')
    && args.some((value) => /^\*S-1-\d+(?:-\d+)+:\(OI\)\(CI\)F$/.test(value))
}

function commandResult(command, args) {
  return spawnSync(command, args, { encoding: 'utf8', windowsHide: true })
}

async function applyCurrentUserAcl(directory, { run = commandResult } = {}) {
  const identity = run('whoami.exe', ['/user', '/fo', 'csv', '/nh'])
  const sid = /\bS-1-\d+(?:-\d+)+\b/.exec(`${identity.stdout ?? ''} ${identity.stderr ?? ''}`)?.[0]
  if (identity.status !== 0 || !sid) throw new Error('Could not determine the current Windows user SID to protect backup files.')
  const result = run('icacls.exe', windowsAclArguments(directory, sid))
  if (result.status !== 0) throw new Error('Could not restrict backup directory access to the current Windows user with icacls.')
}

export async function createPrivateDirectory(baseDirectory, {
  prefix = 'markethub-backup-',
  platform = process.platform,
  run = commandResult,
} = {}) {
  await fsp.mkdir(baseDirectory, { recursive: true })
  const directory = await fsp.mkdtemp(path.join(baseDirectory, prefix))
  try {
    if (platform === 'win32') {
      await applyCurrentUserAcl(directory, { run })
    } else {
      await fsp.chmod(directory, 0o700)
      const permissions = (await fsp.stat(directory)).mode & 0o777
      if (permissions !== 0o700) throw new Error('Could not restrict backup directory permissions to mode 0700.')
    }
  } catch (error) {
    await fsp.rm(directory, { recursive: true, force: true }).catch(() => {})
    throw error
  }
  let cleaned = false
  return {
    directory,
    async cleanup() {
      if (cleaned) return
      cleaned = true
      const root = path.resolve(baseDirectory)
      const resolved = path.resolve(directory)
      if (path.dirname(resolved) !== root || !path.basename(resolved).startsWith(prefix)) {
        throw new Error('Refusing to clean a directory not uniquely created by this backup run.')
      }
      await fsp.rm(resolved, { recursive: true, force: true })
    },
  }
}

export async function writePrivateFile(filename, contents) {
  const handle = await fsp.open(filename, 'wx', process.platform === 'win32' ? undefined : 0o600)
  try {
    await handle.writeFile(contents, 'utf8')
    await handle.sync()
  } finally {
    await handle.close()
  }
  if (process.platform !== 'win32') {
    await fsp.chmod(filename, 0o600)
    if (((await fsp.stat(filename)).mode & 0o777) !== 0o600) throw new Error('Could not restrict credential file permissions to mode 0600.')
  }
}

export function resolvePostgresTlsConfiguration(environment = process.env, {
  libpqMajor = libpqMajorVersion(environment),
  connectionName = 'PostgreSQL',
} = {}) {
  const contents = normalizeCaPem(environment.MARKETPLACE_DATABASE_CA)
    || normalizeCaPem(environment.SUPABASE_CA_CERT)
  const caFileValue = environment.MARKETPLACE_DATABASE_CA_FILE?.trim()
    || environment.SUPABASE_CA_CERT_FILE?.trim()

  let caContents = contents
  let caFile = caFileValue ? path.resolve(caFileValue) : null

  if (caFile) {
    try {
      if (!fs.statSync(caFile).isFile()) throw new Error('not a file')
      const fileContents = validateCaPem(fs.readFileSync(caFile, 'utf8'), connectionName)
      if (caContents && caContents !== fileContents) throw new Error(`${connectionName}: configured CA contents do not match the configured CA file.`)
      if (!caContents) caContents = fileContents
    } catch (error) {
      if (error.message?.includes(connectionName)) throw error
      throw new Error(`${connectionName}: configured CA file could not be read: ${caFile}`)
    }
  } else if (caContents) {
    caContents = validateCaPem(caContents, connectionName)
  }

  if (caContents) {
    return {
      mode: 'explicit-ca',
      sslMode: 'verify-full',
      caContents,
      caFile,
      sslRootCert: caFile || null,
      nodeSsl: { ca: caContents, rejectUnauthorized: true },
    }
  }

  if (supportsSslRootCertSystem(libpqMajor)) {
    return {
      mode: 'system-trust',
      sslMode: 'verify-full',
      caContents: null,
      caFile: null,
      sslRootCert: 'system',
      nodeSsl: { rejectUnauthorized: true },
    }
  }

  throw new Error(`${connectionName}: certificate verification is required. Configure MARKETPLACE_DATABASE_CA or MARKETPLACE_DATABASE_CA_FILE (fallback SUPABASE_CA_CERT or SUPABASE_CA_CERT_FILE). The installed libpq does not support sslrootcert=system.`)
}

export function writeTemporaryCaFile(directory, caContents, filename = 'supabase-ca.pem') {
  const pem = validateCaPem(caContents)
  const target = path.join(directory, filename)
  fs.writeFileSync(target, pem, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
  return target
}

export function parsePostgresServiceFile(contents) {
  const services = new Map()
  let current = null
  for (const rawLine of String(contents ?? '').split(/\r?\n/)) {
    const line = rawLine.trim()
    const section = /^\[([^\]]+)\]$/.exec(line)
    if (section) {
      current = section[1].trim()
      services.set(current, {})
      continue
    }
    if (!current || !line || line.startsWith('#') || line.startsWith(';')) continue
    const equals = line.indexOf('=')
    if (equals <= 0) continue
    const key = line.slice(0, equals).trim().toLowerCase()
    const value = line.slice(equals + 1).trim()
    services.get(current)[key] = value
  }
  return services
}

export function validatePostgresServiceTls(contents, serviceNames, tls, connectionName = 'PostgreSQL service file') {
  const services = parsePostgresServiceFile(contents)
  for (const serviceName of serviceNames) {
    const service = services.get(serviceName)
    if (!service) throw new Error(`${connectionName}: missing [${serviceName}] service entry.`)
    const sslMode = (service.sslmode || '').toLowerCase()
    if (sslMode !== 'verify-full') {
      throw new Error(`${connectionName}: [${serviceName}] must use sslmode=verify-full. Never use prefer, require, allow, disable, or verify-ca.`)
    }
    if (tls.sslRootCert === 'system') {
      if (service.sslrootcert !== 'system') {
        throw new Error(`${connectionName}: [${serviceName}] sslrootcert must be system for system-trust verification.`)
      }
    } else if (tls.sslRootCert) {
      if (path.resolve(service.sslrootcert || '') !== path.resolve(tls.sslRootCert)) {
        throw new Error(`${connectionName}: [${serviceName}] sslrootcert does not match the validated explicit CA file.`)
      }
    }
  }
  return true
}
