import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import chokidar, { type FSWatcher } from 'chokidar';
import type { PhotoLibraryDatabase } from './db/database.mjs';
import type { WatcherActivityEntry, WatcherStatus } from './db/types.mjs';
import { errorMessage } from './errors.mjs';
import {
  deletePhotoById,
  isPhotoMtimeKey,
  loadMtimeData,
  photoIdFromInfoDirName,
  photoInfoDirExists,
  reconcileLibrary,
  upsertPhotoFromMetadata,
  type MtimeMap,
  type ReconcileResult,
} from './library-sync.mjs';
import { logger } from './logger.mjs';

export interface WatcherManagerOptions {
  onLibraryChanged?: () => void;
  onStatusChanged?: (status: WatcherStatus) => void;
  runReconcile?: (database: PhotoLibraryDatabase, libraryPath: string) => Promise<ReconcileResult>;
}

export interface WatcherManager {
  startWatcher(libraryPath: string, database: PhotoLibraryDatabase): Promise<FSWatcher>;
  stopWatcher(): Promise<void>;
  getWatcherStatus(): WatcherStatus;
  setLastReconcileTime(isoString: string): void;
  recordReconcileResult(result: ReconcileResult): void;
}

const DEBOUNCE_MS = 200;
const RECONCILE_DEBOUNCE_MS = 1000;
const METADATA_RETRY_MS = 100;
const METADATA_RETRY_ATTEMPTS = 30;
const MAX_ACTIVITY_LOG = 200;

