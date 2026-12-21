import type { ReactNode } from 'react'
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { Category } from '@linkvault/api-client'
import { C, R } from '../theme'
import { Icon } from './Icon'
import { ShelfIcon, T } from './ui'
import { shelfLook } from '../lib/cats'

/** Bottom sheet: dims the screen, rounded 28 px top, drag handle. Tap outside or back to close.
 * Android apps are edge-to-edge now, so the window no longer shrinks for the keyboard; "padding" on
 * both platforms lifts the sheet above it (and adds nothing where the window did shrink). */
export function Sheet({ visible, onClose, children, label }: { visible: boolean; onClose: () => void; children: ReactNode; label: string }) {
  const insets = useSafeAreaInsets()
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <Pressable style={st.scrim} onPress={onClose} accessibilityLabel="Close" />
        <View style={[st.sheet, { paddingBottom: insets.bottom + 20 }]} accessibilityViewIsModal accessibilityLabel={label}>
          <View style={st.handle} />
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 14 }} bounces={false}>{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

/** Pick a shelf from the user's list. */
export function ShelfPicker({ visible, current, shelves, onPick, onClose, suggested }: { visible: boolean; current: string | null; shelves: Category[]; onPick: (name: string) => void; onClose: () => void; suggested?: string | null }) {
  return (
    <Sheet visible={visible} onClose={onClose} label="Choose a shelf">
      <T head size={22}>Move to a shelf</T>
      {suggested && suggested !== current && <T size={14} color={C.ink2}>Otto suggested {shelfLook(suggested).name}.</T>}
      <View style={{ gap: 6 }}>
        {shelves.map((c) => {
          const l = shelfLook(c.name)
          const on = c.name === current
          return (
            <Pressable key={c.id} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => { onPick(c.name); onClose() }}
              style={[st.opt, { backgroundColor: on ? l.tint : C.paper }]}>
              <View style={[st.optIc, { backgroundColor: on ? '#fff' : l.tint }]}><ShelfIcon name={c.name} size={20} /></View>
              <T w={600} size={15} style={{ flex: 1 }} color={on ? l.ink : C.ink}>{c.name}</T>
              {on && <Icon name="check" size={20} color={l.ink} />}
            </Pressable>
          )
        })}
      </View>
    </Sheet>
  )
}

const st = StyleSheet.create({
  scrim: { ...StyleSheet.absoluteFill, backgroundColor: C.scrim },
  sheet: { marginTop: 'auto', maxHeight: '90%', backgroundColor: C.card, borderTopLeftRadius: R.sheet, borderTopRightRadius: R.sheet, paddingHorizontal: 20, paddingTop: 10 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 99, backgroundColor: '#D5D9E4', marginBottom: 12 },
  opt: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingHorizontal: 10, borderRadius: 16 },
  optIc: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
})
