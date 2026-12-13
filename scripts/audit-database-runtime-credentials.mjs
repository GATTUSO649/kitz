import crypto from 'node:crypto'
import fs from 'node:fs'
import pg from 'pg'
import dotenv from 'dotenv'

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return
  dotenv.config({ path: filePath, override: false })
}

loadEnv('.env')
loadEnv('platform/.env')

function redactUrl(url) {
  try {
    const parsed = new URL(url)
    const role = parsed.hostname.endsWith('.pooler.supabase.com')
      ? decodeURIComponent(parsed.username).split('.')[0]
      : decodeURIComponent(parsed.username)
    return `${parsed.protocol}//${role}:[REDACTED]@${parsed.hostname}:${parsed.port || '5432'}${parsed.pathname}`
  } catch {
    return '[MALFORMED_DATABASE_URL]'
  }
}

async function audit(name, url, ca, testInsert) {
  if (!url) {
    console.log(`${name}: UNCONFIGURED`)
    return
  }
  const parsed = new URL(url)
  const role = parsed.hostname.endsWith('.pooler.supabase.com')
    ? decodeURIComponent(parsed.username).split('.')[0]
    : decodeURIComponent(parsed.username)
  const connection = new URL(url)
  for (const key of ['sslmode', 'ssl', 'sslcert', 'sslkey', 'sslrootcert']) connection.searchParams.delete(key)
  const client = new pg.Client({
    connectionString: connection.toString(),
    ssl: ca ? { ca, rejectUnauthorized: true } : undefined,
  })
  try {
    await client.connect()
    const identity = await client.query('select current_database() as database_name,current_user as connected_role')
    console.log(`${name}: CONNECTED target=${redactUrl(url)} actual_role=${identity.rows[0].connected_role}`)
    await client.query('begin')
    try {
      if (testInsert) {
        const suffix = crypto.randomBytes(6).toString('hex')
        await client.query(
          'insert into public.users(email,password_hash,full_name,phone,email_verified_at,marketing_consent_at) values($1,$2,$3,null,null,null)',
          [`credential-audit-${suffix}@invalid.test`, '$2b$12$credential-audit-only', `Audit ${suffix}`],
        )
        console.log(`${name}: ROLLBACK_INSERT users=passed role=${role}`)
      } else {
        const privileges = await client.query("select has_table_privilege(current_user,'public.operations_users','SELECT') as operations_users_select,has_table_privilege(current_user,'public.operations_sessions','INSERT') as operations_sessions_insert,has_table_privilege(current_user,'public.operations_audit_events','INSERT') as operations_audit_insert")
        console.log(`${name}: OPERATIONS_PRIVILEGES ${JSON.stringify(privileges.rows[0])}`)
      }
    } finally {
      await client.query('rollback')
    }
  } catch (error) {
    const code = error?.code || error?.name || 'UNKNOWN'
    const message = String(error?.message || error).replace(/postgres(?:ql)?:\/\/[^\s]+/gi, '[DATABASE_URL_REDACTED]').slice(0,300)
    console.log(`${name}: FAILED code=${code} role=${role} message=${message}`)
  } finally {
    await client.end().catch(() => undefined)
  }
}

await audit('Kitz customer', process.env.DATABASE_URL, process.env.SUPABASE_CA_CERT, true)
await audit('Admin runtime', process.env.ADMIN_DATABASE_URL, process.env.ADMIN_SUPABASE_CA_CERT, false)
await audit('MarketHub runtime', process.env.MARKETPLACE_DATABASE_URL, process.env.MARKETPLACE_DATABASE_CA || process.env.SUPABASE_CA_CERT, false)
