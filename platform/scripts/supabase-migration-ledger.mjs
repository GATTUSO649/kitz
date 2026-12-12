import { spawn, spawnSync } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { mkdtemp, rm, chmod, writeFile, mkdir } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

export function isPlaceholderSupabaseHost(hostname) {
  const host = String(hostname ?? '').trim().toLowerCase()
  if (!host) return true
  return /(?:^|[_.-])(?:your|example|placeholder|replace|changeme)(?:[_.-]|$)|your_pooler_host|localhost|127\.0\.0\.1|\[|\]|<|>|\$\{|\{/.test(host)
}

export function classifySupabaseHost(hostname) {
  const host = String(hostname ?? '').trim().toLowerCase()
  if (/^[a-z0-9-]+\.pooler\.supabase\.com$/.test(host)) return { kind: 'pooler', host }
  const direct = /^db\.([a-z0-9-]+)\.supabase\.co$/.exec(host)
  if (direct) return { kind: 'direct', projectRef: direct[1], host }
  return { kind: 'external', host }
}

export function normalizeSupabaseCaPem(value) {
  if (typeof value !== 'string') return null
  const pem = value.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\r\n/g, '\n').trim()
  return pem || null
}

export function validateSupabaseCaPem(value) {
  const pem = normalizeSupabaseCaPem(value)
  if (!pem || !pem.includes('-----BEGIN CERTIFICATE-----') || !pem.includes('-----END CERTIFICATE-----')) {
    throw new Error('MARKETPLACE_DATABASE_CA must contain a valid PEM X.509 certificate.')
  }
  let certificate
  try {
    certificate = new X509Certificate(pem)
  } catch {
    throw new Error('MARKETPLACE_DATABASE_CA is not a valid X.509 PEM certificate.')
  }
  if (!certificate.ca) throw new Error('MARKETPLACE_DATABASE_CA must contain a CA certificate.')
  const now = Date.now()
  if (Date.parse(certificate.validFrom) > now || Date.parse(certificate.validTo) < now) {
    throw new Error('MARKETPLACE_DATABASE_CA is outside its validity period.')
  }
  return pem
}

export function supabaseCaWindowsAclArgs(directory, sid) {
  if (!/^S-1-[0-9]+(?:-[0-9]+)+$/.test(String(sid))) throw new Error('Could not determine a valid Windows user SID.')
  return [directory, '/inheritance:r', '/grant:r', `*${sid}:(OI)(CI)F`]
}

export async function createSupabaseCaTempFile(caPem, { tmpRoot = os.tmpdir(), platform = process.platform, run = (command, args) => spawnSync(command, args, { encoding: 'utf8', windowsHide: true }) } = {}) {
  const pem = validateSupabaseCaPem(caPem)
  await mkdir(tmpRoot, { recursive: true })
  const directory = await mkdtemp(path.join(tmpRoot, 'markethub-preflight-ca-'))
  if (platform === 'win32') {
    const identity = run('whoami.exe', ['/user', '/fo', 'csv', '/nh'])
    const sid = /\bS-1-[0-9]+(?:-[0-9]+)+\b/.exec(`${identity.stdout ?? ''} ${identity.stderr ?? ''}`)?.[0]
    if (identity.status !== 0 || !sid) {
      await rm(directory, { recursive: true, force: true }).catch(() => {})
      throw new Error('Could not restrict the temporary CA directory to the current Windows user.')
    }
    const acl = run('icacls.exe', supabaseCaWindowsAclArgs(directory, sid))
    if (acl.status !== 0) {
      await rm(directory, { recursive: true, force: true }).catch(() => {})
      throw new Error('Could not restrict the temporary CA directory with Windows ACLs.')
    }
  } else {
    await chmod(directory, 0o700)
  }
  const caPath = path.join(directory, 'supabase-ca.pem')
  await writeFile(caPath, pem, { encoding: 'utf8', mode: platform === 'win32' ? undefined : 0o600, flag: 'wx' })
  if (platform !== 'win32') await chmod(caPath, 0o600)
  return {
    directory,
    caPath,
    async cleanup() {
      await rm(directory, { recursive: true, force: true })
    },
  }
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
  if (isPlaceholderSupabaseHost(host)) {
    throw new Error('MARKETHUB_PREFLIGHT_DATABASE_URL contains a placeholder host. Replace it with the owner-approved Supabase pooler or direct database host.')
  }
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
  if (/tls error|does not support ssl|sslmode=disable|SSL connection|self signed certificate|certificate signed by unknown authority|X509/i.test(text)) {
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
  caPem,
  logPath,
}) {
  const remoteUrl = buildSupabaseRemoteUrl(url, { projectReference, expectedRole, expectedHost })
  const caValue = caPem ?? process.env.MARKETPLACE_DATABASE_CA
  if (!caValue) throw new Error('MARKETPLACE_DATABASE_CA is required for verified Supabase TLS preflight.')
  const caTemp = await createSupabaseCaTempFile(caValue)
  const parsedRemoteUrl = new URL(remoteUrl)
  parsedRemoteUrl.searchParams.set('sslmode', 'verify-full')
  parsedRemoteUrl.searchParams.set('sslrootcert', caTemp.caPath)
  const args = ['--yes', 'supabase@3.0.0', 'migration', 'list', `--remote=${parsedRemoteUrl.toString()}`]
  const childEnv = {
    ...process.env,
    PGSSLMODE: 'verify-full',
    PGSSLROOTCERT: caTemp.caPath,
  }
  let childRef = null
  const forwardSignal = (signal) => {
    if (childRef && !childRef.killed) childRef.kill(signal)
  }
  process.once('SIGINT', forwardSignal)
  process.once('SIGTERM', forwardSignal)
  try {
  return await new Promise((resolve) => {
    const child = spawn('npx', args, { stdio: ['ignore', 'pipe', 'pipe'], env: childEnv, windowsHide: true })
    childRef = child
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
      await caTemp.cleanup()
      resolve({ exitCode: exitCode ?? 1, signal: signal ?? null, output, failure })
    })
  })
  } finally {
    process.removeListener('SIGINT', forwardSignal)
    process.removeListener('SIGTERM', forwardSignal)
    await caTemp.cleanup().catch(() => {})
  }
}

const args = process.argv.slice(2)
const valueAfter = (name) => {
  const index = args.indexOf(name)
  return index >= 0 ? args[index + 1] : undefined
}

if (process.argv[1]?.endsWith('supabase-migration-ledger.mjs')) {
  const urlEnvName = valueAfter('--url-env') || 'MARKETHUB_PREFLIGHT_DATABASE_URL'
  const url = process.env[urlEnvName]?.trim()
  const caPem = process.env.MARKETPLACE_DATABASE_CA
  const projectReference = valueAfter('--project-ref') || process.env.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF
  const expectedRole = valueAfter('--role')
  const expectedHost = valueAfter('--host') || process.env.MARKETPLACE_DATABASE_HOST
  const logPath = valueAfter('--log')
  if (!url) {
    process.stderr.write(`${urlEnvName} is not configured.\n`)
    process.exitCode = 1
  } else {
    const result = await runSupabaseMigrationLedger({ url, projectReference, expectedRole, expectedHost, caPem, logPath })
    process.stdout.write(result.output)
    process.exitCode = result.exitCode ?? 1
  }
}
