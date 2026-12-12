import path from 'node:path';
import type { KiwiConfig } from '@kiwi/contracts';
import { AppError, errorMessage } from './errors.mjs';
import { ConfigRepository, validateLibraryPath } from './config-repository.mjs';
import { PhotoLibraryDatabase } from './db/database.mjs';
import type { WatcherStatus } from './db/types.mjs';
import { applyMigrations, backupBeforeFirstMigration } from './migrations.mjs';
import { logger } from './logger.mjs';
import { invalidateTagNetworkCache } from './tag-network.mjs';
import { createWatcherManager } from './watcher.mjs';
import { runReconcileWorker, runRegenerateWorker } from './workers/worker-runner.mjs';

export interface ActiveLibrary {
  path: string;
  databasePath: string;
  database: PhotoLibraryDatabase;
}

export class LibraryContextManager {
  private active: ActiveLibrary | null = null;
  private readonly statusListeners = new Set<(status: WatcherStatus) => void>();
  private readonly watcher = createWatcherManager({
    onLibraryChanged: () => invalidateTagNetworkCache(),
    onStatusChanged: (status) => this.broadcastStatus(status),
    runReconcile: (database, libraryPath) => runReconcileWorker(libraryPath, database.dbPath),
  });
  private generation = 0;
  private syncTask: Promise<void> | null = null;

  constructor(public readonly configRepository: ConfigRepository) {}

  get current(): ActiveLibrary | null {
    return this.active;
  }

  requireCurrent(): ActiveLibrary {
    if (!this.active) throw new AppError('Library not configured', 503, 'NOT_CONFIGURED');
    return this.active;
  }

  watcherStatus(): WatcherStatus {
    return this.watcher.getWatcherStatus();
  }

  subscribeToSyncStatus(listener: (status: WatcherStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private broadcastStatus(status: WatcherStatus): void {
    for (const listener of this.statusListeners) {
      try {
        listener(status);
      } catch (error) {
        logger.warn({ err: errorMessage(error) }, 'Sync status subscriber failed');
      }
    }
  }

  private async prepare(libraryPath: string): Promise<ActiveLibrary> {
    const validation = await validateLibraryPath(libraryPath);
    if (!validation.valid)
      throw new AppError(validation.reason ?? 'Invalid library path', 400, 'VALIDATION_ERROR');
    const roots = await this.configRepository.browseRoots();
    const resolved = path.resolve(libraryPath);
    const isAllowed = roots.some((root) => {
      const relative = path.relative(path.resolve(root), resolved);
      return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
    });
    if (!isAllowed)
      throw new AppError('Library path is outside the configured mount roots', 400, 'VALIDATION_ERROR');

    const databasePath = await this.configRepository.databasePath(resolved);
    await backupBeforeFirstMigration(databasePath);
    const database = new PhotoLibraryDatabase(databasePath);
    try {
      await database.initialize();
      applyMigrations(databasePath);
      return { path: resolved, databasePath, database };
    } catch (error) {
      database.close();
      throw error;
    }
  }

  async initialize(options: { backgroundSync?: boolean } = {}): Promise<void> {
    try {
      const config = await this.configRepository.load();
      if (!config.libraryPath) return;
      this.active = await this.prepare(config.libraryPath);
      const current = this.active;
      const generation = ++this.generation;
      const task = this.syncLibrary(current, generation);
      this.syncTask = task;
      const clearSyncTask = () => {
        if (this.syncTask === task) this.syncTask = null;
      };
      if (options.backgroundSync) {
        // The HTTP server must start answering health checks immediately,
        // even while a first-time import or reconciliation of a large
        // library is still running in a worker thread.
        void task
          .catch(async (error) => {
            clearSyncTask();
            if (generation === this.generation && this.active === current) {
              await this.watcher.stopWatcher().catch(() => undefined);
              current.database.close();
              this.active = null;
            }
            logger.warn(
              { err: error, reason: errorMessage(error) },
              'Configured library is unavailable; setup API remains active',
            );
          })
          .finally(clearSyncTask);
        return;
      }
      try {
        await task;
      } finally {
        clearSyncTask();
      }
    } catch (error) {
      await this.watcher.stopWatcher();
      this.active?.database.close();
      this.active = null;
      logger.warn(
        { err: error, reason: errorMessage(error) },
        'Configured library is unavailable; setup API remains active',
      );
    }
  }

  async updateConfig(updates: unknown): Promise<KiwiConfig & Record<string, unknown>> {
    const next = await this.configRepository.update(updates);
    const requestedPath = next.libraryPath;
    const pathChanged = requestedPath !== (this.active?.path ?? '');
    if (!pathChanged) {
      await this.configRepository.save(next);
      return next;
    }

    const previous = this.active;
    const prepared = requestedPath ? await this.prepare(requestedPath) : null;
    this.generation++;
    await this.watcher.stopWatcher();
    if (this.syncTask) await this.syncTask.catch(() => undefined);
    try {
      this.active = prepared;
      if (prepared) await this.syncLibrary(prepared, this.generation);
      await this.configRepository.save(next);
      previous?.database.close();
      invalidateTagNetworkCache();
      return next;
    } catch (error) {
      await this.watcher.stopWatcher();
      prepared?.database.close();
      this.active = previous;
      if (previous) await this.watcher.startWatcher(previous.path, previous.database);
      throw new AppError(`Configuration was not changed: ${errorMessage(error)}`, 409, 'CONFLICT');
    }
  }

  private async syncLibrary(current: ActiveLibrary, generation: number): Promise<void> {
    const stats = await current.database.getStats();
    if (stats.totalPhotos === 0) {
      await runRegenerateWorker(current.path, current.databasePath);
    } else {
      const result = await runReconcileWorker(current.path, current.databasePath);
      this.watcher.setLastReconcileTime(new Date().toISOString());
      this.watcher.recordReconcileResult(result);
    }
    if (generation === this.generation && this.active === current) {
      await this.watcher.stopWatcher();
      await this.watcher.startWatcher(current.path, current.database);
      invalidateTagNetworkCache();
    }
  }

  async rebuild(): Promise<void> {
    this.generation++;
    if (this.syncTask) await this.syncTask.catch(() => undefined);
    const current = this.requireCurrent();
    await this.watcher.stopWatcher();
    try {
      await runRegenerateWorker(current.path, current.databasePath);
      invalidateTagNetworkCache();
    } finally {
      await this.watcher.startWatcher(current.path, current.database);
    }
  }

  async close(): Promise<void> {
    this.generation++;
    await this.watcher.stopWatcher();
    if (this.syncTask) await this.syncTask.catch(() => undefined);
    this.active?.database.close();
    this.active = null;
  }
}
