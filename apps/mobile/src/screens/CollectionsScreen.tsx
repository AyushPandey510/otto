import { useEffect, useState } from 'react'
import { Alert, Image, Linking, Pressable, RefreshControl, ScrollView, Share, StyleSheet, Switch, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { ApiError, type Collection, type CollectionDetail, type CollectionItem } from '@linkvault/api-client'
import { Header } from '../components/Header'
import { Icon } from '../components/Icon'
import { Sheet } from '../components/Sheet'
import { useToast } from '../components/Toast'
import { Banner, Button, Delayed, Empty, ErrorState, Favicon, FieldError, IconButton, Input, ShelfChip, Skel, T } from '../components/ui'
import { useCollection, useCollectionMutations, useCollections } from '../hooks'
import { timeAgo } from '../lib/format'
import { useNav } from '../nav'
import { C } from '../theme'

/** Your collections: hand-picked lists of links, private or public. */
export function CollectionsScreen() {
  const nav = useNav()
  const cols = useCollections()
  const [creating, setCreating] = useState(false)
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={cols.isRefetching} onRefresh={() => { void cols.refetch() }} tintColor={C.lag} />}>
      <Header back title="Collections" right={<IconButton icon="plus" label="New collection" onPress={() => setCreating(true)} />}
        sub="Hand-pick links into a list. Make it public to share one link with anyone." />
      <View style={{ paddingHorizontal: 20, gap: 10 }}>
        {cols.isPending ? <Delayed>{[1, 2, 3].map((i) => <Skel key={i} h={76} r={18} />)}</Delayed>
          : cols.isError ? <ErrorState error={cols.error} onRetry={() => cols.refetch()} />
          : cols.data.length === 0 ? (
            <Empty pose="pebble" title="No collections yet" action={<Button kind="primary" icon="plus" title="Start a collection" onPress={() => setCreating(true)} />}>
              Group links for a project, a trip or a "best of" list. You can also add a link from its details.
            </Empty>
          ) : cols.data.map((c) => (
            <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={`${c.title}, ${c.count} links, ${c.is_public ? 'public' : 'private'}`}
              onPress={() => nav.push({ name: 'collection', id: c.id })} style={({ pressed }) => [st.row, { opacity: pressed ? 0.8 : 1 }]}>
              <View style={st.cover}>
                {c.cover_image ? <Image source={{ uri: c.cover_image }} style={{ width: '100%', height: '100%' }} /> : <Icon name="stack" size={24} color={C.ink3} />}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <T w={700} size={16} numberOfLines={1}>{c.title}</T>
                <T size={13} color={C.ink3}>{c.count} {c.count === 1 ? 'link' : 'links'} · {timeAgo(c.updated_at)}</T>
              </View>
              <Visibility pub={c.is_public} />
            </Pressable>
          ))}
      </View>
      <NewCollectionSheet visible={creating} onClose={() => setCreating(false)} onCreated={(c) => nav.push({ name: 'collection', id: c.id })} />
    </ScrollView>
  )
}

function Visibility({ pub }: { pub: boolean }) {
  return (
    <View style={[st.vis, { backgroundColor: pub ? C.lagSoft : C.line2 }]}>
      <Icon name={pub ? 'globe' : 'lock'} size={13} color={pub ? C.lag : C.ink2} />
      <T w={600} size={12} color={pub ? C.lag : C.ink2}>{pub ? 'Public' : 'Private'}</T>
    </View>
  )
}

/** Create a collection. `linkId` puts that link in it right away. */
export function NewCollectionSheet({ visible, onClose, linkId, onCreated }: { visible: boolean; onClose: () => void; linkId?: number; onCreated?: (c: Collection) => void }) {
  const { create } = useCollectionMutations()
  const toast = useToast()
  const [title, setTitle] = useState('')
  const [pub, setPub] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => { if (visible) { setTitle(''); setPub(false); setErr('') } }, [visible])

  async function submit() {
    if (!title.trim()) return setErr('Give it a name, like "Best React talks".')
    try {
      const c = await create.mutateAsync({ title: title.trim(), is_public: pub, link_ids: linkId ? [linkId] : [] })
      onClose(); onCreated?.(c)
      toast({ text: `Created ${c.title}.`, tone: 'ok' })
    } catch (e) { setErr(`Couldn't create it: ${(e as Error).message}`) }
  }
  return (
    <Sheet visible={visible} onClose={onClose} label="New collection">
      <T head size={22}>New collection</T>
      <Input value={title} onChangeText={(v) => { setTitle(v); setErr('') }} placeholder="Name" maxLength={120} autoFocus invalid={!!err} onSubmitEditing={submit} accessibilityLabel="Collection name" />
      {err ? <FieldError text={err} /> : null}
      <PublicRow pub={pub} onChange={setPub} />
      <Button kind="primary" title="Create" busy={create.isPending} onPress={submit} />
    </Sheet>
  )
}

