import { createContext, useContext } from 'react'

// A small navigator: four tabs plus a stack of pushed screens. Android back pops the stack.
export type Tab = 'home' | 'share' | 'search' | 'me'
export type Route =
  | { name: 'shelf'; shelf: string }
  | { name: 'list'; kind: 'all' | 'unread' | 'videos' }
  | { name: 'link'; id: number }
  | { name: 'import' }
  | { name: 'password' }
  | { name: 'sessions' }
  | { name: 'delete' }
  | { name: 'rules' }
  | { name: 'collections' }
  | { name: 'shelves' }
  | { name: 'collection'; id: number }

export interface Nav {
  tab: Tab
  setTab: (t: Tab) => void
  push: (r: Route) => void
  back: () => void
  openSave: (prefill?: string) => void
  openLink: (id: number) => void
}
export const NavCtx = createContext<Nav>(null as unknown as Nav)
export const useNav = () => useContext(NavCtx)
