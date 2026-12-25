/** The address to share for a public collection: this web app's own address, wherever it is hosted. */
export const collectionUrl = (c: { slug: string }) => `${location.origin}/c/${c.slug}`

/** Every distinct http(s) URL in a block of text (one per line, or inside HTML/markdown). */
export function firstUrlAll(text: string): string[] {
  const found = text.match(/https?:\/\/[^\s<>"'()\]]+/gi) ?? []
  return [...new Set(found.map((u) => u.replace(/[.,;:!?]+$/, '')))].slice(0, 500)
}
