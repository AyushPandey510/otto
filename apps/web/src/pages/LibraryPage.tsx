import { useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { LinkList, ViewToggle, needsCheck } from '../components/LinkCard'
import { LoadMore } from '../components/LoadMore'
import { Icon } from '../components/Icon'
import { useSaveDialog } from '../components/SaveDialog'
import { CardSkeletons, Empty, ErrorState, ShelfIcon } from '../components/ui'
import { useCategories, useLinks, type Filters } from '../hooks'
import { shelfLook } from '../lib/cats'
import { prefs } from '../lib/store'

type Kind = 'all' | 'unread' | 'videos' | 'shelf'
const TITLES: Record<Exclude<Kind, 'shelf'>, { title: string; sub: string }> = {
  all: { title: 'All links', sub: 'Everything you saved, newest first.' },
  unread: { title: 'Not opened yet', sub: "Saved but not opened. Most saves never get a second look, here's your chance." },
  videos: { title: 'Videos', sub: 'Every video you saved, from any shelf.' },
}

export default function LibraryPage({ kind }: { kind: Kind }) {
  const { name = '' } = useParams()
  const shelf = kind === 'shelf' ? decodeURIComponent(name) : null
  const [tag, setTag] = useState<string | null>(null)
  const [unreadOnly, setUnreadOnly] = useState(false)
  const filters: Filters = {
    category: shelf, tag,
    unread: kind === 'unread' || unreadOnly,
    content_type: kind === 'videos' ? 'video' : null,
  }
  const q = useLinks(filters)
  const cats = useCategories()
  const p = prefs.use()
  const openSave = useSaveDialog()
  const look = shelfLook(shelf)
  const cat = cats.data?.find((c) => c.name === shelf)

  // Top tags among loaded links, as quick filters.
  const tags = useMemo(() => {
    const n = new Map<string, number>()
    for (const l of q.items) for (const t of l.tags) n.set(t, (n.get(t) ?? 0) + 1)
    return [...n].filter(([, c]) => c > 1 || tag).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t]) => t)
  }, [q.items, tag])
  const unsure = q.items.filter((l) => needsCheck(l, p.confirmed)).length
  const filtered = !!tag || unreadOnly

  return (
    <>
      {shelf ? (
        <header className="shelfhead" style={{ background: look.tint, color: look.ink }}>
          <span style={{ width: 64, height: 64, borderRadius: 20, background: 'rgba(255,255,255,.8)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><ShelfIcon name={shelf} size={32} /></span>
          <div className="grow">
            <h1 style={{ fontSize: 30, color: 'var(--ink)' }}>{look.name}</h1>
            <p style={{ fontWeight: 600 }}>{cat ? `${cat.count} ${cat.count === 1 ? 'link' : 'links'}` : ' '}</p>
          </div>
          <ViewToggle />
        </header>
      ) : (
        <div className="ph">
          <div><h1>{TITLES[kind as Exclude<Kind, 'shelf'>].title}</h1><p className="muted">{TITLES[kind as Exclude<Kind, 'shelf'>].sub}</p></div>
          <ViewToggle />
        </div>
      )}

      {(q.items.length > 0 || filtered) && (kind !== 'unread' || tags.length > 0) && (
        <div className="row wrap" style={{ gap: 8, marginBottom: 18 }} role="group" aria-label="Filters">
          <button className="fchip" aria-pressed={!filtered} onClick={() => { setTag(null); setUnreadOnly(false) }}>All</button>
          {kind !== 'unread' && <button className="fchip" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(!unreadOnly)}><span className="unread" />Not opened</button>}
          {tags.map((t) => <button key={t} className="fchip" aria-pressed={tag === t} onClick={() => setTag(tag === t ? null : t)}>#{t}</button>)}
        </div>
      )}

      {shelf && unsure > 0 && (
        <div className="banner b-warn" style={{ marginBottom: 18 }}>
          <Icon name="info" size={20} />
          <span className="grow">Otto wasn't sure about {unsure === 1 ? '1 link' : `${unsure} links`} here. They're marked <b>Check shelf?</b>. Open one to keep it or move it.</span>
        </div>
      )}

      {q.isPending ? <CardSkeletons list={p.view === 'list'} />
        : q.isError ? <ErrorState error={q.error} onRetry={() => q.refetch()} />
        : q.items.length === 0 ? (
          filtered ? (
            <Empty pose="search" title="No links match these filters" actions={<button className="btn" onClick={() => { setTag(null); setUnreadOnly(false) }}>Clear filters</button>} />
          ) : kind === 'unread' ? (
            <Empty pose="cheer" title="You've opened everything!">Nice work. New saves land here until you open them.</Empty>
          ) : kind === 'videos' ? (
            <Empty pose="sleep" title="No videos yet">When you save a YouTube or Vimeo link, Otto puts it here too, as well as on its shelf.</Empty>
          ) : shelf ? (
            <Empty pose="sleep" title="This shelf is empty" actions={<button className="btn btn-p" onClick={() => openSave()}><Icon name="plus" size={18} />Save a link</button>}>
              When Otto reads a link about {look.short.toLowerCase()}, it goes here. You can also move links here from their details.
            </Empty>
          ) : (
            <Empty pose="pebble" title="Nothing saved yet" actions={<button className="btn btn-p" onClick={() => openSave()}><Icon name="plus" size={18} />Save your first link</button>}>
              Paste a link anywhere, or use the Save button.
            </Empty>
          )
        ) : (
          <>
            <LinkList items={q.items} />
            <LoadMore has={!!q.hasNextPage} busy={q.isFetchingNextPage} onMore={() => q.fetchNextPage()} />
          </>
        )}
    </>
  )
}
