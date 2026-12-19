import { db } from './database.js'
import { recordProviderMeasurement } from '../modules/operations/monitoring-recorder.js'
import { env } from './env.js'
import { emailDeliveryLogs } from '../database/schema.js'
import nodemailer from 'nodemailer'

export type EmailNotificationType = 'email_verification' | 'password_reset' | 'order_created' | 'order_paid' | 'order_update' | 'admin_order_placed' | 'security_notice' | 'marketing_campaign' | 'administrator_decision'

type EmailLogStatus = 'queued' | 'accepted' | 'delivered' | 'rejected' | 'failed'

export type EmailSendResult = {
  accepted: boolean
  status: 'accepted' | 'skipped' | 'failed'
  providerMessageId?: string
  reason?: string
}

export type SendTransactionalEmailOptions = {
  to: string
  subject: string
  text: string
  html: string
  notificationType: EmailNotificationType
  userId?: number
  orderId?: number
}

export type OrderEmailKind = 'order_paid' | 'order_update' | 'admin_order_placed'
export type OrderEmailDetails = {
  orderNumber: string
  customerName: string
  customerEmail: string
  customerPhone: string
  deliveryAddress: string
  deliveryZone: string
  status: string
  paymentMethod: string
  paymentStatus: string
  paymentReceipt: string
  subtotal: string
  deliveryFee: string
  discount: string
  total: string
  items: { name: string; size: string; quantity: number; unitPrice: string }[]
}

function getFromAddress() {
  return env.EMAIL_FROM || 'KitCulture <noreply@localhost>'
}

export function transactionalEmailConfigured() {
  if (env.EMAIL_PROVIDER === 'smtp') return Boolean(env.SMTP_HOST && env.SMTP_PORT && env.EMAIL_FROM)
  if (env.EMAIL_PROVIDER === 'resend') return Boolean(env.EMAIL_FROM && env.RESEND_API_KEY)
  return false
}

export function buildAbsoluteUrl(path: string) {
  const base = env.APP_BASE_URL ?? env.APP_URL ?? env.CLIENT_ORIGIN ?? 'http://localhost:5173'
  return new URL(path.replace(/^\/+/, ''), `${base.replace(/\/$/, '')}/`).toString()
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function renderMatrixEmailDocument(subject: string, eyebrow: string, bodyHtml: string) {
  const logoUrl = escapeHtml(buildAbsoluteUrl('/matrix-full-logo.png'))
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(subject)}</title></head><body style="margin:0;padding:24px 12px;background:#edf2f6;font-family:Arial,Helvetica,sans-serif;color:#18324b"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;margin:0 auto;border-collapse:collapse;background:#fff;border:1px solid #dce4ec"><tr><td style="padding:20px 26px;background:#071f3d;border-bottom:4px solid #d7ad45"><img src="${logoUrl}" width="190" alt="MATRIX" style="display:block;width:190px;max-width:100%;height:auto;border:0"><p style="margin:9px 0 0;color:#d9e5f1;font-size:10px;letter-spacing:1px">${escapeHtml(eyebrow)}</p></td></tr><tr><td style="padding:26px">${bodyHtml}<p style="margin:24px 0 0;padding-top:14px;border-top:1px solid #e6ebf0;color:#718096;font-size:11px;line-height:1.5">Automated message from MATRIX. Never share your password, M-Pesa PIN, or one-time codes.</p></td></tr></table></body></html>`
}

export function renderHtmlEmail(subject: string, bodyHtml: string) {
  return renderMatrixEmailDocument(subject, 'SHOP · DISCOVER · TRADE', `<h1 style="margin:0 0 16px;font-size:23px;line-height:1.3;color:#102b48">${escapeHtml(subject)}</h1>${bodyHtml}`)
}

async function persistEmailLog(input: SendTransactionalEmailOptions, status: EmailLogStatus, providerMessageId?: string, errorCategory?: string, errorMessage?: string) {
  if (!db) return
  try {
    await db.insert(emailDeliveryLogs).values({
      userId: input.userId ?? null,
      orderId: input.orderId ?? null,
      notificationType: input.notificationType,
      recipientEmail: input.to,
      providerMessageId: providerMessageId ?? null,
      status,
      attempts: 1,
      lastAttemptAt: new Date(),
      errorCategory: errorCategory ?? null,
      errorMessage: errorMessage ?? null,
    })
  } catch {
    // The email log is optional; do not fail the request if the database is temporarily unavailable.
  }
}

