import { useSyncExternalStore } from 'react'

// Tiny localStorage-backed stores for client-only preferences.
export function createStore<T>(key: string, initial: T) {
  const listeners = new Set<() => void>()
  let value: T = initial
  try {
    const raw = localStorage.getItem(key)
    if (raw) value = { ...initial, ...JSON.parse(raw) }
  } catch { /* corrupted or blocked storage: use defaults */ }
  const get = () => value
  const set = (patch: Partial<T> | ((v: T) => Partial<T>)) => {
    value = { ...value, ...(typeof patch === 'function' ? patch(value) : patch) }
    try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* ignore */ }
    listeners.forEach((l) => l())
  }
  const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
  const use = () => useSyncExternalStore(subscribe, get)
  return { get, set, subscribe, use }
}

export interface Prefs {
  calm: boolean
  big: boolean
  view: 'grid' | 'list'
  pinned: string[]           // shelves picked in onboarding, shown first
  onboarded: string[]        // emails that finished or skipped onboarding
  todayHidden: { day: string; ids: number[] }
  confirmed: number[]        // low-confidence links the user said were on the right shelf
  installHidden: boolean     // closed the "Install LinkVault" offer on Home
}
export const prefs = createStore<Prefs>('linkvault_prefs', {
  calm: false, big: false, view: 'grid', pinned: [], onboarded: [],
  todayHidden: { day: '', ids: [] }, confirmed: [], installHidden: false,
})

export function applyBodyPrefs(p: Prefs) {
  document.body.classList.toggle('calm', p.calm)
  document.body.classList.toggle('big', p.big)
}
