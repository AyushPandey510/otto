import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { isProcessing, type Link } from '@linkvault/api-client'
import { ageMs, siteOf, timeAgo, typeLabel } from '../lib/format'
import { needsCheck, readTime } from '../lib/filing'
import { prefs } from '../lib/store'
import { ShelfQuestion } from './FileLink'
import { useNav } from '../nav'
import { C, shadow } from '../theme'
import { Icon } from './Icon'
import { Otto } from './Otto'
import { Favicon, ShelfChip, ShelfTileIcon, T, Tag } from './ui'

export { needsCheck } from '../lib/filing'

const STEPS = ['Opening the page', 'Reading it', 'Picking a shelf', 'Writing a short summary']
export function ProcessingSteps({ link }: { link: Link }) {
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t) }, [])
  const now = link.status === 'pending' ? 0 : Math.min(3, 1 + Math.floor(ageMs(link.created_at) / 2500))
  return (
    <View style={{ gap: 6 }} accessibilityLiveRegion="polite">
      {STEPS.map((s, i) => (
        <View key={s} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {i < now ? <Icon name="check" size={18} color={C.ok} /> : <View style={[st.ring, i === now && { borderColor: C.lag }]} />}
          <T size={14} w={i === now ? 600 : 400} color={i < now ? C.ok : i === now ? C.ink : C.ink3}>{s}</T>
        </View>
      ))}
    </View>
  )
}

/** A saved link as a phone row. `summary` shows two lines of Otto's summary. */
export function LinkRow({ l, summary = false }: { l: Link; summary?: boolean }) {
  const nav = useNav()
  const { confirmed } = prefs.use()
  const proc = isProcessing(l)
  const failed = l.status === 'failed'
  const title = l.title || siteOf(l)
  return (
    <Pressable onPress={() => nav.openLink(l.id)} accessibilityRole="button" accessibilityLabel={`${title}. ${l.is_read ? '' : 'Not opened yet.'}`}
      style={({ pressed }) => [st.row, proc && st.proc, failed && st.failed, pressed && { opacity: 0.8 }]}>
      {proc ? <View style={st.ic}><Otto pose="read" size={52} /></View> : <ShelfTileIcon name={l.category} size={56} iconSize={26} radius={16} />}
      <View style={{ flex: 1, gap: 4 }}>
        <T w={700} size={15} numberOfLines={2}>{l.title || l.url}</T>
        {proc ? <T size={13} color={C.lag} w={600}>Otto is reading it…</T>
          : failed ? <T size={13} color={C.err} w={500}>Couldn't read the page. Tap to retry.</T>
          : summary && l.summary ? <T size={13} color={C.ink2} numberOfLines={2}>{l.summary}</T> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Favicon url={l.url} size={16} />
          <T size={12} color={C.ink3} numberOfLines={1} style={{ flexShrink: 1 }}>{siteOf(l)} · {timeAgo(l.created_at)}{typeLabel(l.content_type) && l.content_type !== 'article' ? ` · ${typeLabel(l.content_type)}` : ''}{!proc && readTime(l) ? ` · ${readTime(l)}` : ''}</T>
          {!l.is_read && <View style={st.dot} accessibilityLabel="Not opened yet" />}
        </View>
        {needsCheck(l, confirmed) && <View style={{ marginTop: 4, gap: 6 }}><Tag label="Check shelf?" tint={C.warnSoft} color={C.warn} /><ShelfQuestion l={l} compact /></View>}
      </View>
    </Pressable>
  )
}

/** Card for horizontal rows ("3 for today"). */
export function LinkCardSmall({ l, why, onSkip }: { l: Link; why: string; onSkip?: () => void }) {
  const nav = useNav()
  return (
    <Pressable onPress={() => nav.openLink(l.id)} accessibilityRole="button" style={st.small}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <ShelfChip name={l.category} />
        {onSkip && <Pressable accessibilityLabel="Not today" onPress={onSkip} hitSlop={10}><Icon name="close" size={18} color={C.ink3} /></Pressable>}
      </View>
      <T w={700} size={15} numberOfLines={2}>{l.title || siteOf(l)}</T>
      <T size={12} color={C.ink3}>{why}</T>
    </Pressable>
  )
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12, padding: 12, borderRadius: 18, backgroundColor: C.card, alignItems: 'flex-start', ...shadow },
  proc: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#BFE3E8', backgroundColor: '#FBFEFE' },
  failed: { borderWidth: 1.5, borderColor: '#F3C4CA' },
  ic: { width: 56, height: 56, borderRadius: 16, backgroundColor: C.lagSoft, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.tan, marginLeft: 'auto' },
  ring: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: '#CBD0DE' },
  small: { width: 250, borderRadius: 20, backgroundColor: C.card, padding: 14, gap: 8 },
})
