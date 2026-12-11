/**
 * How Kvell keeps the one door in SQLite, wherever that SQLite is: a file on one computer
 * (desktop/store.mjs) or a Kvell on Cloudflare (cloud/worker.js). It holds what the door holds: the
 * records, list by list, its history, and the rest of its state (memoryDoor's `state()`). After every
 * change only what is new or different is written, in one transaction, so what is kept is always a
 * whole save, never half of one (DESK-2, CLOUD-2).
 *
 * keptIn(sql) -> { read(), write(door), recall(key), remember(key, value) }, where `sql` is
 * { all(query, ...values) -> rows, run(query, ...values), transaction(fn) }: `transaction` runs `fn`
 * all or nothing, and throws when it can't. Plain JavaScript, no imports.
 */
const SHAPE = [
    'CREATE TABLE IF NOT EXISTS records (list TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (list, id))',
    'CREATE TABLE IF NOT EXISTS changes (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, data TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS kept (key TEXT PRIMARY KEY, value TEXT NOT NULL)'
];
const UPSERT = 'INSERT INTO records (list, id, data) VALUES (?, ?, ?) ON CONFLICT (list, id) DO UPDATE SET data = excluded.data';
const DROP = 'DELETE FROM records WHERE list = ? AND id = ?';
const ADD_CHANGE = 'INSERT INTO changes (seq, id, data) VALUES (?, ?, ?)';
const KEEP = 'INSERT INTO kept (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value';

export function keptIn(sql) {
    for (const statement of SHAPE) sql.run(statement);
    let written = new Map(); // JSON [list, id] -> the JSON last written
    let changesWritten = 0;

    const recall = (key) => {
        const row = sql.all('SELECT value FROM kept WHERE key = ?', key)[0];
        return row ? JSON.parse(row.value) : null;
    };

    /** Everything kept, as the door takes it: { records, history, state }. */
    function read() {
        const records = {};
        written = new Map();
        for (const row of sql.all('SELECT list, id, data FROM records ORDER BY rowid')) {
            (records[row.list] ??= []).push(JSON.parse(row.data));
            written.set(JSON.stringify([row.list, row.id]), row.data);
        }
        const history = sql.all('SELECT data FROM changes ORDER BY seq').map((r) => JSON.parse(r.data));
        changesWritten = history.length;
        return { records, history, state: recall('state') };
    }

    /** What the door holds now that isn't kept yet, written all at once or not at all. */
    function write(door) {
        const now = new Map();
        for (const [list, rows] of Object.entries(door.records)) {
            for (const r of rows) now.set(JSON.stringify([list, r.Id]), JSON.stringify(r));
        }
        sql.transaction(() => {
            for (const [key, data] of now) {
                if (written.get(key) === data) continue;
                const [list, id] = JSON.parse(key);
                sql.run(UPSERT, list, id, data);
            }
            for (const key of written.keys()) {
                if (now.has(key)) continue;
                const [list, id] = JSON.parse(key);
                sql.run(DROP, list, id);
            }
            for (let i = changesWritten; i < door.history.length; i++) sql.run(ADD_CHANGE, i + 1, door.history[i].id, JSON.stringify(door.history[i]));
            sql.run(KEEP, 'state', JSON.stringify(door.state()));
        });
        written = now;
        changesWritten = door.history.length;
    }

    return { read, write, recall, remember: (key, value) => sql.run(KEEP, key, JSON.stringify(value)) };
}
