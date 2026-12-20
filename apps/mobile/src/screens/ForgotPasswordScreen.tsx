import { useEffect, useState } from 'react'
import { BackHandler, KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ApiError } from '@linkvault/api-client'
import { api } from '../api'
import { Otto } from '../components/Otto'
import { Banner, Button, FieldError, IconButton, Input, T } from '../components/ui'
import { C } from '../theme'

/** Forgot password: emails a reset link. The link opens LinkVault on the web to choose a new password. */
export default function ForgotPasswordScreen({ initialEmail, onBack }: { initialEmail: string; onBack: () => void }) {
  const [email, setEmail] = useState(initialEmail)
  const [err, setErr] = useState<{ field?: boolean; text: string } | null>(null)
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onBack(); return true })
    return () => sub.remove()
  }, [onBack])

  async function submit() {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setErr({ field: true, text: 'Enter your email address, like name@example.com' })
    setErr(null); setBusy(true)
    try { await api.requestPasswordReset(email.trim()); setSent(true) }
    catch (e) { setErr({ text: e instanceof ApiError && e.status === 429 ? 'Too many tries. Wait a few minutes, then try again.' : "Couldn't reach LinkVault. Check your connection and try again." }) }
    finally { setBusy(false) }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.paper }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 6, gap: 18 }} keyboardShouldPersistTaps="handled">
          <IconButton icon="back" label="Back to log in" onPress={onBack} />
          {sent ? (
            <View style={{ gap: 16, alignItems: 'center', paddingTop: 24 }} accessibilityLiveRegion="polite">
              <Otto pose="cheer" size={120} />
              <T head size={28} accessibilityRole="header" style={{ textAlign: 'center' }}>Check your email</T>
              <T size={16} color={C.ink2} style={{ textAlign: 'center' }}>If {email.trim()} has a LinkVault account, a reset link is on its way. It works once, for 30 minutes.</T>
              <T size={14} color={C.ink3} style={{ textAlign: 'center' }}>Tap the link to choose a new password in your browser, then come back here and log in.</T>
              <Button kind="primary" title="Back to log in" onPress={onBack} style={{ alignSelf: 'stretch', minHeight: 56 }} />
              <Button kind="quiet" title="Didn't get it? Send again" onPress={() => setSent(false)} />
            </View>
          ) : (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <Otto pose="search" size={72} />
                <View style={{ flex: 1 }}>
                  <T head size={28} accessibilityRole="header">Forgot your password?</T>
                  <T size={15} color={C.ink2}>It happens. We'll email you a link to choose a new one.</T>
                </View>
              </View>
              {err && !err.field && <Banner tone="err" icon="alert">{err.text}</Banner>}
              <View style={{ gap: 6 }}>
                <T w={600} size={14} nativeID="l-femail">Email</T>
                <Input accessibilityLabelledBy="l-femail" value={email} onChangeText={(v) => { setEmail(v); setErr(null) }} autoCapitalize="none" autoComplete="email"
                  keyboardType="email-address" textContentType="emailAddress" invalid={!!err?.field} onSubmitEditing={submit} returnKeyType="send" autoFocus={!initialEmail} />
                {err?.field && <FieldError text={err.text} />}
              </View>
              <Button kind="primary" title={busy ? 'One moment…' : 'Send me a reset link'} busy={busy} disabled={busy} onPress={submit} style={{ minHeight: 56 }} />
              <T size={13} color={C.ink3} style={{ textAlign: 'center' }}>Your links stay exactly where they are.</T>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}
