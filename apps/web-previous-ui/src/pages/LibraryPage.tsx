import { useEffect, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, tokenStore } from '../api'
import { useCategories, useLinkMutations, useLinks, type Filters } from '../hooks'
import LinkCard from '../components/LinkCard'
import Sidebar from '../components/Sidebar'

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

export default function LibraryPage() {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me })
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  const [tag, setTag] = useState<string | null>(null)
  const q = useDebounced(search, 250)
  const filters: Filters = { q, category, tag }

  const links = useLinks(filters)
  const cats = useCategories()
  const m = useLinkMutations()

  const [url, setUrl] = useState('')
  const [note, setNote] = useState('')
  const [open, setOpen] = useState(false)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!url.trim()) return
    try {
      await m.save.mutateAsync({ url, note: note || null })
      setUrl(''); setNote(''); setOpen(false)
    } catch (err) {
      alert((err as Error).message)
    }
  }

  const items = links.data?.pages.flatMap((p) => p.items) ?? []
  const filtered = !!(q || category || tag)

  return (
    <>
      <header>
        <h1>🔖 LinkVault</h1>
        <span className="sp" />
        <span className="muted">{me.data?.email}</span>
        <button className="btn ghost" onClick={() => tokenStore.set(null)}>Log out</button>
      </header>
      <div className="layout">
        <Sidebar categories={cats.data ?? []} selected={category}
          onSelect={setCategory} onAdd={(name) => m.addCategory.mutateAsync(name)} />
        <main>
          <form className={`save${open ? ' open' : ''}`} onSubmit={save}>
            <input placeholder="Paste a link to save…" value={url} autoFocus
              onFocus={() => setOpen(true)} onChange={(e) => setUrl(e.target.value)} />
            <button className="btn" disabled={m.save.isPending}>Save</button>
            {open && <textarea placeholder="Why are you saving this? (optional)" value={note}
              onChange={(e) => setNote(e.target.value)} />}
          </form>
          <div className="filters">
            <input type="search" placeholder="Search titles, summaries, tags, notes…" value={search}
              onChange={(e) => setSearch(e.target.value)} />
            {tag && <button className="pill cat" onClick={() => setTag(null)}>#{tag} ✕</button>}
          </div>
          {links.isLoading ? <div className="empty">Loading…</div>
            : links.isError ? <div className="empty err">{(links.error as Error).message}</div>
            : items.length === 0 ? (
              <div className="empty">{filtered ? 'Nothing matches that yet.' : 'No links yet. Paste one above to get started.'}</div>
            ) : items.map((l) => (
              <LinkCard key={l.id} link={l} categories={cats.data ?? []} onTag={setTag}
                onUpdate={(patch) => m.update.mutate({ id: l.id, patch })}
                onDelete={() => confirm('Delete this link?') && m.remove.mutate(l.id)}
                onRetry={() => m.reprocess.mutate(l.id)} />
            ))}
          {links.hasNextPage && (
            <button className="btn ghost" disabled={links.isFetchingNextPage} onClick={() => links.fetchNextPage()}>
              Load more
            </button>
          )}
        </main>
      </div>
    </>
  )
}
