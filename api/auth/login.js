import { createHash, timingSafeEqual } from 'node:crypto'
import { createSession, setSessionCookie } from '../_utils/auth.js'
import { address, rate, tag } from '../_utils/iz/core.mjs'

const digest = value => createHash('sha256').update(String(value)).digest()

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  try {
    const { password } = req.body

    if (!password) {
      return res.status(400).json({ error: 'Password is required' })
    }

    const adminPassword = process.env.ADMIN_PASSWORD

    if (!adminPassword) {
      console.error('ADMIN_PASSWORD environment variable is not set')
      return res.status(500).json({ error: 'Server configuration error' })
    }

    await rate('login:' + tag(address(req.headers)), 10, 900)

    if (!timingSafeEqual(digest(password), digest(adminPassword))) {
      return res.status(401).json({ error: 'Invalid password' })
    }

    // Create session and set cookie
    const token = await createSession()
    setSessionCookie(res, token)

    return res.status(200).json({ success: true })
  } catch (error) {
    if (error.status === 429) {
      res.setHeader('Retry-After', '900')
      return res.status(429).json({ error: 'Çok fazla deneme oldu. 15 dakika sonra tekrar dene.' })
    }
    console.error('Login Error:', error)
    return res.status(500).json({ error: 'Internal server error' })
  }
}
