import { useSyncExternalStore } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'

// Client-only preferences, kept in AsyncStorage. load() runs once before the first render.
export interface Prefs {
  calm: boolean
  big: boolean
  pinned: string[]          // shelves picked in onboarding, shown first
  onboarded: string[]       // emails that finished or skipped onboarding
  welcomed: boolean         // saw the welcome screen on this phone
  todayHidden: { day: string; ids: number[] }
  confirmed: number[]       // low-confidence links the user said were on the right shelf
  recent: string[]          // recent searches
}
const KEY = 'linkvault_prefs'
const listeners = new Set<() => void>()
let value: Prefs = {
  calm: false, big: false, pinned: [], onboarded: [], welcomed: false,
  todayHidden: { day: '', ids: [] }, confirmed: [], recent: [],
}
export const prefs = {
  get: () => value,
  async load() {
    try { const raw = await AsyncStorage.getItem(KEY); if (raw) value = { ...value, ...JSON.parse(raw) } } catch { /* defaults */ }
  },
  set(patch: Partial<Prefs> | ((v: Prefs) => Partial<Prefs>)) {
    value = { ...value, ...(typeof patch === 'function' ? patch(value) : patch) }
    AsyncStorage.setItem(KEY, JSON.stringify(value)).catch(() => {})
    listeners.forEach((l) => l())
  },
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l) } },
  use: () => useSyncExternalStore(prefs.subscribe, prefs.get),
}
