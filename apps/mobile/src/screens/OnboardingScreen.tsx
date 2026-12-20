import { useState } from 'react'
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Icon } from '../components/Icon'
import { Otto, OttoHead } from '../components/Otto'
import { Button, ShelfIcon, T } from '../components/ui'
import { DEFAULT_SHELVES } from '../lib/cats'
import { prefs } from '../lib/store'
import { tokenStore } from '../api'
import { C, shadow } from '../theme'

/** M03: two quick, skippable steps after sign-up. Pick shelves you care about, then learn Share. */
export default function OnboardingScreen({ onDone, onTry }: { onDone: () => void; onTry: () => void }) {
  const [step, setStep] = useState(0)
  const [picked, setPicked] = useState<string[]>(prefs.get().pinned)
  const finish = (then?: () => void) => {
    prefs.set((p) => ({ pinned: picked, onboarded: [...new Set([...p.onboarded, tokenStore.email()])] }))
    onDone(); then?.()
  }
  const toggle = (n: string) => setPicked(picked.includes(n) ? picked.filter((x) => x !== n) : [...picked, n])
  const ios = Platform.OS === 'ios'

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.paper }}>
      <View style={st.top}>
        <View style={{ flexDirection: 'row', gap: 6 }} accessibilityLabel={`Step ${step + 1} of 2`}>
          {[0, 1].map((i) => <View key={i} style={[st.dot, i === step && { width: 28, backgroundColor: C.ink }]} />)}
        </View>
        <Button small kind="quiet" title="Skip" onPress={() => finish()} />
      </View>
      {step === 0 ? (
        <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 8, gap: 18 }}>
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            <Otto pose="wave" size={84} />
            <View style={{ flex: 1 }}><T head size={28} accessibilityRole="header">Hi, I'm Otto!</T><T size={15} color={C.ink2}>Sea otters keep their favourite stone safe. I'll keep your links safe. What do you save most?</T></View>
          </View>
          <View style={st.grid}>
            {DEFAULT_SHELVES.map((s) => {
              const on = picked.includes(s.name)
              return (
                <Pressable key={s.name} accessibilityRole="checkbox" accessibilityState={{ checked: on }} onPress={() => toggle(s.name)} style={[st.pick, { backgroundColor: s.tint, borderColor: on ? C.ink : 'transparent' }]}>
                  <ShelfIcon name={s.name} size={20} />
                  <T w={600} size={14} color={s.ink} style={{ flex: 1 }}>{s.short}</T>
                  {on && <Icon name="check" size={18} color={s.ink} />}
                </Pressable>
              )
            })}
          </View>
          <T size={13} color={C.ink3}>These go to the top of your shelves. Otto still sorts everything, and you can add your own shelves later.</T>
          <Button kind="primary" title={picked.length ? 'Next' : 'Skip this'} onPress={() => setStep(1)} style={{ minHeight: 56 }} />
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 8, gap: 18 }}>
          <T head size={30} accessibilityRole="header">Save from any app with Share</T>
          <T size={16} color={C.ink2}>In {ios ? 'Safari' : 'Chrome'}, YouTube, X or anywhere: tap Share, then LinkVault. People who save at the moment they find something are the ones who find it again.</T>
          <View style={st.mock} importantForAccessibility="no-hide-descendants">
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}><View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: '#E9EDF3' }} /><View><T w={700} size={13}>A slow three days in Kyoto</T><T size={12} color={C.ink3}>cntraveler.com</T></View></View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
              {[['Messages', '#34C759'], ['Mail', '#1A73E8'], ['LinkVault', null], ['Notes', '#F5C342']].map(([n, b]) => (
                <View key={n} style={{ alignItems: 'center', gap: 6, width: 64 }}>
                  <View style={[st.app, { backgroundColor: b ?? C.lagSoft }, !b && { borderWidth: 3, borderColor: C.tan }]}>{!b && <OttoHead size={38} />}</View>
                  <T size={11} w={b ? 500 : 700}>{n}</T>
                </View>
              ))}
            </View>
          </View>
          <View style={{ gap: 8 }}>
            <T size={15} color={C.ink2}>1. Tap <T w={700} size={15}>Share</T> in any app</T>
            <T size={15} color={C.ink2}>2. {ios ? 'Scroll the apps row, tap More, and move LinkVault to the front' : 'Long-press LinkVault in the share list and pin it so it stays first'}</T>
            <T size={15} color={C.ink2}>3. Or tap the orange <T w={700} size={15}>+</T> here to paste a link</T>
          </View>
          <Button kind="primary" title="Try it with a link" onPress={() => finish(onTry)} style={{ minHeight: 56 }} />
          <Button kind="quiet" title="I'll do it later" onPress={() => finish()} />
        </ScrollView>
      )}
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 24, paddingTop: 4 },
  dot: { width: 10, height: 10, borderRadius: 99, backgroundColor: '#D5D9E5' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  pick: { width: '48%', flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 54, paddingHorizontal: 12, borderRadius: 16, borderWidth: 2 },
  mock: { borderRadius: 28, backgroundColor: C.card, padding: 18, gap: 16, ...shadow },
  app: { width: 56, height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
})
