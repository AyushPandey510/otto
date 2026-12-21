import { useEffect, useState } from 'react'
import { Link as RL, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ApiError, type PublicItem } from '@linkvault/api-client'
import { api } from '../api'
import { Icon } from '../components/Icon'
import { Logo, Otto } from '../components/Otto'
import { useToast } from '../components/Toasts'
import { Favicon, ShelfChip, Skel, Thumb } from '../components/ui'
import { timeAgo, typeLabel } from '../lib/format'

/** /c/<slug>: a public collection. Works signed out; signed-in visitors can save links to their vault. */
export default function PublicCollectionPage({ loggedIn }: { loggedIn: boolean }) {
  const slug = useParams().slug ?? ''
  const toast = useToast()
  const q = useQuery({ queryKey: ['public-collection', slug], queryFn: () => api.getPublicCollection(slug), retry: false })
  const [saved, setSaved] = useState<Set<string>>(new Set())
  const [busyAll, setBusyAll] = useState(false)
  const next = `?next=${encodeURIComponent(`/c/${slug}`)}`

  useEffect(() => {
    document.title = q.data ? `${q.data.title} · LinkVault` : 'Collection · LinkVault'
    // Visitors' own pages shouldn't be crawled as LinkVault content; the owner chooses where to share.
    const meta = document.createElement('meta')
    meta.name = 'robots'; meta.content = 'noindex'
    document.head.appendChild(meta)
    return () => { meta.remove() }
  }, [q.data])

  async function saveOne(it: PublicItem) {
    try {
      await api.saveLink(it.url, { source: 'import' })
      setSaved((s) => new Set(s).add(it.url))
      toast({ text: 'Saved to your vault.', tone: 'ok' })
    } catch (e) { toast({ text: `Couldn't save it: ${(e as Error).message}`, tone: 'err' }) }
  }

  async function saveAll() {
    setBusyAll(true)
    try {
      const r = await api.savePublicCollection(slug)
      setSaved(new Set(q.data?.items.map((i) => i.url)))
      toast({ text: r.saved ? `Saved ${r.saved} ${r.saved === 1 ? 'link' : 'links'} to your vault${r.already ? ` (${r.already} you already had)` : ''}.` : 'You already had every link in this collection.', tone: 'ok' })
    } catch (e) { toast({ text: `Couldn't save them: ${(e as Error).message}`, tone: 'err' }) }
    finally { setBusyAll(false) }
  }

  return (
    <div className="pub">
      <header className="pubtop">
        <RL to="/" aria-label="LinkVault home"><Logo /></RL>
        <span className="grow" />
        {loggedIn ? <RL className="btn btn-sm" to="/">My vault</RL>
          : <><RL className="btn btn-sm btn-q" to={`/login${next}`}>Log in</RL><RL className="btn btn-sm btn-p" to={`/signup${next}`}>Sign up free</RL></>}
      </header>
      <main className="pubmain" id="main">
        {q.isPending ? (
          <div className="stack" style={{ gap: 14 }}><Skel w={320} h={40} /><Skel w="60%" h={18} /><Skel h={120} r={20} /><Skel h={120} r={20} /></div>
        ) : q.isError ? (
          <div className="empty">
            <Otto pose={q.error instanceof ApiError && q.error.status === 404 ? 'search' : 'oops'} size={132} />
            <h2>{q.error instanceof ApiError && q.error.status === 404 ? 'This collection isn’t available' : 'Couldn’t load this collection'}</h2>
            <p>{q.error instanceof ApiError && q.error.status === 404
              ? 'The link may be mistyped, or its owner made it private or deleted it.'
              : 'Check your connection and try again.'}</p>
            {!(q.error instanceof ApiError && q.error.status === 404) && <button className="btn" onClick={() => q.refetch()}><Icon name="refresh" size={18} />Try again</button>}
          </div>
        ) : (
          <>
            <div className="stack" style={{ gap: 10, marginBottom: 24 }}>
              <span className="chip" style={{ background: 'var(--lag-soft)', color: 'var(--lag)', alignSelf: 'flex-start' }}><Icon name="globe" size={14} />Public collection</span>
              <h1 style={{ fontSize: 34, overflowWrap: 'anywhere' }}>{q.data.title}</h1>
              {q.data.description && <p className="muted" style={{ fontSize: 17, whiteSpace: 'pre-line' }}>{q.data.description}</p>}
              {q.data.owner_name && (
                <div className="row" style={{ gap: 10 }}>
                  <span className="avatar" aria-hidden>{q.data.owner_name[0].toUpperCase()}</span>
                  <span>Collected by <b>{q.data.owner_name}</b></span>
                </div>
              )}
              <p className="small muted">{q.data.count} {q.data.count === 1 ? 'link' : 'links'} · updated {timeAgo(q.data.updated_at)}{q.data.copies > 0 ? ` · saved by ${q.data.copies} ${q.data.copies === 1 ? 'person' : 'people'}` : ''}</p>
              {q.data.count > 0 && (loggedIn
                ? <button className="btn btn-p" style={{ alignSelf: 'flex-start' }} disabled={busyAll} onClick={saveAll}><Icon name="down" size={18} />{busyAll ? 'Saving…' : 'Save all to my vault'}</button>
                : <div className="banner b-info"><Otto pose="wave" size={48} /><span className="grow">Like these? <RL to={`/signup${next}`}>Create a free LinkVault account</RL> to save them, with summaries and shelves done for you.</span></div>)}
            </div>
            {q.data.items.length === 0 ? <p className="muted">Nothing in here yet.</p> : (
              <div className="list">
                {q.data.items.map((it, i) => (
                  <article key={it.url + i} className="card pubitem">
                    <a href={it.url} target="_blank" rel="noopener noreferrer nofollow ugc" className="pubthumb" tabIndex={-1} aria-hidden>
                      <Thumb category={it.category} image={it.image_url} height={120} />
                    </a>
                    <div className="grow stack" style={{ gap: 8, minWidth: 0 }}>
                      <div className="row wrap small muted" style={{ gap: 6 }}>
                        <Favicon url={it.url} size={18} />{it.site_name || hostOf(it.url)}
                        {typeLabel(it.content_type) && <><span aria-hidden>·</span>{typeLabel(it.content_type)}</>}
                        {it.reading_minutes ? <><span aria-hidden>·</span>{it.reading_minutes} min read</> : null}
                      </div>
                      <h2 style={{ fontSize: 19, overflowWrap: 'anywhere' }}>
                        <a href={it.url} target="_blank" rel="noopener noreferrer nofollow ugc" style={{ color: 'var(--ink)', textDecoration: 'none' }}>{it.title || it.url}</a>
                      </h2>
                      {it.caption && <p className="pubcap">“{it.caption}”</p>}
                      {it.summary && <p className="small" style={{ color: 'var(--ink2)' }}>{it.summary}</p>}
                      <div className="row wrap" style={{ gap: 8 }}>
                        <ShelfChip name={it.category} />
                        <span className="grow" />
                        <span className="xs muted" title={it.url} style={{ overflowWrap: 'anywhere' }}>{hostOf(it.url)}</span>
                        {loggedIn && (saved.has(it.url)
                          ? <span className="btn btn-sm" aria-disabled style={{ color: 'var(--ok)' }}><Icon name="check" size={16} />Saved</span>
                          : <button className="btn btn-sm" onClick={() => saveOne(it)}><Icon name="plus" size={16} />Save</button>)}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
            <p className="xs muted" style={{ marginTop: 32, textAlign: 'center' }}>
              {q.data.owner_name ? `Collected by ${q.data.owner_name}` : 'Collected by a LinkVault user'} on LinkVault. Links lead to other sites; LinkVault doesn’t check them.
            </p>
          </>
        )}
      </main>
    </div>
  )
}

const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url } }
