import { useState } from 'react';
import { Alert, Modal, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Linking from 'expo-linking';
import { hostOf, isProcessing, type Category, type Link, type LinkUpdate } from '@linkvault/api-client';
import { Button, Pill } from '../components/ui';
import { useTheme } from '../theme';

interface Props {
  link: Link;
  categories: Category[];
  onClose: () => void;
  onUpdate: (patch: LinkUpdate) => void;
  onRetry: () => void;
  onDelete: () => void;
}

export default function LinkDetailModal({ link: l, categories, onClose, onUpdate, onRetry, onDelete }: Props) {
  const t = useTheme();
  const [note, setNote] = useState(l.note ?? '');
  const [tags, setTags] = useState(l.tags.join(', '));
  const dirty = note !== (l.note ?? '') || tags !== l.tags.join(', ');

  const saveEdits = () =>
    onUpdate({ note: note || null, tags: tags.split(',').map((x) => x.trim()).filter(Boolean) });

  const confirmDelete = () =>
    Alert.alert('Delete link?', l.title ?? l.url, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: onDelete },
    ]);

  const input = [s.input, { borderColor: t.line, color: t.ink, backgroundColor: t.card }];
  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={s.wrap} keyboardShouldPersistTaps="handled">
        <View style={s.topRow}>
          <Text style={{ color: t.muted }}>{l.site_name || hostOf(l.url)}</Text>
          <Text style={{ color: t.brand, fontWeight: '600' }} onPress={onClose}>Close</Text>
        </View>
        <Text style={[s.title, { color: t.ink }]}>{l.title || l.url}</Text>
        {isProcessing(l) ? <Text style={{ color: t.muted, fontStyle: 'italic' }}>Reading and summarizing…</Text>
          : <Text style={[s.sum, { color: t.ink }]}>{l.summary || l.error}</Text>}
        <View style={s.row}>
          {l.content_type && <Pill label={l.content_type.replace(/_/g, ' ')} />}
          {l.confidence === 'low' && <Pill label="low confidence" warn />}
        </View>
        <Button title="Open link" onPress={() => Linking.openURL(l.url)} />

        <Text style={[s.label, { color: t.muted }]}>CATEGORY</Text>
        <View style={s.row}>
          {categories.map((c) => (
            <Pill key={c.id} label={c.name} active={c.name === l.category} onPress={() => onUpdate({ category: c.name })} />
          ))}
        </View>

        <Text style={[s.label, { color: t.muted }]}>NOTE</Text>
        <TextInput style={[input, { minHeight: 70 }]} multiline placeholder="Why did you save this?" placeholderTextColor={t.muted}
          value={note} onChangeText={setNote} />
        <Text style={[s.label, { color: t.muted }]}>TAGS</Text>
        <TextInput style={input} autoCapitalize="none" placeholder="comma, separated" placeholderTextColor={t.muted}
          value={tags} onChangeText={setTags} />
        {dirty && <Button title="Save changes" onPress={saveEdits} />}

        <View style={[s.row, { marginTop: 24, gap: 8 }]}>
          {(l.status === 'failed' || l.confidence === 'low') && <Button ghost title="Retry summary" onPress={onRetry} />}
          <Button danger title="Delete" onPress={confirmDelete} />
        </View>
      </ScrollView>
    </Modal>
  );
}

const s = StyleSheet.create({
  wrap: { padding: 20, paddingBottom: 60 },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  title: { fontSize: 20, fontWeight: '700', marginBottom: 8 },
  sum: { fontSize: 15, lineHeight: 22, marginBottom: 10 },
  row: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 10 },
  label: { fontSize: 12, fontWeight: '700', marginTop: 18, marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 8, padding: 10, marginBottom: 8, fontSize: 15 },
});
