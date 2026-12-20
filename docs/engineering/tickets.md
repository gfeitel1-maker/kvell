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
