import 'dotenv/config'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import pg from 'pg'
import { createAdminMigrationSslOptions } from '../server/src/config/postgres-ssl.mjs'

const migrationUrl = new URL(process.env.ADMIN_MIGRATION_DATABASE_URL)
for (const key of ['sslmode', 'ssl', 'sslcert', 'sslkey', 'sslrootcert']) {
  migrationUrl.searchParams.delete(key)
}

const pool = new pg.Pool({
  connectionString: migrationUrl.toString(),
  ssl: createAdminMigrationSslOptions({
    migrationUrl: migrationUrl.toString(),
    runtimeAdminUrl: process.env.ADMIN_DATABASE_URL,
    migrationCaContents: process.env.ADMIN_SUPABASE_CA_CERT,
    adminCaContents: process.env.ADMIN_SUPABASE_CA_CERT,
    requireCa: true,
  }),
  options: '-c default_transaction_read_only=on',
  max: 1,
  connectionTimeoutMillis: 8_000,
  statement_timeout: 20_000,
})

try {
  const migrationSql = await readFile(
    'server/src/database/admin-postgres-migrations/0011_admin_runtime_user_delete_access.sql',
  )
  const migrationHash = createHash('sha256').update(migrationSql).digest('hex')

  const ledger = await pool.query('SELECT hash FROM public.__drizzle_admin_migrations')
  const grant = await pool.query(
    "SELECT has_table_privilege('admin_runtime', 'public.admin_users', 'DELETE') AS allowed",
  )
  const policy = await pool.query(
    "SELECT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'admin_users' AND policyname = 'admin_runtime_user_delete' AND cmd = 'DELETE') AS exists",
  )

  const result = {
    migration0011Recorded: ledger.rows.some((row) => row.hash === migrationHash),
    runtimeCanDeleteAdminUsers: grant.rows[0].allowed,
    deleteRlsPolicyPresent: policy.rows[0].exists,
  }

  console.log(JSON.stringify(result, null, 2))
  if (!result.migration0011Recorded || !result.runtimeCanDeleteAdminUsers || !result.deleteRlsPolicyPresent) {
    process.exitCode = 1
  }
} finally {
  await pool.end()
}
