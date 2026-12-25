import { useEffect, useState } from 'react'
import { Link as RL, useNavigate, useParams } from 'react-router-dom'
import { ApiError, type CollectionDetail, type CollectionItem } from '@linkvault/api-client'
import { Icon } from '../components/Icon'
import { Otto } from '../components/Otto'
import { useToast } from '../components/Toasts'
import { Empty, ErrorState, Favicon, ShelfChip, Skel } from '../components/ui'
import { useCollection, useCollectionMutations } from '../hooks'
import { PublicToggle, VisibilityChip } from './CollectionsPage'
import { collectionUrl } from '../lib/urls'

export default function CollectionPage() {
  const id = Number(useParams().id) || null
  const q = useCollection(id)
  if (q.isPending) return <div className="stack" style={{ gap: 14, marginTop: 12 }}><Skel w={260} h={34} /><Skel h={90} r={20} /><Skel h={90} r={20} /></div>
  if (q.isError) {
    return q.error instanceof ApiError && q.error.status === 404
      ? <Empty pose="search" title="This collection is gone" actions={<RL className="btn" to="/collections">All collections</RL>}>It may have been deleted.</Empty>
      : <ErrorState error={q.error} onRetry={() => q.refetch()} />
  }
  return <Editor c={q.data} />
}

function Editor({ c }: { c: CollectionDetail }) {
  const m = useCollectionMutations()
  const toast = useToast()
  const nav = useNavigate()
  const [title, setTitle] = useState(c.title)
  const [desc, setDesc] = useState(c.description ?? '')
  const [confirm, setConfirm] = useState(false)
  useEffect(() => { setTitle(c.title); setDesc(c.description ?? '') }, [c.id, c.title, c.description])

  const fail = (e: unknown) => toast({ text: `Couldn't save that change: ${(e as Error).message}`, tone: 'err' })
  const patch = (p: Parameters<typeof m.update.mutate>[0]['patch'], msg?: string) =>
    m.update.mutate({ id: c.id, patch: p }, { onSuccess: () => msg && toast({ text: msg, tone: 'ok' }), onError: fail })

  const copy = () => navigator.clipboard?.writeText(collectionUrl(c)).then(() => toast({ text: 'Link copied. Anyone with it can open this collection.', tone: 'ok' }))
  const share = () => navigator.share ? navigator.share({ title: c.title, url: collectionUrl(c) }).catch(() => {}) : copy()

  const move = (i: number, d: -1 | 1) => {
    const ids = c.items.map((x) => x.link_id)
    const j = i + d
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    m.reorder.mutate({ id: c.id, linkIds: ids }, { onError: fail })
  }

  const del = async () => {
    setConfirm(false)
    try { await m.remove.mutateAsync(c.id); nav('/collections', { replace: true }); toast({ text: `Deleted ${c.title}. Its links are still in your vault.`, tone: 'ok' }) }
    catch (e) { fail(e) }
  }

  return (
    <>
      <RL to="/collections" className="row small" style={{ gap: 4, textDecoration: 'none', color: 'var(--ink2)', marginTop: 8 }}><Icon name="back" size={18} />Collections</RL>
      <div className="ph" style={{ alignItems: 'flex-start' }}>
        <div className="grow stack" style={{ gap: 8, minWidth: 260 }}>
          <label htmlFor="c-title" className="sr">Name</label>
          <input id="c-title" className="input titleinput" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)}
            onBlur={() => { const t = title.trim(); if (!t) setTitle(c.title); else if (t !== c.title) patch({ title: t }, 'Renamed.') }} />
          <label htmlFor="c-desc" className="sr">Description</label>
          <textarea id="c-desc" className="input" style={{ minHeight: 60 }} placeholder="Add a description (shown on the public page)" maxLength={1000}
            value={desc} onChange={(e) => setDesc(e.target.value)}
            onBlur={() => desc.trim() !== (c.description ?? '') && patch({ description: desc.trim() || null }, 'Description saved.')} />
        </div>
      </div>

      <section className="card stack" style={{ padding: 20, gap: 14 }}>
        <PublicToggle pub={c.is_public} disabled={m.update.isPending}
          onChange={(v) => patch({ is_public: v }, v ? 'Public now. Share the link below.' : 'Private now. The public link stops working.')} />
        {c.is_public && (
          <div className="row wrap" style={{ gap: 8 }}>
            <input className="input grow" readOnly value={collectionUrl(c)} aria-label="Public link" style={{ minWidth: 220, height: 44 }} onFocus={(e) => e.target.select()} />
            <button className="btn" onClick={copy}><Icon name="link" size={18} />Copy link</button>
            <button className="btn" onClick={share}><Icon name="share" size={18} />Share</button>
            <a className="btn btn-q" href={collectionUrl(c)} target="_blank" rel="noreferrer"><Icon name="ext" size={18} />View</a>
          </div>
        )}
        {c.is_public && c.copies > 0 && <p className="xs muted">Saved into {c.copies} other {c.copies === 1 ? 'vault' : 'vaults'} so far.</p>}
      </section>

      <section className="sec">
        <div className="sech">
          <h2>{c.count} {c.count === 1 ? 'link' : 'links'}</h2>
          <VisibilityChip pub={c.is_public} />
        </div>
        {c.items.length === 0 ? (
          <div className="banner b-info"><Otto pose="pebble" size={48} />Empty so far. Open any link in your vault and choose <b>Add to collection</b>.</div>
        ) : (
          <div className="list">
            {c.items.map((it, i) => (
              <ItemRow key={it.link_id} it={it} first={i === 0} last={i === c.items.length - 1}
                onUp={() => move(i, -1)} onDown={() => move(i, 1)}
                onRemove={() => m.drop.mutate({ id: c.id, linkId: it.link_id }, { onSuccess: () => toast({ text: 'Removed from the collection.', tone: 'ok' }), onError: fail })}
                onCaption={(cap) => m.caption.mutate({ id: c.id, linkId: it.link_id, caption: cap }, { onError: fail })} />
            ))}
          </div>
        )}
      </section>

      <div className="row" style={{ marginTop: 32 }}>
        <span className="grow" />
        <button className="btn btn-sm btn-d" onClick={() => setConfirm(true)}><Icon name="trash" size={16} />Delete collection</button>
      </div>

      {confirm && (
        <>
          <div className="scrim" onClick={() => setConfirm(false)} />
          <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="dc-t">
            <div className="stack" style={{ gap: 14 }}>
              <h2 id="dc-t" style={{ fontSize: 22 }}>Delete {c.title}?</h2>
              <p className="muted">The links stay in your vault.{c.is_public ? ' The public link stops working for everyone.' : ''}</p>
              <div className="row" style={{ justifyContent: 'flex-end' }}>
                <button className="btn" autoFocus onClick={() => setConfirm(false)}>Keep it</button>
                <button className="btn btn-d" onClick={del}>Delete collection</button>
              </div>
            </div>
          </div>
        </>
      )}
    </>
  )
}

