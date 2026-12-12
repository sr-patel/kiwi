import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import Database from 'better-sqlite3';
import { logger } from '../logger.mjs';
import { FolderRepository, type FolderPhotoRelationship, type FolderThumbnailPhoto } from './folder-repo.mjs';
import { PhotoRepository } from './photo-repo.mjs';
import { getOrderByClause, type OrderByOptions } from './query-helpers.mjs';
import { ensureFtsSchema, SearchRepository } from './search-repo.mjs';
import { StatsRepository } from './stats-repo.mjs';
import { TagRepository, type TagPhotoRelationship } from './tag-repo.mjs';
import type {
  DashboardAnalytics,
  DatabaseStats,
  FolderNodeLike,
  GetPhotosOptions,
  MultiTagPaginationOptions,
  PaginationOptions,
  PhotoInput,
  PhotoRecord,
  PhotosPageRecord,
  SearchOptions,
  SearchTotals,
  TagCoOccurrence,
  TagPaginationOptions,
} from './types.mjs';

export class PhotoLibraryDatabase {
  public readonly dbPath: string;
  private db: Database.Database | null = null;
  private readonly preparedStatements = new Map<string, Database.Statement>();

  public readonly photos: PhotoRepository;
  public readonly search: SearchRepository;
  public readonly folders: FolderRepository;
  public readonly tags: TagRepository;
  public readonly stats: StatsRepository;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    const requireDb = () => this.requireDb();
    this.photos = new PhotoRepository(requireDb);
    this.search = new SearchRepository(requireDb, this.photos);
    this.folders = new FolderRepository(requireDb);
    this.tags = new TagRepository(requireDb, (key, sql) => this.getStatement(key, sql));
    this.stats = new StatsRepository(requireDb, dbPath);
  }

  private requireDb(): Database.Database {
    if (!this.db) {
      throw new Error('Database has not been initialized');
    }
    return this.db;
  }

  async initialize(): Promise<boolean> {
    const dbDir = path.dirname(this.dbPath);
    await mkdir(dbDir, { recursive: true });

    this.db = new Database(this.dbPath);
    this.db.pragma('foreign_keys = ON');
    this.db.pragma('busy_timeout = 5000');
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this.db.pragma('cache_size = -64000');
    this.db.pragma('temp_store = MEMORY');
    this.db.pragma('mmap_size = 268435456');
    this.db.pragma('page_size = 4096');
    this.db.pragma('auto_vacuum = INCREMENTAL');
    this.db.pragma('optimize');

    await this.createTables();

    const columns = this.db.prepare('PRAGMA table_info(photos)').all() as Array<{ name: string }>;
    if (!columns.some((col) => col.name === 'metadata_hash')) {
      this.db.exec('ALTER TABLE photos ADD COLUMN metadata_hash TEXT');
      logger.info('Added metadata_hash column to photos table');
    }
    if (!columns.some((col) => col.name === 'palettes')) {
      this.db.exec('ALTER TABLE photos ADD COLUMN palettes TEXT');
      logger.info('Added palettes column to photos table');
    }

    ensureFtsSchema(this.db);
    return true;
  }

  getStatement(key: string, sql: string): Database.Statement {
    let stmt = this.preparedStatements.get(key);
    if (!stmt) {
      stmt = this.requireDb().prepare(sql);
      this.preparedStatements.set(key, stmt);
    }
    return stmt;
  }

  getOrderByClause(orderBy?: string | null, options: OrderByOptions = {}): string {
    return getOrderByClause(orderBy, options);
  }

  async createTables(): Promise<void> {
    const db = this.requireDb();
    db.exec(`
      CREATE TABLE IF NOT EXISTS photos (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        ext TEXT NOT NULL,
        size INTEGER NOT NULL,
        mtime TEXT NOT NULL,
        type TEXT NOT NULL,
        width INTEGER,
        height INTEGER,
        duration REAL,
        fps TEXT,
        codec TEXT,
        audio_codec TEXT,
        bitrate INTEGER,
        sample_rate INTEGER,
        channels INTEGER,
        exif_data TEXT,
        gps_latitude REAL,
        gps_longitude REAL,
        gps_altitude REAL,
        camera TEXT,
        date_time TEXT,
        btime TEXT,
        url TEXT,
        annotation TEXT,
        palettes TEXT,
        metadata_hash TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS photo_colors (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        photo_id TEXT NOT NULL,
        r INTEGER NOT NULL,
        g INTEGER NOT NULL,
        b INTEGER NOT NULL,
        ratio REAL NOT NULL,
        FOREIGN KEY (photo_id) REFERENCES photos(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS tags (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        photo_id TEXT NOT NULL,
        tag TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (photo_id) REFERENCES photos(id) ON DELETE CASCADE,
        UNIQUE(photo_id, tag)
      );

      CREATE TABLE IF NOT EXISTS photo_folders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        photo_id TEXT NOT NULL,
        folder_id TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (photo_id) REFERENCES photos(id) ON DELETE CASCADE,
        UNIQUE(photo_id, folder_id)
      );

      CREATE TABLE IF NOT EXISTS cache_info (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE INDEX IF NOT EXISTS idx_photos_type ON photos(type);
      CREATE INDEX IF NOT EXISTS idx_photos_mtime ON photos(mtime);
      CREATE INDEX IF NOT EXISTS idx_photos_name ON photos(name);
      CREATE INDEX IF NOT EXISTS idx_tags_photo_id ON tags(photo_id);
      CREATE INDEX IF NOT EXISTS idx_tags_tag ON tags(tag);
      CREATE INDEX IF NOT EXISTS idx_photo_folders_photo_id ON photo_folders(photo_id);
      CREATE INDEX IF NOT EXISTS idx_photo_folders_folder_id ON photo_folders(folder_id);
      CREATE INDEX IF NOT EXISTS idx_photos_type_mtime ON photos(type, mtime);
      CREATE INDEX IF NOT EXISTS idx_photos_size_type ON photos(size, type);
      CREATE INDEX IF NOT EXISTS idx_photos_date_type ON photos(date_time, type);
      CREATE INDEX IF NOT EXISTS idx_tags_tag_photo_id ON tags(tag, photo_id);
      CREATE INDEX IF NOT EXISTS idx_photo_folders_folder_photo ON photo_folders(folder_id, photo_id);
      CREATE INDEX IF NOT EXISTS idx_photos_listing ON photos(type, mtime, id, name, size);
      CREATE INDEX IF NOT EXISTS idx_photos_image_files ON photos(ext)
        WHERE LOWER(ext) IN ('jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'tiff', 'tif', 'avif');
      CREATE INDEX IF NOT EXISTS idx_photos_name_lower ON photos(LOWER(name));
      CREATE INDEX IF NOT EXISTS idx_photos_camera_lower ON photos(LOWER(camera));
      CREATE INDEX IF NOT EXISTS idx_tags_tag_lower ON tags(LOWER(tag));
      CREATE INDEX IF NOT EXISTS idx_photo_colors_photo_id ON photo_colors(photo_id);
      CREATE INDEX IF NOT EXISTS idx_photo_colors_rgb ON photo_colors(r, g, b, ratio);
    `);
  }

  close(): void {
    if (this.db) {
      this.preparedStatements.clear();
      this.db.close();
      this.db = null;
    }
  }

  getRawDatabase(): Database.Database | null {
    return this.db;
  }

  async clearAllData(): Promise<boolean> {
    const db = this.requireDb();
    db.prepare('DELETE FROM photo_colors').run();
    db.prepare('DELETE FROM tags').run();
    db.prepare('DELETE FROM photo_folders').run();
    db.prepare('DELETE FROM photos').run();
    db.prepare('DELETE FROM cache_info').run();
    db.prepare("DELETE FROM sqlite_sequence WHERE name IN ('tags', 'photo_folders', 'photo_colors')").run();
    return true;
  }

  async clearAllDataForRebuild(): Promise<boolean> {
    const db = this.requireDb();
    db.prepare('DELETE FROM photo_colors').run();
    db.prepare('DELETE FROM tags').run();
    db.prepare('DELETE FROM photo_folders').run();
    db.prepare('DELETE FROM photos').run();
    db.prepare('DELETE FROM cache_info').run();
    db.prepare('VACUUM').run();
    return true;
  }

  // Photo facade methods
  upsertPhoto(photoData: PhotoInput): boolean {
    return this.photos.upsertPhoto(photoData);
  }
  syncPhoto(photoData: PhotoInput, folders: string[] = [], tags: string[] = []): boolean {
    return this.photos.syncPhoto(photoData, folders, tags);
  }
  insertPhotosBatch(photosData: PhotoInput[]): Promise<boolean> {
    return this.photos.insertPhotosBatch(photosData);
  }
  getPhotos(options?: GetPhotosOptions): Promise<PhotoRecord[]> {
    return this.photos.getPhotos(options);
  }
  getPhotoById(id: string): Promise<PhotoRecord | null> {
    return this.photos.getPhotoById(id);
  }
  getPhotoCount(options?: Pick<GetPhotosOptions, 'type' | 'search'>): Promise<number> {
    return this.photos.getPhotoCount(options);
  }
  getPhotosPaginated(options?: PaginationOptions): Promise<PhotosPageRecord> {
    return this.photos.getPhotosPaginated(options);
  }
  getPhotosPaginatedFast(options?: PaginationOptions): Promise<PhotosPageRecord> {
    return this.photos.getPhotosPaginatedFast(options);
  }
  deletePhoto(id: string): Promise<boolean> {
    return this.photos.deletePhoto(id);
  }
  removePhotosBatch(ids: string[]): Promise<void> {
    return this.photos.removePhotosBatch(ids);
  }

  // Search facade methods
  searchPhotos(options?: SearchOptions): Promise<PhotoRecord[]> {
    return this.search.searchPhotos(options);
  }
  getSearchTotals(options?: SearchOptions): Promise<SearchTotals> {
    return this.search.getSearchTotals(options);
  }
  getSearchCount(options?: SearchOptions): Promise<number> {
    return this.search.getSearchCount(options);
  }
  getSearchTotalSize(options?: SearchOptions): Promise<number> {
    return this.search.getSearchTotalSize(options);
  }

  // Folder facade methods
  getPhotoCountsByFolder(): Promise<Record<string, number>> {
    return this.folders.getPhotoCountsByFolder();
  }
  insertPhotoFolderRelationships(relationships: FolderPhotoRelationship[]): Promise<boolean> {
    return this.folders.insertPhotoFolderRelationships(relationships);
  }
  getPhotoCountForFolder(folderId: string): Promise<number> {
    return this.folders.getPhotoCountForFolder(folderId);
  }
  getFoldersForPhoto(photoId: string): Promise<string[]> {
    return this.folders.getFoldersForPhoto(photoId);
  }
  getPhotosForFolder(folderId: string): Promise<string[]> {
    return this.folders.getPhotosForFolder(folderId);
  }
  removePhotoFolderRelationships(photoId: string): Promise<number> {
    return this.folders.removePhotoFolderRelationships(photoId);
  }
  removePhotoFolderRelationshipsBatch(ids: string[]): Promise<void> {
    return this.folders.removePhotoFolderRelationshipsBatch(ids);
  }
  getRecursivePhotoCountForFolder(
    folderId: string,
    folderTree?: FolderNodeLike[] | null,
  ): Promise<number> {
    return this.folders.getRecursivePhotoCountForFolder(folderId, folderTree);
  }
  getRecursiveFolderCounts(
    folderTree?: FolderNodeLike[] | unknown[] | null,
  ): Promise<Record<string, number>> {
    return this.folders.getRecursiveFolderCounts(folderTree);
  }
  getAllFolderIds(): Promise<string[]> {
    return this.folders.getAllFolderIds();
  }
  getFirstImageInFolder(folderId: string): FolderThumbnailPhoto | null {
    return this.folders.getFirstImageInFolder(folderId);
  }

  // Tag facade methods
  insertPhotoTagRelationships(relationships: TagPhotoRelationship[]): Promise<boolean> {
    return this.tags.insertPhotoTagRelationships(relationships);
  }
  getTagsForPhoto(photoId: string): Promise<string[]> {
    return this.tags.getTagsForPhoto(photoId);
  }
  removePhotoTagRelationships(photoId: string): Promise<number> {
    return this.tags.removePhotoTagRelationships(photoId);
  }
  removePhotoTagRelationshipsBatch(ids: string[]): Promise<void> {
    return this.tags.removePhotoTagRelationshipsBatch(ids);
  }
  getTagCounts(): Promise<Record<string, number>> {
    return this.tags.getTagCounts();
  }
  getRandomTagThumbnails(): Promise<Record<string, { id: string; name: string; ext: string }>> {
    return this.tags.getRandomTagThumbnails();
  }
  getTagCoOccurrences(options?: {
    minWeight?: number;
    minTagCount?: number;
    limit?: number;
  }): Promise<TagCoOccurrence[]> {
    return this.tags.getTagCoOccurrences(options);
  }
  getAllTags(): Promise<Array<{ tag: string }>> {
    return this.tags.getAllTags();
  }
  getPhotosByTagPaginated(options: TagPaginationOptions): Promise<PhotosPageRecord> {
    return this.tags.getPhotosByTagPaginated(options);
  }
  getPhotosByTagsPaginated(options: MultiTagPaginationOptions): Promise<PhotosPageRecord> {
    return this.tags.getPhotosByTagsPaginated(options);
  }
  getPhotoCountForTag(tag: string): Promise<number> {
    return this.tags.getPhotoCountForTag(tag);
  }

  // Stats facade methods
  updateCacheInfo(key: string, value: string): Promise<boolean> {
    return this.stats.updateCacheInfo(key, value);
  }
  getCacheInfo(key: string): Promise<string | null> {
    return this.stats.getCacheInfo(key);
  }
  getStats(): Promise<DatabaseStats> {
    return this.stats.getStats();
  }
  getDashboardAnalytics(): Promise<DashboardAnalytics> {
    return this.stats.getDashboardAnalytics();
  }
  getDatabaseSize(): Promise<number> {
    return this.stats.getDatabaseSize();
  }
}
