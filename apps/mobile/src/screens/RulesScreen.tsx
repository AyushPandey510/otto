import { useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, type Rule } from '@linkvault/api-client'
import { api } from '../api'
import { Header } from '../components/Header'
import { Icon } from '../components/Icon'
import { Otto } from '../components/Otto'
import { ShelfPicker } from '../components/Sheet'
import { useToast } from '../components/Toast'
import { Banner, Button, FieldError, Input, RowSkeletons, ShelfChip, T } from '../components/ui'
import { useCategories } from '../hooks'
import { C } from '../theme'

const ruleText = (r: Pick<Rule, 'kind' | 'value'>) => (r.kind === 'site' ? `Links from ${r.value}` : `Links that mention “${r.value}”`)

function sourceText(r: Rule) {
  if (r.source === 'manual') return 'You added this'
  if (!r.active) return `Learning: you moved ${r.hits} ${r.hits === 1 ? 'link' : 'links'} like this. One more and it switches on.`
  return `Learned from ${r.hits} links you moved`
}

function RuleCard({ r, onRemove, busy }: { r: Rule; onRemove: () => void; busy: boolean }) {
  return (
    <View style={{ backgroundColor: C.card, borderRadius: 20, padding: 14, flexDirection: 'row', gap: 12, alignItems: 'center', opacity: r.active ? 1 : 0.85 }}>
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: C.lagSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={r.kind === 'site' ? 'globe' : 'tag'} size={19} color={C.lag} />
      </View>
      <View style={{ flex: 1, gap: 5 }}>
        <T w={700} size={15}>{ruleText(r)}</T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><T size={13} color={C.ink3}>go to</T><ShelfChip name={r.category} /></View>
        <T size={12} color={C.ink3}>{sourceText(r)}</T>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={`Remove rule: ${ruleText(r)}`} disabled={busy} onPress={onRemove} hitSlop={6}
        style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="trash" size={20} color={C.ink3} />
      </Pressable>
    </View>
  )
}

