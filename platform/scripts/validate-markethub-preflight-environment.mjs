import { createHash, createPublicKey, X509Certificate } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const productionProject = 'qpfrobbaqblamgrbhjup'
const productionHost = 'aws-0-eu-west-1.pooler.supabase.com'

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function addCheck(checks, name, status, detail) {
  checks.push({ name, status, detail })
}

function inferProjectReference(url) {
  const direct = /^db\.([a-z0-9-]+)\.supabase\.co$/i.exec(url.hostname)?.[1]
  const pooler = /^[a-z_][a-z0-9_]*\.([a-z0-9-]{20})$/i.exec(decodeURIComponent(url.username))?.[1]
  return (direct ?? pooler ?? '').toLowerCase()
}

export function validatePreflightEnvironment(environment, { target = environment.MARKETHUB_TARGET, now = Date.now() } = {}) {
  const checks = []
  const expectedProject = String(environment.MARKETHUB_OWNER_CONFIRMED_PROJECT_REF ?? '').trim().toLowerCase()
  const configuredProject = String(environment.MARKETHUB_SUPABASE_PROJECT_REF ?? '').trim().toLowerCase()
  const expectedHost = String(environment.MARKETPLACE_DATABASE_HOST ?? '').trim().toLowerCase()
  const stagingProject = String(environment.MARKETHUB_OWNER_CONFIRMED_STAGING_PROJECT_REF ?? '').trim().toLowerCase()
  const productionProjectReference = String(environment.MARKETHUB_OWNER_CONFIRMED_PRODUCTION_PROJECT_REF ?? '').trim().toLowerCase()
  const selectedTarget = String(target ?? '').trim().toLowerCase()
  const selectedProject = selectedTarget === 'production' ? productionProjectReference
    : selectedTarget === 'staging' ? stagingProject : ''
  const expectedPublicFingerprint = String(selectedTarget === 'production'
    ? environment.MARKETHUB_KITZ_PUBLIC_SCHEMA_FINGERPRINT_PRODUCTION ?? ''
    : environment.MARKETHUB_KITZ_PUBLIC_SCHEMA_FINGERPRINT_STAGING ?? '').trim().toLowerCase()

  const projectValid = /^[a-z0-9]{20}$/i.test(expectedProject)
    && configuredProject === expectedProject
    && Boolean(selectedProject)
    && selectedProject === expectedProject
    && /^[a-z0-9]{20}$/i.test(stagingProject)
    && productionProjectReference === productionProject
    && stagingProject !== productionProjectReference
    && (target !== 'production' || expectedProject === productionProject)
  addCheck(checks, 'confirmed Supabase project', projectValid ? 'passed' : expectedProject ? 'failed' : 'not_verified', 'Owner-confirmed and configured project references must match the intended target.')
  const targetSeparationValid = selectedTarget === 'production' || selectedTarget === 'staging'
    ? /^[a-z0-9]{20}$/i.test(stagingProject) && /^[a-z0-9]{20}$/i.test(productionProjectReference) && stagingProject !== productionProjectReference
      && selectedProject === expectedProject
    : false
  addCheck(checks, 'staging and production project separation', targetSeparationValid ? 'passed' : expectedProject ? 'failed' : 'not_verified', 'Staging and production must use distinct owner-confirmed Supabase project references.')
  const publicFingerprintValid = /^[a-f0-9]{64}$/.test(expectedPublicFingerprint)
  addCheck(checks, 'owner-approved Kitz public-schema baseline', publicFingerprintValid ? 'passed' : expectedPublicFingerprint ? 'failed' : 'not_verified', 'A target-specific 64-character SHA-256 baseline must be provided independently of this preflight run.')

  const hostValid = expectedHost.length > 0 && !/placeholder|example|replace|changeme|your_/i.test(expectedHost)
    && (target !== 'production' || expectedHost === productionHost)
  addCheck(checks, 'database host', hostValid ? 'passed' : expectedHost ? 'failed' : 'not_verified', 'Configured host must be the owner-approved Supabase pooler host.')

  const rawUrl = String(environment.MARKETHUB_PREFLIGHT_DATABASE_URL ?? '').trim()
  let url = null
  try { if (rawUrl) url = new URL(rawUrl) } catch {}
  const database = decodeURIComponent(url?.pathname.replace(/^\//, '') ?? '')
  const username = decodeURIComponent(url?.username ?? '')
  const role = url?.hostname.toLowerCase().endsWith('.pooler.supabase.com') ? username.split('.')[0] : username
  const observedProject = url ? inferProjectReference(url) : ''
  const urlValid = Boolean(url)
    && ['postgres:', 'postgresql:'].includes(url.protocol)
    && url.hostname.toLowerCase() === expectedHost
    && database === 'postgres'
    && role === 'markethub_preflight'
    && observedProject === expectedProject
    && !/placeholder|example\.com|your_pooler_host|changeme|replace/i.test(url.hostname)
  addCheck(checks, 'read-only PostgreSQL URL', urlValid ? 'passed' : rawUrl ? 'failed' : 'not_verified', 'URL must target postgres on the confirmed host/project and authenticate as markethub_preflight.')

  const caPem = String(environment.MARKETPLACE_DATABASE_CA ?? '').replaceAll('\\n', '\n').trim()
  let caValid = false
  try {
    const certificate = new X509Certificate(caPem)
    caValid = certificate.ca && Date.parse(certificate.validFrom) <= now && Date.parse(certificate.validTo) > now
  } catch {}
  addCheck(checks, 'TLS CA certificate', caValid ? 'passed' : caPem ? 'failed' : 'not_verified', 'A current X.509 CA certificate is required for hostname-verified TLS.')

  const approvers = String(environment.MARKETHUB_MIGRATION_APPROVER_EMAILS ?? '').split(',').map((email) => email.trim()).filter(Boolean)
  const approversValid = approvers.length > 0 && approvers.every((email) => emailPattern.test(email))
  addCheck(checks, 'migration reviewer allowlist', approversValid ? 'passed' : approvers.length ? 'failed' : 'not_verified', 'At least one valid reviewer email must be configured.')

  let signingKeyValid = false
  try {
    const key = createPublicKey(String(environment.MARKETHUB_APPROVAL_SIGNING_PUBLIC_KEY ?? '').replaceAll('\\n', '\n'))
    signingKeyValid = key.asymmetricKeyType === 'ed25519'
  } catch {}
  addCheck(checks, 'Ed25519 approval verification key', signingKeyValid ? 'passed' : environment.MARKETHUB_APPROVAL_SIGNING_PUBLIC_KEY ? 'failed' : 'not_verified', 'A parseable Ed25519 public key is required; the private signing key must never be supplied to this workflow.')

  const r2Account = String(environment.MARKETHUB_R2_ACCOUNT_ID ?? '').trim()
  const r2Bucket = String(environment.MARKETHUB_R2_BUCKET ?? '').trim()
  const r2Region = String(environment.MARKETHUB_R2_REGION ?? '').trim()
  const r2EndpointRaw = String(environment.MARKETHUB_R2_ENDPOINT ?? '').trim()
  const r2AccessKey = String(environment.MARKETHUB_R2_ACCESS_KEY_ID ?? '').trim()
  const r2SecretKey = String(environment.MARKETHUB_R2_SECRET_ACCESS_KEY ?? '').trim()
  let r2EndpointValid = false
  try {
    const r2Endpoint = new URL(r2EndpointRaw)
    r2EndpointValid = r2Endpoint.protocol === 'https:'
      && r2Endpoint.hostname.endsWith('.r2.cloudflarestorage.com')
      && r2Endpoint.hostname.includes(r2Account.toLowerCase())
      && !r2Endpoint.username && !r2Endpoint.password
  } catch {}
  const r2Configured = /^[a-z0-9-]{1,64}$/i.test(r2Account)
    && r2Bucket === 'markethub-backups'
    && r2Region === 'auto'
    && r2EndpointValid
    && r2AccessKey.length > 0 && r2SecretKey.length > 0
    && !/placeholder|example|replace|changeme|your_/i.test(`${r2Account}|${r2EndpointRaw}|${r2AccessKey}|${r2SecretKey}`)
  addCheck(checks, 'private Cloudflare R2 configuration', r2Configured ? 'passed' : r2Account || r2EndpointRaw || r2AccessKey || r2SecretKey ? 'failed' : 'not_verified', 'Private markethub-backups R2 configuration must use auto region, HTTPS R2 endpoint, and protected access credentials.')

  const passed = checks.every((check) => check.status === 'passed')
  const report = {
    version: 1,
    reportVersion: 1,
    checkedAt: new Date(now).toISOString(),
    reportDateUtc: new Date(now).toISOString(),
    commitSha: /^[a-f0-9]{40}$/i.test(environment.GITHUB_SHA ?? '') ? environment.GITHUB_SHA : null,
    githubRunId: /^\d+$/.test(environment.GITHUB_RUN_ID ?? '') ? environment.GITHUB_RUN_ID : null,
    target: target ?? 'unknown',
    targetEnvironment: target ?? 'unknown',
    expectedProjectReference: expectedProject || null,
    configuredProjectReference: configuredProject || null,
    stagingProjectReference: stagingProject || null,
    productionProjectReference: productionProjectReference || null,
    expectedPublicSchemaFingerprint: publicFingerprintValid ? expectedPublicFingerprint : null,
    observedProjectReference: observedProject || null,
    expectedDatabase: 'postgres',
    expectedSchema: 'marketplace',
    expectedHost: expectedHost || null,
    observedHost: url && url.hostname.toLowerCase() === expectedHost ? url.hostname.toLowerCase() : null,
    observedDatabase: database || null,
    observedRole: role || null,
    passed,
    status: passed ? 'passed' : 'blocked',
    checks,
    issues: checks.filter((check) => check.status !== 'passed').map((check) => `${check.name}: ${check.detail}`),
  }
  report.reportChecksum = createHash('sha256').update(JSON.stringify(report)).digest('hex')
  return report
}

async function main() {
  const reportIndex = process.argv.indexOf('--report')
  const reportPath = reportIndex >= 0 ? process.argv[reportIndex + 1] : undefined
  const report = validatePreflightEnvironment(process.env)
  if (reportPath) {
    await fs.mkdir(path.dirname(reportPath), { recursive: true })
    await fs.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 })
  }
  process.stdout.write(`MarketHub preflight environment: ${report.status}\n`)
  for (const check of report.checks) process.stdout.write(`${check.status.toUpperCase()}: ${check.name}\n`)
  if (!report.passed) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(() => {
    process.stderr.write('MarketHub preflight environment validation failed.\n')
    process.exitCode = 1
  })
}