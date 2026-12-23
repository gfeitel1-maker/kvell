# The engineering pass: tickets

An engineering pass after the move of the coverage rules to Rust: first the rules worked in Rust, now
they should read as Rust. An outside review set the work out in seven phases. This file holds one
ticket per change, each merged as its own pull request. Each ticket records the issue, why it matters,
the decision, the files, the tests added, the regression results, the performance effect and the
risks that remain. A ticket is written before its work starts and filled in when it merges.

The review's numbers came from the reviewer's own machine. Every finding is reproduced here before
anything changes; what could not be reproduced is said.

Scope stays as it is: no new product features, Kvell stays coverage first and is never where pay is
decided, and the four parts, the design and the tokens stay unchanged.

## Phase 1. Baseline

### T1. Reproduce the review's findings and set a baseline

- **Issue:** the review reported a slow pay period of hours, slow first answers for usual hours, two
  people with the same name exported as identical rows, day rows that don't add up to the total, and a
  meeting over a break that isn't counted as a lost break.
- **Why it matters:** a fix needs a test that fails without it, and a speed-up needs a number to beat.
- **Decision:** each payroll finding is pinned as today's behaviour in
  `scripts/engineering/baseline.test.js`. The ticket that fixes one changes its test on purpose. The
  engine's speed is measured by `npm run -s bench` (`scripts/engineering/bench.js`), which isn't part
  of the test suite. Results are in [benchmarks.md](benchmarks.md).
- **Files:** `scripts/engineering/baseline.test.js`, `scripts/engineering/bench.js`, `package.json`
  (`bench`), this file, `benchmarks.md`.
- **Tests added:** three baseline tests (3.1, 3.2, 3.3 below). The benchmark is a measurement, not a test.
- **Regression results:** nothing in the product changes.
- **Performance effect:** none. This ticket sets the baseline.
- **Remaining risks:** the benchmark runs in Jest's page (jsdom on Node). A browser on a center's
  computer will differ by a constant factor. The cold and warm times, and how they grow with the
  center's size, are what the later tickets compare.

What was reproduced (2026-12-19, the development Mac, Node 26):

| Review finding | Reproduced? | What was found |
| --- | --- | --- |
| 2. 31 days of hours took 2.14 s on a 60-room, 140-person center | Yes in kind, not in size | 0.55 s cold on the large bench center (60 rooms, 140 people), 0.9 ms warm. Each date asks `dayHours` (R60), and `hours.rs` runs the whole day's plan **twice**: once as it stands, once with covers, absences and meetings removed to find the usual minutes. Each plan sets up the whole center again (`plan::prepare`). |
| 2. First usual-hours and availability work took 796 ms; cached, 6 ms | Yes in kind | 237 ms cold for every teacher's usual hours on one day (the shift switch's list), 0.3 ms warm. `usual_hours` sets up the whole center for **each teacher** (`prepare` per call), so it grows with teachers × center size. |
| 3.1 Two "Jordan Lee" rows that can't be told apart | Yes | The Days and Totals sheets carry only the name. Inside, the two are kept apart by id. |
| 3.2 7 h 05 m on three days: 7.08 × 3 = 21.24 against a total of 21.25 | Yes, exactly | Each cell is rounded to two places on its own (`asHours` in `kvellHours.js`). |
| 3.3 A meeting over the break: worked 395 → 425 minutes (example: 450 → 480), break 30 → 0, "break lost" No | Yes | `hours.rs` marks a break lost only when a cover sits on it (R10). A meeting over the break counts as worked time, and the break is not marked lost. |
| 1. JavaScript ways kept inside the engine | Yes (counted, not yet judged) | `value.rs` keeps a dynamic value read the JavaScript way, with string-keyed fields (`get("…")` 394 times in `rules/src`). Across `rules/src` and `door/src` together: 264 `.clone()` (164 + 100), 24 `.unwrap()` (17 + 7), 1 `.expect(` (door) and 1 `panic!` (rules). The rules' unwraps and its `panic!` are in test code. T7 audits them one by one. |
| 4. Large modules | Yes | `plan.rs` is 3,047 lines. The large screens are as the review lists them. |

## Phase 2. Employee identity and hours that reconcile

Two parts were questions, answered on 2026-12-19 (the project's decision record):

- A break is **lost** when a scheduled duty takes all or part of it: a cover (as before) or a meeting.
  The day says what took it and how many break minutes were taken. A break moved or skipped for the
  day isn't lost, and a day with no break scheduled has none to lose.
- An optional **employee number** on the teacher card, typed in by the center, has its own column in
  the export. Kvell shows no system ids and makes up no code of its own. When two people with hours
  share a name and either has no number, the Hours tab and the export say so by name.

### T2. Exact minutes inside; exports that reconcile; rounding written down

- **Issue:** 3.2. Each day was rounded to two places on its own, so 7 h 05 m on three days showed as
  7.08 each (21.24) against a total of 21.25.
- **Why it matters:** payroll checks that the days add up to the total. Before this change they
  could differ.
- **Decision:** minutes stay the only number inside (they already were). The spreadsheet now writes
  every time as a length of time, exact to the minute, formatted `[h]:mm`: a day reads 7:05 and a
  total past 24 hours reads 31:40. Every total is the exact sum of its days (with their breaks, where
  the center adds breaks to the totals), and Excel's own sum agrees. The .csv, for programs, gives whole minutes, with each heading saying so ("Worked
  (minutes)"). Both sheets carry a line saying times are exact and Kvell rounds nothing. Decimal hours
  were dropped rather than kept beside the exact times: two numbers for one time invite the rounding
  mismatch back. A center that wants decimal hours can get them in its spreadsheet (`=A2*24`). Kvell
  sets no payroll rounding policy (it is a double check, never where pay is decided). LEAVE-501 was
  read first and is changed with this ticket.
- **Files:** `core/screens/lwc/kvellHours/kvellHours.js` (`asTime`, `TIMES_NOTE`, `hoursCsv`),
  `core/screens/lwc/kvellSheets/kvellSheets.js` (a `{ minutes }` cell, style 3, number format 164
  `[h]:mm`), `docs/protocol/leave.md` (LEAVE-501), their tests, `scripts/engineering/baseline.test.js`
  (3.2 now pins the fix).
- **Tests added:** the days add up to the totals over a 31-day period of 7 h 05 m days, with time out
  and a lost break, in the sheet and in the .csv; a `{ minutes }` cell is written exact with the
  `[h]:mm` format; the existing LEAVE-501 tests expect exact times.
- **Regression results:** the Hours, Hours tab and Sheets tests pass locally (98 tests); the full suite
  runs on GitHub.
- **Performance effect:** none measurable (a cell is an object rather than a number).
- **Remaining risks:** Kvell's own spreadsheet reader reads an `[h]:mm` cell as a time of day, so a
  total past 24 hours would read back wrong. Nothing reads the hours export back today.
  A spreadsheet program other than Excel must understand the `[h]:mm` format.
  LibreOffice and Google Sheets do. Anyone who had built on the .csv's decimal hours will now see
  minutes. The feature is days old and its headings say so.

### T3. Two people with the same name

- **Issue:** 3.1. The hours export named each person only by name, so two "Jordan Lee" rows couldn't be
  told apart.
- **Why it matters:** payroll matches people by number, not by name. A wrong match pays the wrong
  person.
- **Decision:** as answered on 2026-12-19. A teacher may have an optional employee number
  (`Employee_Number__c`, text up to 40 characters, DATA-57). The center types it on the teacher's card,
  under Role, which asks for it while the center works out hours for payroll, or while the teacher
  already has one (TEACH-666). The Hours tab shows it in its own column while anyone has one. Both
  sheets and the .csv carry it beside the name. Where two people with hours share a name (letter case
  and spaces at either end aside) and either has no number, the Hours tab, both sheets and the .csv say
  so by name. Kvell shows no system ids and makes up no code of its own.
- **Files:** the new Salesforce field and its access in the Kvell Admin permission set, `KvellController`
  and `KvellFile` (read with the teacher), the field contract `core/door/fields.json` and the rebuilt
  `kvellDoor.wasm` (the record keeper of the Windows and Cloudflare parts), `kvellRecords`, `kvellFile`,
  `kvell.d.ts`, `kvellTeacherCard`, `kvellHours`, `kvellPayrollHours`, `docs/data.md`, DATA-57,
  TEACH-666, LEAVE-500, LEAVE-501, their tests, and `scripts/engineering/baseline.test.js` (3.1 now
  pins the fix).
- **Tests added:** DATA-57 read and written; a file with a number over 40 characters refused;
  TEACH-666 asked only while payroll hours are on or one is held, saved trimmed, cleared, too long
  refused; LEAVE-500 and LEAVE-501 numbers and the same-name warning in the sheets, the .csv and on
  the Hours tab, with none when everyone is told apart.
- **Regression results:** the Jest files touched pass locally (about 1,400 tests). The full suite,
  Rust, the screen check and the Salesforce dry run are on the pull request.
- **Performance effect:** none.
- **Remaining risks:** the spreadsheet import doesn't read an employee number column yet, so a center
  types numbers on each card. That would be a new import column, which is new product function. The
  numbers are not checked for being unique: payroll may share one between two jobs, and Kvell judges
  nothing about pay.
  A number with leading zeros (`00123`) is text in the spreadsheet, but a program that opens the .csv
  may drop the zeros; a payroll program reading it as text keeps them. The record keepers' side-by-side
  comparison (`core/door/compare/twin.mjs`) doesn't try the new field yet: adding it changes that
  comparison's random records, so it waits for its own change.

### T4. What counts as a lost break

- **Issue:** 3.3. A meeting over a break added 30 minutes worked and removed the break, but didn't mark
  it lost. Only a cover could mark a break lost.
- **Why it matters:** the export has to say what happened to a person's break, or a double check
  against payroll misses it.
- **Decision:** as answered on 2026-12-19. A break is lost when a scheduled duty takes all or part of
  it: a cover or a meeting. The rules compare each 5-minute slot of the day as it stands with the same
  slot of the day without covers, absences and meetings. That comparison day keeps one-day changes, so
  moving or skipping a break doesn't lose it, while a duty at its new time does. A cover over a meeting
  over a break is both. Each day now carries `breakLostMinutes` and
  `breakLostTo` (`cover`, `meeting`) beside `breakLost`. The Hours tab says "Break lost (30 min) to a
  meeting". The Days sheet has "Break lost" (a time) and "Break lost to" ("Cover", "Meeting", "Cover,
  meeting"). The Totals sheet has "Breaks lost" (the days with one, as D230 names it) and "Break time lost". Both sheets say
  what a lost break is. Kvell still judges nothing about pay.
- **Files:** `core/engine/rules/src/hours.rs`, the rebuilt `kvellRules.resource`,
  `core/engine/rules/cases/dayHours.json` and `core/engine/compare/recorded.json` (recorded again,
  below), `core/types/kvell.d.ts`, `kvellHours.js`, `kvellPayrollHours.js`, `docs/rules.md` (R60),
  `docs/protocol/leave.md` (LEAVE-500, LEAVE-501), their tests, and `scripts/engineering/baseline.test.js`
  (3.3 now pins the fix).
- **Tests added:** R60 a break lost to a meeting, part of one to a cover, both at once, a moved break
  untouched by a cover where it used to be, and a day with no break; the same said on the sheets and the
  Hours tab.
- **Regression results:** the 19 recorded `dayHours` cases answer as before apart from the two new
  fields. 8 cases were added from the new tests (27 in all). The 3,000 random centers' recording was made again: all
  2,347 changed answers are `dayHours`, which every center asks. An independent side-by-side of the
  previous engine and this one asked `dayHours` on 14 days at each of the 3,000 centers (42,000
  answers). With the two new fields removed, all 42,000 were identical. Native Rust tests, Clippy and
  fmt pass; the WebAssembly build is 435,440 bytes (+683).
- **Performance effect:** none measurable (the same slots are read once more for a comparison already
  made).
- **Remaining risks:** the random centers never put a meeting over a break, so the new cases rest on
  the hand-written tests. Planning time taken by a duty is still not counted as lost, which matches the
  answer: it is not a break.

## Phases 3 to 7

Written as each phase starts:

- T5 invariant tests and T6 benchmarks in CI's reach (phase 3).
- T7 Rust domain types with JavaScript ways only at the edges (phase 4).
- T8 usual hours and hours for payroll without setting the center up again for every teacher and
  date (phase 5).
- T9 splitting `plan.rs` where it helps (phase 6).
- T10 shared cross-platform fixtures and T11 a handoff document (phase 7).

## Phase 3. Independent correctness tests

### T5. Invariants of the rules' answers

- **Issue:** the review asked for tests independent of the recorded answers. The case files pin
  answers one by one, and the random comparison pins them as fingerprints. Both say "the same as
  before", not "right".
- **Why it matters:** a change that is wrong everywhere in the same way would pass both. Rules that
  must hold for any center catch it.
- **Decision:** `scripts/engineering/invariants.test.js` checks, on eight centers varied from a seed
  (the benchmark's small center with part-day time off, covers, meetings and a substitute with no usual
  week added), five weekdays each:
  - a day's hours (R60): every amount a whole number of 5-minute steps and none negative; beyond never
    more than worked; as needed only for someone with no usual day; time out never more than the usual
    day; a day with nothing added is the usual day exactly; time off added never adds worked time or
    changes the usual day; the records' order and their ids change nothing;
  - the day planned (R1): the same answer asked again or in another order (problems, where everyone
    is and every room); someone out all day, even with a cover given to them, is in no room.

  The made-up centers moved from `bench.js` into `scripts/engineering/centers.js`, so the benchmark and
  the invariants use the same kind of center. One check makes sure the varied centers really hold time
  off, work beyond the usual day, as-needed hours and meetings the rules read, so the others are never
  checked on nothing.
- **Files:** `scripts/engineering/invariants.test.js` (new), `scripts/engineering/centers.js` (new,
  from `bench.js`), `scripts/engineering/bench.js`.
- **Tests added:** 73, each naming R60 or R1. They run in the full suite on GitHub.
- **Regression results:** all 73 pass on main as it is: no invariant is broken today.
- **Performance effect:** none on Kvell; about 2 seconds added to the suite.
- **Remaining risks:** the centers hold no special programs, so nothing here checks them. Ids are
  renamed with a prefix, which keeps their order, so an answer that depends on how ids sort isn't
  caught. The varied centers are well formed. Misshapen records stay the random
  comparison's job (`core/engine/compare`). Lost breaks got their invariants with T4 (D230): lost
  only with its minutes and what took it, never on a plain day.

### T6. The benchmark on every pull request, with a guard that works on any machine

- **Issue:** the benchmark ran only by hand on the development Mac, so a change that brought back the
  slowness T8 fixed would pass every check.
- **Why it matters:** the admin team feels slowness on the Hours and shift-switch screens; it should be
  caught before it merges, not after a center complains.
- **Decision:** GitHub runs `npm run -s bench` on every pull request and every push to main. Raw times differ between machines,
  so none is compared with a fixed number. Each run times two yardsticks in the same process, by turns
  with the call they measure, five times each (every day of the period planned, one usual day), and fails when a pay period's hours take more than 1.4 times
  the days planned, or everyone's usual hours more than 10 times one usual day, on the medium or large
  center. The small center is left out: its times are too short to compare.
- **Files:** `scripts/engineering/bench.js`, `.github/workflows/ci.yml`, `benchmarks.md`.
- **Tests added:** the two ratio checks inside the benchmark.
- **Regression results:** with T8, three runs on the development Mac (Node 26; GitHub uses 22) gave 0.76 to 0.82 for hours and 1.13
  to 1.21 for usual hours, all passing. Run against the engine before T8, the same benchmark fails:
  hours 1.9, usual hours 39 to 60.
- **Performance effect:** none on Kvell; about 5 seconds more on GitHub.
- **Remaining risks:** a slowness that grows the yardsticks as much as the call (one inside planning a
  day itself) is not caught by these ratios; the times are in the log to compare by eye. GitHub's
  first runs will show whether its machines keep the ratios as steady as this Mac does.

## Phase 4. Rust domain types, JavaScript ways only at the edges

### T7. The JavaScript-style reading audited; the first internal state typed

- **Issue:** the review asked which of the engine's JavaScript-style ways (loose values, fields looked
  up by name, truthiness, missing versus null, JavaScript numbers and sorting, text standing for a fixed
  set of states) are needed and which are only convenient, and for typed values inside the engine.
- **Why it matters:** loose values inside the engine let mistakes through that types would stop, and
  reading the same field again on every question costs time.
- **Decision:** the full read is written down in `docs/engineering/rust-audit.md`. Its finding: most of
  the JavaScript-style reading is needed, because saved records really arrive loose (Salesforce writes
  blank text, numbers come as text, lists are stored as one text field, old repeats are still saved)
  and every part must answer every record the same. What isn't needed is doing that reading over and
  over inside the planner. The way forward is to read each record once, at the edge, into typed values
  built by the same readers, keeping the original value wherever an answer, an error message or a sort
  order depends on it. The audit lists the steps in order, each one small, and the traps where a typed
  version would change answers: errors must still come in the same order, rooms and special programs
  share one set of ids, and some keys join ids whose text is the same. Serde stays out of the shipped
  engine: it would need custom code for every JavaScript reading and would only add size.
  This ticket takes step 1: the place in a teacher's day (`Segment.place`) was a text standing for a
  fixed set of states, read back by matching text; it is now the engine's existing `WhereKind` enum,
  written as its name only in the answer. The hours wording now says the plan's order is used, not
  the order sent.
- **Files:** `core/engine/rules/src/plan.rs`, `cover.rs`, `hours.rs` (a comment),
  `docs/engineering/rust-audit.md` (new), the rebuilt `kvellRules.resource` and `kvellDoor.wasm` (the
  record keeper uses the rules).
