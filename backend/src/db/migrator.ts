import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';
import { env, BACKEND_ROOT } from '../config/env.js';

export const MIGRATIONS_DIR = path.resolve(BACKEND_ROOT, '..', 'database', 'migrations');

/** Applies every pending .sql file in database/migrations in filename order. Safe to run repeatedly. */
export async function runMigrations(opts: { createDatabase?: boolean; database?: string; log?: (m: string) => void } = {}) {
  const log = opts.log ?? console.log;
  const database = opts.database ?? env.db.database;
  const base = { host: env.db.host, port: env.db.port, user: env.db.user, password: env.db.password, multipleStatements: true, charset: 'utf8mb4',
    ssl: env.dbSslCa ? { ca: env.dbSslCa, rejectUnauthorized: true } : process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : undefined };
  if (opts.createDatabase) {
    const c = await mysql.createConnection(base);
    await c.query(`CREATE DATABASE IF NOT EXISTS \`${database.replace(/`/g, '')}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await c.end();
  }
  const conn = await mysql.createConnection({ ...base, database });
  try {
    await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      filename VARCHAR(255) PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB`);
    const [rows] = await conn.query('SELECT filename FROM schema_migrations');
    const done = new Set((rows as { filename: string }[]).map((r) => r.filename));
    // TiDB (and DB_NO_TRIGGERS=true) has no trigger support: skip trigger statements; the app enforces those rules itself.
    const [ver] = await conn.query('SELECT VERSION() AS v');
    const isTiDB = /tidb/i.test(String((ver as { v: string }[])[0]?.v ?? ''));
    const noTriggers = isTiDB || process.env.DB_NO_TRIGGERS === 'true';
    // composite primary keys must stay changeable by later migrations (TiDB cannot drop a clustered primary key)
    if (isTiDB) await conn.query("SET SESSION tidb_enable_clustered_index = 'INT_ONLY'");
    const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
    let applied = 0;
    for (const f of files) {
      if (done.has(f)) continue;
      log(`Applying migration ${f} ...`);
      const raw = fs.readFileSync(path.join(MIGRATIONS_DIR, f), 'utf8');
      const sql = noTriggers ? stripTriggers(raw) : raw;
      if (sql.replace(/--.*$/gm, '').trim()) await conn.query(sql);
      await conn.query('INSERT INTO schema_migrations (filename) VALUES (?)', [f]);
      applied++;
    }
    log(applied ? `Done. ${applied} migration(s) applied to "${database}".` : `Database "${database}" is already up to date.`);
  } finally {
    await conn.end();
  }
}

/** Removes CREATE/DROP TRIGGER statements (each ends with ';' at the end of a line). */
export function stripTriggers(sql: string): string {
  return sql.replace(/^[ \t]*(?:CREATE|DROP)[ \t]+TRIGGER\b[\s\S]*?;[ \t]*$/gim, '');
}
