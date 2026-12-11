import 'dotenv/config'
import fs from 'node:fs/promises'
import path from 'node:path'
import pg from 'pg'
import {
  resolvePostgresTlsConfiguration,
  selectBackupDatabaseUrl,
  validateBackupRole,
} from './postgres-tls-config.mjs'

const { Client } = pg

function argument(name) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

function readConnectionUrl() {
  return argument('--database-url')
    || selectBackupDatabaseUrl(process.env)
}

function safeDatabaseIdentity(connectionUrl) {
  const parsed = new URL(connectionUrl)
  const username = decodeURIComponent(parsed.username)
  const projectMatch = parsed.hostname.endsWith('.supabase.co')
    ? /^db\.([a-z0-9-]+)\.supabase\.co$/i.exec(parsed.hostname)?.[1]
    : /^[a-z_][a-z0-9_]*\.([a-z0-9-]+)$/i.exec(username)?.[1]
  return {
    database: decodeURIComponent(parsed.pathname.replace(/^\//, '') || 'postgres'),
    host: parsed.hostname,
    port: parsed.port || '5432',
    login: username,
    derivedRole: parsed.hostname.endsWith('.pooler.supabase.com') ? username.split('.')[0] : username,
    projectReference: projectMatch?.toLowerCase() ?? null,
  }
}

const connectionUrl = readConnectionUrl()
if (!connectionUrl) throw new Error('No backup database URL found. Set MARKETPLACE_BACKUP_DATABASE_URL or pass --database-url with an explicitly approved backup URL.')

validateBackupRole(connectionUrl)
const tls = resolvePostgresTlsConfiguration(process.env, {
  connectionName: 'PostgreSQL diagnostic connection',
})

const identity = safeDatabaseIdentity(connectionUrl)
const confirmedProject = String(process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF || '').trim().toLowerCase()
const configuredProject = String(process.env.MARKETHUB_SUPABASE_PROJECT_REF || '').trim().toLowerCase()
if (confirmedProject && (!configuredProject || configuredProject !== confirmedProject)) {
  throw new Error('MARKETHUB_SUPABASE_PROJECT_REF must match MARKETHUB_OWNER_CONFIRMED_PROJECT_REF.')
}
if (confirmedProject && identity.projectReference !== confirmedProject) {
  throw new Error('Backup URL project does not match the owner-confirmed Supabase project reference.')
}
const expectedHost = String(process.env.MARKETHUB_EXPECTED_BACKUP_HOST || '').trim().toLowerCase()
if (expectedHost && identity.host.toLowerCase() !== expectedHost) {
  throw new Error('Backup URL host does not match MARKETHUB_EXPECTED_BACKUP_HOST.')
}
const client = new Client({
  connectionString: connectionUrl,
  ssl: tls.nodeSsl,
  connectionTimeoutMillis: 10_000,
  query_timeout: 30_000,
  statement_timeout: 30_000,
})

try {
  await client.connect()

  let directConnection = { available: false, reason: 'No project reference available.' }
  if (identity.projectReference) {
    const directUrl = new URL(connectionUrl)
    directUrl.hostname = `db.${identity.projectReference}.supabase.co`
    directUrl.port = '5432'
    const directClient = new Client({
      connectionString: directUrl.toString(),
      ssl: tls.nodeSsl,
      connectionTimeoutMillis: 10_000,
      statement_timeout: 10_000,
      query_timeout: 10_000,
    })
    try {
      await directClient.connect()
      const directIdentity = await directClient.query(`SELECT current_database() AS database_name, current_user AS role_name, inet_server_port() AS server_port`)
      directConnection = { available: true, ...directIdentity.rows[0] }
    } catch (error) {
      directConnection = { available: false, reason: String(error?.code || error?.message || 'Direct connection failed').slice(0, 160) }
    } finally {
      await directClient.end().catch(() => {})
    }
  }

  const server = await client.query(`SELECT version() AS version, current_database() AS database_name, current_user AS role_name, inet_server_addr()::text AS server_address, inet_server_port() AS server_port, (SELECT rolsuper OR pg_has_role(rolname, 'pg_read_all_data', 'USAGE') FROM pg_roles WHERE rolname=current_user) AS backup_privilege`)
  const rowCount = await client.query(`SELECT count(*)::bigint AS row_count FROM public.monitoring_events`)
  const relationSize = await client.query(`SELECT pg_relation_size('public.monitoring_events') AS table_bytes, pg_indexes_size('public.monitoring_events') AS index_bytes, pg_total_relation_size('public.monitoring_events') AS total_bytes, pg_size_pretty(pg_relation_size('public.monitoring_events')) AS table_size, pg_size_pretty(pg_indexes_size('public.monitoring_events')) AS index_size, pg_size_pretty(pg_total_relation_size('public.monitoring_events')) AS total_size`)
  const metadataSize = await client.query(`SELECT avg(pg_column_size(metadata))::numeric(12,2) AS avg_metadata_bytes, max(pg_column_size(metadata)) AS max_metadata_bytes, percentile_cont(0.95) WITHIN GROUP (ORDER BY pg_column_size(metadata))::numeric(12,2) AS p95_metadata_bytes FROM public.monitoring_events`)
  const oldestNewest = await client.query(`SELECT min(occurred_at) AS oldest_event, max(occurred_at) AS newest_event, max(ingested_at) AS latest_ingested_at FROM public.monitoring_events`)
  const largestMetadata = await client.query(`SELECT id, event_id, event_type, category, severity, occurred_at, pg_column_size(metadata) AS metadata_bytes FROM public.monitoring_events ORDER BY pg_column_size(metadata) DESC LIMIT 10`)
  const indexes = await client.query(`SELECT indexname, indexdef, pg_relation_size(format('%I.%I', schemaname, indexname)::regclass) AS index_bytes, pg_size_pretty(pg_relation_size(format('%I.%I', schemaname, indexname)::regclass)) AS index_size FROM pg_indexes WHERE schemaname='public' AND tablename='monitoring_events' ORDER BY index_bytes DESC NULLS LAST`)
  const statistics = await client.query(`SELECT relname, n_live_tup, n_dead_tup, n_mod_since_analyze, last_vacuum, last_autovacuum, last_analyze, last_autoanalyze FROM pg_stat_user_tables WHERE schemaname='public' AND relname='monitoring_events'`)
  const triggers = await client.query(`SELECT tgname AS trigger_name, pg_get_triggerdef(t.oid) AS trigger_definition FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='monitoring_events' AND NOT t.tgisinternal`)
  const limits = await client.query(`SHOW max_connections`)
  const activity = await client.query(`SELECT count(*)::int AS active_connections FROM pg_stat_activity WHERE datname=current_database()`)

  if (String(server.rows[0].backup_privilege).toLowerCase() !== 'true') {
    throw new Error(`Backup role ${server.rows[0].role_name} lacks superuser or pg_read_all_data read privileges.`)
  }

  const report = {
    checkedAt: new Date().toISOString(),
    identity: { ...identity, login: identity.derivedRole },
    connectionModes: directConnection,
    server: server.rows[0],
    monitoringEvents: {
      rowCount: Number(rowCount.rows[0].row_count),
      ...relationSize.rows[0],
      ...metadataSize.rows[0],
      oldestNewest: oldestNewest.rows[0],
      largestMetadata: largestMetadata.rows,
      indexes: indexes.rows,
      statistics: statistics.rows[0] ?? null,
      triggers: triggers.rows,
    },
    connectionLimits: {
      maxConnections: Number(limits.rows[0].max_connections),
      activeConnections: activity.rows[0].active_connections,
    },
  }

  const outputDirectory = argument('--output-dir') || path.join(process.env.USERPROFILE || process.cwd(), 'Documents', 'MarketHub-Backups')
  await fs.mkdir(outputDirectory, { recursive: true })
  const outputPath = path.join(outputDirectory, `postgres-diagnostics-${new Date().toISOString().replace(/[:.]/g,'-')}.json`)
  await fs.writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  process.stdout.write(JSON.stringify(report, null, 2) + '\n')
  process.stdout.write(`Diagnostic report written to ${outputPath}\n`)
} finally {
  await client.end().catch(() => {})
}