- **Tests added:** none new. The change is internal, and the case files and the random comparison pin
  every answer that reads it (the coverage panel's facts and the stand-in pieces).
- **Regression results:** `cargo fmt`, `clippy` and `test` pass; the random comparison finds no
  difference on its 3,000 centers; the case files pass (807); the record keeper's twin run finds no difference in 450
  runs.
- **Performance effect:** none measurable; the WebAssembly is 76 bytes smaller.
- **Remaining risks:** the larger typed steps (times, blocks, absences, teachers and rooms, and the
  split of `prepare` into a date-free part and a per-date part) are written down but not done here;
  each is its own change behind the same checks. One small difference is noted but not changed: the
  weeks field trims a few unusual space characters differently from the rest of the engine (Q12); no
  real record is known to hold one, and changing it would change answers.

## Phase 5. Faster calculations

### T8a. Everyone's usual hours from one question

- **Issue:** the shift switch's list of who can switch hours asks each teacher's usual hours on the
  day (R46). The rules prepared the whole center again for each teacher: 140 people meant 140
  preparations, 237 ms on the large center the first time.
- **Why it matters:** opening the shift switch on a larger center stalled the screen for a quarter of
  a second, and a center with more people stalls longer, in step with its size.
- **Decision:** a new question, `usualHoursOf(records, teacher ids, date)`, answers each teacher in
  order from one preparation. A teacher plays no part in preparing the day, so each answer is the one
  `usualHours` gives (the same function reads it). The screens' doorway (`kvellRules`) keeps each
  answer as `usualHours` keeps its own, so asking one teacher afterwards costs nothing; the shift switch
  asks once for everyone. Algorithm before caching: nothing new is kept.
- **Files:** `core/engine/rules/src/plan.rs` (`usual_hours_of`), `lib.rs` (the question),
  `scripts/coverCases/questions.js`, `kvellRules.js` (`usualHoursOf`), `kvellShiftSwitch.js`,
  `core/preview/testRules.js`, the rebuilt `kvellRules.resource`, the shift switch cases, the random
  comparison (`compare.mjs`, `recorded.json`), `invariants.test.js`, `benchmarks.md`.
- **Tests added:** two recorded cases (`shiftSwitch.json`); an invariant on the eight varied centers,
  six days each (a Wednesday a special day closes, though everyone has usual blocks, and a Saturday): everyone asked at once gets exactly what each gets asked
  alone, in the order asked. The random comparison asks it 9,000 times.
- **Regression results:** `cargo fmt`, `clippy` and `test` pass. Before adding the new question's asks,
  the comparison found the 43 existing questions' answers identical on all 3,000 centers; it was then
  recorded again with the new asks, and the 43 existing questions' fingerprints in the new recording
  match the old one center for center. The Jest files touched pass (1,089 tests).
- **Performance effect:** every teacher's usual hours, cold: large 237 → 4.4 ms (54 times faster),
  medium 105 → 3.1 ms, small 2.7 → 0.6 ms. The WebAssembly grows 1,802 bytes (0.4%). Memory unchanged.
- **Remaining risks:** the recording was made again rather than updated, because the comparison
  refuses to update one whose questions changed; the check above stands in for that. Hours for a pay
  period are unchanged (T8b).

### T8b. Hours for a pay period without the parts nobody reads

- **Issue:** a day's hours (R60) worked the day out twice, as it stands and as it usually runs, and each
  time built the whole plan the coverage screens show: every room's slots with their numbers written as
  text, every teacher's segments, the problems sorted. Hours read none of it, only where each person is.
  Separately, every question sorted the center's records by writing each one out as text and copying
  those texts at every step of the sort. A native profile of the large center's day put the public plan
  at over half of a day's hours, and the sort at over a third of what was left.
- **Why it matters:** a pay period's hours took over half a second to open on the large center, and grow
  with the center and the period.
- **Decision:** two changes, neither changing any answer.
  1. `analyse_whereabouts` (`plan.rs`) works the day out as far as where everyone is, for hours. Every
     step that can refuse the records still runs, in the same order, including the check of rooms
     marked fine that the public plan makes, so records refused before are refused the same way.
  2. Records are sorted by id, and written out as text only when another record shares the id. The
     order is the same: "id, a NUL, the record" is the ids' order and then the records' own, unless an
     id holds a NUL, when the old way is kept. Long lists are merged by their places in the list, not
     by copying items, with one copy of that code for every kind of list.
- **Files:** `core/engine/rules/src/plan.rs` (`analyse_whereabouts`, `sort_records` and its test),
  `hours.rs`, `sort.rs`, the rebuilt `kvellRules.resource`, `benchmarks.md`.
- **Tests added:** `sort_records` against the order as first written, on ids alike, prefixes, numbers
  beside text, missing ids, letters past ASCII and past the first 65,536, an id holding a NUL, and a
  list past 64. The case files, the invariants and the random comparison stand guard on the rest.
- **Regression results:** `cargo fmt`, `clippy` and `test` pass. The random comparison finds no
  difference in any answer of any of the 44 questions on its 3,000 centers, misshapen ones included.
  The case files and the Jest files touched pass (1,923 tests). The record keeper shares the sort, so
  `kvellDoor.wasm` is rebuilt too; its random twin run against memoryDoor finds no difference in 450
  runs (21,288 calls), and its shared cases pass.
- **Performance effect:** a pay period's hours, cold: large 551 → 215 ms, medium 348 → 144 ms, small
  58 → 24 ms (about 2.5 times faster). Every other question gains from the sort: a day planned, large,
  14.4 → 13.4 ms; the usual day 4.3 → 3.3 ms. The WebAssembly grows 3,716 bytes over T8a (440,958 in
  all, 1.4% over the baseline). Memory unchanged within measurement.
- **Remaining risks:** the day's usual run is still worked out apart from the day as it stands (two
  analyses a date); deriving it from the first is not safe (meetings change the usual blocks). The
  remaining time is in preparing the day and placing each teacher, which T7's typed records address.

## Phase 6. Large modules split where it helps

### T9. The day planner split by job, into five files

- **Issue:** `core/engine/rules/src/plan.rs` had grown to about 3,200 lines holding every step of
  planning a day, from reading the records to writing the answer.
- **Why it matters:** a newcomer (person or AI tool) looking for where, say, a special day narrows the
  hours had to search one long file; a change to one step showed up as a change to "the planner".
- **Decision:** split by responsibility, moving code without changing it: `plan/mod.rs` (the day's types,
  `analyse`, the problem list, the next open day), `plan/prepare.rs` (reading, checking and narrowing the
  records to the date: usual blocks, one-day changes, new hours, meetings, special days, special
  programs), `plan/times.rs` (a teacher's hours, the stretches they can be placed in, how an absence
  counts), `plan/locate.rs` (where each teacher is, slot by slot, and the problems about it) and
  `plan/judge.rs` (each room and special program judged against its need, and the answer written).
  Functions keep their names; those another file calls are now visible inside the crate (never outside
  it), and those used only in their own file stay private. The
  screens the review named (the teacher card, setup, school year, import plan, leave) are not split here:
  each is a screen with its own tests and a split there changes how its state flows, so each would be its
  own change with a browser check, and none is blocking work now.
- **Files:** `core/engine/rules/src/plan.rs` → `plan/mod.rs`, `prepare.rs`, `times.rs`, `locate.rs`,
  `judge.rs`; a comment in `kvellTeacherWeek.js`; a note in `rust-audit.md`; the rebuilt
  `kvellRules.resource`, and `kvellDoor.wasm` (the record keeper uses the rules; its twin run finds no
  difference in 450 runs).
- **Tests added:** none; it moves code only.
- **Regression results:** `cargo fmt`, `clippy` and `test` pass; the random comparison finds no difference
  on 3,000 centers; the case files pass (807).
- **Performance effect:** none; the WebAssembly is the same size as before T7's enum (440,958 bytes).
- **Remaining risks:** none known beyond those of any move; `git log --follow` keeps `mod.rs`'s history,
  and the other four files' history is in `plan.rs` before this change.

## Phase 7. Shared cross-platform checks and documentation

### T10. The door's contract written down; thirteen shared cases added

- **Issue:** records are kept by three keepers (Apex on Salesforce, Rust on Cloudflare, JavaScript on
  Windows and in the preview). The review asked for one clearer shared specification and shared cases
  every keeper runs, with intended differences written down.
- **Why it matters:** when two keepers answer the same change differently, a center sees different
  results depending on where Kvell runs. Shared cases catch that before it ships; a written contract
  lets a new deployment start without reading three keepers' code.
- **Decision:** a full map of the table against the review's twelve topics (create, update, delete,
  validation, concurrent changes, undo, history, backup, restore, ids, errors, all-or-nothing) found the
  table solid (all cases run on every keeper with no skips) but with gaps. Thirteen cases fill the ones
  the table's format can already say: a cover missing its teacher, date, start or end (ACT-7); a removal
  of a record changed since (HIST-3); a cover in a room someone covered or changed since (HIST-4); a
  successful Undo of a change to a record (HIST-8); a change with no steps, an unknown step and an
  unreadable reading time; and all or nothing when a later step is refused, for a record made and for
  records removed with what hung off them (HIST-2, CLOUD-7). `docs/engineering/door-contract.md` writes
  down the change and answer shapes, who plays what, what the format can't say yet, and the differences
  between keepers: those meant to be there and three that no statement mentions.
- **Files:** `core/door/cases/staticresources/KvellDoorCases.json`, `KvellDoorCasesTest.cls` (13 methods,
  the count 81), `docs/engineering/door-contract.md` (new).
- **Tests added:** the 13 cases, played by all four runners.
- **Regression results:** memoryDoor's runner passes (551); the Rust runner passes with nothing pending;
  the WebAssembly runner passes (24); the Apex-method check passes; the Apex run is in the Salesforce dry
  run on the pull request.
