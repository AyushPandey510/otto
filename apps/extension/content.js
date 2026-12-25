// Select a link, or text containing one, and a Save button appears beside it.
(() => {
  const MAX_LINKS = 20
  const TLDS = 'com|org|net|io|dev|app|ai|co|in|edu|gov|info|me|tv|blog|tech|cloud|xyz|uk|us|eu|de|fr|jp|ca|au|news|shop|site|online|design|page|so|gg|ly'
  const BARE = new RegExp(`^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.)+(?:${TLDS})(?:[:/?#]\\S*)?$`, 'i')

  // ---------------------------------------------------------------- finding links in a selection

  function trimUrl(u) {
    u = u.replace(/[.,;:!?'"”’»\]}>*]+$/, '')
    // "(see https://x.com/a)" but keep "https://en.wikipedia.org/wiki/Go_(game)"
    while (u.endsWith(')') && u.split(')').length > u.split('(').length) u = u.slice(0, -1).replace(/[.,;:!?]+$/, '')
    return u
  }

  function web(href) {
    try {
      const u = new URL(href, document.baseURI)
      return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : null
    } catch { return null }
  }

  /** Does the selection cover some of this link's text (or its image), not just touch its edge? */
  function covers(range, a) {
    const part = document.createRange()
    part.selectNodeContents(a)
    if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) part.setStart(range.startContainer, range.startOffset)
    if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset)
    if (part.collapsed) return false
    return !!part.toString().trim() || [...a.querySelectorAll('img, svg')].some((i) => part.intersectsNode(i))
  }

  function linksIn(sel) {
    const range = sel.getRangeAt(0)
    const root = range.commonAncestorContainer
    const el = root.nodeType === Node.ELEMENT_NODE ? root : root.parentElement
    if (!el) return []
    const found = new Set()
    const inside = el.closest('a[href]')
    const anchors = inside ? [inside] : el.querySelectorAll('a[href]')
    for (const a of anchors) {
      if (found.size >= MAX_LINKS) break
      // A same-page jump ("#section") isn't a link worth offering.
      if (a.getAttribute('href').startsWith('#') || !range.intersectsNode(a) || !covers(range, a)) continue
      const u = web(a.href.baseVal ?? a.href)
      if (u) found.add(u)
    }
    if (found.size) return [...found]
    // No real links: look for addresses written as plain text.
    const text = sel.toString().trim().slice(0, 20000)
    if (BARE.test(text)) { const u = web(`https://${trimUrl(text)}`); return u ? [u] : [] }
    for (const m of text.matchAll(/(?:https?:\/\/|\bwww\.)[^\s<>"]+/gi)) {
      if (found.size >= MAX_LINKS) break
      const u = web(/^www\./i.test(m[0]) ? `https://${trimUrl(m[0])}` : trimUrl(m[0]))
      if (u) found.add(u)
    }
    return [...found]
  }

  const MARKS = {
    save: 'M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z',
    done: 'M5 12.5l4.5 4.5L19 7.5',
    error: 'M12 6v7M12 17v.5',
  }

  // ---------------------------------------------------------------- the button
  // Lives in a closed shadow root so the page's styles can't change it and its scripts can't press it.

  let host, btn, mark, label, urls = [], state = 'idle', hideTimer, job = 0

  function build() {
    host = document.createElement('linkvault-save')
    const root = host.attachShadow({ mode: 'closed' })
    const css = new CSSStyleSheet()
    css.replaceSync(`
      button { all: initial; box-sizing: border-box; display: inline-flex; align-items: center; gap: 7px; height: 34px; max-width: 420px;
        padding: 0 14px 0 10px; border-radius: 17px; background: #FF8A5B; color: #1A2236; cursor: pointer; user-select: none;
        font: 600 13.5px/1 Figtree, system-ui, -apple-system, "Segoe UI", sans-serif; white-space: nowrap;
        box-shadow: 0 0 0 1.5px #fff, 0 4px 14px rgba(26, 34, 54, .28); animation: in .14s ease-out }
      button:hover { background: #FF9C73 }
      button:focus-visible { outline: 3px solid #167585; outline-offset: 2px }
      button[data-state=done] { background: #DDF3E8 }
      button[data-state=error] { background: #FFE1DD }
      button[data-state=busy] svg { animation: bob .7s ease-in-out infinite alternate }
      svg { width: 18px; height: 18px; flex: none; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round }
      span { overflow: hidden; text-overflow: ellipsis; line-height: 1.4 }
      @keyframes in { from { opacity: 0; transform: translateY(4px) } }
      @keyframes bob { to { transform: translateY(-2px) } }
      @media (prefers-reduced-motion: reduce) { button, svg { animation: none !important } }`)
    root.adoptedStyleSheets = [css]
    btn = document.createElement('button')
    btn.type = 'button'
    // Drawn here rather than loaded: many sites' security rules block images they don't know.
    const NS = 'http://www.w3.org/2000/svg'
    const icon = document.createElementNS(NS, 'svg')
    icon.setAttribute('viewBox', '0 0 24 24')
    icon.setAttribute('aria-hidden', 'true')
    mark = document.createElementNS(NS, 'path')
    icon.append(mark)
    label = document.createElement('span')
    label.setAttribute('role', 'status')
    btn.append(icon, label)
    root.append(btn)
    // Pressing the button must not clear the selection.
    btn.addEventListener('mousedown', (e) => e.preventDefault())
    btn.addEventListener('click', (e) => { if (e.isTrusted) void press() })
  }

  function place(at) {
    const s = { all: 'initial', position: 'fixed', 'z-index': '2147483647', display: 'block', ...at }
    for (const [k, v] of Object.entries(s)) host.style.setProperty(k, v, 'important')
  }

  function show(text, next) {
    if (!host) build()
    clearTimeout(hideTimer)
    state = next
    btn.dataset.state = next
    mark.setAttribute('d', MARKS[next] ?? MARKS.save)
    label.textContent = text
    btn.title = next === 'idle' ? urls.join('\n') : text
    if (!host.isConnected) {
      place({ left: '0', top: '0' }) // laid out before beside() measures it, whatever the page's styles say
      document.documentElement.append(host)
    }
  }

  function hide() {
    clearTimeout(hideTimer)
    state = 'idle'
    job++
    host?.remove()
  }

  function hideIn(ms) { clearTimeout(hideTimer); hideTimer = setTimeout(hide, ms) }

  /** Right after the end of the selection, or under it when there's no room; always on screen. */
  function beside(sel) {
    const rects = [...sel.getRangeAt(0).getClientRects()].filter((r) => r.width > 0 && r.height > 0)
    const end = rects.at(-1) ?? sel.getRangeAt(0).getBoundingClientRect()
    const { width, height } = btn.getBoundingClientRect()
    const vw = document.documentElement.clientWidth || innerWidth
    let x = end.right + 8, y = end.top + end.height / 2 - height / 2
    if (x + width > vw - 8) { x = Math.min(end.right, vw - 8) - width; y = end.bottom + 8 }
    place({ left: `${Math.max(8, x)}px`, top: `${Math.min(Math.max(8, y), innerHeight - height - 8)}px` })
  }

  function offer() {
    if (state !== 'idle') return
    const sel = getSelection()
    const editing = document.activeElement?.closest?.('input, textarea') // typing, not reading
    urls = sel && !sel.isCollapsed && sel.rangeCount && !editing ? linksIn(sel) : []
    if (!urls.length) return hide()
    show(urls.length === 1 ? 'Save' : `Save ${urls.length} links`, 'idle')
    beside(sel)
  }

  // ---------------------------------------------------------------- saving

  async function ask(msg) {
    try {
      return await chrome.runtime.sendMessage(msg)
    } catch {
      return { ok: false, error: 'LinkVault was updated. Reload this page to save.' }
    }
  }

  async function press() {
    if (state === 'signin') { hide(); void ask({ type: 'openSignIn' }); return }
    if (state !== 'idle') { hide(); return }
    show('Saving…', 'busy')
    await report(ask({ type: 'save', urls }))
  }

  async function report(pending) {
    const mine = ++job
    const r = await pending
    if (mine !== job) return
    if (!r?.ok) {
      if (r?.signedOut) show('Sign in to save', 'signin')
      else show(r?.error ?? "Couldn't save. Try again.", 'error')
      return hideIn(8000)
    }
    const [link] = r.links
    if (r.links.length > 1) { show(`Saved ${r.links.length} links`, 'done'); return hideIn(3000) }
    const word = link.already ? 'Already saved' : 'Saved'
    show(shelved(word, link), 'done')
    // Sorting takes a moment; name the shelf once it's known.
    let l = link
    for (let i = 0; i < 6 && /pending|processing/.test(l.status); i++) {
      await new Promise((ok) => setTimeout(ok, 1000))
      if (mine !== job) return
      const next = await ask({ type: 'link', id: link.id })
      if (!next?.ok || mine !== job) break
      l = next.link
    }
    if (mine !== job) return
    show(shelved(word, l), 'done')
    hideIn(3000)
  }

  const shelved = (word, l) => (l.status === 'ready' && l.category ? `${word} in ${l.category}` : word)

  // ---------------------------------------------------------------- events

  let timer
  const soon = (ms) => { clearTimeout(timer); timer = setTimeout(offer, ms) }
  let dragging = false
  addEventListener('mousedown', (e) => {
    if (host && e.composedPath().includes(host)) return
    dragging = true
    if (state !== 'busy') hide()
  }, true)
  addEventListener('mouseup', (e) => {
    dragging = false
    if (host && e.composedPath().includes(host)) return
    soon(10)
  }, true)
  // Dragging can end outside the window; and links can be selected with the keyboard.
  addEventListener('dragend', () => { dragging = false }, true)
  document.addEventListener('selectionchange', () => { if (!dragging && state === 'idle') soon(250) })
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && host?.isConnected) hide() }, true)
  addEventListener('scroll', () => { if (state === 'idle' && host?.isConnected) { const s = getSelection(); if (s?.rangeCount && !s.isCollapsed) beside(s) } }, { capture: true, passive: true })

  // Right-click menu and keyboard shortcut report here, in the top right corner.
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type !== 'saving' && msg.type !== 'result') return
    if (msg.type === 'saving') { job++; show('Saving…', 'busy') } else void report(Promise.resolve(msg.result))
    place({ right: '16px', top: '16px' })
  })
})()
