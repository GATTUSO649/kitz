import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import pg from 'pg'
import { buildDatabaseClientOptions, buildDatabasePreflightReport, buildFailureReport, classifyDatabaseError, databaseRoleFromUrl, fingerprintPublicSchemaDefinitions, marketplaceColumnDefinitionDrift, marketplaceMigratorIssues, marketplaceOwnershipIssues, marketplacePublicAclIssues, marketplaceRlsDrift, marketplaceSequenceAndFunctionIssues, marketplaceTableName, missingForeignKeyRelationships, missingMarketplaceSchemaObjects, missingPrimaryKeyRelationships, runtimeSequencePrivilegeIssues, trackQueries, verifyDatabaseReportChecksum } from './database-preflight.mjs'

const scriptPath = fileURLToPath(new URL('./database-preflight.mjs', import.meta.url))

test('public schema fingerprint is deterministic SHA-256 and changes when definitions change', () => {
  const definitions = ['relation:users:r', 'column:users:email:text']
  const first = fingerprintPublicSchemaDefinitions(definitions.join('\n'))
  assert.match(first, /^[a-f0-9]{64}$/)
  assert.equal(first, fingerprintPublicSchemaDefinitions(definitions.join('\n')))
  assert.notEqual(first, fingerprintPublicSchemaDefinitions([...definitions, 'grant:anon:users:SELECT'].join('\n')))
  assert.notEqual(fingerprintPublicSchemaDefinitions(''), first)
})

test('database preflight preserves strict CA verification when the URL contains SSL parameters', () => {
  const { Client } = pg
  for (const sslmode of ['verify-full', 'require', 'disable']) {
    const options = buildDatabaseClientOptions(new URL(`postgresql://user:password@db.example/postgres?sslmode=${sslmode}&application_name=preflight`), 'test-ca', 'production')
    const client = new Client(options)
    assert.equal(client.connectionParameters.ssl.ca, 'test-ca')
    assert.equal(client.connectionParameters.ssl.rejectUnauthorized, true)
    assert.equal(new URL(options.connectionString).searchParams.has('sslmode'), false)
    assert.equal(new URL(options.connectionString).searchParams.get('application_name'), 'preflight')
  }
  assert.throws(() => buildDatabaseClientOptions(new URL('postgresql://user:password@db.example/postgres'), '', 'production'), /CA is required/)
})

