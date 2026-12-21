import pg from 'pg';

// Timestamps as ISO strings, so rows match the API schema without conversion.
pg.types.setTypeParser(pg.types.builtins.TIMESTAMPTZ, (v) => new Date(v).toISOString());

const url = process.env.DATABASE_URL ?? 'postgres://shop:shop@127.0.0.1:5433/shop';
export const pool = new pg.Pool({ connectionString: url, max: 10 });

const labUrl = new URL(url);
labUrl.username = labUrl.password = 'lab_reader';
const labPool = new pg.Pool({ connectionString: labUrl.href, max: 3 });

for (const p of [pool, labPool]) p.on('error', (err) => console.error('idle database connection failed', err));

export async function query<T = any>(sql: string, params?: unknown[]): Promise<T[]> {
  return (await pool.query(sql, params)).rows;
}

/** One page of rows and the total. Everything but params must come from our own code, never from the request. */
export async function queryPage(columns: string, from: string, orderBy: string, params: unknown[], { page, pageSize }: { page: number; pageSize: number }, offset = (page - 1) * pageSize) {
  const [items, [{ total }]] = await Promise.all([
    query(`SELECT ${columns} FROM ${from} ORDER BY ${orderBy} LIMIT ${pageSize} OFFSET ${offset}`, params),
    query(`SELECT count(*)::int AS total FROM ${from}`, params),
  ]);
  return { items, total, page, pageSize };
}

export async function tx<T>(fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const result = await fn(c);
    await c.query('COMMIT');
    c.release();
    return result;
  } catch (err) {
    // Destroy the connection if it can't roll back, so a broken transaction never returns to the pool.
    await c.query('ROLLBACK').then(() => c.release(), () => c.release(true));
    throw err;
  }
}

/** Runs attacker-controlled SQL as the read-only role, on a connection that is thrown away afterwards. */
export async function labQuery<T = any>(sql: string, params: unknown[]): Promise<T[]> {
  const c = await labPool.connect();
  try {
    await c.query("SET statement_timeout = '10s'");
    return (await c.query(sql, params)).rows;
  } finally {
    c.release(true);
  }
}
