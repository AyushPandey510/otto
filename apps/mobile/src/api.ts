import { Platform } from 'react-native'
import * as SecureStore from 'expo-secure-store'
import { createClient } from '@linkvault/api-client'

const TOKEN_KEY = 'linkvault_token'
const EMAIL_KEY = 'linkvault_email'
let cached: string | null | undefined
let email = ''
const listeners = new Set<(t: string | null) => void>()

// SecureStore has no web implementation; the web preview (expo start --web) uses localStorage.
const store = Platform.OS === 'web'
  ? { get: async (k: string) => globalThis.localStorage?.getItem(k) ?? null, set: async (k: string, v: string) => globalThis.localStorage?.setItem(k, v), del: async (k: string) => globalThis.localStorage?.removeItem(k) }
  : { get: (k: string) => SecureStore.getItemAsync(k), set: (k: string, v: string) => SecureStore.setItemAsync(k, v), del: (k: string) => SecureStore.deleteItemAsync(k) }

export const tokenStore = {
  async load(): Promise<string | null> {
    if (cached === undefined) { cached = await store.get(TOKEN_KEY); email = (await store.get(EMAIL_KEY)) ?? '' }
    return cached
  },
  email: () => email,
  async set(token: string | null, mail?: string) {
    cached = token
    if (mail) { email = mail; await store.set(EMAIL_KEY, mail) }
    if (token) await store.set(TOKEN_KEY, token)
    else await store.del(TOKEN_KEY)
    listeners.forEach((l) => l(token))
  },
  subscribe(l: (t: string | null) => void) {
    listeners.add(l)
    return () => { listeners.delete(l) }
  },
}

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:8000'

// A 401 can also mean "wrong password" (change password, delete account), so only sign out
// when the token itself has stopped working.
let checking = false
async function checkToken() {
  const token = await tokenStore.load()
  if (!token || checking) return
  checking = true
  try {
    const r = await fetch(`${API_URL}/api/me`, { headers: { Authorization: `Bearer ${token}` } })
    if (r.status === 401 && cached === token) await tokenStore.set(null)
  } catch { /* offline: keep the token */ } finally { checking = false }
}

export const api = createClient({
  baseUrl: API_URL,
  getToken: () => tokenStore.load(),
  onUnauthorized: () => { void checkToken() },
})
