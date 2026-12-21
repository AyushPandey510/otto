import { useState } from 'react'
import { Link as RLink } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import type { Link } from '@linkvault/api-client'
import { api } from '../api'
import { AccountSection, DangerZone, SessionsSection } from '../components/AccountSettings'
import { Bookmarklet } from '../components/Bookmarklet'
import { Icon } from '../components/Icon'
import { Otto } from '../components/Otto'
import { useToast } from '../components/Toasts'
import { Switch } from '../components/ui'
import { firstUrlAll } from '../lib/urls'
import { parseTime } from '../lib/format'
import { prefs } from '../lib/store'
import { useMe, useSetName } from '../hooks'
import { useEffect } from 'react'

export default function SettingsPage() {
  const p = prefs.use()

  return (
    <>
      <div className="ph"><div><h1>Settings</h1><p className="muted">Make LinkVault feel like yours.</p></div></div>
      <div className="stack" style={{ gap: 20, maxWidth: 760 }}>
        <ProfileCard />
        <section className="card" style={{ padding: '8px 24px' }} aria-labelledby="s-look">
          <h2 id="s-look" style={{ fontSize: 20, padding: '16px 0 4px' }}>Look and feel</h2>
          <div className="setrow">
            <div className="grow"><b>Calm mode</b><p className="small muted">Hides Otto and turns off animations. For when you just want your links.</p></div>
            <Switch label="Calm mode" checked={p.calm} onChange={(v) => prefs.set({ calm: v })} />
          </div>
          <div className="setrow">
            <div className="grow"><b>Bigger text</b><p className="small muted">Makes everything about 12% larger.</p></div>
            <Switch label="Bigger text" checked={p.big} onChange={(v) => prefs.set({ big: v })} />
          </div>
          <div className="setrow">
            <div className="grow"><b>Show links as</b></div>
            <div className="row" style={{ gap: 6 }}>
              {(['grid', 'list'] as const).map((v) => <button key={v} className="fchip" aria-pressed={p.view === v} onClick={() => prefs.set({ view: v })}><Icon name={v} size={16} />{v === 'grid' ? 'Cards' : 'List'}</button>)}
            </div>
          </div>
        </section>

        <section className="card stack" style={{ padding: 24, gap: 14 }} aria-labelledby="s-save">
          <h2 id="s-save" style={{ fontSize: 20 }}>Ways to save</h2>
          <div className="row wrap" style={{ alignItems: 'flex-start', gap: 16 }}>
            <div className="grow" style={{ minWidth: 240 }}><b>Bookmarklet</b><p className="small muted">Drag the button to your bookmarks bar. Click it on any page to save it without leaving that page.</p></div>
            <Bookmarklet />
          </div>
          <div><b>Phone</b><p className="small muted">Open LinkVault in Chrome on Android and choose <b>Add to Home screen</b>. LinkVault then shows up in the Share menu of every app.</p></div>
        </section>

        <section className="card row wrap" style={{ padding: 24, gap: 16 }} aria-labelledby="s-rules">
          <div className="grow" style={{ minWidth: 240 }}>
            <h2 id="s-rules" style={{ fontSize: 20 }}>Filing rules</h2>
            <p className="small muted">Send links from a site, or about a word, to the shelf you want. Otto also learns these when you move links.</p>
          </div>
          <RLink className="btn" to="/settings/rules"><Icon name="sliders" size={18} />Manage filing rules</RLink>
        </section>

        <ImportExport />

        <AccountSection />
        <SessionsSection />
        <DangerZone />
        <p className="xs muted row" style={{ gap: 8 }}><Otto pose="sleep" size={28} />LinkVault web · early version</p>
      </div>
    </>
  )
}

async function fetchAll(): Promise<Link[]> {
  const all: Link[] = []
  let cursor: number | null = null
  do {
    const page = await api.listLinks({ cursor, limit: 100 })
    all.push(...page.items)
    cursor = page.next_cursor
  } while (cursor)
  return all
}

