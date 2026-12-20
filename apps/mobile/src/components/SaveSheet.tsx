import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError, firstUrl, isProcessing, type Link } from '@linkvault/api-client'
import { api } from '../api'
import { useCategories, useLink } from '../hooks'
import { shelfLook } from '../lib/cats'
import { ageMs, isValidUrl, normalizeUrl, siteOf, timeAgo } from '../lib/format'
import { queueSave } from '../lib/offline'
import { C } from '../theme'
import { ProcessingSteps } from './LinkRow'
import { Otto } from './Otto'
import { Sheet, ShelfPicker } from './Sheet'
import { Banner, Button, Favicon, FieldError, Input, ShelfChip, T } from './ui'

/**
 * M09: save a link. Opened from the Save button (type or paste a link) or from another app's
 * Share menu (`shared` is set and the link is saved straight away).
 */
export function SaveSheet({ visible, shared, prefill, online, onClose, onOpen }: {
  visible: boolean; shared?: string | null; prefill?: string; online: boolean
  onClose: () => void; onOpen: (id: number) => void
}) {
  const qc = useQueryClient()
  const [url, setUrl] = useState(prefill ?? '')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState<Link | null>(null)
  const [dup, setDup] = useState(false)
  const [queued, setQueued] = useState(false)
  const [note, setNote] = useState('')
  const [picker, setPicker] = useState(false)
  const handled = useRef<string | null>(null)
  const live = useLink(saved?.id ?? null)
  const link = live.data ?? saved
  const cats = useCategories()

  useEffect(() => { if (visible) { setUrl(prefill ?? ''); setErr(''); setSaved(null); setNote(''); setQueued(false); setDup(false) } }, [visible, prefill])

  async function save(raw: string, source: Link['source']) {
    const u = normalizeUrl(raw)
    if (!u) return setErr('Paste a link to save, like https://example.com/article')
    if (!isValidUrl(u)) return setErr("That doesn't look like a web link. Check it starts with https:// and has a domain.")
    setErr('')
    if (!online) { queueSave(u); setQueued(true); return }
    setBusy(true)
    try {
      const l = await api.saveLink(u, { source })
      setSaved(l); setDup(ageMs(l.created_at) > 15000)
      qc.setQueryData(['link', l.id], l)
      qc.invalidateQueries({ queryKey: ['links'] }); qc.invalidateQueries({ queryKey: ['categories'] })
    } catch (e) {
      setErr(e instanceof ApiError ? `Couldn't save: ${e.message}` : "Couldn't reach LinkVault. Check your connection and try again.")
    } finally { setBusy(false) }
  }

  // Shared from another app: save straight away, once per link.
  useEffect(() => {
    if (!visible || shared === undefined) return
    if (shared === null) { setErr("What you shared didn't include a web link. Try sharing the page itself."); return }
    if (handled.current === shared) return
    handled.current = shared
    void save(shared, 'share')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, shared])

  async function paste() {
    const text = await Clipboard.getStringAsync()
    const u = firstUrl(text)
    if (u) { setUrl(u); setErr('') } else setErr('Your clipboard has no link in it. Copy a link first, then tap Paste.')
  }

  async function finish(open?: boolean) {
    if (link && note.trim()) await api.updateLink(link.id, { note: note.trim() }).catch(() => {})
    qc.invalidateQueries({ queryKey: ['links'] })
    handled.current = null
    onClose()
    if (open && link) onOpen(link.id)
  }

  const look = shelfLook(link?.category)
  return (
    <Sheet visible={visible} onClose={() => finish()} label="Save a link">
      {queued ? (
        <>
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}><Otto pose="pebble" size={64} /><View style={{ flex: 1 }}><T head size={22}>Saved on this phone</T><T size={14} color={C.ink2}>You're offline. LinkVault will finish saving it when you're back online.</T></View></View>
          <Button kind="primary" title="Done" onPress={() => finish()} />
        </>
      ) : link ? (
        <>
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            <Otto pose={dup ? 'search' : link.status === 'failed' ? 'oops' : isProcessing(link) ? 'read' : 'cheer'} size={70} />
            <View style={{ flex: 1 }}>
              <T head size={22} accessibilityRole="header">{dup ? 'Already in your vault' : isProcessing(link) ? 'Saved!' : link.status === 'failed' ? 'Saved, but…' : `Saved to ${look.short}!`}</T>
              <T size={14} color={C.ink2}>{dup ? `You saved this ${timeAgo(link.created_at)}.` : isProcessing(link) ? 'Otto is reading it now.' : link.status === 'failed' ? "Otto couldn't read this page. The link is still saved." : 'Otto put it on a shelf.'}</T>
            </View>
          </View>
          <View style={{ borderRadius: 18, backgroundColor: C.paper, padding: 14, gap: 8 }}>
            <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}><Favicon url={link.url} size={16} /><T size={13} color={C.ink3}>{siteOf(link)}</T></View>
            <T w={700} size={15}>{link.title || link.url}</T>
            {isProcessing(link) ? <ProcessingSteps link={link} /> : link.summary ? <T size={13} color={C.ink2} numberOfLines={4}>{link.summary}</T> : null}
          </View>
          {link.status === 'ready' && (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44 }}>
              <T w={600} size={14}>Shelf</T>
              <ShelfChip name={link.category} full onPress={() => setPicker(true)} />
            </View>
          )}
          <View style={{ gap: 6 }}>
            <T w={600} size={14}>Add a note <T size={14} color={C.ink3}>optional</T></T>
            <Input value={note} onChangeText={setNote} placeholder="Why are you saving this?" maxLength={5000} />
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button title="Open in app" onPress={() => finish(true)} style={{ flex: 1 }} />
            <Button kind="primary" title="Done" onPress={() => finish()} style={{ flex: 1 }} />
          </View>
          <ShelfPicker visible={picker} current={link.category} suggested={link.ai_category} shelves={cats.data ?? []} onClose={() => setPicker(false)}
            onPick={(name) => api.updateLink(link.id, { category: name }).then((l) => { qc.setQueryData(['link', l.id], l); qc.invalidateQueries({ queryKey: ['links'] }); qc.invalidateQueries({ queryKey: ['categories'] }) })} />
        </>
      ) : shared !== undefined ? (
        err ? <><Otto pose="oops" size={80} /><T head size={22}>Couldn't save this</T><FieldError text={err} /><Button title="Close" onPress={() => finish()} /></>
          : <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}><Otto pose="pebble" size={64} /><View><T head size={22}>Saving…</T><T size={13} color={C.ink3} numberOfLines={1}>{shared}</T></View></View>
      ) : (
        <>
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <Otto pose="pebble" size={60} />
            <View style={{ flex: 1 }}><T head size={22} accessibilityRole="header">Save a link</T><T size={14} color={C.ink2}>Otto will read it, pick a shelf and write a short summary.</T></View>
          </View>
          {!online && <Banner tone="warn" icon="wifi">You're offline. Links you save now are sent when you reconnect.</Banner>}
          <View style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Input value={url} onChangeText={(v) => { setUrl(v); setErr('') }} placeholder="https://…" autoCapitalize="none" autoCorrect={false} keyboardType="url" invalid={!!err} style={{ flex: 1 }} onSubmitEditing={() => save(url, 'api')} returnKeyType="done" accessibilityLabel="Link" />
              <Button title="Paste" icon="link" onPress={paste} />
            </View>
            {err ? <FieldError text={err} /> : null}
          </View>
          <Button kind="primary" title={busy ? 'Saving…' : 'Save link'} busy={busy} disabled={busy} onPress={() => save(url, 'api')} />
          <T size={13} color={C.ink3}>Tip: in any app, tap Share, then LinkVault. It's faster than copying.</T>
        </>
      )}
    </Sheet>
  )
}
