import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ForceGraphData, TagNetworkGraph } from '@/pages/network/types';
import { kiwiApi } from '@/services/kiwiApi';
import { queryKeys } from './queryKeys';

export const DETAIL_PRESETS = [
  { label: 'Core (Top 40)', description: 'The main recurring themes', minTagCount: 12, maxNodes: 40 },
  {
    label: 'Balanced (Up to 85)',
    description: 'A clear map with useful depth',
    minTagCount: 6,
    maxNodes: 85,
  },
  {
    label: 'Detailed (Up to 160)',
    description: 'Deeper sub-clusters and niches',
    minTagCount: 4,
    maxNodes: 160,
  },
  { label: 'Broad (Up to 320)', description: 'Wide library exploration', minTagCount: 2, maxNodes: 320 },
  { label: 'Everything (Up to 650)', description: 'Full tag network', minTagCount: 1, maxNodes: 650 },
] as const;

export type ConnectionStrength = 'focused' | 'balanced' | 'broad';

export const CONNECTION_PROFILES: Record<
  ConnectionStrength,
  { label: string; minScore: number; maxDegree: number }
> = {
  focused: { label: 'Strongest', minScore: 0.22, maxDegree: 4 },
  balanced: { label: 'Balanced', minScore: 0.12, maxDegree: 6 },
  broad: { label: 'More links', minScore: 0.07, maxDegree: 8 },
};

function presetForDetailLevel(level: number) {
  const index = Math.min(Math.max(Math.round(level), 0), DETAIL_PRESETS.length - 1);
  return DETAIL_PRESETS[index];
}

function minTagCountForDetailLevel(level: number): number {
  return presetForDetailLevel(level).minTagCount;
}

function maxNodesForDetailLevel(level: number): number {
  return presetForDetailLevel(level).maxNodes;
}

async function fetchTagNetwork(
  minTagCount: number,
  maxNodes: number,
  connectionStrength: ConnectionStrength,
  signal?: AbortSignal,
): Promise<TagNetworkGraph> {
  const profile = CONNECTION_PROFILES[connectionStrength];
  const params = new URLSearchParams({
    minTagCount: String(minTagCount),
    minWeight: '2',
    maxNodes: String(maxNodes),
    megaTagPct: '0.35',
    pmiThreshold: '0.5',
    minScore: String(profile.minScore),
    maxDegree: String(profile.maxDegree),
  });
  return kiwiApi.tags.network(params, signal);
}

export function useTagCoOccurrences(
  detailLevel: number,
  connectionStrength: ConnectionStrength = 'balanced',
) {
  const minTagCount = minTagCountForDetailLevel(detailLevel);
  const maxNodes = maxNodesForDetailLevel(detailLevel);
  const query = useQuery({
    queryKey: queryKeys.tagNetwork(minTagCount, maxNodes, connectionStrength),
    queryFn: ({ signal }) => fetchTagNetwork(minTagCount, maxNodes, connectionStrength, signal),
    placeholderData: (previous) => previous,
    staleTime: 5 * 60_000,
    gcTime: 30 * 60_000,
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

  const graphData: ForceGraphData | null = useMemo(
    () =>
      query.data
        ? {
            nodes: query.data.nodes,
            links: query.data.links,
            interLinks: query.data.interLinks,
            clusters: query.data.clusters,
          }
        : null,
    [query.data],
  );

  return {
    graphData,
    stats: query.data?.stats ?? null,
    minTagCount,
    maxNodes,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isPlaceholderData: query.isPlaceholderData,
    isError: query.isError,
    error: query.error,
    refetch: () => void query.refetch(),
  };
}
