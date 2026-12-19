import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sha256 } from './marketplace-migration-manifest.mjs'
import { buildReport, inspectMigration, isMarketplaceMigration, parseSupabaseMigrationLedger } from './migration-audit.mjs'

test('migration audit inventories all Marketplace tables with unique Drizzle creation provenance', async () => {
  const result = await buildReport()
  const coverage = result.rootSchemaCoverage

  assert.equal(coverage.expectedTables, 41)
  assert.equal(coverage.snapshotTables, 41)
  assert.equal(coverage.drizzleCreatedTables, 41)
  assert.deepEqual(coverage.missingDrizzleCreates, [])
  assert.deepEqual(coverage.duplicateDrizzleCreates, [])
  assert.equal(coverage.missingRootSupabaseCreates.length, 2)
  assert.equal(result.marketplaceSchemaInventory.length, 41)
  assert.ok(result.marketplaceSchemaInventory.every((table) => table.columns.length > 0 && table.creationMigrations.length === 1))
  assert.ok(result.marketplaceSchemaInventory.every((table) => Object.hasOwn(table.rowLevelSecurity, 'enabled') && Array.isArray(table.rowLevelSecurity.policies)))
  assert.ok(result.warnings.some((warning) => warning.includes('disabled Drizzle migration history') && warning.includes('Drizzle is schema provenance only')))
})

test('strict migration audit does not mistake documented Drizzle provenance for a missing schema source', async () => {
  const result = await buildReport({ strictMarketplace: true })

  assert.ok(result.warnings.some((warning) => warning.includes('disabled Drizzle migration history')))
  assert.ok(!result.problems.some((problem) => problem.includes('schema baseline for 25 expected tables')))
  assert.ok(result.problems.includes('Strict release audit requires captured `supabase migration list` output from the target database.'))
})

test('migration audit identifies marketplace tables, indexes, constraints, foreign keys, policies and RLS', () => {
  const result = inspectMigration('20261108000000_marketplace_example.sql', `
    CREATE TABLE "marketplace"."marketplace_example" (id uuid PRIMARY KEY);
    CREATE INDEX "marketplace_example_id_idx" ON "marketplace"."marketplace_example" (id);
    ALTER TABLE "marketplace"."marketplace_example" ADD CONSTRAINT "marketplace_example_fk" FOREIGN KEY (id) REFERENCES "marketplace"."marketplace_products" (id);
    ALTER TABLE "marketplace"."marketplace_example" ENABLE ROW LEVEL SECURITY;
    CREATE POLICY "marketplace_example_read" ON "marketplace"."marketplace_example" FOR SELECT TO authenticated USING (true);
  `)

  assert.deepEqual(result.schemas, ['marketplace'])
  assert.deepEqual(result.tableCreates, ['marketplace_example'])
  assert.equal(result.indexes, 1)
  assert.equal(result.constraints, 1)
  assert.equal(result.foreignKeys, 1)
  assert.equal(result.policies, 1)
  assert.equal(result.enablesRls, 1)
})

test('migration audit recognizes data updates as scoped Marketplace changes', () => {
  const result = inspectMigration('20261218030000_rental_annual_default_price.sql', `
    UPDATE marketplace.marketplace_rental_plans
    SET annual_price_kes = monthly_price_kes * 12;
  `)

  assert.deepEqual(result.schemas, ['marketplace'])
  assert.deepEqual(result.targets, [{ schema: 'marketplace', name: 'marketplace_rental_plans' }])
})

