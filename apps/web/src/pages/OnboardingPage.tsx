import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { isProcessing, type Link } from '@linkvault/api-client'
import { tokenStore } from '../api'
import { Bookmarklet } from '../components/Bookmarklet'
import { Icon } from '../components/Icon'
import { ProcessingSteps } from '../components/LinkCard'
import { Logo, Otto } from '../components/Otto'
import { ShelfChip, ShelfIcon } from '../components/ui'
import { useLink, useLinkMutations } from '../hooks'
import { DEFAULT_SHELVES } from '../lib/cats'
import { isValidUrl, normalizeUrl, siteOf } from '../lib/format'
import { prefs } from '../lib/store'

// Three short steps, always skippable: pick shelves you care about, learn the ways to save,
// save a first link and watch Otto sort it. (Research: skip tutorials, teach by doing.)
export default function OnboardingPage() {
  const [step, setStep] = useState(0)
  const [picked, setPicked] = useState<string[]>(prefs.get().pinned)
  const [firstId, setFirstId] = useState<number | null>(null)
  const nav = useNavigate()

  const finish = () => {
    prefs.set((p) => ({ pinned: picked, onboarded: [...new Set([...p.onboarded, tokenStore.email()])] }))
    nav(firstId ? `/?link=${firstId}` : '/', { replace: true })
  }

  return (
    <div className="ob">
      <div className="row" style={{ width: 'min(760px, 100%)' }}>
        <Logo /><span className="grow" />
        <div className="dots" aria-label={`Step ${step + 1} of 3`}>{[0, 1, 2].map((i) => <span key={i} className={i === step ? 'on' : ''} />)}</div>
        <button className="btn btn-q btn-sm" onClick={finish}>Skip</button>
      </div>
      <div className="card ob-card">
        {step === 0 && <Interests picked={picked} setPicked={setPicked} next={() => setStep(1)} />}
        {step === 1 && <Ways back={() => setStep(0)} next={() => setStep(2)} />}
        {step === 2 && <FirstSave id={firstId} setId={setFirstId} finish={finish} />}
      </div>
    </div>
  )
}

function Interests({ picked, setPicked, next }: { picked: string[]; setPicked: (v: string[]) => void; next: () => void }) {
  const toggle = (n: string) => setPicked(picked.includes(n) ? picked.filter((x) => x !== n) : [...picked, n])
  return (
    <div className="stack" style={{ gap: 22 }}>
      <div className="row" style={{ gap: 18 }}>
        <Otto pose="wave" size={96} bob />
        <div><h1 style={{ fontSize: 30 }}>Hi, I'm Otto!</h1><p className="muted" style={{ fontSize: 17 }}>Sea otters keep their favourite stone safe. I'll keep your links safe. What do you save most?</p></div>
      </div>
      <div className="pick" role="group" aria-label="Shelves you care about">
        {DEFAULT_SHELVES.map((s) => (
          <button key={s.name} type="button" aria-pressed={picked.includes(s.name)} onClick={() => toggle(s.name)} style={{ background: s.tint, color: s.ink }}>
            <ShelfIcon name={s.name} size={22} /><span className="grow">{s.name}</span>
            {picked.includes(s.name) && <Icon name="check" size={20} />}
          </button>
        ))}
      </div>
      <p className="hint">These shelves go to the top of your sidebar. Otto still sorts everything else, and you can add your own shelves later.</p>
      <div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn btn-p" onClick={next}>{picked.length ? 'Next' : 'Skip this'}<Icon name="chev" size={18} /></button></div>
    </div>
  )
}

