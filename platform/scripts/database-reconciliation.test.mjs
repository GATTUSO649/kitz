import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { buildReport } from './migration-audit.mjs'
import { evaluateRolePrivilegeInventory, expectedMarketplaceSequences, reconcileMarketplaceCatalog } from './database-reconciliation.mjs'

const platformDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const snapshotPath = path.join(platformDirectory, 'server', 'src', 'database', 'marketplace-migrations', 'meta', '0012_snapshot.json')
const snapshot = JSON.parse(await readFile(snapshotPath, 'utf8'))
const expectedTables = Object.values(snapshot.tables)

function observedFromSnapshot(table) {
  const columns = Object.values(table.columns ?? {}).map((column) => ({
    name: column.name,
    type: column.type,
    not_null: column.notNull,
    default_expression: column.default ?? null,
    identity_generation: column.identity ?? '',
    generation_expression: column.generated ?? '',
  }))
  const primaryColumns = columns.filter((column) => table.columns[column.name]?.primaryKey).map((column) => column.name)
  const compositePrimaryKeys = Object.values(table.compositePrimaryKeys ?? {}).map((key) => key.columns ?? [])
  const primaryKeys = (compositePrimaryKeys.length ? compositePrimaryKeys : primaryColumns.length ? [primaryColumns] : [])
    .map((keyColumns) => ({ name: 'PRIMARY KEY', table: table.name, columns: keyColumns }))
  const foreignKeys = Object.values(table.foreignKeys ?? {}).map((key) => ({
    name: key.name,
    table: key.tableFrom,
    schema: key.schemaTo ?? 'marketplace',
    targetTable: key.tableTo,
    columns: key.columnsFrom,
    targetColumns: key.columnsTo,
    onDelete: key.onDelete,
    onUpdate: key.onUpdate ?? 'no action',
  }))
  const indexes = Object.values(table.indexes ?? {}).map((index) => ({
    ...index,
    table: table.name,
    unique: index.isUnique,
    predicate: index.where,
  }))
  const checkConstraints = Object.values(table.checkConstraints ?? {}).map((constraint) => ({
    ...constraint,
    table: table.name,
    definition: `CHECK (${constraint.value})`,
  }))
  const uniqueConstraints = Object.values(table.uniqueConstraints ?? {}).map((constraint) => ({
    ...constraint,
    table: table.name,
    columns: constraint.columns ?? [],
    definition: `UNIQUE (${(constraint.columns ?? []).join(', ')})`,
  }))
  const policies = Object.values(table.policies ?? {}).map((policy) => ({
    ...policy,
    command: policy.command ?? policy.cmd,
    roles: policy.roles ?? policy.appliedRoles ?? [],
    using: policy.using ?? policy.usingExpression ?? '',
    withCheck: policy.withCheck ?? policy.withCheckExpression ?? '',
    permissive: policy.permissive ?? true,
  }))
  return {
    name: table.name,
    schema: table.schema,
    columns,
    primaryKeys,
    foreignKeys,
    indexes,
    checkConstraints,
    uniqueConstraints,
    policies,
    rlsEnabled: table.isRLSEnabled === true,
    rlsForced: table.isRLSEnforced === true,
  }
}

const observedTables = expectedTables.map(observedFromSnapshot)

test('current Drizzle snapshot has 39 Marketplace table contracts and reconciles exactly', () => {
  const result = reconcileMarketplaceCatalog(expectedTables, observedTables)
  assert.equal(result.expectedTableCount, 39)
  assert.equal(result.observedTableCount, 39)
  assert.equal(result.status, 'passed')
  assert.deepEqual(result.tables, { missing: [], unexpected: [] })
  assert.ok(result.tableResults.every((table) => table.status === 'passed'))
})

test('catalog reconciliation reports missing and unexpected tables explicitly', () => {
  const result = reconcileMarketplaceCatalog(expectedTables, [
    ...observedTables.filter((table) => table.name !== 'marketplace_products'),
    { ...observedTables[0], name: 'marketplace_unowned_table' },
  ])
  assert.equal(result.status, 'blocked')
  assert.deepEqual(result.tables.missing, ['marketplace_products'])
  assert.deepEqual(result.tables.unexpected, ['marketplace_unowned_table'])
  assert.ok(result.issues.some((issue) => /table is missing: marketplace_products/.test(issue)))
  assert.ok(result.issues.some((issue) => /Unexpected Marketplace table is present/.test(issue)))
})

