import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ApiError, type Link } from '@linkvault/api-client'
import { useLinkMutations } from '../hooks'
import { ageMs, isValidUrl, normalizeUrl, timeAgo } from '../lib/format'
import { queueSave, useOnline } from '../lib/offline'
import { Icon } from './Icon'
import { Otto } from './Otto'
import { useToast } from './Toasts'
import { useOpenLink } from './LinkCard'

type OpenSave = (prefill?: string) => void
const Ctx = createContext<OpenSave>(() => {})
export const useSaveDialog = () => useContext(Ctx)

/** Save a URL and tell the user what happened, including "you already saved this". */
export function useSaveUrl() {
  const { save } = useLinkMutations()
  const toast = useToast()
  const openLink = useOpenLink()
  const online = useOnline()
  return async (url: string, note?: string | null): Promise<Link | null> => {
    if (!online) {
      queueSave(url, note)
      toast({ text: "You're offline. Saved on this device, it will sync when you're back.", tone: 'ok' })
      return null
    }
    let link: Link
    try { link = await save.mutateAsync({ url, note }) } catch (e) {
      if (e instanceof ApiError) throw e
      queueSave(url, note) // no answer at all, even though the device says it's online
      toast({ text: "Can't reach LinkVault. Saved on this device, it will sync later.", tone: 'ok' })
      return null
    }
    if (ageMs(link.created_at) > 15000) {
      toast({ text: `Already in your vault, saved ${timeAgo(link.created_at)}.`, action: { label: 'Show me', run: () => openLink(link.id) } })
    } else {
      toast({ text: 'Saved. Otto is reading it now.', tone: 'ok', action: { label: 'View', run: () => openLink(link.id) } })
    }
    return link
  }
}

export function SaveDialogProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<null | { prefill: string }>(null)
  return (
    <Ctx.Provider value={(prefill = '') => setOpen({ prefill })}>
      {children}
      {open && <SaveDialog prefill={open.prefill} onClose={() => setOpen(null)} />}
    </Ctx.Provider>
  )
}

function SaveDialog({ prefill, onClose }: { prefill: string; onClose: () => void }) {
  const [url, setUrl] = useState(prefill)
  const [note, setNote] = useState('')
  const [showNote, setShowNote] = useState(false)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const saveUrl = useSaveUrl()

  useEffect(() => {
    input.current?.focus()
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])

  async function submit(e: FormEvent) {
    e.preventDefault()
    const u = normalizeUrl(url)
    if (!u) return setErr('Paste a link to save, like https://example.com/article')
    if (!isValidUrl(u)) return setErr("That doesn't look like a web link. Check it starts with https:// and has a domain, like example.com")
    setErr(''); setBusy(true)
    try { await saveUrl(u, note.trim() || null); onClose() }
    catch (ex) { setErr(ex instanceof ApiError ? `Couldn't save: ${ex.message}` : "Couldn't reach LinkVault. Check your connection and try again.") }
    finally { setBusy(false) }
  }

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="save-title">
        <form onSubmit={submit} className="stack" style={{ gap: 16 }}>
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <Otto pose="pebble" size={64} />
            <div className="grow">
              <h2 id="save-title" style={{ fontSize: 24 }}>Save a link</h2>
              <p className="muted small">Otto will read it, pick a shelf and write a short summary.</p>
            </div>
            <button type="button" className="btn btn-q btn-ic btn-sm" aria-label="Close" onClick={onClose}><Icon name="close" size={18} /></button>
          </div>
          <div className="field">
            <label htmlFor="save-url">Link</label>
            <input id="save-url" ref={input} className="input" inputMode="url" autoComplete="off" placeholder="https://…"
              value={url} onChange={(e) => { setUrl(e.target.value); setErr('') }} aria-invalid={!!err} aria-describedby={err ? 'save-err' : undefined} />
            {err && <p id="save-err" className="ferr"><Icon name="alert" size={18} />{err}</p>}
          </div>
          {showNote ? (
            <div className="field">
              <label htmlFor="save-note">Note <span className="muted" style={{ fontWeight: 500 }}>(optional)</span></label>
              <textarea id="save-note" className="input" placeholder="Why are you saving this?" value={note} onChange={(e) => setNote(e.target.value)} maxLength={5000} />
            </div>
          ) : (
            <button type="button" className="btn btn-q btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => setShowNote(true)}><Icon name="note" size={16} />Add a note</button>
          )}
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <span className="hint grow">Tip: paste a link anywhere in LinkVault to save it.</span>
            <button type="button" className="btn" onClick={onClose}>Cancel</button>
            <button className="btn btn-p" disabled={busy}>{busy ? 'Saving…' : 'Save link'}</button>
          </div>
        </form>
      </div>
    </>
  )
}
