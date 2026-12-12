import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { AppState, AppActions, FolderNode, PhotoMetadata } from '@/types';

type AppStore = AppState & AppActions;

export const useAppStore = create<AppStore>()(
  persist(
    (set, get) => ({
      // Initial state
      currentLibraryPath: null,
      sidebarOpen: false,
      sidebarWidth: 256, // Default width of 256px (w-64)
      isLoading: false,
      theme: 'light',
      isMobile: false,
      accentColor: 'kiwi',
      currentFolder: null,
      currentTag: null,
      folderTree: null,
      currentView: {
        type: 'grid',
        thumbnailSize: 'medium',
      },
      filters: {
        tags: [],
        excludeTags: [],
        fileTypes: [],
        color: null,
        colorThreshold: 55,
      },
      sortOptions: {
        field: 'date',
        direction: 'desc',
        randomSeed: undefined,
      },
      detailedPhoto: null,
      searchQuery: '',
      // Captured navigation list of photo IDs from the grid at open time
      navigationList: [],
      scrollPositions: {} as { [folderId: string]: number }, // Track scroll position per folder

      // Podcast Mode State
      podcastMode: {
        enabled: false,
        audioTimeTracking: {} as { [audioId: string]: number },
      },

      // Audio Player State
      audioPlayer: {
        isOpen: false,
        currentAudio: null,
        playlist: [],
        currentIndex: -1,
        isPlaying: false,
        volume: 1,
        isMuted: false,
        isShuffled: false,
        isLooped: false,
        currentTime: 0,
      },
      isMiniPlayer: false,

      // UI Preferences
      useFolderThumbnails: false,
      useTagThumbnails: false,
      showTagHoverPreview: false,
      enablePodcastMode: false,
      defaultLandingPage: 'dashboard',
      requestPageSize: 50,
      infoBoxSize: 100, // Percentage size of info box (50-150%)
      autoplayGifsInGrid: false,
      transitionEffect: 'slide',
      detailViewMode: 'fit',
      detailScrollBehavior: 'zoom',

      tagNetworkSettings: {
        detailLevel: 1,
        showInterLinks: false,
        zoomLevel: 1,
        connectionStrength: 'balanced',
        showLabels: true,
        panelSize: 'compact',
      },

      dashboardAnalyticsTab: 'overview',

      // Visualizer Settings
      visualizerSettings: {
        visBarCount: 32,
        visBarRound: 0.4,
        visGlow: 12,
        visOpacity: 0.8,
        visType: 'Bars',
        visSmoothing: 0.7,
      },

      // Actions
      setCurrentLibraryPath: (path: string) => set({ currentLibraryPath: path }),
      setSidebarOpen: (open: boolean) => set({ sidebarOpen: open }),
      setSidebarWidth: (width: number) => set({ sidebarWidth: width }),
      setIsLoading: (loading: boolean) => set({ isLoading: loading }),
      toggleTheme: () => set((state) => ({ theme: state.theme === 'light' ? 'dark' : 'light' })),
      setIsMobile: (isMobile: boolean) => set({ isMobile }),
      setAccentColor: (color: AppState['accentColor']) => set({ accentColor: color }),
      setUseFolderThumbnails: (value: boolean) => set({ useFolderThumbnails: value }),
      setUseTagThumbnails: (value: boolean) => set({ useTagThumbnails: value }),
      setShowTagHoverPreview: (value: boolean) => set({ showTagHoverPreview: value }),
      setEnablePodcastMode: (value: boolean) => set({ enablePodcastMode: value }),
      setDefaultLandingPage: (page: 'dashboard' | 'all') => set({ defaultLandingPage: page }),
      setAutoplayGifsInGrid: (value: boolean) => set({ autoplayGifsInGrid: value }),
      setRequestPageSize: (size: number) =>
        set({ requestPageSize: Math.max(10, Math.min(500, Math.floor(size))) }),
      setInfoBoxSize: (size: number) => set({ infoBoxSize: Math.max(50, Math.min(150, Math.floor(size))) }),
      setTransitionEffect: (effect) => set({ transitionEffect: effect }),
      setDetailViewMode: (mode) => set({ detailViewMode: mode }),
      setDetailScrollBehavior: (behavior) => set({ detailScrollBehavior: behavior }),
      setTagNetworkSettings: (partial) =>
        set((state) => ({
          tagNetworkSettings: { ...state.tagNetworkSettings, ...partial },
        })),
      setDashboardAnalyticsTab: (tab) => set({ dashboardAnalyticsTab: tab }),
      setCurrentFolder: (folderId: string | null) => {
        set({ currentFolder: folderId });
      },

      setCurrentTag: (tag: string | null) => {
        set({ currentTag: tag });
      },

      setFolderTree: (tree: FolderNode[] | null) => set({ folderTree: tree }),

      setCurrentView: (view) => set({ currentView: { ...view, type: 'grid' } }),
      setFilters: (filters) =>
        set((state) => ({
          filters: {
            tags: filters.tags,
            excludeTags: filters.excludeTags ?? [],
            fileTypes: filters.fileTypes,
            color: filters.color ?? null,
            colorThreshold: filters.colorThreshold ?? state.filters.colorThreshold ?? 55,
          },
        })),
      setSortOptions: (sortOptions) => set({ sortOptions }),
      // Helper to refresh random order consistently across app
      shuffleRandomOrder: () =>
        set((state) => ({
          sortOptions: {
            ...state.sortOptions,
            randomSeed: Date.now(),
          },
        })),

      setDetailedPhoto: (photoId: string | null) => {
        set({ detailedPhoto: photoId });
      },
      setNavigationList: (ids: string[]) => set({ navigationList: ids }),

      setSearchQuery: (query: string) => {
        set({ searchQuery: query });
      },

      saveScrollPosition: (position: number) => {
        const state = get();
        const currentFolder = state.currentFolder;
        const currentTag = state.currentTag;

        // Create a unique key for the current view (folder, tag, or root)
        let viewKey = 'root'; // Default for root view (all photos)
        if (currentFolder) {
          viewKey = `folder-${currentFolder}`;
        } else if (currentTag) {
          viewKey = `tag-${currentTag}`;
        }

        set((state) => ({
          scrollPositions: {
            ...state.scrollPositions,
            [viewKey]: position,
          },
        }));
      },

      restoreScrollPosition: () => {
        const state = get();
        const currentFolder = state.currentFolder;
        const currentTag = state.currentTag;

        // Create the same unique key for the current view
        let viewKey = 'root'; // Default for root view (all photos)
        if (currentFolder) {
          viewKey = `folder-${currentFolder}`;
        } else if (currentTag) {
          viewKey = `tag-${currentTag}`;
        }

        const scrollPosition = state.scrollPositions[viewKey] || 0;
        if (scrollPosition > 0) {
          // Use requestAnimationFrame to ensure DOM is ready
          requestAnimationFrame(() => {
            window.scrollTo({ top: scrollPosition, behavior: 'instant' });
          });
        }
      },

      clearScrollPosition: (viewId?: string) => {
        const state = get();
        const currentFolder = state.currentFolder;
        const currentTag = state.currentTag;

        // Determine which view to clear
        let viewKey: string;
        if (viewId) {
          viewKey = viewId;
        } else {
          // Clear current view
          viewKey = 'root'; // Default for root view
          if (currentFolder) {
            viewKey = `folder-${currentFolder}`;
          } else if (currentTag) {
            viewKey = `tag-${currentTag}`;
          }
        }

        set((state) => {
          const newScrollPositions = { ...state.scrollPositions };
          delete newScrollPositions[viewKey];
          return { scrollPositions: newScrollPositions };
        });
      },

      // Podcast Mode Actions
      togglePodcastMode: () =>
        set((state) => ({
          podcastMode: {
            ...state.podcastMode,
            enabled: !state.podcastMode.enabled,
          },
        })),

      saveAudioTime: (audioId: string, time: number) =>
        set((state) => ({
          podcastMode: {
            ...state.podcastMode,
            audioTimeTracking: {
              ...state.podcastMode.audioTimeTracking,
              [audioId]: time,
            },
          },
        })),

      getAudioTime: (audioId: string) => {
        const state = get();
        return state.podcastMode.audioTimeTracking[audioId] || 0;
      },

      clearAudioTime: (audioId: string) =>
        set((state) => {
          const newTimeTracking = { ...state.podcastMode.audioTimeTracking };
          delete newTimeTracking[audioId];
          return {
            podcastMode: {
              ...state.podcastMode,
              audioTimeTracking: newTimeTracking,
            },
          };
        }),

      clearAllAudioTimes: () =>
        set((state) => ({
          podcastMode: {
            ...state.podcastMode,
            audioTimeTracking: {},
          },
        })),

      // Audio Player Actions
      openAudioPlayer: (audio: PhotoMetadata, playlist?: PhotoMetadata[]) =>
        set((state) => ({
          audioPlayer: {
            ...state.audioPlayer,
            isOpen: true,
            currentAudio: audio,
            playlist: playlist || [audio],
            currentIndex: playlist ? playlist.findIndex((item) => item.id === audio.id) : 0,
          },
        })),

      closeAudioPlayer: () =>
        set((state) => ({
          audioPlayer: {
            ...state.audioPlayer,
            isOpen: false,
            currentAudio: null,
            playlist: [],
            currentIndex: -1,
            isPlaying: false,
          },
        })),

      setAudioPlayerState: (updates: Partial<AppState['audioPlayer']>) =>
        set((state) => ({
          audioPlayer: {
            ...state.audioPlayer,
            ...updates,
          },
        })),

      playNextAudio: () =>
        set((state) => {
          const { audioPlayer } = state;
          if (audioPlayer.playlist.length === 0) return state;

          let nextIndex = audioPlayer.currentIndex + 1;
          if (nextIndex >= audioPlayer.playlist.length) {
            nextIndex = 0; // Loop to beginning
          }

          return {
            audioPlayer: {
              ...audioPlayer,
              currentAudio: audioPlayer.playlist[nextIndex],
              currentIndex: nextIndex,
            },
          };
        }),

      playPreviousAudio: () =>
        set((state) => {
          const { audioPlayer } = state;
          if (audioPlayer.playlist.length === 0) return state;

          let prevIndex = audioPlayer.currentIndex - 1;
          if (prevIndex < 0) {
            prevIndex = audioPlayer.playlist.length - 1; // Loop to end
          }

          return {
            audioPlayer: {
              ...audioPlayer,
              currentAudio: audioPlayer.playlist[prevIndex],
              currentIndex: prevIndex,
            },
          };
        }),

      setMiniPlayer: (value: boolean) => set({ isMiniPlayer: value }),

      // Visualizer Settings Actions
      setVisualizerSettings: (settings: Partial<AppState['visualizerSettings']>) =>
        set((state) => ({
          visualizerSettings: {
            ...state.visualizerSettings,
            ...settings,
          },
        })),
    }),
    {
      name: 'kiwi-app-storage',
      partialize: (state) => ({
        // Only persist user preferences, not large data
        theme: state.theme,
        accentColor: state.accentColor,
        sidebarOpen: state.sidebarOpen,
        sidebarWidth: state.sidebarWidth,
        currentView: state.currentView,
        filters: state.filters,
        sortOptions: state.sortOptions,
        podcastMode: state.podcastMode,
        visualizerSettings: state.visualizerSettings, // Persist visualizer settings
        useFolderThumbnails: state.useFolderThumbnails,
        useTagThumbnails: state.useTagThumbnails,
        showTagHoverPreview: state.showTagHoverPreview,
        enablePodcastMode: state.enablePodcastMode,
        defaultLandingPage: state.defaultLandingPage,
        requestPageSize: state.requestPageSize,
        infoBoxSize: state.infoBoxSize,
        transitionEffect: state.transitionEffect,
        detailViewMode: state.detailViewMode,
        detailScrollBehavior: state.detailScrollBehavior,
        tagNetworkSettings: state.tagNetworkSettings,
        dashboardAnalyticsTab: state.dashboardAnalyticsTab,
        audioPlayer: {
          volume: state.audioPlayer.volume,
          isMuted: state.audioPlayer.isMuted,
          isShuffled: state.audioPlayer.isShuffled,
          isLooped: state.audioPlayer.isLooped,
        }, // Persist audio player preferences
        // Query-owned library data is intentionally not persisted here.
      }),
    },
  ),
);