export async function sendTransactionalEmail(input: SendTransactionalEmailOptions): Promise<EmailSendResult> {
  if (env.EMAIL_PROVIDER === 'smtp') {
    if (!env.SMTP_HOST || !env.SMTP_PORT || !env.EMAIL_FROM) {
      await persistEmailLog(input, 'failed', undefined, 'configuration_error', 'SMTP delivery is not configured.')
      return { accepted: false, status: 'failed', reason: 'EMAIL_PROVIDER_NOT_CONFIGURED' }
    }
    const startedAt = Date.now()
    try {
      const secure = env.SMTP_SECURE ?? false
      const transport = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure,
        requireTLS: env.SMTP_REQUIRE_TLS ?? (!secure && env.SMTP_PORT === 2525 ? true : undefined),
        auth: env.SMTP_USER || env.SMTP_PASS ? { user: env.SMTP_USER ?? '', pass: env.SMTP_PASS ?? '' } : undefined,
        connectionTimeout: 15_000,
        greetingTimeout: 15_000,
        socketTimeout: 15_000,
      })
      const result = await transport.sendMail({ from: getFromAddress(), to: input.to, subject: input.subject, text: input.text, html: input.html })
      recordProviderMeasurement({ provider: 'smtp', operation: 'email_submit', durationMs: Date.now() - startedAt, outcome: result.accepted.length ? 'accepted_by_provider' : 'rejected' })
      await persistEmailLog(input, result.accepted.length ? 'accepted' : 'failed', result.messageId)
      return result.accepted.length ? { accepted: true, status: 'accepted', providerMessageId: result.messageId } : { accepted: false, status: 'failed', reason: 'SMTP_RECIPIENT_REJECTED' }
    } catch (error) {
      recordProviderMeasurement({ provider: 'smtp', operation: 'email_submit', durationMs: Date.now() - startedAt, outcome: 'network_error' })
      const smtpError = error as { code?: string; responseCode?: number }
      const reason = smtpError.code === 'EAUTH' || smtpError.responseCode === 535
        ? 'SMTP_AUTH_FAILED'
        : smtpError.responseCode === 550 || smtpError.code === 'EENVELOPE'
          ? 'SMTP_RECIPIENT_REJECTED'
          : smtpError.code === 'ETIMEDOUT' || smtpError.code === 'ECONNECTION' || smtpError.code === 'ENOTFOUND'
            ? 'SMTP_CONNECTION_FAILED'
            : 'SMTP_DELIVERY_FAILED'
      await persistEmailLog(input, 'failed', undefined, 'smtp_error', error instanceof Error ? error.name : 'SMTP delivery failed.')
      return { accepted: false, status: 'failed', reason }
    }
  }

  if (env.EMAIL_PROVIDER === 'disabled' || !env.EMAIL_FROM || !env.RESEND_API_KEY) {
    await persistEmailLog(input, 'queued')
    return { accepted: false, status: 'skipped', reason: 'EMAIL_PROVIDER_DISABLED' }
  }

  const payload = {
    from: getFromAddress(),
    to: [input.to],
    subject: input.subject,
    text: input.text,
    html: input.html,
    reply_to: env.EMAIL_REPLY_TO || undefined,
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15_000)
  const startedAt = Date.now()
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
    recordProviderMeasurement({ provider: 'resend', operation: 'email_submit', durationMs: Date.now() - startedAt, outcome: response.ok ? 'accepted_by_provider' : 'rejected', httpStatus: response.status })
    const data = await response.json().catch(() => ({})) as { id?: string; message?: string }
    if (!response.ok) {
      const reason = data.message ?? `Provider rejected the email request (${response.status}).`
      await persistEmailLog(input, 'failed', undefined, 'provider_error', reason)
      return { accepted: false, status: 'failed', reason }
    }
    await persistEmailLog(input, 'accepted', data.id)
    return { accepted: true, status: 'accepted', providerMessageId: data.id }
  } catch (error) {
    recordProviderMeasurement({ provider: 'resend', operation: 'email_submit', durationMs: Date.now() - startedAt, outcome: error instanceof Error && error.name === 'AbortError' ? 'timeout' : 'network_error' })
    const message = error instanceof Error ? error.message : 'Email delivery could not be completed.'
    await persistEmailLog(input, 'failed', undefined, 'network_error', message)
    return { accepted: false, status: 'failed', reason: message }
  } finally {
    clearTimeout(timeout)
  }
}

