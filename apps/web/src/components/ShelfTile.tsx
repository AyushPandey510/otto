import { Link as RL } from 'react-router-dom'
import type { Category } from '@linkvault/api-client'
import { shelfLook, shelfPath } from '../lib/cats'
import { ShelfIcon } from './ui'

export function ShelfTile({ c, compact = false }: { c: Category; compact?: boolean }) {
  const s = shelfLook(c.name)
  return (
    <RL to={shelfPath(c.name)} className="shelf" style={{ background: s.tint, color: s.ink, width: compact ? 190 : undefined, minHeight: compact ? 112 : undefined }}>
      <span className="si"><ShelfIcon name={c.name} size={24} /></span>
      <span className="disp" style={{ fontSize: 17, color: 'var(--ink)' }}>{compact ? s.short : s.name}</span>
      <span className="small" style={{ fontWeight: 600 }}>{c.count} {c.count === 1 ? 'link' : 'links'}</span>
    </RL>
  )
}
