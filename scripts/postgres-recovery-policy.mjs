export const SUPABASE_MANAGED_SCHEMAS = Object.freeze([
  'auth',
  'extensions',
  'graphql',
  'graphql_public',
  'pgbouncer',
  'realtime',
  'storage',
  'supabase_migrations',
  'vault',
])

export const SUPABASE_MANAGED_FUNCTION_NAMES = Object.freeze([
  'rls_auto_enable',
  'grant_pg_cron_access',
  'grant_pg_net_access',
  'pgrst_ddl_watch',
  'pgrst_drop_watch',
  'set_graphql_placeholder',
])

export const RECOGNIZED_ARCHIVE_SCHEMAS = Object.freeze([
  'public',
  'marketplace',
  'drizzle',
  'pg_catalog',
  'information_schema',
  'pg_toast',
  ...SUPABASE_MANAGED_SCHEMAS,
])

export function isSupabaseManagedFunctionSignature(signature) {
  const text = String(signature ?? '').toLowerCase()
  return SUPABASE_MANAGED_FUNCTION_NAMES.some((name) => text.includes(name))
}

export function isRestoreRequiredSupabaseHelper(signature) {
  return /^(?:public\.)?rls_auto_enable\(\)$/i.test(String(signature ?? '').trim())
}

export function classifyArchiveSchemas(schemaNames) {
  const unique = [...new Set((schemaNames ?? []).map((name) => String(name).trim()).filter(Boolean))]
  const managedSet = new Set(SUPABASE_MANAGED_SCHEMAS)
  const applicationSchemas = unique.filter((name) => name === 'public' || name === 'marketplace')
  const supabaseManagedSchemas = unique.filter((name) => managedSet.has(name))
  const otherSchemas = unique.filter((name) => !applicationSchemas.includes(name) && !supabaseManagedSchemas.includes(name))
  return { applicationSchemas, supabaseManagedSchemas, otherSchemas }
}

export function buildPgDumpArguments(backupMode, applicationSchemas = ['public', 'marketplace']) {
  const mode = String(backupMode ?? 'application-only').trim()
  if (!['application-only', 'full-database'].includes(mode)) {
    throw new Error(`Unsupported backup mode ${mode}. Use application-only or full-database.`)
  }
  const args = ['--format=custom', '--no-owner', '--no-acl', '--verbose', '--lock-wait-timeout=60000']
  if (mode === 'application-only') {
    const required = ['public', 'marketplace']
    const selected = [...new Set([...required, ...applicationSchemas].filter((schema) => required.includes(schema)))]
    if (selected.length !== required.length) throw new Error('Application-only backup requires public and marketplace schemas.')
    for (const schema of selected) args.push(`--schema=${schema}`)
  }
  return args
}

export function parseArchiveSchemaEntries(listing) {
  const schemaNames = new Set()
  for (const rawLine of String(listing ?? '').split(/\r?\n/)) {
    const match = /^\d+;\s+2615\s+\d+\s+SCHEMA\s+-\s+([^\s]+)/.exec(rawLine.trim())
      ?? /^\d+;.*\bSCHEMA\s+-\s+([^\s]+)/.exec(rawLine.trim())
    if (match) schemaNames.add(match[1])
  }
  return [...schemaNames].sort()
}

export function validateArchiveSchemaPolicy(listing, applicationSchemas = ['public', 'marketplace']) {
  const schemaNames = parseArchiveSchemaEntries(listing)
  const recognized = new Set(RECOGNIZED_ARCHIVE_SCHEMAS)
  const unexpected = schemaNames.filter((name) => !recognized.has(name))
  if (unexpected.length) throw new Error(`Archive contains unexpected schema entries: ${unexpected.join(', ')}.`)
  const classified = classifyArchiveSchemas(schemaNames)
  for (const required of applicationSchemas) {
    if (!classified.applicationSchemas.includes(required) && !String(listing ?? '').includes(`TABLE DATA ${required} `) && !String(listing ?? '').includes(`TABLE ${required} `)) {
      throw new Error(`Archive does not represent required application schema ${required}.`)
    }
  }
  return { schemaNames, ...classified }
}

