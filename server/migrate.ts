import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { tx } from './db.ts';

const DIR = new URL('./migrations/', import.meta.url);
const checksum = (sql: string) => createHash('sha256').update(sql).digest('hex');

/** Runs the numbered files in server/migrations that this database hasn't had yet, all in one transaction. */
export async function migrate() {
  const files = (await readdir(DIR)).filter((f) => /^\d{3}_[\w-]+\.sql$/.test(f)).sort();
  await tx(async (c) => {
    // Two app containers starting together must not both migrate.
    await c.query('SELECT pg_advisory_xact_lock(4242)');
    await c.query(`CREATE TABLE IF NOT EXISTS schema_migrations (version int PRIMARY KEY, name text NOT NULL, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())`);
    const applied = new Map((await c.query('SELECT version, name, checksum FROM schema_migrations')).rows.map((r) => [r.version, r]));
    if (!applied.size) await adoptOlderDatabase(c, files[0]);
    for (const row of (await c.query('SELECT version, name, checksum FROM schema_migrations')).rows) applied.set(row.version, row);

    for (const file of files) {
      const sql = await readFile(new URL(file, DIR), 'utf8');
      const version = Number(file.slice(0, 3));
      const done = applied.get(version);
      if (done && done.checksum !== checksum(sql)) throw new Error(`Migration ${file} changed after it ran. Put the change in a new migration instead.`);
      if (done) continue;
      await c.query(sql);
      await c.query('INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)', [version, file, checksum(sql)]);
      console.warn(`migrated: ${file}`);
    }
    const unknown = [...applied.values()].find((m) => !files.includes(m.name));
    if (unknown) throw new Error(`The database has migration ${unknown.name}, which this version of the app doesn't know. It was made by a newer version.`);
  });
}

/** Version 1.0.0 kept one hash of its whole schema. That schema is migration 001, so such a database only needs to be told so. */
async function adoptOlderDatabase(c: import('pg').PoolClient, first: string) {
  const { rows: [old] } = await c.query(`SELECT to_regclass('schema_version') IS NOT NULL AS hashed, to_regclass('users') IS NOT NULL AS used`);
  if (!old.used) return;
  const hash = old.hashed ? (await c.query('SELECT hash FROM schema_version')).rows[0]?.hash : null;
  const sql = await readFile(new URL(first, DIR), 'utf8');
  if (hash !== checksum(sql)) throw new Error('This database was made by a version of the app that can\'t be upgraded. Its data is only test data: run "docker compose down -v", then start again.');
  await c.query('INSERT INTO schema_migrations (version, name, checksum) VALUES (1, $1, $2)', [first, hash]);
  await c.query('DROP TABLE schema_version');
}
