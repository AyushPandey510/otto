import { Platform } from 'react-native'
import { useQuery } from '@tanstack/react-query'
import { api } from '../api'

// Sign in with Google on the phone (@react-native-google-signin, needs a development build like the
// share menu does). Google gives us an ID token issued to the *web* client ID; the API checks it.
// The client ID comes from the server (/api/meta), so it is configured in one place.
// On Android, Google also needs an "Android" OAuth client for this app's package name and signing
// certificate (SHA-1) in the same Google Cloud project. See README "Sign in with Google".

type Lib = typeof import('@react-native-google-signin/google-signin')
let lib: Lib | null | undefined

function load(): Lib | null {
  if (lib !== undefined) return lib
  try {
    // Required lazily so a build without the native module (Expo Go, web preview) still runs.
    lib = Platform.OS === 'web' ? null : (require('@react-native-google-signin/google-signin') as Lib)
  } catch { lib = null }
  return lib
}

/** The server's Google client ID when Google sign-in can work on this device, else null. */
export function useGoogleClientId(): string | null {
  const q = useQuery({ queryKey: ['meta'], queryFn: api.meta, staleTime: Infinity, retry: 1 })
  const id = q.data?.google_client_id ?? null
  return id && load() ? id : null
}

export class GoogleUnavailable extends Error {}

/**
 * Shows Google's account picker and returns a fresh ID token, or null if the person backed out.
 * We keep no Google session on the phone (LinkVault has its own), so the picker shows every time.
 */
export async function googleIdToken(webClientId: string): Promise<string | null> {
  const g = load()
  if (!g) throw new GoogleUnavailable('Google sign-in is not in this build')
  const { GoogleSignin, isErrorWithCode, isSuccessResponse, statusCodes } = g
  GoogleSignin.configure({ webClientId })
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true })
    const r = await GoogleSignin.signIn()
    if (!isSuccessResponse(r)) return null
    return r.data.idToken
  } catch (e) {
    if (isErrorWithCode(e) && (e.code === statusCodes.SIGN_IN_CANCELLED || e.code === statusCodes.IN_PROGRESS)) return null
    if (isErrorWithCode(e) && e.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) throw new GoogleUnavailable('Google Play services are missing or out of date')
    // DEVELOPER_ERROR (10): Google Cloud has no Android client for this package + signing SHA-1.
    if (isErrorWithCode(e) && (String(e.code) === '10' || e.code === 'DEVELOPER_ERROR')) {
      throw new GoogleUnavailable('Google doesn\'t recognise this app build yet (add an Android OAuth client for app.linkvault.mobile with this build\'s SHA-1)')
    }
    throw e
  } finally {
    try { await GoogleSignin.signOut() } catch { /* nothing to sign out of */ }
  }
}
