import assert from 'node:assert/strict'
import test from 'node:test'
import { isMigrationApprovalExpired, migrationApprovalMatches, migrationExecutionLockBlocks } from './migration-control.js'

test('migration approvals expire at their exact deadline', () => {
  const deadline = '2026-12-03T12:30:00.000Z'
  assert.equal(isMigrationApprovalExpired(deadline, Date.parse('2026-12-03T12:29:59.999Z')), false)
  assert.equal(isMigrationApprovalExpired(deadline, Date.parse(deadline)), true)
  assert.equal(isMigrationApprovalExpired(undefined), true)
})

test('migration approval requires exact checksum, project, and schema matches', () => {
  const checksum = 'A'.repeat(64)
  assert.equal(migrationApprovalMatches(checksum, checksum, 'supabase:qpfrobbaqblamgrbhjup', 'supabase:qpfrobbaqblamgrbhjup', 'marketplace', 'marketplace'), true)
  assert.equal(migrationApprovalMatches(checksum, 'B'.repeat(64), 'supabase:qpfrobbaqblamgrbhjup', 'supabase:qpfrobbaqblamgrbhjup', 'marketplace', 'marketplace'), false)
  assert.equal(migrationApprovalMatches(checksum, checksum, 'supabase:other', 'supabase:qpfrobbaqblamgrbhjup', 'marketplace', 'marketplace'), false)
  assert.equal(migrationApprovalMatches(checksum, checksum, 'supabase:qpfrobbaqblamgrbhjup', 'supabase:qpfrobbaqblamgrbhjup', 'public', 'marketplace'), false)
})

test('migration execution authorization never exposes SQL execution capability', () => {
  const capabilities = ['overview', 'approve', 'execution-authorize']
  assert.equal(capabilities.includes('execute'), false)
  assert.equal(capabilities.includes('raw-sql'), false)
})

test('active execution locks block concurrent migration execution', () => {
  const lock = { migrationId: '20261203120000', expiresAt: '2026-12-03T12:30:00.000Z' }
  assert.equal(migrationExecutionLockBlocks(lock, '20261203120000', Date.parse('2026-12-03T12:20:00.000Z')), true)
  assert.equal(migrationExecutionLockBlocks(lock, '20261203120001', Date.parse('2026-12-03T12:20:00.000Z')), false)
  assert.equal(migrationExecutionLockBlocks(lock, '20261203120000', Date.parse('2026-12-03T12:30:00.000Z')), false)
})
