import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs/promises'
import path from 'node:path'

import {
  buildSupabaseRemoteUrl,
  migrationLedgerParseFailure,
  sanitizeSupabaseLedgerOutput,
  classifySupabaseHost,
  isPlaceholderSupabaseHost,
  validateSupabaseCaPem,
  createSupabaseCaTempFile,
  supabaseCaWindowsAclArgs,
} from './supabase-migration-ledger.mjs'

test('valid Supabase CA PEM creates a private temporary file and cleans it', async () => {
  const pem = await fs.readFile(path.resolve('../certs/markethub-supabase-ca.pem'), 'utf8')
  assert.doesNotThrow(() => validateSupabaseCaPem(pem))
  const temp = await createSupabaseCaTempFile(pem)
  assert.equal(await fs.readFile(temp.caPath, 'utf8'), pem.trim().replace(/\r\n/g, '\n'))
  const before = await fs.stat(temp.directory)
  assert.equal(process.platform === 'win32' || (before.mode & 0o777) === 0o700, true)
  await temp.cleanup()
  await assert.rejects(() => fs.stat(temp.directory), /ENOENT|no such file/)
})

test('Windows temporary CA directory uses a current-user-only ACL', () => {
  assert.deepEqual(
    supabaseCaWindowsAclArgs('C:\\Temp\\markethub-ca', 'S-1-5-21-111-222-333-1001'),
    ['C:\\Temp\\markethub-ca', '/inheritance:r', '/grant:r', '*S-1-5-21-111-222-333-1001:(OI)(CI)F'],
  )
})

test('missing and invalid CA PEM values fail closed', () => {
  assert.throws(() => validateSupabaseCaPem(undefined), /required|valid PEM/)
  assert.throws(() => validateSupabaseCaPem('not-a-certificate'), /valid PEM|X\.509/)
})

test('Supabase host classifier rejects the exact placeholder host failure', () => {
  assert.equal(isPlaceholderSupabaseHost('your_pooler_host'), true)
  assert.throws(() => buildSupabaseRemoteUrl(
    'postgresql://markethub_preflight.qpfrobbaqblamgrbhjup:secret@your_pooler_host:5432/postgres',
    { projectReference: 'qpfrobbaqblamgrbhjup', expectedRole: 'markethub_preflight', expectedHost: 'aws-0-eu-west-1.pooler.supabase.com' },
  ), /placeholder host/)
})

test('Supabase host classifier accepts only pooler/direct Supabase host families', () => {
  assert.equal(classifySupabaseHost('aws-0-eu-west-1.pooler.supabase.com').kind, 'pooler')
  assert.equal(classifySupabaseHost('eu-west-1.pooler.supabase.com').kind, 'pooler')
  assert.equal(classifySupabaseHost('db.qpfrobbaqblamgrbhjup.supabase.co').kind, 'direct')
  assert.equal(classifySupabaseHost('external.example.com').kind, 'external')
})

test('Supabase ledger URL adds verify-full and preserves pooler identity', () => {
  const url = buildSupabaseRemoteUrl(
    'postgresql://markethub_preflight.qpfrobbaqblamgrbhjup:secret@aws-0-eu-west-1.pooler.supabase.com:5432/postgres',
    {
      projectReference: 'qpfrobbaqblamgrbhjup',
      expectedRole: 'markethub_preflight',
      expectedHost: 'aws-0-eu-west-1.pooler.supabase.com',
    },
  )
  const parsed = new URL(url)
  assert.equal(parsed.searchParams.get('sslmode'), 'verify-full')
  assert.equal(parsed.username, 'markethub_preflight.qpfrobbaqblamgrbhjup')
  assert.equal(parsed.hostname, 'aws-0-eu-west-1.pooler.supabase.com')
})

test('Supabase ledger URL accepts direct database hostname and pooler hostname variants', () => {
  const pooler = buildSupabaseRemoteUrl(
    'postgresql://markethub_preflight.qpfrobbaqblamgrbhjup:secret@aws-0-eu-west-1.pooler.supabase.com:5432/postgres',
    { projectReference: 'qpfrobbaqblamgrbhjup', expectedRole: 'markethub_preflight', expectedHost: 'aws-0-eu-west-1.pooler.supabase.com' },
  )
  assert.equal(new URL(pooler).hostname, 'aws-0-eu-west-1.pooler.supabase.com')

  const poolerRegionalAlias = buildSupabaseRemoteUrl(
    'postgresql://markethub_preflight.qpfrobbaqblamgrbhjup:secret@eu-west-1.pooler.supabase.com:5432/postgres',
    { projectReference: 'qpfrobbaqblamgrbhjup', expectedRole: 'markethub_preflight', expectedHost: 'eu-west-1.pooler.supabase.com' },
  )
  assert.equal(new URL(poolerRegionalAlias).hostname, 'eu-west-1.pooler.supabase.com')

  const direct = buildSupabaseRemoteUrl(
    'postgresql://markethub_preflight:secret@db.qpfrobbaqblamgrbhjup.supabase.co:5432/postgres',
    { projectReference: 'qpfrobbaqblamgrbhjup', expectedRole: 'markethub_preflight', expectedHost: 'db.qpfrobbaqblamgrbhjup.supabase.co' },
  )
  assert.equal(new URL(direct).hostname, 'db.qpfrobbaqblamgrbhjup.supabase.co')
})

