# Kvell: engineering handoff

For a developer or AI tool new to Kvell, working from this repository alone. Everything here comes
from files in the repository, cited by repo-relative path. Where the repository points elsewhere (the
product spec and the full decision record are kept outside it), this page says so rather than guessing.

---

## 1. What Kvell is and isn't

**Kvell is teacher coverage for an early childhood center's admin team** (`README.md`, `CLAUDE.md`).
The admins plan which teacher is in which room when, see which rooms are under their staffing ratio
during the day, record absences, put cover in, and send teachers messages about changes.

- **Who uses it:** the admin team only. Not teachers and not the front desk (`docs/protocol/access.md`
  intro, D4). Nothing may depend on teachers having accounts with any particular vendor (D8). Teachers
  may send a time-off request through a public form with no sign-in, which ships turned off (D65,
  `docs/protocol/form.md`).
- **Coverage only.** No pay or HR records. Hours for payroll are an optional center setting (D199):
  worked out from the plan, in minutes, never typed in or kept, with no pay rates and no overtime
  judging (D122, R60 in `docs/rules.md`; ACCESS-6). Kvell is "a double check, never where pay is
  decided" (`docs/engineering/tickets.md`, T2).
- **Rooms are judged by ratio.** Each age group has a children-per-teacher ratio the center sets; a room
  needs its set child count divided by that ratio, rounded up (R6, R9).
- **Kvell never suggests, picks or ranks who should cover** (D23; rule 4 in `skills/README.md`). It lists
  everyone with plain facts, grouped by facts and alphabetical within each group (R14), or in name
  order (R41). The one ordering exception recorded is the whole-day stand-in: one person for the whole
  day first, and only when nobody can, one per shift (R40, D175).
- **Messages are drafted, never sent automatically** (R18); the admin reviews and sends them. **Not the
  official staffing record** (rule 8 in `skills/README.md`): it doesn't replace anyone counting the room.
- **Delivery model:** a Salesforce unmanaged package first, then a Windows program and a Cloudflare
  deployment on the center's own account; centers run it, it is not a subscription; no paid signing
  certificate (`CLAUDE.md`, D16 in `windows/skills/README.md`). Licence: PolyForm Noncommercial 1.0.0
  (`LICENSE.md`).

The builders' product spec and the full decision log are **not in this repository** (`README.md` points
to a separate project wiki). This repository holds the code, the protocol (what Kvell does, as testable
statements) and the rules' mapping to code and tests.

---

## 2. Architecture

One repository in four parts (D145, `MENU.md`):

| Part | Holds |
|---|---|
| `core/` | Everything that is the same everywhere: the screens (`core/screens/lwc/`, Lightning Web Components, 91 folders), the coverage rules in Rust (`core/engine/`), built as WebAssembly into `core/screens/staticresources/kvellRules.resource`; the one door and the host that answers the screens outside Salesforce (`core/door/`); the shared browser build (`core/build/`); TypeScript types read only by the checker (`core/types/`); the preview with made-up centers (`core/preview/`); the logo (`core/brand/`) |
| `salesforce/` | Kvell in a center's Salesforce org: objects, Apex, permission sets, email service and the time-off form (`salesforce/force-app/`), the AI connector (`salesforce/connect/`), the example-center loader (`salesforce/load-demo.mjs`) |
| `windows/` | Kvell on one computer: a Node server (`windows/server.ts`) that keeps the records in one SQLite file (`windows/store.ts`) and opens the screens in the browser; packed as `Kvell.exe` |
| `cloudflare/` | Kvell for several admins on the center's own Cloudflare account: a Worker front (`front.ts`), one Durable Object keeping the records (`place.ts`), Cloudflare Access sign-in (`signin.ts`). Separately, the trial site (`cloudflare/trial/`, D202): the preview, open to anyone with the link, keeping nothing |

Rules for every part (`MENU.md`): what is the same everywhere lives in `core/` once and is never copied
into a part; the coverage rules carry no part's code; the screens call Salesforce by its own names
(`@salesforce/apex/...`) and read its records in four known places (`kvellSalesforceApp`,
`kvellTimeOffPage`, `kvellRecords`, `kvellFile`); the other parts answer those same names themselves
(`core/build/screens.mjs`, `core/door/host.ts`), so the screens stay one copy.

```
Screens (core/screens/lwc, one copy for every part)
 |-- rules:   kvellRules (doorway) -> kvellEngine -> kvellRules.resource (core/engine/rules + wasm)
 '-- records: the Apex names (@salesforce/apex/KvellController...), answered by
       Salesforce:  KvellController (Apex) loads, KvellDoor (Apex) saves, into Salesforce objects
       Windows:     core/door/host.ts -> memoryDoor.js (JavaScript) -> SQLite file (kept.ts)
       Cloudflare:  core/door/host.ts -> rustDoor.ts over kvellDoor.wasm (core/engine/door)
                    -> Durable Object SQLite (kept.ts)
```

How a day gets on screen (`docs/data.md`, "From records to the rules"):

