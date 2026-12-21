// Line icons from the design canvas (24px grid, 2px stroke, round caps).
const PATHS = {
  "home": "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z",
  "clock": "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z",
  "star": "M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z",
  "search": "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4",
  "plus": "M12 5v14M5 12h14",
  "tag": "M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9zM8 8h.01",
  "sliders": "M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4",
  "grid": "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  "list": "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  "link": "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  "ext": "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  "check": "M5 12l5 5 9-10",
  "trash": "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  "more": "M5 12h.01M12 12h.01M19 12h.01",
  "close": "M6 6l12 12M18 6L6 18",
  "box": "M3 5h18v4H3zM5 9v10h14V9M10 13h4",
  "share": "M12 3v12M7 8l5-5 5 5M5 14v6h14v-6",
  "bolt": "M13 3L5 13h6l-1 8 8-10h-6z",
  "chev": "M9 6l6 6-6 6",
  "chevd": "M6 9l6 6 6-6",
  "back": "M15 6l-6 6 6 6",
  "edit": "M4 20h4L19 9l-4-4L4 16zM13 7l4 4",
  "note": "M5 4h14v16H5zM9 9h6M9 13h6M9 17h3",
  "phone": "M7 3h10v18H7zM11 18h2",
  "puzzle": "M9 4h4v3a2 2 0 1 0 4 0V4h3v6h-3a2 2 0 1 0 0 4h3v6h-6v-3a2 2 0 1 0-4 0v3H4v-6h3a2 2 0 1 0 0-4H4V4z",
  "mail": "M3 6h18v12H3zM3 7l9 6 9-6",
  "down": "M12 4v12M7 11l5 5 5-5M5 20h14",
  "up": "M12 20V8M7 13l5-5 5 5M5 4h14",
  "refresh": "M20 11a8 8 0 0 0-14.6-4.5M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5M20 20v-4h-4",
  "wifi": "M2 9a15 15 0 0 1 20 0M5 13a10 10 0 0 1 14 0M8.5 16.5a5 5 0 0 1 7 0M12 20h.01M3 3l18 18",
  "user": "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
  "eye": "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  "lock": "M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4",
  "sort": "M7 4v16M4 7l3-3 3 3M17 20V4M14 17l3 3 3-3",
  "sun": "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  "move": "M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20",
  "stack": "M4 9h16v11H4zM6 6h12M8 3h8",
  "globe": "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18",
  "inbox": "M4 13l2.5-8h11L20 13v6H4zM4 13h5l1 2h4l1-2h5",
  "menu": "M4 6h16M4 12h16M4 18h16",
  "shelves": "M4 5h16M4 12h16M4 19h16M6 5v14M18 5v14",
  "video": "M4 6h12v12H4zM16 10l4-2v8l-4-2",
  "settings": "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  "logout": "M9 21H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h4M16 17l5-5-5-5M21 12H9",
  "info": "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01",
  "alert": "M12 3l10 18H2zM12 10v4M12 17.5h.01",
  "sparkle": "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z",
} as const
export type IconName = keyof typeof PATHS

export function Icon({ name, path, size = 20, sw = 2, color = 'currentColor', label }: {
  name?: IconName; path?: string; size?: number; sw?: number; color?: string; label?: string
}) {
  const d = path ?? (name ? PATHS[name] : '')
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={name === 'more' ? 3 : sw}
      strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>
      <path d={d} />
    </svg>
  )
}