test('migration audit scopes runtime rental grants to the Marketplace schema and seven rental tables', async () => {
  const migration = await import('node:fs/promises').then(({ readFile }) => readFile(
    new URL('../../supabase/migrations/20261208120000_marketplace_rental_runtime_grants.sql', import.meta.url),
    'utf8',
  ))
  const manifest = await import('node:fs/promises').then(({ readFile }) => readFile(
    new URL('../migrations/marketplace-manifest.json', import.meta.url),
    'utf8',
  )).then(JSON.parse)
  const result = inspectMigration('20261208120000_marketplace_rental_runtime_grants.sql', migration)
  const entry = manifest.migrations.find(({ id }) => id === '20261208120000')

  assert.deepEqual(result.schemas, ['marketplace'])
  assert.deepEqual(result.targets.filter(({ name }) => name.startsWith('marketplace_rental_')).map(({ name }) => name).sort(), [
    'marketplace_rental_assignments',
    'marketplace_rental_invoices',
    'marketplace_rental_maintenance',
    'marketplace_rental_notifications',
    'marketplace_rental_payments',
    'marketplace_rental_tenancies',
    'marketplace_rental_units',
  ])
  assert.ok(entry)
  assert.equal(entry.sha256.toLowerCase(), sha256(migration))
  assert.match(migration, /GRANT USAGE ON SCHEMA marketplace TO markethub_runtime;/)
  assert.equal((migration.match(/GRANT SELECT, INSERT, UPDATE ON TABLE marketplace\.marketplace_rental_/g) ?? []).length, 7)
})

test('migration audit treats unqualified objects as public and reports destructive statements', () => {
  const result = inspectMigration('20261108000001_marketplace_bad.sql', `
    -- DELETE FROM marketplace.marketplace_products is only a comment.
    CREATE TABLE "products" (id uuid PRIMARY KEY);
    ALTER TABLE "marketplace"."marketplace_products" DROP COLUMN "legacy";
  `)

  assert.ok(result.schemas.includes('public (unqualified)'))
  assert.ok(result.schemas.includes('marketplace'))
  assert.deepEqual(result.riskyOperations, ['DROP'])
})

test('migration audit excludes Kitz-only public migrations but includes registered MarketHub migrations', () => {
  const kitzMigration = { version: '20261208000000', ...inspectMigration('kitz_runtime_permissions.sql', 'GRANT SELECT ON TABLE public.users TO kitz_runtime;') }
  const marketplaceMigration = { version: '20261203120000', ...inspectMigration('rental_schema_completion.sql', 'CREATE TABLE marketplace.marketplace_rental_units (id uuid);') }
  const driftedRegisteredMigration = { version: '20261208120000', ...inspectMigration('marketplace_runtime_grants.sql', 'GRANT SELECT ON TABLE public.admin_users TO markethub_runtime;') }
  const registeredIds = new Set(['20261203120000', '20261208120000'])

  assert.equal(isMarketplaceMigration(kitzMigration, registeredIds), false)
  assert.equal(isMarketplaceMigration(marketplaceMigration, registeredIds), true)
  assert.equal(isMarketplaceMigration(driftedRegisteredMigration, registeredIds), true)
  assert.ok(driftedRegisteredMigration.schemas.some((schema) => schema !== 'marketplace'))
})

test('migration audit detects dynamic public RLS changes and public-wide policies', () => {
  const result = inspectMigration('20261108000002_marketplace_unsafe.sql', `
    DO $$ BEGIN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_record.tablename);
    END $$;
    CREATE POLICY "unsafe" ON "marketplace"."marketplace_products" FOR ALL TO anon USING (true);
    ALTER POLICY "seller_update" ON "marketplace"."marketplace_products" USING (true);
  `)

  assert.ok(result.schemas.includes('public (dynamic)'))
  assert.equal(result.disablesRls, 0)
  assert.equal(result.hasPublicPolicy, true)
  assert.ok(result.riskyOperations.includes('ALTER_POLICY'))
  assert.ok(result.targets.some(({ schema, name }) => schema === 'marketplace' && name === 'marketplace_products'))
})

test('Supabase ledger parser identifies applied, pending, and remote-only migration versions', () => {
  assert.deepEqual(parseSupabaseMigrationLedger(`
    LOCAL      │     REMOTE     │ TIME (UTC)
    ───────────┼────────────────┼──────────────────────
    20261103000000 │ 20261103000000 │ 2026-11-03 00:00:00
                   │ 20261105000000 │ 2026-11-05 00:00:00
    20261108000000 │                │
  `), [
    { local: '20261103000000', remote: '20261103000000' },
    { local: null, remote: '20261105000000' },
    { local: '20261108000000', remote: null },
  ])
})
