// The toolbar popup: opening it saves the page you're on. The same file opens in a tab (?signin) for
// signing in, where it saves nothing by itself.
import { SITE } from './config.js'

const $ = (id) => document.getElementById(id)
const inTab = location.search === '?signin'
const ask = (type, extra) => chrome.runtime.sendMessage({ type, ...extra })
document.body.classList.toggle('tab', inTab)
$('open').href = SITE

function view(name, email) {
  for (const id of ['saving', 'login', 'ready']) $(id).hidden = id !== name
  $('foot').hidden = !email
  $('email').textContent = email ?? ''
}

function savedLine(r) {
  if (!r) return ''
  if (!r.ok) return r.error
  return r.links.length > 1 ? `Saved the ${r.links.length} links you picked.` : `Saved ${r.links[0].title || r.links[0].url}.`
}

async function start() {
  const { email, afterSignIn } = await ask('state')
  if (!email) return view('login')
  if (inTab) {
    $('r-saved').textContent = savedLine(afterSignIn)
    const cmd = (await chrome.commands.getAll()).find((c) => c.name === 'save-page')
    $('key').textContent = cmd?.shortcut || 'a shortcut you choose in the browser'
    return view('ready', email)
  }
  view('saving', email)
  await saveTab()
}

async function saveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  $('undo').hidden = $('retry').hidden = true
  $('s-title').textContent = 'Saving…'
  $('s-page').textContent = tab?.title || tab?.url || ''
  $('s-info').textContent = ''
  const r = await ask('save', { urls: [tab?.url ?? ''] })
  if (r.signedOut) { $('l-why').textContent = r.error; return view('login') }
  if (!r.ok) {
    $('s-title').textContent = "Couldn't save this page"
    $('s-info').textContent = r.error
    $('retry').hidden = !/^https?:/.test(tab?.url ?? '')
    return
  }
  let link = r.links[0]
  $('s-title').textContent = link.already ? 'Already in your links' : 'Saved!'
  $('undo').hidden = link.already
  $('undo').onclick = async () => {
    $('undo').disabled = true
    const u = await ask('undo', { id: link.id })
    $('undo').disabled = false
    if (!u.ok) { $('s-info').textContent = u.error; return }
    link = null
    $('undo').hidden = true
    $('s-title').textContent = 'Removed'
    $('s-info').textContent = 'This page is not in your links.'
  }
  for (let i = 0; i < 15 && link && /pending|processing/.test(link.status); i++) {
    $('s-info').textContent = 'Finding the right shelf…'
    await new Promise((ok) => setTimeout(ok, 1000))
    const next = link && await ask('link', { id: link.id })
    if (link && next?.ok) link = next.link
  }
  if (!link) return
  $('s-info').textContent = link.status === 'ready' && link.category ? `On your ${link.category} shelf.`
    : link.status === 'failed' ? "The page couldn't be read, but the link is saved." : 'It will be sorted in a moment.'
}

$('retry').onclick = () => saveTab()
$('site').onclick = async () => { await ask('useSite'); if (!inTab) window.close() }
$('out').onclick = async () => { await ask('signOut'); $('l-why').textContent = ''; view('login') }
$('form').onsubmit = async (e) => {
  e.preventDefault()
  const f = e.target, b = f.querySelector('button')
  b.disabled = true
  $('l-error').textContent = ''
  const r = await ask('signIn', { email: f.email.value.trim(), password: f.password.value })
  b.disabled = false
  if (!r.ok) { $('l-error').textContent = r.error; return }
  f.reset()
  await start()
}

// Signing in on the website while this tab is open updates it too.
chrome.storage.onChanged.addListener((c, area) => {
  if (area === 'local' && c.auth?.newValue && !$('login').hidden && inTab) setTimeout(start, 300)
})

void start()
