import type { PhotoPaletteEntry, PhotoRecord, PhotoRow } from './types.mjs';

export function validateDirection(direction?: string | null): 'ASC' | 'DESC' {
  if (!direction) return 'DESC';
  const upper = String(direction).toUpperCase();
  return upper === 'ASC' || upper === 'DESC' ? upper : 'DESC';
}

export interface OrderByOptions {
  tableAlias?: string;
  randomSeed?: number | null | undefined;
}

export function getOrderByClause(orderBy?: string | null, options: OrderByOptions = {}): string {
  const { tableAlias = '', randomSeed = null } = options;
  const prefix = tableAlias ? `${tableAlias}.` : '';

  switch (orderBy) {
    case 'name':
      return `CAST(
        CASE
          WHEN ${prefix}name GLOB '[0-9]*' THEN
            CASE
              WHEN INSTR(${prefix}name, '.') > 0 THEN
                SUBSTR(${prefix}name, 1, INSTR(${prefix}name, '.') - 1)
              ELSE ${prefix}name
            END
          ELSE NULL
        END AS INTEGER
      ) ASC NULLS LAST, ${prefix}name COLLATE NOCASE`;
    case 'date':
      return `${prefix}date_time`;
    case 'date_created':
      return `${prefix}created_at`;
    case 'date_updated':
      return `${prefix}updated_at`;
    case 'size':
      return `${prefix}size`;
    case 'type':
      return `${prefix}ext`;
    case 'dimensions':
      return `${prefix}width * ${prefix}height`;
    case 'tags':
      return `(SELECT COUNT(*) FROM tags WHERE photo_id = ${prefix}id)`;
    case 'random':
      if (randomSeed !== null && randomSeed !== undefined) {
        const numericSeed = Number(randomSeed);
        const seed = Number.isSafeInteger(numericSeed) ? numericSeed : 0;
        return `((${prefix}rowid * 1103515245 + ${seed} * 1013904223) & 2147483647)`;
      }
      return 'RANDOM()';
    case 'mtime':
    default:
      return `${prefix}mtime`;
  }
}

function parseExif(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function parsePalettes(raw: string | null | undefined): PhotoPaletteEntry[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return undefined;
    const valid: PhotoPaletteEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as { color?: unknown; ratio?: unknown };
      if (!Array.isArray(entry.color) || entry.color.length < 3) continue;
      const r = Number(entry.color[0]);
      const g = Number(entry.color[1]);
      const b = Number(entry.color[2]);
      const ratio = Number(entry.ratio);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b) && Number.isFinite(ratio)) {
        valid.push({
          color: [
            Math.max(0, Math.min(255, Math.round(r))),
            Math.max(0, Math.min(255, Math.round(g))),
            Math.max(0, Math.min(255, Math.round(b))),
          ],
          ratio,
        });
      }
    }
    return valid.length > 0 ? valid : undefined;
  } catch {
    return undefined;
  }
}

export function mapPhotoRow(row: PhotoRow): PhotoRecord {
  const { palettes: rawPalettes, ...rest } = row;
  const palettes = parsePalettes(rawPalettes);
  return {
    ...rest,
    ...(palettes ? { palettes } : {}),
    exif: parseExif(row.exif_data),
    gps:
      row.gps_latitude !== null && row.gps_latitude !== undefined
        ? {
            latitude: row.gps_latitude,
            longitude: row.gps_longitude,
            altitude: row.gps_altitude,
          }
        : null,
  };
}

export interface AggregatedPhotoRow extends PhotoRow {
  folder_ids: string | null;
  tags: string | null;
}

export function mapPhotoRowWithRelations(row: AggregatedPhotoRow): PhotoRecord {
  const { folder_ids, tags, ...rest } = row;
  return {
    ...mapPhotoRow(rest),
    folders: folder_ids ? folder_ids.split(',').filter(Boolean) : [],
    tags: tags ? tags.split(',').filter(Boolean) : [],
  };
}

export interface SearchPhotoRow extends PhotoRow {
  tags: string | null;
}

export function mapSearchPhotoRow(row: SearchPhotoRow): PhotoRecord {
  const { tags, ...rest } = row;
  return {
    ...mapPhotoRow(rest),
    url: `/api/photos/${row.id}/file?ext=${row.ext}&name=${encodeURIComponent(row.name)}`,
    thumbnailUrl: `/api/photos/${row.id}/thumbnail?name=${encodeURIComponent(row.name)}`,
    tags: tags ? tags.split(',').filter((tag) => tag.trim()) : [],
  };
}
