/**
 * How Kvell keeps the one door in SQLite, wherever that SQLite is: a file on one computer
 * (windows/store.ts) or a Kvell on Cloudflare (cloudflare/worker.ts). It holds what the door holds: the
 * records, list by list, its history, and the rest of its state (memoryDoor's `state()`). After every
 * change only what is new or different is written, in one transaction, so what is kept is always a
 * whole save, never half of one (DESK-2, CLOUD-2).
 *
 * keptIn(sql) -> { read(), write(door, beside), recall(key), remember(key, value), note(problem) }, where `sql` is
 * { all(query, ...values) -> rows, run(query, ...values), transaction(fn) }: `transaction` runs `fn`
 * all or nothing, and throws when it can't. Plain TypeScript with only type imports (erased).
 *
 * A location removed takes its history with it (ACCESS-48): when a center the last write kept is gone, the
 * entries kept at it are dropped in the same transaction, as the door dropped them.
 *
 * Erasing a person's details (HIST-27, DESK-8, CLOUD-583): the entries the door rewrote are written over in place
 * (their rows and pieces), and once that is saved `sql.compact()`, when the place has one, takes the old bytes out of
 * the file itself (Windows: the file is vacuumed and its journal emptied; Cloudflare has none, and says so).
 *
 * A center moved over (its state holds `access`, docs/engineering/access-door.md) keeps the access record a row an
 * entry (the `access` table, made only there), only ever added to but when a person is erased (an entry then keeps its
 * place, without their name), and an empty list in its place in the state; and a state without `access` is never written over one with it, which would open the center as before.
 *
 * That state is kept under a name of its own, `state over`, and the old name is left with words that aren't JSON
 * (docs/engineering/access-move.md, "Going back to an older version of Kvell"): an older Kvell, which would drop `access` and write
 * the rest back, can't read it, says so, and writes nothing. The save that moves a center over reads `access` back before it is done.
 *
 * Once two teachers were joined as one person (the state holds `joined`, docs/engineering/access-one-person.md) it moves again in the
 * same way, to `state joined`, with those words under both older names: a Kvell that knows `access` and not `joined` would drop who
 * has several jobs. A state without `joined` is never written over one with it, and the first save with it reads it back.
 *
 * A history entry or the state can outgrow what one SQLite value may hold on Cloudflare (2 MB): one
 * longer than PIECE is kept in pieces (the `pieces` table), and its own row says so (CLOUD-2).
 */
import type { Door, DoorState, HistoryEntry, Problem, Row, Sql } from 'kvell/door';

export const PIECE = 400000; // characters: at most 1.2 MB of UTF-8 each, under Cloudflare's 2 MB a value
const IN_PIECES = '@pieces';
/** Where the state is kept, where it is once a center is moved over, and where once anyone there has several jobs; and what is left in the older places then. */
const STATE = 'state';
const STATE_OVER = 'state over';
const STATE_JOINED = 'state joined';
const NEWER = 'Moved over to People and access. This needs a newer Kvell.';
/** HIST-10: at most this many problems a person an hour are kept, as KvellAnswers.LOGS_PER_HOUR. */
export const PROBLEMS_PER_HOUR = 50;
/** HIST-10: how long a kept problem stays in the file. */
export const SUPPORT_DAYS = 30;
const SHAPE = [
    'CREATE TABLE IF NOT EXISTS records (list TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (list, id))',
    'CREATE TABLE IF NOT EXISTS changes (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, data TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS kept (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
    'CREATE TABLE IF NOT EXISTS pieces (owner TEXT NOT NULL, n INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (owner, n))'
];
const ACCESS_SHAPE = 'CREATE TABLE IF NOT EXISTS access (seq INTEGER PRIMARY KEY, data TEXT NOT NULL)';
const UPSERT = 'INSERT INTO records (list, id, data) VALUES (?, ?, ?) ON CONFLICT (list, id) DO UPDATE SET data = excluded.data';
const DROP = 'DELETE FROM records WHERE list = ? AND id = ?';
const ADD_CHANGE = 'INSERT INTO changes (seq, id, data) VALUES (?, ?, ?)';
const KEEP = 'INSERT INTO kept (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value';

/** `text` cut into pieces of at most PIECE characters, never between the two halves of one letter. */
function cut(text: string): string[] {
    const out: string[] = [];
    for (let at = 0; at < text.length; ) {
        let end = Math.min(at + PIECE, text.length);
        const code = text.charCodeAt(end - 1);
        if (end < text.length && code >= 0xd800 && code <= 0xdbff) end -= 1;
        out.push(text.slice(at, end));
        at = end;
    }
    return out;
}

