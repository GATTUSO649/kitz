import nodemailer from 'nodemailer'

export type MarketplaceEmailKind =
  | 'product_submission_received'
  | 'publication_payment_initiated'
  | 'publication_payment_success'
  | 'product_published'
  | 'product_publication_failed'
  | 'product_removed'
  | 'contact_unlock_payment_initiated'
  | 'contact_unlock_payment_success'
  | 'contact_details_unlocked'
  | 'payment_unsuccessful'
  | 'payment_receipt'
  | 'admin_new_submission'
  | 'admin_publication_success'
  | 'admin_payment_failure'
  | 'admin_product_report'
  | 'admin_marketplace_activity'
  | 'seller_account_verification'
  | 'seller_password_reset'
  | 'seller_password_reset_completed'
  | 'matrix_password_reset'
  | 'matrix_password_reset_completed'
  | 'marketplace_admin_invitation'
  | 'marketplace_admin_verification'
  | 'admin_custom_message'
  | 'shop_rental_application_received'
  | 'shop_rental_application_approved'
  | 'shop_rental_application_declined'
  | 'shop_rental_application_information_required'
  | 'shop_account_activation'
  | 'rental_invoice_created'

export type MarketplaceEmailInput = {
  to: string
  kind: MarketplaceEmailKind
  data: Record<string, string | number | null | undefined>
}

export type MarketplaceEmailDelivery =
  | { status: 'sent'; providerMessageId?: string }
  | { status: 'retry'; code: string }
  | { status: 'failed'; code: string }
  | { status: 'uncertain'; code: string }

type MailMessage = { from: { name: string; address: string }; to: string; subject: string; text: string; html: string; replyTo?: string }
type SmtpOptions = { host: string; port: number; user: string; pass: string; secure: boolean; requireTLS: boolean }
type ResendResult = { status: number; id?: string }
type Dependencies = {
  env?: NodeJS.ProcessEnv
  sendSmtp?: (options: SmtpOptions, message: MailMessage) => Promise<{ accepted: string[]; messageId?: string }>
  sendResend?: (apiKey: string, message: MailMessage) => Promise<ResendResult>
}

