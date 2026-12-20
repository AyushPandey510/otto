import { useEffect, useRef } from 'react'
import { Icon } from './Icon'

/** A drag-to-bookmarks-bar button. React blocks javascript: hrefs, so the href is set on the DOM node. */
export function Bookmarklet({ label = 'Save to LinkVault' }: { label?: string }) {
  const ref = useRef<HTMLAnchorElement>(null)
  useEffect(() => {
    const code = `javascript:(()=>{window.open('${location.origin}/save?source=bookmarklet&url='+encodeURIComponent(location.href)+'&title='+encodeURIComponent(document.title),'linkvault','width=480,height=640')})()`
    ref.current?.setAttribute('href', code)
  }, [])
  return (
    <a ref={ref} className="bmk" onClick={(e) => e.preventDefault()} title="Drag me to your bookmarks bar" draggable>
      <Icon name="bolt" size={18} />{label}
    </a>
  )
}
