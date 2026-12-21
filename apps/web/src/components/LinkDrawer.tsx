import { useEffect, useRef, useState, type KeyboardEvent as RKE } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ApiError, isProcessing, type Link } from '@linkvault/api-client'
import { useCategories, useCollectionMutations, useCollections, useLink, useLinkMutations } from '../hooks'
import { NewCollectionDialog } from '../pages/CollectionsPage'
import { api } from '../api'
import { shelfLook } from '../lib/cats'
import { fullDate, siteOf, typeLabel } from '../lib/format'
import { prefs } from '../lib/store'
import { scheduleDelete, undoDelete } from '../lib/undoDelete'
import { Icon } from './Icon'
import { Otto } from './Otto'
import { ProcessingSteps, needsCheck } from './LinkCard'
import { ShelfQuestion, WhyBox, WhyButton, useFileLink } from './FileLink'
import { useShareDialog } from './ShareDialog'
import { readTime } from '../lib/filing'
import { useToast } from './Toasts'
import { Favicon, ShelfChip, Skel } from './ui'

const SOURCES: Record<string, string> = { web: 'the web app', bookmarklet: 'the bookmarklet', share: 'your phone', api: 'the API', extension: 'the extension', import: 'an import' }

export function LinkDrawer() {
  const [sp, setSp] = useSearchParams()
  const id = Number(sp.get('link')) || null
  const close = () => { const n = new URLSearchParams(sp); n.delete('link'); setSp(n) }
  const q = useLink(id)
  const panel = useRef<HTMLDivElement>(null)
  const back = useRef<Element | null>(null)

  useEffect(() => {
    if (!id) return
    back.current = document.activeElement
    panel.current?.focus()
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('keydown', k)
    return () => { window.removeEventListener('keydown', k); (back.current as HTMLElement | null)?.focus?.() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  if (!id) return null
  return (
    <>
      <div className="scrim" onClick={close} />
      <div className="drawer" role="dialog" aria-modal="true" aria-label="Link details" ref={panel} tabIndex={-1}>
        <div className="dhead">
          <span className="disp grow" style={{ fontSize: 17 }}>Link details</span>
          <button className="btn btn-q btn-ic btn-sm" aria-label="Close" onClick={close}><Icon name="close" size={20} /></button>
        </div>
        {q.isPending ? (
          <div className="dbody"><Skel w={120} h={20} /><Skel h={28} /><Skel w="70%" h={28} /><Skel h={140} r={18} /></div>
        ) : q.isError ? (
          <div className="dbody">
            <div className="empty"><Otto pose="search" size={110} />
              <h2>{q.error instanceof ApiError && q.error.status === 404 ? 'This link is gone' : "Couldn't open this link"}</h2>
              <p>{q.error instanceof ApiError && q.error.status === 404 ? 'It may have been deleted.' : 'Check your connection and try again.'}</p>
              <div className="row"><button className="btn" onClick={() => q.refetch()}>Try again</button><button className="btn btn-q" onClick={close}>Close</button></div>
            </div>
          </div>
        ) : <Details l={q.data} onClose={close} />}
      </div>
    </>
  )
}

function Details({ l, onClose }: { l: Link; onClose: () => void }) {
  const { update, reprocess, remove } = useLinkMutations()
  const cats = useCategories()
  const toast = useToast()
  const p = prefs.use()
  const [note, setNote] = useState(l.note ?? '')
  const [tag, setTag] = useState('')
  const [why, setWhy] = useState(false)
  const file = useFileLink()
  const share = useShareDialog()
  useEffect(() => setNote(l.note ?? ''), [l.id, l.note])

  const patch = (pt: Parameters<typeof api.updateLink>[1], msg?: string) =>
    update.mutate({ id: l.id, patch: pt }, {
      onSuccess: () => msg && toast({ text: msg, tone: 'ok' }),
      onError: (e) => toast({ text: `Couldn't save that change: ${(e as Error).message}`, tone: 'err' }),
    })

  const addTag = () => {
    const t = tag.trim().toLowerCase().replace(/^#/, '')
    if (!t || l.tags.includes(t)) { setTag(''); return }
    patch({ tags: [...l.tags, t] }); setTag('')
  }
  const onTagKey = (e: RKE<HTMLInputElement>) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag() } }

  const del = () => {
    onClose()
    scheduleDelete(l.id, () => remove.mutateAsync(l.id))
    toast({ text: 'Link deleted.', action: { label: 'Undo', run: () => undoDelete(l.id) }, ms: 5000 })
  }

  const proc = isProcessing(l)
  const check = needsCheck(l, p.confirmed)
  const ai = l.ai_category && l.ai_category !== l.category ? l.ai_category : null

  return (
    <div className="dbody">
      <div className="stack" style={{ gap: 10 }}>
        <div className="row wrap small muted"><Favicon url={l.url} />{siteOf(l)}{typeLabel(l.content_type) && <><span aria-hidden>·</span>{typeLabel(l.content_type)}</>}{readTime(l) && <><span aria-hidden>·</span>{readTime(l)}</>}{l.author && <><span aria-hidden>·</span>by {l.author}</>}</div>
        <h2 style={{ fontSize: 26, overflowWrap: 'anywhere' }}>{l.title || l.url}</h2>
        <div className="row wrap">
          <a className="btn btn-p" href={l.url} target="_blank" rel="noreferrer" onClick={() => !l.is_read && patch({ is_read: true })}>
            <Icon name="ext" size={18} />Open original
          </a>
          <button className="btn btn-share" onClick={() => share(l)}><Icon name="globe" size={18} />Share</button>
          <button className="btn" onClick={() => patch({ is_read: !l.is_read }, l.is_read ? 'Marked as not opened.' : 'Marked as opened.')}>
            <Icon name={l.is_read ? 'eye' : 'check'} size={18} />{l.is_read ? 'Mark not opened' : 'Mark opened'}
          </button>
          <button className="btn btn-q btn-ic" aria-label="Copy link" title="Copy link" onClick={() => navigator.clipboard?.writeText(l.url).then(() => toast({ text: 'Link copied.', tone: 'ok' }))}><Icon name="link" size={18} /></button>
        </div>
      </div>

      {proc ? (
        <div className="sumbox"><div className="row"><Otto pose="read" size={56} /><b>Otto is reading this page…</b></div><ProcessingSteps link={l} /></div>
      ) : l.status === 'failed' ? (
        <div className="banner b-err" style={{ alignItems: 'flex-start' }}>
          <Icon name="alert" size={20} />
          <div className="grow stack" style={{ gap: 8 }}>
            <b>Otto couldn't read this page.</b>
            <span className="small">{l.error ? `Reason: ${l.error}. ` : ''}The link is still saved. Some sites block readers or need a login.</span>
            <button className="btn btn-sm" style={{ alignSelf: 'flex-start' }} disabled={reprocess.isPending} onClick={() => reprocess.mutate(l.id)}><Icon name="refresh" size={16} />Try again</button>
          </div>
        </div>
      ) : (
        <section className="sumbox" aria-labelledby="sum-h">
          <div className="row"><Otto pose="read" size={40} /><h3 id="sum-h" style={{ fontSize: 16 }}>Otto's summary</h3></div>
          <p>{l.summary || 'No summary for this one.'}</p>
          <p className="xs muted">Taken from the page, so it can miss things. Open the original for the full story.</p>
        </section>
      )}

      {check && (
        <div className="banner b-warn" style={{ alignItems: 'flex-start' }}>
          <Icon name="info" size={20} />
          <div className="grow stack" style={{ gap: 10 }}>
            <span>Otto wasn't sure about this one. Tap the right shelf and Otto learns for next time.</span>
            <ShelfQuestion l={l} />
          </div>
        </div>
      )}

      <div className="field">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <label htmlFor="d-shelf">Shelf</label>
          {!proc && l.status !== 'failed' && <WhyButton open={why} onToggle={() => setWhy(!why)} />}
        </div>
        {why && <WhyBox l={l} />}
        <div className="row">
          <ShelfChip name={l.category} />
          <select id="d-shelf" className="input grow" style={{ height: 44 }} value={l.category ?? ''} disabled={!cats.data}
            onChange={(e) => file(l, e.target.value)}>
            {!l.category && <option value="">Choose a shelf…</option>}
            {cats.data?.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
          </select>
        </div>
        {ai && <p className="hint">Otto suggested {shelfLook(ai).name}.</p>}
      </div>

      <div className="field">
        <span className="lbl" id="tags-l">Tags</span>
        <div className="row wrap" style={{ gap: 6 }} aria-labelledby="tags-l">
          {l.tags.map((t) => (
            <span key={t} className="tag">#{t}
              <button className="btn-q" style={{ border: 0, background: 'none', padding: 0, display: 'inline-flex', color: 'inherit' }} aria-label={`Remove tag ${t}`}
                onClick={() => patch({ tags: l.tags.filter((x) => x !== t) })}><Icon name="close" size={14} /></button>
            </span>
          ))}
          <input className="input" style={{ height: 34, width: 140, fontSize: 14, borderRadius: 999 }} placeholder="Add a tag" aria-label="Add a tag"
            value={tag} onChange={(e) => setTag(e.target.value)} onKeyDown={onTagKey} onBlur={addTag} maxLength={40} />
        </div>
      </div>

      <div className="field">
        <label htmlFor="d-note">Your note</label>
        <textarea id="d-note" className="input" placeholder="Why did you save this?" value={note} maxLength={5000}
          onChange={(e) => setNote(e.target.value)} onBlur={() => note !== (l.note ?? '') && patch({ note: note.trim() || null }, 'Note saved.')} />
      </div>

      <AddToCollection linkId={l.id} />

      <div className="stack small muted" style={{ gap: 4, borderTop: '1px solid var(--line2)', paddingTop: 16 }}>
        <span>Saved {fullDate(l.created_at)} from {SOURCES[l.source] ?? l.source}</span>
        <span style={{ overflowWrap: 'anywhere' }}>{l.url}</span>
      </div>

      <div className="row wrap">
        {l.status === 'ready' && <button className="btn btn-sm" disabled={reprocess.isPending} onClick={() => reprocess.mutate(l.id, { onSuccess: () => toast({ text: 'Otto is reading it again.', tone: 'ok' }) })}><Icon name="refresh" size={16} />Read again</button>}
        <span className="grow" />
        <button className="btn btn-sm btn-d" onClick={del}><Icon name="trash" size={16} />Delete</button>
      </div>
    </div>
  )
}

/** Tick the collections this link belongs to. */
function AddToCollection({ linkId }: { linkId: number }) {
  const cols = useCollections()
  const m = useCollectionMutations()
  const toast = useToast()
  const [creating, setCreating] = useState(false)
  const fail = (e: unknown) => toast({ text: `Couldn't change the collection: ${(e as Error).message}`, tone: 'err' })
  const list = cols.data ?? []
  return (
    <div className="field">
      <span className="lbl" id="cols-l">Collections</span>
      <div className="row wrap" style={{ gap: 6 }} role="group" aria-labelledby="cols-l">
        {list.map((c) => {
          const inIt = c.link_ids.includes(linkId)
          return (
            <button key={c.id} type="button" className="chip colchip" aria-pressed={inIt} title={c.is_public ? 'Public collection' : 'Private collection'}
              disabled={m.add.isPending || m.drop.isPending}
              onClick={() => (inIt ? m.drop : m.add).mutate({ id: c.id, linkId }, {
                onSuccess: () => toast({ text: inIt ? `Removed from ${c.title}.` : `Added to ${c.title}.`, tone: 'ok' }), onError: fail })}>
              <Icon name={inIt ? 'check' : c.is_public ? 'globe' : 'lock'} size={14} />{c.title}
            </button>
          )
        })}
        <button type="button" className="chip colchip" onClick={() => setCreating(true)}><Icon name="plus" size={14} />{list.length ? 'New' : 'Add to a new collection'}</button>
      </div>
      {creating && <NewCollectionDialog linkId={linkId} onClose={() => setCreating(false)} onCreated={() => {}} />}
    </div>
  )
}
