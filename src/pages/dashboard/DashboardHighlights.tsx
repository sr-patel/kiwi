import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Clock, Folder, HardDrive, Shuffle, Sparkles, Tag } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '@/store';
import { photoApi } from '@/services/photoApi';
import { libraryService } from '@/services/libraryService';
import { useRecursiveFolderCounts } from '@/hooks/useInfinitePhotos';
import { useFolderThumbnails } from '@/hooks/useFolderThumbnails';
import { generateFolderUrl } from '@/utils/folderUrls';
import { formatBytes } from '@/utils/formatBytes';
import type { FolderNode, PhotoMetadata } from '@/types';
import type { DashboardStats } from './types';

function flattenFolders(nodes: FolderNode[]): FolderNode[] {
  const result: FolderNode[] = [];
  const walk = (list: FolderNode[]) => {
    for (const node of list) {
      result.push(node);
      if (node.children?.length) walk(node.children);
    }
  };
  walk(nodes);
  return result;
}

const PhotoStripCard: React.FC<{
  photo: PhotoMetadata;
  onClick: () => void;
}> = ({ photo, onClick }) => {
  const [failed, setFailed] = useState(false);

  return (
    <button
      type="button"
      onClick={onClick}
      title={photo.name}
      className="group relative aspect-square overflow-hidden rounded-lg border border-border bg-muted text-left transition-all hover:border-foreground/30 hover:shadow-md focus-visible:outline-none focus-visible:ring-2"
    >
      {failed ? (
        <div className="flex h-full w-full items-center justify-center p-2 text-center text-xs text-muted-foreground">
          <span className="line-clamp-2">{photo.name}</span>
        </div>
      ) : (
        <img
          src={libraryService.getPhotoThumbnailUrl(photo.id, photo.name, 300)}
          alt={photo.name}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
        />
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent px-2 py-1.5 opacity-0 transition-opacity group-hover:opacity-100">
        <p className="truncate text-[11px] font-medium text-white">{photo.name}</p>
      </div>
    </button>
  );
};

interface DashboardHighlightsProps {
  stats: DashboardStats;
  accentHex: string;
}

export const DashboardHighlights: React.FC<DashboardHighlightsProps> = ({ stats, accentHex }) => {
  const navigate = useNavigate();
  const {
    folderTree,
    setCurrentFolder,
    setCurrentTag,
    setDetailedPhoto,
    setNavigationList,
    setSortOptions,
    setFilters,
  } = useAppStore(
    useShallow((state) => ({
      folderTree: state.folderTree,
      setCurrentFolder: state.setCurrentFolder,
      setCurrentTag: state.setCurrentTag,
      setDetailedPhoto: state.setDetailedPhoto,
      setNavigationList: state.setNavigationList,
      setSortOptions: state.setSortOptions,
      setFilters: state.setFilters,
    })),
  );

  const [randomSeed, setRandomSeed] = useState<number>(() => Math.floor(Math.random() * 1_000_000));

  const recentQuery = useQuery({
    queryKey: ['kiwi', 'dashboard', 'recent'],
    queryFn: ({ signal }) =>
      photoApi.list(null, { limit: 10, offset: 0, orderBy: 'date', orderDirection: 'desc', signal }),
    staleTime: 60_000,
  });

  const randomQuery = useQuery({
    queryKey: ['kiwi', 'dashboard', 'random', randomSeed],
    queryFn: ({ signal }) =>
      photoApi.list(null, {
        limit: 8,
        offset: 0,
        orderBy: 'random',
        orderDirection: 'desc',
        randomSeed,
        signal,
      }),
    staleTime: 5 * 60_000,
  });

  const largestQuery = useQuery({
    queryKey: ['kiwi', 'dashboard', 'largest'],
    queryFn: ({ signal }) =>
      photoApi.list(null, { limit: 5, offset: 0, orderBy: 'size', orderDirection: 'desc', signal }),
    staleTime: 5 * 60_000,
  });

  const { data: folderCounts = {} } = useRecursiveFolderCounts();

  const topFolders = useMemo(() => {
    if (!folderTree?.length) return [];
    return flattenFolders(folderTree)
      .map((folder) => ({ folder, count: folderCounts[folder.id] ?? 0 }))
      .filter((entry) => entry.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 6);
  }, [folderTree, folderCounts]);

  const topFolderIds = useMemo(() => topFolders.map((entry) => entry.folder.id), [topFolders]);
  const { thumbnails: folderThumbnails } = useFolderThumbnails(topFolderIds, topFolderIds.length > 0);

  const openPhotoFromList = (photos: PhotoMetadata[], photoId: string) => {
    setNavigationList(photos.map((p) => p.id));
    setDetailedPhoto(photoId);
  };

  const openAllSorted = (field: 'date' | 'size' | 'random') => {
    setCurrentFolder(null);
    setCurrentTag(null);
    setFilters({ tags: [], fileTypes: [] });
    setSortOptions({
      field,
      direction: 'desc',
      randomSeed: field === 'random' ? Date.now() : undefined,
    });
    navigate('/all');
  };

  const openFolder = (folder: FolderNode) => {
    setCurrentTag(null);
    setCurrentFolder(folder.id);
    if (folderTree) {
      navigate(generateFolderUrl(folder, folderTree));
    }
  };

  const recentPhotos = recentQuery.data?.photos ?? [];
  const randomPhotos = randomQuery.data?.photos ?? [];
  const largestPhotos = largestQuery.data?.photos ?? [];

  const summary = stats.analytics?.summary;
  const taggedCount = summary?.taggedPhotos ?? 0;
  const untaggedCount = Math.max(0, stats.totalPhotos - taggedCount);
  const taggedPct = stats.totalPhotos > 0 ? Math.round((taggedCount / stats.totalPhotos) * 100) : 0;

  return (
    <div className="space-y-5">
      {/* Recently Added */}
      <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
        <div className="mb-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4" style={{ color: accentHex }} />
            <div>
              <h3 className="text-base font-semibold text-foreground">Recently Added</h3>
              <p className="text-xs text-muted-foreground">Newest items in your library</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openAllSorted('date')}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <span>View all</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {recentQuery.isLoading ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5 lg:grid-cols-10">
            {Array.from({ length: 10 }).map((_, idx) => (
              <div key={idx} className="aspect-square animate-pulse rounded-lg bg-muted" />
            ))}
          </div>
        ) : recentPhotos.length > 0 ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5 lg:grid-cols-10">
            {recentPhotos.map((photo) => (
              <PhotoStripCard
                key={photo.id}
                photo={photo}
                onClick={() => openPhotoFromList(recentPhotos, photo.id)}
              />
            ))}
          </div>
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">No items indexed yet.</p>
        )}
      </section>

      {/* Rediscover (Random Highlights) */}
      <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
        <div className="mb-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4" style={{ color: accentHex }} />
            <div>
              <h3 className="text-base font-semibold text-foreground">Rediscover</h3>
              <p className="text-xs text-muted-foreground">Random highlights from across your library</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setRandomSeed(Math.floor(Math.random() * 1_000_000))}
            disabled={randomQuery.isFetching}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
          >
            <Shuffle className={`h-3.5 w-3.5 ${randomQuery.isFetching ? 'animate-spin' : ''}`} />
            <span>Shuffle</span>
          </button>
        </div>

        {randomQuery.isLoading ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={idx} className="aspect-square animate-pulse rounded-lg bg-muted" />
            ))}
          </div>
        ) : randomPhotos.length > 0 ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
            {randomPhotos.map((photo) => (
              <PhotoStripCard
                key={photo.id}
                photo={photo}
                onClick={() => openPhotoFromList(randomPhotos, photo.id)}
              />
            ))}
          </div>
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">No items to show.</p>
        )}
      </section>

      {/* Top Folders + Library Health & Largest Files */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Top Folders */}
        <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
          <div className="mb-3.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Folder className="h-4 w-4" style={{ color: accentHex }} />
              <div>
                <h3 className="text-base font-semibold text-foreground">Top Folders</h3>
                <p className="text-xs text-muted-foreground">Largest collections by item count</p>
              </div>
            </div>
          </div>

          {topFolders.length > 0 ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {topFolders.map(({ folder, count }) => {
                const thumb = folderThumbnails[folder.id];
                return (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() => openFolder(folder)}
                    className="group flex cursor-pointer flex-col overflow-hidden rounded-lg border border-border bg-muted/40 text-left transition-all hover:border-foreground/25 hover:shadow-sm"
                  >
                    <div className="aspect-[16/10] w-full overflow-hidden bg-muted">
                      {thumb ? (
                        <img
                          src={libraryService.getPhotoThumbnailUrl(thumb.id, thumb.name, 320)}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center">
                          <Folder className="h-6 w-6 text-muted-foreground/60" />
                        </div>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-1.5 px-2.5 py-2">
                      <span className="truncate text-xs font-medium text-foreground">{folder.name}</span>
                      <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                        {count.toLocaleString()}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">No folders with items yet.</p>
          )}
        </section>

        {/* Library Health & Largest Files */}
        <section className="rounded-xl border border-border bg-card p-5 shadow-sm flex flex-col justify-between gap-4">
          <div>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Tag className="h-4 w-4" style={{ color: accentHex }} />
                <div>
                  <h3 className="text-base font-semibold text-foreground">Library Health</h3>
                  <p className="text-xs text-muted-foreground">Tagging coverage and largest files</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate('/tags')}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <span>Browse tags</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="rounded-lg bg-muted/50 p-3">
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">Tagged items</span>
                <span className="tabular-nums text-muted-foreground">
                  {taggedCount.toLocaleString()} / {stats.totalPhotos.toLocaleString()} ({taggedPct}%)
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full transition-all"
                  style={{ width: `${taggedPct}%`, backgroundColor: accentHex }}
                />
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {untaggedCount === 0
                  ? 'Every item in your library has at least one tag.'
                  : `${untaggedCount.toLocaleString()} untagged ${untaggedCount === 1 ? 'item' : 'items'}`}
              </p>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <HardDrive className="h-3.5 w-3.5" />
                Largest Files
              </span>
              <button
                type="button"
                onClick={() => openAllSorted('size')}
                className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                Sort all by size
              </button>
            </div>

            {largestPhotos.length > 0 ? (
              <div className="space-y-1.5">
                {largestPhotos.map((photo) => (
                  <button
                    key={photo.id}
                    type="button"
                    onClick={() => openPhotoFromList(largestPhotos, photo.id)}
                    className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted/70"
                  >
                    <img
                      src={libraryService.getPhotoThumbnailUrl(photo.id, photo.name, 100)}
                      alt=""
                      loading="lazy"
                      className="h-8 w-8 shrink-0 rounded bg-muted object-cover"
                    />
                    <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
                      {photo.name}
                    </span>
                    <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase text-muted-foreground">
                      {photo.ext}
                    </span>
                    <span className="shrink-0 text-xs font-medium tabular-nums text-muted-foreground">
                      {formatBytes(photo.size)}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="py-4 text-center text-xs text-muted-foreground">No file size data yet.</p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
