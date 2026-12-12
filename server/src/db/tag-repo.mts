import type Database from 'better-sqlite3';
import {
  getOrderByClause,
  mapPhotoRowWithRelations,
  validateDirection,
  type AggregatedPhotoRow,
} from './query-helpers.mjs';
import type {
  MultiTagPaginationOptions,
  PhotosPageRecord,
  TagCoOccurrence,
  TagPaginationOptions,
} from './types.mjs';

export interface TagPhotoRelationship {
  photoId: string;
  tag: string;
}

export class TagRepository {
  constructor(
    private readonly getDb: () => Database.Database,
    private readonly getStatement: (key: string, sql: string) => Database.Statement,
  ) {}

  async insertPhotoTagRelationships(relationships: TagPhotoRelationship[]): Promise<boolean> {
    const db = this.getDb();
    const stmt = db.prepare(`
      INSERT OR IGNORE INTO tags (photo_id, tag)
      VALUES (?, ?)
    `);
    const transaction = db.transaction((rels: TagPhotoRelationship[]) => {
      for (const rel of rels) {
        stmt.run(rel.photoId, rel.tag);
      }
    });
    transaction(relationships);
    return true;
  }

  async getTagsForPhoto(photoId: string): Promise<string[]> {
    const db = this.getDb();
    const rows = db
      .prepare('SELECT tag FROM tags WHERE photo_id = ? ORDER BY tag')
      .all(photoId) as Array<{ tag: string }>;
    return rows.map((row) => row.tag);
  }

  async removePhotoTagRelationships(photoId: string): Promise<number> {
    const db = this.getDb();
    const result = db.prepare('DELETE FROM tags WHERE photo_id = ?').run(photoId);
    return result.changes;
  }

  async removePhotoTagRelationshipsBatch(ids: string[]): Promise<void> {
    if (!ids.length) return;
    const db = this.getDb();
    const placeholders = ids.map(() => '?').join(',');
    db.prepare(`DELETE FROM tags WHERE photo_id IN (${placeholders})`).run(...ids);
  }

  async getTagCounts(): Promise<Record<string, number>> {
    const db = this.getDb();
    const rows = db
      .prepare('SELECT tag, COUNT(*) as count FROM tags GROUP BY tag')
      .all() as Array<{ tag: string; count: number }>;
    const result: Record<string, number> = {};
    for (const row of rows) {
      result[row.tag] = row.count;
    }
    return result;
  }

  async getRandomTagThumbnails(): Promise<
    Record<string, { id: string; name: string; ext: string }>
  > {
    const db = this.getDb();
    const rows = db
      .prepare(
        `
        SELECT tag, id, name, ext
        FROM (
          SELECT
            t.tag,
            p.id,
            p.name,
            p.ext,
            ROW_NUMBER() OVER (
              PARTITION BY t.tag
              ORDER BY
                CASE
                  WHEN LOWER(p.ext) IN ('jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif', 'heic', 'tiff', 'tif')
                    THEN 0
                  ELSE 1
                END,
                RANDOM()
            ) AS rn
          FROM tags t
          JOIN photos p ON p.id = t.photo_id
        )
        WHERE rn = 1
      `,
      )
      .all() as Array<{ tag: string; id: string; name: string; ext: string }>;

    const result: Record<string, { id: string; name: string; ext: string }> = {};
    for (const row of rows) {
      result[row.tag] = { id: row.id, name: row.name, ext: row.ext };
    }
    return result;
  }

  async getTagCoOccurrences(
    options: { minWeight?: number; minTagCount?: number; limit?: number } = {},
  ): Promise<TagCoOccurrence[]> {
    const { minWeight = 2, minTagCount = 10, limit = 5000 } = options;

    const tagFilterSql =
      minTagCount > 0
        ? `
      WITH major_tags AS (
        SELECT tag FROM tags GROUP BY tag HAVING COUNT(*) > ?
      )`
        : '';

    const tagFilterWhere =
      minTagCount > 0
        ? `
      WHERE t1.tag IN (SELECT tag FROM major_tags)
        AND t2.tag IN (SELECT tag FROM major_tags)`
        : '';

    const stmt = this.getStatement(
      `getTagCoOccurrences_${minTagCount > 0 ? 'filtered' : 'all'}`,
      `
      ${tagFilterSql}
      SELECT t1.tag AS source, t2.tag AS target, COUNT(*) AS weight
      FROM tags t1
      JOIN tags t2 ON t1.photo_id = t2.photo_id AND t1.tag < t2.tag
      ${tagFilterWhere}
      GROUP BY t1.tag, t2.tag
      HAVING weight >= ?
      ORDER BY weight DESC
      LIMIT ?
      `,
    );

    const rows = (
      minTagCount > 0 ? stmt.all(minTagCount, minWeight, limit) : stmt.all(minWeight, limit)
    ) as TagCoOccurrence[];

    return rows.map((row) => ({
      source: row.source,
      target: row.target,
      weight: row.weight,
    }));
  }

