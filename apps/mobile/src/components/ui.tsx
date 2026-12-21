import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ActivityIndicator, Animated, Pressable, StyleSheet, Text, TextInput, View,
  type PressableProps, type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle,
} from 'react-native'
import { shelfLook } from '../lib/cats'
import { favOf } from '../lib/format'
import { prefs } from '../lib/store'
import { C, F, R, shadow } from '../theme'
import { Icon, type IconName } from './Icon'
import { Otto, OttoHead, type OttoPose } from './Otto'

/** Text with the design fonts. `head` = Fredoka, otherwise Figtree at the given weight. Honours "bigger text". */
export function T({ w = 400, head, size = 16, color = C.ink, style, ...rest }: TextProps & { w?: 400 | 500 | 600 | 700; head?: boolean; size?: number; color?: string }) {
  const { big } = prefs.use()
  const s = size * (big ? 1.12 : 1)
  return <Text {...rest} style={[{ fontFamily: head ? F.head : F[w], fontSize: s, lineHeight: Math.round(s * (head ? 1.2 : 1.45)), color }, style]} />
}

type BtnKind = 'primary' | 'plain' | 'quiet' | 'danger' | 'share'
export function Button({ title, kind = 'plain', icon, small, busy, style, ...rest }: PressableProps & { title: string; kind?: BtnKind; icon?: IconName; small?: boolean; busy?: boolean; style?: StyleProp<ViewStyle> }) {
  const bg = kind === 'primary' ? C.tan : kind === 'share' ? C.lag : kind === 'quiet' ? 'transparent' : C.card
  const border = kind === 'primary' ? C.tan : kind === 'share' ? C.lag : kind === 'quiet' ? 'transparent' : kind === 'danger' ? '#F3C4CA' : C.line
  const fg = kind === 'danger' ? C.err : kind === 'share' ? '#fff' : C.ink
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!rest.disabled, busy }} {...rest}
      style={({ pressed }) => [s.btn, small && s.btnSm, { backgroundColor: pressed && kind === 'primary' ? C.tanH : pressed && kind === 'share' ? '#0F5B67' : pressed ? C.paper : bg, borderColor: border, opacity: rest.disabled ? 0.55 : 1 },
        kind === 'primary' && { borderBottomWidth: 3, borderBottomColor: C.tanShadow }, style]}>
      {busy ? <ActivityIndicator color={C.ink} /> : icon ? <Icon name={icon} size={small ? 16 : 19} color={fg} /> : null}
      <T w={600} size={small ? 14 : 16} color={fg}>{title}</T>
    </Pressable>
  )
}

export function IconButton({ icon, label, onPress, tint = C.card, color = C.ink }: { icon: IconName; label: string; onPress: () => void; tint?: string; color?: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={4}
      style={({ pressed }) => [s.iconBtn, { backgroundColor: tint, opacity: pressed ? 0.7 : 1 }, tint === C.card && shadow]}>
      <Icon name={icon} size={22} color={color} />
    </Pressable>
  )
}

export function ShelfIcon({ name, size = 16, color }: { name: string | null; size?: number; color?: string }) {
  const l = shelfLook(name)
  return <Icon path={l.icon} size={size} color={color ?? l.ink} />
}

export function ShelfChip({ name, full = false, onPress }: { name: string | null; full?: boolean; onPress?: () => void }) {
  const l = shelfLook(name)
  const inner = <><ShelfIcon name={name} size={15} /><T w={600} size={13} color={l.ink} numberOfLines={1}>{full ? l.name : l.short}</T></>
  return onPress
    ? <Pressable onPress={onPress} accessibilityRole="button" style={[s.chip, { backgroundColor: l.tint }]}>{inner}<Icon name="chevd" size={15} color={l.ink} /></Pressable>
    : <View style={[s.chip, { backgroundColor: l.tint }]}>{inner}</View>
}

export function Tag({ label, onPress, onRemove, tint = C.line2, color = C.ink2 }: { label: string; onPress?: () => void; onRemove?: () => void; tint?: string; color?: string }) {
  return (
    <Pressable disabled={!onPress} onPress={onPress} style={[s.tag, { backgroundColor: tint }]}>
      <T w={500} size={13} color={color}>{label}</T>
      {onRemove && <Pressable accessibilityLabel={`Remove ${label}`} onPress={onRemove} hitSlop={10}><Icon name="close" size={13} color={color} /></Pressable>}
    </Pressable>
  )
}

export function FilterChip({ label, on, onPress, dot }: { label: string; on: boolean; onPress: () => void; dot?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress}
      style={[s.fchip, on ? { backgroundColor: C.ink, borderColor: C.ink } : { backgroundColor: C.card, borderColor: C.line }]}>
      {dot && <View style={s.dot} />}
      <T w={600} size={14} color={on ? '#fff' : C.ink}>{label}</T>
    </Pressable>
  )
}

export function Favicon({ url, size = 18 }: { url: string; size?: number }) {
  const f = favOf(url)
  return <View style={{ width: size, height: size, borderRadius: 6, backgroundColor: f.bg, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontSize: size * 0.58, fontFamily: F[700] }}>{f.letter}</Text></View>
}

export function ShelfTileIcon({ name, size = 48, iconSize = 24, radius = 14 }: { name: string | null; size?: number; iconSize?: number; radius?: number }) {
  return <View style={{ width: size, height: size, borderRadius: radius, backgroundColor: shelfLook(name).tint, alignItems: 'center', justifyContent: 'center' }}><ShelfIcon name={name} size={iconSize} /></View>
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>
}

