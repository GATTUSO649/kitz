import assert from 'node:assert/strict'
import test from 'node:test'
import { applicationReference, rentalMaintenanceStatusAllowed, shopApplicationDuplicateKey, shopSlugFromName } from './rental-applications.js'
import { isRentalProductPendingApproval, rentalPaymentPhone, rentalPaymentReference, rentalProductDisplayStatus, rentalProductSubmissionStatus, rentalShopLoginEligible, rentalSubscriptionAllowsPublish } from './rental-seller.js'

test('subscription publishing entitlement requires active paid status and remaining capacity', () => {
  const now = new Date('2026-12-18T12:00:00Z')
  assert.equal(rentalSubscriptionAllowsPublish(null, null, 20, 0, now), false)
  assert.equal(rentalSubscriptionAllowsPublish('active', new Date('2026-12-19T12:00:00Z'), 20, 5, now), true)
  assert.equal(rentalSubscriptionAllowsPublish('active', new Date('2026-12-17T12:00:00Z'), 20, 5, now), false)
  assert.equal(rentalSubscriptionAllowsPublish('active', new Date('2026-12-19T12:00:00Z'), 5, 5, now), false)
})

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

test('active verified rental shops can sign in without physical assignments', () => {
  const now = new Date('2026-12-18T10:00:00.000Z')
  assert.equal(rentalShopLoginEligible('active', new Date('2026-12-18T09:00:00.000Z'), 'active', 'active', new Date('2027-01-18T10:00:00.000Z'), now), true)
  assert.equal(rentalShopLoginEligible('pending', new Date('2026-12-18T09:00:00.000Z'), 'active', 'active', new Date('2027-01-18T10:00:00.000Z'), now), false)
  assert.equal(rentalShopLoginEligible('active', new Date('2026-12-18T09:00:00.000Z'), 'active', 'expired', new Date('2027-01-18T10:00:00.000Z'), now), false)
  assert.equal(rentalShopLoginEligible('active', new Date('2026-12-18T09:00:00.000Z'), 'active', 'active', new Date('2026-12-17T10:00:00.000Z'), now), false)
})

test('rental payment references and Kenyan phone normalization are stable', () => {
  assert.match(rentalPaymentReference(), /^MR-[A-F0-9]{16}$/)
  assert.equal(rentalPaymentPhone('0712345678'), '254712345678')
  assert.equal(rentalPaymentPhone('+254712345678'), '254712345678')
  assert.throws(() => rentalPaymentPhone('1234'), /valid Kenyan mobile number/)
})

test('new rental products publish immediately while legacy review states remain readable', () => {
  assert.equal(rentalProductSubmissionStatus, 'published')
  assert.equal(rentalProductDisplayStatus(rentalProductSubmissionStatus), 'published')
  assert.equal(isRentalProductPendingApproval('pending_payment'), true)
  assert.equal(isRentalProductPendingApproval('pending_approval'), true)
  assert.equal(rentalProductDisplayStatus('pending_payment'), 'pending_approval')
})

test('native application duplicate keys are stable and normalized', () => {
  const first = shopApplicationDuplicateKey('Owner@Example.com', 'nairobi-fashion-hub')
  const second = shopApplicationDuplicateKey(' owner@example.com ', 'nairobi-fashion-hub')
  assert.match(first, /^native-[a-f0-9]{64}$/)
  assert.equal(first, second)
})
