import assert from 'node:assert/strict'
import test from 'node:test'
import { decryptMatrixRouterCredentials, encryptMatrixRouterCredentials, probeRouterOsRest, validateRouterManagementUrl } from './routeros-rest.js'

const key = Buffer.alloc(32, 7).toString('base64url')

test('RouterOS credential envelope round-trips and is bound to tenant/router', () => {
  const envelope = encryptMatrixRouterCredentials({ username: 'matrix-readonly', password: 'secret-value' }, '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', key)
  assert.deepEqual(decryptMatrixRouterCredentials(envelope, '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', key), { username: 'matrix-readonly', password: 'secret-value' })
  assert.throws(() => decryptMatrixRouterCredentials(envelope, '33333333-3333-3333-3333-333333333333', '22222222-2222-2222-2222-222222222222', key))
})

test('RouterOS credential envelope rejects tampering', () => {
  const envelope = encryptMatrixRouterCredentials({ username: 'matrix-readonly', password: 'secret-value' }, '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', key)
  const parts = envelope.split('.')
  const ciphertextValue = parts[3]
  assert.ok(ciphertextValue)
  const ciphertext = Buffer.from(ciphertextValue, 'base64url')
  assert.ok(ciphertext.length > 0)
  ciphertext[0] = (ciphertext[0] ?? 0) ^ 1
  parts[3] = ciphertext.toString('base64url')
  assert.throws(() => decryptMatrixRouterCredentials(parts.join('.'), '11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222', key))
})

test('RouterOS management URL is validated and probe reports measured resource fields', async () => {
  const url = validateRouterManagementUrl('https://router.example.test:443')
  assert.equal(url.pathname, '/rest/system/resource')
  const fetchImpl = (async (input: URL | RequestInfo | Request, init?: RequestInit) => {
    assert.equal(String(input), 'https://router.example.test/rest/system/resource')
    const headers = init?.headers instanceof Headers ? init.headers : new Headers(init?.headers)
    assert.match(headers.get('Authorization') ?? '', /^Basic /)
    return new Response(JSON.stringify({ identity: 'CHR-01', uptime: '1d', 'cpu-load': 12, 'total-memory': 100, 'free-memory': 75 }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }) as typeof fetch
  const resource = await probeRouterOsRest({ managementAddress: 'https://router.example.test', credentials: { username: 'matrix-readonly', password: 'secret-value' }, fetchImpl })
  assert.deepEqual(resource, { identity: 'CHR-01', uptime: '1d', cpuLoad: 12, totalMemory: 100, freeMemory: 75 })
})
