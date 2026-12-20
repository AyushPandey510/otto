import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Session } from '@linkvault/api-client'
import { api, tokenStore } from '../api'
import { useMe } from '../hooks'
import { deviceName, isPhone, newPasswordProblem, passwordError } from '../lib/account'
import { fullDate, timeAgo } from '../lib/format'
import { prefs } from '../lib/store'
import { googleSignedOut } from '../lib/google'
import { GoogleButton } from './GoogleButton'
import { Icon } from './Icon'
import { Otto } from './Otto'
import { PasswordInput } from './PasswordInput'
import { useToast } from './Toasts'
import { Skel } from './ui'

/** Forget this browser's session locally (the server side is handled by the caller). */
function useSignOutHere() {
  const qc = useQueryClient()
  return () => { tokenStore.set(null); qc.clear(); googleSignedOut() }
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="dialog stack" role="dialog" aria-modal="true" aria-labelledby="dlg-title" style={{ gap: 16 }}>
        <div className="row">
          <h2 id="dlg-title" className="grow" style={{ fontSize: 22 }}>{title}</h2>
          <button className="btn btn-q btn-ic" aria-label="Close" onClick={onClose}><Icon name="close" size={20} /></button>
        </div>
        {children}
      </div>
    </>
  )
}

export function AccountSection() {
  const me = useMe()
  const toast = useToast()
  const qc = useQueryClient()
  const signOutHere = useSignOutHere()
  const [pwOpen, setPwOpen] = useState(false)
  const [linkSent, setLinkSent] = useState(false)
  const googleOnly = me.data?.has_password === false

  async function emailSetPasswordLink() {
    if (!me.data?.email) return
    try {
      await api.requestPasswordReset(me.data.email)
      setLinkSent(true)
      toast({ text: `We emailed ${me.data.email} a link to set a password.`, tone: 'ok', ms: 6000 })
    } catch { toast({ text: "Couldn't send the email. Try again in a minute.", tone: 'err' }) }
  }

  async function logout() {
    try { await api.logout() } catch { /* the token is dropped locally either way */ }
    signOutHere()
  }

  return (
    <section className="card" style={{ padding: '8px 24px 16px' }} aria-labelledby="s-acc">
      <h2 id="s-acc" style={{ fontSize: 20, padding: '16px 0 4px' }}>Account</h2>
      <div className="setrow">
        <span className="avatar">{(me.data?.email?.[0] ?? '·').toUpperCase()}</span>
        <div className="grow">
          <b>{me.data?.email ?? '…'}</b>
          <p className="small muted">{me.data?.created_at ? `With LinkVault since ${fullDate(me.data.created_at)}. ` : ''}{me.data?.google ? 'Signs in with Google. ' : ''}Your saved links are private to you.</p>
        </div>
        <button className="btn" onClick={logout}><Icon name="logout" size={18} />Log out</button>
      </div>
      {googleOnly ? (
        <div className="setrow">
          <div className="grow"><b>Password</b><p className="small muted">You sign in with Google, so there's no password yet. Want one too? We'll email you a link to set it.</p></div>
          <button className="btn" disabled={linkSent} onClick={emailSetPasswordLink}><Icon name="lock" size={18} />{linkSent ? 'Link sent' : 'Set a password'}</button>
        </div>
      ) : (
        <div className="setrow">
          <div className="grow"><b>Password</b><p className="small muted">Changing it signs you out on every other device.</p></div>
          <button className="btn" onClick={() => setPwOpen(true)}><Icon name="lock" size={18} />Change password</button>
        </div>
      )}
      {pwOpen && <ChangePasswordDialog onClose={() => setPwOpen(false)} onDone={() => {
        setPwOpen(false)
        qc.invalidateQueries({ queryKey: ['sessions'] })
        toast({ text: 'Password changed. Every other device was signed out.', tone: 'ok', ms: 5000 })
      }} />}
    </section>
  )
}

function ChangePasswordDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [cur, setCur] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState<{ field: 'cur' | 'pw'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!cur) return setErr({ field: 'cur', text: 'Enter your current password.' })
    const problem = newPasswordProblem(pw, tokenStore.email())
    if (problem) return setErr({ field: 'pw', text: problem })
    setErr(null); setBusy(true)
    try { await api.changePassword(cur, pw); onDone() }
    catch (ex) {
      const text = passwordError(ex)
      setErr({ field: /current/i.test(text) ? 'cur' : 'pw', text })
    } finally { setBusy(false) }
  }

  return (
    <Dialog title="Change password" onClose={onClose}>
      <form className="stack" style={{ gap: 16 }} onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="cpw">Current password</label>
          <PasswordInput id="cpw" value={cur} onChange={setCur} autoComplete="current-password" autoFocus invalid={err?.field === 'cur'} describedBy={err?.field === 'cur' ? 'cpw-err' : undefined} />
          {err?.field === 'cur' && <p id="cpw-err" className="ferr" role="alert"><Icon name="alert" size={18} />{err.text}</p>}
        </div>
        <div className="field">
          <label htmlFor="npw">New password</label>
          <PasswordInput id="npw" value={pw} onChange={setPw} autoComplete="new-password" invalid={err?.field === 'pw'} describedBy={err?.field === 'pw' ? 'npw-err' : 'npw-hint'} />
          {err?.field === 'pw' ? <p id="npw-err" className="ferr" role="alert"><Icon name="alert" size={18} />{err.text}</p> : <p id="npw-hint" className="hint">At least 8 characters.</p>}
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-q" onClick={onClose}>Cancel</button>
          <button className="btn btn-p" disabled={busy}>{busy ? 'Saving…' : 'Save new password'}</button>
        </div>
      </form>
    </Dialog>
  )
}

