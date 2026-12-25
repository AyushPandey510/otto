// Holds the session and makes every API call. Web pages and content scripts never see the token.
import { API, SITE } from './config.js'

// chrome.storage.local is readable by content scripts unless we say otherwise.
const locked = chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })

const MAX_LINKS = 20
const PENDING_MS = 10 * 60 * 1000

// ---------------------------------------------------------------- session
// auth = { token, email, from: 'site' | 'password' }. A 'site' session is the web app's own one, so
// it follows the web app; a 'password' session was opened by the popup and is ours to end.

async function getAuth() {
  await locked
  return (await chrome.storage.local.get('auth')).auth ?? null
}

async function setAuth(auth) {
  await locked
  await chrome.storage.local.set({ auth, paused: false })
  await savePending()
}

async function forget(token) {
  if ((await getAuth())?.token === token) await chrome.storage.local.remove('auth')
}

class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status }
}

async function call(path, { method = 'GET', body, token } = {}) {
  const headers = { Accept: 'application/json' }
  if (body) headers['Content-Type'] = 'application/json'
  if (token) headers.Authorization = `Bearer ${token}`
  let res
  try {
    res = await fetch(API + path, { method, headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000) })
  } catch {
    throw new ApiError(0, "Can't reach LinkVault. Check your connection and try again.")
  }
  const data = res.status === 204 ? null : await res.json().catch(() => ({}))
  if (!res.ok) {
    const d = data?.detail
    throw new ApiError(res.status, res.status === 429 ? 'Too many tries. Wait a minute and try again.'
      : typeof d === 'string' ? d : Array.isArray(d) ? d.map((x) => x.msg).join('; ') : `LinkVault had a problem (${res.status}).`)
  }
  return { data, now: Date.parse(res.headers.get('date') ?? '') || Date.now() }
}

async function authed(path, opts = {}) {
  const auth = await getAuth()
  if (!auth) throw new ApiError(401, 'Sign in to save links.')
  try {
    return await call(path, { ...opts, token: auth.token })
  } catch (e) {
    if (e.status === 401) {
      await forget(auth.token)
      throw new ApiError(401, 'You were signed out. Sign in again to save links.')
    }
    throw e
  }
}

async function signIn(email, password) {
  const { data } = await call('/api/auth/login', { method: 'POST', body: { email, password, label: 'Browser extension' } })
  await setAuth({ token: data.token, email: data.email, from: 'password' })
}

async function signOut() {
  const auth = await getAuth()
  await chrome.storage.local.remove('auth')
  await chrome.storage.local.set({ paused: true }) // don't pick the web app's session straight back up
  if (auth?.from === 'password') await call('/api/auth/logout', { method: 'POST', token: auth.token }).catch(() => {})
}

/** connect.js reports the web app's session: on load, and whenever someone logs in or out there. */
async function siteToken(token, previous) {
  const auth = await getAuth()
  if (auth?.from === 'password' || auth?.token === token) return
  if (!token) { if (previous) await forget(previous); return }
  if ((await chrome.storage.local.get('paused')).paused) return
  const { data } = await call('/api/me', { token })
  await setAuth({ token, email: data.email, from: 'site' })
}

// ---------------------------------------------------------------- saving

const brief = (l) => ({ id: l.id, url: l.url, status: l.status, title: l.title, category: l.category })

function webUrls(urls) {
  const ok = urls.filter((u) => { try { return /^https?:$/.test(new URL(u).protocol) } catch { return false } })
  return [...new Set(ok)].slice(0, MAX_LINKS)
}

/** Saves the links. When signed out, keeps them and saves them right after the next sign-in. */
async function save(urls) {
  urls = webUrls(urls)
  if (!urls.length) return { ok: false, error: "This page can't be saved. Only web pages can." }
  const links = []
  try {
    for (const url of urls) {
      const { data, now } = await authed('/api/links', { method: 'POST', body: { url, source: 'extension' } })
      links.push({ ...brief(data), already: now - Date.parse(data.created_at) > 15000 })
    }
  } catch (e) {
    if (e.status === 401) await chrome.storage.session.set({ pending: { urls: urls.slice(links.length), at: Date.now() } })
    const some = links.length ? `Saved ${links.length} of ${urls.length}. ` : ''
    return { ok: false, signedOut: e.status === 401, error: some + e.message }
  }
  badge()
  return { ok: true, links }
}

