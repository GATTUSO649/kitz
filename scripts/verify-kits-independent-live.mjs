import 'dotenv/config'
import pg from 'pg'
import { createAdminMigrationSslOptions } from '../server/src/config/postgres-ssl.mjs'

const env = process.env
const url = new URL(env.ADMIN_MIGRATION_DATABASE_URL)
for (const key of ['sslmode', 'ssl', 'sslcert', 'sslkey', 'sslrootcert']) url.searchParams.delete(key)
const migrationUrl = url.toString()
const pool = new pg.Pool({
  connectionString: migrationUrl,
  ssl: createAdminMigrationSslOptions({
    migrationUrl,
    runtimeAdminUrl: env.ADMIN_DATABASE_URL,
    migrationCaContents: env.ADMIN_SUPABASE_CA_CERT,
    adminCaContents: env.ADMIN_SUPABASE_CA_CERT,
    requireCa: true,
  }),
  options: '-c default_transaction_read_only=on',
  max: 1,
  connectionTimeoutMillis: 8_000,
  statement_timeout: 20_000,
})

try {
  const result = await pool.query(`
    SELECT permission
    FROM public.admin_role_permissions
    WHERE role = 'kits_admin'
    ORDER BY permission
  `)
  const permissions = result.rows.map((row) => row.permission)
  const salesPermissions = permissions.filter((permission) => permission.startsWith('sales.'))
  const kitsPermissions = permissions.filter((permission) => permission.startsWith('kits.'))
  const output = { permissions, salesPermissions, kitsPermissions }
  console.log(JSON.stringify(output, null, 2))
  if (salesPermissions.length || !kitsPermissions.length) process.exitCode = 1
} finally {
  await pool.end()
}
