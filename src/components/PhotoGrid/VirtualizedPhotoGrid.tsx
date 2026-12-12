import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useWindowVirtualizer } from '@tanstack/react-virtual';
import type { PhotoMetadata, ThumbnailSize } from '@/types';

export interface VirtualizedPhotoGridHandle {
  scrollToIndex: (index: number) => void;
}

interface VirtualizedPhotoGridProps {
  photos: PhotoMetadata[];
  thumbnailSize: ThumbnailSize;
  isMobile: boolean;
  showFilenames: boolean;
  accentSpinnerClass: string;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  pausePagination: boolean;
  onLoadMore: () => void;
  renderCard: (photo: PhotoMetadata, index: number) => React.ReactNode;
  gridRef?: React.RefObject<VirtualizedPhotoGridHandle | null>;
}

const COLUMNS_BY_SIZE: Record<ThumbnailSize, readonly [number, number, number, number, number, number]> = {
  // Breakpoints: <=400, <=600, <=900, <=1200, <=1600, >1600
  xs: [3, 4, 6, 9, 11, 13],
  small: [2, 3, 5, 7, 8, 10],
  medium: [2, 2, 3, 4, 5, 6],
  large: [1, 2, 2, 3, 4, 4],
  xl: [1, 1, 2, 2, 3, 3],
};

export function columnCountFor(width: number, size: ThumbnailSize): number {
  const cols = COLUMNS_BY_SIZE[size] ?? COLUMNS_BY_SIZE.medium;
  if (width <= 400) return cols[0];
  if (width <= 600) return cols[1];
  if (width <= 900) return cols[2];
  if (width <= 1200) return cols[3];
  if (width <= 1600) return cols[4];
  return cols[5];
}

const DEFAULT_FALLBACK_WIDTH = 1200;
const FILENAME_FOOTER_PX = 36;

export const VirtualizedPhotoGrid: React.FC<VirtualizedPhotoGridProps> = ({
  photos,
  thumbnailSize,
  isMobile,
  showFilenames,
  accentSpinnerClass,
  hasNextPage,
  isFetchingNextPage,
  pausePagination,
  onLoadMore,
  renderCard,
  gridRef,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [containerWidth, setContainerWidth] = useState<number>(() =>
    typeof window !== 'undefined' && window.innerWidth > 0
      ? window.innerWidth
      : DEFAULT_FALLBACK_WIDTH,
  );
  const [scrollMargin, setScrollMargin] = useState(0);

  // Measure the container width and top offset relative to the document so
  // useWindowVirtualizer aligns accurately below the toolbar and subfolders.
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateMetrics = () => {
      const rect = el.getBoundingClientRect();
      const measuredWidth = rect.width > 0 ? rect.width : window.innerWidth || DEFAULT_FALLBACK_WIDTH;
      setContainerWidth((prev) => (Math.abs(prev - measuredWidth) > 1 ? measuredWidth : prev));
      const top = rect.top + window.scrollY;
      setScrollMargin((prev) => (Math.abs(prev - top) > 1 ? top : prev));
    };

    updateMetrics();
    const observer = new ResizeObserver(updateMetrics);
    observer.observe(el);
    window.addEventListener('resize', updateMetrics, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateMetrics);
    };
  }, [thumbnailSize]);

  const gap = thumbnailSize === 'xs' ? 6 : isMobile ? 8 : 12;
  const lanes = columnCountFor(containerWidth, thumbnailSize);
  const columnWidth = Math.max(60, (containerWidth - gap * (lanes - 1)) / lanes);

  const estimateSize = useCallback(
    (index: number) => {
      const photo = photos[index];
      if (!photo) return 240;
      const rawRatio =
        photo.width && photo.height && photo.width > 0 && photo.height > 0
          ? photo.height / photo.width
          : 0.75;
      const clampedRatio = Math.min(2.6, Math.max(0.35, rawRatio));
      return Math.round(columnWidth * clampedRatio) + (showFilenames ? FILENAME_FOOTER_PX : 0);
    },
    [photos, columnWidth, showFilenames],
  );

  const virtualizer = useWindowVirtualizer({
    count: photos.length,
    lanes,
    estimateSize,
    gap,
    overscan: Math.max(lanes * 2, 6),
    scrollMargin,
    initialRect: { width: containerWidth, height: 900 },
    getItemKey: (index) => photos[index]?.id ?? index,
  });

  // Expose scrollToIndex for roving keyboard navigation.
  useEffect(() => {
    if (!gridRef) return;
    gridRef.current = {
      scrollToIndex: (index: number) => {
        virtualizer.scrollToIndex(index, { align: 'auto' });
      },
    };
    return () => {
      gridRef.current = null;
    };
  }, [gridRef, virtualizer]);

  // Re-measure when layout density changes.
  useEffect(() => {
    virtualizer.measure();
  }, [lanes, columnWidth, showFilenames, virtualizer]);

  const virtualItems = virtualizer.getVirtualItems();

  // Single unified pagination trigger: fetch the next page whenever the last
  // visible virtual item approaches the end of the loaded list.
  const lastVirtualIndex = virtualItems[virtualItems.length - 1]?.index ?? -1;
  const loadAheadThreshold = Math.max(lanes * 3, 12);

  useEffect(() => {
    if (pausePagination || !hasNextPage || isFetchingNextPage) return;
    if (photos.length === 0) return;
    if (lastVirtualIndex >= photos.length - 1 - loadAheadThreshold) {
      onLoadMore();
    }
  }, [
    pausePagination,
    hasNextPage,
    isFetchingNextPage,
    photos.length,
    lastVirtualIndex,
    loadAheadThreshold,
    onLoadMore,
  ]);

  const totalHeight = virtualizer.getTotalSize();

  return (
    <div ref={containerRef} className="w-full">
      <div className="relative w-full" style={{ height: `${totalHeight}px` }}>
        {virtualItems.map((virtualItem) => {
          const photo = photos[virtualItem.index];
          if (!photo) return null;

          const laneStyle: React.CSSProperties =
            lanes === 1
              ? {
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  transform: `translateY(${virtualItem.start - scrollMargin}px)`,
                }
              : {
                  position: 'absolute',
                  top: 0,
                  left: `calc(${virtualItem.lane} * (100% + ${gap}px) / ${lanes})`,
                  width: `calc((100% - ${(lanes - 1) * gap}px) / ${lanes})`,
                  transform: `translateY(${virtualItem.start - scrollMargin}px)`,
                };

          return (
            <div
              key={virtualItem.key}
              data-index={virtualItem.index}
              ref={virtualizer.measureElement}
              style={laneStyle}
            >
              {renderCard(photo, virtualItem.index)}
            </div>
          );
        })}
      </div>

      {isFetchingNextPage && (
        <div className="flex items-center justify-center py-8">
          <div className={`animate-spin rounded-full h-8 w-8 border-b-2 ${accentSpinnerClass}`} />
        </div>
      )}
    </div>
  );
};
