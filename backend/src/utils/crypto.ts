import crypto from 'node:crypto';
import { env } from '../config/env.js';

const KEY = Buffer.from(env.encryptionKey, 'hex');

/** AES-256-GCM encryption for sensitive identifiers (PAN, Aadhaar, bank account numbers). */
export function encrypt(plain: string | null | undefined): string | null {
  if (plain === null || plain === undefined || plain === '') return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

export function decrypt(payload: string | null | undefined): string | null {
  if (!payload) return null;
  const [v, ivB, tagB, dataB] = payload.split(':');
  if (v !== 'v1') return null;
  const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, Buffer.from(ivB, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(dataB, 'base64')), decipher.final()]).toString('utf8');
}

export const last4 = (v: string | null | undefined) => (v ? v.slice(-4) : null);
export const mask = (l4: string | null | undefined) => (l4 ? `XXXX${l4}` : null);
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('hex');
