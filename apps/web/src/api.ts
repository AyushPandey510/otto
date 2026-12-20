import { createClient } from '@linkvault/api-client'

const TOKEN_KEY = 'linkvault_token'
const EMAIL_KEY = 'linkvault_email'
const listeners = new Set<() => void>()

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  email: () => localStorage.getItem(EMAIL_KEY) ?? '',
  set(token: string | null, email?: string) {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
    if (email) localStorage.setItem(EMAIL_KEY, email)
    listeners.forEach((l) => l())
  },
  subscribe(l: () => void) {
    listeners.add(l)
    return () => { listeners.delete(l) }
  },
}

// Same origin: Vite proxies /api in dev; in production serve the build behind the API's domain
// or set VITE_API_URL.
const baseUrl: string = import.meta.env.VITE_API_URL ?? ''

// A 401 can also mean "wrong password" (change password, delete account), so only sign out
// when the token itself has stopped working.
let checking = false
async function checkToken() {
  const token = tokenStore.get()
  if (!token || checking) return
  checking = true
  try {
    const r = await fetch(`${baseUrl}/api/me`, { headers: { Authorization: `Bearer ${token}` } })
    if (r.status === 401 && tokenStore.get() === token) tokenStore.set(null)
  } catch { /* offline: keep the token */ } finally { checking = false }
}

export const api = createClient({ baseUrl, getToken: tokenStore.get, onUnauthorized: () => { void checkToken() } })

/** Where to land right after logging in or signing up (onboarding for new accounts). */
export const afterAuth = { path: '/' }