test('database preflight writes a detailed blocked report on connection failure', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'database-preflight-'))
  const reportPath = path.join(directory, 'database-preflight.json')
  const projectRef = 'abcdefghijklmnopqrst'
  const databaseUrl = `postgresql://markethub_preflight.${projectRef}:test-password@aws-0-eu-west-1.pooler.supabase.com:1/postgres`
  try {
    const result = spawnSync(process.execPath, [scriptPath, '--report', reportPath], {
      encoding: 'utf8',
      env: {
        ...process.env,
        NODE_ENV: 'test',
        MARKETHUB_TARGET: 'staging',
        MARKETHUB_PREFLIGHT_ONLY: 'true',
        MARKETHUB_PREFLIGHT_DATABASE_URL: databaseUrl,
        MARKETHUB_SUPABASE_PROJECT_REF: projectRef,
        MARKETHUB_OWNER_CONFIRMED_PROJECT_REF: projectRef,
        MARKETHUB_OWNER_CONFIRMED_STAGING_PROJECT_REF: projectRef,
        MARKETHUB_OWNER_CONFIRMED_PRODUCTION_PROJECT_REF: 'qpfrobbaqblamgrbhjup',
        MARKETHUB_KITZ_PUBLIC_SCHEMA_FINGERPRINT_STAGING: 'a'.repeat(64),
        MARKETPLACE_DATABASE_HOST: 'aws-0-eu-west-1.pooler.supabase.com',
        MARKETPLACE_DATABASE_CA: await readFile(new URL('../../certs/markethub-supabase-ca.pem', import.meta.url), 'utf8'),
      },
    })
    assert.notEqual(result.status, 0)
    const reportText = await readFile(reportPath, 'utf8')
    const report = JSON.parse(reportText)
    assert.equal(report.status, 'blocked')
    assert.equal(report.passed, false)
    assert.ok(report.startedAt && report.checkedAt)
    assert.ok(report.checks.some((check) => check.name === 'preflight: PostgreSQL connection' && check.status === 'failed'))
    assert.equal(report.errors[0].category, 'connection')
    assert.match(report.errors[0].message, /host, port, network access/)
    assert.equal(report.databaseIdentity.databaseName, 'postgres')
    assert.doesNotMatch(reportText + result.stdout + result.stderr, /test-password|markethub_preflight\.abcdefghijklmnopqrst:/)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('database preflight records safe diagnostics when a query fails', async () => {
  const context = {
    startedAt: new Date().toISOString(),
    stage: 'preflight query',
    checks: [],
    issues: [],
    errors: [],
    databaseIdentity: { databaseName: 'postgres', role: 'markethub_preflight', host: 'db.example' },
  }
  const client = { query: async () => { const error = new Error('password=do-not-log'); error.code = '42501'; throw error } }
  trackQueries(client, 'preflight', context)
  await assert.rejects(client.query('SELECT secret_value FROM private_table'))
  const report = buildFailureReport(context, Object.assign(new Error('query failed'), { code: '42501' }))
  assert.equal(report.status, 'blocked')
  assert.equal(report.checks[0].status, 'failed')
  assert.equal(report.errors[0].category, 'permission')
  assert.match(report.errors[0].message, /lacks permission/)
  assert.doesNotMatch(JSON.stringify(report), /do-not-log|private_table|secret_value/)
})

test('database preflight keeps malformed-input diagnostics in valid JSON', () => {
  const context = { startedAt: new Date().toISOString(), stage: 'schema contract loading', checks: [], issues: [], errors: [], databaseIdentity: null }
  const report = buildFailureReport(context, new SyntaxError('Unexpected token in protected schema snapshot'))
  const parsed = JSON.parse(JSON.stringify(report))
  assert.equal(parsed.status, 'blocked')
  assert.equal(parsed.passed, false)
  assert.ok(parsed.checks.length)
  assert.ok(parsed.issues.length)
  assert.equal(parsed.errors[0].category, 'configuration')
  assert.ok(parsed.startedAt && parsed.checkedAt)
})

test('database preflight builds a complete successful report', () => {
  const context = {
    startedAt: '2026-12-12T00:00:00.000Z',
    checks: [{ name: 'preflight: PostgreSQL connection', status: 'passed' }],
    issues: [],
    errors: [],
    databaseIdentity: { databaseName: 'postgres', role: 'markethub_preflight', host: 'db.example' },
  }
  const report = buildDatabasePreflightReport(context, {
    checkedAt: '2026-12-12T00:00:01.000Z',
    passed: true,
    status: 'passed',
    publicSchemaFingerprint: 'abc123',
    issueCount: 0,
    warningCount: 0,
  })
  assert.equal(report.passed, true)
  assert.equal(report.status, 'passed')
  assert.equal(report.databaseIdentity.role, 'markethub_preflight')
  assert.equal(report.checks.length, 1)
  assert.deepEqual(report.issues, [])
  assert.deepEqual(report.errors, [])
  assert.equal(report.publicSchemaFingerprint, 'abc123')
  assert.ok(report.startedAt && report.checkedAt)
})

test('database preflight classifies TLS and authentication failures without exposing errors', () => {
  assert.equal(classifyDatabaseError(Object.assign(new Error('certificate verify failed'), { code: 'ECONNRESET' })).category, 'tls')
  const authentication = classifyDatabaseError(Object.assign(new Error('password=private-value'), { code: '28P01' }))
  assert.equal(authentication.category, 'authentication')
  assert.doesNotMatch(authentication.message, /private-value/)
})

test('sanitized command logs redact database URLs, secrets, tokens, and certificates', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'sanitized-preflight-'))
  const logPath = path.join(directory, 'command.log')
  const wrapperPath = fileURLToPath(new URL('./run-sanitized-command.mjs', import.meta.url))
  const certificate = '-----BEGIN CERTIFICATE-----\ncertificate-private-value\n-----END CERTIFICATE-----'
  const output = `postgresql://user:database-private-value@db.example/postgres token=token-private-value\n${certificate}`
  try {
    const result = spawnSync(process.execPath, [wrapperPath, '--log', logPath, '--', process.execPath, '-e', `process.stdout.write(${JSON.stringify(output)})`], {
      encoding: 'utf8',
      env: {
        ...process.env,
        SUPABASE_DB_PASSWORD: 'database-private-value',
        SUPABASE_ACCESS_TOKEN: 'token-private-value',
        MARKETPLACE_DATABASE_CA: certificate,
      },
    })
    assert.equal(result.status, 0)
    const log = await readFile(logPath, 'utf8')
    assert.doesNotMatch(`${result.stdout}\n${log}`, /database-private-value|token-private-value|certificate-private-value|postgresql:\/\//)
    assert.match(`${result.stdout}\n${log}`, /REDACTED/)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('database preflight resolves Supabase pooler login to the actual PostgreSQL role', () => {
  assert.equal(databaseRoleFromUrl(new URL('postgresql://markethub_runtime.projectref@aws-0-region.pooler.supabase.com/postgres')), 'markethub_runtime')
  assert.equal(databaseRoleFromUrl(new URL('postgresql://markethub_runtime@db.projectref.supabase.co/postgres')), 'markethub_runtime')
})

test('database preflight normalizes schema-qualified Drizzle table names', () => {
  assert.equal(marketplaceTableName('marketplace.marketplace_products'), 'marketplace_products')
  assert.equal(marketplaceTableName('marketplace_products'), 'marketplace_products')
})

test('database preflight matches foreign-key relationships despite PostgreSQL name truncation', () => {
  const expected = [{
    table: 'marketplace_products',
    schema: 'marketplace',
    targetTable: 'marketplace_shops',
    columns: ['shop_id'],
    targetColumns: ['id'],
    onDelete: 'set null',
    onUpdate: 'no action',
  }]
  const actual = [{
    table_name: 'marketplace_products',
    target_schema: 'marketplace',
    target_table: 'marketplace_shops',
    source_columns: ['shop_id'],
    target_columns: ['id'],
    on_delete: 'set null',
    on_update: 'no action',
    name: 'marketplace_products_shop_id_marketplace_shops_id_f',
  }]

  assert.deepEqual(missingForeignKeyRelationships(expected, actual), [])
})

test('database preflight detects foreign-key relationship and action drift', () => {
  const expected = [{
    table: 'marketplace_products',
    schema: 'marketplace',
    targetTable: 'marketplace_shops',
    columns: ['shop_id'],
    targetColumns: ['id'],
    onDelete: 'set null',
    onUpdate: 'no action',
  }]
  const actual = [{
    table_name: 'marketplace_products',
    target_schema: 'marketplace',
    target_table: 'marketplace_shops',
    source_columns: ['seller_id'],
    target_columns: ['id'],
    on_delete: 'cascade',
    on_update: 'no action',
  }]

  assert.deepEqual(missingForeignKeyRelationships(expected, actual), expected)
})

test('database preflight detects column type, nullability, and default drift', () => {
  const expected = [{ table: 'marketplace_products', column: 'title', type: 'varchar(160)', notNull: true, hasDefault: false }]
  const actual = [{ table_name: 'marketplace_products', column_name: 'title', data_type: 'character varying(160)', not_null: true, default_expression: null }]
  assert.deepEqual(marketplaceColumnDefinitionDrift(expected, actual), [])
  assert.deepEqual(marketplaceColumnDefinitionDrift(expected, [{ ...actual[0], data_type: 'text', not_null: false, default_expression: "'untitled'::text" }]), [
    'marketplace_products.title: expected varchar(160), found text',
    'marketplace_products.title: expected NOT NULL, found NULLABLE',
    'marketplace_products.title: default differs from the approved Marketplace snapshot',
  ])
})

test('database preflight detects missing and mismatched primary-key columns', () => {
  const expected = [
    { table: 'marketplace_products', columns: ['id'] },
    { table: 'marketplace_settings', columns: ['key'] },
  ]
  const actual = [
    { table_name: 'marketplace_products', primary_key_columns: ['product_id'] },
  ]
  assert.deepEqual(missingPrimaryKeyRelationships(expected, actual), expected)
})

test('database preflight detects missing indexes and constraints', () => {
  const contracts = {
    indexes: ['products_slug_uq', 'products_status_idx'],
    checkConstraints: ['products_status_ck'],
    uniqueConstraints: ['products_reference_uq'],
  }
  const actual = [
    { kind: 'index', object_name: 'products_slug_uq' },
    { kind: 'checkConstraint', object_name: 'products_status_ck' },
  ]
  assert.deepEqual(missingMarketplaceSchemaObjects(contracts, actual), [
    'index:products_status_idx',
    'uniqueConstraint:products_reference_uq',
  ])
})

test('database preflight reports precise schema-owner and ACL diagnostics', () => {
  assert.deepEqual(marketplaceOwnershipIssues({
    role_exists: true,
    role_safe: true,
    table_count: 39,
    ownership_mismatches: ['marketplace_products:postgres', 'marketplace_sellers:markethub_runtime'],
  }, 'markethub_schema_owner'), [
    'Marketplace application tables have unexpected owners: marketplace_products:postgres, marketplace_sellers:markethub_runtime.',
  ])

  assert.deepEqual(marketplaceOwnershipIssues({ role_exists: false }, 'markethub_schema_owner'), [
    'Configured schema-owner role markethub_schema_owner does not exist.',
  ])
})

test('database preflight rejects missing sequence usage and runtime-owned sequences', () => {
  const issues = runtimeSequencePrivilegeIssues([
    { name: 'payments_id_seq', owner: 'migration_role', canUse: false },
    { name: 'sellers_id_seq', owner: 'runtime_role', canUse: true },
    { name: 'products_id_seq', owner: 'migration_role', canUse: true },
  ], 'runtime_role')

  assert.deepEqual(issues, [
    'Runtime role lacks USAGE on Marketplace sequence payments_id_seq.',
    'Runtime role owns Marketplace sequence sellers_id_seq.',
  ])
})

test('database preflight detects forced-RLS and policy drift', () => {
  const expected = [{ table: 'marketplace_products', enabled: true, forced: true, policies: ['products_owner'] }]
  assert.deepEqual(marketplaceRlsDrift(expected, [{
    table_name: 'marketplace_products',
    rls_enabled: true,
    force_rls: false,
    policies: ['products_owner'],
  }]), ['marketplace_products'])
  assert.deepEqual(marketplaceRlsDrift(expected, [{
    table_name: 'marketplace_products',
    rls_enabled: true,
    force_rls: true,
    policies: [],
  }]), ['marketplace_products'])
})

test('database preflight rejects PUBLIC grants on Marketplace objects', () => {
  assert.deepEqual(marketplacePublicAclIssues([
    { table_name: 'marketplace_products', acl: ['markethub_runtime:SELECT', 'PUBLIC:SELECT'] },
  ], ['USAGE'], ['function.marketplace_public_fn():EXECUTE']), [
    'Marketplace tables grant privileges to PUBLIC: marketplace_products.',
    'Marketplace schema grants privileges to PUBLIC: USAGE.',
    'Marketplace sequences or functions grant privileges to PUBLIC: function.marketplace_public_fn():EXECUTE.',
  ])
  assert.deepEqual(marketplacePublicAclIssues([{ table_name: 'marketplace_products', acl: ['markethub_runtime:SELECT'] }]), [])
})

test('database preflight checks runtime sequence usage, schema-owner ownership, and security-definer functions', () => {
  assert.deepEqual(marketplaceSequenceAndFunctionIssues([
    { name: 'products_id_seq', owner: 'markethub_schema_owner', can_use: true },
  ], [], 'markethub_runtime', 'markethub_schema_owner'), [])
  assert.deepEqual(marketplaceSequenceAndFunctionIssues([
    { name: 'products_id_seq', owner: 'postgres', can_use: false },
  ], [{ signature: 'marketplace.elevated()', security_definer: true }], 'markethub_runtime', 'markethub_schema_owner'), [
    'Runtime role lacks USAGE on Marketplace sequences: products_id_seq.',
    'Marketplace sequences have unexpected owners: products_id_seq:postgres.',
    'Marketplace SECURITY DEFINER functions require explicit security review: marketplace.elevated().',
  ])
})

test('database preflight rejects unsafe migration-role privileges and incomplete ledger access', () => {
  const role = {
    role_exists: true,
    marketplace_usage: true,
    can_set_schema_owner: true,
    ledger_exists: true,
    can_read_ledger: true,
    can_write_ledger: false,
  }
  assert.deepEqual(marketplaceMigratorIssues(role, 'markethub_migrator', 'markethub_schema_owner'), [])
  assert.deepEqual(marketplaceMigratorIssues({ ...role, rolbypassrls: true, marketplace_table_privilege_count: 1, can_write_ledger: true }, 'markethub_migrator', 'markethub_schema_owner'), [
    'Migration role markethub_migrator has elevated PostgreSQL privileges.',
    'Migration role markethub_migrator has direct schema creation or application table privileges.',
    'Migration role markethub_migrator must read, but must not modify, the Supabase migration ledger.',
  ])
  assert.deepEqual(marketplaceMigratorIssues(null, 'markethub_migrator', 'markethub_schema_owner'), [
    'Configured migration role markethub_migrator does not exist.',
  ])
})

test('database preflight checksum detects report tampering', () => {
  const report = { checkedAt: '2026-12-12T00:00:00.000Z', passed: true }
  report.reportChecksum = createHash('sha256').update(JSON.stringify(report)).digest('hex')
  assert.equal(verifyDatabaseReportChecksum(report), true)
  assert.equal(verifyDatabaseReportChecksum({ ...report, passed: false }), false)
})