- **Performance effect:** none.
- **Remaining risks:** three differences no statement mentions need a decision (removing a teacher or a
  room is allowed by memoryDoor and Rust but not Salesforce; support codes exist only on Salesforce;
  memoryDoor saves values Salesforce's validation rules refuse); they are listed in the contract page,
  unchanged. Undo chains, history contents, Kvell files, `whoOpens`, `removeLocation`, sending and the
  same-second rule still need the case format extended before they can be shared cases.

### T11. An engineering handoff inside the repository

- **Issue:** the knowledge a newcomer needs was spread across the protocol, the rules' map, skill
  folders, code comments and a project wiki outside the repository.
- **Why it matters:** another developer or an AI tool should be able to pick Kvell up from the
  repository alone, without the private history.
- **Decision:** `docs/engineering/handoff.md` gathers, from the repository only and naming no
  organization or person: what Kvell is and isn't, the four parts and how screens, rules and record
  keeping fit, the records, what the rules answer and how their answers are pinned, the platform
  boundaries, the business rules a newcomer most needs, the decisions the repository cites and why,
  build and deploy, testing, data compatibility and how to add a field, known limits and intended debt,
  performance, and a reading order. Where the repository points elsewhere (the builders' spec, the full
  decision record), it says so rather than repeating them.
- **Files:** `docs/engineering/handoff.md` (new).
- **Tests added:** none; every claim was checked against the repository line by line by a second
  reader, and wrong ones fixed or removed.
- **Regression results:** documentation only.
- **Performance effect:** none.
- **Remaining risks:** like any page that summarises others, it can drift; it cites the file each
  statement comes from, so a reader can check, and the protocol and the code win where they differ.

## Paused 2026-12-20; what's next

The pass stops here, with T1 to T11 merged and nothing in progress. What remains, in order, each its own
ticket and pull request:

1. The typed steps of `rust-audit.md` section 2.3: step 0 (pure speed), the rest of step 1 (cover groups
   as an enum), then steps 2 to 5 (`Time`, `Block`, `Absence`, and the teacher, room and center records),
   each with the traps and the order of errors that section and 2.4 list.
2. Step 6: `prepare` split into a part that doesn't depend on the date and a part per date.
3. With step 6 in, a day's hours reuses the first analysis's reading for the usual day (the second
   analysis T8b left); the usual day itself is still worked out apart, as T8b explains.
4. Step 7 (optional), Q12 (one case first, as section 4 says), and the batch question of section 3.4
   (optional).
5. The twin run taught the employee number (T3). (The shared door cases' format was extended by T13.)

Waiting for a decision, not started: the three differences between record keepers in
`door-contract.md`, and an employee number column in the spreadsheet import (new function, T3). Both
were decided on 2026-12-20; see "Resumed 2026-12-21" below.

## Resumed 2026-12-21

A new coordinating session checked main `cc883c54` against the list above. None of items 1 to 5 has
started. Since the pause (`40fdd085`, #279), `core/engine/rules` changed only in `cases/README.md`; the
record keepers changed in #292 (the clock rounded to whole seconds), which touches none of the items.
The decisions made on 2026-12-20 replace the "waiting" paragraph above:

6. The three differences between record keepers in `door-contract.md` (D232 to D234): each now matches
   Salesforce. The Windows program and the cloud refuse removing a teacher or a room and give a support
   code with plain words for what went wrong; the Windows program refuses what Salesforce refuses (a
   cover ending before it starts, a ratio of 0, a time off the 5-minute marks), as the cloud already does.
7. In place of the import column (D235): one ID number per teacher, made by Kvell when the teacher is
   added and never reused, or typed by the admin (kept unique). It tells people with the same name apart
   and is what the hours download carries, replacing T3's optional typed number. The spec and protocol
   change first.

The order: the rules engine (items 1 to 4 above) one pull request at a time, since each touches
`core/engine/rules`; the record keepers beside it: the case format (item 5's first part), then 6, then
7. Item 5's second part, the twin run, learns the ID number as part of 7 rather than T3's typed number
first. Each gets its own ticket below when it starts (T12 on).

T13 found two more differences, so `door-contract.md` lists five open ones; T15 takes them.

### T12. The audit's step 0: the same answers, less work

- **Issue:** step 0 of `rust-audit.md` section 2.3 (sections 3.2, 3.3, Q10 and Q11): work the rules did
  again and again inside one question. Who could stand in for an absent teacher worked the whole day out
  once for the day's list and once more for each shift's (a two-shift teacher's day: four times in all,
  counting the day without their absence). Each person's effects on other rooms rebuilt the list of
  rooms by id. Every time and date read was first copied into new text. The three name sorts read each
  name, and wrote it out as text, on every comparison.
- **Why it matters:** the stand-in screen for a teacher who works two shifts took over 60 ms on the large
  center; the rest is small on its own, but is paid on every question.
- **Decision:** five changes, none changing an answer (Q9, the index sort, was already done in T8b).
  1. `standInOptions` works the day out once, and the day's list and each shift's list read that one
     (`stand_in_options_from` takes the `Work`). Working the day out is pure and gives the same `Work`
     for the same records, date and order, so each list is what it was; with no piece to stand in for,
     the day is not worked out, as before, so records that throw there still throw only when they did.
  2. `places_by_id` is made the first time it is asked and kept with the `Work` (a `OnceCell`), so
     questions that never ask it pay nothing.
  3. `to_minutes` and the date reader lend a text value as it is, and write anything else as its text as
     before (a list holding one time is still that time; a number is still not one); missing or null
     still read as blank, and the refusal still names the value as it came. `day_number` reads its text
     directly instead of wrapping it first.
  4. The three name sorts (who could cover, Assign cover's groups, who could go in) work out each
     item's name text once and sort by it (`sort_by_keys`): the comparisons are the same pairs in the
     same order as before, so the lists are the same, and the page's name order is still asked for every
     comparison.
  5. `Value::get_ref` lends a field instead of copying it (the same value `get` gives for every key but
     "length"), used in the lines these changes touch: names, absences' teacher and date, nap times,
     options' fields. The other lookups stay as they are, for the typed steps that remove most of them.
- **Files:** `core/engine/rules/src/cover.rs`, `dates.rs`, `order.rs` (`name_text`), `plan/mod.rs`
  (`Work`), `sort.rs` (`sort_by_keys`), `value.rs` (`get_ref`), `rust-audit.md` (step 0 marked done),
  the rebuilt `kvellRules.resource` and `kvellDoor.wasm` (the record keeper uses the rules),
  `benchmarks.md`.
- **Tests added:** `get_ref` gives what `get` gives for records, lists, text, numbers and missing
  values; a time or date held in a one-item list still reads; a number is not a time; `day_number` of a
  date and of a date that isn't one. The case files and the random comparison pin every answer the
  stand-in, cover and could-go-in questions give.
- **Regression results:** `cargo fmt`, `clippy` (native and WebAssembly) and `test` pass. The random
  comparison finds no difference on its 3,000 centers (1,455,502 questions, `standInOptions` 9,000 of
  them). The case files pass (807). The WebAssembly's own tests pass (7), and the record keeper's (25);
  its twin run against memoryDoor finds no difference in 450 runs (21,288 calls).
- **Performance effect:** measured with a probe beside `npm run -s bench` (the large center,
  2026-12-09, cold, the middle of five, before and after by turns; the two-shift teacher is one of the
  day's absent teachers with their room block split at 12:00 and 13:00; the probe isn't kept): who could stand in for a teacher
  with two shifts 62.5 → 39.6 ms (one analysis instead of three); for a teacher with one shift 31 →
  30 ms; who could cover a stretch and who could go in unchanged (16, 13 ms). The benchmark's own
  measures are unchanged within the Mac's noise (a day planned, large, 31 days: 273 → 278 ms; a pay
  period's hours 209 → 213 ms). The WebAssembly grows 4,052 bytes (445,010 in all, 2.4% over the T1
  baseline).
- **Remaining risks:** the probe isn't part of the benchmark, so GitHub doesn't time the stand-in
  question. The other 300-odd lookups still copy, and every question still prepares the whole center:
  steps 1 to 6 address those.

### T13. The door cases' format says what T10 left unsayable; seventeen shared cases added

- **Issue:** T10 listed what the shared door cases couldn't say, so it was tested in one keeper's own
  tests or only between memoryDoor and Rust: Undo inside the earlier changes, what the history holds,
  `fill`, `whoOpens`, `removeLocation` and sending, the same-second rule, a case one keeper answers
  differently on purpose, and an org with no records at all.
- **Why it matters:** a behaviour only one keeper's tests hold can drift apart on another without any
  check failing, so a center would see different answers depending on where Kvell runs.
- **Decision:** the format gains an Undo or a Send among the earlier changes or as the change, `history`
  (the whole history after the case, entry by entry: words, who, what it undoes, each record's op and
  name), `overseers`, `seen: 'same'`, `empty`, and `keepers` (what one named keeper answers instead,
  with why, used in two cases only). No keeper's behaviour changed. Seventeen cases use it: Undo of a
  change that isn't the latest, with the history it leaves; undone once can't be undone again; an Undo
  can't be undone (HIST-8); a Send kept as one entry that Undo refuses, and a Send of a message sent
  meanwhile (MSG-12); only an overseer changes who opens a location, and Undo leaves that to Setup
  (ACCESS-43); the only location is never removed, a removal comes on its own, an empty one is removed
  (ACCESS-48); a file's records brought into the location it made, and never into another (FILE-5); the
  admin's own save in the second of the read, and another admin's (HIST-3); a name over its length
  (DATA-47, memoryDoor named as the keeper that saves it, D177); and with no records at all, a change
  refused before the center and the center made first (HIST-22, ACCESS-47).
- **Files:** `core/door/cases/staticresources/KvellDoorCases.json` (17 cases, its `about`), the four
  runners (`scripts/memoryDoor.test.js`, `core/engine/door/tests/cases.rs`, `core/door/rustDoor.test.mjs`,
  `KvellDoorCasesTest.cls`: 17 methods, the count 98), `docs/engineering/door-contract.md`,
  `docs/engineering/handoff.md` (the counts).
- **Tests added:** the 17 cases, played by all four runners.
- **Regression results:** memoryDoor's runner passes (569, with the Apex-method check and the protocol
  check); the Rust runner passes with nothing pending, and `cargo fmt --check` and `clippy` are clean;
  the WebAssembly runner passes (25); lint is clean. The Apex run is in the Salesforce dry run on the
  pull request; it couldn't be run here.
- **Performance effect:** none.
- **Remaining risks:** two more differences were found and are listed as open, unchanged: a location
  removed takes its history on Salesforce, as ACCESS-48 says, while memoryDoor and Rust keep it; and
  HIST-3's same-second words name no exception, while memoryDoor and Rust, whose clocks never put a read
  before a save in that save's second, let it through (the case pins this by name). Still unsaid by the
  format: a history entry's values, time and location; the history after a location is removed; a Send
  by email and its `results`; `whoOpens` adding or removing a person.

### T14. The audit's step 1, the rest: Assign cover's groups as an enum

- **Issue:** the rest of step 1 of `rust-audit.md` section 2.3 (T7 did `Segment.place`). Assign cover's
  six groups were text inside the rules: each fact's status was turned into a group's name, the names
  were gathered as values, the one chosen was written into the answer, and grouping the options read
  that name back and looked it up in the list of names (`COVER_GROUPS`) to find its place.
- **Why it matters:** a fixed set of states held as text can be misspelt without any check noticing,
  and the round trip is work on every option.
- **Decision:** the groups are now an enum (`CoverGroup`), written as their names only where an answer
  says them (`group`, `key`). One reading, `group_of`, serves both questions: `coverGroupOf` and
  grouping the options (`groupCoverOptions`, `groupStandInOptions`). Kept exactly as before: the order
  for a partial fit is still the caller's list (the usual one when none is sent); each item names a
  group only when it is exactly that name as text, so anything else (another case, spaces, a number, a
  list holding a name) names none, a name sent twice counts where it first comes, and the order is read
  only when the facts have more than one group, after every fact has been checked. When it names none
  of their groups, `coverGroupOf` still answers with `group` missing, and grouping the options still
  throws the TypeError "no such group" at that option, after the options before it and before the ones
  after it. Groups still come out in Assign cover's order, whatever order is sent.
- **Files:** `core/engine/rules/src/cover.rs`, `core/engine/rules/tests/cover_groups.rs` (new),
  `rust-audit.md` (step 1 marked done), the rebuilt `kvellRules.resource` and `kvellDoor.wasm` (the
  record keeper uses the rules).
- **Tests added:** `tests/cover_groups.rs` (11), written and passed against the code before the change,
  then unchanged after it: the usual order when none is sent; the first name in the caller's order the
  facts have; a name sent twice; names that aren't groups and values that aren't names passed over;
  no name the facts have leaving `group` missing; an order that isn't a list refused only when it is
  read; facts checked before the order; "no such group" from `groupCoverOptions`, and which error
  comes first when several options can't be grouped; groups in Assign cover's order whatever is sent;
  the stand-in list keeping its own order.
- **Regression results:** `cargo fmt`, `clippy` (native and WebAssembly) and `test` pass. The random
  comparison finds no difference on its 3,000 centers (1,455,502 questions, `coverGroupOf` 25,384 and
  `groupCoverOptions` 8,867 of them). The case files pass (807). The WebAssembly's own tests pass (7);
  the record keeper's twin run finds no difference in 450 runs (21,288 calls).
- **Performance effect:** none measurable: the benchmark's large center is within the Mac's noise of
  T12's (a day planned, 31 days, 289 ms; a pay period's hours 217 ms; one run). The WebAssembly is 351
  bytes smaller (444,659).
- **Remaining risks:** none known in the answers. Problem kinds and rules stay text, as step 1 said
  (they are answers); the typed steps 2 to 6 are still to do.

### T15. The record keepers match Salesforce where T10 and T13 found them apart

- **Issue:** `door-contract.md` listed five differences between the keepers that no statement called
  intended: removing a teacher or a room (allowed by memoryDoor and Rust, refused on Salesforce); support
  codes (Salesforce only; Cloudflare said "Something went wrong. Please try again."); values Salesforce's
  validation rules refuse (a cover ending before it starts, a ratio of 0, a time off the 5-minute marks)
  saved by memoryDoor and Rust; a removed location's history kept by memoryDoor and Rust; and HIST-3's
  same-second words naming no keeper as an exception.
- **Why it matters:** a center should see the same answer wherever Kvell runs, and a file moved between
  places should never hold what one place can't open (D232, D233, D234).
- **Decision:** protocol first (ACCESS-3, HIST-3, HIST-10, new DATA-62), then one place per keeper.
  The delete step refuses a teacher or a room in Salesforce's words (memoryDoor's `del`, Rust's `delete`).
  `core/door/host.ts`, which both the Windows program and Cloudflare answer through, says any problem it
  can't explain as Salesforce's door says it, with a six-character code of the same characters, and keeps
  it in fixed words (the call, the kind, a file and line of Kvell's): in the file on one computer (a
  `support` table, at most 50 a person an hour), in the Worker's log on Cloudflare. memoryDoor
  (`SALESFORCE_REFUSES`, held to the objects' rule files by a test) and Rust (`validation.rs`) refuse the
  validation rules of times and ratios on every save, Undo included, in each rule's words. A removed
  location's history goes from both keepers and from what `core/door/kept.ts` keeps. HIST-3's
  same-second difference stays and HIST-3 says why: these keepers answer one call at a time, so a read in
  another admin's second always came after that save. Six shared cases replace nothing on purpose (only
  HIST-3's and DATA-47's `keepers` remain, both meant).
  **Follow-up (D288, Greg 2026-12-21: "Yes, refuse everywhere"):** Undo of a change that added a teacher or a
  room is refused on every part, Salesforce included, with nothing undone, in plain words (HIST-8: "Adding a
  teacher can't be undone. Make them inactive instead.", "Adding a room can't be undone. Make it inactive
  instead.", "Adding teachers or rooms can't be undone. Make them inactive instead."; `KvellDoor.undo`,
  `memoryDoor`, `undo.rs`; three new cases, the count 107). A removal on Windows and the cloud no longer names
  Salesforce ("Teachers and rooms can't be removed. Make them inactive instead.", ACCESS-3); Salesforce keeps
  its permission refusal, held as that keeper's `keepers.salesforce` in the two removal cases. Review minors,
  in the shared pieces: `problemDetail` takes frames only after the message; a problem's `doing` is kept only as
  `Class.method`, else "unknown" (`problemIn`, so Windows and Cloudflare both); `dropHistoryAt` no longer relies
  on SQL's evaluation order (a CASE); `support` rows older than 30 days go when another is written (HIST-10);
  a send's "nothing was done" is Salesforce's words for a send (KvellApi), and `host.js`'s header no longer says
  a send is taken back whole.
- **Files:** `core/door/memoryDoor.js`, `core/door/host.ts`, `core/door/kept.ts`, `core/engine/door/src/`
  (`change.rs`, `validation.rs` new, `history.rs`, `access.rs`, `lib.rs`), `core/door/kvellDoor.wasm`,
  `windows/server.mjs`, `windows/store.mjs`, `cloudflare/place.ts`, the cases (`KvellDoorCases.json`, 6 cases;
  `KvellDoorCasesTest.cls`, the count 104, then 107 with the D288 follow-up), `docs/protocol/access.md`, `history.md`, `records.md`,
  `docs/engineering/door-contract.md`, `handoff.md`, `docs/data.md`; tests that removed a room only to have
  something removed now remove an age group.
- **Tests added:** (D288 follow-up: 3 more cases, the removal words in memoryDoor, Undo of adds in memoryDoor, the
  host's frame and `doing` tests, the 30-day prune in `windows/server.test.mjs`, and a removed location's history,
  pieces included, in `cloudflare/cloud.test.mjs` through the Rust door;) the 6 cases on all four runners; DATA-62's guard against Salesforce's rule files and
  its behaviour; ACCESS-3 in memoryDoor; HIST-10 in the host, the Windows program (the code kept in the
  file) and Cloudflare (the code in the Worker's log); ACCESS-48 with the file reopened.
- **Regression results:** in the pull request.
- **Performance effect:** a few comparisons a saved record; removing a location reads the kept history once.
- **Remaining risks:** Undo of adding a teacher or a room, found here, is closed by D288 (above). Salesforce's other validation rules and required fields, and the field limits
  memoryDoor doesn't keep (D177), are still Salesforce's (and Cloudflare's) alone. The Apex runs of the new
  cases are in the Salesforce dry run.

### T16. The audit's step 2: a time is read once (`Time`)

- **Issue:** step 2 of `rust-audit.md` section 2.3. A record's start and end were read from text again
  at every place that used them: a usual block's times were parsed for each block it was compared with
  (`shrink_hours`, once per on-shift block for every block of a teacher), and a room's nap window every
  time a spare slot was judged.
- **Why it matters:** the same reading repeated is slow, and a hand-written copy of the reading is where
  the next difference between two places would creep in.
- **Decision:** `Time::read` (in `dates.rs`) calls `to_minutes` once and keeps the value as it came, for
  the words "Not a time: …" (`Time::get`). It is Blank (nothing given, not truthy), Ok(minutes) or Bad
  (given but not a time, such as "0"), not an `Option`. A list of one time is a time and a number never
  is, because `to_minutes` does the reading, not a match on text. `check_time_pair` is `check_times` on
  two `Time`s; `check_times` stays for the questions and the places not yet moved. Usual blocks (all four
  ways they are made) and rooms now hold their times, read when the day is prepared; `absence_counted`,
  `valid_record`, `clip`, `usual_range`, `shrink_hours`, `available_blocks`, `apply_new_hours` (and the
  named-block match of `apply_day_changes`), `fine_slots` (which now keeps each slot's held end instead of
  reading it again), `judge_room`'s nap window, `nap_window` and `span` read them. Kept exactly as before:
  every answer, every error, and the order errors come in (reading never throws; each place throws, or
  flags, where it did).
- **Files:** `core/engine/rules/src/dates.rs`, `plan/mod.rs`, `plan/prepare.rs`, `plan/times.rs`,
  `plan/judge.rs`, `plan/locate.rs`, `cover.rs`, `requests.rs`, `rust-audit.md` (step 2 marked done),
  the rebuilt `kvellRules.resource` and `kvellDoor.wasm`.
- **Tests added:** `dates.rs` (a time read once answers as `to_minutes`, `check_times` and the error words
  do, over twenty odd values: "0" is Bad, nothing is Blank, a one-item list is a time, a number is not);
  `plan/times.rs` and `requests.rs` keep the old `clip`, `slot_range` and `span` under `#[cfg(test)]`
  and assert old equals new over every pair of those values (principle 7). The other consumers need a
  planned day, so the case files and the random centers are their differential test.
- **Regression results:** `cargo fmt`, `clippy` (native and WebAssembly) and `test` pass (71 tests). The
  random comparison finds no difference on its 3,000 centers (1,455,502 questions); the case files pass
  (807); the record keeper's twin run finds no difference in 450 runs (21,288 calls).
- **Performance effect:** the benchmark's large center is within the Mac's noise of T14's (a day planned,
  31 days, 284 ms; a pay period's hours 222 ms; one run). The WebAssembly is 426 bytes smaller (444,233
  against 444,659).
- **Remaining risks:** no answer changed that anything measures; the blocks still read their kind, room and
  dates from the record (step 3), and absences and covers still read their times where used (step 4).

### T17. The audit's step 3: a usual block is read once (`Block`)

- **Issue:** step 3 of `rust-audit.md` section 2.3. Each place in the day's planning that asked about a
  usual block read its fields from the record again: its kind and room in every 5-minute slot that placed
  the teacher, its repeat, weekday, effective dates, chosen dates and weeks every time anyone asked whether
  it applied (the chosen dates and the weeks split from their text again each time). Meetings and the
  blocks a one-day change or new hours make were built as made-up records only to be read back the same
  way. The single-block questions (`blockAppliesOn`, `blocksMeet`, `repeatOf`, `datesOf`, `repeatLanding`,
  `everyFewWeeks`) had their own copy of that reading.
- **Why it matters:** the same reading repeated is slow, and two copies of a reading are where the next
  difference between the plan and the questions would creep in.
- **Decision:** `records::Block::read` reads a block once, with the readers that read it before
  (`Time::read`, `whole_number`, `split_dates`, `weeks_of`), and works out once why it can never apply
  (the TypeError of a missing block kept, to be raised where it was). The kind is an enum (`BlockKind`:
  room, break, planning, on shift, available, anything else), read as exact text as before; the repeat is
  one too (`Repeat`: weekly, chosen dates, or one Kvell doesn't use, kept as it came). The plan's
  `UsualBlock` is now a `Block` and what the day does to it; meetings are read as blocks of kind "meeting"
  with no room (`Block::meeting`), and the blocks made for one day are built directly
  (`Block::for_the_day`). The single-block questions are `Block::read` and the typed function, so the plan
  and the questions share one reader. Kept exactly as before, each pinned by a test written and passed
  against the code before the change (`tests/block_traps.rs`):
  1. Chosen dates match only their exact text: a list holding a date is a date (no refusal) but matches
     no day, and a date asked as such a list matches none.
  2. The weekday is `whole_number`'s answer compared as one: "4" and " 4 " are Thursday; "4.0", true and
     a list are no weekday (badWeekday, weekly blocks only); a block on chosen dates doesn't read it.
  3. Effective dates compare as JavaScript compares them, as text, once read as dates: a list holding one
     date is that date.
  4. A kind the rules don't know places the teacher on shift ("Room", 3, null, none), and R10's duplicate
     key is built from the kind's text (missing "undefined" and null "null" differ; 1 and "1" are alike); a
     meeting's kind is "meeting" whatever its record says.
  5. Blocks are taken in the order of "id text, NUL, the record written out" (`sort_records`, unchanged:
     the key is already worked out once per record, before any block is read), so 1 and "1" are ordered by
     their records' text and an id holding a NUL by the whole key.
  6. Blocks made for one day hold only an id, teacher, kind, room and times, and are flagged against the
     change (`dayChange`); new hours move a break changed the same day with the rest.
  Every answer, error and the order errors come in are unchanged.
- **Files:** `core/engine/rules/src/records.rs` (`Block`, `BlockKind`, `Repeat`), `plan/mod.rs`,
  `plan/prepare.rs`, `plan/locate.rs`, `plan/times.rs` (`valid_times`), `lib.rs` (a doc line),
  `tests/block_traps.rs` (new), `rust-audit.md` (step 3 marked done), the rebuilt `kvellRules.resource` and
  `kvellDoor.wasm`.
- **Tests added:** `tests/block_traps.rs` (7: one per trap above, and the single-block questions' answers
  and errors, among them which block `blocksMeet` refuses first). `records.rs` keeps the readings before
  this step under `#[cfg(test)]` and asserts old equals new (principle 7) over 15,758 blocks made from
  every pairing of odd repeats, weekdays, effective dates, chosen dates and weeks, seven dates and three
  cycles (`applies_in`, `repeats_onto`, `in_week`, `weeks_refusal`, the refusal, `repeatOf`, `datesOf`,
  `everyFewWeeks`, `repeatLanding`, `isAvailability`), `blocksMeet` both ways round over a sample of
  pairs, and a block made for the day against the record the rules used to make for it. A deliberate slip
  (chosen dates matched by text) fails them.
- **Regression results:** `cargo fmt`, `clippy` (native and WebAssembly) and `test` pass (81 tests). The
  random comparison finds no difference on its 3,000 centers (1,455,502 questions); seeds 4, 5 and 6, which
  have no recording, were recorded from T16's WebAssembly into a copy of the recording (not kept) and
  compared with this one: no difference on their 3,000 centers. The case files pass (807); the record
  keeper's twin run finds no difference in 450 runs (21,288 calls).
- **Performance effect:** the benchmark's large center is within the Mac's noise of T16's (a day planned,
  31 days, 278 ms; a pay period's hours 198 ms; one run). The plan's field lookups by name fall from 196 to
  136 in the code, and the ones left for a block are made once per block instead of once per question about
  it. The WebAssembly is 558 bytes larger (444,791 against 444,233).
- **Remaining risks:** no answer changed that anything measures. Absences and covers still read their
  fields where used (step 4); teachers, rooms, special days and the center are step 5.

### T18. The audit's step 4: an absence and a cover's times are read once (`Absence`)

- **Issue:** step 4 of `rust-audit.md` section 2.3. The plan kept absences as records and read their
  teacher, id, start and end from the record each time anyone asked: when counting how an absence applies
  (R3, R11, R39), when taking absences out of a teacher's stretches, when placing the teacher in a slot,
  when checking teachers' links, and in Assign cover's stand-in list, which built a made-up record holding
  every absence only to ask `absent_all_day` of each teacher, record by record. A cover's start and end
  were read from its record for the times check, the opening-hours check and its slots, each time again.
- **Why it matters:** the same reading repeated is slow, and a second copy of "away all day" (one in the
  question, one in the plan) is where the two would drift apart.
- **Decision:** `records::Absence::read` reads an absence once (id, teacher, and the two times as `Time`s
  from T16); `Absence::whole_day` is the one place that says "neither time given". The plan's `Ctx` holds
  `Absence`s, `absence_counted` takes one, and so do `without_absences`, the plan's absence loop, the
  teacher-links check and the stand-in list. A `Cover` (plan) holds its times read once (`Cover::read`);
  the plan's cover loop uses them for the times check, `valid_times` and the slots. The stand-in list no
  longer builds a made-up record: it asks `Absence::whole_day` of the absences the plan already holds. The
  `absentAllDay` question reads each record's teacher (a missing record throws where it did), then
  `Absence::read`. `pieces_of` takes the absent teacher's absences out of the records with
  `Absence::is_of_on`, which reads the teacher first, as `field` did. Kept exactly as before, each pinned
  by a test written and passed against the code before the change (`tests/absence_traps.rs`):
  1. Whole day means neither time is truthy, not neither is readable: a start or end of "0" or an empty
     list is timed and can't be used (R11 notATime), so the teacher is not away and not listed as away all
     day; missing, null, "", 0 and false are no time.
  2. A list holding one time is a time; a number, true, a time with a space or off the 5-minute marks is
     not (notATime, notOnFiveMinutes); a start or end alone counts as its shift as before (R39).
  3. A cover is for a program when its program id is truthy ("0" and a list are; 0, "" and null are not),
     a room only otherwise, and one naming both is flagged twoPlaces; its place is the program id or the
     room id as given (a list room is no room); `coverPlaceId` agrees.
  4. A cover's times are checked, then placed and clipped as before (out of order, equal, outside hours,
     off the marks, a list, a number, missing).
  5. `standsInFor` is read only by `standInCovers` (truthy, and the same value as the teacher: "0" matches
     "0", not 0; a list matches nothing; ordered by the text of start, then id); the plan ignores it.
  6. A missing record (null) among absences, covers, overrides, day changes, meetings or blocks throws the
     TypeError `field` threw, and a data set wrong in two lists answers with the first in the order blocks,
     meetings, absences, covers, overrides, day changes. `absentAllDay`, `standInOptions` and
     `standInPieces` throw at the same record.
  Every answer, error and the order errors come in are unchanged.
- **Files:** `core/engine/rules/src/records.rs` (`Absence`, `absent_all_day`), `plan/mod.rs` (`Cover`,
  `Ctx.absences`), `plan/prepare.rs`, `plan/times.rs` (`absence_counted`, `without_absences`, the unused
  `valid_record` removed), `plan/locate.rs`, `cover.rs` (`stand_in_options_from` loses its date, which
  the plan's absences are already of), `tests/absence_traps.rs` and `tests/absence_traps/` (new),
  `rust-audit.md` (step 4 marked done), the rebuilt `kvellRules.resource` and `kvellDoor.wasm`.
- **Tests added:** `tests/absence_traps.rs` (9, recorded from the code before this step: 386 lines
  of answers over every odd start and end, pairs of them, several absences and covers at once, odd
  program, room and teacher ids, and the error order for a null entry). Under `#[cfg(test)]` the readings
  before this step are kept and asserted equal (principle 7): `absence_counted` and `without_absences`
  over 588 absences (every pairing of 14 odd start and end values for a teacher with two shifts, a
  substitute with covers and one with nothing; all four ways an absence counts are met), `absent_all_day`
  over odd absences and odd lists, that a time is given exactly when its value is truthy, and a cover's
  place, program flag, two-places flag and times against what `prepare` built from the record. A
  deliberate slip (whole day taken as "neither time readable") fails them.
- **Regression results:** `cargo fmt`, `clippy` (native and WebAssembly) and `test` pass (the 9 trap tests,
  the 4 old-against-new tests, and the rest, 29 in the library). The random comparison finds no difference
  on its 3,000 centers (1,455,502 questions). The case files pass (807); the record keeper's twin run finds
  no difference in 450 runs (21,288 calls); lint is clean.
- **Performance effect:** the benchmark's large center is within the Mac's noise of T17's (a day planned,
  31 days, 288 ms against 278; a pay period's hours 205 ms against 198; one run each). The WebAssembly is
  1,827 bytes larger (446,618 against 444,791): the typed readers and the check that no one is away all day
  ride in beside the code they replace, and the old readings live only in the tests.
- **Remaining risks:** `stand_in_covers`, `requests.rs`'s room-out check and the problem-subject lookups
  still read their records' fields, as they are questions over the data as sent and not the day's
  prepared records (step 7 for requests). Teachers, rooms, special days and the center are step 5.

### T19. The audit's step 5, first half: teachers, rooms and age groups are read once

- **Issue:** step 5 of `rust-audit.md` section 2.3, the part about teachers, rooms and age groups (programs,
  program days, special days and the center are T20). The planner kept teachers, rooms and age groups as
  records and read their fields where used: a teacher's name and role in each of the three name sorts and
  in the facts about each person, whether they lead in four places, their activity from `active` and
  `inactiveFrom`; a room's child count, its list of age groups and its own hours in `judge_room` and
  `room_usual_hours`; an age group's two ratios in `judge_room`, `judge_program` and `ratio_need`, in
  every one of the day's 288 slots.
- **Why it matters:** the same reading repeated is slow, and a second copy of "this teacher leads" or "this
  age group's ratio can be used" is where the places that read them would drift apart.
- **Decision:** `plan::Teacher::read` reads a teacher once (id, name, role, whether they lead, whether they are
  on the list, the `inactiveFrom` date when it is one), with the same readers as before (`is_lead`, `is_date`;
  `records::activity` is now the one place that says what a teacher's activity is read from, and the
  `activeOn` question reads through it too). Whether they are active depends on the date, so
  `Teacher::active_on(date)` compares the stored `inactiveFrom` per date; `active` is that for the day
  planned. `plan::Room::read` reads a room once: `active`, the nap window's times (T16), the child count
  (`read_count`), its own hours (`own_hours`, from the center's) and its `ageGroupIds` held as a `Result`
  (a TypeError "not a list" kept, to be raised where it was). `early_childhood::AgeGroup::read` holds an age
  group's two ratios and whether each can be used; `ratio_need` takes age groups. The cover lists and
  the plan read `teacher.name`, `teacher.role` and `teacher.lead` instead of the record. The `rec` of the
  record is no longer kept on any of the three, as nothing reads it (the audit's principle 2 is kept for what is
  read). Kept exactly as before, each pinned by a test written and passed against the code before the change
  (`tests/teacher_room_traps.rs`):
  1. `judge_room`'s TypeError for `ageGroupIds` that is not a list is thrown only for an active room, on a
     day that is not programs-only (a closed day with no program still throws), in the order rooms are
     judged (by id), and after every error `prepare` can throw; an inactive room's is never thrown.
  2. A teacher is active unless the record is falsy or `active` is exactly false; `inactiveFrom` is a date
     only when it reads as one (a list holding one date is a date, "2026-1-5" is not), and then compares as
     text with the date asked, which must itself be text.
  3. Names sort as the order puts them (a missing or null name as blank, a number or list by its text), ties
     by id; the facts still write the name and role as the record gave them.
  4. A child count of missing, null, blank or not-a-number is "not given"; one that is not a whole number
     of zero or more can't be judged (badCount) and the need shows "?".
  5. An age group counts only if its ratio is a finite number of one or more; one that is 0, "", false or
     null is a missing age group, not an invalid ratio; a nap ratio is used only while napping and only if it
     can be used; a program's age group is judged the same way.
  6. A record among the lists that is 0, "", false, true, a list or a record with no id is kept as the lists
     keep it, ids alike by `KeyMap` (1 and "1" differ, missing ids collapse); two sources wrong at once
     answer with the first in order (every pair of 21 sources).
  Every answer, error and the order errors come in are unchanged.
- **Files:** `core/engine/rules/src/plan/mod.rs` (`Teacher`, `Room`), `plan/prepare.rs`, `plan/judge.rs`,
  `plan/locate.rs`, `cover.rs`, `early_childhood.rs` (`AgeGroup`, `ratio_need`), `records.rs` (`activity`,
  `still_active`), `tests/teacher_room_traps.rs` and `tests/teacher_room_traps/` (new), `rust-audit.md`
  (a note in "Done since"), the rebuilt `kvellRules.resource` and `kvellDoor.wasm`.
- **Tests added:** `tests/teacher_room_traps.rs` (13, recorded from the code before this step: 546 KB of
  answers over every odd value of a teacher's name, role, active and inactiveFrom, a room's child count,
  active, hours, nap window and age group list, an age group's two ratios, odd records among the lists, a
  special program's age group, and every pair of 21 wrong sources, asked through `planDay`, `coverOptions`,
  `couldGoIn`, `standInOptions`, `dayHours`, `usualDay` and `usualHoursOf`). Under `#[cfg(test)]` the readings
  before this step are kept and asserted equal (principle 7): `active_on` over 210 odd records and 12 dates,
  each field a teacher or room holds, `ratio_need` over every pairing of odd ratios, and `judge_room`
  against the old code over 20 age group lists, 11 child counts, 4 nap windows and open and closed days (the
  same problems, errors and answers). Deliberate slips (the date ignored in `inactiveFrom`, a missing age
  group read as an invalid ratio, `ageGroupIds` without its default) fail them.
- **Regression results:** `cargo fmt`, `clippy` (native and WebAssembly) and `test` pass (33 tests in the
  library, the 13 trap tests, the rest unchanged). The random comparison finds no difference on its 3,000
  centers (1,455,502 questions). The case files pass (807); the record keeper's twin run finds no difference
  in 450 runs (21,280 calls); lint is clean.
- **Performance effect:** the benchmark's large center is within the Mac's noise of T18's, a little lower (a
  day planned, 31 days, 267 ms against 288; a pay period's hours 181 ms against 205; one run each). The
  WebAssembly is 3,082 bytes larger (449,700 against 446,618): the typed readers ride in beside the code they
  replace, and the old readings live only in the tests.
- **Remaining risks:** no answer changed that anything measures. `Room::read` works out its own hours and
  child count for every room, active or not (before, only for active ones, when judged); they can't throw, so
  only the work differs. Programs, program days, special days and the center are T20; `problem_subjects`,
  `requests.rs`'s room-out check and the stand-in covers still read their records' fields, as they are
  questions over the data as sent.

### T20. The audit's step 5, second half: programs, program days, special days and the center are read once

- **Issue:** step 5 of `rust-audit.md` section 2.3, the part T19 left: special programs, their days, special
  days and the center. The planner kept them as records and read their fields where used: the center's
  opening and closing (twice in `prepare`, and again for every room's own hours), its open weekdays, lead
  switch and cycle; each special day's date, repeat-until, skipped dates, closed, hours, rooms and
  no-new-time-off in `apply_special_days`, `special_times_refused`, `special_span` and `narrow_all` (once for
  the center and once for every room); each program's active, start, end, staff, age group and child count
  in `prepare_program_days`, `judge_program` and `public_place`; each program day's date, repeat-until,
  skipped dates, program and times in two passes of `prepare_program_days`. The "when does a repeating day
  fall" test and the "repeat-until can't be used" problem were each written twice (special day and program
  day).
- **Why it matters:** the same reading repeated is slow, and a second copy of "this day falls on this date" or
  "this repeat-until can't be used" is where the two kinds of day would drift apart.
- **Decision:** `records::Recurrence::read` reads a repeating day's date, repeat-until and skipped dates
  once; `occurs` (R23) and `until_refusal` (the R23 and R31 problem) are the one place for both kinds of
  day, and the `programDayOccurs` and `specialDaysOn` questions go through it. `records::SpecialDay::read` reads
  a special day once (id, when, closed, no-new-time-off, the two hours as `Time`s from T16, the rooms held as a
  `Result` so a TypeError "not a list" is raised where it was first read, and a missing record, which is
  refused where it is asked whether it applies). `plan::Program` and `plan::ProgramDay` read a program and a
  program day once, with the readers as before (`read_count`, `Time::read`); the program's record stays
  beside them for `program_where`. `plan::Center::read` reads the center once and without raising anything:
  its opening and closing as `Time`s (defaulted as `prepare` defaulted them, and a second pair for what a
  room's missing hours fall back on, which has a different default rule), the lead switch, open weekdays,
  cycle length, and the special days as a `Result`. `prepare` raises the center's times first (after the
  date) with `Time::get`, exactly where `to_minutes` threw, and `apply_special_days` raises the list's error
  where `items` threw. The center is shared as an `Rc` so `apply_special_days` can read it while changing the
  day. `RunningProgram.program` is a `Program`; `judge_program` and `public_place` read it. Kept exactly as
  before, each pinned by a test written and passed against the code before the change
  (`tests/program_center_traps.rs`):
  1. The order errors come in: the date, the center's opening, its closing, then lists that aren't lists or
     hold a null entry (teachers, rooms, age groups, usual blocks, meetings, absences, covers, overrides, day
     changes), then the special days (not a list; then a missing record or skipped dates that aren't a list,
     entry by entry in list order, before any is sorted; then a list of rooms that isn't a list, day by day in
     the order of ids), then programs, program days (not a list or a null entry; then a bad `skippedDates`
     entry by entry), then a room's age group list when the room is judged. Every pair of 33 ways to be wrong
     (hours that aren't times, lists that aren't lists, null entries, repeats that can't be used, duplicate
     programs, unknown programs) answers with the first.
  2. A special day or program day with hours that aren't times is a problem and not an error; the "Not a
     time" error `narrow_all` and the program-day times can raise is not reachable (a day is narrowed only
     after its hours passed the check), and stays written as `Time::get`.
  3. The center's opening or closing of "", 0, "0", false, true, a list, a number or text that isn't a time
     throws "Not a time" with the value as it came; only missing and null are midnight and the day's end, and
     only the center's own times are defaulted so (a room's missing hours fall back on the center's when it is
     truthy, else on midnight and the day's end).
  4. A special day with one hour given is read against midnight, or the day's end, only when the other is
     missing or null ("" or 0 for the other is "not a time"); both given are checked as a pair; neither is
     "nothingToChange"; a closed day, and one that takes no new time off and changes no hours, are not
     checked at all; an hour outside the usual span "widens"; a day that leaves none "ends not after its start".
  5. Special days narrow the center's hours and each named room's own, in the order of their ids (numbers
     beside text by `by_key`), a day naming rooms narrows only those, an empty list of rooms is the whole
     center, a room that isn't there or isn't active is flagged, and one that emptied the center's day is said
     once.
  6. A program is active unless its `active` is the boolean `false`; its times fill in what its day leaves out
     (whichever of the day's two times is truthy); a program id that is also a room's id shares its hours;
     two programs with one id keep the first and flag the second; programs run in the order of start, name
     (as people read names), id; a program that is not a record (0, "", true, a list) is a program with
     nothing set.
  7. The day's staff or age group of a program: exactly one of `staffNeeded` and `ageGroupId` must be
     given (`unclearNeed` otherwise); a staff count that isn't a whole number from zero is `badStaffCount`; a
     group that isn't there is `missingAgeGroup`, an unusable ratio `invalidRatio`, an unreadable child count
     `badCount`.
  Every answer, error and the order errors come in are unchanged.
- **Files:** `core/engine/rules/src/records.rs` (`Recurrence`, `SpecialDay`), `plan/mod.rs` (`Center`,
  `Program`, `ProgramDay`, `Ctx.center` and `RunningProgram.program` typed), `plan/prepare.rs`
  (`prepare`, `prepare_program_days`, `own_hours`, `apply_special_days`, `special_span`,
  `special_times_refused`), `plan/judge.rs` (`judge_program`, `public_place`), `plan/before_step_5b.rs` (new,
  test only: the old readings), `tests/program_center_traps.rs` and `tests/program_center_traps/` (new),
  `rust-audit.md` (step 5 marked done), the rebuilt `kvellRules.resource` and `kvellDoor.wasm`.
- **Tests added:** `tests/program_center_traps.rs` (9, recorded from the code before this step: 4,189
  lines, 1.4 MB of answers, over every odd value of the center's opening, closing, lead switch, open
  weekdays, cycle, week marks, special-day list and the center itself as a number, text, list, false or
  nothing; every odd value of each special day field and every pair of two hours, with rooms; every odd
  value of each program and program day field, every pair of a program day's two hours with and without the
  program's, repeating days and skipped dates; odd entries and combinations among special days and among
  programs and days; and every pair of 33 wrong sources (503 pairs), 10 triples, asked through `planDay`, `coverOptions`
  for a room and for a program, `couldGoIn`, `standInOptions`, `dayHours`, `usualDay` and `usualHoursOf`).
  Under `#[cfg(test)]` the readings before this step are kept (`plan/before_step_5b.rs`, and `records.rs`'s
  `step_5b`) and asserted equal (principle 7): `prepare` run both ways, switched by a test-only flag, over
  more than 1,500 special-day data sets and more than 1,500 program data sets (the problems, hours, rooms'
  hours, programs running and their order, or the error), `special_times_refused` over 3,600 hours and room
  lists, the center's own readings and every room's own hours over 12 odd rooms against about 230 odd centers,
  `judge_program` against the old code over 15 program shapes, 3 age group lists and 4 staffing levels, and
  `special_day_occurs`, `Recurrence` and `SpecialDay` over 3,000 records and 9 dates. Four deliberate slips
  fail them, three of them in the trap tests too: the other hour of a special day not defaulted when
  missing (4 of the 9 trap tests and 2 old-against-new tests), a skipped-dates list without its default (all 9
  and 5 old-against-new tests), a program's `active` read as truthy (all 9 and 2), and a room's fall-back
  taken from the center's defaulted opening (only the old-against-new test: it can't be reached from
  `prepare`, which throws on such a center first, so only a direct comparison sees it).
- **Regression results:** `cargo fmt`, `clippy` (native and WebAssembly) and `test` pass (40 tests in the
  library, the 9 trap tests of this step and the 13 and 9 before it, the rest unchanged). The random
  comparison finds no difference on its 3,000 centers (1,455,502 questions). The case files pass (807); the
  record keeper's twin run finds no difference in 450 runs (21,280 calls); lint is clean.
- **Performance effect:** the benchmark's large center is within the Mac's noise of T19's (a day planned, 31
  days, 267 ms against 267; a pay period's hours 180 ms against 181; one run each). The WebAssembly is 2,987
  bytes larger (452,687 against 449,700): the typed readers ride in beside the code they replace, and the old
  readings live only in the tests.
- **Seams for step 6 (not done here):** `Center::read` is already the date-independent reading step 6 asks
  for: it takes nothing but the center's record, raises nothing, and its parts (opening, closing, weekdays,
  cycle, special days) are what a day needs of it, shared by `Rc`. What still ties it to one day is
  `week_of_cycle` (read from `center.rec` for the date) and `apply_special_days`, which reads each special
  day's repeat and skipped dates against the date; both are the start of `Day::prepare`. The programs and
  program days are the same: `Program::read` is date-independent, `ProgramDay` and its `Recurrence` are
  read once, and only `occurs(date)` is the day's. `program_where` still reads the data's rooms for the room's
  name and so keeps `Program.rec`; a `Room` that held its name would let it go.
- **Remaining risks:** `Center::read` and `ProgramDay::read` read every special day and every program day
  (before only today's or the running ones were read for their hours): they can't throw, so only the work
  differs, and the benchmark shows no change. A day's hours that aren't times can't reach `narrow_all`'s
  `Time::get`; it is kept to throw where it did. Overrides, `requests.rs`'s special-day and `noNewTimeOff`
  checks, `why_closed`, `problem_subjects` and `special_day_dates` still read their records' fields, as
  they are questions over the data as sent (and overrides, whose times are read in `check_overrides` and
  `fine_slots`, are not on step 5's list).

### T21. The audit's step 6: a center is read once, and each day prepared from it

- **Issue:** step 6 of `rust-audit.md` section 2.3. `prepare` read, sorted and checked every teacher, room,
  age group, usual block, meeting and program for each date it was asked about, so a question that plans
  several days (`requestChecks`, up to 61; `nextOpenDay`) or one day twice (`dayHours`, `standInOptions`)
  did all of it again each time.
- **Why it matters:** of that work only which blocks, special days and program days fall on the date is
  the day's. The rest is the same for every date, and is most of what a long time-off request waits for.
- **Decision:** `plan::CenterRecords::read(data)` reads what doesn't depend on the date (the center, and the
  lists shared by `Rc`), and `prepare_day(&records, date)` makes a day of it. `prepare` and `analyse`
  are the two together. Named `CenterRecords`, not the audit's `Center`, since T20's `Center` is the center's
  own record. `requestChecks`, `nextOpenDay`, `dayHours` and `standInOptions` read once and share it; nothing is
  kept between questions. What a day changes is its own copy: the blocks' flags (each `UsualBlock` points at
  a shared `Block`), who is active (`Ctx.active`, in place of `Teacher.active`), the hours and the problems.
- **The order errors come in** is unchanged (audit 2.4). Reading raises only "records that aren't a record", which
  always came first. The teachers, rooms, age groups, usual blocks and meetings, read one after another with
  nothing of the date's between them, are one `Result`, raised after the date and the center's times; the
  programs and their days are a second, raised after the special days. Ids given twice are kept with each and
  added to the day's problems at the same point. `nextOpenDay` reads at the first day that isn't plainly
  closed, as before.
- **Files:** `core/engine/rules/src/plan/center_records.rs` (new), `plan/prepare.rs`, `plan/mod.rs`,
  `plan/locate.rs`, `cover.rs`, `hours.rs`, `requests.rs`, `lib.rs`, `plan/before_step_5b.rs` (test only),
  `tests/center_day_traps.rs` and `tests/center_day_traps/` (new), `rust-audit.md`, the rebuilt
  `kvellRules.resource` and `kvellDoor.wasm`.
- **Tests added:** `tests/center_day_traps.rs`, 3,803 lines recorded from the code before the change and
  committed first: the questions above over a two-week cycle in which one day has everything a day can change,
  with each list and center field missing or empty; and every way of 56 to be wrong, alone and in pairs.
  Three deliberate slips fail it: the usual day keeping its meetings, the lists raised before the date, the
  programs raised before the special days (the last two fail T20's traps too).
- **Regression results:** formatter, checker (native and WebAssembly) and every Rust test pass. The random
  comparison finds no difference on 3,000 centers; the case files pass (807); the record keeper's twin run finds
  none in 450 runs (21,280 calls); lint is clean. A further 24,000 generated questions of these kinds, over
  misshapen records, answer the same in the old build and the new, errors included.
- **Performance effect** (native, best of 5; 60 teachers, 15 rooms, 600 blocks): a 60-day request's checks
  13 ms to 3 ms; who could stand in 6.0 to 5.4 ms. On the benchmark's large center 31 days of hours take 161 ms
  against 180, and a day planned the same (263 against 262). The WebAssembly is 7,284 bytes larger (459,971).
- **Remaining risks:** `CenterRecords::usual_only` drops the meetings from lists read already, so records whose
  meetings can't be read are refused there where records without them would not be; `dayHours` plans the day as
  it stands first, which refuses them already. The programs are now read before the special days are known to
  be usable: only the work differs, not the answer. Week marks are still sorted for each date.

### T32. The last screens, the guard, and the tool taken away (D294, step 4)

- **Issue:** T31 made the tool and converted a pilot; this ticket finishes D294 ("Convert them all"): the remaining screens, Salesforce's own `kvellPart`,
  and what existed only for `.js` screens.
- **Decision and what was done:**
  - **All 91 remaining screen files are `.ts`:** 81 written by the tool and 10 by hand (kvellDailyView, kvellDateTime, kvellFile, importPlan, kvellLeave, kvellRoundUp,
    kvellRules, kvellSheets, kvellStandIn, kvellUsualSchedule; each reviewed by someone who did not write it, no must-fix left). `kvellPart` (Salesforce's own part file,
    outside the folder the proof reads) was converted by the tool: one comment, one `@param`. No `.js` source is left in any `lwc` folder (99 `.ts` files there).
  - **A guard on GitHub** (`scripts/typescript.test.js`): a `.js` or `.mjs` source file in any `lwc` folder outside `__tests__` fails, including a stale one beside a helper's `.ts`.
    Both cases, and a test file and a `.ts` that must pass, are planted in a temporary tree.
  - **Removed because only `.js` screens needed it:** the `.js` patterns in `tsconfig.json` (and `allowJs`, `checkJs`); `asSource` and `withoutExtension` in `scripts/lib/sourceFiles.js`
    (the scanning tests now name the `.ts`); the `// @ts-check` marker test in `scripts/types.test.js` (now: strict, no JavaScript in the checker, never told to look away, each `any` says why);
    short-list entries for removed code; the typing-batch route in `CLAUDE.md` and the skills (a "Comments only." output no longer stands in for the dry run). `same-code.mjs` stays, with `--copy`
    (the copy Salesforce is sent against the base) and its test; so do `deploy-copy.mjs` and `type-connecting-code/same-code.mjs --built`.
  - **Words:** the first pass fixed old `.js` names in `docs/rules.md`, `docs/protocol/import.md`, `docs/engineering/handoff.md`, the security checklist, `scripts/rules.test.js` and comments in kvellAcceptPlan, kvellSave and kvellPart, but not every one: an independent review found more (helper names such as `screens.js`, `leaveRequests.js`, `programs.js`, `placing.js`, `kvellPart.js`, `kept.js` in comments, and a test that read `kvellTimeOffForm.js`, which no longer exists). A second round fixed them and added a guard (`scripts/typescript.test.js`) that fails any file but this one's history that names a screen or helper by a `.js` that is now a `.ts`, bare names included; "Plain JavaScript" in screen headers is now "Plain TypeScript";
    the `// by hand:` prefix is gone, the reason stays. History in this file is as written.
  - **The tool and its proof are removed in the last commit of the branch, on its own:** `jsdoc-to-ts.mjs`, `prove-conversion.mjs`, their test, their CI and `.mac-checks` lines and the `@typescript/typescript6` dependency.
    The skill `write-a-screen-in-typescript` is now how to write and change a screen in TypeScript.
- **How it was proved:**
  - **The proof, run one last time before it was removed** (commit `8079e4d2`, base `3dc25f33`, `--also core/screens/lwc/kvellApp/__tests__/kvellAppWide.test.js`): exit 0, 91 `proved` lines, 29 notes, last line
    "91 file(s) proved: the same code, the same prose in the same places, the same types on the same things."
  - `same-code.mjs --copy 3dc25f33`: "754 files the same bytes, 94 the same code ... The copy is the same as the deploy folders on the base."
  - `npm run build:all` and `npm run trial:build` before and after: `same-code.mjs --built` says "Same code." for the preview, Windows, Cloudflare and the trial site.
  - `npm run -s types` and `npm run lint` clean; Jest on `scripts`, `salesforce/metadata`, `core/door`, kvellApp: all pass; the Node tests of same-code, deploy-copy and the hooks pass.
- **Mistakes found:** none in the proof's last run. (The changes after it are words, tests and `kvellPart`, whose conversion is checked by `--copy`, `--built` and the checker, not by the proof.)
- **Not checked:** the Salesforce dry run on the builders' org (needs its sign-in; the pull request says so), the full Jest suite and `core/engine/wasm/engine.test.mjs` (GitHub runs them), opening the screens in each part,
  and `kvellPart`'s one converted line by the proof (it is outside the folder the proof reads).

### T31. The tool that converts the screens, and a pilot of six files (D294, step 3)

- **Issue:** Greg decided (D294, "Convert them all") that every screen becomes real TypeScript. T30 did one by hand
  (`kvellMonth`: 39 lines). 90 component folders hold 97 more code files (about 52,000 lines, 7,957 JSDoc tags and 1,698
  casts); the pilot converts six, 91 remain; by hand that is thousands of edits, each a chance to change a word or the code. This ticket makes the move a tool and a proof,
  settles what a folder's move touches, and converts a pilot so the rest can be done side by side.
- **Decision:**
  - **The tool** (`skills/change/write-a-screen-in-typescript/jsdoc-to-ts.mjs`) reads each file with TypeScript's own parser and makes text edits only
    (never re-prints), so layout, descriptions and every other comment stay exactly as written. `@type`, `@param`, `@returns`,
    `@template`, `@typedef` (with `@property`), `@import` and casts `/** @type {X} */ (e)` become TypeScript syntax; a cast loses its brackets only where nothing needs them
    (`x as T`; `(a | b) as T` keeps them, since `|`, `&` and `^` bind looser than `as`, and so does a `return (` whose value starts on the next line); a `@param` with no words left is dropped, one with words keeps them
    (`@param name words`); a type of several lines is indented as the line it goes on. What it can't be sure of it **stops on, naming the line**, and leaves that file as it was: `@overload`, `Object`, `Function`, `?T`,
    `*`, `Array.<T>`, an `any` with no `any:`, a tag it can't place, two type comments for one thing, one comment holding both a typedef and a `@param`, and, as a last guard, **any `@param {`, `@returns {` or `@type {`
    that the output would still hold**. On all 91 files: **81 are written and 10 stop** (kvellDailyView, kvellDateTime, kvellFile, importPlan, kvellLeave, kvellRoundUp, kvellRules, kvellSheets, kvellStandIn, kvellUsualSchedule).
  - **The proof** (`prove-conversion.mjs`, held to its word by `prove-conversion.test.mjs`) was rewritten after an independent review showed the first one could be fooled (it saw 34% of the comments, counted words and types for the
    whole file without place or order, and passed swapped types, a dropped `?`, `!`, `satisfies` and call type arguments) and gave false alarms (18 on 83 files, 14 false). It now checks each converted file four ways, each anchored to a place in the code: the
    erased `.ts` is the same code as the `.js` (the same tree and the same tokens in order); every piece of prose in the comments (taken from a real parse) is there, word for word, before the same code token, and none is new; every type the comments held is
    written on the same parameter, field, variable, return, cast (covering the same expression), typedef, import or type parameter, with the same optional mark, and nothing new (no `?`, `!`, `satisfies`, `<T>x`, type arguments, default, member modifier,
    overload signature or `any`); no new silencing comment. It reads the commit, refuses a dirty tree, and fails for no files, a `.ts` with no `.js` on the base, and a lost `.js`. A `declare` field (a property the JavaScript only set with `this.x =` in a method)
    is new to the types and none to the code, so it is printed **with its type** for a person to compare, and fails when it has a value or `any`; a person's own annotation marked `// by hand: why` is printed the same way.
  - **How it was checked:** two independent reviews. The second ran the tool and got files byte-identical to this branch's, then found nothing wrong, weaker or misplaced in the 81 it writes; what it
    found was the layout (types stood above the header and the imports) and gaps in the proof for the files a person converts by hand. Both are fixed: a converted file opens with its header, then its imports, the
    `import type` lines merged by module, the types, then the code; and the proof now counts every type tag of the old comments, compares each `@overload` with its signature and a `@typedef` with `@template`
    with its generic type, fails any other file the branch changed (a shared type, an existing `.ts`, a `.d.ts`) unless named with `--also`, and prints every by-hand place and `declare` whole with its line, reason and old type.
    On all 91 files in a throwaway checkout: 81 written, 10 stopped; the proof passes all 81; the reviewer's comparison differs on 10 files only because a type's description moved with its type (38 descriptions, each above its type) or
    type imports of one module were merged (6 lines); every line of the 81 files is the same as the reviewer's conversion apart from blank lines, a lone `;`, indentation and merged type imports (30,141 lines, 0 different);
    `npm run types` gives the same 57 errors. Each change the reviewers planted is a case in `prove-conversion.test.mjs` (73 tests).
  - **Imports without an ending** (51 of them, between files of one folder, as `from './screens'`) stay as they are in the `.ts`: Salesforce resolves `./x` as `x.js`, so the text the copy
    sends is unchanged. Each reader resolves `./x` to `x.ts` when that is all there is: Rollup (`tsSiblings` in `core/build/screens.mjs`), Jest (already), `tsc` (Bundler resolution: already), the connector
    (`salesforce/connect/hooks.mjs`, new, with a test), and `deploy-copy.mjs` (now takes a helper `.ts` directly in a screen's folder, as `<name>/<file>.ts`).
  - **Converting a folder touches only that folder** (plus importer lines the tool prints): `tsconfig.json`'s `c/<name>` paths name the file without an ending and its `include` takes the screens' `.js` by one
    pattern (so the 91 per-file lines are gone); the tests that name a screen file by `.js` (`oneSavedLine`, `partWords`, `lists`, `styles`, `rules`, `salesforce/metadata`, `core/door/host`) read it through
    `readSource`/`asSource` in `scripts/lib/sourceFiles.js`, which finds the `.ts` (erased, so a scan sees the JavaScript); and `scripts/typescript.test.js` fails a name that points at nothing
    or an `import` of a `.js` that has become `.ts`. The five Node scripts that import a screen by name (`core/engine/compare`, `core/engine/wasm/engine.test.mjs`, `skills/test/morning-test`, `core/preview/demoRecords.js`,
    `core/preview/examples/make-examples.mjs`) have their import line rewritten by the tool, printed. No ticket number is needed per folder: one ticket (this one) covers the rest, and each batch's pull request names its proof.
  - **Dependency added:** `@typescript/typescript6` 6.0.2 (Microsoft's own package for TypeScript 6's JavaScript interface; the repository's `typescript` 7 is the native compiler and has no such interface). The converter and
    the proof use only its parser; nothing ships with it, and `tsc` still runs the repository's `typescript`.
- **The pilot (six files, five kinds):** `kvellLogo` (the smallest screen, one `@api` field), `kvellEngine` (a module with no screen, 6 importers, three of them Node scripts: their
  import lines now name the `.ts`), `kvellFirstSetup` + `setupCards` (a folder with a helper imported without an ending), `kvellRecords` (imported through `c/kvellRecords` by 32 files) and
  `kvellTeacherCard` (2,423 lines, the largest, a screen with `@api`, getters, setters and 134 type comments rewritten). All six are proved; `npm run -s types` is clean; lint is clean; the related Jest tests pass; the
  `--copy` comparison against the base says every converted file is "same code (erased from its .ts)" and ends "The copy is the same as the deploy folders on the base."
- **What the pilot taught:**
  - Two real gaps between JavaScript's checker and TypeScript: a property only assigned in a method (`this.kind = kind` in an `Error` subclass; `this.connected = true` in a screen) needs `declare kind: string | null;`. Both are in the
    pilot, both erased. Nothing else needed a hand edit; **`tsc` found no mistake in the code** of the six files.
  - The scanning tests read the screen's text with a pattern (`const API_NAMES = {`): a typed `const X: T = {` erases to `const X      = {`, so the patterns in `lists.test.js` now allow the blanks.
  - A mid-sentence tag (`... in. @param {KeyboardEvent} event` on one line) is a tag to TypeScript and a word to a reader; the tool now cuts the line there, and the proof does the same, so the words match.
  - `same-code.mjs --copy` did not know a base that already holds a `.ts` screen (it said `kvellMonth.ts` missing); fixed, so it can compare a later batch to a base that has earlier batches.
  - A cast inside a cast produced `((x as unknown) as T)`; it now writes `x as unknown as T`.
- **Files left for a person (the 10 that stop), with the reason:** `kvellDateTime` (`@overload`; imported by 67 files and the preview's `demoRecords.js`), `kvellRules` and `kvellSheets` (`@overload`; `kvellSheets` is imported by `make-examples.mjs`),
  `importPlan` (an `@overload`, and a comment with both `@typedef` and `@param`), `kvellLeave` (two `@type` comments on one field, line 153), `kvellUsualSchedule` (a comment with both `@typedef` and `@param`), `kvellRoundUp` (a `@type` on an object property and a comment
  with both), `kvellFile`, `kvellStandIn` and `kvellDailyView` (a `@type` above a function or statement). `kvellApp` (2,219 lines) and `kvellLeave` (2,284) are large: one batch each.
- **What `npm run types` shows after converting all 81 (57 errors, none a mistake in the code):** 51 properties set in a method that need `declare` (kvellApp 26, kvellSalesforceApp 9, kvellHistory 3, kvellHeading 3, kvellTeacherWeek 2, kvellRoomWeek 2, kvellPrintPlan 2,
  kvellHome 2, kvellCalendar 2); 3 `Set<unknown>` where the JavaScript checker read `Set<any>` (kvellRoomPopup 1, kvellUsualRooms 2); 3 where a bracketed parameter with a default is `T | undefined` to the JavaScript checker (kvellPrintDay 2, kvellSalesforceApp 1). The six
  in the last two kinds need a person's decision: the exact old type, never a looser one, no code change; the recipe says how and the proof lists each. The first run of this on the converted files found a fault in the checker's own setup instead: `npm run types` ran `tsc` from
  `node_modules/.bin`, where the converter's TypeScript 6 package puts its own, so CI (which installs fresh) failed on files that checked clean here; the script now names the repository's `tsc` (`node node_modules/typescript/bin/tsc`).
- **Proposed batches for the rest (by folder, none shares a file with another; each is proved by the same three commands; line counts are of the code files):**
  1. 33 small screens (about 4,900 lines): `kvellTimeOffPage` `kvellOverview` `kvellKept` `kvellChoiceKeys` `kvellLocations` `kvellDayLine` `kvellAskFirst` `kvellBar` `kvellSummary` `kvellPrintPlan` `kvellRemoveLocation`
     `kvellTypedField` `coverageHeld` `kvellCycleWeek` `kvellRelated` `kvellTimeField` `kvellFieldErrors` `kvellStandInDay` `kvellKeepFocus` `coveragePlaces` `kvellMonthDays` `kvellFormLink` `kvellSaveTracker` `kvellWords`
     `kvellTeacherPicker` `kvellPayrollHours` `kvellWhoOpens` `kvellNav` `kvellHistory` `kvellDraft` `kvellDateField` `kvellSave` `kvellHours`. The first batch, with its own dry run.
  2. 14 (4,700): `kvellRoomFacts` `kvellWhere` `kvellSearch` `kvellTimeOffForm` `kvellHeading` `kvellNewYear` `kvellPrintDay` `kvellRoomWeek` `kvellCoverSession` `kvellFilePanel` `kvellTeachers` `kvellEarlyBreaks` `kvellErasePerson` `kvellShiftSwitch`.
  3. 9 (4,500): `kvellCalendar` `kvellWriteMessage` `kvellAcceptPlan` `kvellEditorSession` `kvellAutosave` `kvellPlacing` `kvellMeetings` `kvellChangeWords` `kvellDateTime` (by hand: overloads).
  4. 7 (4,400): `kvellSpecialDayEditor` `kvellStandIn` (by hand) `kvellCalendarRules` `kvellUsualSchedule` `kvellCalendarFile` `kvellCalendarPlan` `kvellCalendarFileDrop`.
  5. 6 (4,900): `kvellRules` (by hand) `kvellGrid` `kvellMessageWording` `kvellUsualRooms` `kvellHome` `kvellDailyView` (by hand).
  6. 5 (4,900): `kvellSheets` (by hand) `kvellFile` (by hand) `kvellRoundUp` (by hand) `kvellDates` `kvellRoomPopup`.
  7. `kvellSalesforceApp` `kvellToSend` `kvellMessages` (3,600). 8. `kvellApp` (2,300; first read in the real preview). 9. `kvellImport` incl. `importPlan` (2,700; one overload by hand). 10. `kvellSchoolYear` (2,800; `programs`, `placing` helpers).
  11. `kvellLeave` (3,300; `leaveAbsences`, `leaveRequests`, `leaveShared` helpers, the most helper imports). 12. `kvellRooms` `kvellTeacherWeek` `kvellSetup` (4,900), the last, with its own dry run.
  Each is a pull request a reviewer can read as: the proof's output, the `--copy` output, and the places done by hand. A batch is independent of the others, so several can be made at once; a batch must
  start from a main that has the ones before it only for the files it shares (none).
- **Salesforce dry run:** recommended: the first and last batch get their own; a batch between whose `--copy` output has only "same bytes" and "same code (erased from its .ts)" writes that on its pull request instead.
  The coordinator confirms this before it is used.
- **Tests added:** `skills/change/write-a-screen-in-typescript/prove-conversion.test.mjs` (the tool converts a screen with each kind of type; the proof fails for a dropped, reworded or added word, a changed line of code, a
  changed or new type, a new `any`, a silencing comment; the tool stops on `Object`, `?T`, `@overload` and names the line); `scripts/typescript.test.js` (a screen file named by path points at something; an
  import names the file exactly); `salesforce/connect/hooks.test.mjs` (a helper imported without an ending resolves to its `.ts`); `deploy-copy.test.mjs` (a helper `.ts` in a screen's folder is taken, any other `.ts` is refused);
  `scripts/types.test.js` and the other scanning tests read through `readSource`.
- **Regression results:** `npm run -s types` clean; lint clean; Jest on the six screens' own tests and the scanning tests (types, typescript, lists, oneSavedLine, partWords, styles, rules, skills, door, salesforce/metadata): 424 pass at the pilot; the connector's
  hooks and deploy-copy and same-code Node tests pass; the preview builds; `--copy` against the base: 842 files the same bytes, 6 the same code. Not run here: `core/engine/wasm/engine.test.mjs` (needs the Rust
  WebAssembly build: its import of the `.ts` loads), the full Jest suite, the Salesforce dry run (no `sf` here: a stand-in was first on `PATH`). GitHub runs the full suite.
- **Remaining risks:** the proof's comparison of prose is per place, so the order of two pieces of prose that stand before the same code token is not checked (each is checked for its words); types are compared as text with spaces taken out, so `A|B` and `B|A` count as two (it errs towards
  failing); a `// by hand:` marker excuses one type on its line, so a person's reason is read, not proved. A `declare` field is read by a person. A screen whose Node script import is rewritten to `.ts` needs Node 22.18 or later to run that script directly (`.nvmrc` says which Node the repository uses).

### T30. One screen in real TypeScript, as a trial (D294, step 2)

- **Issue:** Greg decided (D294) on one set of code in TypeScript, the connecting code first (T27, T28), then ONE
  screen as a trial, then he decides about the rest (he decided: convert them all, below). This is the trial: what it takes, what it gives, what it costs.
- **The screen: `kvellMonth`** (Coverage's month to choose a day from, D194). Why this one: it is a real visual component
  (a template, three `@api` fields, one `@api` method that reaches `this.template`, two events, `pick` and `close`), it
  is used on every part (Coverage's date in `kvellApp`, which every part shows), it has a test file, and it is 42 lines
  with no imports of its own beyond `lwc`: the smallest screen with all of that. Smaller ones either have no event
  (`kvellLogo`, 14 lines) or no test (`kvellOverview`, 30 lines).
- **Decision:** its `.ts` is the only source (`git mv`, no `.js` beside
  it); every part gets it through the one build step that erases types (T27). Salesforce is the exception and gets a
  copy: `salesforce/skills/deploy-to-org/deploy-copy.mjs deploy ...` makes a fresh copy of the folders
  `sfdx-project.json` lists in a new folder outside the repository, writes each screen's `.ts` as its erased `.js`,
  runs `sf project deploy start` with the given options inside it, and removes it. It is never kept, so it can't be stale.
  Chosen over the alternatives: a committed generated `.js` (two sources, goes stale: refused), a build that writes
  `.js` beside the `.ts` in the repository (the same, and `sf` run in the repository would send a mixture), and
  Salesforce's own TypeScript support (refused `this.template` and `this.dispatchEvent`, 2026-12-14).
- **What the one screen needed (counts from the change):** 1 file moved (`kvellMonth.js` to `.ts`: 14 lines out, 11 in
  for the 39-line file, 8 lines of JSDoc type comments gone); in the shared pieces, `core/build/screens.mjs`
  (finds `<name>.ts` as well as `.js`, and fails if both exist), `salesforce/connect/hooks.mjs` (the same, for the
  connector's Node), `eslint.config.js` (one pattern: `.ts` screens get the decorator parser), `tsconfig.json` (the
  screen's `paths` line names the `.ts`; its `include` is one pattern for every `.ts` under an `lwc` folder, so a later
  screen needs no line), `scripts/types.test.js` (the `c/` mapping test takes either extension). Jest needed nothing (its transform for `.ts` was in T27); Windows, Cloudflare, the trial site and the
  preview needed nothing beyond `screens.mjs`. For Salesforce: `deploy-copy.mjs` (new; 128 lines first, 294 after review) and its test (9
  tests first, 21 after review), `lookup-variant.mjs` (its `--whole` variant takes each folder through the same copy), `same-code.mjs`
  (new `--copy` mode), the `deploy-to-org`, `deploy-main` and `add-locations` skills, `handoff.md`, `CLAUDE.md`, the new
  skill `skills/change/write-a-screen-in-typescript`, `ci.yml` and `.mac-checks`. And **tests that list a screen's
  files by `.js` quietly left the screen out** (in `consistency`, `styles`, `oneSavedLine` and `partWords`: 19 changed
  lines; the review found two more in `styles`, one in `skills.test.js`, and the walker of `rules.test.js`, which read
  `.js` alone and so never looked at a `.ts` for the forbidden imports): they now take `.ts` too, with a guard
  (`scripts/typescript.test.js`) that fails one that doesn't. That was the most
  surprising cost: nothing failed, the screen was just no longer checked.
- **What the other 97 would need (counts from the code):** 98 screen files hold code (90 component folders; 49 of
  the 97 JavaScript files are classes of `LightningElement`, 48 have `@api`); 97 are still JavaScript, all marked `// @ts-check` (52,410
  lines). Their types today are 7,957 JSDoc tags (3,290 `@type`, 2,914 `@param`, 997 `@returns`, 504 `@typedef`,
  225 `@import`, 27 `@template`) on 7,554 lines, and 1,698 casts written `/** @type {X} */ (value)`. Each would be
  rewritten by hand or by a script into TypeScript syntax, then checked to be the same code (the `--built` and
  `--copy` comparisons). Also not exercised by this trial: 26 relative imports between files of one screen folder are
  written without an extension (15 in code, 11 in JSDoc comments, such as `from './screens'`); Rollup's LWC resolver and Salesforce read those as `.js`, so each
  helper module that became `.ts` would need either an extension in the import or a resolver change. `kvellMonth` has none,
  so this is unknown, not tested. Class fields set later (not `@api`) would need `declare`.
- **What real `.ts` gives over today's JSDoc types:** the same checker, `tsc` strict, already checks every one of the 97
  (it reads the JSDoc), so no mistake class is newly found; this trial found none. What `.ts` gives is syntax: types
  written where they apply, not in comment blocks above, and no `/** @type {X} */ (...)` double brackets for casts
  (`as X` or `!`); `declare`, `satisfies`, generics and overloads are easier to write. A file is checked because it is
  `.ts`, not because it carries a marker comment (today `scripts/types.test.js` already fails a `.js` marked and not
  checked, or the reverse). It is readability for the people who write the screens, not safety or speed.
- **What it costs every day:**
  - **Every Salesforce deploy and dry run goes through one wrapper command** instead of `sf project deploy start`
    alone (about 0.15 seconds to make the copy). Run in the repository by mistake, `sf` meets a `.ts` screen with no
    `.js`, which Salesforce refused in 2026-12-14's dry run for exactly this screen's kind of code; it was not tried
    again here (no `sf`), and the dry run below includes the check.
  - The Salesforce editor tools (VS Code's "Deploy this source file", the CLI's one-file deploys of `core/screens`)
    do not work on a `.ts` screen. Retrieving the screen from an org writes a `kvellMonth.js` beside the `.ts`, and the
    next build then stops, in words, until it is deleted (`change-kvell` step 4 says how the change goes back into the `.ts`).
  - **Error line numbers are kept:** types are blanked out, not removed, so a line and column in Jest, in the browser
    and in what Salesforce is sent are the line and column of the `.ts` (the built files carry no source maps either way).
  - Nothing lost in behaviour: the preview, Windows, Cloudflare, trial site and Jest bundles are the same code as
    before by the comparison (`same-code.mjs --built`), and the real preview was driven (open the month, `focusDay`,
    arrow key, Escape, pick a day).
  - One more place to remember: a tool that lists a screen's files by `.js` (seen here: tests in four files) silently skips
    a `.ts` until it is told. After review the guard reads every test and tool under `scripts/`, `salesforce/`, `core/`,
    `skills/`, `windows/` and `cloudflare/` and fails a `.js`-only file pattern that is not on its short list with a reason;
    the way to list files is `scripts/lib/sourceFiles.js`.
  - Nothing is installed or added: no dependency, no new Node floor beyond T27's (22.13 to build; `.ts` run by Node
    itself needs 22.18). But the copy erases types with the Node that runs it, so `deploy-copy.mjs` stops unless that Node
    has `.nvmrc`'s major version (this Mac's own is 26; the command is `npx -y node@22.23.5 ...`, or `--this-node-anyway`).
- **Greg's decision (D294, 2026-12-23), in place of my verdict:** after reading the result and my recommendation to stop
  at the connecting code, Greg decided: "Convert them all". The question is closed; how to do it safely is T31. The
  counts and costs above stand: the checker already checked the 97 as strictly, so what `.ts` gives is how the code reads,
  and what it costs is the copy step on every Salesforce deploy, the extensionless imports, and tools that list a
  screen's files by `.js`.
- **Checked:** off Salesforce: `npm run -s types`; `npm run lint`; Jest on the screen (4 tests, 3 new for the
  `@api` fields' defaults, the `this.template` method and the events) and on the scripts that scan screens; 9 Node tests of
  the copy; `same-code.mjs --copy afa32d13` (847 files the same bytes, 1 the same code written from a `.ts`, "The copy
  is the same as the deploy folders on the base."); `same-code.mjs --built` on the preview, Windows, Cloudflare and trial
  builds against builds of the branch's parent (all "Same code."); the real preview.
- **The Salesforce dry run (run by the coordinating session at `cbf5485a`, through `deploy-copy.mjs`): passed, 394 of 394
  components and 493 of 493 tests.** Without the copy, Salesforce refused `kvellMonth`, but only for `this.template` and
  `this.dispatchEvent`, not for being a `.ts`: so a `.ts` screen using neither might get through, and the first version of
  this ticket, the script's header and the skills were wrong to rely on that refusal to stop a deploy from the repository.
- **A deploy from the repository is stopped by us, not by Salesforce:** the repository's `sfdx-project.json` ends with a
  package folder that is never there (`run-salesforce-deploys-through-salesforce-skills-deploy-to-org-deploy-copy-mjs`), and
  `deploy-copy.mjs` writes the real file, without that entry, into its copy. (The first idea was to leave no project file in the
  repository; `sfdx-lwc-jest` reads `sfdx-project.json` from the working folder by that name to find the screens, so Jest
  would break.) Everything else that reads the file filters that folder out or needs only the real ones: the copy,
  `lookup-variant.mjs`, `same-code.mjs`, their tests and `scripts/skills.test.js`. The Apex-only dry run, the private-locations
  deploy and the retrieve of a center's changes read the repository's folders, so they go through the copy command too
  (their skills say so). **Not provable without `sf`:** that the CLI refuses a project with a missing package folder (it does,
  to my knowledge, naming the folder; `deploy-copy.test.mjs` holds only that the entry is there and the folder is not). To try:
  from the repository's folder, `sf project deploy start --target-org kvell --dry-run` (and once with `--source-dir core/screens/lwc/kvellMonth`)
  must end in an error naming that folder, with no job id; if either starts a job, stop and tell me. **`sf project deploy report`,
  `resume`, `cancel` and `quick` are not left to that:** whether they, run in the repository, are refused too was not known, so
  `deploy-copy.mjs` runs them as well (`report`, `resume`, `cancel`, `quick`), in a small temporary project outside the
  repository, with `--target-org` required.
- **Not checked:** the screen check (pixel comparison, GitHub's Linux machine): the bundle is the same code, so no change
  is expected. The full Jest suite (GitHub runs it). The 26 extensionless imports (T31).
- **For the Salesforce dry run of the latest head** (a clean checkout; no other `sf` deploy at the same time):
  `npx -y node@22.23.5 salesforce/skills/deploy-to-org/deploy-copy.mjs deploy --target-org kvell --dry-run --test-level RunLocalTests --async`
  from the repository's folder (`npx -y node@<the version in .nvmrc>`: on another major version of Node it stops and says so). It prints
  `Sending a fresh copy of the deploy folders (1 screen(s) from TypeScript: core/screens/lwc/kvellMonth/kvellMonth.js) from <a folder under the system temp folder>`
  on stderr and then the CLI's job id; the folder is gone when it ends, or when it is stopped. Read it with
  `npx -y node@22.23.5 salesforce/skills/deploy-to-org/deploy-copy.mjs report --job-id <id> --target-org kvell`
  at most every 5 minutes; it should end `Succeeded` with 394 components and 493 tests, as at `cbf5485a`.
- **Review of the pull request, and what was done (T30, round 2):**
  1. A `.ts` screen could fall out of the type check unnoticed (its `include` line removed, `const planted: number = "x"` in it:
     `tsc` and the test both passed). `tsconfig.json` now includes `core/screens/lwc/**/*.ts` and Salesforce's own `lwc` folder by
     pattern, and `scripts/types.test.js` fails for any `.ts` under any `lwc` folder that no entry names or that `tsc --listFilesOnly`
     doesn't list. Tried: with the pattern removed and the planted line in, `tsc` passes and the test fails; with it in, `tsc` reports TS2322.
  2. Seen on the real CLI by the coordinating session (clean checkout of `5a5a853d`): `sf project deploy report --job-id <a finished job> --target-org kvell`
     run in the repository exits 1 with `MissingPackageDirectoryError`, even for a finished job; from another folder with a normal
     `sfdx-project.json` it works (`sf data query` and `sf apex get test` work from the repository; `cancel`, `resume` and `quick` were not tried).
     So `report`, `resume`, `cancel` and `quick` go through `deploy-copy.mjs` in a temporary project (see above); the skills (`deploy-to-org`,
     `deploy-main`), `handoff.md` and this ticket name them that way.
  3. `scripts/types.test.js` holds a `.ts` screen to no `any` without `any:`, no `@ts-ignore`, `@ts-expect-error` or `@ts-nocheck`;
     `scripts/rules.test.js`'s walker (which read `.js` alone) reads `.ts` too, so the forbidden import of the rules in JavaScript and
     the rules asked in pieces are refused in a screen's `.ts`. Each has a planted case.
  4. One shared helper, `scripts/lib/sourceFiles.js`, lists source files (`.js` and `.ts`); the guard in `scripts/typescript.test.js`
     reads the tests and tools of `scripts/`, `salesforce/`, `core/`, `skills/`, `windows/`, `cloudflare/` and fails on a `.js`-only pattern
     unless it is on a short list with a reason. Planted: a recursive walker `/\.[cm]?js$/.test(e.name)`, and a folder held in a variable.
     It found three more places that left `.ts` out (`styles.test.js` twice, `skills.test.js` once), now fixed.
  5. `deploy-copy.mjs`: removes the copy when interrupted (SIGINT, SIGTERM; the signal goes on to `sf`, which is waited for) and when
     making it fails; its own line is on stderr, so `--json` parses; says so when `sf` isn't found; takes `-o kvell` and `--target-org=kvell`;
     refuses an org other than `kvell` unless `--other-org` is given (a center's own org has its own alias: `deploy-to-org` and
     `build-to-order` use `deploy-copy.mjs` for it with that flag); refuses, in words, a path that points into the repository
     where the copy isn't used, and makes `--results-dir` and `--output-dir` land where the command was run.
  6. `same-code.mjs --copy` fails for a file that is only in the copy (untracked, so on no commit), and no longer reads the project
     file as changed once the repository's own `sfdx-project.json` (with its stop entry) is the base.
  7. The Node: the copy refuses a Node whose major version isn't `.nvmrc`'s. Both versions erased every one of the 26 `.ts` files of the
     repository (not `.d.ts`) byte for byte alike: Node 26.11.1 and Node 22.23.5 (`npx -y node@22.23.5`) give the same SHA-256 for each.
     The refusal is for what a later Node might change, not for a difference found.
  8. The stale words in the skills after D294 ("Convert them all"), "see below" in `deploy-to-org`, `change-kvell` step 4 (how a
     change retrieved as `.js` goes back into the `.ts`), these numbers, the header of `salesforce/connect/hooks.mjs`, and a test that
     a `.js` beside a `.ts` is refused there.
- **Second review, a small last round:** (1) the tests of `deploy-copy.mjs` could not be sure of never reaching a real `sf`; during the
  first round one run did, without the stand-in on the PATH: a check-only deploy reached the org and was cancelled by the coordinator.
  Now one helper gives every run a PATH of the stand-in's folder (or no `sf` at all, for refusals) plus `/usr/bin:/bin`, and checks
  that `sf` resolves to the stand-in. (2) A deploy that ends in an error prints that it may have been sent and to look at the org's
  deploy list. (3) The Node check and the copy are only for what erases types (a `deploy` without `--metadata-dir`, `make`,
  `lookup-variant.mjs --whole`). (4) Paths are compared with links and `..` resolved; `-okvell`-style options are refused. (5) A second
  Ctrl-C ends `sf`; SIGHUP is handled. (6) The scanner guard also catches `path.extname`, `slice(-3)`, `split('.').pop()` and a bare
  `/\.js/`, its short list is a JSON file with no empty entries, and `skills.test.js`'s `--no-sandbox` scan and `eslint.config.js` read
  `.ts` (and `force-app`'s) too. (7) The skills name `--other-org` for a center's own alias and say where `retrieve` is run.

  Left to T31: helper `.ts` files inside a screen's folder, imports without an extension, tools that import a screen by its `.js` name.
- **Files:** `core/screens/lwc/kvellMonth/kvellMonth.ts` (and its test), `core/build/screens.mjs`, `salesforce/connect/hooks.mjs`,
  `salesforce/skills/deploy-to-org/deploy-copy.mjs` and its test, `salesforce/skills/add-locations/lookup-variant.mjs`,
  `skills/change/type-a-screen/same-code.mjs` and its test, `skills/change/write-a-screen-in-typescript/`, `eslint.config.js`, `tsconfig.json`,
  `scripts/lib/sourceFiles.js`, `scripts/{types,typescript,rules,skills,consistency,styles,oneSavedLine,partWords}.test.js`, the skills and docs named above, `ci.yml`, `.mac-checks`.

### T29. The side column's shadow: end the range well past the last scroll position, and give the keyframes a plateau

- **Issue:** T25's fix for the shadow staying over the top of the side column (scrolled to the very bottom, content
  shrinks so it stops scrolling) failed in Chrome 159. It ended the scroll animation 0.05 px past the last scroll
  position, a margin that worked in Chrome 156 and that Chrome 159 rounds away: at the bottom the animation is
  "finished" (progress 1) and keeps its last frame, so the shadow stayed after the shrink. Tried on the real Teachers
  screen (Ellis Gorsemoor's card, Contact folded open, scrolled to the bottom, then folded) at scales 1, 1.25, 1.5 and 2
  and at 90% and 110% zoom: every one failed, the same as with no range at all. The guard test passed, since it only
  read the stylesheet's text.
- **Decision:** the range ends 0.5 px past the last scroll position (`animation-range: 0 calc(100% + 0.5px)`; 0.1 px
  and more worked in every measurement, 0.05 px at none), and the keyframes no longer need the bottom to land on 100%:
  0% lower shadow only, 1% to 95% both, 97% to 100% upper only. The edges that are not wanted are the same shadow with
  no ink (`--kv-shadow-more-above-none`, `--kv-shadow-more-below-none`), so every keyframe lists the same two shadows and
  the browser fades between them. No plainer way was found: the shadow has to follow the column's own scroll, which only a
  scroll-driven animation does. A container query on the column's scroll state was not tried.
- **Measured** (Chrome 159.0.8154.113; the upper and lower shadow's strength, 1 = full, at the column's top, middle,
  bottom and after the shrink; the same at every scale and zoom): overflow 3 px: bottom 1 / 1; 6 px: 1 / 1; 10 px: 1 / 0.88;
  16 px: 1 / 0.02; 20 px, 300 px, 1000 px: 1 / 0. Fractional overflows (card heights of 6.3, 20.4, 20.7, 300.7 px) behave as
  the whole ones (the browser rounds the scroll distance to a whole px). In a long column the lower shadow is gone a
  little before the end: with 300 px it is full 20 px from the end, 0.24 at 10 px, 0 at 5 px; with 1000 px it is 0.52 at
  40 px from the end, 0.02 at 30 px. Top: lower only, middle: both, no overflow: none, after the shrink: none, in all 60
  runs (6 scales and zooms, 10 overflows each).
- **Files:** `core/screens/lwc/kvellStyles/kvellStyles.css`, `skills/design/styling-conventions/SKILL.md` (the two new
  tokens), `scripts/styles.test.js`, `docs/protocol/screens.md` (SHOW-167 now says the lower shadow may go a few px early
  in a long column and may stay at the end of a very short overflow), `skills/test/screen-check/screens.mjs` (the Teachers
  card's side column is measured at its top, middle, bottom and after a shrink, and it throws at 1180px and up if it finds no column or the column won't scroll (below that the panel is a drawer, so it measures only if the column scrolls); run against main's stylesheet it fails with
  "above 1.00, below 0.00 (wanted 0,0)", against this one it passes, and all 11 pictures of that screen are unchanged). GitHub's check then showed two others changed,
  1440-teachers-erased-top and -bottom: the approved ones had been taken with the stale shadow above the erased person's
  card, and it is gone from the new ones, so they were accepted.
- **Not checked:** Safari, Firefox, older Chrome (none was cached); Chrome's own zoom (scale and zoom were emulated with
  the device's pixel ratio and window size); Windows scrollbars. The full Jest suite, `build:all` and the Rust checks are left
  to GitHub. Needs the Salesforce dry run (a shared stylesheet ships there).

### T28. The connecting code in TypeScript, part 2: `windows/` and `salesforce/connect/` (D294)

- **Issue:** T27 (#327) set the build step and moved `core/door` and `cloudflare`. This moves the rest of the production code outside the screens that was untyped: `windows/{server,store,apex,app,part}`, and `salesforce/connect/{cli,mcp,rules,salesforce,session,tools}`.
- **Decision:** the same rules and build step as T27 (`skills/change/type-connecting-code`); `git mv` renames, imports named with `.ts`, types written only, no behaviour change. `hooks.mjs`, `kvell.mjs` and `kvell-mcp.mjs` stay plain JavaScript at their paths: they run before the hooks that read TypeScript exist, so on Node 22.15 to 22.17 (which only have hooks, not `.ts` support) they must be JavaScript. The one change in them: `hooks.mjs`'s `load` erases the types of the connector's own `.ts` files (`core/build/eraseTypes.cjs`), and the two entry points import `./session.ts` and the like. The sign-in is unchanged: `salesforce.ts` is the same code as before (the `sf` login's stored token is never read, kept or sent by Kvell; bodies go by standard input), shown by `same-code.mjs`.
- **Typing:** Node's pieces Kvell uses are declared by hand in `core/types/node/node.d.ts` (Node's own type package would change how the screens are checked: its `setTimeout` gives a `Timeout`, where two screens say a `number`). `core/door/memoryDoor.d.ts` gives the in-memory door a declared interface where `windows/server.ts` imports it (the file itself stays JavaScript until the keeper in Rust replaces it). The connector reads the screens' own typed JavaScript (`c/kvellRules`, `c/kvellSave`, ...) and so is checked against it. Outside data (what `sf` prints, a JSON-RPC line, an HTTP body, SQLite rows) is `unknown`, cast where the code already counts on its shape, each with a reason. No `any`, no `@ts-` switch.
- **Real mistakes the checker found:** none to fix here. Seams worth knowing, listed not fixed: `callTool` takes `args ?? {}` in one place and `args[k]` straight in another, so a `null` would throw at the second (no caller passes `null`: the command line gives an object, MCP gives `params?.arguments ?? {}`); `draftOf` is declared to answer `null` for no request and is used on a request that is always there; kvellSave's own declared `Records` and the `Door` answer types name fewer fields than the code reads, so `session.ts` and `tools.ts` carry casts where it reads them (listed in the diff by "a cast"); the saved line numbers in the security checklist for `windows/server.mjs` were already 10 to 25 lines out on main (they pointed at comments); all are re-pointed to the lines the sentence names.
- **Checked:** see the pull request.
- **Not checked:** comments in files Salesforce deploys still name the old file names, left for the next dry run (`kvellAcceptPlan.js` names `salesforce/connect/tools.js`, `kvellSave.js` names `salesforce/connect/session.js`, `kvellPart.js` names `windows/part.js` and `cloudflare/part.js`); the Node tests of `windows/` need Node 22.18 or later (they import `.ts`), as `npm run windows` does, while the connector's commands and `hooks.test.mjs` pass on 22.15.1, 22.17.1 and 22.23.5; the packed one-file Windows program (`build.sh` needs an official Node with `--build-sea`: the Homebrew Node here refuses, and 22.23.5 has no `--build-sea`; the bundle it packs, `windows/dist/server.cjs`, was started and answered a change); the connector against a real Salesforce org (nothing signed in; its tests run against the fake org).
- **Review fixes:** (1) Node's globals (`process`, `Buffer`, `require`) were declared for every file in the one tsconfig, so a screen or the Cloudflare Worker using them by accident passed `npm run types`; now only `tsconfig.node.json` (`windows/`, `salesforce/connect/`, `core/door` and `core/types/node/`) has them, `npm run types` runs both configs, and `scripts/types.test.js` plants `process.pid` in a screen and in `place.ts` and shows the checker refusing both (TS2591). No import was added, so the emitted code is unchanged (the built Windows and Cloudflare folders compare as the same code against the build before this commit). (2) `windows/package.json` and `core/door/package.json` (`"type": "module"`, nothing else) end the MODULE_TYPELESS_PACKAGE_JSON notice at every start of `npm run windows`; Jest, rollup, the Node tests and the packed program's bundle (`server.cjs`) are not affected (all run), and neither folder is a Salesforce deploy folder (`core/door/cases` is, but only its own files are sent). (3) `hooks.mjs` compares folders with a trailing slash; `ChildProcess`'s streams are `| null` in the declarations, and `salesforce.ts` says with `!` that it asked for pipes.
- **One behaviour changed (found by GitHub, which runs `windows/server.test.mjs` before anything is built):** `asset()` in `windows/server.ts` looked for `app.js` in `windows/dist`, then beside itself; unbuilt, the second found the screens' source `windows/app.js`, which the tests used. That file is now `app.ts`, so an unbuilt Windows server (and its tests) refuses in words, `app.js is missing: run npm run windows:build first.`, instead of handing a browser source it can't run. Kept on purpose. GitHub's checks and `.mac-checks` run `npm run -s windows:build` before the Windows tests; `asset()` is exported with a folder argument for the tests, and a test shows the refusal (even with an `app.ts` beside). Others of the kind, looked for: every name built at run time or fallback in `windows/`, `salesforce/connect/`, `core/door`, `cloudflare/` (only `asset()` is one: the rest import by fixed name), and every step of the checks job that touches these parts, run in a clean checkout with nothing built on Node 22.23.5 (lint, types, the Node tests of `cloudflare`, `trial`, `hooks`, both same-code tests, `eraseFuzz`, `build:all`): all pass unbuilt except the Windows tests, now built first. The full Jest suite was not run there (GitHub runs it before any build and passed).
- **Why no Salesforce dry run:** no file under `salesforce/force-app`, `core/screens` (outside `__tests__`) or `core/door/cases` changes in T28; the files it does touch there are tests in `__tests__`, which `.forceignore` leaves out of every deploy. The three comments naming old file names are left, so Salesforce gets exactly the code it has.
- **Files:** `windows/*.ts`, `salesforce/connect/*.ts`, `salesforce/connect/hooks.mjs`, `core/types/node/node.d.ts`, `core/door/memoryDoor.d.ts`, `tsconfig.json`, `eslint.config.js`, `scripts/types.test.js`, the security checklist.

### T27. The connecting code in TypeScript: the build step, `core/door` and `cloudflare` (D294)

- **Issue:** Greg decided (D294) on one set of code in real TypeScript with a build step that produces plain
  JavaScript, the connecting code first. The code that runs in production outside the screens was untyped. This
  ticket settles the build step and moves `core/door/{host,kept,rustDoor}` and all of `cloudflare/` (and
  `cloudflare/trial`'s two files). T28 moves `windows/` and `salesforce/connect/`. `core/door/memoryDoor.js` is not
  moved (Rust replaces it); it has a declared interface where it is imported.
- **Decision, the build step: Node's own type stripping (`module.stripTypeScriptTypes`, mode `strip`)**, wrapped
  once in `core/build/eraseTypes.cjs`, which serves every consumer: Rollup (a plugin, before `lwc()`), Jest (a
  transformer that erases, then hands over to `@lwc/jest-transformer`), ESLint (a processor that erases first), Node
  run directly (Node 22.18 and later runs `.ts` itself) and Wrangler (its own esbuild erases the same types).
  It only erases types and puts blanks in their place, so every line and column stays where it was, and `@api`
  decorators pass through untouched, which the later screen trial needs. Nothing is written to disk, so no emitted
  file sits beside its source and no build output is committed. `tsconfig.json` gains `erasableSyntaxOnly`,
  `verbatimModuleSyntax` and `allowImportingTsExtensions`: no enums, namespaces or parameter properties, types
  imported as types, imports written with `.ts`. No dependency was added, so `scripts/audit.mjs` is unaffected
  (not run: nothing in `package-lock.json` changed).
- **Tried:** (1) `tsc` 7 as the emitter (`--erasableSyntaxOnly --rewriteRelativeImportExtensions`): works for
  plain code, but lowers `@api` decorators into `__esDecorate` helpers (unusable for Salesforce's LWC compiler),
  reformats the code and needs an output folder. (2) Babel's TypeScript preset: only present as a dependency of
  `@lwc/jest-transformer`, not installed at top level; adding it is a new dependency for what Node does itself.
  (3) esbuild: already inside Wrangler and used there, but not a top-level dependency for the rest. Node's
  stripper is used by the others through one file, so there is one behaviour.
- **Old Node (by running each):** 22.23.5 (`.nvmrc`) strips and runs `.ts` by itself. 22.17.1 has
  `stripTypeScriptTypes` and `registerHooks` but does not run `.ts` by default. 22.14.0 has the stripper but no
  `registerHooks`. 20.19.0 has neither. The connector's commands already need `registerHooks` (Node 22.15 and
  later, `salesforce/connect/hooks.mjs`), so Node before 22.15 already fails there. The plan for T28: the stubs
  `kvell.mjs` and `kvell-mcp.mjs` stay `.mjs` at the same paths, so the documented commands keep working, and
  `hooks.mjs`'s `load` hook erases types for `.ts` on 22.15 to 22.17 (22.18 and later strip by themselves).
- **Pure translation:** `git mv` renames, strict types written from `docs/data.md`, the protocol,
  `core/types/kvell.d.ts` and `core/types/door.d.ts` (new, the door's shapes) and `core/types/cloudflare.d.ts`
  (new, hand-written types for the Worker's environment, since `@cloudflare/workers-types` is not installed).
  Outside data (HTTP bodies, SQLite rows, the WebAssembly's text) is `unknown`, narrowed only where the code
  already checks; elsewhere a commented cast. No `any` without an `any:` comment; no `@ts-ignore`,
  `@ts-expect-error` or `@ts-nocheck`; no check added; fields set after construction are `declare`d so nothing
  new is made. **One deliberate difference:** the stack-frame pattern in `host.ts`'s `problemDetail` reads
  `\.m?[jt]s` instead of `\.m?js`, because when Node runs the `.ts` file itself (the tests, `npm run windows`) a
  frame ends in `.ts`, and HIST-10's "where in Kvell's code" would otherwise be lost; the bundled code still
  reports `.js`. Test imports, docs and skills that named the renamed files were updated, and
  `core/screens` / `salesforce/force-app` were left alone (see Not checked).
- **Real mistakes the checker found:** none. Only guarded casts and non-null assertions were needed.
- **Guards:** `scripts/types.test.js` fails on any new `.js` or `.mjs` in `core/door`, `cloudflare`, `windows`
  or `salesforce/connect` outside a named list (memoryDoor, tests, build configurations, comparison tools, and
  T28's files, which T28 empties), on a `.ts` file `tsconfig.json` doesn't include, on a `.ts` beside a `.js` of
  the same name, on an import naming `.js` for a file that is `.ts`, on an `any` without a reason and on any
  `@ts-` switch. `scripts/typescript.test.js` holds the build step: every `.ts` file erased to the same length
  with only blanks changed, decorators kept, an enum, namespace or parameter property refused, the Rollup plugin,
  and Node's "experimental" notice kept quiet while other warnings still print.
  `skills/change/type-connecting-code/` has the skill and `same-code.mjs` with its test.
- **Checked:** `npm run -s types` and `npm run lint` clean; `scripts/types.test.js` (11), `scripts/typescript.test.js`
  (5), `scripts/skills.test.js` (40) and the other Jest files named in the pull request; the Node tests
  (`cloudflare/cloud.test.mjs` 28, `cloudflare/trial/trial.test.mjs` 3, `windows/server.test.mjs` 14,
  `core/door/rustDoor.test.mjs` 26) on the local Node and on the pinned 22.23.5; `npm run build:all` and
  `trial:build`; `wrangler deploy --dry-run --outdir` (no sign-in, nothing deployed); a real run of the Windows
  server on a temporary folder: one change made through it, kept in the file and found again after a restart.
  `same-code.mjs` on the sources: 13 of 14 files are the same code once types are erased and the extension in
  an import is ignored; `host.ts` differs by the one pattern above and nothing else. Bundles before and after
  (Windows, Cloudflare, the trial, the preview, the Worker): the same code except that same pattern; the form page differs by a comment's path.
- **Not checked:** the full Jest suite, Rust and the screen check (GitHub). No Salesforce dry run: nothing in
  `sfdx-project.json`'s folders changed except as listed. Two comments in Salesforce-deployed files still name
  the old file names (`salesforce/force-app/.../kvellPart.js` names `cloudflare/part.js` and
  `core/screens/lwc/kvellKept/kvellKept.js` names `cloudflare/trial/kept.js`); fix them with the next dry run.
  Comment-only edits in three Rust files name the renamed files (`core/engine/door-wasm/Cargo.toml`,
  `core/engine/door-wasm/src/lib.rs`, `core/engine/door/tests/saved.rs`, `core/engine/door/src/{history,lib}.rs`),
  which may refresh Rust's cache on GitHub. The compiled Windows program (`windows:pkg`) and the Node 22.15 to
  22.17 paths of `hooks.mjs` are T28's.
- **Files:** `core/build/eraseTypes.cjs`, `core/types/{door,cloudflare}.d.ts`, `tsconfig.json`, `jest.config.js`,
  `eslint.config.js`, `core/build/screens.mjs`, the three rollup configurations, `cloudflare/wrangler.jsonc`,
  `core/door/{host,kept,rustDoor}.ts`, `cloudflare/*.ts`, `cloudflare/trial/{kept,on}.ts`,
  `scripts/{types,typescript}.test.js`, `skills/change/type-connecting-code/`.

### T26. A week is trimmed as the rest of the rules trim (audit Q12)

- **Issue:** `weeks_of` (`records.rs`) trimmed a week with Rust's `str::trim` (Unicode White_Space), where the rest of
  the rules use the JavaScript space set (`value.rs` `trim`, `is_space`). A week written `"1\u{85}"` (U+0085, a control
  character, not space to JavaScript) was read as week 1 by the engine, while `memoryDoor.js` (`/^\s*\d+\s*$/`) and
  `KvellDoor.cls` (`isNumeric` after splitting on `[\s,;]+`) read it as not a week.
- **Looked at first:** no case, recorded file or keeper relied on today's reading: no case file held U+0085 or U+FEFF
  anywhere, and the screens pass the weeks text on unchanged (`kvellRecords.js` `weeksOf`). The rules split a text of
  weeks on their own space set, commas and semicolons, but U+0085 is not in that set, so `"1\u0085,3"` reaches
  `weeks_of` as the entry `"1\u0085"`: a text, a list entry or a lone entry all met the old trim. U+FEFF and the
  no-break space are in the set, so a text never leaves them on an entry, and in a list entry `whole_number` trimmed
  them anyway: those cases pin behaviour that was already so (they pass with the old code too).
  The keepers did not agree before this change (the engine read the week, the other two did not); they agree after.
- **Decision:** `weeks_of` uses the engine's own `trim`. A week with U+0085 at either end is now kept as text, so the
  rules flag it (`badWeeks`, in a center whose weeks repeat) and the block applies on no day, as for `"1.0"` or `"+1"`.
  This changes an answer only for a week that holds U+0085 at its edge; no real record is known to.
- **Tests added:** five cases in `weeksInCycle.json` (`blockAppliesOn`: a trailing and a leading U+0085, and `"1\u0085,2"`
  on a week 2 date, are not weeks and refuse the whole block; a leading U+FEFF and a trailing no-break space are weeks,
  as before), the U+0085 ones fail on the old build (3 failed of 812) and all pass on the new; one shared door case
  (190 in all, `case190` in Apex): a usual block whose `Weeks__c` is `"1\u0085"` in a two-week center doesn't stop a cover
  in week 1 (`Weeks__c` is Text(40) and no validation rule reads it, so Salesforce can hold it); one Rust test, `a_week_is_trimmed_as_the_rules_trim`, which fails with `str::trim` put back.
- **Regression results:** formatter, checker and every Rust test pass; 811 case tests pass (810 through the WebAssembly
  build); the random comparison finds no difference on 3,000 centers (none of them holds U+0085, so no difference is
  expected); the record keeper's twin run finds none in 450 runs (21,526 calls); the benchmark is unchanged within noise; lint
  and the type check are clean.
- **Performance effect:** none. The resource is 707 bytes smaller (458,549 against 459,256); `kvellDoor.wasm` is the same size.
- **Not checked:** the Salesforce dry run (needs the Mac and org); `KvellDoor.cls` is unchanged and its reading of
  U+0085 is from the code, not a run.
- **Files:** `core/engine/rules/src/records.rs`, `core/engine/rules/cases/weeksInCycle.json`, the rebuilt
  `kvellRules.resource` and `kvellDoor.wasm`, `rust-audit.md` (Q12), this file.

### T25. Loose ends of Erase this person (T24)

- **Issue:** three loose ends left by T24 (#322). (1) On Salesforce, taking a program's day off found its covers,
  locked them and read whether their teachers were erased without locking the teachers, so an erasure running at that
  moment could commit between. (2) HIST-35's refusal always ended "End its repeat instead.", advice that means nothing
  for a program day that does not repeat. (3) The shared side column kept the shadow over its top edge when it had been
  scrolled to the very bottom and its content then shrank so that it no longer scrolled.
- **Decision:** (1) `KvellDoor.coversTakenOff` first reads, without a lock, the teachers (and stand-ins) of the covers
  that would be taken off (only those: the day runs there before, not after, and no other placed day runs), locks them
  with `erasedLocked(..., 'Nothing was saved.')` and only then runs the locking covers query, so teachers are locked
  before covers as `KvellErase` locks them (the teacher's row first, other rows at its writes). That order does not rule out
  a deadlock: the teachers found here are locked after whatever earlier steps of the same change locked, so two changes
  can still wait on each other; Salesforce ends that and Kvell answers "Someone is changing that teacher right now.",
  nothing saved. A cover the
  locking query finds that names a teacher not among those locked is refused with Kvell's "Someone is changing that
  teacher right now" words, nothing saved. `standInsWith` decides from the same answer (the rest of a stand-in's day
  names the same two people as a cover taken off). When no cover is taken off the call returns after the unlocked read,
  so it costs the queries it did before (the day's others and one read of covers, then the stand-ins' none); when covers are
  taken off it costs about 2 more (the teachers, and the unlocked read), none in a loop. Per placed-day step: 3 queries
  with nothing to take off (the day locked, its other days, the unlocked covers), 6 with covers (and 1 more to name the
  program in a refusal). The screens send one placed-day change per save or removal (`kvellSchoolYear`), so a call is
  about 6 of the 100; the door itself accepts any number of such steps in one change, and about 15 steps that each take
  covers off would reach the limit. (2) "End its repeat instead." is said only when the placed day taken off, as it was before the
  change, repeats (a last date after its first; one before it runs once); otherwise the refusal is "Story Hour has past covers by a person
  whose details were erased, so those days can't be taken off. Nothing was saved." (HIST-35), in `memoryDoor.js`, the
  Rust keeper (`erase.rs`, `cascade.rs`; `kvellDoor.wasm` rebuilt) and `KvellDoor.cls` alike, for the cover the door
  finds, the rest of a stand-in's day and the cover named in the same change. (3) Reproduced in Chrome 156 with a
  throwaway page: scrolled to the bottom, the column's scroll animation is "finished" and keeps its last frame (the top
  shadow) when the content then shrinks; scrolled anywhere else it clears. The shared style's animation now ends
  0.05 px past the last scroll position (`animation-range`), so the bottom is still inside it. Tried in Chrome at 2x: 0.03 px and less
  is rounded away and the shadow stays, 0.04 px works, 0.05 px keeps a margin; a column overflowing by under about 5 px
  then shows both shadows at its bottom. Checked in the browser on
  the shared stylesheet: before, the animation stayed finished after the shrink; after, it is cleared.
- **Checked:** `scripts/memoryDoor.test.js`, `scripts/doorSaved.test.js`, `salesforce/doorCases.test.js`,
  `scripts/protocol.test.js` (1,490 tests) and `scripts/styles.test.js` (87); three new shared cases (189 in all, one
  more `caseNN` method each; the third reaches the erased person only as the one a cover stands in for, since the rest of
  a stand-in's day names the same two people as the cover taken off, so that path can't be reached by itself) answered alike by `memoryDoor` and the Rust keeper (`cargo test` of `kvell-door`, pending
  list still 0); `cargo fmt --check`, `clippy -D warnings`; the twin run with `--wasm`, seeds 1,2,3, 150 runs (450 runs,
  21,526 calls, no difference) and a short `eraseFuzz` run (160 runs, no fault); lint and the type check.
  The first Salesforce dry run (5bd4a9ff, job 0Afaj00000w7RRtCAM) deployed 394 of 394 components and passed 493 of 494
  tests; the one failure was the set-up of a fourth case, a program day whose repeat ends on its own first date, which
  Salesforce refuses to save (`Repeat_After_Date`), so that case was taken out.
- **Not checked:** the query counts are arithmetic. A race with a real concurrent erasure is untested (Apex runs one transaction at a time; `teachersBusyInTest`
  stands in for it); the "teacher not locked, so busy" branch of `coverOfErased` can't be reached by an Apex test (it needs a
  cover to appear between the two reads) and has no hook. The shadow was reproduced and the fix tried in Chrome only at 2x (not 1x, Safari or Firefox), against a
  throwaway page and the shared stylesheet, not the real screens; the guard test reads the stylesheet's text, it
  doesn't scroll. The full Jest suite, the screen check, the Rust engine comparison and `build:all` are left to GitHub.
- **Files:** `core/door/memoryDoor.js`, `core/engine/door/src/{erase,cascade}.rs`, `core/door/kvellDoor.wasm`,
  `salesforce/…/classes/{KvellDoor,KvellDoorCasesTest,KvellEraseTest}.cls`, `KvellDoorCases.json`,
  `docs/protocol/history.md` (HIST-35), `core/screens/lwc/kvellStyles/kvellStyles.css`, `scripts/styles.test.js`.

### T24. Erase this person (D282, D291)

- **Issue:** a center must be able to take a person's details out of Kvell (a teacher who left and asks, or a legal
  request) while the center's own past weeks, ratios and hours still add up. Greg decided (D282, D291) that only
  an overseer, only of someone already inactive with nothing planned from today on, may erase, after typing the
  person's name, once and for all.
- **Decision:** "Erase this person" is the last section of the teacher's card (TEACH-668, TEACH-669). It sends one
  change, `{ erase, name, seen, location }` (HIST-25), all or nothing in every keeper. The person becomes "Former
  teacher" (name, email, mobile, ID number and preferred channel gone, marked erased, DATA-67), their absences'
  reasons, the requests they wrote and the messages to them lose their text (HIST-26), and every stored label and
  value of the history loses the details, the entries keeping their dates and makers (HIST-27); one new line,
  "Erased a person's details", has no name (HIST-25). Their full name in other text is replaced by whole-name
  matches only, and not at all when another teacher of the center has the same full name or the name is one
  word, which the warning says before the overseer goes on and the answer says after (HIST-30, TEACH-669). The
  erasure is never undone, nor is any earlier change that would bring the details back (HIST-28); an erased
  person can't be edited, made active, messaged, scheduled or numbered again (HIST-29). The center's last ID number
  is left alone: a number Kvell made is never made again, one the center typed may be used again (DATA-67). A
  Kvell file carries who was erased and opens for any admin (FILE-22). The connector refuses erasing (API-501).
- **How each keeper erases:** `memoryDoor.js` (Windows, the preview and the tests), `core/engine/door/src/erase.rs`
  (Cloudflare) and `KvellErase.cls` (Salesforce) answer the shared cases alike. Windows rewrites the kept rows in
  place, turns `secure_delete` on, vacuums and empties its journal (DESK-8); Cloudflare rewrites them in the same
  transaction and turns `secure_delete` on where the database allows (CLOUD-583); Salesforce writes past the overseer's
  permissions only in `KvellErase`, whose way in checks the overseer first (ACCESS-53), reads history in chunks and
  refuses plainly, erasing nothing, when one transaction cannot hold it (HIST-31).
- **What Kvell can't reach, and says:** Kvell files, spreadsheets and pages already downloaded or printed (which bring
  the person back when opened), messages already sent, and the copies the host keeps (Salesforce's backups,
  Cloudflare's about 30 days, copies of the file and backups of the computer on Windows).
- **Sizes on Salesforce (arithmetic from the limits, not measured in an org):** reads the location's history twice
  (first to learn teachers' earlier names, addresses and mobiles, the places' earlier names and whose removed records
  were the person's, then to rewrite) in batches by keyset paging (by when each entry was saved, past those of that
  second already read): 15 entries first, then as many as fit in half the heap at twice what an entry of the batch
  before took (at most 1,000), each entry let go once read and the heap checked after every one. Each read spends its
  entries' rows once (at most 20,000 entries, 40,000 of the 50,000 rows); 1,000 rows stay spare for the door, and every
  other read gets what is left (at most 9,000 rows, its LIMIT set to that). Queries: about 31 of its own besides the
  history's batches (planned-work subqueries counted), so about 33 for a small history and about 40 with the door's; the
  first read may spend half of what is left but 30, the second the rest but 5, which at about 4 KB of heap an entry
  holds about 9,000 entries in practice, under the cap of 20,000. Rewrites at most 2,000 entries (saved 200 or about a
  million characters at a time), changes at most 2,000 records of any other kind, follows at most 5,000 records through
  the history (every request, and the person's absences and messages), writes at most 9,000 rows in all, and stops at
  70% of the heap or the processor time. Over any of them it refuses with nothing erased; a batch sized from a batch of
  small entries could still overfill the heap as it loads, when Salesforce itself stops the save (nothing erased, in its
  words). `KvellEraseTest.aLargeHistoryIsReadInBatchesWithinTheLimits` logs what one erasure of 150 entries of about
  100 KB took, for the dry run to tell.
- **Review fixes (seven faults of the first design, which searched for the person's strings anywhere):** an erasure now
  touches only (A) the person's own records by id and field name, with ownership of a record that still exists decided by
  whom it names now, and (B) named free-text fields per record type, whole words only, never another teacher's own
  Name, Email or Mobile, in live records or in the history (parsed, never as serialized text); longer names of others
  and of rooms, programs and age groups shield; the person's earlier names, addresses and mobiles are looked for too;
  mobiles need 7 digits. Held by shared cases 157 to 172 (each failed on the old code in the JavaScript and Rust
  keepers; the line-break one is Apex-only), the seeded check `core/door/compare/eraseFuzz.mjs` (run in CI by
  `core/door/eraseFuzz.test.mjs`), and a required-fields check over every case. Not done alike: Unicode NFC
  (Apex has no way, Rust no table without a dependency). Windows: a clean-up another program blocks is said in the
  answer and retried at the next save and open. Unsent messages to the person are discarded.
- **Known gaps:** the absence reason also appears in history values (D25): only the erased person's are removed; the
  general question of reasons in history is open. An erased person's week offers nothing to act on (TEACH-670), and
  the door refuses any change for them anyway (HIST-29). What an erasure knowingly leaves (a name in a room's, program's
  or age group's name, now or before, an address or mobile another teacher shares, a mobile written another way, a
  request from a sender not theirs that named them) is said in its answer (HIST-34), never cleaned later. Salesforce
  Apex is unrun until its dry run and tests run in the org.
- **Files:** `docs/protocol/{access,history,records,file,desktop,cloud,teachers,api}.md`, `core/door/memoryDoor.js`,
  `core/engine/door/src/{erase,change,history,lib,undo,send,file,numbers,place,access}.rs`, `core/door/{kept,rustDoor}.js`,
  `core/door/fields.json`, `KvellDoorCases.json`, `salesforce/…/classes/KvellErase.cls` (new) and `KvellDoor`, `KvellApi`,
  `KvellController`, `KvellFile`, `KvellIdNumbers`, `Erased__c`, `Kvell_Admin`, `windows/store.mjs`, `cloudflare/place.ts`,
  `kvellFile`, `kvellRecords`, `kvellErasePerson` (new), `kvellTeacherCard`, `kvellSave`, `kvellPart` (all four),
  `core/door/compare/twin.mjs`.

### T23. Every teacher has an ID number (D235, D280)

- **Issue:** T3 told two teachers of one name apart by an optional employee number and a warning. Greg decided
  (D235, D280) that every teacher has one ID number, one series for the whole center across its locations, which
  replaces the employee number.
- **Why it matters:** an exported hours sheet is only as good as the way it names a person, and the same person
  must have the same number wherever they work.
- **Decision:** the stored field stays (`Employee_Number__c` / `employeeNumber`), labelled "ID number". Each
  center keeps the last number Kvell made once, apart from every location (`Kvell_Id_Series__c.Last__c` on
  Salesforce, `idLast` in the other keepers' state, `lastIdNumber` in the file, DATA-63), at most 15 digits. The record keeper, never the screen, makes and checks numbers (DATA-64 to DATA-66): a
  teacher added with none gets the next whole number after the last, skipping any a teacher holds; one typed is
  trimmed, at most 40 characters, never one another teacher of the center holds (case ignored, "007" is not
  "7"), never emptied; a made number is never made again. Existing teachers are numbered oldest first. A Kvell
  file carries the numbers and the last (FILE-21); a teacher whose number is already held where the file opens
  is given a new one and the open says so by name. Hours screens and downloads always show an "ID number"
  column and the same-name warning is gone (LEAVE-500, LEAVE-501).
- **How each keeper makes numbers:** Salesforce (`KvellIdNumbers.cls`, `KvellDoor.cls`) locks the one series record
  with `FOR UPDATE` before the change's first step (and in an Undo that puts a number back), so two adds at once
  cannot make one number and two imports at different locations never wait for each other over a location; the first
  time ever the record is made under a unique key, and the loser of two first adds locks and reads the winner's. When
  Salesforce can't lock it the admin is told in plain words. The Rust keeper and `memoryDoor.js` do each change in one
  call. The last is saved once at the end of the change in the series record (never on a location), so a failed change
  leaves nothing behind, and it survives removing a location.
- **Existing centers:** memoryDoor and the Rust keeper number teachers with none as they open. Salesforce numbers
  them in the deploy step (`KvellIdNumbers.numberWaiting();`, `salesforce/skills/deploy-to-org`) or at the first
  change or Undo, whichever comes first.
- **Two teachers already holding the same typed number:** both keep it; nothing typed is changed. Either can be
  saved as is, and a change to a number is checked normally.
- **Known differences:** a teacher a change numbered is compared with how they were saved before it (their stamp is kept
  by id), so numbering never reads as someone else's change. The hidden-holder wording ("Another teacher already has
  ID number N.") is used when the admin cannot open the holder's location (ACCESS-42).
- **Files:** `docs/protocol/{records,teachers,leave,file,access}.md`, `core/door/cases/…/KvellDoorCases.json`,
  `core/door/memoryDoor.js`, `core/engine/door/src/numbers.rs` (new) and `change.rs`, `file.rs`, `undo.rs`,
  `salesforce/…/classes/KvellIdNumbers.cls` (new) and `KvellDoor.cls`, the ID number field and `Kvell_Id_Series__c` (new object), `Kvell_Admin`,
  `kvellFile`, `kvellTeacherCard`, `kvellHours`, `kvellPayrollHours`, `core/door/compare/twin.mjs`.
- **The first Salesforce dry run** (9bb0b40d): everything compiled, and 7 of 413 Apex tests ran past the 100 queries
  Salesforce allows in one go. Those tests make many changes in one go, where a real save is one change; looking for
  teachers with no number cost each change up to four queries. It now costs one when every teacher has a number, and
  three (ask, lock, read) when one hasn't, held by a test; the long tests got their own count of queries.
- **Remaining risks:** the Salesforce code is unrun until its dry run and tests run in the org.

### T22. The audit's step 7: a request's room-out check reads the prepared day; the old readings go

- **Issue:** step 7 of `rust-audit.md` section 2.3, and the cleanup after steps 1 to 6. `requests.rs`' room-out
  check (R47, `noteRoomOut`) asked `usualRoomBlocks` for the day's room blocks as answer records, then read
  each record's teacher, room, start and end back out of it and read their times again, and re-read every
  absence's teacher, date and times from the raw list, though `prepare` had read both already. And T16 to T20
  had each kept, under `#[cfg(test)]`, a copy of the readings they replaced to assert old equals new.
- **Why it matters:** a second reading of the same record is where the check and the plan would drift apart;
  and the old copies were code to keep up with, and to read around, for nothing the recorded traps don't now
  hold.
- **Decision:** `plan::room_blocks_of(&Ctx)` is the one place that says which usual room blocks apply on a
  prepared day (who, which room, the block's own `Time`s; none on a closed day; R46's switched hours after the
  usual ones). `usualRoomBlocks` writes its answer from it, unchanged, and `requestChecks` takes the day with
  `prepare_day` and reads the blocks and `ctx.absences` (the `Absence`s of T18: `whole_day` is neither time
  truthy) instead. The records' `Value`s stay beside the typed fields wherever they are compared (`same`), the
  request's own times stay as sent. Kept exactly as before, each pinned by a test written and passed against
  the code before the change (`tests/request_traps.rs`):
  1. The other teachers' absences are read as the plan reads them: a whole-day one is neither time truthy
     ("0" is a time given and not usable, so it counts for nothing); only an absence of that date and that
     teacher counts, compared as `same` compares them (2 and "2", null, 0, "0", lists and a missing id); entries that
     aren't records, a null entry or a list that isn't a list are what `prepare` refuses, before the check is
     reached, with the same error and the same order.
  2. The request's own times: both blank is the whole day, one missing, "0", unreadable, off the five
     minutes or a list read as `Time::read` reads them (a pair that can't be read is the whole day).
  3. Ids in usual blocks, in the request and in absences as odd as ids go (1 beside "1", null, 0, "0", "",
     false, lists, missing), alone and in pairs: which blocks share a room, and which absence belongs to whom.
  4. Hours switched for the day, a break moved, a room inactive or closed, a special day closing the center
     or one room, teachers inactive, covers, overrides and cycle weeks reach the check as they reach the plan,
     over one day, a weekend, several days and a range past the 60 allowed.
  5. A meeting with a bad repeat, weekday, chosen dates, weeks, effective dates, times, teacher or id (the
     test T17's review asked for) answers `planDay`, `dayHours` and `requestChecks` as it did.
  Every answer, error and the order errors come in are unchanged.
- **Deleted, and what holds it now** (the recorded files are untouched):
  - `plan/before_step_5b.rs` (1,000 lines: the old special-day, program-day, hours-refusal, center and
    `judge_program` readings, the `old_readings` switch and its two uses in `prepare.rs`, and the five tests
    comparing them): held by `tests/program_center_traps.rs` and `tests/center_day_traps.rs`. Two things no
    recorded test held got direct tests: a room's missing hour falls back on the center's when it is set and
    never on its defaulted opening (`prepare::tests::a_rooms_own_hours_fall_back_on_what_the_center_sets`; a
    center opening of "" or 0 throws in `prepare`, so only a direct call reaches it), and the edges of a
    special day's hours (`a_special_days_hours_are_refused_for_their_reason`: an hour equal to the span's edge
    isn't "widens"; "" or 0 beside a given hour is "not a time", null is midnight).
  - `records.rs` `step_3` (the old block readings and the comparison over 15,758 blocks, `blocksMeet` both ways,
    the block made for the day): held by `tests/block_traps.rs`, the meetings in `request_traps.rs` and the case
    files. Five gaps got direct tests: weeks left on a block of chosen dates never refusing it (found by the
    review: `a_block_on_chosen_dates_is_never_refused_for_its_weeks`), `blocks_meet`'s latest start and weeks, `applies_in` for a date that
    isn't one, a block made for the day (weekly, no weekday, so refused as one), and `repeat-until`
    (`a_repeating_day_falls_where_it_says_and_refuses_an_until_that_cant_be_used`, which also takes `step_5b`'s
    day comparison: its own date, until included, skipped dates, a missing record).
  - `records.rs` `step_4` (`old_absent_all_day`): held by `tests/absence_traps.rs`; its direct "given means
    truthy" test is kept as `records::tests`. `step_5b`'s special-day field comparison: held by
    `program_center_traps.rs`.
  - `plan/times.rs` `step_2` (`old_clip`, slot range) and `step_4` (`old_absence_counted`,
    `old_without_absences`): held by `absence_traps.rs`, `program_center_traps.rs` and the case files, except
    three things given direct tests with plain values: the slot range's rounding (`a_range_of_times_is_a_range_of_slots`),
    which shift an absence time falls in, covers included, edge by edge
    (`an_absence_counts_by_the_shift_its_time_falls_in`), and what an absence takes out of a teacher's
    stretches, unusable times counting for nothing (`a_teachers_absences_are_taken_out_of_their_stretches`).
  - `plan/mod.rs` `step_4` (the cover) and `step_5a` (old teacher, room and room judging): held by the three
    trap files; a cover naming a program and a room (`two_places`) got a direct test.
  - `early_childhood.rs` `old_ratio_need` and its comparison: replaced by direct tests of the age group and of
    `ratio_need` (rounding up, the nap ratio only while napping and usable, the most any group needs, no
    children, a count that isn't a number, no usable group, 1e20).
  - `requests.rs` `step_2`'s `span` test: held by `request_traps.rs`.
  - Kept: `dates.rs`' `step_2_a_time_read_once...` (it compares `Time` with `to_minutes` and `check_times`, which
    are live code, not test-only copies) and `plan`'s `sort_records_tests` (T8b's).
  After the deletions, 80 slips, one at a time, over the readers the comparisons covered (blocks, repeats,
  weeks, absences, covers, teachers, rooms, special days, programs, the center, age groups) were made in the
  code: all but the ones below fail a recorded test or a case file. The ones that survived and were not
  equivalent (a block made for the day's weekday, `repeat-until` equal to its date, the slot range's rounding, a cover held at its start,
  an absence that is unusable or leaves a stretch empty, `two_places`, a room's fall-back, the span's edge,
  `blocks_meet`'s latest start, a date that isn't one) are the direct tests above, and each fails them. Not
  reachable by any question, so left: matching a chosen date by `same_zero` or `same` (they differ only for a
  number that isn't one), an undefined special day (only Rust can make one), a room's missing `childCount`
  read as 0 (the same answer), `narrow_all`'s `Time::get` and `judge_room`'s `truthy` of an age group (no
  record reaches them), `blocks_meet`'s weekday test (the dates below it refuse it anyway); not covered by
  any old comparison either: `repeatLanding`'s padding of a week of 100 or more.
- **Files:** `core/engine/rules/src/plan/locate.rs` (`room_blocks_of`, `RoomBlock`, `usual_room_blocks`),
  `requests.rs`, and for the deletions `plan/before_step_5b.rs` (deleted), `plan/prepare.rs`, `plan/mod.rs`,
  `plan/times.rs`, `records.rs`, `early_childhood.rs` (each with its direct tests added);
  `tests/request_traps.rs` and `tests/request_traps/` (new), `rust-audit.md`, the rebuilt `kvellRules.resource`
  and `kvellDoor.wasm`.
- **Tests added:** `tests/request_traps.rs` (5, recorded from the code before the change and committed first:
  20,147 lines, 1.6 MB of answers: the request's times over 15 values each, in pairs, one day and a week; every
  pair of times in an absence, every pair of odd ids and dates, odd entries and lists; ids in blocks; 39 kinds
  of day over three teachers, eleven ranges and six time spans; meetings over every odd repeat, weekday,
  chosen dates, weeks, effective dates, times, teacher and id). Direct tests: 12 added (the library has 33
  tests, 40 before: 20 old ones gone, 13 in with the kept "given means truthy" test). Three deliberate slips in the new code fail the traps
  (any teacher's absence counts, any room counts, a break counts as a room block), and `requests.rs`' span
  unchecked, touching spans overlapping and whole day read as "readable" fail them too.
- **Regression results:** formatter, checker (native and WebAssembly) and every Rust test pass (127 in all, 33
  in the library). The random comparison finds no difference on 3,000 centers (925 `requestChecks` among
  them on seed 1); the case files pass (807); the record keeper's twin run finds no difference in 450 runs
  (21,280 calls); lint is clean.
- **Performance effect:** none asked of it. The benchmark's large center: a day planned over 31 days 257 ms
  against T21's 263, hours 156 against 161 (one run each, within the Mac's noise). The WebAssembly is 715 bytes
  smaller (459,256 against 459,971).
- **Remaining risks:** `requestChecks` still reads the request, the center's notice and special days, and
  `special_days_on` twice per open date (once through `why_closed`): they are question arguments and the
  center as sent, not the day's records (audit 3.2). The check now prepares each open date once through
  `prepare_day`, as `usualRoomBlocks` did, so a data set `prepare` refuses is refused at the same date with the
  same error. The slips that survive above are ones no question can reach, not ones the recorded files miss.
