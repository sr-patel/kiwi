import { keepPreviousData, useInfiniteQuery, type InfiniteData } from '@tanstack/react-query';
import type { PaginatedPhotosResponse } from '@/types';
import { useAppStore } from '@/store';
import { queryKeys } from '@/hooks/queryKeys';
import { photoApi } from '@/services/photoApi';

interface UseSearchPhotosOptions {
  query: string;
  type?: string | null;
  limit?: number;
  sortField?: string;
  sortDirection?: 'asc' | 'desc';
  folderId?: string | null;
  tag?: string | null;
  excludeTags?: readonly string[];
  color?: string | null;
  colorThreshold?: number;
  enabled?: boolean;
  randomSeed?: number;
}

export function useSearchPhotos({
  query,
  type = null,
  limit = 50,
  sortField = 'mtime',
  sortDirection = 'desc',
  folderId = null,
  tag = null,
  excludeTags = [],
  color = null,
  colorThreshold = 55,
  enabled = true,
  randomSeed,
}: UseSearchPhotosOptions) {
  const requestPageSize = useAppStore((state) => state.requestPageSize);
  const pageSize = requestPageSize || limit;
  const trimmedQuery = query.trim();
  const hasSearchOrFilter = trimmedQuery.length > 0 || Boolean(color) || excludeTags.length > 0;
  const result = useInfiniteQuery<
    PaginatedPhotosResponse,
    Error,
    InfiniteData<PaginatedPhotosResponse, number>,
    ReturnType<typeof queryKeys.search>,
    number
  >({
    queryKey: queryKeys.search(
      trimmedQuery,
      type,
      folderId,
      tag,
      sortField,
      sortDirection,
      randomSeed,
      excludeTags,
      color,
      colorThreshold,
    ),
    initialPageParam: 0,
    enabled: enabled && hasSearchOrFilter,
    queryFn: ({ pageParam, signal }) =>
      photoApi.search(
        trimmedQuery,
        { type, folderId, tag, excludeTags, color, colorThreshold },
        {
          limit: pageSize,
          offset: pageParam,
          orderBy: sortField,
          orderDirection: sortDirection,
          randomSeed,
          signal,
        },
      ),
    getNextPageParam: (page, pages) =>
      page.hasMore ? pages.reduce((count, current) => count + current.photos.length, 0) : undefined,
    placeholderData: keepPreviousData,
    staleTime: 2 * 60_000,
  });

  return { ...result, loading: result.isLoading, error: result.error?.message ?? null };
}
