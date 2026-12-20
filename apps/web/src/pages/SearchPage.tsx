import { Fragment, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { Link } from '@linkvault/api-client'
import { useOpenLink } from '../components/LinkCard'
import { LoadMore } from '../components/LoadMore'
import { Otto } from '../components/Otto'
import { CardSkeletons, Empty, ErrorState, Favicon, ShelfChip } from '../components/ui'
import { useCategories, useLinks } from '../hooks'
import { CONTENT_TYPES, siteOf, timeAgo, typeLabel } from '../lib/format'

function hl(text: string, q: string): ReactNode {
  if (!q) return text
  const re = new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'ig')
  return text.split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : <Fragment key={i}>{part}</Fragment>))
}
/** Show the part of the summary around the first match. */
function snippet(text: string, q: string, n = 180) {
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1
  if (i < 0 || text.length <= n) return text.length > n ? text.slice(0, n) + '…' : text
  const start = Math.max(0, i - 60)
  return (start ? '…' : '') + text.slice(start, start + n) + (start + n < text.length ? '…' : '')
}

export default function SearchPage() {
  const [sp, setSp] = useSearchParams()
  const q = (sp.get('q') ?? '').trim()
  const shelf = sp.get('shelf')
  const type = sp.get('type')
  const unread = sp.get('unread') === '1'
  const cats = useCategories()
  const active = !!(q || shelf || type || unread)
  const res = useLinks({ q, category: shelf, content_type: type, unread }, 30)
  const set = (k: string, v: string | null) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }) }

  return (
    <>
      <div className="ph"><div><h1>{q ? <>Results for “{q}”</> : 'Search'}</h1><p className="muted">Searches titles, Otto's summaries, your notes, tags and sites.</p></div></div>
      <div className="row wrap" style={{ gap: 10, marginBottom: 22 }} role="group" aria-label="Search filters">
        <label className="sr" htmlFor="f-shelf">Shelf</label>
        <select id="f-shelf" className="input" style={{ width: 'auto', height: 40, fontSize: 14 }} value={shelf ?? ''} onChange={(e) => set('shelf', e.target.value || null)}>
          <option value="">Any shelf</option>
          {cats.data?.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
        </select>
        <label className="sr" htmlFor="f-type">Type</label>
        <select id="f-type" className="input" style={{ width: 'auto', height: 40, fontSize: 14 }} value={type ?? ''} onChange={(e) => set('type', e.target.value || null)}>
          <option value="">Any type</option>
          {CONTENT_TYPES.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}
        </select>
        <button className="fchip" aria-pressed={unread} onClick={() => set('unread', unread ? null : '1')}><span className="unread" />Not opened</button>
        {active && <button className="btn btn-q btn-sm" onClick={() => setSp(new URLSearchParams(), { replace: true })}>Clear</button>}
      </div>

      {!active ? (
        <div className="empty"><Otto pose="search" size={130} /><h2>What are you looking for?</h2>
          <p>Try a word you remember, a site like “youtube”, or a tag. You can also press <span className="kbd">/</span> from anywhere.</p></div>
      ) : res.isPending ? <CardSkeletons list n={5} />
        : res.isError ? <ErrorState title="Search didn't work" error={res.error} onRetry={() => res.refetch()} />
        : res.items.length === 0 ? (
          <Empty pose="search" title={q ? `Nothing found for “${q}”` : 'No links match'}
            actions={(shelf || type || unread) && <button className="btn" onClick={() => { const n = new URLSearchParams(); if (q) n.set('q', q); setSp(n, { replace: true }) }}>Search all shelves</button>}>
            Check the spelling, try a shorter word{shelf || type || unread ? ', or remove a filter' : ''}.
          </Empty>
        ) : (
          <>
            <p className="small muted" style={{ marginBottom: 12 }} aria-live="polite">{res.hasNextPage ? `${res.items.length}+ links` : `${res.items.length} ${res.items.length === 1 ? 'link' : 'links'}`}</p>
            <div className="list">{res.items.map((l) => <Result key={l.id} l={l} q={q} />)}</div>
            <LoadMore has={!!res.hasNextPage} busy={res.isFetchingNextPage} onMore={() => res.fetchNextPage()} />
          </>
        )}
    </>
  )
}

function Result({ l, q }: { l: Link; q: string }) {
  const open = useOpenLink()
  const noteHit = q && l.note?.toLowerCase().includes(q.toLowerCase())
  return (
    <article className="lrow" style={{ alignItems: 'flex-start', padding: 16, position: 'relative' }}>
      <button className="cardbtn" onClick={() => open(l.id)} aria-label={`Open details for ${l.title || l.url}`} />
      <Favicon url={l.url} size={28} />
      <div className="grow stack" style={{ gap: 6 }}>
        <h3 style={{ fontSize: 16 }}>{hl(l.title || l.url, q)}</h3>
        {l.summary && <p className="small" style={{ color: 'var(--ink2)', maxWidth: '75ch' }}>{hl(snippet(l.summary, q), q)}</p>}
        {noteHit && <p className="small" style={{ color: 'var(--ink2)' }}><b>Your note:</b> {hl(snippet(l.note!, q, 120), q)}</p>}
        <div className="row wrap xs muted" style={{ gap: 8 }}>
          <ShelfChip name={l.category} />
          <span>{hl(siteOf(l), q)}</span><span aria-hidden>·</span><span>{timeAgo(l.created_at)}</span>
          {l.tags.slice(0, 4).map((t) => <span key={t} className="tag">#{hl(t, q)}</span>)}
        </div>
      </div>
      {!l.is_read && <><span className="unread" style={{ marginTop: 8 }} /><span className="sr">Not opened yet</span></>}
    </article>
  )
}
