import { useMemo, useState } from 'react'
import { ActivityIndicator, FlatList, ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Header } from '../components/Header'
import { LinkRow, needsCheck } from '../components/LinkRow'
import { Banner, Button, Empty, ErrorState, FilterChip, IconButton, RowSkeletons, ShelfIcon, T } from '../components/ui'
import { useCategories, useLinks, type Filters } from '../hooks'
import { shelfLook } from '../lib/cats'
import { ageMs } from '../lib/format'
import { prefs } from '../lib/store'
import { useNav } from '../nav'
import { C } from '../theme'

type Kind = 'all' | 'unread' | 'videos'
const TITLES: Record<Kind, [string, string]> = {
  all: ['All links', 'Everything you saved, newest first.'],
  unread: ['Not opened yet', "Saved but never opened. Here's your second look."],
  videos: ['Videos', 'Every video you saved, from any shelf.'],
}

/** M06: one shelf (tinted header) or a cross-shelf list, with filter chips and infinite scroll. */
export default function ListScreen({ shelf, kind }: { shelf?: string; kind?: Kind }) {
  const nav = useNav()
  const [tag, setTag] = useState<string | null>(null)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const filters: Filters = { category: shelf ?? null, tag, unread: kind === 'unread' || unreadOnly, content_type: kind === 'videos' ? 'video' : null }
  const q = useLinks(filters)
  const cats = useCategories()
  const p = prefs.use()
  const look = shelfLook(shelf)
  const cat = cats.data?.find((c) => c.name === shelf)
  const filtered = !!tag || unreadOnly
  const tags = useMemo(() => {
    const n = new Map<string, number>()
    for (const l of q.items) for (const t of l.tags) n.set(t, (n.get(t) ?? 0) + 1)
    return [...n].filter(([, c]) => c > 1).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t]) => t)
  }, [q.items])
  const unsure = q.items.filter((l) => needsCheck(l, p.confirmed)).length
  const fresh = q.items.filter((l) => ageMs(l.created_at) < 7 * 86400000).length

  const head = shelf ? (
    <View style={{ backgroundColor: look.tint, paddingHorizontal: 20, paddingBottom: 18, gap: 12 }}>
      <SafeAreaView edges={['top']}><View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: 6 }}><IconButton icon="back" label="Back" onPress={nav.back} /></View></SafeAreaView>
      <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
        <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}><ShelfIcon name={shelf} size={30} /></View>
        <View style={{ flex: 1 }}>
          <T head size={26} color={look.ink} accessibilityRole="header">{look.name}</T>
          <T size={14} color={look.ink}>{cat ? `${cat.count} ${cat.count === 1 ? 'link' : 'links'}${fresh ? ` · ${fresh} new this week` : ''}` : ' '}</T>
        </View>
      </View>
    </View>
  ) : <SafeAreaView edges={['top']}><Header back title={TITLES[kind!][0]} sub={TITLES[kind!][1]} /></SafeAreaView>

  const chips = (q.items.length > 0 || filtered) && (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 20, paddingVertical: 14 }}>
      <FilterChip label="All" on={!filtered} onPress={() => { setTag(null); setUnreadOnly(false) }} />
      {kind !== 'unread' && <FilterChip label="Not opened" dot on={unreadOnly} onPress={() => setUnreadOnly(!unreadOnly)} />}
      {tags.map((t) => <FilterChip key={t} label={`#${t}`} on={tag === t} onPress={() => setTag(tag === t ? null : t)} />)}
    </ScrollView>
  )

  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <FlatList
        data={q.items}
        keyExtractor={(l) => String(l.id)}
        ListHeaderComponent={<>{head}{chips}{shelf && unsure > 0 && <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}><Banner tone="warn">Otto wasn't sure about {unsure === 1 ? '1 link' : `${unsure} links`} here. They say "Check shelf?". Open one to keep it or move it.</Banner></View>}</>}
        renderItem={({ item }) => <View style={{ paddingHorizontal: 20, paddingBottom: 10 }}><LinkRow l={item} summary /></View>}
        onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && q.fetchNextPage()}
        onEndReachedThreshold={0.5}
        refreshing={q.isRefetching && !q.isFetchingNextPage}
        onRefresh={() => { void q.refetch() }}
        ListEmptyComponent={
          q.isPending ? <View style={{ padding: 20 }}><RowSkeletons /></View>
          : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
          : filtered ? <Empty pose="search" title="No links match these filters" action={<Button title="Clear filters" onPress={() => { setTag(null); setUnreadOnly(false) }} />} />
          : kind === 'unread' ? <Empty pose="cheer" title="You've opened everything!">Nice. New saves wait here until you open them.</Empty>
          : kind === 'videos' ? <Empty pose="sleep" title="No videos yet">Share a YouTube or Vimeo link and Otto puts it here as well as on its shelf.</Empty>
          : shelf ? <Empty pose="sleep" title="This shelf is empty" action={<Button kind="primary" icon="plus" title="Save a link" onPress={() => nav.openSave()} />}>When Otto reads a link about {look.short.toLowerCase()}, it lands here. You can also move links here.</Empty>
          : <Empty pose="pebble" title="Nothing saved yet" action={<Button kind="primary" icon="plus" title="Save your first link" onPress={() => nav.openSave()} />} />
        }
        ListFooterComponent={q.isFetchingNextPage ? <ActivityIndicator color={C.lag} style={{ margin: 20 }} /> : q.items.length > 6 && !q.hasNextPage ? <T size={12} color={C.ink3} style={{ textAlign: 'center', padding: 16 }}>That's everything.</T> : undefined}
        contentContainerStyle={{ paddingBottom: 40 }}
      />
    </View>
  )
}
