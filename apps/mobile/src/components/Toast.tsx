import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { C, shadow } from '../theme'
import { Icon } from './Icon'
import { T } from './ui'

interface Toast { id: number; text: string; action?: { label: string; run: () => void }; tone?: 'ok' | 'err'; ms?: number }
type Push = (t: Omit<Toast, 'id'>) => void
const Ctx = createContext<Push>(() => {})
export const useToast = () => useContext(Ctx)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([])
  const seq = useRef(0)
  const insets = useSafeAreaInsets()
  const drop = (id: number) => setItems((xs) => xs.filter((x) => x.id !== id))
  const push = useCallback<Push>((t) => {
    const id = ++seq.current
    setItems((xs) => [...xs.slice(-1), { ...t, id }])
    setTimeout(() => drop(id), t.ms ?? (t.action ? 6000 : 3500))
  }, [])
  return (
    <Ctx.Provider value={push}>
      {children}
      <View pointerEvents="box-none" style={[st.wrap, { bottom: insets.bottom + 96 }]} accessibilityLiveRegion="polite">
        {items.map((t) => (
          <View key={t.id} style={st.toast}>
            {t.tone === 'ok' && <Icon name="check" size={18} color="#7FE0B0" />}
            {t.tone === 'err' && <Icon name="alert" size={18} color="#FF9AA5" />}
            <T w={500} size={15} color="#fff" style={{ flex: 1 }}>{t.text}</T>
            {t.action && <Pressable accessibilityRole="button" style={st.btn} onPress={() => { t.action!.run(); drop(t.id) }}><T w={700} size={14} color="#fff">{t.action.label}</T></Pressable>}
          </View>
        ))}
      </View>
    </Ctx.Provider>
  )
}

const st = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, gap: 8 },
  toast: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingLeft: 16, paddingRight: 8, paddingVertical: 8, borderRadius: 16, backgroundColor: C.ink, ...shadow },
  btn: { minHeight: 38, paddingHorizontal: 12, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.16)', justifyContent: 'center' },
})
