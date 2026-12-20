import { useQuery } from '@tanstack/react-query'
import { api } from '../api'

// Google Identity Services (the official "Sign in with Google" button). Loaded only when the
// server has a Google client ID configured; the button hands us a signed ID token, which the API
// checks with Google's keys. See README "Sign in with Google".

interface Gis {
  accounts: {
    id: {
      initialize(o: { client_id: string; callback: (r: { credential?: string }) => void; ux_mode?: 'popup'; auto_select?: boolean; context?: string; itp_support?: boolean }): void
      renderButton(el: HTMLElement, o: Record<string, string | number>): void
      disableAutoSelect(): void
    }
  }
}
declare global { interface Window { google?: Gis } }

const SRC = 'https://accounts.google.com/gsi/client'
let loading: Promise<Gis> | null = null

export function loadGis(): Promise<Gis> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google)
  loading ??= new Promise<Gis>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = SRC
    s.async = true
    s.onload = () => (window.google ? resolve(window.google) : reject(new Error('Google script did not load')))
    s.onerror = () => { loading = null; reject(new Error('Google script did not load')) }
    document.head.appendChild(s)
  })
  return loading
}

/** The server's Google client ID, or null when Google sign-in is switched off. */
export function useGoogleClientId(): string | null {
  const q = useQuery({ queryKey: ['meta'], queryFn: api.meta, staleTime: Infinity, retry: 1 })
  return q.data?.google_client_id ?? null
}

/** Forget the "auto sign-in" choice after logging out, so the next visitor picks an account. */
export function googleSignedOut() {
  window.google?.accounts?.id?.disableAutoSelect()
}
