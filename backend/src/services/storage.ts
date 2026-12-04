/**
 * File storage for uploads (documents, receipts, logos) and generated PDFs.
 * STORAGE_DRIVER=disk (default): files under STORAGE_DIR on the server's disk.
 * STORAGE_DRIVER=database: files in the stored_files table — for hosts without a permanent disk, such as Vercel.
 */
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../config/env.js';
import { execute, queryOne } from '../db/pool.js';
import { badRequest } from '../utils/http.js';

export type StorageArea = 'documents' | 'receipts' | 'generated' | 'branding';
const AREAS: StorageArea[] = ['documents', 'receipts', 'generated', 'branding'];

function diskPath(area: StorageArea, name: string) {
  if (!AREAS.includes(area)) throw badRequest('Invalid storage area');
  const dir = path.resolve(env.storageDir, area);
  const full = path.resolve(dir, name);
  if (!full.startsWith(dir + path.sep)) throw badRequest('Invalid file path');
  return full;
}

export async function saveFile(area: StorageArea, name: string, data: Buffer, mime: string | null = null) {
  if (env.storageDriver === 'database') {
    await execute(`INSERT INTO stored_files (area, name, mime_type, size_bytes, data) VALUES (?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE mime_type = VALUES(mime_type), size_bytes = VALUES(size_bytes), data = VALUES(data)`, [area, name, mime, data.length, data]);
    return;
  }
  const p = diskPath(area, name);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, data, { mode: 0o600 });
}

export async function readFile(area: StorageArea, name: string): Promise<Buffer | null> {
  if (env.storageDriver === 'database') {
    const r = await queryOne<{ data: Buffer }>('SELECT data FROM stored_files WHERE area = ? AND name = ?', [area, name]);
    return r ? Buffer.from(r.data) : null;
  }
  const p = diskPath(area, name);
  return fs.existsSync(p) ? fs.readFileSync(p) : null;
}

export async function deleteFile(area: StorageArea, name: string) {
  if (env.storageDriver === 'database') { await execute('DELETE FROM stored_files WHERE area = ? AND name = ?', [area, name]); return; }
  fs.rm(diskPath(area, name), { force: true }, () => undefined);
}

/** Streams a stored file to the browser, or returns false if it does not exist. */
export async function sendStored(res: any, area: StorageArea, name: string, mime: string, downloadName: string, inline = false): Promise<boolean> {
  const data = await readFile(area, name);
  if (!data) return false;
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(downloadName)}"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Length', String(data.length));
  res.end(data);
  return true;
}
