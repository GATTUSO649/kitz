import assert from 'node:assert/strict'
import test from 'node:test'
import { decryptMatrixDarajaSecrets, encryptMatrixDarajaSecrets, matrixDarajaEnvironment, MatrixPaymentCiphertextInvalidError, MatrixPaymentEncryptionUnavailableError } from './matrix-payment-credentials.js'

const key = Buffer.from('0123456789abcdef0123456789abcdef', 'utf8').toString('base64url')
const config = { businessId: '11111111-1111-4111-8111-111111111111', version: 3 }
const secrets = { consumerKey: 'consumer-key', consumerSecret: 'consumer-secret', passkey: 'merchant-passkey' }

test('merchant credentials encrypt and decrypt with business/version binding', () => {
  const ciphertext = encryptMatrixDarajaSecrets(secrets, config, key)
  assert.notEqual(ciphertext, JSON.stringify(secrets))
  assert.deepEqual(decryptMatrixDarajaSecrets(ciphertext, config, key), secrets)
  assert.throws(() => decryptMatrixDarajaSecrets(ciphertext, { ...config, version: 4 }, key), MatrixPaymentCiphertextInvalidError)
  assert.throws(() => decryptMatrixDarajaSecrets(ciphertext, { ...config, businessId: '22222222-2222-4222-8222-222222222222' }, key), MatrixPaymentCiphertextInvalidError)
})

test('merchant credential envelopes reject tampering and missing encryption keys', () => {
  const ciphertext = encryptMatrixDarajaSecrets(secrets, config, key)
  const segments = ciphertext.split('.')
  const encryptedValue = segments[3]
  assert.ok(encryptedValue)
  const encryptedBytes = Buffer.from(encryptedValue, 'base64url')
  encryptedBytes[0] = encryptedBytes[0]! ^ 1
  segments[3] = encryptedBytes.toString('base64url')
  assert.throws(() => decryptMatrixDarajaSecrets(segments.join('.'), config, key), MatrixPaymentCiphertextInvalidError)
  assert.throws(() => encryptMatrixDarajaSecrets(secrets, config, ''), MatrixPaymentEncryptionUnavailableError)
})

test('business Daraja values override global merchant values but retain the shared callback', () => {
  const environment = matrixDarajaEnvironment({ businessId: config.businessId, version: 3, environment: 'sandbox', shortcode: '12345', tillNumber: '54321', transactionType: 'CustomerBuyGoodsOnline' }, secrets, {
    MARKETPLACE_DARAJA_CALLBACK_URL: 'https://matrixx.co.ke/api/v1/marketplace/payments/callback/shared-token',
    MARKETPLACE_DARAJA_CALLBACK_TOKEN: 'shared-token',
    MARKETPLACE_DARAJA_CONSUMER_KEY: 'platform-key',
  })
  assert.equal(environment.MARKETPLACE_DARAJA_ENVIRONMENT, 'sandbox')
  assert.equal(environment.MARKETPLACE_DARAJA_CONSUMER_KEY, secrets.consumerKey)
  assert.equal(environment.MARKETPLACE_DARAJA_SHORTCODE, '12345')
  assert.equal(environment.MARKETPLACE_DARAJA_TILL_NUMBER, '54321')
  assert.equal(environment.MARKETPLACE_DARAJA_CALLBACK_TOKEN, 'shared-token')
})