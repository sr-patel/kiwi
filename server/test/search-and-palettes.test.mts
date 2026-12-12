import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { PhotoLibraryDatabase } from '../src/db/database.mjs';

let tempDir: string | null = null;

afterEach(async () => {
  if (tempDir) {
    await rm(tempDir, { recursive: true, force: true });
    tempDir = null;
  }
});

describe('multi-tag exclusion and color palette search', () => {
  it('filters by inline +tag / -tag and explicit excludeTags', async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'kiwi-search-'));
    const db = new PhotoLibraryDatabase(path.join(tempDir, 'library.db'));
    await db.initialize();

    try {
      db.syncPhoto(
        { id: 'p1', name: 'Sunset Cat', ext: 'jpg', size: 1000, mtime: 1, type: 'image' },
        [],
        ['cat', 'sunset', 'warm'],
      );
      db.syncPhoto(
        { id: 'p2', name: 'Night Cat', ext: 'jpg', size: 1000, mtime: 2, type: 'image' },
        [],
        ['cat', 'night', 'monochrome'],
      );
      db.syncPhoto(
        { id: 'p3', name: 'Sunset Dog', ext: 'jpg', size: 1000, mtime: 3, type: 'image' },
        [],
        ['dog', 'sunset'],
      );

      // Inline +tag and -tag
      const inlineResults = await db.searchPhotos({ query: '+cat -monochrome' });
      expect(inlineResults.map((p) => p.id)).toEqual(['p1']);

      // Explicit -tag: directive
      const directiveResults = await db.searchPhotos({ query: 'tag:sunset -tag:dog' });
      expect(directiveResults.map((p) => p.id)).toEqual(['p1']);

      // Explicit excludeTags array with empty query
      const excludeOnly = await db.searchPhotos({ query: '', excludeTags: ['monochrome', 'dog'] });
      expect(excludeOnly.map((p) => p.id)).toEqual(['p1']);

      const totals = await db.getSearchTotals({ query: '+cat -monochrome' });
      expect(totals.total).toBe(1);
    } finally {
      db.close();
    }
  });

  it('indexes Eagle palettes and matches visually similar colors within threshold', async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'kiwi-colors-'));
    const db = new PhotoLibraryDatabase(path.join(tempDir, 'library.db'));
    await db.initialize();

    try {
      db.syncPhoto(
        {
          id: 'crimson-1',
          name: 'Red Poppy',
          ext: 'jpg',
          size: 1200,
          mtime: 1,
          type: 'image',
          palettes: [
            { color: [225, 29, 72], ratio: 48 },
            { color: [40, 40, 40], ratio: 20 },
          ],
        },
        [],
        ['flower'],
      );
      db.syncPhoto(
        {
          id: 'ocean-1',
          name: 'Blue Ocean',
          ext: 'jpg',
          size: 1500,
          mtime: 2,
          type: 'image',
          palettes: [
            { color: [59, 130, 246], ratio: 62 },
            { color: [240, 248, 255], ratio: 18 },
          ],
        },
        [],
        ['water'],
      );

      // Verify palettes round-trip on photo retrieval
      const stored = await db.getPhotoById('crimson-1');
      expect(stored?.palettes).toEqual([
        { color: [225, 29, 72], ratio: 48 },
        { color: [40, 40, 40], ratio: 20 },
      ]);

      // Color similarity search (slightly shifted crimson hex)
      const redMatches = await db.searchPhotos({ query: '', color: '#dc2646', colorThreshold: 45 });
      expect(redMatches.map((p) => p.id)).toEqual(['crimson-1']);

      const blueMatches = await db.searchPhotos({ query: '', color: '#3b82f6', colorThreshold: 40 });
      expect(blueMatches.map((p) => p.id)).toEqual(['ocean-1']);

      const totals = await db.getSearchTotals({ query: '', color: '#3b82f6', colorThreshold: 40 });
      expect(totals.total).toBe(1);
    } finally {
      db.close();
    }
  });
});
