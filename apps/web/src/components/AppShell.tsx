import { useEffect, useRef, useState, type FormEvent } from 'react'
import { NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { firstUrl } from '@linkvault/api-client'
import { useCategories, useMe } from '../hooks'
import { shelfLook, shelfPath } from '../lib/cats'
import { flushOutbox, useOnline, useOutbox } from '../lib/offline'
import { prefs } from '../lib/store'
import { Bookmarklet } from './Bookmarklet'
import { Icon, type IconName } from './Icon'
import { LinkDrawer } from './LinkDrawer'
import { Logo, Otto } from './Otto'
import { useSaveDialog } from './SaveDialog'
import { useToast } from './Toasts'
import { ShelfIcon } from './ui'

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))

export function AppShell() {
  const [menu, setMenu] = useState(false)
  const loc = useLocation()
  const openSave = useSaveDialog()
  const online = useOnline()
  const outbox = useOutbox()
  const toast = useToast()
  const qc = useQueryClient()
  const search = useRef<HTMLInputElement>(null)

  useEffect(() => setMenu(false), [loc.pathname])

  // Paste a link anywhere (outside a text field) to save it. Cmd/Ctrl+K or / jumps to search.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isTyping(e.target)) return
      const url = firstUrl(e.clipboardData?.getData('text'))
      if (url) { e.preventDefault(); openSave(url) }
    }
    const onKey = (e: KeyboardEvent) => {
      if (((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !isTyping(e.target))) {
        e.preventDefault(); search.current?.focus()
      }
    }
    window.addEventListener('paste', onPaste)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('paste', onPaste); window.removeEventListener('keydown', onKey) }
  }, [openSave])

  // Send links saved while offline once we're back.
  useEffect(() => {
    if (!online || !outbox.length) return
    flushOutbox().then((n) => {
      if (n) { toast({ text: `Back online. ${n} saved ${n === 1 ? 'link' : 'links'} synced.`, tone: 'ok' }); qc.invalidateQueries() }
    })
  }, [online, outbox.length, toast, qc])

  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      {!online && (
        <div className="banner b-warn offline" role="status">
          <Icon name="wifi" size={18} />You're offline. You can still save links, they'll sync when you reconnect.
        </div>
      )}
      <div className="shell">
        {menu && <div className="scrim-side" onClick={() => setMenu(false)} />}
        <Sidebar open={menu} />
        <div className="main">
          <TopBar searchRef={search} onMenu={() => setMenu(true)} />
          <main id="main" className="content" tabIndex={-1}><Outlet /></main>
        </div>
      </div>
      <TabBar />
      <LinkDrawer />
    </>
  )
}

function NavItem({ to, icon, children, count, end }: { to: string; icon: IconName; children: React.ReactNode; count?: number; end?: boolean }) {
  return (
    <NavLink to={to} end={end} className={({ isActive }) => `nav${isActive ? ' active' : ''}`}>
      <Icon name={icon} size={20} />{children}{count != null && <span className="count">{count}</span>}
    </NavLink>
  )
}

