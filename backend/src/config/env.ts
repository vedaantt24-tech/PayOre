import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// backend/ directory (works from src/ in dev and dist/ in production)
export const BACKEND_ROOT = path.resolve(here, '..', '..');
dotenv.config({ path: path.join(BACKEND_ROOT, '.env'), quiet: true } as dotenv.DotenvConfigOptions);

function req(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') throw new Error(`Missing required environment variable ${name}. See backend/.env.example`);
  return v;
}

const isTest = process.env.NODE_ENV === 'test' || process.env.VITEST === 'true';

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  isProd: process.env.NODE_ENV === 'production',
  isTest,
  port: Number(process.env.PORT ?? 4000),
  db: {
    host: req('DB_HOST', '127.0.0.1'),
    port: Number(process.env.DB_PORT ?? 3306),
    user: req('DB_USER'),
    password: process.env.DB_PASSWORD ?? '',
    database: isTest ? req('DB_NAME_TEST', 'payore_test') : req('DB_NAME', 'payore'),
  },
  sessionSecret: req('SESSION_SECRET'),
  encryptionKey: req('DATA_ENCRYPTION_KEY'),
  sessionTimeoutMinutes: Number(process.env.SESSION_TIMEOUT_MINUTES ?? 60),
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  storageDir: path.resolve(BACKEND_ROOT, process.env.STORAGE_DIR ?? '../storage'),
  mariadbBinDir: process.env.MARIADB_BIN_DIR ?? '',
};

if (!/^[0-9a-fA-F]{64}$/.test(env.encryptionKey)) {
  throw new Error('DATA_ENCRYPTION_KEY must be exactly 64 hexadecimal characters. Run `npm run setup` to generate one.');
}
