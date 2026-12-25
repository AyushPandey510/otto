import { useState, type FormEvent } from 'react'
import { Link as RLink, useNavigate, useSearchParams } from 'react-router-dom'
import { ApiError } from '@linkvault/api-client'
import { afterAuth, api, tokenStore } from '../api'
import { GoogleButton, OrDivider } from '../components/GoogleButton'
import { useGoogleClientId } from '../lib/google'
import { Icon } from '../components/Icon'
import { Logo, Otto } from '../components/Otto'
import { ShelfChip } from '../components/ui'
import { prefs } from '../lib/store'
import { newPasswordProblem, passwordError } from '../lib/account'

export default function AuthPage({ initial = 'signup' }: { initial?: 'signup' | 'login' }) {
  const [mode, setMode] = useState(initial)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [show, setShow] = useState(false)
  const [err, setErr] = useState<{ field?: 'email' | 'pw'; text: string; switchTo?: 'login' } | null>(null)
  const [busy, setBusy] = useState(false)
  const nav = useNavigate()
  // ?next=: go back to the public collection the visitor came from, or finish saving a shared link.
  const nextParam = useSearchParams()[0].get('next')
  const next = nextParam && /^\/(c\/[a-z0-9-]+$|save\?)/.test(nextParam) ? nextParam : null
  const signup = mode === 'signup'
  const googleOn = useGoogleClientId() !== null

  function signedIn(r: { token: string; email: string }, isNew: boolean) {
    const done = prefs.get().onboarded.includes(r.email)
    afterAuth.path = next ?? (isNew && !done ? '/welcome' : '/')
    tokenStore.set(r.token, r.email)
    nav(afterAuth.path, { replace: true })
  }

  async function google(idToken: string) {
    setErr(null); setBusy(true)
    try {
      const r = await api.googleSignIn(idToken)
      signedIn(r, !!r.new_account)
    } catch (ex) {
      if (ex instanceof ApiError && ex.status === 409) setErr({ text: 'This email is already linked to a different Google account. Log in with your password instead.' })
      else if (ex instanceof ApiError && ex.status === 401) setErr({ text: "Google sign-in didn't go through. Please try again." })
      else setErr({ text: "Couldn't reach LinkVault. Check your connection and try again." })
    } finally { setBusy(false) }
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setErr({ field: 'email', text: 'Enter your email address, like name@example.com' })
    const problem = signup ? newPasswordProblem(pw, email.trim()) : null
    if (problem) return setErr({ field: 'pw', text: problem })
    if (!pw) return setErr({ field: 'pw', text: 'Enter your password.' })
    setErr(null); setBusy(true)
    try {
      const r = signup ? await api.signup(email.trim(), pw, name.trim() || null) : await api.login(email.trim(), pw)
      signedIn(r, signup)
    } catch (ex) {
      if (ex instanceof ApiError && ex.status === 409) setErr({ field: 'email', text: 'This email already has an account.', switchTo: 'login' })
      else if (ex instanceof ApiError && ex.status === 401) setErr({ field: 'pw', text: "That email and password don't match. Check for typos and try again." })
      else if (ex instanceof ApiError && ex.status === 422 && /password/i.test(ex.message)) setErr({ field: 'pw', text: passwordError(ex) })
      else if (ex instanceof ApiError && ex.status === 422) setErr({ field: 'email', text: 'Check your email address, it looks incomplete.' })
      else setErr({ text: "Couldn't reach LinkVault. Check your connection and try again." })
    } finally { setBusy(false) }
  }

  const switchMode = (m: 'signup' | 'login') => { setMode(m); setErr(null) }

  return (
    <div className="auth">
      <section className="auth-art" aria-hidden="true">
        <Logo />
        <div className="stack" style={{ gap: 22, maxWidth: 460 }}>
          <Otto pose="wave" size={150} bob />
          <h1 style={{ fontSize: 40 }}>Save it now.<br />Find it when you need it.</h1>
          <p className="hide-sm" style={{ fontSize: 18, color: '#0E5560' }}>Save links from your browser or phone. Otto reads each one, puts it on the right shelf and writes a short summary, so your saves never turn into a junk drawer.</p>
          <div className="row wrap hide-sm" style={{ gap: 8 }}>
            <ShelfChip name="Technology & Engineering" /><ShelfChip name="Food & Cooking" /><ShelfChip name="Travel & Places" /><ShelfChip name="Health & Fitness" />
          </div>
        </div>
        <span className="xs hide-sm" style={{ color: '#0E5560' }}>Your saved links are private to you.</span>
      </section>
      <div className="auth-form">
        <form onSubmit={submit} noValidate>
          <div className="seg" role="tablist" aria-label="Account">
            <button type="button" role="tab" aria-selected={signup} onClick={() => switchMode('signup')}>Create account</button>
            <button type="button" role="tab" aria-selected={!signup} onClick={() => switchMode('login')}>Log in</button>
          </div>
          <div>
            <h2 style={{ fontSize: 28 }}>{signup ? 'Make your vault' : 'Welcome back'}</h2>
            <p className="muted">{signup ? 'It takes about 20 seconds.' : 'Your shelves are right where you left them.'}</p>
          </div>
          {err && !err.field && <div className="banner b-err" role="alert"><Icon name="alert" size={18} />{err.text}</div>}
          {googleOn && <>
            <GoogleButton key={mode} text={signup ? 'signup_with' : 'signin_with'} onCredential={google} />
            <OrDivider />
          </>}
          {signup && (
            <div className="field">
              <label htmlFor="name">Your name</label>
              <input id="name" className="input" autoComplete="given-name" maxLength={50} value={name} onChange={(e) => setName(e.target.value)}
                placeholder="What should Otto call you?" aria-describedby="name-hint" />
              <p id="name-hint" className="hint">Otto greets you with it. It also shows on collections you make public.</p>
            </div>
          )}
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
              aria-invalid={err?.field === 'email'} aria-describedby={err?.field === 'email' ? 'email-err' : undefined} autoFocus={!googleOn} />
            {err?.field === 'email' && (
              <p id="email-err" className="ferr" role="alert"><Icon name="alert" size={18} />
                <span>{err.text}{err.switchTo && <> <button type="button" className="btn-q" style={{ border: 0, background: 'none', padding: 0, color: 'var(--lag)', fontWeight: 700, textDecoration: 'underline' }} onClick={() => switchMode('login')}>Log in instead</button></>}</span>
              </p>
            )}
          </div>
          <div className="field">
            <label htmlFor="pw">Password</label>
            <div style={{ position: 'relative' }}>
              <input id="pw" className="input" type={show ? 'text' : 'password'} autoComplete={signup ? 'new-password' : 'current-password'} value={pw}
                onChange={(e) => setPw(e.target.value)} aria-invalid={err?.field === 'pw'} aria-describedby={signup ? 'pw-hint' : err?.field === 'pw' ? 'pw-err' : undefined} style={{ paddingRight: 56 }} />
              <button type="button" className="btn btn-q btn-sm btn-ic" style={{ position: 'absolute', right: 6, top: 6 }} aria-label={show ? 'Hide password' : 'Show password'} aria-pressed={show} onClick={() => setShow(!show)}><Icon name="eye" size={18} /></button>
            </div>
            {signup && <p id="pw-hint" className="hint">At least 8 characters.</p>}
            {!signup && <RLink className="small" style={{ alignSelf: 'flex-end', fontWeight: 600 }} to={`/forgot-password${email.trim() ? `?email=${encodeURIComponent(email.trim())}` : ''}`}>Forgot password?</RLink>}
            {err?.field === 'pw' && <p id="pw-err" className="ferr" role="alert"><Icon name="alert" size={18} />{err.text}</p>}
          </div>
          <button className="btn btn-p btn-block" disabled={busy} style={{ minHeight: 50 }}>{busy ? 'One moment…' : signup ? 'Create my vault' : 'Log in'}</button>
          <p className="small muted" style={{ textAlign: 'center' }}>
            {signup ? <>Already have an account? <a href="#" onClick={(e) => { e.preventDefault(); switchMode('login') }}>Log in</a></>
              : <>New here? <a href="#" onClick={(e) => { e.preventDefault(); switchMode('signup') }}>Create an account</a></>}
          </p>
        </form>
      </div>
    </div>
  )
}
