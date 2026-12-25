import { useSyncExternalStore } from 'react'

// Installing the web app (PWA). Chrome and Edge hand us a prompt to show from our own button;
// iPhone and iPad have none, people add it from Safari's Share menu.
interface InstallPrompt extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}
export type InstallState = 'installed' | 'ready' | 'ios' | 'manual'

let saved: InstallPrompt | null = null
let installed = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

// Fires early, so this module is imported from main.tsx.
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); saved = e as InstallPrompt; emit() })
window.addEventListener('appinstalled', () => { saved = null; installed = true; emit() })

// iPads say they are Macs, but Macs have no touch screen.
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

const state = (): InstallState => (installed ? 'installed' : saved ? 'ready' : ios ? 'ios' : 'manual')
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const useInstall = () => useSyncExternalStore(subscribe, state)

export async function install() {
  const p = saved
  if (!p) return
  saved = null // a prompt can only be shown once
  await p.prompt()
  await p.userChoice
  emit()
}
