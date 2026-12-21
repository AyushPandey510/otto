import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { isProcessing, type Link } from '@linkvault/api-client'
import { shelfLook } from '../lib/cats'
import { ageMs, siteOf, timeAgo, typeLabel } from '../lib/format'
import { needsCheck, readTime } from '../lib/filing'
import { prefs } from '../lib/store'
import { ShelfQuestion } from './FileLink'
import { useLinkMutations } from '../hooks'
import { Icon } from './Icon'
import { useShareDialog } from './ShareDialog'
import { Favicon, ShelfChip, ShelfIcon, Thumb } from './ui'

export function useOpenLink() {
  const [sp, setSp] = useSearchParams()
  return (id: number) => { const n = new URLSearchParams(sp); n.set('link', String(id)); setSp(n) }
}

export { needsCheck } from '../lib/filing'

const STEPS = ['Opening the page', 'Reading it', 'Picking a shelf', 'Writing a short summary']
function useTick(active: boolean) {
  const [, set] = useState(0)
  useEffect(() => { if (!active) return; const t = setInterval(() => set((n) => n + 1), 1000); return () => clearInterval(t) }, [active])
}

export function ProcessingSteps({ link }: { link: Link }) {
  useTick(true)
  const now = link.status === 'pending' ? 0 : Math.min(3, 1 + Math.floor(ageMs(link.created_at) / 2500))
  return (
    <div className="steps" aria-live="polite">
      {STEPS.map((s, i) => (
        <div key={s} className={`step${i < now ? ' done' : i === now ? ' now' : ''}`}>
          {i < now ? <Icon name="check" size={18} /> : <span className="dot" />}{s}
        </div>
      ))}
    </div>
  )
}

function Meta({ l }: { l: Link }) {
  return (
    <div className="foot">
      <Favicon url={l.url} size={18} />
      <span className="clamp2" style={{ WebkitLineClamp: 1 }}>{siteOf(l)}</span>
      <span aria-hidden>·</span>
      <span style={{ whiteSpace: 'nowrap' }}>{timeAgo(l.created_at)}</span>
      {readTime(l) && <><span aria-hidden>·</span><span style={{ whiteSpace: 'nowrap' }}>{readTime(l)}</span></>}
      {!l.is_read && <><span className="unread" style={{ marginLeft: 'auto' }} /><span className="sr">Not opened yet</span></>}
    </div>
  )
}

export function LinkCard({ l }: { l: Link }) {
  const open = useOpenLink()
  const { confirmed } = prefs.use()
  const { reprocess } = useLinkMutations()
  const share = useShareDialog()
  const title = l.title || siteOf(l)

  if (isProcessing(l)) return (
    <article className="lcard proc" aria-label={`Saving ${l.url}`}>
      <button className="cardbtn" onClick={() => open(l.id)} aria-label={`Open ${l.url}`} />
      <div className="body" style={{ gap: 12 }}>
        <div className="row"><Favicon url={l.url} /><span className="small muted clamp2" style={{ WebkitLineClamp: 1 }}>{siteOf(l)}</span></div>
        <h3 className="clamp2">{l.title || l.url}</h3>
        <ProcessingSteps link={l} />
      </div>
    </article>
  )

  if (l.status === 'failed') return (
    <article className="lcard failed">
      <button className="cardbtn" onClick={() => open(l.id)} aria-label={`Open details for ${title}`} />
      <div className="body" style={{ gap: 10 }}>
        <div className="row"><Favicon url={l.url} /><span className="small muted">{siteOf(l)}</span></div>
        <h3 className="clamp2">{l.title || l.url}</h3>
        <p className="small" style={{ color: 'var(--err)' }}>Otto couldn't read this page. It's still saved, so you can open it anytime.</p>
        <div className="row above">
          <button className="btn btn-sm" disabled={reprocess.isPending} onClick={() => reprocess.mutate(l.id)}><Icon name="refresh" size={16} />Try again</button>
          <a className="btn btn-sm btn-q" href={l.url} target="_blank" rel="noreferrer"><Icon name="ext" size={16} />Open</a>
        </div>
      </div>
    </article>
  )

  return (
    <article className="lcard">
      <button className="cardbtn" onClick={() => open(l.id)} aria-label={`Open details for ${title}`} />
      <Thumb category={l.category} image={l.image_url} />
      <button className="cardshare above" onClick={() => share(l)} aria-label={`Share ${title}`} title="Share"><Icon name="share" size={17} />Share</button>
      <div className="body">
        <div className="row wrap" style={{ gap: 6 }}>
          <ShelfChip name={l.category} />
          {typeLabel(l.content_type) && l.content_type !== 'article' && <span className="tag">{typeLabel(l.content_type)}</span>}
          {needsCheck(l, confirmed) && <span className="tag" style={{ background: 'var(--warn-soft)', color: 'var(--warn)' }} title="Otto isn't sure about this shelf">Check shelf?</span>}
        </div>
        <h3 className="clamp2">{title}</h3>
        {l.summary && <p className="sum clamp3">{l.summary}</p>}
        {needsCheck(l, confirmed) && <ShelfQuestion l={l} compact />}
        <Meta l={l} />
      </div>
    </article>
  )
}