export function SessionsSection() {
  const toast = useToast()
  const qc = useQueryClient()
  const signOutHere = useSignOutHere()
  const q = useQuery({ queryKey: ['sessions'], queryFn: api.listSessions })
  const [confirmAll, setConfirmAll] = useState(false)
  const [busyId, setBusyId] = useState<number | null>(null)

  async function revoke(s: Session) {
    setBusyId(s.id)
    try {
      await api.revokeSession(s.id)
      qc.setQueryData<Session[]>(['sessions'], (old) => old?.filter((x) => x.id !== s.id))
      toast({ text: `Signed out ${deviceName(s)}.`, tone: 'ok' })
    } catch (e) { toast({ text: `Couldn't sign that device out: ${(e as Error).message}`, tone: 'err' }) }
    finally { setBusyId(null) }
  }

  async function logoutAll() {
    try { await api.logoutAll() } catch { /* drop the local token regardless */ }
    signOutHere()
  }

  const others = q.data?.filter((s) => !s.current).length ?? 0

  return (
    <section className="card" style={{ padding: '8px 24px 16px' }} aria-labelledby="s-dev">
      <div className="row" style={{ padding: '16px 0 4px' }}>
        <div className="grow">
          <h2 id="s-dev" style={{ fontSize: 20 }}>Where you're signed in</h2>
          <p className="small muted">Don't recognise a device? Sign it out, then change your password.</p>
        </div>
      </div>
      {q.isPending && [0, 1].map((i) => <div key={i} className="setrow"><Skel w={40} h={40} r={20} /><div className="grow stack" style={{ gap: 6 }}><Skel w="40%" /><Skel w="60%" h={12} /></div></div>)}
      {q.isError && <div className="banner b-err" role="alert"><Icon name="alert" size={18} /><span className="grow">Couldn't load your devices.</span><button className="btn btn-sm" onClick={() => q.refetch()}>Try again</button></div>}
      <ul role="list" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {q.data?.map((s) => (
          <li key={s.id} className="setrow">
            <span className="avatar" aria-hidden="true"><Icon name={isPhone(s) ? 'phone' : 'globe'} size={20} /></span>
            <div className="grow" style={{ minWidth: 0 }}>
              <b>{deviceName(s)}</b>{s.current && <span className="chip" style={{ marginLeft: 8, background: 'var(--ok-soft)', color: 'var(--ok)' }}>This device</span>}
              <p className="small muted">{s.current ? 'Active now' : `Last active ${timeAgo(s.last_used_at ?? s.created_at)}`} · signed in {fullDate(s.created_at)}</p>
            </div>
            {!s.current && <button className="btn btn-sm" disabled={busyId === s.id} onClick={() => revoke(s)}>{busyId === s.id ? 'Signing out…' : 'Sign out'}</button>}
          </li>
        ))}
      </ul>
      {q.data && (
        <div className="row wrap" style={{ borderTop: '1px solid var(--line2)', paddingTop: 16, gap: 12 }}>
          <p className="small muted grow" style={{ minWidth: 200 }}>{others ? `${others} other ${others === 1 ? 'device' : 'devices'} signed in.` : 'Only this device is signed in.'}</p>
          <button className="btn" onClick={() => setConfirmAll(true)}><Icon name="logout" size={18} />Log out everywhere</button>
        </div>
      )}
      {confirmAll && (
        <Dialog title="Log out everywhere?" onClose={() => setConfirmAll(false)}>
          <p>This signs you out on every phone, browser and bookmarklet, including this one. Your links stay safe; just log in again.</p>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn btn-q" onClick={() => setConfirmAll(false)} autoFocus>Cancel</button>
            <button className="btn btn-p" onClick={logoutAll}>Log out everywhere</button>
          </div>
        </Dialog>
      )}
    </section>
  )
}

export function DangerZone() {
  const me = useMe()
  const toast = useToast()
  const signOutHere = useSignOutHere()
  const [open, setOpen] = useState(false)
  const [pw, setPw] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const close = () => { setOpen(false); setPw(''); setErr(null) }
  const googleOnly = me.data?.has_password === false

  async function del(e: FormEvent) {
    e.preventDefault()
    if (!pw) return setErr('Enter your password to confirm.')
    await destroy(() => api.deleteAccount(pw))
  }

  async function destroy(call: () => Promise<void>) {
    setErr(null); setBusy(true)
    try {
      await call()
      const email = me.data?.email
      if (email) prefs.set({ onboarded: prefs.get().onboarded.filter((x) => x !== email) })
      signOutHere()
      toast({ text: 'Your account and all your links are deleted. Take care!', tone: 'ok', ms: 6000 })
    } catch (ex) {
      setErr(googleOnly ? 'Pick the same Google account you sign in with.' : passwordError(ex))
    } finally { setBusy(false) }
  }

  return (
    <section className="card" style={{ padding: '8px 24px 16px', borderColor: '#F3C4CA' }} aria-labelledby="s-del">
      <h2 id="s-del" style={{ fontSize: 20, padding: '16px 0 4px' }}>Delete account</h2>
      <div className="setrow">
        <div className="grow"><p className="small muted">Deletes your account, every saved link, note, tag and shelf. This can't be undone. Export your links first if you want to keep them.</p></div>
        <button className="btn btn-d" onClick={() => setOpen(true)}><Icon name="trash" size={18} />Delete account</button>
      </div>
      {open && (
        <Dialog title="Delete your account?" onClose={close}>
          <div className="row" style={{ gap: 14, alignItems: 'flex-start' }}>
            <Otto pose="oops" size={72} />
            <p className="grow">Everything in <b>{me.data?.email}</b> goes: all your links, summaries, notes, tags and shelves. We can't bring it back.</p>
          </div>
          {googleOnly ? (
            <div className="stack" style={{ gap: 16 }}>
              <p className="small muted">To confirm it's you, sign in with Google once more. Your account is deleted straight after.</p>
              {busy ? <p className="small">Deleting…</p> : <GoogleButton text="continue_with" onCredential={(t) => { void destroy(() => api.deleteAccountWithGoogle(t)) }} />}
              {err && <p className="ferr" role="alert"><Icon name="alert" size={18} />{err}</p>}
              <div className="row" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-q" onClick={close} autoFocus>Keep my account</button>
              </div>
            </div>
          ) : (
          <form className="stack" style={{ gap: 16 }} onSubmit={del} noValidate>
            <div className="field">
              <label htmlFor="dpw">Type your password to confirm</label>
              <PasswordInput id="dpw" value={pw} onChange={setPw} autoComplete="current-password" autoFocus invalid={!!err} describedBy={err ? 'dpw-err' : undefined} />
              {err && <p id="dpw-err" className="ferr" role="alert"><Icon name="alert" size={18} />{err}</p>}
            </div>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-q" onClick={close}>Keep my account</button>
              <button className="btn btn-d" disabled={busy}>{busy ? 'Deleting…' : 'Delete forever'}</button>
            </div>
          </form>
          )}
        </Dialog>
      )}
    </section>
  )
}
