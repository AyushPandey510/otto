// Shelf (category) look: a pastel tint + matching ink, short name and icon for each default
// category. Custom shelves get a stable colour from a small extra palette.
export interface ShelfLook { name: string; short: string; tint: string; ink: string; icon: string }

const DEFAULTS: Array<[string, string, string, string, string]> = [
  ['Technology & Engineering', 'Tech', '#E3EEFF', '#1F4FA8', 'M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5.5l-3 13'],
  ['Science & Research', 'Science', '#DDF5EA', '#136B46', 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3M7.5 15h9'],
  ['Business & Career', 'Business', '#FFF1C9', '#7A5A00', 'M4 8h16v11H4zM9 8V5h6v3M4 13h16'],
  ['Finance & Money', 'Money', '#EAF6D3', '#476A0C', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15 9.5c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .8-3 2s1.3 1.7 3 2 3 .8 3 2-1.3 2-3 2c-1.4 0-2.5-.5-3-1.5M12 6.5v1.5M12 16v1.5'],
  ['News & Current Affairs', 'News', '#E9EDF3', '#3A475A', 'M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2M8 9h5M8 13h5'],
  ['Health & Fitness', 'Health', '#FFE3E3', '#A3303A', 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z'],
  ['Food & Cooking', 'Food', '#FFE8D6', '#93460F', 'M4 11h16a8 8 0 0 1-16 0zM9 7.5c0-1.8 1.5-1.8 1.5-3.5M13.5 7.5c0-1.8 1.5-1.8 1.5-3.5'],
  ['Travel & Places', 'Travel', '#D9F3F6', '#0E6570', 'M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'],
  ['Shopping & Products', 'Shopping', '#FCE4F1', '#99286A', 'M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2'],
  ['Learning & Reference', 'Learning', '#E4E9FB', '#3346A0', 'M4 5h6a2 2 0 0 1 2 2v13a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v13a2 2 0 0 1 2-2h6z'],
  ['Entertainment & Culture', 'Fun', '#F3E3FA', '#792D96', 'M5 4h14v16H5zM10 9l5 3-5 3z'],
  ['Lifestyle & Home', 'Lifestyle', '#E6F0E3', '#3D6833', 'M4 11l8-6 8 6M6 10v9h12v-9M10 19v-5h4v5'],
]
const MAP = new Map(DEFAULTS.map(([name, short, tint, ink, icon]) => [name, { name, short, tint, ink, icon }]))

// Extra pairs for custom shelves (all ≥ 5:1 contrast on their tint).
const EXTRA: Array<[string, string]> = [
  ['#E8F1FF', '#2A4E8C'], ['#E3F4EE', '#1F6650'], ['#FFF0E1', '#8A4B12'], ['#F0EAFB', '#5B3A99'],
  ['#E7F4F7', '#1D5F6E'], ['#FBEAEA', '#8E2E36'], ['#EFF3E1', '#4E5F18'], ['#F7E9F4', '#7E2C68'],
]
const SHELF_ICON = 'M4 5h16M4 12h16M4 19h16M6 5v14M18 5v14'
export const UNSORTED: ShelfLook = { name: 'Unsorted', short: 'Unsorted', tint: '#EEF0F6', ink: '#46506B', icon: 'M4 13l2.5-8h11L20 13v6H4zM4 13h5l1 2h4l1-2h5' }

function hash(s: string) { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h) }

export function shelfLook(name: string | null | undefined): ShelfLook {
  if (!name) return UNSORTED
  const d = MAP.get(name)
  if (d) return d
  const [tint, ink] = EXTRA[hash(name) % EXTRA.length]
  return { name, short: name.length > 18 ? name.slice(0, 17) + '…' : name, tint, ink, icon: SHELF_ICON }
}
export const DEFAULT_SHELVES = DEFAULTS.map(([n]) => MAP.get(n)!)
export const shelfPath = (name: string) => `/shelf/${encodeURIComponent(name)}`