function Sidebar({ open }: { open: boolean }) {
  const cats = useCategories()
  const { pinned } = prefs.use()
  const [all, setAll] = useState(false)
  const list = [...(cats.data ?? [])].sort((a, b) =>
    (pinned.includes(b.name) ? 1 : 0) - (pinned.includes(a.name) ? 1 : 0) || b.count - a.count)
  const shown = all ? list : list.filter((c) => c.count > 0 || pinned.includes(c.name))
  const hiddenN = list.length - shown.length
  const total = cats.data?.reduce((n, c) => n + c.count, 0)

  return (
    <nav className={`side${open ? ' open' : ''}`} aria-label="Main">
      <div style={{ padding: '4px 10px 18px' }}><Logo /></div>
      <NavItem to="/" icon="home" end>Home</NavItem>
      <NavItem to="/all" icon="inbox" count={total}>All links</NavItem>
      <NavItem to="/unread" icon="clock">Not opened yet</NavItem>
      <NavItem to="/videos" icon="video">Videos</NavItem>

      <div className="navhead"><span>Shelves</span><NavLink to="/shelves" className="xs" style={{ fontWeight: 600 }}>Manage</NavLink></div>
      {cats.isPending && <div className="stack" style={{ gap: 8, padding: '0 12px' }}>{[1, 2, 3, 4].map((i) => <div key={i} className="skel" style={{ height: 22 }} />)}</div>}
      {shown.map((c) => {
        const s = shelfLook(c.name)
        return (
          <NavLink key={c.id} to={shelfPath(c.name)} className={({ isActive }) => `nav${isActive ? ' active' : ''}`} title={c.name}>
            <span style={{ width: 28, height: 28, borderRadius: 9, background: s.tint, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><ShelfIcon name={c.name} size={16} /></span>
            <span className="clamp2" style={{ WebkitLineClamp: 1 }}>{s.short}</span>
            <span className="count">{c.count}</span>
          </NavLink>
        )
      })}
      {cats.data && shown.length === 0 && <p className="xs muted" style={{ padding: '0 12px' }}>Shelves fill up as you save links.</p>}
      {hiddenN > 0 && <button className="nav xs" onClick={() => setAll(true)} style={{ color: 'var(--ink3)' }}><Icon name="chevd" size={16} />Show {hiddenN} empty {hiddenN === 1 ? 'shelf' : 'shelves'}</button>}
      {all && <button className="nav xs" onClick={() => setAll(false)} style={{ color: 'var(--ink3)' }}><Icon name="up" size={16} />Hide empty shelves</button>}

      <div style={{ marginTop: 'auto', paddingTop: 20 }}>
        <div className="card stack" style={{ padding: 16, gap: 10, marginBottom: 10, boxShadow: 'none', border: '1.5px solid var(--line)' }}>
          <div className="row" style={{ gap: 8 }}><Otto pose="wave" size={36} /><b className="small">Save from any site</b></div>
          <p className="xs muted">Drag this to your bookmarks bar, then click it on any page.</p>
          <Bookmarklet label="Save to LinkVault" />
        </div>
        <NavItem to="/settings" icon="settings">Settings</NavItem>
      </div>
    </nav>
  )
}

function TopBar({ searchRef, onMenu }: { searchRef: React.RefObject<HTMLInputElement | null>; onMenu: () => void }) {
  const nav = useNavigate()
  const loc = useLocation()
  const [sp] = useSearchParams()
  const onSearch = loc.pathname === '/search'
  const [q, setQ] = useState(onSearch ? sp.get('q') ?? '' : '')
  const openSave = useSaveDialog()
  const me = useMe()
  const mac = /Mac|iPhone|iPad/.test(navigator.platform)

  useEffect(() => { if (!onSearch) setQ('') }, [onSearch])
  // Live results while typing on the search page.
  useEffect(() => {
    if (!onSearch || q === (sp.get('q') ?? '')) return
    const t = setTimeout(() => { const n = new URLSearchParams(sp); if (q) n.set('q', q); else n.delete('q'); nav(`/search?${n}`, { replace: true }) }, 250)
    return () => clearTimeout(t)
  }, [q, onSearch, sp, nav])

  const submit = (e: FormEvent) => { e.preventDefault(); nav(`/search?q=${encodeURIComponent(q.trim())}`) }

  return (
    <header className="top">
      <button className="btn btn-q btn-ic menubtn" aria-label="Open menu" onClick={onMenu}><Icon name="menu" size={22} /></button>
      <form className="searchbox" role="search" onSubmit={submit}>
        <Icon name="search" size={20} />
        <label htmlFor="global-search" className="sr">Search your links</label>
        <input id="global-search" ref={searchRef} className="input" type="search" placeholder="Search titles, summaries, notes, tags…"
          value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => { if (!onSearch && !q) nav('/search') }} autoComplete="off" />
        <span className="kbd" aria-hidden>{mac ? '⌘' : 'Ctrl'} K</span>
      </form>
      <span className="grow spacer" />
      <button className="btn btn-p" onClick={() => openSave()}><Icon name="plus" size={20} /><span className="savebtn-label">Save link</span></button>
      <NavLink to="/settings" className="avatar" aria-label="Account and settings" title={me.data?.email}>
        {(me.data?.email?.[0] ?? '·').toUpperCase()}
      </NavLink>
    </header>
  )
}

function Tab({ to, icon, label, end }: { to: string; icon: IconName; label: string; end?: boolean }) {
  return <NavLink to={to} end={end} className={({ isActive }) => `tab${isActive ? ' active' : ''}`}><Icon name={icon} size={22} />{label}</NavLink>
}

function TabBar() {
  const openSave = useSaveDialog()
  return (
    <nav className="tabbar" aria-label="Quick">
      <Tab to="/" icon="home" label="Home" end />
      <Tab to="/shelves" icon="shelves" label="Shelves" />
      <button className="tab tab-save" aria-label="Save link" onClick={() => openSave()}><Icon name="plus" size={26} sw={2.4} /></button>
      <Tab to="/search" icon="search" label="Search" />
      <Tab to="/settings" icon="settings" label="Settings" />
    </nav>
  )
}
