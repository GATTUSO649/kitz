import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import pg from 'pg'
import { evaluateRolePrivilegeInventory, expectedMarketplaceSequences, reconcileMarketplaceCatalog, snapshotTableContracts } from './database-reconciliation.mjs'

const { Client } = pg
const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const platformDir = path.resolve(scriptDir, '..')
let activeReportContext

function beginCheck(name, context = activeReportContext) {
  const check = { name, status: 'running', startedAt: new Date().toISOString() }
  context?.checks.push(check)
  return (status, message) => {
    check.status = status
    check.finishedAt = new Date().toISOString()
    if (message) check.message = message
  }
}

export function classifyDatabaseError(error) {
  const code = String(error?.code ?? '')
  const detail = `${code} ${String(error?.message ?? '')}`
  if (/TLS|SSL|CERT|certificate|self.signed/i.test(detail)) return { category: 'tls', message: 'TLS certificate verification failed. Confirm the current CA certificate and that the database host certificate matches the configured host.' }
  if (code === '28P01' || code === '28000') return { category: 'authentication', message: 'Database authentication failed. Confirm the protected preflight username and password are current and map to the read-only role.' }
  if (code === '42501') return { category: 'permission', message: 'The preflight role lacks permission for a required read-only check. Have the database owner review the required catalog, schema, and migration-ledger read grants.' }
  if (/^08/.test(code) || /ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|EHOSTUNREACH|ECONN|timeout exceeded|connect timeout|timed out|connection terminated/i.test(detail)) return { category: 'connection', message: 'Could not connect to the configured database. Confirm host, port, network access, and database availability.' }
  if (/^22|^23|^42/.test(code)) return { category: 'query', message: `A preflight SQL query failed${code ? ` (SQLSTATE ${code})` : ''}. Confirm the expected schemas and catalog objects exist and are readable.` }
  if (error instanceof SyntaxError) return { category: 'configuration', message: 'A required preflight configuration or schema snapshot could not be parsed. Validate its JSON syntax and rerun the read-only preflight.' }
  if (/valid PostgreSQL connection URL|must use PostgreSQL/.test(String(error?.message ?? ''))) return { category: 'configuration', message: 'A configured database URL is malformed or does not use PostgreSQL. Correct the protected URL setting without sharing its value in logs.' }
  return { category: 'preflight', message: 'Preflight could not complete. Review the failed check and confirm the protected configuration and database are available.' }
}

