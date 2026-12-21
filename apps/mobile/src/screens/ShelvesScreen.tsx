import { useState } from 'react'
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { ApiError, type Category } from '@linkvault/api-client'
import { Header } from '../components/Header'
import { Icon } from '../components/Icon'
import { Sheet } from '../components/Sheet'
import { useToast } from '../components/Toast'
import { Button, Delayed, ErrorState, FieldError, IconButton, Input, ShelfIcon, Skel, T } from '../components/ui'
import { useCategories, useLinkMutations } from '../hooks'
import { shelfLook } from '../lib/cats'
import { prefs } from '../lib/store'
import { useNav } from '../nav'
import { C } from '../theme'

/** M05: every shelf as a tinted tile, plus the cross-shelf lists and "add a shelf". */
export default function ShelvesScreen() {
  const nav = useNav()
  const cats = useCategories()
  const { pinned } = prefs.use()
  const { addCategory, deleteCategory } = useLinkMutations()
  const toast = useToast()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [err, setErr] = useState('')

  // Only shelves that hold links; empty ones are still pickable from a link's details.
  const list = [...(cats.data ?? [])].filter((c) => c.count > 0).sort((a, b) => (pinned.includes(b.name) ? 1 : 0) - (pinned.includes(a.name) ? 1 : 0) || b.count - a.count)
  const total = list.reduce((n, c) => n + c.count, 0)
  const used = list.filter((c) => c.count > 0).length

  async function add() {
    const n = name.trim()
    if (!n) return setErr('Give your shelf a name, like "Side projects".')
    if (list.some((c) => c.name.toLowerCase() === n.toLowerCase())) return setErr('You already have a shelf with that name.')
    try { await addCategory.mutateAsync(n); setAdding(false); setName(''); toast({ text: `Added the ${n} shelf.`, tone: 'ok' }) }
    catch (e) { setErr(e instanceof ApiError && e.status === 409 ? 'You already have a shelf with that name.' : `Couldn't add it: ${(e as Error).message}`) }
  }
  const remove = (c: Category) => Alert.alert(`Remove ${c.name}?`, c.count ? `Its ${c.count} ${c.count === 1 ? 'link stays' : 'links stay'} saved and go back to the shelf Otto picked.` : 'It has no links.', [
    { text: 'Keep it', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: () => deleteCategory.mutate(c.id, { onSuccess: () => toast({ text: `Removed ${c.name}.`, tone: 'ok' }) }) },
  ])

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={cats.isRefetching} onRefresh={() => { void cats.refetch() }} tintColor={C.lag} />}>
      <Header back title="Shelves" right={<IconButton icon="plus" label="Add a shelf" onPress={() => { setErr(''); setAdding(true) }} />}
        sub={cats.data ? `${total} ${total === 1 ? 'link' : 'links'} on ${used} ${used === 1 ? 'shelf' : 'shelves'}. Shelves with links show here. Press and hold your own shelves to remove them.` : undefined} />
      <View style={{ paddingHorizontal: 20, gap: 10 }}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {([['all', 'All links', 'inbox'], ['unread', 'Not opened', 'clock'], ['videos', 'Videos', 'video']] as const).map(([k, label, icon]) => (
            <Pressable key={k} accessibilityRole="button" onPress={() => nav.push({ name: 'list', kind: k })} style={st.quick}>
              <Icon name={icon} size={20} color={C.lag} /><T w={600} size={13}>{label}</T>
            </Pressable>
          ))}
          <Pressable accessibilityRole="button" onPress={() => nav.push({ name: 'collections' })} style={st.quick}>
            <Icon name="stack" size={20} color={C.lag} /><T w={600} size={13}>Collections</T>
          </Pressable>
        </View>
        {cats.isPending ? <Delayed><View style={st.grid}>{Array.from({ length: 8 }, (_, i) => <Skel key={i} w="48%" h={104} r={20} />)}</View></Delayed>
          : cats.isError ? <ErrorState error={cats.error} onRetry={() => cats.refetch()} />
          : list.length === 0 ? (
            <T size={14} color={C.ink2}>No links on your shelves yet. Save one and its shelf shows up here.</T>
          ) : (
            <View style={st.grid}>
              {list.map((c) => {
                const l = shelfLook(c.name)
                return (
                  <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={`${c.name}, ${c.count} links`}
                    onPress={() => nav.push({ name: 'shelf', shelf: c.name })} onLongPress={c.is_default ? undefined : () => remove(c)}
                    style={({ pressed }) => [st.tile, { backgroundColor: l.tint, transform: [{ scale: pressed ? 0.98 : 1 }] }]}>
                    <View style={st.tileIc}><ShelfIcon name={c.name} size={20} /></View>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 }}>
                      <T w={700} size={15} color={l.ink} numberOfLines={1} style={{ flex: 1 }}>{l.short}</T>
                      <T w={600} size={13} color={l.ink}>{c.count}</T>
                    </View>
                  </Pressable>
                )
              })}
            </View>
          )}
      </View>
      <Sheet visible={adding} onClose={() => setAdding(false)} label="Add a shelf">
        <T head size={22}>New shelf</T>
        <T size={14} color={C.ink2}>For anything the built-in shelves don't cover. You can move links onto it from their details.</T>
        <Input value={name} onChangeText={(v) => { setName(v); setErr('') }} placeholder="Shelf name" maxLength={80} autoFocus invalid={!!err} onSubmitEditing={add} accessibilityLabel="Shelf name" />
        {err ? <FieldError text={err} /> : null}
        <Button kind="primary" title="Add shelf" busy={addCategory.isPending} onPress={add} />
      </Sheet>
    </ScrollView>
  )
}

const st = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  tile: { width: '48.5%', height: 104, borderRadius: 20, padding: 12, justifyContent: 'space-between' },
  tileIc: { width: 36, height: 36, borderRadius: 11, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  quick: { flex: 1, minHeight: 64, borderRadius: 16, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', gap: 4 },
})
