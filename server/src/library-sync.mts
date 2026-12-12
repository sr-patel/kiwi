import crypto from 'node:crypto';
import type { Dirent } from 'node:fs';
import { access, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { PhotoLibraryDatabase } from './db/database.mjs';
import type { PhotoInput, PhotoPaletteEntry } from './db/types.mjs';
import { errorMessage } from './errors.mjs';
import { logger } from './logger.mjs';

export type MtimeMap = Record<string, number | string>;

interface RawMetadata {
  id?: string;
  name?: string;
  ext?: string;
  size?: number;
  mtime?: string | number;
  type?: string;
  width?: number | null;
  height?: number | null;
  duration?: number | null;
  fps?: string | null;
  codec?: string | null;
  audioCodec?: string | null;
  bitrate?: number | null;
  sampleRate?: number | null;
  channels?: number | null;
  exif?: Record<string, unknown> | null;
  gps?: { latitude?: number | null; longitude?: number | null; altitude?: number | null } | null;
  camera?: string | null;
  dateTime?: string | null;
  btime?: string | number | null;
  url?: string;
  annotation?: string;
  folders?: unknown;
  tags?: unknown;
  palettes?: unknown;
  isDeleted?: boolean;
  [key: string]: unknown;
}

const IMAGE_EXTS = new Set([
  'jpg', 'jpeg', 'png', 'gif', 'bmp', 'tiff', 'webp', 'heic', 'heif', 'avif', 'svg', 'jxl',
]);
const VIDEO_EXTS = new Set(['mp4', 'avi', 'mov', 'wmv', 'flv', 'webm', 'mkv', 'm4v', '3gp']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'flac', 'aac', 'ogg', 'opus', 'wma', 'm4a']);
const DOCUMENT_EXTS = new Set(['pdf', 'epub', 'mobi', 'doc', 'docx', 'txt']);

export function determineTypeFromExt(ext?: string | null): string {
  const extLower = String(ext ?? '').toLowerCase();
  if (IMAGE_EXTS.has(extLower)) return 'image';
  if (VIDEO_EXTS.has(extLower)) return 'video';
  if (AUDIO_EXTS.has(extLower)) return 'audio';
  if (DOCUMENT_EXTS.has(extLower)) return 'document';
  return 'unknown';
}

function hashMetadata(metadata: unknown): string {
  return crypto.createHash('sha1').update(JSON.stringify(metadata)).digest('hex');
}

/** Fields Eagle rewrites often without meaningful content changes */
const HASH_IGNORE_FIELDS = ['lastModified', 'modificationTime', 'palettes'] as const;

function metadataForHash(
  metadata: RawMetadata,
  photoId: string,
  mtimeData: MtimeMap = {},
): RawMetadata {
  const copy: RawMetadata = { ...metadata };
  if (!copy.id) copy.id = photoId;
  if (mtimeData[photoId] !== undefined) copy.mtime = mtimeData[photoId];
  for (const field of HASH_IGNORE_FIELDS) delete copy[field];
  return copy;
}

export function computeMetadataHash(
  metadata: RawMetadata,
  photoId: string,
  mtimeData: MtimeMap = {},
): string {
  return hashMetadata(metadataForHash(metadata, photoId, mtimeData));
}

function normalizePalettes(raw: unknown): PhotoPaletteEntry[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const entries: PhotoPaletteEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const candidate = item as { color?: unknown; ratio?: unknown };
    if (!Array.isArray(candidate.color) || candidate.color.length < 3) continue;
    const r = Number(candidate.color[0]);
    const g = Number(candidate.color[1]);
    const b = Number(candidate.color[2]);
    const ratio = Number(candidate.ratio);
    if (
      Number.isFinite(r) &&
      Number.isFinite(g) &&
      Number.isFinite(b) &&
      Number.isFinite(ratio) &&
      ratio >= 0
    ) {
      entries.push({
        color: [
          Math.max(0, Math.min(255, Math.round(r))),
          Math.max(0, Math.min(255, Math.round(g))),
          Math.max(0, Math.min(255, Math.round(b))),
        ],
        ratio: Math.round(ratio * 100) / 100,
      });
    }
  }
  if (entries.length === 0) return null;
  entries.sort((a, b) => b.ratio - a.ratio);
  return entries.slice(0, 10);
}

