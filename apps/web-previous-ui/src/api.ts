import { createClient } from '@linkvault/api-client'

const TOKEN_KEY = 'linkvault_token'
const listeners = new Set<() => void>()

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set(token: string | null) {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
    listeners.forEach((l) => l())
  },
  subscribe(l: () => void) {
    listeners.add(l)
    return () => { listeners.delete(l) }
  },
}

// Same origin: Vite proxies /api in dev; in production serve the build behind the API's domain
// or set VITE_API_URL.
export const api = createClient({
  baseUrl: import.meta.env.VITE_API_URL ?? '',
  getToken: tokenStore.get,
  onUnauthorized: () => tokenStore.set(null),
})