test('catalog reconciliation detects column type, nullability, default, and identity drift', () => {
  const table = observedTables.find((item) => item.name === 'marketplace_products')
  const changed = structuredClone(table)
  changed.columns[0] = { ...changed.columns[0], type: 'text', not_null: !changed.columns[0].not_null, default_expression: "'changed'", identity_generation: 'a' }
  const result = reconcileMarketplaceCatalog(expectedTables, observedTables.map((item) => item.name === changed.name ? changed : item))
  const drift = result.tableResults.find((item) => item.table === changed.name)
  assert.equal(drift.status, 'failed')
  assert.ok(drift.columns.changed.some((item) => item.name === changed.columns[0].name))
})

test('catalog reconciliation detects primary and foreign key definition changes', () => {
  const table = observedTables.find((item) => item.name === 'marketplace_admin_invitations')
  assert.ok(table.primaryKeys.length)
  assert.ok(table.foreignKeys.length)
  const changed = structuredClone(table)
  changed.primaryKeys[0].columns = ['token_hash']
  changed.foreignKeys[0].onDelete = 'restrict'
  const result = reconcileMarketplaceCatalog(expectedTables, observedTables.map((item) => item.name === changed.name ? changed : item))
  const drift = result.tableResults.find((item) => item.table === changed.name)
  assert.ok(drift.primaryKeys.changed.length)
  assert.ok(drift.foreignKeys.changed.length)
})

test('catalog reconciliation detects check, unique, index, and partial-predicate drift', () => {
  const table = observedTables.find((item) => item.name === 'marketplace_rental_assignments')
  assert.ok(table.indexes.some((index) => index.predicate))
  const changed = structuredClone(table)
  const partialIndex = changed.indexes.find((index) => index.predicate)
  partialIndex.predicate = 'status = \'inactive\''
  partialIndex.method = 'hash'
  const result = reconcileMarketplaceCatalog(expectedTables, observedTables.map((item) => item.name === changed.name ? changed : item))
  const drift = result.tableResults.find((item) => item.table === changed.name)
  assert.ok(drift.indexes.changed.some((item) => item.name === partialIndex.name))

  const tableWithChecks = observedTables.find((item) => item.checkConstraints.length)
  assert.ok(tableWithChecks)
  const changedConstraint = structuredClone(tableWithChecks)
  changedConstraint.checkConstraints[0].definition = 'CHECK (status <> \'pending\')'
  const constraintResult = reconcileMarketplaceCatalog(expectedTables, observedTables.map((item) => item.name === changedConstraint.name ? changedConstraint : item))
  assert.ok(constraintResult.tableResults.find((item) => item.table === changedConstraint.name).checkConstraints.changed.length)
})

test('catalog reconciliation reports RLS, FORCE RLS, and policy expression drift', () => {
  const table = expectedTables[0]
  const observed = observedTables.map((item) => item.name === table.name ? {
    ...item,
    rlsEnabled: !item.rlsEnabled,
    rlsForced: !item.rlsForced,
    policies: [{ name: 'unexpected_policy', command: 'select', roles: ['anon'], using: 'true', withCheck: '', permissive: true }],
  } : item)
  const result = reconcileMarketplaceCatalog(expectedTables, observed)
  const drift = result.tableResults.find((item) => item.table === table.name)
  assert.equal(drift.status, 'failed')
  assert.ok(drift.policies.unexpected.includes('unexpected_policy'))
  assert.ok(drift.rowSecurity.expectedEnabled !== drift.rowSecurity.observedEnabled)
})

