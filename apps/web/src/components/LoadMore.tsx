import { useEffect, useRef } from 'react'

/** Loads the next page when scrolled into view, with a real button as fallback. */
export function LoadMore({ has, busy, onMore }: { has: boolean; busy: boolean; onMore: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!has || !ref.current) return
    const io = new IntersectionObserver((es) => { if (es[0].isIntersecting && !busy) onMore() }, { rootMargin: '400px' })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [has, busy, onMore])
  if (!has) return null
  return <div ref={ref} className="row" style={{ justifyContent: 'center', marginTop: 24 }}><button className="btn" disabled={busy} onClick={onMore}>{busy ? 'Loading…' : 'Show more'}</button></div>
}
