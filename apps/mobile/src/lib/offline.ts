import { useEffect, useState, useSyncExternalStore } from 'react'
import AsyncStorage from '@react-native-async-storage/async-storage'
import NetInfo from '@react-native-community/netinfo'
import { api } from '../api'

// Online status + links saved while offline, sent when the connection is back.
const KEY = 'linkvault_outbox'
type Pending = { url: string; note?: string | null; at: number }
const listeners = new Set<() => void>()
let outbox: Pending[] = []
const emit = () => listeners.forEach((l) => l())
const persist = () => { AsyncStorage.setItem(KEY, JSON.stringify(outbox)).catch(() => {}); emit() }
export async function loadOutbox() { try { outbox = JSON.parse((await AsyncStorage.getItem(KEY)) || '[]') } catch { outbox = [] } }
export const useOutbox = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, () => outbox)

export function useOnline() {
  const [online, setOnline] = useState(true)
  useEffect(() => NetInfo.addEventListener((s) => setOnline(s.isConnected !== false && s.isInternetReachable !== false)), [])
  return online
}

export function queueSave(url: string, note?: string | null) { outbox = [...outbox, { url, note, at: Date.now() }]; persist() }

let flushing = false
export async function flushOutbox(): Promise<number> {
  if (flushing || !outbox.length) return 0
  flushing = true
  let sent = 0
  try {
    while (outbox.length) {
      const [next] = outbox
      try { await api.saveLink(next.url, { note: next.note, source: 'share' }) } catch (e) {
        if ((e as { status?: number }).status === undefined) break // still offline: keep it
      }
      outbox = outbox.slice(1); sent++; persist()
    }
  } finally { flushing = false }
  return sent
}