function normalizeMetadataForDb(
  metadata: RawMetadata,
  photoId: string,
  mtimeData: MtimeMap = {},
): {
  cleanMetadata: PhotoInput;
  folders: string[];
  tags: string[];
  metadataHash: string;
} {
  if (!metadata.id) metadata.id = photoId;
  if (mtimeData[photoId] !== undefined) metadata.mtime = mtimeData[photoId];

  const metadataHash = computeMetadataHash(metadata, photoId, mtimeData);
  const btimeIso = metadata.btime ? new Date(metadata.btime).toISOString() : null;
  const nowIso = new Date().toISOString();

  return {
    cleanMetadata: {
      id: metadata.id,
      name: metadata.name ?? photoId,
      ext: metadata.ext ?? '',
      size: metadata.size ?? 0,
      mtime: String(metadata.mtime ?? nowIso),
      type: metadata.type || determineTypeFromExt(metadata.ext),
      width: metadata.width ?? null,
      height: metadata.height ?? null,
      duration: metadata.duration ?? null,
      fps: metadata.fps ?? null,
      codec: metadata.codec ?? null,
      audioCodec: metadata.audioCodec ?? null,
      bitrate: metadata.bitrate ?? null,
      sampleRate: metadata.sampleRate ?? null,
      channels: metadata.channels ?? null,
      exif: metadata.exif ?? null,
      gps: metadata.gps ?? null,
      camera: metadata.camera ?? null,
      dateTime: metadata.dateTime ?? null,
      btime: btimeIso,
      url: metadata.url ?? '',
      annotation: metadata.annotation ?? '',
      palettes: normalizePalettes(metadata.palettes),
      metadata_hash: metadataHash,
      created_at: btimeIso ?? nowIso,
      updated_at: nowIso,
    },
    folders: Array.isArray(metadata.folders)
      ? metadata.folders.filter((f): f is string => typeof f === 'string')
      : [],
    tags: Array.isArray(metadata.tags)
      ? metadata.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      : [],
    metadataHash,
  };
}

export async function loadMtimeData(libraryPath: string): Promise<MtimeMap> {
  const mtimePath = path.join(libraryPath, 'mtime.json');
  try {
    const raw = await readFile(mtimePath, 'utf8');
    return JSON.parse(raw) as MtimeMap;
  } catch {
    return {};
  }
}

const MTIME_RESERVED_KEYS = new Set(['all']);

export function isPhotoMtimeKey(key: unknown): key is string {
  return typeof key === 'string' && key.length > 0 && !MTIME_RESERVED_KEYS.has(key);
}

export async function photoInfoDirExists(libraryPath: string, photoId: string): Promise<boolean> {
  try {
    await access(path.join(libraryPath, 'images', `${photoId}.info`));
    return true;
  } catch {
    return false;
  }
}

export interface UpsertPhotoResult {
  photoId: string;
  deleted: boolean;
  name: string;
  hadPhoto?: boolean;
  metadataHash?: string;
}

export async function upsertPhotoFromMetadata(
  db: PhotoLibraryDatabase,
  photoId: string,
  metadataPath: string,
  options: { mtimeData?: MtimeMap } = {},
): Promise<UpsertPhotoResult> {
  const { mtimeData = {} } = options;

  let raw: string;
  try {
    raw = await readFile(metadataPath, 'utf8');
  } catch (error) {
    throw new Error(`Failed to read metadata for ${photoId}: ${errorMessage(error)}`, {
      cause: error,
    });
  }

  const metadata = JSON.parse(raw) as RawMetadata;

  if (metadata.isDeleted) {
    const hadPhoto = await db.getPhotoById(photoId);
    if (hadPhoto) {
      await deletePhotoById(db, photoId);
    }
    return {
      photoId,
      deleted: true,
      name: metadata.name || photoId,
      hadPhoto: Boolean(hadPhoto),
    };
  }

  const { cleanMetadata, folders, tags } = normalizeMetadataForDb(metadata, photoId, mtimeData);

  db.syncPhoto(
    cleanMetadata,
    folders,
    tags.map((tag) => tag.trim()),
  );

  return {
    photoId,
    deleted: false,
    ...(cleanMetadata.metadata_hash ? { metadataHash: cleanMetadata.metadata_hash } : {}),
    name: metadata.name || photoId,
  };
}

export async function deletePhotoById(db: PhotoLibraryDatabase, photoId: string): Promise<void> {
  await db.deletePhoto(photoId);
}

