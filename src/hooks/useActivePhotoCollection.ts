import { useCallback, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store';
import { useInfinitePhotos } from './useInfinitePhotos';
import { usePhotosByTag } from './usePhotosByTag';
import { useSearchPhotos } from './useSearchPhotos';

export type ActivePhotoMode = 'tag' | 'search' | 'folder';

const EMPTY_EXCLUDE_TAGS: readonly string[] = [];

/**
 * Single source of truth for the currently displayed paginated photo collection.
 * Shared between PhotoGrid and DetailedPhotoModal so both read and paginate the
 * exact same React Query cache across folder, tag, and search modes.
 */
export function useActivePhotoCollection() {
  const {
    currentFolder,
    currentTag,
    searchQuery,
    sortOptions,
    fileTypes,
    rawExcludeTags,
    color,
    colorThreshold,
  } = useAppStore(
    useShallow((state) => ({
      currentFolder: state.currentFolder,
      currentTag: state.currentTag,
      searchQuery: state.searchQuery,
      sortOptions: state.sortOptions,
      fileTypes: state.filters.fileTypes,
      rawExcludeTags: state.filters.excludeTags,
      color: state.filters.color ?? null,
      colorThreshold: state.filters.colorThreshold ?? 55,
    })),
  );

  const excludeTags = rawExcludeTags ?? EMPTY_EXCLUDE_TAGS;

  const trimmedSearch = searchQuery.trim();
  const hasSearchOrFilter = trimmedSearch.length > 0 || Boolean(color) || excludeTags.length > 0;
  const mode: ActivePhotoMode = hasSearchOrFilter ? 'search' : currentTag ? 'tag' : 'folder';
  const randomSeed = sortOptions.field === 'random' ? sortOptions.randomSeed : undefined;

  const folderPhotosQuery = useInfinitePhotos(currentFolder, {
    field: sortOptions.field,
    direction: sortOptions.direction,
    randomSeed,
    enabled: mode === 'folder',
  });

  const tagPhotosQuery = usePhotosByTag({
    tag: currentTag,
    limit: 50,
    sortField: sortOptions.field,
    sortDirection: sortOptions.direction,
    randomSeed,
    enabled: mode === 'tag',
  });

  const searchPhotosQuery = useSearchPhotos({
    query: searchQuery,
    type: fileTypes.length > 0 ? fileTypes[0] : null,
    limit: 50,
    sortField: sortOptions.field,
    sortDirection: sortOptions.direction,
    randomSeed,
    enabled: mode === 'search',
    folderId: currentFolder,
    tag: currentTag,
    excludeTags,
    color,
    colorThreshold,
  });

  const activeQuery =
    mode === 'tag'
      ? tagPhotosQuery
      : mode === 'search'
        ? searchPhotosQuery
        : folderPhotosQuery;

  const activePages = activeQuery.data?.pages;

  const photos = useMemo(
    () => (activePages ?? []).flatMap((page) => page.photos),
    [activePages],
  );

  const firstPage = activePages?.[0];
  const totalPhotos = typeof firstPage?.total === 'number' ? firstPage.total : 0;
  const totalSize = typeof firstPage?.totalSize === 'number' ? firstPage.totalSize : 0;

  const totalLoaded = useMemo(() => {
    if (!activePages) return 0;
    const seen = new Set<string>();
    for (const page of activePages) {
      for (const photo of page.photos) seen.add(photo.id);
    }
    return seen.size;
  }, [activePages]);

  const effectiveHasNextPage =
    sortOptions.field === 'random' || mode === 'tag'
      ? totalLoaded < totalPhotos && totalPhotos > 0
      : Boolean(activeQuery.hasNextPage);

  const { fetchNextPage: fetchNextTagPage } = tagPhotosQuery;
  const { fetchNextPage: fetchNextSearchPage } = searchPhotosQuery;
  const { fetchNextPage: fetchNextFolderPage } = folderPhotosQuery;

  const fetchNextPage = useCallback(() => {
    if (mode === 'tag') return fetchNextTagPage();
    if (mode === 'search') return fetchNextSearchPage();
    return fetchNextFolderPage();
  }, [mode, fetchNextTagPage, fetchNextSearchPage, fetchNextFolderPage]);

  return {
    mode,
    photos,
    totalPhotos,
    totalSize,
    totalLoaded,
    isLoading: activeQuery.isLoading,
    isSearching: mode === 'search' && searchPhotosQuery.loading,
    isFetchingNextPage: activeQuery.isFetchingNextPage,
    hasNextPage: Boolean(activeQuery.hasNextPage),
    effectiveHasNextPage,
    fetchNextPage,
    refetch: activeQuery.refetch,
    error: activeQuery.error,
  };
}
