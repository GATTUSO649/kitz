import assert from 'node:assert/strict'
import { test } from 'node:test'
import { verifyCallbackToken } from '../payments/daraja.js'
import { parseMarketplaceSocialLinks } from './social-links.js'
import { calculateFeeKes, createListingReference, createListingSlug, createSecret, defaultMarketplaceFeeRanges, hashSecret, isValidFeePriceBands, normalizeKenyanPhone, resolveFeeForPrice, secretMatches } from './security.js'

test('normalizes valid Kenyan phone numbers and rejects invalid input', () => {
  assert.equal(normalizeKenyanPhone('0712 345 678'), '254712345678')
  assert.equal(normalizeKenyanPhone('+254 112 345 678'), '254112345678')
  assert.throws(() => normalizeKenyanPhone('12345'))
})

test('calculates KSh fees using integer rounding', () => {
  assert.equal(calculateFeeKes(20_000, 1_000), 2_000)
  assert.equal(calculateFeeKes(20_000, 500), 1_000)
  assert.equal(calculateFeeKes(1, 500), 1)
})

test('resolves fixed marketplace fees by contiguous product-price bands', () => {
  assert.equal(isValidFeePriceBands(defaultMarketplaceFeeRanges.publication), true)
  assert.equal(resolveFeeForPrice(1, defaultMarketplaceFeeRanges.publication), 0)
  assert.equal(resolveFeeForPrice(50, defaultMarketplaceFeeRanges.publication), 0)
  assert.equal(resolveFeeForPrice(51, defaultMarketplaceFeeRanges.publication), null)
  assert.equal(resolveFeeForPrice(51, [{ minPriceKes: 1, maxPriceKes: 50, feeKes: 0 }, { minPriceKes: 51, maxPriceKes: null, feeKes: 75 }]), 75)
  assert.equal(isValidFeePriceBands([{ minPriceKes: 1, maxPriceKes: 49, feeKes: 0 }, { minPriceKes: 51, maxPriceKes: null, feeKes: 75 }]), false)
})

test('creates unpredictable opaque references and hashes bearer secrets', () => {
  const secret = createSecret()
  const hash = hashSecret(secret)
  assert.equal(secretMatches(secret, hash), true)
  assert.equal(secretMatches(`${secret}x`, hash), false)
  assert.match(createListingReference(), /^MH-[A-F0-9]{16}$/)
  assert.match(createListingSlug('Blue Sofa!', 'MH-ABC123'), /^blue-sofa-mh-abc123$/)
})

test('callback tokens require an exact constant-time checked match', () => {
  assert.equal(verifyCallbackToken('private-callback-token', 'private-callback-token'), true)
  assert.equal(verifyCallbackToken('wrong-token', 'private-callback-token'), false)
})

test('footer social settings allow only HTTPS network URLs and normalize Kenya WhatsApp numbers', () => {
  const parsed = parseMarketplaceSocialLinks({
    facebookUrl: 'https://facebook.com/markethub',
    instagramUrl: 'https://instagram.com/markethub',
    tiktokUrl: 'https://tiktok.com/@markethub',
    xUrl: 'https://x.com/markethub',
    youtubeUrl: 'https://youtu.be/channel',
    telegramUrl: 'https://t.me/markethub',
    whatsappPhone: '0712 345 678',
    contactEmail: 'HELLO@MARKETHUB.CO.KE',
    contactPhone: '0711 222 333',
  })
  assert.equal(parsed.success, true)
  if (parsed.success) {
    assert.equal(parsed.data.instagramUrl, 'https://instagram.com/markethub')
    assert.equal(parsed.data.tiktokUrl, 'https://tiktok.com/@markethub')
    assert.equal(parsed.data.telegramUrl, 'https://t.me/markethub')
    assert.equal(parsed.data.whatsappPhone, '254712345678')
    assert.equal(parsed.data.whatsappUrl, 'https://wa.me/254712345678')
    assert.equal(parsed.data.contactEmail, 'hello@markethub.co.ke')
    assert.equal(parsed.data.contactPhone, '254711222333')
  }
  assert.equal(parseMarketplaceSocialLinks({ facebookUrl: 'https://facebook.com.evil.test/page' }).success, false)
  assert.equal(parseMarketplaceSocialLinks({ instagramUrl: 'https://instagram.com.evil.test/profile' }).success, false)
  assert.equal(parseMarketplaceSocialLinks({ tiktokUrl: 'https://tiktok.com.evil.test/profile' }).success, false)
  assert.equal(parseMarketplaceSocialLinks({ xUrl: 'http://x.com/markethub' }).success, false)
  assert.equal(parseMarketplaceSocialLinks({ telegramUrl: 'https://telegram.me.evil.test/profile' }).success, false)
  assert.equal(parseMarketplaceSocialLinks({ whatsappPhone: '12345' }).success, false)
  assert.equal(parseMarketplaceSocialLinks({ contactEmail: 'not-an-email' }).success, false)
  assert.equal(parseMarketplaceSocialLinks({ contactPhone: '12345' }).success, false)
})
