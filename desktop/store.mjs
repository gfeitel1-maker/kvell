/**
 * Where Kvell on one computer keeps everything (D141): one SQLite file, in the person's own folder
 * (DESK-4). It holds what the one door holds: the records, list by list, its history, and the rest of
 * its state (memoryDoor's `state()`). After every change the server writes what is new or different,
 * in one transaction, before it answers (DESK-2), so the file is always a whole save, never half of one.
 *
 * openStore(file) -> { read(), write(door), close() }
 */
import { DatabaseSync } from 'node:sqlite';

const SHAPE = `
CREATE TABLE IF NOT EXISTS records (list TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (list, id));
CREATE TABLE IF NOT EXISTS changes (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS kept (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

export function openStore(file) {
    const db = new DatabaseSync(file);
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;');
    db.exec(SHAPE);
    const upsert = db.prepare('INSERT INTO records (list, id, data) VALUES (?, ?, ?) ON CONFLICT (list, id) DO UPDATE SET data = excluded.data');
    const drop = db.prepare('DELETE FROM records WHERE list = ? AND id = ?');
    const addChange = db.prepare('INSERT INTO changes (seq, id, data) VALUES (?, ?, ?)');
    const keep = db.prepare('INSERT INTO kept (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value');

    let written = new Map(); // JSON [list, id] -> the JSON last written
    let changesWritten = 0;

    /** Everything kept, as the door takes it: { records, history, state }. */
    function read() {
        const records = {};
        written = new Map();
        for (const row of db.prepare('SELECT list, id, data FROM records ORDER BY rowid').all()) {
            (records[row.list] ??= []).push(JSON.parse(row.data));
            written.set(JSON.stringify([row.list, row.id]), row.data);
        }
        const history = db.prepare('SELECT data FROM changes ORDER BY seq').all().map((r) => JSON.parse(r.data));
        changesWritten = history.length;
        const state = db.prepare("SELECT value FROM kept WHERE key = 'state'").get();
        return { records, history, state: state ? JSON.parse(state.value) : null };
    }

    /** What the door holds now that the file doesn't, written all at once or not at all. */
    function write(door) {
        const now = new Map();
        for (const [list, rows] of Object.entries(door.records)) {
            for (const r of rows) now.set(JSON.stringify([list, r.Id]), JSON.stringify(r));
        }
        db.exec('BEGIN IMMEDIATE');
        try {
            for (const [key, data] of now) {
                if (written.get(key) === data) continue;
                const [list, id] = JSON.parse(key);
                upsert.run(list, id, data);
            }
            for (const key of written.keys()) {
                if (now.has(key)) continue;
                const [list, id] = JSON.parse(key);
                drop.run(list, id);
            }
            for (let i = changesWritten; i < door.history.length; i++) addChange.run(i + 1, door.history[i].id, JSON.stringify(door.history[i]));
            keep.run('state', JSON.stringify(door.state()));
            db.exec('COMMIT');
            db.exec('PRAGMA wal_checkpoint(PASSIVE)'); // into kvell.db itself, not only its journal
        } catch (e) {
            if (db.isTransaction) db.exec('ROLLBACK');
            throw e;
        }
        written = now;
        changesWritten = door.history.length;
    }

    return { read, write, close: () => db.close() };
}
