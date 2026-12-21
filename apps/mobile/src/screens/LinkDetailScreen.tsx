import { useEffect, useState } from 'react'
import { Alert, Image, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import * as Linking from 'expo-linking'
import * as Clipboard from 'expo-clipboard'
import { ApiError, isProcessing, type LinkUpdate } from '@linkvault/api-client'
import { Icon, type IconName } from '../components/Icon'
import { ProcessingSteps, needsCheck } from '../components/LinkRow'
import { ShelfQuestion, WhyBox, useFileLink } from '../components/FileLink'
import { readTime } from '../lib/filing'
import { Otto, OttoHead } from '../components/Otto'
import { ShelfPicker } from '../components/Sheet'
import { useToast } from '../components/Toast'
import { LinkCollections, ShareLinkSheet } from './CollectionsScreen'
import { Banner, Button, Empty, Favicon, IconButton, Input, ShelfChip, ShelfIcon, Skel, T, Tag } from '../components/ui'
import { useCategories, useLink, useLinkMutations } from '../hooks'
import { shelfLook } from '../lib/cats'
import { fullDate, siteOf, timeAgo, typeLabel } from '../lib/format'
import { prefs } from '../lib/store'
import { scheduleDelete, undoDelete } from '../lib/undoDelete'
import { useNav } from '../nav'
import { C, shadow } from '../theme'

const SOURCES: Record<string, string> = { web: 'the web app', bookmarklet: 'the bookmarklet', share: 'the Share menu', api: 'this app', extension: 'the extension', import: 'an import' }

/** M08: one link. Summary, open original, shelf, tags, note, and actions along the bottom. */
export default function LinkDetailScreen({ id }: { id: number }) {
  const nav = useNav()
  const q = useLink(id)
  const cats = useCategories()
  const { update, reprocess, remove } = useLinkMutations()
  const toast = useToast()
  const p = prefs.use()
  const insets = useSafeAreaInsets()
  const [picker, setPicker] = useState(false)
  const [note, setNote] = useState('')
  const [sharing, setSharing] = useState(false)
  const [tag, setTag] = useState('')
  const [imgOk, setImgOk] = useState(true)
  const [why, setWhy] = useState(false)
  const file = useFileLink()
  const l = q.data
  useEffect(() => setNote(l?.note ?? ''), [l?.id, l?.note])

  const patch = (pt: LinkUpdate, msg?: string) => l && update.mutate({ id: l.id, patch: pt }, {
    onSuccess: () => msg && toast({ text: msg, tone: 'ok' }),
    onError: (e) => toast({ text: `Couldn't save that: ${(e as Error).message}`, tone: 'err' }),
  })

  if (q.isPending) return (
    <SafeAreaView style={{ flex: 1, padding: 20, gap: 14 }}><Skel w={44} h={44} r={14} /><Skel h={150} r={22} /><Skel w="70%" h={26} /><Skel h={90} r={20} /></SafeAreaView>
  )
  if (q.isError || !l) {
    const gone = q.error instanceof ApiError && q.error.status === 404
    return (
      <SafeAreaView style={{ flex: 1 }}>
        <View style={{ padding: 16 }}><IconButton icon="back" label="Back" onPress={nav.back} /></View>
        <Empty pose={gone ? 'search' : 'oops'} title={gone ? 'This link is gone' : "Couldn't open this link"} action={!gone ? <Button title="Try again" icon="refresh" onPress={() => q.refetch()} /> : undefined}>
          {gone ? 'It may have been deleted.' : 'Check your connection and try again.'}
        </Empty>
      </SafeAreaView>
    )
  }

  const look = shelfLook(l.category)
  const proc = isProcessing(l)
  const open = () => { Linking.openURL(l.url); if (!l.is_read) patch({ is_read: true }) }
  const addTag = () => { const t = tag.trim().toLowerCase().replace(/^#/, ''); setTag(''); if (t && !l.tags.includes(t)) patch({ tags: [...l.tags, t] }) }
  const del = () => Alert.alert('Delete this link?', l.title ?? l.url, [
    { text: 'Keep it', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => { nav.back(); scheduleDelete(l.id, () => remove.mutateAsync(l.id)); toast({ text: 'Link deleted.', action: { label: 'Undo', run: () => undoDelete(l.id) }, ms: 5000 }) } },
  ])
  const Action = ({ icon, label, onPress, color = C.ink }: { icon: IconName; label: string; onPress: () => void; color?: string }) => (
    <Pressable accessibilityRole="button" onPress={onPress} style={st.action}><Icon name={icon} size={22} color={color} /><T w={600} size={11} color={color}>{label}</T></Pressable>
  )

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.paper }} edges={['top']}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 10 }}>
        <IconButton icon="back" label="Back" onPress={nav.back} />
        <IconButton icon="share" label="Share link" onPress={() => Share.share({ message: l.url, url: l.url, title: l.title ?? undefined })} />
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 30, gap: 14 }} keyboardShouldPersistTaps="handled">
        <View style={[st.thumb, { backgroundColor: look.tint }]}>
          {l.image_url && imgOk ? <Image source={{ uri: l.image_url }} style={StyleSheet.absoluteFill} resizeMode="cover" onError={() => setImgOk(false)} accessibilityIgnoresInvertColors />
            : <View style={st.thumbIc}><ShelfIcon name={l.category} size={48} /></View>}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Favicon url={l.url} size={18} />
          <T size={13} color={C.ink3} style={{ flex: 1 }} numberOfLines={1}>{siteOf(l)}{typeLabel(l.content_type) ? ` · ${typeLabel(l.content_type)}` : ''}{readTime(l) ? ` · ${readTime(l)}` : ''} · Saved {timeAgo(l.created_at)}</T>
        </View>
        <T head size={24} accessibilityRole="header">{l.title || l.url}</T>
        {l.author ? <T size={13} color={C.ink2} style={{ marginTop: -8 }}>by {l.author}</T> : null}
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button kind="primary" icon="ext" title="Open original" onPress={open} style={{ flex: 1 }} />
          <Button kind="share" icon="globe" title="Share" onPress={() => setSharing(true)} style={{ flex: 1 }} />
        </View>
        <ShareLinkSheet visible={sharing} onClose={() => setSharing(false)} link={l} />

        {proc ? (
          <View style={[st.box, { gap: 12 }]}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Otto pose="read" size={48} /><T w={700} size={15}>Otto is reading this page…</T></View><ProcessingSteps link={l} /></View>
        ) : l.status === 'failed' ? (
          <Banner tone="err" icon="alert" action={<Button small icon="refresh" title="Try again" busy={reprocess.isPending} onPress={() => reprocess.mutate(l.id)} style={{ alignSelf: 'flex-start' }} />}>
            Otto couldn't read this page.{l.error ? ` Reason: ${l.error}.` : ''} The link is still saved. Some sites block readers or need a login.
          </Banner>
        ) : (
          <View style={st.box} accessibilityLabel="Otto's summary">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><OttoHead size={24} /><T head size={16}>Otto's summary</T></View>
            <T size={15} style={{ lineHeight: 23 }}>{l.summary || 'No summary for this one.'}</T>
            <T size={12} color={C.ink3}>Taken from the page, so it can miss things. Open the original for the full story.</T>
          </View>
        )}

        {needsCheck(l, p.confirmed) && (
          <Banner tone="warn" action={<ShelfQuestion l={l} />}>Otto wasn't sure about this one. Tap the right shelf and Otto learns for next time.</Banner>
        )}

        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <T w={700} size={14}>Shelf</T>
            {!proc && l.status !== 'failed' && (
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: why }} onPress={() => setWhy(!why)} hitSlop={8}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, minHeight: 36 }}>
                <Icon name="info" size={15} color={C.lag} /><T w={600} size={13} color={C.lag}>Why?</T>
              </Pressable>
            )}
          </View>
          <ShelfChip name={l.category} full onPress={() => setPicker(true)} />
        </View>
        {why && <WhyBox l={l} />}

        <View style={{ gap: 8 }}>
          <T w={700} size={14}>Tags</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {l.tags.map((t) => <Tag key={t} label={`#${t}`} onRemove={() => patch({ tags: l.tags.filter((x) => x !== t) })} />)}
          </View>
          <Input value={tag} onChangeText={setTag} placeholder="Add a tag" autoCapitalize="none" onSubmitEditing={addTag} onBlur={addTag} returnKeyType="done" style={{ minHeight: 42 }} accessibilityLabel="Add a tag" />
        </View>

        <View style={{ gap: 8 }}>
          <T w={700} size={14}>Your note</T>
          <Input multiline value={note} onChangeText={setNote} placeholder="Why did you save this?" maxLength={5000} accessibilityLabel="Your note"
            onBlur={() => note !== (l.note ?? '') && patch({ note: note.trim() || null }, 'Note saved.')} />
        </View>

        <LinkCollections linkId={l.id} />

        <View style={{ gap: 4 }}>
          <T size={13} color={C.ink3}>Saved {fullDate(l.created_at)} from {SOURCES[l.source] ?? l.source}</T>
          <Pressable onLongPress={() => Clipboard.setStringAsync(l.url).then(() => toast({ text: 'Link copied.', tone: 'ok' }))}><T size={13} color={C.ink3}>{l.url}</T></Pressable>
        </View>
      </ScrollView>
      <View style={[st.bar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <Action icon={l.is_read ? 'eye' : 'check'} label={l.is_read ? 'Mark unread' : 'Mark read'} onPress={() => patch({ is_read: !l.is_read }, l.is_read ? 'Marked as not opened.' : 'Marked as opened.')} />
        <Action icon="link" label="Copy link" onPress={() => Clipboard.setStringAsync(l.url).then(() => toast({ text: 'Link copied.', tone: 'ok' }))} />
        <Action icon="refresh" label="Read again" onPress={() => reprocess.mutate(l.id, { onSuccess: () => toast({ text: 'Otto is reading it again.', tone: 'ok' }) })} />
        <Action icon="trash" label="Delete" color={C.err} onPress={del} />
      </View>
      <ShelfPicker visible={picker} current={l.category} suggested={l.ai_category} shelves={cats.data ?? []} onClose={() => setPicker(false)}
        onPick={(name) => file(l, name)} />
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  thumb: { height: 150, borderRadius: 22, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  thumbIc: { width: 84, height: 84, borderRadius: 26, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', ...shadow },
  box: { borderRadius: 20, backgroundColor: C.card, padding: 16, gap: 8 },
  bar: { flexDirection: 'row', justifyContent: 'space-around', paddingTop: 10, paddingHorizontal: 12, backgroundColor: C.card, borderTopWidth: 1, borderTopColor: C.line2 },
  action: { alignItems: 'center', justifyContent: 'center', gap: 3, minWidth: 64, minHeight: 48 },
})
