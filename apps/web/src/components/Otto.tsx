import { OTTO, type OttoPose } from './ottoArt'

/** Otto, LinkVault's sea otter. Hidden in calm mode (body.calm .otto). */
export function Otto({ pose = 'pebble', size = 120, label, bob = false }: {
  pose?: OttoPose; size?: number; label?: string; bob?: boolean
}) {
  const art = OTTO[pose]
  return (
    <svg className={`otto${bob ? ' bob' : ''}`} width={size} height={size} viewBox={art.vb}
      style={{ flexShrink: 0, overflow: 'visible' }}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
      dangerouslySetInnerHTML={{ __html: art.inner }} />
  )
}

export function Logo({ size = 30 }: { size?: number }) {
  return (
    <span className="row" style={{ gap: 9 }}>
      <svg width={size} height={size} viewBox={OTTO.head.vb} aria-hidden dangerouslySetInnerHTML={{ __html: OTTO.head.inner }} />
      <span className="disp" style={{ fontSize: 21 }}>LinkVault</span>
    </span>
  )
}
