import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useAppStore } from '@/store';
import { useShallow } from 'zustand/react/shallow';
import { libraryService } from '@/services/libraryService';
import { X, ArrowLeft, ArrowRight, Loader2 } from 'lucide-react';
import { useActivePhotoCollection } from '@/hooks/useActivePhotoCollection';
import { useTagCounts } from '@/hooks/useTagCounts';
import { useMediaPreload } from '@/hooks/useMediaPreload';
import { getFileTypeInfo, shouldUseFileCard } from '@/utils/fileTypes';
import { generateTagUrl } from '@/utils/tagUrls';
import { findFolderById, generateFolderUrl } from '@/utils/folderUrls';
import type { PhotoMetadata } from '@/types';
import { calculateContainedMediaSize, type MediaDimensions } from '@/utils/mediaSizing';
import { useNavigate } from 'react-router-dom';
import { kiwiApi } from '@/services/kiwiApi';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '@/hooks/queryKeys';
import { PhotoInfoBox } from './PhotoInfoBox';
import { FileViewer } from './FileViewer';
import { VideoControlsOverlay, VideoViewer } from './VideoViewer';
import { ImageViewControls, ImageViewer, ImageZoomControls } from './ImageViewer';

export const DetailedPhotoModal: React.FC = () => {
  const navigate = useNavigate();
  const {
    detailedPhoto,
    setDetailedPhoto,
    currentFolder,
    currentTag,
    sortOptions,
    folderTree,
    setCurrentFolder,
    setCurrentTag,
    setFilters,
    setSearchQuery,
    saveScrollPosition,
    filters,
    searchQuery,
    navigationList,
    infoBoxSize,
    transitionEffect = 'slide',
    accentColor,
    viewMode = 'fit',
    setViewMode,
    detailScrollBehavior = 'zoom',
    setDetailScrollBehavior,
  } = useAppStore(
    useShallow((state) => ({
      detailedPhoto: state.detailedPhoto,
      setDetailedPhoto: state.setDetailedPhoto,
      currentFolder: state.currentFolder,
      currentTag: state.currentTag,
      sortOptions: state.sortOptions,
      folderTree: state.folderTree,
      setCurrentFolder: state.setCurrentFolder,
      setCurrentTag: state.setCurrentTag,
      setFilters: state.setFilters,
      setSearchQuery: state.setSearchQuery,
      saveScrollPosition: state.saveScrollPosition,
      filters: state.filters,
      searchQuery: state.searchQuery,
      navigationList: state.navigationList,
      infoBoxSize: state.infoBoxSize,
      transitionEffect: state.transitionEffect,
      accentColor: state.accentColor,
      viewMode: state.detailViewMode,
      setViewMode: state.setDetailViewMode,
      detailScrollBehavior: state.detailScrollBehavior,
      setDetailScrollBehavior: state.setDetailScrollBehavior,
    })),
  );
  const MIN_ZOOM = 0.5;
  const MAX_ZOOM = 8;

  const [photo, setPhoto] = React.useState<PhotoMetadata | null>(null);
  const [currentIndex, setCurrentIndex] = React.useState<number>(-1);
  const [zoom, setZoom] = React.useState<number>(1);
  const [pan, setPan] = React.useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = React.useState<boolean>(false);
  const [isWheelInteracting, setIsWheelInteracting] = React.useState<boolean>(false);
  const zoomRef = React.useRef<number>(1);
  const panRef = React.useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const wheelIdleTimerRef = React.useRef<number | null>(null);
  const suppressNextClickRef = React.useRef<boolean>(false);
  const dragRef = React.useRef<{
    active: boolean;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
    moved: boolean;
  }>({
    active: false,
    startClientX: 0,
    startClientY: 0,
    startPanX: 0,
    startPanY: 0,
    moved: false,
  });

  zoomRef.current = zoom;
  panRef.current = pan;
  const modalRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!detailedPhoto) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    requestAnimationFrame(() => modalRef.current?.focus());
    return () => previousFocus?.focus();
  }, [detailedPhoto]);
  const imageRef = React.useRef<HTMLDivElement>(null);
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const imageContainerRef = React.useRef<HTMLDivElement>(null);
  const [mediaViewport, setMediaViewport] = React.useState<MediaDimensions>({ width: 0, height: 0 });
  const [renderedImageDimensions, setRenderedImageDimensions] = React.useState<MediaDimensions | null>(null);
  const [hasVerticalOverflow, setHasVerticalOverflow] = React.useState<boolean>(false);
  const [hasHorizontalOverflow, setHasHorizontalOverflow] = React.useState<boolean>(false);
  const [horizontalMaxScroll, setHorizontalMaxScroll] = React.useState<number>(0);
  const [isVideoLoop, setIsVideoLoop] = React.useState<boolean>(false);
  const [isVideoMuted, setIsVideoMuted] = React.useState<boolean>(true);
  const [videoVolume, setVideoVolume] = React.useState<number>(1);
  const [playbackRate, setPlaybackRate] = React.useState<number>(1);
  const [isInfoBoxVisible, setIsInfoBoxVisible] = React.useState<boolean>(true);
  const [videoDimensions, setVideoDimensions] = React.useState<{ width: number; height: number } | null>(
    null,
  );
  const [videoProgress, setVideoProgress] = React.useState<number>(0);
  const [videoDuration, setVideoDuration] = React.useState<number>(0);
  const [isSeeking, setIsSeeking] = React.useState<boolean>(false);
  const [pendingNavigation, setPendingNavigation] = React.useState<{
    direction: 'next';
    anchorId: string;
  } | null>(null);
  const [isFullResReady, setIsFullResReady] = React.useState(false);
  const [isLoadingFullRes, setIsLoadingFullRes] = React.useState(false);
  const [thumbnailFailed, setThumbnailFailed] = React.useState(false);

  // Touch/swipe support for mobile navigation with animations
  const [touchStart, setTouchStart] = React.useState<{ x: number; y: number } | null>(null);
  const [touchEnd, setTouchEnd] = React.useState<{ x: number; y: number } | null>(null);
  const [swipeOffset, setSwipeOffset] = React.useState<number>(0);
  const [isSwipeTransitioning, setIsSwipeTransitioning] = React.useState<boolean>(false);
  const minSwipeDistance = 80; // Minimum swipe distance in pixels

  // Direction of the last navigation: +1 = forward (new image enters from the
  // right), -1 = backward (enters from the left).
  const [direction, setDirection] = React.useState<1 | -1>(1);

  // Preload cache for next/previous images
  const preloadCacheRef = React.useRef<Set<string>>(new Set());

  // Edge arrow visibility based on mouse proximity
  const [isNearLeftEdge, setIsNearLeftEdge] = React.useState<boolean>(false);
  const [isNearRightEdge, setIsNearRightEdge] = React.useState<boolean>(false);
  const edgeRevealThreshold = 96; // px from screen edge to reveal arrows

  const handleRootMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const x = e.clientX;
    const vw = window.innerWidth;
    setIsNearLeftEdge(x <= edgeRevealThreshold);
    setIsNearRightEdge(x >= vw - edgeRevealThreshold);
  };

  // Get tag counts for displaying in tags
  const { data: tagCounts = {} } = useTagCounts();

  // Debug logging (disabled for performance)
  // console.log('DetailedPhotoModal render:', { detailedPhoto, currentFolder, currentTag, sortOptions });

  const {
    photos: collectionPhotos,
    effectiveHasNextPage: hasNextPageAvailable,
    isFetchingNextPage,
    fetchNextPage,
  } = useActivePhotoCollection();

  const triggerFetchNextPage = React.useCallback(() => {
    if (hasNextPageAvailable && !isFetchingNextPage) {
      fetchNextPage();
    }
  }, [hasNextPageAvailable, isFetchingNextPage, fetchNextPage]);

  // Source of truth for navigation order: preserve captured navigationList order
  // when available, otherwise use the active collection directly.
  const unionPool = React.useMemo(() => {
    const map = new Map<string, PhotoMetadata>();
    for (const item of collectionPhotos) {
      if (item && !map.has(item.id)) map.set(item.id, item);
    }
    return map;
  }, [collectionPhotos]);

  const photos = React.useMemo(() => {
    if (navigationList && navigationList.length > 0) {
      const ordered: PhotoMetadata[] = [];
      for (const id of navigationList) {
        const p = unionPool.get(id);
        if (p) ordered.push(p);
      }
      if (ordered.length > 0) return ordered;
    }
    return collectionPhotos;
  }, [navigationList, unionPool, collectionPhotos]);

  const preloadWindow = React.useMemo(() => {
    if (currentIndex < 0) return photo ? [photo] : [];
    return [photos[currentIndex], photos[currentIndex - 1], photos[currentIndex + 1]].filter(Boolean);
  }, [currentIndex, photo, photos]);
  useMediaPreload(preloadWindow, 3);

  // Debug logging (disabled for performance)
  // console.log('DetailedPhotoModal photos data:', {
  //   photosLength: photos.length,
  //   usingSearchResults: searchQuery.trim().length > 0,
  //   currentTag,
  //   currentFolder,
  //   firstPhotoId: photos[0]?.id,
  //   detailedPhoto
  // });

  const detailedPhotoRef = React.useRef<string | null>(detailedPhoto);
  useEffect(() => {
    detailedPhotoRef.current = detailedPhoto;
  }, [detailedPhoto]);
  const photoIsInList = Boolean(detailedPhoto && photos.some((candidate) => candidate.id === detailedPhoto));
  const directPhotoQuery = useQuery({
    queryKey: queryKeys.photo(detailedPhoto),
    queryFn: ({ signal }) => kiwiApi.photos.metadata(detailedPhoto!, signal),
    enabled: Boolean(detailedPhoto && photos.length > 0 && !photoIsInList),
  });

  useEffect(() => {
    if (!detailedPhoto) {
      setPhoto(null);
      setCurrentIndex(-1);
      preloadCacheRef.current.clear();
      return;
    }

    // If we have a navigationList, derive index from it for stability
    if (navigationList && navigationList.length > 0) {
      const navIdx = navigationList.indexOf(detailedPhoto);
      if (navIdx !== -1) setCurrentIndex(navIdx);
    }

    // Also compute index within our current assembled photos array
    const idx = photos.findIndex((p) => p.id === detailedPhoto);

    if (idx !== -1) {
      // Photo found in current dataset
      setCurrentIndex(idx);
      setPhoto(photos[idx]);
    } else if (directPhotoQuery.data) {
      setPhoto(directPhotoQuery.data as PhotoMetadata);
      setCurrentIndex(-1);
    } else {
      setPhoto(null);
      setCurrentIndex(-1);
    }
  }, [detailedPhoto, directPhotoQuery.data, navigationList, photos]);

  useEffect(() => {
    if (!pendingNavigation) return;
    if (pendingNavigation.direction === 'next') {
      const anchorIndex = photos.findIndex((p) => p.id === pendingNavigation.anchorId);
      if (anchorIndex !== -1 && anchorIndex < photos.length - 1) {
        setPendingNavigation(null);
        setDetailedPhoto(photos[anchorIndex + 1].id);
      }
    }
  }, [pendingNavigation, photos, setDetailedPhoto]);

  useEffect(() => {
    if (!pendingNavigation) return;
    if (!hasNextPageAvailable && !isFetchingNextPage) {
      setPendingNavigation(null);
    }
  }, [pendingNavigation, hasNextPageAvailable, isFetchingNextPage]);

  const closeModal = () => {
    setDetailedPhoto(null);
  };

  const handleModalClick = (e: React.MouseEvent) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    // Only close if clicking on the background, not on the image or controls
    if (e.target === e.currentTarget) {
      closeModal();
    }
  };

  const performTransition = (direction: 'next' | 'prev', callback: () => void) => {
    if (transitionEffect === 'none' || zoom > 1) {
      callback();
      return;
    }

    setIsSwipeTransitioning(true);
    // Slide: -window.innerWidth for next (slide left), window.innerWidth for prev (slide right)
    const offset = direction === 'next' ? -window.innerWidth : window.innerWidth;
    setSwipeOffset(offset);

    setTimeout(() => {
      callback();
      setSwipeOffset(0);
      setIsSwipeTransitioning(false);
    }, 250); // Match CSS transition duration
  };

  const navigateToPhoto = (photoId: string | null, move: 'next' | 'prev') => {
    if (!photoId) {
      setDetailedPhoto(null);
      return;
    }
    setDirection(move === 'next' ? 1 : -1);
    setDetailedPhoto(photoId);
  };

  const showPrev = () => {
    if (navigationList && navigationList.length > 0 && detailedPhoto) {
      const idx = navigationList.indexOf(detailedPhoto);
      if (idx > 0) {
        navigateToPhoto(navigationList[idx - 1], 'prev');
        return;
      }
    }
    if (photos.length && currentIndex > 0) {
      navigateToPhoto(photos[currentIndex - 1].id, 'prev');
    } else if (currentIndex === -1 && photos.length > 0) {
      navigateToPhoto(photos[photos.length - 1].id, 'prev');
    }
  };
  const showNext = () => {
    if (navigationList && navigationList.length > 0 && detailedPhoto) {
      const idx = navigationList.indexOf(detailedPhoto);
      if (idx !== -1 && idx < navigationList.length - 1) {
        navigateToPhoto(navigationList[idx + 1], 'next');
        return;
      }
      // Fall through when at the end of navigation list so we can load more items
    }
    if (photos.length && currentIndex >= 0 && currentIndex < photos.length - 1) {
      navigateToPhoto(photos[currentIndex + 1].id, 'next');
      return;
    }
    if (currentIndex === -1 && photos.length > 0) {
      navigateToPhoto(photos[0].id, 'next');
      return;
    }
    if (hasNextPageAvailable && detailedPhoto) {
      if (!pendingNavigation) {
        setPendingNavigation({ direction: 'next', anchorId: detailedPhoto });
      }
      triggerFetchNextPage();
    }
  };

  // Touch/swipe handlers for mobile navigation
  const onTouchStart = (e: React.TouchEvent) => {
    // Only handle single touch
    if (e.targetTouches.length !== 1) return;

    // Don't interfere with zoom/pan gestures when zoomed in
    if (zoom > 1) return;

    setTouchEnd(null);
    setTouchStart({
      x: e.targetTouches[0].clientX,
      y: e.targetTouches[0].clientY,
    });
  };

  const onTouchMove = (e: React.TouchEvent) => {
    // Only handle single touch
    if (e.targetTouches.length !== 1) return;

    // Don't interfere with zoom/pan gestures when zoomed in
    if (zoom > 1) return;

    const currentTouch = {
      x: e.targetTouches[0].clientX,
      y: e.targetTouches[0].clientY,
    };

    setTouchEnd(currentTouch);

    // Calculate drag offset for visual feedback
    if (touchStart) {
      const distanceX = currentTouch.x - touchStart.x;
      const distanceY = currentTouch.y - touchStart.y;
      const isHorizontalSwipe = Math.abs(distanceX) > Math.abs(distanceY);

      // Only show drag feedback for horizontal swipes
      if (isHorizontalSwipe) {
        // Apply resistance at edges
        let offset = distanceX;
        if ((distanceX > 0 && currentIndex === 0) || (distanceX < 0 && currentIndex === photos.length - 1)) {
          // At edge - apply resistance (rubber band effect)
          offset = distanceX * 0.3;
        }
        setSwipeOffset(offset);
      }
    }
  };

  const onTouchEnd = () => {
    if (!touchStart || !touchEnd) return;

    // Don't interfere with zoom/pan gestures when zoomed in
    if (zoom > 1) {
      setTouchStart(null);
      setTouchEnd(null);
      setSwipeOffset(0);
      return;
    }

    const distanceX = touchStart.x - touchEnd.x;
    const distanceY = touchStart.y - touchEnd.y;
    const isHorizontalSwipe = Math.abs(distanceX) > Math.abs(distanceY);

    // Only trigger swipe if it's clearly horizontal and meets minimum distance
    if (isHorizontalSwipe && Math.abs(distanceX) > minSwipeDistance && Math.abs(distanceY) < 100) {
      // Trigger transition animation
      setIsSwipeTransitioning(true);

      if (distanceX > 0) {
        // Swiped left - show next image
        // Complete the slide animation to show the next image
        setSwipeOffset(-window.innerWidth);
        setTimeout(() => {
          showNext();
          // Reset without animation so new image appears centered
          setSwipeOffset(0);
          setIsSwipeTransitioning(false);
        }, 250);
      } else {
        // Swiped right - show previous image
        // Complete the slide animation to show the previous image
        setSwipeOffset(window.innerWidth);
        setTimeout(() => {
          showPrev();
          // Reset without animation so new image appears centered
          setSwipeOffset(0);
          setIsSwipeTransitioning(false);
        }, 250);
      }
    } else {
      // Swipe didn't meet threshold - snap back
      setIsSwipeTransitioning(true);
      setSwipeOffset(0);
      setTimeout(() => {
        setIsSwipeTransitioning(false);
      }, 200);
    }

    // Reset touch state
    setTouchStart(null);
    setTouchEnd(null);
  };

  const getImageClasses = () => {
    switch (viewMode) {
      case 'vertical':
        // Fit to height: image takes full container height; allow horizontal overflow (no object-contain)
        return 'block h-full w-auto max-w-none';
      case 'horizontal':
        // Fit to width: image takes full container width; allow vertical overflow (no object-contain)
        return 'block w-full h-auto max-h-none';
      default:
        // Fit to screen: use full width and height, object-contain will handle the rest
        return 'block w-full h-full object-contain';
    }
  };

  /** Wrapper for layered thumbnail + full-res; must match single-image layout sizing */
  const getImageStackWrapperClasses = () => {
    switch (viewMode) {
      case 'vertical':
        return 'relative h-full flex-none';
      case 'horizontal':
        return 'relative w-full flex-none';
      default:
        return 'relative block flex-none';
    }
  };

  /** Both image layers fill a wrapper whose aspect ratio supplies the scrollable dimension. */
  const getImageStackLayerClasses = () => {
    return 'absolute inset-0 block w-full h-full object-contain';
  };

  const getImageStackStyle = (): React.CSSProperties => {
    const mediaDimensions = renderedImageDimensions ?? {
      width: photo?.width ?? 0,
      height: photo?.height ?? 0,
    };
    const aspectRatio =
      mediaDimensions.width > 0 && mediaDimensions.height > 0
        ? `${mediaDimensions.width} / ${mediaDimensions.height}`
        : undefined;
    const containedSize = calculateContainedMediaSize(mediaDimensions, mediaViewport);
    return {
      ...getImageStyle(),
      ...(viewMode === 'fit'
        ? containedSize
          ? { width: containedSize.width, height: containedSize.height }
          : { width: '100%', height: '100%' }
        : aspectRatio
          ? { aspectRatio }
          : {}),
    };
  };

  const getImageStyle = () => {
    const baseStyle = {}; // Removed black background
    const panZoomTransform = `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`;

    // Apply swipe offset for touch drag animation
    if (swipeOffset !== 0) {
      const progress = Math.abs(swipeOffset) / window.innerWidth;
      const baseTransition = isSwipeTransitioning ? 'all 0.2s ease-out' : 'none';

      if (transitionEffect === 'fade') {
        return {
          ...baseStyle,
          transform: panZoomTransform,
          transformOrigin: 'center',
          transition: baseTransition,
          opacity: Math.max(0, 1 - progress),
          cursor: zoom > 1 ? (isDragging ? 'grabbing' : 'grab') : undefined,
        };
      } else if (transitionEffect === 'zoom') {
        const scale = Math.max(0.5, 1 - progress * 0.5);
        return {
          ...baseStyle,
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom * scale})`,
          transformOrigin: 'center',
          transition: baseTransition,
          opacity: Math.max(0, 1 - progress),
          cursor: zoom > 1 ? (isDragging ? 'grabbing' : 'grab') : undefined,
        };
      } else {
        // Slide (Default)
        const opacity = Math.max(0, 1 - progress * 1.15);
        return {
          ...baseStyle,
          transform: `translateX(${swipeOffset}px) ${panZoomTransform}`,
          transformOrigin: 'center',
          transition: baseTransition,
          opacity,
          cursor: zoom > 1 ? (isDragging ? 'grabbing' : 'grab') : undefined,
        };
      }
    }

    if (zoom !== 1 || pan.x !== 0 || pan.y !== 0) {
      return {
        ...baseStyle,
        transform: panZoomTransform,
        transformOrigin: 'center',
        transition: isDragging || isWheelInteracting ? 'none' : 'transform 140ms cubic-bezier(0.22, 1, 0.36, 1)',
        willChange: 'transform',
        cursor: zoom > 1 ? (isDragging ? 'grabbing' : 'grab') : undefined,
      };
    }

    return baseStyle;
  };

  const getPrevPreviewStyle = () => {
    const progress = swipeOffset > 0 ? swipeOffset / window.innerWidth : 0;
    const base = {
      transition: isSwipeTransitioning ? 'all 0.2s ease-out' : 'none',
      zIndex: swipeOffset > 0 ? 1 : -1,
    };

    if (transitionEffect === 'fade') {
      return {
        ...base,
        opacity: progress,
        transform: 'none',
      };
    }
    if (transitionEffect === 'zoom') {
      return {
        ...base,
        opacity: progress,
        transform: `scale(${0.5 + 0.5 * progress})`,
      };
    }
    // Slide
    return {
      ...base,
      opacity: swipeOffset > 0 ? Math.min(1, swipeOffset / 200) : 0,
      transform: `translateX(${swipeOffset > 0 ? swipeOffset - window.innerWidth : -window.innerWidth}px)`,
    };
  };

  const getNextPreviewStyle = () => {
    const progress = swipeOffset < 0 ? Math.abs(swipeOffset) / window.innerWidth : 0;
    const base = {
      transition: isSwipeTransitioning ? 'all 0.2s ease-out' : 'none',
      zIndex: swipeOffset < 0 ? 1 : -1,
    };

    if (transitionEffect === 'fade') {
      return {
        ...base,
        opacity: progress,
        transform: 'none',
      };
    }
    if (transitionEffect === 'zoom') {
      return {
        ...base,
        opacity: progress,
        transform: `scale(${0.5 + 0.5 * progress})`,
      };
    }
    // Slide
    return {
      ...base,
      opacity: swipeOffset < 0 ? Math.min(1, Math.abs(swipeOffset) / 200) : 0,
      transform: `translateX(${swipeOffset < 0 ? swipeOffset + window.innerWidth : window.innerWidth}px)`,
    };
  };

  /**
   * Traversal animation. The outgoing image leaves to the left while the
   * incoming one arrives from the right (mirrored when going back), so the
   * direction of travel is always readable.
   */
  const MEDIA_VARIANTS = {
    slide: {
      enter: (d: number) => ({ x: d > 0 ? '10%' : '-10%', opacity: 0, scale: 0.985 }),
      center: { x: 0, opacity: 1, scale: 1 },
      exit: (d: number) => ({ x: d > 0 ? '-10%' : '10%', opacity: 0, scale: 0.985 }),
    },
    fade: {
      enter: { opacity: 0 },
      center: { opacity: 1 },
      exit: { opacity: 0 },
    },
    zoom: {
      enter: { opacity: 0, scale: 0.94 },
      center: { opacity: 1, scale: 1 },
      exit: { opacity: 0, scale: 1.03 },
    },
    none: {
      enter: {},
      center: {},
      exit: {},
    },
  } as const;

  const mediaVariants = MEDIA_VARIANTS[transitionEffect] ?? MEDIA_VARIANTS.slide;
  const mediaTransition =
    transitionEffect === 'slide'
      ? {
          x: { type: 'spring' as const, stiffness: 420, damping: 36, mass: 0.8 },
          opacity: { duration: 0.16, ease: 'easeOut' as const },
          scale: { duration: 0.18, ease: 'easeOut' as const },
        }
      : { duration: 0.22, ease: [0.22, 1, 0.36, 1] as const };

  // Apply video settings when state changes
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.loop = isVideoLoop;
    v.muted = isVideoMuted;
    v.volume = videoVolume;
    v.playbackRate = playbackRate;
  }, [isVideoLoop, isVideoMuted, videoVolume, playbackRate]);

  const togglePlayPause = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  };

  const toggleMute = () => {
    setIsVideoMuted((prev) => {
      const newMuted = !prev;
      // If unmuting and volume is 0, set to a reasonable default
      if (!newMuted && videoVolume === 0) {
        setVideoVolume(0.5);
      }
      return newMuted;
    });
  };

  const handleVolumeChange = (newVolume: number) => {
    setVideoVolume(newVolume);
    // If volume is set to 0, mute the video
    if (newVolume === 0) {
      setIsVideoMuted(true);
    } else if (isVideoMuted) {
      // If volume is increased from 0 and currently muted, unmute
      setIsVideoMuted(false);
    }
  };

  const toggleLoop = () => setIsVideoLoop((prev) => !prev);
  const cycleSpeed = () => {
    const speeds = [0.5, 1, 1.5, 2];
    const idx = speeds.indexOf(playbackRate);
    setPlaybackRate(speeds[(idx + 1) % speeds.length]);
  };
  const seekBy = (seconds: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, v.currentTime + seconds);
  };

  const formatVideoTime = (time: number) => {
    if (isNaN(time) || time < 0) return '0:00';
    const minutes = Math.floor(time / 60);
    const seconds = Math.floor(time % 60)
      .toString()
      .padStart(2, '0');
    return `${minutes}:${seconds}`;
  };

  const handleSeekBarClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const v = videoRef.current;
    if (!v || !videoDuration) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const percentage = clickX / rect.width;
    const newTime = percentage * videoDuration;

    v.currentTime = Math.max(0, Math.min(newTime, videoDuration));
    setVideoProgress(newTime);
  };

  // Calculate pan limits in screen pixels based on untransformed image size and target zoom
  const getPanLimits = React.useCallback((targetZoom: number = zoomRef.current) => {
    if (!imageRef.current || targetZoom <= 1) {
      return { minX: 0, maxX: 0, minY: 0, maxY: 0 };
    }

    const image = imageRef.current;
    const viewport = imageContainerRef.current ?? modalRef.current;
    if (!viewport) {
      return { minX: 0, maxX: 0, minY: 0, maxY: 0 };
    }

    const scaledWidth = image.offsetWidth * targetZoom;
    const scaledHeight = image.offsetHeight * targetZoom;
    const maxPanX = Math.max(0, (scaledWidth - viewport.clientWidth) / 2);
    const maxPanY = Math.max(0, (scaledHeight - viewport.clientHeight) / 2);

    return {
      minX: -maxPanX,
      maxX: maxPanX,
      minY: -maxPanY,
      maxY: maxPanY,
    };
  }, []);

  const constrainPan = React.useCallback(
    (newPan: { x: number; y: number }, targetZoom: number = zoomRef.current) => {
      const limits = getPanLimits(targetZoom);
      return {
        x: Math.max(limits.minX, Math.min(limits.maxX, newPan.x)),
        y: Math.max(limits.minY, Math.min(limits.maxY, newPan.y)),
      };
    },
    [getPanLimits],
  );

  const markWheelInteracting = React.useCallback(() => {
    setIsWheelInteracting(true);
    if (wheelIdleTimerRef.current !== null) {
      window.clearTimeout(wheelIdleTimerRef.current);
    }
    wheelIdleTimerRef.current = window.setTimeout(() => {
      setIsWheelInteracting(false);
      wheelIdleTimerRef.current = null;
    }, 120);
  }, []);

  useEffect(() => {
    return () => {
      if (wheelIdleTimerRef.current !== null) {
        window.clearTimeout(wheelIdleTimerRef.current);
      }
    };
  }, []);

  const applyZoomAtPoint = React.useCallback(
    (targetZoom: number, clientX?: number, clientY?: number) => {
      const prevZoom = zoomRef.current;
      const prevPan = panRef.current;
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, targetZoom));

      if (Math.abs(nextZoom - prevZoom) < 0.0005) return;

      let nextPan: { x: number; y: number };
      if (nextZoom <= 1) {
        nextPan = { x: 0, y: 0 };
      } else if (clientX !== undefined && clientY !== undefined && imageRef.current) {
        const rect = imageRef.current.getBoundingClientRect();
        const originX = rect.left + rect.width / 2 - prevPan.x;
        const originY = rect.top + rect.height / 2 - prevPan.y;
        const dx = clientX - originX;
        const dy = clientY - originY;
        const ratio = nextZoom / prevZoom;
        nextPan = constrainPan(
          {
            x: dx - ratio * (dx - prevPan.x),
            y: dy - ratio * (dy - prevPan.y),
          },
          nextZoom,
        );
      } else {
        const ratio = nextZoom / prevZoom;
        nextPan = constrainPan(
          {
            x: prevPan.x * ratio,
            y: prevPan.y * ratio,
          },
          nextZoom,
        );
      }

      zoomRef.current = nextZoom;
      panRef.current = nextPan;
      setZoom(nextZoom);
      setPan(nextPan);
    },
    [constrainPan],
  );

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || zoomRef.current <= 1) return;
    e.preventDefault();
    dragRef.current = {
      active: true,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: panRef.current.x,
      startPanY: panRef.current.y,
      moved: false,
    };
    setIsDragging(true);
  };

  const handleMouseMove = (_e: React.MouseEvent) => {
    // Active drag movement is handled via window listeners so panning remains smooth outside image bounds
  };

  const handleMouseUp = () => {
    // Active drag release is handled via window listeners
  };

  useEffect(() => {
    if (!isDragging) return;

    const onWindowMouseMove = (e: MouseEvent) => {
      if (!dragRef.current.active) return;
      const dx = e.clientX - dragRef.current.startClientX;
      const dy = e.clientY - dragRef.current.startClientY;
      if (!dragRef.current.moved && Math.hypot(dx, dy) > 3) {
        dragRef.current.moved = true;
      }
      const nextPan = constrainPan(
        {
          x: dragRef.current.startPanX + dx,
          y: dragRef.current.startPanY + dy,
        },
        zoomRef.current,
      );
      panRef.current = nextPan;
      setPan(nextPan);
    };

    const finishDrag = () => {
      if (!dragRef.current.active) return;
      if (dragRef.current.moved) {
        suppressNextClickRef.current = true;
      }
      dragRef.current.active = false;
      setIsDragging(false);
    };

    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', finishDrag);
    window.addEventListener('blur', finishDrag);

    return () => {
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', finishDrag);
      window.removeEventListener('blur', finishDrag);
    };
  }, [isDragging, constrainPan]);

  const handleImageDoubleClick = (e: React.MouseEvent<HTMLElement>) => {
    e.stopPropagation();
    if (zoomRef.current > 1.05) {
      applyZoomAtPoint(1);
    } else {
      applyZoomAtPoint(2.5, e.clientX, e.clientY);
    }
  };

  const handleVideoClick = (e: React.MouseEvent<HTMLVideoElement>) => {
    // This handler is only for clicks directly on the video content.
    e.stopPropagation(); // Prevent the background from closing the modal.
    togglePlayPause();
  };

  const handleImageClick = (e: React.MouseEvent<HTMLElement>) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      e.stopPropagation();
      return;
    }
    // For images, check if click is on letterboxed area to close modal
    const target = e.currentTarget;
    const rect = target.getBoundingClientRect();
    const elementWidth = rect.width;
    const elementHeight = rect.height;

    // Get image dimensions
    const mediaWidth = photo?.width || 0;
    const mediaHeight = photo?.height || 0;

    // Fallback: if we can't determine intrinsic size, just stop propagation
    if (!mediaWidth || !mediaHeight || !elementWidth || !elementHeight) {
      e.stopPropagation();
      return;
    }

    // object-contain math: content scaled by the smaller scale, centered in the element
    const scale = Math.min(elementWidth / mediaWidth, elementHeight / mediaHeight);
    const drawnWidth = mediaWidth * scale;
    const drawnHeight = mediaHeight * scale;
    const drawnLeft = rect.left + (elementWidth - drawnWidth) / 2;
    const drawnTop = rect.top + (elementHeight - drawnHeight) / 2;

    const clickX = e.clientX;
    const clickY = e.clientY;
    const insideContent =
      clickX >= drawnLeft &&
      clickX <= drawnLeft + drawnWidth &&
      clickY >= drawnTop &&
      clickY <= drawnTop + drawnHeight;

    if (insideContent) {
      // Clicking on the actual image content should not close
      e.stopPropagation();
    } else {
      // Clicking on letterboxed area inside the image element closes the modal
      e.stopPropagation();
      closeModal();
    }
  };

  const handleContainerClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    // This capture-phase handler intercepts clicks to see if they are on the letterbox.
    if (viewMode !== 'fit' || !videoRef.current) {
      return; // This logic is only for videos in fit mode.
    }

    // Don't interfere with clicks on UI controls like nav arrows.
    if ((e.target as HTMLElement).closest('button')) {
      return;
    }

    const video = videoRef.current;
    const rect = video.getBoundingClientRect();
    const mediaWidth = video.videoWidth;
    const mediaHeight = video.videoHeight;

    // If dimensions aren't loaded, we can't know where the letterbox is. Do nothing.
    if (!mediaWidth || !mediaHeight) {
      return;
    }

    // Calculate the actual rendered size of the video content.
    const scale = Math.min(rect.width / mediaWidth, rect.height / mediaHeight);
    const drawnWidth = mediaWidth * scale;
    const drawnHeight = mediaHeight * scale;
    const drawnLeft = rect.left + (rect.width - drawnWidth) / 2;
    const drawnTop = rect.top + (rect.height - drawnHeight) / 2;

    const clickX = e.clientX;
    const clickY = e.clientY;
    const isInsideContent =
      clickX >= drawnLeft &&
      clickX <= drawnLeft + drawnWidth &&
      clickY >= drawnTop &&
      clickY <= drawnTop + drawnHeight;

    if (!isInsideContent) {
      // The click was on the letterbox area. Prevent the video from playing/pausing, and close the modal.
      e.preventDefault();
      e.stopPropagation();
      closeModal();
    }
    // If the click was inside the content, we do nothing here and let it bubble down to the video's own onClick handler.
  };

  // Capture-phase click handler on the container to intercept clicks on
  // letterboxed areas before the video element can toggle play/pause.

  const handleZoomIn = () => {
    applyZoomAtPoint(zoomRef.current * 1.25);
  };

  const handleZoomOut = () => {
    applyZoomAtPoint(zoomRef.current / 1.25);
  };

  const handleZoomChange = (nextZoom: number) => {
    applyZoomAtPoint(nextZoom);
  };

  const handleResetZoom = () => {
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const selectViewMode = (mode: 'fit' | 'vertical' | 'horizontal') => {
    setViewMode(mode);
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  // Render different content based on file type
  const renderFileContent = () => {
    if (!photo) return null;

    const fileTypeInfo = getFileTypeInfo(photo.ext);

    if (fileTypeInfo.category === 'video') {
      return (
        <VideoViewer
          photo={photo}
          videoRef={videoRef}
          className={getImageClasses()}
          style={getImageStyle()}
          isMuted={isVideoMuted}
          isLoop={isVideoLoop}
          isSeeking={isSeeking}
          onClick={handleVideoClick}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          onLoadedMetadata={(dims, duration) => {
            setVideoDimensions(dims);
            setVideoDuration(duration);
          }}
          onTimeUpdate={setVideoProgress}
          onEnded={() => {
            setVideoProgress(0);
            if (!isVideoLoop && videoRef.current) {
              videoRef.current.pause();
            }
          }}
        />
      );
    }

    if (shouldUseFileCard(photo.ext)) {
      return <FileViewer photo={photo} />;
    }

    return (
      <ImageViewer
        photo={photo}
        imageRef={imageRef}
        detailedPhotoRef={detailedPhotoRef}
        wrapperClassName={getImageStackWrapperClasses()}
        wrapperStyle={getImageStackStyle()}
        layerClassName={getImageStackLayerClasses()}
        isFullResReady={isFullResReady}
        isLoadingFullRes={isLoadingFullRes}
        thumbnailFailed={thumbnailFailed}
        onClick={handleImageClick}
        onDoubleClick={handleImageDoubleClick}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onRenderedDimensions={setRenderedImageDimensions}
        onFullResReady={() => {
          setIsFullResReady(true);
          setIsLoadingFullRes(false);
        }}
        onFullResError={() => setIsLoadingFullRes(false)}
        onThumbnailError={() => setThumbnailFailed(true)}
      />
    );
  };

  // Add wheel event listener with passive: false for smooth cursor-centered zoom or vertical panning
  useEffect(() => {
    const handleWheelEvent = (e: WheelEvent) => {
      if (!photo) return;
      const target = e.target as Element | null;
      if (target?.closest('[data-info-box-scroll]')) return;

      const fileType = getFileTypeInfo(photo.ext);
      if (fileType.category === 'video' || shouldUseFileCard(photo.ext)) return;

      const effectiveMode = e.ctrlKey || e.metaKey ? 'zoom' : e.shiftKey ? 'pan' : detailScrollBehavior;

      if (effectiveMode === 'zoom') {
        e.preventDefault();
        markWheelInteracting();
        const clampedDelta = Math.max(-240, Math.min(240, e.deltaY));
        const factor = Math.exp(-clampedDelta * 0.0022);
        applyZoomAtPoint(zoomRef.current * factor, e.clientX, e.clientY);
        return;
      }

      // Pan mode: when zoomed in, pan smoothly in screen pixels
      if (zoomRef.current > 1) {
        e.preventDefault();
        markWheelInteracting();
        const nextPan = constrainPan(
          {
            x: panRef.current.x - e.deltaX,
            y: panRef.current.y - e.deltaY,
          },
          zoomRef.current,
        );
        panRef.current = nextPan;
        setPan(nextPan);
      }
    };

    const modalElement = modalRef.current;
    if (modalElement) {
      modalElement.addEventListener('wheel', handleWheelEvent, { passive: false });
    }

    return () => {
      if (modalElement) {
        modalElement.removeEventListener('wheel', handleWheelEvent as EventListener);
      }
    };
  }, [photo, detailScrollBehavior, applyZoomAtPoint, constrainPan, markWheelInteracting]);

  // Ensure scroll starts at the beginning for overflow modes
  useEffect(() => {
    if (!imageContainerRef.current) return;
    const el = imageContainerRef.current;
    if (viewMode === 'horizontal' && hasVerticalOverflow) {
      el.scrollTop = 0;
    } else if (viewMode === 'vertical' && hasHorizontalOverflow) {
      el.scrollLeft = 0;
    }
  }, [photo, viewMode, hasVerticalOverflow, hasHorizontalOverflow]);

  // Measure overflow depending on mode (use intrinsic media dimensions vs container size)
  useEffect(() => {
    const measure = () => {
      if (!imageContainerRef.current) return;
      const container = imageContainerRef.current;
      const cw = container.clientWidth;
      const ch = container.clientHeight;
      setMediaViewport((current) =>
        current.width === cw && current.height === ch ? current : { width: cw, height: ch },
      );

      // Determine intrinsic media size
      let mw = 0;
      let mh = 0;
      if (videoRef.current && videoRef.current.videoWidth && videoRef.current.videoHeight) {
        mw = videoRef.current.videoWidth;
        mh = videoRef.current.videoHeight;
      } else if (photo) {
        mw = photo.width || 0;
        mh = photo.height || 0;
      }
      if (!mw || !mh || !cw || !ch) {
        setHasVerticalOverflow(false);
        setHasHorizontalOverflow(false);
        return;
      }

      if (viewMode === 'horizontal') {
        // Fit to width → scale by container width; check if resulting height exceeds container height
        const scale = cw / mw;
        const scaledHeight = mh * scale;
        setHasVerticalOverflow(scaledHeight > ch + 0.5);
        setHasHorizontalOverflow(false);
      } else if (viewMode === 'vertical') {
        // Fit to height → scale by container height; check if resulting width exceeds container width
        const scale = ch / mh;
        const scaledWidth = mw * scale;
        const hasOverflow = scaledWidth > cw + 0.5;
        setHasHorizontalOverflow(hasOverflow);
        // Compute precise max scroll to avoid overscrolling beyond the image edges
        const maxScroll = Math.max(0, Math.round(scaledWidth - cw));
        setHorizontalMaxScroll(maxScroll);
        setHasVerticalOverflow(false);
      } else {
        // Fit mode should never overflow
        setHasVerticalOverflow(false);
        setHasHorizontalOverflow(false);
        setHorizontalMaxScroll(0);
      }
    };
    measure();
    window.addEventListener('resize', measure);
    const resizeObserver = new ResizeObserver(measure);
    if (imageContainerRef.current) resizeObserver.observe(imageContainerRef.current);
    const id = window.setTimeout(measure, 0);
    return () => {
      window.removeEventListener('resize', measure);
      resizeObserver.disconnect();
      window.clearTimeout(id);
    };
  }, [viewMode, photo, videoRef.current?.videoWidth, videoRef.current?.videoHeight]);

  // Register the shortcut listener once and dispatch through a ref. Without a
  // dependency array this effect tore down and re-added the window listener on
  // every render, which during video playback meant several times a second.
  const keyHandlerRef = React.useRef<(event: KeyboardEvent) => void>(() => undefined);
  keyHandlerRef.current = (event: KeyboardEvent) => {
    if (event.key === 'Escape') closeModal();
    if (event.key === 'ArrowLeft') showPrev();
    if (event.key === 'ArrowRight') showNext();
    if (event.key === 'v') selectViewMode('vertical');
    if (event.key === 'h') selectViewMode('horizontal');
    if (event.key === 'f') selectViewMode('fit');
    if (event.key === 'i' || event.key === 'I') setIsInfoBoxVisible(!isInfoBoxVisible);
    if (event.key === '+' || event.key === '=') handleZoomIn();
    if (event.key === '-') handleZoomOut();
    if (event.key === '0') handleResetZoom();
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => keyHandlerRef.current(event);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Reset zoom when photo changes
  useEffect(() => {
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setVideoDimensions(null); // Reset video dimensions for new video
    setVideoProgress(0);
    setVideoDuration(0);
    setIsFullResReady(false);
    setIsLoadingFullRes(false);
    setThumbnailFailed(false);
    setRenderedImageDimensions(null);
  }, [photo]);

  // Begin full-resolution load when a new image is shown
  useEffect(() => {
    if (!photo) return;

    const fileType = getFileTypeInfo(photo.ext);
    if (fileType.category === 'video' || shouldUseFileCard(photo.ext)) return;

    setIsLoadingFullRes(true);
  }, [photo?.id, photo?.ext]);

  // Preload next images and trigger pagination when needed
  useEffect(() => {
    if (!photo || currentIndex === -1) return;

    const preloadImage = (photoToPreload: PhotoMetadata) => {
      if (!photoToPreload || preloadCacheRef.current.has(photoToPreload.id)) return;

      // Skip videos and files - only preload images
      const fileType = getFileTypeInfo(photoToPreload.ext);
      if (fileType.category === 'video' || shouldUseFileCard(photoToPreload.ext)) return;

      const img = new Image();
      // Use the display URL so formats that need a server-side preview (JXL,
      // HEIC) are cached in the same form the viewer will request.
      img.src = libraryService.getPhotoDisplayUrl(
        photoToPreload.id,
        photoToPreload.ext,
        photoToPreload.name,
      );
      preloadCacheRef.current.add(photoToPreload.id);
    };

    // Preload next 2-3 images
    for (let i = 1; i <= 3; i++) {
      const nextIndex = currentIndex + i;
      if (nextIndex < photos.length) {
        preloadImage(photos[nextIndex]);
      }
    }

    // Preload previous 1-2 images
    for (let i = 1; i <= 2; i++) {
      const prevIndex = currentIndex - i;
      if (prevIndex >= 0) {
        preloadImage(photos[prevIndex]);
      }
    }

    // Load the next page when within 10 photos of the end (works for folder, tag, and search).
    const remainingPhotos = photos.length - currentIndex;
    if (remainingPhotos <= 10 && hasNextPageAvailable && !isFetchingNextPage) {
      triggerFetchNextPage();
    }
  }, [
    photo,
    currentIndex,
    photos,
    hasNextPageAvailable,
    isFetchingNextPage,
    triggerFetchNextPage,
  ]);

  const isModalOpen = detailedPhoto !== null;

  // Non-invasive scroll lock: prevent wheel/touch/keys, avoid layout/style changes
  useEffect(() => {
    if (!isModalOpen) return;
    const prevent = (e: Event) => {
      if (e.target && (e.target as Element).closest('[data-info-box-scroll]')) return;
      // Let the modal's own passive:false wheel handler own zoom/pan gestures
      // inside the image container; only prevent page scroll outside it.
      if (
        imageContainerRef.current &&
        e.target &&
        imageContainerRef.current.contains(e.target as Node)
      ) {
        if (zoomRef.current <= 1 && detailScrollBehavior === 'pan') {
          const wheelOverflow =
            (viewMode === 'horizontal' && hasVerticalOverflow) ||
            (viewMode === 'vertical' && hasHorizontalOverflow);
          if (wheelOverflow) return; // permit native vertical/horizontal scroll inside
        }
        if (e.type === 'wheel') {
          // Modal wheel handler will call preventDefault for zoom/pan; don't block it here
          return;
        }
      }
      e.preventDefault();
    };
    const keyHandler = (e: KeyboardEvent) => {
      const keys = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', 'Space'];
      if (keys.includes(e.key)) {
        e.preventDefault();
      }
    };
    window.addEventListener('wheel', prevent, { passive: false } as AddEventListenerOptions);
    window.addEventListener('touchmove', prevent, { passive: false } as AddEventListenerOptions);
    window.addEventListener('keydown', keyHandler, { passive: false } as AddEventListenerOptions);

    // Hard lock page scroll by hiding document scrollbars
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('wheel', prevent as EventListener);
      window.removeEventListener('touchmove', prevent as EventListener);
      window.removeEventListener('keydown', keyHandler as EventListener);
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, [isModalOpen, viewMode, detailScrollBehavior, hasVerticalOverflow, hasHorizontalOverflow]);

  // No scroll restoration needed; background never moved
  // (Keep this effect intentionally empty)

  // Early return if no photo is selected - all hooks have been called
  if (!detailedPhoto) {
    return null;
  }

  const handleFolderClick = (folderId: string) => {
    // Ensure we exit tag view and switch to the selected folder
    setCurrentTag(null);
    setCurrentFolder(folderId);
    setDetailedPhoto(null);

    // Build breadcrumbed URL and navigate
    if (folderTree) {
      const folderNode = findFolderById(folderTree, folderId);
      if (folderNode) {
        const url = generateFolderUrl(folderNode, folderTree);
        if (url) {
          navigate(url);
        }
      }
    }
  };

  if (!photo) {
    return null;
  }
  if (!photos.length) {
    return null;
  }

  const isWaitingForMorePhotos = Boolean(pendingNavigation) || isFetchingNextPage;
  const shouldShowNextButton =
    photos.length > 0 &&
    (currentIndex < photos.length - 1 || hasNextPageAvailable || Boolean(pendingNavigation));

  return (
    <div
      ref={modalRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Details for ${photo.name}`}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex items-center justify-center overscroll-contain bg-overlay backdrop-blur-md"
      onClick={handleModalClick}
      onMouseMove={handleRootMouseMove}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
    >
      {/* Navigation */}
      {photos.length && currentIndex > 0 && (
        <button
          type="button"
          aria-label="Previous item"
          className={`absolute left-4 top-1/2 -translate-y-1/2 p-3 rounded-full bg-black/50 hover:bg-black/70 text-white z-10 touch-manipulation transition-opacity ${
            isNearLeftEdge ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
          }`}
          onClick={(e) => {
            e.stopPropagation();
            showPrev();
          }}
        >
          <ArrowLeft className="w-8 h-8" />
        </button>
      )}
      {shouldShowNextButton && (
        <button
          type="button"
          aria-label="Next item"
          className={`absolute right-4 top-1/2 -translate-y-1/2 p-3 rounded-full bg-black/50 hover:bg-black/70 text-white z-10 touch-manipulation transition-opacity disabled:opacity-70 disabled:cursor-not-allowed ${
            isNearRightEdge || currentIndex >= photos.length - 1
              ? 'opacity-100 pointer-events-auto'
              : 'opacity-0 pointer-events-none'
          }`}
          onClick={(e) => {
            e.stopPropagation();
            showNext();
          }}
          disabled={currentIndex >= photos.length - 1 && (!hasNextPageAvailable || isWaitingForMorePhotos)}
        >
          {currentIndex >= photos.length - 1 && isWaitingForMorePhotos ? (
            <Loader2 className="w-8 h-8 animate-spin" />
          ) : (
            <ArrowRight className="w-8 h-8" />
          )}
        </button>
      )}

      {/* Swipe direction indicators - show during drag */}
      {swipeOffset !== 0 && !isSwipeTransitioning && (
        <>
          {swipeOffset > 0 && currentIndex > 0 && (
            <div
              className="absolute left-0 top-0 bottom-0 w-24 bg-gradient-to-r from-white/20 to-transparent pointer-events-none z-10 flex items-center justify-start pl-4"
              style={{ opacity: Math.min(1, Math.abs(swipeOffset) / 100) }}
            >
              <ArrowLeft className="w-12 h-12 text-white drop-shadow-lg" />
            </div>
          )}
          {swipeOffset < 0 && currentIndex < photos.length - 1 && (
            <div
              className="absolute right-0 top-0 bottom-0 w-24 bg-gradient-to-l from-white/20 to-transparent pointer-events-none z-10 flex items-center justify-end pr-4"
              style={{ opacity: Math.min(1, Math.abs(swipeOffset) / 100) }}
            >
              <ArrowRight className="w-12 h-12 text-white drop-shadow-lg" />
            </div>
          )}
        </>
      )}

      {pendingNavigation && (
        <div className="absolute bottom-10 right-16 flex items-center gap-2 bg-black/60 backdrop-blur-sm text-white text-sm px-3 py-2 rounded-full z-10">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading more photos…</span>
        </div>
      )}

      {/* View mode controls - only for images */}
      {photo && getFileTypeInfo(photo.ext).category !== 'video' && !shouldUseFileCard(photo.ext) && (
        <ImageViewControls
          viewMode={viewMode}
          onSelectViewMode={selectViewMode}
          onClose={closeModal}
        />
      )}

      {/* Controls for non-image content (videos, files) */}
      {(!photo || getFileTypeInfo(photo.ext).category === 'video' || shouldUseFileCard(photo.ext)) && (
        <div className="absolute top-4 right-4 flex gap-2 z-10">
          <button
            type="button"
            className="p-3 rounded-full bg-black/50 hover:bg-black/70 text-white transition-colors"
            onClick={(e) => {
              e.stopPropagation();
              closeModal();
            }}
            title="Exit (Esc)"
          >
            <X className="w-6 h-6" />
          </button>
        </div>
      )}

      {/* Video controls overlay - shown when displaying a video */}
      {photo && getFileTypeInfo(photo.ext).category === 'video' && (
        <VideoControlsOverlay
          videoRef={videoRef}
          progress={videoProgress}
          duration={videoDuration}
          isMuted={isVideoMuted}
          isLoop={isVideoLoop}
          volume={videoVolume}
          playbackRate={playbackRate}
          formatTime={formatVideoTime}
          onSeekBarClick={handleSeekBarClick}
          onSeekBy={seekBy}
          onTogglePlayPause={togglePlayPause}
          onToggleMute={toggleMute}
          onVolumeChange={handleVolumeChange}
          onToggleLoop={toggleLoop}
          onCycleSpeed={cycleSpeed}
        />
      )}

      {/* Zoom controls - only for images */}
      {photo && getFileTypeInfo(photo.ext).category !== 'video' && !shouldUseFileCard(photo.ext) && (
        <ImageZoomControls
          zoom={zoom}
          pan={pan}
          minZoom={MIN_ZOOM}
          maxZoom={MAX_ZOOM}
          scrollBehavior={detailScrollBehavior}
          onZoomOut={handleZoomOut}
          onZoomIn={handleZoomIn}
          onZoomChange={handleZoomChange}
          onResetZoom={handleResetZoom}
          onToggleScrollBehavior={() =>
            setDetailScrollBehavior(detailScrollBehavior === 'zoom' ? 'pan' : 'zoom')
          }
        />
      )}

      {/* Image container */}
      <div
        ref={imageContainerRef}
        data-testid="detailed-media-viewport"
        className={`relative z-0 flex overscroll-contain w-full h-full ${
          viewMode === 'horizontal'
            ? `${hasVerticalOverflow ? 'items-start' : 'items-center'} justify-center p-0 ${zoom <= 1 && hasVerticalOverflow ? 'overflow-y-auto' : 'overflow-y-hidden'} overflow-x-hidden`
            : viewMode === 'vertical'
              ? `items-center ${hasHorizontalOverflow ? 'justify-start' : 'justify-center'} p-0 ${zoom <= 1 && hasHorizontalOverflow ? 'overflow-x-auto' : 'overflow-x-hidden'} overflow-y-hidden`
              : 'items-center justify-center overflow-hidden'
        }`}
        onClick={handleModalClick}
        onClickCapture={handleContainerClickCapture}
        onScroll={(e) => {
          if (viewMode === 'vertical' && hasHorizontalOverflow && imageContainerRef.current && zoom <= 1) {
            const el = imageContainerRef.current;
            if (el.scrollLeft < 0) el.scrollLeft = 0;
            if (el.scrollLeft > horizontalMaxScroll) el.scrollLeft = horizontalMaxScroll;
          }
        }}
        onWheel={(e) => {
          // For very wide images in fit-to-height, translate vertical wheel to horizontal scroll
          // Only when not zooming, so wheel-zoom/pan handled by the modal effect wins
          if (
            viewMode === 'vertical' &&
            hasHorizontalOverflow &&
            zoom <= 1 &&
            detailScrollBehavior === 'pan' &&
            imageContainerRef.current &&
            !e.ctrlKey &&
            !e.metaKey &&
            !e.shiftKey
          ) {
            // If the user's intent is vertical (deltaY dominates), scroll horizontally instead
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
              e.preventDefault();
              e.stopPropagation();
              const el = imageContainerRef.current;
              const prev = el.scrollLeft;
              const next = prev + e.deltaY;
              const maxScroll =
                horizontalMaxScroll > 0 ? horizontalMaxScroll : Math.max(0, el.scrollWidth - el.clientWidth);
              const clamped = Math.max(0, Math.min(next, maxScroll));
              if (clamped !== prev) el.scrollLeft = clamped;
              return;
            }
          }
          // Lock scroll when not overflow mode
          if (viewMode === 'horizontal' && !hasVerticalOverflow) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          if (viewMode === 'vertical' && !hasHorizontalOverflow) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          // Otherwise allow native scroll on the active axis but don't bubble to the background
          e.stopPropagation();
        }}
      >
        {/* Previous image preview - only while a swipe is in progress */}
        {swipeOffset !== 0 && currentIndex > 0 && photos[currentIndex - 1] && (
          <div
            className="absolute inset-0 flex items-center justify-center pointer-events-none"
            style={getPrevPreviewStyle()}
          >
            <img
              src={libraryService.getPhotoFileUrl(
                photos[currentIndex - 1].id,
                photos[currentIndex - 1].ext,
                photos[currentIndex - 1].name,
              )}
              alt={photos[currentIndex - 1].name}
              className={getImageClasses()}
              draggable={false}
            />
          </div>
        )}

        {/* Next image preview - only while a swipe is in progress */}
        {swipeOffset !== 0 && currentIndex < photos.length - 1 && photos[currentIndex + 1] && (
          <div
            className="absolute inset-0 flex items-center justify-center pointer-events-none"
            style={getNextPreviewStyle()}
          >
            <img
              src={libraryService.getPhotoFileUrl(
                photos[currentIndex + 1].id,
                photos[currentIndex + 1].ext,
                photos[currentIndex + 1].name,
              )}
              alt={photos[currentIndex + 1].name}
              className={getImageClasses()}
              draggable={false}
            />
          </div>
        )}

        {/* Current image */}
        {viewMode === 'fit' ? (
          <AnimatePresence initial={false} custom={direction} mode="popLayout">
            <motion.div
              key={photo.id}
              custom={direction}
              variants={mediaVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={mediaTransition}
              className="absolute inset-0 flex items-center justify-center"
              style={{ willChange: 'transform, opacity' }}
              onClick={handleModalClick}
            >
              {renderFileContent()}
            </motion.div>
          </AnimatePresence>
        ) : (
          renderFileContent()
        )}
      </div>

      {photo && (
        <PhotoInfoBox
          photo={photo}
          infoBoxSize={infoBoxSize}
          visible={isInfoBoxVisible}
          onVisibleChange={setIsInfoBoxVisible}
          tagCounts={tagCounts}
          accentColor={accentColor}
          folderTree={folderTree}
          onFolderClick={handleFolderClick}
          onTagClick={(tag) => {
            setDetailedPhoto(null);
            setCurrentTag(tag);
            setCurrentFolder(null);
            // Client-side navigation; this used to reload the whole app.
            navigate(generateTagUrl(tag));
          }}
          onColorClick={(hex) => {
            setDetailedPhoto(null);
            setCurrentTag(null);
            setCurrentFolder(null);
            setSearchQuery('');
            setFilters({ ...filters, color: hex });
            navigate('/all');
          }}
        />
      )}
    </div>
  );
};