const eventCopy: Record<MarketplaceEmailKind, { subject: string; intro: string }> = {
  product_submission_received: { subject: 'We received your MarketHub listing', intro: 'Your listing has been received and is waiting for publication payment.' },
  publication_payment_initiated: { subject: 'MarketHub publication payment started', intro: 'An M-Pesa publication prompt was requested. Your listing remains unpublished until payment is verified.' },
  publication_payment_success: { subject: 'MarketHub payment confirmed', intro: 'Your publication payment was verified successfully.' },
  product_published: { subject: 'Your MarketHub listing is live', intro: 'Your listing has been published and is available to buyers.' },
  product_publication_failed: { subject: 'MarketHub publication payment was not completed', intro: 'The payment was not verified. Your listing remains unpublished.' },
  product_removed: { subject: 'An update about your MarketHub listing', intro: 'An administrator has removed your listing from the marketplace.' },
  contact_unlock_payment_initiated: { subject: 'MarketHub contact payment started', intro: 'An M-Pesa contact-unlock prompt was requested. Seller contact remains protected until payment is verified.' },
  contact_unlock_payment_success: { subject: 'MarketHub | Contact access payment confirmed', intro: 'Your payment has been verified and the seller contact details are available below.' },
  contact_details_unlocked: { subject: 'MarketHub seller contact unlocked', intro: 'Your verified payment unlocked seller contact for the listing below.' },
  payment_unsuccessful: { subject: 'MarketHub payment was not completed', intro: 'The payment was not verified. No paid marketplace action was completed.' },
  payment_receipt: { subject: 'Your MarketHub payment receipt', intro: 'This is confirmation of a marketplace payment verified by M-Pesa.' },
  admin_new_submission: { subject: 'MarketHub: new listing submission', intro: 'A new listing is awaiting publication payment.' },
  admin_publication_success: { subject: 'MarketHub: listing published', intro: 'A publication payment was verified and the listing was published.' },
  admin_payment_failure: { subject: 'MarketHub: payment not completed', intro: 'A marketplace payment did not complete successfully.' },
  admin_product_report: { subject: 'MarketHub: listing report received', intro: 'A buyer submitted a report for a marketplace listing.' },
  admin_marketplace_activity: { subject: 'MarketHub marketplace activity alert', intro: 'An important marketplace event requires attention.' },
  seller_account_verification: { subject: 'Verify your MarketHub seller account', intro: 'Confirm your email address to activate your seller account.' },
  seller_password_reset: { subject: 'Reset your MarketHub seller password', intro: 'Use this one-time link to choose a new password. It expires in one hour.' },
  seller_password_reset_completed: { subject: 'Your MarketHub seller password was changed', intro: 'Your seller account password was changed. All existing seller sessions have been signed out.' },
  matrix_password_reset: { subject: 'Reset your MATRIX account password', intro: 'Use this one-time link to choose a new MATRIX password. It expires in 30 minutes.' },
  matrix_password_reset_completed: { subject: 'Your MATRIX password was changed', intro: 'Your MATRIX account password was changed. All existing sessions have been signed out.' },
  marketplace_admin_invitation: { subject: 'MATRIX second-hand admin invitation', intro: 'A marketplace Super Admin invited you to manage second-hand listings.' },
  marketplace_admin_verification: { subject: 'Verify your MarketHub administrator account', intro: 'Your password is set. Confirm your email address to activate Second-hand admin access.' },
  admin_custom_message: { subject: 'A message from MarketHub', intro: '' },
  shop_rental_application_received: { subject: 'We received your MarketHub shop rental application', intro: 'Your application has been received and is awaiting review.' },
  shop_rental_application_approved: { subject: 'Your Market Hub rental shop application has been approved', intro: 'Your shop rental application has been approved. Create your rental seller account using the secure button below. The link expires 72 hours after approval and after one successful account creation.' },
  shop_rental_application_declined: { subject: 'An update on your MarketHub shop rental application', intro: 'Your application was not approved at this time.' },
  shop_rental_application_information_required: { subject: 'More information needed for your MarketHub shop application', intro: 'The review team needs additional information before continuing.' },
  shop_account_activation: { subject: 'Create your rental seller account', intro: 'Create your rental seller account using this secure link. The link expires 72 hours after approval and after one successful account creation; email verification continues automatically before you sign in.' },
  rental_invoice_created: { subject: 'New MarketHub rental invoice', intro: 'A new monthly rental invoice has been generated for your assigned shop.' },
}

