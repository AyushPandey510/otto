import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import * as Clipboard from 'expo-clipboard'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '../api'
import { Header } from '../components/Header'
import { useToast } from '../components/Toast'
import { Button, Input, T } from '../components/ui'
import { firstUrlAll } from '../lib/urls'
import { C } from '../theme'

/** Paste many links at once. Otto reads and shelves each one. */
export default function ImportScreen() {
  const [text, setText] = useState('')
  const [prog, setProg] = useState<{ done: number; total: number } | null>(null)
  const qc = useQueryClient()
  const toast = useToast()
  const urls = firstUrlAll(text)
  const running = !!prog && prog.done < prog.total

  async function run() {
    let failed = 0
    setProg({ done: 0, total: urls.length })
    for (let i = 0; i < urls.length; i++) {
      try { await api.saveLink(urls[i], { source: 'import' }) } catch { failed++ }
      setProg({ done: i + 1, total: urls.length })
    }
    qc.invalidateQueries()
    toast({ text: `Imported ${urls.length - failed} of ${urls.length} links. Otto is reading them now.`, tone: failed ? 'err' : 'ok' })
    setText('')
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.paper }}>
      <Header back title="Import links" sub="Paste links, one per line, or any text that contains links." />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }} keyboardShouldPersistTaps="handled">
        <Input multiline value={text} onChangeText={setText} editable={!running} placeholder="https://…" autoCapitalize="none" style={{ minHeight: 200 }} accessibilityLabel="Links to import" />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button title="Paste from clipboard" icon="link" onPress={async () => { const c = await Clipboard.getStringAsync(); setText((t) => (t ? `${t}\n${c}` : c)) }} style={{ flex: 1 }} />
        </View>
        <T size={14} color={C.ink2} accessibilityLiveRegion="polite">{running ? `Saving ${prog!.done} of ${prog!.total}…` : urls.length ? `${urls.length} ${urls.length === 1 ? 'link' : 'links'} found.` : 'No links found yet.'}</T>
        <Button kind="primary" icon="down" title={`Import ${urls.length || ''}`.trim()} disabled={!urls.length || running} busy={running} onPress={run} />
      </ScrollView>
    </SafeAreaView>
  )
}
