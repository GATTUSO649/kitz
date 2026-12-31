import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

export type MatrixRouterCredentials = { username: string; password: string }

export class MatrixRouterCredentialError extends Error {
  constructor(message = 'MATRIX RouterOS credentials are unavailable or invalid.') {
    super(message)
    this.name = 'MatrixRouterCredentialError'
  }
}

function encryptionKey(value = process.env.MATRIX_ROUTER_CREDENTIALS_KEY): Buffer {
  if (!value) throw new MatrixRouterCredentialError('MATRIX_ROUTER_CREDENTIALS_KEY is not configured.')
  const decoded = Buffer.from(value, 'base64url')
  if (decoded.length !== 32) throw new MatrixRouterCredentialError('MATRIX_ROUTER_CREDENTIALS_KEY must be a 32-byte base64url value.')
  return decoded
}

export function encryptMatrixRouterCredentials(credentials: MatrixRouterCredentials, businessId: string, routerId: string, key?: string): string {
  if (!credentials.username.trim() || !credentials.password) throw new MatrixRouterCredentialError()
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(key), nonce)
  cipher.setAAD(Buffer.from(`matrix-routeros:v1:${businessId}:${routerId}`, 'utf8'))
  const plaintext = JSON.stringify({ username: credentials.username.trim(), password: credentials.password })
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return `v1.${nonce.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${ciphertext.toString('base64url')}`
}

export function decryptMatrixRouterCredentials(envelope: string, businessId: string, routerId: string, key?: string): MatrixRouterCredentials {
  try {
    const [version, nonceValue, tagValue, ciphertextValue, extra] = envelope.split('.')
    if (version !== 'v1' || !nonceValue || !tagValue || !ciphertextValue || extra !== undefined) throw new Error()
    const nonce = Buffer.from(nonceValue, 'base64url')
    const tag = Buffer.from(tagValue, 'base64url')
    const ciphertext = Buffer.from(ciphertextValue, 'base64url')
    if (nonce.length !== 12 || tag.length !== 16 || ciphertext.length === 0) throw new Error()
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey(key), nonce)
    decipher.setAAD(Buffer.from(`matrix-routeros:v1:${businessId}:${routerId}`, 'utf8'))
    decipher.setAuthTag(tag)
    const parsed = JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')) as Partial<MatrixRouterCredentials>
    if (typeof parsed.username !== 'string' || !parsed.username || typeof parsed.password !== 'string' || !parsed.password) throw new Error()
    return { username: parsed.username, password: parsed.password }
  } catch (error) {
    if (error instanceof MatrixRouterCredentialError) throw error
    throw new MatrixRouterCredentialError()
  }
}

export function validateRouterManagementUrl(registeredAddress: string, endpoint = '/rest/system/resource'): URL {
  let url: URL
  try { url = new URL(registeredAddress) } catch { throw new MatrixRouterCredentialError('The router management address is not a valid URL.') }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new MatrixRouterCredentialError('Only HTTP or HTTPS RouterOS addresses are supported.')
  if (url.username || url.password) throw new MatrixRouterCredentialError('Credentials must not be included in the management URL.')
  url.pathname = endpoint
  url.search = ''
  url.hash = ''
  return url
}

export async function probeRouterOsRest(options: {
  managementAddress: string
  credentials: MatrixRouterCredentials
  fetchImpl?: typeof fetch
  timeoutMs?: number
}): Promise<{ identity: unknown; uptime: unknown; cpuLoad: unknown; totalMemory: unknown; freeMemory: unknown }> {
  const url = validateRouterManagementUrl(options.managementAddress)
  const fetchImpl = options.fetchImpl ?? fetch
  const response = await fetchImpl(url, {
    method: 'GET',
    headers: { Authorization: `Basic ${Buffer.from(`${options.credentials.username}:${options.credentials.password}`, 'utf8').toString('base64')}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(options.timeoutMs ?? 8000),
  })
  if (!response.ok) throw new MatrixRouterCredentialError(`RouterOS probe returned HTTP ${response.status}.`)
  const payload = await response.json() as Record<string, unknown>
  return {
    identity: payload.identity ?? null,
    uptime: payload.uptime ?? null,
    cpuLoad: payload['cpu-load'] ?? null,
    totalMemory: payload['total-memory'] ?? null,
    freeMemory: payload['free-memory'] ?? null,
  }
}
