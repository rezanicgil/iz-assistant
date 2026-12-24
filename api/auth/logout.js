import { getSessionToken, deleteSession, clearSessionCookie } from '../_utils/auth.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  try {
    const token = getSessionToken(req)

    if (token) {
      await deleteSession(token)
    }

    clearSessionCookie(res)

    return res.status(200).json({ success: true })
  } catch (error) {
    console.error('Logout Error:', error)
    return res.status(500).json({ error: 'Internal server error' })
  }
}
