import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, TextInput, View } from 'react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useShareIntentContext } from 'expo-share-intent';
import { firstUrl, hostOf, isProcessing, type Link } from '@linkvault/api-client';
import { api } from '../api';
import { Button, Pill } from '../components/ui';
import { useTheme } from '../theme';

/** Shown when a link is shared into LinkVault from another app's Share menu. */
export default function ShareSaveModal() {
  const t = useTheme();
  const qc = useQueryClient();
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  const url = hasShareIntent ? firstUrl(shareIntent.webUrl, shareIntent.text, shareIntent.meta?.title) : null;
  const [saved, setSaved] = useState<Link | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!hasShareIntent) return;
    if (!url) { setError('The shared item did not contain a web link.'); return; }
    if (handled.current === url) return;
    handled.current = url;
    api.saveLink(url, { source: 'share' })
      .then((l) => { setSaved(l); qc.invalidateQueries({ queryKey: ['links'] }); })
      .catch((e) => setError((e as Error).message));
  }, [hasShareIntent, url, qc]);

  const live = useQuery({
    queryKey: ['link', saved?.id],
    queryFn: () => api.getLink(saved!.id),
    enabled: !!saved,
    refetchInterval: (q) => (!q.state.data || isProcessing(q.state.data) ? 1500 : false),
  });
  const link = live.data ?? saved;

  async function close() {
    if (link && note.trim()) await api.updateLink(link.id, { note: note.trim() }).catch(() => {});
    qc.invalidateQueries({ queryKey: ['links'] });
    qc.invalidateQueries({ queryKey: ['categories'] });
    setSaved(null); setError(''); setNote(''); handled.current = null;
    resetShareIntent();
  }

  if (!hasShareIntent) return null;
  return (
    <Modal transparent animationType="fade" onRequestClose={close}>
      <View style={s.backdrop}>
        <View style={[s.sheet, { backgroundColor: t.card, borderColor: t.line }]}>
          {error ? (
            <><Text style={[s.h, { color: t.ink }]}>Couldn't save</Text><Text style={{ color: t.danger, marginBottom: 12 }}>{error}</Text></>
          ) : !link ? (
            <><Text style={[s.h, { color: t.ink }]}>Saving…</Text><ActivityIndicator /></>
          ) : (
            <>
              <Text style={[s.h, { color: t.ink }]}>✓ Saved to LinkVault</Text>
              <Text style={{ color: t.muted, fontSize: 12 }}>{link.site_name || hostOf(link.url)}</Text>
              <Text style={[s.title, { color: t.ink }]} numberOfLines={2}>{link.title || link.url}</Text>
              {link.status === 'ready' ? (
                <>
                  <View style={s.row}>
                    {link.category && <Pill label={link.category} active />}
                    {link.tags.slice(0, 4).map((tag) => <Pill key={tag} label={`#${tag}`} />)}
                  </View>
                  <Text style={{ color: t.ink, lineHeight: 20 }}>{link.summary}</Text>
                </>
              ) : link.status === 'failed' ? <Text style={{ color: t.danger }}>{link.error}</Text>
                : <Text style={{ color: t.muted, fontStyle: 'italic' }}>Reading and summarizing…</Text>}
              <TextInput style={[s.input, { borderColor: t.line, color: t.ink }]} placeholder="Add a note (optional)"
                placeholderTextColor={t.muted} value={note} onChangeText={setNote} multiline />
            </>
          )}
          <Button title="Done" onPress={close} />
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 18, borderTopRightRadius: 18, borderWidth: 1, padding: 20, paddingBottom: 36 },
  h: { fontSize: 18, fontWeight: '700', marginBottom: 6 },
  title: { fontSize: 16, fontWeight: '600', marginVertical: 6 },
  row: { flexDirection: 'row', flexWrap: 'wrap', marginVertical: 6 },
  input: { borderWidth: 1, borderRadius: 8, padding: 10, marginVertical: 12, minHeight: 44 },
});