test('Supabase ledger URL rejects disable and wrong role/project/host/port', () => {
  assert.throws(() => buildSupabaseRemoteUrl(
    'postgresql://markethub_preflight.qpfrobbaqblamgrbhjup:secret@aws-0-eu-west-1.pooler.supabase.com:5432/postgres?sslmode=disable',
    { projectReference: 'qpfrobbaqblamgrbhjup', expectedRole: 'markethub_preflight', expectedHost: 'aws-0-eu-west-1.pooler.supabase.com' },
  ), /verify-full/)
  assert.throws(() => buildSupabaseRemoteUrl(
    'postgresql://markethub_migrator.qpfrobbaqblamgrbhjup:secret@aws-0-eu-west-1.pooler.supabase.com:5432/postgres',
    { projectReference: 'qpfrobbaqblamgrbhjup', expectedRole: 'markethub_preflight', expectedHost: 'aws-0-eu-west-1.pooler.supabase.com' },
  ), /expected markethub_preflight/)
  assert.throws(() => buildSupabaseRemoteUrl(
    'postgresql://markethub_preflight.otherproject:secret@aws-0-eu-west-1.pooler.supabase.com:5432/postgres',
    { projectReference: 'qpfrobbaqblamgrbhjup', expectedRole: 'markethub_preflight', expectedHost: 'aws-0-eu-west-1.pooler.supabase.com' },
  ), /project does not match/)
  assert.throws(() => buildSupabaseRemoteUrl(
    'postgresql://markethub_preflight.qpfrobbaqblamgrbhjup:secret@db.qpfrobbaqblamgrbhjup.invalid.com:5432/postgres',
    { projectReference: 'qpfrobbaqblamgrbhjup', expectedRole: 'markethub_preflight', expectedHost: 'db.qpfrobbaqblamgrbhjup.invalid.com' },
  ), /not a supported Supabase pooler or direct host/)
  assert.throws(() => buildSupabaseRemoteUrl(
    'postgresql://markethub_preflight.qpfrobbaqblamgrbhjup:secret@external.invalid.com:5432/postgres',
    { projectReference: 'qpfrobbaqblamgrbhjup', expectedRole: 'markethub_preflight', expectedHost: 'external.invalid.com' },
  ), /not a supported Supabase pooler or direct host/)
  assert.throws(() => buildSupabaseRemoteUrl(
    'postgresql://markethub_preflight.qpfrobbaqblamgrbhjup:secret@aws-0-eu-west-1.pooler.supabase.com:6543/postgres',
    { projectReference: 'qpfrobbaqblamgrbhjup', expectedRole: 'markethub_preflight', expectedHost: 'aws-0-eu-west-1.pooler.supabase.com' },
  ), /port 5432/)
})

test('Supabase ledger failure parser identifies deprecated db-url and TLS errors', () => {
  assert.match(migrationLedgerParseFailure('Warning: --db-url is deprecated'), /--remote=<database URL>/)
  assert.match(migrationLedgerParseFailure('tls error: server does not support SSL'), /sslmode=verify-full/)
  assert.match(migrationLedgerParseFailure('tls error: self signed certificate in certificate chain'), /verified Supabase URL/)
  assert.match(migrationLedgerParseFailure('password authentication failed'), /authentication failed/)
})

test('Supabase ledger output redacts database URLs and tokens', () => {
  const secretUrl = 'postgresql://markethub_preflight.project:password@aws-0-eu-west-1.pooler.supabase.com:5432/postgres'
  const output = `failed for ${secretUrl} Bearer sbpABCDEFGHIJKLMNOPQRSTUVWX`
  const sanitized = sanitizeSupabaseLedgerOutput(output, [secretUrl])
  assert.doesNotMatch(sanitized, /password|postgresql:\/\//)
  assert.match(sanitized, /REDACTED/)
})
