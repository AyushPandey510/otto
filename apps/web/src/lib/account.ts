import { ApiError } from '@linkvault/api-client'

/** "Chrome on Windows", "LinkVault app on Android"… from a session's label and user agent. */
export function deviceName(s: { label: string; user_agent: string | null }): string {
  const ua = s.user_agent ?? ''
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iOS/i.test(ua) ? 'iPhone' : /Mac OS X|Macintosh/i.test(ua) ? 'Mac'
    : /Windows/i.test(ua) ? 'Windows' : /CrOS/i.test(ua) ? 'Chromebook' : /Linux/i.test(ua) ? 'Linux' : ''
  const app = /okhttp|Expo|CFNetwork|Darwin|ReactNative/i.test(ua) || /mobile|app/i.test(s.label) ? 'LinkVault app'
    : /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
      : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : ''
  if (app && os) return `${app} on ${os}`
  if (app || os) return app || os
  return s.label && s.label !== 'web' ? s.label : 'Unknown device'
}

export const isPhone = (s: { label: string; user_agent: string | null }) => /Android|iPhone|iPad|iOS|okhttp|CFNetwork/i.test(s.user_agent ?? '') || /mobile/i.test(s.label)

/** Friendly text for errors from the password endpoints. */
export function passwordError(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 429) return 'Too many tries. Wait a few minutes, then try again.'
    if (/easy to guess/i.test(e.message)) return 'That password is too easy to guess. Try a few words together, like "otter pebble sunrise".'
    if (/email name/i.test(e.message)) return "Don't use your email name as your password."
    if (e.status === 422) return 'Use at least 8 characters.'
    if (e.status === 400) return 'This reset link has expired or was already used.'
    if (e.status === 401) return /current/i.test(e.message) ? "That isn't your current password." : "That password isn't right."
    return e.message
  }
  return "Couldn't reach LinkVault. Check your connection and try again."
}

// Mirrors the API's own rules, so a reset link isn't spent on a password the server will refuse.
const COMMON = new Set(['password', 'password1', 'password123', '12345678', '123456789', '1234567890', 'qwertyuiop',
  '11111111', 'iloveyou', 'sunshine', 'princess', 'football', 'baseball', 'welcome1', 'abc12345', 'qwerty123',
  'linkvault', 'letmein1', 'trustno1', '00000000', 'passw0rd'])

/** A friendly problem with a new password, or null when it looks fine. */
export function newPasswordProblem(pw: string, email?: string): string | null {
  if (pw.length < 8) return 'Use at least 8 characters.'
  const low = pw.toLowerCase()
  if (COMMON.has(low) || new Set(pw).size < 4) return 'That password is too easy to guess. Try a few words together, like "otter pebble sunrise".'
  if (email && low === email.toLowerCase().split('@')[0]) return "Don't use your email name as your password."
  return null
}
