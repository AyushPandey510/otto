import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isProcessing, type LinkQuery, type LinkUpdate } from '@linkvault/api-client';
import { api } from './api';

export type Filters = Pick<LinkQuery, 'q' | 'category' | 'tag'>;

export function useLinks(filters: Filters) {
  return useInfiniteQuery({
    queryKey: ['links', filters],
    queryFn: ({ pageParam }) => api.listLinks({ ...filters, cursor: pageParam, limit: 30 }),
    initialPageParam: null as number | null,
    getNextPageParam: (last) => last.next_cursor,
    refetchInterval: (q) => (q.state.data?.pages.some((p) => p.items.some(isProcessing)) ? 1500 : false),
  });
}

export const useCategories = () => useQuery({ queryKey: ['categories'], queryFn: api.listCategories });

export function useLinkMutations() {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['links'] });
    qc.invalidateQueries({ queryKey: ['categories'] });
  };
  return {
    save: useMutation({
      mutationFn: (v: { url: string; note?: string | null; source?: 'share' | 'api' }) =>
        api.saveLink(v.url, { note: v.note, source: v.source ?? 'api' }),
      onSuccess: refresh,
    }),
    update: useMutation({ mutationFn: (v: { id: number; patch: LinkUpdate }) => api.updateLink(v.id, v.patch), onSuccess: refresh }),
    remove: useMutation({ mutationFn: (id: number) => api.deleteLink(id), onSuccess: refresh }),
    reprocess: useMutation({ mutationFn: (id: number) => api.reprocess(id), onSuccess: refresh }),
  };
}
