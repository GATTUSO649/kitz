import { spawn } from 'node:child_process'
import { writeFile } from 'node:fs/promises'

export function classifySupabaseHost(hostname) {
  const host = String(hostname ?? '').trim().toLowerCase()
  if (/^[a-z0-9-]+\.pooler\.supabase\.com$/.test(host)) return { kind: 'pooler', host }
  const direct = /^db\.([a-z0-9-]+)\.supabase\.co$/.exec(host)
  if (direct) return { kind: 'direct', projectRef: direct[1], host }
  return { kind: 'external', host }
}

export function sanitizeSupabaseLedgerOutput(value, secretValues = []) {
  let output = String(value ?? '')
  for (const secret of secretValues.filter((item) => typeof item === 'string' && item.length > 0)) {
    output = output.split(secret).join('[REDACTED]')
  }
  return output
    .replace(/postgres(?:ql)?:\/\/[^\s"'<>]+/gi, '[REDACTED DATABASE URL]')
    .replace(/\b(?:password|pass)\s*[=:]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .replace(/\b(?:Bearer\s+)?(?:sbp|eyJ)[A-Za-z0-9._-]{20,}/g, '[REDACTED TOKEN]')
}

export function buildSupabaseRemoteUrl(rawUrl, {
  projectReference,
  expectedRole,
  expectedHost,
} = {}) {
  let parsed
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new Error('Supabase migration URL is not a valid PostgreSQL URL.')
  }
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) throw new Error('Supabase migration URL must use PostgreSQL.')
  if (!parsed.password) throw new Error('Supabase migration URL must include a password; it must not be supplied on the command line.')
  if (decodeURIComponent(parsed.pathname.replace(/^\/+/, '') || 'postgres') !== 'postgres') throw new Error('Supabase migration URL must target the postgres database.')

  const username = decodeURIComponent(parsed.username)
  const host = parsed.hostname.toLowerCase()
  const poolerMatch = /^([a-z_][a-z0-9_]*)\.([a-z0-9-]+)$/i.exec(username)
  const hostClassification = classifySupabaseHost(host)
  const poolerHostMatch = hostClassification.kind === 'pooler'
  const directHostMatch = hostClassification.kind === 'direct' ? hostClassification : null
  const directUserMatch = /^([a-z_][a-z0-9_]*)(?:\.([a-z0-9-]+))?$/i.exec(username)

  if (!poolerHostMatch && !directHostMatch) {
    throw new Error(`Supabase migration URL host is not a supported Supabase pooler or direct host: ${host}.`)
  }

  const role = poolerHostMatch ? poolerMatch?.[1] : directUserMatch?.[1]
  const usernameProject = poolerHostMatch ? poolerMatch?.[2] : directUserMatch?.[2] ?? null
  const project = (directHostMatch?.projectRef ?? usernameProject)?.toLowerCase() ?? null

  if (expectedRole && role !== expectedRole) throw new Error(`Supabase migration URL uses role ${role}; expected ${expectedRole}.`)
  if (projectReference) {
    const confirmed = String(projectReference).trim().toLowerCase()
    if (!confirmed || project !== confirmed) throw new Error('Supabase migration URL project does not match the owner-confirmed project reference.')
  }
  if (Number(parsed.port || '5432') !== 5432) throw new Error('Supabase migration URL must use PostgreSQL port 5432.')
  if (poolerHostMatch && !poolerMatch) {
    throw new Error('Pooler usernames must identify markethub_preflight plus the project reference.')
  }
  if (directHostMatch && usernameProject && directHostMatch.projectRef.toLowerCase() !== usernameProject.toLowerCase()) {
    throw new Error('Direct database username project does not match the direct host project reference.')
  }
  if (usernameProject && projectReference && usernameProject.toLowerCase() !== String(projectReference).trim().toLowerCase()) {
    throw new Error('Supabase migration URL project does not match the owner-confirmed project reference.')
  }
  if (!expectedHost) throw new Error('MARKETPLACE_DATABASE_HOST is required for Supabase migration ledger validation.')
  if (host !== String(expectedHost).trim().toLowerCase()) {
    throw new Error('Supabase migration URL host does not match the owner-confirmed database host.')
  }

  const sslMode = parsed.searchParams.get('sslmode')
  if (sslMode && sslMode.toLowerCase() !== 'verify-full') {
    throw new Error('Supabase migration URL must use sslmode=verify-full.')
  }
  if (!sslMode) parsed.searchParams.set('sslmode', 'verify-full')
  return parsed.toString()
}

export function migrationLedgerParseFailure(output) {
  const text = String(output ?? '')
  if (/unknown flag.*db-url|--db-url.*deprecated|unknown option.*db-url/i.test(text)) {
    return 'Supabase CLI rejected --db-url; use --remote=<database URL>.'
  }
  if (/tls error|does not support ssl|sslmode=disable|SSL connection/i.test(text)) {
    return 'Supabase migration ledger TLS verification failed. Use a verified Supabase URL with sslmode=verify-full.'
  }
  if (/password authentication failed|DbConnectError|failed to connect|PGRST|authentication failed/i.test(text)) {
    return 'Supabase migration ledger database connection or authentication failed.'
  }
  return null
}

export async function runSupabaseMigrationLedger({
  url,
  projectReference,
  expectedRole,
  expectedHost,
  logPath,
}) {
  const remoteUrl = buildSupabaseRemoteUrl(url, { projectReference, expectedRole, expectedHost })
  const args = ['--yes', 'supabase@3.0.0', 'migration', 'list', `--remote=${remoteUrl}`]
  return await new Promise((resolve) => {
    const child = spawn('npx', args, { stdio: ['ignore', 'pipe', 'pipe'], env: process.env, windowsHide: true })
    const stdout = []
    const stderr = []
    child.stdout.on('data', (chunk) => stdout.push(chunk))
    child.stderr.on('data', (chunk) => stderr.push(chunk))
    child.on('error', (error) => {
      resolve({ exitCode: 1, signal: null, output: sanitizeSupabaseLedgerOutput(error.message, [url]) })
    })
    child.on('close', async (exitCode, signal) => {
      const combinedRaw = `${Buffer.concat(stdout).toString('utf8')}${Buffer.concat(stderr).toString('utf8')}`
      const sanitized = sanitizeSupabaseLedgerOutput(combinedRaw, [url])
      const failure = exitCode === 0 ? null : migrationLedgerParseFailure(sanitized)
      const output = failure ? `${sanitized}\n${failure}\n` : sanitized
      if (logPath) await writeFile(logPath, output, 'utf8')
      resolve({ exitCode: exitCode ?? 1, signal: signal ?? null, output, failure })
    })
  })
}

const args = process.argv.slice(2)
const valueAfter = (name) => {
  const index = args.indexOf(name)
  return index >= 0 ? args[index + 1] : undefined
}

if (process.argv[1]?.endsWith('supabase-migration-ledger.mjs')) {
  const urlEnvName = valueAfter('--url-env') || 'MARKETHUB_PREFLIGHT_DATABASE_URL'
  const url = process.env[urlEnvName]?.trim()
  const projectReference = valueAfter('--project-ref') || process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF
  const expectedRole = valueAfter('--role')
  const expectedHost = valueAfter('--host') || process.env.MARKETPLACE_DATABASE_HOST
  const logPath = valueAfter('--log')
  if (!url) {
    process.stderr.write(`${urlEnvName} is not configured.\n`)
    process.exitCode = 1
  } else {
    const result = await runSupabaseMigrationLedger({ url, projectReference, expectedRole, expectedHost, logPath })
    process.stdout.write(result.output)
    process.exitCode = result.exitCode ?? 1
  }
}
