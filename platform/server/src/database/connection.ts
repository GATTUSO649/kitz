import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { X509Certificate } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Pool } from 'pg'
import { safeDatabaseError } from './diagnostics.js'
import * as schema from './schema.js'

export function normalizeMarketplaceCa(value: string | undefined) {
  if (!value) return undefined
  const pem = value.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n').trim()
  return pem || undefined
}

function marketplaceUrlTarget(value: string): string {
  const url = new URL(value)
  const database = decodeURIComponent(url.pathname.replace(/^\/+/, ''))
  const directProject = /^db\.([a-z0-9-]+)\.supabase\.co$/i.exec(url.hostname)?.[1]
  const login = decodeURIComponent(url.username)
  const pooledProject = /^[a-z_][a-z0-9_]*\.([a-z0-9-]+)$/i.exec(login)?.[1]
  const project = directProject ?? pooledProject
  return `${project ? `supabase:${project.toLowerCase()}` : `${url.hostname.toLowerCase()}:${url.port || '5432'}`}/${database}`
}

function marketplaceRoleFromUrl(url: URL) {
  const login = decodeURIComponent(url.username)
  return url.hostname.toLowerCase().endsWith('.pooler.supabase.com') ? login.split('.')[0] : login
}

export function marketplacePostgresSslOptions(env: NodeJS.ProcessEnv = process.env) {
  const caContents = normalizeMarketplaceCa(env.MARKETPLACE_DATABASE_CA ?? env.SUPABASE_CA_CERT)
  let ca = caContents
  const caFile = env.MARKETPLACE_DATABASE_CA_FILE ?? env.SUPABASE_CA_CERT_FILE
  if (!ca && caFile) {
    try {
      ca = normalizeMarketplaceCa(readFileSync(resolve(caFile), 'utf8'))
    } catch {
      throw new Error('MarketHub MARKETPLACE_DATABASE_URL: MARKETPLACE_DATABASE_CA_FILE could not be read.')
    }
  }
  if (env.NODE_ENV === 'production' && !ca) {
    throw new Error('MarketHub MARKETPLACE_DATABASE_URL: set MARKETPLACE_DATABASE_CA or MARKETPLACE_DATABASE_CA_FILE to the MarketHub Supabase CA certificate.')
  }
  if (ca) {
    let certificate: X509Certificate
    try {
      certificate = new X509Certificate(ca)
    } catch {
      throw new Error('MarketHub MARKETPLACE_DATABASE_URL: configured CA is not a valid X.509 certificate.')
    }
    if (!certificate.ca) throw new Error('MarketHub MARKETPLACE_DATABASE_URL: configured certificate is not a CA certificate.')
    if (Date.parse(certificate.validFrom) > Date.now() || Date.parse(certificate.validTo) < Date.now()) {
      throw new Error('MarketHub MARKETPLACE_DATABASE_URL: configured CA certificate is outside its validity period.')
    }
  }
  return {
    ...(ca ? { ca } : {}),
    rejectUnauthorized: true,
  }
}

export function getMarketplaceDatabaseConfig(env: NodeJS.ProcessEnv = process.env) {
  const sharedCustomerUrl = env.DATABASE_URL?.trim()
  const dedicatedMarketplaceUrl = env.MARKETPLACE_DATABASE_URL?.trim()
  if (sharedCustomerUrl && dedicatedMarketplaceUrl) {
    let sharedUrl: URL
    let dedicatedUrl: URL
    try {
      sharedUrl = new URL(sharedCustomerUrl)
      dedicatedUrl = new URL(dedicatedMarketplaceUrl)
    } catch {
      throw new Error('DATABASE_URL and MARKETPLACE_DATABASE_URL must be valid PostgreSQL connection URLs.')
    }
    if (marketplaceUrlTarget(sharedCustomerUrl) !== marketplaceUrlTarget(dedicatedMarketplaceUrl)) {
      throw new Error('DATABASE_URL and MARKETPLACE_DATABASE_URL must target the same customer database.')
    }
    if (decodeURIComponent(sharedUrl.username) !== decodeURIComponent(dedicatedUrl.username)) {
      throw new Error('DATABASE_URL and MARKETPLACE_DATABASE_URL must use the same approved runtime database login.')
    }
  }
  let connectionString = sharedCustomerUrl ?? dedicatedMarketplaceUrl
  if (!connectionString) {
    if (env.NODE_ENV === 'production') throw new Error('DATABASE_URL is required in production (MARKETPLACE_DATABASE_URL is a transition fallback).')
    return null
  }

  let connectionUrl: URL
  try {
    connectionUrl = new URL(connectionString)
  } catch {
    throw new Error('MARKETPLACE_DATABASE_URL must be a valid PostgreSQL connection URL.')
  }
  if (env.NODE_ENV === 'production' && connectionUrl.hostname.toLowerCase().endsWith('.pooler.supabase.com') && connectionUrl.port === '5432') {
    connectionUrl.port = '6543'
    connectionString = connectionUrl.toString()
  }
  const actualDatabaseName = decodeURIComponent(connectionUrl.pathname.replace(/^\/+/, ''))
  const expectedDatabaseName = env.MARKETPLACE_DATABASE_NAME || actualDatabaseName
  const expectedHost = (env.MARKETPLACE_DATABASE_HOST || connectionUrl.hostname).toLowerCase()
  const expectedUser = env.MARKETPLACE_DATABASE_USER || decodeURIComponent(connectionUrl.username)
  const expectedRole = env.MARKETPLACE_DATABASE_ROLE
  const actualRole = marketplaceRoleFromUrl(connectionUrl)
  const isSupabaseHost = connectionUrl.hostname.toLowerCase().endsWith('.supabase.co') || connectionUrl.hostname.toLowerCase().endsWith('.pooler.supabase.com')
  if (!['postgres:', 'postgresql:'].includes(connectionUrl.protocol)) {
    throw new Error('MARKETPLACE_DATABASE_URL must use the PostgreSQL protocol.')
  }
  if (!expectedDatabaseName || actualDatabaseName !== expectedDatabaseName) {
    throw new Error('MARKETPLACE_DATABASE_NAME must match the database name in MARKETPLACE_DATABASE_URL.')
  }
  if (!expectedHost || connectionUrl.hostname.toLowerCase() !== expectedHost) {
    throw new Error('MARKETPLACE_DATABASE_HOST must exactly match the host in MARKETPLACE_DATABASE_URL.')
  }
  if (env.NODE_ENV === 'production' && !isSupabaseHost) {
    throw new Error('Production MARKETPLACE_DATABASE_HOST must be a Supabase PostgreSQL endpoint.')
  }
  if (!expectedUser || decodeURIComponent(connectionUrl.username) !== expectedUser) {
    throw new Error('MARKETPLACE_DATABASE_USER must exactly match the user in MARKETPLACE_DATABASE_URL.')
  }
  if (env.MARKETPLACE_DATABASE_SCHEMA !== 'marketplace') {
    throw new Error('MARKETPLACE_DATABASE_SCHEMA must be marketplace.')
  }
  if (isSupabaseHost && actualRole === 'postgres') {
    throw new Error('Customer Supabase connections must not use the elevated postgres role.')
  }
  if (env.NODE_ENV === 'production' && (!expectedRole || actualRole !== expectedRole)) {
    throw new Error('Production customer database must use the configured least-privilege MARKETPLACE_DATABASE_ROLE; postgres is not allowed.')
  }

  const ssl = marketplacePostgresSslOptions(env)
  return {
    connectionString,
    ssl: env.NODE_ENV === 'production' || isSupabaseHost || env.MARKETPLACE_DATABASE_CA || env.MARKETPLACE_DATABASE_CA_FILE || env.SUPABASE_CA_CERT || env.SUPABASE_CA_CERT_FILE ? ssl : undefined,
  }
}

