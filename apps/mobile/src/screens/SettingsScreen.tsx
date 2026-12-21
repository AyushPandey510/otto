import { Platform, Pressable, ScrollView, Switch, View, type ViewStyle } from 'react-native'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api, API_URL, tokenStore } from '../api'
import { Header } from '../components/Header'
import { Icon, type IconName } from '../components/Icon'
import { Otto } from '../components/Otto'
import { useToast } from '../components/Toast'
import { Button, Input, T } from '../components/ui'
import { Sheet } from '../components/Sheet'
import { useState } from 'react'
import { TAB_SPACE, useCategories, useSetName } from '../hooks'
import { prefs } from '../lib/store'
import { useNav } from '../nav'
import { C } from '../theme'

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ borderRadius: 20, backgroundColor: C.card, overflow: 'hidden' }}>
      <T w={700} size={13} color={C.ink2} style={{ paddingHorizontal: 14, paddingTop: 12, paddingBottom: 8 }} accessibilityRole="header">{title}</T>
      {children}
    </View>
  )
}
function Row({ icon, label, right, onPress, sub, color = C.ink2 }: { icon: IconName; label: string; right?: React.ReactNode; onPress?: () => void; sub?: string; color?: string }) {
  const style: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingHorizontal: 14, paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.line2 }
  const inner = (
    <>
      <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: C.paper, alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={17} color={color} /></View>
      <View style={{ flex: 1 }}><T w={500} size={15} color={color === C.err ? C.err : C.ink}>{label}</T>{sub ? <T size={12} color={C.ink3}>{sub}</T> : null}</View>
      {right}{onPress && <Icon name="chev" size={17} color={C.ink3} />}
    </>
  )
  return onPress ? <Pressable accessibilityRole="button" onPress={onPress} style={style}>{inner}</Pressable> : <View style={style}>{inner}</View>
}

/** M10: "You". Stats, ways to save, calm mode and text size, account. */
export default function SettingsScreen() {
  const p = prefs.use()
  const nav = useNav()
  const cats = useCategories()
  const qc = useQueryClient()
  const toast = useToast()
  const me = useQuery({ queryKey: ['me'], queryFn: api.me, staleTime: 5 * 60_000 })
  const googleOnly = me.data?.has_password === false
  const setNameM = useSetName()
  const [naming, setNaming] = useState(false)
  const [nameDraft, setNameDraft] = useState('')
  const saveName = () => setNameM.mutate(nameDraft.trim() || null, {
    onSuccess: (m) => { setNaming(false); toast({ text: m.name ? `Otto will call you ${m.name}.` : 'Name removed.', tone: 'ok' }) },
    onError: (e) => toast({ text: `Couldn't save it: ${(e as Error).message}`, tone: 'err' }) })
  const setPassword = async () => {
    try {
      await api.requestPasswordReset(tokenStore.email())
      toast({ text: `We emailed ${tokenStore.email()} a link to set a password.`, tone: 'ok', ms: 6000 })
    } catch { toast({ text: "Couldn't send the email. Try again in a minute.", tone: 'err' }) }
  }
  const logout = async () => {
    try { await api.logout() } catch { /* drop the token locally either way */ }
    await tokenStore.set(null); qc.clear()
  }
  const total = cats.data?.reduce((n, c) => n + c.count, 0) ?? 0
  const used = cats.data?.filter((c) => c.count > 0).length ?? 0
  const sw = (v: boolean, on: (v: boolean) => void, label: string) => (
    <Switch accessibilityLabel={label} value={v} onValueChange={on} trackColor={{ true: C.lag, false: '#C9CEDC' }} thumbColor="#fff" ios_backgroundColor="#C9CEDC" />
  )
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: TAB_SPACE }}>
      <Header title="You" />
      <View style={{ paddingHorizontal: 20, gap: 14 }}>
        <View style={{ borderRadius: 22, backgroundColor: C.lagSoft, padding: 16, flexDirection: 'row', gap: 14, alignItems: 'center' }}>
          <Otto pose="pebble" size={64} />
          <View style={{ flex: 1 }}>
            <T w={700} size={17} numberOfLines={1}>{tokenStore.email() || 'Your vault'}</T>
            <T size={13} color="#0E6570">{total} {total === 1 ? 'link' : 'links'} · {used} {used === 1 ? 'shelf' : 'shelves'} in use</T>
          </View>
        </View>
        <Group title="Saving">
          <Row icon="share" label="Share menu" sub={Platform.OS === 'ios' ? 'Share → LinkVault in Safari and any app' : 'Share → LinkVault in Chrome and any app'} right={<T w={600} size={13} color={C.ok}>On</T>} />
          <Row icon="plus" label="Save a link" sub="Paste a link from your clipboard" onPress={() => nav.openSave()} />
          <Row icon="down" label="Import links" sub="Paste a list of links" onPress={() => nav.push({ name: 'import' })} />
          <Row icon="sliders" label="Filing rules" sub="Send a site or a word to the shelf you want" onPress={() => nav.push({ name: 'rules' })} />
        </Group>
        <Group title="Feel">
          <Row icon="sun" label="Calm mode" sub="Hides Otto and stops animations" right={sw(p.calm, (v) => prefs.set({ calm: v }), 'Calm mode')} />
          <Row icon="eye" label="Bigger text" sub="About 12% larger" right={sw(p.big, (v) => prefs.set({ big: v }), 'Bigger text')} />
        </Group>
        <Group title="Account">
          <Row icon="user" label="Your name" sub={me.data?.name ? `${me.data.name} · shown on your public collections` : 'Tell Otto what to call you'} onPress={() => { setNameDraft(me.data?.name ?? ''); setNaming(true) }} />
          {me.data?.google && <Row icon="check" label="Signs in with Google" sub={tokenStore.email()} />}
          {googleOnly
            ? <Row icon="lock" label="Set a password" sub="We'll email you a link, so you can also log in without Google" onPress={setPassword} />
            : <Row icon="lock" label="Change password" sub="Signs out your other devices" onPress={() => nav.push({ name: 'password' })} />}
          <Row icon="phone" label="Signed-in devices" sub="See where you're logged in, log out everywhere" onPress={() => nav.push({ name: 'sessions' })} />
          <Row icon="globe" label="Server" sub={API_URL} />
          <Row icon="logout" label="Log out" onPress={logout} />
        </Group>
        <Group title="Danger zone">
          <Row icon="trash" label="Delete account" sub="Removes your account and every link" color={C.err} onPress={() => nav.push({ name: 'delete' })} />
        </Group>
        <T size={12} color={C.ink3} style={{ textAlign: 'center' }}>LinkVault for {Platform.OS === 'ios' ? 'iPhone' : 'Android'} · early version. Your links are private to you.</T>
      </View>
      <Sheet visible={naming} onClose={() => setNaming(false)} label="Your name">
        <T head size={22}>What should Otto call you?</T>
        <T size={14} color={C.ink2}>Shown in greetings and as "Collected by …" on collections you make public. Your email never is.</T>
        <Input value={nameDraft} onChangeText={setNameDraft} placeholder="Your name" maxLength={50} autoFocus onSubmitEditing={saveName} accessibilityLabel="Your name" />
        <Button kind="primary" title="Save" busy={setNameM.isPending} onPress={saveName} />
      </Sheet>
    </ScrollView>
  )
}
