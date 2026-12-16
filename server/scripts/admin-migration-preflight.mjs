import 'dotenv/config'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Pool } from 'pg'
import { databaseTargetIdentity } from '../src/config/database-target.js'
import { createAdminMigrationSslOptions } from '../src/config/postgres-ssl.mjs'

const repositoryDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const migrationDir = path.join(repositoryDir, 'server/src/database/admin-postgres-migrations')
const journalPath = path.join(migrationDir, 'meta/_journal.json')
const migrationTag = '0016_admin_runtime_permission_read_access'
const tables = [
  'admin_users',
  'admin_invitations',
  'admin_login_attempts',
  'admin_sessions',
  'admin_audit_logs',
  'admin_biometric_credentials',
  'admin_biometric_challenges',
  'admin_biometric_events',
  'operations_users',
  'operations_sessions',
  'operations_audit_events',
]
const sequences = [
  'admin_users_id_seq',
  'admin_invitations_id_seq',
  'admin_login_attempts_id_seq',
  'admin_sessions_id_seq',
  'admin_audit_logs_id_seq',
  'admin_biometric_credentials_id_seq',
  'admin_biometric_challenges_id_seq',
  'admin_biometric_events_id_seq',
  'operations_users_id_seq',
  'operations_sessions_id_seq',
  'operations_audit_events_id_seq',
]
const policies = [
  ['admin_runtime_login_read', 'SELECT'],
  ['admin_runtime_login_update', 'UPDATE'],
  ['admin_runtime_user_insert', 'INSERT'],
  ['admin_runtime_user_delete', 'DELETE'],
  ['admin_runtime_invitation_read', 'SELECT'],
  ['admin_runtime_invitation_update', 'UPDATE'],
  ['admin_runtime_invitation_insert', 'INSERT'],
  ['admin_runtime_login_attempt_insert', 'INSERT'],
  ['admin_runtime_session_insert', 'INSERT'],
  ['admin_runtime_session_read', 'SELECT'],
  ['admin_runtime_session_update', 'UPDATE'],
  ['admin_runtime_session_delete', 'DELETE'],
  ['admin_runtime_audit_insert', 'INSERT'],
  ['admin_runtime_biometric_credentials_read', 'SELECT'],
  ['admin_runtime_biometric_credentials_insert', 'INSERT'],
  ['admin_runtime_biometric_credentials_update', 'UPDATE'],
  ['admin_runtime_biometric_challenges_read', 'SELECT'],
  ['admin_runtime_biometric_challenges_insert', 'INSERT'],
  ['admin_runtime_biometric_challenges_update', 'UPDATE'],
  ['admin_runtime_biometric_challenges_delete', 'DELETE'],
  ['admin_runtime_biometric_events_read', 'SELECT'],
  ['admin_runtime_biometric_events_insert', 'INSERT'],
  ['admin_runtime_operations_users_read', 'SELECT'],
  ['admin_runtime_operations_users_insert', 'INSERT'],
  ['admin_runtime_operations_users_update', 'UPDATE'],
  ['admin_runtime_operations_sessions_insert', 'INSERT'],
  ['admin_runtime_operations_sessions_delete', 'DELETE'],
  ['admin_runtime_operations_audit_insert', 'INSERT'],
]
const targetPolicyNames = [
  'admin_runtime_session_delete',
  'admin_runtime_operations_users_read',
  'admin_runtime_operations_users_insert',
  'admin_runtime_operations_users_update',
  'admin_runtime_operations_sessions_insert',
  'admin_runtime_operations_sessions_delete',
  'admin_runtime_operations_audit_insert',
  'admin_runtime_user_delete',
  'admin_runtime_user_insert',
  'admin_runtime_invitation_insert',
]
const privileges = [
  { table: 'admin_users', privilege: 'SELECT' },
  ...['email', 'password_hash', 'full_name', 'role', 'status'].map((column) => ({ table: 'admin_users', column, privilege: 'INSERT' })),
  { table: 'admin_users', privilege: 'DELETE' },
  { table: 'admin_users', column: 'last_login_at', privilege: 'UPDATE' },
  { table: 'admin_users', column: 'role_number', privilege: 'UPDATE' },
  ...['status', 'suspended_at', 'suspended_reason']
    .map((column) => ({ table: 'admin_users', column, privilege: 'UPDATE' })),
  { table: 'admin_invitations', privilege: 'SELECT' },
  ...['invitation_id', 'admin_user_id', 'email', 'role', 'token_hash', 'expires_at', 'delivery_status'].map((column) => ({ table: 'admin_invitations', column, privilege: 'INSERT' })),
  { table: 'admin_invitations', column: 'token_hash', privilege: 'UPDATE' },
  { table: 'admin_invitations', column: 'expires_at', privilege: 'UPDATE' },
  ...['identity', 'admin_user_id', 'success', 'failure_code', 'request_id', 'ip_hash', 'created_at']
    .map((column) => ({ table: 'admin_login_attempts', column, privilege: 'INSERT' })),
  { table: 'admin_sessions', privilege: 'SELECT' },
  { table: 'admin_sessions', privilege: 'DELETE' },
  ...['admin_user_id', 'token_hash', 'expires_at', 'created_at']
    .map((column) => ({ table: 'admin_sessions', column, privilege: 'INSERT' })),
  { table: 'admin_sessions', column: 'webauthn_verified_at', privilege: 'UPDATE' },
  ...['admin_user_id', 'action', 'target_type', 'target_id', 'created_at']
    .map((column) => ({ table: 'admin_audit_logs', column, privilege: 'INSERT' })),
  { table: 'admin_biometric_credentials', privilege: 'SELECT' },
  ...['admin_user_id', 'credential_id', 'public_key', 'sign_count', 'transports', 'device_type', 'backed_up', 'label']
    .map((column) => ({ table: 'admin_biometric_credentials', column, privilege: 'INSERT' })),
  ...['sign_count', 'last_used_at', 'label', 'revoked_at']
    .map((column) => ({ table: 'admin_biometric_credentials', column, privilege: 'UPDATE' })),
  { table: 'admin_biometric_challenges', privilege: 'SELECT' },
  { table: 'admin_biometric_challenges', privilege: 'DELETE' },
  ...['admin_user_id', 'admin_session_id', 'challenge', 'purpose', 'expires_at', 'created_at']
    .map((column) => ({ table: 'admin_biometric_challenges', column, privilege: 'INSERT' })),
  { table: 'admin_biometric_challenges', column: 'consumed_at', privilege: 'UPDATE' },
  { table: 'admin_biometric_events', privilege: 'SELECT' },
  ...['admin_user_id', 'admin_session_id', 'event_type', 'succeeded', 'failure_code', 'source_hash', 'created_at']
    .map((column) => ({ table: 'admin_biometric_events', column, privilege: 'INSERT' })),
  ...['id', 'email', 'admin_user_id', 'disabled_at']
    .map((column) => ({ table: 'operations_users', column, privilege: 'SELECT' })),
  ...['email', 'password_hash', 'admin_user_id', 'full_name', 'role']
    .map((column) => ({ table: 'operations_users', column, privilege: 'INSERT' })),
  ...['password_hash', 'admin_user_id', 'full_name', 'role']
    .map((column) => ({ table: 'operations_users', column, privilege: 'UPDATE' })),
  ...['operations_user_id', 'admin_session_id']
    .map((column) => ({ table: 'operations_sessions', column, privilege: 'SELECT' })),
  ...['operations_user_id', 'admin_user_id', 'admin_session_id', 'token_hash', 'expires_at', 'created_at']
    .map((column) => ({ table: 'operations_sessions', column, privilege: 'INSERT' })),
  { table: 'operations_sessions', privilege: 'DELETE' },
  ...['actor_admin_user_id', 'actor_type', 'action', 'target_type', 'target_id', 'details']
    .map((column) => ({ table: 'operations_audit_events', column, privilege: 'INSERT' })),
]

