/**
 * Where Kvell on one computer keeps everything (D141): one SQLite file, in the person's own folder
 * (DESK-4), kept as core/door/kept.ts keeps the door anywhere. After every change the server writes what
 * is new or different, in one transaction, before it answers (DESK-2), so the file is always a whole
 * save, never half of one.
 *
 * openStore(file) -> { read(), write(door), note(problem), close() }: `note` keeps a problem for support under
 * its code (HIST-10, D233), in the same file.
 */
import { DatabaseSync } from 'node:sqlite';
import type { StatementSync } from 'node:sqlite';
import { keptIn } from '../core/door/kept.ts';

export function openStore(file: string) {
    const db = new DatabaseSync(file);
    // secure_delete: what is deleted or written over in a page is zeroed there, not left (DESK-8).
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA secure_delete = ON;');
    const statements = new Map<string, StatementSync>();
    const prepared = (query: string) => {
        if (!statements.has(query)) statements.set(query, db.prepare(query));
        return statements.get(query)!; // set just above when it was not there
    };
    const kept = keptIn({
        all: (query, ...values) => prepared(query).all(...values),
        run: (query, ...values) => prepared(query).run(...values),
        transaction(fn) {
            db.exec('BEGIN IMMEDIATE');
            try {
                fn();
                db.exec('COMMIT');
            } catch (e) {
                if (db.isTransaction) db.exec('ROLLBACK');
                throw e;
            }
            db.exec('PRAGMA wal_checkpoint(PASSIVE)'); // into kvell.db itself, not only its journal
        },
        // DESK-8: after an erasure the file is rebuilt without its free pages and the journal emptied, so no old
        // bytes of the person's details stay in either.
        compact() {
            db.exec('VACUUM');
            // A checkpoint another program's open read holds back is not an error to SQLite, but is to us: the journal still holds old bytes.
            const done = db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
            if (done?.busy) throw new Error('The journal could not be emptied.');
        }
    });
    return { read: kept.read, write: kept.write, note: kept.note, unfinished: kept.unfinished, close: () => db.close() };
}
