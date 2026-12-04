import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { env } from '../config/env.js';

const exe = (name: string) => {
  const ext = process.platform === 'win32' ? '.exe' : '';
  return env.mariadbBinDir ? path.join(env.mariadbBinDir, name + ext) : name;
};
export const BACKUP_DIR = path.join(env.storageDir, 'backups');

/** Creates a full SQL dump of the PayOre database using mariadb-dump (falls back to mysqldump). */
export async function createBackup(): Promise<string> {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const file = path.join(BACKUP_DIR, `payore-${env.db.database}-${stamp}.sql`);
  const args = ['-h', env.db.host, '-P', String(env.db.port), '-u', env.db.user, '--single-transaction', '--routines', '--triggers', '--default-character-set=utf8mb4', env.db.database];
  const run = (bin: string) => new Promise<void>((resolve, reject) => {
    const out = fs.createWriteStream(file);
    const p = spawn(bin, args, { env: { ...process.env, MYSQL_PWD: env.db.password } });
    let err = '';
    p.stdout.pipe(out);
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => { out.close(); code === 0 ? resolve() : reject(new Error(err || `exit code ${code}`)); });
  });
  try { await run(exe('mariadb-dump')); }
  catch (e: any) {
    if (e.code !== 'ENOENT') { fs.rmSync(file, { force: true }); throw e; }
    await run(exe('mysqldump'));
  }
  return file;
}

export async function restoreBackup(file: string): Promise<void> {
  const args = ['-h', env.db.host, '-P', String(env.db.port), '-u', env.db.user, '--default-character-set=utf8mb4', env.db.database];
  await new Promise<void>((resolve, reject) => {
    const p = spawn(exe('mariadb'), args, { env: { ...process.env, MYSQL_PWD: env.db.password } });
    let err = '';
    fs.createReadStream(file).pipe(p.stdin);
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err || `exit code ${code}`))));
  });
}

export function listBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.sql')).map((f) => {
    const st = fs.statSync(path.join(BACKUP_DIR, f));
    return { name: f, size: st.size, created_at: st.mtime.toISOString() };
  }).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}
