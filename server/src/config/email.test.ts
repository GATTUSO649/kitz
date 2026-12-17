import assert from 'node:assert/strict'
import test from 'node:test'
import { renderOrderEmail, type OrderEmailDetails } from './email.js'

const order: OrderEmailDetails = {
  orderNumber: 'KC-2026-000123',
  customerName: '<script>buyer</script>',
  customerEmail: 'buyer@example.test',
  customerPhone: '+254700000000',
  deliveryAddress: 'Westlands, Nairobi',
  deliveryZone: 'Nairobi CBD',
  status: 'paid',
  paymentMethod: 'M-Pesa',
  paymentStatus: 'succeeded',
  paymentReceipt: 'QAB123XYZ',
  subtotal: '5000.00',
  deliveryFee: '250.00',
  discount: '0.00',
  total: '5250.00',
  items: [{ name: '<img src=x onerror=alert(1)> Home Jersey', size: 'L', quantity: 2, unitPrice: '2500.00' }],
}

test('admin order email includes customer, delivery, item, and total details safely', () => {
  const message = renderOrderEmail('admin_order_placed', order)

  assert.match(message.subject, /KC-2026-000123/)
  assert.match(message.html, /matrix-full-logo\.png/)
  assert.match(message.html, /buyer@example\.test/)
  assert.match(message.html, /Westlands, Nairobi/)
  assert.match(message.html, /Size L · Qty 2/)
  assert.match(message.html, /KES 5,250/)
  assert.match(message.html, /&lt;script&gt;buyer&lt;\/script&gt;/)
  assert.match(message.html, /&lt;img src=x onerror=alert\(1\)&gt;/)
  assert.doesNotMatch(message.html, /<script>buyer<\/script>/)
  assert.doesNotMatch(message.html, /<img src=x onerror=alert\(1\)>/)
})

test('buyer payment confirmation includes receipt and MATRIX branding', () => {
  const message = renderOrderEmail('order_paid', order)

  assert.match(message.subject, /Payment confirmed/)
  assert.match(message.text, /QAB123XYZ/)
  assert.match(message.text, /Total paid: KES 5,250/)
  assert.doesNotMatch(message.text, /Westlands|Nairobi CBD|Subtotal|Delivery:/)
  assert.match(message.html, /M-Pesa receipt/)
  assert.match(message.html, /FOOTBALL KITS · PAYMENT CONFIRMATION/)
  assert.doesNotMatch(message.html, /Westlands|Nairobi CBD|Subtotal|Delivery/)
  assert.match(message.html, /alt="MATRIX"/)
})