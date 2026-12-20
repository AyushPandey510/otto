import { Pressable, StyleSheet, Text, type PressableProps, type TextStyle, type ViewStyle } from 'react-native';
import { useTheme } from '../theme';

export function Button({ title, ghost, danger, style, ...rest }: PressableProps & { title: string; ghost?: boolean; danger?: boolean; style?: ViewStyle }) {
  const t = useTheme();
  const bg = ghost ? 'transparent' : danger ? t.danger : t.brand;
  return (
    <Pressable {...rest} style={({ pressed }) => [s.btn, { backgroundColor: bg, borderColor: ghost ? t.line : bg, opacity: pressed || rest.disabled ? 0.6 : 1 }, style]}>
      <Text style={[s.btnText, { color: ghost ? t.ink : t.brandInk }]}>{title}</Text>
    </Pressable>
  );
}

export function Pill({ label, active, warn, onPress }: { label: string; active?: boolean; warn?: boolean; onPress?: () => void }) {
  const t = useTheme();
  const color = active ? t.brandInk : warn ? t.warn : t.muted;
  const style: TextStyle = { color, fontSize: 12 };
  return (
    <Pressable onPress={onPress} disabled={!onPress}
      style={[s.pill, { borderColor: active ? t.brand : warn ? t.warn : t.line, backgroundColor: active ? t.brand : 'transparent' }]}>
      <Text style={style}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  btn: { borderRadius: 8, paddingVertical: 10, paddingHorizontal: 14, borderWidth: 1, alignItems: 'center' },
  btnText: { fontSize: 15, fontWeight: '600' },
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, marginRight: 6, marginBottom: 6 },
});