async function savePending() {
  const { pending } = await chrome.storage.session.get('pending')
  if (!pending) return
  await chrome.storage.session.remove('pending')
  if (Date.now() - pending.at > PENDING_MS) return
  const result = await save(pending.urls)
  await chrome.storage.session.set({ afterSignIn: { result, at: Date.now() } })
}

async function badge() {
  await chrome.action.setBadgeBackgroundColor({ color: '#FF8A5B' })
  await chrome.action.setBadgeText({ text: '✓' })
  setTimeout(() => chrome.action.setBadgeText({ text: '' }), 2500)
}

const openSignIn = () => chrome.tabs.create({ url: chrome.runtime.getURL('popup.html?signin') })

// Right-click menu and shortcut: the page shows the result in a small note. Some pages (PDFs, tabs
// opened before the extension was installed) have no content script; the icon's tick covers those.
async function saveFromTab(tab, url) {
  const note = (msg) => tab?.id >= 0 && chrome.tabs.sendMessage(tab.id, msg, { frameId: 0 }).catch(() => {})
  note({ type: 'saving' })
  const result = await save([url])
  if (result.signedOut) await openSignIn()
  note({ type: 'result', result })
}

// ---------------------------------------------------------------- events

chrome.runtime.onInstalled.addListener(({ reason }) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'link', title: 'Save link to LinkVault', contexts: ['link'] })
    chrome.contextMenus.create({ id: 'page', title: 'Save this page to LinkVault', contexts: ['page', 'selection'] })
  })
  if (reason === 'install') openSignIn()
})

chrome.contextMenus.onClicked.addListener((info, tab) => {
  void saveFromTab(tab, info.menuItemId === 'link' ? info.linkUrl : tab?.url || info.pageUrl)
})

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'save-page') void saveFromTab(tab, tab?.url ?? '')
})

// What any page's content script may ask for, and what only our own popup may.
const fromPages = {
  save: ({ urls }) => save(Array.isArray(urls) ? urls.filter((u) => typeof u === 'string') : []),
  link: async ({ id }) => ({ ok: true, link: brief((await authed(`/api/links/${Number(id)}`)).data) }),
  openSignIn: async () => { await openSignIn(); return { ok: true } },
}
const fromPopup = {
  state: async () => {
    const auth = await getAuth()
    const { afterSignIn } = await chrome.storage.session.get('afterSignIn')
    const fresh = afterSignIn && Date.now() - afterSignIn.at < 60_000
    return { ok: true, email: auth?.email ?? null, afterSignIn: fresh ? afterSignIn.result : null }
  },
  signIn: async ({ email, password }) => { await signIn(email, password); return { ok: true } },
  signOut: async () => { await signOut(); return { ok: true } },
  useSite: async () => {
    await locked
    await chrome.storage.local.set({ paused: false })
    await chrome.tabs.create({ url: SITE })
    return { ok: true }
  },
  undo: async ({ id }) => { await authed(`/api/links/${Number(id)}`, { method: 'DELETE' }); return { ok: true } },
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return
  const own = sender.url?.startsWith(chrome.runtime.getURL(''))
  let run = Object.hasOwn(fromPages, msg?.type) ? fromPages[msg.type]
    : own && Object.hasOwn(fromPopup, msg?.type) ? fromPopup[msg.type] : null
  if (msg?.type === 'siteToken' && sender.origin === SITE) {
    run = async () => { await siteToken(msg.token, msg.previous); return { ok: true } }
  }
  if (!run) return
  run(msg).then(reply, (e) => reply({ ok: false, signedOut: e.status === 401, error: e.message }))
  return true // the reply comes later
})
