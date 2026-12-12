import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { databaseRoleFromUrl, marketplaceColumnDefinitionDrift, marketplaceMigratorIssues, marketplaceOwnershipIssues, marketplacePublicAclIssues, marketplaceRlsDrift, marketplaceSequenceAndFunctionIssues, marketplaceTableName, missingForeignKeyRelationships, missingMarketplaceSchemaObjects, missingPrimaryKeyRelationships, runtimeSequencePrivilegeIssues, verifyDatabaseReportChecksum } from './database-preflight.mjs'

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
