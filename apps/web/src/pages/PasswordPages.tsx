import { useState, type FormEvent, type ReactNode } from 'react'
import { Link as RLink, useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError } from '@linkvault/api-client'
import { afterAuth, api, tokenStore } from '../api'
import { Icon } from '../components/Icon'
import { Logo, Otto } from '../components/Otto'
import type { OttoPose } from '../components/ottoArt'
import { PasswordInput } from '../components/PasswordInput'
import { useToast } from '../components/Toasts'
import { newPasswordProblem, passwordError } from '../lib/account'

function Frame({ pose, title, line, children }: { pose: OttoPose; title: ReactNode; line: string; children: ReactNode }) {
  return (
    <div className="auth">
      <section className="auth-art" aria-hidden="true">
        <Logo />
        <div className="stack" style={{ gap: 22, maxWidth: 460 }}>
          <Otto pose={pose} size={150} bob />
          <h1 style={{ fontSize: 40 }}>{title}</h1>
          <p className="hide-sm" style={{ fontSize: 18, color: '#0E5560' }}>{line}</p>
        </div>
        <span className="xs hide-sm" style={{ color: '#0E5560' }}>Your saved links are private to you.</span>
      </section>
      <div className="auth-form">{children}</div>
    </div>
  )
}

/** /forgot-password: asks for an email and sends a reset link. */
export function ForgotPasswordPage() {
  const [params] = useSearchParams()
  const [email, setEmail] = useState(params.get('email') ?? '')
  const [err, setErr] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setErr('Enter your email address, like name@example.com')
    setErr(null); setBusy(true)
    try { await api.requestPasswordReset(email.trim()); setSent(true) }
    catch (ex) { setErr(ex instanceof ApiError && ex.status === 429 ? 'Too many tries. Wait a few minutes, then try again.' : "Couldn't reach LinkVault. Check your connection and try again.") }
    finally { setBusy(false) }
  }

  return (
    <Frame pose="search" title={<>Forgot your password?<br />It happens.</>} line="Tell Otto your email and you'll get a link to choose a new password. Your links stay exactly where they are.">
      {sent ? (
        <div className="stack" style={{ gap: 16 }} role="status">
          <Otto pose="cheer" size={96} />
          <h2 style={{ fontSize: 28 }}>Check your email</h2>
          <p className="muted">If <b>{email.trim()}</b> has a LinkVault account, a reset link is on its way. It works once, for 30 minutes.</p>
          <p className="small muted">Nothing after a few minutes? Look in spam, or <a href="#" onClick={(e) => { e.preventDefault(); setSent(false) }}>try again</a>.</p>
          <RLink className="btn btn-block" to="/login"><Icon name="back" size={18} />Back to log in</RLink>
        </div>
      ) : (
        <form onSubmit={submit} noValidate>
          <div>
            <h2 style={{ fontSize: 28 }}>Reset your password</h2>
            <p className="muted">We'll email you a link to choose a new one.</p>
          </div>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
              aria-invalid={!!err} aria-describedby={err ? 'email-err' : undefined} autoFocus />
            {err && <p id="email-err" className="ferr" role="alert"><Icon name="alert" size={18} />{err}</p>}
          </div>
          <button className="btn btn-p btn-block" disabled={busy} style={{ minHeight: 50 }}>{busy ? 'One moment…' : 'Send me a reset link'}</button>
          <p className="small muted" style={{ textAlign: 'center' }}>Remembered it? <RLink to="/login">Log in</RLink></p>
        </form>
      )}
    </Frame>
  )
}

/** /reset-password?token=…: the page the emailed link opens. */
export function ResetPasswordPage() {
  const [params] = useSearchParams()
  const token = params.get('token') ?? ''
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [err, setErr] = useState<{ field?: 'pw' | 'pw2'; text: string; expired?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const nav = useNavigate()
  const toast = useToast()

  async function submit(e: FormEvent) {
    e.preventDefault()
    const problem = newPasswordProblem(pw)
    if (problem) return setErr({ field: 'pw', text: problem })
    if (pw !== pw2) return setErr({ field: 'pw2', text: "The two passwords don't match." })
    setErr(null); setBusy(true)
    try {
      const r = await api.confirmPasswordReset(token, pw)
      afterAuth.path = '/'
      tokenStore.set(r.token, r.email)
      nav('/', { replace: true })
      toast({ text: 'Password changed. Every other device was signed out.', tone: 'ok', ms: 5000 })
    } catch (ex) {
      const expired = ex instanceof ApiError && ex.status === 400
      setErr({ field: expired ? undefined : 'pw', text: passwordError(ex), expired })
    } finally { setBusy(false) }
  }

  if (token.length < 10) {
    return (
      <Frame pose="oops" title={<>This link<br />looks broken.</>} line="Reset links come by email and work once, for 30 minutes.">
        <div className="stack" style={{ gap: 16 }}>
          <Otto pose="oops" size={96} />
          <h2 style={{ fontSize: 28 }}>This reset link is incomplete</h2>
          <p className="muted">Open the link straight from the email, or ask for a new one.</p>
          <RLink className="btn btn-p btn-block" to="/forgot-password">Send me a new link</RLink>
          <RLink className="btn btn-block" to="/login">Back to log in</RLink>
        </div>
      </Frame>
    )
  }

  return (
    <Frame pose="read" title={<>Choose a new<br />password.</>} line="Once it's set, you'll be signed in here and signed out on every other device, just to be safe.">
      <form onSubmit={submit} noValidate>
        <div>
          <h2 style={{ fontSize: 28 }}>Set a new password</h2>
          <p className="muted">Pick something you don't use anywhere else.</p>
        </div>
        {err && !err.field && (
          <div className="banner b-err" role="alert"><Icon name="alert" size={18} />
            <span>{err.text}{err.expired && <> <RLink to="/forgot-password">Send me a new link</RLink></>}</span>
          </div>
        )}
        <div className="field">
          <label htmlFor="pw">New password</label>
          <PasswordInput id="pw" value={pw} onChange={setPw} autoComplete="new-password" autoFocus invalid={err?.field === 'pw'} describedBy={err?.field === 'pw' ? 'pw-err' : 'pw-hint'} />
          {err?.field === 'pw' ? <p id="pw-err" className="ferr" role="alert"><Icon name="alert" size={18} />{err.text}</p> : <p id="pw-hint" className="hint">At least 8 characters.</p>}
        </div>
        <div className="field">
          <label htmlFor="pw2">Type it again</label>
          <PasswordInput id="pw2" value={pw2} onChange={setPw2} autoComplete="new-password" invalid={err?.field === 'pw2'} describedBy={err?.field === 'pw2' ? 'pw2-err' : undefined} />
          {err?.field === 'pw2' && <p id="pw2-err" className="ferr" role="alert"><Icon name="alert" size={18} />{err.text}</p>}
        </div>
        <button className="btn btn-p btn-block" disabled={busy} style={{ minHeight: 50 }}>{busy ? 'One moment…' : 'Save new password'}</button>
        <p className="small muted" style={{ textAlign: 'center' }}><RLink to="/login">Back to log in</RLink></p>
      </form>
    </Frame>
  )
}
