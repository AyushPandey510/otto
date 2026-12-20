import { useState, type FormEvent } from 'react'
import { api, tokenStore } from '../api'

export default function LoginPage() {
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    setBusy(true)
    try {
      const r = mode === 'login' ? await api.login(email, password) : await api.signup(email, password)
      tokenStore.set(r.token)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="auth" onSubmit={submit}>
      <h2>{mode === 'login' ? 'Log in to LinkVault' : 'Create your LinkVault'}</h2>
      <p className="muted">Save links from anywhere. Each one is categorized and summarized for you.</p>
      <input type="email" placeholder="Email" autoComplete="email" value={email}
        onChange={(e) => setEmail(e.target.value)} required />
      <input type="password" placeholder="Password (8+ characters)" minLength={8} value={password}
        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
        onChange={(e) => setPassword(e.target.value)} required />
      <div className="err">{error}</div>
      <button className="btn" type="submit" disabled={busy}>{mode === 'login' ? 'Log in' : 'Sign up'}</button>
      <p>
        {mode === 'login' ? 'New here? ' : 'Have an account? '}
        <button type="button" className="linkish" onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>
          {mode === 'login' ? 'Create an account' : 'Log in'}
        </button>
      </p>
    </form>
  )
}
