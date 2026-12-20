import { useState, type FormEvent } from 'react'
import { ApiError, type Category } from '@linkvault/api-client'
import { Icon } from '../components/Icon'
import { Otto } from '../components/Otto'
import { ShelfTile } from '../components/ShelfTile'
import { useToast } from '../components/Toasts'
import { Delayed, ErrorState, Skel } from '../components/ui'
import { useCategories, useLinkMutations } from '../hooks'
import { shelfLook } from '../lib/cats'

export default function ShelvesPage() {
  const cats = useCategories()
  const { addCategory, deleteCategory } = useLinkMutations()
  const toast = useToast()
  const [name, setName] = useState('')
  const [err, setErr] = useState('')
  const [confirm, setConfirm] = useState<Category | null>(null)

  async function add(e: FormEvent) {
    e.preventDefault()
    const n = name.trim()
    if (!n) return setErr('Give your shelf a name, like "Side projects".')
    if (cats.data?.some((c) => c.name.toLowerCase() === n.toLowerCase())) return setErr('You already have a shelf with that name.')
    try { await addCategory.mutateAsync(n); setName(''); setErr(''); toast({ text: `Added the ${n} shelf.`, tone: 'ok' }) }
    catch (ex) { setErr(ex instanceof ApiError && ex.status === 409 ? 'You already have a shelf with that name.' : `Couldn't add it: ${(ex as Error).message}`) }
  }

  async function remove(c: Category) {
    setConfirm(null)
    try { await deleteCategory.mutateAsync(c.id); toast({ text: `Removed ${c.name}. Its links went back to Otto's pick.`, tone: 'ok' }) }
    catch (ex) { toast({ text: `Couldn't remove it: ${(ex as Error).message}`, tone: 'err' }) }
  }

  const list = cats.data ?? []
  const used = list.filter((c) => c.count > 0).sort((a, b) => b.count - a.count)
  const empty = list.filter((c) => c.count === 0)
  const custom = list.filter((c) => !c.is_default)

  return (
    <>
      <div className="ph"><div><h1>Shelves</h1><p className="muted">Otto puts every link on one shelf. Move links anytime from their details.</p></div></div>
      {cats.isPending ? <Delayed><div className="shelfgrid">{Array.from({ length: 8 }, (_, i) => <Skel key={i} h={132} r={20} />)}</div></Delayed>
        : cats.isError ? <ErrorState error={cats.error} onRetry={() => cats.refetch()} />
        : (
          <>
            {used.length > 0 ? <div className="shelfgrid">{used.map((c) => <ShelfTile key={c.id} c={c} />)}</div>
              : <div className="banner b-info"><Otto pose="sleep" size={48} />No links on your shelves yet. Save one and watch it land here.</div>}
            {empty.length > 0 && (
              <section className="sec">
                <div className="sech"><h2>Empty shelves</h2></div>
                <div className="row wrap" style={{ gap: 8 }}>
                  {empty.map((c) => { const s = shelfLook(c.name); return <span key={c.id} className="chip" style={{ background: s.tint, color: s.ink }}><Icon path={s.icon} size={15} />{s.name}</span> })}
                </div>
              </section>
            )}
            <section className="sec card" style={{ padding: 24 }}>
              <h2 style={{ fontSize: 21 }}>Your own shelves</h2>
              <p className="muted small" style={{ marginBottom: 16 }}>Add a shelf for anything the built-in ones don't cover. You can move links onto it yourself.</p>
              <form onSubmit={add} className="row wrap" style={{ alignItems: 'flex-start' }}>
                <div className="field grow" style={{ minWidth: 220 }}>
                  <label htmlFor="new-shelf" className="sr">New shelf name</label>
                  <input id="new-shelf" className="input" placeholder="New shelf name" maxLength={80} value={name} onChange={(e) => { setName(e.target.value); setErr('') }} aria-invalid={!!err} />
                  {err && <p className="ferr" role="alert"><Icon name="alert" size={18} />{err}</p>}
                </div>
                <button className="btn" disabled={addCategory.isPending}><Icon name="plus" size={18} />Add shelf</button>
              </form>
              {custom.length > 0 && (
                <div style={{ marginTop: 12 }}>
                  {custom.map((c) => (
                    <div key={c.id} className="setrow">
                      <Icon path={shelfLook(c.name).icon} color={shelfLook(c.name).ink} />
                      <span className="grow">{c.name} <span className="muted small">· {c.count} {c.count === 1 ? 'link' : 'links'}</span></span>
                      <button className="btn btn-sm btn-d" onClick={() => setConfirm(c)}><Icon name="trash" size={16} />Remove</button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      {confirm && (
        <>
          <div className="scrim" onClick={() => setConfirm(null)} />
          <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="rm-t" aria-describedby="rm-d">
            <div className="stack" style={{ gap: 14 }}>
              <h2 id="rm-t" style={{ fontSize: 22 }}>Remove the {confirm.name} shelf?</h2>
              <p id="rm-d" className="muted">{confirm.count ? `Its ${confirm.count} ${confirm.count === 1 ? 'link stays' : 'links stay'} saved and go back to the shelf Otto picked.` : 'It has no links, so nothing else changes.'}</p>
              <div className="row" style={{ justifyContent: 'flex-end' }}>
                <button className="btn" autoFocus onClick={() => setConfirm(null)}>Keep it</button>
                <button className="btn btn-d" onClick={() => remove(confirm)}>Remove shelf</button>
              </div>
            </div>
          </div>
        </>
      )}
    </>
  )
}
