# The door: one record contract, three keepers

Every part of Kvell saves records through "the door": one change in, one answer out, all or nothing.
There are three implementations of it ("keepers"), and one shared table of cases they all must answer
alike. This page is the contract in one place, so a new deployment can start from it and the table
instead of reading three keepers' code. The behaviour itself is specified by the protocol statements
it cites (`docs/protocol/history.md`, `records.md`, `actions.md`, `access.md`, `file.md`, `cloud.md`,
`desktop.md`); where this page and a statement differ, the statement wins and this page is fixed.

## Who keeps records where

| Keeper | Code | Runs | Plays the shared cases | Plays the field cases |
| --- | --- | --- | --- | --- |
| Apex | `salesforce/force-app/main/default/classes/KvellDoor.cls` | Salesforce | `KvellDoorCasesTest.cls`, one method per case | yes |
| Rust, native | `core/engine/door` | (tests) | `core/engine/door/tests/cases.rs` (`PENDING` empty and held at 0) | yes |
| Rust, WebAssembly | `core/door/kvellDoor.wasm` through `core/door/rustDoor.js` | Cloudflare (`cloudflare/place.js`) | `core/door/rustDoor.test.mjs` | yes |
| JavaScript | `core/door/memoryDoor.js` | Windows (`windows/server.mjs`), the preview, screen tests | `scripts/memoryDoor.test.js` | no (DATA-47, D177) |

`salesforce/doorCases.test.js` fails in seconds if a case has no Apex method. Every runner also checks
that a refused change leaves no history entry (HIST-6). Beyond the table, memoryDoor and the Rust keeper
are compared byte for byte on recorded sequences (`core/engine/door/tests/saved.rs`) and on random
ones (`core/door/compare/twin.mjs`); Salesforce is not part of those two.

## A change

```
{ label, area?, action?, group?, seen, location?, words?, steps: [step, ...] }   or   { undo: entryId, location?, words? }
```

- `seen`: when the records were read. A record saved after it is never written over, and a cover is
  never placed over a change since (HIST-3, HIST-4, HIST-16). Unreadable: "That didn't go through.
  Please reload the page and try again."
- `location`: the location the change happens at; what it makes belongs there (HIST-21, HIST-22).
- `group` starting `file:`: opening a Kvell file (FILE-5), which may hold only `fill` steps and the
  location's own creation, and can't be undone.
- No steps: "There was nothing to save." A step the door doesn't know: "That change couldn't be made.
  Nothing was saved." (No statement words these two; the shared table pins them.)

Steps:

