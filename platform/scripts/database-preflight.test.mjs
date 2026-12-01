import assert from 'node:assert/strict'
import { test } from 'node:test'
import { databaseRoleFromUrl, marketplaceTableName, missingForeignKeyRelationships, runtimeSequencePrivilegeIssues } from './database-preflight.mjs'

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
