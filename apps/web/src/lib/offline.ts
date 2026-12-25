import { useSyncExternalStore } from 'react'
import { api } from '../api'

// Online status + a queue of links saved while offline, sent when the connection comes back.
const KEY = 'linkvault_outbox'
type Pending = { url: string; note?: string | null; at: number }
const listeners = new Set<() => void>()
let outbox: Pending[] = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '[]') } catch { return [] } })()
const emit = () => listeners.forEach((l) => l())
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(outbox)) } catch { /* ignore */ } emit() }
const sub = (l: () => void) => {
  listeners.add(l)
  window.addEventListener('online', l)
  window.addEventListener('offline', l)
  return () => { listeners.delete(l); window.removeEventListener('online', l); window.removeEventListener('offline', l) }
}

export const useOnline = () => useSyncExternalStore(sub, () => navigator.onLine)
export const useOutbox = () => useSyncExternalStore(sub, () => outbox)
export function queueSave(url: string, note?: string | null) {
  outbox = [...outbox, { url, note, at: Date.now() }]
  persist()
}

let flushing = false
export async function flushOutbox(): Promise<number> {
  if (flushing || !navigator.onLine || !outbox.length) return 0
  flushing = true
  let sent = 0
  try {
    while (outbox.length && navigator.onLine) {
      const [next] = outbox
      try { await api.saveLink(next.url, { note: next.note, source: 'web' }) } catch (e) {
        // No answer, signed out, rate limited or a server problem: keep it queued for next time.
        const status = (e as { status?: number }).status
        if (status === undefined || status === 401 || status === 429 || status >= 500) break
      }
      outbox = outbox.slice(1)
      sent++
      persist()
    }
  } finally { flushing = false }
  return sent
}
