import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { validatePreflightEnvironment } from './validate-markethub-preflight-environment.mjs'

const { publicKey } = generateKeyPairSync('ed25519')
const ca = await readFile(new URL('../../certs/markethub-supabase-ca.pem', import.meta.url), 'utf8')
const projectReference = 'qpfrobbaqblamgrbhjup'
const host = 'aws-0-eu-west-1.pooler.supabase.com'

function validEnvironment(overrides = {}) {
  return {
    MARKETHUB_TARGET: 'production',
    MARKETHUB_OWNER_CONFIRMED_PROJECT_REF: projectReference,
    MARKETHUB_SUPABASE_PROJECT_REF: projectReference,
    MARKETPLACE_DATABASE_HOST: host,
    MARKETHUB_PREFLIGHT_DATABASE_URL: `postgresql://markethub_preflight.${projectReference}:hidden@${host}:5432/postgres`,
    MARKETPLACE_DATABASE_CA: ca,
    MARKETHUB_MIGRATION_APPROVER_EMAILS: 'owner@example.org,security@example.org',
    MARKETHUB_APPROVAL_SIGNING_PUBLIC_KEY: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    MARKETHUB_R2_ACCOUNT_ID: 'test-account',
    MARKETHUB_R2_BUCKET: 'markethub-backups',
    MARKETHUB_R2_REGION: 'auto',
    MARKETHUB_R2_ENDPOINT: 'https://test-account.r2.cloudflarestorage.com',
    MARKETHUB_R2_ACCESS_KEY_ID: 'test-access-key',
    MARKETHUB_R2_SECRET_ACCESS_KEY: 'test-secret-key',
    ...overrides,
  }
}

test('preflight environment accepts correctly scoped production settings without exposing values', () => {
  const report = validatePreflightEnvironment(validEnvironment())
  assert.equal(report.passed, true)
  assert.equal(report.status, 'passed')
  assert.equal(report.reportChecksum.length, 64)
  assert.equal(JSON.stringify(report).includes('hidden'), false)
  assert.equal(JSON.stringify(report).includes(ca), false)
})

test('preflight environment reports missing settings as not verified', () => {
  const environment = validEnvironment()
  delete environment.MARKETHUB_PREFLIGHT_DATABASE_URL
  delete environment.MARKETHUB_MIGRATION_APPROVER_EMAILS
  delete environment.MARKETHUB_R2_ACCOUNT_ID
  const report = validatePreflightEnvironment(environment)
  assert.equal(report.passed, false)
  assert.equal(report.checks.find((check) => check.name === 'read-only PostgreSQL URL').status, 'not_verified')
  assert.equal(report.checks.find((check) => check.name === 'migration reviewer allowlist').status, 'not_verified')
})

test('preflight environment rejects target mismatches, placeholders, and invalid CA/key material', () => {
  const report = validatePreflightEnvironment(validEnvironment({
    MARKETHUB_PREFLIGHT_DATABASE_URL: 'postgresql://user:pass@example.com/postgres',
    MARKETPLACE_DATABASE_CA: 'not a certificate',
    MARKETHUB_APPROVAL_SIGNING_PUBLIC_KEY: 'placeholder',
    MARKETHUB_OWNER_CONFIRMED_PROJECT_REF: 'wrongproject00000000',
  }))
  assert.equal(report.passed, false)
  assert.ok(report.checks.filter((check) => check.status === 'failed').length >= 4)
  assert.equal(JSON.stringify(report).includes('example.com'), false)
})