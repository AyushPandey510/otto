import { Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useNav, type Tab } from '../nav'
import { C } from '../theme'
import { Icon, type IconName } from './Icon'
import { T } from './ui'

const TABS: Array<[Tab, string, IconName]> = [['home', 'Home', 'home'], ['shelves', 'Shelves', 'grid'], ['search', 'Search', 'search'], ['me', 'You', 'user']]

export function TabBar() {
  const nav = useNav()
  const insets = useSafeAreaInsets()
  const tab = (t: (typeof TABS)[number]) => {
    const on = nav.tab === t[0]
    return (
      <Pressable key={t[0]} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => nav.setTab(t[0])} style={st.tab}>
        <Icon name={t[2]} size={23} sw={on ? 2.2 : 1.9} color={on ? C.ink : C.ink3} />
        <T w={600} size={11} color={on ? C.ink : C.ink3}>{t[1]}</T>
      </Pressable>
    )
  }
  return (
    <View style={[st.bar, { paddingBottom: Math.max(insets.bottom, 10) }]} accessibilityRole="tablist">
      {tab(TABS[0])}{tab(TABS[1])}
      <Pressable accessibilityRole="button" accessibilityLabel="Save a link" onPress={() => nav.openSave()} style={st.saveWrap}>
        <View style={st.save}><Icon name="plus" size={26} sw={2.6} color={C.ink} /></View>
      </Pressable>
      {tab(TABS[2])}{tab(TABS[3])}
    </View>
  )
}

const st = StyleSheet.create({
  bar: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'flex-start', paddingTop: 8, paddingHorizontal: 10, backgroundColor: C.card, borderTopWidth: 1, borderTopColor: C.line2 },
  tab: { alignItems: 'center', justifyContent: 'center', gap: 3, minWidth: 56, minHeight: 48 },
  saveWrap: { marginTop: -22 },
  save: { width: 58, height: 58, borderRadius: 20, backgroundColor: C.tan, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 3, borderBottomColor: C.tanShadow, shadowColor: C.tan, shadowOpacity: 0.35, shadowRadius: 10, shadowOffset: { width: 0, height: 6 }, elevation: 4 },
})
