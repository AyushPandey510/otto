import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Link } from '@linkvault/api-client';
import { tokenStore } from '../api';
import { useCategories, useLinkMutations, useLinks } from '../hooks';
import LinkRow from '../components/LinkRow';
import { Button, Pill } from '../components/ui';
import LinkDetailModal from './LinkDetailModal';
import { useTheme } from '../theme';

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => { const id = setTimeout(() => setV(value), ms); return () => clearTimeout(id); }, [value, ms]);
  return v;
}

export default function LibraryScreen() {
  const t = useTheme();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [tag, setTag] = useState<string | null>(null);
  const [url, setUrl] = useState('');
  const [selected, setSelected] = useState<Link | null>(null);
  const q = useDebounced(search, 300);

  const links = useLinks({ q, category, tag });
  const cats = useCategories();
  const m = useLinkMutations();
  const items = links.data?.pages.flatMap((p) => p.items) ?? [];
  const total = (cats.data ?? []).reduce((n, c) => n + c.count, 0);

  async function save() {
    if (!url.trim()) return;
    try { await m.save.mutateAsync({ url: url.trim() }); setUrl(''); }
    catch (e) { alert((e as Error).message); }
  }

  const input = [s.input, { borderColor: t.line, color: t.ink, backgroundColor: t.card }];
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }} edges={['top']}>
      <View style={s.header}>
        <Text style={[s.h, { color: t.ink }]}>🔖 LinkVault</Text>
        <Text style={{ color: t.brand }} onPress={() => tokenStore.set(null)}>Log out</Text>
      </View>
      <View style={s.pad}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TextInput style={[input, { flex: 1 }]} placeholder="Paste a link to save…" placeholderTextColor={t.muted}
            autoCapitalize="none" keyboardType="url" value={url} onChangeText={setUrl} onSubmitEditing={save} />
          <Button title="Save" onPress={save} disabled={m.save.isPending} />
        </View>
        <TextInput style={input} placeholder="Search links" placeholderTextColor={t.muted} value={search}
          onChangeText={setSearch} clearButtonMode="while-editing" />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: 6 }}>
          <Pill label={`All ${total}`} active={category === null} onPress={() => setCategory(null)} />
          {(cats.data ?? []).filter((c) => c.count > 0 || !c.is_default).map((c) => (
            <Pill key={c.id} label={`${c.name} ${c.count}`} active={category === c.name} onPress={() => setCategory(c.name)} />
          ))}
        </ScrollView>
        {tag && <View style={{ flexDirection: 'row' }}><Pill label={`#${tag} ✕`} active onPress={() => setTag(null)} /></View>}
      </View>
      <FlatList
        contentContainerStyle={s.pad}
        data={items}
        keyExtractor={(l) => String(l.id)}
        renderItem={({ item }) => <LinkRow link={item} onPress={() => setSelected(item)} onTag={setTag} />}
        refreshControl={<RefreshControl refreshing={links.isRefetching && !links.isFetchingNextPage} onRefresh={() => { void links.refetch(); }} />}
        onEndReached={() => links.hasNextPage && !links.isFetchingNextPage && links.fetchNextPage()}
        onEndReachedThreshold={0.5}
        ListEmptyComponent={links.isLoading ? <ActivityIndicator style={{ marginTop: 40 }} />
          : <Text style={[s.empty, { color: t.muted }]}>
              {links.isError ? (links.error as Error).message
                : q || category || tag ? 'Nothing matches that yet.' : 'No links yet. Paste one above, or share a link to LinkVault from any app.'}
            </Text>}
        ListFooterComponent={links.isFetchingNextPage ? <ActivityIndicator /> : undefined}
      />
      {selected && (
        <LinkDetailModal
          link={items.find((l) => l.id === selected.id) ?? selected}
          categories={cats.data ?? []}
          onClose={() => setSelected(null)}
          onUpdate={(patch) => m.update.mutate({ id: selected.id, patch })}
          onRetry={() => m.reprocess.mutate(selected.id)}
          onDelete={() => { m.remove.mutate(selected.id); setSelected(null); }}
        />
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 },
  h: { fontSize: 20, fontWeight: '700' },
  pad: { paddingHorizontal: 16 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 8, fontSize: 15 },
  empty: { textAlign: 'center', marginTop: 40, paddingHorizontal: 20 },
});
