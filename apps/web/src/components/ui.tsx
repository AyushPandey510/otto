import { useEffect, useState, type ReactNode } from 'react'
import { Link as RL } from 'react-router-dom'
import { shelfLook, shelfPath } from '../lib/cats'
import { favOf } from '../lib/format'
import { Icon } from './Icon'
import { Otto } from './Otto'
import type { OttoPose } from './ottoArt'

export function ShelfIcon({ name, size = 16, color }: { name: string | null; size?: number; color?: string }) {
  const s = shelfLook(name)
  return <Icon path={s.icon} size={size} color={color ?? s.ink} />
}

export function ShelfChip({ name, full = false, link = false }: { name: string | null; full?: boolean; link?: boolean }) {
  const s = shelfLook(name)
  const inner = <><ShelfIcon name={name} size={15} />{full ? s.name : s.short}</>
  const style = { background: s.tint, color: s.ink }
  return link && name
    ? <RL className="chip above" style={style} to={shelfPath(name)} title={`Open the ${s.name} shelf`}>{inner}</RL>
    : <span className="chip" style={style} title={s.name}>{inner}</span>
}

export function Favicon({ url, size = 20 }: { url: string; size?: number }) {
  const f = favOf(url)
  return (
    <span aria-hidden style={{ width: size, height: size, borderRadius: 6, background: f.bg, color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: Math.round(size * 0.58), fontWeight: 700, flexShrink: 0 }}>{f.letter}</span>
  )
}

/** Card header: the page's own image when it has one, else a dotted tint with the shelf icon. */
export function Thumb({ category, image, height = 128 }: { category: string | null; image?: string | null; height?: number }) {
  const s = shelfLook(category)
  const [broken, setBroken] = useState(false)
  if (image && !broken) {
    return <div className="thumb" style={{ height, background: s.tint }}><img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} /></div>
  }
  return (
    <div className="thumb" style={{ height, background: s.tint }}>
      <svg width="100%" height="100%" aria-hidden style={{ position: 'absolute', inset: 0, opacity: 0.5 }}>
        <defs><pattern id={`dots-${s.ink.slice(1)}`} width="22" height="22" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.6" fill={s.ink} opacity=".25" /></pattern></defs>
        <rect width="100%" height="100%" fill={`url(#dots-${s.ink.slice(1)})`} />
      </svg>
      <span style={{ position: 'relative', width: 64, height: 64, borderRadius: 20, background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 16px rgba(26,34,54,.08)' }}>
        <ShelfIcon name={category} size={34} />
      </span>
    </div>
  )
}

export function Skel({ w = '100%', h = 14, r = 10, style }: { w?: number | string; h?: number; r?: number; style?: React.CSSProperties }) {
  return <div className="skel" style={{ width: w, height: h, borderRadius: r, ...style }} />
}

/** Show children only after `ms`: fast loads never flash a skeleton (NN/g: no indicator under ~0.4 s). */
export function Delayed({ ms = 400, children }: { ms?: number; children: ReactNode }) {
  const [show, setShow] = useState(false)
  useEffect(() => { const t = setTimeout(() => setShow(true), ms); return () => clearTimeout(t) }, [ms])
  return show ? <>{children}</> : null
}

export function CardSkeletons({ n = 6, list = false }: { n?: number; list?: boolean }) {
  return (
    <Delayed>
      <div className={list ? 'list' : 'grid'} aria-busy="true" aria-label="Loading links">
        {Array.from({ length: n }, (_, i) => list ? (
          <div key={i} className="lrow"><Skel w={44} h={44} r={12} /><div className="grow stack" style={{ gap: 8 }}><Skel w="60%" h={16} /><Skel w="35%" h={12} /></div></div>
        ) : (
          <div key={i} className="lcard"><Skel h={128} r={0} /><div className="body"><Skel w={90} h={24} r={999} /><Skel h={16} /><Skel w="80%" h={16} /><Skel w="60%" h={12} /></div></div>
        ))}
      </div>
    </Delayed>
  )
}

export function Empty({ pose = 'pebble', title, children, actions }: { pose?: OttoPose; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="empty">
      <Otto pose={pose} size={132} bob={pose === 'sleep' || pose === 'pebble'} />
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {actions && <div className="row wrap">{actions}</div>}
    </div>
  )
}

export function ErrorState({ title = "Couldn't load this", error, onRetry }: { title?: string; error?: unknown; onRetry?: () => void }) {
  const offline = !navigator.onLine || error instanceof TypeError // fetch() got no answer at all
  return (
    <Empty pose="oops" title={offline ? "Can't reach LinkVault" : title}
      actions={onRetry && <button className="btn" onClick={onRetry}><Icon name="refresh" size={18} />Try again</button>}>
      {offline ? 'Your links are safe. Check your connection and try again. You can still save new links with +.'
        : <>Something went wrong on our side, not yours. {error instanceof Error && error.message ? <span className="muted">({error.message})</span> : null}</>}
    </Empty>
  )
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} className="switch" onClick={() => onChange(!checked)} />
}
