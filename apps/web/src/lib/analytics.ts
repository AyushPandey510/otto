import type { BeforeSendEvent } from '@vercel/analytics/react'

// Page addresses here can hold private things: password reset tokens, links being saved, searches,
// shelf names, share codes. Vercel Analytics only gets the kind of page, never those values.
export function redactUrl(raw: string): string {
  const { origin, pathname } = new URL(raw)
  const path = pathname
    .replace(/^\/shelf\/.+/, '/shelf/[name]')
    .replace(/^\/collections\/.+/, '/collections/[id]')
    .replace(/^\/c\/.+/, '/c/[slug]')
  return origin + path // drops the query string and the hash
}

export const beforeSend = (event: BeforeSendEvent): BeforeSendEvent => ({ ...event, url: redactUrl(event.url) })
