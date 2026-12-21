import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isProcessing, type CollectionDetail, type CollectionPatch, type Link, type LinkQuery, type LinkUpdate } from '@linkvault/api-client'
import { api, tokenStore } from './api'
import { useHidden } from './lib/undoDelete'

export type Filters = Omit<LinkQuery, 'cursor' | 'limit'>

export function useLinks(filters: Filters, limit = 30) {
  const hidden = useHidden()
  const q = useInfiniteQuery({
    queryKey: ['links', filters, limit],
    queryFn: ({ pageParam }) => api.listLinks({ ...filters, cursor: pageParam, limit }),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.next_cursor,
    // Poll while any link is still being read and summarized.
    refetchInterval: (q) => (q.state.data?.pages.some((p) => p.items.some(isProcessing)) ? 1500 : false),
  })
  const items = (q.data?.pages.flatMap((p) => p.items) ?? []).filter((l) => !hidden.has(l.id))
  return { ...q, items }
}

export function useLink(id: number | null) {
  return useQuery({
    queryKey: ['link', id],
    queryFn: () => api.getLink(id!),
    enabled: id != null,
    refetchInterval: (q) => (q.state.data && isProcessing(q.state.data) ? 1500 : false),
  })
}

export function useCategories() {
  return useQuery({ queryKey: ['categories'], queryFn: api.listCategories })
}

export function useMe() {
  return useQuery({ queryKey: ['me'], queryFn: api.me, staleTime: 5 * 60_000, placeholderData: tokenStore.email() ? { id: 0, email: tokenStore.email() } : undefined })
}

/** Set the name Otto calls you (shown on your public collections too). */
export function useSetName() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: (name: string | null) => api.updateMe({ name }), onSuccess: (me) => qc.setQueryData(['me'], me) })
}

export function useLinkMutations() {
  const qc = useQueryClient()
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['links'] })
    qc.invalidateQueries({ queryKey: ['link'] })
    qc.invalidateQueries({ queryKey: ['categories'] })
  }
  const put = (l: Link) => { qc.setQueryData(['link', l.id], l); refresh() }
  return {
    save: useMutation({
      mutationFn: (v: { url: string; note?: string | null; source?: Link['source'] }) =>
        api.saveLink(v.url, { note: v.note, source: v.source ?? 'web' }),
      onSuccess: put,
    }),
    update: useMutation({
      mutationFn: (v: { id: number; patch: LinkUpdate }) => api.updateLink(v.id, v.patch),
      onSuccess: put,
    }),
    remove: useMutation({
      mutationFn: (id: number) => api.deleteLink(id),
      onSuccess: () => { refresh(); qc.invalidateQueries({ queryKey: ['collections'] }); qc.invalidateQueries({ queryKey: ['collection'] }) },
    }),
    reprocess: useMutation({ mutationFn: (id: number) => api.reprocess(id), onSuccess: put }),
    addCategory: useMutation({ mutationFn: (name: string) => api.addCategory(name), onSuccess: refresh }),
    deleteCategory: useMutation({ mutationFn: (id: number) => api.deleteCategory(id), onSuccess: refresh }),
  }
}

export function useCollections(enabled = true) {
  return useQuery({ queryKey: ['collections'], queryFn: api.listCollections, enabled })
}

export function useCollection(id: number | null) {
  return useQuery({
    queryKey: ['collection', id],
    queryFn: () => api.getCollection(id!),
    enabled: id != null,
    // Links still being read get their title and summary a moment later.
    refetchInterval: (q) => (q.state.data?.items.some((i) => i.status === 'pending' || i.status === 'processing') ? 2000 : false),
  })
}

export function useCollectionMutations() {
  const qc = useQueryClient()
  const put = (c: CollectionDetail) => {
    qc.setQueryData(['collection', c.id], c)
    qc.invalidateQueries({ queryKey: ['collections'] })
  }
  return {
    create: useMutation({
      mutationFn: (v: { title: string; description?: string | null; is_public?: boolean; link_ids?: number[] }) => api.createCollection(v),
      onSuccess: put,
    }),
    update: useMutation({ mutationFn: (v: { id: number; patch: CollectionPatch }) => api.updateCollection(v.id, v.patch), onSuccess: put }),
    remove: useMutation({
      mutationFn: (id: number) => api.deleteCollection(id),
      onSuccess: (_, id) => { qc.removeQueries({ queryKey: ['collection', id] }); qc.invalidateQueries({ queryKey: ['collections'] }) },
    }),
    add: useMutation({ mutationFn: (v: { id: number; linkId: number }) => api.addToCollection(v.id, v.linkId), onSuccess: put }),
    drop: useMutation({ mutationFn: (v: { id: number; linkId: number }) => api.removeFromCollection(v.id, v.linkId), onSuccess: put }),
    caption: useMutation({ mutationFn: (v: { id: number; linkId: number; caption: string | null }) => api.setCaption(v.id, v.linkId, v.caption), onSuccess: put }),
    reorder: useMutation({ mutationFn: (v: { id: number; linkIds: number[] }) => api.reorderCollection(v.id, v.linkIds), onSuccess: put }),
  }
}

export type { Link }
