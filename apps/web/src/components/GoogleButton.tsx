import { useEffect, useRef, useState } from 'react'
import { loadGis, useGoogleClientId } from '../lib/google'

type Props = {
  onCredential: (idToken: string) => void
  text?: 'signin_with' | 'signup_with' | 'continue_with'
  width?: number
}

/** Google's own "Sign in with Google" button. Renders nothing when the server has Google sign-in off. */
export function GoogleButton({ onCredential, text = 'continue_with', width = 400 }: Props) {
  const clientId = useGoogleClientId()
  const el = useRef<HTMLDivElement>(null)
  const cb = useRef(onCredential)
  const [failed, setFailed] = useState(false)
  useEffect(() => { cb.current = onCredential }, [onCredential])

  useEffect(() => {
    if (!clientId || !el.current) return
    let gone = false
    loadGis().then((g) => {
      if (gone || !el.current) return
      g.accounts.id.initialize({
        client_id: clientId, ux_mode: 'popup', auto_select: false, itp_support: true,
        callback: (r) => { if (r.credential) cb.current(r.credential) },
      })
      g.accounts.id.renderButton(el.current, {
        type: 'standard', theme: 'outline', size: 'large', shape: 'pill', text, logo_alignment: 'center',
        width: Math.min(width, el.current.clientWidth || width),
      })
    }).catch(() => { if (!gone) setFailed(true) })
    return () => { gone = true }
  }, [clientId, text, width])

  if (!clientId) return null
  if (failed) return <p className="hint" style={{ textAlign: 'center' }}>Google sign-in couldn't load. Check your connection or ad blocker.</p>
  return <div ref={el} style={{ display: 'flex', justifyContent: 'center', minHeight: 44, width: '100%' }} />
}

/** "or" divider shown between the Google button and the email form. */
export function OrDivider() {
  return (
    <div className="row" style={{ gap: 12, color: 'var(--ink3)' }} aria-hidden="true">
      <span className="grow" style={{ height: 1, background: 'var(--line)' }} />
      <span className="small">or use your email</span>
      <span className="grow" style={{ height: 1, background: 'var(--line)' }} />
    </div>
  )
}
