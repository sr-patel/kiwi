import { parentPort, workerData } from 'node:worker_threads';
import { PhotoLibraryDatabase } from '../db/database.mjs';
import { errorMessage } from '../errors.mjs';
import { reconcileLibrary } from '../library-sync.mjs';
import { generateDatabaseFromLibrary } from '../regenerate-from-library.mjs';

interface SyncWorkerData {
  task: 'reconcile' | 'regenerate';
  libraryPath: string;
  dbPath: string;
}

async function run(): Promise<void> {
  const data = workerData as SyncWorkerData;
  const db = new PhotoLibraryDatabase(data.dbPath);
  await db.initialize();
  try {
    const result =
      data.task === 'reconcile'
        ? await reconcileLibrary(db, data.libraryPath)
        : await generateDatabaseFromLibrary({ libraryPath: data.libraryPath, db });
    parentPort?.postMessage({ ok: true, result });
  } finally {
    db.close();
  }
}

run().catch((error: unknown) => {
  parentPort?.postMessage({ ok: false, error: errorMessage(error) });
});
