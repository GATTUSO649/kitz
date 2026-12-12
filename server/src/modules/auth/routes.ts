import { createHash, randomBytes } from 'node:crypto'
import { hash } from 'bcryptjs'
import { and, eq, gt, isNull } from 'drizzle-orm'
import { Router } from 'express'
import { z } from 'zod'
import { env, isAllowedClientOrigin } from '../../config/env.js'
import { db } from '../../config/database.js'
import { buildAbsoluteUrl, customerEmailTemplate, sendTransactionalEmail, transactionalEmailConfigured } from '../../config/email.js'
import { bcryptPasswordSchema, verifyPassword } from '../../config/password-policy.js'
import { customerSessionAbsoluteLifetimeMs, customerSessionIdleTimeoutMs, nextSessionExpiry } from '../../config/session-policy.js'
import { authenticate, authenticatedUser } from '../../middleware/authenticate.js'
import { emailVerificationTokens, passwordResetTokens, userSessions, users } from '../../database/schema.js'

export const authRouter = Router()
const sessionCookie = 'kc_session'
const verificationRequestAcknowledgement = { data: { accepted: true } } as const

export const registerSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: bcryptPasswordSchema(14),
  fullName: z.string().trim().min(2).max(160),
  phone: z.string().trim().max(20).optional(),
  marketingConsent: z.boolean().default(false),
})
export const loginSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(1).max(128),
})

function digestToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

