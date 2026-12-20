/** Every distinct http(s) URL in a block of text (one per line, or inside HTML/markdown). */
export function firstUrlAll(text: string): string[] {
  const found = text.match(/https?:\/\/[^\s<>"'()\]]+/gi) ?? []
  return [...new Set(found.map((u) => u.replace(/[.,;:!?]+$/, '')))].slice(0, 500)
}