function PublicRow({ pub, onChange, disabled }: { pub: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
      <Icon name={pub ? 'globe' : 'lock'} size={22} color={C.ink2} />
      <View style={{ flex: 1 }}>
        <T w={700} size={15}>Public</T>
        <T size={13} color={C.ink3}>{pub ? 'Anyone with the link can view it and save the links. Your notes, shelves and email stay private.' : 'Only you can see it. Turn on to get a link to share.'}</T>
      </View>
      <Switch value={pub} onValueChange={onChange} disabled={disabled} accessibilityLabel="Public" trackColor={{ true: C.lag, false: '#CBD0DE' }} thumbColor="#fff" />
    </View>
  )
}

/** One collection: rename, public switch, share link, order and captions. */
export function CollectionScreen({ id }: { id: number }) {
  const q = useCollection(id)
  if (q.isPending) return <View style={{ padding: 20, gap: 12 }}><Header back /><Skel w={220} h={30} /><Skel h={80} r={18} /><Skel h={80} r={18} /></View>
  if (q.isError) {
    const gone = q.error instanceof ApiError && q.error.status === 404
    return <View style={{ flex: 1 }}><Header back /><Empty pose={gone ? 'search' : 'oops'} title={gone ? 'This collection is gone' : "Couldn't load it"} action={gone ? undefined : <Button title="Try again" icon="refresh" onPress={() => q.refetch()} />}>{gone ? 'It may have been deleted.' : 'Check your connection and try again.'}</Empty></View>
  }
  return <Editor c={q.data} />
}

function Editor({ c }: { c: CollectionDetail }) {
  const nav = useNav()
  const m = useCollectionMutations()
  const toast = useToast()
  const [title, setTitle] = useState(c.title)
  const [desc, setDesc] = useState(c.description ?? '')
  useEffect(() => { setTitle(c.title); setDesc(c.description ?? '') }, [c.id, c.title, c.description])
  const fail = (e: unknown) => toast({ text: `Couldn't save that: ${(e as Error).message}`, tone: 'err' })
  const patch = (p: Parameters<typeof m.update.mutate>[0]['patch'], msg?: string) =>
    m.update.mutate({ id: c.id, patch: p }, { onSuccess: () => msg && toast({ text: msg, tone: 'ok' }), onError: fail })

  const share = () => Share.share({ message: `${c.title}\n${c.public_url}`, url: c.public_url, title: c.title }).catch(() => {})
  const copy = () => Clipboard.setStringAsync(c.public_url).then(() => toast({ text: 'Link copied.', tone: 'ok' }))
  const move = (i: number, d: -1 | 1) => {
    const ids = c.items.map((x) => x.link_id); const j = i + d
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    m.reorder.mutate({ id: c.id, linkIds: ids }, { onError: fail })
  }
  const del = () => Alert.alert(`Delete ${c.title}?`, `The links stay in your vault.${c.is_public ? ' The public link stops working.' : ''}`, [
    { text: 'Keep it', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => m.remove.mutate(c.id, { onSuccess: () => { nav.back(); toast({ text: `Deleted ${c.title}.`, tone: 'ok' }) }, onError: fail }) },
  ])

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
      <Header back right={<IconButton icon="trash" label="Delete collection" color={C.err} onPress={del} />} />
      <View style={{ paddingHorizontal: 20, gap: 14 }}>
        <Input value={title} onChangeText={setTitle} maxLength={120} accessibilityLabel="Collection name" style={{ fontSize: 22, fontWeight: '700' }}
          onBlur={() => { const t = title.trim(); if (!t) setTitle(c.title); else if (t !== c.title) patch({ title: t }, 'Renamed.') }} />
        <Input multiline value={desc} onChangeText={setDesc} maxLength={1000} placeholder="Description (shown on the public page)" accessibilityLabel="Description"
          onBlur={() => desc.trim() !== (c.description ?? '') && patch({ description: desc.trim() || null }, 'Description saved.')} />
        <View style={st.card}>
          <PublicRow pub={c.is_public} disabled={m.update.isPending}
            onChange={(v) => patch({ is_public: v }, v ? 'Public now. Share the link.' : 'Private now. The public link stops working.')} />
          {c.is_public && (
            <>
              <Pressable onPress={copy} accessibilityLabel="Copy public link"><T size={13} color={C.lag} numberOfLines={1}>{c.public_url}</T></Pressable>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                <Button kind="primary" small icon="share" title="Share" onPress={share} />
                <Button small icon="link" title="Copy link" onPress={copy} />
                <Button small kind="quiet" icon="ext" title="View" onPress={() => Linking.openURL(c.public_url)} />
              </View>
              {c.copies > 0 && <T size={12} color={C.ink3}>Saved into {c.copies} other {c.copies === 1 ? 'vault' : 'vaults'}.</T>}
            </>
          )}
        </View>
        <T w={700} size={17}>{c.count} {c.count === 1 ? 'link' : 'links'}</T>
        {c.items.length === 0
          ? <Banner tone="info">Empty so far. Open any link and tap a collection under "Collections" to add it.</Banner>
          : c.items.map((it, i) => (
            <ItemRow key={it.link_id} it={it} first={i === 0} last={i === c.items.length - 1}
              onOpen={() => nav.openLink(it.link_id)} onUp={() => move(i, -1)} onDown={() => move(i, 1)}
              onRemove={() => m.drop.mutate({ id: c.id, linkId: it.link_id }, { onSuccess: () => toast({ text: 'Removed from the collection.', tone: 'ok' }), onError: fail })}
              onCaption={(cap) => m.caption.mutate({ id: c.id, linkId: it.link_id, caption: cap }, { onError: fail })} />
          ))}
      </View>
    </ScrollView>
  )
}