/** The access record in a state, when it is a list (kept a row an entry); null when it is anything else, kept as it is. */
function accessRecordOf(state: DoorState | null): unknown[] | null {
    const record = (state?.access as { record?: unknown } | null | undefined)?.record;
    return Array.isArray(record) ? record : null;
}
/** `state` with `record` as its access record. */
const withRecord = (state: DoorState, record: unknown[]): DoorState => ({ ...state, access: { ...(state.access as object), record } });

/** What is kept, as the door takes it. */
export interface Kept {
    records: Record<string, Row[]>;
    history: HistoryEntry[];
    state: DoorState | null;
}

export function keptIn(sql: Sql) {
    for (const statement of SHAPE) sql.run(statement);

    /** What goes in a row for `text`, kept under `owner`: the text itself, or the mark that it is in pieces. */
    function stored(owner: string, text: string): string {
        sql.run('DELETE FROM pieces WHERE owner = ?', owner);
        if (text.length <= PIECE) return text;
        cut(text).forEach((piece, n) => sql.run('INSERT INTO pieces (owner, n, data) VALUES (?, ?, ?)', owner, n, piece));
        return IN_PIECES;
    }
    // SQLite gives back what it was given: `data`, `value` and `list` are text, `seq` a whole number (casts below, where the code counts on it).
    const whole = (owner: string, text: string): string => (text === IN_PIECES ? sql.all('SELECT data FROM pieces WHERE owner = ? ORDER BY n', owner).map((r) => r.data).join('') : text);
    let written = new Map<string, string>(); // JSON [list, id] -> the JSON last written
    let changesWritten = 0;
    let accessKept: boolean | null = null; // whether the state kept holds `access`; null until it is known
    let joinedKept: boolean | null = null; // whether it holds `joined`, likewise
    let accessWritten = 0; // how many entries of the access record are kept
    let lastSeq = 0; // the seq of the last entry kept (entries of a removed location leave gaps)

    /** What was remembered under `key`: anything JSON holds, as whatever remembered it wrote it. */
    const recall = (key: string): unknown => {
        const row = sql.all('SELECT value FROM kept WHERE key = ?', key)[0];
        return row ? JSON.parse(whole(`kept ${key}`, row.value as string)) : null;
    };
    /** `value` put under `key`, inside a save. */
    const put = (key: string, value: unknown) => sql.run(KEEP, key, stored(`kept ${key}`, JSON.stringify(value)));
    /** `value` kept under `key` in a save of its own: with its pieces, or not at all. */
    const remember = (key: string, value: unknown): void => sql.transaction(() => put(key, value));

    /** The state as it is kept: its access record apart. */
    const stateKept = () => (recall(STATE_JOINED) ?? recall(STATE_OVER) ?? recall(STATE)) as DoorState | null; // what write() put there

    /** The state kept, with its access record put back, and how many entries of that are kept a row each. */
    function wholeState(): { state: DoorState | null; entries: number } {
        const state = stateKept();
        const held = accessRecordOf(state);
        if (!state || !held) return { state, entries: 0 };
        sql.run(ACCESS_SHAPE);
        const rows = sql.all('SELECT seq, data FROM access ORDER BY seq');
        return { state: withRecord(state, [...held, ...rows.map((r) => JSON.parse(whole(`access ${r.seq}`, r.data as string)) as unknown)]), entries: rows.length };
    }

    function readState(): DoorState | null {
        const { state, entries } = wholeState();
        accessKept = state?.access !== undefined;
        joinedKept = state?.joined !== undefined;
        accessWritten = entries;
        return state;
    }

    /** `state` kept: its access record's new entries a row each, the rest whole; `erased`, the entries a person's name was taken out of too, where they are. */
    function keepState(state: DoorState, erased: boolean): void {
        const record = accessRecordOf(state);
        if (record) {
            sql.run(ACCESS_SHAPE);
            for (const { seq, data } of erased ? sql.all('SELECT seq, data FROM access ORDER BY seq') : []) {
                const entry = JSON.stringify(record[Number(seq) - 1]);
                if (whole(`access ${seq}`, data as string) !== entry) sql.run('UPDATE access SET data = ? WHERE seq = ?', stored(`access ${seq}`, entry), seq);
            }
            for (let i = accessWritten; i < record.length; i++) sql.run('INSERT INTO access (seq, data) VALUES (?, ?)', i + 1, stored(`access ${i + 1}`, JSON.stringify(record[i])));
        }
        const older = state.joined !== undefined ? [STATE, STATE_OVER] : state.access !== undefined ? [STATE] : [];
        put([STATE, STATE_OVER, STATE_JOINED][older.length], record ? withRecord(state, []) : state);
        for (const name of older) sql.run(KEEP, name, stored(`kept ${name}`, NEWER));
        // The save that moves a center over, and the one that first joins two teachers: what was kept is what was made, or nothing is.
        const isAsMade = (part: 'access' | 'joined') => JSON.stringify(wholeState().state?.[part]) === JSON.stringify(state[part]);
        if (state.access !== undefined && !accessKept && !isAsMade('access')) throw new Error('Who has access was not kept as it was made.');
        if (state.joined !== undefined && !joinedKept && !isAsMade('joined')) throw new Error('Who has several jobs was not kept as it was made.');
    }

    /** Everything kept, as the door takes it: { records, history, state }. */
    function read(): Kept {
        const records: Record<string, Row[]> = {};
        written = new Map();
        for (const row of sql.all('SELECT list, id, data FROM records ORDER BY rowid')) {
            (records[row.list as string] ??= []).push(JSON.parse(row.data as string) as unknown as Row); // a cast: only this keeper writes the column, one record's text
            written.set(JSON.stringify([row.list, row.id]), row.data as string);
        }
        const rows = sql.all('SELECT seq, data FROM changes ORDER BY seq');
        const history = rows.map((r) => JSON.parse(whole(`change ${r.seq}`, r.data as string)) as unknown as HistoryEntry); // a cast: only this keeper writes the column, one change's text
        changesWritten = history.length;
        lastSeq = rows.length ? Number(rows.at(-1)!.seq) : 0; // the last row is there: rows.length was checked
        // DESK-8: a clean-up the file couldn't finish last time is tried again now.
        compactPending = recall('compactPending') === true;
        if (compactPending) compact();
        return { records, history, state: readState() };
    }

    /** ACCESS-48: the kept entries at `location` dropped, with their pieces; how many. */
    function dropHistoryAt(location: string): number {
        // CASE keeps json_extract off the pieces marker, which isn't JSON, whatever order SQLite evaluates in.
        const plain = sql.all("SELECT seq FROM changes WHERE CASE WHEN data = ? THEN NULL ELSE json_extract(data, '$.location') END = ?", IN_PIECES, location);
        const pieced = sql.all('SELECT seq FROM changes WHERE data = ?', IN_PIECES).filter((r) => (JSON.parse(whole(`change ${r.seq}`, IN_PIECES)) as unknown as HistoryEntry).location === location); // a cast: a change this keeper wrote
        for (const { seq } of [...plain, ...pieced]) {
            sql.run('DELETE FROM pieces WHERE owner = ?', `change ${seq}`);
            sql.run('DELETE FROM changes WHERE seq = ?', seq);
        }
        return plain.length + pieced.length;
    }

    /** What the door holds now that isn't kept yet, and each of `beside` under its key, written all at once or not at all. */
    function write(door: Door, beside: Record<string, unknown> = {}): void {
        let rewrittenNow = false;
        let markedNow = false;
        const now = new Map();
        let added: HistoryEntry[] = [];
        let dropped = 0;
        const state = door.state();
        if (accessKept === null || joinedKept === null) {
            const kept = stateKept();
            accessKept = kept?.access !== undefined;
            joinedKept = kept?.joined !== undefined;
        }
        if (accessKept && state.access === undefined) throw new Error('What was given to keep has lost who has access.');
        if (joinedKept && state.joined === undefined) throw new Error('What was given to keep has lost who has several jobs.');
        for (const [list, rows] of Object.entries(door.records)) {
            for (const r of rows) now.set(JSON.stringify([list, r.Id]), JSON.stringify(r));
        }
        sql.transaction(() => {
            for (const [key, data] of now) {
                if (written.get(key) === data) continue;
                const [list, id] = JSON.parse(key) as unknown as [string, string]; // a cast: the key is JSON.stringify([list, id]) from above
                sql.run(UPSERT, list, id, data);
            }
            for (const key of written.keys()) {
                if (now.has(key)) continue;
                const [list, id] = JSON.parse(key) as unknown as [string, string]; // a cast: the key is JSON.stringify([list, id]) from when it was written
                sql.run(DROP, list, id);
                if (list === 'centers') dropped += dropHistoryAt(id); // ACCESS-48: as the door dropped them
            }
            // Only the entries not kept yet (a door that can give them alone, as the keeper in Rust, isn't
            // asked for all of them).
            const from = changesWritten - dropped;
            added = door.historySince ? door.historySince(from) : door.history.slice(from);
            added.forEach((entry, j) => sql.run(ADD_CHANGE, lastSeq + j + 1, entry.id, stored(`change ${lastSeq + j + 1}`, JSON.stringify(entry))));
            // HIST-27: entries an erasure rewrote are written over where they are kept; a new entry above is
            // already the rewritten one when both happen in one change.
            const rewrittenList = door.rewrittenEntries?.() ?? [];
            rewrittenNow = rewrittenList.length > 0;
            for (const entry of rewrittenList) {
                const row = sql.all('SELECT seq FROM changes WHERE id = ?', entry.id)[0];
                if (row) sql.run('UPDATE changes SET data = ? WHERE seq = ?', stored(`change ${row.seq}`, JSON.stringify(entry)), row.seq);
            }
            keepState(state, added.some((e) => e.group === 'erase'));
            for (const [key, value] of Object.entries(beside)) put(key, value);
            // DESK-8: the mark "still to clean" goes in with the erasure itself, so a sudden stop between the save
            // and the clean-up is cleaned at the next open.
            if (sql.compact && !compactPending && (added.some((e) => e.group === 'erase') || rewrittenNow)) {
                put('compactPending', true);
                markedNow = true;
            }
        });
        if (markedNow) compactPending = true;
        const erased = added.some((e) => e.group === 'erase') || rewrittenNow;
        door.keptRewritten?.();
        written = now;
        accessKept = state.access !== undefined;
        joinedKept = state.joined !== undefined;
        accessWritten = accessRecordOf(state)?.length ?? accessWritten;
        changesWritten += added.length - dropped;
        lastSeq += added.length;
        // DESK-8: what the erasure replaced is taken out of the file itself. The change is saved either way: a
        // place that can't compact leaves the old bytes where its storage keeps them, and says so (its protocol).
        if (erased || compactPending) compact();
    }

    /**
     * DESK-8: the file compacted. When it can't be (another program has the file open) the change stays saved, the
     * work is remembered in the file and done again at the next write and the next open, and `unfinished()` says so
     * until it is. A place with no way to compact (Cloudflare) has nothing to finish.
     */
    let compactPending = false;
    function compact() {
        if (!sql.compact) return;
        try {
            sql.compact();
            if (compactPending) {
                compactPending = false;
                remember('compactPending', false);
            }
        } catch {
            if (!compactPending) {
                compactPending = true;
                try {
                    remember('compactPending', true);
                } catch {
                    // still held in memory, and said
                }
            }
        }
    }

    /**
     * HIST-10 (D233): a problem kept for support under its code (host.ts's `keep`: { code, at, by, doing,
     * detail }, fixed words only), in a table of its own that nothing reads back into the door; at most
     * PROBLEMS_PER_HOUR a person an hour, none older than SUPPORT_DAYS.
     */
    let supportMade = false;
    function note({ code, at, by, doing, detail }: Problem): void {
        if (!supportMade) sql.run('CREATE TABLE IF NOT EXISTS support (code TEXT NOT NULL, at TEXT NOT NULL, by TEXT, doing TEXT NOT NULL, detail TEXT NOT NULL)');
        supportMade = true;
        const hourAgo = new Date(Date.parse(at) - 3600000).toISOString();
        const lately = sql.all('SELECT COUNT(*) AS n FROM support WHERE by IS ? AND at >= ?', by ?? null, hourAgo)[0];
        if (Number(lately?.n ?? 0) >= PROBLEMS_PER_HOUR) return;
        sql.run('INSERT INTO support (code, at, by, doing, detail) VALUES (?, ?, ?, ?, ?)', code, at, by ?? null, doing, detail);
        // HIST-10: what is older than 30 days goes when another is written.
        sql.run('DELETE FROM support WHERE at < ?', new Date(Date.parse(at) - SUPPORT_DAYS * 86400000).toISOString());
    }

    return { read, write, recall, remember, note, unfinished: () => compactPending };
}
