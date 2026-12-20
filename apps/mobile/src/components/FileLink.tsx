import { Pressable, View } from 'react-native'
import type { Link } from '@linkvault/api-client'
import { useLinkMutations } from '../hooks'
import { shelfLook } from '../lib/cats'
import { SOURCE_LABEL, whyText } from '../lib/filing'
import { prefs } from '../lib/store'
import { useNav } from '../nav'
import { C } from '../theme'
import { Icon } from './Icon'
import { useToast } from './Toast'
import { ShelfIcon, T } from './ui'

/** File a link on a shelf. Every change teaches LinkVault; a notice says when it became a rule. */
export function useFileLink() {
  const { update } = useLinkMutations()
  const toast = useToast()
  const nav = useNav()
  return (l: Link, category: string) => {
    prefs.set((v) => ({ confirmed: [...v.confirmed, l.id] }))
    // mutateAsync: the chip that was tapped usually unmounts right away, which would skip mutate()'s callbacks.
    update.mutateAsync({ id: l.id, patch: { category } }).then((out) => {
      if (out.notice) toast({ text: out.notice, tone: 'ok', ms: 7000, action: { label: 'Rules', run: () => nav.push({ name: 'rules' }) } })
      else toast({ text: category === l.category ? `Kept on ${shelfLook(category).short}. Otto will remember.` : `Moved to ${shelfLook(category).short}. Otto will remember.`, tone: 'ok' })
    }, (e) => toast({ text: `Couldn't move it. ${(e as Error).message}`, tone: 'err' }))
  }
}

function Chip({ name, keep, onPress }: { name: string; keep?: boolean; onPress: () => void }) {
  const look = shelfLook(name)
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={keep ? `Keep on ${look.name}` : `Move to ${look.name}`} onPress={onPress} hitSlop={4}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 34, paddingHorizontal: 11, borderRadius: 999, borderWidth: 1, borderColor: C.line, backgroundColor: pressed ? C.paper : C.card })}>
      {keep ? <Icon name="check" size={14} color={C.ok} sw={2.6} /> : <ShelfIcon name={name} size={14} />}
      <T w={600} size={13}>{look.short}{keep ? '' : '?'}</T>
    </Pressable>
  )
}

/** "Is this X?" one-tap fixes for links Otto wasn't sure about. */
export function ShelfQuestion({ l, compact = false }: { l: Link; compact?: boolean }) {
  const file = useFileLink()
  const sugg = (l.suggestions ?? []).filter((s) => s !== l.category).slice(0, compact ? 2 : 3)
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }} accessibilityLabel="Which shelf?">
      {!compact && <T w={600} size={13} color={C.warn}>Is this</T>}
      {l.category && <Chip name={l.category} keep onPress={() => file(l, l.category!)} />}
      {sugg.map((s) => <Chip key={s} name={s} onPress={() => file(l, s)} />)}
    </View>
  )
}

/** Who decided the shelf, and the reasons. */
export function WhyBox({ l }: { l: Link }) {
  const reasons = l.why ?? []
  return (
    <View style={{ backgroundColor: C.card, borderRadius: 18, padding: 14, gap: 6 }} accessibilityLiveRegion="polite">
      <T w={700} size={14}>{SOURCE_LABEL[l.category_source ?? 'auto'] ?? SOURCE_LABEL.auto}</T>
      {reasons.length
        ? reasons.map((r) => <T key={r} size={13} color={C.ink2}>• {whyText(r)}</T>)
        : <T size={13} color={C.ink3}>No details for this one.</T>}
      {l.category_source !== 'you' && <T size={12} color={C.ink3}>Wrong? Pick the right shelf and Otto learns from it.</T>}
    </View>
  )
}
