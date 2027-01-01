import dotenv from 'dotenv'
dotenv.config({ path: ['.env', 'platform/.env'], override: false })
import pg from 'pg'
import fs from 'node:fs'

const migrationUrl = process.env.MARKETPLACE_MIGRATION_DATABASE_URL?.trim()
if (!migrationUrl) throw new Error('MARKETPLACE_MIGRATION_DATABASE_URL is missing')

const ca = (process.env.MARKETPLACE_DATABASE_CA ?? '').replaceAll('\\n', '\n')
const client = new pg.Client({
  connectionString: migrationUrl,
  ssl: ca ? { rejectUnauthorized: true, ca } : undefined,
})

await client.connect()
try {
  await client.query('SET ROLE markethub_schema_owner')
  await client.query('BEGIN')
  await client.query(fs.readFileSync('supabase/migrations/20270101000000_rental_shop_delivery_locations.sql', 'utf8'))
  const verification = await client.query(`
    SELECT column_name, data_type, is_nullable, column_default
    FROM information_schema.columns
    WHERE table_schema = 'marketplace'
      AND table_name = 'marketplace_shops'
      AND column_name = 'delivery_locations'
  `)
  if (!verification.rows.length) throw new Error('delivery_locations column was not created')
  const privileges = await client.query(`
    SELECT
      has_column_privilege('markethub_runtime', 'marketplace.marketplace_shops', 'delivery_locations', 'SELECT') AS can_select,
      has_column_privilege('markethub_runtime', 'marketplace.marketplace_shops', 'delivery_locations', 'UPDATE') AS can_update
  `)
  if (!privileges.rows[0]?.can_select || !privileges.rows[0]?.can_update) throw new Error('markethub_runtime delivery_locations privileges were not granted')
  await client.query('COMMIT')
  console.log(JSON.stringify({ status: 'applied', migration: '20270101000000', column: verification.rows[0], privileges: privileges.rows[0] }))
} catch (error) {
  await client.query('ROLLBACK')
  throw error
} finally {
  await client.end()
}
