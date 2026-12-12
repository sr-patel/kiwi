import { access } from 'node:fs/promises';
import path from 'node:path';
import { PhotoLibraryDatabase } from './db/database.mjs';
import type { DatabaseStats } from './db/types.mjs';
import { errorMessage } from './errors.mjs';
import {
  listPhotoDirs,
  loadMtimeData,
  photoIdFromInfoDirName,
  upsertPhotoFromMetadata,
} from './library-sync.mjs';
import { logger } from './logger.mjs';

export interface RegenerateOptions {
  libraryPath: string;
  dbPath?: string;
  db?: PhotoLibraryDatabase;
}

export interface RegenerateResult {
  processedCount: number;
  errorCount: number;
  stats: DatabaseStats;
}

export async function generateDatabaseFromLibrary(
  options: RegenerateOptions,
): Promise<RegenerateResult> {
  const { libraryPath } = options;
  const dbPath = options.dbPath ?? options.db?.dbPath;
  const startTime = Date.now();

  if (!libraryPath || !dbPath) {
    throw new Error('Library path and database path must be configured');
  }

  logger.info({ libraryPath, dbPath }, 'Starting database regeneration from library files');

  const libraryExists = await access(libraryPath)
    .then(() => true)
    .catch(() => false);
  if (!libraryExists) {
    throw new Error(`Library path not found: ${libraryPath}`);
  }

  const imagesDir = path.join(libraryPath, 'images');
  const imagesExists = await access(imagesDir)
    .then(() => true)
    .catch(() => false);
  if (!imagesExists) {
    throw new Error(`Images directory not found: ${imagesDir}`);
  }

  const ownsDatabase = !options.db;
  const db = options.db ?? new PhotoLibraryDatabase(dbPath);

  if (ownsDatabase) {
    await db.initialize();
  }

  try {
    await db.clearAllData();

    const mtimeData = await loadMtimeData(libraryPath);
    const photoDirs = await listPhotoDirs(libraryPath);

    let processedCount = 0;
    let errorCount = 0;

    for (const entry of photoDirs) {
      const photoId = photoIdFromInfoDirName(entry.name);
      const metadataPath = path.join(imagesDir, entry.name, 'metadata.json');

      try {
        await upsertPhotoFromMetadata(db, photoId, metadataPath, { mtimeData });
        processedCount++;
      } catch (error) {
        logger.warn({ dir: entry.name, err: errorMessage(error) }, 'Failed to process photo dir');
        errorCount++;
      }
    }

    await db.updateCacheInfo('last_refresh', new Date().toISOString());
    await db.updateCacheInfo('total_photos', processedCount.toString());
    await db.updateCacheInfo('source', 'library_files');

    const totalTime = Date.now() - startTime;
    const stats = await db.getStats();

    logger.info(
      { processedCount, errorCount, elapsedMs: totalTime, totalTags: stats.totalTags },
      'Database regeneration completed',
    );

    return { processedCount, errorCount, stats };
  } finally {
    if (ownsDatabase) {
      db.close();
    }
  }
}
