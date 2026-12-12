import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDownAZ, Flame, Info, Loader2, Network, Search, Tag, X } from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useTags } from '@/hooks/useTags';
import { useTagCounts } from '@/hooks/useTagCounts';
import { useTagThumbnails, type TagThumbnail } from '@/hooks/useTagThumbnails';
import { useAppStore } from '@/store';
import { libraryService } from '@/services/libraryService';
import { photoApi } from '@/services/photoApi';
import { filterTags } from '@/utils/tagSearch';
import { generateTagUrl } from '@/utils/tagUrls';
import {
  getAccentBorder,
  getAccentColor,
  getAccentHover,
  getAccentRing,
  getAccentText,
} from '@/utils/accentColors';

type TagSortMode = 'count' | 'alpha';

interface HoverPreviewState {
  tag: string;
  x: number;
  y: number;
  placeAbove: boolean;
  loading: boolean;
  photo: TagThumbnail | null;
}

const PREVIEW_MAX_WIDTH = 420;
const PREVIEW_MAX_HEIGHT = 440;

const TagCardThumbnail: React.FC<{
  thumbnail: TagThumbnail;
  accentTextClass: string;
}> = ({ thumbnail, accentTextClass }) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className="flex aspect-[4/3] w-full items-center justify-center bg-muted">
        <Tag className={`h-8 w-8 ${accentTextClass}`} />
      </div>
    );
  }

  return (
    <div className="aspect-[4/3] w-full overflow-hidden bg-muted">
      <img
        src={libraryService.getPhotoThumbnailUrl(thumbnail.id, thumbnail.name, 480)}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
      />
    </div>
  );
};