export function buildSelectiveRestoreList(listing, {
  applicationSchemas = ['public', 'marketplace'],
  applicationFunctions = [],
} = {}) {
  const schemaPolicy = validateArchiveSchemaPolicy(listing, applicationSchemas)
  const appSet = new Set(applicationSchemas)
  const functionSet = new Set(applicationFunctions.map((value) => String(value)))
  const lines = []

  for (const rawLine of String(listing ?? '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!/^\d+;/.test(line)) continue
    const bodyMatch = /^\d+;\s+(.*)$/s.exec(line)
    const body = bodyMatch?.[1] ?? ''

    if (/\bSCHEMA\s+-\s+marketplace\b/.test(body)) {
      lines.push(line)
      continue
    }

    if (/\bSCHEMA\b/.test(body)) continue

    if (/\bFUNCTION\s+/.test(body)) {
      if (functionSet.size && [...functionSet].some((signature) => {
        const requiredRlsHelper = isRestoreRequiredSupabaseHelper(signature)
        const signatureMatches = body.includes(signature)
          || (requiredRlsHelper && /\bFUNCTION\s+public\s+rls_auto_enable\s*\(\s*\)/i.test(body))
        return signatureMatches && (!isSupabaseManagedFunctionSignature(signature) || requiredRlsHelper)
      })) lines.push(line)
      continue
    }

    const hasAppSchema = [...appSet].some((schema) => {
      const escaped = schema.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return new RegExp(`(?:^|\\s)${escaped}(?:\\s|$)`).test(body)
    })
    if (!hasAppSchema) continue

    if (/\b(?:TABLE DATA|TABLE|SEQUENCE SET|SEQUENCE|DEFAULT|CONSTRAINT|FK CONSTRAINT|CHECK CONSTRAINT|INDEX|TRIGGER|RULE|POLICY|COMMENT)\b/.test(body)) {
      lines.push(line)
    }
  }

  if (!lines.some((line) => /\bTABLE DATA\s+public\s+monitoring_events\b/.test(line))) {
    throw new Error('Selective restore allowlist is missing public.monitoring_events TABLE DATA.')
  }

  return {
    listText: `${lines.join('\n')}\n`,
    includedEntryCount: lines.length,
    schemaPolicy,
  }
}

export function validateRestoreTargetIdentity({
  sourceProjectRef,
  restoreProjectRef,
  ownerConfirmedRestoreProjectRef,
  sourceHost,
  restoreHost,
  ownerConfirmedRestoreHost,
  restoreDatabase,
}) {
  const sourceProject = String(sourceProjectRef ?? '').trim().toLowerCase()
  const targetProject = String(restoreProjectRef ?? '').trim().toLowerCase()
  const confirmedProject = String(ownerConfirmedRestoreProjectRef ?? '').trim().toLowerCase()
  const source = String(sourceHost ?? '').trim().toLowerCase()
  const target = String(restoreHost ?? '').trim().toLowerCase()
  const confirmedHost = String(ownerConfirmedRestoreHost ?? '').trim().toLowerCase()

  if (!sourceProject || !targetProject) throw new Error('Production and restore Supabase project references are required.')
  if (!confirmedProject) throw new Error('MARKETPLACE_OWNER_CONFIRMED_RESTORE_PROJECT_REF is required.')
  if (confirmedProject !== targetProject) throw new Error('Restore project differs from the owner-confirmed restore project reference.')
  if (sourceProject === targetProject) throw new Error('Restore target must use a different Supabase project from production.')
  if (!source || !target) throw new Error('Production and restore hosts are required.')
  if (!confirmedHost) throw new Error('MARKETPLACE_OWNER_CONFIRMED_RESTORE_DATABASE_HOST is required.')
  if (confirmedHost !== target) throw new Error('Restore host differs from the owner-confirmed restore database host.')
  if (source === target) throw new Error('Restore host must differ from the production host.')
  if (!String(restoreDatabase ?? '').trim()) throw new Error('Restore database identity is required.')
  return true
}

export function resolveRestoreConnectionTarget({ restoreUrl, confirmedRestoreHost, poolerHost }) {
  if (!(restoreUrl instanceof URL)) throw new Error('Restore URL is required.')
  const directHost = restoreUrl.hostname.toLowerCase()
  const expectedDirectHost = String(confirmedRestoreHost ?? '').trim().toLowerCase()
  if (expectedDirectHost && directHost !== expectedDirectHost) throw new Error('Restore URL host differs from the owner-confirmed direct host.')

  const projectRef = /^db\.([a-z0-9-]+)\.supabase\.co$/i.exec(directHost)?.[1]
    || /^[a-z_][a-z0-9_]*\.([a-z0-9-]+)$/i.exec(decodeURIComponent(restoreUrl.username))?.[1]
  if (!projectRef) throw new Error('Restore URL project reference could not be resolved.')

  const pooler = String(poolerHost ?? '').trim().toLowerCase()
  if (!pooler) {
    if (!directHost.endsWith('.pooler.supabase.com')) throw new Error('Direct restore hosts are unreachable in GitHub runners; configure an approved restore pooler host.')
    return { connectionUrl: restoreUrl, connectionHost: directHost, connectionUsername: decodeURIComponent(restoreUrl.username), projectRef }
  }
  if (!/^([a-z0-9-]+\.)?pooler\.supabase\.com$/i.test(pooler)) throw new Error('MARKETPLACE_RESTORE_POOLER_HOST is not a Supabase pooler host.')

  const connectionUrl = new URL(restoreUrl.toString())
  connectionUrl.hostname = pooler
  const username = decodeURIComponent(connectionUrl.username)
  const poolerUsername = username.includes('.') ? username : `postgres.${projectRef}`
  connectionUrl.username = poolerUsername
  return { connectionUrl, connectionHost: pooler, connectionUsername: poolerUsername, projectRef }
}

export function validateRestoreTargetHasNoApplicationTables(existingApplicationTables) {
  const existing = [...new Set((existingApplicationTables ?? []).map((table) => String(table).trim()).filter(Boolean))]
  if (existing.length) throw new Error(`Refusing restore because isolated target already contain application tables: ${existing.join(', ')}.`)
  return true
}

export function validateArchiveSha256(actualSha256, manifestSha256, explicitSha256) {
  const actual = String(actualSha256 ?? '').trim().toLowerCase()
  const expected = String(explicitSha256 ?? manifestSha256 ?? '').trim().toLowerCase()
  if (!actual || !/^[a-f0-9]{64}$/i.test(actual)) {
    throw new Error('Calculated archive SHA-256 is invalid.')
  }
  if (!expected) throw new Error('Backup manifest or --expected-sha256 is required for restore verification.')
  if (!/^[a-f0-9]{64}$/i.test(expected)) throw new Error('Expected archive SHA-256 is invalid.')
  if (actual !== expected) throw new Error('Archive SHA-256 does not match the backup manifest.')
  return actual
}
