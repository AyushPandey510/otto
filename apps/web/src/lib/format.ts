import { hostOf } from '@linkvault/api-client'

// SQLite returns naive UTC timestamps; treat a time without an offset as UTC.
export function parseTime(s: string): Date {
  return new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z')
}
export function ageMs(s: string) { return Date.now() - parseTime(s).getTime() }

export function timeAgo(s: string): string {
  const sec = Math.max(0, Math.round(ageMs(s) / 1000))
  if (sec < 45) return 'just now'
  const min = Math.round(sec / 60)
  if (min < 60) return `${min} min ago`
  const h = Math.round(min / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  if (d === 1) return 'yesterday'
  if (d < 7) return `${d} days ago`
  return parseTime(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d > 300 ? 'numeric' : undefined })
}

export function fullDate(s: string) {
  return parseTime(s).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

export function greeting(d = new Date()) {
  const h = d.getHours()
  return h < 5 ? 'Up late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

const TYPES: Record<string, string> = {
  article: 'Article', video: 'Video', code_repository: 'Code', documentation: 'Docs', research_paper: 'Paper',
  product_page: 'Product', recipe: 'Recipe', discussion_thread: 'Discussion', reference_entry: 'Reference',
  homepage: 'Website', tool_or_app: 'Tool', other: 'Link',
}
export const typeLabel = (t: string | null) => (t ? TYPES[t] ?? 'Link' : null)
export const CONTENT_TYPES = Object.keys(TYPES)

export function siteOf(l: { site_name: string | null; url: string }) {
  return l.site_name || hostOf(l.url) || l.url
}

const FAV = ['#1A2236', '#1F4FA8', '#136B46', '#7A5A00', '#A3303A', '#93460F', '#0E6570', '#99286A', '#3346A0', '#792D96']
export function favOf(url: string) {
  const host = hostOf(url)
  let h = 0
  for (const c of host) h = (h * 31 + c.charCodeAt(0)) | 0
  return { letter: (host.replace(/^(m|mobile)\./, '')[0] || '?').toUpperCase(), bg: FAV[Math.abs(h) % FAV.length] }
}

export function isValidUrl(s: string) {
  try {
    const u = new URL(s.trim())
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.includes('.')
  } catch { return false }
}

/** Accept "example.com/page" too: add https:// when the user left it out. */
export function normalizeUrl(s: string) {
  const t = s.trim()
  if (!t) return t
  return /^[a-z]+:\/\//i.test(t) ? t : `https://${t}`
}
