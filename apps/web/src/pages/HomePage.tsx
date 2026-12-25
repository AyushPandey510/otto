import { Link as RL, useNavigate } from 'react-router-dom'
import { isProcessing, type Link } from '@linkvault/api-client'
import { Bookmarklet } from '../components/Bookmarklet'
import { Icon } from '../components/Icon'
import { InstallBanner } from '../components/InstallApp'
import { LinkCard, LinkList, useOpenLink, ViewToggle } from '../components/LinkCard'
import { Otto } from '../components/Otto'
import { useSaveDialog } from '../components/SaveDialog'
import { useToast } from '../components/Toasts'
import { CollectionTile } from './CollectionsPage'
import type { Collection } from '@linkvault/api-client'
import { useState, type FormEvent } from 'react'
import { CardSkeletons, ErrorState, Favicon, ShelfChip, Skel, Delayed } from '../components/ui'
import { useCategories, useCollections, useLinks, useMe, useSetName } from '../hooks'
import { ageMs, greeting, siteOf, timeAgo } from '../lib/format'
import { prefs } from '../lib/store'

const DAY = 86400000
const today = () => new Date().toDateString()

export default function HomePage() {
  const links = useLinks({}, 60)
  const cats = useCategories()
  const me = useMe()
  const cols = useCollections()
  const p = prefs.use()
  const openSave = useSaveDialog()

  if (links.isPending) return (
    <>
      <Delayed><div className="hello" style={{ marginTop: 12 }}><Skel w={88} h={88} r={44} /><div className="grow stack" style={{ gap: 10 }}><Skel w="40%" h={26} /><Skel w="60%" h={16} /></div></div></Delayed>
      <div className="sec"><CardSkeletons n={6} /></div>
    </>
  )
  if (links.isError) return <ErrorState title="Couldn't load your vault" error={links.error} onRetry={() => links.refetch()} />

  const items = links.items
  // Only the name people typed themselves; never guessed from the email.
  const name = me.data?.name ?? undefined
  if (!items.length) return <Welcome name={name} onSave={() => openSave()} />

  const working = items.filter((l) => isProcessing(l) || l.status === 'failed')
  const ready = items.filter((l) => l.status === 'ready')
  const week = items.filter((l) => ageMs(l.created_at) < 7 * DAY).length
  const hidden = p.todayHidden.day === today() ? p.todayHidden.ids : []
  const picks = ready.filter((l) => !l.is_read && ageMs(l.created_at) > 2 * DAY && !hidden.includes(l.id))
    .sort((a, b) => a.id - b.id).slice(0, 3)
  const pubCols = (cols.data ?? []).filter((c) => c.is_public)
  const recent = ready.slice(0, 12)

  return (
    <>
      <InstallBanner />
      <section className="hero">
        <Otto pose={working.some(isProcessing) ? 'read' : 'wave'} size={132} bob />
        <div className="grow" style={{ minWidth: 220 }}>
          <h1>{greeting()}{name ? `, ${name}` : ''}!</h1>
          <p style={{ color: 'var(--ink2)' }}>{week ? `You saved ${week} ${week === 1 ? 'link' : 'links'} this week.` : 'Nothing saved this week yet.'} {working.some(isProcessing) ? 'Otto is reading the newest ones.' : 'Otto has read and filed everything.'}</p>
          {me.data && !me.data.name && <NameBox />}
        </div>
        <div className="row" style={{ gap: 0 }}>
          <div className="stat"><b>{cats.data?.reduce((n, c) => n + c.count, 0) ?? items.length}</b><span className="xs muted">links saved</span></div>
          <div className="stat"><b>{pubCols.length}</b><span className="xs muted">shared publicly</span></div>
        </div>
      </section>

      <SharedSection cols={cols.data ?? []} />

      {working.length > 0 && (
        <section className="sec" aria-labelledby="h-working">
          <div className="sech"><h2 id="h-working">Otto is working on these</h2></div>
          <div className="grid">{working.slice(0, 6).map((l) => <LinkCard key={l.id} l={l} />)}</div>
        </section>
      )}

      {picks.length > 0 && (
        <section className="sec" aria-labelledby="h-today">
          <div className="sech">
            <div><h2 id="h-today">3 for today</h2><p className="small muted">Things you saved a while ago and haven't opened yet.</p></div>
          </div>
          <div className="grid">{picks.map((l) => <TodayCard key={l.id} l={l} />)}</div>
        </section>
      )}

      <section className="sec" aria-labelledby="h-recent">
        <div className="sech"><h2 id="h-recent">Recently saved</h2><div className="row"><ViewToggle /><RL to="/all" className="btn btn-sm">See all</RL></div></div>
        {recent.length ? <LinkList items={recent} /> : <p className="muted">Your saves will show up here once Otto has read them.</p>}
      </section>
    </>
  )
}

