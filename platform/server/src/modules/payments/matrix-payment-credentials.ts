import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { z } from 'zod'

export type MatrixDarajaSecrets = {
  consumerKey: string
  consumerSecret: string
  passkey: string
}

export type MatrixDarajaConfig = {
  businessId: string
  version: number
  environment: 'sandbox' | 'production'
  shortcode: string
  tillNumber: string | null
  transactionType: 'CustomerPayBillOnline' | 'CustomerBuyGoodsOnline'
}

export type MatrixStoredDarajaConfig = Omit<MatrixDarajaConfig, 'environment' | 'transactionType'> & {
  environment: string
  transactionType: string
}

export class MatrixPaymentEncryptionUnavailableError extends Error {
  constructor() {
    super('MATRIX payment credential encryption is not configured.')
    this.name = 'MatrixPaymentEncryptionUnavailableError'
  }
}

export class MatrixPaymentCiphertextInvalidError extends Error {
  constructor() {
    super('MATRIX payment credentials could not be decrypted.')
    this.name = 'MatrixPaymentCiphertextInvalidError'
  }
}

const secretsSchema = z.object({
  consumerKey: z.string().min(1).max(512),
  consumerSecret: z.string().min(1).max(512),
  passkey: z.string().min(1).max(512),
}).strict()

function encryptionKey(value = process.env.MATRIX_PAYMENT_CREDENTIALS_KEY): Buffer {
  if (!value) throw new MatrixPaymentEncryptionUnavailableError()
  const decoded = Buffer.from(value, 'base64url')
  if (decoded.length !== 32) throw new MatrixPaymentEncryptionUnavailableError()
  return decoded
}

function additionalData(config: Pick<MatrixDarajaConfig, 'businessId' | 'version'>): Buffer {
  return Buffer.from(`matrix-daraja:v1:${config.businessId}:${config.version}`, 'utf8')
}

export function encryptMatrixDarajaSecrets(
  secrets: MatrixDarajaSecrets,
  config: Pick<MatrixDarajaConfig, 'businessId' | 'version'>,
  key?: string,
): string {
  const validated = secretsSchema.parse(secrets)
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(key), nonce)
  cipher.setAAD(additionalData(config))
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(validated), 'utf8'), cipher.final()])
  return `v1.${nonce.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${ciphertext.toString('base64url')}`
}

export function decryptMatrixDarajaSecrets(
  envelope: string,
  config: Pick<MatrixDarajaConfig, 'businessId' | 'version'>,
  key?: string,
): MatrixDarajaSecrets {
  try {
    const [version, nonceValue, tagValue, ciphertextValue, extra] = envelope.split('.')
    if (version !== 'v1' || !nonceValue || !tagValue || !ciphertextValue || extra !== undefined) throw new Error()
    const nonce = Buffer.from(nonceValue, 'base64url')
    const tag = Buffer.from(tagValue, 'base64url')
    const ciphertext = Buffer.from(ciphertextValue, 'base64url')
    if (nonce.length !== 12 || tag.length !== 16 || ciphertext.length === 0) throw new Error()
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey(key), nonce)
    decipher.setAAD(additionalData(config))
    decipher.setAuthTag(tag)
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
    return secretsSchema.parse(JSON.parse(plaintext))
  } catch (error) {
    if (error instanceof MatrixPaymentEncryptionUnavailableError) throw error
    throw new MatrixPaymentCiphertextInvalidError()
  }
}

export function matrixDarajaEnvironment(
  config: MatrixStoredDarajaConfig,
  secrets: MatrixDarajaSecrets,
  baseEnvironment: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  return {
    ...baseEnvironment,
    MARKETPLACE_DARAJA_ENVIRONMENT: config.environment,
    MARKETPLACE_DARAJA_CONSUMER_KEY: secrets.consumerKey,
    MARKETPLACE_DARAJA_CONSUMER_SECRET: secrets.consumerSecret,
    MARKETPLACE_DARAJA_PASSKEY: secrets.passkey,
    MARKETPLACE_DARAJA_SHORTCODE: config.shortcode,
    MARKETPLACE_DARAJA_TILL_NUMBER: config.tillNumber ?? '',
    MARKETPLACE_DARAJA_TRANSACTION_TYPE: config.transactionType,
  }
}