import { useCallback, useMemo, useState } from 'react';
import {
  ChevronDown,
  LocateFixed,
  Network,
  Pause,
  Play,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Tags,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useAppStore } from '@/store';
import { getAccentHex } from '@/utils/accentColors';
import {
  CONNECTION_PROFILES,
  DETAIL_PRESETS,
  useTagCoOccurrences,
  type ConnectionStrength,
} from '@/hooks/useTagCoOccurrences';
import { TagForceGraph } from '@/pages/network/ForceGraph';
import { TagPhotoPanel, type NeighborConnection } from '@/pages/network/TagPhotoPanel';
import type { NetworkSelection } from '@/pages/network/types';

function isConnectionStrength(value: unknown): value is ConnectionStrength {
  return value === 'focused' || value === 'balanced' || value === 'broad';
}

function TagNetworkPage() {
  const { theme, accentColor, tagNetworkSettings, setTagNetworkSettings } = useAppStore();
  const accentHex = getAccentHex(accentColor);
  const isDark = theme === 'dark';

  const detailLevel = Math.min(
    DETAIL_PRESETS.length - 1,
    Math.max(0, Math.round(tagNetworkSettings.detailLevel ?? 1)),
  );
  const connectionStrength: ConnectionStrength = isConnectionStrength(
    tagNetworkSettings.connectionStrength,
  )
    ? tagNetworkSettings.connectionStrength
    : 'balanced';
  const showInterLinks = tagNetworkSettings.showInterLinks ?? true;
  const showLabels = tagNetworkSettings.showLabels ?? true;

  const { graphData, isLoading, isFetching, isError, error, refetch } = useTagCoOccurrences(
    detailLevel,
    connectionStrength,
  );

  const [selection, setSelection] = useState<NetworkSelection>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [controlsOpen, setControlsOpen] = useState(false);
  const [minWeight, setMinWeight] = useState(2);
  const [physicsRunning, setPhysicsRunning] = useState(true);
  const [fitRequest, setFitRequest] = useState(0);
  const [reheatRequest, setReheatRequest] = useState(0);
  const [zoomRequest, setZoomRequest] = useState<{ id: number; factor: number } | null>(null);
  const [visibleCounts, setVisibleCounts] = useState({ nodes: 0, links: 0, maxWeight: 10 });

  const handleVisibleCountsChange = useCallback(
    (counts: { nodes: number; links: number; maxWeight: number }) => {
      setVisibleCounts(counts);
    },
    [],
  );

  const selectTag = useCallback((tag: string | null) => {
    setSelection(tag ? { kind: 'tag', tag } : null);
    setSearchQuery('');
  }, []);

  const selectLink = useCallback((source: string, target: string) => {
    setSelection({ kind: 'link', source, target });
    setSearchQuery('');
  }, []);

  const clearSelection = useCallback(() => {
    setSelection(null);
  }, []);

  const changeGraphSettings = (patch: Parameters<typeof setTagNetworkSettings>[0]) => {
    setSelection(null);
    setTagNetworkSettings(patch);
  };

  const selectedTag = selection?.kind === 'tag' ? selection.tag : null;
  const selectedLink =
    selection?.kind === 'link' ? { source: selection.source, target: selection.target } : null;

  const selectedTagCount = useMemo(() => {
    if (!selectedTag || !graphData) return 0;
    return graphData.nodes.find((node) => node.id === selectedTag)?.count ?? 0;
  }, [graphData, selectedTag]);

  // Strongest neighbors for the currently selected tag so users can jump straight to a connection
  const selectedTagNeighbors = useMemo<NeighborConnection[]>(() => {
    if (!selectedTag || !graphData) return [];
    const nodeColorById = new Map(graphData.nodes.map((n) => [n.id, n.color]));
    const allLinks = showInterLinks ? [...graphData.links, ...graphData.interLinks] : graphData.links;
    const neighbors = new Map<string, NeighborConnection>();
    for (const link of allLinks) {
      if (link.weight < minWeight) continue;
      if (link.source === selectedTag) {
        const existing = neighbors.get(link.target);
        if (!existing || link.weight > existing.weight) {
          neighbors.set(link.target, {
            tag: link.target,
            weight: link.weight,
            color: nodeColorById.get(link.target),
          });
        }
      } else if (link.target === selectedTag) {
        const existing = neighbors.get(link.source);
        if (!existing || link.weight > existing.weight) {
          neighbors.set(link.source, {
            tag: link.source,
            weight: link.weight,
            color: nodeColorById.get(link.source),
          });
        }
      }
    }
    return [...neighbors.values()].sort((a, b) => b.weight - a.weight);
  }, [graphData, selectedTag, showInterLinks, minWeight]);

  const searchResults = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query || !graphData) return [];
    return graphData.nodes
      .filter((node) => node.id.toLowerCase().includes(query))
      .sort((a, b) => {
        const aStarts = a.id.toLowerCase().startsWith(query) ? 0 : 1;
        const bStarts = b.id.toLowerCase().startsWith(query) ? 0 : 1;
        return aStarts - bStarts || b.count - a.count;
      })
      .slice(0, 8);
  }, [graphData, searchQuery]);

  const maxSliderWeight = Math.min(Math.max(visibleCounts.maxWeight, 10), 50);
  const clampedMinWeight = Math.min(minWeight, maxSliderWeight);

  const surface = isDark
    ? 'border-zinc-800/90 bg-zinc-950/88 text-zinc-100'
    : 'border-zinc-200/90 bg-white/92 text-zinc-900';
  const muted = isDark ? 'text-zinc-400' : 'text-zinc-500';
  const canvasBackground = isDark ? 'bg-zinc-950' : 'bg-slate-50';

  return (
    <div
      className={`relative h-[calc(100vh-4rem)] w-full overflow-hidden ${canvasBackground} ${isDark ? 'text-zinc-100' : 'text-zinc-900'}`}
    >
      {/* Interactive Weighted Force-Directed Canvas */}
      <div className="h-full w-full">
        {graphData && graphData.nodes.length > 0 && (
          <TagForceGraph
            graphData={graphData}
            selectedTag={selectedTag}
            selectedLink={selectedLink}
            onSelectTag={selectTag}
            onSelectLink={selectLink}
            onClearSelection={clearSelection}
            showInterLinks={showInterLinks}
            showLabels={showLabels}
            minWeight={clampedMinWeight}
            physicsRunning={physicsRunning}
            reheatRequest={reheatRequest}
            fitRequest={fitRequest}
            zoomRequest={zoomRequest}
            accentHex={accentHex}
            isDark={isDark}
            onVisibleCountsChange={handleVisibleCountsChange}
          />
        )}

        {isLoading && !graphData && (
          <div className={`flex h-full items-center justify-center ${canvasBackground}`}>
            <div className="text-center">
              <div
                className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl"
                style={{ backgroundColor: `${accentHex}20` }}
              >
                <Network className="h-6 w-6 animate-pulse" style={{ color: accentHex }} />
              </div>
              <p className="text-sm font-medium">Building weighted tag network…</p>
              <p className={`mt-1 text-xs ${muted}`}>
                Computing tag co-occurrences and layout forces.
              </p>
            </div>
          </div>
        )}

        {isError && !graphData && (
          <div className={`flex h-full items-center justify-center p-6 ${canvasBackground}`}>
            <div className={`max-w-md rounded-2xl border p-6 text-center shadow-xl ${surface}`}>
              <p className="text-sm text-red-400">
                {error instanceof Error ? error.message : 'The tag atlas could not be loaded.'}
              </p>
              <button
                type="button"
                onClick={refetch}
                className="mt-4 cursor-pointer rounded-lg px-4 py-2 text-sm font-medium text-white"
                style={{ backgroundColor: accentHex }}
              >
                Try again
              </button>
            </div>
          </div>
        )}

        {!isLoading && !isError && graphData?.nodes.length === 0 && (
          <div className={`flex h-full items-center justify-center p-6 ${canvasBackground}`}>
            <div className="max-w-md text-center">
              <Tags className={`mx-auto h-8 w-8 ${muted}`} />
              <p className="mt-3 text-sm font-medium">No tag relationships found at this detail level</p>
              <button
                type="button"
                onClick={() => changeGraphSettings({ detailLevel: DETAIL_PRESETS.length - 1 })}
                className="mt-3 cursor-pointer text-sm font-medium"
                style={{ color: accentHex }}
              >
                Include smaller tags
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Top Floating Controls */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-3 p-3 sm:p-4">
        {/* Left: Compact Title, Search & Collapsible Controls Dropdown */}
        <div
          className={`pointer-events-auto w-[min(24rem,calc(100vw-6.5rem))] rounded-2xl border p-2.5 shadow-xl backdrop-blur-xl ${surface}`}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <div
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                style={{ backgroundColor: `${accentHex}20` }}
              >
                <Network className="h-4 w-4" style={{ color: accentHex }} />
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-sm font-semibold leading-tight">Tag Atlas</h1>
                <p className={`truncate text-[11px] tabular-nums ${muted}`}>
                  {visibleCounts.nodes} tags · {visibleCounts.links} links
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setControlsOpen((prev) => !prev)}
              aria-expanded={controlsOpen}
              aria-label="Toggle graph controls"
              className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                controlsOpen
                  ? 'border-transparent text-white shadow-sm'
                  : isDark
                    ? 'border-zinc-800 bg-zinc-900/80 text-zinc-200 hover:bg-zinc-800'
                    : 'border-zinc-200 bg-zinc-100/80 text-zinc-700 hover:bg-zinc-200/70'
              }`}
              style={controlsOpen ? { backgroundColor: accentHex } : undefined}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Filters</span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform duration-150 ${controlsOpen ? 'rotate-180' : ''}`}
              />
            </button>
          </div>

          {/* Search */}
          <div className="relative">
            <Search className={`pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 ${muted}`} />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && searchResults[0]) selectTag(searchResults[0].id);
                if (event.key === 'Escape') setSearchQuery('');
              }}
              placeholder="Jump to a tag…"
              className={`h-8 w-full rounded-xl border border-zinc-500/20 bg-zinc-500/5 pl-8 pr-8 text-xs outline-none transition focus:border-zinc-500/50 ${isDark ? 'placeholder:text-zinc-500' : 'placeholder:text-zinc-400'}`}
              aria-label="Find a tag in the atlas"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className={`absolute right-2 top-1.5 cursor-pointer rounded-md p-0.5 ${muted}`}
                aria-label="Clear tag search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            {searchQuery.trim() && (
              <div
                className={`absolute left-0 right-0 top-10 z-30 overflow-hidden rounded-xl border shadow-2xl ${surface}`}
              >
                {searchResults.length > 0 ? (
                  searchResults.map((node) => (
                    <button
                      type="button"
                      key={node.id}
                      onClick={() => selectTag(node.id)}
                      className="flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-2 text-left text-xs hover:bg-zinc-500/10"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: node.color }}
                        />
                        <span className="truncate font-medium">#{node.id}</span>
                      </span>
                      <span className={`shrink-0 tabular-nums ${muted}`}>
                        {node.count.toLocaleString()}
                      </span>
                    </button>
                  ))
                ) : (
                  <p className={`px-3 py-2.5 text-xs ${muted}`}>No visible tag matches this search.</p>
                )}
              </div>
            )}
          </div>

          {/* Collapsible Controls Dropdown */}
          {controlsOpen && (
            <div className="mt-2.5 border-t border-zinc-500/15 pt-2.5">
              <div className="grid grid-cols-2 gap-2">
                <label className="min-w-0">
                  <span className={`mb-1 block text-[10px] font-medium uppercase tracking-wide ${muted}`}>
                    Tag scope
                  </span>
                  <select
                    value={detailLevel}
                    onChange={(event) => changeGraphSettings({ detailLevel: Number(event.target.value) })}
                    className="h-8 w-full cursor-pointer rounded-lg border border-zinc-500/20 bg-transparent px-2 text-xs outline-none"
                  >
                    {DETAIL_PRESETS.map((preset, index) => (
                      <option
                        key={preset.label}
                        value={index}
                        className={isDark ? 'bg-zinc-950 text-zinc-100' : 'bg-white text-zinc-900'}
                      >
                        {preset.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="min-w-0">
                  <span className={`mb-1 block text-[10px] font-medium uppercase tracking-wide ${muted}`}>
                    Connection density
                  </span>
                  <select
                    value={connectionStrength}
                    onChange={(event) =>
                      changeGraphSettings({ connectionStrength: event.target.value as ConnectionStrength })
                    }
                    className="h-8 w-full cursor-pointer rounded-lg border border-zinc-500/20 bg-transparent px-2 text-xs outline-none"
                  >
                    {Object.entries(CONNECTION_PROFILES).map(([value, profile]) => (
                      <option
                        key={value}
                        value={value}
                        className={isDark ? 'bg-zinc-950 text-zinc-100' : 'bg-white text-zinc-900'}
                      >
                        {profile.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="mt-2.5 flex items-center gap-2.5">
                <span className={`shrink-0 text-[11px] ${muted}`}>Min shared</span>
                <input
                  type="range"
                  min={1}
                  max={maxSliderWeight}
                  step={1}
                  value={clampedMinWeight}
                  onChange={(event) => setMinWeight(Number(event.target.value))}
                  aria-label="Minimum shared images per connection"
                  className="h-1.5 flex-1 cursor-pointer accent-current"
                  style={{ color: accentHex }}
                />
                <span className="w-7 text-right text-xs font-semibold tabular-nums">
                  {clampedMinWeight}+
                </span>
              </div>

              <div className="mt-2 flex items-center gap-4 pt-0.5 text-xs">
                <label className={`flex cursor-pointer items-center gap-1.5 ${muted}`}>
                  <input
                    type="checkbox"
                    checked={showLabels}
                    onChange={(event) => setTagNetworkSettings({ showLabels: event.target.checked })}
                    style={{ accentColor: accentHex }}
                  />
                  Labels
                </label>
                <label className={`flex cursor-pointer items-center gap-1.5 ${muted}`}>
                  <input
                    type="checkbox"
                    checked={showInterLinks}
                    onChange={(event) => setTagNetworkSettings({ showInterLinks: event.target.checked })}
                    style={{ accentColor: accentHex }}
                  />
                  Cross-group bridges
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Right: Physics & Viewport Controls */}
        <div
          className={`pointer-events-auto flex flex-col gap-1 rounded-2xl border p-1.5 shadow-xl backdrop-blur-xl sm:flex-row ${surface}`}
        >
          <button
            type="button"
            onClick={() => setPhysicsRunning((prev) => !prev)}
            className={`cursor-pointer rounded-xl p-2 transition-colors hover:bg-zinc-500/10 ${muted}`}
            title={physicsRunning ? 'Pause physics' : 'Resume physics'}
            aria-label={physicsRunning ? 'Pause physics' : 'Resume physics'}
          >
            {physicsRunning ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setPhysicsRunning(true);
              setReheatRequest((value) => value + 1);
            }}
            className={`cursor-pointer rounded-xl p-2 transition-colors hover:bg-zinc-500/10 ${muted}`}
            title="Re-energize force layout"
            aria-label="Re-energize force layout"
          >
            <Sparkles className="h-4 w-4" />
          </button>
          <div className="hidden w-px bg-zinc-500/20 sm:block" />
          <button
            type="button"
            onClick={() => setZoomRequest({ id: Date.now(), factor: 1.28 })}
            className={`cursor-pointer rounded-xl p-2 transition-colors hover:bg-zinc-500/10 ${muted}`}
            title="Zoom in (+)"
            aria-label="Zoom in"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setZoomRequest({ id: Date.now(), factor: 1 / 1.28 })}
            className={`cursor-pointer rounded-xl p-2 transition-colors hover:bg-zinc-500/10 ${muted}`}
            title="Zoom out (-)"
            aria-label="Zoom out"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setFitRequest((value) => value + 1)}
            className={`cursor-pointer rounded-xl p-2 transition-colors hover:bg-zinc-500/10 ${muted}`}
            title="Fit network to view (0)"
            aria-label="Fit network to view"
          >
            <LocateFixed className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={refetch}
            className={`cursor-pointer rounded-xl p-2 transition-colors hover:bg-zinc-500/10 ${muted}`}
            title="Refresh tag data"
            aria-label="Refresh tag data"
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      {/* Bottom Hint Bar */}
      <div className="pointer-events-none absolute bottom-3 left-3 z-10 hidden sm:block">
        <div
          className={`flex items-center gap-3 rounded-xl border px-3 py-1.5 text-[11px] shadow-lg backdrop-blur-xl ${surface}`}
        >
          <span className={muted}>
            <strong className={isDark ? 'text-zinc-200' : 'text-zinc-800'}>Thicker lines</strong> = more shared images
          </span>
          <span className="h-3 w-px bg-zinc-500/25" />
          <span className={muted}>
            <strong className={isDark ? 'text-zinc-200' : 'text-zinc-800'}>Click a line</strong> to view images with both tags
          </span>
          <span className="h-3 w-px bg-zinc-500/25" />
          <span className={muted}>
            <strong className={isDark ? 'text-zinc-200' : 'text-zinc-800'}>Drag nodes</strong> to explore
          </span>
        </div>
      </div>

      {/* Photo Drawer for Selected Tag or Selected Connection */}
      <TagPhotoPanel
        selection={selection}
        tagCount={selectedTagCount}
        neighbors={selectedTagNeighbors}
        accentHex={accentHex}
        onSelectTag={(tag) => selectTag(tag)}
        onSelectLink={selectLink}
        onClose={clearSelection}
      />
    </div>
  );
}

export default TagNetworkPage;
