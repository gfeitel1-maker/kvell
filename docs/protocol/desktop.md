# DESK: Kvell on one computer

Part of [Kvell's protocol](README.md). Kvell without Salesforce (D141): one admin's computer keeps the
center in one file, and Kvell's own screens run in that computer's browser, unchanged. The first step
toward the Windows program; sign-in for several people, email and other backends come later.

Where it lives: `windows/`. `server.mjs` starts Kvell on this computer and opens the browser;
`host.js` answers each call the screens make to Salesforce (`kvellSalesforceApp`'s imports) through
the one door in plain JavaScript (`core/door/memoryDoor.js`), so the rules and the door are the same
as everywhere; `store.mjs` keeps it all in SQLite, as `kept.js` keeps the door in any SQLite (Kvell on Cloudflare too). `apex.js` and `rollup.config.mjs` build the screens
with those calls sent to this computer instead. Build with `npm run windows:build`, start with
`npm run windows`. Its own tests run with `node --test windows/server.test.mjs` (the file needs Node itself) and with Jest.

| ID | Statement | Status |
| --- | --- | --- |
| DESK-1 | Kvell on one computer MUST be reached only from that computer: it MUST listen on the computer's own address only, MUST answer only a request sent to that address by name, and MUST answer a call only from the page it opened, which holds a key made new each time it starts, kept nowhere else but in the page's own link, written to `running.json` in Kvell's folder so it can be opened again, readable only by the person running Kvell: on macOS and Linux by its mode 0600; on Windows, where Node ignores that mode, by sitting in that person's own Local AppData folder (DESK-4), which other people on the computer can't read. | in force |
| DESK-2 | A change MUST be written to the file before Kvell says it is saved, all of it or none of it; when it can't be written Kvell MUST say so in plain words, and MUST hold only what the file holds. | in force |
| DESK-3 | Closed and opened again, Kvell MUST hold everything as it was: the records, the history, what can be undone, and the next ids, which are never used twice. Its time MUST go on from the computer's clock, never back before the last change saved. | in force |
| DESK-4 | The file MUST be kept in the person's own folder for programs' data (on Windows, Local AppData), never in the program's own folder, so a new copy of the program keeps it. | in force |
| DESK-5 | Kvell on one computer MUST NOT send email: an email message MUST be marked failed, saying how to send it instead (choose Copy, send it another way, mark it as sent); a copied one is marked sent, as anywhere else. | in force |
| DESK-6 | Every call Kvell's screens make to Salesforce MUST be answered here, by name, in the same shape and with the same refusals as Salesforce's own answer, so the screens run here unchanged; a call by any other name MUST be refused. | in force |
| DESK-7 | Kvell on Windows MUST be one program that opens with a double-click, with nothing else to install, and MUST open its page in the computer's own browser; started again while it runs, it MUST open that page again, not start a second Kvell. | planned |
| DESK-8 | On one computer, an erasure (HIST-25) MUST be written to the file as one transaction like any change (DESK-2), rewriting the kept records and the history's entries in place, and then MUST remove what it erased from the file itself: the file keeps deleted bytes secure (`secure_delete`), the freed pages are overwritten and the file compacted (`VACUUM`), and the journal (`kvell.db-wal`) emptied (`wal_checkpoint(TRUNCATE)`), so the person's details are no longer in either file. The person's details are erased in Kvell at once, when the transaction is saved; the old bytes left in the file are cleared as soon as they can be. When another program has the file open so that the clearing can't finish, the erasure is still saved, and the answer MUST say plainly that the file's old copy of their details isn't cleared yet and why, never that the file is clear; Kvell MUST try again at the next save and the next time it opens until it is done. Kvell says what it can't reach (copies of the file already made, backups of the computer). | in force |