export const TagsPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    accentColor,
    setCurrentFolder,
    setCurrentTag,
    useTagThumbnails: tagThumbnailsEnabled,
    showTagHoverPreview,
  } = useAppStore(
    useShallow((state) => ({
      accentColor: state.accentColor,
      setCurrentFolder: state.setCurrentFolder,
      setCurrentTag: state.setCurrentTag,
      useTagThumbnails: state.useTagThumbnails,
      showTagHoverPreview: state.showTagHoverPreview,
    })),
  );

  // Clear active folder/tag after mounting /tags so navigating from a folder or
  // tag page never briefly triggers an "All Files" render in PhotoGrid.
  useEffect(() => {
    setCurrentFolder(null);
    setCurrentTag(null);
  }, [setCurrentFolder, setCurrentTag]);

  const { data: allTags = [], isLoading } = useTags();
  const { data: tagCounts = {} } = useTagCounts();
  const { thumbnails: tagThumbnails } = useTagThumbnails(Boolean(tagThumbnailsEnabled));

  const [searchTerm, setSearchTerm] = useState('');
  const [sortMode, setSortMode] = useState<TagSortMode>('count');
  const [hoverPreview, setHoverPreview] = useState<HoverPreviewState | null>(null);
  const previewRequestRef = useRef(0);

  const visibleTags = useMemo(() => {
    const matched = searchTerm.trim()
      ? filterTags(allTags, searchTerm, { limit: allTags.length })
      : [...allTags];

    if (sortMode === 'alpha') {
      matched.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    } else {
      matched.sort((a, b) => {
        const diff = (tagCounts[b] ?? 0) - (tagCounts[a] ?? 0);
        return diff !== 0 ? diff : a.localeCompare(b, undefined, { sensitivity: 'base' });
      });
    }
    return matched;
  }, [allTags, searchTerm, sortMode, tagCounts]);

  const handleOpenTag = (tag: string) => {
    setHoverPreview(null);
    setCurrentFolder(null);
    setCurrentTag(tag);
    navigate(generateTagUrl(tag));
  };

  const handlePreviewEnter = useCallback((tag: string, target: HTMLElement) => {
    const rect = target.getBoundingClientRect();
    const halfWidth = Math.min(PREVIEW_MAX_WIDTH, window.innerWidth - 24) / 2;
    const clampedX = Math.max(
      halfWidth + 12,
      Math.min(window.innerWidth - halfWidth - 12, rect.left + rect.width / 2),
    );
    const spaceAbove = rect.top;
    const spaceBelow = window.innerHeight - rect.bottom;
    const placeAbove = spaceAbove > spaceBelow && spaceAbove > 200;
    const y = placeAbove ? rect.top - 12 : rect.bottom + 12;

    const requestId = ++previewRequestRef.current;
    setHoverPreview({
      tag,
      x: clampedX,
      y,
      placeAbove,
      loading: true,
      photo: null,
    });

    const randomSeed = Math.floor(Math.random() * 1_000_000_000);
    photoApi
      .byTag(tag, {
        limit: 1,
        offset: 0,
        orderBy: 'random',
        orderDirection: 'desc',
        randomSeed,
      })
      .then((page) => {
        if (previewRequestRef.current !== requestId) return;
        const first = page.photos[0];
        setHoverPreview((prev) =>
          prev && prev.tag === tag
            ? {
                ...prev,
                loading: false,
                photo: first ? { id: first.id, name: first.name, ext: first.ext } : null,
              }
            : prev,
        );
      })
      .catch(() => {
        if (previewRequestRef.current !== requestId) return;
        setHoverPreview((prev) => (prev && prev.tag === tag ? { ...prev, loading: false } : prev));
      });
  }, []);

  const handlePreviewLeave = useCallback(() => {
    previewRequestRef.current += 1;
    setHoverPreview(null);
  }, []);

  const gridClassName = tagThumbnailsEnabled
    ? 'grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4'
    : 'grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5';

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-foreground">
            <Tag className={`h-6 w-6 ${getAccentText(accentColor)}`} />
            <span>Tags</span>
            {!isLoading && (
              <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-sm font-medium text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                {allTags.length}
              </span>
            )}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Browse and search all tags in your library.
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/network')}
          className={`inline-flex cursor-pointer items-center gap-2 self-start rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors sm:self-auto ${getAccentBorder(accentColor)} bg-white dark:bg-gray-900 ${getAccentText(accentColor)} ${getAccentHover(accentColor)}`}
        >
          <Network className="h-4 w-4" />
          <span>Tag Atlas</span>
        </button>
      </div>

      {/* Search & Sort Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div
          className={`flex flex-1 items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 focus-within:ring-2 ${getAccentRing(accentColor)}`}
        >
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filter tags…"
            aria-label="Filter tags"
            className="w-full border-0 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              aria-label="Clear tag search"
              className="cursor-pointer rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div
          className={`inline-flex self-start overflow-hidden rounded-lg border ${getAccentBorder(accentColor)} sm:self-auto`}
        >
          <button
            type="button"
            onClick={() => setSortMode('count')}
            aria-pressed={sortMode === 'count'}
            className={`inline-flex cursor-pointer items-center gap-1.5 px-3 py-2 text-sm font-medium transition-colors ${
              sortMode === 'count'
                ? `${getAccentColor(accentColor)} text-white`
                : 'bg-card text-muted-foreground hover:text-foreground'
            }`}
          >
            <Flame className="h-4 w-4" />
            <span>Most used</span>
          </button>
          <button
            type="button"
            onClick={() => setSortMode('alpha')}
            aria-pressed={sortMode === 'alpha'}
            className={`inline-flex cursor-pointer items-center gap-1.5 px-3 py-2 text-sm font-medium transition-colors ${
              sortMode === 'alpha'
                ? `${getAccentColor(accentColor)} text-white`
                : 'bg-card text-muted-foreground hover:text-foreground'
            }`}
          >
            <ArrowDownAZ className="h-4 w-4" />
            <span>A–Z</span>
          </button>
        </div>
      </div>

      {/* Results count when filtering */}
      {searchTerm.trim().length > 0 && !isLoading && (
        <p className="text-xs text-muted-foreground">
          Showing {visibleTags.length} of {allTags.length} tags
        </p>
      )}

      {/* Tag Grid */}
      {isLoading ? (
        <div className={gridClassName}>
          {Array.from({ length: tagThumbnailsEnabled ? 12 : 15 }).map((_, index) => (
            <div
              key={index}
              className={`${tagThumbnailsEnabled ? 'aspect-[4/3]' : 'h-11'} animate-pulse rounded-lg bg-gray-200 dark:bg-gray-800`}
            />
          ))}
        </div>
      ) : visibleTags.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-16 text-center">
          <Tag className="mb-3 h-10 w-10 text-muted-foreground/50" />
          <p className="text-base font-medium text-foreground">
            {searchTerm.trim() ? 'No matching tags' : 'No tags yet'}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {searchTerm.trim()
              ? 'Try a different search term.'
              : 'Tags added to items in your Eagle library will appear here.'}
          </p>
        </div>
      ) : (
        <div className={gridClassName}>
          {visibleTags.map((tag) => {
            const count = tagCounts[tag] ?? 0;
            const thumbnail = tagThumbnailsEnabled ? tagThumbnails[tag] : null;

            if (tagThumbnailsEnabled) {
              return (
                <div
                  key={tag}
                  className={`group flex flex-col overflow-hidden rounded-xl border border-border bg-card transition-all hover:border-transparent hover:ring-2 ${getAccentRing(accentColor)}`}
                >
                  <button
                    type="button"
                    onClick={() => handleOpenTag(tag)}
                    className="block w-full cursor-pointer text-left"
                  >
                    {thumbnail ? (
                      <TagCardThumbnail
                        thumbnail={thumbnail}
                        accentTextClass={getAccentText(accentColor)}
                      />
                    ) : (
                      <div className="flex aspect-[4/3] w-full items-center justify-center bg-muted">
                        <Tag className={`h-8 w-8 ${getAccentText(accentColor)}`} />
                      </div>
                    )}
                  </button>

                  <div className="flex items-center gap-1 px-3 py-2.5">
                    <button
                      type="button"
                      onClick={() => handleOpenTag(tag)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 text-left text-sm"
                    >
                      <span className="truncate font-medium text-foreground">{tag}</span>
                      <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                        {count}
                      </span>
                    </button>

                    {showTagHoverPreview && (
                      <button
                        type="button"
                        aria-label={`Preview random image for ${tag}`}
                        title="Hover to preview a random image"
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePreviewEnter(tag, e.currentTarget);
                        }}
                        onMouseEnter={(e) => handlePreviewEnter(tag, e.currentTarget)}
                        onMouseLeave={handlePreviewLeave}
                        onFocus={(e) => handlePreviewEnter(tag, e.currentTarget)}
                        onBlur={handlePreviewLeave}
                        className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <Info className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              );
            }

            return (
              <div
                key={tag}
                className={`group flex items-center gap-1 rounded-lg border border-border bg-card transition-all hover:border-transparent hover:ring-2 ${getAccentRing(accentColor)}`}
              >
                <button
                  type="button"
                  onClick={() => handleOpenTag(tag)}
                  className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 px-3 py-2.5 text-left text-sm"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Tag className={`h-3.5 w-3.5 shrink-0 ${getAccentText(accentColor)}`} />
                    <span className="truncate font-medium text-foreground">{tag}</span>
                  </span>
                  <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                    {count}
                  </span>
                </button>

                {showTagHoverPreview && (
                  <button
                    type="button"
                    aria-label={`Preview random image for ${tag}`}
                    title="Hover to preview a random image"
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePreviewEnter(tag, e.currentTarget);
                    }}
                    onMouseEnter={(e) => handlePreviewEnter(tag, e.currentTarget)}
                    onMouseLeave={handlePreviewLeave}
                    onFocus={(e) => handlePreviewEnter(tag, e.currentTarget)}
                    onBlur={handlePreviewLeave}
                    className="mr-1.5 flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                  >
                    <Info className="h-4 w-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Floating random-image preview popover (native aspect ratio, uncropped) */}
      {hoverPreview && (
        <div
          role="tooltip"
          className="pointer-events-none fixed z-50 overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
          style={{
            left: `${hoverPreview.x}px`,
            top: `${hoverPreview.y}px`,
            maxWidth: `min(${PREVIEW_MAX_WIDTH}px, calc(100vw - 24px))`,
            transform: hoverPreview.placeAbove ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
          }}
        >
          <div className="flex items-center justify-center bg-muted/60">
            {hoverPreview.loading ? (
              <div className="flex h-48 w-64 items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : hoverPreview.photo ? (
              <img
                src={libraryService.getPhotoThumbnailUrl(
                  hoverPreview.photo.id,
                  hoverPreview.photo.name,
                  800,
                )}
                alt={hoverPreview.photo.name}
                className="block h-auto w-auto object-contain"
                style={{
                  maxWidth: `min(${PREVIEW_MAX_WIDTH}px, calc(100vw - 24px))`,
                  maxHeight: `min(${PREVIEW_MAX_HEIGHT}px, 70vh)`,
                }}
              />
            ) : (
              <div className="flex h-36 w-56 items-center justify-center px-4 text-center text-xs text-muted-foreground">
                No preview available
              </div>
            )}
          </div>
          <div className="truncate border-t border-border px-3 py-2 text-xs text-muted-foreground">
            {hoverPreview.photo ? hoverPreview.photo.name : `#${hoverPreview.tag}`}
          </div>
        </div>
      )}
    </div>
  );
};

export default TagsPage;
