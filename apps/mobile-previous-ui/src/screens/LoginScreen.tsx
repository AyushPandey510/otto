import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { api, API_URL, tokenStore } from '../api';
import { Button } from '../components/ui';
import { useTheme } from '../theme';

export default function LoginScreen() {
  const t = useTheme();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    setError('');
    setBusy(true);
    try {
      const r = mode === 'login' ? await api.login(email.trim(), password) : await api.signup(email.trim(), password);
      await tokenStore.set(r.token);
    } catch (e) {
      setError(e instanceof TypeError ? `Can't reach the server at ${API_URL}` : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const input = [s.input, { borderColor: t.line, color: t.ink, backgroundColor: t.card }];
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[s.wrap, { backgroundColor: t.bg }]}>
      <View style={[s.card, { backgroundColor: t.card, borderColor: t.line }]}>
        <Text style={[s.h, { color: t.ink }]}>🔖 {mode === 'login' ? 'Log in to LinkVault' : 'Create your LinkVault'}</Text>
        <Text style={{ color: t.muted, marginBottom: 14 }}>Save links from anywhere. Each one is categorized and summarized for you.</Text>
        <TextInput style={input} placeholder="Email" placeholderTextColor={t.muted} autoCapitalize="none"
          autoComplete="email" keyboardType="email-address" value={email} onChangeText={setEmail} />
        <TextInput style={input} placeholder="Password (8+ characters)" placeholderTextColor={t.muted} secureTextEntry
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChangeText={setPassword} />
        {!!error && <Text style={{ color: t.danger, marginBottom: 8 }}>{error}</Text>}
        <Button title={mode === 'login' ? 'Log in' : 'Sign up'} onPress={submit} disabled={busy || !email || password.length < 8} />
        <Text style={{ color: t.brand, marginTop: 14, textAlign: 'center' }} onPress={() => setMode(mode === 'login' ? 'signup' : 'login')}>
          {mode === 'login' ? 'New here? Create an account' : 'Have an account? Log in'}
        </Text>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, justifyContent: 'center', padding: 20 },
  card: { borderWidth: 1, borderRadius: 14, padding: 20 },
  h: { fontSize: 22, fontWeight: '700', marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 8, padding: 12, marginBottom: 10, fontSize: 16 },
});