  async getAllTags(): Promise<Array<{ tag: string }>> {
    const db = this.getDb();
    return db.prepare('SELECT DISTINCT tag FROM tags').all() as Array<{ tag: string }>;
  }

  async getPhotosByTagsPaginated(options: MultiTagPaginationOptions): Promise<PhotosPageRecord> {
    const {
      tags,
      limit = 50,
      offset = 0,
      orderBy = 'mtime',
      orderDirection = 'DESC',
      randomSeed = undefined,
    } = options;

    if (!Array.isArray(tags) || tags.length < 2) {
      return { photos: [], total: 0, hasMore: false, totalSize: 0 };
    }

    const uniqueTags = [...new Set(tags.filter(Boolean))];
    if (uniqueTags.length < 2) {
      return { photos: [], total: 0, hasMore: false, totalSize: 0 };
    }

    const db = this.getDb();
    const orderByClause = getOrderByClause(orderBy, { tableAlias: 'p', randomSeed });
    const validatedDirection = validateDirection(orderDirection);

    const tagJoins = uniqueTags
      .map((_, index) => `INNER JOIN tags t${index} ON p.id = t${index}.photo_id AND t${index}.tag = ?`)
      .join('\n      ');

    const query = `
      SELECT
        p.*,
        GROUP_CONCAT(DISTINCT pf.folder_id) as folder_ids,
        GROUP_CONCAT(DISTINCT tall.tag) as tags
      FROM photos p
      ${tagJoins}
      LEFT JOIN photo_folders pf ON p.id = pf.photo_id
      LEFT JOIN tags tall ON p.id = tall.photo_id
      GROUP BY p.id
      ORDER BY ${orderByClause} ${validatedDirection}
      LIMIT ? OFFSET ?
    `;
    const rows = db.prepare(query).all(...uniqueTags, limit, offset) as AggregatedPhotoRow[];
    const photos = rows.map(mapPhotoRowWithRelations);

    const totalsJoins = uniqueTags
      .map((_, index) => `INNER JOIN tags c${index} ON p.id = c${index}.photo_id AND c${index}.tag = ?`)
      .join('\n      ');
    const totals = db
      .prepare(
        `
        SELECT COUNT(DISTINCT p.id) as total, COALESCE(SUM(p.size), 0) as totalSize
        FROM photos p
        ${totalsJoins}
      `,
      )
      .get(...uniqueTags) as { total: number; totalSize: number } | undefined;

    const total = totals?.total ?? 0;
    const totalSize = totals?.totalSize ?? 0;

    return {
      photos,
      total,
      hasMore: offset + limit < total,
      totalSize,
    };
  }

  async getPhotosByTagPaginated(options: TagPaginationOptions): Promise<PhotosPageRecord> {
    const {
      tag,
      limit = 50,
      offset = 0,
      orderBy = 'mtime',
      orderDirection = 'DESC',
      randomSeed = undefined,
    } = options;

    const db = this.getDb();
    const orderByClause = getOrderByClause(orderBy, { tableAlias: 'p', randomSeed });
    const validatedDirection = validateDirection(orderDirection);

    const query = `
      SELECT
        p.*,
        GROUP_CONCAT(DISTINCT pf.folder_id) as folder_ids,
        GROUP_CONCAT(DISTINCT t2.tag) as tags
      FROM photos p
      INNER JOIN tags t ON p.id = t.photo_id
      LEFT JOIN photo_folders pf ON p.id = pf.photo_id
      LEFT JOIN tags t2 ON p.id = t2.photo_id
      WHERE t.tag = ?
      GROUP BY p.id
      ORDER BY ${orderByClause} ${validatedDirection}
      LIMIT ? OFFSET ?
    `;
    const rows = db.prepare(query).all(tag, limit, offset) as AggregatedPhotoRow[];
    const photos = rows.map(mapPhotoRowWithRelations);

    const totals = db
      .prepare(
        `
        SELECT COUNT(DISTINCT p.id) as total, COALESCE(SUM(p.size), 0) as totalSize
        FROM photos p
        INNER JOIN tags t ON p.id = t.photo_id
        WHERE t.tag = ?
      `,
      )
      .get(tag) as { total: number; totalSize: number } | undefined;

    const total = totals?.total ?? 0;
    const totalSize = totals?.totalSize ?? 0;

    return {
      photos,
      total,
      hasMore: offset + limit < total,
      totalSize,
    };
  }

  async getPhotoCountForTag(tag: string): Promise<number> {
    const db = this.getDb();
    const result = db
      .prepare(
        `
        SELECT COUNT(DISTINCT p.id) as count
        FROM photos p
        INNER JOIN tags t ON p.id = t.photo_id
        WHERE t.tag = ?
      `,
      )
      .get(tag) as { count: number } | undefined;
    return result ? result.count : 0;
  }
}
