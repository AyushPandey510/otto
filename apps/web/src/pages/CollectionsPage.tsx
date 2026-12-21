import { useState, type FormEvent } from 'react'
import { Link as RL, useNavigate, useSearchParams } from 'react-router-dom'
import { Otto } from '../components/Otto'
import type { Collection } from '@linkvault/api-client'
import { Icon } from '../components/Icon'
import { useToast } from '../components/Toasts'
import { Delayed, Empty, ErrorState, Skel } from '../components/ui'
import { useCollectionMutations, useCollections } from '../hooks'
import { timeAgo } from '../lib/format'

export default function CollectionsPage() {
  const cols = useCollections()
  const [sp, setSp] = useSearchParams()
  // ?new=1 (from "New public collection" anywhere in the app) opens the dialog with Public on.
  const [creating, setCreating] = useState(sp.get('new') === '1')
  const close = () => { setCreating(false); if (sp.get('new')) { const n = new URLSearchParams(sp); n.delete('new'); setSp(n, { replace: true }) } }

  return (
    <>
      <section className="hero" style={{ marginBottom: 18 }}>
        <Otto pose="wave" size={110} bob />
        <div className="grow" style={{ minWidth: 240 }}>
          <h1>Shared collections</h1>
          <p style={{ color: 'var(--ink2)' }}>Your best links, one link to share. Anyone can open a public collection, no account needed.</p>
        </div>
        <button className="btn btn-p" onClick={() => setCreating(true)}><Icon name="globe" size={20} />New public collection</button>
      </section>
      <div className="steps3" aria-label="How sharing works">
        <div><span className="n">1</span><span className="small"><b>Collect.</b> Open any link and tap <b>Share</b>, or start a collection here.</span></div>
        <div><span className="n">2</span><span className="small"><b>Go public.</b> Flip the switch. Your notes and shelves stay private.</span></div>
        <div><span className="n">3</span><span className="small"><b>Send one link.</b> Friends see summaries and can save links to their own vault.</span></div>
      </div>
      {cols.isPending ? <Delayed><div className="colgrid">{[1, 2, 3].map((i) => <Skel key={i} h={168} r={20} />)}</div></Delayed>
        : cols.isError ? <ErrorState error={cols.error} onRetry={() => cols.refetch()} />
        : cols.data.length === 0 ? (
          <Empty pose="pebble" title="No collections yet"
            actions={<button className="btn btn-p" onClick={() => setCreating(true)}><Icon name="plus" size={20} />Start a collection</button>}>
            Group links for a project, a trip or a "best of" list. Open any link and choose Add to collection, or start one here.
          </Empty>
        ) : <div className="colgrid">{cols.data.map((c) => <CollectionTile key={c.id} c={c} />)}</div>}
      {creating && <NewCollectionDialog onClose={close} initialPublic />}
    </>
  )
}

export function CollectionTile({ c }: { c: Collection }) {
  return (
    <RL to={`/collections/${c.id}`} className="coltile">
      <div className="colcover">
        {c.cover_image ? <img src={c.cover_image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <Icon name="stack" size={40} color="var(--ink3)" />}
      </div>
      <div className="stack" style={{ gap: 6, padding: '14px 16px 16px' }}>
        <div className="row" style={{ gap: 8 }}>
          <b className="grow clamp2" style={{ fontSize: 16 }}>{c.title}</b>
          <VisibilityChip pub={c.is_public} />
        </div>
        <span className="xs muted">{c.count} {c.count === 1 ? 'link' : 'links'} · updated {timeAgo(c.updated_at)}{c.is_public && c.copies > 0 ? ` · saved by ${c.copies}` : ''}</span>
      </div>
    </RL>
  )
}

export function VisibilityChip({ pub }: { pub: boolean }) {
  return pub
    ? <span className="chip" style={{ background: 'var(--lag-soft)', color: 'var(--lag)' }}><Icon name="globe" size={14} />Public</span>
    : <span className="chip" style={{ background: '#EEF0F6', color: 'var(--ink2)' }}><Icon name="lock" size={14} />Private</span>
}

/** Create a collection. `linkId` adds that link right away (from a link's details). */
export function NewCollectionDialog({ onClose, linkId, onCreated, initialPublic = false }: { onClose: () => void; linkId?: number; onCreated?: (c: Collection) => void; initialPublic?: boolean }) {
  const { create } = useCollectionMutations()
  const toast = useToast()
  const nav = useNavigate()
  const [title, setTitle] = useState('')
  const [desc, setDesc] = useState('')
  const [pub, setPub] = useState(initialPublic)
  const [err, setErr] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!title.trim()) return setErr('Give it a name, like "Best React talks".')
    try {
      const c = await create.mutateAsync({ title: title.trim(), description: desc.trim() || null, is_public: pub, link_ids: linkId ? [linkId] : [] })
      onClose()
      if (onCreated) onCreated(c)
      else nav(`/collections/${c.id}`)
      toast({ text: `Created ${c.title}.`, tone: 'ok' })
    } catch (ex) { setErr(`Couldn't create it: ${(ex as Error).message}`) }
  }

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <form className="dialog stack" style={{ gap: 16 }} role="dialog" aria-modal="true" aria-labelledby="nc-t" onSubmit={submit}>
        <h2 id="nc-t" style={{ fontSize: 22 }}>New collection</h2>
        <div className="field">
          <label htmlFor="nc-title">Name</label>
          <input id="nc-title" className="input" autoFocus maxLength={120} value={title} aria-invalid={!!err}
            onChange={(e) => { setTitle(e.target.value); setErr('') }} placeholder="Best React talks" />
          {err && <p className="ferr" role="alert"><Icon name="alert" size={18} />{err}</p>}
        </div>
        <div className="field">
          <label htmlFor="nc-desc">Description <span className="muted">(optional)</span></label>
          <textarea id="nc-desc" className="input" maxLength={1000} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="What's in it and who it's for" />
        </div>
        <PublicToggle pub={pub} onChange={setPub} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-p" disabled={create.isPending}>Create</button>
        </div>
      </form>
    </>
  )
}

export function PublicToggle({ pub, onChange, disabled }: { pub: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="row" style={{ gap: 14, alignItems: 'flex-start' }}>
      <Icon name={pub ? 'globe' : 'lock'} size={22} />
      <div className="grow stack" style={{ gap: 2 }}>
        <b className="small">Public</b>
        <span className="xs muted">{pub
          ? 'Anyone with the link can view it and save the links. Your notes, shelves and email stay private.'
          : 'Only you can see it. Turn this on to get a link you can share.'}</span>
      </div>
      <button type="button" role="switch" aria-checked={pub} aria-label="Public" className="switch" disabled={disabled} onClick={() => onChange(!pub)} />
    </div>
  )
}