function safeValue(value: unknown, maximum = 240): string {
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  const withoutControls = Array.from(String(value), (character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127 ? ' ' : character).join('')
  return withoutControls.replace(/\s+/g, ' ').trim().slice(0, maximum)
}

export function escapeMarketplaceHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

function renderMatrixEmailShell(subject: string, eyebrow: string, bodyHtml: string, footerText = 'Automated message from MATRIX. Never share passwords, payment PINs, or one-time codes.') {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeMarketplaceHtml(subject)}</title></head><body style="margin:0;padding:24px 12px;background:#edf2f6;color:#18324b;font-family:Arial,Helvetica,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;margin:0 auto;border-collapse:collapse;background:#fff;border:1px solid #dce4ec"><tr><td style="padding:20px 26px;background:#071f3d;border-bottom:4px solid #d7ad45"><strong style="color:#fff;font-size:22px;letter-spacing:1px">MATRIX</strong><p style="margin:6px 0 0;color:#d9e5f1;font-size:10px;letter-spacing:1px">SHOP · DISCOVER · TRADE</p><p style="margin:8px 0 0;color:#fff;font-size:10px">${escapeMarketplaceHtml(eyebrow)}</p></td></tr><tr><td style="padding:26px">${bodyHtml}<p style="margin:24px 0 0;padding-top:14px;border-top:1px solid #e6ebf0;color:#718096;font-size:11px;line-height:1.5">${escapeMarketplaceHtml(footerText)}</p></td></tr></table></body></html>`
}

function renderContactUnlockConfirmation(input: MarketplaceEmailInput): { subject: string; text: string; html: string } {
  const payerName = safeValue(input.data.payerName, 120) || 'Customer'
  const listingTitle = safeValue(input.data.title, 160) || 'Marketplace listing'
  const reference = safeValue(input.data.reference, 40)
  const amount = safeValue(input.data.amountKes, 20)
  const sellerName = safeValue(input.data.sellerName, 120)
  const sellerPhone = safeValue(input.data.sellerPhone, 24)
  const sellerPhoneHref = sellerPhone.replace(/[^\d+]/g, '')
  const sellerWhatsApp = safeValue(input.data.sellerWhatsApp, 24).replace(/\D/g, '')
  const sellerEmail = safeValue(input.data.sellerEmail, 254)
  const sellerEmailHref = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sellerEmail) ? sellerEmail : ''
  const sellerLocation = safeValue(input.data.sellerLocation, 240)
  const sellerRows: { label: string; value: string; destination?: string }[] = []
  if (sellerName) sellerRows.push({ label: 'Seller', value: sellerName })
  if (sellerPhone) sellerRows.push({ label: 'Phone', value: sellerPhone, destination: `tel:${sellerPhoneHref}` })
  if (sellerWhatsApp) sellerRows.push({ label: 'WhatsApp', value: 'Message seller', destination: `https://wa.me/${sellerWhatsApp}` })
  if (sellerEmailHref) sellerRows.push({ label: 'Email', value: sellerEmailHref, destination: `mailto:${sellerEmailHref}` })
  if (sellerLocation) sellerRows.push({ label: 'Location', value: sellerLocation })
  const sellerHtml = sellerRows.map(({ label, value, destination }) => {
    const content = destination
      ? `<a href="${escapeMarketplaceHtml(destination)}" style="color:#17643e;text-decoration:underline">${escapeMarketplaceHtml(value)}</a>`
      : escapeMarketplaceHtml(value)
    return `<tr><th align="left" style="padding:8px 12px;color:#68756f;font-size:13px;font-weight:600">${escapeMarketplaceHtml(label)}</th><td style="padding:8px 12px;color:#1d2b24;font-size:13px">${content}</td></tr>`
  }).join('')
  const text = [
    `Hello ${payerName},`,
    eventCopy.contact_unlock_payment_success.intro,
    `Listing: ${listingTitle}`,
    ...(reference ? [`Payment reference: ${reference}`] : []),
    ...(amount ? [`Amount paid: KSh ${amount}`] : []),
    'Seller contact details:',
    ...(sellerName ? [`Name: ${sellerName}`] : []),
    ...(sellerPhone ? [`Phone: ${sellerPhone}`] : []),
    ...(sellerWhatsApp ? [`WhatsApp: https://wa.me/${sellerWhatsApp}`] : []),
    ...(sellerEmailHref ? [`Email: ${sellerEmailHref}`] : []),
    ...(sellerLocation ? [`Location: ${sellerLocation}`] : []),
    '',
    'MarketHub Kenya | This message confirms a verified M-PESA transaction. Never share your M-PESA PIN or one-time codes.',
  ].join('\n\n')
  const body = `<p style="margin:0 0 8px;color:#62748a;font-size:13px">Hello ${escapeMarketplaceHtml(payerName)},</p><h1 style="margin:0 0 12px;color:#102b48;font-size:22px;line-height:1.3">Contact access confirmed</h1><p style="margin:0 0 22px;color:#52677c;font-size:14px;line-height:1.65">${escapeMarketplaceHtml(eventCopy.contact_unlock_payment_success.intro)}</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border:1px solid #dce4ec;background:#f7f9fb"><tr><th align="left" style="padding:10px 12px;color:#68798b;font-size:13px;font-weight:600">Listing</th><td style="padding:10px 12px;color:#18324b;font-size:13px">${escapeMarketplaceHtml(listingTitle)}</td></tr>${reference ? `<tr><th align="left" style="padding:8px 12px;color:#68798b;font-size:13px;font-weight:600">Payment reference</th><td style="padding:8px 12px;color:#18324b;font-size:13px">${escapeMarketplaceHtml(reference)}</td></tr>` : ''}${amount ? `<tr><th align="left" style="padding:8px 12px;color:#68798b;font-size:13px;font-weight:600">Amount paid</th><td style="padding:8px 12px;color:#18324b;font-size:13px">KSh ${escapeMarketplaceHtml(amount)}</td></tr>` : ''}</table><h2 style="margin:25px 0 8px;color:#102b48;font-size:16px">Seller contact details</h2><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border:1px solid #dce4ec">${sellerHtml || '<tr><td style="padding:12px;color:#62748a;font-size:13px">Contact the seller from the listing page.</td></tr>'}</table>`
  const html = renderMatrixEmailShell(eventCopy.contact_unlock_payment_success.subject, 'VERIFIED PAYMENT', body, 'This message confirms a verified M-PESA transaction. MATRIX will never ask for your PIN or one-time codes.')
  return { subject: eventCopy.contact_unlock_payment_success.subject, text, html }
}

