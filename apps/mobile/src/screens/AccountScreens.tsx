import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { Session } from '@linkvault/api-client'
import { api, tokenStore } from '../api'
import { GoogleButton } from '../components/GoogleButton'
import { Header } from '../components/Header'
import { Icon } from '../components/Icon'
import { Otto } from '../components/Otto'
import { PasswordInput } from '../components/PasswordInput'
import { Sheet } from '../components/Sheet'
import { useToast } from '../components/Toast'
import { Banner, Button, FieldError, RowSkeletons, T } from '../components/ui'
import { deviceName, isPhone, newPasswordProblem, passwordError } from '../lib/account'
import { GoogleUnavailable, googleIdToken, useGoogleClientId } from '../lib/google'
import { fullDate, timeAgo } from '../lib/format'
import { prefs } from '../lib/store'
import { useNav } from '../nav'
import { C } from '../theme'

const signOutHere = async () => { await tokenStore.set(null) }

function Field({ id, label, children, error, hint }: { id: string; label: string; children: React.ReactNode; error?: string; hint?: string }) {
  return (
    <View style={{ gap: 6 }}>
      <T w={600} size={14} nativeID={id}>{label}</T>
      {children}
      {error ? <FieldError text={error} /> : hint ? <T size={13} color={C.ink3}>{hint}</T> : null}
    </View>
  )
}

/** Change password: needs the current one; signs out every other device. */
export function ChangePasswordScreen() {
  const nav = useNav()
  const toast = useToast()
  const qc = useQueryClient()
  const [cur, setCur] = useState('')
  const [pw, setPw] = useState('')
  const [err, setErr] = useState<{ field: 'cur' | 'pw'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit() {
    if (!cur) return setErr({ field: 'cur', text: 'Enter your current password.' })
    const problem = newPasswordProblem(pw, tokenStore.email())
    if (problem) return setErr({ field: 'pw', text: problem })
    setErr(null); setBusy(true)
    try {
      await api.changePassword(cur, pw)
      qc.invalidateQueries({ queryKey: ['sessions'] })
      toast({ text: 'Password changed. Every other device was signed out.', tone: 'ok', ms: 5000 })
      nav.back()
    } catch (e) {
      const text = passwordError(e)
      setErr({ field: /current/i.test(text) ? 'cur' : 'pw', text })
    } finally { setBusy(false) }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.paper }}>
      <Header back title="Change password" sub="You'll stay signed in here. Every other device gets signed out." />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, gap: 18, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <Field id="l-cur" label="Current password" error={err?.field === 'cur' ? err.text : undefined}>
          <PasswordInput labelledBy="l-cur" value={cur} onChangeText={(v) => { setCur(v); setErr(null) }} invalid={err?.field === 'cur'} autoFocus />
        </Field>
        <Field id="l-new" label="New password" error={err?.field === 'pw' ? err.text : undefined} hint="At least 8 characters. A few words together works well.">
          <PasswordInput labelledBy="l-new" isNew value={pw} onChangeText={(v) => { setPw(v); setErr(null) }} invalid={err?.field === 'pw'} onSubmitEditing={submit} />
        </Field>
        <Button kind="primary" title={busy ? 'Saving…' : 'Save new password'} busy={busy} disabled={busy} onPress={submit} style={{ minHeight: 56 }} />
      </ScrollView>
    </SafeAreaView>
  )
}