function createPool() {
  let config: ReturnType<typeof getMarketplaceDatabaseConfig>
  try {
    config = getMarketplaceDatabaseConfig()
  } catch (error) {
    console.error('MarketHub startup database diagnostic', {
      databaseUrlConfigured: Boolean(process.env.MARKETPLACE_DATABASE_URL || process.env.DATABASE_URL),
      configuredDatabaseName: process.env.MARKETPLACE_DATABASE_NAME ?? null,
      configuredSchema: process.env.MARKETPLACE_DATABASE_SCHEMA ?? null,
      connectionPool: { configured: false, total: 0, idle: 0, waiting: 0 },
      databaseConnected: false,
      configurationValid: false,
      configurationError: error instanceof Error ? error.message : 'Marketplace database configuration validation failed.',
    })
    throw error
  }
  if (!config) return null
  return new Pool({
    connectionString: config.connectionString,
    max: 2,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    ...(config.ssl ? { ssl: config.ssl } : {}),
  })
}

export const pool = createPool()
export function marketplaceDatabaseConnectionState() {
  return {
    configured: Boolean(pool),
    total: pool?.totalCount ?? 0,
    idle: pool?.idleCount ?? 0,
    waiting: pool?.waitingCount ?? 0,
  }
}

export async function marketplaceDatabaseStartupDiagnostic(databaseClient: Pick<Pool, 'query'> | null = pool, env: NodeJS.ProcessEnv = process.env) {
  const diagnostic = {
    databaseUrlConfigured: Boolean(env.MARKETPLACE_DATABASE_URL || env.DATABASE_URL),
    configuredDatabaseName: env.MARKETPLACE_DATABASE_NAME ?? null,
    configuredSchema: env.MARKETPLACE_DATABASE_SCHEMA ?? null,
    connectionPool: marketplaceDatabaseConnectionState(),
  }
  if (!databaseClient) return { ...diagnostic, databaseConnected: false, actualDatabaseName: null, databaseError: null }

  try {
    const result = await databaseClient.query('SELECT current_database() AS database_name')
    const actualDatabaseName = result.rows[0]?.database_name
    return {
      ...diagnostic,
      connectionPool: marketplaceDatabaseConnectionState(),
      databaseConnected: true,
      actualDatabaseName: typeof actualDatabaseName === 'string' ? actualDatabaseName : null,
      databaseError: null,
    }
  } catch (error) {
    return {
      ...diagnostic,
      connectionPool: marketplaceDatabaseConnectionState(),
      databaseConnected: false,
      actualDatabaseName: null,
      databaseError: safeDatabaseError(error, env) ?? { name: 'DatabaseError', message: 'PostgreSQL startup connection probe failed.', code: undefined, failureKind: 'database_error' as const },
    }
  }
}

pool?.on('error', (error) => {
  console.error('MarketHub PostgreSQL pool error', {
    operation: 'postgres_pool_idle_client',
    databaseError: safeDatabaseError(error),
    databaseConnection: marketplaceDatabaseConnectionState(),
  })
})

export const marketplaceDb: NodePgDatabase<typeof schema> | null = pool ? drizzle(pool, { schema }) : null
export const database = marketplaceDb