export function customerEmailTemplate({
  title,
  intro,
  actionLabel,
  actionUrl,
  footer,
}: {
  title: string
  intro: string
  actionLabel: string
  actionUrl: string
  footer: string
}) {
  const safeIntro = escapeHtml(intro).replace(/\n/g, '<br>')
  const safeFooter = escapeHtml(footer).replace(/\n/g, '<br>')
  const safeActionLabel = escapeHtml(actionLabel)
  return renderHtmlEmail(title, `
    <p style="font-size:16px;line-height:1.6;margin:0 0 16px;color:#374151">${safeIntro}</p>
    <div style="text-align:center;margin:28px 0"><a href="${escapeHtml(actionUrl)}" style="display:inline-block;background:#0b6a3b;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:6px;font-weight:700">${safeActionLabel}</a></div>
    <p style="font-size:14px;line-height:1.6;color:#4b5563;margin:0">${safeFooter}</p>
  `)
}

export function renderOrderEmail(kind: OrderEmailKind, order: OrderEmailDetails) {
  const status = order.status.replaceAll('_', ' ')
  const subject = kind === 'admin_order_placed'
    ? `MATRIX order placed · ${order.orderNumber}`
    : kind === 'order_paid'
      ? `Payment confirmed · ${order.orderNumber}`
      : `MATRIX order update · ${order.orderNumber}`
  const title = kind === 'admin_order_placed' ? 'New kit order received'
    : kind === 'order_paid' ? 'Payment confirmed'
      : 'Your order has been updated'
  const intro = kind === 'admin_order_placed'
    ? 'A customer has placed a football kit order. Review the customer, items, payment, and delivery details below.'
    : kind === 'order_paid'
      ? 'Your M-Pesa payment has been verified successfully.'
      : `Your order is now ${status}. We will keep you informed as it moves through fulfillment.`
  const amount = (value: string) => `KES ${Number(value).toLocaleString('en-KE', { maximumFractionDigits: 2 })}`
  const escape = (value: string) => escapeHtml(value || 'Not provided')
  const itemRows = order.items.map((item) => {
    const lineTotal = Number(item.unitPrice) * item.quantity
    return `<tr><td style="padding:11px 12px;border-bottom:1px solid #e6ebf0;color:#18324b;font-size:13px"><strong>${escape(item.name)}</strong><br><span style="color:#68798b">Size ${escape(item.size)} · Qty ${item.quantity}</span></td><td align="right" style="padding:11px 12px;border-bottom:1px solid #e6ebf0;color:#18324b;font-size:13px;white-space:nowrap">${escape(amount(String(lineTotal)))}</td></tr>`
  }).join('')
  const row = (label: string, value: string) => `<tr><th align="left" style="width:38%;padding:9px 12px;border-bottom:1px solid #e6ebf0;color:#68798b;font-size:12px;font-weight:600">${escape(label)}</th><td style="padding:9px 12px;border-bottom:1px solid #e6ebf0;color:#18324b;font-size:12px;overflow-wrap:anywhere">${escape(value)}</td></tr>`
  if (kind === 'order_paid') {
    const text = [
      `Hello ${order.customerName || 'there'},`,
      `Payment confirmed for order ${order.orderNumber}.`,
      ...order.items.map((item) => `${item.name} · size ${item.size} × ${item.quantity}`),
      `Total paid: ${amount(order.total)}`,
      ...(order.paymentReceipt ? [`M-Pesa receipt: ${order.paymentReceipt}`] : []),
      'MATRIX · Football kits, delivered with care.',
    ].join('\n\n')
    const body = `<p style="margin:0 0 8px;color:#62748a;font-size:13px">Hello ${escape(order.customerName || 'there')}</p><h1 style="margin:0 0 10px;color:#102b48;font-size:23px;line-height:1.3">Payment confirmed</h1><p style="margin:0 0 18px;color:#52677c;font-size:14px;line-height:1.6">Your payment is confirmed. We’ll email you when your order status changes.</p><p style="margin:0 0 12px;color:#18324b;font-size:13px"><strong>Order ${escape(order.orderNumber)}</strong></p><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse">${itemRows}<tr><th align="left" style="padding:12px;color:#18324b;font-size:13px">Total paid</th><td align="right" style="padding:12px;color:#0b6a3b;font-size:16px;font-weight:800">${escape(amount(order.total))}</td></tr>${order.paymentReceipt ? row('M-Pesa receipt', order.paymentReceipt) : ''}</table>`
    return { subject, text, html: renderMatrixEmailDocument(subject, 'FOOTBALL KITS · PAYMENT CONFIRMATION', body) }
  }
  const customerRows = kind === 'admin_order_placed'
    ? `${row('Customer', order.customerName)}${row('Email', order.customerEmail)}${row('Phone', order.customerPhone)}${row('Delivery area', order.deliveryZone)}${row('Delivery address', order.deliveryAddress)}${row('Payment status', order.paymentStatus)}`
    : `${row('Order status', status)}${row('Payment method', order.paymentMethod)}${order.paymentReceipt ? row('M-Pesa receipt', order.paymentReceipt) : ''}`
  const totalRows = `${row('Subtotal', amount(order.subtotal))}${Number(order.discount) > 0 ? row('Discount', `-${amount(order.discount)}`) : ''}${row('Delivery', amount(order.deliveryFee))}<tr><th align="left" style="padding:12px;color:#18324b;font-size:13px">Total</th><td align="right" style="padding:12px;color:#0b6a3b;font-size:16px;font-weight:800">${escape(amount(order.total))}</td></tr>`
  const text = [
    `Hello ${order.customerName || 'there'},`,
    intro,
    `Order: ${order.orderNumber}`,
    `Status: ${status}`,
    ...order.items.map((item) => `${item.name} · size ${item.size} × ${item.quantity} · ${amount(String(Number(item.unitPrice) * item.quantity))}`),
    `Total: ${amount(order.total)}`,
    ...(kind === 'admin_order_placed' ? [`Customer email: ${order.customerEmail}`, `Customer phone: ${order.customerPhone}`, `Delivery area: ${order.deliveryZone}`, `Delivery address: ${order.deliveryAddress}`, `Payment status: ${order.paymentStatus}`] : []),
    '',
    'MATRIX · Football kits, delivered with care.',
  ].join('\n\n')
  const body = `<p style="margin:0 0 8px;color:#62748a;font-size:13px">${kind === 'admin_order_placed' ? 'Sales team notification' : `Hello ${escape(order.customerName || 'there')}`}</p><h1 style="margin:0 0 10px;color:#102b48;font-size:23px;line-height:1.3">${escapeHtml(title)}</h1><p style="margin:0 0 22px;color:#52677c;font-size:14px;line-height:1.65">${escapeHtml(intro)}</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 18px;border-collapse:collapse;background:#f7f9fb"><tr><th align="left" style="padding:11px 12px;color:#68798b;font-size:12px;font-weight:600">Order number</th><td align="right" style="padding:11px 12px;color:#102b48;font-size:13px;font-weight:800">${escape(order.orderNumber)}</td></tr>${customerRows}</table><h2 style="margin:22px 0 8px;color:#102b48;font-size:15px">Items ordered</h2><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse">${itemRows}${totalRows}</table><p style="margin:22px 0 0;color:#62748a;font-size:12px;line-height:1.6">${kind === 'admin_order_placed' ? 'Please follow up with the customer and update the order status in the Kits admin portal.' : 'For help with this order, reply to this email or visit the MATRIX kits store.'}</p>`
  const eyebrow = kind === 'admin_order_placed' ? 'FOOTBALL KITS · SALES NOTIFICATION' : 'FOOTBALL KITS · ORDER UPDATE'
  return { subject, text, html: renderMatrixEmailDocument(subject, eyebrow, body) }
}
