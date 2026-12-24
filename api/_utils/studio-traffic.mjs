import { createHmac } from 'node:crypto'

// Every Studio browser receives the same classification, never an account or
// device identifier. This marker cannot authorize a read or an admin action.
function marker() {
  const secret = process.env.IZ_DATA_KEY
  if (!secret) return null
  return createHmac('sha256', secret).update('rezan.dev:studio-traffic:v1').digest('hex')
}

export function studioCookies() {
  const value = marker()
  // Readable so that Adalara can copy only this value and omit all credentials.
  return value
    ? [`__Host-studio-test=${value}; Path=/; Secure; SameSite=Strict; Max-Age=31536000`]
    : []
}

export function isStudioTraffic(headers) {
  const value = headers['x-studio-test'] ||
    headers.cookie?.match(/(?:^|;\s*)__Host-studio-test=([a-f0-9]{64})(?:;|$)/)?.[1]
  return !!value && value === marker()
}
