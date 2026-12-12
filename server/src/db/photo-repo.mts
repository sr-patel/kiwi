import type Database from 'better-sqlite3';
import {
  getOrderByClause,
  mapPhotoRow,
  mapPhotoRowWithRelations,
  validateDirection,
  type AggregatedPhotoRow,
} from './query-helpers.mjs';
import type {
  GetPhotosOptions,
  PaginationOptions,
  PhotoInput,
  PhotoRecord,
  PhotoRow,
  PhotosPageRecord,
} from './types.mjs';

const UPSERT_PHOTO_SQL = `
  INSERT INTO photos (
    id, name, ext, size, mtime, type, width, height, duration, fps, codec,
    audio_codec, bitrate, sample_rate, channels, exif_data, gps_latitude,
    gps_longitude, gps_altitude, camera, date_time, created_at, updated_at, metadata_hash, btime, url, annotation, palettes
  ) VALUES (
    ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
  ) ON CONFLICT(id) DO UPDATE SET
    name=excluded.name, ext=excluded.ext, size=excluded.size, mtime=excluded.mtime,
    type=excluded.type, width=excluded.width, height=excluded.height, duration=excluded.duration,
    fps=excluded.fps, codec=excluded.codec, audio_codec=excluded.audio_codec,
    bitrate=excluded.bitrate, sample_rate=excluded.sample_rate, channels=excluded.channels,
    exif_data=excluded.exif_data, gps_latitude=excluded.gps_latitude,
    gps_longitude=excluded.gps_longitude, gps_altitude=excluded.gps_altitude,
    camera=excluded.camera, date_time=excluded.date_time, updated_at=excluded.updated_at,
    metadata_hash=excluded.metadata_hash, btime=excluded.btime, url=excluded.url,
    annotation=excluded.annotation, palettes=excluded.palettes
`;

function toPhotoParams(photoData: PhotoInput): unknown[] {
  const exifData = photoData.exif ? JSON.stringify(photoData.exif) : null;
  const palettesData =
    photoData.palettes && photoData.palettes.length > 0 ? JSON.stringify(photoData.palettes) : null;
  const createdAt =
    photoData.created_at ||
    (photoData.btime ? new Date(photoData.btime).toISOString() : new Date().toISOString());
  const updatedAt =
    photoData.updated_at ||
    (photoData.modificationTime
      ? new Date(photoData.modificationTime).toISOString()
      : new Date().toISOString());
  const btimeValue = photoData.btime
    ? typeof photoData.btime === 'number'
      ? new Date(photoData.btime).toISOString()
      : photoData.btime
    : null;

  return [
    photoData.id,
    photoData.name,
    photoData.ext,
    photoData.size,
    photoData.mtime,
    photoData.type || 'unknown',
    photoData.width ?? null,
    photoData.height ?? null,
    photoData.duration ?? null,
    photoData.fps ?? null,
    photoData.codec ?? null,
    photoData.audioCodec ?? null,
    photoData.bitrate ?? null,
    photoData.sampleRate ?? null,
    photoData.channels ?? null,
    exifData,
    photoData.gps?.latitude ?? null,
    photoData.gps?.longitude ?? null,
    photoData.gps?.altitude ?? null,
    photoData.camera ?? null,
    photoData.dateTime ?? null,
    createdAt,
    updatedAt,
    photoData.metadata_hash || null,
    btimeValue,
    photoData.url || '',
    photoData.annotation || '',
    palettesData,
  ];
}

function replacePhotoColors(db: Database.Database, photoData: PhotoInput): void {
  db.prepare('DELETE FROM photo_colors WHERE photo_id = ?').run(photoData.id);
  if (!photoData.palettes || photoData.palettes.length === 0) return;
  const insertColor = db.prepare(
    'INSERT INTO photo_colors (photo_id, r, g, b, ratio) VALUES (?, ?, ?, ?, ?)',
  );
  for (const entry of photoData.palettes) {
    insertColor.run(photoData.id, entry.color[0], entry.color[1], entry.color[2], entry.ratio);
  }
}

export class PhotoRepository {
  constructor(private readonly getDb: () => Database.Database) {}

  upsertPhoto(photoData: PhotoInput): boolean {
    const db = this.getDb();
    db.prepare(UPSERT_PHOTO_SQL).run(...toPhotoParams(photoData));
    replacePhotoColors(db, photoData);
    return true;
  }

