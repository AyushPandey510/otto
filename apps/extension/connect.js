// Runs only on the LinkVault web app. Whoever is logged in there (with a password or with Google) is
// logged in to the extension too, without typing anything again.
{
  let last
  const check = () => {
    const token = localStorage.getItem('linkvault_token')
    if (token === last) return
    const previous = last
    last = token
    try {
      chrome.runtime.sendMessage({ type: 'siteToken', token, previous: previous ?? null }).catch(() => {})
    } catch {
      clearInterval(timer) // the extension was updated or removed; the next page load reconnects
    }
  }
  // Logging in doesn't reload the web app and "storage" events only reach other tabs, so look again.
  const timer = setInterval(check, 1000)
  check()
}
