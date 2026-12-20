import { useState, type FormEvent } from 'react'
import type { Category } from '@linkvault/api-client'

interface Props {
  categories: Category[]
  selected: string | null
  onSelect: (name: string | null) => void
  onAdd: (name: string) => Promise<unknown>
}

export default function Sidebar({ categories, selected, onSelect, onAdd }: Props) {
  const [name, setName] = useState('')
  const total = categories.reduce((n, c) => n + c.count, 0)
  const visible = categories.filter((c) => c.count > 0 || !c.is_default)
  const origin = window.location.origin
  const bookmarklet =
    `javascript:(()=>{window.open('${origin}/save?source=bookmarklet&url='+encodeURIComponent(location.href)` +
    `+'&title='+encodeURIComponent(document.title),'linkvault','width=440,height=560')})()`

  async function add(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    try { await onAdd(name.trim()); setName('') } catch (err) { alert((err as Error).message) }
  }

  return (
    <aside>
      <h3>Categories</h3>
      <button className={`cat${selected === null ? ' on' : ''}`} onClick={() => onSelect(null)}>
        All links <small>{total}</small>
      </button>
      {visible.map((c) => (
        <button key={c.id} className={`cat${selected === c.name ? ' on' : ''}`} onClick={() => onSelect(c.name)}>
          {c.name} <small>{c.count}</small>
        </button>
      ))}
      <form onSubmit={add}><input placeholder="+ New category" value={name} onChange={(e) => setName(e.target.value)} /></form>
      <h3>Save from anywhere</h3>
      <div className="tip">
        <div>Drag to your bookmarks bar:</div>
        {/* React blocks javascript: URLs in href, so the bookmarklet is set on the DOM node directly. */}
        <a className="bm" ref={(el) => { el?.setAttribute('href', bookmarklet) }} onClick={(e) => e.preventDefault()}>
          + Save to LinkVault
        </a>
        <div>On your phone, install the LinkVault app and use the Share menu.</div>
      </div>
    </aside>
  )
}