test('migration audit records the exact 25 root-history gaps and all Drizzle provenance', async () => {
  const audit = await buildReport()
  assert.equal(audit.rootSchemaCoverage.expectedTables, 39)
  assert.equal(audit.rootSchemaCoverage.rootSupabaseCreatedTables, 14)
  assert.equal(audit.rootSchemaCoverage.missingRootSupabaseCreates.length, 25)
  assert.equal(audit.rootSchemaCoverage.missingDrizzleCreates.length, 0)
  assert.equal(audit.rootSchemaCoverage.drizzleCreatedTables, 39)
  const sevenRentalTables = [
    'marketplace_rental_assignments', 'marketplace_rental_invoices', 'marketplace_rental_maintenance',
    'marketplace_rental_notifications', 'marketplace_rental_payments', 'marketplace_rental_tenancies', 'marketplace_rental_units',
  ]
  const rentalTables = audit.marketplaceSchemaInventory.filter((table) => sevenRentalTables.includes(table.table))
  assert.equal(rentalTables.length, 7)
  assert.ok(rentalTables.every((table) => table.creationMigrations.length === 1))
})

test('role inventory blocks missing roles, elevation, excess grants, and missing runtime access', () => {
  const role = (role_name, overrides = {}) => ({
    role_name,
    role_exists: true,
    can_login: role_name !== 'markethub_schema_owner',
    superuser: false,
    create_database: false,
    create_role: false,
    replication: false,
    bypass_rls: false,
    inherited_elevation: false,
    marketplace_usage: true,
    marketplace_create: false,
    public_create: false,
    marketplace_table_privileges: [],
    public_table_privileges: [],
    marketplace_sequence_privileges: [],
    marketplace_function_privileges: [],
    ...overrides,
  })
  const rows = [
    role('markethub_runtime', { marketplace_table_privileges: [{ table: 'marketplace_products', privileges: ['SELECT'] }] }),
    role('markethub_migrator', { marketplace_usage: true }),
    role('markethub_preflight', { marketplace_usage: true }),
    role('markethub_schema_owner'),
    role('anon', { marketplace_usage: false }),
    role('authenticated', { marketplace_usage: false }),
  ]
  assert.deepEqual(evaluateRolePrivilegeInventory(rows, { runtimeRequiredPrivileges: [{ table: 'marketplace_products', privilege: 'SELECT' }] }), [])
  const failures = evaluateRolePrivilegeInventory([
    ...rows.filter((row) => row.role_name !== 'authenticated'),
    role('authenticated', { marketplace_usage: true }),
    { ...rows[0], superuser: true, public_table_privileges: [{ table: 'users', privileges: ['SELECT'] }] },
  ], { runtimeRequiredPrivileges: [{ table: 'marketplace_products', privilege: 'UPDATE' }] })
  assert.ok(failures.some((issue) => /markethub_runtime has disallowed superuser/.test(issue)))
  assert.ok(failures.some((issue) => /unexpected Kitz public-schema/.test(issue)))
  assert.ok(failures.some((issue) => /lacks UPDATE/.test(issue)))
  assert.ok(failures.some((issue) => /Supabase role authenticated can access/.test(issue)))
  assert.ok(evaluateRolePrivilegeInventory(rows.filter((row) => row.role_name !== 'markethub_migrator')).some((issue) => /markethub_migrator does not exist/.test(issue)))
})

test('sequence provenance detects expected identities and missing or unexpected sequences', () => {
  const expected = [{
    name: 'marketplace_example',
    columns: [
      { name: 'id', type: 'integer', default: "nextval('marketplace.marketplace_example_id_seq'::regclass)" },
      { name: 'opaque_id', type: 'uuid', default: 'gen_random_uuid()' },
    ],
  }]
  const expectedSequences = expectedMarketplaceSequences(expected)
  assert.deepEqual(expectedSequences, [{ name: 'marketplace_example_id_seq', table: 'marketplace_example', column: 'id', identity: '' }])
  const observed = new Set(['unexpected_sequence'])
  const missing = expectedSequences.filter((sequence) => !observed.has(sequence.name))
  const unexpected = [...observed].filter((sequence) => !new Set(expectedSequences.map((item) => item.name)).has(sequence))
  assert.deepEqual(missing.map((sequence) => sequence.name), ['marketplace_example_id_seq'])
  assert.deepEqual(unexpected, ['unexpected_sequence'])
})
