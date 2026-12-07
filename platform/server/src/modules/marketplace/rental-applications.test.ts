import assert from 'node:assert/strict'
import test from 'node:test'
import { applicationReference, rentalMaintenanceStatusAllowed, shopApplicationDuplicateKey, shopSlugFromName } from './rental-applications.js'
import { rentalPaymentPhone, rentalPaymentReference } from './rental-seller.js'

test('shop rental references are opaque and non-empty', () => {
  const first = applicationReference()
  const second = applicationReference()
  assert.match(first, /^MR-[A-F0-9]{16}$/)
  assert.notEqual(first, second)
})

test('shop slugs are normalized safely', () => {
  assert.equal(shopSlugFromName('  Nairobi Fashion Hub  '), 'nairobi-fashion-hub')
  assert.equal(shopSlugFromName('Mama & Sons / Textiles'), 'mama-sons-textiles')
})

test('rental maintenance status allowlist rejects unknown lifecycle states', () => {
  assert.equal(rentalMaintenanceStatusAllowed('open'), true)
  assert.equal(rentalMaintenanceStatusAllowed('completed'), true)
  assert.equal(rentalMaintenanceStatusAllowed('cancelled'), false)
})

test('rental payment references and Kenyan phone normalization are stable', () => {
  assert.match(rentalPaymentReference(), /^MR-[A-F0-9]{16}$/)
  assert.equal(rentalPaymentPhone('0712345678'), '254712345678')
  assert.equal(rentalPaymentPhone('+254712345678'), '254712345678')
  assert.throws(() => rentalPaymentPhone('1234'), /valid Kenyan mobile number/)
})

test('native application duplicate keys are stable and normalized', () => {
  const first = shopApplicationDuplicateKey('Owner@Example.com', 'nairobi-fashion-hub')
  const second = shopApplicationDuplicateKey(' owner@example.com ', 'nairobi-fashion-hub')
  assert.match(first, /^native-[a-f0-9]{64}$/)
  assert.equal(first, second)
})