| op | Fields | Statements |
| --- | --- | --- |
| `create` | `o` (object), `fields`, `ref?` (later steps name the new record as `@ref`) | HIST-1, DATA-6, DATA-8 |
| `update` | `o`, `id`, `fields`, `name` (for the answer's words) | HIST-3, DATA-6 |
| `delete` | `o`, `id`, `name`; takes what hangs off the record (a special day's rooms, a program's days) | ACT-68, ACT-75, ROOMS-47, HIST-5 |
| `cover` | `teacherId`, `roomId` or `programId` (one, never both or neither), `date`, `start`, `end`, `standsInFor?` | ACT-7, ACT-76, HIST-4, HIST-19 |
| `links` | `kind` (such as `roomAgeGroups`), `parent`, `wanted` (the links become exactly these), `name` | HIST-5 |
| `fill` | a Kvell file's records for one list | FILE-5 |
| `whoOpens` | who may open a location kept to the people chosen | ACCESS-42 to ACCESS-47 |
| `removeLocation` | an empty location, alone in its change | ACCESS-48 |

A cover is made only by a `cover` step, never as a plain record (HIST-19). Records that aren't there:

- a step making or changing a record to point at one removed since: refused, "That was removed by
  someone else. Nothing was saved." (ACT-7);
- a step changing or removing a record that was itself removed since: `changed`, "Field trip was
  removed by someone else. Nothing was saved." (HIST-3);
- a step naming a record that is nowhere, or at another location: refused, "That belongs to another
  location. Nothing was saved." (HIST-21).

## The answer

```
{ ok: true, entryId, ids, said?, touched? }        or        { ok: false, kind: 'refused' | 'changed' | 'problem', message, code? }
```

- `changed`: someone else saved since `seen`; the words say what changed (and, where the door knows,
  who and when), and end "Nothing was saved."
- `refused`: the change can't be made as it is; plain words, never a code.
- `problem`: a failure the door can't explain; on Salesforce it carries a support code (HIST-10). The
  other keepers don't answer this kind (see the open differences below).
- All or nothing: a refused change leaves every record, and the history, as it was (HIST-2, HIST-6),
  including records an earlier step of it made or removed (cases "HIST-2 a record made by a change that
  is then refused is not kept" and "HIST-2 CLOUD-7 records removed ... all come back").
- Undo: only by the admin who made the change, once, never over a newer change, never of an Undo, of a
  sent message, of opening a file or of adding a location (HIST-8, FILE-5).

## The shared table

`core/door/cases/staticresources/KvellDoorCases.json`: base records, two admins, the cases and the field
cases; its `about` explains the case format (`earlier`, `seen`, `gone`, `also`, `answer`, `counts`,
`madeAt`, `$last`, `$first`, `$<n>`, `$made.<ref>`), and cases may also give `fields`: the values
records must then hold, by list and id. A new case needs its Apex method in
`KvellDoorCasesTest.cls` and the count there raised. A behaviour that every keeper must share gets a
case here, not only a test in one keeper.

What the format can't say yet, so these are tested in each keeper's own tests or between memoryDoor and
Rust only: Undo inside `earlier` changes (Undo twice, Undo of an Undo); what a history entry holds;
`fill`, `whoOpens`, `removeLocation` and sending; two saves in one second (HIST-3's same-second rule,
which each keeper's clock handles its own way); a case one keeper answers differently on purpose; an
empty org ("Please set up your center first").

## Differences meant to be there

- Field limits (types, lengths, picklists, numbers): every keeper but memoryDoor refuses what Salesforce
  would (DATA-47, D177, `core/door/fields.json`); required fields, unique keys and validation rules only
  Salesforce refuses for now (`docs/data.md`, "Field limits"). So the Windows program saves some values
  Salesforce and Cloudflare refuse.
- Numbers and text: the Rust keeper reads a JSON number as JavaScript does and writes it into text as
  JavaScript does; a lone half of a UTF-16 pair is stored as U+FFFD; a failed call takes back the clock's
  second (CLOUD-7, `core/door/rustDoor.js`).
- Time: Salesforce uses real seconds; memoryDoor and Rust use a clock that moves one second a change.
  The Apex runner compares messages with their time taken out.
- An absence with only one of its two times (R39) can be held only by the door on one computer or in
  the cloud (HIST-4); Kvell's screens and Salesforce never save one.
- The teacher form on Cloudflare (`core/engine/door/src/form.rs`): the location's clock, off until turned
  on, saved as a history entry no admin can undo.
- A duplicate link refused by Salesforce's unique key is taken as done (DATA-8).

## Differences found that no statement mentions (open)

These exist in the code today but no statement calls them intended. Each needs a decision, and then
either a statement or a change. None is changed here:

- Removing a teacher or a room: Salesforce refuses it (its permission set), memoryDoor and the Rust
  keeper allow it (ACCESS-3 says Kvell never removes them; no screen sends it).
- Support codes (HIST-10, "the door MUST"): only Salesforce gives one; on Cloudflare a failure in the
  keeper reaches the screen as "Something went wrong. Please try again." (`cloudflare/place.js`), and
  memoryDoor has none.
- memoryDoor saves a cover ending before it starts, a ratio of 0 or a time off the 5-minute marks; this
  is written only as "not modelled" in its own comment, not in the Windows part's statements (DESK).
