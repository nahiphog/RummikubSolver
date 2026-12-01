import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import pg from 'pg';
import type { Game } from '../../packages/game-core/index';
export interface Room { game: Game; seats: Record<string, string>; receipts: Record<string, string[]> }
export type Rooms = Record<string, Room>;
export interface Store { load(): Promise<Rooms>; save(rooms: Rooms): Promise<void>; close(): Promise<void> }
export async function createStore(): Promise<Store> {
  if (process.env.DATABASE_URL) {
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    await pool.query('CREATE TABLE IF NOT EXISTS tile_table_state (id integer PRIMARY KEY, state jsonb NOT NULL)');
    // A single writer owns all rooms in this first release, including across processes.
    const lease = await pool.connect();
    const lock = await lease.query('SELECT pg_try_advisory_lock(743221) AS acquired');
    if (!lock.rows[0].acquired) { lease.release(); await pool.end(); throw new Error('Another game server already owns this database.'); }
    return {
      async load() { const result = await pool.query('SELECT state FROM tile_table_state WHERE id=1'); return result.rows[0]?.state ?? {}; },
      async save(rooms) { await pool.query('INSERT INTO tile_table_state(id,state) VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET state=excluded.state', [JSON.stringify(rooms)]); },
      async close() { await lease.query('SELECT pg_advisory_unlock(743221)'); lease.release(); await pool.end(); },
    };
  }
  const path = resolve(process.env.DATA_FILE ?? 'data/rooms.json');
  await mkdir(dirname(path), { recursive: true });
  return {
    async load() { try { return JSON.parse(await readFile(path, 'utf8')) as Rooms; } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {}; throw e; } },
    async save(rooms) { await writeFile(`${path}.tmp`, JSON.stringify(rooms), { mode: 0o600 }); await rename(`${path}.tmp`, path); },
    async close() {},
  };
}