function ItemRow({ it, first, last, onUp, onDown, onRemove, onCaption }: {
  it: CollectionItem; first: boolean; last: boolean; onUp: () => void; onDown: () => void; onRemove: () => void; onCaption: (c: string | null) => void
}) {
  const [cap, setCap] = useState(it.caption ?? '')
  useEffect(() => setCap(it.caption ?? ''), [it.caption])
  return (
    <div className="card colitem">
      <div className="stack" style={{ gap: 2 }}>
        <button className="btn btn-q btn-ic btn-sm" aria-label="Move up" disabled={first} onClick={onUp}><Icon name="up" size={16} /></button>
        <button className="btn btn-q btn-ic btn-sm" aria-label="Move down" disabled={last} onClick={onDown}><Icon name="down" size={16} /></button>
      </div>
      <div className="grow stack" style={{ gap: 6, minWidth: 0 }}>
        <div className="row small muted" style={{ gap: 6 }}><Favicon url={it.url} size={18} />{it.site_name || new URL(it.url).hostname.replace(/^www\./, '')}</div>
        <RL to={`?link=${it.link_id}`} className="clamp2" style={{ fontWeight: 700, color: 'var(--ink)', textDecoration: 'none' }}>{it.title || it.url}</RL>
        <input className="input" style={{ height: 38, fontSize: 14 }} placeholder="Add a public caption (optional)" maxLength={500}
          aria-label="Public caption" value={cap} onChange={(e) => setCap(e.target.value)}
          onBlur={() => cap.trim() !== (it.caption ?? '') && onCaption(cap.trim() || null)} />
      </div>
      <div className="stack" style={{ gap: 8, alignItems: 'flex-end' }}>
        <ShelfChip name={it.category} />
        <button className="btn btn-q btn-sm" onClick={onRemove}><Icon name="close" size={16} />Remove</button>
      </div>
    </div>
  )
}