export function LinkRow({ l }: { l: Link }) {
  const open = useOpenLink()
  const s = shelfLook(l.category)
  const title = l.title || siteOf(l)
  const proc = isProcessing(l)
  return (
    <article className={`lrow${l.status === 'failed' ? ' failed' : proc ? ' proc' : ''}`} style={{ position: 'relative' }}>
      <button className="cardbtn" onClick={() => open(l.id)} aria-label={`Open details for ${title}`} />
      <span className="ri" style={{ background: s.tint }}><ShelfIcon name={l.category} size={22} /></span>
      <div className="grow stack" style={{ gap: 2 }}>
        <h3 className="clamp2" style={{ WebkitLineClamp: 1 }}>{l.title || l.url}</h3>
        <div className="row xs muted" style={{ gap: 6 }}>
          <span className="clamp2" style={{ WebkitLineClamp: 1 }}>{siteOf(l)}</span><span aria-hidden>·</span>
          <span style={{ whiteSpace: 'nowrap' }}>{proc ? 'Otto is reading it…' : l.status === 'failed' ? "Couldn't read the page" : timeAgo(l.created_at)}</span>
          {!proc && readTime(l) && <><span aria-hidden>·</span><span style={{ whiteSpace: 'nowrap' }}>{readTime(l)}</span></>}
        </div>
      </div>
      {!proc && l.status !== 'failed' && <span className="hide-xs"><ShelfChip name={l.category} /></span>}
      {!l.is_read && <><span className="unread" /><span className="sr">Not opened yet</span></>}
    </article>
  )
}

export function LinkList({ items, view }: { items: Link[]; view?: 'grid' | 'list' }) {
  const p = prefs.use()
  const v = view ?? p.view
  return v === 'list'
    ? <div className="list">{items.map((l) => <LinkRow key={l.id} l={l} />)}</div>
    : <div className="grid">{items.map((l) => <LinkCard key={l.id} l={l} />)}</div>
}

export function ViewToggle() {
  const { view } = prefs.use()
  return (
    <div className="row" role="group" aria-label="Layout" style={{ gap: 4, background: 'var(--line2)', borderRadius: 12, padding: 3 }}>
      {(['grid', 'list'] as const).map((v) => (
        <button key={v} className="btn btn-sm btn-ic btn-q" aria-pressed={view === v} aria-label={v === 'grid' ? 'Cards' : 'List'}
          style={view === v ? { background: '#fff', boxShadow: 'var(--sh1)' } : undefined} onClick={() => prefs.set({ view: v })}>
          <Icon name={v} size={18} />
        </button>
      ))}
    </div>
  )
}