  /** Atomically update a photo and its tag/folder/color relationships. */
  syncPhoto(photoData: PhotoInput, folders: string[] = [], tags: string[] = []): boolean {
    const db = this.getDb();
    const deleteTags = db.prepare('DELETE FROM tags WHERE photo_id = ?');
    const deleteFolders = db.prepare('DELETE FROM photo_folders WHERE photo_id = ?');
    const insertFolder = db.prepare(`
      INSERT INTO photo_folders (photo_id, folder_id) VALUES (?, ?)
      ON CONFLICT(photo_id, folder_id) DO NOTHING
    `);
    const insertTag = db.prepare(`
      INSERT INTO tags (photo_id, tag) VALUES (?, ?)
      ON CONFLICT(photo_id, tag) DO NOTHING
    `);
    const transaction = db.transaction(() => {
      this.upsertPhoto(photoData);
      deleteTags.run(photoData.id);
      deleteFolders.run(photoData.id);
      for (const folderId of folders) insertFolder.run(photoData.id, folderId);
      for (const tag of tags) insertTag.run(photoData.id, tag);
    });
    transaction();
    return true;
  }

  async insertPhotosBatch(photosData: PhotoInput[]): Promise<boolean> {
    const db = this.getDb();
    const insertStmt = db.prepare(UPSERT_PHOTO_SQL);
    const deleteColorsStmt = db.prepare('DELETE FROM photo_colors WHERE photo_id = ?');
    const insertColorStmt = db.prepare(
      'INSERT INTO photo_colors (photo_id, r, g, b, ratio) VALUES (?, ?, ?, ?, ?)',
    );
    const transaction = db.transaction((photos: PhotoInput[]) => {
      for (const photoData of photos) {
        insertStmt.run(...toPhotoParams(photoData));
        deleteColorsStmt.run(photoData.id);
        if (photoData.palettes) {
          for (const entry of photoData.palettes) {
            insertColorStmt.run(
              photoData.id,
              entry.color[0],
              entry.color[1],
              entry.color[2],
              entry.ratio,
            );
          }
        }
      }
    });
    transaction(photosData);
    return true;
  }