export function Input(props: TextInputProps & { invalid?: boolean }) {
  const [focus, setFocus] = useState(false)
  const { big } = prefs.use()
  return (
    <TextInput placeholderTextColor={C.ink3} {...props}
      onFocus={(e) => { setFocus(true); props.onFocus?.(e) }} onBlur={(e) => { setFocus(false); props.onBlur?.(e) }}
      style={[s.input, { fontSize: big ? 18 : 16 }, focus && { borderColor: C.lag }, props.invalid && { borderColor: C.err }, props.multiline && { minHeight: 90, paddingTop: 12, textAlignVertical: 'top' }, props.style as TextStyle]} />
  )
}

export function FieldError({ text }: { text: string }) {
  return <View style={s.ferr} accessibilityLiveRegion="polite"><Icon name="alert" size={17} color={C.err} /><T w={500} size={14} color={C.err} style={{ flex: 1 }}>{text}</T></View>
}

export function Banner({ tone = 'info', icon = 'info', children, action }: { tone?: 'info' | 'warn' | 'err' | 'ok'; icon?: IconName; children: ReactNode; action?: ReactNode }) {
  const [bg, fg] = { info: [C.lagSoft, C.lagInk], warn: [C.warnSoft, C.warn], err: [C.errSoft, C.err], ok: [C.okSoft, C.ok] }[tone]
  return (
    <View style={[s.banner, { backgroundColor: bg }]}>
      <Icon name={icon} size={20} color={fg} />
      <View style={{ flex: 1, gap: 8 }}><T size={14} w={500} color={fg}>{children}</T>{action}</View>
    </View>
  )
}

/** Gentle pulse used for skeletons (still in calm mode). */
export function Skel({ w = '100%', h = 14, r = 10, style }: { w?: number | `${number}%`; h?: number; r?: number; style?: StyleProp<ViewStyle> }) {
  const { calm } = prefs.use()
  const a = useRef(new Animated.Value(0.55)).current
  useEffect(() => {
    if (calm) return
    const loop = Animated.loop(Animated.sequence([Animated.timing(a, { toValue: 1, duration: 700, useNativeDriver: true }), Animated.timing(a, { toValue: 0.55, duration: 700, useNativeDriver: true })]))
    loop.start(); return () => loop.stop()
  }, [a, calm])
  return <Animated.View style={[{ width: w, height: h, borderRadius: r, backgroundColor: '#E6E9F1', opacity: a }, style]} />
}

/** Render children only after `ms`, so fast loads never flash a skeleton. */
export function Delayed({ ms = 400, children }: { ms?: number; children: ReactNode }) {
  const [show, setShow] = useState(false)
  useEffect(() => { const t = setTimeout(() => setShow(true), ms); return () => clearTimeout(t) }, [ms])
  return show ? <>{children}</> : null
}

export function RowSkeletons({ n = 5 }: { n?: number }) {
  return (
    <Delayed>
      <View style={{ gap: 10 }} accessibilityLabel="Loading links">
        {Array.from({ length: n }, (_, i) => (
          <View key={i} style={[s.card, { flexDirection: 'row', gap: 12, padding: 12 }]}><Skel w={56} h={56} r={16} /><View style={{ flex: 1, gap: 8, justifyContent: 'center' }}><Skel w="80%" h={15} /><Skel w="45%" h={12} /></View></View>
        ))}
      </View>
    </Delayed>
  )
}

export function Empty({ pose = 'pebble', title, children, action }: { pose?: OttoPose; title: string; children?: ReactNode; action?: ReactNode }) {
  const { calm } = prefs.use()
  return (
    <View style={s.empty}>
      {calm ? <OttoHead size={44} /> : <Otto pose={pose} size={128} />}
      <T head size={22} style={{ textAlign: 'center', marginTop: 4 }}>{title}</T>
      {children ? <T size={15} color={C.ink2} style={{ textAlign: 'center' }}>{children}</T> : null}
      {action ? <View style={{ marginTop: 8 }}>{action}</View> : null}
    </View>
  )
}

export function ErrorState({ title = "Couldn't load this", error, onRetry, offline }: { title?: string; error?: unknown; onRetry?: () => void; offline?: boolean }) {
  const net = offline || (error instanceof TypeError)
  return (
    <Empty pose="oops" title={net ? "Can't reach LinkVault" : title}
      action={onRetry && <Button icon="refresh" title="Try again" onPress={onRetry} />}>
      {net ? 'Check your connection. Your links are safe.' : `Something went wrong on our side, not yours.${error instanceof Error && error.message ? ` (${error.message})` : ''}`}
    </Empty>
  )
}

export function Section({ title, right, children, style }: { title: string; right?: ReactNode; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ gap: 10 }, style]}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><T head size={19} accessibilityRole="header">{title}</T>{right}</View>
      {children}
    </View>
  )
}

export const s = StyleSheet.create({
  btn: { minHeight: 50, borderRadius: R.btn, borderWidth: 1.5, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnSm: { minHeight: 40, paddingHorizontal: 12, borderRadius: 12 },
  iconBtn: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 28, paddingLeft: 8, paddingRight: 11, borderRadius: 999, alignSelf: 'flex-start' },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 30, paddingHorizontal: 11, borderRadius: 999, alignSelf: 'flex-start' },
  fchip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1.5 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.tan },
  card: { backgroundColor: C.card, borderRadius: R.card, ...shadow },
  input: { minHeight: 50, borderRadius: 14, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.card, paddingHorizontal: 14, color: C.ink, fontFamily: F[400] },
  ferr: { flexDirection: 'row', gap: 6, alignItems: 'flex-start' },
  banner: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', padding: 14, borderRadius: 16 },
  empty: { alignItems: 'center', gap: 8, paddingVertical: 40, paddingHorizontal: 24 },
})