function Ways({ back, next }: { back: () => void; next: () => void }) {
  const Card = ({ icon, title, children }: { icon: 'bolt' | 'phone' | 'link'; title: string; children: React.ReactNode }) => (
    <div className="stack" style={{ gap: 10, padding: 18, borderRadius: 18, background: 'var(--paper)' }}>
      <span style={{ width: 44, height: 44, borderRadius: 14, background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name={icon} size={22} color="var(--lag)" /></span>
      <h3 style={{ fontSize: 18 }}>{title}</h3>{children}
    </div>
  )
  return (
    <div className="stack" style={{ gap: 22 }}>
      <div><h1 style={{ fontSize: 30 }}>Save from anywhere</h1><p className="muted" style={{ fontSize: 17 }}>People who save at the moment they find something are the ones who find it again. Here are three ways.</p></div>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14 }}>
        <Card icon="bolt" title="On your computer"><p className="small muted">Drag this button to your bookmarks bar. Click it on any page to save that page.</p><Bookmarklet label="Save to LinkVault" /></Card>
        <Card icon="phone" title="On your phone"><p className="small muted">Open LinkVault in your phone's browser and choose <b>Add to Home Screen</b>. Then use <b>Share → LinkVault</b> from any app. That works on Android. On iPhone, copy the link and tap + in LinkVault.</p></Card>
        <Card icon="link" title="Right here"><p className="small muted">Copy a link, then press <span className="kbd">Ctrl</span> <span className="kbd">V</span> anywhere in LinkVault. Or use the orange <b>Save link</b> button.</p></Card>
      </div>
      <div className="row"><button className="btn btn-q" onClick={back}><Icon name="back" size={18} />Back</button><span className="grow" /><button className="btn btn-p" onClick={next}>Next<Icon name="chev" size={18} /></button></div>
    </div>
  )
}

function FirstSave({ id, setId, finish }: { id: number | null; setId: (n: number) => void; finish: () => void }) {
  const [url, setUrl] = useState('')
  const [err, setErr] = useState('')
  const { save } = useLinkMutations()
  const q = useLink(id)
  const l: Link | undefined = q.data

  async function submit(e: FormEvent) {
    e.preventDefault()
    const u = normalizeUrl(url)
    if (!isValidUrl(u)) return setErr("That doesn't look like a web link. Try something like https://en.wikipedia.org/wiki/Sea_otter")
    setErr('')
    try { setId((await save.mutateAsync({ url: u })).id) } catch (ex) { setErr(`Couldn't save: ${(ex as Error).message}`) }
  }

  if (l && l.status === 'ready') return (
    <div className="stack" style={{ gap: 18, alignItems: 'center', textAlign: 'center' }}>
      <span className="cheer"><Otto pose="cheer" size={130} /></span>
      <h1 style={{ fontSize: 30 }}>Your first link is on a shelf!</h1>
      <div className="card stack" style={{ padding: 18, gap: 10, textAlign: 'left', width: '100%', maxWidth: 520, border: '1.5px solid var(--line)', boxShadow: 'none' }}>
        <ShelfChip name={l.category} />
        <b>{l.title || siteOf(l)}</b>
        {l.summary && <p className="small" style={{ color: 'var(--ink2)' }}>{l.summary}</p>}
      </div>
      <button className="btn btn-p" onClick={finish}>Go to my vault<Icon name="chev" size={18} /></button>
    </div>
  )

  return (
    <div className="stack" style={{ gap: 22 }}>
      <div className="row" style={{ gap: 18 }}>
        <Otto pose="pebble" size={90} />
        <div><h1 style={{ fontSize: 30 }}>Save your first link</h1><p className="muted" style={{ fontSize: 17 }}>Paste any article, video or recipe. Watch Otto read it and pick a shelf.</p></div>
      </div>
      {l && (isProcessing(l) || l.status === 'failed') ? (
        <div className="sumbox">
          <b>{l.title || l.url}</b>
          {l.status === 'failed'
            ? <p className="ferr"><Icon name="alert" size={18} />Otto couldn't read that page, but it's saved. Try another link or carry on.</p>
            : <ProcessingSteps link={l} />}
          {l.status === 'failed' && <div className="row"><button className="btn btn-sm" onClick={finish}>Go to my vault</button></div>}
        </div>
      ) : (
        <form className="stack" style={{ gap: 12 }} onSubmit={submit}>
          <div className="field">
            <label htmlFor="first-url">Link</label>
            <input id="first-url" className="input" inputMode="url" placeholder="https://…" value={url} onChange={(e) => { setUrl(e.target.value); setErr('') }} aria-invalid={!!err} autoFocus />
            {err && <p className="ferr" role="alert"><Icon name="alert" size={18} />{err}</p>}
          </div>
          <div className="row"><span className="grow" /><button type="button" className="btn btn-q" onClick={finish}>I'll do it later</button><button className="btn btn-p" disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save link'}</button></div>
        </form>
      )}
    </div>
  )
}
