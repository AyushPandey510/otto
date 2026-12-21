import { useEffect, useState } from 'react'
import { ActivityIndicator, FlatList, Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { useCategories, useLinks, TAB_SPACE } from '../hooks'
import { Icon } from '../components/Icon'
import { ShelfPicker } from '../components/Sheet'
import { Empty, ErrorState, FilterChip, RowSkeletons, ShelfChip, T, Tag } from '../components/ui'
import { shelfLook } from '../lib/cats'
import { siteOf, timeAgo } from '../lib/format'
import { prefs } from '../lib/store'
import { useNav } from '../nav'
import { C, F, shadow } from '../theme'
import type { Link } from '@linkvault/api-client'

function Hl({ text, q, style }: { text: string; q: string; style: object }) {
  if (!q) return <Text style={style}>{text}</Text>
  const re = new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig')
  return <Text style={style}>{text.split(re).map((p, i) => i % 2 ? <Text key={i} style={{ backgroundColor: C.tanSoft, fontFamily: F[700] }}>{p}</Text> : p)}</Text>
}
function snippet(text: string, q: string, n = 150) {
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1
  if (i < 0 || text.length <= n) return text.length > n ? text.slice(0, n) + '…' : text
  const start = Math.max(0, i - 50)
  return (start ? '…' : '') + text.slice(start, start + n) + (start + n < text.length ? '…' : '')
}

/** M07: live search over titles, summaries, notes, tags and sites, with filters and recent searches. */
export default function SearchScreen() {
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [shelf, setShelf] = useState<string | null>(null)
  const [unread, setUnread] = useState(false)
  const [videos, setVideos] = useState(false)
  const [picker, setPicker] = useState(false)
  const cats = useCategories()
  const { recent } = prefs.use()
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 250); return () => clearTimeout(t) }, [text])
  const active = !!(q || shelf || unread || videos)
  const res = useLinks({ q, category: shelf, unread, content_type: videos ? 'video' : null }, 30, active)
  const remember = () => { if (q.length > 1) prefs.set((p) => ({ recent: [q, ...p.recent.filter((r) => r !== q)].slice(0, 8) })) }

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 20, paddingTop: 6, paddingBottom: 12 }}>
        <View style={{ height: 52, borderRadius: 16, backgroundColor: C.card, borderWidth: 2, borderColor: text ? C.lag : C.card, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, ...shadow }}>
          <Icon name="search" size={19} color={C.ink3} />
          <TextInput value={text} onChangeText={setText} placeholder="Search your vault" placeholderTextColor={C.ink3} accessibilityLabel="Search your vault"
            style={{ flex: 1, fontFamily: F[400], fontSize: 16, color: C.ink }} autoCapitalize="none" autoCorrect={false} returnKeyType="search" onSubmitEditing={remember} />
          {!!text && <Pressable accessibilityLabel="Clear search" onPress={() => setText('')} style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: C.line2, alignItems: 'center', justifyContent: 'center' }}><Icon name="close" size={14} /></Pressable>}
        </View>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 20, paddingBottom: 14 }}>
        <FilterChip label={shelf ? shelfLook(shelf).short : 'Any shelf'} on={!!shelf} onPress={() => (shelf ? setShelf(null) : setPicker(true))} />
        <FilterChip label="Not opened" dot on={unread} onPress={() => setUnread(!unread)} />
        <FilterChip label="Videos" on={videos} onPress={() => setVideos(!videos)} />
      </ScrollView>
      {!active ? (
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, gap: 12, paddingBottom: TAB_SPACE }}>
          {recent.length > 0 && (
            <>
              <T w={700} size={15} color={C.ink2}>Recent</T>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{recent.map((r) => <Tag key={r} label={r} onPress={() => setText(r)} />)}</View>
            </>
          )}
          <Empty pose="search" title="What are you looking for?">Try a word you remember, a site like “youtube”, or a tag.</Empty>
        </ScrollView>
      ) : (
        <FlatList
          data={res.items}
          keyExtractor={(l) => String(l.id)}
          keyboardShouldPersistTaps="handled"
          onScrollBeginDrag={remember}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: TAB_SPACE, gap: 10 }}
          ListHeaderComponent={res.items.length ? <T size={14} color={C.ink2} accessibilityLiveRegion="polite">{res.hasNextPage ? `${res.items.length}+ links match.` : `${res.items.length} ${res.items.length === 1 ? 'link matches' : 'links match'}.`} Searching titles, summaries, notes, tags and sites.</T> : undefined}
          renderItem={({ item }) => <Result l={item} q={q} />}
          onEndReached={() => res.hasNextPage && !res.isFetchingNextPage && res.fetchNextPage()}
          ListEmptyComponent={res.isPending ? <RowSkeletons n={4} /> : res.isError ? <ErrorState title="Search didn't work" error={res.error} onRetry={() => res.refetch()} />
            : <Empty pose="search" title={q ? `Nothing found for “${q}”` : 'No links match'}>Check the spelling, try a shorter word{shelf || unread || videos ? ', or remove a filter' : ''}.</Empty>}
          ListFooterComponent={res.isFetchingNextPage ? <ActivityIndicator color={C.lag} /> : undefined}
        />
      )}
      <ShelfPicker visible={picker} current={shelf} shelves={cats.data ?? []} onPick={setShelf} onClose={() => setPicker(false)} />
    </View>
  )
}

function Result({ l, q }: { l: Link; q: string }) {
  const nav = useNav()
  const noteHit = q && l.note?.toLowerCase().includes(q.toLowerCase())
  return (
    <Pressable onPress={() => nav.openLink(l.id)} accessibilityRole="button" style={{ borderRadius: 18, backgroundColor: C.card, padding: 14, gap: 6, ...shadow }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><ShelfChip name={l.category} /><T size={12} color={C.ink3}>{timeAgo(l.created_at)}</T></View>
      <Hl text={l.title || l.url} q={q} style={{ fontFamily: F[700], fontSize: 15, color: C.ink, lineHeight: 21 }} />
      {l.summary ? <Hl text={snippet(l.summary, q)} q={q} style={{ fontFamily: F[400], fontSize: 13, color: C.ink2, lineHeight: 19 }} /> : null}
      {noteHit ? <View style={{ backgroundColor: C.paper, borderRadius: 10, padding: 8, flexDirection: 'row', gap: 6 }}><Icon name="note" size={14} color={C.ink2} /><Hl text={`Your note: ${snippet(l.note!, q, 100)}`} q={q} style={{ fontFamily: F[400], fontSize: 13, color: C.ink2, flex: 1 }} /></View> : null}
      <T size={12} color={C.ink3}>{siteOf(l)}{l.is_read ? '' : ' · not opened yet'}</T>
    </Pressable>
  )
}
