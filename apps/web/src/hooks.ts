import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isProcessing, type Link, type LinkQuery, type LinkUpdate } from '@linkvault/api-client'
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
    remove: useMutation({ mutationFn: (id: number) => api.deleteLink(id), onSuccess: refresh }),
    reprocess: useMutation({ mutationFn: (id: number) => api.reprocess(id), onSuccess: put }),
    addCategory: useMutation({ mutationFn: (name: string) => api.addCategory(name), onSuccess: refresh }),
    deleteCategory: useMutation({ mutationFn: (id: number) => api.deleteCategory(id), onSuccess: refresh }),
  }
}

export type { Link }