export function renderMarketplaceEmail(input: MarketplaceEmailInput): { subject: string; text: string; html: string } {
  const copy = eventCopy[input.kind]
  if (input.kind === 'rental_invoice_created') {
    const reference = safeValue(input.data.reference, 32)
    const period = safeValue(input.data.period, 7)
    const amountKes = typeof input.data.amountKes === 'number' ? input.data.amountKes : Number(input.data.amountKes ?? 0)
    const text = `${copy.intro}\n\nInvoice: ${reference}\nBilling period: ${period}\nAmount: KSh ${amountKes.toLocaleString('en-KE')}\n\nMarketHub Kenya`
    const html = renderMatrixEmailShell(copy.subject, 'SHOP RENTAL · INVOICE', `<h1 style="margin:0 0 14px;color:#102b48;font-size:22px">${escapeMarketplaceHtml(copy.subject)}</h1><p style="margin:0 0 16px;color:#52677c;font-size:14px;line-height:1.6">${escapeMarketplaceHtml(copy.intro)}</p><p><strong>Invoice:</strong> ${escapeMarketplaceHtml(reference)}</p><p><strong>Billing period:</strong> ${escapeMarketplaceHtml(period)}</p><p><strong>Amount:</strong> KSh ${escapeMarketplaceHtml(amountKes.toLocaleString('en-KE'))}</p>`)
    return { subject: copy.subject, text, html }
  }
  if (input.kind === 'contact_unlock_payment_success') return renderContactUnlockConfirmation(input)
  if (input.kind === 'shop_rental_application_received' || input.kind === 'shop_rental_application_approved' || input.kind === 'shop_rental_application_declined' || input.kind === 'shop_rental_application_information_required' || input.kind === 'shop_account_activation') {
    const name = safeValue(input.data.name, 160)
    const businessName = safeValue(input.data.businessName, 160)
    const shopName = safeValue(input.data.shopName, 160)
    const applicationReference = safeValue(input.data.applicationReference, 32)
    const reason = safeValue(input.data.reason, 1000)
    const message = safeValue(input.data.message, 1000)
    const actionUrl = safeValue(input.data.actionUrl, 2048)
    let safeActionUrl = ''
    try {
      const url = new URL(actionUrl)
      if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) safeActionUrl = url.toString()
    } catch { /* Activation URLs are omitted if absent or invalid. */ }
    const details = [
      ...(name ? [`Hello ${name},`] : []),
      copy.intro,
      ...(businessName ? [`Business: ${businessName}`] : []),
      ...(shopName ? [`Shop: ${shopName}`] : []),
      ...(applicationReference ? [`Application: ${applicationReference}`] : []),
      ...(reason ? [`Reason: ${reason}`] : []),
      ...(message ? [`Information requested: ${message}`] : []),
      ...(safeActionUrl ? [`Continue: ${safeActionUrl}`] : []),
    ]
    const actionLabel = input.kind === 'shop_account_activation' || (input.kind === 'shop_rental_application_approved' && safeActionUrl) ? 'Create account' : 'View application status'
    const actionLink = safeActionUrl ? `<p style="margin:24px 0"><a href="${escapeMarketplaceHtml(safeActionUrl)}" style="display:inline-block;padding:12px 18px;background:#078e3b;color:#fff;text-decoration:none;font-weight:700">${actionLabel}</a></p>` : ''
    const htmlDetails = details.map((line) => `<p style="margin:0 0 14px;line-height:1.6;color:#25332d">${escapeMarketplaceHtml(line)}</p>`).join('')
    return {
      subject: copy.subject,
      text: `${details.join('\n\n')}\n\nMarketHub Kenya`,
      html: renderMatrixEmailShell(copy.subject, 'MARKETPLACE · SHOP APPLICATION', `${htmlDetails}${actionLink}`),
    }
  }
  if (input.kind === 'admin_custom_message') {
    const subject = safeValue(input.data.subject, 180) || copy.subject
    const body = typeof input.data.body === 'string'
      ? input.data.body.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, 5000).trim()
      : ''
    const htmlBody = body.split('\n').map((line) => `<p style="margin:0 0 14px;line-height:1.6;color:#25332d">${escapeMarketplaceHtml(line) || '&nbsp;'}</p>`).join('')
    return {
      subject,
      text: `${body}\n\nMarketHub Kenya`,
      html: renderMatrixEmailShell(subject, 'MARKETPLACE · ADMIN MESSAGE', htmlBody, 'This message was sent by an authorized MATRIX administrator.'),
    }
  }
  const name = safeValue(input.data.name, 120)
  const title = safeValue(input.data.title, 160)
  const reference = safeValue(input.data.reference, 40)
  const amount = safeValue(input.data.amountKes, 20)
  const reason = safeValue(input.data.reason, 240)
  const actionUrl = safeValue(input.data.actionUrl, 2048)
  let safeActionUrl = ''
  try {
    const url = new URL(actionUrl)
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) safeActionUrl = url.toString()
  } catch { /* An absent or invalid action URL is omitted. */ }
  const actionLabel = input.kind === 'marketplace_admin_invitation' ? 'Complete administrator onboarding' : input.kind === 'seller_password_reset' ? 'Reset password' : 'Verify email address'
  const details = [
    ...(name ? [`Hello ${name},`] : []),
    copy.intro,
    ...(title ? [`Listing: ${title}`] : []),
    ...(reference ? [`Reference: ${reference}`] : []),
    ...(amount ? [`Amount: KSh ${amount}`] : []),
    ...(reason ? [`Details: ${reason}`] : []),
    ...(safeActionUrl ? [`Continue: ${safeActionUrl}`] : []),
  ]
  const htmlDetails = details.map((line) => `<p style="margin:0 0 14px;line-height:1.6;color:#25332d">${escapeMarketplaceHtml(line)}</p>`).join('')
  const actionLink = safeActionUrl ? `<p style="margin:24px 0"><a href="${escapeMarketplaceHtml(safeActionUrl)}" style="display:inline-block;padding:12px 18px;background:#078e3b;color:#fff;text-decoration:none;font-weight:700">${actionLabel}</a></p>` : ''
  return {
    subject: copy.subject,
    text: `${details.join('\n\n')}\n\nMarketHub Kenya`,
    html: renderMatrixEmailShell(copy.subject, 'MARKETPLACE · ACCOUNT NOTICE', `${htmlDetails}${actionLink}`),
  }
}

