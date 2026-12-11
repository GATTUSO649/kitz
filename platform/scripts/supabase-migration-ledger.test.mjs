import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildSupabaseRemoteUrl,
  migrationLedgerParseFailure,
  sanitizeSupabaseLedgerOutput,
  classifySupabaseHost,
} from './supabase-migration-ledger.mjs'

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
    'postgresql://markethub_preflight.qpfrobbaqblamgrbhjup:secret@db.qpfrobbaqblamgrbhjup.example.com:5432/postgres',
    { projectReference: 'qpfrobbaqblamgrbhjup', expectedRole: 'markethub_preflight', expectedHost: 'db.qpfrobbaqblamgrbhjup.example.com' },
  ), /not a supported Supabase pooler or direct host/)
  assert.throws(() => buildSupabaseRemoteUrl(
    'postgresql://markethub_preflight.qpfrobbaqblamgrbhjup:secret@external.example.com:5432/postgres',
    { projectReference: 'qpfrobbaqblamgrbhjup', expectedRole: 'markethub_preflight', expectedHost: 'external.example.com' },
  ), /not a supported Supabase pooler or direct host/)
  assert.throws(() => buildSupabaseRemoteUrl(
    'postgresql://markethub_preflight.qpfrobbaqblamgrbhjup:secret@aws-0-eu-west-1.pooler.supabase.com:6543/postgres',
    { projectReference: 'qpfrobbaqblamgrbhjup', expectedRole: 'markethub_preflight', expectedHost: 'aws-0-eu-west-1.pooler.supabase.com' },
  ), /port 5432/)
})

test('Supabase ledger failure parser identifies deprecated db-url and TLS errors', () => {
  assert.match(migrationLedgerParseFailure('Warning: --db-url is deprecated'), /--remote=<database URL>/)
  assert.match(migrationLedgerParseFailure('tls error: server does not support SSL'), /sslmode=verify-full/)
  assert.match(migrationLedgerParseFailure('password authentication failed'), /authentication failed/)
})

test('Supabase ledger output redacts database URLs and tokens', () => {
  const secretUrl = 'postgresql://markethub_preflight.project:password@aws-0-eu-west-1.pooler.supabase.com:5432/postgres'
  const output = `failed for ${secretUrl} Bearer sbpABCDEFGHIJKLMNOPQRSTUVWX`
  const sanitized = sanitizeSupabaseLedgerOutput(output, [secretUrl])
  assert.doesNotMatch(sanitized, /password|postgresql:\/\//)
  assert.match(sanitized, /REDACTED/)
})
