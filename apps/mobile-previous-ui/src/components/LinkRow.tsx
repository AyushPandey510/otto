import { Pressable, StyleSheet, Text, View } from 'react-native';
import { hostOf, isProcessing, type Link } from '@linkvault/api-client';
import { Pill } from './ui';
import { useTheme } from '../theme';

export default function LinkRow({ link: l, onPress, onTag }: { link: Link; onPress: () => void; onTag: (t: string) => void }) {
  const t = useTheme();
  const busy = isProcessing(l);
  return (
    <Pressable onPress={onPress} style={[s.card, { backgroundColor: t.card, borderColor: t.line }]}>
      <Text style={[s.title, { color: t.ink }]} numberOfLines={2}>{l.title || l.url}</Text>
      <Text style={{ color: t.muted, fontSize: 12 }}>{l.site_name || hostOf(l.url)}{l.category ? `  ·  ${l.category}` : ''}</Text>
      {busy ? <Text style={[s.sum, { color: t.muted, fontStyle: 'italic' }]}>Reading and summarizing…</Text>
        : <Text style={[s.sum, { color: t.ink }]} numberOfLines={3}>{l.summary || (l.error ? `Couldn't summarize: ${l.error}` : '')}</Text>}
      {!!l.note && <Text style={[s.note, { color: t.muted, borderColor: t.brand }]} numberOfLines={2}>{l.note}</Text>}
      <View style={s.row}>
        {l.confidence === 'low' && <Pill label="low confidence" warn />}
        {l.tags.slice(0, 4).map((tag) => <Pill key={tag} label={`#${tag}`} onPress={() => onTag(tag)} />)}
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 14, marginBottom: 10 },
  title: { fontSize: 16, fontWeight: '600', marginBottom: 2 },
  sum: { marginTop: 6, lineHeight: 20 },
  note: { borderLeftWidth: 3, paddingLeft: 8, marginTop: 6 },
  row: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
});
