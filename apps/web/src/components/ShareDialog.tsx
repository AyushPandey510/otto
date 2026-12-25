import { createContext, useContext, useState, type FormEvent, type ReactNode } from 'react'
import type { Collection, Link } from '@linkvault/api-client'
import { useCollectionMutations, useCollections } from '../hooks'
import { Icon } from './Icon'
import { Otto } from './Otto'
import { useToast } from './Toasts'
import { collectionUrl } from '../lib/urls'

type OpenShare = (l: Pick<Link, 'id' | 'title' | 'url'>) => void
const Ctx = createContext<OpenShare>(() => {})
/** Opens "Share this link": put it in a public collection (or start one) and copy that collection's link. */
export const useShareDialog = () => useContext(Ctx)

export function ShareDialogProvider({ children }: { children: ReactNode }) {
  const [link, setLink] = useState<Pick<Link, 'id' | 'title' | 'url'> | null>(null)
  return (
    <Ctx.Provider value={setLink}>
      {children}
      {link && <ShareDialog link={link} onClose={() => setLink(null)} />}
    </Ctx.Provider>
  )
}

function ShareDialog({ link, onClose }: { link: Pick<Link, 'id' | 'title' | 'url'>; onClose: () => void }) {
  const cols = useCollections()
  const m = useCollectionMutations()
  const toast = useToast()
  const [title, setTitle] = useState('')
  const [shared, setShared] = useState<Collection | null>(null)
  const pub = (cols.data ?? []).filter((c) => c.is_public)
  const priv = (cols.data ?? []).filter((c) => !c.is_public)
  const fail = (e: unknown) => toast({ text: `Couldn't share it: ${(e as Error).message}`, tone: 'err' })

  const addTo = (c: Collection, makePublic = false) => {
    const done = (out: Collection) => { setShared(out); toast({ text: `In ${out.title}. Copy the link to share it.`, tone: 'ok' }) }
    const run = () => (c.link_ids.includes(link.id) ? Promise.resolve(c) : m.add.mutateAsync({ id: c.id, linkId: link.id }))
    run().then((out) => (makePublic && !out.is_public ? m.update.mutateAsync({ id: c.id, patch: { is_public: true } }) : out)).then(done, fail)
  }
  const create = (e: FormEvent) => {
    e.preventDefault()
    const t = title.trim() || link.title?.slice(0, 80) || 'My picks'
    m.create.mutate({ title: t, is_public: true, link_ids: [link.id] }, { onSuccess: (c) => { setShared(c); toast({ text: `${c.title} is public now.`, tone: 'ok' }) }, onError: fail })
  }
  const copy = (url: string) => navigator.clipboard?.writeText(url).then(() => toast({ text: 'Link copied. Paste it anywhere.', tone: 'ok' }))

  return (
    <>
      <div className="scrim sharescrim" onClick={onClose} />
      <div className="dialog sharedlg" role="dialog" aria-modal="true" aria-labelledby="sh-t">
        <div className="row" style={{ gap: 14, alignItems: 'center' }}>
          <Otto pose="wave" size={72} />
          <div className="grow">
            <h2 id="sh-t" style={{ fontSize: 22 }}>{shared ? 'Ready to share!' : 'Share with anyone'}</h2>
            <p className="small muted clamp2">{link.title || link.url}</p>
          </div>
          <button className="btn btn-q btn-ic btn-sm" aria-label="Close" onClick={onClose}><Icon name="close" size={20} /></button>
        </div>

        {shared ? (
          <div className="stack" style={{ gap: 12 }}>
            <p className="small">Anyone with this link can see <b>{shared.title}</b> and save its links. Your notes and shelves stay private.</p>
            <div className="row" style={{ gap: 8 }}>
              <input className="input grow" readOnly value={collectionUrl(shared)} aria-label="Public link" onFocus={(e) => e.target.select()} />
              <button className="btn btn-p" onClick={() => copy(collectionUrl(shared))}><Icon name="link" size={18} />Copy</button>
            </div>
            <div className="row" style={{ gap: 8 }}>
              {'share' in navigator && <button className="btn btn-sm" onClick={() => navigator.share({ title: shared.title, url: collectionUrl(shared) }).catch(() => {})}><Icon name="share" size={16} />More ways to share</button>}
              <a className="btn btn-sm btn-q" href={`/collections/${shared.id}`}><Icon name="edit" size={16} />Edit collection</a>
              <span className="grow" />
              <button className="btn btn-sm btn-q" onClick={() => setShared(null)}>Share somewhere else</button>
            </div>
          </div>
        ) : (
          <div className="stack" style={{ gap: 14 }}>
            <form onSubmit={create} className="sharenew">
              <b className="small">Start a public collection with this link</b>
              <div className="row" style={{ gap: 8 }}>
                <input className="input grow" style={{ height: 44 }} placeholder="Name it, like “Best React talks”" maxLength={120}
                  value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Collection name" autoFocus />
                <button className="btn btn-p" disabled={m.create.isPending}><Icon name="globe" size={18} />Share</button>
              </div>
            </form>
            {pub.length > 0 && (
              <div className="stack" style={{ gap: 8 }}>
                <b className="small">Or add it to a public collection</b>
                {pub.map((c) => (
                  <button key={c.id} className="sharerow" onClick={() => addTo(c)}>
                    <Icon name="globe" size={18} color="var(--lag)" /><span className="grow">{c.title}</span>
                    <span className="xs muted">{c.link_ids.includes(link.id) ? 'Already in it' : `${c.count} links`}</span><Icon name="chev" size={16} />
                  </button>
                ))}
              </div>
            )}
            {priv.length > 0 && (
              <div className="stack" style={{ gap: 8 }}>
                <b className="small">Or make one of your private collections public</b>
                {priv.map((c) => (
                  <button key={c.id} className="sharerow" onClick={() => addTo(c, true)}>
                    <Icon name="lock" size={18} color="var(--ink3)" /><span className="grow">{c.title}</span>
                    <span className="xs muted">{c.count} links</span><Icon name="chev" size={16} />
                  </button>
                ))}
              </div>
            )}
            <button className="btn btn-sm btn-q" style={{ alignSelf: 'flex-start' }} onClick={() => copy(link.url)}><Icon name="link" size={16} />Just copy the original link</button>
          </div>
        )}
      </div>
    </>
  )
}
