import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { badRequest } from '../utils/http.js';

export const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 5 } });

const SIGNATURES: { mime: string; ext: string; test: (b: Buffer) => boolean }[] = [
  { mime: 'application/pdf', ext: '.pdf', test: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  { mime: 'image/png', ext: '.png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/jpeg', ext: '.jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/webp', ext: '.webp', test: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
];

export type StorageArea = 'documents' | 'receipts' | 'generated' | 'branding';

export function storagePath(area: StorageArea, name: string) {
  const dir = path.join(env.storageDir, area);
  const full = path.resolve(dir, name);
  if (!full.startsWith(path.resolve(dir))) throw badRequest('Invalid file path');
  return full;
}

/** Validates file content by magic bytes (not by the client-declared type) and stores it under a random name. */
export function saveUpload(file: Express.Multer.File | undefined, area: StorageArea, allowImagesOnly = false) {
  if (!file) throw badRequest('Please choose a file to upload');
  const sig = SIGNATURES.find((s) => s.test(file.buffer));
  if (!sig || (allowImagesOnly && sig.mime === 'application/pdf')) {
    throw badRequest(allowImagesOnly ? 'Only PNG, JPG or WEBP images are allowed' : 'Only PDF, PNG, JPG or WEBP files are allowed');
  }
  const storedName = `${crypto.randomUUID()}${sig.ext}`;
  fs.mkdirSync(path.join(env.storageDir, area), { recursive: true });
  fs.writeFileSync(storagePath(area, storedName), file.buffer, { mode: 0o600 });
  return { storedName, mime: sig.mime, size: file.size, originalName: path.basename(file.originalname).slice(0, 200) };
}