function requireValue(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${name} is required.`)
  return value.trim()
}

function urlDatabase(url) {
  return decodeURIComponent(url.pathname.replace(/^\/+/, ''))
}

function roleFromUrl(url) {
  const username = decodeURIComponent(url.username)
  return url.hostname.toLowerCase().endsWith('.pooler.supabase.com')
    ? username.split('.')[0]
    : username
}

export function validateMigrationGates(env) {
  if (env.ADMIN_MIGRATION_CONFIRMATION !== 'APPLY ADMIN MIGRATION 0016') {
    throw new Error('Type the exact confirmation: APPLY ADMIN MIGRATION 0015.')
  }
  if (env.ADMIN_MIGRATION_APPROVED !== 'YES') {
    throw new Error('Set ADMIN_MIGRATION_APPROVED=YES to authorize this one-time run.')
  }
}

export function assertMigrationTargetOwnership(unownedRelations) {
  if (unownedRelations.length) {
    throw new Error(`Migration login must own every table and sequence that migration ${migrationTag} changes.`)
  }
}

export function validateAdminMigrationLedger(entries, hashes, rows, verifyApplied = false) {
  const targetIndex = entries.findIndex(({ tag }) => tag === migrationTag)
  if (targetIndex < 0 || targetIndex !== entries.length - 1) {
    throw new Error(`Migration ${migrationTag} must be the final Admin journal entry.`)
  }
  const expectedEntries = verifyApplied ? entries : entries.slice(0, targetIndex)
  if (rows.length !== expectedEntries.length) {
    throw new Error('Admin migration ledger contains an unexpected set of applied migrations.')
  }
  expectedEntries.forEach((entry, index) => {
    const row = rows[index]
    if (String(row.created_at) !== String(entry.when)
      || String(row.hash).toLowerCase() !== hashes.get(entry.tag)) {
      throw new Error(`Admin migration ledger does not match local migration ${entry.tag}.`)
    }
  })
  return verifyApplied
    ? { status: 'applied', migrationTag }
    : { status: 'ready', pendingMigrationTags: [migrationTag] }
}

async function readMigrationJournal() {
  const journal = JSON.parse(await readFile(journalPath, 'utf8'))
  const hashes = new Map()
  for (const entry of journal.entries) {
    const sql = await readFile(path.join(migrationDir, `${entry.tag}.sql`), 'utf8')
    hashes.set(entry.tag, createHash('sha256').update(sql).digest('hex'))
  }
  return { entries: journal.entries, hashes }
}

export function verifiedTargets(env) {
  const kitzUrl = new URL(requireValue(env.DATABASE_URL, 'DATABASE_URL'))
  const adminUrl = new URL(requireValue(env.ADMIN_DATABASE_URL, 'ADMIN_DATABASE_URL'))
  const migrationUrl = new URL(requireValue(env.ADMIN_MIGRATION_DATABASE_URL, 'ADMIN_MIGRATION_DATABASE_URL'))
  const marketplaceUrl = new URL(requireValue(env.MARKETPLACE_DATABASE_URL, 'MARKETPLACE_DATABASE_URL'))
  const targetIdentity = requireValue(env.ADMIN_MIGRATION_TARGET_IDENTITY, 'ADMIN_MIGRATION_TARGET_IDENTITY')
  const kitzIdentity = databaseTargetIdentity(kitzUrl.toString())
  const adminIdentity = databaseTargetIdentity(adminUrl.toString())
  const migrationIdentity = databaseTargetIdentity(migrationUrl.toString())
  const marketplaceIdentity = databaseTargetIdentity(marketplaceUrl.toString())

  if (!adminIdentity || migrationIdentity !== adminIdentity || targetIdentity !== adminIdentity) {
    throw new Error('Admin runtime URL, migration URL, and verified target identity must match.')
  }
  if (adminIdentity === kitzIdentity || adminIdentity === marketplaceIdentity) {
    throw new Error('Admin migration target must be separate from Kitz and MarketHub.')
  }
  if (urlDatabase(adminUrl) !== 'postgres' || urlDatabase(migrationUrl) !== 'postgres') {
    throw new Error('Admin runtime and migration URLs must target the postgres database.')
  }
  if (roleFromUrl(adminUrl) !== 'admin_runtime') {
    throw new Error('ADMIN_DATABASE_URL must map to the least-privilege admin_runtime role.')
  }
  if (roleFromUrl(migrationUrl) === 'admin_runtime') {
    throw new Error('Admin migration login must be distinct from admin_runtime.')
  }

  return { adminUrl, migrationUrl, targetIdentity }
}

function createPool({ adminUrl, migrationUrl }) {
  const connectionUrl = new URL(migrationUrl.toString())
  for (const key of ['sslmode', 'ssl', 'sslcert', 'sslkey', 'sslrootcert']) connectionUrl.searchParams.delete(key)
  const ssl = createAdminMigrationSslOptions({
    migrationUrl: migrationUrl.toString(),
    runtimeAdminUrl: adminUrl.toString(),
    migrationCaFile: process.env.ADMIN_MIGRATION_SUPABASE_CA_CERT_FILE,
    migrationCaContents: process.env.ADMIN_MIGRATION_SUPABASE_CA_CERT,
    adminCaFile: process.env.ADMIN_SUPABASE_CA_CERT_FILE,
    adminCaContents: process.env.ADMIN_SUPABASE_CA_CERT,
    requireCa: true,
  })
  return new Pool({
    connectionString: connectionUrl.toString(),
    max: 1,
    connectionTimeoutMillis: 8_000,
    statement_timeout: 20_000,
    options: '-c default_transaction_read_only=on',
    ssl,
  })
}

async function checkDatabase(pool, verifyApplied, expectedMigrationRole) {
  const identity = (await pool.query(`
    SELECT current_database() AS database_name,
           current_user AS role_name,
           current_setting('transaction_read_only') = 'on' AS read_only,
           role.rolcanlogin, role.rolsuper, role.rolcreatedb, role.rolcreaterole,
           role.rolreplication, role.rolbypassrls,
           has_schema_privilege(current_user, 'public', 'CREATE') AS public_create,
           has_table_privilege(current_user, 'public.__drizzle_admin_migrations', 'SELECT') AS ledger_select,
           has_table_privilege(current_user, 'public.__drizzle_admin_migrations', 'INSERT') AS ledger_insert,
           to_regclass('public.__drizzle_admin_migrations') IS NOT NULL AS ledger_exists
    FROM pg_roles AS role WHERE role.rolname = current_user
  `)).rows[0]

  if (!identity || identity.database_name !== 'postgres' || identity.role_name !== expectedMigrationRole
    || !identity.rolcanlogin || !identity.read_only || !identity.public_create || !identity.ledger_exists || !identity.ledger_select) {
    throw new Error('Admin migration preflight must be read-only and able to inspect the Admin Drizzle ledger.')
  }
  if (identity.rolsuper || identity.rolcreatedb || identity.rolcreaterole || identity.rolreplication || identity.rolbypassrls) {
    throw new Error('Admin migration login has elevated PostgreSQL attributes.')
  }
  if (!verifyApplied && !identity.ledger_insert) {
    throw new Error('Admin migration login lacks the narrowly required ledger INSERT privilege.')
  }

  const runtimeRole = (await pool.query(`
    SELECT rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
    FROM pg_roles WHERE rolname = 'admin_runtime'
  `)).rows[0]
  if (!runtimeRole || !runtimeRole.rolcanlogin || runtimeRole.rolsuper || runtimeRole.rolcreatedb
    || runtimeRole.rolcreaterole || runtimeRole.rolreplication || runtimeRole.rolbypassrls) {
    throw new Error('Admin runtime role is missing or has elevated PostgreSQL attributes.')
  }

  const requiredRelations = [...tables, ...sequences]
  const missingRelations = (await pool.query(`
    SELECT expected.name
    FROM unnest($1::text[]) AS expected(name)
    WHERE to_regclass(format('%I.%I', 'public', expected.name)) IS NULL
    ORDER BY expected.name
  `, [requiredRelations])).rows.map(({ name }) => name)
  if (missingRelations.length) {
    throw new Error(`Admin migration prerequisites are missing: ${missingRelations.join(', ')}.`)
  }

  const { entries, hashes } = await readMigrationJournal()
  const ledgerRows = (await pool.query(`
    SELECT hash, created_at::text AS created_at
    FROM public.__drizzle_admin_migrations
    ORDER BY created_at, id
  `)).rows
  const ledger = validateAdminMigrationLedger(entries, hashes, ledgerRows, verifyApplied)

  if (!verifyApplied) {
    const owners = (await pool.query(`
      SELECT relation.relname
      FROM pg_class AS relation
      JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
      WHERE namespace.nspname = 'public'
        AND relation.relname = ANY($1::text[])
        AND relation.relowner <> to_regrole(current_user)
    `, [[...tables, ...sequences]])).rows
    assertMigrationTargetOwnership(owners)
    const existingPolicies = (await pool.query(`
      SELECT policyname FROM pg_policies
      WHERE schemaname = 'public' AND policyname = ANY($1::text[])
    `, [targetPolicyNames])).rows
    if (existingPolicies.length) {
      throw new Error(`Migration ${migrationTag} policies already exist without a matching ledger row; reconcile manually.`)
    }
    return ledger
  }

  const rlsRows = (await pool.query(`
    SELECT relation.relname, relation.relrowsecurity
    FROM pg_class AS relation
    JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
    WHERE namespace.nspname = 'public' AND relation.relname = ANY($1::text[])
  `, [tables])).rows
  if (rlsRows.length !== tables.length || rlsRows.some(({ relrowsecurity }) => !relrowsecurity)) {
    throw new Error('Admin runtime tables are missing or do not all have row-level security enabled.')
  }

  const policyRows = (await pool.query(`
    SELECT policyname, roles, cmd FROM pg_policies
    WHERE schemaname = 'public' AND policyname = ANY($1::text[])
  `, [policies.map(([name]) => name)])).rows
  const policiesByName = new Map(policyRows.map((row) => [row.policyname, row]))
  const invalidPolicies = policies.filter(([name, command]) => {
    const row = policiesByName.get(name)
    return !row || row.cmd !== command || !row.roles.includes('admin_runtime')
  })
  if (invalidPolicies.length) {
    throw new Error(`Admin runtime RLS policies are missing or incorrect: ${invalidPolicies.map(([name]) => name).join(', ')}.`)
  }

  const privilegeRows = (await pool.query(`
    SELECT contract.table_name, contract.column_name, contract.privilege,
           CASE WHEN contract.column_name IS NULL
             THEN has_table_privilege('admin_runtime', format('%I.%I', 'public', contract.table_name), contract.privilege)
             ELSE has_column_privilege('admin_runtime', format('%I.%I', 'public', contract.table_name), contract.column_name, contract.privilege)
           END AS allowed
    FROM jsonb_to_recordset($1::jsonb) AS contract(table_name text, column_name text, privilege text)
  `, [JSON.stringify(privileges)])).rows
  const missingPrivileges = privilegeRows.filter(({ allowed }) => !allowed)
  if (missingPrivileges.length) {
    throw new Error(`Admin runtime table or column privileges are missing (${missingPrivileges.length} checks).`)
  }

  const sequenceRows = (await pool.query(`
    SELECT sequence_name,
           has_sequence_privilege('admin_runtime', format('%I.%I', 'public', sequence_name), 'USAGE') AS allowed
    FROM unnest($1::text[]) AS sequence_name
  `, [sequences])).rows
  if (sequenceRows.some(({ allowed }) => !allowed)) {
    throw new Error('Admin runtime sequence USAGE privileges are missing.')
  }

  return ledger
}

export function createPreflightReport({ phase, targetIdentity, ledger }) {
  return {
    status: 'passed',
    phase,
    targetIdentity,
    migrationTag,
    ledgerMigrationsVerified: phase === 'pre-migration' ? 16 : 17,
    pendingMigrationTags: ledger.pendingMigrationTags ?? [],
    readOnly: true,
  }
}

async function main() {
  const verifyApplied = process.argv.includes('--verify-applied')
  if (!verifyApplied) validateMigrationGates(process.env)
  const target = verifiedTargets(process.env)
  const pool = createPool(target)
  try {
    const ledger = await checkDatabase(pool, verifyApplied, roleFromUrl(target.migrationUrl))
    process.stdout.write(`${JSON.stringify(createPreflightReport({
      phase: verifyApplied ? 'post-migration' : 'pre-migration',
      targetIdentity: target.targetIdentity,
      ledger,
    }), null, 2)}\n`)
  } finally {
    await pool.end()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    const message = error instanceof Error ? error.message : 'Admin migration preflight failed.'
    process.stderr.write(`${message.replace(/postgres(?:ql)?:\/\/[^\s'"`]+/gi, '[redacted-db-url]')}\n`)
    process.exitCode = 1
  })
}
