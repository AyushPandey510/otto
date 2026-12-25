import { install, useInstall } from '../lib/install'
import { prefs } from '../lib/store'
import { Icon } from './Icon'

/** Settings row: install LinkVault as an app, or how to do it where browsers have no install button. */
export function InstallRow() {
  const s = useInstall()
  return (
    <div className="row wrap" style={{ alignItems: 'flex-start', gap: 16 }}>
      <div className="grow" style={{ minWidth: 240 }}>
        <b>Install the app</b>
        <p className="small muted">
          {s === 'installed' ? 'LinkVault is installed on this device. On Android, pick LinkVault in any app\'s Share menu to save a link.'
            : s === 'ready' ? 'Get LinkVault as its own app on this device. On Android it also shows up in the Share menu of every app.'
            : s === 'ios' ? <>In Safari, tap <b>Share</b>, then <b>Add to Home Screen</b>. To save a link, copy it and tap + in LinkVault. iPhone doesn't let web apps into its Share menu.</>
            : <>Open LinkVault in Chrome or Edge and choose <b>Install</b> or <b>Add to Home screen</b> in the browser menu.</>}
        </p>
      </div>
      {s === 'ready' && <button className="btn" onClick={() => void install()}><Icon name="down" size={18} />Install</button>}
      {s === 'installed' && <span className="row small" style={{ color: 'var(--lag)' }}><Icon name="check" size={18} />Installed</span>}
    </div>
  )
}

/** One-line offer on Home, only when the browser can install right now. Stays away once closed. */
export function InstallBanner() {
  const s = useInstall()
  const { installHidden } = prefs.use()
  if (s !== 'ready' || installHidden) return null
  return (
    <div className="banner installbar">
      <Icon name="phone" size={20} />
      <span className="grow">Install LinkVault to open it like an app.</span>
      <button className="btn btn-sm btn-p" onClick={() => void install()}>Install</button>
      <button className="btn btn-q btn-sm btn-ic" aria-label="Don't show this again" onClick={() => prefs.set({ installHidden: true })}><Icon name="close" size={18} /></button>
    </div>
  )
}
