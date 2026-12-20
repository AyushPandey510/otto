import { useState } from 'react'
import { hostOf, isProcessing, type Category, type Link, type LinkUpdate } from '@linkvault/api-client'

interface Props {
  link: Link
  categories: Category[]
  onUpdate: (patch: LinkUpdate) => void
  onDelete: () => void
  onRetry: () => void
  onTag: (tag: string) => void
}

export default function LinkCard({ link: l, categories, onUpdate, onDelete, onRetry, onTag }: Props) {
  const busy = isProcessing(l)
  const [editing, setEditing] = useState(false)
  const [note, setNote] = useState(l.note ?? '')
  const [tags, setTags] = useState(l.tags.join(', '))

  function saveEdit() {
    onUpdate({ note: note || null, tags: tags.split(',').map((t) => t.trim()).filter(Boolean) })
    setEditing(false)
  }

  return (
    <article className="card">
      <div className="top">
        <a className="title" href={l.url} target="_blank" rel="noopener noreferrer">{l.title || l.url}</a>
        <span className="muted small">{l.site_name || hostOf(l.url)}</span>
      </div>
      {busy ? <div className="pending">Reading and summarizing…</div>
        : <p className="sum">{l.summary || (l.error ? `Couldn't summarize: ${l.error}` : '')}</p>}
      {editing ? (
        <div className="edit">
          <textarea placeholder="Note" value={note} onChange={(e) => setNote(e.target.value)} />
          <input placeholder="Tags, comma separated" value={tags} onChange={(e) => setTags(e.target.value)} />
          <div className="row">
            <button className="btn" onClick={saveEdit}>Save</button>
            <button className="btn ghost" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      ) : l.note ? <div className="note">{l.note}</div> : null}
      <div className="row">
        {!busy && (
          <select value={l.category ?? ''} onChange={(e) => onUpdate({ category: e.target.value })}>
            {categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
          </select>
        )}
        {l.content_type && <span className="pill">{l.content_type.replace(/_/g, ' ')}</span>}
        {l.confidence === 'low' && <span className="pill low" title="The page had little readable text">low confidence</span>}
        {l.tags.map((t) => <button key={t} className="pill" onClick={() => onTag(t)}>#{t}</button>)}
        <span className="acts">
          <button className="btn ghost" onClick={() => { setNote(l.note ?? ''); setTags(l.tags.join(', ')); setEditing(true) }}>Edit</button>
          {(l.status === 'failed' || l.confidence === 'low') && <button className="btn ghost" onClick={onRetry}>Retry</button>}
          <button className="btn ghost" onClick={onDelete}>Delete</button>
        </span>
      </div>
    </article>
  )
}