function brevoConfig(env: NodeJS.ProcessEnv): { smtp: SmtpOptions; from: { name: string; address: string } } | null {
  const port = Number(env.MARKETPLACE_BREVO_SMTP_PORT)
  const address = env.MARKETPLACE_BREVO_FROM_EMAIL?.trim()
  const name = safeValue(env.MARKETPLACE_BREVO_FROM_NAME || 'MarketHub', 120)
  const secure = env.MARKETPLACE_BREVO_SMTP_SECURE === 'true'
  if (!env.MARKETPLACE_BREVO_SMTP_HOST || !Number.isInteger(port) || port < 1 || port > 65_535
    || !env.MARKETPLACE_BREVO_SMTP_USER || !env.MARKETPLACE_BREVO_SMTP_PASSWORD || !address || !validRecipient(address)) return null
  return {
    smtp: {
      host: env.MARKETPLACE_BREVO_SMTP_HOST,
      port,
      user: env.MARKETPLACE_BREVO_SMTP_USER,
      pass: env.MARKETPLACE_BREVO_SMTP_PASSWORD,
      secure,
      requireTLS: env.MARKETPLACE_BREVO_SMTP_REQUIRE_TLS === 'true' || (!secure && (port === 2525 || port === 587)),
    },
    from: { name, address },
  }
}

function smtpFailure(error: unknown): MarketplaceEmailDelivery {
  const failure = error && typeof error === 'object' ? error as { code?: unknown; responseCode?: unknown } : {}
  if (typeof failure.responseCode === 'number' && failure.responseCode >= 400 && failure.responseCode < 500) return { status: 'retry', code: 'SMTP_TEMPORARY_REJECTION' }
  if (failure.code === 'EAUTH' || failure.code === 'EENVELOPE' || (typeof failure.responseCode === 'number' && failure.responseCode >= 500)) return { status: 'failed', code: 'SMTP_PERMANENT_REJECTION' }
  return { status: 'uncertain', code: 'SMTP_OUTCOME_UNKNOWN' }
}

