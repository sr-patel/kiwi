export interface PhotoGps {
  latitude: number;
  longitude: number | null;
  altitude: number | null;
}

export interface PhotoPaletteEntry {
  color: [number, number, number];
  ratio: number;
}

export interface PhotoRow {
  id: string;
  name: string;
  ext: string;
  size: number;
  mtime: string;
  type: string;
  width: number | null;
  height: number | null;
  duration: number | null;
  fps: string | null;
  codec: string | null;
  audio_codec: string | null;
  bitrate: number | null;
  sample_rate: number | null;
  channels: number | null;
  exif_data: string | null;
  gps_latitude: number | null;
  gps_longitude: number | null;
  gps_altitude: number | null;
  camera: string | null;
  date_time: string | null;
  btime: string | null;
  url: string | null;
  annotation: string | null;
  palettes: string | null;
  metadata_hash: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface PhotoRecord extends Omit<PhotoRow, 'palettes'> {
  exif: Record<string, unknown> | null;
  gps: PhotoGps | null;
  palettes?: PhotoPaletteEntry[];
  folders?: string[];
  tags?: string[];
  thumbnailUrl?: string;
}

export interface PhotoInput {
  id: string;
  name: string;
  ext: string;
  size: number;
  mtime: string | number;
  type?: string | null;
  width?: number | null;
  height?: number | null;
  duration?: number | null;
  fps?: string | null;
  codec?: string | null;
  audioCodec?: string | null;
  bitrate?: number | null;
  sampleRate?: number | null;
  channels?: number | null;
  exif?: Record<string, unknown> | null;
  gps?: { latitude?: number | null; longitude?: number | null; altitude?: number | null } | null;
  camera?: string | null;
  dateTime?: string | null;
  btime?: string | number | null;
  modificationTime?: string | number | null;
  url?: string | null;
  annotation?: string | null;
  palettes?: PhotoPaletteEntry[] | null;
  metadata_hash?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface PhotosPageRecord {
  photos: PhotoRecord[];
  total: number;
  totalSize: number;
  hasMore: boolean;
}

export interface GetPhotosOptions {
  type?: string | null | undefined;
  limit?: number | null | undefined;
  offset?: number | undefined;
  orderBy?: string | undefined;
  orderDirection?: string | undefined;
  search?: string | null | undefined;
}

export interface PaginationOptions {
  folderId?: string | null | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
  orderBy?: string | undefined;
  orderDirection?: string | undefined;
  randomSeed?: number | undefined;
}

export interface SearchOptions {
  query?: string | undefined;
  type?: string | null | undefined;
  limit?: number | undefined;
  offset?: number | undefined;
  orderBy?: string | undefined;
  orderDirection?: string | undefined;
  folderId?: string | null | undefined;
  tagContext?: string | null | undefined;
  excludeTags?: string[] | undefined;
  color?: string | null | undefined;
  colorThreshold?: number | undefined;
  randomSeed?: number | undefined;
}

export interface SearchTotals {
  total: number;
  totalSize: number;
}

export interface TagPaginationOptions {
  tag: string;
  limit?: number | undefined;
  offset?: number | undefined;
  orderBy?: string | undefined;
  orderDirection?: string | undefined;
  randomSeed?: number | undefined;
}

export interface MultiTagPaginationOptions {
  tags: string[];
  limit?: number | undefined;
  offset?: number | undefined;
  orderBy?: string | undefined;
  orderDirection?: string | undefined;
  randomSeed?: number | undefined;
}

export interface FolderNodeLike {
  id: string;
  name?: string;
  children?: FolderNodeLike[];
}

export interface TagCoOccurrence {
  source: string;
  target: string;
  weight: number;
}

export interface DatabaseStats {
  totalPhotos: number;
  totalFolders: number;
  totalTags: number;
  typeStats: Array<{ type: string; count: number }>;
  extensionStats: Array<{ ext: string; count: number; avgSize: number; totalSize: number }>;
  totalSize: number;
  dbSize: number;
}

export interface DashboardAnalytics {
  timelineByMonth: Array<{ month: string; count: number }>;
  storageByGroup: Array<{ group: string; totalSize: number; count: number }>;
  topTags: Array<{ tag: string; count: number }>;
  topFolders: Array<{ folderId: string; count: number }>;
  resolutionBuckets: Array<{ bucket: string; count: number }>;
  orientationStats: {
    landscape: number;
    portrait: number;
    square: number;
  };
  summary: {
    avgFileSize: number;
    taggedPhotos: number;
    untaggedPhotos: number;
    imageCount: number;
  };
}

export interface WatcherActivityEntry {
  id: number;
  timestamp: string;
  type: string;
  message: string;
  photoId?: string;
  photoName?: string;
  details?: Record<string, unknown>;
}

export interface WatcherStatus {
  running: boolean;
  libraryPath: string | null;
  lastEvent: string | null;
  lastEventTime: string | null;
  lastError: string | null;
  pendingCount: number;
  processedCount: number;
  lastReconcileTime: string | null;
  activityLog: WatcherActivityEntry[];
}