function download(name: string, body: string, type: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([body], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function ImportExport() {
  const toast = useToast()
  const qc = useQueryClient()
  const [text, setText] = useState('')
  const [prog, setProg] = useState<{ done: number; total: number; failed: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const urls = firstUrlAll(text)

  async function runImport() {
    setProg({ done: 0, total: urls.length, failed: 0 })
    let failed = 0
    for (let i = 0; i < urls.length; i++) {
      try { await api.saveLink(urls[i], { source: 'import' }) } catch { failed++ }
      setProg({ done: i + 1, total: urls.length, failed })
    }
    qc.invalidateQueries()
    toast({ text: `Imported ${urls.length - failed} of ${urls.length} links. Otto is reading them now.`, tone: failed ? 'err' : 'ok' })
    setText('')
  }

  async function exportAs(kind: 'json' | 'html') {
    setBusy(true)
    try {
      const links = await fetchAll()
      const stamp = new Date().toISOString().slice(0, 10)
      if (kind === 'json') download(`linkvault-${stamp}.json`, JSON.stringify(links, null, 2), 'application/json')
      else {
        // Netscape bookmark format: imports into Chrome, Firefox, Safari and most read-later apps.
        const byShelf = new Map<string, Link[]>()
        for (const l of links) { const k = l.category ?? 'Unsorted'; byShelf.set(k, [...(byShelf.get(k) ?? []), l]) }
        const body = [...byShelf].map(([shelf, ls]) => `<DT><H3>${esc(shelf)}</H3>\n<DL><p>\n${ls.map((l) =>
          `<DT><A HREF="${esc(l.url)}" ADD_DATE="${Math.floor(parseTime(l.created_at).getTime() / 1000) || ''}" TAGS="${esc(l.tags.join(','))}">${esc(l.title || l.url)}</A>${l.summary ? `\n<DD>${esc(l.summary)}` : ''}`).join('\n')}\n</DL><p>`).join('\n')
        download(`linkvault-${stamp}.html`, `<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">\n<TITLE>LinkVault</TITLE>\n<H1>LinkVault</H1>\n<DL><p>\n${body}\n</DL><p>\n`, 'text/html')
      }
      toast({ text: `Exported ${links.length} links.`, tone: 'ok' })
    } catch (e) { toast({ text: `Export failed: ${(e as Error).message}`, tone: 'err' }) }
    finally { setBusy(false) }
  }

  return (
    <section className="card stack" style={{ padding: 24, gap: 14 }} aria-labelledby="s-io">
      <h2 id="s-io" style={{ fontSize: 20 }}>Bring links in, take them out</h2>
      <div className="field">
        <label htmlFor="imp">Import links</label>
        <textarea id="imp" className="input" placeholder="Paste links here, one per line. You can paste a whole list or a bookmarks file's text." value={text} onChange={(e) => setText(e.target.value)} disabled={!!prog && prog.done < prog.total} />
        <div className="row">
          <span className="hint grow">{urls.length ? `${urls.length} ${urls.length === 1 ? 'link' : 'links'} found` : 'Otto reads and shelves each one.'}</span>
          {prog && prog.done < prog.total && <span className="small" aria-live="polite">Saving {prog.done} of {prog.total}…</span>}
          <button className="btn" disabled={!urls.length || (!!prog && prog.done < prog.total)} onClick={runImport}><Icon name="down" size={18} />Import {urls.length || ''}</button>
        </div>
      </div>
      <div className="row wrap" style={{ borderTop: '1px solid var(--line2)', paddingTop: 16 }}>
        <div className="grow" style={{ minWidth: 220 }}><b>Export everything</b><p className="small muted">Your links are yours. Take them anywhere.</p></div>
        <button className="btn" disabled={busy} onClick={() => exportAs('html')}><Icon name="up" size={18} />Bookmarks file</button>
        <button className="btn" disabled={busy} onClick={() => exportAs('json')}><Icon name="up" size={18} />JSON</button>
      </div>
    </section>
  )
}

function ProfileCard() {
  const me = useMe()
  const setName = useSetName()
  const toast = useToast()
  const [v, setV] = useState('')
  useEffect(() => setV(me.data?.name ?? ''), [me.data?.name])
  const save = () => {
    if (v.trim() === (me.data?.name ?? '')) return
    setName.mutate(v.trim() || null, {
      onSuccess: (m) => toast({ text: m.name ? `Otto will call you ${m.name}.` : 'Name removed.', tone: 'ok' }),
      onError: (e) => toast({ text: `Couldn't save it: ${(e as Error).message}`, tone: 'err' }),
    })
  }
  return (
    <section className="card row wrap" style={{ padding: 24, gap: 18, alignItems: 'center' }} aria-labelledby="s-you">
      <Otto pose="wave" size={72} />
      <div className="grow stack" style={{ gap: 8, minWidth: 240 }}>
        <h2 id="s-you" style={{ fontSize: 20 }}>Your name</h2>
        <div className="row" style={{ gap: 8 }}>
          <input className="input grow" style={{ height: 44 }} maxLength={50} placeholder="What should Otto call you?" aria-labelledby="s-you"
            value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
          <button className="btn" disabled={setName.isPending || v.trim() === (me.data?.name ?? '')} onClick={save}>Save</button>
        </div>
        <p className="xs muted">Otto greets you with it, and it shows as "Collected by …" on collections you make public. Your email never does.</p>
      </div>
    </section>
  )
}