/** Filing rules: where links from a site, or about a word, should go. */
export default function RulesScreen() {
  const qc = useQueryClient()
  const toast = useToast()
  const cats = useCategories()
  const q = useQuery({ queryKey: ['rules'], queryFn: api.listRules })
  const [kind, setKind] = useState<Rule['kind']>('site')
  const [value, setValue] = useState('')
  const [cat, setCat] = useState<string | null>(null)
  const [picker, setPicker] = useState(false)
  const [err, setErr] = useState<{ text: string; useKeyword?: boolean } | null>(null)
  const [busy, setBusy] = useState(false)

  const remove = useMutation({
    mutationFn: (r: Rule) => api.deleteRule(r.kind, r.value),
    onSuccess: (_, r) => { qc.invalidateQueries({ queryKey: ['rules'] }); qc.invalidateQueries({ queryKey: ['links'] }); toast({ text: `Rule removed. ${ruleText(r)} will be filed by Otto again.`, tone: 'ok' }) },
    onError: (e) => toast({ text: `Couldn't remove it. ${(e as Error).message}`, tone: 'err' }),
  })

  async function add() {
    if (!value.trim()) return setErr({ text: kind === 'site' ? 'Enter a website, like seriouseats.com' : 'Enter a word or phrase, like recipe' })
    if (!cat) return setErr({ text: 'Pick a shelf.' })
    setErr(null); setBusy(true)
    try {
      const r = await api.putRule(kind, value.trim(), cat)
      qc.invalidateQueries({ queryKey: ['rules'] }); qc.invalidateQueries({ queryKey: ['links'] })
      toast({ text: `Done. ${ruleText(r)} go to ${r.category}.`, tone: 'ok' })
      setValue('')
    } catch (e) {
      if (e instanceof ApiError && e.status === 422 && /keyword/i.test(e.message)) {
        setErr({ text: `${value.trim()} has every kind of topic, so a site rule would misfile links. Use a word instead, like “recipe” or “workout”.`, useKeyword: true })
      } else setErr({ text: e instanceof ApiError ? e.message : "Couldn't reach LinkVault. Try again." })
    } finally { setBusy(false) }
  }

  const active = q.data?.filter((r) => r.active) ?? []
  const learning = q.data?.filter((r) => !r.active) ?? []
  const seg = (k: Rule['kind'], label: string) => (
    <Pressable accessibilityRole="tab" accessibilityState={{ selected: kind === k }} onPress={() => { setKind(k); setErr(null) }}
      style={{ flex: 1, minHeight: 40, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: kind === k ? C.card : 'transparent' }}>
      <T w={600} size={14} color={kind === k ? C.ink : C.ink2}>{label}</T>
    </Pressable>
  )

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.paper }}>
      <Header back title="Filing rules" sub="Tell Otto where things go. Otto also learns rules when you move links yourself." />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, gap: 14, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <View style={{ backgroundColor: C.card, borderRadius: 22, padding: 16, gap: 12 }}>
          <T head size={18}>Add a rule</T>
          <View style={{ flexDirection: 'row', backgroundColor: C.line2, borderRadius: 14, padding: 4 }} accessibilityRole="tablist">
            {seg('site', 'From a website')}{seg('keyword', 'Mentions a word')}
          </View>
          <Input value={value} onChangeText={(v) => { setValue(v); setErr(null) }} autoCapitalize="none" autoCorrect={false} invalid={!!err}
            placeholder={kind === 'site' ? 'seriouseats.com' : 'recipe'} accessibilityLabel={kind === 'site' ? 'Website' : 'Word or phrase'} keyboardType={kind === 'site' ? 'url' : 'default'} />
          <Pressable accessibilityRole="button" onPress={() => setPicker(true)}
            style={{ minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: C.line, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {cat ? <ShelfChip name={cat} full /> : <T size={15} color={C.ink3} style={{ flex: 1 }}>Goes to shelf…</T>}
            <View style={{ flex: cat ? 1 : 0 }} /><Icon name="chevd" size={18} color={C.ink3} />
          </Pressable>
          {err && <FieldError text={err.text} />}
          {err?.useKeyword && <Button small title="Use a word instead" onPress={() => { setKind('keyword'); setValue(''); setErr(null) }} style={{ alignSelf: 'flex-start' }} />}
          <Button kind="primary" icon="plus" title={busy ? 'Adding…' : 'Add rule'} busy={busy} disabled={busy} onPress={add} />
          <T size={12} color={C.ink3}>Rules apply to new and existing links straight away. Links you moved by hand stay where you put them.</T>
        </View>

        <T head size={18} style={{ marginTop: 6 }} accessibilityRole="header">Your rules</T>
        {q.isPending && <RowSkeletons n={3} />}
        {q.isError && <Banner tone="err" icon="alert" action={<Button small title="Try again" onPress={() => q.refetch()} style={{ alignSelf: 'flex-start' }} />}>Couldn't load your rules.</Banner>}
        {q.data && !active.length && (
          <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <Otto pose="pebble" size={64} />
            <T size={14} color={C.ink2} style={{ flex: 1 }}>No rules yet. Add one above, or move a few links to the right shelf and Otto will make one.</T>
          </View>
        )}
        {active.map((r) => <RuleCard key={`${r.kind}:${r.value}`} r={r} busy={remove.isPending} onRemove={() => remove.mutate(r)} />)}
        {learning.length > 0 && (
          <>
            <T head size={18} style={{ marginTop: 6 }} accessibilityRole="header">Otto is learning</T>
            <T size={13} color={C.ink3}>These switch on by themselves after you move one more matching link.</T>
            {learning.map((r) => <RuleCard key={`${r.kind}:${r.value}`} r={r} busy={remove.isPending} onRemove={() => remove.mutate(r)} />)}
          </>
        )}
      </ScrollView>
      <ShelfPicker visible={picker} current={cat} shelves={cats.data ?? []} onClose={() => setPicker(false)} onPick={(n) => { setCat(n); setErr(null) }} />
    </SafeAreaView>
  )
}
