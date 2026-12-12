import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X, Tag, Link2, ExternalLink, Minimize2, Maximize2 } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import Masonry from 'react-masonry-css';
import { usePhotosByTag } from '@/hooks/usePhotosByTag';
import { usePhotosByTags } from '@/hooks/usePhotosByTags';
import { useAppStore } from '@/store';
import { libraryService } from '@/services/libraryService';
import { generateTagUrl } from '@/utils/tagUrls';
import type { PhotoMetadata } from '@/types';
import type { NetworkSelection } from '@/pages/network/types';

export interface NeighborConnection {
  tag: string;
  weight: number;
  color?: string;
}

interface TagPhotoPanelProps {
  selection: NetworkSelection;
  tagCount: number;
  neighbors: NeighborConnection[];
  accentHex: string;
  onSelectTag: (tag: string) => void;
  onSelectLink: (source: string, target: string) => void;
  onClose: () => void;
}

function PanelThumbnail({
  photo,
  accentHex,
  onOpen,
}: {
  photo: PhotoMetadata;
  accentHex: string;
  onOpen: (photo: PhotoMetadata) => void;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const aspectRatio = photo.width && photo.height && photo.height > 0 ? photo.width / photo.height : 1;

  useEffect(() => {
    const url = libraryService.getPhotoThumbnailUrl(photo.id, photo.name, 400);
    setSrc(url);
  }, [photo.id, photo.name]);

  return (
    <button
      type="button"
      onClick={() => onOpen(photo)}
      className="group relative w-full cursor-pointer overflow-hidden rounded-lg border border-border bg-muted transition-transform hover:scale-[1.01] focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      style={{
        aspectRatio: aspectRatio.toString(),
        ['--tw-ring-color' as string]: accentHex,
      }}
    >
      {src ? (
        <img
          src={src}
          srcSet={libraryService.getPhotoThumbnailSrcSet(photo.id, photo.name, [300, 600])}
          sizes="(max-width: 600px) 45vw, 22vw"
          alt={photo.name}
          className="h-full w-full object-cover"
          loading="lazy"
          onError={(event) => {
            const fallback = libraryService.getPhotoDisplayUrl(photo.id, photo.ext, photo.name);
            if (event.currentTarget.src !== new URL(fallback, window.location.href).href) {
              event.currentTarget.src = fallback;
            }
          }}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">…</div>
      )}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent p-2 opacity-0 transition-opacity group-hover:opacity-100">
        <p className="truncate text-left text-[10px] text-white">{photo.name}</p>
      </div>
    </button>
  );
}

