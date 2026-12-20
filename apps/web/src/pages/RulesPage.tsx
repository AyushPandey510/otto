import { useState, type FormEvent } from 'react'
import { Link as RLink } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, type Rule } from '@linkvault/api-client'
import { api } from '../api'
import { Icon } from '../components/Icon'
import { Otto } from '../components/Otto'
import { useToast } from '../components/Toasts'
import { ErrorState, ShelfChip, Skel } from '../components/ui'
import { useCategories } from '../hooks'

const ruleText = (r: Rule) => (r.kind === 'site' ? `Links from ${r.value}` : `Links that mention “${r.value}”`)

function sourceText(r: Rule) {
  if (r.source === 'manual') return 'You added this'
  if (!r.active) return `Learning: you moved ${r.hits} ${r.hits === 1 ? 'link' : 'links'} like this. One more and it switches on.`
  return `Learned from ${r.hits} links you moved`
}

/** Settings → Filing rules: where links from a site, or about a keyword, should go. */
export default function RulesPage() {
  const qc = useQueryClient()
  const toast = useToast()
  const q = useQuery({ queryKey: ['rules'], queryFn: api.listRules })
  const remove = useMutation({
    mutationFn: (r: Rule) => api.deleteRule(r.kind, r.value),
    onSuccess: (_, r) => { qc.invalidateQueries({ queryKey: ['rules'] }); toast({ text: `Rule removed. ${ruleText(r)} will be filed by Otto again.`, tone: 'ok' }) },
    onError: (e) => toast({ text: `Couldn't remove it: ${(e as Error).message}`, tone: 'err' }),
  })
  const active = q.data?.filter((r) => r.active) ?? []
  const learning = q.data?.filter((r) => !r.active) ?? []

  const list = (rules: Rule[]) => (
    <ul role="list" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {rules.map((r) => (
        <li key={`${r.kind}:${r.value}`} className="setrow" style={{ flexWrap: 'wrap' }}>
          <span className="avatar" aria-hidden="true"><Icon name={r.kind === 'site' ? 'globe' : 'tag'} size={20} /></span>
          <div className="grow stack" style={{ gap: 4, minWidth: 200 }}>
            <div className="row wrap" style={{ gap: 8 }}><b style={{ overflowWrap: 'anywhere' }}>{ruleText(r)}</b><Icon name="chev" size={16} /><ShelfChip name={r.category} /></div>
            <span className="small muted">{sourceText(r)}</span>
          </div>
          <button className="btn btn-sm btn-q" aria-label={`Remove rule: ${ruleText(r)}`} disabled={remove.isPending} onClick={() => remove.mutate(r)}><Icon name="trash" size={16} />Remove</button>
        </li>
      ))}
    </ul>
  )

  return (
    <>
      <div className="ph">
        <div>
          <p className="small"><RLink to="/settings">Settings</RLink> / Filing rules</p>
          <h1>Filing rules</h1>
          <p className="muted">Tell Otto where things go. Otto also learns rules when you move links yourself.</p>
        </div>
      </div>
      <div className="stack" style={{ gap: 20, maxWidth: 760 }}>
        <AddRule />
        <section className="card" style={{ padding: '8px 24px 16px' }} aria-labelledby="r-on">
          <h2 id="r-on" style={{ fontSize: 20, padding: '16px 0 4px' }}>Your rules</h2>
          {q.isPending && [0, 1, 2].map((i) => <div key={i} className="setrow"><Skel w={40} h={40} r={20} /><div className="grow stack" style={{ gap: 6 }}><Skel w="50%" /><Skel w="30%" h={12} /></div></div>)}
          {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
          {q.data && !active.length && (
            <div className="row" style={{ gap: 16, padding: '12px 0' }}>
              <Otto pose="pebble" size={72} />
              <p className="muted grow">No rules yet. Add one above, or just move a few links to the right shelf and Otto will suggest one.</p>
            </div>
          )}
          {list(active)}
        </section>
        {learning.length > 0 && (
          <section className="card" style={{ padding: '8px 24px 16px' }} aria-labelledby="r-learn">
            <h2 id="r-learn" style={{ fontSize: 20, padding: '16px 0 4px' }}>Otto is learning</h2>
            <p className="small muted">These switch on by themselves after you move one more matching link.</p>
            {list(learning)}
          </section>
        )}
      </div>
    </>
  )
}

function AddRule() {
  const qc = useQueryClient()
  const toast = useToast()
  const cats = useCategories()
  const [kind, setKind] = useState<Rule['kind']>('site')
  const [value, setValue] = useState('')
  const [cat, setCat] = useState('')
  const [err, setErr] = useState<{ text: string; useKeyword?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!value.trim()) return setErr({ text: kind === 'site' ? 'Enter a website, like seriouseats.com' : 'Enter a word or phrase, like recipe' })
    if (!cat) return setErr({ text: 'Pick a shelf.' })
    setErr(null); setBusy(true)
    try {
      const r = await api.putRule(kind, value.trim(), cat)
      qc.invalidateQueries({ queryKey: ['rules'] })
      toast({ text: `Done. ${ruleText(r)} go to ${r.category}.`, tone: 'ok' })
      setValue('')
    } catch (ex) {
      if (ex instanceof ApiError && ex.status === 422 && /keyword/i.test(ex.message)) {
        setErr({ text: `${value.trim()} has every kind of topic, so a site rule would misfile links. Use a keyword instead, like “recipe” or “workout”.`, useKeyword: true })
      } else setErr({ text: ex instanceof ApiError ? ex.message : "Couldn't reach LinkVault. Try again." })
    } finally { setBusy(false) }
  }

  return (
    <form className="card stack" style={{ padding: 24, gap: 14 }} onSubmit={submit} noValidate aria-labelledby="r-add">
      <h2 id="r-add" style={{ fontSize: 20 }}>Add a rule</h2>
      <div className="seg" role="tablist" aria-label="Rule type" style={{ maxWidth: 360 }}>
        <button type="button" role="tab" aria-selected={kind === 'site'} onClick={() => { setKind('site'); setErr(null) }}>From a website</button>
        <button type="button" role="tab" aria-selected={kind === 'keyword'} onClick={() => { setKind('keyword'); setErr(null) }}>Mentions a word</button>
      </div>
      <div className="row wrap" style={{ alignItems: 'flex-end', gap: 12 }}>
        <div className="field grow" style={{ minWidth: 220 }}>
          <label htmlFor="r-val">{kind === 'site' ? 'Website' : 'Word or phrase'}</label>
          <input id="r-val" className="input" value={value} onChange={(e) => { setValue(e.target.value); setErr(null) }} maxLength={120}
            placeholder={kind === 'site' ? 'seriouseats.com' : 'recipe'} autoCapitalize="none" aria-invalid={!!err} aria-describedby={err ? 'r-err' : undefined} />
        </div>
        <div className="field" style={{ minWidth: 220 }}>
          <label htmlFor="r-cat">Goes to shelf</label>
          <select id="r-cat" className="input" style={{ height: 48 }} value={cat} onChange={(e) => setCat(e.target.value)} disabled={!cats.data}>
            <option value="">Choose a shelf…</option>
            {cats.data?.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
          </select>
        </div>
        <button className="btn btn-p" disabled={busy} style={{ height: 48 }}><Icon name="plus" size={18} />{busy ? 'Adding…' : 'Add rule'}</button>
      </div>
      {err && (
        <p id="r-err" className="ferr" role="alert"><Icon name="alert" size={18} />
          <span>{err.text}{err.useKeyword && <> <button type="button" className="btn btn-sm" style={{ marginLeft: 6 }} onClick={() => { setKind('keyword'); setValue(''); setErr(null) }}>Use a keyword</button></>}</span>
        </p>
      )}
      <p className="hint">Rules apply to new and existing links straight away. Links you moved by hand stay where you put them.</p>
    </form>
  )
}
