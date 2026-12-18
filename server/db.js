/**
 * The server's saved state, in one SQLite file (server/data/pirate.db, or DATA_DIR): Node's own SQLite, so there is
 * nothing to install. It replaces the JSON files the server used to rewrite whole on every save.
 *
 *   profiles (token, data, updated)   each captain, one row: written on its own whenever the captain is saved, so a
 *                                     departure, an extraction or an order is on disk at once and touches nothing else
 *   docs (name, data, updated)        the few things kept whole: accounts, the shared world, the Tally, early-access
 *                                     signups
 *
 * The file is in WAL mode, so a crash mid-write loses at most that write, never the file. Writes made inside tx() go
 * in as one transaction: all of them or none.
 *
 * On first start in a folder that still has the old JSON files (profiles.json, accounts.json, world.json, tally.json,
 * signups.json), they are read in and renamed <name>.imported, so nothing is lost and nothing is read twice.
 *
 * backup(file) writes a consistent copy of the whole database while the server runs (VACUUM INTO).
 */
import fs from 'node:fs';
import path from 'node:path';

// Node's SQLite still calls itself experimental and says so on stderr as it loads; that one warning is expected here.
const emitWarning = process.emitWarning;
process.emitWarning = function (w, ...rest) {
  if (/SQLite/i.test(typeof w === 'string' ? w : w?.message || '')) return;
  return emitWarning.call(this, w, ...rest);
};
const { DatabaseSync } = await import('node:sqlite');
process.emitWarning = emitWarning;

export const DOCS = ['accounts', 'world', 'tally', 'signups'];

export class Db {
  /** file: the database's path (':memory:' for tests). */
  constructor(file) {
    this.file = file;
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS profiles (token TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS docs (name TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL);
    `);
    this.putRow = this.db.prepare('INSERT INTO profiles (token, data, updated) VALUES (?, ?, ?) ON CONFLICT(token) DO UPDATE SET data = excluded.data, updated = excluded.updated');
    this.dropRow = this.db.prepare('DELETE FROM profiles WHERE token = ?');
    this.putDocRow = this.db.prepare('INSERT INTO docs (name, data, updated) VALUES (?, ?, ?) ON CONFLICT(name) DO UPDATE SET data = excluded.data, updated = excluded.updated');
    this.getDocRow = this.db.prepare('SELECT data FROM docs WHERE name = ?');
    this.depth = 0;
  }

  /** Every captain, as { token: profile }. */
  profiles() {
    const out = {};
    for (const r of this.db.prepare('SELECT token, data FROM profiles').all()) out[r.token] = JSON.parse(r.data);
    return out;
  }

  /** One captain saved (or, with null, deleted). */
  putProfile(token, profile) {
    if (profile == null) this.dropRow.run(token);
    else this.putRow.run(token, JSON.stringify(profile), Date.now());
  }

  /** A document kept whole, or fallback if there is none. */
  doc(name, fallback) {
    const r = this.getDocRow.get(name);
    return r ? JSON.parse(r.data) : fallback;
  }

  putDoc(name, value) { this.putDocRow.run(name, JSON.stringify(value), Date.now()); }

  /** Run fn with every write in it as one transaction. Nested calls join the outer one. */
  tx(fn) {
    if (this.depth) { this.depth++; try { return fn(); } finally { this.depth--; } }
    this.depth = 1;
    this.db.exec('BEGIN');
    try { const r = fn(); this.db.exec('COMMIT'); return r; }
    catch (e) { this.db.exec('ROLLBACK'); throw e; }
    finally { this.depth = 0; }
  }

  /**
   * Bring in the JSON files of a folder the server ran in before it had a database, once: only into an empty
   * database, and each file is renamed <name>.imported afterward. Returns what was brought in.
   */
  importJson(dir) {
    const empty = !this.db.prepare('SELECT 1 FROM profiles LIMIT 1').get() && !this.db.prepare('SELECT 1 FROM docs LIMIT 1').get();
    if (!empty) return [];
    const read = (name) => { try { return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')); } catch { return undefined; } };
    const done = [];
    this.tx(() => {
      const profiles = read('profiles.json');
      if (profiles && typeof profiles === 'object') { for (const [t, p] of Object.entries(profiles)) this.putProfile(t, p); done.push('profiles.json'); }
      for (const name of DOCS) {
        const v = read(name + '.json');
        if (v !== undefined) { this.putDoc(name, v); done.push(name + '.json'); }
      }
    });
    for (const f of done) fs.renameSync(path.join(dir, f), path.join(dir, f + '.imported'));
    return done;
  }

  /** A consistent copy of the whole database, written to file (which must not exist yet). */
  backup(file) {
    this.db.prepare('VACUUM INTO ?').run(file);
  }

  close() { this.db.close(); }
}

/**
 * Keep a daily copy in dir/backups (pirate-YYYY-MM-DD.db), the newest `keep` of them. Returns the file written, or null
 * if today's is already there.
 */
export function dailyBackup(db, dir, keep = 14, now = new Date()) {
  const folder = path.join(dir, 'backups');
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `pirate-${now.toISOString().slice(0, 10)}.db`);
  if (fs.existsSync(file)) return null;
  db.backup(file);
  const old = fs.readdirSync(folder).filter((f) => /^pirate-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
  for (const f of old.slice(0, Math.max(0, old.length - keep))) fs.rmSync(path.join(folder, f));
  return file;
}
