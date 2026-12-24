import { getSessionToken, validateSession } from '../_utils/auth.js'
import { studioCookies } from '../_utils/studio-traffic.mjs'

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store')
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  try {
    const token = getSessionToken(req)
    const authenticated = await validateSession(token)
    if (authenticated) {
      const cookies = studioCookies()
      if (cookies.length) res.setHeader('Set-Cookie', cookies)
    }

    return res.status(200).json({ authenticated })
  } catch (error) {
    console.error('Auth Check Error:', error)
    return res.status(500).json({ error: 'Internal server error' })
  }
}
