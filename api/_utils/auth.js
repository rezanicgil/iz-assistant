import { kv } from '@vercel/kv'
import { studioCookies } from './studio-traffic.mjs'

const SESSION_PREFIX = 'session:'
const SESSION_EXPIRY = 60 * 60 * 24 * 7 // 7 days in seconds

// Generate a secure random token
export function generateToken() {
  const array = new Uint8Array(32)
  crypto.getRandomValues(array)
  return Array.from(array, byte => byte.toString(16).padStart(2, '0')).join('')
}

// Create a new session
export async function createSession() {
  const token = generateToken()
  await kv.set(`${SESSION_PREFIX}${token}`, { createdAt: Date.now() }, { ex: SESSION_EXPIRY })
  return token
}

// Validate a session token
export async function validateSession(token) {
  if (!token) return false
  const session = await kv.get(`${SESSION_PREFIX}${token}`)
  return !!session
}

// Delete a session
export async function deleteSession(token) {
  if (!token) return
  await kv.del(`${SESSION_PREFIX}${token}`)
}

// Get session token from request cookies
export function getSessionToken(req) {
  const cookies = req.headers.cookie || ''
  const match = cookies.match(/admin_session=([^;]+)/)
  return match ? match[1] : null
}

// Set session cookie
export function setSessionCookie(res, token) {
  res.setHeader('Set-Cookie', [
    `admin_session=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_EXPIRY}`,
    ...studioCookies(),
  ])
}

// Clear session cookie
export function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', 'admin_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0')
}

// Auth middleware - validates session and returns boolean
export async function requireAuth(req, res) {
  const token = getSessionToken(req)
  const isValid = await validateSession(token)

  if (!isValid) {
    res.status(401).json({ error: 'Unauthorized' })
    return false
  }

  return true
}