export function TagPhotoPanel({
  selection,
  tagCount,
  neighbors,
  accentHex,
  onSelectTag,
  onSelectLink,
  onClose,
}: TagPhotoPanelProps) {
  const navigate = useNavigate();
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const {
    setCurrentTag,
    setCurrentFolder,
    setFilters,
    setSearchQuery,
    setDetailedPhoto,
    setNavigationList,
    saveScrollPosition,
    tagNetworkSettings,
    setTagNetworkSettings,
  } = useAppStore();
  const panelSize = tagNetworkSettings.panelSize ?? 'compact';
  const setPanelSize = (size: 'compact' | 'expanded') => setTagNetworkSettings({ panelSize: size });
  const isExpanded = panelSize === 'expanded';

  const singleTag = selection?.kind === 'tag' ? selection.tag : null;
  const linkTags = selection?.kind === 'link' ? [selection.source, selection.target] : [];

  const tagQuery = usePhotosByTag({
    tag: singleTag,
    enabled: selection?.kind === 'tag',
  });

  const tagsQuery = usePhotosByTags({
    tags: linkTags,
    enabled: selection?.kind === 'link',
  });

  const activeQuery = selection?.kind === 'tag' ? tagQuery : tagsQuery;
  const photos = useMemo(
    () => activeQuery.data?.pages.flatMap((page) => page.photos) ?? [],
    [activeQuery.data?.pages],
  );
  const totalCount = selection?.kind === 'link' ? tagsQuery.total : tagCount;

  const fetchNextPageRef = useRef(activeQuery.fetchNextPage);
  const hasNextPageRef = useRef(activeQuery.hasNextPage);
  const isFetchingRef = useRef(activeQuery.isFetchingNextPage);
  fetchNextPageRef.current = activeQuery.fetchNextPage;
  hasNextPageRef.current = activeQuery.hasNextPage;
  isFetchingRef.current = activeQuery.isFetchingNextPage;

  useEffect(() => {
    const sentinel = loadMoreRef.current;
    if (!sentinel || !selection) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && hasNextPageRef.current && !isFetchingRef.current) {
          fetchNextPageRef.current();
        }
      },
      { rootMargin: '200px' },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [selection, activeQuery.hasNextPage, activeQuery.isFetchingNextPage]);

  const handleOpenPhoto = useCallback(
    (photo: PhotoMetadata) => {
      saveScrollPosition(0);
      setCurrentFolder(null);
      if (selection?.kind === 'tag') {
        setCurrentTag(selection.tag);
      } else if (selection?.kind === 'link') {
        setCurrentTag(null);
      }
      setNavigationList(photos.map((p) => p.id));
      setDetailedPhoto(photo.id);
    },
    [
      selection,
      photos,
      saveScrollPosition,
      setCurrentFolder,
      setCurrentTag,
      setNavigationList,
      setDetailedPhoto,
    ],
  );

  const handleBrowseTag = () => {
    if (selection?.kind !== 'tag') return;
    navigate(generateTagUrl(selection.tag));
  };

  const handleOpenLinkInGallery = () => {
    if (selection?.kind !== 'link') return;
    setCurrentFolder(null);
    setCurrentTag(null);
    setSearchQuery('');
    setFilters({ tags: [selection.source, selection.target], fileTypes: [] });
    navigate('/all');
  };

  return (
    <AnimatePresence>
      {selection && (
        <motion.aside
          initial={{ x: 640, opacity: 0 }}
          animate={{ x: 0, opacity: 1 }}
          exit={{ x: 640, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 320, damping: 32 }}
          className={`absolute right-0 top-0 z-20 flex h-full w-full flex-col border-l border-border bg-card/95 text-foreground shadow-2xl backdrop-blur-xl transition-[width] duration-200 ease-out ${
            isExpanded ? 'sm:w-[min(960px,74vw)]' : 'sm:w-[min(440px,44vw)]'
          }`}
          aria-label="Selected tag or connection items"
        >
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-border p-4">
            <div className="min-w-0 flex-1">
              {selection.kind === 'tag' ? (
                <>
                  <div className="mb-1 flex items-center gap-2 text-muted-foreground">
                    <Tag className="h-3.5 w-3.5 shrink-0" style={{ color: accentHex }} />
                    <span className="text-[11px] font-medium uppercase tracking-wide">Selected tag</span>
                  </div>
                  <h2 className="truncate text-lg font-semibold">#{selection.tag}</h2>
                </>
              ) : (
                <>
                  <div className="mb-1.5 flex items-center gap-2 text-muted-foreground">
                    <Link2 className="h-3.5 w-3.5 shrink-0" style={{ color: accentHex }} />
                    <span className="text-[11px] font-medium uppercase tracking-wide">
                      Images matching both tags
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectTag(selection.source)}
                      className="cursor-pointer rounded-lg border border-border bg-muted/70 px-2.5 py-1 text-xs font-semibold transition-colors hover:bg-muted"
                    >
                      #{selection.source}
                    </button>
                    <span className="text-xs font-bold" style={{ color: accentHex }}>
                      +
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectTag(selection.target)}
                      className="cursor-pointer rounded-lg border border-border bg-muted/70 px-2.5 py-1 text-xs font-semibold transition-colors hover:bg-muted"
                    >
                      #{selection.target}
                    </button>
                  </div>
                </>
              )}
              <p className="mt-1.5 text-xs text-muted-foreground">
                {activeQuery.loading && photos.length === 0
                  ? 'Counting matching items…'
                  : `${totalCount.toLocaleString()} ${totalCount === 1 ? 'item' : 'items'} in library`}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <div
                role="group"
                aria-label="Sidebar layout"
                className="inline-flex items-center rounded-lg border border-border bg-muted/50 p-0.5"
              >
                <button
                  type="button"
                  onClick={() => setPanelSize('compact')}
                  aria-pressed={!isExpanded}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                    !isExpanded
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Minimize2 className="h-3 w-3" />
                  <span>Compact</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPanelSize('expanded')}
                  aria-pressed={isExpanded}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                    isExpanded
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Maximize2 className="h-3 w-3" />
                  <span>Expanded</span>
                </button>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="cursor-pointer rounded-lg p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                aria-label="Close panel"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Action bar */}
          <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
            <span className="text-xs text-muted-foreground">
              {selection.kind === 'tag' ? 'Items with this tag' : 'Matching both tags'}
            </span>
            {selection.kind === 'tag' ? (
              <button
                type="button"
                onClick={handleBrowseTag}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
              >
                Browse tag
                <ExternalLink className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleOpenLinkInGallery}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
              >
                Open in gallery
                <ExternalLink className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Strongest connections strip when inspecting a single tag */}
          {selection.kind === 'tag' && neighbors.length > 0 && (
            <div className="border-b border-border px-4 py-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Strongest connections
                </span>
                <span className="text-[10px] text-muted-foreground">Click to view shared images</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {neighbors.slice(0, 10).map((neighbor) => (
                  <button
                    key={neighbor.tag}
                    type="button"
                    onClick={() => onSelectLink(selection.tag, neighbor.tag)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-border bg-muted/50 px-2.5 py-1 text-xs transition-colors hover:border-foreground/30 hover:bg-muted"
                  >
                    {neighbor.color && (
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: neighbor.color }}
                      />
                    )}
                    <span className="max-w-[130px] truncate font-medium">#{neighbor.tag}</span>
                    <span className="text-[10px] tabular-nums text-muted-foreground">
                      {neighbor.weight}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Photo Masonry */}
          <div className="flex-1 overflow-y-auto p-3">
            {activeQuery.loading && photos.length === 0 && (
              <div className="flex h-36 items-center justify-center text-sm text-muted-foreground">
                Loading photos…
              </div>
            )}

            {activeQuery.error && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-400">
                {activeQuery.error}
              </div>
            )}

            {!activeQuery.loading && !activeQuery.error && photos.length === 0 && (
              <div className="flex h-36 items-center justify-center text-center text-sm text-muted-foreground">
                {selection.kind === 'tag'
                  ? 'No photos found for this tag.'
                  : 'No photos found matching both tags.'}
              </div>
            )}

            {photos.length > 0 && (
              <>
                <Masonry
                  breakpointCols={isExpanded ? { default: 4, 1100: 3, 720: 2 } : { default: 2 }}
                  className="my-masonry-grid"
                  columnClassName="my-masonry-grid_column"
                >
                  {photos.map((photo) => (
                    <div key={photo.id}>
                      <PanelThumbnail photo={photo} accentHex={accentHex} onOpen={handleOpenPhoto} />
                    </div>
                  ))}
                </Masonry>
                <div ref={loadMoreRef} className="h-4" />
                {activeQuery.isFetchingNextPage && (
                  <div className="flex items-center justify-center py-4 text-xs text-muted-foreground">
                    Loading more…
                  </div>
                )}
              </>
            )}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
