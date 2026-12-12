import { stat } from 'node:fs/promises';
import type Database from 'better-sqlite3';
import { getMediaGroup } from '../media-groups.mjs';
import type { DashboardAnalytics, DatabaseStats } from './types.mjs';

export class StatsRepository {
  constructor(
    private readonly getDb: () => Database.Database,
    private readonly dbPath: string,
  ) {}

  async updateCacheInfo(key: string, value: string): Promise<boolean> {
    const db = this.getDb();
    db.prepare(`
      INSERT INTO cache_info (key, value, updated_at)
      VALUES (?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(key) DO UPDATE SET
        value = excluded.value,
        updated_at = CURRENT_TIMESTAMP
    `).run(key, value);
    return true;
  }

  async getCacheInfo(key: string): Promise<string | null> {
    const db = this.getDb();
    const result = db.prepare('SELECT value FROM cache_info WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    return result ? result.value : null;
  }

  async getDatabaseSize(): Promise<number> {
    try {
      const fileStats = await stat(this.dbPath);
      return fileStats.size;
    } catch {
      return 0;
    }
  }

  async getStats(): Promise<DatabaseStats> {
    const db = this.getDb();
    const photoCount = (db.prepare('SELECT COUNT(*) as count FROM photos').get() as { count: number })
      .count;
    const typeStats = db
      .prepare('SELECT type, COUNT(*) as count FROM photos GROUP BY type')
      .all() as Array<{ type: string; count: number }>;
    const totalSize =
      (db.prepare('SELECT SUM(size) as total FROM photos').get() as { total: number | null })
        .total ?? 0;

    const extensionStats = db
      .prepare(
        `
        SELECT ext, COUNT(*) as count, AVG(size) as avgSize, SUM(size) as totalSize
        FROM photos
        GROUP BY ext
      `,
      )
      .all() as Array<{ ext: string; count: number; avgSize: number; totalSize: number }>;

    const totalFolders =
      (
        db.prepare('SELECT COUNT(DISTINCT folder_id) as count FROM photo_folders').get() as {
          count: number;
        }
      ).count || 0;
    const totalTags =
      (db.prepare('SELECT COUNT(DISTINCT tag) as count FROM tags').get() as { count: number })
        .count || 0;

    return {
      totalPhotos: photoCount,
      totalFolders,
      totalTags,
      typeStats,
      extensionStats,
      totalSize,
      dbSize: await this.getDatabaseSize(),
    };
  }

  async getDashboardAnalytics(): Promise<DashboardAnalytics> {
    const db = this.getDb();
    const timelineByMonth = db
      .prepare(
        `
        SELECT strftime('%Y-%m', datetime(COALESCE(btime, mtime))) as month, COUNT(*) as count
        FROM photos
        WHERE COALESCE(btime, mtime) IS NOT NULL
        GROUP BY month
        ORDER BY month
      `,
      )
      .all() as Array<{ month: string; count: number }>;

    const topTags = db
      .prepare(
        `
        SELECT tag, COUNT(*) as count
        FROM tags
        GROUP BY tag
        ORDER BY count DESC
        LIMIT 12
      `,
      )
      .all() as Array<{ tag: string; count: number }>;

    const topFolders = db
      .prepare(
        `
        SELECT folder_id as folderId, COUNT(*) as count
        FROM photo_folders
        GROUP BY folder_id
        ORDER BY count DESC
        LIMIT 12
      `,
      )
      .all() as Array<{ folderId: string; count: number }>;

    const orientationRow = db
      .prepare(
        `
        SELECT
          SUM(CASE WHEN width IS NOT NULL AND height IS NOT NULL AND width > height THEN 1 ELSE 0 END) as landscape,
          SUM(CASE WHEN width IS NOT NULL AND height IS NOT NULL AND width < height THEN 1 ELSE 0 END) as portrait,
          SUM(CASE WHEN width IS NOT NULL AND height IS NOT NULL AND width = height THEN 1 ELSE 0 END) as square
        FROM photos
      `,
      )
      .get() as { landscape: number | null; portrait: number | null; square: number | null };

    const resolutionBuckets = db
      .prepare(
        `
        SELECT
          CASE
            WHEN width IS NULL OR height IS NULL THEN 'Unknown'
            WHEN (width * height) < 1000000 THEN '< 1 MP'
            WHEN (width * height) < 4000000 THEN '1–4 MP'
            WHEN (width * height) < 12000000 THEN '4–12 MP'
            WHEN (width * height) < 24000000 THEN '12–24 MP'
            ELSE '24+ MP'
          END as bucket,
          COUNT(*) as count
        FROM photos
        WHERE width IS NOT NULL AND height IS NOT NULL
        GROUP BY bucket
      `,
      )
      .all() as Array<{ bucket: string; count: number }>;

    const bucketOrder = ['< 1 MP', '1–4 MP', '4–12 MP', '12–24 MP', '24+ MP', 'Unknown'];
    resolutionBuckets.sort((a, b) => bucketOrder.indexOf(a.bucket) - bucketOrder.indexOf(b.bucket));

    const extensionStats = db
      .prepare(
        `
        SELECT ext, type, COUNT(*) as count, AVG(size) as avgSize, SUM(size) as totalSize
        FROM photos
        GROUP BY ext, type
      `,
      )
      .all() as Array<{
      ext: string;
      type: string;
      count: number;
      avgSize: number;
      totalSize: number | null;
    }>;

    const storageByGroupMap: Record<string, number> = {};
    const countByGroupMap: Record<string, number> = {};
    for (const item of extensionStats) {
      const group = getMediaGroup(item.ext, item.type);
      storageByGroupMap[group] = (storageByGroupMap[group] ?? 0) + (item.totalSize ?? 0);
      countByGroupMap[group] = (countByGroupMap[group] ?? 0) + item.count;
    }

    const storageByGroup = Object.entries(storageByGroupMap)
      .map(([group, totalSize]) => ({
        group,
        totalSize,
        count: countByGroupMap[group] ?? 0,
      }))
      .sort((a, b) => b.totalSize - a.totalSize);

    const totalPhotos = (
      db.prepare('SELECT COUNT(*) as count FROM photos').get() as { count: number }
    ).count;
    const taggedPhotos = (
      db.prepare('SELECT COUNT(DISTINCT photo_id) as count FROM tags').get() as { count: number }
    ).count;
    const imageCount = (
      db.prepare("SELECT COUNT(*) as count FROM photos WHERE type = 'image'").get() as {
        count: number;
      }
    ).count;
    const totalSize =
      (db.prepare('SELECT SUM(size) as total FROM photos').get() as { total: number | null })
        .total ?? 0;
    const avgFileSize = totalPhotos > 0 ? Math.round(totalSize / totalPhotos) : 0;

    return {
      timelineByMonth,
      storageByGroup,
      topTags,
      topFolders,
      resolutionBuckets,
      orientationStats: {
        landscape: orientationRow.landscape ?? 0,
        portrait: orientationRow.portrait ?? 0,
        square: orientationRow.square ?? 0,
      },
      summary: {
        avgFileSize,
        taggedPhotos,
        untaggedPhotos: Math.max(0, totalPhotos - taggedPhotos),
        imageCount,
      },
    };
  }
}
