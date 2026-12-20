import type { Link } from '@linkvault/api-client'

/** Otto wasn't sure and nobody (you, a rule, your history) has decided yet. */
export const needsCheck = (l: Link, confirmed: number[]) =>
  l.status === 'ready' && (l.confidence === 'low' || l.confidence === 'medium')
  && (!l.category_source || l.category_source === 'auto') && !confirmed.includes(l.id)

export const SOURCE_LABEL: Record<string, string> = {
  you: 'You put it here',
  rule: 'One of your filing rules',
  learned: 'Learned from links you filed before',
  auto: "Otto's best guess",
}

export const readTime = (l: Pick<Link, 'reading_minutes' | 'content_type'>) =>
  l.reading_minutes && l.reading_minutes > 0
    ? `${l.reading_minutes} min ${l.content_type === 'video' || l.content_type === 'podcast' ? 'watch' : 'read'}`
    : null

const PARTS: Record<string, string> = { title: 'title', description: 'description', headings: 'headings', body: 'text', text: 'text', url: 'web address', site: 'site', tags: 'tags' }

/** Turns the categorizer's terse reasons ("title words -> Food & Cooking") into plain sentences. */
export function whyText(r: string): string {
  const m = r.match(/^(\w+) words? -> (.+)$/i)
  if (m) return `Words in the ${PARTS[m[1].toLowerCase()] ?? m[1].toLowerCase()} point to ${m[2]}.`
  return r
}
