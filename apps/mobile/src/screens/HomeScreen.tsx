import { useState } from 'react'
import { Pressable, RefreshControl, ScrollView, View } from 'react-native'
import { isProcessing } from '@linkvault/api-client'
import { Icon } from '../components/Icon'
import { LinkCardSmall, LinkRow } from '../components/LinkRow'
import { Otto } from '../components/Otto'
import { Button, Empty, ErrorState, RowSkeletons, Section, T } from '../components/ui'
import { useCategories, useLinks } from '../hooks'
import { tokenStore } from '../api'
import { useNav } from '../nav'
import { ageMs, timeAgo } from '../lib/format'
import { prefs } from '../lib/store'
import { C, shadow } from '../theme'

const DAY = 86400000
const today = () => new Date().toDateString()

/** M04: greeting, search, what Otto is reading, "3 for today", recent saves. */
export default function HomeScreen() {
  const nav = useNav()
  const links = useLinks({}, 40)
  const cats = useCategories()
  const p = prefs.use()
  const [pulling, setPulling] = useState(false)
  const raw = tokenStore.email().split('@')[0].split(/[._+\-\d]/)[0]
  const name = raw.length > 1 ? raw[0].toUpperCase() + raw.slice(1) : ''
  const day = new Date().toLocaleDateString(undefined, { weekday: 'long' })

  const refresh = async () => { setPulling(true); await Promise.all([links.refetch(), cats.refetch()]); setPulling(false) }
  const items = links.items
  const working = items.filter((l) => isProcessing(l) || l.status === 'failed')
  const hidden = p.todayHidden.day === today() ? p.todayHidden.ids : []
  const picks = items.filter((l) => l.status === 'ready' && !l.is_read && ageMs(l.created_at) > 2 * DAY && !hidden.includes(l.id)).sort((a, b) => a.id - b.id).slice(0, 3)
  const recent = items.filter((l) => l.status === 'ready').slice(0, 8)
  const skip = (id: number) => prefs.set((v) => ({ todayHidden: { day: today(), ids: [...(v.todayHidden.day === today() ? v.todayHidden.ids : []), id] } }))

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={pulling} onRefresh={refresh} tintColor={C.lag} />}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 6, paddingBottom: 10 }}>
        <View><T size={14} color={C.ink3}>{day}</T><T head size={26} accessibilityRole="header">{name ? `Hi ${name}` : 'Hi there'}</T></View>
        <Pressable accessibilityRole="button" accessibilityLabel="You and settings" onPress={() => nav.setTab('me')} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: C.lagSoft, alignItems: 'center', justifyContent: 'center' }}>
          <T w={700} size={16} color="#0E6570">{(name[0] ?? tokenStore.email()[0] ?? '·').toUpperCase()}</T>
        </Pressable>
      </View>
      <Pressable accessibilityRole="search" onPress={() => nav.setTab('search')} style={{ marginHorizontal: 20, marginBottom: 16, height: 50, borderRadius: 16, backgroundColor: C.card, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, ...shadow }}>
        <Icon name="search" size={19} color={C.ink3} /><T size={15} color={C.ink3}>Search your vault</T>
      </Pressable>

      {links.isPending ? <View style={{ paddingHorizontal: 20 }}><RowSkeletons /></View>
        : links.isError ? <ErrorState title="Couldn't load your vault" error={links.error} onRetry={() => links.refetch()} />
        : items.length === 0 ? (
          <Empty pose="pebble" title="Your vault is ready" action={<Button kind="primary" icon="plus" title="Save your first link" onPress={() => nav.openSave()} />}>
            Tap Share in any app, then LinkVault. Or tap the orange + to paste a link.
          </Empty>
        ) : (
          <View style={{ gap: 22 }}>
            {working.length > 0 && (
              <View style={{ paddingHorizontal: 20, gap: 10 }}>
                {working.slice(0, 3).map((l) => <LinkRow key={l.id} l={l} />)}
              </View>
            )}
            {picks.length > 0 && (
              <View style={{ backgroundColor: C.tanSoft, paddingVertical: 16, gap: 10 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20 }}>
                  <T head size={19} accessibilityRole="header">3 for today</T><T size={12} color={C.ink2}>Tap ✕ to skip for today</T>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: 20 }}>
                  {picks.map((l) => <LinkCardSmall key={l.id} l={l} why={`Saved ${timeAgo(l.created_at)}, not opened yet`} onSkip={() => skip(l.id)} />)}
                </ScrollView>
              </View>
            )}
            <Section title="Recently saved" style={{ paddingHorizontal: 20 }}
              right={<Pressable onPress={() => nav.push({ name: 'list', kind: 'all' })} hitSlop={10}><T w={600} size={14} color={C.lag}>See all</T></Pressable>}>
              {recent.length ? recent.map((l) => <LinkRow key={l.id} l={l} />)
                : <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Otto pose="read" size={48} /><T size={14} color={C.ink2} style={{ flex: 1 }}>Otto is still reading your newest links.</T></View>}
            </Section>
          </View>
        )}
    </ScrollView>
  )
}
