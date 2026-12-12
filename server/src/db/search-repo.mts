import type Database from 'better-sqlite3';
import {
  getOrderByClause,
  mapSearchPhotoRow,
  validateDirection,
  type SearchPhotoRow,
} from './query-helpers.mjs';
import type { PhotoRepository } from './photo-repo.mjs';
import type { PhotoRecord, SearchOptions, SearchTotals } from './types.mjs';

/**
 * Ensures the SQLite FTS5 virtual table and synchronization triggers exist,
 * backfilling existing rows when the virtual table is newly created.
 */
export function ensureFtsSchema(db: Database.Database): void {
  const columns = new Set(
    (db.prepare('PRAGMA table_info(photos)').all() as Array<{ name: string }>).map((c) => c.name),
  );
  if (!columns.has('name')) return;

  const cameraCol = columns.has('camera') ? 'camera' : "''";
  const annotationCol = columns.has('annotation') ? 'annotation' : "''";
  const newCameraExpr = columns.has('camera') ? "COALESCE(NEW.camera, '')" : "''";
  const newAnnotationExpr = columns.has('annotation') ? "COALESCE(NEW.annotation, '')" : "''";
  const pCameraExpr = columns.has('camera') ? "COALESCE(p.camera, '')" : "''";
  const pAnnotationExpr = columns.has('annotation') ? "COALESCE(p.annotation, '')" : "''";
  const updateCols = [
    'name',
    ...(columns.has('camera') ? ['camera'] : []),
    ...(columns.has('annotation') ? ['annotation'] : []),
  ].join(', ');

  const existed = Boolean(
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'photos_fts'").get(),
  );

  db.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS photos_fts USING fts5(
      name,
      camera,
      annotation,
      tags_text,
      tokenize = 'unicode61 remove_diacritics 2'
    );

    CREATE TRIGGER IF NOT EXISTS photos_fts_ai AFTER INSERT ON photos BEGIN
      INSERT INTO photos_fts(rowid, name, camera, annotation, tags_text)
      VALUES (
        NEW.rowid,
        COALESCE(NEW.name, ''),
        ${newCameraExpr},
        ${newAnnotationExpr},
        ''
      );
    END;

    CREATE TRIGGER IF NOT EXISTS photos_fts_au AFTER UPDATE OF ${updateCols} ON photos BEGIN
      DELETE FROM photos_fts WHERE rowid = OLD.rowid;
      INSERT INTO photos_fts(rowid, name, camera, annotation, tags_text)
      VALUES (
        NEW.rowid,
        COALESCE(NEW.name, ''),
        ${newCameraExpr},
        ${newAnnotationExpr},
        COALESCE((SELECT GROUP_CONCAT(tag, ' ') FROM tags WHERE photo_id = NEW.id), '')
      );
    END;

    CREATE TRIGGER IF NOT EXISTS photos_fts_ad AFTER DELETE ON photos BEGIN
      DELETE FROM photos_fts WHERE rowid = OLD.rowid;
    END;

    CREATE TRIGGER IF NOT EXISTS tags_fts_ai AFTER INSERT ON tags BEGIN
      DELETE FROM photos_fts WHERE rowid = (SELECT rowid FROM photos WHERE id = NEW.photo_id);
      INSERT INTO photos_fts(rowid, name, camera, annotation, tags_text)
      SELECT
        p.rowid,
        COALESCE(p.name, ''),
        ${pCameraExpr},
        ${pAnnotationExpr},
        COALESCE((SELECT GROUP_CONCAT(t.tag, ' ') FROM tags t WHERE t.photo_id = p.id), '')
      FROM photos p
      WHERE p.id = NEW.photo_id;
    END;

    CREATE TRIGGER IF NOT EXISTS tags_fts_ad AFTER DELETE ON tags BEGIN
      DELETE FROM photos_fts WHERE rowid = (SELECT rowid FROM photos WHERE id = OLD.photo_id);
      INSERT INTO photos_fts(rowid, name, camera, annotation, tags_text)
      SELECT
        p.rowid,
        COALESCE(p.name, ''),
        ${pCameraExpr},
        ${pAnnotationExpr},
        COALESCE((SELECT GROUP_CONCAT(t.tag, ' ') FROM tags t WHERE t.photo_id = p.id), '')
      FROM photos p
      WHERE p.id = OLD.photo_id;
    END;
  `);

  if (!existed) {
    db.exec(`
      INSERT INTO photos_fts(rowid, name, camera, annotation, tags_text)
      SELECT
        p.rowid,
        COALESCE(p.name, ''),
        ${cameraCol === 'camera' ? "COALESCE(p.camera, '')" : "''"},
        ${annotationCol === 'annotation' ? "COALESCE(p.annotation, '')" : "''"},
        COALESCE((SELECT GROUP_CONCAT(t.tag, ' ') FROM tags t WHERE t.photo_id = p.id), '')
      FROM photos p;
    `);
  }
}

/**
 * Converts a free-text query into a safe FTS5 prefix MATCH expression.
 * Returns null when the query contains no indexable word tokens.
 */
export function buildFtsMatchExpression(contentQuery: string, includeTags: boolean): string | null {
  const tokens = contentQuery.match(/[\p{L}\p{N}]+/gu);
  if (!tokens || tokens.length === 0) return null;
  return tokens
    .map((token) => (includeTags ? `"${token}"*` : `{name camera annotation} : "${token}"*`))
    .join(' ');
}

export interface ParsedSearchQuery {
  contentQuery: string;
  tagParts: string[];
  excludeTagParts: string[];
}

function parseHexColor(hex?: string | null): [number, number, number] | null {
  if (!hex) return null;
  const cleaned = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return null;
  return [
    Number.parseInt(cleaned.slice(0, 2), 16),
    Number.parseInt(cleaned.slice(2, 4), 16),
    Number.parseInt(cleaned.slice(4, 6), 16),
  ];
}

export class SearchRepository {
  constructor(
    private readonly getDb: () => Database.Database,
    private readonly photos: PhotoRepository,
  ) {}

  private getTagSet(): Set<string> {
    const db = this.getDb();
    const rows = db.prepare('SELECT DISTINCT tag FROM tags').all() as Array<{ tag: string }>;
    const tagSet = new Set<string>();
    for (const row of rows) {
      if (typeof row.tag === 'string') tagSet.add(row.tag.toLowerCase());
    }
    return tagSet;
  }

  /**
   * Splits a free-text search into required tags (`tag:`, `+tag`), excluded
   * tags (`-tag:`, `-tag`), and remaining content words. Plain word sequences
   * that match existing library tags are promoted to required tag filters.
   */
  parseSearchQuery(query: string, tagSet: Set<string>): ParsedSearchQuery {
    const contentParts: string[] = [];
    const tagParts: string[] = [];
    const excludeTagParts: string[] = [];

    // 1. Extract explicit quoted + / - tags first: +"multi word" or -"multi word"
    const remaining = query.replace(
      /(^|\s)([+-])"([^"]+)"/g,
      (_match, prefix: string, sign: string, inner: string) => {
        const cleaned = inner.trim();
        if (cleaned) {
          if (sign === '-') excludeTagParts.push(cleaned);
          else tagParts.push(cleaned);
        }
        return prefix;
      },
    );

    // 2. Split on explicit tag: / -tag: / +tag: directives
    const directiveParts = remaining.split(/(?=(?:^|\s)[+-]?tag:)/g);

    for (const rawPart of directiveParts) {
      const part = rawPart.trim();
      if (!part) continue;

      if (/^-tag:/i.test(part)) {
        const tagContent = part.replace(/^-tag:/i, '').trim();
        if (tagContent) excludeTagParts.push(tagContent);
        continue;
      }

      if (/^\+?tag:/i.test(part)) {
        const tagContent = part.replace(/^\+?tag:/i, '').trim();
        if (tagContent) tagParts.push(tagContent);
        continue;
      }

      const contentWords = part.split(/\s+/).filter(Boolean);
      for (let i = 0; i < contentWords.length; i++) {
        const word = contentWords[i];
        if (!word) continue;

        if (word.length > 1 && (word.startsWith('+') || word.startsWith('-'))) {
          const sign = word[0];
          const token = word.slice(1).trim();
          if (token) {
            if (sign === '-') excludeTagParts.push(token);
            else tagParts.push(token);
            continue;
          }
        }

        let potentialTag = word;
        let foundMultiWordTag = false;

        for (let j = i; j < contentWords.length; j++) {
          const nextWord = contentWords[j];
          if (
            j > i &&
            nextWord &&
            nextWord.length > 1 &&
            (nextWord.startsWith('+') || nextWord.startsWith('-'))
          ) {
            break;
          }
          const testTag = contentWords.slice(i, j + 1).join(' ');
          if (tagSet.has(testTag.toLowerCase())) {
            potentialTag = testTag;
            foundMultiWordTag = true;
          }
        }

        if (tagSet.has(potentialTag.toLowerCase())) {
          tagParts.push(potentialTag);
          if (foundMultiWordTag && potentialTag.includes(' ')) {
            i += potentialTag.split(' ').length - 1;
          }
        } else {
          contentParts.push(word);
        }
      }
    }

    return { contentQuery: contentParts.join(' '), tagParts, excludeTagParts };
  }

  private buildSearchFilter(input: {
    contentQuery: string;
    tagParts: string[];
    excludeTagParts: string[];
    type: string | null;
    folderId: string | null;
    tagContext: string | null;
    color: string | null;
    colorThreshold: number;
  }): { whereSql: string; params: unknown[] } {
    const { contentQuery, tagParts, excludeTagParts, type, folderId, tagContext, color, colorThreshold } =
      input;
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (tagParts.length > 0) {
      const firstTag = tagParts[0];
      if (firstTag) {
        clauses.push('EXISTS (SELECT 1 FROM tags t WHERE t.photo_id = p.id AND LOWER(t.tag) = ?)');
        params.push(firstTag.toLowerCase());
      }
      for (const tag of tagParts.slice(1)) {
        clauses.push('EXISTS (SELECT 1 FROM tags t3 WHERE t3.photo_id = p.id AND LOWER(t3.tag) = ?)');
        params.push(tag.toLowerCase());
      }
    }

    for (const exTag of excludeTagParts) {
      clauses.push('NOT EXISTS (SELECT 1 FROM tags tex WHERE tex.photo_id = p.id AND LOWER(tex.tag) = ?)');
      params.push(exTag.toLowerCase());
    }

    if (contentQuery) {
      const includeTags = tagParts.length === 0;
      const ftsExpr = buildFtsMatchExpression(contentQuery, includeTags);
      if (ftsExpr) {
        clauses.push('p.rowid IN (SELECT rowid FROM photos_fts WHERE photos_fts MATCH ?)');
        params.push(ftsExpr);
      } else {
        const contentTerm = `%${contentQuery.toLowerCase()}%`;
        if (includeTags) {
          clauses.push(
            '(LOWER(p.name) LIKE ? OR LOWER(p.camera) LIKE ? OR EXISTS (SELECT 1 FROM tags t WHERE t.photo_id = p.id AND LOWER(t.tag) LIKE ?))',
          );
          params.push(contentTerm, contentTerm, contentTerm);
        } else {
          clauses.push('(LOWER(p.name) LIKE ? OR LOWER(p.camera) LIKE ?)');
          params.push(contentTerm, contentTerm);
        }
      }
    }

    if (type) {
      clauses.push('p.type = ?');
      params.push(type);
    }
    if (folderId) {
      clauses.push('EXISTS (SELECT 1 FROM photo_folders pf WHERE pf.photo_id = p.id AND pf.folder_id = ?)');
      params.push(folderId);
    }
    if (tagContext) {
      clauses.push('EXISTS (SELECT 1 FROM tags tctx WHERE tctx.photo_id = p.id AND tctx.tag LIKE ?)');
      params.push(`%${tagContext}%`);
    }

    const rgb = parseHexColor(color);
    if (rgb) {
      const [r, g, b] = rgb;
      const t = Math.max(10, Math.min(180, Math.round(colorThreshold)));
      const maxDistSq = t * t;
      clauses.push(
        `EXISTS (
          SELECT 1 FROM photo_colors pc
          WHERE pc.photo_id = p.id
            AND pc.ratio >= 4
            AND pc.r BETWEEN ? AND ?
            AND pc.g BETWEEN ? AND ?
            AND pc.b BETWEEN ? AND ?
            AND ((pc.r - ?) * (pc.r - ?) + (pc.g - ?) * (pc.g - ?) + (pc.b - ?) * (pc.b - ?)) <= ?
        )`,
      );
      params.push(
        Math.max(0, r - t),
        Math.min(255, r + t),
        Math.max(0, g - t),
        Math.min(255, g + t),
        Math.max(0, b - t),
        Math.min(255, b + t),
        r,
        r,
        g,
        g,
        b,
        b,
        maxDistSq,
      );
    }

    return { whereSql: clauses.length > 0 ? clauses.join(' AND ') : '1 = 1', params };
  }

  async searchPhotos(options: SearchOptions = {}): Promise<PhotoRecord[]> {
    const db = this.getDb();
    const {
      query = '',
      type = null,
      limit = 50,
      offset = 0,
      orderBy = 'mtime',
      orderDirection = 'DESC',
      folderId = null,
      tagContext = null,
      excludeTags = [],
      color = null,
      colorThreshold = 55,
      randomSeed = undefined,
    } = options;

    const cleanExcludeTags = excludeTags.map((t) => t.trim()).filter(Boolean);
    const hasFilter =
      Boolean(query.trim()) ||
      cleanExcludeTags.length > 0 ||
      Boolean(color) ||
      Boolean(folderId) ||
      Boolean(tagContext);

    if (!hasFilter) {
      return this.photos.getPhotos({ type, limit, offset, orderBy, orderDirection });
    }

    const tagSet = query.trim() ? this.getTagSet() : new Set<string>();
    const parsed = query.trim()
      ? this.parseSearchQuery(query, tagSet)
      : { contentQuery: '', tagParts: [], excludeTagParts: [] };
    const mergedExcludeTags = Array.from(new Set([...parsed.excludeTagParts, ...cleanExcludeTags]));
    const orderByClause = getOrderByClause(orderBy, { tableAlias: 'p', randomSeed });
    const validatedDirection = validateDirection(orderDirection);
    const { whereSql, params } = this.buildSearchFilter({
      contentQuery: parsed.contentQuery,
      tagParts: parsed.tagParts,
      excludeTagParts: mergedExcludeTags,
      type,
      folderId,
      tagContext,
      color,
      colorThreshold,
    });
    params.push(limit, offset);

    const sql = `
      SELECT p.*, (
        SELECT GROUP_CONCAT(t2.tag)
        FROM tags t2
        WHERE t2.photo_id = p.id
      ) as tags
      FROM photos p
      WHERE ${whereSql}
      ORDER BY ${orderByClause} ${validatedDirection}
      LIMIT ? OFFSET ?
    `;

    const rows = db.prepare(sql).all(...params) as SearchPhotoRow[];
    return rows.map(mapSearchPhotoRow);
  }

  async getSearchTotals(options: SearchOptions = {}): Promise<SearchTotals> {
    const db = this.getDb();
    const {
      query = '',
      type = null,
      folderId = null,
      tagContext = null,
      excludeTags = [],
      color = null,
      colorThreshold = 55,
    } = options;

    const cleanExcludeTags = excludeTags.map((t) => t.trim()).filter(Boolean);
    const hasFilter =
      Boolean(query.trim()) || cleanExcludeTags.length > 0 || Boolean(color) || Boolean(tagContext);

    if (!hasFilter) {
      if (folderId) {
        const result = db
          .prepare(
            'SELECT COUNT(*) as total, COALESCE(SUM(p.size), 0) as totalSize FROM photos p JOIN photo_folders pf ON p.id = pf.photo_id WHERE pf.folder_id = ?',
          )
          .get(folderId) as { total: number; totalSize: number } | undefined;
        return { total: result?.total ?? 0, totalSize: result?.totalSize ?? 0 };
      }
      if (type) {
        const result = db
          .prepare('SELECT COUNT(*) as total, COALESCE(SUM(size), 0) as totalSize FROM photos WHERE type = ?')
          .get(type) as { total: number; totalSize: number } | undefined;
        return { total: result?.total ?? 0, totalSize: result?.totalSize ?? 0 };
      }
      const result = db
        .prepare('SELECT COUNT(*) as total, COALESCE(SUM(size), 0) as totalSize FROM photos')
        .get() as { total: number; totalSize: number } | undefined;
      return { total: result?.total ?? 0, totalSize: result?.totalSize ?? 0 };
    }

    const tagSet = query.trim() ? this.getTagSet() : new Set<string>();
    const parsed = query.trim()
      ? this.parseSearchQuery(query, tagSet)
      : { contentQuery: '', tagParts: [], excludeTagParts: [] };
    const mergedExcludeTags = Array.from(new Set([...parsed.excludeTagParts, ...cleanExcludeTags]));
    const { whereSql, params } = this.buildSearchFilter({
      contentQuery: parsed.contentQuery,
      tagParts: parsed.tagParts,
      excludeTagParts: mergedExcludeTags,
      type,
      folderId,
      tagContext,
      color,
      colorThreshold,
    });

    const sql = `
      SELECT COUNT(*) as total, COALESCE(SUM(p.size), 0) as totalSize
      FROM photos p
      WHERE ${whereSql}
    `;
    const result = db.prepare(sql).get(...params) as { total: number; totalSize: number } | undefined;
    return { total: result?.total ?? 0, totalSize: result?.totalSize ?? 0 };
  }

  async getSearchCount(options: SearchOptions = {}): Promise<number> {
    const { total } = await this.getSearchTotals(options);
    return total;
  }

  async getSearchTotalSize(options: SearchOptions = {}): Promise<number> {
    const { totalSize } = await this.getSearchTotals(options);
    return totalSize;
  }
}
