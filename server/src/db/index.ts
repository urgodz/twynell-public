import pg from 'pg';
import type { QueryResult, QueryResultRow } from 'pg';
import { config } from '../config.js';

/**
 * Пул соединений PostgreSQL. Все запросы — ТОЛЬКО параметризованные ($1, $2, ...),
 * никогда не конкатенируем пользовательский ввод в SQL (защита от SQL-инъекций).
 */
export const pool = new pg.Pool({
  host: config.POSTGRES_HOST,
  port: config.POSTGRES_PORT,
  database: config.POSTGRES_DB,
  user: config.POSTGRES_USER,
  password: config.POSTGRES_PASSWORD,
  max: 10,
  idleTimeoutMillis: 30_000,
});

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<QueryResult<T>> {
  return pool.query<T>(text, params);
}

export async function pingDb(): Promise<void> {
  await pool.query('SELECT 1');
}