1. `KvellController.loadCenter(fromDate, toDate, locationId, firstDay)` (Apex) queries one location's
   records as the signed-in admin (user mode). Outside Salesforce, `core/door/host.ts` answers the same
   call from the door it holds.
2. `kvellRecords.toCenterData(records)` turns Salesforce-shaped records into the rules' input. It is the
   only code that knows object and field names; its writing half (`toRecordFields`) and `toDoorSteps`
   (the door's steps) are the only code that writes them.
3. `planDay(data, date)`, asked through `kvellRules`, works out the day.

Saving goes back through one module, `kvellSave` (plain TypeScript): the change is described in plain
words (`kvellChangeWords`), turned into door steps, sent to the door, the records read again, and the
messages the change calls for drafted. The adapter is Aura in Salesforce, REST in the connector
(`salesforce/connect/session.ts`), and the in-memory door in the preview and tests; on one computer
and on Cloudflare the same calls reach that part's door through `core/door/host.ts` (`docs/data.md`).

The module table in `README.md` ("How the code fits together") lists every main screen module and what it
does; read it before touching a screen.

---

## 3. Domain model

The objects as built in Salesforce are in `docs/data.md` (first table); the rules' input shape is
`docs/data.md`, "Rules input"; the same records as TypeScript types are in `core/types/kvell.d.ts`
(sections "the records", "the records as read" and "the doorway's answers").

| Record (rules' name / Salesforce object) | What it is |
|---|---|
| `center` / `Kvell_Center__c` | A **location** (D119): hours, open weekdays, time zone, the center's words (one JSON field), absence reasons, message channels, special days, cycle weeks and week marks, form settings. Every other record belongs to exactly one location (DATA-40) |
| `ageGroups` / `Kvell_Age_Group__c` | Children per teacher, and at nap time |
| `rooms` / `Kvell_Room__c` (+ `Kvell_Room_Age_Group__c`) | Display order, active, set child count, nap window, own hours (R24), one or more age groups (strictest wins, R9) |
| `teachers` / `Kvell_Teacher__c` | Role (lead, assistant, float, substitute, admin), qualified as lead, active, inactive from (R5), contact and preferred channel, and an ID number, one series for the center, made by Kvell or typed (`Employee_Number__c`, DATA-63 to DATA-66, D235, D280, T23) |
| `usualBlocks` / `Kvell_Usual_Block__c` | A teacher's usual schedule: kind (room, break, planning, onShift, available), weekday, times, effective dates, repeats (weekly or chosen dates), weeks of the cycle |
| `absences` / `Kvell_Absence__c` | Date, optional start and end (both blank = whole day), reason (private, shown only in Time off, D25) |
| `covers` / `Kvell_Cover__c` | A teacher placed in a room or a special program (exactly one) for a stretch; `standsInFor` for a whole-day stand-in (R38, R40) |
| `dayChanges` / `Kvell_Day_Change__c` | A break or planning time changed for one day (R43), or a person's hours set for one day in a shift switch (R46) |
| `meetings` / `Kvell_Meeting__c` | One record per person in a meeting, sharing a key; takes them out of their rooms (R44) |
| `center.specialDays` / `Kvell_Special_Day__c` (+ rooms) | Closes, opens late or closes early, whole center or chosen rooms; may repeat weekly (R2a, R23) |
| `programs`, `programDays` / `Kvell_Program__c`, `Kvell_Program_Day__c` | Special programs placed on dates; a program running that day is a place like a room (R27 to R33) |
| `overrides` / `Kvell_Override__c` (rooms marked fine) | The admin marking a room fine for a time on one date (R20 to R22) |
| `requests` / `Kvell_Request__c` | Time-off requests (from email, paste, upload, form, teacher email) |
| `messages`, `messageTemplates` / `Kvell_Message__c`, `Kvell_Message_Template__c` | Messages to teachers and the center's wording for them |
| `calendarEvents` / `Kvell_Calendar_Event__c` | School-calendar events a file added days for (never shown) |
| `dailyCounts` / `Kvell_Daily_Count__c` | Retired: never read (R26, D92); kept so nothing held is lost |
| `Kvell_Change__c`, `Kvell_Support_Log__c` | The change history and the support log (HIST) |

Key terms (`docs/rules.md`, "Shared words", D178; `core/engine/rules/src/lib.rs` doc comment):

- **Staff:** anyone placed; the code and records say "teacher".
- **Place:** a room, or a special program running that day.
- **Usual schedule:** repeating usual blocks; a **shift** is one stretch of a day, blocks joined where they meet (D174).
- **Need:** staff a place needs in each 5-minute slot; **under** is fewer present than the need.
- **Present:** placed by usual blocks or covers, minus absent and moved (R7). A teacher double-booked counts in neither room.
- Times are `"HH:MM"` on 5-minute marks in the center's wall-clock time; dates `"YYYY-MM-DD"`; weekdays 1 (Monday) to 7.

---

## 4. Engine responsibilities

**Where the rules live.** `core/engine/rules` (crate `kvell-rules`, no dependencies), with
`core/engine/wasm` (the WebAssembly adapter: plain exports, among them `kvell_hold`, `kvell_ask`, `kvell_release`,
`kvell_alloc`, `kvell_free`, no generated glue), built into `core/screens/staticresources/kvellRules.resource` by
`npm run rules:build`. Source files: `plan/` (the day: `mod.rs` the day's types and `analyse`,
`prepare.rs` the records narrowed to the date, `times.rs` hours and availability, `locate.rs` where each
teacher is, `judge.rs` each place judged and the answer written), `cover.rs` (cover options, stand-ins, who
could go in), `hours.rs` (R60), `requests.rs` (R47), `records.rs`, `dates.rs`, `early_childhood.rs`
(ratios, need, leads), plus value/JSON/sort/number/order foundations. The rules were first written in
JavaScript; step 2c of the Rust plan removed that copy (`core/engine/rules/src/lib.rs`).

**What they answer.** One question at a time, `ask(question, args, order)`; the list is
`scripts/coverCases/questions.js` (44 questions), among them `planDay` (every place's need, staffing,
shortfalls, every teacher's segments, problems), `coverOptions` and `coverRefusal`, the stand-in
questions (`standInOptions` and others), `couldGoIn`, `usualDay`, `usualHours`, `usualHoursOf` (everyone's at once, T8a), `requestChecks`,
`dayHours` and `compareNames`.

**Statelessness.** The rules work everything out afresh on each question; keeping answers is the
caller's job (`core/engine/rules/src/lib.rs`): `kvellRules` keeps a day's plan, a stretch's cover and
other shared answers per data set, frozen (ACT-15).

**How screens ask.** Only through `core/screens/lwc/kvellRules` (`CLAUDE.md`, `README.md`). It offers
a few large calls built from the questions (`planDay`, `coverFor`, `standInFor`, ...) and waits for
`rulesReady()` before the first draw. `kvellEngine` is the page side of the WebAssembly and is used only
by `kvellRules`. A refused cover is a value (`coverFor` answers `{ refused, options }`), never thrown to
a screen. The one thing the rules ask of the host is how names are ordered (`TextOrder`, R35),
answered by the page's `Intl.Collator`.

**Parity: identical answers on every part.** Every part ships the same `kvellRules.resource`, and CI
fails if it isn't byte-for-byte what `core/engine` builds. Records arrive loose (blank text, numbers as
text, lists as one text field, old repeats), checked and never trusted, so the engine reads them as
the JavaScript rules did and the answer is the same in every part (`core/engine/rules/src/lib.rs`,
D229 in `CLAUDE.md`). The **misshapen records** rule (`core/engine/rules/cases/README.md`): where the
JavaScript rules refused, Rust refuses (a `TypeError` stays a `TypeError`); where JavaScript answered
nonsense on records that can't happen, Rust may refuse or answer sensibly, each such place listed in
that README's "Deliberate differences" (summarised in section 11 below) and pinned by
`misshapenRecords.json` or a named test.

**How answers are pinned.**

- **Case files** (`core/engine/rules/cases/*.json`, 31 files): one question per case (`rules` it proves,
  `ask`, `with`, `answer` or `throws`; an `Error` or refusal's words exact, a `TypeError`'s words may differ), run by `core/engine/rules/tests/cases.rs`,
  `scripts/coverCases.test.js` (through the doorway) and `compare.mjs` (through the WebAssembly build).
  Recorded by `node scripts/coverCases/record.mjs` only for an intended change; review the printed list.
- **Random comparison** (`core/engine/compare/compare.mjs`, `centers.mjs`, `recorded.json`): 3,000
  random made-up centers (seeds 1, 2, 3 x 1,000), every question, answers held to fingerprints recorded
  while the JavaScript rules still existed. `--record --accept-changes` only for a deliberate change. A
  nightly workflow (`.github/workflows/compare-nightly.yml`) runs fresh seeds looking for a question
  that breaks the engine; it is not a required check.
- **Invariants** (`scripts/engineering/invariants.test.js`, T5): properties that must hold for any
  center, since two versions can agree on the same mistake. For R60: amounts are whole 5-minute steps
  and never negative; beyond never more than worked; time out never more than the usual day; a plain
  day equals the usual day; time off added never adds worked time; record order and ids change
  nothing; a break is lost only to a cover or a meeting, with its minutes and what took it (T4, D230).
  For R1: the same plan asked again or in another order; someone out all day is in no room. For R46:
  everyone's usual hours asked at once match each asked alone.
- **Deliberate-difference tests:** `core/engine/rules/tests/deliberate.rs` and unit tests named in the
  cases README.

Engine work follows D229 (`CLAUDE.md`): idiomatic Rust inside (distinct ids, exact minutes, enums for
states), JavaScript compatibility only at the edges; keep the parity tests, add rule-derived tests and
invariants, and measure before and after any speed change.

---

## 5. Platform boundaries

| | Salesforce | One computer (Windows) | Cloudflare |
|---|---|---|---|
| Level (`MENU.md`) | Full | Part | Part |
| Record keeping (the door) | `KvellDoor` (Apex) into Salesforce objects | The JavaScript keeper `core/door/memoryDoor.js` (run by `windows/server.ts`), written to the SQLite file `kvell.db` (`windows/store.ts`, `core/door/kept.ts`) before each change is answered | The Rust keeper `core/engine/door` as `core/door/kvellDoor.wasm` via `core/door/rustDoor.ts` (run by `cloudflare/place.ts`), in one Durable Object's SQLite (`core/door/kept.ts`). Cloudflare is the only part that runs the Rust keeper |
| Loading | `KvellController.loadCenter` | `core/door/host.ts` | `core/door/host.ts` |
| Sign-in | Salesforce's; Kvell Admin and Kvell Overseer permission sets | None: whoever uses the computer is the one admin; only that computer can reach it (DESK-1) | Cloudflare Access; overseers from the `KVELL_OVERSEERS` setting (CLOUD-1, CLOUD-4) |
| Several admins / private locations | Built | Not built | Built |
| Email to teachers | Salesforce email, within the org's daily limit | Not built (message marked failed, copy and send, DESK-5) | Not built (CLOUD-5) |
| Time-off form | Built, ships off | Not possible | Built, ships off |
| AI connector | Built (`salesforce/connect/`) | Not built | Not built |
| Kvell file save/open | Built | Built | Built |

Each part's sheet (`<part>/skills/README.md`) says what doesn't work there or hasn't been tried; read it
before touching the part.

**The door.** Every saved change goes through one door (rule 5 in `skills/README.md`; HIST in
`docs/protocol/history.md`): all or nothing, recorded in history in the same save (R16, D41), undone one
step at a time (R15), and never written over a change another admin made unseen (the `seen` check, D93).
The door answers `{ ok: true, entryId, ids, said?, touched? }` or
`{ ok: false, kind: 'refused' | 'changed' | 'problem', message, code? }` (`problem` with its support code everywhere: on Salesforce from the door, on one computer and on Cloudflare from
`core/door/host.ts`, HIST-10, D233).

**The door's contract** is written down in one place: `docs/engineering/door-contract.md` (who keeps
records where, the change and answer shapes, every step kind, what the shared table can't express
yet, the differences between keepers meant to be there, those T15 closed, and one found since that
awaits a decision). Where it and a protocol statement differ, the statement wins. Read it before
touching any keeper or adding a new place to keep records.

**The door's shared cases.** `core/door/cases/staticresources/KvellDoorCases.json` is one table of cases
every keeper answers: `KvellDoorCasesTest` in Apex (one `caseNN` method per case, 107 cases; count kept
equal, checked by `salesforce/doorCases.test.js`), `scripts/memoryDoor.test.js` in Jest, and
`core/engine/door/tests/cases.rs` in Rust (its pending list is empty and held at 0), plus
`core/door/rustDoor.test.mjs` through the WebAssembly build. The **twin run**
(`core/door/compare/twin.mjs`) gives memoryDoor and the Rust keeper the same random calls from fixed
seeds and requires the same answers, records, history and state (natively, and with `--wasm`). Rust
also keeps exactly what memoryDoor keeps (`core/engine/door/tests/saved*.json`, written by
`scripts/doorSaved.test.js`, checked by `saved.rs`), so a center kept by either opens in the other
(CLOUD-7). Salesforce is not part of the twin run or the saved-state comparison.

**The field contract** (`core/door/fields.json`, DATA-47, D177): every field a change may write through
the door, in Salesforce's field names, with type, length and allowed values. Held to the Salesforce
field files and to `kvellFile`'s `FIELD_LIMITS` by `core/door/__tests__/fields.test.js`; the door
cases' `fieldCases` hold each keeper to it. The in-memory door skips the field cases (D177), so the
Windows program saves some values Salesforce and Cloudflare refuse (`door-contract.md`). Lengths are
counted as Salesforce counts them (an emoji as two).

**Writes past the door** (no history) exist only on Salesforce and are listed in
`salesforce/skills/README.md`: link-key backfill, the demo loader, and the one-off location migrations.

---

## 6. Business rules

- **Coverage rules:** `docs/rules.md` maps each rule (R1 to R47, R60) to code and tests, with status;
  the full wording is in the spec outside the repo. It also lists every problem kind (`PROBLEM_KINDS`,
  kept equal to the code by `scripts/rules.test.js`).
- **Protocol:** `docs/protocol/README.md` and one file per area (ACCESS, ACT, SHOW, DATA, ROOMS, TEACH,
  LEAVE, SETUP, MSG, HIST, IMPORT, FILE, DESK, CLOUD, FORM, API; COVER is `docs/rules.md`). A statement
  is one MUST, MUST NOT or MAY with an ID (`ACCESS-3`), in force, planned or retired; IDs are never
  reused. **Every statement in force needs a test naming its ID** in its title or `describe` (in Apex, a
  comment above `@IsTest`); `scripts/protocol.test.js` fails the build otherwise, and on unknown IDs and
  skipped or focused tests. New or changed behaviour: `skills/change/add-protocol-statement`.

The rules a newcomer most needs:

- **Need by ratio** (R6, R9, R26): set child count / children per teacher, rounded up; the nap ratio in
  the room's nap window; mixed-age rooms take the strictest group; daily counts are never read. An
  unknown need shows "?" and hides "under" (`needUnknown`).
- **Present and under** (R7, R8): placed minus absent and moved; under is stretches with a shortfall.
  Ratios are checked during opening hours only (D49); each room may have its own hours (R24).
- **Closed days and special days** (R2, R2a, R23, R34): usual schedules on a closed day are not
  problems; covers on one are. Special days only narrow hours.
- **Problems, never silent drops:** double-booked counts nowhere; duplicates count once and are
  flagged; times off 5-minute marks are refused; incoming data is checked, not trusted.
- **Marked fine** (R20): the admin's override takes a room out of "under" for a time, counts unchanged.
  **Lead check** (R13a): off by default (D74), never for programs (R33). **Availability** (R37)
  places nobody and never ranks anyone.
- **Stand-ins** (R38, R40): for a whole-day absence, one person takes the day, or one per shift.
- **Hours for payroll** (R60, D199, D122): per person per day from the plan, counted in 5-minute slots
  so a minute counts once; no rates, no overtime. A **lost break** is a break taken in whole or part by
  a cover or a meeting; a break moved or skipped for the day isn't lost (T4, D230). Exports give exact
  times (`[h]:mm`), totals the exact sum of days, Kvell rounds nothing (T2). Two people with the same
  name are told apart by their ID number, a column on Hours and in every export; every teacher has
  one (T3, then T23; `docs/engineering/tickets.md`).
- **Privacy:** why someone is absent shows only in Time off (D25, rule 3 in `skills/README.md`).

---

## 7. Significant decisions and why

Only decisions the repository itself cites, with the reason as it states it. The full decision record
(`decisions.md`) is kept outside the repository, so many D-numbers appear here without their full text.

| ID | Decision | Reason as the repo states it |
|---|---|---|
| D4, D8 | Admin team only; nothing depends on teachers having vendor accounts | `docs/protocol/access.md` (scope) |
| D16 | No paid signing certificate; Windows may warn on first open | `windows/skills/README.md` (centers pay nothing) |
| D19 | Salesforce metadata checked locally as far as possible | Nothing to deploy to at the time (`docs/data.md`) |
| D23 | Never rank, recommend or pick who covers | A person decides (`skills/README.md` rule 4, `cover.rs`) |
| D25 | Absence reasons shown only in Time off, never in files' history or door messages | Private (`skills/README.md` rule 3) |
| D41, D93 | One door: all or nothing, history, Undo, never write over an unseen change | `docs/protocol/history.md` |
| D54 | Behaviour written as a numbered protocol, each statement tested | `docs/protocol/README.md` |
| D65, D88 | Teacher time-off form, public, shipped off; turning it on is the owner's or center's step | Public page, built security first (`docs/protocol/form.md`, `docs/SECURITY.md`) |
| D74, D135 | Lead check off by default, no setting for it | `docs/data.md`, `core/engine/rules/src/plan/` |
| D92 | Daily child counts retired; a day with fewer children is the admin's override | Ratio judged by set count only (`docs/rules.md`) |
| D106 | Special programs as places beside rooms, days as lookups | A program a day or cover names can't be deleted from under it (`docs/data.md`) |
| D119, D128 | A location is a center record; master-detail so sharing follows it; a person at two locations is two records, never linked | Salesforce itself decides who sees what (`docs/data.md`, DATA-40) |
| D122, D199 | Hours for payroll optional, minutes only, never kept | Never where pay is decided (`hours.rs`, `kvellHours.ts`) |
| D138 | The Kvell file: one location in one vendor-neutral file | Backup, and moving between Kvells (`docs/protocol/file.md`) |
| D141, D142 | Kvell on one computer; Kvell on Cloudflare | Kvell without Salesforce, single and shared (`docs/protocol/desktop.md`, `cloud.md`) |
| D145 | One repository, four parts | `MENU.md`; core once, parts hold only their own |
| D153, D154, D163 | Inactive from a date; availability; repeats weekly or chosen dates; every 2/3/4 weeks retired | "Rotating" staff are those who move between rooms, not schedules repeating every few weeks (`docs/rules.md`) |
| D164, D168 | Screen check; every check runs on GitHub, required before merge | The Mac runner was often unavailable (`ci.yml`); free for a public repository |
| D166, D167 | Engine in Rust, reaching screens as WebAssembly | Cited in `core/engine/Cargo.toml`, `ci.yml`; reasoning is in the external Rust plan |
| D174, D175 | Absence by shift; stand-in one person first, then one per shift | R39, R40 |
| D177 | Record keeper in Rust for Cloudflare, held to memoryDoor; field contract | Same calls, same answers, records open in either (`core/engine/door/src/lib.rs`) |
| D178 | Shared words (staff, place, need) | So rules carry to other kinds of program later |
| D187 | "Could go in" from 15 minutes of a gap | R41 (`cover.rs`) |
| D202 | Public trial site keeping nothing | `cloudflare/skills/README.md` |
| D229 | Engine idiomatic Rust inside, JavaScript compatibility at the edges | `CLAUDE.md` |
| D230 | Lost breaks to covers and meetings, named by what took them (T4); an optional employee number and a same-name warning on Hours (T3) | Export must say what happened to a break; two people with one name must be told apart |

Technical choices recorded for review (in `docs/data.md` and `docs/rules.md`): Time fields have no time
zone; words are one JSON field; rooms and teachers are deactivated, never deleted; a cover is removed and
re-added, never moved to another teacher; records sorted by id first so results don't depend on arrival
order. The engine keeps its own sort (`core/engine/rules/src/sort.rs`): stable, step for step as the
browsers' own sort for short lists, so even an inconsistent order gives the same list in every part,
and it never panics (the release build uses `panic = "abort"`).

---

## 8. Build and deploy

Commands (`package.json`):

| Command | Does |
|---|---|
| `npm run lint` | ESLint, then oxlint for the rules that read the types (`.oxlintrc.json`) |
| `npm run -s types` | TypeScript check of the screens and the connecting code (`skills/change/type-a-screen`) |
| `npm test` / `npx sfdx-lwc-jest -- --maxWorkers=2` | Jest, always with limited workers |
| `npm run rules:build` | `cargo build -j 2 -p kvell-engine-wasm --release --target wasm32-unknown-unknown --locked` in `core/engine`, copied to `core/screens/staticresources/kvellRules.resource`; commit it |
| `npm run door:build` | Same for `kvell-door-wasm`, copied to `core/door/kvellDoor.wasm`; commit it |
| `npm run preview:build` | The preview (`core/preview`), served on port 5310 (`python3 -m http.server 5310 --directory core/preview`, as `skills/design/visual-design/SKILL.md` says) |
| `npm run windows:build` / `windows`; `cloudflare:build` / `cloudflare:dev`; `trial:build` / `trial:dev` | Build and run Kvell on one computer, on Cloudflare locally (wrangler), and the trial site |
| `npm run build:all` | preview + windows + cloudflare |
| `npm run bench` | Engine benchmarks (section 12) |
| `npm run screens`, `npm run screens:accept` | Screen check, accept new pictures |
| `npm run kvell`, `npm run kvell:mcp` | The AI connector, command line or MCP |

Rust: run `cargo` from `core/engine` so the pinned toolchain (`rust-toolchain.toml`: 1.100.1, rustfmt,
clippy, wasm32 target) and the two-job limit (`.cargo/config.toml`) apply. Release profile is size-
optimised, LTO, one codegen unit, `panic = "abort"`, stripped (`core/engine/Cargo.toml`). Node is pinned
in `.nvmrc` (22.23.5); the recorders refuse any other Node, because name order depends on its ICU data
(`scripts/pinnedNode.js`; use `npx -y node@22.23.5 <script>` if needed).

**Salesforce:** `salesforce/skills/deploy-to-org` (package folders in `sfdx-project.json`:
`salesforce/force-app`, `core/screens`, `core/door/cases`; API 62.0). Always name the org
(`--target-org <alias>`); never the CLI default. Steps: log in; dry run
(`node salesforce/skills/deploy-to-org/deploy-copy.mjs deploy --target-org kvell --dry-run --test-level RunLocalTests --async`, which sends a fresh copy with the TypeScript screen as its `.js`; a center's own org adds `--other-org`; read
with `node salesforce/skills/deploy-to-org/deploy-copy.mjs report --job-id <id> --target-org kvell` at most every 5 minutes, the same tool also runs `resume`, `cancel` and `quick`; on a Node of another major version than `.nvmrc`'s it prints the `npx -y node@...` command to use); deploy;
run the Apex tests on their own; assign `Kvell_Admin` (and `Kvell_Overseer`); email address set up by a
person; link-key backfill; open the real screens; the time-off form only on the owner's yes. Older orgs
may first need `private-locations` or `add-locations`; `load-demo-center` fills an empty org. A pull
request changing anything Salesforce deploys needs the dry run result written on it (`CLAUDE.md`).

**Windows:** `windows/skills/build-windows-program` (Kvell.exe), `run-kvell-here`. **Cloudflare:**
`cloudflare/skills/put-kvell-on-cloudflare`, `run-kvell-cloud-here`, `put-trial-online`. **A center's
choices:** `skills/deliver/build-to-order`. **Merging, then putting main live on the builders' own
org, Cloudflare app and trial:** `skills/deliver/deploy-main`. **A change across parts:** `skills/change/update-every-part`.

**CI** (`.github/workflows/ci.yml`, required on a pull request's latest commit):

- *Lint, tests and build:* lint, types, Jest with coverage (`--maxWorkers=2`), Node tests for Windows,
  Cloudflare, the trial, connector hooks, browser tools and `same-code`, the benchmark with its ratio
  guard (`npm run -s bench`, T6), then `build:all`.
- *Rust engine:* `cargo fmt --check`, `clippy -D warnings` (native and wasm32), `cargo test --workspace`,
  the Wasm builds compared byte-for-byte with the committed `kvellRules.resource` and `kvellDoor.wasm`,
  `core/engine/wasm/engine.test.mjs`, `core/door/rustDoor.test.mjs`, `compare.mjs --seeds 1,2,3
  --centers 1000`, the twin run (native and `--wasm`).
- *Screen check:* on pinned `ubuntu-26.04` with a pinned Chrome for Testing; layout tests, then the
  pictures; a failed run keeps its pictures for a week.

The Salesforce dry run is not in CI; it is run against the org from a builder's machine. `.mac-checks`
lists most of the first two jobs' commands for trying them locally. Merge only when every check passed and an
independent review is done (`CLAUDE.md`).

---

## 9. Testing

- **Jest** (`sfdx-lwc-jest`, `jest.config.js`): screens, doorway, door, Salesforce metadata
  (`salesforce/metadata.test.js`), connector, skills and menu (`scripts/skills.test.js`), consistency
  of markup across screens (`scripts/consistency.test.js`). Always `--maxWorkers=2`. Rule tests ask
  through `core/preview/testRules.js`; shared test centers are `core/preview/testCenters.js`.
- **Protocol test** (`scripts/protocol.test.js`): every statement in force is named by a test (section 6).
- **Engine and door:** rule cases, the random comparison, invariants, the Wasm edge
  (`core/engine/wasm/engine.test.mjs`), door cases on every keeper, the twin run and saved-state
  parity, as in sections 4 and 5. `scripts/engineering/baseline.test.js` pins the review's payroll
  findings, each changed on purpose by its fix ticket.
- **Apex tests** run in the org on every deploy, not in CI. **Screen check** (`skills/test/screen-check`,
  D164): preview pictures at three main sizes compared with the approved ones in its `approved/` folder.
  **Morning test** (`skills/test/morning-test`): a timed, counted sick-call walkthrough of the preview.
- **Not checked automatically:** a page loading the rules over the network (a blank first page once
  passed every check), so after touching `kvellRules`, `kvellEngine` or `kvellSalesforceApp`, open the
  real screens in each part (`update-every-part` step 5). Deploy errors only an org can find need the
  dry run (`docs/data.md`).

---

## 10. Data migration and compatibility

Saved records outlive code, so the readers keep old shapes:

- **Retired repeats:** blocks saved as every 2, 3 or 4 weeks stay readable, labelled "(no longer
  used)", are written back unchanged and apply on no day (flagged `badRepeat`) (DATA-46, R36). A
  retired "First Date" is left out when an older Kvell file opens (FILE-11).
- **Text lists:** chosen dates (commas, semicolons, spaces or line breaks, split the same way by every
  part and Apex), skipped dates, weeks (`1,3`), week marks (`2026-12-14:2`), absence reasons (one per
  line) and channels (semicolons) are single text fields (DATA-25, DATA-42, DATA-50).
- **Blank as unset:** missing `active` means active; a blank child count needs nobody; blank room hours
  are the center's (`docs/rules.md`, R24); JavaScript's idea of "set" is kept, so the text `"0"` is set
  (`truthy` in `core/engine/rules/src/value.rs`). Windows' in-memory door still keeps `''` for a blank
  program count (D177, `docs/data.md`).
- **Retired data:** daily counts stay in Salesforce unread (DATA-26). An old request reason value reads
  as it came (DATA-28).
- **Kvell file format:** JSON with `"kvellFile": 1` (`VERSION = 1` in
  `core/screens/lwc/kvellFile/kvellFile.ts`); a shape an older Kvell couldn't read gets the next number,
  and a file from a newer Kvell is refused (FILE-4). New fields have been added compatibly: an older
  file without day changes, meetings, cycle weeks or other later fields opens with none or defaults
  (FILE-12 to FILE-20). A file opens as a new location through the door, checked whole first, resumable
  if stopped (FILE-4 to FILE-8).
- **Old orgs:** `salesforce/skills/add-locations` and `private-locations` migrate an org once.

**Adding a field** touches, as the repository shows (`skills/change/update-every-part` step 2 and the
DATA statements, for example DATA-51, DATA-52):

1. The Salesforce field (`salesforce/force-app/main/default/objects/`), the Kvell Admin permission set
   and `KvellController.loadCenter`'s query (`salesforce/metadata.test.js` checks it is queried).
2. `kvellRecords` (read in `toCenterData`, written in `toRecordFields` / `toDoorSteps`).
3. The field contract `core/door/fields.json`, `FIELD_LIMITS` / `SALESFORCE_RULES` in `kvellFile` and
   `docs/data.md`; door `fieldCases` where needed.
4. Every keeper: `KvellDoor` (Apex), `core/door/memoryDoor.js` and the Rust keeper (rebuilt with
   `npm run door:build`), with new cases in `KvellDoorCases.json` and matching Apex methods.
5. The Kvell file (a FILE statement: carried, and what an older file opens with); the rules input
   (`docs/data.md`, `core/types/kvell.d.ts`) and the Rust rules if they read it.
6. Example centers and demo loader (`core/preview/`, DATA-21) where they should hold it, and a DATA
   statement in `docs/protocol/records.md` with tests naming it.

---

## 11. Known limits and intentional technical debt

**The engineering pass** (`docs/engineering/tickets.md`, one ticket per pull request):

- T1 baseline; T2 exact minutes and exports that reconcile; T3 the optional employee number and a
  warning when two people share a name (replaced by T23: every teacher has an ID number); T4 lost breaks; T5 invariant tests; T6 the benchmark on every
  pull request, guarded by ratios; T7 the engine audit (`docs/engineering/rust-audit.md`) and its first
  typed step; T8 usual hours from one question and faster hours for payroll; T9 the day planner split
  into `core/engine/rules/src/plan/`; T10 the door's contract (`docs/engineering/door-contract.md`) and
  thirteen shared cases; T11 this page.
- **Paused after T11** (D231): `tickets.md`, "Paused 2026-12-20; what's next", lists the remaining
  tickets in order and the two waiting for a decision.
- **The typed engine is a plan, not done.** `rust-audit.md` sets out the next steps in order (typed
  times, usual blocks, absences, teachers and rooms, then a date-free part of preparing a day) and the
  traps where a typed version would change answers. Each is its own change behind the same checks.

**Remaining risks the tickets record (a selection; each ticket lists its own):**

- The benchmark runs in Jest's jsdom on Node; a center's browser differs by a constant factor (T1).
- Kvell's own spreadsheet reader reads an `[h]:mm` cell as a time of day, so a total past 24 hours would
  read back wrong; nothing reads the hours export back today (T2).
- Random centers never put a meeting over a break, so lost-break cases rest on hand-written tests;
  planning time taken by a duty is not counted as lost (T4).
- Invariant centers hold no special programs; prefixed ids keep their order, so id-sort dependence
  isn't caught; misshapen records are left to the random comparison (T5).
- The door: T15 closed the differences between keepers T10 and T13 found; one found since (Undo of adding a
  teacher or a room) awaits a decision, and a few behaviours still can't be written as shared cases (all
  listed in `door-contract.md`).
- The benchmark's guard catches a call growing slower than planning the same days, not planning a day
  itself growing slower (T6). A small note in the audit (Q12): the weeks field trims a few unusual space
  characters differently from the rest of the engine; unchanged, since changing it changes answers.

**Deliberate differences from the former JavaScript rules** (`core/engine/rules/cases/README.md`): a
list sent as text is refused with a `TypeError` (JavaScript went through it letter by letter); `toTime`
before midnight writes `"-1:55"`; a lone UTF-16 surrogate becomes U+FFFD; a `Date` object is given its
ISO text; a hole in a list becomes null and is refused; nesting deeper than 64 is refused. A repeat
named `"constructor"` was a JavaScript mistake; both now answer null.

**Other recorded limits:** each part's "What doesn't work here" (`<part>/skills/README.md`): the one
Windows program (DESK-7) isn't proven until it has run on Windows; the Cloudflare form has not been
tried on a real account; two admins at once on Cloudflare tested with made-up calls only; no production
Salesforce org or unmanaged package install tried. Not prevented at the data level: two daily counts for
one room and date, an age group linked twice (`docs/data.md`). R17 (removing an absence never removes a
cover) is "later (server)" (`docs/rules.md`).

---

## 12. Performance

`npm run -s bench` (`scripts/engineering/bench.js`, centers in `scripts/engineering/centers.js`) times
the rules on three made-up centers (6 rooms / 14 people, 30 / 95, 60 / 140; each December day 3 people
out), middle of three runs, cold (new data set) and warm (asked again). Run it on a quiet machine.
Results (`docs/engineering/benchmarks.md`, milliseconds, measured under Node 26 in Jest's page; the
repository pins Node 22 for the case files):

| Measure (large center, cold) | T1 baseline | After T8 |
|---|---|---|
| Hours for a 31-day pay period | 548 | about 215 |
| Every teacher's usual hours on a day | 237 | about 3.5 |

Small and medium centers, warm times and the day plan are in `benchmarks.md`. The rules' WebAssembly
was 434,757 bytes at T1 and is about 441,000 after T8. Peak memory of the whole benchmark run, Jest
included, is about 270 MB (`/usr/bin/time -l npm run -s bench`). GitHub runs the benchmark on every pull
request and fails it when a pay period's hours take more than 1.4 times planning the same 31 days, or
everyone's usual hours more than 10 times one usual day (T6).

---

## 13. Where to start

1. `README.md`, then `MENU.md` (the four parts and what a center can pick).
2. `CLAUDE.md` (project and code rules) and `skills/README.md` (rules every skill keeps).
3. `docs/protocol/README.md`, then the protocol file for the area you'll touch.
4. `docs/data.md` (records, field limits, records to rules) and `core/types/kvell.d.ts`.
5. `docs/rules.md` (rules, decisions while building, problem kinds).
6. `core/engine/rules/cases/README.md` and `core/engine/rules/src/lib.rs`, then
   `docs/engineering/tickets.md` and `docs/engineering/rust-audit.md` before engine work.
7. `docs/engineering/door-contract.md`, then `core/door/memoryDoor.js` header, `core/door/host.ts`,
   `core/door/fields.json`.
8. `.github/workflows/ci.yml` and `skills/change/update-every-part/SKILL.md` before your first pull request.
9. The sheet of the part you are touching (`<part>/skills/README.md`).
