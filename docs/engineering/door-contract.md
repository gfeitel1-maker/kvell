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
| Rust, WebAssembly | `core/door/kvellDoor.wasm` through `core/door/rustDoor.ts` | Cloudflare (`cloudflare/place.ts`) | `core/door/rustDoor.test.mjs` | yes |
| JavaScript | `core/door/memoryDoor.js` | Windows (`windows/server.ts`), the preview, screen tests | `scripts/memoryDoor.test.js` | no (DATA-47, D177) |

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
- `problem`: a failure the door can't explain, taken back whole and said with a support code (HIST-10,
  D233): on Salesforce by `KvellDoor`, on one computer and on Cloudflare by `core/door/host.ts` around
  memoryDoor and the Rust keeper, which throw it (kept in the file, or as a line in the Worker's log).
- All or nothing: a refused change leaves every record, and the history, as it was (HIST-2, HIST-6),
  including records an earlier step of it made or removed (cases "HIST-2 a record made by a change that
  is then refused is not kept" and "HIST-2 CLOUD-7 records removed ... all come back").
- Undo: only by the admin who made the change, once, never over a newer change, never of an Undo, of a
  sent message, of opening a file or of adding a location (HIST-8, FILE-5).

## Who may, in a center moved over

A center whose door's state holds `access` asks another question for who may do what, and has two more calls:
[access at the door](access-door.md), with its own table, `KvellAccessDoorCases.json`. No center has been moved over yet.
There two teachers in different departments may be one person: [one person with several jobs](access-one-person.md), two more calls, in the
same table. What such a person's departments are told of each other, by a load, a look and a refused save, is in
[when another job takes someone](access-taken.md). Salesforce's door has none of it yet.

## The shared table

`core/door/cases/staticresources/KvellDoorCases.json`: base records, two admins, 198 cases and 40 field
cases; its `about` explains the case format (`earlier`, `seen`, `gone`, `also`, `answer`, `counts`,
`madeAt`, `$last`, `$first`, `$<n>`, `$made.<ref>`), and cases may also give `fields`: the values
records must then hold, by list and id (an id may be `$made.<ref>`), and `set`: fields of the base
records changed before the case, list by list and id by id (a null takes the field away; T23). The center's last ID
number (DATA-63) is not a record: the table gives `last` and `alsoLast` (what it is at the start with one or two
locations), a case may give `startLast` (the last before it) and `last` (what it is after), and a create-center step
may carry `idLast` (a Kvell file's last). Keepers hold it as `idLast` in the door's state (Salesforce: the one
`Kvell_Id_Series__c` record), the file reads it as the list `idLast` (`{ Last__c }`). Since T13 a case may also say:

- an Undo among the `earlier` changes (`{ by, change: { undo: '$<n>' } }`), so Undo of a change that
  isn't the latest, Undo twice and Undo of an Undo are cases;
- a Send, earlier or as the change (`{ send: [message ids], label }`): memoryDoor's and the Rust
  keeper's `send`, `KvellController.sendMessages` on Salesforce, its refusal read as the door's;
- `history`: the whole history after the case, oldest first, each entry holding the keys given
  (`label`, `area`, `action`, `by` (the admin's first name), `undoes` (`'$<n>'`, or null), and
  `records`, each `{ op, name }`);
- `overseers`: the admins who hold Kvell Overseer (none unless given), for `whoOpens`;
- `seen: 'same'`: the records read in the very second the last earlier change saved them (HIST-3);
- `empty`: no records at all, not even the center;
- `keepers`: what one keeper (`memoryDoor`, `rust` for both Rust runners, `salesforce`) must answer
  instead, with `why`. Used only where the keepers differ on purpose (four cases: the field limits
  memoryDoor doesn't keep, DATA-47, D177; the same-second rule, below; and the two removals, whose words
  Salesforce gives as its permission refusal, ACCESS-3, D288).

A new case needs its Apex method in `KvellDoorCasesTest.cls` and the count there raised. A behaviour
that every keeper must share gets a case here, not only a test in one keeper.

What the format still doesn't say, so it is tested in each keeper's own tests or between memoryDoor and
Rust only:

- A history entry's `before` and `after` values, its time and its location: the format pins the entry's
  words, who made it, what it undoes and each record's op and name, not the values each keeper writes.
- A Send by email, and its answer's `results`: how a message goes is each place's own (Salesforce's
  email, the Windows program's, Cloudflare's "can't send email yet"), so the cases send copied messages
  and pin what the message and the history then hold.
- `whoOpens` with `add` or `remove`, which name a person by Salesforce's user id; the table's admins
  are `u1` and `u2`, which the Apex runner doesn't turn into users' ids.

## Differences meant to be there

- Field limits (types, lengths, picklists, numbers): every keeper but memoryDoor refuses what Salesforce
  would (DATA-47, D177, `core/door/fields.json`); every keeper refuses the validation rules of times and
  ratios (DATA-62, D234); required fields, unique keys and Salesforce's other validation rules only
  Salesforce refuses for now (`docs/data.md`, "Field limits"). So the Windows program saves some values
  Salesforce and Cloudflare refuse, and Cloudflare some that Salesforce refuses.
- Numbers and text: the Rust keeper reads a JSON number as JavaScript does and writes it into text as
  JavaScript does; a lone half of a UTF-16 pair is stored as U+FFFD; a failed call takes back the clock's
  second (CLOUD-7, `core/door/rustDoor.ts`).
- Time: Salesforce uses real seconds; memoryDoor and Rust use a clock that moves one second a change.
  The Apex runner compares messages with their time taken out. So the records read in the very second
  another admin saved them (`seen: 'same'`) are refused on Salesforce and let through by memoryDoor and
  Rust, as HIST-3 now says: they answer one call at a time, so a read in that second always came after
  the save and saw it, where Salesforce can't tell which came first (case "HIST-3 another admin's save in
  the second the records were read counts as after it", with `keepers`). The admin's own save in that
  second refuses nothing on any keeper.
- An absence with only one of its two times (R39) can be held only by the door on one computer or in
  the cloud (HIST-4); Kvell's screens and Salesforce never save one.
- The teacher form on Cloudflare (`core/engine/door/src/form.rs`): the location's clock, off until turned
  on, saved as a history entry no admin can undo.
- A duplicate link refused by Salesforce's unique key is taken as done (DATA-8).

## Differences closed by T15 (D232, D233, D234)

Each matches Salesforce now, with shared cases where the format can say it:

- Removing a teacher or a room: every keeper refuses it (ACCESS-3, D232). Windows and the cloud say "Teachers
  and rooms can't be removed. Make them inactive instead." (D288: they have no Salesforce to name); Salesforce
  says its no-access words, as Kvell Admin has no right to delete, held as that keeper's own answer in the cases
  "ACCESS-3 D232 D288 removing a teacher ..." and "... a room ...".
- Undo of a change that added a teacher or a room: every keeper refuses it, with nothing undone, in the same
  words ("Adding a teacher can't be undone. Make them inactive instead.", "Adding a room can't be undone. Make
  it inactive instead.", "Adding teachers or rooms can't be undone. Make them inactive instead."; HIST-8, D288;
  three cases, `KvellDoor.undo`, `memoryDoor` and `undo.rs`).
- Support codes: on one computer and on Cloudflare a problem is answered as Salesforce's door answers one,
  "Something went wrong, and nothing was saved. Please try again. For support: K7Q-4MX.", by
  `core/door/host.ts` (HIST-10, D233; tested in `core/door/__tests__/host.test.js`, `windows/server.test.mjs`
  and `cloudflare/cloud.test.mjs`, as the cases can't make a keeper fail).
- Salesforce's validation rules of times and ratios (a time off the 5-minute marks, an end not after its
  start, a ratio under 1): every keeper refuses them in their own words (DATA-62, D234; `SALESFORCE_REFUSES`
  in memoryDoor, held to the objects' rule files, and `core/engine/door/src/validation.rs`; three cases).
  Salesforce's other validation rules and required fields are still Salesforce's alone (above).
- A location removed takes its history on every keeper, as ACCESS-48 says (case "ACCESS-48 a removed
  location's history goes with it, and nothing of another's"); `core/door/kept.ts` drops the kept entries
  in the same write.
- HIST-3's same-second rule: kept as a difference, now said in HIST-3 (above, under Time).

## Erasing a person's details (T24, D282, D291)

One more change form, `{ erase: <teacher id>, name: <the name typed>, seen, location }` (and `jobs`, of someone with several: [access-one-person.md](access-one-person.md), "Erasing them"), every keeper answers alike
(cases "HIST-25 ..." to "HIST-30 ..." and the two "DATA-67" number cases, which also use `absent`: text no record, history
entry or support line holds after the case, ignoring letter case). The load answer carries `canErase` (an overseer).
The refusal words (all ending "Nothing was erased."), what is taken out and where, and the "Former teacher" name are the
same in `memoryDoor.js`, `core/engine/door/src/erase.rs` and `KvellErase.cls`: the person's own records by field name and
by the teacher each names now (HIST-26); other text only in the fields listed per record (HIST-30), the history's values
read as values, never as stored text, and another teacher's own fields never (HIST-27); names whole, with the longer
names of others shielded and a name the same as another's not looked for (`takeOut`, `lookFor`, HIST-30); addresses whole
and mobiles of 7 digits or more, never one another teacher has or had (HIST-32); any quick look only ever too wide
(HIST-33). `core/door/compare/eraseFuzz.mjs` holds memoryDoor (and, with `KVELL_FUZZ_RUST=1`, the keeper in Rust) to
this over seeded made-up centers, and over someone with two jobs or three (DATA-82, `--jobs`). A Kvell file may carry `Erased__c`
(FILE-22); a plain change never sets it (DATA-67); the connector (`KvellApi`) refuses erasing (API-501).

- Differences meant to be there: Salesforce refuses an erasure whose history, other text or rows would not fit
  one transaction's limits ("This person has too much history for Kvell to erase in one go. Nothing was erased.",
  HIST-31); the others have no such limit. `KvellErase.cls` is the one class that writes past the overseer's own
  permissions, and its only way in that checks the overseer is `erase`; its other (`keepErased`) only marks and
  empties teachers a Kvell file has just made.
- Storage: `core/door/kept.ts` rewrites the entries the keeper reports as rewritten (`rewrittenEntries()` and
  `keptRewritten()` on memoryDoor and rustDoor), then asks the place to compact (`sql.compact`): the Windows file is
  vacuumed and its journal emptied, with `secure_delete` on (DESK-8); Cloudflare turns `secure_delete` on where its
  database allows and cannot compact (CLOUD-583).
- Not alike on purpose: where the Rust keeper checks a file's fields (DATA-47), it skips the details of an erased
  person, which it throws away; Rust tests a letter or number by Rust's own `is_alphanumeric`, JavaScript's by Unicode's
  letter and number classes, which differ for some combining marks and symbols (the twin run and the cases never reach
  them).

## Differences found that no statement mentions (open)

None open. The one found by T15, Undo of adding a teacher or a room, is closed by D288 (below).