function validRecipient(value: string): boolean {
  return value.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value)
}

function emailAddressFromHeader(value: string | undefined): string | undefined {
  if (!value) return undefined
  return value.match(/<\s*([^<>]+)\s*>/)?.[1]?.trim() ?? value.trim()
}

function emailNameFromHeader(value: string | undefined): string | undefined {
  if (!value) return undefined
  const match = value.match(/^\s*"?([^<>\"]+?)"?\s*<[^<>]+>\s*$/)
  return match?.[1]?.trim()
}

function sharedMarketplaceEmailEnvironment(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const provider = source.MARKETPLACE_EMAIL_PROVIDER && source.MARKETPLACE_EMAIL_PROVIDER !== 'disabled'
    ? source.MARKETPLACE_EMAIL_PROVIDER
    : source.EMAIL_PROVIDER ?? source.MARKETPLACE_EMAIL_PROVIDER ?? 'disabled'
  return {
    ...source,
    MARKETPLACE_EMAIL_PROVIDER: provider,
    MARKETPLACE_BREVO_SMTP_HOST: source.MARKETPLACE_BREVO_SMTP_HOST ?? source.SMTP_HOST,
    MARKETPLACE_BREVO_SMTP_PORT: source.MARKETPLACE_BREVO_SMTP_PORT ?? source.SMTP_PORT,
    MARKETPLACE_BREVO_SMTP_USER: source.MARKETPLACE_BREVO_SMTP_USER ?? source.SMTP_USER,
    MARKETPLACE_BREVO_SMTP_PASSWORD: source.MARKETPLACE_BREVO_SMTP_PASSWORD ?? source.SMTP_PASS,
    MARKETPLACE_BREVO_SMTP_SECURE: source.MARKETPLACE_BREVO_SMTP_SECURE ?? source.SMTP_SECURE,
    MARKETPLACE_BREVO_SMTP_REQUIRE_TLS: source.MARKETPLACE_BREVO_SMTP_REQUIRE_TLS ?? source.SMTP_REQUIRE_TLS,
    MARKETPLACE_BREVO_FROM_EMAIL: source.MARKETPLACE_BREVO_FROM_EMAIL ?? emailAddressFromHeader(source.EMAIL_FROM),
    MARKETPLACE_BREVO_FROM_NAME: source.MARKETPLACE_BREVO_FROM_NAME ?? emailNameFromHeader(source.EMAIL_FROM) ?? 'MATRIX',
    MARKETPLACE_EMAIL_REPLY_TO: source.MARKETPLACE_EMAIL_REPLY_TO ?? source.EMAIL_REPLY_TO,
  }
}

export function getMarketplaceEmailProviderStatus(environment: NodeJS.ProcessEnv = process.env): { provider: string; configured: boolean; code: string | null } {
  const env = sharedMarketplaceEmailEnvironment(environment)
  const provider = env.MARKETPLACE_EMAIL_PROVIDER ?? 'disabled'
  if (env.NODE_ENV === 'production' && provider !== 'smtp') return { provider, configured: false, code: 'BREVO_SMTP_REQUIRED' }
  if (provider === 'smtp') return { provider, configured: brevoConfig(env) !== null, code: brevoConfig(env) ? null : 'BREVO_SMTP_NOT_CONFIGURED' }
  if (provider === 'resend') {
    const configured = Boolean(env.MARKETPLACE_RESEND_API_KEY && env.MARKETPLACE_RESEND_FROM_EMAIL && validRecipient(env.MARKETPLACE_RESEND_FROM_EMAIL.trim()))
    return { provider, configured, code: configured ? null : 'RESEND_NOT_CONFIGURED' }
  }
  return { provider, configured: false, code: provider === 'disabled' ? 'EMAIL_PROVIDER_DISABLED' : 'EMAIL_PROVIDER_UNSUPPORTED' }
}

