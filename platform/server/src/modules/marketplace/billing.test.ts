import assert from 'node:assert/strict'
import test from 'node:test'
import { rentalBillingPeriod, rentalInvoiceDueAt, rentalInvoiceReference } from './billing.js'

test('rental billing period uses UTC year and month', () => {
  assert.equal(rentalBillingPeriod(new Date('2026-12-03T23:30:00.000Z')), '2026-12')
})

test('rental invoice due date respects the configured due day', () => {
  const due = rentalInvoiceDueAt(new Date('2026-10-15T00:00:00.000Z'), 5, new Date('2026-12-03T00:00:00.000Z'))
  assert.equal(due.toISOString(), '2026-12-05T23:59:59.999Z')
})

test('invalid rental due days safely default to the first day', () => {
  const due = rentalInvoiceDueAt(new Date('2026-10-15T00:00:00.000Z'), 40, new Date('2026-12-03T00:00:00.000Z'))
  assert.equal(due.toISOString(), '2026-12-01T23:59:59.999Z')
})

test('invoice references combine tenancy and billing period uniquely', () => {
  assert.equal(rentalInvoiceReference('RT-1234ABCD', '2026-12'), 'INV-RT1234ABCD-202612')
  assert.notEqual(rentalInvoiceReference('RT-1234ABCD', '2026-12'), rentalInvoiceReference('RT-1234ABCD', '2027-01'))
})
