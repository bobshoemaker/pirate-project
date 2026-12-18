import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Db, dailyBackup } from '../server/db.js';

test('the database brings in the old JSON saves once, and keeps the files as .imported', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pirate-db-'));
  try {
    await writeFile(join(dir, 'profiles.json'), JSON.stringify({ a: { name: 'Anne' }, b: { name: 'Bess' } }));
    await writeFile(join(dir, 'accounts.json'), JSON.stringify({ accounts: { x: { id: 'x' } }, sessions: {} }));
    await writeFile(join(dir, 'world.json'), JSON.stringify({ ports: [1, 2] }));
    const db = new Db(join(dir, 'pirate.db'));
    assert.deepEqual(db.importJson(dir).sort(), ['accounts.json', 'profiles.json', 'world.json']);
    assert.deepEqual(db.profiles(), { a: { name: 'Anne' }, b: { name: 'Bess' } });
    assert.deepEqual(db.doc('accounts').accounts.x, { id: 'x' });
    assert.equal(db.doc('tally', 'none'), 'none');
    assert.ok(existsSync(join(dir, 'profiles.json.imported')) && !existsSync(join(dir, 'profiles.json')));
    // a database with something in it never imports again
    await writeFile(join(dir, 'profiles.json'), JSON.stringify({ c: {} }));
    assert.deepEqual(db.importJson(dir), []);
    assert.equal(db.profiles().c, undefined);
    db.close();
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('captains are saved and deleted one at a time, and a failed transaction leaves nothing behind', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pirate-db-'));
  try {
    const db = new Db(join(dir, 'pirate.db'));
    db.putProfile('a', { name: 'Anne', gold: 5 });
    db.putProfile('b', { name: 'Bess' });
    db.putProfile('b', null);
    assert.deepEqual(db.profiles(), { a: { name: 'Anne', gold: 5 } });
    assert.throws(() => db.tx(() => { db.putProfile('c', {}); db.tx(() => db.putDoc('world', 1)); throw new Error('mid-write'); }));
    assert.equal(db.profiles().c, undefined);
    assert.equal(db.doc('world', null), null);
    db.tx(() => { db.putProfile('c', { name: 'Cal' }); db.putDoc('world', 2); });
    db.close();
    const again = new Db(join(dir, 'pirate.db'));
    assert.equal(again.profiles().c.name, 'Cal');
    assert.equal(again.doc('world'), 2);
    again.close();
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('a copy of the database is kept each day, and only the newest are kept', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pirate-db-'));
  try {
    const db = new Db(join(dir, 'pirate.db'));
    db.putProfile('a', { name: 'Anne' });
    const days = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];
    for (const d of days) assert.ok(dailyBackup(db, dir, 2, new Date(d + 'T12:00:00Z')));
    assert.equal(dailyBackup(db, dir, 2, new Date('2026-12-04T18:00:00Z')), null, 'one a day');
    assert.deepEqual((await readdir(join(dir, 'backups'))).sort(), ['pirate-2026-12-03.db', 'pirate-2026-12-04.db']);
    const copy = new Db(join(dir, 'backups', 'pirate-2026-12-04.db'));
    assert.equal(copy.profiles().a.name, 'Anne');
    copy.close(); db.close();
  } finally { await rm(dir, { recursive: true, force: true }); }
});