function TodayCard({ l }: { l: Link }) {
  const open = useOpenLink()
  const hide = () => prefs.set((p) => ({ todayHidden: { day: today(), ids: [...(p.todayHidden.day === today() ? p.todayHidden.ids : []), l.id] } }))
  return (
    <article className="card stack" style={{ padding: 18, gap: 10, position: 'relative' }}>
      <div className="row"><ShelfChip name={l.category} /><span className="grow" /><span className="xs muted">saved {timeAgo(l.created_at)}</span></div>
      <h3 style={{ fontFamily: 'Figtree', fontWeight: 700, fontSize: 17 }} className="clamp2">{l.title || siteOf(l)}</h3>
      {l.summary && <p className="small clamp3" style={{ color: 'var(--ink2)' }}>{l.summary}</p>}
      <div className="row small muted"><Favicon url={l.url} size={18} />{siteOf(l)}</div>
      <div className="row" style={{ marginTop: 4 }}>
        <button className="btn btn-sm" onClick={() => open(l.id)}>Read summary</button>
        <button className="btn btn-sm btn-q" onClick={hide}>Not today</button>
      </div>
    </article>
  )
}

function Welcome({ name, onSave }: { name?: string; onSave: () => void }) {
  return (
    <div className="stack" style={{ alignItems: 'center', gap: 24, paddingTop: 20 }}>
      <InstallBanner />
      <div className="empty" style={{ paddingBottom: 0 }}>
        <Otto pose="pebble" size={150} bob />
        <h1 style={{ fontSize: 30 }}>{name ? `Welcome, ${name}!` : 'Welcome!'} Your vault is ready.</h1>
        <p>Save your first link and Otto will put it on a shelf with a short summary.</p>
        <div className="row"><button className="btn btn-p" onClick={onSave}><Icon name="plus" size={20} />Save your first link</button></div>
      </div>
      <div className="grid" style={{ width: '100%', maxWidth: 880, gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
        <div className="card stack" style={{ padding: 20, gap: 10 }}><Icon name="bolt" size={24} color="var(--lag)" /><b>From any website</b><p className="small muted">Drag this to your bookmarks bar.</p><Bookmarklet /></div>
        <div className="card stack" style={{ padding: 20, gap: 10 }}><Icon name="link" size={24} color="var(--lag)" /><b>Paste anywhere</b><p className="small muted">Copy a link and press Ctrl V (⌘ V on a Mac) anywhere in LinkVault.</p></div>
        <div className="card stack" style={{ padding: 20, gap: 10 }}><Icon name="phone" size={24} color="var(--lag)" /><b>From your phone</b><p className="small muted">Install LinkVault from your browser menu. On Android you can then share links to it from any app.</p></div>
      </div>
    </div>
  )
}

/** "What should Otto call you?" for people who haven't given a name yet. */
export function NameBox() {
  const [v, setV] = useState('')
  const setName = useSetName()
  const toast = useToast()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!v.trim()) return
    setName.mutate(v.trim(), { onSuccess: (me) => toast({ text: `Nice to meet you, ${me.name}!`, tone: 'ok' }), onError: (er) => toast({ text: `Couldn't save it: ${(er as Error).message}`, tone: 'err' }) })
  }
  return (
    <form className="namebox" onSubmit={submit}>
      <label htmlFor="hello-name" className="sr">Your name</label>
      <input id="hello-name" className="input grow" placeholder="What should Otto call you?" maxLength={50} value={v} onChange={(e) => setV(e.target.value)} />
      <button className="btn btn-sm" disabled={setName.isPending || !v.trim()}>Save</button>
    </form>
  )
}

function SharedSection({ cols }: { cols: Collection[] }) {
  const nav = useNavigate()
  const pub = cols.filter((c) => c.is_public)
  if (!pub.length) return (
    <section className="sec sharehero" aria-labelledby="h-share">
      <Otto pose="pebble" size={96} bob />
      <div className="grow" style={{ minWidth: 220 }}>
        <h2 id="h-share" style={{ fontSize: 22 }}>Share your best links with anyone</h2>
        <p className="muted">Pick links into a collection, make it public, and send one link. Friends can open it without an account and save what they like.</p>
      </div>
      <button className="btn btn-p" onClick={() => nav('/collections?new=1')}><Icon name="globe" size={18} />Make a public collection</button>
    </section>
  )
  return (
    <section className="sec" aria-labelledby="h-share">
      <div className="sech">
        <h2 id="h-share">Shared with the world</h2>
        <div className="row"><button className="btn btn-sm btn-share" onClick={() => nav('/collections?new=1')}><Icon name="plus" size={16} />New</button><RL to="/collections" className="btn btn-sm">All collections</RL></div>
      </div>
      <div className="colgrid">{pub.slice(0, 4).map((c) => <CollectionTile key={c.id} c={c} />)}</div>
    </section>
  )
}
