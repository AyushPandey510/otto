import { useEffect, useRef, useState } from 'react'
import { Link as RouterLink, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { firstUrl, hostOf, isProcessing, type Link } from '@linkvault/api-client'
import { api } from '../api'

// Landing page for the bookmarklet (/save?url=&title=&source=bookmarklet) and the
// PWA share target (/save?title=&text=&url=), declared in public/manifest.webmanifest.
export default function SavePage({ loggedIn }: { loggedIn: boolean }) {
  const [params] = useSearchParams()
  const url = firstUrl(params.get('url'), params.get('text'), params.get('title'))
  const source = params.get('source') === 'bookmarklet' ? 'bookmarklet' : 'share'
  const [saved, setSaved] = useState<Link | null>(null)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const started = useRef(false)

  useEffect(() => {
    if (!loggedIn || !url || started.current) return
    started.current = true // StrictMode runs effects twice in dev; save once.
    api.saveLink(url, { source }).then(setSaved, (e) => setError((e as Error).message))
  }, [loggedIn, url, source])

  const live = useQuery({
    queryKey: ['link', saved?.id],
    queryFn: () => api.getLink(saved!.id),
    enabled: !!saved,
    initialData: saved ?? undefined,
    refetchInterval: (q) => (q.state.data && isProcessing(q.state.data) ? 1500 : false),
  })
  const link = live.data ?? saved

  async function done() {
    if (link && note.trim()) await api.updateLink(link.id, { note })
    if (source === 'bookmarklet') window.close()
    else window.location.href = '/'
  }

  if (!loggedIn) return (
    <div className="auth"><h2>Log in first</h2><p>Log in to LinkVault in this browser, then try again.</p>
      <a className="btn" href="/login" target="_blank" rel="noreferrer">Open LinkVault</a></div>
  )
  if (!url) return <div className="auth"><h2>No link found</h2><p>The shared item did not contain a web link.</p></div>
  if (error) return <div className="auth"><h2>Couldn't save</h2><p className="err">{error}</p></div>
  if (!link) return <div className="auth"><h2>Saving…</h2></div>

  return (
    <div className="auth">
      <h2>✓ Saved to LinkVault</h2>
      <p className="muted small">{link.site_name || hostOf(link.url)}</p>
      <h3>{link.title || link.url}</h3>
      {link.status === 'ready' ? (
        <div>
          <span className="pill cat">{link.category}</span>{' '}
          {link.tags.map((t) => <span key={t} className="pill">#{t}</span>)}
          <p>{link.summary}</p>
        </div>
      ) : link.status === 'failed' ? <p className="err">{link.error || 'Could not process the page.'}</p>
        : <p className="pending">Reading and summarizing…</p>}
      <textarea placeholder="Add a note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="row">
        <button className="btn" onClick={done}>Done</button>
        <RouterLink className="btn ghost" to="/">Open library</RouterLink>
      </div>
    </div>
  )
}
