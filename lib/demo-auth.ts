import 'server-only'

import { createHmac, timingSafeEqual } from 'node:crypto'

export const SESSION_COOKIE = 'spido-demo-session'
const SESSION_TTL_SECONDS = 60 * 60 * 8

function getSessionSecret() {
  const secret = process.env.DEMO_SESSION_SECRET
  return secret && Buffer.byteLength(secret, 'utf8') >= 32 ? secret : undefined
}

function constantTimeEqual(left: string, right: string) {
  const leftBuffer = Buffer.from(left)
  const rightBuffer = Buffer.from(right)
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer)
}

export function isDemoLoginEnabled() {
  return process.env.NODE_ENV !== 'production'
    && process.env.DEMO_LOGIN_ENABLED === 'true'
    && Boolean(process.env.DEMO_LOGIN_ID)
    && Boolean(process.env.DEMO_LOGIN_PASSWORD)
    && Boolean(getSessionSecret())
}

export function verifyDemoCredentials(loginId: string, password: string) {
  const expectedId = process.env.DEMO_LOGIN_ID
  const expectedPassword = process.env.DEMO_LOGIN_PASSWORD

  if (!isDemoLoginEnabled() || !expectedId || !expectedPassword) return false
  return constantTimeEqual(loginId, expectedId) && constantTimeEqual(password, expectedPassword)
}

export function createDemoSession(loginId: string) {
  const secret = getSessionSecret()
  if (!secret) throw new Error('DEMO_SESSION_SECRET must contain at least 32 characters.')

  const payload = Buffer.from(JSON.stringify({
    loginId,
    expiresAt: Date.now() + SESSION_TTL_SECONDS * 1000,
  })).toString('base64url')
  const signature = createHmac('sha256', secret).update(payload).digest('base64url')
  return `${payload}.${signature}`
}

export function isValidDemoSession(token?: string) {
  if (!isDemoLoginEnabled()) return false

  const secret = getSessionSecret()
  if (!secret || !token) return false

  const [payload, signature, extra] = token.split('.')
  if (!payload || !signature || extra) return false

  const expectedSignature = createHmac('sha256', secret).update(payload).digest('base64url')
  if (!constantTimeEqual(signature, expectedSignature)) return false

  try {
    const session: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    if (typeof session !== 'object' || session === null) return false
    const { loginId, expiresAt } = session as { loginId?: unknown; expiresAt?: unknown }
    return typeof loginId === 'string'
      && loginId === process.env.DEMO_LOGIN_ID
      && typeof expiresAt === 'number'
      && expiresAt > Date.now()
  } catch {
    return false
  }
}
