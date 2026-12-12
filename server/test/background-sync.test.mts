import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

// A first-time import or reconcile of a large library can take minutes. The
// HTTP server must answer health checks immediately instead of waiting for it,
// otherwise container orchestration marks the container unhealthy and never
// starts dependants.
const syncState: { resolve: (() => void) | null; reject: ((error: Error) => void) | null } = {
  resolve: null,
  reject: null,
};

vi.mock('../src/workers/worker-runner.mjs', () => ({
  runReconcileWorker: () =>
    new Promise((resolve, reject) => {
      syncState.resolve = () => resolve({ added: 0, removed: 0, updated: 0 });
      syncState.reject = reject;
    }),
  runRegenerateWorker: () =>
    new Promise((resolve, reject) => {
      syncState.resolve = () => resolve({ processed: 0, errors: 0 });
      syncState.reject = reject;
    }),
  runTagNetworkWorker: () => new Promise(() => undefined),
}));

const { createApplication } = await import('../src/app.mjs');

let temporaryDirectory: string | null = null;
const originalConfigPath = process.env.CONFIG_PATH;
const originalLibraryRoots = process.env.KIWI_LIBRARY_ROOTS;

afterEach(async () => {
  if (temporaryDirectory)
    await rm(temporaryDirectory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  temporaryDirectory = null;
  if (originalConfigPath === undefined) delete process.env.CONFIG_PATH;
  else process.env.CONFIG_PATH = originalConfigPath;
  if (originalLibraryRoots === undefined) delete process.env.KIWI_LIBRARY_ROOTS;
  else process.env.KIWI_LIBRARY_ROOTS = originalLibraryRoots;
  syncState.resolve = null;
  syncState.reject = null;
});

async function libraryFixture(): Promise<string> {
  temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'kiwi-background-sync-'));
  const library = path.join(temporaryDirectory, 'Slow.library');
  await mkdir(path.join(library, 'images'), { recursive: true });
  await writeFile(path.join(library, 'metadata.json'), JSON.stringify({ folders: [] }), 'utf8');
  await writeFile(path.join(library, 'mtime.json'), '{}', 'utf8');
  await writeFile(path.join(library, 'tags.json'), '[]', 'utf8');
  const target = path.join(temporaryDirectory, 'config.json');
  await writeFile(target, JSON.stringify({ libraryPath: library }), 'utf8');
  process.env.CONFIG_PATH = target;
  process.env.KIWI_LIBRARY_ROOTS = temporaryDirectory;
  return library;
}

describe('application startup while a library sync is running', () => {
  it('answers health checks before the initial sync finishes', async () => {
    const library = await libraryFixture();
    const { app, context } = await createApplication();
    try {
      expect(context.requireCurrent().path).toBe(library);
      await request(app).get('/api/health').expect(200);
      expect(context.watcherStatus().running).toBe(false);
      await vi.waitFor(() => expect(syncState.resolve).toBeTypeOf('function'));
    } finally {
      syncState.resolve?.();
      await context.close();
    }
  });

  it('does not expose a broken library when the background sync fails', async () => {
    await libraryFixture();
    const { app, context } = await createApplication();
    try {
      await vi.waitFor(() => expect(syncState.reject).toBeTypeOf('function'));
      syncState.reject?.(new Error('sync exploded'));
      await vi.waitFor(() => expect(context.current).toBeNull());
      await request(app).get('/api/health').expect(200);
      await request(app)
        .get('/api/photos')
        .expect(503)
        .expect((response) => {
          expect(response.body).toMatchObject({ code: 'NOT_CONFIGURED', setup: true });
        });
    } finally {
      await context.close();
    }
  });
});
