import { ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Otto, OttoHead } from '../components/Otto'
import { Button, ShelfChip, T } from '../components/ui'
import { C, shadow } from '../theme'

/** M01: first screen on a fresh install. */
export default function WelcomeScreen({ onStart, onLogin }: { onStart: () => void; onLogin: () => void }) {
  const Note = ({ shelf, text, style }: { shelf: string; text: string; style: object }) => (
    <View style={[st.note, style]}><ShelfChip name={shelf} /><T w={600} size={13}>{text}</T></View>
  )
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.lagSoft }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 24, paddingTop: 10, gap: 18 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}><OttoHead size={28} /><T head size={19}>LinkVault</T></View>
        <View style={{ height: 280 }} importantForAccessibility="no-hide-descendants">
          <Note shelf="Food & Cooking" text="Miso ramen" style={{ left: 0, top: 14 }} />
          <Note shelf="Technology & Engineering" text="Postgres indexes" style={{ right: 0, top: 70 }} />
          <Note shelf="Travel & Places" text="Kyoto in 3 days" style={{ left: 8, top: 128 }} />
          <View style={{ position: 'absolute', right: 18, bottom: 0 }}><Otto pose="pebble" size={150} label="Otto the otter holding a link" /></View>
        </View>
        <T head size={36} accessibilityRole="header">Save any link.{'\n'}Find it sorted.</T>
        <T size={17} color={C.ink2}>Share from any app. Otto puts it on the right shelf and sums it up in a couple of sentences.</T>
        <View style={{ marginTop: 'auto', gap: 10 }}>
          <Button kind="primary" title="Get started" onPress={onStart} style={{ minHeight: 56 }} />
          <Button kind="quiet" title="I already have an account" onPress={onLogin} />
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const st = StyleSheet.create({
  note: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.card, borderRadius: 14, paddingVertical: 8, paddingHorizontal: 10, ...shadow },
})
