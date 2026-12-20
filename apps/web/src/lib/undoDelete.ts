import { useSyncExternalStore } from 'react'

// Links the user just deleted stay hidden for a few seconds before the real DELETE,
// so "Undo" in the toast can bring them back without a round trip.
const listeners = new Set<() => void>()
let hidden: ReadonlySet<number> = new Set()
const timers = new Map<number, ReturnType<typeof setTimeout>>()
const emit = () => listeners.forEach((l) => l())
const sub = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const useHidden = () => useSyncExternalStore(sub, () => hidden)

export function scheduleDelete(id: number, run: () => Promise<unknown>, ms = 5000) {
  hidden = new Set([...hidden, id]); emit()
  timers.set(id, setTimeout(async () => {
    timers.delete(id)
    try { await run() } finally { const n = new Set(hidden); n.delete(id); hidden = n; emit() }
  }, ms))
}
export function undoDelete(id: number) {
  const t = timers.get(id)
  if (t) clearTimeout(t)
  timers.delete(id)
  const n = new Set(hidden); n.delete(id); hidden = n; emit()
}
