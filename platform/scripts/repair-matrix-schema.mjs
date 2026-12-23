import dotenv from 'dotenv'
import pg from 'pg'

const envPath = process.argv[2]
if (!envPath) throw new Error('Provide a protected environment file path.')

dotenv.config({ path: envPath })

const connectionString = process.env.MARKETPLACE_MIGRATION_DATABASE_URL ?? process.env.MARKETPLACE_DATABASE_URL ?? process.env.DATABASE_URL
if (!connectionString) throw new Error('Production database URL unavailable.')

const ca = process.env.MARKETPLACE_DATABASE_CA ?? process.env.SUPABASE_CA_CERT
const client = new pg.Client({
  connectionString,
  ssl: ca ? { rejectUnauthorized: true, ca } : undefined,
})

await client.connect()
try {
  const ownership = await client.query(`
    SELECT current_user AS current_role,
      owner.rolname AS table_owner
    FROM pg_class AS relation
    JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
    JOIN pg_roles AS owner ON owner.oid = relation.relowner
    WHERE namespace.nspname = 'marketplace'
      AND relation.relname = 'matrix_platform_routers'
  `)
  console.log(JSON.stringify(ownership.rows))
  await client.query('SET ROLE markethub_schema_owner')
  await client.query('BEGIN')
  await client.query('ALTER TABLE marketplace.matrix_platform_routers ADD COLUMN IF NOT EXISTS gateway_ip varchar(45)')
  await client.query("ALTER TABLE marketplace.matrix_platform_hotspot_packages ADD COLUMN IF NOT EXISTS sync_status varchar(32) NOT NULL DEFAULT 'pending', ADD COLUMN IF NOT EXISTS sync_error text, ADD COLUMN IF NOT EXISTS synced_at timestamptz, ADD COLUMN IF NOT EXISTS router_profile_name varchar(80)")
  await client.query('COMMIT')

  const result = await client.query(`
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = 'marketplace'
      AND (
        (table_name = 'matrix_platform_routers' AND column_name = 'gateway_ip')
        OR (
          table_name = 'matrix_platform_hotspot_packages'
          AND column_name IN ('sync_status', 'sync_error', 'synced_at', 'router_profile_name')
        )
      )
    ORDER BY table_name, column_name
  `)
  console.log(JSON.stringify(result.rows))
} catch (error) {
  await client.query('ROLLBACK')
  throw error
} finally {
  await client.end()
}