export async function listPhotoDirs(libraryPath: string): Promise<Dirent[]> {
  const imagesDir = path.join(libraryPath, 'images');
  const entries = await readdir(imagesDir, { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory() && entry.name.endsWith('.info'));
}

export function photoIdFromInfoDirName(dirName: string): string {
  return dirName.replace(/\.info$/, '');
}

export interface ReconcileResult {
  upserted: number;
  deleted: number;
  unchanged: number;
  errors: number;
  elapsed: number;
  totalPhotos: number;
  upsertedPhotos: Array<{ id: string; name: string; isNew: boolean }>;
  deletedPhotos: Array<{ id: string; name: string }>;
}

export async function reconcileLibrary(
  db: PhotoLibraryDatabase,
  libraryPath: string,
): Promise<ReconcileResult> {
  const startTime = Date.now();
  const mtimeData = await loadMtimeData(libraryPath);
  const photoDirs = await listPhotoDirs(libraryPath);
  const diskIds = new Set(photoDirs.map((entry) => photoIdFromInfoDirName(entry.name)));

  const existingPhotos = await db.getPhotos();
  const existingIds = new Set(existingPhotos.map((p) => p.id));
  const photoIdToHash = new Map<string, string>(
    existingPhotos
      .filter((p): p is typeof p & { metadata_hash: string } => Boolean(p.metadata_hash))
      .map((p) => [p.id, p.metadata_hash]),
  );
  const photoIdsWithPalettes = new Set<string>(
    existingPhotos.filter((p) => Array.isArray(p.palettes) && p.palettes.length > 0).map((p) => p.id),
  );

  let upserted = 0;
  let deleted = 0;
  let unchanged = 0;
  let errors = 0;
  const upsertedPhotos: Array<{ id: string; name: string; isNew: boolean }> = [];
  const deletedPhotos: Array<{ id: string; name: string }> = [];

  for (const entry of photoDirs) {
    const photoId = photoIdFromInfoDirName(entry.name);
    const metadataPath = path.join(libraryPath, 'images', entry.name, 'metadata.json');

    try {
      const raw = await readFile(metadataPath, 'utf8');
      const metadata = JSON.parse(raw) as RawMetadata;

      if (metadata.isDeleted) {
        if (existingIds.has(photoId)) {
          await deletePhotoById(db, photoId);
          deleted++;
          deletedPhotos.push({ id: photoId, name: metadata.name || photoId });
        }
        continue;
      }

      const currentHash = computeMetadataHash(metadata, photoId, mtimeData);
      const storedHash = photoIdToHash.get(photoId);
      const isNew = !existingIds.has(photoId);
      const needsPaletteBackfill =
        !photoIdsWithPalettes.has(photoId) &&
        Array.isArray(metadata.palettes) &&
        metadata.palettes.length > 0;
      const isChanged = storedHash !== currentHash || needsPaletteBackfill;

      if (isNew || isChanged) {
        await upsertPhotoFromMetadata(db, photoId, metadataPath, { mtimeData });
        upserted++;
        upsertedPhotos.push({
          id: photoId,
          name: metadata.name || photoId,
          isNew,
        });
      } else {
        unchanged++;
      }
    } catch (error) {
      logger.warn({ photoId, err: errorMessage(error) }, 'Reconcile failed for photo');
      errors++;
    }
  }

  const deletedIds = [...existingIds].filter((id) => !diskIds.has(id));
  const existingNameById = new Map(existingPhotos.map((p) => [p.id, p.name]));
  if (deletedIds.length > 0) {
    for (const id of deletedIds) {
      deletedPhotos.push({ id, name: existingNameById.get(id) || id });
    }
    await db.removePhotoTagRelationshipsBatch(deletedIds);
    await db.removePhotoFolderRelationshipsBatch(deletedIds);
    await db.removePhotosBatch(deletedIds);
    deleted += deletedIds.length;
  }

  await db.updateCacheInfo('last_refresh', new Date().toISOString());
  const totalPhotos = await db.getPhotoCount();
  await db.updateCacheInfo('total_photos', totalPhotos.toString());

  const elapsed = Date.now() - startTime;
  logger.info(
    { elapsedMs: elapsed, upserted, deleted, unchanged, errors },
    'Library reconcile complete',
  );

  return {
    upserted,
    deleted,
    unchanged,
    errors,
    elapsed,
    totalPhotos,
    upsertedPhotos,
    deletedPhotos,
  };
}
