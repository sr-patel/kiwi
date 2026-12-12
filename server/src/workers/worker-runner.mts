import { Worker } from 'node:worker_threads';
import type { ReconcileResult } from '../library-sync.mjs';
import type { RegenerateResult } from '../regenerate-from-library.mjs';
import type {
  TagNetworkGraph,
  TagNetworkOptions,
  TagNetworkSnapshot,
} from '../tag-network.mjs';

type WorkerResponse<T> = { ok: true; result: T } | { ok: false; error: string };

function spawnWorker(workerBaseName: string, workerData: unknown): Worker {
  const isTsSource = import.meta.url.endsWith('.mts');
  if (isTsSource) {
    const targetUrl = new URL(`./${workerBaseName}.mts`, import.meta.url).href;
    const bootstrap = `import { register } from 'tsx/esm/api'; register(); await import(${JSON.stringify(targetUrl)});`;
    return new Worker(bootstrap, { eval: true, workerData });
  }
  return new Worker(new URL(`./${workerBaseName}.mjs`, import.meta.url), { workerData });
}

export function runWorker<TResult>(workerBaseName: string, workerData: unknown): Promise<TResult> {
  return new Promise<TResult>((resolve, reject) => {
    const worker = spawnWorker(workerBaseName, workerData);

    let settled = false;
    const finish = (handler: () => void) => {
      if (settled) return;
      settled = true;
      handler();
    };

    worker.on('message', (message: WorkerResponse<TResult>) => {
      finish(() => {
        if (message.ok) resolve(message.result);
        else reject(new Error(message.error));
      });
    });

    worker.on('error', (error) => {
      finish(() => reject(error));
    });

    worker.on('exit', (code) => {
      if (code !== 0) {
        finish(() => reject(new Error(`Worker ${workerBaseName} exited with code ${code}`)));
      }
    });
  });
}

export function runReconcileWorker(libraryPath: string, dbPath: string): Promise<ReconcileResult> {
  return runWorker<ReconcileResult>('sync-worker', { task: 'reconcile', libraryPath, dbPath });
}

export function runRegenerateWorker(
  libraryPath: string,
  dbPath: string,
): Promise<RegenerateResult> {
  return runWorker<RegenerateResult>('sync-worker', { task: 'regenerate', libraryPath, dbPath });
}

export function runTagNetworkWorker(
  snapshot: TagNetworkSnapshot,
  options: TagNetworkOptions,
): Promise<TagNetworkGraph> {
  return runWorker<TagNetworkGraph>('tag-network-worker', { snapshot, options });
}