function readSessionCookie(cookieHeader?: string) {
  const value = cookieHeader?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${sessionCookie}=`))
  if (!value) return null
  try { return decodeURIComponent(value.slice(sessionCookie.length + 1)) } catch { return null }
}

function setSessionCookie(response: Parameters<Parameters<typeof authRouter.get>[1]>[1], token: string) {
  response.cookie(sessionCookie, token, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/api/v1',
    maxAge: customerSessionIdleTimeoutMs,
  })
}

function rejectCrossOrigin(request: Parameters<Parameters<typeof authRouter.post>[1]>[0], response: Parameters<Parameters<typeof authRouter.post>[1]>[1]) {
  if (!isAllowedClientOrigin(request.get('origin'))) {
    response.status(403).json({ error: { code: 'ORIGIN_REJECTED', message: 'Request origin is not allowed.' } })
    return true
  }
  return false
}

async function issueVerificationEmail(userId: number, email: string) {
  if (!db) return
  const token = randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + env.EMAIL_VERIFICATION_TTL_MINUTES * 60_000)
  await db.delete(emailVerificationTokens).where(eq(emailVerificationTokens.userId, userId))
  await db.insert(emailVerificationTokens).values({
    userId,
    tokenHash: digestToken(token),
    expiresAt,
  })
  const verificationUrl = buildAbsoluteUrl(`/verify-email?token=${encodeURIComponent(token)}`)
  await sendTransactionalEmail({
    to: email,
    subject: 'Verify your KitCulture account',
    text: `Verify your KitCulture account using this link: ${verificationUrl}`,
    html: customerEmailTemplate({
      title: 'Verify your KitCulture account',
      intro: 'Welcome to KitCulture. Please verify your email address so you can sign in securely and receive updates about your orders.',
      actionLabel: 'Verify email',
      actionUrl: verificationUrl,
      footer: 'If you did not create this account, you can safely ignore this message.',
    }),
    notificationType: 'email_verification',
    userId,
  })
}

async function issuePasswordResetEmail(userId: number, email: string) {
  if (!db) return
  const token = randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + env.PASSWORD_RESET_TTL_MINUTES * 60_000)
  await db.delete(passwordResetTokens).where(eq(passwordResetTokens.userId, userId))
  await db.insert(passwordResetTokens).values({
    userId,
    tokenHash: digestToken(token),
    expiresAt,
  })
  const resetUrl = buildAbsoluteUrl(`/reset-password?token=${encodeURIComponent(token)}`)
  await sendTransactionalEmail({
    to: email,
    subject: 'Reset your KitCulture password',
    text: `Reset your KitCulture password using this link: ${resetUrl}`,
    html: customerEmailTemplate({
      title: 'Reset your KitCulture password',
      intro: 'You recently requested a password reset. Use the secure link below to choose a new password.',
      actionLabel: 'Reset password',
      actionUrl: resetUrl,
      footer: 'If you did not request this reset, keep your current password and reach out to support.',
    }),
    notificationType: 'password_reset',
    userId,
  })
}

export async function attemptPasswordResetDelivery(send: () => Promise<void>, requestId: string, logger: { warn: (fields: Record<string, unknown>, message: string) => void }) {
  try {
    await send()
  } catch (error) {
    logger.warn({
      requestId,
      operation: 'auth.password-reset-email',
      errorType: error instanceof Error ? error.name : 'unknown',
    }, 'Password reset delivery failed')
  }
}

authRouter.post('/register', async (request, response) => {
  if (rejectCrossOrigin(request, response)) return
  const input = registerSchema.safeParse(request.body)
  if (!input.success) {
    response.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Check the supplied account details.' } })
    return
  }
  if (!db) {
    response.status(503).json({ error: { code: 'DATABASE_UNAVAILABLE', message: 'Account services are not configured.' } })
    return
  }

  const passwordHash = await hash(input.data.password, 12)
  let created: { id: number } | undefined
  try {
    ;[created] = await db.insert(users).values({
      email: input.data.email,
      passwordHash,
      fullName: input.data.fullName,
      phone: input.data.phone || null,
      marketingConsentAt: input.data.marketingConsent ? new Date() : null,
    }).onConflictDoNothing({ target: users.email }).returning({ id: users.id })
  } catch (error) {
    request.log.error({ requestId: String(request.id), operation: 'auth.register.database', errorType: error instanceof Error ? error.name : 'unknown' }, 'Customer registration database insert failed')
    response.status(503).json({ error: { code: 'DATABASE_INSERT_FAILED', message: 'Account registration is temporarily unavailable.' } })
    return
  }

  if (created && transactionalEmailConfigured()) {
    try {
      await issueVerificationEmail(created.id, input.data.email)
    } catch {
      // Email delivery is optional for registration flow, but verification tokens remain available.
    }
  }

  response.status(202).json({ data: { registrationRequested: true } })
})

authRouter.post('/login', async (request, response) => {
  if (rejectCrossOrigin(request, response)) return
  const input = loginSchema.safeParse(request.body)
  if (!input.success) {
    response.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Email or password is invalid.' } })
    return
  }
  if (!db) {
    response.status(503).json({ error: { code: 'DATABASE_UNAVAILABLE', message: 'Account services are not configured.' } })
    return
  }

  const [user] = await db.select({ id: users.id, email: users.email, fullName: users.fullName, phone: users.phone, passwordHash: users.passwordHash, emailVerifiedAt: users.emailVerifiedAt })
    .from(users).where(eq(users.email, input.data.email)).limit(1)
  const passwordMatches = await verifyPassword(input.data.password, user?.passwordHash)
  if (!user || !passwordMatches) {
    response.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'The email address or password is incorrect. Please try again.' } })
    return
  }
  if (env.EMAIL_VERIFICATION_REQUIRED && !user.emailVerifiedAt) {
    response.status(403).json({ error: { code: 'EMAIL_NOT_VERIFIED', message: 'Verify your email address before signing in.' } })
    return
  }

  const token = randomBytes(32).toString('base64url')
  const createdAt = new Date()
  await db.insert(userSessions).values({
    userId: user.id,
    tokenHash: digestToken(token),
    expiresAt: new Date(Math.min(createdAt.getTime() + customerSessionIdleTimeoutMs, createdAt.getTime() + customerSessionAbsoluteLifetimeMs)),
    createdAt,
  })
  setSessionCookie(response, token)
  response.json({ data: { user: { id: user.id, email: user.email, fullName: user.fullName, phone: user.phone }, emailVerified: Boolean(user.emailVerifiedAt) } })
})

authRouter.post('/request-verification', async (request, response) => {
  if (rejectCrossOrigin(request, response)) return
  const input = z.object({ email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()) }).safeParse(request.body)
  if (!input.success) {
    response.status(400).json({ error: { code: 'INVALID_EMAIL', message: 'Enter a valid email address.' } })
    return
  }
  if (!db) {
    response.status(503).json({ error: { code: 'DATABASE_UNAVAILABLE', message: 'Account services are not configured.' } })
    return
  }
  const [user] = await db.select({ id: users.id, email: users.email, emailVerifiedAt: users.emailVerifiedAt }).from(users).where(eq(users.email, input.data.email)).limit(1)
  if (user && !user.emailVerifiedAt) {
    try {
      await issueVerificationEmail(user.id, user.email)
    } catch (error) {
      request.log.warn({
        requestId: String(request.id),
        operation: 'auth.email-verification',
        errorType: error instanceof Error ? error.name : 'unknown',
      }, 'Verification email delivery failed')
    }
  }
  response.json(verificationRequestAcknowledgement)
})

authRouter.post('/verify-email', async (request, response) => {
  if (rejectCrossOrigin(request, response)) return
  const input = z.object({ token: z.string().trim().min(1) }).safeParse(request.body)
  if (!input.success) {
    response.status(400).json({ error: { code: 'INVALID_TOKEN', message: 'The verification link is invalid or missing.' } })
    return
  }
  if (!db) {
    response.status(503).json({ error: { code: 'DATABASE_UNAVAILABLE', message: 'Account services are not configured.' } })
    return
  }

  const [tokenRecord] = await db.select({ id: emailVerificationTokens.id, userId: emailVerificationTokens.userId, expiresAt: emailVerificationTokens.expiresAt })
    .from(emailVerificationTokens)
    .where(and(eq(emailVerificationTokens.tokenHash, digestToken(input.data.token)), gt(emailVerificationTokens.expiresAt, new Date()), isNull(emailVerificationTokens.consumedAt)))
    .limit(1)

  if (!tokenRecord) {
    response.status(400).json({ error: { code: 'VERIFICATION_FAILED', message: 'This verification link has expired or is invalid.' } })
    return
  }

  await db.transaction(async (transaction) => {
    await transaction.update(users).set({ emailVerifiedAt: new Date() }).where(eq(users.id, tokenRecord.userId))
    await transaction.update(emailVerificationTokens).set({ consumedAt: new Date() }).where(eq(emailVerificationTokens.id, tokenRecord.id))
  })

  response.json({ data: { verified: true } })
})

authRouter.post('/forgot-password', async (request, response) => {
  if (rejectCrossOrigin(request, response)) return
  const input = z.object({ email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()) }).safeParse(request.body)
  if (!input.success) {
    response.status(400).json({ error: { code: 'INVALID_EMAIL', message: 'Enter a valid email address.' } })
    return
  }
  if (!db) {
    response.status(503).json({ error: { code: 'DATABASE_UNAVAILABLE', message: 'Account services are not configured.' } })
    return
  }

  const [user] = await db.select({ id: users.id, email: users.email }).from(users).where(eq(users.email, input.data.email)).limit(1)
  if (user) {
    await attemptPasswordResetDelivery(() => issuePasswordResetEmail(user.id, user.email), String(request.id), request.log)
  }

  response.json({ data: { emailSent: true } })
})

authRouter.post('/reset-password', async (request, response) => {
  if (rejectCrossOrigin(request, response)) return
  const input = z.object({ token: z.string().trim().min(1), password: bcryptPasswordSchema(14) }).safeParse(request.body)
  if (!input.success) {
    response.status(400).json({ error: { code: 'INVALID_RESET', message: 'Check the password and reset token details.' } })
    return
  }
  if (!db) {
    response.status(503).json({ error: { code: 'DATABASE_UNAVAILABLE', message: 'Account services are not configured.' } })
    return
  }

  const passwordHash = await hash(input.data.password, 12)
  const reset = await db.transaction(async (transaction) => {
    const now = new Date()
    const [tokenRecord] = await transaction.select({ id: passwordResetTokens.id, userId: passwordResetTokens.userId })
      .from(passwordResetTokens)
      .where(and(
        eq(passwordResetTokens.tokenHash, digestToken(input.data.token)),
        gt(passwordResetTokens.expiresAt, now),
        isNull(passwordResetTokens.consumedAt),
      ))
      .limit(1)
      .for('update')
    if (!tokenRecord) return false

    const consumed = await transaction.update(passwordResetTokens).set({ consumedAt: now }).where(and(
      eq(passwordResetTokens.id, tokenRecord.id),
      gt(passwordResetTokens.expiresAt, now),
      isNull(passwordResetTokens.consumedAt),
    )).returning({ id: passwordResetTokens.id })
    if (consumed.length !== 1) return false

    await transaction.update(users).set({ passwordHash }).where(eq(users.id, tokenRecord.userId))
    await transaction.delete(userSessions).where(eq(userSessions.userId, tokenRecord.userId))
    return true
  })
  if (!reset) {
    response.status(400).json({ error: { code: 'INVALID_TOKEN', message: 'This password reset link is invalid or expired.' } })
    return
  }

  response.json({ data: { passwordReset: true } })
})

authRouter.get('/me', async (request, response, next) => {
  const token = readSessionCookie(request.headers.cookie)
  if (!token) {
    response.json({ data: { user: null, emailVerified: false } })
    return
  }
  authenticate(request, response, next)
}, async (request, response) => {
  const sessionUser = authenticatedUser(request)
  if (!sessionUser || !db) return response.status(503).json({ error: { code: 'DATABASE_UNAVAILABLE', message: 'Account services are not configured.' } })
  const [user] = await db.select({ id: users.id, email: users.email, fullName: users.fullName, phone: users.phone, emailVerifiedAt: users.emailVerifiedAt })
    .from(users).where(eq(users.id, sessionUser.userId)).limit(1)
  if (!user) {
    response.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } })
    return
  }
  response.json({ data: { user: { id: user.id, email: user.email, fullName: user.fullName, phone: user.phone }, emailVerified: Boolean(user.emailVerifiedAt) } })
})

authRouter.post('/session/activity', async (request, response, next) => {
  if (rejectCrossOrigin(request, response)) return
  authenticate(request, response, next)
}, async (request, response) => {
  const user = authenticatedUser(request)
  const token = readSessionCookie(request.headers.cookie)
  if (!user || !token || !db) return response.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } })
  const now = new Date()
  const tokenHash = digestToken(token)
  const [session] = await db.select({ id: userSessions.id, createdAt: userSessions.createdAt, expiresAt: userSessions.expiresAt })
    .from(userSessions).where(and(eq(userSessions.tokenHash, tokenHash), eq(userSessions.userId, user.userId), gt(userSessions.expiresAt, now))).limit(1)
  const nextExpiry = session ? nextSessionExpiry(session.createdAt, now, customerSessionIdleTimeoutMs, customerSessionAbsoluteLifetimeMs) : null
  const updated = session && nextExpiry ? await db.update(userSessions).set({ expiresAt: nextExpiry }).where(and(
    eq(userSessions.id, session.id),
    gt(userSessions.expiresAt, now),
  )).returning({ id: userSessions.id }) : []
  if (!nextExpiry || updated.length !== 1) {
    response.clearCookie(sessionCookie, { httpOnly: true, secure: env.NODE_ENV === 'production', sameSite: 'strict', path: '/api/v1' })
    return response.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } })
  }
  response.cookie(sessionCookie, token, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/api/v1',
    maxAge: nextExpiry.getTime() - now.getTime(),
  })
  response.status(204).end()
})

authRouter.post('/logout', async (request, response) => {
  if (rejectCrossOrigin(request, response)) return
  const token = readSessionCookie(request.headers.cookie)
  if (token && db) await db.delete(userSessions).where(eq(userSessions.tokenHash, digestToken(token)))
  response.clearCookie(sessionCookie, { httpOnly: true, secure: env.NODE_ENV === 'production', sameSite: 'strict', path: '/api/v1' })
  response.status(204).end()
})