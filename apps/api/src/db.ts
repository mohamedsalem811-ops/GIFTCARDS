import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';

pg.types.setTypeParser(20, v => BigInt(v)); // int8. Money never passes through a float.

export interface Q {
  query<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
  one<T = any>(sql: string, params?: unknown[]): Promise<T | null>;
}

const wrap = (c: pg.Pool | pg.PoolClient): Q => ({
  query: async (sql, params) => (await c.query(sql, params)).rows,
  one: async (sql, params) => (await c.query(sql, params)).rows[0] ?? null,
});

export class Db implements Q {
  readonly pool: pg.Pool;
  readonly query: Q['query'];
  readonly one: Q['one'];

  constructor(connectionString: string, max = 10) {
    this.pool = new pg.Pool({ connectionString, max, idle_in_transaction_session_timeout: 30_000, connectionTimeoutMillis: 10_000 });
    this.pool.on('error', e => console.error('database connection lost', e.message));
    ({ query: this.query, one: this.one } = wrap(this.pool));
  }

  /** Do not call other services inside a transaction: it would hold row locks while waiting. */
  async tx<T>(fn: (q: Q) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const out = await fn(wrap(client));
      await client.query('COMMIT');
      client.release();
      return out;
    } catch (e) {
      await client.query('ROLLBACK').then(() => client.release(), err => client.release(err));
      throw e;
    }
  }

  async migrate(dir = new URL('../migrations/', import.meta.url)): Promise<string[]> {
    const files = (await readdir(dir)).filter(f => f.endsWith('.sql')).sort();
    return this.tx(async q => {
      await q.query('SELECT pg_advisory_xact_lock(727001)');
      await q.query('CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())');
      const done = new Set((await q.query<{ name: string }>('SELECT name FROM migrations')).map(r => r.name));
      const todo = files.filter(f => !done.has(f));
      for (const f of todo) {
        await q.query(await readFile(new URL(f, dir), 'utf8'));
        await q.query('INSERT INTO migrations(name) VALUES($1)', [f]);
      }
      return todo;
    });
  }

  close(): Promise<void> {
    return this.pool.end();
  }
}

export const isUnique = (e: unknown, constraint?: string): boolean =>
  (e as { code?: string }).code === '23505' && (!constraint || (e as { constraint?: string }).constraint === constraint);
