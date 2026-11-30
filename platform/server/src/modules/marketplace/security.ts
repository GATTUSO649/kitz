import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

export function createSecret(): string {
  return randomBytes(32).toString('base64url')
}

export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex')
}

export function secretMatches(secret: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashSecret(secret), 'hex')
  const expected = Buffer.from(expectedHash, 'hex')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export function normalizeKenyanPhone(phone: string): string {
  const compact = phone.replace(/[\s()-]/g, '')
  const normalized = compact.startsWith('+254') ? compact.slice(1)
    : compact.startsWith('0') ? `254${compact.slice(1)}`
      : compact
  if (!/^254(?:7|1)\d{8}$/.test(normalized)) throw new Error('Enter a valid Kenyan mobile number.')
  return normalized
}

export function calculateFeeKes(priceKes: number, basisPoints: number): number {
  if (!Number.isSafeInteger(priceKes) || priceKes < 1) throw new Error('Price must be a positive whole KSh amount.')
  if (!Number.isSafeInteger(basisPoints) || basisPoints < 1 || basisPoints > 10_000) throw new Error('Fee configuration is invalid.')
  const numerator = BigInt(priceKes) * BigInt(basisPoints)
  const fee = (numerator + 9_999n) / 10_000n
  const amount = Number(fee)
  if (!Number.isSafeInteger(amount) || amount < 1) throw new Error('Calculated fee is outside the supported range.')
  return amount
}

export type FeePriceBand = { minPriceKes: number; maxPriceKes: number | null; feeKes: number | null }
export type MarketplaceFeeRanges = { publication: FeePriceBand[]; contactUnlock: FeePriceBand[] }

export const defaultMarketplaceFeeRanges: MarketplaceFeeRanges = {
  publication: [{ minPriceKes: 1, maxPriceKes: 50, feeKes: 0 }, { minPriceKes: 51, maxPriceKes: null, feeKes: null }],
  contactUnlock: [{ minPriceKes: 1, maxPriceKes: 50, feeKes: 0 }, { minPriceKes: 51, maxPriceKes: null, feeKes: null }],
}

export function parseMarketplaceFeeRanges(value: unknown): MarketplaceFeeRanges {
  if (value === undefined) return defaultMarketplaceFeeRanges
  if (typeof value !== 'object' || value === null || !('publication' in value) || !('contactUnlock' in value)) throw new Error('Marketplace fee ranges are invalid.')
  const ranges = value as MarketplaceFeeRanges
  if (!isValidFeePriceBands(ranges.publication) || !isValidFeePriceBands(ranges.contactUnlock)) throw new Error('Marketplace fee ranges are invalid.')
  return ranges
}

export function isValidFeePriceBands(value: unknown): value is FeePriceBand[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 12) return false
  let expectedMinimum = 1
  for (let index = 0; index < value.length; index += 1) {
    const band = value[index] as Partial<FeePriceBand> | null
    if (!band || !Number.isSafeInteger(band.minPriceKes) || band.minPriceKes !== expectedMinimum) return false
    if (band.feeKes !== null && (!Number.isSafeInteger(band.feeKes) || band.feeKes! < 0 || band.feeKes! > 100_000)) return false
    if (band.maxPriceKes === null) return index === value.length - 1
    if (typeof band.maxPriceKes !== 'number' || !Number.isSafeInteger(band.maxPriceKes) || band.maxPriceKes < band.minPriceKes! || band.maxPriceKes > 100_000_000) return false
    expectedMinimum = band.maxPriceKes + 1
  }
  return false
}

export function resolveFeeForPrice(priceKes: number, bands: readonly FeePriceBand[]): number | null {
  if (!Number.isSafeInteger(priceKes) || priceKes < 1 || priceKes > 100_000_000) throw new Error('Price must be a positive whole KSh amount.')
  const band = bands.find((item) => priceKes >= item.minPriceKes && (item.maxPriceKes === null || priceKes <= item.maxPriceKes))
  return band?.feeKes ?? null
}

export function createListingReference(): string {
  return `MH-${randomBytes(8).toString('hex').toUpperCase()}`
}

export function createListingSlug(title: string, reference: string): string {
  const stem = title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 130) || 'listing'
  return `${stem}-${reference.toLowerCase()}`
}
