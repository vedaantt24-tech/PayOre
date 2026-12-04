import mysql, { type Pool, type PoolConnection, type ResultSetHeader } from 'mysql2/promise';
import { env } from '../config/env.js';
import { withCompanyId } from './companyId.js';

export const pool: Pool = mysql.createPool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.database,
  connectionLimit: env.dbPoolSize,
  // hosted databases (Aiven, etc.) require TLS: verify the server with the provided CA, or the system CAs when DB_SSL=true
  ssl: env.dbSslCa ? { ca: env.dbSslCa, rejectUnauthorized: true } : process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
  dateStrings: true,        // DATE/DATETIME come back as strings -> no timezone surprises
  decimalNumbers: false,    // DECIMAL comes back as string -> exact money handling with decimal.js
  timezone: '+05:30',
  charset: 'utf8mb4',
});

// Keep NOW()/CURRENT_TIMESTAMP in Indian Standard Time
(pool as any).pool.on('connection', (c: any) => {
  c.query("SET time_zone = '+05:30'");
  if (env.dbSqlMode) c.query('SET SESSION sql_mode = ?', [env.dbSqlMode]);
});

type Executor = Pool | PoolConnection;
export type Row = Record<string, any>;

export async function query<T = Row>(sql: string, params: unknown[] = [], conn: Executor = pool): Promise<T[]> {
  const [rows] = await conn.query(sql, params);
  return rows as T[];
}

export async function queryOne<T = Row>(sql: string, params: unknown[] = [], conn: Executor = pool): Promise<T | null> {
  const rows = await query<T>(sql, params, conn);
  return rows[0] ?? null;
}

export async function execute(sql: string, params: unknown[] = [], conn: Executor = pool): Promise<ResultSetHeader> {
  const [finalSql, finalParams] = withCompanyId(sql, params);
  const [res] = await conn.query(finalSql, finalParams);
  return res as ResultSetHeader;
}

/** Runs fn inside a database transaction. Rolls back on any error. */
export async function withTransaction<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}
