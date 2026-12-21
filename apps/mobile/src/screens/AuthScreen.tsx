import { useState } from 'react'
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ApiError } from '@linkvault/api-client'
import { api, API_URL, tokenStore } from '../api'
import { GoogleButton, OrDivider } from '../components/GoogleButton'
import { Icon } from '../components/Icon'
import { Otto } from '../components/Otto'
import { Banner, Button, FieldError, IconButton, Input, T } from '../components/ui'
import { newPasswordProblem, passwordError } from '../lib/account'
import { GoogleUnavailable, googleIdToken, useGoogleClientId } from '../lib/google'
import { C } from '../theme'

/** M02: sign up / log in, with inline errors that say what to do next. */
export default function AuthScreen({ initial, onBack, onSignedUp, onForgot }: { initial: 'signup' | 'login'; onBack: () => void; onSignedUp: (email: string) => void; onForgot: (email: string) => void }) {
  const [mode, setMode] = useState(initial)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [show, setShow] = useState(false)
  const [err, setErr] = useState<{ field?: 'email' | 'pw'; text: string; login?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const signup = mode === 'signup'
  const strong = pw.length >= 12 || (pw.length >= 8 && /\d/.test(pw) && /[a-z]/i.test(pw))
  const googleId = useGoogleClientId()
  const [gBusy, setGBusy] = useState(false)

  async function google() {
    if (!googleId) return
    setErr(null); setGBusy(true)
    try {
      const idToken = await googleIdToken(googleId)
      if (!idToken) return // backed out of Google's account picker
      const r = await api.googleSignIn(idToken, Platform.OS === 'ios' ? 'iPhone' : 'Android phone')
      if (r.new_account) onSignedUp(r.email)
      await tokenStore.set(r.token, r.email)
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setErr({ text: 'This email is already linked to a different Google account. Log in with your password instead.' })
      else if (e instanceof ApiError && e.status === 401) setErr({ text: "Google sign-in didn't go through. Please try again." })
      else if (e instanceof ApiError) setErr({ text: `Google sign-in failed: ${e.message}` })
      else if (e instanceof GoogleUnavailable) setErr({ text: `${e.message}. Use your email for now.` })
      else if (e instanceof TypeError) setErr({ text: `Can't reach LinkVault at ${API_URL}. Check your connection and try again.` })
      else setErr({ text: "Google sign-in didn't work on this phone. Use your email for now." })
    } finally { setGBusy(false) }
  }

  async function submit() {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setErr({ field: 'email', text: 'Enter your email address, like name@example.com' })
    const problem = signup ? newPasswordProblem(pw, email.trim()) : null
    if (problem) return setErr({ field: 'pw', text: problem })
    if (!pw) return setErr({ field: 'pw', text: 'Enter your password.' })
    setErr(null); setBusy(true)
    try {
      const r = signup ? await api.signup(email.trim(), pw, name.trim() || null) : await api.login(email.trim(), pw)
      if (signup) onSignedUp(r.email)
      await tokenStore.set(r.token, r.email)
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setErr({ field: 'email', text: 'This email already has an account.', login: true })
      else if (e instanceof ApiError && e.status === 401) setErr({ field: 'pw', text: "That email and password don't match. Check for typos and try again." })
      else if (e instanceof ApiError && e.status === 422 && /password/i.test(e.message)) setErr({ field: 'pw', text: passwordError(e) })
      else if (e instanceof ApiError && e.status === 422) setErr({ field: 'email', text: 'Check your email address, it looks incomplete.' })
      else setErr({ text: `Can't reach LinkVault at ${API_URL}. Check your connection and try again.` })
    } finally { setBusy(false) }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.paper }}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 6, gap: 18 }} keyboardShouldPersistTaps="handled">
          <IconButton icon="back" label="Back" onPress={onBack} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <Otto pose="wave" size={72} />
            <View style={{ flex: 1 }}>
              <T head size={28} accessibilityRole="header">{signup ? 'Make your vault' : 'Welcome back'}</T>
              <T size={15} color={C.ink2}>{signup ? 'It takes about 20 seconds.' : 'Your shelves are right where you left them.'}</T>
            </View>
          </View>
          {err && !err.field && <Banner tone="err" icon="alert">{err.text}</Banner>}
          {googleId && <>
            <GoogleButton title={signup ? 'Sign up with Google' : 'Sign in with Google'} busy={gBusy} onPress={google} />
            <OrDivider />
          </>}
          {signup && (
            <View style={{ gap: 6 }}>
              <T w={600} size={14} nativeID="l-name">Your name</T>
              <Input accessibilityLabelledBy="l-name" value={name} onChangeText={setName} placeholder="What should Otto call you?" autoComplete="given-name" textContentType="givenName" maxLength={50} returnKeyType="next" />
              <T size={13} color={C.ink3}>Otto greets you with it. It also shows on collections you make public.</T>
            </View>
          )}
          <View style={{ gap: 6 }}>
            <T w={600} size={14} nativeID="l-email">Email</T>
            <Input accessibilityLabelledBy="l-email" value={email} onChangeText={(v) => { setEmail(v); setErr(null) }} autoCapitalize="none" autoComplete="email" keyboardType="email-address" textContentType="emailAddress" invalid={err?.field === 'email'} returnKeyType="next" />
            {err?.field === 'email' && <FieldError text={err.text} />}
            {err?.login && <Button small kind="plain" title="Log in instead" onPress={() => { setMode('login'); setErr(null) }} style={{ alignSelf: 'flex-start' }} />}
          </View>
          <View style={{ gap: 6 }}>
            <T w={600} size={14} nativeID="l-pw">Password</T>
            <View>
              <Input accessibilityLabelledBy="l-pw" value={pw} onChangeText={(v) => { setPw(v); setErr(null) }} secureTextEntry={!show} autoComplete={signup ? 'new-password' : 'current-password'} textContentType={signup ? 'newPassword' : 'password'} invalid={err?.field === 'pw'} style={{ paddingRight: 54 }} onSubmitEditing={submit} returnKeyType="go" />
              <Pressable accessibilityRole="button" accessibilityLabel={show ? 'Hide password' : 'Show password'} onPress={() => setShow(!show)} style={{ position: 'absolute', right: 4, top: 3, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Icon name="eye" size={20} color={C.ink3} /></Pressable>
            </View>
            {err?.field === 'pw' ? <FieldError text={err.text} />
              : signup && pw.length > 0 ? (strong
                ? <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}><Icon name="check" size={15} color={C.ok} sw={2.6} /><T size={13} w={500} color={C.ok}>Strong password</T></View>
                : <T size={13} color={C.ink3}>At least 8 characters. Mixing letters and numbers makes it stronger.</T>)
              : signup ? <T size={13} color={C.ink3}>At least 8 characters.</T> : null}
            {!signup && <Button small kind="quiet" title="Forgot password?" onPress={() => onForgot(email.trim())} style={{ alignSelf: 'flex-end' }} />}
          </View>
          <Button kind="primary" title={busy ? 'One moment…' : signup ? 'Create my vault' : 'Log in'} busy={busy} disabled={busy} onPress={submit} style={{ minHeight: 56 }} />
          <Button kind="quiet" title={signup ? 'I already have an account' : 'New here? Create an account'} onPress={() => { setMode(signup ? 'login' : 'signup'); setErr(null) }} />
          <T size={13} color={C.ink3} style={{ textAlign: 'center' }}>Your saved links are private to you.</T>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}
