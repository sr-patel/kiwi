import type Database from 'better-sqlite3';
import { getOrderByClause } from './query-helpers.mjs';
import type { FolderNodeLike } from './types.mjs';

export interface FolderPhotoRelationship {
  photoId: string;
  folderId: string;
}

export interface FolderThumbnailPhoto {
  id: string;
  name: string;
  ext: string;
}

export class FolderRepository {
  constructor(private readonly getDb: () => Database.Database) {}

  async getPhotoCountsByFolder(): Promise<Record<string, number>> {
    const db = this.getDb();
    const rows = db
      .prepare('SELECT folder_id, COUNT(*) as count FROM photo_folders GROUP BY folder_id')
      .all() as Array<{ folder_id: string; count: number }>;
    const result: Record<string, number> = {};
    for (const row of rows) {
      result[row.folder_id] = row.count;
    }
    return result;
  }

  async insertPhotoFolderRelationships(relationships: FolderPhotoRelationship[]): Promise<boolean> {
    const db = this.getDb();
    const stmt = db.prepare(`
      INSERT OR IGNORE INTO photo_folders (photo_id, folder_id)
      VALUES (?, ?)
    `);
    const transaction = db.transaction((rels: FolderPhotoRelationship[]) => {
      for (const rel of rels) {
        stmt.run(rel.photoId, rel.folderId);
      }
    });
    transaction(relationships);
    return true;
  }

  async getPhotoCountForFolder(folderId: string): Promise<number> {
    const db = this.getDb();
    const result = db
      .prepare('SELECT COUNT(*) as count FROM photo_folders WHERE folder_id = ?')
      .get(folderId) as { count: number } | undefined;
    return result ? result.count : 0;
  }

  async getFoldersForPhoto(photoId: string): Promise<string[]> {
    const db = this.getDb();
    const rows = db
      .prepare('SELECT folder_id FROM photo_folders WHERE photo_id = ?')
      .all(photoId) as Array<{ folder_id: string }>;
    return rows.map((row) => row.folder_id);
  }

  async getPhotosForFolder(folderId: string): Promise<string[]> {
    const db = this.getDb();
    const rows = db
      .prepare('SELECT photo_id FROM photo_folders WHERE folder_id = ?')
      .all(folderId) as Array<{ photo_id: string }>;
    return rows.map((row) => row.photo_id);
  }

  async removePhotoFolderRelationships(photoId: string): Promise<number> {
    const db = this.getDb();
    const result = db.prepare('DELETE FROM photo_folders WHERE photo_id = ?').run(photoId);
    return result.changes;
  }

  async removePhotoFolderRelationshipsBatch(ids: string[]): Promise<void> {
    if (!ids.length) return;
    const db = this.getDb();
    const placeholders = ids.map(() => '?').join(',');
    db.prepare(`DELETE FROM photo_folders WHERE photo_id IN (${placeholders})`).run(...ids);
  }

  async getRecursivePhotoCountForFolder(
    folderId: string,
    folderTree: FolderNodeLike[] | null = null,
  ): Promise<number> {
    if (!folderTree) {
      return this.getPhotoCountForFolder(folderId);
    }

    const folderIds: string[] = [folderId];
    const addChildren = (children: FolderNodeLike[] = []) => {
      for (const child of children) {
        folderIds.push(child.id);
        if (child.children && child.children.length > 0) addChildren(child.children);
      }
    };
    const findFolder = (folders: FolderNodeLike[], targetId: string): boolean => {
      for (const folder of folders) {
        if (folder.id === targetId) {
          addChildren(folder.children);
          return true;
        }
        if (folder.children && folder.children.length > 0 && findFolder(folder.children, targetId)) {
          return true;
        }
      }
      return false;
    };

    findFolder(folderTree, folderId);

    const db = this.getDb();
    const placeholders = folderIds.map(() => '?').join(',');
    const result = db
      .prepare(`SELECT COUNT(*) as count FROM photo_folders WHERE folder_id IN (${placeholders})`)
      .get(...folderIds) as { count: number } | undefined;
    return result ? result.count : 0;
  }

  async getRecursiveFolderCounts(
    folderTree?: FolderNodeLike[] | unknown[] | null,
  ): Promise<Record<string, number>> {
    const directCountsMap = await this.getPhotoCountsByFolder();
    if (!folderTree) return directCountsMap;

    const recursiveCounts: Record<string, number> = {};
    const calculateRecursive = (nodes: unknown[]): number => {
      let siblingsTotal = 0;
      for (const raw of nodes) {
        if (!raw || typeof raw !== 'object') continue;
        const node = raw as { id?: unknown; children?: unknown };
        if (typeof node.id !== 'string') continue;
        let nodeTotal = directCountsMap[node.id] ?? 0;
        if (Array.isArray(node.children) && node.children.length > 0) {
          nodeTotal += calculateRecursive(node.children);
        }
        recursiveCounts[node.id] = nodeTotal;
        siblingsTotal += nodeTotal;
      }
      return siblingsTotal;
    };

    calculateRecursive(folderTree);
    return recursiveCounts;
  }

  async getAllFolderIds(): Promise<string[]> {
    const db = this.getDb();
    const rows = db.prepare('SELECT DISTINCT folder_id FROM photo_folders').all() as Array<{
      folder_id: string;
    }>;
    return rows.map((row) => row.folder_id);
  }

  getFirstImageInFolder(folderId: string): FolderThumbnailPhoto | null {
    const db = this.getDb();
    const row = db
      .prepare(
        `
        SELECT p.id, p.name, p.ext
        FROM photos p
        JOIN photo_folders pf ON p.id = pf.photo_id
        WHERE pf.folder_id = ?
          AND LOWER(p.ext) IN ('jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'tiff', 'tif', 'avif')
        ORDER BY ${getOrderByClause('name', { tableAlias: 'p' })} ASC
        LIMIT 1
      `,
      )
      .get(folderId) as FolderThumbnailPhoto | undefined;
    return row ?? null;
  }
}