  async getPhotos(options: GetPhotosOptions = {}): Promise<PhotoRecord[]> {
    const db = this.getDb();
    const {
      type = null,
      limit = null,
      offset = 0,
      orderBy = 'mtime',
      orderDirection = 'DESC',
      search = null,
    } = options;

    let query = 'SELECT * FROM photos';
    const params: unknown[] = [];
    const conditions: string[] = [];

    if (type) {
      conditions.push('type = ?');
      params.push(type);
    }

    if (search) {
      conditions.push('(name LIKE ? OR camera LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }

    if (conditions.length > 0) {
      query += ' WHERE ' + conditions.join(' AND ');
    }

    const orderByClause = getOrderByClause(orderBy);
    const validatedDirection = validateDirection(orderDirection);
    query += ` ORDER BY ${orderByClause} ${validatedDirection}`;

    if (limit) {
      query += ' LIMIT ? OFFSET ?';
      params.push(limit, offset);
    }

    const rows = db.prepare(query).all(...params) as PhotoRow[];
    return rows.map(mapPhotoRow);
  }

  async getPhotoById(id: string): Promise<PhotoRecord | null> {
    const db = this.getDb();
    const row = db.prepare('SELECT * FROM photos WHERE id = ?').get(id) as PhotoRow | undefined;
    return row ? mapPhotoRow(row) : null;
  }

  async getPhotoCount(options: Pick<GetPhotosOptions, 'type' | 'search'> = {}): Promise<number> {
    const db = this.getDb();
    const { type = null, search = null } = options;

    let query = 'SELECT COUNT(*) as count FROM photos';
    const params: unknown[] = [];
    const conditions: string[] = [];

    if (type) {
      conditions.push('type = ?');
      params.push(type);
    }

    if (search) {
      conditions.push('(name LIKE ? OR camera LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }

    if (conditions.length > 0) {
      query += ' WHERE ' + conditions.join(' AND ');
    }

    const result = db.prepare(query).get(...params) as { count: number };
    return result.count;
  }

  async getPhotosPaginatedFast(options: PaginationOptions = {}): Promise<PhotosPageRecord> {
    const db = this.getDb();
    const {
      folderId = null,
      limit = 50,
      offset = 0,
      orderBy = 'mtime',
      orderDirection = 'DESC',
    } = options;

    const validatedDirection = validateDirection(orderDirection);
    let query: string;
    let params: unknown[];

    if (folderId) {
      const orderByClause = getOrderByClause(orderBy, { tableAlias: 'p' });
      query = `
        SELECT p.* FROM photos p
        JOIN photo_folders pf ON p.id = pf.photo_id
        WHERE pf.folder_id = ?
        ORDER BY ${orderByClause} ${validatedDirection}
        LIMIT ? OFFSET ?
      `;
      params = [folderId, limit, offset];
    } else {
      const orderByClause = getOrderByClause(orderBy);
      query = `
        SELECT * FROM photos
        ORDER BY ${orderByClause} ${validatedDirection}
        LIMIT ? OFFSET ?
      `;
      params = [limit, offset];
    }

    const rows = db.prepare(query).all(...params) as PhotoRow[];
    const totals = folderId
      ? (db
          .prepare(
            'SELECT COUNT(*) as total, COALESCE(SUM(p.size), 0) as totalSize FROM photos p JOIN photo_folders pf ON p.id = pf.photo_id WHERE pf.folder_id = ?',
          )
          .get(folderId) as { total: number; totalSize: number })
      : (db
          .prepare('SELECT COUNT(*) as total, COALESCE(SUM(size), 0) as totalSize FROM photos')
          .get() as { total: number; totalSize: number });

    return {
      photos: rows.map((row) => ({ ...mapPhotoRow(row), folders: [], tags: [] })),
      total: totals.total,
      totalSize: totals.totalSize,
      hasMore: offset + rows.length < totals.total,
    };
  }

  async getPhotosPaginated(options: PaginationOptions = {}): Promise<PhotosPageRecord> {
    const db = this.getDb();
    const {
      folderId = null,
      limit = 50,
      offset = 0,
      orderBy = 'mtime',
      orderDirection = 'DESC',
      randomSeed = undefined,
    } = options;

    const orderByClause = getOrderByClause(orderBy, { tableAlias: 'p', randomSeed });
    const validatedDirection = validateDirection(orderDirection);

    const query = folderId
      ? `
        SELECT
          p.*,
          GROUP_CONCAT(DISTINCT pf.folder_id) as folder_ids,
          GROUP_CONCAT(DISTINCT t.tag) as tags
        FROM photos p
        JOIN photo_folders pf ON p.id = pf.photo_id
        LEFT JOIN tags t ON p.id = t.photo_id
        WHERE pf.folder_id = ?
        GROUP BY p.id
        ORDER BY ${orderByClause} ${validatedDirection}
        LIMIT ? OFFSET ?
      `
      : `
        SELECT
          p.*,
          GROUP_CONCAT(DISTINCT pf.folder_id) as folder_ids,
          GROUP_CONCAT(DISTINCT t.tag) as tags
        FROM photos p
        LEFT JOIN photo_folders pf ON p.id = pf.photo_id
        LEFT JOIN tags t ON p.id = t.photo_id
        GROUP BY p.id
        ORDER BY ${orderByClause} ${validatedDirection}
        LIMIT ? OFFSET ?
      `;

    const params = folderId ? [folderId, limit, offset] : [limit, offset];
    const rows = db.prepare(query).all(...params) as AggregatedPhotoRow[];
    const photos = rows.map(mapPhotoRowWithRelations);

    const totals = folderId
      ? (db
          .prepare(
            'SELECT COUNT(*) as total, COALESCE(SUM(p.size), 0) as totalSize FROM photos p JOIN photo_folders pf ON p.id = pf.photo_id WHERE pf.folder_id = ?',
          )
          .get(folderId) as { total: number; totalSize: number })
      : (db
          .prepare('SELECT COUNT(*) as total, COALESCE(SUM(size), 0) as totalSize FROM photos')
          .get() as { total: number; totalSize: number });

    return {
      photos,
      total: totals.total,
      totalSize: totals.totalSize,
      hasMore: offset + photos.length < totals.total,
    };
  }

  async deletePhoto(id: string): Promise<boolean> {
    const db = this.getDb();
    const result = db.prepare('DELETE FROM photos WHERE id = ?').run(id);
    return result.changes > 0;
  }

  async removePhotosBatch(ids: string[]): Promise<void> {
    if (!ids.length) return;
    const db = this.getDb();
    const placeholders = ids.map(() => '?').join(',');
    db.prepare(`DELETE FROM photos WHERE id IN (${placeholders})`).run(...ids);
  }
}
