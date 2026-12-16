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
  const sql = await readFile('server/src/database/admin-postgres-migrations/0012_admin_runtime_administrator_invite_access.sql')
  const hash = createHash('sha256').update(sql).digest('hex')
  const ledger = await pool.query('SELECT hash FROM public.__drizzle_admin_migrations')
  const grants = await pool.query(`
    SELECT
      has_column_privilege('admin_runtime', 'public.admin_users', 'email', 'INSERT')
      AND has_column_privilege('admin_runtime', 'public.admin_users', 'password_hash', 'INSERT')
      AND has_column_privilege('admin_runtime', 'public.admin_users', 'full_name', 'INSERT')
      AND has_column_privilege('admin_runtime', 'public.admin_users', 'role', 'INSERT')
      AND has_column_privilege('admin_runtime', 'public.admin_users', 'status', 'INSERT') AS users_insert,
      has_column_privilege('admin_runtime', 'public.admin_invitations', 'invitation_id', 'INSERT')
      AND has_column_privilege('admin_runtime', 'public.admin_invitations', 'admin_user_id', 'INSERT')
      AND has_column_privilege('admin_runtime', 'public.admin_invitations', 'email', 'INSERT')
      AND has_column_privilege('admin_runtime', 'public.admin_invitations', 'role', 'INSERT')
      AND has_column_privilege('admin_runtime', 'public.admin_invitations', 'token_hash', 'INSERT')
      AND has_column_privilege('admin_runtime', 'public.admin_invitations', 'expires_at', 'INSERT')
      AND has_column_privilege('admin_runtime', 'public.admin_invitations', 'delivery_status', 'INSERT') AS invitations_insert
  `)
  const policies = await pool.query(`
    SELECT
      EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'admin_users' AND policyname = 'admin_runtime_user_insert' AND cmd = 'INSERT') AS user_policy,
      EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'admin_invitations' AND policyname = 'admin_runtime_invitation_insert' AND cmd = 'INSERT') AS invitation_policy
  `)

  const result = {
    migration0012Recorded: ledger.rows.some((row) => row.hash === hash),
    ...grants.rows[0],
    ...policies.rows[0],
  }
  console.log(JSON.stringify(result, null, 2))
  if (!result.migration0012Recorded || !result.users_insert || !result.invitations_insert || !result.user_policy || !result.invitation_policy) process.exitCode = 1
} finally {
  await pool.end()
}
