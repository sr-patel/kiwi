import { useQuery } from '@tanstack/react-query';
import { queryKeys } from './queryKeys';
import { kiwiApi } from '@/services/kiwiApi';

export type TagThumbnail = { id: string; name: string; ext: string };

/**
 * Random representative photo for each tag, fetched in a single request.
 */
export function useTagThumbnails(enabled: boolean) {
  const query = useQuery({
    queryKey: queryKeys.tagThumbnails(),
    queryFn: ({ signal }) => kiwiApi.tags.thumbnails(signal),
    enabled,
    staleTime: 10 * 60_000,
  });

  return {
    thumbnails: query.data ?? {},
    loading: query.isLoading,
  };
}
