/**
 * How Kvell keeps the one door in SQLite, wherever that SQLite is: a file on one computer
 * (windows/store.mjs) or a Kvell on Cloudflare (cloudflare/worker.js). It holds what the door holds: the
 * records, list by list, its history, and the rest of its state (memoryDoor's `state()`). After every
 * change only what is new or different is written, in one transaction, so what is kept is always a
 * whole save, never half of one (DESK-2, CLOUD-2).
 *
 * keptIn(sql) -> { read(), write(door), recall(key), remember(key, value) }, where `sql` is
 * { all(query, ...values) -> rows, run(query, ...values), transaction(fn) }: `transaction` runs `fn`
 * all or nothing, and throws when it can't. Plain JavaScript, no imports.
 *
 * A history entry or the state can outgrow what one SQLite value may hold on Cloudflare (2 MB): one
 * longer than PIECE is kept in pieces (the `pieces` table), and its own row says so (CLOUD-2).
 */
export const PIECE = 400000; // characters: at most 1.2 MB of UTF-8 each, under Cloudflare's 2 MB a value
const IN_PIECES = '@pieces';
const SHAPE = [
    'CREATE TABLE IF NOT EXISTS records (list TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (list, id))',
    'CREATE TABLE IF NOT EXISTS changes (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, data TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS kept (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS pieces (owner TEXT NOT NULL, n INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (owner, n))'
];
const UPSERT = 'INSERT INTO records (list, id, data) VALUES (?, ?, ?) ON CONFLICT (list, id) DO UPDATE SET data = excluded.data';
const DROP = 'DELETE FROM records WHERE list = ? AND id = ?';
const ADD_CHANGE = 'INSERT INTO changes (seq, id, data) VALUES (?, ?, ?)';
const KEEP = 'INSERT INTO kept (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value';

/** `text` cut into pieces of at most PIECE characters, never between the two halves of one letter. */
function cut(text) {
    const out = [];
    for (let at = 0; at < text.length; ) {
        let end = Math.min(at + PIECE, text.length);
        const code = text.charCodeAt(end - 1);
        if (end < text.length && code >= 0xd800 && code <= 0xdbff) end -= 1;
        out.push(text.slice(at, end));
        at = end;
    }
    return out;
}

export function keptIn(sql) {
    for (const statement of SHAPE) sql.run(statement);

    /** What goes in a row for `text`, kept under `owner`: the text itself, or the mark that it is in pieces. */
    function stored(owner, text) {
        sql.run('DELETE FROM pieces WHERE owner = ?', owner);
        if (text.length <= PIECE) return text;
        cut(text).forEach((piece, n) => sql.run('INSERT INTO pieces (owner, n, data) VALUES (?, ?, ?)', owner, n, piece));
        return IN_PIECES;
    }
    const whole = (owner, text) => (text === IN_PIECES ? sql.all('SELECT data FROM pieces WHERE owner = ? ORDER BY n', owner).map((r) => r.data).join('') : text);
    let written = new Map(); // JSON [list, id] -> the JSON last written
    let changesWritten = 0;

    const recall = (key) => {
        const row = sql.all('SELECT value FROM kept WHERE key = ?', key)[0];
        return row ? JSON.parse(whole(`kept ${key}`, row.value)) : null;
    };
    const remember = (key, value) => sql.run(KEEP, key, stored(`kept ${key}`, JSON.stringify(value)));

    /** Everything kept, as the door takes it: { records, history, state }. */
    function read() {
        const records = {};
        written = new Map();
        for (const row of sql.all('SELECT list, id, data FROM records ORDER BY rowid')) {
            (records[row.list] ??= []).push(JSON.parse(row.data));
            written.set(JSON.stringify([row.list, row.id]), row.data);
        }
        const history = sql.all('SELECT seq, data FROM changes ORDER BY seq').map((r) => JSON.parse(whole(`change ${r.seq}`, r.data)));
        changesWritten = history.length;
        return { records, history, state: recall('state') };
    }

    /** What the door holds now that isn't kept yet, written all at once or not at all. */
    function write(door) {
        const now = new Map();
        let added = [];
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
            // Only the entries not kept yet (a door that can give them alone, as the keeper in Rust, isn't
            // asked for all of them).
            added = door.historySince ? door.historySince(changesWritten) : door.history.slice(changesWritten);
            added.forEach((entry, j) => sql.run(ADD_CHANGE, changesWritten + j + 1, entry.id, stored(`change ${changesWritten + j + 1}`, JSON.stringify(entry))));
            remember('state', door.state());
        });
        written = now;
        changesWritten += added.length;
    }

    return { read, write, recall, remember };
}