function sanitizeDiagnostic(value) {
  let output = String(value ?? '')
  const secrets = [
    process.env.MARKETHUB_PREFLIGHT_DATABASE_URL,
    process.env.MARKETPLACE_DATABASE_URL,
    process.env.MARKETPLACE_MIGRATION_DATABASE_URL,
    process.env.MARKETPLACE_BACKUP_DATABASE_URL,
    process.env.MARKETPLACE_BACKUP_DIRECT_DATABASE_URL,
    process.env.MARKETPLACE_RESTORE_DATABASE_URL,
    process.env.MARKETPLACE_DATABASE_CA,
    process.env.SUPABASE_ACCESS_TOKEN,
    process.env.SUPABASE_DB_PASSWORD,
    process.env.RENDER_API_KEY,
    process.env.MARKETHUB_R2_ACCESS_KEY_ID,
    process.env.MARKETHUB_R2_SECRET_ACCESS_KEY,
  ].filter((secret) => typeof secret === 'string' && secret.length > 0)
  for (const secret of secrets) output = output.split(secret).join('[REDACTED]')
  return output
    .replace(/-----BEGIN [^-]+-----[\s\S]*?-----END [^-]+-----/g, '[REDACTED CERTIFICATE]')
    .replace(/\bpostgres(?:ql)?:\/\/[^\s"'<>]+/gi, '[REDACTED DATABASE URL]')
    .replace(/((?:password|passwd|token|access[_-]?key|secret)\s*[=:]\s*)[^\s,;]+/gi, '$1[REDACTED]')
    .replace(/\bBearer\s+[^\s"'<>]+/gi, 'Bearer [REDACTED]')
}

export function trackQueries(client, label, context = activeReportContext) {
  const originalQuery = client.query.bind(client)
  let queryNumber = 0
  client.query = (...args) => {
    queryNumber += 1
    const sql = typeof args[0] === 'string' ? args[0] : args[0]?.text ?? ''
    const normalized = sql.toLowerCase()
    const subject = normalized.includes('current_database()') ? 'database identity and privileges'
      : normalized.includes('pg_policy') ? 'Marketplace row-level security policies'
        : normalized.includes('schema_migrations') ? 'Supabase migration ledger access'
          : normalized.includes("nspname = 'public'") ? 'protected public-schema fingerprint'
            : normalized.includes("nspname = 'marketplace'") ? 'Marketplace schema and grants'
              : 'database catalog query'
    const finish = beginCheck(`${label}: ${subject} (query ${queryNumber})`, context)
    return originalQuery(...args).then((result) => {
      finish('passed')
      return result
    }, (error) => {
      const diagnostic = classifyDatabaseError(error)
      finish('failed', diagnostic.message)
      throw error
    })
  }
}

export function buildDatabasePreflightReport(context, details) {
  return {
    reportVersion: 1,
    startedAt: context.startedAt,
    checkedAt: details.checkedAt ?? new Date().toISOString(),
    commitSha: context.commitSha ?? 'local',
    githubRunId: context.githubRunId ?? 'local',
    target: context.target ?? 'unknown',
    targetEnvironment: context.target ?? 'unknown',
    expectedProjectReference: context.databaseIdentity?.expectedProjectRef ?? null,
    readOnly: true,
    passed: details.passed,
    status: details.status,
    databaseIdentity: context.databaseIdentity ?? null,
    checks: context.checks,
    issues: context.issues,
    errors: context.errors,
    publicSchemaFingerprint: details.publicSchemaFingerprint ?? null,
    expectedPublicSchemaFingerprint: context.expectedPublicSchemaFingerprint ?? null,
    ...(details.issueCount === undefined ? {} : { issueCount: details.issueCount }),
    ...(details.warningCount === undefined ? {} : { warningCount: details.warningCount }),
  }
}

export function buildFailureReport(context, error) {
  let diagnostic = classifyDatabaseError(error)
  const failedConnectionCheck = context.checks.find((check) => check.status === 'failed' && /PostgreSQL connection/i.test(check.name))
  const failedTlsCheck = context.checks.find((check) => check.status === 'failed' && /TLS certificate verification/i.test(check.name))
  if (failedTlsCheck) diagnostic = { category: 'tls', message: 'TLS certificate verification failed. Confirm the current CA certificate and that the database host certificate matches the configured host.' }
  else if (failedConnectionCheck) diagnostic = { category: 'connection', message: 'Could not connect to the configured database. Confirm host, port, network access, and database availability.' }
  const stage = context.stage || 'preflight'
  const message = sanitizeDiagnostic(diagnostic.message)
  context.issues.push(message)
  context.errors.push({ stage, category: diagnostic.category, code: /^[0-9A-Z]{5}$/.test(String(error?.code ?? '')) ? error.code : undefined, message })
  for (const check of context.checks) {
    if (check.status === 'running') {
      check.status = 'failed'
      check.finishedAt = new Date().toISOString()
      check.message = message
    }
  }
  if (!context.checks.length || !context.checks.some((check) => check.status === 'failed')) {
    const finish = beginCheck(stage, context)
    finish('failed', message)
  }
  const checkedAt = new Date().toISOString()
  return buildDatabasePreflightReport(context, { checkedAt, passed: false, status: 'blocked' })
}

export function verifyDatabaseReportChecksum(report) {
  if (!/^[a-f0-9]{64}$/i.test(report?.reportChecksum ?? '')) return false
  const { reportChecksum, ...payload } = report
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex') === reportChecksum
}

export function fingerprintPublicSchemaDefinitions(definitions) {
  return createHash('sha256').update(String(definitions ?? '')).digest('hex')
}

function addDatabaseReportChecksum(report) {
  report.reportChecksum = createHash('sha256').update(JSON.stringify(report)).digest('hex')
  return report
}

export function marketplaceTableName(name) {
  return String(name).split('.').at(-1)
}

function parseApplicationContracts(schemaSource, appSource, snapshot, migrationSource) {
  const tables = [...schemaSource.matchAll(/marketplaceSchema\.table\(\s*['"]([^'"]+)['"]/g)].map((match) => match[1])
  const migrationTables = [...migrationSource.matchAll(/CREATE TABLE IF NOT EXISTS marketplace\.(matrix_[a-z0-9_]+)/gi)].map((match) => match[1])
  const requiredBlock = appSource.match(/WITH required_tables\(name\) AS \(VALUES([\s\S]*?)\), required_privileges\(name, privilege\) AS \(VALUES([\s\S]*?)\)\s*SELECT EXISTS/)
  if (!requiredBlock) throw new Error('Could not read the MarketHub readiness table and privilege contracts.')
  const healthTables = [...requiredBlock[1].matchAll(/\('([^']+)'\)/g)].map((match) => match[1])
  const explicitPrivilegePairs = [...requiredBlock[2].matchAll(/\('([^']+)'\s*,\s*'([A-Z]+)'\)/g)].map((match) => ({ table: match[1], privilege: match[2] }))
  const matrixPrivilegePairs = [...new Set(migrationTables)].flatMap((table) => ['SELECT', 'INSERT', 'UPDATE', 'DELETE'].map((privilege) => ({ table, privilege })))
  const privilegePairs = [...explicitPrivilegePairs, ...matrixPrivilegePairs]
  const snapshotTables = Object.values(snapshot.tables ?? {})
  const columns = snapshotTables.flatMap((table) => Object.values(table.columns ?? {}).map((column) => ({
    table: marketplaceTableName(table.name),
    column: column.name,
    type: column.type,
    notNull: column.notNull === true,
    hasDefault: Object.hasOwn(column, 'default'),
    default: column.default,
  })))
  const runtimeSequenceColumns = snapshotTables.flatMap((table) => Object.values(table.columns ?? {})
    .filter((column) => /nextval\(/i.test(column.default ?? '') || /^(smallserial|serial|bigserial)$/i.test(column.type ?? ''))
    .map((column) => ({ table: marketplaceTableName(table.name), column: column.name })))
  const indexes = snapshotTables.flatMap((table) => Object.keys(table.indexes ?? {}))
  const foreignKeys = snapshotTables.flatMap((table) => Object.values(table.foreignKeys ?? {}).map((foreignKey) => ({
    table: foreignKey.tableFrom,
    schema: foreignKey.schemaTo ?? 'marketplace',
    targetTable: foreignKey.tableTo,
    columns: foreignKey.columnsFrom,
    targetColumns: foreignKey.columnsTo,
    onDelete: foreignKey.onDelete,
    onUpdate: foreignKey.onUpdate ?? 'no action',
  })))
  const checkConstraints = snapshotTables.flatMap((table) => Object.keys(table.checkConstraints ?? {}))
  const uniqueConstraints = snapshotTables.flatMap((table) => Object.keys(table.uniqueConstraints ?? {}))
  const primaryKeys = snapshotTables.flatMap((table) => {
    const simpleColumns = Object.values(table.columns ?? {}).filter((column) => column.primaryKey).map((column) => column.name)
    const compositeKeys = Object.values(table.compositePrimaryKeys ?? {}).map((key) => key.columns ?? [])
    const columns = compositeKeys[0] ?? simpleColumns
    return columns.length ? [{ table: marketplaceTableName(table.name), columns }] : []
  })
  const rlsContracts = snapshotTables.map((table) => ({
    table: marketplaceTableName(table.name),
    enabled: table.isRLSEnabled === true,
    forced: table.isRLSEnforced === true,
    policies: Object.keys(table.policies ?? {}).sort(),
  }))
  return {
    tables: [...new Set([...tables, ...migrationTables])].sort(),
    healthTables: [...new Set(healthTables)].sort(),
    privilegePairs,
    columns,
    runtimeSequenceColumns,
    indexes: [...new Set(indexes)].sort(),
    foreignKeys,
    checkConstraints: [...new Set(checkConstraints)].sort(),
    uniqueConstraints: [...new Set(uniqueConstraints)].sort(),
    primaryKeys,
    rlsContracts,
    catalogTables: snapshotTableContracts(snapshot),
  }
}

function foreignKeyRelationshipKey(foreignKey) {
  const action = (value) => String(value ?? 'no action').trim().toLowerCase().replaceAll('_', ' ')
  return JSON.stringify([
    foreignKey.table ?? foreignKey.table_name,
    foreignKey.schema ?? foreignKey.target_schema ?? 'marketplace',
    foreignKey.targetTable ?? foreignKey.target_table,
    foreignKey.columns ?? foreignKey.source_columns,
    foreignKey.targetColumns ?? foreignKey.target_columns,
    action(foreignKey.onDelete ?? foreignKey.on_delete),
    action(foreignKey.onUpdate ?? foreignKey.on_update),
  ])
}

export function missingForeignKeyRelationships(expected, actual) {
  const actualRelationships = new Set(actual.map(foreignKeyRelationshipKey))
  return expected.filter((foreignKey) => !actualRelationships.has(foreignKeyRelationshipKey(foreignKey)))
}

export function missingPrimaryKeyRelationships(expected, actual) {
  const actualKeys = new Set(actual.map((key) => JSON.stringify([key.table ?? key.table_name, key.columns ?? key.primary_key_columns])))
  return expected.filter((key) => !actualKeys.has(JSON.stringify([key.table, key.columns])))
}

export function missingMarketplaceSchemaObjects(contracts, actualObjects) {
  const actualByKind = new Map()
  for (const object of actualObjects) actualByKind.set(object.kind, [...(actualByKind.get(object.kind) ?? []), object.object_name])
  const expectedByKind = [
    ['index', contracts.indexes],
    ['checkConstraint', contracts.checkConstraints],
    ['uniqueConstraint', contracts.uniqueConstraints],
  ]
  const missing = []
  for (const [kind, expectedNames] of expectedByKind) {
    const present = new Set(actualByKind.get(kind) ?? [])
    for (const name of expectedNames) if (!present.has(name)) missing.push(`${kind}:${name}`)
  }
  return missing
}

function normalizeColumnType(type) {
  return String(type ?? '').toLowerCase()
    .replace(/^character varying/, 'varchar')
    .replace(/^character\(/, 'char(')
    .replace(/\s+/g, ' ')
    .trim()
}

function normalizeDefault(value) {
  let normalized = String(value ?? '').replace(/\s+/g, ' ').trim()
  normalized = normalized.replace(/::(?:character varying|varchar|text)\s*(?:\(\d+\))?$/i, '')
  while (normalized.startsWith('(') && normalized.endsWith(')')) normalized = normalized.slice(1, -1).trim()
  return normalized
}

export function marketplaceColumnDefinitionDrift(expected, actual) {
  const actualByColumn = new Map(actual.map((column) => [`${column.table ?? column.table_name}.${column.column ?? column.column_name}`, column]))
  const drift = []
  for (const column of expected) {
    const key = `${column.table}.${column.column}`
    const live = actualByColumn.get(key)
    if (!live) continue
    if (normalizeColumnType(column.type) !== normalizeColumnType(live.data_type)) {
      drift.push(`${key}: expected ${column.type}, found ${live.data_type}`)
    }
    if (column.notNull !== (live.not_null === true)) {
      drift.push(`${key}: expected ${column.notNull ? 'NOT NULL' : 'NULLABLE'}, found ${live.not_null ? 'NOT NULL' : 'NULLABLE'}`)
    }
    const expectedDefault = column.hasDefault ? normalizeDefault(column.default) : ''
    const actualDefault = normalizeDefault(live.default_expression)
    if (expectedDefault !== actualDefault) {
      drift.push(`${key}: default differs from the approved Marketplace snapshot`)
    }
  }
  return drift
}

export function runtimeSequencePrivilegeIssues(sequences, runtimeRole) {
  return sequences.flatMap((sequence) => [
    ...(!sequence.canUse ? [`Runtime role lacks USAGE on Marketplace sequence ${sequence.name}.`] : []),
    ...(sequence.owner === runtimeRole ? [`Runtime role owns Marketplace sequence ${sequence.name}.`] : []),
  ])
}

export function marketplaceRlsDrift(expected, actual) {
  const liveRls = new Map(actual.map((row) => [row.table_name, {
    enabled: row.rls_enabled === true,
    forced: row.force_rls === true,
    policies: [...(row.policies ?? [])].sort(),
  }]))
  return expected.filter((contract) => {
    const live = liveRls.get(contract.table)
    return !live || live.enabled !== contract.enabled || live.forced !== contract.forced
      || JSON.stringify(live.policies) !== JSON.stringify(contract.policies)
  }).map(({ table }) => table)
}

export function marketplacePublicAclIssues(tableAccess, schemaPublicPrivileges = [], otherPublicPrivileges = []) {
  const tableGrants = tableAccess
    .filter((table) => (table.acl ?? []).some((grant) => grant.startsWith('PUBLIC:')))
    .map((table) => table.table_name)
  const issues = []
  if (tableGrants.length) issues.push(`Marketplace tables grant privileges to PUBLIC: ${tableGrants.join(', ')}.`)
  if (schemaPublicPrivileges.length) issues.push(`Marketplace schema grants privileges to PUBLIC: ${schemaPublicPrivileges.join(', ')}.`)
  if (otherPublicPrivileges.length) issues.push(`Marketplace sequences or functions grant privileges to PUBLIC: ${otherPublicPrivileges.join(', ')}.`)
  return issues
}

export function marketplaceSequenceAndFunctionIssues(sequences, functions, runtimeRole, schemaOwnerRole) {
  const issues = []
  const missingSequenceUsage = sequences.filter((sequence) => sequence.can_use !== true).map((sequence) => sequence.name)
  const unexpectedSequenceOwners = sequences.filter((sequence) => sequence.owner !== schemaOwnerRole).map((sequence) => `${sequence.name}:${sequence.owner}`)
  const securityDefinerFunctions = functions.filter((fn) => fn.security_definer === true).map((fn) => fn.signature)
  if (missingSequenceUsage.length) issues.push(`Runtime role lacks USAGE on Marketplace sequences: ${missingSequenceUsage.join(', ')}.`)
  if (unexpectedSequenceOwners.length) issues.push(`Marketplace sequences have unexpected owners: ${unexpectedSequenceOwners.join(', ')}.`)
  if (securityDefinerFunctions.length) issues.push(`Marketplace SECURITY DEFINER functions require explicit security review: ${securityDefinerFunctions.join(', ')}.`)
  return issues
}

export function marketplaceMigratorIssues(state, migrationRole, schemaOwnerRole) {
  if (!state?.role_exists) return [`Configured migration role ${migrationRole} does not exist.`]
  const issues = []
  if (state.rolsuper || state.rolcreatedb || state.rolcreaterole || state.rolreplication || state.rolbypassrls) {
    issues.push(`Migration role ${migrationRole} has elevated PostgreSQL privileges.`)
  }
  if (state.marketplace_create || state.public_create || Number(state.marketplace_table_privilege_count) > 0 || Number(state.public_table_privilege_count) > 0) {
    issues.push(`Migration role ${migrationRole} has direct schema creation or application table privileges.`)
  }
  if (!state.marketplace_usage) issues.push(`Migration role ${migrationRole} lacks USAGE on marketplace.`)
  if (state.can_set_postgres) issues.push(`Migration role ${migrationRole} can SET ROLE to postgres.`)
  if (!state.can_set_schema_owner) issues.push(`Migration role ${migrationRole} cannot SET ROLE to ${schemaOwnerRole}.`)
  if (!state.ledger_exists || !state.can_read_ledger || state.can_write_ledger) {
    issues.push(`Migration role ${migrationRole} must read, but must not modify, the Supabase migration ledger.`)
  }
  return issues
}

export function marketplaceOwnershipIssues(state, schemaOwnerRole) {
  if (!state?.role_exists) return [`Configured schema-owner role ${schemaOwnerRole} does not exist.`]
  if (!state?.role_safe) return [`Configured schema-owner role ${schemaOwnerRole} has login or elevated privileges.`]
  const mismatches = state.ownership_mismatches ?? []
  const tableCount = Number(state.table_count ?? 0)
  const issues = []
  if (tableCount !== 41) issues.push(`Marketplace application table count is ${tableCount}; expected 41 for ${schemaOwnerRole}.`)
  if (mismatches.length) issues.push(`Marketplace application tables have unexpected owners: ${mismatches.join(', ')}.`)
  return issues
}

function getOptions() {
  const args = process.argv.slice(2)
  const valueAfter = (name) => {
    const index = args.indexOf(name)
    return index >= 0 ? args[index + 1] : undefined
  }
  return {
    reportPath: valueAfter('--report'),
    internalReportPath: valueAfter('--internal-report'),
    baselinePath: valueAfter('--baseline'),
    comparePath: valueAfter('--compare'),
    migrationAuditPath: valueAfter('--migration-audit'),
  }
}

export function databaseRoleFromUrl(url, user = decodeURIComponent(url.username)) {
  return url.hostname.toLowerCase().endsWith('.pooler.supabase.com') ? user.split('.')[0] : user
}

function parseDatabaseUrl(value, label) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw new Error(`${label} must be a valid PostgreSQL connection URL.`)
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error(`${label} must use PostgreSQL.`)
  const user = decodeURIComponent(url.username)
  const role = databaseRoleFromUrl(url, user)
  const directProject = /^db\.([a-z0-9-]+)\.supabase\.co$/i.exec(url.hostname)?.[1]
  const poolerProject = /^[a-z_][a-z0-9_]*\.([a-z0-9-]{20})$/i.exec(user)?.[1]
  return {
    url,
    user,
    role,
    projectReference: (directProject ?? poolerProject ?? '').toLowerCase(),
    database: decodeURIComponent(url.pathname.replace(/^\//, '')),
  }
}

export function buildDatabaseClientOptions(url, ca, nodeEnv = process.env.NODE_ENV) {
  const connectionUrl = new URL(url.toString())
  const sslParameters = new Set(['ssl', 'sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'sslfactory', 'uselibpqcompat'])
  for (const key of [...connectionUrl.searchParams.keys()]) {
    if (sslParameters.has(key.toLowerCase())) connectionUrl.searchParams.delete(key)
  }
  const ssl = ca ? { ca, rejectUnauthorized: true } : nodeEnv === 'production' ? undefined : false
  if (nodeEnv === 'production' && !ca) throw new Error('MARKETPLACE_DATABASE_CA is required for production database preflight.')
  return { connectionString: connectionUrl.toString(), ssl, connectionTimeoutMillis: 10_000, query_timeout: 20_000 }
}

function createClient(url, ca) {
  return new Client(buildDatabaseClientOptions(url, ca))
}

const publicFingerprintQuery = `
WITH public_definitions AS (
  SELECT 'relation:' || relation.relname || ':' || relation.relkind || ':' || relation.relrowsecurity || ':' || relation.relforcerowsecurity AS definition
  FROM pg_class AS relation
  JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
  WHERE namespace.nspname = 'public' AND relation.relkind IN ('r', 'v', 'm', 'S', 'f')
  UNION ALL
  SELECT 'column:' || relation.relname || ':' || attribute.attnum || ':' || attribute.attname || ':' || format_type(attribute.atttypid, attribute.atttypmod) || ':' || attribute.attnotnull || ':' || COALESCE(pg_get_expr(default_value.adbin, default_value.adrelid), '')
  FROM pg_attribute AS attribute
  JOIN pg_class AS relation ON relation.oid = attribute.attrelid
  JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
  LEFT JOIN pg_attrdef AS default_value ON default_value.adrelid = relation.oid AND default_value.adnum = attribute.attnum
  WHERE namespace.nspname = 'public' AND relation.relkind IN ('r', 'v', 'm', 'f') AND attribute.attnum > 0 AND NOT attribute.attisdropped
  UNION ALL
  SELECT 'constraint:' || relation.relname || ':' || constraint_row.conname || ':' || pg_get_constraintdef(constraint_row.oid, true)
  FROM pg_constraint AS constraint_row
  JOIN pg_class AS relation ON relation.oid = constraint_row.conrelid
  JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
  WHERE namespace.nspname = 'public'
  UNION ALL
  SELECT 'index:' || relation.relname || ':' || index_row.indexrelid::regclass::text || ':' || pg_get_indexdef(index_row.indexrelid)
  FROM pg_index AS index_row
  JOIN pg_class AS relation ON relation.oid = index_row.indrelid
  JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
  WHERE namespace.nspname = 'public'
  UNION ALL
  SELECT 'policy:' || relation.relname || ':' || policy.polname || ':' || policy.polcmd || ':' || policy.polpermissive || ':' || array_to_string(policy.polroles, ',') || ':' || COALESCE(pg_get_expr(policy.polqual, policy.polrelid), '') || ':' || COALESCE(pg_get_expr(policy.polwithcheck, policy.polrelid), '')
  FROM pg_policy AS policy
  JOIN pg_class AS relation ON relation.oid = policy.polrelid
  JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
  WHERE namespace.nspname = 'public'
  UNION ALL
  SELECT 'schema_acl:' || pg_get_userbyid(namespace.nspowner) || ':' || COALESCE(namespace.nspacl::text, 'default')
  FROM pg_namespace AS namespace WHERE namespace.nspname = 'public'
  UNION ALL
  SELECT 'relation_acl:' || relation.relname || ':' || pg_get_userbyid(relation.relowner) || ':' || COALESCE(relation.relacl::text, 'default')
  FROM pg_class AS relation
  JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
  WHERE namespace.nspname = 'public'
  UNION ALL
  SELECT 'column_acl:' || relation.relname || ':' || attribute.attname || ':' || COALESCE(attribute.attacl::text, 'default')
  FROM pg_attribute AS attribute
  JOIN pg_class AS relation ON relation.oid = attribute.attrelid
  JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
  WHERE namespace.nspname = 'public' AND attribute.attnum > 0 AND NOT attribute.attisdropped AND attribute.attacl IS NOT NULL
  UNION ALL
  SELECT 'default_acl:' || COALESCE(default_acl.defaclobjtype::text, '') || ':' || COALESCE(default_acl.defaclacl::text, 'default')
  FROM pg_default_acl AS default_acl
  JOIN pg_namespace AS namespace ON namespace.oid = default_acl.defaclnamespace
  WHERE namespace.nspname = 'public'
)
SELECT COALESCE(string_agg(definition, E'\\n' ORDER BY definition), '') AS canonical_definitions,
       count(*)::integer AS definition_count
FROM public_definitions
`

const marketplaceTablesQuery = `
SELECT relation.relname AS name,
       relation.relkind AS kind,
       relation.relrowsecurity AS rls_enabled,
       relation.relforcerowsecurity AS rls_forced,
       pg_get_userbyid(relation.relowner) AS owner
FROM pg_class AS relation
JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
WHERE namespace.nspname = 'marketplace' AND relation.relkind IN ('r', 'p')
ORDER BY relation.relname
`

const marketplaceColumnsQuery = `
SELECT relation.relname AS table_name,
       attribute.attname AS name,
       format_type(attribute.atttypid, attribute.atttypmod) AS type,
       attribute.attnotnull AS not_null,
       pg_get_expr(default_value.adbin, default_value.adrelid) AS default_expression,
       attribute.attidentity::text AS identity_generation,
       attribute.attgenerated::text AS generation_kind,
       CASE WHEN attribute.attgenerated <> '' THEN pg_get_expr(default_value.adbin, default_value.adrelid) END AS generation_expression,
       attribute.attnum AS ordinal_position
FROM pg_attribute AS attribute
JOIN pg_class AS relation ON relation.oid = attribute.attrelid
JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
LEFT JOIN pg_attrdef AS default_value ON default_value.adrelid = relation.oid AND default_value.adnum = attribute.attnum
WHERE namespace.nspname = 'marketplace' AND relation.relkind IN ('r', 'p')
  AND attribute.attnum > 0 AND NOT attribute.attisdropped
ORDER BY relation.relname, attribute.attnum
`

const marketplaceConstraintsQuery = `
SELECT constraint_row.conname AS name,
       source.relname AS table_name,
       constraint_row.contype AS type,
       pg_get_constraintdef(constraint_row.oid, true) AS definition,
       constraint_row.convalidated AS validated,
       constraint_row.condeferrable AS deferrable,
       constraint_row.condeferred AS initially_deferred,
       ARRAY(SELECT source_attribute.attname::text
             FROM unnest(constraint_row.conkey) WITH ORDINALITY AS source_key(attnum, ordinality)
             JOIN pg_attribute AS source_attribute ON source_attribute.attrelid = source.oid AND source_attribute.attnum = source_key.attnum
             ORDER BY source_key.ordinality) AS columns,
       target_namespace.nspname AS target_schema,
       target.relname AS target_table,
       ARRAY(SELECT target_attribute.attname::text
             FROM unnest(constraint_row.confkey) WITH ORDINALITY AS target_key(attnum, ordinality)
             JOIN pg_attribute AS target_attribute ON target_attribute.attrelid = target.oid AND target_attribute.attnum = target_key.attnum
             ORDER BY target_key.ordinality) AS target_columns,
       CASE constraint_row.confdeltype WHEN 'a' THEN 'no action' WHEN 'r' THEN 'restrict' WHEN 'c' THEN 'cascade' WHEN 'n' THEN 'set null' WHEN 'd' THEN 'set default' END AS on_delete,
       CASE constraint_row.confupdtype WHEN 'a' THEN 'no action' WHEN 'r' THEN 'restrict' WHEN 'c' THEN 'cascade' WHEN 'n' THEN 'set null' WHEN 'd' THEN 'set default' END AS on_update
FROM pg_constraint AS constraint_row
JOIN pg_class AS source ON source.oid = constraint_row.conrelid
JOIN pg_namespace AS source_namespace ON source_namespace.oid = source.relnamespace
LEFT JOIN pg_class AS target ON target.oid = constraint_row.confrelid
LEFT JOIN pg_namespace AS target_namespace ON target_namespace.oid = target.relnamespace
WHERE source_namespace.nspname = 'marketplace' AND constraint_row.contype IN ('p', 'f', 'c', 'u')
ORDER BY source.relname, constraint_row.contype, constraint_row.conname
`

const marketplaceIndexesQuery = `
SELECT index_relation.relname AS name,
       table_relation.relname AS table_name,
       index_row.indisunique AS unique,
       access_method.amname AS method,
       COALESCE(pg_get_expr(index_row.indpred, index_row.indrelid), '') AS predicate,
       COALESCE(index_relation.reloptions, ARRAY[]::text[]) AS options,
       position.ordinality AS ordinal_position,
       pg_get_indexdef(index_row.indexrelid, position.ordinality::integer, true) AS expression,
       (index_row.indkey[position.ordinality - 1] = 0) AS is_expression,
       (COALESCE(index_row.indoption[position.ordinality - 1], 0) & 1) = 0 AS ascending,
       CASE WHEN (COALESCE(index_row.indoption[position.ordinality - 1], 0) & 2) = 2 THEN 'first' ELSE 'last' END AS nulls
FROM pg_index AS index_row
JOIN pg_class AS index_relation ON index_relation.oid = index_row.indexrelid
JOIN pg_class AS table_relation ON table_relation.oid = index_row.indrelid
JOIN pg_namespace AS namespace ON namespace.oid = table_relation.relnamespace
JOIN pg_am AS access_method ON access_method.oid = index_relation.relam
CROSS JOIN LATERAL generate_series(1, index_row.indnkeyatts) AS position(ordinality)
WHERE namespace.nspname = 'marketplace'
  AND NOT index_row.indisprimary
  AND NOT EXISTS (SELECT 1 FROM pg_constraint AS constraint_row WHERE constraint_row.conindid = index_row.indexrelid AND constraint_row.contype IN ('p', 'u'))
ORDER BY table_relation.relname, index_relation.relname, position.ordinality
`

const marketplacePoliciesQuery = `
SELECT relation.relname AS table_name,
       relation.relrowsecurity AS rls_enabled,
       relation.relforcerowsecurity AS rls_forced,
       policy.polname AS name,
       CASE policy.polcmd WHEN 'r' THEN 'select' WHEN 'a' THEN 'insert' WHEN 'w' THEN 'update' WHEN 'd' THEN 'delete' WHEN '*' THEN 'all' END AS command,
       ARRAY(SELECT CASE WHEN role_oid = 0 THEN 'PUBLIC' ELSE pg_get_userbyid(role_oid) END
             FROM unnest(policy.polroles) AS role_oid ORDER BY 1) AS roles,
       COALESCE(pg_get_expr(policy.polqual, policy.polrelid), '') AS using_expression,
       COALESCE(pg_get_expr(policy.polwithcheck, policy.polrelid), '') AS with_check_expression,
       policy.polpermissive AS permissive
FROM pg_class AS relation
JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
LEFT JOIN pg_policy AS policy ON policy.polrelid = relation.oid
WHERE namespace.nspname = 'marketplace' AND relation.relkind IN ('r', 'p')
ORDER BY relation.relname, policy.polname
`

const marketplaceSequencesQuery = `
SELECT sequence.relname AS name,
       pg_get_userbyid(sequence.relowner) AS owner,
       owner_table.relname AS owned_table,
       owner_column.attname AS owned_column,
       has_sequence_privilege($1, sequence.oid, 'USAGE') AS runtime_usage,
       has_sequence_privilege($2, sequence.oid, 'USAGE') AS migration_usage,
       has_sequence_privilege($3, sequence.oid, 'USAGE') AS preflight_usage
FROM pg_class AS sequence
JOIN pg_namespace AS namespace ON namespace.oid = sequence.relnamespace
LEFT JOIN pg_depend AS dependency ON dependency.classid = 'pg_class'::regclass AND dependency.objid = sequence.oid AND dependency.refclassid = 'pg_class'::regclass AND dependency.deptype IN ('a', 'i')
LEFT JOIN pg_class AS owner_table ON owner_table.oid = dependency.refobjid
LEFT JOIN pg_attribute AS owner_column ON owner_column.attrelid = owner_table.oid AND owner_column.attnum = dependency.refobjsubid
WHERE namespace.nspname = 'marketplace' AND sequence.relkind = 'S'
ORDER BY sequence.relname
`

const marketplaceFunctionsQuery = `
SELECT procedure.oid::regprocedure::text AS signature,
       pg_get_userbyid(procedure.proowner) AS owner,
       procedure.prosecdef AS security_definer,
       procedure.proconfig AS configuration,
       COALESCE(procedure.proacl::text, 'default') AS acl,
       COALESCE(array_agg(DISTINCT CASE WHEN dependency.refclassid = 'pg_class'::regclass THEN dependency.refobjid::regclass::text END)
         FILTER (WHERE dependency.refobjid IS NOT NULL AND dependency.refclassid = 'pg_class'::regclass), ARRAY[]::text[]) AS relation_dependencies
FROM pg_proc AS procedure
JOIN pg_namespace AS namespace ON namespace.oid = procedure.pronamespace
LEFT JOIN pg_depend AS dependency ON dependency.classid = 'pg_proc'::regclass AND dependency.objid = procedure.oid
WHERE namespace.nspname = 'marketplace'
GROUP BY procedure.oid
ORDER BY procedure.oid::regprocedure::text
`

const supabaseApiExposureQuery = `
WITH current_database AS (SELECT oid FROM pg_database WHERE datname = current_database()),
     authenticator AS (SELECT oid FROM pg_roles WHERE rolname = 'authenticator'),
     candidates AS (
  SELECT split_part(config.setting, '=', 2) AS exposed_schemas,
    CASE WHEN role_setting.setdatabase = (SELECT oid FROM current_database) THEN 'database-and-role' ELSE 'role-default' END AS setting_source,
    pg_get_userbyid(role_setting.setrole) AS setting_role,
    CASE WHEN role_setting.setdatabase = (SELECT oid FROM current_database) THEN 0 ELSE 1 END AS precedence
  FROM pg_db_role_setting AS role_setting
  CROSS JOIN LATERAL unnest(role_setting.setconfig) AS config(setting)
  WHERE role_setting.setrole = (SELECT oid FROM authenticator)
    AND role_setting.setdatabase IN (0, (SELECT oid FROM current_database))
    AND split_part(config.setting, '=', 1) = 'pgrst.db_schemas'
     )
SELECT COALESCE((SELECT exposed_schemas FROM candidates ORDER BY precedence LIMIT 1), NULLIF(current_setting('pgrst.db_schemas', true), '')) AS exposed_schemas,
  (SELECT setting_source FROM candidates ORDER BY precedence LIMIT 1) AS setting_source,
  (SELECT setting_role FROM candidates ORDER BY precedence LIMIT 1) AS setting_role
`

const databaseRolePrivilegesQuery = `
WITH RECURSIVE role_names(role_name) AS (
  VALUES ($1::name), ($2::name), ($3::name), ($4::name), ('anon'::name), ('authenticated'::name), ('service_role'::name)
), memberships(member_oid, role_oid) AS (
  SELECT member, roleid FROM pg_auth_members
  UNION
  SELECT memberships.member_oid, parent.roleid
  FROM memberships
  JOIN pg_auth_members AS parent ON parent.member = memberships.role_oid
)
SELECT role_names.role_name::text AS role_name,
       role.oid IS NOT NULL AS role_exists,
       COALESCE(role.rolcanlogin, false) AS can_login,
       COALESCE(role.rolsuper, false) AS superuser,
       COALESCE(role.rolcreatedb, false) AS create_database,
       COALESCE(role.rolcreaterole, false) AS create_role,
       COALESCE(role.rolreplication, false) AS replication,
       COALESCE(role.rolbypassrls, false) AS bypass_rls,
       COALESCE(role.rolinherit, false) AS inherit,
       EXISTS (SELECT 1 FROM memberships JOIN pg_roles AS inherited ON inherited.oid = memberships.role_oid
               WHERE memberships.member_oid = role.oid
                 AND (inherited.rolsuper OR inherited.rolcreatedb OR inherited.rolcreaterole OR inherited.rolreplication OR inherited.rolbypassrls)) AS inherited_elevation,
       CASE WHEN role.oid IS NULL THEN false ELSE has_schema_privilege(role.oid, 'marketplace', 'USAGE') END AS marketplace_usage,
       CASE WHEN role.oid IS NULL THEN false ELSE has_schema_privilege(role.oid, 'marketplace', 'CREATE') END AS marketplace_create,
       CASE WHEN role.oid IS NULL THEN false ELSE has_schema_privilege(role.oid, 'public', 'USAGE') END AS public_usage,
       CASE WHEN role.oid IS NULL THEN false ELSE has_schema_privilege(role.oid, 'public', 'CREATE') END AS public_create,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('table', relation.relname, 'privileges', grants.privileges) ORDER BY relation.relname)
         FROM pg_class AS relation
         JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
         CROSS JOIN LATERAL (SELECT array_agg(privilege) AS privileges FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']::text[]) AS privilege WHERE has_table_privilege(role.oid, relation.oid, privilege)) AS grants
         WHERE role.oid IS NOT NULL AND namespace.nspname = 'marketplace' AND relation.relkind IN ('r','p','v','m','f') AND relation.relname <> '__drizzle_migrations' AND grants.privileges IS NOT NULL), '[]'::jsonb) AS marketplace_table_privileges,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('table', relation.relname, 'privileges', grants.privileges) ORDER BY relation.relname)
         FROM pg_class AS relation
         JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
         CROSS JOIN LATERAL (SELECT array_agg(privilege) AS privileges FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']::text[]) AS privilege WHERE has_table_privilege(role.oid, relation.oid, privilege)) AS grants
         WHERE role.oid IS NOT NULL AND namespace.nspname = 'public' AND relation.relkind IN ('r','p','v','m','f') AND grants.privileges IS NOT NULL), '[]'::jsonb) AS public_table_privileges,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('sequence', sequence.relname, 'privileges', grants.privileges) ORDER BY sequence.relname)
         FROM pg_class AS sequence
         JOIN pg_namespace AS namespace ON namespace.oid = sequence.relnamespace
         CROSS JOIN LATERAL (SELECT array_agg(privilege) AS privileges FROM unnest(ARRAY['USAGE','SELECT','UPDATE']::text[]) AS privilege WHERE has_sequence_privilege(role.oid, sequence.oid, privilege)) AS grants
         WHERE role.oid IS NOT NULL AND namespace.nspname = 'marketplace' AND sequence.relkind = 'S' AND grants.privileges IS NOT NULL), '[]'::jsonb) AS marketplace_sequence_privileges,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('function', procedure.oid::regprocedure::text, 'execute', has_function_privilege(role.oid, procedure.oid, 'EXECUTE')) ORDER BY procedure.oid::regprocedure::text)
         FROM pg_proc AS procedure
         JOIN pg_namespace AS namespace ON namespace.oid = procedure.pronamespace
         WHERE role.oid IS NOT NULL AND namespace.nspname = 'marketplace'), '[]'::jsonb) AS marketplace_function_privileges
FROM role_names
LEFT JOIN pg_roles AS role ON role.rolname = role_names.role_name
ORDER BY role_names.role_name
`

async function inspectMarketplaceCatalog(client, expectedTables, roles) {
  const [tableResult, columnResult, constraintResult, indexResult, policyResult, sequenceResult, functionResult, apiExposureResult, rolePrivilegeResult] = await Promise.all([
    client.query(marketplaceTablesQuery),
    client.query(marketplaceColumnsQuery),
    client.query(marketplaceConstraintsQuery),
    client.query(marketplaceIndexesQuery),
    client.query(marketplacePoliciesQuery),
    client.query(marketplaceSequencesQuery, [roles.runtimeRole, roles.migrationRole, roles.preflightRole]),
    client.query(marketplaceFunctionsQuery),
    client.query(supabaseApiExposureQuery),
    client.query(databaseRolePrivilegesQuery, [roles.runtimeRole, roles.migrationRole, roles.preflightRole, roles.schemaOwnerRole]),
  ])
  const tableMap = new Map(tableResult.rows.map((table) => [table.name, {
    name: table.name,
    schema: 'marketplace',
    kind: table.kind,
    owner: table.owner,
    rlsEnabled: table.rls_enabled,
    rlsForced: table.rls_forced,
    columns: [], primaryKeys: [], foreignKeys: [], checkConstraints: [], uniqueConstraints: [], indexes: [], policies: [],
  }]))
  for (const column of columnResult.rows) tableMap.get(column.table_name)?.columns.push(column)
  for (const constraint of constraintResult.rows) {
    const table = tableMap.get(constraint.table_name)
    if (!table) continue
    if (constraint.type === 'p') table.primaryKeys.push({ name: 'PRIMARY KEY', table: constraint.table_name, columns: constraint.columns })
    if (constraint.type === 'f') table.foreignKeys.push({
      name: constraint.name, table: constraint.table_name, schema: constraint.target_schema, targetTable: constraint.target_table,
      columns: constraint.columns, targetColumns: constraint.target_columns, onDelete: constraint.on_delete, onUpdate: constraint.on_update,
    })
    if (constraint.type === 'c') table.checkConstraints.push({ name: constraint.name, table: constraint.table_name, definition: constraint.definition })
    if (constraint.type === 'u') table.uniqueConstraints.push({ name: constraint.name, table: constraint.table_name, columns: constraint.columns, definition: constraint.definition })
  }
  const indexMap = new Map()
  for (const row of indexResult.rows) {
    let index = indexMap.get(row.name)
    if (!index) {
      const options = Object.fromEntries((row.options ?? []).map((option) => {
        const [key, value] = String(option).split('=')
        return [key, value ?? true]
      }))
      index = { name: row.name, table: row.table_name, unique: row.unique, method: row.method, predicate: row.predicate, with: options, columns: [] }
      indexMap.set(row.name, index)
      tableMap.get(row.table_name)?.indexes.push(index)
    }
    index.columns.push({ expression: row.expression, isExpression: row.is_expression, asc: row.ascending, nulls: row.nulls })
  }
  for (const policy of policyResult.rows) {
    const table = tableMap.get(policy.table_name)
    if (!table) continue
    table.rlsEnabled = policy.rls_enabled
    table.rlsForced = policy.rls_forced
    if (policy.name) table.policies.push({
      name: policy.name, command: policy.command, roles: policy.roles, using: policy.using_expression,
      withCheck: policy.with_check_expression, permissive: policy.permissive,
    })
  }
  const tables = [...tableMap.values()].sort((a, b) => a.name.localeCompare(b.name))
  return {
    reconciliation: reconcileMarketplaceCatalog(expectedTables, tables),
    tables,
    sequences: sequenceResult.rows,
    functions: functionResult.rows,
    apiExposure: apiExposureResult.rows[0] ?? null,
    rolePrivileges: rolePrivilegeResult.rows,
  }
}

async function inspectConnection(label, parsed, expected, ca, contracts, issues, plannedChanges = {}) {
  const client = createClient(parsed.url, ca)
  const finishConnect = beginCheck(`${label}: PostgreSQL connection`)
  try {
    await client.connect()
    finishConnect('passed')
    trackQueries(client, label)
  } catch (error) {
    const diagnostic = classifyDatabaseError(error)
    finishConnect('failed', diagnostic.message)
    throw error
  }
  const connectionStream = client.connection?.stream
  const connectionSecurity = {
    tls: connectionStream?.encrypted === true,
    certificateAuthorized: connectionStream?.authorized === true,
  }
  const finishTls = beginCheck(`${label}: TLS certificate verification`)
  if (process.env.NODE_ENV === 'production' && (!connectionSecurity.tls || !connectionSecurity.certificateAuthorized)) {
    issues.push(`${label} PostgreSQL connection did not establish TLS with an authorized certificate.`)
    finishTls('failed', 'TLS certificate verification did not pass.')
  } else {
    finishTls('passed', process.env.NODE_ENV === 'production' ? undefined : 'TLS verification is enforced for production preflight only.')
  }
  try {
    const identityResult = await client.query(`
      SELECT current_database() AS database_name,
             current_user AS role_name,
              current_schema() AS current_schema,
             inet_server_addr()::text AS server_address,
              inet_server_port() AS server_port,
              current_setting('server_version') AS server_version,
             EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'marketplace') AS marketplace_schema_exists,
             EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'marketplace' AND has_schema_privilege(current_user, oid, 'USAGE')) AS marketplace_usage,
             EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'marketplace' AND has_schema_privilege(current_user, oid, 'CREATE')) AS marketplace_create,
             has_schema_privilege(current_user, 'public', 'USAGE') AS public_usage,
             has_schema_privilege(current_user, 'public', 'CREATE') AS public_create,
             (SELECT count(*)::integer FROM pg_class AS marketplace_relation
                JOIN pg_namespace AS marketplace_namespace ON marketplace_namespace.oid = marketplace_relation.relnamespace
               WHERE marketplace_namespace.nspname = 'marketplace' AND marketplace_relation.relkind IN ('r', 'p', 'v', 'm', 'f')
                 AND (has_table_privilege(current_user, marketplace_relation.oid, 'SELECT')
                   OR has_table_privilege(current_user, marketplace_relation.oid, 'INSERT')
                   OR has_table_privilege(current_user, marketplace_relation.oid, 'UPDATE')
                   OR has_table_privilege(current_user, marketplace_relation.oid, 'DELETE')
                   OR has_table_privilege(current_user, marketplace_relation.oid, 'TRUNCATE')
                   OR has_table_privilege(current_user, marketplace_relation.oid, 'REFERENCES')
                   OR has_table_privilege(current_user, marketplace_relation.oid, 'TRIGGER'))) AS marketplace_table_privilege_count,
             (SELECT count(*)::integer FROM pg_class AS marketplace_relation
                JOIN pg_namespace AS marketplace_namespace ON marketplace_namespace.oid = marketplace_relation.relnamespace
               WHERE marketplace_namespace.nspname = 'marketplace' AND marketplace_relation.relowner = role.oid) AS marketplace_owned_relation_count,
             (SELECT count(*)::integer FROM pg_class AS public_relation
                JOIN pg_namespace AS public_namespace ON public_namespace.oid = public_relation.relnamespace
               WHERE public_namespace.nspname = 'public' AND public_relation.relkind IN ('r', 'v', 'm', 'f')
                 AND (has_table_privilege(current_user, public_relation.oid, 'SELECT')
                   OR has_table_privilege(current_user, public_relation.oid, 'INSERT')
                   OR has_table_privilege(current_user, public_relation.oid, 'UPDATE')
                   OR has_table_privilege(current_user, public_relation.oid, 'DELETE')
                   OR has_table_privilege(current_user, public_relation.oid, 'TRUNCATE')
                   OR has_table_privilege(current_user, public_relation.oid, 'REFERENCES')
                   OR has_table_privilege(current_user, public_relation.oid, 'TRIGGER'))) AS public_table_privilege_count,
             (SELECT count(*)::integer FROM pg_class AS public_relation
                JOIN pg_namespace AS public_namespace ON public_namespace.oid = public_relation.relnamespace
               WHERE public_namespace.nspname = 'public' AND public_relation.relowner = role.oid) AS public_owned_relation_count,
             role.rolsuper, role.rolcreatedb, role.rolcreaterole, role.rolreplication, role.rolbypassrls
      FROM pg_roles AS role WHERE role.rolname = current_user
    `)
    const identity = identityResult.rows[0]
    if (!identity || identity.database_name !== expected.databaseName || identity.role_name !== parsed.role) {
      issues.push(`${label} connected with an unexpected database identity.`)
    }
    let marketplaceCatalog
    if (label === 'preflight') {
      const finishCatalog = beginCheck('preflight: complete Marketplace catalog reconciliation')
      marketplaceCatalog = await inspectMarketplaceCatalog(client, contracts.catalogTables, {
        runtimeRole: expected.runtimeRole,
        migrationRole: expected.migrationRole,
        preflightRole: expected.preflightRole ?? parsed.role,
      })
      issues.push(...marketplaceCatalog.reconciliation.issues)
      if (!marketplaceCatalog.apiExposure?.exposed_schemas) {
        issues.push('Live PostgREST exposed schemas could not be verified from database settings.')
      } else {
        const observedSchemas = String(marketplaceCatalog.apiExposure.exposed_schemas).replace(/[{}\s]/g, '').split(',').filter(Boolean).sort()
        if (JSON.stringify(observedSchemas) !== JSON.stringify(expected.apiSchemas ?? [])) {
          issues.push(`Live PostgREST schemas differ from the repository allowlist; expected=${(expected.apiSchemas ?? []).join(',')}; observed=${observedSchemas.join(',')}.`)
        }
        if (observedSchemas.includes('marketplace')) issues.push('Marketplace is exposed through the Supabase Data API.')
        marketplaceCatalog.apiExposure.exposed_schemas = observedSchemas
      }
      const roleIssues = evaluateRolePrivilegeInventory(marketplaceCatalog.rolePrivileges, {
        runtimeRole: expected.runtimeRole,
        migrationRole: expected.migrationRole,
        preflightRole: expected.preflightRole ?? parsed.role,
        schemaOwnerRole: expected.schemaOwnerRole,
        runtimeRequiredPrivileges: contracts.privilegePairs,
      })
      issues.push(...roleIssues)
      if (marketplaceCatalog.tables.length !== 41) {
        issues.push(`Live Marketplace application table inventory contains ${marketplaceCatalog.tables.length}; expected exactly 41.`)
      }
      const expectedSequences = expectedMarketplaceSequences(contracts.catalogTables)
      const observedSequences = marketplaceCatalog.sequences
      const observedSequenceNames = new Set(observedSequences.map((sequence) => sequence.name))
      const expectedSequenceNames = new Set(expectedSequences.map((sequence) => sequence.name))
      const missingSequences = expectedSequences.filter((sequence) => !observedSequenceNames.has(sequence.name))
      const unexpectedSequences = observedSequences.filter((sequence) => !expectedSequenceNames.has(sequence.name))
      if (missingSequences.length) issues.push(`Expected Marketplace sequences are missing: ${missingSequences.map((sequence) => sequence.name).join(', ')}.`)
      if (unexpectedSequences.length) issues.push(`Marketplace sequences lack snapshot identity/default provenance: ${unexpectedSequences.map((sequence) => sequence.name).join(', ')}.`)
      const catalogIssues = [
        ...marketplaceCatalog.reconciliation.issues,
        ...roleIssues,
        ...missingSequences.map((sequence) => `Expected Marketplace sequence is missing: ${sequence.name}.`),
        ...unexpectedSequences.map((sequence) => `Marketplace sequence lacks snapshot identity/default provenance: ${sequence.name}.`),
      ]
      if (!marketplaceCatalog.apiExposure?.exposed_schemas || JSON.stringify(marketplaceCatalog.apiExposure.exposed_schemas) !== JSON.stringify(expected.apiSchemas ?? [])) {
        catalogIssues.push('PostgREST exposure does not match the repository API schema allowlist.')
      }
      if (marketplaceCatalog.tables.length !== 41) catalogIssues.push('Observed table inventory count differs from the 41-table contract.')
      finishCatalog(catalogIssues.length ? 'failed' : 'passed', catalogIssues.length ? catalogIssues.join(' ') : undefined)
    }
    if (expected.host && parsed.url.hostname.toLowerCase() !== expected.host.toLowerCase()) issues.push(`${label} URL host does not match MARKETPLACE_DATABASE_HOST.`)
    if (expected.databaseName && parsed.database !== expected.databaseName) issues.push(`${label} URL database does not match MARKETPLACE_DATABASE_NAME.`)
    if (!identity?.marketplace_schema_exists) issues.push(`${label} cannot find the marketplace schema.`)
    if (identity?.rolsuper || identity?.rolcreatedb || identity?.rolcreaterole || identity?.rolreplication) issues.push(`${label} database role has elevated cluster privileges.`)
    if (identity?.public_create) issues.push(`${label} database role can create objects in the protected public schema.`)
    if (identity?.public_owned_relation_count > 0) issues.push(`${label} database role owns ${identity.public_owned_relation_count} protected public-schema relations.`)

    if (label === 'preflight') {
      if (identity?.marketplace_create || identity?.marketplace_table_privilege_count > 0 || identity?.public_table_privilege_count > 0) issues.push('Preflight role is not read-only for application schemas.')
      if (identity?.rolbypassrls) issues.push('Preflight role has BYPASSRLS; use a read-only audit role without row-security bypass.')
      const applicationRole = process.env.MARKETPLACE_DATABASE_ROLE
      const applicationRoleResult = await client.query(`
        SELECT role.rolname, role.rolsuper, role.rolcreatedb, role.rolcreaterole, role.rolreplication, role.rolbypassrls,
               EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'marketplace' AND has_schema_privilege(role.rolname, 'marketplace', 'USAGE')) AS marketplace_usage,
               EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'marketplace' AND has_schema_privilege(role.rolname, 'marketplace', 'CREATE')) AS marketplace_create,
               has_schema_privilege(role.rolname, 'public', 'CREATE') AS public_create,
               pg_has_role(role.rolname, $2, 'SET') AS can_set_migration_role,
               pg_has_role(role.rolname, $3, 'SET') AS can_set_schema_owner,
               CASE WHEN to_regrole('postgres') IS NULL THEN false ELSE pg_has_role(role.rolname, 'postgres', 'SET') END AS can_set_postgres,
               (SELECT count(*)::integer FROM pg_class AS relation
                 JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
                WHERE namespace.nspname = 'marketplace' AND relation.relkind IN ('r','p','v','m','f')
                  AND (has_table_privilege(role.rolname, relation.oid, 'SELECT')
                    OR has_table_privilege(role.rolname, relation.oid, 'INSERT')
                    OR has_table_privilege(role.rolname, relation.oid, 'UPDATE')
                    OR has_table_privilege(role.rolname, relation.oid, 'DELETE')
                    OR has_table_privilege(role.rolname, relation.oid, 'TRUNCATE')
                    OR has_table_privilege(role.rolname, relation.oid, 'REFERENCES')
                    OR has_table_privilege(role.rolname, relation.oid, 'TRIGGER'))) AS marketplace_table_privilege_count,
               (SELECT count(*)::integer FROM pg_class AS relation
                 JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
                WHERE namespace.nspname = 'public' AND relation.relkind IN ('r','p','v','m','f')
                  AND (has_table_privilege(role.rolname, relation.oid, 'SELECT')
                    OR has_table_privilege(role.rolname, relation.oid, 'INSERT')
                    OR has_table_privilege(role.rolname, relation.oid, 'UPDATE')
                    OR has_table_privilege(role.rolname, relation.oid, 'DELETE'))) AS public_table_privilege_count
        FROM pg_roles AS role WHERE role.rolname = $1
      `, [applicationRole, expected.migrationRole, expected.schemaOwnerRole])
      const applicationRoleState = applicationRoleResult.rows[0]
      if (!applicationRoleState) issues.push('Configured runtime role does not exist on the target database.')
      if (applicationRoleState?.rolsuper || applicationRoleState?.rolcreatedb || applicationRoleState?.rolcreaterole || applicationRoleState?.rolreplication || applicationRoleState?.rolbypassrls) {
        issues.push('Configured runtime role has elevated PostgreSQL privileges.')
      }
      if (applicationRoleState?.marketplace_create || applicationRoleState?.public_create) issues.push('Configured runtime role has schema CREATE privileges.')
      if (applicationRoleState?.can_set_migration_role || applicationRoleState?.can_set_schema_owner || applicationRoleState?.can_set_postgres) issues.push('Configured runtime role can SET ROLE to a privileged migration, schema-owner, or postgres role.')
      const runtimeSequences = await client.query(`
        SELECT sequence.relname AS name,
               pg_get_userbyid(sequence.relowner) AS owner,
               has_sequence_privilege($1, sequence.oid, 'USAGE') AS can_use
        FROM pg_class AS sequence
        JOIN pg_namespace AS namespace ON namespace.oid = sequence.relnamespace
        WHERE namespace.nspname = 'marketplace' AND sequence.relkind = 'S'
        ORDER BY sequence.relname
      `, [applicationRole])
      issues.push(...marketplaceSequenceAndFunctionIssues(runtimeSequences.rows, [], applicationRole, expected.schemaOwnerRole))
      const missingTables = await client.query(`
        SELECT required.table_name
        FROM unnest($1::text[]) AS required(table_name)
        WHERE to_regclass(format('%I.%I', 'marketplace', required.table_name)) IS NULL
        ORDER BY required.table_name
      `, [contracts.tables])
      const plannedTables = new Set(plannedChanges.createdTables ?? [])
      const unexpectedMissingTables = missingTables.rows.filter(({ table_name }) => !plannedTables.has(table_name))
      if (unexpectedMissingTables.length) issues.push(`Target is missing expected Marketplace tables: ${unexpectedMissingTables.map(({ table_name }) => table_name).join(', ')}.`)
      const liveColumns = await client.query(`
        SELECT relation.relname AS table_name,
               attribute.attname AS column_name,
               format_type(attribute.atttypid, attribute.atttypmod) AS data_type,
               attribute.attnotnull AS not_null,
               pg_get_expr(default_value.adbin, default_value.adrelid) AS default_expression
        FROM pg_attribute AS attribute
        JOIN pg_class AS relation ON relation.oid = attribute.attrelid
        JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
        LEFT JOIN pg_attrdef AS default_value ON default_value.adrelid = relation.oid AND default_value.adnum = attribute.attnum
        WHERE namespace.nspname = 'marketplace'
          AND relation.relkind IN ('r', 'p', 'v', 'm', 'f')
          AND attribute.attnum > 0 AND NOT attribute.attisdropped
      `)
      const liveColumnKeys = new Set(liveColumns.rows.map(({ table_name, column_name }) => `${table_name}.${column_name}`))
      const plannedColumns = new Set(plannedChanges.addedColumns ?? [])
      const missingColumns = contracts.columns.filter(({ table, column }) => !liveColumnKeys.has(`${table}.${column}`) && !plannedColumns.has(`${table}.${column}`))
      if (missingColumns.length) issues.push(`Target is missing expected Marketplace columns: ${missingColumns.map(({ table, column }) => `${table}.${column}`).join(', ')}.`)
      const columnDrift = marketplaceColumnDefinitionDrift(contracts.columns, liveColumns.rows)
      if (columnDrift.length) issues.push(`Target Marketplace column definitions differ from the approved snapshot: ${columnDrift.join('; ')}.`)
      const sellerTermsColumnExists = liveColumnKeys.has('marketplace_seller_accounts.terms_accepted_at')
      if (!sellerTermsColumnExists && !plannedColumns.has('marketplace_seller_accounts.terms_accepted_at')) {
        issues.push('Marketplace seller terms acceptance column is missing.')
      }
      const missingPrivileges = await client.query(`
        SELECT required.table_name, required.privilege
        FROM unnest($1::text[], $2::text[]) AS required(table_name, privilege)
        WHERE to_regclass(format('%I.%I', 'marketplace', required.table_name)) IS NOT NULL
          AND NOT has_table_privilege($3, format('%I.%I', 'marketplace', required.table_name), required.privilege)
        ORDER BY required.table_name, required.privilege
      `, [contracts.privilegePairs.map((item) => item.table), contracts.privilegePairs.map((item) => item.privilege), applicationRole])
      if (missingPrivileges.rows.length) issues.push(`Configured runtime role lacks required application privileges: ${missingPrivileges.rows.map(({ table_name, privilege }) => `${table_name}:${privilege}`).join(', ')}.`)
      const extraRuntimePrivileges = await client.query(`
        SELECT relation.relname AS table_name, required.privilege
        FROM pg_class AS relation
        JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
        CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']::text[]) AS required(privilege)
        WHERE namespace.nspname = 'marketplace' AND relation.relkind IN ('r', 'p', 'v', 'm', 'f')
          AND has_table_privilege($1, relation.oid, required.privilege)
          AND NOT EXISTS (
            SELECT 1 FROM unnest($2::text[], $3::text[]) AS expected(table_name, privilege)
            WHERE expected.table_name = relation.relname AND expected.privilege = required.privilege
          )
        ORDER BY relation.relname, required.privilege
      `, [applicationRole, contracts.privilegePairs.map((item) => item.table), contracts.privilegePairs.map((item) => item.privilege)])
      if (extraRuntimePrivileges.rows.length) issues.push(`Configured runtime role has unnecessary Marketplace table privileges: ${extraRuntimePrivileges.rows.map(({ table_name, privilege }) => `${table_name}:${privilege}`).join(', ')}.`)
      const roleAccess = await client.query(`
        SELECT roles.role_name,
               to_regrole(roles.role_name) IS NOT NULL AS role_exists,
               CASE WHEN to_regrole(roles.role_name) IS NULL OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'marketplace') THEN NULL
                    ELSE has_schema_privilege(roles.role_name, 'marketplace', 'USAGE') END AS schema_usage,
               CASE WHEN to_regrole(roles.role_name) IS NULL OR to_regclass('marketplace.marketplace_products') IS NULL THEN NULL
                    ELSE has_table_privilege(roles.role_name, 'marketplace.marketplace_products', 'SELECT') END AS product_read
        FROM unnest(ARRAY['anon', 'authenticated', 'service_role']::text[]) AS roles(role_name)
      `)
      if (roleAccess.rows.some(({ role_name, schema_usage, product_read }) => ['anon', 'authenticated'].includes(role_name) && (schema_usage || product_read))) {
        issues.push('Anonymous or authenticated Supabase roles can access Marketplace data.')
      }
      const rlsResult = await client.query(`
        SELECT relation.relname AS table_name, relation.relrowsecurity AS rls_enabled,
               relation.relforcerowsecurity AS force_rls,
               COALESCE(array_agg(policy.polname) FILTER (WHERE policy.polname IS NOT NULL), ARRAY[]::name[]) AS policies
        FROM pg_class AS relation
        JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
        LEFT JOIN pg_policy AS policy ON policy.polrelid = relation.oid
        WHERE namespace.nspname = 'marketplace' AND relation.relkind = 'r'
        GROUP BY relation.relname, relation.relrowsecurity, relation.relforcerowsecurity
        ORDER BY relation.relname
      `)
      const rlsDrift = marketplaceRlsDrift(contracts.rlsContracts, rlsResult.rows)
      if (rlsDrift.length) issues.push(`Marketplace RLS/policy definitions differ from the approved snapshot: ${rlsDrift.join(', ')}.`)
      const liveObjects = await client.query(`
        SELECT 'index'::text AS kind, index_relation.relname AS object_name
        FROM pg_index AS index_row
        JOIN pg_class AS index_relation ON index_relation.oid = index_row.indexrelid
        JOIN pg_class AS table_relation ON table_relation.oid = index_row.indrelid
        JOIN pg_namespace AS namespace ON namespace.oid = table_relation.relnamespace
        WHERE namespace.nspname = 'marketplace'
        UNION ALL
        SELECT CASE constraint_row.contype WHEN 'c' THEN 'checkConstraint' WHEN 'u' THEN 'uniqueConstraint' END,
               constraint_row.conname
        FROM pg_constraint AS constraint_row
        JOIN pg_class AS table_relation ON table_relation.oid = constraint_row.conrelid
        JOIN pg_namespace AS namespace ON namespace.oid = table_relation.relnamespace
        WHERE namespace.nspname = 'marketplace' AND constraint_row.contype IN ('c', 'u')
      `)
      const missingSchemaObjects = missingMarketplaceSchemaObjects(contracts, liveObjects.rows)
      if (missingSchemaObjects.length) issues.push(`Marketplace indexes, check constraints, or unique constraints missing from the live schema: ${missingSchemaObjects.join(', ')}.`)
      const livePrimaryKeys = await client.query(`
        SELECT relation.relname AS table_name,
               array_agg(attribute.attname::text ORDER BY key_column.ordinality) AS primary_key_columns
        FROM pg_constraint AS constraint_row
        JOIN pg_class AS relation ON relation.oid = constraint_row.conrelid
        JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
        CROSS JOIN LATERAL unnest(constraint_row.conkey) WITH ORDINALITY AS key_column(attnum, ordinality)
        JOIN pg_attribute AS attribute ON attribute.attrelid = relation.oid AND attribute.attnum = key_column.attnum
        WHERE namespace.nspname = 'marketplace' AND constraint_row.contype = 'p'
        GROUP BY relation.relname
      `)
      const missingPrimaryKeys = missingPrimaryKeyRelationships(contracts.primaryKeys, livePrimaryKeys.rows)
      if (missingPrimaryKeys.length) issues.push(`Marketplace primary keys differ from the approved snapshot: ${missingPrimaryKeys.map((key) => `${key.table}(${key.columns.join(',')})`).join(', ')}.`)
      const liveForeignKeys = await client.query(`
        SELECT source.relname AS table_name,
               target_namespace.nspname AS target_schema,
               target.relname AS target_table,
               array_agg(source_attribute.attname::text ORDER BY source_key.ordinality) AS source_columns,
               array_agg(target_attribute.attname::text ORDER BY source_key.ordinality) AS target_columns,
               CASE constraint_row.confdeltype
                 WHEN 'a' THEN 'no action' WHEN 'r' THEN 'restrict' WHEN 'c' THEN 'cascade'
                 WHEN 'n' THEN 'set null' WHEN 'd' THEN 'set default'
               END AS on_delete,
               CASE constraint_row.confupdtype
                 WHEN 'a' THEN 'no action' WHEN 'r' THEN 'restrict' WHEN 'c' THEN 'cascade'
                 WHEN 'n' THEN 'set null' WHEN 'd' THEN 'set default'
               END AS on_update
        FROM pg_constraint AS constraint_row
        JOIN pg_class AS source ON source.oid = constraint_row.conrelid
        JOIN pg_namespace AS source_namespace ON source_namespace.oid = source.relnamespace
        JOIN pg_class AS target ON target.oid = constraint_row.confrelid
        JOIN pg_namespace AS target_namespace ON target_namespace.oid = target.relnamespace
        CROSS JOIN LATERAL unnest(constraint_row.conkey) WITH ORDINALITY AS source_key(attnum, ordinality)
        JOIN LATERAL unnest(constraint_row.confkey) WITH ORDINALITY AS target_key(attnum, ordinality)
          ON target_key.ordinality = source_key.ordinality
        JOIN pg_attribute AS source_attribute ON source_attribute.attrelid = source.oid AND source_attribute.attnum = source_key.attnum
        JOIN pg_attribute AS target_attribute ON target_attribute.attrelid = target.oid AND target_attribute.attnum = target_key.attnum
        WHERE source_namespace.nspname = 'marketplace' AND constraint_row.contype = 'f'
        GROUP BY constraint_row.oid, source.relname, target_namespace.nspname, target.relname
      `)
      const missingForeignKeys = missingForeignKeyRelationships(contracts.foreignKeys, liveForeignKeys.rows)
      if (missingForeignKeys.length) {
        issues.push(`Marketplace foreign-key relationships missing from the live schema: ${missingForeignKeys.map((foreignKey) => `${foreignKey.table}(${foreignKey.columns.join(',')}) -> ${foreignKey.schema}.${foreignKey.targetTable}(${foreignKey.targetColumns.join(',')})`).join(', ')}.`)
      }
      const schemaOwner = await client.query(`
        SELECT to_regrole($1) IS NOT NULL AS role_exists,
               CASE WHEN to_regrole($1) IS NULL THEN false
                    ELSE (SELECT NOT role.rolcanlogin AND NOT role.rolsuper AND NOT role.rolcreatedb AND NOT role.rolcreaterole AND NOT role.rolreplication AND NOT role.rolbypassrls FROM pg_roles role WHERE role.oid = to_regrole($1)) END AS role_safe,
          CASE WHEN to_regrole($1) IS NULL OR to_regrole($2) IS NULL THEN false ELSE pg_has_role($2, $1, 'SET') END AS migration_can_set,
               count(relation.oid)::integer AS table_count,
               COALESCE(array_agg(relation.relname || ':' || pg_get_userbyid(relation.relowner))
                 FILTER (WHERE relation.relowner <> to_regrole($1)), ARRAY[]::text[]) AS ownership_mismatches
        FROM pg_class AS relation
        JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
        WHERE namespace.nspname = 'marketplace' AND relation.relkind IN ('r', 'p') AND relation.relname <> '__drizzle_migrations'
      `, [process.env.MARKETPLACE_SCHEMA_OWNER_ROLE, process.env.MARKETPLACE_MIGRATION_DATABASE_ROLE])
      const schemaOwnerState = schemaOwner.rows[0]
      for (const issue of marketplaceOwnershipIssues(schemaOwnerState, process.env.MARKETPLACE_SCHEMA_OWNER_ROLE)) {
        issues.push(issue)
      }
      if (!schemaOwnerState?.migration_can_set) issues.push('Configured migration role cannot SET ROLE to the Marketplace schema owner.')
      const marketplaceTableAccess = await client.query(`
        SELECT relation.relname AS table_name,
               pg_get_userbyid(relation.relowner) AS owner,
               COALESCE(array_agg(DISTINCT
                 (CASE WHEN access.grantee = 0 THEN 'PUBLIC' ELSE grantee_role.rolname END)
                 || ':' || access.privilege_type
                 || CASE WHEN access.is_grantable THEN ':grantable' ELSE '' END
               ) FILTER (WHERE access.grantee IS NOT NULL), ARRAY[]::text[]) AS acl
        FROM pg_class AS relation
        JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
        CROSS JOIN LATERAL aclexplode(COALESCE(relation.relacl, acldefault('r', relation.relowner))) AS access
        LEFT JOIN pg_roles AS grantee_role ON grantee_role.oid = access.grantee
        WHERE namespace.nspname = 'marketplace' AND relation.relkind IN ('r', 'p') AND relation.relname <> '__drizzle_migrations'
        GROUP BY relation.relname, relation.relowner
        ORDER BY relation.relname
      `)
      const schemaPublicPrivileges = await client.query(`
        SELECT access.privilege_type
        FROM pg_namespace AS namespace
        CROSS JOIN LATERAL aclexplode(COALESCE(namespace.nspacl, acldefault('n', namespace.nspowner))) AS access
        WHERE namespace.nspname = 'marketplace' AND access.grantee = 0
        ORDER BY access.privilege_type
      `)
      const otherPublicPrivileges = await client.query(`
        SELECT 'sequence'::text AS object_type, relation.relname AS object_name, access.privilege_type
        FROM pg_class AS relation
        JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
        CROSS JOIN LATERAL aclexplode(COALESCE(relation.relacl, acldefault('S', relation.relowner))) AS access
        WHERE namespace.nspname = 'marketplace' AND relation.relkind = 'S' AND access.grantee = 0
        UNION ALL
        SELECT 'function'::text AS object_type, procedure.oid::regprocedure::text AS object_name, access.privilege_type
        FROM pg_proc AS procedure
        JOIN pg_namespace AS namespace ON namespace.oid = procedure.pronamespace
        CROSS JOIN LATERAL aclexplode(COALESCE(procedure.proacl, acldefault('f', procedure.proowner))) AS access
        WHERE namespace.nspname = 'marketplace' AND access.grantee = 0
        UNION ALL
        SELECT 'default privilege'::text AS object_type, default_acl.defaclobjtype::text AS object_name, access.privilege_type
        FROM pg_default_acl AS default_acl
        LEFT JOIN pg_namespace AS namespace ON namespace.oid = default_acl.defaclnamespace
        CROSS JOIN LATERAL aclexplode(default_acl.defaclacl) AS access
        WHERE (default_acl.defaclnamespace = 0 OR namespace.nspname = 'marketplace') AND access.grantee = 0
        ORDER BY object_type, object_name, privilege_type
      `)
      const schemaPublicPrivilegeNames = schemaPublicPrivileges.rows.map(({ privilege_type }) => privilege_type)
      const otherPublicPrivilegeNames = otherPublicPrivileges.rows.map(({ object_type, object_name, privilege_type }) => `${object_type}.${object_name}:${privilege_type}`)
      issues.push(...marketplacePublicAclIssues(marketplaceTableAccess.rows, schemaPublicPrivilegeNames, otherPublicPrivilegeNames))
      const migrationRoleState = await client.query(`
        SELECT role.rolname, role.rolsuper, role.rolcreatedb, role.rolcreaterole, role.rolreplication, role.rolbypassrls,
               to_regrole(role.rolname) IS NOT NULL AS role_exists,
               has_schema_privilege(role.rolname, 'marketplace', 'USAGE') AS marketplace_usage,
               has_schema_privilege(role.rolname, 'marketplace', 'CREATE') AS marketplace_create,
               has_schema_privilege(role.rolname, 'public', 'CREATE') AS public_create,
               (SELECT count(*)::integer FROM pg_class AS relation
                 JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
                WHERE namespace.nspname = 'marketplace' AND relation.relkind IN ('r','p','v','m','f')
                  AND (has_table_privilege(role.rolname, relation.oid, 'SELECT')
                    OR has_table_privilege(role.rolname, relation.oid, 'INSERT')
                    OR has_table_privilege(role.rolname, relation.oid, 'UPDATE')
                    OR has_table_privilege(role.rolname, relation.oid, 'DELETE')
                    OR has_table_privilege(role.rolname, relation.oid, 'TRUNCATE')
                    OR has_table_privilege(role.rolname, relation.oid, 'REFERENCES')
                    OR has_table_privilege(role.rolname, relation.oid, 'TRIGGER'))) AS marketplace_table_privilege_count,
               (SELECT count(*)::integer FROM pg_class AS relation
                 JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
                WHERE namespace.nspname = 'public' AND relation.relkind IN ('r','p','v','m','f')
                  AND (has_table_privilege(role.rolname, relation.oid, 'SELECT')
                    OR has_table_privilege(role.rolname, relation.oid, 'INSERT')
                    OR has_table_privilege(role.rolname, relation.oid, 'UPDATE')
                    OR has_table_privilege(role.rolname, relation.oid, 'DELETE'))) AS public_table_privilege_count,
               pg_has_role(role.rolname, $2, 'SET') AS can_set_schema_owner,
               CASE WHEN to_regrole('postgres') IS NULL THEN false ELSE pg_has_role(role.rolname, 'postgres', 'SET') END AS can_set_postgres,
               CASE WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN false
                    ELSE has_table_privilege(role.rolname, 'supabase_migrations.schema_migrations', 'SELECT') END AS can_read_ledger,
               CASE WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN false
                    ELSE (has_table_privilege(role.rolname, 'supabase_migrations.schema_migrations', 'INSERT')
                      OR has_table_privilege(role.rolname, 'supabase_migrations.schema_migrations', 'UPDATE')
                      OR has_table_privilege(role.rolname, 'supabase_migrations.schema_migrations', 'DELETE')
                      OR has_table_privilege(role.rolname, 'supabase_migrations.schema_migrations', 'TRUNCATE')) END AS can_write_ledger,
               to_regclass('supabase_migrations.schema_migrations') IS NOT NULL AS ledger_exists
        FROM pg_roles AS role WHERE role.rolname = $1
      `, [expected.migrationRole, expected.schemaOwnerRole])
      const migrationRole = migrationRoleState.rows[0]
      issues.push(...marketplaceMigratorIssues(migrationRole, expected.migrationRole, expected.schemaOwnerRole))
      const preflightRoleEscalation = await client.query(`
        SELECT pg_has_role(current_user, $1, 'SET') AS can_set_migration_role,
           pg_has_role(current_user, $2, 'SET') AS can_set_schema_owner,
           CASE WHEN to_regrole('postgres') IS NULL THEN false ELSE pg_has_role(current_user, 'postgres', 'SET') END AS can_set_postgres
      `, [expected.migrationRole, expected.schemaOwnerRole])
      if (preflightRoleEscalation.rows[0]?.can_set_migration_role || preflightRoleEscalation.rows[0]?.can_set_schema_owner || preflightRoleEscalation.rows[0]?.can_set_postgres) {
        issues.push('Preflight role can SET ROLE to a privileged migration, schema-owner, or postgres role.')
      }
      const publicSchemaDefinition = (await client.query(publicFingerprintQuery)).rows[0]
      const publicSchemaFingerprint = {
        fingerprint: fingerprintPublicSchemaDefinitions(publicSchemaDefinition?.canonical_definitions ?? ''),
        definition_count: publicSchemaDefinition?.definition_count ?? 0,
      }
      if (!publicSchemaDefinition?.definition_count) issues.push('Kitz public-schema fingerprint has no catalog definitions and cannot be verified.')
      const marketplaceSequences = await client.query(`
        SELECT relation.relname AS name,
               pg_get_userbyid(relation.relowner) AS owner,
               has_sequence_privilege($1, relation.oid, 'USAGE') AS can_use
        FROM pg_class AS relation
        JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
        WHERE namespace.nspname = 'marketplace' AND relation.relkind = 'S'
        ORDER BY relation.relname
      `, [expected.runtimeRole])
      const marketplaceFunctions = await client.query(`
        SELECT procedure.oid::regprocedure::text AS signature,
               pg_get_userbyid(procedure.proowner) AS owner,
               procedure.prosecdef AS security_definer
        FROM pg_proc AS procedure
        JOIN pg_namespace AS namespace ON namespace.oid = procedure.pronamespace
        WHERE namespace.nspname = 'marketplace'
        ORDER BY procedure.oid::regprocedure::text
      `)
      issues.push(...marketplaceSequenceAndFunctionIssues(marketplaceSequences.rows, marketplaceFunctions.rows, expected.runtimeRole, expected.schemaOwnerRole))
      const ledgerAccess = await client.query(`
        SELECT to_regclass('supabase_migrations.schema_migrations') IS NOT NULL AS ledger_exists,
               CASE WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN false
                    ELSE has_table_privilege(current_user, 'supabase_migrations.schema_migrations', 'SELECT') END AS can_read_ledger,
               CASE WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN false
                    ELSE (has_table_privilege(current_user, 'supabase_migrations.schema_migrations', 'INSERT')
                      OR has_table_privilege(current_user, 'supabase_migrations.schema_migrations', 'UPDATE')
                      OR has_table_privilege(current_user, 'supabase_migrations.schema_migrations', 'DELETE')
                      OR has_table_privilege(current_user, 'supabase_migrations.schema_migrations', 'TRUNCATE')) END AS can_write_ledger
      `)
        if (!ledgerAccess.rows[0]?.ledger_exists || !ledgerAccess.rows[0]?.can_read_ledger || ledgerAccess.rows[0]?.can_write_ledger) {
          issues.push('Preflight database role must be able to read, but not modify, the Supabase migration ledger.')
      }
        const liveLedgerRows = ledgerAccess.rows[0]?.ledger_exists
          ? (await client.query(`SELECT version::text AS version, COALESCE(name, '') AS name, COALESCE(cardinality(statements), 0)::integer AS statement_count FROM supabase_migrations.schema_migrations ORDER BY version`)).rows
          : []
        const ledgerSummary = {
          count: ledgerAccess.rows[0]?.ledger_exists ? liveLedgerRows.length : null,
          latest: liveLedgerRows.at(-1)?.version ?? null,
          rows: liveLedgerRows,
        }
      return {
        identity: {
          database: identity?.database_name,
          role: identity?.role_name,
          host: parsed.url.hostname,
          configuredHost: parsed.url.hostname,
          serverAddress: identity?.server_address,
          serverPort: identity?.server_port,
          serverVersion: identity?.server_version,
          currentSchema: identity?.current_schema,
          projectReference: parsed.projectReference,
          marketplaceSchemaExists: identity?.marketplace_schema_exists,
          marketplaceUsage: identity?.marketplace_usage,
          marketplaceCreate: identity?.marketplace_create,
          marketplaceTablePrivilegeCount: identity?.marketplace_table_privilege_count,
          publicCreate: identity?.public_create,
          publicTablePrivilegeCount: identity?.public_table_privilege_count,
          superuser: identity?.rolsuper,
          createDatabase: identity?.rolcreatedb,
          createRole: identity?.rolcreaterole,
          replication: identity?.rolreplication,
          bypassRls: identity?.rolbypassrls,
        },
        runtimeRole: applicationRoleState,
        migrationRole,
        schemaOwner: schemaOwnerState,
        connectionSecurity,
        schemaInventory: {
          tables: marketplaceCatalog?.tables ?? [],
          columns: marketplaceCatalog?.tables.flatMap((table) => table.columns.map((column) => ({ table: table.name, ...column }))) ?? [],
          sequences: marketplaceCatalog?.sequences ?? marketplaceSequences.rows,
          functions: marketplaceCatalog?.functions ?? marketplaceFunctions.rows,
          expectedSequences: marketplaceCatalog ? expectedMarketplaceSequences(contracts.catalogTables) : [],
        },
        catalogReconciliation: marketplaceCatalog?.reconciliation ?? null,
        dataApiExposure: marketplaceCatalog?.apiExposure ?? null,
        rolePrivileges: marketplaceCatalog?.rolePrivileges ?? [],
        marketplaceTableAccess: marketplaceTableAccess.rows,
        marketplaceSchemaPublicPrivileges: [
          ...schemaPublicPrivilegeNames.map((privilege) => `schema:${privilege}`),
          ...otherPublicPrivilegeNames,
        ],
        preflightRoleEscalation: preflightRoleEscalation.rows[0],
        supabaseRoles: roleAccess.rows,
        rls: rlsResult.rows,
        marketplaceSellerTermsColumnExists: sellerTermsColumnExists,
        publicSchemaFingerprint: publicSchemaFingerprint?.fingerprint ?? null,
        publicSchemaDefinitionCount: publicSchemaFingerprint?.definition_count ?? 0,
        supabaseMigrationLedger: { exists: ledgerAccess.rows[0]?.ledger_exists, ...ledgerSummary },
      }
    }

    if (label === 'runtime') {
      if (!identity?.marketplace_usage) issues.push('Runtime role lacks USAGE on marketplace.')
      if (identity?.marketplace_create) issues.push('Runtime role has CREATE on marketplace; use a separate migration role.')
      if (identity?.marketplace_owned_relation_count > 0) issues.push(`Runtime role owns ${identity.marketplace_owned_relation_count} Marketplace relations; transfer ownership to the migration/owner role.`)
      if (identity?.public_table_privilege_count > 0) issues.push(`Runtime role has DML access to ${identity.public_table_privilege_count} public-schema relations; MarketHub runtime must remain isolated from Kitz.`)
      if (identity?.rolbypassrls) issues.push('Runtime role has BYPASSRLS; verify and remove unless a reviewed requirement justifies it.')
      const missingTables = await client.query(`
        SELECT required.table_name
        FROM unnest($1::text[]) AS required(table_name)
        WHERE to_regclass(format('%I.%I', 'marketplace', required.table_name)) IS NULL
        ORDER BY required.table_name
      `, [contracts.tables])
      const plannedTables = new Set(plannedChanges.createdTables ?? [])
      const unexpectedMissingTables = missingTables.rows.filter(({ table_name }) => !plannedTables.has(table_name))
      if (unexpectedMissingTables.length) issues.push(`Runtime target is missing expected Marketplace tables: ${unexpectedMissingTables.map(({ table_name }) => table_name).join(', ')}.`)
      const missingPrivileges = await client.query(`
        SELECT required.table_name, required.privilege
        FROM unnest($1::text[], $2::text[]) AS required(table_name, privilege)
        WHERE to_regclass(format('%I.%I', 'marketplace', required.table_name)) IS NOT NULL
          AND NOT has_table_privilege(current_user, format('%I.%I', 'marketplace', required.table_name), required.privilege)
        ORDER BY required.table_name, required.privilege
      `, [contracts.privilegePairs.map((item) => item.table), contracts.privilegePairs.map((item) => item.privilege)])
      if (missingPrivileges.rows.length) issues.push(`Runtime role lacks required application privileges: ${missingPrivileges.rows.map(({ table_name, privilege }) => `${table_name}:${privilege}`).join(', ')}.`)
      const extraPrivileges = await client.query(`
        SELECT relation.relname AS table_name, required.privilege
        FROM pg_class AS relation
        JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
        CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']::text[]) AS required(privilege)
        WHERE namespace.nspname = 'marketplace' AND relation.relkind IN ('r', 'p', 'v', 'm', 'f')
          AND has_table_privilege(current_user, relation.oid, required.privilege)
          AND NOT EXISTS (
            SELECT 1 FROM unnest($1::text[], $2::text[]) AS expected(table_name, privilege)
            WHERE expected.table_name = relation.relname AND expected.privilege = required.privilege
          )
        ORDER BY relation.relname, required.privilege
      `, [contracts.privilegePairs.map((item) => item.table), contracts.privilegePairs.map((item) => item.privilege)])
      if (extraPrivileges.rows.length) issues.push(`Runtime role has unnecessary Marketplace table privileges: ${extraPrivileges.rows.map(({ table_name, privilege }) => `${table_name}:${privilege}`).join(', ')}.`)
      const sequenceResult = await client.query(`
        SELECT sequence.relname AS name,
               pg_get_userbyid(sequence.relowner) AS owner,
               has_sequence_privilege(current_user, sequence.oid, 'USAGE') AS can_use
        FROM unnest($1::text[], $2::text[]) AS required(table_name, column_name)
        CROSS JOIN LATERAL (
          SELECT to_regclass(pg_get_serial_sequence(
            format('%I.%I', 'marketplace', required.table_name), required.column_name
          )) AS sequence_oid
        ) AS linked
        JOIN pg_class AS sequence ON sequence.oid = linked.sequence_oid
        JOIN pg_namespace AS namespace ON namespace.oid = sequence.relnamespace
        WHERE namespace.nspname = 'marketplace' AND sequence.relkind = 'S'
        ORDER BY sequence.relname
      `, [contracts.runtimeSequenceColumns.map(({ table }) => table.split('.').at(-1)), contracts.runtimeSequenceColumns.map(({ column }) => column)])
      issues.push(...runtimeSequencePrivilegeIssues(sequenceResult.rows, identity?.role_name))
      const liveColumns = await client.query(`
        SELECT relation.relname AS table_name,
               attribute.attname AS column_name,
               format_type(attribute.atttypid, attribute.atttypmod) AS data_type,
               attribute.attnotnull AS not_null,
               pg_get_expr(default_value.adbin, default_value.adrelid) AS default_expression
        FROM pg_attribute AS attribute
        JOIN pg_class AS relation ON relation.oid = attribute.attrelid
        JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
        LEFT JOIN pg_attrdef AS default_value ON default_value.adrelid = relation.oid AND default_value.adnum = attribute.attnum
        WHERE namespace.nspname = 'marketplace'
          AND relation.relkind IN ('r', 'p', 'v', 'm', 'f')
          AND attribute.attnum > 0 AND NOT attribute.attisdropped
      `)
      const liveColumnKeys = new Set(liveColumns.rows.map(({ table_name, column_name }) => `${table_name}.${column_name}`))
      const plannedColumns = new Set(plannedChanges.addedColumns ?? [])
      const missingColumns = contracts.columns.filter(({ table, column }) => !liveColumnKeys.has(`${table}.${column}`) && !plannedColumns.has(`${table}.${column}`))
      if (missingColumns.length) issues.push(`Marketplace columns missing from the live schema: ${missingColumns.map(({ table, column }) => `${table}.${column}`).join(', ')}.`)
      const columnDrift = marketplaceColumnDefinitionDrift(contracts.columns, liveColumns.rows)
      if (columnDrift.length) issues.push(`Marketplace column definitions differ from the approved snapshot: ${columnDrift.join('; ')}.`)
      const sellerTermsColumnExists = liveColumnKeys.has('marketplace_seller_accounts.terms_accepted_at')
      if (!sellerTermsColumnExists && !plannedColumns.has('marketplace_seller_accounts.terms_accepted_at')) {
        issues.push('Marketplace seller terms acceptance column is missing and is not covered by the approved plan.')
      }

      const liveObjects = await client.query(`
        SELECT 'index'::text AS kind, index_relation.relname AS object_name
        FROM pg_index AS index_row
        JOIN pg_class AS index_relation ON index_relation.oid = index_row.indexrelid
        JOIN pg_class AS table_relation ON table_relation.oid = index_row.indrelid
        JOIN pg_namespace AS namespace ON namespace.oid = table_relation.relnamespace
        WHERE namespace.nspname = 'marketplace'
        UNION ALL
        SELECT CASE constraint_row.contype WHEN 'f' THEN 'foreignKey' WHEN 'c' THEN 'checkConstraint' WHEN 'u' THEN 'uniqueConstraint' ELSE 'otherConstraint' END,
               constraint_row.conname
        FROM pg_constraint AS constraint_row
        JOIN pg_class AS table_relation ON table_relation.oid = constraint_row.conrelid
        JOIN pg_namespace AS namespace ON namespace.oid = table_relation.relnamespace
        WHERE namespace.nspname = 'marketplace' AND constraint_row.contype IN ('c', 'u')
      `)
      const liveObjectNames = new Map()
      for (const row of liveObjects.rows) liveObjectNames.set(row.kind, [...(liveObjectNames.get(row.kind) ?? []), row.object_name])
      const objectContracts = [
        ['index', contracts.indexes],
        ['checkConstraint', contracts.checkConstraints],
        ['uniqueConstraint', contracts.uniqueConstraints],
      ]
      const missingSchemaObjects = []
      for (const [kind, expectedNames] of objectContracts) {
        const present = new Set(liveObjectNames.get(kind) ?? [])
        for (const name of expectedNames) if (!present.has(name)) missingSchemaObjects.push(`${kind}:${name}`)
      }
      if (missingSchemaObjects.length) issues.push(`Marketplace indexes, check constraints, or unique constraints missing from the live schema: ${missingSchemaObjects.join(', ')}.`)

      const livePrimaryKeys = await client.query(`
        SELECT relation.relname AS table_name,
               array_agg(attribute.attname::text ORDER BY key_column.ordinality) AS primary_key_columns
        FROM pg_constraint AS constraint_row
        JOIN pg_class AS relation ON relation.oid = constraint_row.conrelid
        JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
        CROSS JOIN LATERAL unnest(constraint_row.conkey) WITH ORDINALITY AS key_column(attnum, ordinality)
        JOIN pg_attribute AS attribute ON attribute.attrelid = relation.oid AND attribute.attnum = key_column.attnum
        WHERE namespace.nspname = 'marketplace' AND constraint_row.contype = 'p'
        GROUP BY relation.relname
      `)
      const missingPrimaryKeys = missingPrimaryKeyRelationships(contracts.primaryKeys, livePrimaryKeys.rows)
      if (missingPrimaryKeys.length) issues.push(`Marketplace primary keys differ from the approved snapshot: ${missingPrimaryKeys.map((key) => `${key.table}(${key.columns.join(',')})`).join(', ')}.`)

      const liveForeignKeys = await client.query(`
        SELECT source.relname AS table_name,
               target_namespace.nspname AS target_schema,
               target.relname AS target_table,
               array_agg(source_attribute.attname::text ORDER BY source_key.ordinality) AS source_columns,
               array_agg(target_attribute.attname::text ORDER BY source_key.ordinality) AS target_columns,
               CASE constraint_row.confdeltype
                 WHEN 'a' THEN 'no action' WHEN 'r' THEN 'restrict' WHEN 'c' THEN 'cascade'
                 WHEN 'n' THEN 'set null' WHEN 'd' THEN 'set default'
               END AS on_delete,
               CASE constraint_row.confupdtype
                 WHEN 'a' THEN 'no action' WHEN 'r' THEN 'restrict' WHEN 'c' THEN 'cascade'
                 WHEN 'n' THEN 'set null' WHEN 'd' THEN 'set default'
               END AS on_update
        FROM pg_constraint AS constraint_row
        JOIN pg_class AS source ON source.oid = constraint_row.conrelid
        JOIN pg_namespace AS source_namespace ON source_namespace.oid = source.relnamespace
        JOIN pg_class AS target ON target.oid = constraint_row.confrelid
        JOIN pg_namespace AS target_namespace ON target_namespace.oid = target.relnamespace
        CROSS JOIN LATERAL unnest(constraint_row.conkey) WITH ORDINALITY AS source_key(attnum, ordinality)
        JOIN LATERAL unnest(constraint_row.confkey) WITH ORDINALITY AS target_key(attnum, ordinality)
          ON target_key.ordinality = source_key.ordinality
        JOIN pg_attribute AS source_attribute ON source_attribute.attrelid = source.oid AND source_attribute.attnum = source_key.attnum
        JOIN pg_attribute AS target_attribute ON target_attribute.attrelid = target.oid AND target_attribute.attnum = target_key.attnum
        WHERE source_namespace.nspname = 'marketplace' AND constraint_row.contype = 'f'
        GROUP BY constraint_row.oid, source.relname, target_namespace.nspname, target.relname
      `)
      const missingForeignKeys = missingForeignKeyRelationships(contracts.foreignKeys, liveForeignKeys.rows)
      if (missingForeignKeys.length) {
        issues.push(`Marketplace foreign-key relationships missing from the live schema: ${missingForeignKeys.map((foreignKey) => `${foreignKey.table}(${foreignKey.columns.join(',')}) -> ${foreignKey.schema}.${foreignKey.targetTable}(${foreignKey.targetColumns.join(',')})`).join(', ')}.`)
      }

      const schemaOwner = await client.query(`
        SELECT to_regrole($1) IS NOT NULL AS exists,
               CASE WHEN to_regrole($1) IS NULL OR to_regrole($2) IS NULL THEN false ELSE pg_has_role($2, $1, 'SET') END AS can_set,
               CASE WHEN to_regrole($1) IS NULL THEN false ELSE (SELECT NOT role.rolcanlogin AND NOT role.rolsuper AND NOT role.rolcreatedb AND NOT role.rolcreaterole AND NOT role.rolreplication AND NOT role.rolbypassrls FROM pg_roles role WHERE role.oid = to_regrole($1)) END AS role_safe,
               CASE WHEN to_regrole($1) IS NULL THEN 0 ELSE (SELECT count(*)::integer FROM pg_class relation JOIN pg_namespace namespace ON namespace.oid = relation.relnamespace WHERE namespace.nspname = 'marketplace' AND relation.relowner = to_regrole($1) AND relation.relname <> '__drizzle_migrations' AND relation.relkind IN ('r','p')) END AS owned_application_tables
      `, [process.env.MARKETPLACE_SCHEMA_OWNER_ROLE, process.env.MARKETPLACE_MIGRATION_DATABASE_ROLE])
      const schemaOwnerState = schemaOwner.rows[0]
      if (!schemaOwnerState?.exists || !schemaOwnerState?.can_set || !schemaOwnerState?.role_safe || Number(schemaOwnerState?.owned_application_tables) !== 41) {
        issues.push('Migration role must have SET-only access to the safe non-login schema owner of all 41 Marketplace application tables.')
      }

      const roleAccess = await client.query(`
        SELECT roles.role_name,
               to_regrole(roles.role_name) IS NOT NULL AS role_exists,
               CASE WHEN to_regrole(roles.role_name) IS NULL OR NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'marketplace') THEN NULL
                    ELSE has_schema_privilege(roles.role_name, 'marketplace', 'USAGE') END AS schema_usage,
               CASE WHEN to_regrole(roles.role_name) IS NULL OR to_regclass('marketplace.marketplace_products') IS NULL THEN NULL
                    ELSE has_table_privilege(roles.role_name, 'marketplace.marketplace_products', 'SELECT') END AS product_read
        FROM unnest(ARRAY['anon', 'authenticated', 'service_role']::text[]) AS roles(role_name)
      `)
      const publicRoles = roleAccess.rows.filter(({ role_name, schema_usage, product_read }) => ['anon', 'authenticated'].includes(role_name) && (schema_usage || product_read))
      if (publicRoles.length) issues.push(`Anonymous/authenticated Supabase roles can access Marketplace data: ${publicRoles.map(({ role_name }) => role_name).join(', ')}.`)

      const rlsResult = await client.query(`
        SELECT relation.relname AS table_name, relation.relrowsecurity AS rls_enabled,
               relation.relforcerowsecurity AS force_rls,
               COALESCE(array_agg(policy.polname) FILTER (WHERE policy.polname IS NOT NULL), ARRAY[]::name[]) AS policies
        FROM pg_class AS relation
        JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
        LEFT JOIN pg_policy AS policy ON policy.polrelid = relation.oid
        WHERE namespace.nspname = 'marketplace' AND relation.relkind = 'r'
        GROUP BY relation.relname, relation.relrowsecurity, relation.relforcerowsecurity
        ORDER BY relation.relname
      `)
      const publicSchemaDefinitions = (await client.query(publicFingerprintQuery)).rows[0]
      const publicSchemaFingerprint = {
        fingerprint: fingerprintPublicSchemaDefinitions(publicSchemaDefinitions?.canonical_definitions ?? ''),
        definition_count: publicSchemaDefinitions?.definition_count ?? 0,
      }
      if (!publicSchemaDefinitions?.definition_count) issues.push('Kitz public-schema fingerprint has no catalog definitions and cannot be verified.')
      const ledgerExists = (await client.query(`SELECT to_regclass('supabase_migrations.schema_migrations') IS NOT NULL AS exists`)).rows[0]?.exists === true
      let ledger = { exists: ledgerExists, count: null, latest: null }
      if (ledgerExists) {
        const ledgerResult = await client.query(`SELECT count(*)::integer AS count, max(version)::text AS latest FROM supabase_migrations.schema_migrations`)
        ledger = { exists: true, ...ledgerResult.rows[0] }
      }
      return {
        identity: {
          database: identity?.database_name,
          role: identity?.role_name,
          host: parsed.url.hostname,
          marketplaceSchemaExists: identity?.marketplace_schema_exists,
          marketplaceUsage: identity?.marketplace_usage,
          marketplaceCreate: identity?.marketplace_create,
          publicUsage: identity?.public_usage,
          publicCreate: identity?.public_create,
          publicTablePrivilegeCount: identity?.public_table_privilege_count,
          superuser: identity?.rolsuper,
          createDatabase: identity?.rolcreatedb,
          createRole: identity?.rolcreaterole,
          replication: identity?.rolreplication,
          bypassRls: identity?.rolbypassrls,
        },
        supabaseRoles: roleAccess.rows,
        marketplaceSequences: sequenceResult.rows,
        rls: rlsResult.rows,
        marketplaceSellerTermsColumnExists: sellerTermsColumnExists,
        publicSchemaFingerprint: publicSchemaFingerprint?.fingerprint ?? null,
        publicSchemaDefinitionCount: publicSchemaFingerprint?.definition_count ?? 0,
        supabaseMigrationLedger: ledger,
      }
    }

    if (!identity?.marketplace_schema_exists || identity?.marketplace_create) issues.push('Migration login must not have direct CREATE on marketplace; DDL must run via the schema-owner role.')
    if (identity?.public_create) issues.push('Migration role must not have CREATE on public.')
    if (identity?.marketplace_table_privilege_count > 0) issues.push('Migration role must not have application table DML privileges.')
    if (identity?.public_table_privilege_count > 0) issues.push(`Migration role has DML access to ${identity.public_table_privilege_count} public-schema relations.`)
    if (identity?.marketplace_usage !== true) issues.push('Migration role must have USAGE on marketplace.')
    const schemaOwner = await client.query(`
      SELECT to_regrole($1) IS NOT NULL AS exists,
             CASE WHEN to_regrole($1) IS NULL THEN false ELSE pg_has_role(current_user, $1, 'SET') END AS can_set,
             CASE WHEN to_regrole($1) IS NULL THEN false ELSE (SELECT NOT role.rolcanlogin AND NOT role.rolsuper AND NOT role.rolcreatedb AND NOT role.rolcreaterole AND NOT role.rolreplication AND NOT role.rolbypassrls FROM pg_roles role WHERE role.oid = to_regrole($1)) END AS role_safe,
             CASE WHEN to_regrole($1) IS NULL THEN 0 ELSE (SELECT count(*)::integer FROM pg_class relation JOIN pg_namespace namespace ON namespace.oid = relation.relnamespace WHERE namespace.nspname = 'marketplace' AND relation.relowner = to_regrole($1) AND relation.relname <> '__drizzle_migrations' AND relation.relkind IN ('r','p')) END AS owned_application_tables
    `, [process.env.MARKETPLACE_SCHEMA_OWNER_ROLE])
    const schemaOwnerState = schemaOwner.rows[0]
    if (!schemaOwnerState?.exists || !schemaOwnerState?.can_set || !schemaOwnerState?.role_safe || Number(schemaOwnerState?.owned_application_tables) !== 41) {
      issues.push('Migration role must SET ROLE to the safe non-login owner of all 41 Marketplace application tables before DDL.')
    }
    const ledgerPrivilege = await client.query(`
      SELECT to_regclass('supabase_migrations.schema_migrations') IS NOT NULL AS ledger_exists,
             CASE WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN false
                  ELSE has_table_privilege(current_user, 'supabase_migrations.schema_migrations', 'SELECT') END AS can_read_ledger,
             CASE WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN false
                  ELSE (has_table_privilege(current_user, 'supabase_migrations.schema_migrations', 'INSERT')
                    OR has_table_privilege(current_user, 'supabase_migrations.schema_migrations', 'UPDATE')
                    OR has_table_privilege(current_user, 'supabase_migrations.schema_migrations', 'DELETE')
                    OR has_table_privilege(current_user, 'supabase_migrations.schema_migrations', 'TRUNCATE')) END AS can_write_ledger
    `)
    const ledger = ledgerPrivilege.rows[0]
    if (!ledger?.ledger_exists || !ledger?.can_read_ledger || ledger?.can_write_ledger) issues.push('Migration role must read, but must not modify, the Supabase migration ledger.')
    return {
      identity: {
        database: identity?.database_name,
        role: identity?.role_name,
        host: parsed.url.hostname,
        marketplaceSchemaExists: identity?.marketplace_schema_exists,
        marketplaceUsage: identity?.marketplace_usage,
        marketplaceCreate: identity?.marketplace_create,
        publicUsage: identity?.public_usage,
        publicCreate: identity?.public_create,
        publicTablePrivilegeCount: identity?.public_table_privilege_count,
        superuser: identity?.rolsuper,
        createDatabase: identity?.rolcreatedb,
        createRole: identity?.rolcreaterole,
        replication: identity?.rolreplication,
        bypassRls: identity?.rolbypassrls,
      },
      supabaseMigrationLedger: ledger,
    }
  } finally {
    await client.end()
  }
}

async function main() {
  const options = getOptions()
  const issues = []
  const warnings = []
  const context = {
    startedAt: new Date().toISOString(),
    commitSha: process.env.GITHUB_SHA ?? 'local',
    githubRunId: process.env.GITHUB_RUN_ID ?? 'local',
    target: process.env.MARKETHUB_TARGET ?? 'unknown',
    stage: 'protected environment validation',
    checks: [],
    issues,
    errors: [],
    databaseIdentity: null,
    expectedPublicSchemaFingerprint: null,
  }
  activeReportContext = context
  const preflightOnly = process.env.MARKETHUB_PREFLIGHT_ONLY === 'true'
  const expected = {
    databaseName: process.env.MARKETPLACE_DATABASE_NAME || 'postgres',
    host: process.env.MARKETPLACE_DATABASE_HOST || null,
    schema: process.env.MARKETPLACE_DATABASE_SCHEMA || 'marketplace',
    runtimeRole: process.env.MARKETPLACE_DATABASE_ROLE || 'markethub_runtime',
    migrationRole: process.env.MARKETPLACE_MIGRATION_DATABASE_ROLE || 'markethub_migrator',
    schemaOwnerRole: process.env.MARKETPLACE_SCHEMA_OWNER_ROLE || 'markethub_schema_owner',
  }
  const expectedProjectRef = process.env.MARKETHUB_SUPABASE_PROJECT_REF?.trim().toLowerCase()
  const ownerConfirmedProjectRef = process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF?.trim().toLowerCase()
  const stagingProjectRef = process.env.MARKETHUB_OWNER_CONFIRMED_STAGING_PROJECT_REF?.trim().toLowerCase()
  const productionProjectRef = process.env.MARKETHUB_OWNER_CONFIRMED_PRODUCTION_PROJECT_REF?.trim().toLowerCase()
  const selectedTarget = process.env.MARKETHUB_TARGET
  const selectedProjectRef = selectedTarget === 'production' ? productionProjectRef
    : selectedTarget === 'staging' ? stagingProjectRef : undefined
  const finishEnvironment = beginCheck('protected environment configuration')
  if (expected.databaseName !== 'postgres') issues.push('MARKETPLACE_DATABASE_NAME must be postgres for the shared Supabase project.')
  if (expected.schema !== 'marketplace') issues.push('MARKETPLACE_DATABASE_SCHEMA must be exactly marketplace.')
  if (!expectedProjectRef || !/^[a-z0-9]{20}$/i.test(expectedProjectRef)) issues.push('MARKETHUB_SUPABASE_PROJECT_REF must be configured in the protected environment.')
  if (!ownerConfirmedProjectRef || ownerConfirmedProjectRef !== expectedProjectRef) issues.push('MARKETHUB_OWNER_CONFIRMED_PROJECT_REF must independently match the owner-confirmed Supabase project.')
  if (!selectedProjectRef || ownerConfirmedProjectRef !== selectedProjectRef) issues.push('Selected target does not match its independently owner-confirmed Supabase project reference.')
  if (!stagingProjectRef || !productionProjectRef || stagingProjectRef === productionProjectRef || (selectedTarget === 'production' && productionProjectRef !== 'qpfrobbaqblamgrbhjup')) {
    issues.push('Independently confirmed staging and production project references must be present, distinct, and production-pinned.')
  }
  if (preflightOnly) {
    if (!process.env.MARKETHUB_PREFLIGHT_DATABASE_URL) issues.push('MARKETHUB_PREFLIGHT_DATABASE_URL is required for read-only preflight.')
  } else if (!process.env.MARKETPLACE_DATABASE_URL || !process.env.MARKETPLACE_MIGRATION_DATABASE_URL || !process.env.MARKETHUB_PREFLIGHT_DATABASE_URL) {
    issues.push('Separate runtime, migration, and read-only preflight database URLs are required.')
  }
  if (!preflightOnly && (!process.env.MARKETHUB_PREFLIGHT_DATABASE_LOGIN || !process.env.MARKETHUB_PREFLIGHT_DATABASE_USER)) issues.push('Separate preflight login and PostgreSQL role settings are required.')
  if (!preflightOnly && !expected.migrationRole) issues.push('MARKETPLACE_MIGRATION_DATABASE_ROLE is required.')
  if (issues.length) {
    finishEnvironment('failed', 'Protected database settings are incomplete or inconsistent.')
    throw new Error(issues.join('\n'))
  }
  finishEnvironment('passed')

  context.stage = 'database target and TLS validation'
  const finishTarget = beginCheck('database target and TLS configuration')
  const runtime = preflightOnly ? null : parseDatabaseUrl(process.env.MARKETPLACE_DATABASE_URL, 'MARKETPLACE_DATABASE_URL')
  const migrationUrl = preflightOnly ? process.env.MARKETHUB_PREFLIGHT_DATABASE_URL : process.env.MARKETPLACE_MIGRATION_DATABASE_URL
  const migration = parseDatabaseUrl(migrationUrl, preflightOnly ? 'MARKETHUB_PREFLIGHT_DATABASE_URL' : 'MARKETPLACE_MIGRATION_DATABASE_URL')
  const preflightConnection = preflightOnly ? migration : parseDatabaseUrl(process.env.MARKETHUB_PREFLIGHT_DATABASE_URL, 'MARKETHUB_PREFLIGHT_DATABASE_URL')
  if (!expected.host) issues.push('MARKETPLACE_DATABASE_HOST must be independently pinned; refusing to infer a target host from the connection URL.')
  const preflightLogin = process.env.MARKETHUB_PREFLIGHT_DATABASE_LOGIN || migration.user
  const preflightRole = process.env.MARKETHUB_PREFLIGHT_DATABASE_USER || migration.role
  const runtimeLogin = process.env.MARKETPLACE_DATABASE_USER || runtime?.user
  const runtimeRole = process.env.MARKETPLACE_DATABASE_ROLE || runtime?.role
  const hasProjectIdentity = (connection) => Boolean(connection.projectReference && connection.projectReference === selectedProjectRef)
  if (!hasProjectIdentity(migration)) issues.push('Preflight/migration URL project identity does not match the independently confirmed target project.')
  if (runtime && runtime.user !== runtimeLogin) issues.push('Runtime URL login does not match the derived runtime login.')
  if (runtime && runtime.role !== (process.env.MARKETPLACE_DATABASE_ROLE || runtimeRole || runtime.role)) issues.push('Runtime URL login does not map to the configured Marketplace runtime role.')
  if (runtime && !hasProjectIdentity(runtime)) issues.push('Runtime URL project identity does not match the independently confirmed target project.')
  if (preflightOnly && migration.user !== preflightLogin) issues.push('Preflight URL login does not match the derived preflight login.')
  if (preflightOnly && migration.role !== preflightRole) issues.push('Preflight URL role does not match the derived preflight role.')
  if (preflightOnly && migration.role === expected.runtimeRole) issues.push('Read-only preflight URL must use a separate role from the application runtime.')
  if (!preflightOnly && process.env.MARKETHUB_PREFLIGHT_DATABASE_LOGIN && preflightConnection.user !== process.env.MARKETHUB_PREFLIGHT_DATABASE_LOGIN) issues.push('Preflight URL login does not match MARKETHUB_PREFLIGHT_DATABASE_LOGIN.')
  if (!preflightOnly && process.env.MARKETHUB_PREFLIGHT_DATABASE_USER && preflightConnection.role !== process.env.MARKETHUB_PREFLIGHT_DATABASE_USER) issues.push('Preflight URL role does not match MARKETHUB_PREFLIGHT_DATABASE_USER.')
  if (preflightConnection.role === expected.runtimeRole || preflightConnection.role === expected.migrationRole) issues.push('Preflight role must be distinct from runtime and migration roles.')
  if (!hasProjectIdentity(preflightConnection)) issues.push('Preflight URL project identity does not match the independently confirmed target project.')
  if (runtime && runtime.role === migration.role) issues.push('Runtime and migration URLs must use distinct database roles.')
  if (runtime && preflightConnection.role === runtime.role) issues.push('Runtime and preflight URLs must use distinct database roles.')
  if (!preflightOnly && preflightConnection.role === migration.role) issues.push('Migration and preflight URLs must use distinct database roles.')
  if (runtime && (runtime.database !== migration.database || runtime.url.hostname.toLowerCase() !== migration.url.hostname.toLowerCase() || runtime.projectReference !== migration.projectReference)) issues.push('Runtime and migration URLs must target the same database, host, and project.')
  if (runtime && (runtime.database !== preflightConnection.database || runtime.url.hostname.toLowerCase() !== preflightConnection.url.hostname.toLowerCase() || runtime.projectReference !== preflightConnection.projectReference)) issues.push('Runtime and preflight URLs must target the same database, host, and project.')
  if (migration.database !== expected.databaseName || migration.url.hostname.toLowerCase() !== expected.host.toLowerCase()) issues.push('Database connection URL does not match the configured Supabase database and host.')
  const ca = process.env.MARKETPLACE_DATABASE_CA?.replaceAll('\\n', '\n') || ''
  if (process.env.NODE_ENV === 'production' && !ca) issues.push('MARKETPLACE_DATABASE_CA is required for verified TLS.')
  context.databaseIdentity = {
    target: process.env.MARKETHUB_TARGET ?? 'unknown',
    expectedProjectRef: selectedProjectRef ?? null,
    ownerConfirmedProjectRef: ownerConfirmedProjectRef ?? null,
    databaseName: migration.database,
    host: migration.url.hostname,
    role: migration.role,
    connectionProjectRef: migration.projectReference || null,
  }
  expected.preflightRole = preflightConnection.role
  if (issues.length) {
    finishTarget('failed', 'Database target, role separation, or TLS configuration did not pass validation.')
    throw new Error(issues.join('\n'))
  }
  finishTarget('passed')

  context.stage = 'Marketplace schema contract loading'
  const finishContracts = beginCheck('Marketplace schema contract loading')
  const schemaSource = await readFile(path.join(platformDir, 'server', 'src', 'database', 'schema.ts'), 'utf8')
  const appSource = await readFile(path.join(platformDir, 'server', 'src', 'app.ts'), 'utf8')
  const snapshotDirectory = path.join(platformDir, 'server', 'src', 'database', 'marketplace-migrations', 'meta')
  const snapshotFiles = (await readdir(snapshotDirectory)).filter((filename) => /^\d+_snapshot\.json$/.test(filename)).sort()
  if (!snapshotFiles.length) throw new Error('No Drizzle Marketplace schema snapshots were found.')
  const latestSnapshot = JSON.parse(await readFile(path.join(snapshotDirectory, snapshotFiles.at(-1)), 'utf8'))
  const supabaseMigrationDirectory = path.resolve(platformDir, '..', 'supabase', 'migrations')
  const supabaseMigrationFiles = (await readdir(supabaseMigrationDirectory)).filter((filename) => filename.endsWith('.sql')).sort()
  const migrationSource = (await Promise.all(supabaseMigrationFiles.map((filename) => readFile(path.join(supabaseMigrationDirectory, filename), 'utf8')))).join('\n')
  const contracts = parseApplicationContracts(schemaSource, appSource, latestSnapshot, migrationSource)
  const supabaseConfig = await readFile(path.resolve(platformDir, '..', 'supabase', 'config.toml'), 'utf8')
  const apiSchemaSetting = supabaseConfig.match(/^schemas\s*=\s*\[([^\]]*)\]/m)?.[1]
  expected.apiSchemas = apiSchemaSetting ? [...apiSchemaSetting.matchAll(/['"]([^'"]+)['"]/g)].map((match) => match[1]).sort() : []
  if (!expected.apiSchemas.length) issues.push('Repository Supabase API schema allowlist could not be read.')
  let migrationAudit = null
  if (options.migrationAuditPath) {
    migrationAudit = JSON.parse(await readFile(options.migrationAuditPath, 'utf8'))
  } else {
    issues.push('Static migration provenance report is required for live schema reconciliation.')
  }
  const sourceInventory = migrationAudit?.marketplaceSchemaInventory ?? []
  const rootSchemaCoverage = migrationAudit?.rootSchemaCoverage
  const sevenRentalTables = [
    'marketplace_rental_assignments', 'marketplace_rental_invoices', 'marketplace_rental_maintenance',
    'marketplace_rental_notifications', 'marketplace_rental_payments', 'marketplace_rental_tenancies', 'marketplace_rental_units',
  ]
  const provenanceByTable = new Map(sourceInventory.map((table) => [table.table, table]))
  if (sourceInventory.length !== 41) issues.push(`Static schema provenance contains ${sourceInventory.length} table records; expected 41.`)
  if (rootSchemaCoverage?.expectedTables !== 41 || rootSchemaCoverage?.rootSupabaseCreatedTables !== 39 || rootSchemaCoverage?.missingRootSupabaseCreates?.length !== 2) {
    issues.push('Static root Supabase history provenance no longer matches the reviewed 39-create/2-gap inventory; owner review is required.')
  }
  const unprovenRootHistoryGaps = (rootSchemaCoverage?.missingRootSupabaseCreates ?? []).filter((table) => !provenanceByTable.get(table)?.creationMigrations?.length)
  if (unprovenRootHistoryGaps.length) issues.push(`Root-history gaps lack Drizzle creation provenance: ${unprovenRootHistoryGaps.join(', ')}.`)
  const unprovenRentalTables = sevenRentalTables.filter((table) => !provenanceByTable.get(table)?.creationMigrations?.length)
  if (unprovenRentalTables.length) issues.push(`Documented rental tables lack current Drizzle creation provenance: ${unprovenRentalTables.join(', ')}.`)
  const staticSchemaProvenance = {
    source: 'migration-audit.json plus latest Marketplace Drizzle snapshot',
    declaredTableCount: sourceInventory.length,
    rootSupabaseCreatedTableCount: rootSchemaCoverage?.rootSupabaseCreatedTables ?? null,
    rootHistoryGaps: (rootSchemaCoverage?.missingRootSupabaseCreates ?? []).map((table) => ({
      table,
      source: provenanceByTable.get(table)?.creationMigrations ?? [],
      status: provenanceByTable.get(table)?.creationMigrations?.length ? 'historical-drizzle-provenance-only' : 'unmapped',
    })),
    documentedRentalTables: sevenRentalTables.map((table) => ({
      table,
      source: provenanceByTable.get(table)?.creationMigrations ?? [],
      rootSupabaseHistory: (rootSchemaCoverage?.missingRootSupabaseCreates ?? []).includes(table) ? 'not-created-in-root-supabase-history' : 'created-in-root-supabase-history',
    })),
    missingDrizzleCreationOrigins: rootSchemaCoverage?.missingDrizzleCreates ?? null,
  }
  context.staticSchemaProvenance = staticSchemaProvenance
  if (JSON.stringify(contracts.tables) !== JSON.stringify(contracts.healthTables)) issues.push('Drizzle schema tables do not match the /health/ready relation contract.')
  let plannedChanges = { createdTables: [], addedColumns: [] }
  const manifestValidationPath = process.env.MARKETHUB_POSTFLIGHT === 'true' ? undefined : process.env.MARKETHUB_MANIFEST_VALIDATION_FILE
  if (manifestValidationPath) {
    const manifestValidation = JSON.parse(await readFile(manifestValidationPath, 'utf8'))
    if (!manifestValidation.valid || manifestValidation.errors?.length) issues.push('MarketHub migration manifest validation did not pass.')
    else plannedChanges = manifestValidation.plannedChanges ?? plannedChanges
  }
  if (issues.length) {
    finishContracts('failed', 'Marketplace schema contracts or manifest validation did not pass.')
  } else {
    finishContracts('passed')
  }

  context.stage = preflightOnly ? 'read-only preflight database inspection' : 'runtime, migration, and preflight database inspection'
  const runtimeReport = runtime ? await inspectConnection('runtime', runtime, expected, ca, contracts, issues, plannedChanges) : null
  const migrationReport = preflightOnly ? null : await inspectConnection('migration', migration, expected, ca, contracts, issues, plannedChanges)
  const preflightReport = await inspectConnection('preflight', preflightConnection, expected, ca, contracts, issues, plannedChanges)
  const connectionReport = migrationReport ?? preflightReport
  if (process.env.MARKETHUB_POSTFLIGHT !== 'true' && connectionReport.marketplaceSellerTermsColumnExists === false
    && plannedChanges.addedColumns.includes('marketplace_seller_accounts.terms_accepted_at')) {
    warnings.push('Seller terms acceptance column is absent before migration and is covered by the approved Marketplace manifest.')
  }
  const runtimeFingerprint = runtimeReport?.publicSchemaFingerprint ?? migrationReport?.publicSchemaFingerprint ?? preflightReport.publicSchemaFingerprint
  const expectedPublicFingerprint = String(selectedTarget === 'production'
    ? process.env.MARKETHUB_KITZ_PUBLIC_SCHEMA_FINGERPRINT_PRODUCTION ?? ''
    : process.env.MARKETHUB_KITZ_PUBLIC_SCHEMA_FINGERPRINT_STAGING ?? '').trim().toLowerCase()
  context.expectedPublicSchemaFingerprint = /^[a-f0-9]{64}$/.test(expectedPublicFingerprint) ? expectedPublicFingerprint : null
  if (!/^[a-f0-9]{64}$/.test(expectedPublicFingerprint)) {
    issues.push('Owner-approved target-specific Kitz public-schema SHA-256 baseline is missing or invalid.')
  } else if (!runtimeFingerprint || !/^[a-f0-9]{64}$/.test(runtimeFingerprint)) {
    issues.push('Live Kitz public-schema fingerprint is missing or invalid.')
  } else if (runtimeFingerprint.toLowerCase() !== expectedPublicFingerprint) {
    issues.push('Live Kitz public-schema fingerprint differs from the independently approved target baseline.')
  }
  const comparePath = options.comparePath
  if (comparePath) {
    const baseline = JSON.parse(await readFile(comparePath, 'utf8'))
    if (!baseline.publicSchemaFingerprint || baseline.publicSchemaFingerprint !== runtimeFingerprint) {
      issues.push('Kitz public schema fingerprint changed during the MarketHub migration window.')
    }
  }
  const internalReport = {
    reportVersion: 1,
    startedAt: context.startedAt,
    checkedAt: new Date().toISOString(),
    commitSha: context.commitSha,
    githubRunId: context.githubRunId,
    targetEnvironment: context.target,
    expectedProjectReference: selectedProjectRef ?? null,
    readOnly: true,
    target: {
      projectRef: selectedProjectRef ?? null,
      databaseName: expected.databaseName,
      host: expected.host,
      schema: expected.schema,
      targetEnvironment: context.target,
      expectedProjectRef: selectedProjectRef ?? null,
      ownerConfirmedProjectRef: ownerConfirmedProjectRef ?? null,
      connectionProjectRef: preflightConnection.projectReference || null,
      expectedDatabase: expected.databaseName,
      observedDatabase: preflightReport.identity?.database ?? null,
      expectedHost: expected.host,
      configuredHost: preflightConnection.url.hostname,
      observedServerAddress: preflightReport.identity?.serverAddress ?? null,
      schema: expected.schema,
      currentSchema: preflightReport.identity?.currentSchema ?? null,
      connectedRole: preflightReport.identity?.role ?? null,
    },
    expectedPublicSchemaFingerprint: expectedPublicFingerprint || null,
    runtime: runtimeReport,
    migration: migrationReport,
    preflight: preflightReport,
    marketplaceSellerTermsColumnExists: connectionReport.marketplaceSellerTermsColumnExists ?? runtimeReport?.marketplaceSellerTermsColumnExists ?? null,
    plannedChanges,
    publicSchemaFingerprint: runtimeFingerprint,
    status: issues.length ? 'blocked' : warnings.length ? 'warning' : 'passed',
    expectedPublicSchemaFingerprint: context.expectedPublicSchemaFingerprint,
    publicSchemaFingerprint: runtimeFingerprint,
    checks: context.checks,
    issues,
    errors: context.errors,
    warnings,
    schemaProvenance: context.staticSchemaProvenance,
    evidenceReferences: {
      latestDrizzleSnapshot: `platform/server/src/database/marketplace-migrations/meta/${snapshotFiles.at(-1)}`,
      staticMigrationAudit: options.migrationAuditPath ? path.basename(options.migrationAuditPath) : null,
      githubRunId: context.githubRunId,
      commitSha: context.commitSha,
    },
  }
  context.databaseIdentity = {
    ...context.databaseIdentity,
    actualDatabaseName: preflightReport.identity?.database ?? null,
    actualRole: preflightReport.identity?.role ?? null,
    actualServerAddress: preflightReport.identity?.serverAddress ?? null,
    currentSchema: preflightReport.identity?.currentSchema ?? null,
    tlsVerified: preflightReport.connectionSecurity?.tls === true && preflightReport.connectionSecurity?.certificateAuthorized === true,
  }
  const report = buildDatabasePreflightReport(context, {
    checkedAt: internalReport.checkedAt,
    passed: issues.length === 0,
    status: issues.length ? 'blocked' : warnings.length ? 'warning' : 'passed',
    publicSchemaFingerprint: runtimeFingerprint,
    issueCount: issues.length,
    warningCount: warnings.length,
  })
  report.schemaProvenance = context.staticSchemaProvenance
  report.evidenceReferences = internalReport.evidenceReferences
  addDatabaseReportChecksum(internalReport)
  addDatabaseReportChecksum(report)
  const serialized = `${JSON.stringify(report, null, 2)}\n`
  if (options.reportPath) await writeFile(options.reportPath, serialized, 'utf8')
  if (options.baselinePath) await writeFile(options.baselinePath, serialized, 'utf8')
  if (options.internalReportPath) await writeFile(options.internalReportPath, `${JSON.stringify(internalReport, null, 2)}\n`, 'utf8')
  process.stdout.write(`Database preflight: ${report.status}\n`)
  if (issues.length) process.stderr.write(`Preflight verification found ${issues.length} issue(s).\n`)
  if (warnings.length) process.stderr.write(`Preflight verification found ${warnings.length} warning(s).\n`)
  if (issues.length) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(async (error) => {
    const options = getOptions()
    const context = activeReportContext ?? {
      startedAt: new Date().toISOString(), stage: 'preflight startup', checks: [], issues: [], errors: [], databaseIdentity: null,
    }
    const report = buildFailureReport(context, error)
    addDatabaseReportChecksum(report)
    if (options.reportPath) {
      await writeFile(path.resolve(options.reportPath), `${JSON.stringify(report, null, 2)}\n`, 'utf8').catch(() => {})
    }
    if (options.internalReportPath) {
      await writeFile(path.resolve(options.internalReportPath), `${JSON.stringify(report, null, 2)}\n`, 'utf8').catch(() => {})
    }
    process.stderr.write(`Database preflight blocked during ${sanitizeDiagnostic(context.stage)}. See the detailed preflight report.\n`)
    process.exitCode = 1
  })
}