function ItemRow({ it, first, last, onOpen, onUp, onDown, onRemove, onCaption }: {
  it: CollectionItem; first: boolean; last: boolean; onOpen: () => void; onUp: () => void; onDown: () => void; onRemove: () => void; onCaption: (c: string | null) => void
}) {
  const [cap, setCap] = useState(it.caption ?? '')
  useEffect(() => setCap(it.caption ?? ''), [it.caption])
  return (
    <View style={st.card}>
      <Pressable onPress={onOpen} accessibilityRole="button" style={{ gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Favicon url={it.url} size={16} /><T size={13} color={C.ink3} numberOfLines={1} style={{ flex: 1 }}>{it.site_name || it.url}</T><ShelfChip name={it.category} /></View>
        <T w={700} size={15} numberOfLines={2}>{it.title || it.url}</T>
      </Pressable>
      <Input value={cap} onChangeText={setCap} placeholder="Public caption (optional)" maxLength={500} accessibilityLabel="Public caption" style={{ minHeight: 40, fontSize: 14 }}
        onBlur={() => cap.trim() !== (it.caption ?? '') && onCaption(cap.trim() || null)} />
      <View style={{ flexDirection: 'row', gap: 6 }}>
        <Button small kind="quiet" icon="up" title="Up" disabled={first} onPress={onUp} />
        <Button small kind="quiet" icon="down" title="Down" disabled={last} onPress={onDown} />
        <View style={{ flex: 1 }} />
        <Button small kind="quiet" icon="close" title="Remove" onPress={onRemove} />
      </View>
    </View>
  )
}

/** On a link's details: tap a collection to add or remove the link. */
export function LinkCollections({ linkId }: { linkId: number }) {
  const cols = useCollections()
  const m = useCollectionMutations()
  const toast = useToast()
  const [creating, setCreating] = useState(false)
  const list = cols.data ?? []
  return (
    <View style={{ gap: 8 }}>
      <T w={700} size={14}>Collections</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {list.map((c) => {
          const inIt = c.link_ids.includes(linkId)
          return (
            <Pressable key={c.id} accessibilityRole="checkbox" accessibilityState={{ checked: inIt }} disabled={m.add.isPending || m.drop.isPending}
              onPress={() => (inIt ? m.drop : m.add).mutate({ id: c.id, linkId }, {
                onSuccess: () => toast({ text: inIt ? `Removed from ${c.title}.` : `Added to ${c.title}.`, tone: 'ok' }),
                onError: (e) => toast({ text: `Couldn't change it: ${(e as Error).message}`, tone: 'err' }) })}
              style={[st.chip, { backgroundColor: inIt ? C.lagSoft : C.line2 }]}>
              <Icon name={inIt ? 'check' : c.is_public ? 'globe' : 'lock'} size={13} color={inIt ? C.lag : C.ink2} />
              <T w={600} size={13} color={inIt ? C.lag : C.ink2} numberOfLines={1}>{c.title}</T>
            </Pressable>
          )
        })}
        <Pressable accessibilityRole="button" onPress={() => setCreating(true)} style={[st.chip, { backgroundColor: C.line2 }]}>
          <Icon name="plus" size={13} color={C.ink2} /><T w={600} size={13} color={C.ink2}>{list.length ? 'New' : 'Add to a new collection'}</T>
        </Pressable>
      </View>
      <NewCollectionSheet visible={creating} onClose={() => setCreating(false)} linkId={linkId} />
    </View>
  )
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 18, backgroundColor: C.card },
  cover: { width: 52, height: 52, borderRadius: 14, backgroundColor: C.line2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  vis: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, height: 24, borderRadius: 999 },
  card: { borderRadius: 18, backgroundColor: C.card, padding: 14, gap: 10 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 30, paddingHorizontal: 10, borderRadius: 999, maxWidth: '100%' },
})
