import dotenv from 'dotenv'
import pg from 'pg'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { missingForeignKeyRelationships } from './database-preflight.mjs'

const { Client } = pg
dotenv.config({ path: '.env' })

const platformDirectory = process.cwd()
const runtimePrivileges = await readRuntimePrivilegeContract()
const schemaSnapshotsDirectory = path.join(platformDirectory, 'server', 'src', 'database', 'marketplace-migrations', 'meta')
const snapshots = (await readdir(schemaSnapshotsDirectory)).filter((filename) => /^\d+_snapshot\.json$/.test(filename)).sort()
if (!snapshots.length) throw new Error('No Marketplace Drizzle snapshots were found.')
const snapshot = JSON.parse(await readFile(path.join(schemaSnapshotsDirectory, snapshots.at(-1)), 'utf8'))
const expectedSequenceColumns = Object.values(snapshot.tables ?? {}).flatMap((table) => Object.values(table.columns ?? {})
  .filter((column) => /nextval\(/i.test(column.default ?? '') || /^(smallserial|serial|bigserial)$/i.test(column.type ?? ''))
  .map((column) => ({ table: String(table.name).split('.').at(-1), column: column.name })))
const expectedForeignKeys = Object.values(snapshot.tables ?? {}).flatMap((table) => Object.values(table.foreignKeys ?? {}).map((foreignKey) => ({
  table: foreignKey.tableFrom,
  schema: foreignKey.schemaTo ?? 'marketplace',
  targetTable: foreignKey.tableTo,
  columns: foreignKey.columnsFrom,
  targetColumns: foreignKey.columnsTo,
  onDelete: foreignKey.onDelete,
  onUpdate: foreignKey.onUpdate ?? 'no action',
})))
const expectedRls = Object.values(snapshot.tables ?? {}).map((table) => ({
  table: String(table.name).split('.').at(-1),
  enabled: table.isRLSEnabled === true,
  policies: Object.keys(table.policies ?? {}).sort(),
}))

function parseConnection(name, urlValue, loginValue, roleValue) {
  if (!urlValue || !loginValue || !roleValue) return { name, configured: false }
  let url
  try {
    url = new URL(urlValue)
  } catch {
    return { name, configured: false, configurationError: 'Database URL is invalid.' }
  }
  const login = decodeURIComponent(url.username)
  const actualRole = url.hostname.toLowerCase().endsWith('.pooler.supabase.com') ? login.split('.')[0] : login
  return { name, configured: true, url, login, actualRole, expectedLogin: loginValue, expectedRole: roleValue }
}

function normalizeCa(value) {
  return value?.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n').trim() || undefined
}

function sanitizeMessage(error, connection) {
  let message = String(error?.message ?? 'Connection failed.')
  for (const secret of [connection.url?.toString(), decodeURIComponent(connection.url?.password ?? ''), connection.url?.password, normalizeCa(process.env.MARKETPLACE_DATABASE_CA)]) {
    if (secret) message = message.split(secret).join('[REDACTED]')
  }
  return message.replace(/\bpostgres(?:ql)?:\/\/[^\s"'<>]+/gi, '[REDACTED DATABASE URL]')
}

async function readRuntimePrivilegeContract() {
  const appSource = await readFile(path.join(platformDirectory, 'server', 'src', 'app.ts'), 'utf8')
  const block = appSource.match(/required_privileges\(name, privilege\) AS \(VALUES([\s\S]*?)\)\s*SELECT EXISTS/)
  if (!block) throw new Error('Could not read the runtime privilege contract.')
  return [...block[1].matchAll(/\('([^']+)'\s*,\s*'([A-Z]+)'\)/g)].map(([, table, privilege]) => ({ table, privilege }))
}

const projectReference = process.env.MARKETHUB_SUPABASE_PROJECT_REF?.trim().toLowerCase() ?? ''
const ownerConfirmedProjectReference = process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF?.trim().toLowerCase() ?? ''
const databaseName = process.env.MARKETPLACE_DATABASE_NAME ?? ''
const databaseHost = process.env.MARKETPLACE_DATABASE_HOST?.toLowerCase() ?? ''
const databaseSchema = process.env.MARKETPLACE_DATABASE_SCHEMA ?? ''
const schemaOwnerRole = process.env.MARKETPLACE_SCHEMA_OWNER_ROLE ?? ''
const ca = normalizeCa(process.env.MARKETPLACE_DATABASE_CA)

const connections = [
  parseConnection('runtime', process.env.MARKETPLACE_DATABASE_URL, process.env.MARKETPLACE_DATABASE_USER, process.env.MARKETPLACE_DATABASE_ROLE),
  parseConnection('migration', process.env.MARKETPLACE_MIGRATION_DATABASE_URL, process.env.MARKETPLACE_MIGRATION_DATABASE_USER, process.env.MARKETPLACE_MIGRATION_DATABASE_ROLE),
  parseConnection('preflight', process.env.MARKETHUB_PREFLIGHT_DATABASE_URL, process.env.MARKETHUB_PREFLIGHT_DATABASE_LOGIN, process.env.MARKETHUB_PREFLIGHT_DATABASE_USER),
]

const identityQuery = `
SELECT current_user AS actual_role,
       current_database() AS database_name,
       current_schema() AS current_schema,
       current_setting('server_version') AS postgres_version,
       (SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()) AS tls_active,
       EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'marketplace') AS marketplace_exists,
       has_schema_privilege(current_user, 'marketplace', 'USAGE') AS marketplace_usage,
       has_schema_privilege(current_user, 'marketplace', 'CREATE') AS marketplace_create,
       has_schema_privilege(current_user, 'public', 'CREATE') AS public_create,
       has_database_privilege(current_user, current_database(), 'CREATE') AS database_create,
       role.rolsuper AS superuser,
       role.rolcreatedb AS create_database,
       role.rolcreaterole AS create_role,
       role.rolreplication AS replication,
       role.rolbypassrls AS bypass_rls,
       role.rolinherit AS inherit_roles,
      COALESCE((SELECT array_agg(parent.rolname::text ORDER BY parent.rolname) FROM pg_auth_members membership JOIN pg_roles parent ON parent.oid = membership.roleid WHERE membership.member = role.oid), ARRAY[]::text[]) AS memberships,
      CASE WHEN to_regrole($1) IS NULL THEN false ELSE pg_has_role(current_user, $1, 'SET') END AS can_set_schema_owner,
      CASE WHEN to_regrole($1) IS NULL THEN false ELSE has_schema_privilege($1, 'marketplace', 'CREATE') END AS schema_owner_marketplace_create,
      CASE WHEN to_regrole($1) IS NULL THEN false ELSE (SELECT NOT owner.rolcanlogin AND NOT owner.rolsuper AND NOT owner.rolcreatedb AND NOT owner.rolcreaterole AND NOT owner.rolreplication AND NOT owner.rolbypassrls FROM pg_roles owner WHERE owner.oid = to_regrole($1)) END AS schema_owner_role_safe,
      CASE WHEN to_regrole($1) IS NULL THEN 0 ELSE (SELECT count(*)::int FROM pg_class relation JOIN pg_namespace namespace ON namespace.oid = relation.relnamespace WHERE namespace.nspname = 'marketplace' AND relation.relowner = to_regrole($1) AND relation.relname <> '__drizzle_migrations' AND relation.relkind IN ('r','p')) END AS schema_owner_table_count,
       (SELECT count(*)::int FROM pg_class relation JOIN pg_namespace namespace ON namespace.oid = relation.relnamespace
         WHERE namespace.nspname = 'public' AND relation.relkind IN ('r','p','v','m','f')
           AND (has_table_privilege(current_user, relation.oid, 'SELECT') OR has_table_privilege(current_user, relation.oid, 'INSERT')
             OR has_table_privilege(current_user, relation.oid, 'UPDATE') OR has_table_privilege(current_user, relation.oid, 'DELETE'))) AS public_dml_relations,
       (SELECT count(*)::int FROM pg_class relation JOIN pg_namespace namespace ON namespace.oid = relation.relnamespace
         WHERE namespace.nspname = 'marketplace' AND relation.relkind IN ('r','p','v','m','f')
           AND (has_table_privilege(current_user, relation.oid, 'SELECT') OR has_table_privilege(current_user, relation.oid, 'INSERT')
             OR has_table_privilege(current_user, relation.oid, 'UPDATE') OR has_table_privilege(current_user, relation.oid, 'DELETE'))) AS marketplace_dml_relations,
       (SELECT count(*)::int FROM pg_class relation JOIN pg_namespace namespace ON namespace.oid = relation.relnamespace
         WHERE namespace.nspname = 'marketplace' AND relation.relowner = role.oid) AS marketplace_owned_relations,
       to_regclass('supabase_migrations.schema_migrations') IS NOT NULL AS supabase_ledger_exists,
       CASE WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN false
            ELSE has_table_privilege(current_user, 'supabase_migrations.schema_migrations', 'SELECT') END AS supabase_ledger_select,
       CASE WHEN to_regclass('supabase_migrations.schema_migrations') IS NULL THEN false
            ELSE (has_table_privilege(current_user, 'supabase_migrations.schema_migrations', 'INSERT')
              OR has_table_privilege(current_user, 'supabase_migrations.schema_migrations', 'UPDATE')
              OR has_table_privilege(current_user, 'supabase_migrations.schema_migrations', 'DELETE')
              OR has_table_privilege(current_user, 'supabase_migrations.schema_migrations', 'TRUNCATE')) END AS supabase_ledger_write
FROM pg_roles AS role WHERE role.rolname = current_user
`

async function inspect(connection) {
  if (!connection.configured) return { identity: connection.name, status: 'blocked', reason: connection.configurationError ?? 'Connection URL/login/role settings are missing.' }
  const targetHost = connection.url.hostname.toLowerCase()
  const targetDatabase = decodeURIComponent(connection.url.pathname.replace(/^\//, ''))
  const projectMatches = Boolean(projectReference)
    && (targetHost.includes(projectReference) || connection.login.toLowerCase().endsWith(`.${projectReference}`))
  const hostMatches = targetHost === databaseHost
  const ssl = { ...(ca ? { ca } : {}), rejectUnauthorized: true }
  const client = new Client({ connectionString: connection.url.toString(), ssl, connectionTimeoutMillis: 10000, query_timeout: 20000 })
  try {
    await client.connect()
    await client.query('BEGIN READ ONLY')
    await client.query('SET LOCAL search_path TO marketplace, pg_catalog')
    const identity = (await client.query(identityQuery, [schemaOwnerRole])).rows[0]
    const tables = (await client.query(`
      SELECT relation.relname AS table_name, array_agg(required.privilege ORDER BY required.privilege) AS privileges
      FROM pg_class AS relation
      JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
      CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']::text[]) AS required(privilege)
      WHERE namespace.nspname = 'marketplace' AND relation.relkind IN ('r','p','v','m','f')
        AND has_table_privilege(current_user, relation.oid, required.privilege)
      GROUP BY relation.relname
      ORDER BY relation.relname
    `)).rows.map(({ table_name, privileges }) => ({ table: table_name, privileges }))
    const sequences = (await client.query(`
      SELECT relation.relname AS sequence_name,
             has_sequence_privilege(current_user, relation.oid, 'USAGE') AS usage,
         has_sequence_privilege(current_user, relation.oid, 'SELECT') AS can_select,
         has_sequence_privilege(current_user, relation.oid, 'UPDATE') AS can_update,
             pg_get_userbyid(relation.relowner) = current_user AS owned
      FROM pg_class AS relation
      JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
      WHERE namespace.nspname = 'marketplace' AND relation.relkind = 'S'
      ORDER BY relation.relname
    `)).rows
    const applicationSequences = (await client.query(`
      SELECT sequence.relname AS sequence_name,
             required.table_name,
             required.column_name,
             has_sequence_privilege(current_user, sequence.oid, 'USAGE') AS usage,
             has_sequence_privilege(current_user, sequence.oid, 'SELECT') AS can_select,
             has_sequence_privilege(current_user, sequence.oid, 'UPDATE') AS can_update,
             pg_get_userbyid(sequence.relowner) = current_user AS owned
      FROM unnest($1::text[], $2::text[]) AS required(table_name, column_name)
      CROSS JOIN LATERAL (SELECT to_regclass(pg_get_serial_sequence(format('%I.%I', 'marketplace', required.table_name), required.column_name)) AS sequence_oid) linked
      JOIN pg_class sequence ON sequence.oid = linked.sequence_oid
      ORDER BY sequence.relname
    `, [expectedSequenceColumns.map(({ table }) => table), expectedSequenceColumns.map(({ column }) => column)])).rows
    const foreignKeys = (await client.query(`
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
      WHERE constraint_row.contype = 'f' AND source_namespace.nspname = 'marketplace'
      GROUP BY constraint_row.oid, source.relname, target_namespace.nspname, target.relname
      ORDER BY source.relname, target.relname
    `)).rows
    const rlsRows = (await client.query(`
      SELECT relation.relname AS table_name,
             relation.relrowsecurity AS enabled,
             COALESCE(array_agg(policy.polname::text ORDER BY policy.polname) FILTER (WHERE policy.polname IS NOT NULL), ARRAY[]::text[]) AS policies
      FROM pg_class AS relation
      JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
      LEFT JOIN pg_policy AS policy ON policy.polrelid = relation.oid
      WHERE namespace.nspname = 'marketplace' AND relation.relkind = 'r' AND relation.relname <> '__drizzle_migrations'
      GROUP BY relation.relname, relation.relrowsecurity
      ORDER BY relation.relname
    `)).rows
    await client.query('ROLLBACK')

    const actualRls = new Map(rlsRows.map((row) => [row.table_name, { enabled: row.enabled, policies: [...row.policies].sort() }]))
    const rlsMatchesSnapshot = expectedRls.every((expected) => {
      const actual = actualRls.get(expected.table)
      return actual && actual.enabled === expected.enabled && JSON.stringify(actual.policies) === JSON.stringify(expected.policies)
    })
    const expectedPrivilegePairs = new Set(runtimePrivileges.map(({ table, privilege }) => `${table}:${privilege}`))
    const actualPrivilegePairs = new Set(tables.flatMap(({ table, privileges }) => privileges.map((privilege) => `${table}:${privilege}`)))
    const baseChecks = {
      loginMatches: connection.login === connection.expectedLogin,
      actualRoleMatches: identity.actual_role === connection.expectedRole,
      databaseMatches: identity.database_name === databaseName && targetDatabase === databaseName,
      hostMatches: hostMatches && (connection.url.hostname.toLowerCase() === targetHost),
      projectReferenceMatchesConfiguredTarget: projectMatches,
      projectReferenceOwnerConfirmed: Boolean(ownerConfirmedProjectReference) && ownerConfirmedProjectReference === projectReference,
      marketplaceSchemaExists: identity.marketplace_exists,
      currentSchemaMatchesTarget: identity.current_schema === databaseSchema,
      rlsMatchesSchemaSnapshot: rlsMatchesSnapshot,
      tlsActive: identity.tls_active === true,
      notSuperuser: identity.superuser === false,
      cannotCreateDatabase: identity.create_database === false,
      cannotCreateDatabaseInTarget: identity.database_create === false,
      cannotCreateRoles: identity.create_role === false,
      cannotReplicate: identity.replication === false,
      noBypassRls: identity.bypass_rls === false,
      noPublicCreate: identity.public_create === false,
      noPublicDml: Number(identity.public_dml_relations) === 0,
    }
    let roleChecks = {}
    if (connection.name === 'runtime') {
      roleChecks = {
        marketplaceUsage: identity.marketplace_usage === true,
        noMarketplaceCreate: identity.marketplace_create === false,
        noMarketplaceOwnership: Number(identity.marketplace_owned_relations) === 0,
        noRoleMemberships: identity.memberships.length === 0,
        exactApplicationTablePrivileges: expectedPrivilegePairs.size === actualPrivilegePairs.size && [...expectedPrivilegePairs].every((item) => actualPrivilegePairs.has(item)),
        noMigrationLedgerAccess: identity.supabase_ledger_select === false && identity.supabase_ledger_write === false,
        requiredApplicationSequencePrivileges: applicationSequences.every((sequence) => sequence.usage && !sequence.owned),
        noMigrationSequencePrivileges: sequences.filter((sequence) => !applicationSequences.some((appSequence) => appSequence.sequence_name === sequence.sequence_name)).every((sequence) => !sequence.usage && !sequence.can_select && !sequence.can_update && !sequence.owned),
        allExpectedForeignKeysPresent: missingForeignKeyRelationships(expectedForeignKeys, foreignKeys).length === 0,
      }
    } else if (connection.name === 'migration') {
      roleChecks = {
        marketplaceUsage: identity.marketplace_usage === true,
        noDirectMarketplaceCreate: identity.marketplace_create === false,
        noMarketplaceTablePrivileges: tables.length === 0,
        onlySchemaOwnerMembership: identity.memberships.length === 1 && identity.memberships[0] === schemaOwnerRole,
        canSetSchemaOwner: identity.can_set_schema_owner === true,
        schemaOwnerHasMarketplaceCreate: identity.schema_owner_marketplace_create === true,
        schemaOwnerRoleSafe: identity.schema_owner_role_safe === true,
        schemaOwnerOwnsAllApplicationTables: Number(identity.schema_owner_table_count) === 32,
        migrationLedgerReadable: identity.supabase_ledger_exists === true && identity.supabase_ledger_select === true,
        migrationLedgerReadOnly: identity.supabase_ledger_write === false,
        noMarketplaceSequencePrivileges: sequences.every((sequence) => !sequence.usage && !sequence.can_select && !sequence.can_update && !sequence.owned),
        allExpectedForeignKeysPresent: missingForeignKeyRelationships(expectedForeignKeys, foreignKeys).length === 0,
      }
    } else {
      roleChecks = {
        marketplaceUsage: identity.marketplace_usage === true,
        noMarketplaceCreate: identity.marketplace_create === false,
        noMarketplaceTableAccess: tables.length === 0,
        noRoleMemberships: identity.memberships.length === 0,
        preflightLedgerReadable: identity.supabase_ledger_exists === true && identity.supabase_ledger_select === true,
        preflightLedgerReadOnly: identity.supabase_ledger_write === false,
        noMarketplaceSequencePrivileges: sequences.every((sequence) => !sequence.usage && !sequence.can_select && !sequence.can_update && !sequence.owned),
        allExpectedForeignKeysPresent: missingForeignKeyRelationships(expectedForeignKeys, foreignKeys).length === 0,
      }
    }
    const checks = { ...baseChecks, ...roleChecks }
    return {
      identity: connection.name,
      status: Object.values(checks).every(Boolean) ? 'passed' : 'blocked',
      target: { host: targetHost, database: targetDatabase, expectedHostMatched: hostMatches, expectedProjectRefMatched: projectMatches },
      role: { login: identity.actual_role, currentSchema: identity.current_schema, actualDatabaseRoleMatches: identity.actual_role === connection.expectedRole },
      postgresVersion: identity.postgres_version,
      tls: { active: identity.tls_active, certificateVerification: 'rejectUnauthorized=true' },
      checks,
      privileges: { marketplaceTablePrivileges: tables, marketplaceSequences: sequences, applicationSequences, publicDmlRelationCount: Number(identity.public_dml_relations), ledger: { exists: identity.supabase_ledger_exists, select: identity.supabase_ledger_select, write: identity.supabase_ledger_write } },
      foreignKeys: { expected: expectedForeignKeys.length, actual: foreignKeys.length, missing: missingForeignKeyRelationships(expectedForeignKeys, foreignKeys) },
      rowLevelSecurity: { expected: expectedRls.length, enabled: rlsRows.filter((row) => row.enabled).length, tables: rlsRows, matchesSnapshot: rlsMatchesSnapshot },
      ...(connection.name === 'runtime' ? { privilegeContract: { expectedPairs: runtimePrivileges.length, actualPairs: tables.length, missing: [...expectedPrivilegePairs].filter((item) => !actualPrivilegePairs.has(item)), extra: [...actualPrivilegePairs].filter((item) => !expectedPrivilegePairs.has(item)) } } : {}),
    }
  } catch (error) {
    return { identity: connection.name, status: 'blocked', target: { host: targetHost, database: targetDatabase, expectedHostMatched: hostMatches, expectedProjectRefMatched: projectMatches }, errorCode: error?.code ?? null, error: sanitizeMessage(error, connection) }
  } finally {
    await client.end().catch(() => {})
  }
}

const results = []
for (const connection of connections) results.push(await inspect(connection))
const report = {
  checkedAt: new Date().toISOString(),
  configuredProjectReference: Boolean(projectReference),
  ownerConfirmedProjectReference: Boolean(ownerConfirmedProjectReference),
  configuredDatabase: databaseName,
  configuredSchema: databaseSchema,
  expectedRuntimePrivilegePairCount: runtimePrivileges.length,
  identities: results,
  overall: results.every((result) => result.status === 'passed') && databaseSchema === 'marketplace' ? 'passed' : 'blocked',
}
const summary = process.argv.includes('--summary')
  ? {
      checkedAt: report.checkedAt,
      overall: report.overall,
      configuredProjectReference: report.configuredProjectReference,
      ownerConfirmedProjectReference: report.ownerConfirmedProjectReference,
      identities: results.map((result) => ({
        identity: result.identity,
        status: result.status,
        reason: result.reason,
        errorCode: result.errorCode,
        error: result.error,
        failedChecks: Object.entries(result.checks ?? {}).filter(([, passed]) => passed !== true).map(([name]) => name),
        missingPrivilegeCount: result.privilegeContract?.missing?.length,
        extraPrivilegeCount: result.privilegeContract?.extra?.length,
        foreignKeyCount: result.foreignKeys?.actual,
        missingForeignKeyCount: result.foreignKeys?.missing?.length,
      })),
    }
  : report
console.log(JSON.stringify(summary, null, 2))
if (report.overall !== 'passed') process.exitCode = 1
