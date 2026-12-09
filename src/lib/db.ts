import mysql, {
  type Pool,
  type PoolConnection,
  type ResultSetHeader,
  type RowDataPacket,
} from 'mysql2/promise';
import { ensureServerEnvLoaded } from '@/lib/env';

declare global {
  // eslint-disable-next-line no-var
  var __adsAnalyticsMysqlPool: Pool | undefined;
}

function buildPoolConfig(): mysql.PoolOptions {
  ensureServerEnvLoaded();
  const host = process.env.MYSQL_HOST || '127.0.0.1';
  const port = Number(process.env.MYSQL_PORT || 3306);
  const user = process.env.MYSQL_USER || 'root';
  const password = process.env.MYSQL_PASSWORD || '';
  const database = process.env.MYSQL_DATABASE || 'dealership_ads_analytics';
  const connectionLimit = Math.max(
    2,
    Math.min(50, Number(process.env.MYSQL_CONNECTION_LIMIT || 10))
  );
  const useSsl = process.env.MYSQL_SSL === 'true';

  return {
    host,
    port,
    user,
    password,
    database,
    waitForConnections: true,
    connectionLimit,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
    dateStrings: true,
    decimalNumbers: true,
    timezone: 'Z',
    ssl: useSsl ? { rejectUnauthorized: true } : undefined,
  };
}

export function getDbPool(): Pool {
  ensureServerEnvLoaded();
  if (!globalThis.__adsAnalyticsMysqlPool) {
    globalThis.__adsAnalyticsMysqlPool = mysql.createPool(buildPoolConfig());
  }
  return globalThis.__adsAnalyticsMysqlPool;
}

export async function queryRows<T extends RowDataPacket = RowDataPacket>(
  sql: string,
  params: unknown[] = [],
  conn?: PoolConnection
): Promise<T[]> {
  const executor = conn ?? getDbPool();
  const [rows] = await executor.query<T[]>(sql, params);
  return rows;
}

export async function queryOne<T extends RowDataPacket = RowDataPacket>(
  sql: string,
  params: unknown[] = [],
  conn?: PoolConnection
): Promise<T | null> {
  const rows = await queryRows<T>(sql, params, conn);
  return rows.length > 0 ? rows[0] : null;
}

export async function executeStatement(
  sql: string,
  params: unknown[] = [],
  conn?: PoolConnection
): Promise<ResultSetHeader> {
  const executor = conn ?? getDbPool();
  const [result] = await executor.query<ResultSetHeader>(sql, params);
  return result;
}

export async function withTransaction<T>(
  fn: (conn: PoolConnection) => Promise<T>
): Promise<T> {
  const pool = getDbPool();
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (error) {
    try {
      await conn.rollback();
    } catch {
      // Ignore rollback secondary errors
    }
    throw error;
  } finally {
    conn.release();
  }
}
