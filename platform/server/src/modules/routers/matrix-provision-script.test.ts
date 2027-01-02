import assert from 'node:assert/strict'
import test from 'node:test'
import { buildMatrixProvisionDownloadCommand, buildMatrixProvisionScript } from './matrix-provision-script.js'

const origin = 'https://matrixx.co.ke'
const token = 'TEST_TOKEN_NOT_A_SECRET'

test('MATRIXX provisioning RSC contains only valid RouterOS commands', () => {
  const script = buildMatrixProvisionScript({ publicOrigin: origin, token })
  assert.doesNotMatch(script, /<[^>]+>|^[\s]*[\[{]|\bundefined\b|null\b/i)
  assert.doesNotMatch(script, /\r/)
  assert.match(script, /^:put "MATRIX: provisioning configuration started"$/m)
  assert.match(script, /\/system scheduler remove \[find comment="MATRIX heartbeat"\]/)
  assert.match(script, /\/system script remove \[find name="MATRIXX-heartbeat"\]/)
  assert.match(script, /\/system script add name="MATRIXX-heartbeat" source=".*http-header-field=\\"Authorization: Bearer TEST_TOKEN_NOT_A_SECRET\\".*"/)
  assert.match(script, /\/system scheduler add name="MATRIX heartbeat" interval=30s comment="MATRIX heartbeat" on-event="\/system script run MATRIXX-heartbeat"/)
  assert.match(script, /:do \{ \/tool fetch mode=https check-certificate=yes http-method=post http-header-field="Authorization: Bearer TEST_TOKEN_NOT_A_SECRET" http-data="\{\}" url="https:\/\/matrixx\.co\.ke\/api\/router\/provision\/TEST_TOKEN_NOT_A_SECRET\/complete" dst-path="matrix-complete\.txt" \} on-error=/)
  assert.match(script, /^:put "MATRIX: provisioning handshake submitted"$/m)
})

test('MATRIXX provisioning RSC is idempotent and removes marker configuration first', () => {
  const script = buildMatrixProvisionScript({ publicOrigin: origin, token })
  assert.match(script, /\/system scheduler remove \[find comment="MATRIX heartbeat"\]/)
  assert.match(script, /\/system script remove \[find name="MATRIXX-heartbeat"\]/)
  assert.equal((script.match(/\/system scheduler add[^\n]*name="MATRIX heartbeat"/g) ?? []).length, 1)
  assert.equal((script.match(/\/system script add[^\n]*name="MATRIXX-heartbeat"/g) ?? []).length, 1)
  assert.equal((script.match(/\/system scheduler remove[^\n]*MATRIX heartbeat/g) ?? []).length, 1)
  assert.equal((script.match(/\/system script remove[^\n]*MATRIXX-heartbeat/g) ?? []).length, 1)
})

test('MATRIXX provisioning download command preserves HTTPS certificate validation', () => {
  const command = buildMatrixProvisionDownloadCommand(origin, token)
  assert.match(command, /^:do \{ \/ip firewall mangle remove \[find comment="MATRIX HTTPS MSS"\] \} on-error=\{\}$/m)
  assert.match(command, /^\/tool fetch mode=https check-certificate=yes url="https:\/\/matrixx\.co\.ke\/api\/router\/provision\/TEST_TOKEN_NOT_A_SECRET" dst-path="matrix-provision\.rsc"$/m)
  assert.match(command, /^:delay 2s$/m)
  assert.match(command, /^\/import matrix-provision\.rsc$/m)
  assert.match(command, /^\/file remove matrix-provision\.rsc$/m)
})

test('MATRIXX endpoint uses the centralized provisioning script builder', async () => {
  const source = await import('node:fs/promises').then(({ readFile }) => readFile(new URL('../matrix-platform.ts', import.meta.url), 'utf8'))
  assert.match(source, /const script = buildMatrixProvisionScript\(\{ publicOrigin, token \}\)/)
  assert.doesNotMatch(source, /const script = `:put "MATRIX: provisioning configuration started"/)
})

test('MATRIXX provisioning builder rejects unsafe origins and empty tokens', () => {
  assert.throws(() => buildMatrixProvisionScript({ publicOrigin: 'javascript://example.test', token }))
  assert.throws(() => buildMatrixProvisionScript({ publicOrigin: origin, token: '  ' }))
})
