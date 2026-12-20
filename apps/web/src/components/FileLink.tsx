import { useNavigate } from 'react-router-dom'
import type { Link } from '@linkvault/api-client'
import { useLinkMutations } from '../hooks'
import { shelfLook } from '../lib/cats'
import { SOURCE_LABEL, whyText } from '../lib/filing'
import { prefs } from '../lib/store'
import { Icon } from './Icon'
import { useToast } from './Toasts'
import { ShelfIcon } from './ui'

/** File a link on a shelf. Every change teaches LinkVault; a notice says when it became a rule. */
export function useFileLink() {
  const { update } = useLinkMutations()
  const toast = useToast()
  const nav = useNavigate()
  return (l: Link, category: string) => {
    prefs.set((v) => ({ confirmed: [...v.confirmed, l.id] }))
    // mutateAsync: the chip that was tapped usually unmounts right away, which would skip mutate()'s callbacks.
    update.mutateAsync({ id: l.id, patch: { category } }).then((out) => {
      if (out.notice) toast({ text: out.notice, tone: 'ok', ms: 7000, action: { label: 'See rules', run: () => nav('/settings/rules') } })
      else toast({ text: category === l.category ? `Kept on ${shelfLook(category).short}. Otto will remember.` : `Moved to ${shelfLook(category).short}. Otto will remember.`, tone: 'ok' })
    }, (e) => toast({ text: `Couldn't move it: ${(e as Error).message}`, tone: 'err' }))
  }
}

/** "Is this X?" one-tap fixes for links Otto wasn't sure about. */
export function ShelfQuestion({ l, compact = false }: { l: Link; compact?: boolean }) {
  const file = useFileLink()
  const sugg = (l.suggestions ?? []).filter((s) => s !== l.category).slice(0, compact ? 2 : 3)
  return (
    <div className={`row wrap${compact ? ' above' : ''}`} style={{ gap: 6 }} role="group" aria-label="Which shelf?">
      {!compact && <span className="small" style={{ fontWeight: 600 }}>Is this</span>}
      {l.category && (
        <button className="fchip" style={{ height: compact ? 30 : 34 }} onClick={() => file(l, l.category!)} title="Keep it on this shelf">
          <Icon name="check" size={15} />{shelfLook(l.category).short}
        </button>
      )}
      {sugg.map((s) => (
        <button key={s} className="fchip" style={{ height: compact ? 30 : 34 }} onClick={() => file(l, s)} title={`Move to ${s}`}>
          <ShelfIcon name={s} size={14} />{shelfLook(s).short}?
        </button>
      ))}
    </div>
  )
}

/** "Why this shelf?" toggle; pair with <WhyBox> below the row it sits in. */
export function WhyButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="btn btn-q btn-sm" aria-expanded={open} aria-controls="why-box" onClick={onToggle} style={{ padding: '0 8px' }}>
      <Icon name="info" size={16} />Why this shelf?
    </button>
  )
}

/** Who decided the shelf, and the reasons. */
export function WhyBox({ l }: { l: Link }) {
  const reasons = l.why ?? []
  return (
    <div id="why-box" className="sumbox" style={{ gap: 6, padding: '12px 14px' }}>
      <b className="small">{SOURCE_LABEL[l.category_source ?? 'auto'] ?? SOURCE_LABEL.auto}</b>
      {reasons.length
        ? <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>{reasons.map((r) => <li key={r}>{whyText(r)}</li>)}</ul>
        : <span className="small muted">No details for this one.</span>}
      {l.category_source !== 'you' && <span className="xs muted">Wrong? Pick the right shelf and Otto learns from it.</span>}
    </div>
  )
}