/** Where you're signed in: every phone and browser, sign one out, or all of them. */
export function SessionsScreen() {
  const toast = useToast()
  const qc = useQueryClient()
  const q = useQuery({ queryKey: ['sessions'], queryFn: api.listSessions })
  const [busyId, setBusyId] = useState<number | null>(null)
  const [confirm, setConfirm] = useState(false)

  async function revoke(s: Session) {
    setBusyId(s.id)
    try {
      await api.revokeSession(s.id)
      qc.setQueryData<Session[]>(['sessions'], (old) => old?.filter((x) => x.id !== s.id))
      toast({ text: `Signed out ${deviceName(s)}.`, tone: 'ok' })
    } catch (e) { toast({ text: `Couldn't sign that device out. ${(e as Error).message}`, tone: 'err' }) }
    finally { setBusyId(null) }
  }

  async function logoutAll() {
    try { await api.logoutAll() } catch { /* drop the local token regardless */ }
    setConfirm(false)
    await signOutHere()
  }

  const others = q.data?.filter((s) => !s.current).length ?? 0

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.paper }}>
      <Header back title="Signed-in devices" sub="Don't recognise one? Sign it out, then change your password." />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, gap: 12, paddingBottom: 40 }}>
        {q.isPending && <RowSkeletons n={3} />}
        {q.isError && <Banner tone="err" icon="alert" action={<Button small title="Try again" onPress={() => q.refetch()} style={{ alignSelf: 'flex-start' }} />}>Couldn't load your devices.</Banner>}
        {q.data?.map((s) => (
          <View key={s.id} style={{ backgroundColor: C.card, borderRadius: 20, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: C.lagSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={isPhone(s) ? 'phone' : 'globe'} size={20} color={C.lag} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <T w={700} size={15} numberOfLines={1}>{deviceName(s)}</T>
              {s.current
                ? <View style={{ alignSelf: 'flex-start', backgroundColor: C.okSoft, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}><T w={600} size={12} color={C.ok}>This phone</T></View>
                : <T size={13} color={C.ink3}>Last active {timeAgo(s.last_used_at ?? s.created_at)}</T>}
              <T size={12} color={C.ink3}>Signed in {fullDate(s.created_at)}</T>
            </View>
            {!s.current && <Button small title={busyId === s.id ? '…' : 'Sign out'} disabled={busyId === s.id} onPress={() => revoke(s)} />}
          </View>
        ))}
        {q.data && (
          <View style={{ gap: 10, marginTop: 8 }}>
            <T size={14} color={C.ink2} style={{ textAlign: 'center' }}>{others ? `${others} other ${others === 1 ? 'device' : 'devices'} signed in.` : 'Only this phone is signed in.'}</T>
            <Button icon="logout" title="Log out everywhere" onPress={() => setConfirm(true)} />
          </View>
        )}
      </ScrollView>
      <Sheet visible={confirm} onClose={() => setConfirm(false)} label="Log out everywhere?">
        <T head size={22}>Log out everywhere?</T>
        <T size={15} color={C.ink2}>This signs you out on every phone, browser and bookmarklet, including this phone. Your links stay safe; just log in again.</T>
        <Button kind="primary" icon="logout" title="Log out everywhere" onPress={logoutAll} />
        <Button kind="quiet" title="Cancel" onPress={() => setConfirm(false)} />
      </Sheet>
    </SafeAreaView>
  )
}

/** Delete account: explains what goes, asks for the password (or Google, for Google-only accounts). */
export function DeleteAccountScreen() {
  const toast = useToast()
  const email = tokenStore.email()
  const me = useQuery({ queryKey: ['me'], queryFn: api.me, staleTime: 5 * 60_000 })
  const googleOnly = me.data?.has_password === false
  const googleId = useGoogleClientId()
  const [pw, setPw] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function destroy(call: () => Promise<void>) {
    setErr(null); setBusy(true)
    try {
      await call()
      if (email) prefs.set({ onboarded: prefs.get().onboarded.filter((x) => x !== email) })
      toast({ text: 'Your account and all your links are deleted. Take care!', tone: 'ok', ms: 6000 })
      await signOutHere()
    } catch (e) {
      setErr(googleOnly ? (e instanceof GoogleUnavailable ? e.message : 'Pick the same Google account you sign in with.') : passwordError(e))
      setBusy(false)
    }
  }

  async function del() {
    if (!pw) return setErr('Enter your password to confirm.')
    await destroy(() => api.deleteAccount(pw))
  }

  async function delWithGoogle() {
    if (!googleId) return setErr('Google sign-in is switched off on this server. Set a password first (You → Set a password).')
    setErr(null); setBusy(true)
    let idToken: string | null = null
    try { idToken = await googleIdToken(googleId) } catch (e) { setBusy(false); return setErr(e instanceof GoogleUnavailable ? e.message : 'Google sign-in did not work on this phone.') }
    if (!idToken) return setBusy(false)
    await destroy(() => api.deleteAccountWithGoogle(idToken))
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.paper }}>
      <Header back title="Delete account" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, gap: 18, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <View style={{ backgroundColor: C.errSoft, borderRadius: 22, padding: 16, flexDirection: 'row', gap: 14, alignItems: 'center' }}>
          <Otto pose="oops" size={64} />
          <T size={15} color={C.err} w={500} style={{ flex: 1 }}>Everything in {email || 'your account'} goes: all your links, summaries, notes, tags and shelves. We can't bring it back.</T>
        </View>
        <T size={14} color={C.ink2}>Want a copy first? Export your links from LinkVault on the web (Settings → Export everything).</T>
        {googleOnly ? <>
          <T size={14} color={C.ink2}>To confirm it's you, sign in with Google once more. Your account is deleted straight after.</T>
          {err && <FieldError text={err} />}
          <GoogleButton title={busy ? 'Deleting…' : 'Confirm with Google and delete'} busy={busy} onPress={delWithGoogle} />
        </> : <>
          <Field id="l-del" label="Type your password to confirm" error={err ?? undefined}>
            <PasswordInput labelledBy="l-del" value={pw} onChangeText={(v) => { setPw(v); setErr(null) }} invalid={!!err} onSubmitEditing={del} />
          </Field>
          <Button kind="danger" icon="trash" title={busy ? 'Deleting…' : 'Delete my account forever'} busy={busy} disabled={busy} onPress={del} style={{ minHeight: 56 }} />
        </>}
      </ScrollView>
    </SafeAreaView>
  )
}
