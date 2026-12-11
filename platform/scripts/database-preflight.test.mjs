import assert from 'node:assert/strict'
import { test } from 'node:test'
import { databaseRoleFromUrl, marketplaceColumnDefinitionDrift, marketplaceOwnershipIssues, marketplaceTableName, missingForeignKeyRelationships, missingMarketplaceSchemaObjects, missingPrimaryKeyRelationships, runtimeSequencePrivilegeIssues } from './database-preflight.mjs'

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