export function createWatcherManager(options: WatcherManagerOptions = {}): WatcherManager {
  const {
    onLibraryChanged = () => {},
    onStatusChanged = () => {},
    runReconcile = (db, libraryPath) => reconcileLibrary(db, libraryPath),
  } = options;

  let watcher: FSWatcher | null = null;
  let activeDb: PhotoLibraryDatabase | null = null;
  let mtimeData: MtimeMap = {};
  let mtimeSnapshot: MtimeMap = {};
  const pendingPaths = new Map<string, 'upsert' | 'delete'>();
  const pendingDeletes = new Set<string>();
  const activityLog: WatcherActivityEntry[] = [];
  let activityCounter = 0;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let reconcileTimer: ReturnType<typeof setTimeout> | null = null;
  let isProcessing = false;
  let processingPromise: Promise<void> | null = null;
  let reconcilePromise: Promise<void> | null = null;
  let mtimeSyncPromise: Promise<void> | null = null;
  let generation = 0;

  const status: Omit<WatcherStatus, 'activityLog'> = {
    running: false,
    libraryPath: null,
    lastEvent: null,
    lastEventTime: null,
    lastError: null,
    pendingCount: 0,
    processedCount: 0,
    lastReconcileTime: null,
  };

  function getWatcherStatus(): WatcherStatus {
    return {
      ...status,
      pendingCount: pendingPaths.size + pendingDeletes.size,
      activityLog: [...activityLog],
    };
  }

  function emitStatus(): void {
    try {
      onStatusChanged(getWatcherStatus());
    } catch (error) {
      logger.warn({ err: errorMessage(error) }, 'Watcher status listener failed');
    }
  }

  function notifyLibraryChanged(): void {
    try {
      onLibraryChanged();
    } catch (error) {
      logger.warn({ err: errorMessage(error) }, 'Watcher cache invalidation failed');
    }
  }

  function appendActivity(
    entry: Omit<WatcherActivityEntry, 'id' | 'timestamp'>,
  ): WatcherActivityEntry {
    const record: WatcherActivityEntry = {
      id: ++activityCounter,
      timestamp: new Date().toISOString(),
      ...entry,
    };
    activityLog.unshift(record);
    if (activityLog.length > MAX_ACTIVITY_LOG) {
      activityLog.length = MAX_ACTIVITY_LOG;
    }

    logger.debug({ type: record.type, message: record.message }, 'Watcher activity');
    emitStatus();
    return record;
  }

  function logReconcileResult(result: ReconcileResult): void {
    const upserted = result.upsertedPhotos ?? [];
    const deleted = result.deletedPhotos ?? [];

    for (const photo of upserted) {
      appendActivity({
        type: photo.isNew ? 'photo_added' : 'photo_updated',
        message: photo.isNew ? `Added "${photo.name}"` : `Updated "${photo.name}"`,
        photoId: photo.id,
        photoName: photo.name,
      });
    }
    for (const photo of deleted) {
      appendActivity({
        type: 'photo_removed',
        message: `Removed "${photo.name}"`,
        photoId: photo.id,
        photoName: photo.name,
      });
    }
    if ((result.upserted || 0) === 0 && (result.deleted || 0) === 0) {
      return;
    }
    appendActivity({
      type: 'reconcile',
      message: `Reconcile complete — ${result.upserted} upserted, ${result.deleted} removed`,
      details: {
        upserted: result.upserted,
        deleted: result.deleted,
        unchanged: result.unchanged,
      },
    });
  }

  function queuePhotoDelete(photoId: string | null): void {
    if (!photoId) return;
    pendingDeletes.add(photoId);
    status.pendingCount = pendingPaths.size + pendingDeletes.size;
    scheduleProcess();
  }

  async function removePhotoFromDb(photoId: string): Promise<boolean> {
    if (!activeDb) return false;
    const existing = await activeDb.getPhotoById(photoId);
    if (!existing) return false;

    await deletePhotoById(activeDb, photoId);
    appendActivity({
      type: 'photo_removed',
      message: `Removed "${existing.name}"`,
      photoId,
      photoName: existing.name,
    });
    return true;
  }

  async function syncMtimeChanges(
    libraryPath: string,
    syncGeneration = generation,
  ): Promise<void> {
    let newMtime: MtimeMap;
    try {
      const mtimePath = path.join(libraryPath, 'mtime.json');
      const raw = await readFile(mtimePath, 'utf8');
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('mtime.json is not an object');
      }
      newMtime = parsed as MtimeMap;
    } catch (error) {
      appendActivity({
        type: 'error',
        message: `mtime.json read failed — skipping sync: ${errorMessage(error)}`,
      });
      return;
    }
    if (syncGeneration !== generation) return;

    const prevIds = Object.keys(mtimeSnapshot).filter(isPhotoMtimeKey);
    const newIdSet = new Set(Object.keys(newMtime).filter(isPhotoMtimeKey));
    const newPhotoIds = [...newIdSet].filter((photoId) => !prevIds.includes(photoId));
    const removedPhotoIds = prevIds.filter((photoId) => !newIdSet.has(photoId));

    // A failed/partial mtime write can look like every photo was removed — bail out.
    if (
      removedPhotoIds.length > 0 &&
      prevIds.length > 2 &&
      removedPhotoIds.length >= prevIds.length * 0.5
    ) {
      appendActivity({
        type: 'error',
        message: `mtime.json dropped ${removedPhotoIds.length}/${prevIds.length} ids — running reconcile instead of bulk delete`,
      });
      scheduleReconcile();
      return;
    }

    mtimeData = newMtime;
    mtimeSnapshot = { ...newMtime };

    if (removedPhotoIds.length > 0) {
      const confirmedRemoved: string[] = [];
      for (const photoId of removedPhotoIds) {
        if (syncGeneration !== generation) return;
        if (!(await photoInfoDirExists(libraryPath, photoId))) {
          confirmedRemoved.push(photoId);
        }
      }

      if (confirmedRemoved.length > 0) {
        appendActivity({
          type: 'library_updated',
          message: `mtime.json — ${confirmedRemoved.length} photo(s) removed`,
          details: { photoIds: confirmedRemoved },
        });
        for (const photoId of confirmedRemoved) {
          await removePhotoFromDb(photoId);
        }
      }
    }

    if (newPhotoIds.length === 0) return;

    appendActivity({
      type: 'library_updated',
      message: `mtime.json — ${newPhotoIds.length} new photo(s) detected`,
      details: { photoIds: newPhotoIds },
    });

    for (const photoId of newPhotoIds) {
      if (syncGeneration !== generation) return;
      const metadataPath = path.join(libraryPath, 'images', `${photoId}.info`, 'metadata.json');
      try {
        await access(metadataPath);
        queuePath(metadataPath, 'upsert');
      } catch {
        // Photo dir may not exist yet; addDir handler will pick it up
      }
    }
  }

  function extractPhotoIdFromMetadataPath(filePath: string): string | null {
    const dirName = path.basename(path.dirname(filePath));
    if (!dirName.endsWith('.info')) return null;
    return photoIdFromInfoDirName(dirName);
  }

  function queuePath(filePath: string, action: 'upsert' | 'delete'): void {
    pendingPaths.set(filePath, action);
    status.pendingCount = pendingPaths.size + pendingDeletes.size;
    scheduleProcess();
  }

  function scheduleReconcile(): void {
    if (reconcileTimer) clearTimeout(reconcileTimer);
    const scheduledGeneration = generation;
    reconcileTimer = setTimeout(() => {
      reconcileTimer = null;
      if (scheduledGeneration !== generation || !activeDb || !status.libraryPath) return;
      const database = activeDb;
      const libraryPath = status.libraryPath;
      reconcilePromise = (async () => {
        try {
          const nextMtimeData = await loadMtimeData(libraryPath);
          const result = await runReconcile(database, libraryPath);
          if (scheduledGeneration !== generation) return;
          mtimeData = nextMtimeData;
          setLastReconcileTime(new Date().toISOString());
          status.lastEvent = 'reconcile';
          status.lastEventTime = new Date().toISOString();
          status.lastError = null;
          logReconcileResult(result);
          if ((result.upserted ?? 0) > 0 || (result.deleted ?? 0) > 0) {
            notifyLibraryChanged();
          }
        } catch (error) {
          const msg = errorMessage(error);
          status.lastError = msg;
          appendActivity({ type: 'error', message: `Reconcile failed: ${msg}` });
          logger.error({ err: msg }, 'Watcher reconcile failed');
        }
      })().finally(() => {
        reconcilePromise = null;
      });
    }, RECONCILE_DEBOUNCE_MS);
  }

  async function queueNewInfoDir(dirPath: string, queueGeneration = generation): Promise<void> {
    const metadataPath = path.join(dirPath, 'metadata.json');

    for (let attempt = 0; attempt < METADATA_RETRY_ATTEMPTS; attempt++) {
      if (queueGeneration !== generation) return;
      try {
        await access(metadataPath);
        queuePath(metadataPath, 'upsert');
        return;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, METADATA_RETRY_MS));
      }
    }

    logger.info({ dir: path.basename(dirPath) }, 'New photo folder detected, scheduling reconcile');
    scheduleReconcile();
  }

  function scheduleProcess(): void {
    if (debounceTimer) clearTimeout(debounceTimer);
    const scheduledGeneration = generation;
    debounceTimer = setTimeout(() => {
      if (scheduledGeneration !== generation) return;
      processingPromise = processQueue(scheduledGeneration)
        .catch((error) => {
          const msg = errorMessage(error);
          status.lastError = msg;
          logger.error({ err: msg }, 'Watcher queue processing failed');
        })
        .finally(() => {
          processingPromise = null;
        });
    }, DEBOUNCE_MS);
  }

  async function processQueue(queueGeneration: number): Promise<void> {
    if (queueGeneration !== generation || isProcessing || !activeDb) return;
    if (pendingPaths.size === 0 && pendingDeletes.size === 0) return;

    isProcessing = true;
    const batch = new Map(pendingPaths);
    const deleteBatch = new Set(pendingDeletes);
    pendingPaths.clear();
    pendingDeletes.clear();
    status.pendingCount = 0;
    let libraryChanged = false;

    try {
      for (const photoId of deleteBatch) {
        if (queueGeneration !== generation) break;
        try {
          if (await removePhotoFromDb(photoId)) {
            libraryChanged = true;
            status.processedCount++;
            status.lastEvent = `delete:${photoId}`;
            status.lastEventTime = new Date().toISOString();
            status.lastError = null;
          }
        } catch (error) {
          const msg = errorMessage(error);
          status.lastError = msg;
          appendActivity({ type: 'error', message: msg, details: { photoId } });
          logger.warn({ photoId, err: msg }, 'Watcher failed to delete photo');
        }
      }

      for (const [filePath, action] of batch) {
        if (queueGeneration !== generation) break;
        try {
          if (action === 'delete') {
            const photoId = extractPhotoIdFromMetadataPath(filePath);
            if (photoId) {
              libraryChanged = (await removePhotoFromDb(photoId)) || libraryChanged;
            }
          } else {
            const photoId = extractPhotoIdFromMetadataPath(filePath);
            if (photoId) {
              const wasNew = !(await activeDb.getPhotoById(photoId));
              const result = await upsertPhotoFromMetadata(activeDb, photoId, filePath, {
                mtimeData,
              });
              libraryChanged = true;
              if (result.deleted) {
                if (result.hadPhoto) {
                  appendActivity({
                    type: 'photo_removed',
                    message: `Removed "${result.name}"`,
                    photoId,
                    photoName: result.name,
                  });
                }
              } else {
                appendActivity({
                  type: wasNew ? 'photo_added' : 'photo_updated',
                  message: wasNew ? `Added "${result.name}"` : `Synced "${result.name}"`,
                  photoId,
                  photoName: result.name,
                });
              }
            }
          }
          status.processedCount++;
          status.lastEvent = `${action}:${path.basename(path.dirname(filePath))}`;
          status.lastEventTime = new Date().toISOString();
          status.lastError = null;
        } catch (error) {
          const msg = errorMessage(error);
          status.lastError = msg;
          appendActivity({
            type: 'error',
            message: msg,
            details: { filePath },
          });
          logger.warn({ filePath, err: msg }, 'Watcher failed for file');
        }
      }

      if (queueGeneration === generation && activeDb) {
        await activeDb.updateCacheInfo('last_refresh', new Date().toISOString());
        if (libraryChanged) notifyLibraryChanged();
        emitStatus();
      }
    } finally {
      isProcessing = false;
      if (pendingPaths.size > 0) scheduleProcess();
    }
  }

  function handleWatchEvent(
    filePath: string,
    action: 'upsert' | 'delete',
    libraryPath: string,
    libraryMetadata: string,
    libraryTags: string,
    libraryMtime: string,
  ): void {
    if (path.basename(filePath) === 'metadata.json' && filePath.includes('.info')) {
      queuePath(filePath, action);
      return;
    }

    if (filePath === libraryMetadata || filePath === libraryTags) {
      const label = filePath === libraryMetadata ? 'Library folders' : 'Tags';
      appendActivity({
        type: 'library_updated',
        message: `${label} updated (${path.basename(filePath)})`,
      });
      return;
    }

    if (filePath === libraryMtime) {
      const syncGeneration = generation;
      mtimeSyncPromise = syncMtimeChanges(libraryPath, syncGeneration)
        .catch((error) => {
          const msg = errorMessage(error);
          status.lastError = msg;
          appendActivity({ type: 'error', message: `mtime sync failed: ${msg}` });
        })
        .finally(() => {
          mtimeSyncPromise = null;
        });
    }
  }

  async function startWatcher(
    libraryPath: string,
    db: PhotoLibraryDatabase,
  ): Promise<FSWatcher> {
    await stopWatcher();

    if (!libraryPath || !db) {
      throw new Error('libraryPath and db are required to start watcher');
    }

    activeDb = db;
    mtimeData = await loadMtimeData(libraryPath);
    mtimeSnapshot = { ...mtimeData };
    status.libraryPath = libraryPath;
    status.running = true;
    status.lastError = null;

    appendActivity({
      type: 'watcher_started',
      message: `Watching ${libraryPath}`,
    });

    const imagesGlob = path.join(libraryPath, 'images', '**', 'metadata.json').replace(/\\/g, '/');
    const libraryMetadata = path.join(libraryPath, 'metadata.json');
    const libraryTags = path.join(libraryPath, 'tags.json');
    const libraryMtime = path.join(libraryPath, 'mtime.json');

    watcher = chokidar.watch([imagesGlob, libraryMetadata, libraryTags, libraryMtime], {
      ignoreInitial: true,
      awaitWriteFinish: {
        stabilityThreshold: 300,
        pollInterval: 100,
      },
      persistent: true,
    });

    watcher.on('add', (filePath) =>
      handleWatchEvent(filePath, 'upsert', libraryPath, libraryMetadata, libraryTags, libraryMtime),
    );
    watcher.on('change', (filePath) =>
      handleWatchEvent(filePath, 'upsert', libraryPath, libraryMetadata, libraryTags, libraryMtime),
    );

    watcher.on('addDir', (dirPath) => {
      if (dirPath.endsWith('.info')) {
        appendActivity({
          type: 'folder_detected',
          message: `Detected new folder "${path.basename(dirPath)}"`,
          photoId: photoIdFromInfoDirName(path.basename(dirPath)),
        });
        queueNewInfoDir(dirPath).catch((error) => {
          const msg = errorMessage(error);
          status.lastError = msg;
          logger.warn({ dirPath, err: msg }, 'Watcher failed to queue new info dir');
        });
      }
    });

    watcher.on('unlink', (filePath) => {
      if (path.basename(filePath) === 'metadata.json' && filePath.includes('.info')) {
        const photoId = extractPhotoIdFromMetadataPath(filePath);
        queuePhotoDelete(photoId);
      }
    });

    watcher.on('unlinkDir', (dirPath) => {
      if (dirPath.endsWith('.info')) {
        queuePhotoDelete(photoIdFromInfoDirName(path.basename(dirPath)));
      }
    });

    watcher.on('error', (error) => {
      const msg = errorMessage(error);
      status.lastError = msg;
      appendActivity({ type: 'error', message: msg });
      logger.error({ err: msg }, 'Watcher error');
    });

    logger.info({ libraryPath }, 'File watcher started');
    return watcher;
  }

  async function stopWatcher(): Promise<void> {
    generation++;
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }

    if (reconcileTimer) {
      clearTimeout(reconcileTimer);
      reconcileTimer = null;
    }

    if (watcher) {
      await watcher.close();
      watcher = null;
    }

    pendingPaths.clear();
    pendingDeletes.clear();
    if (processingPromise) await processingPromise;
    if (reconcilePromise) await reconcilePromise;
    if (mtimeSyncPromise) await mtimeSyncPromise;
    pendingPaths.clear();
    pendingDeletes.clear();
    activeDb = null;
    status.running = false;
    status.libraryPath = null;
    status.pendingCount = 0;

    appendActivity({ type: 'watcher_stopped', message: 'File watcher stopped' });
  }

  function setLastReconcileTime(isoString: string): void {
    status.lastReconcileTime = isoString;
    emitStatus();
  }

  return {
    startWatcher,
    stopWatcher,
    getWatcherStatus,
    setLastReconcileTime,
    recordReconcileResult: logReconcileResult,
  };
}
