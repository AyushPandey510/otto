import { useEffect, useRef, useState } from 'react'
import { Link as RLink, useLocation, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ApiError, firstUrl, isProcessing, type Link } from '@linkvault/api-client'
import { api } from '../api'
import { Icon } from '../components/Icon'
import { ProcessingSteps } from '../components/LinkCard'
import { Logo, Otto } from '../components/Otto'
import { Favicon, ShelfChip } from '../components/ui'
import { useCategories } from '../hooks'
import { ageMs, siteOf, timeAgo } from '../lib/format'
import { queueSave } from '../lib/offline'

// Landing page for the bookmarklet popup (/save?url=&title=&source=bookmarklet) and the
// PWA share target (/save?title=&text=&url=), declared in public/manifest.webmanifest.
export default function SavePage({ loggedIn }: { loggedIn: boolean }) {
  const [params] = useSearchParams()
  const { search } = useLocation()
  const url = firstUrl(params.get('url'), params.get('text'), params.get('title'))
  const source = params.get('source') === 'bookmarklet' ? 'bookmarklet' : 'share'
  const popup = source === 'bookmarklet' && !!window.opener
  const [saved, setSaved] = useState<Link | null>(null)
  const [dup, setDup] = useState(false)
  const [error, setError] = useState('')
  const [queued, setQueued] = useState(false)
  const [note, setNote] = useState('')
  const started = useRef(false)

  useEffect(() => {
    if (!loggedIn || !url || started.current) return
    started.current = true // StrictMode runs effects twice in dev; save once.
    if (!navigator.onLine) { queueSave(url); setQueued(true); return }
    api.saveLink(url, { source }).then((l) => { setSaved(l); setDup(ageMs(l.created_at) > 15000) },
      // Phones often report being online without a working connection, so keep the link either way.
      (e) => { if (e instanceof ApiError) setError(e.message); else { queueSave(url); setQueued(true) } })
  }, [loggedIn, url, source])

  const live = useQuery({
    queryKey: ['link', saved?.id],
    queryFn: () => api.getLink(saved!.id),
    enabled: !!saved,
    initialData: saved ?? undefined,
    refetchInterval: (q) => (q.state.data && isProcessing(q.state.data) ? 1500 : false),
  })
  const link = live.data ?? saved
  const cats = useCategories()
  const [shelf, setShelf] = useState<string | null>(null)

  async function done() {
    if (link) {
      const patch: { note?: string; category?: string } = {}
      if (note.trim()) patch.note = note.trim()
      if (shelf && shelf !== link.category) patch.category = shelf
      if (Object.keys(patch).length) await api.updateLink(link.id, patch).catch(() => {})
    }
    if (popup) window.close()
    else window.location.href = link ? `/?link=${link.id}` : '/'
  }

  if (!loggedIn) return (
    <Frame>
      <Otto pose="wave" size={96} />
      <h1 style={{ fontSize: 24 }}>Log in to save this</h1>
      <p className="muted">You're not logged in to LinkVault in this browser yet. {popup ? 'Log in, then click Save again.' : 'Log in and it saves right after.'}</p>
      {popup ? <a className="btn btn-p" href="/login" target="_blank" rel="noreferrer">Log in to LinkVault</a>
        : <RLink className="btn btn-p" to={`/login?next=${encodeURIComponent(`/save${search}`)}`}>Log in to LinkVault</RLink>}
    </Frame>
  )
  if (!url) return (
    <Frame>
      <Otto pose="search" size={96} />
      <h1 style={{ fontSize: 24 }}>No link found</h1>
      <p className="muted">What you shared didn't include a web address. Try sharing the page itself, or copy its link and paste it in LinkVault.</p>
      <a className="btn" href="/">Open LinkVault</a>
    </Frame>
  )
  if (queued) return (
    <Frame>
      <Otto pose="pebble" size={96} />
      <h1 style={{ fontSize: 24 }}>Saved on this device</h1>
      <p className="muted">LinkVault can't be reached right now. It finishes saving this link the next time you open it online.</p>
      <button className="btn btn-p" onClick={done}>Done</button>
    </Frame>
  )
  if (error) return (
    <Frame>
      <Otto pose="oops" size={96} />
      <h1 style={{ fontSize: 24 }}>Couldn't save this link</h1>
      <p className="muted">{error}</p>
      <div className="row"><button className="btn btn-p" onClick={() => location.reload()}><Icon name="refresh" size={18} />Try again</button>{popup && <button className="btn" onClick={() => window.close()}>Close</button>}</div>
    </Frame>
  )
  if (!link) return (
    <Frame>
      <div className="row"><Otto pose="pebble" size={64} bob /><div><h1 style={{ fontSize: 22 }}>Saving…</h1><p className="small muted" style={{ overflowWrap: 'anywhere' }}>{url}</p></div></div>
    </Frame>
  )

  return (
    <Frame>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <span className="cheer"><Otto pose={dup ? 'search' : 'cheer'} size={64} /></span>
        <div className="grow">
          <h1 style={{ fontSize: 22 }}>{dup ? 'Already in your vault' : 'Saved!'}</h1>
          <p className="small muted">{dup ? `You saved this ${timeAgo(link.created_at)}.` : 'Otto is putting it on a shelf.'}</p>
        </div>
      </div>
      <div className="stack" style={{ gap: 8, padding: 14, borderRadius: 16, background: 'var(--paper)' }}>
        <div className="row small muted"><Favicon url={link.url} size={18} />{siteOf(link)}</div>
        <b style={{ overflowWrap: 'anywhere' }}>{link.title || link.url}</b>
        {isProcessing(link) ? <ProcessingSteps link={link} />
          : link.status === 'failed' ? <p className="small" style={{ color: 'var(--err)' }}>Otto couldn't read this page, but the link is saved.</p>
          : <><ShelfChip name={shelf ?? link.category} />{link.summary && <p className="small clamp3" style={{ color: 'var(--ink2)' }}>{link.summary}</p>}</>}
      </div>
      {link.status === 'ready' && cats.data && (
        <div className="field">
          <label htmlFor="sv-shelf">Shelf</label>
          <select id="sv-shelf" className="input" style={{ height: 44 }} value={shelf ?? link.category ?? ''} onChange={(e) => setShelf(e.target.value)}>
            {cats.data.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
          </select>
        </div>
      )}
      <div className="field">
        <label htmlFor="sv-note">Note <span className="muted" style={{ fontWeight: 500 }}>(optional)</span></label>
        <textarea id="sv-note" className="input" style={{ minHeight: 72 }} placeholder="Why are you saving this?" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="row"><button className="btn btn-p grow" onClick={done}>Done</button>{!popup && <a className="btn" href="/">Open my vault</a>}</div>
    </Frame>
  )
}

function Frame({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '20px 16px' }}>
      <div style={{ width: 'min(460px, 100%)' }}><Logo size={26} /></div>
      <div className="card stack" style={{ width: 'min(460px, 100%)', padding: 24, gap: 16, marginTop: 16 }}>{children}</div>
    </div>
  )
}