async function sendWithResend(message: MailMessage, env: NodeJS.ProcessEnv, dependencies: Dependencies): Promise<MarketplaceEmailDelivery> {
  const apiKey = env.MARKETPLACE_RESEND_API_KEY
  if (!apiKey || !env.MARKETPLACE_RESEND_FROM_EMAIL || !validRecipient(env.MARKETPLACE_RESEND_FROM_EMAIL.trim())) return { status: 'failed', code: 'RESEND_NOT_CONFIGURED' }
  const requestMessage: MailMessage = { ...message, from: { name: safeValue(env.MARKETPLACE_RESEND_FROM_NAME || 'MarketHub', 120), address: env.MARKETPLACE_RESEND_FROM_EMAIL.trim() } }
  try {
    const result = dependencies.sendResend
      ? await dependencies.sendResend(apiKey, requestMessage)
      : await (async () => {
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: `${requestMessage.from.name} <${requestMessage.from.address}>`,
            to: [requestMessage.to],
            subject: requestMessage.subject,
            text: requestMessage.text,
            html: requestMessage.html,
            ...(requestMessage.replyTo ? { reply_to: requestMessage.replyTo } : {}),
          }),
          signal: AbortSignal.timeout(15_000),
        })
        if (!response.ok) return { status: response.status }
        const body = await response.json() as { id?: string }
        return { status: response.status, id: body.id }
      })()
    if (result.status >= 200 && result.status < 300) return { status: 'sent', ...(result.id ? { providerMessageId: result.id } : {}) }
    if (result.status === 429) return { status: 'retry', code: 'RESEND_RATE_LIMITED' }
    if (result.status >= 500) return { status: 'uncertain', code: 'RESEND_OUTCOME_UNKNOWN' }
    return { status: 'failed', code: 'RESEND_REQUEST_REJECTED' }
  } catch {
    return { status: 'uncertain', code: 'RESEND_OUTCOME_UNKNOWN' }
  }
}

export async function sendMarketplaceEmail(input: MarketplaceEmailInput, dependencies: Dependencies = {}): Promise<MarketplaceEmailDelivery> {
  const env = sharedMarketplaceEmailEnvironment(dependencies.env ?? process.env)
  if (!validRecipient(input.to)) return { status: 'failed', code: 'INVALID_RECIPIENT' }
  const rendered = renderMarketplaceEmail(input)
  const provider = env.MARKETPLACE_EMAIL_PROVIDER ?? 'disabled'
  if (env.NODE_ENV === 'production' && provider !== 'smtp') return { status: 'failed', code: 'BREVO_SMTP_REQUIRED' }
  if (provider === 'smtp') {
    const config = brevoConfig(env)
    if (!config) return { status: 'failed', code: 'BREVO_SMTP_NOT_CONFIGURED' }
    const message: MailMessage = { from: config.from, to: input.to, ...rendered, ...(env.MARKETPLACE_EMAIL_REPLY_TO ? { replyTo: env.MARKETPLACE_EMAIL_REPLY_TO } : {}) }
    try {
      const result = dependencies.sendSmtp
        ? await dependencies.sendSmtp(config.smtp, message)
        : await nodemailer.createTransport({
          host: config.smtp.host,
          port: config.smtp.port,
          secure: config.smtp.secure,
          requireTLS: config.smtp.requireTLS,
          auth: { user: config.smtp.user, pass: config.smtp.pass },
          connectionTimeout: 15_000,
          greetingTimeout: 15_000,
          socketTimeout: 15_000,
        }).sendMail(message)
      return result.accepted.length ? { status: 'sent', providerMessageId: result.messageId } : { status: 'failed', code: 'SMTP_RECIPIENT_REJECTED' }
    } catch (error) {
      return smtpFailure(error)
    }
  }

  if (provider === 'resend') {
    const configuredFrom = env.MARKETPLACE_RESEND_FROM_EMAIL?.trim()
    const message: MailMessage = {
      from: { name: safeValue(env.MARKETPLACE_RESEND_FROM_NAME || 'MarketHub', 120), address: configuredFrom || 'invalid@example.invalid' },
      to: input.to,
      ...rendered,
      ...(env.MARKETPLACE_EMAIL_REPLY_TO ? { replyTo: env.MARKETPLACE_EMAIL_REPLY_TO } : {}),
    }
    return sendWithResend(message, env, dependencies)
  }

  return { status: 'failed', code: provider === 'disabled' ? 'EMAIL_PROVIDER_DISABLED' : 'EMAIL_PROVIDER_UNSUPPORTED' }
}