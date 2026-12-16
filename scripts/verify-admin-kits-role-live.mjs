import 'dotenv/config'
import pg from 'pg'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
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
  const constraint = await pool.query(`
    SELECT pg_get_constraintdef(c.oid) AS definition
    FROM pg_constraint c
    WHERE c.conname = 'admin_users_role_check'
      AND c.conrelid = 'public.admin_users'::regclass
  `)
  const permissions = await pool.query(`
    SELECT permission FROM public.admin_role_permissions
    WHERE role = 'kits_admin'
    ORDER BY permission
  `)
  const roleNumberUpdate = await pool.query(`
    SELECT has_column_privilege('admin_runtime', 'public.admin_users', 'role_number', 'UPDATE') AS allowed
  `)
  const migrationSql = await readFile('server/src/database/admin-postgres-migrations/0013_admin_runtime_kits_role_access.sql')
  const hash = createHash('sha256').update(migrationSql).digest('hex')
  const ledger = await pool.query('SELECT hash FROM public.__drizzle_admin_migrations')

  const definition = constraint.rows[0]?.definition ?? ''
  console.log(JSON.stringify({
    migration0013Recorded: ledger.rows.some((row) => row.hash === hash),
    roleConstraintAcceptsKitsAdmin: definition.includes("'kits_admin'"),
    rolePermissions: permissions.rows.map((row) => row.permission),
    roleNumberUpdateAllowed: roleNumberUpdate.rows[0].allowed,
  }, null, 2))
} finally {
  await pool.end()
}
