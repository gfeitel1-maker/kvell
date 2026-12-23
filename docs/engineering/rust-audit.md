# The rules engine: its JavaScript-style reading, typed values, speed and quality

The audit the engineering review asked for (T7, `docs/engineering/tickets.md`): every line of
`core/engine/rules/src/*.rs` read at main `f8da4197` (7,016 lines in 13 files), with
`core/engine/rules/Cargo.toml`, `core/engine/Cargo.toml`, `core/engine/wasm/src/lib.rs` (the
WebAssembly edge), the "Misshapen records" rule in `core/engine/rules/cases/README.md` and "Rules
input" in `docs/data.md`. Line numbers are that commit's; later changes move them. Speed statements in
sections 3 and 4 are estimates from the code; the measured ones are in `benchmarks.md`.

Done since (each its own ticket): the index sort and records written out only for shared ids (T8b,
section 4 Q9 and part of 3.1), everyone's usual hours from one preparation (T8a, part of 3.2), the
public plan skipped for hours (T8b), `Segment.place` an enum (T7, step 1 below), the hours wording
of Q13 (T7), and step 0 (T12: one analysis in `standInOptions`, `places_by_id` once per `Work`, times
and dates read without copying their text, name texts worked out once per sort, `Value::get_ref` where
those touch, which covers Q10 and the start of Q11), and the rest of step 1 (T14: Assign cover's
groups an enum, the caller's order and "no such group" kept), and step 2 (T16: `Time` read once
by `to_minutes`, `check_time_pair`, usual blocks and rooms holding their times), and step 3 (T17: a
usual block, meeting place or block made for the day read once into `records::Block`, which the plan and the
single-block questions share), and step 4 (T18: an absence read once into `records::Absence`, a cover's two
times read once, whole-day meaning neither time truthy), and step 5 (T19: a teacher, a room
and an age group read once into `plan::Teacher`, `plan::Room` and `early_childhood::AgeGroup`; T20: a special
program, a program day, a special day and the center read once into `plan::Program`, `plan::ProgramDay`,
`records::SpecialDay` and `plan::Center`, with `records::Recurrence` the one place that says when a repeating day
falls), and step 6 (T21: what doesn't depend on the date read once into `plan::CenterRecords`, each day made
from it by `prepare_day`, and shared by the questions that plan several days or one day twice: the
`dayHours`, `requestChecks`, `standInOptions` and `nextOpenDay` rows of 3.2), and step 7 (T22:
`requestChecks`' room-out check reads the prepared day's typed room blocks and absences, through
`plan::room_blocks_of`, which `usualRoomBlocks` shares; and the test-only copies of the old readings kept since
T16 are deleted, what each pinned now held by the recorded traps or a direct test). The rest stands as
recommended work.

Since T9, `plan.rs` is the folder `plan/`: `mod.rs` (the day's types, `analyse`, problems),
`prepare.rs` (lines 453-1437 here), `times.rs` (1438-1763), `locate.rs` (1764-2345) and `judge.rs`
(2346-2927); the functions kept their names, so a line cited here is found by its function's name.

Plain-English summary: the engine's JavaScript-style reading of values is mostly *needed*, because the
records really do arrive loose (Salesforce text fields, blank-vs-null, old saved repeats) and every
platform must answer identically. What is *not* needed is doing that loose reading over and over, deep
inside the planning code, on every question. The safe path is: keep the loose reading, but do it once
per record at the edge into small typed structs, and keep the original `Value` beside each typed field
wherever an answer, an error message or a sort key still depends on it.

Two facts frame everything:
- `kvell-rules` has **no dependencies** (Cargo.toml `[dependencies]` is empty). The release profile is
  `opt-level = "s"`, LTO, one codegen unit, `panic = "abort"`, stripped; the wasm is 434,757 bytes.
- `Value`, `Object`, `json::{parse, parse_shared, Shared, stringify}` are public API used by the
  `door` and `door-wasm` crates as well (`door/src/*.rs`, `door-wasm/src/lib.rs:43`). Anything that
  changes `value.rs`/`json.rs` reaches beyond the rules.

---

## 1. Compatibility mechanisms

Needs: **I** = outside interoperability (the wasm/JSON boundary, the case files, answers the screens
read), **S** = existing saved data (records already stored by Salesforce, Windows, Cloudflare or older
versions), **B** = a business behaviour, **P** = parity with the retired JavaScript rules (pinned by
`cases/*.json` and `compare/recorded.json`), **C** = convenience only.

Counts are occurrences in `src/` (production and tests; tests are a handful).

| # | Mechanism | Where | How widespread | Needs | Recommendation |
|---|---|---|---|---|---|
| 1 | Dynamic `Value` (Undefined, Null, Bool, Number(f64), String, Array, Object) for every record, argument and answer | value.rs:17-29; every question in lib.rs:139-209 takes and returns `Value` | Universal: every function signature in records/plan/cover/requests/hours | I, S | **Keep at the edge.** Questions take and give `Value`; the planner's insides should not. |
| 2 | JavaScript property order in a record (whole-number names first, smallest first, then insertion order) | value.rs:31-123 (`index_key` 38-53, `add` 96-106) | Every `Object::set`; visible in every answer and in every `stringify` key | I, P | **Keep.** It decides the text of answers and the JSON used as sort/dedup keys (#12). Never visible inside a typed struct. |
| 3 | String-keyed field access `Value::get("…")` (returns an owned clone; also emulates `.length` of a list/text and list items by numeric key) | value.rs:267-283 | **341** calls: plan 228, records 52, cover 24, requests 23, dates 8, early_childhood 4, json 2. `.get("length")` 2 (records.rs:478, plan.rs:1323) | S, P (I for arguments and answers) | **Move out of the domain model.** About two thirds can go behind parse-once structs (section 2). Keep `get` for question arguments, answers fed back in (`coverGroupOf`, `groupCoverOptions`…) and output. |
| 4 | JavaScript truthiness (`truthy`: missing, null, false, 0, NaN and "" are unset; "0" is set) | value.rs:224-233 | **68** calls (plan 44, records 16, requests 4, cover 3, early_childhood 1) | S, B | **Keep the meaning, apply it once.** "Blank means not set" is a real business rule for saved records (Salesforce writes ""), so turn it into a tri-state at parse time (Blank / Given(value) / Bad), not `Option`. |
| 5 | Missing vs null emulation (`Undefined` vs `Null`, `is_nullish`, `or_else`) | value.rs:201-222; json.rs:353 ("$undefined") | **75** `is_nullish`/`or_else` calls | I, P | **Keep at the edge.** Answers distinguish them (plan.rs:754-760 `count_value`: not given = missing, unreadable = null), and error words name the value ("Not a time: undefined" vs "null", dates.rs:34-35). Internally use `Option`/tri-state, carrying the original `Value` where an error message needs it. |
| 6 | JavaScript number conversion: text to number (`text_to_number`, hex/octal/binary, Infinity, blank = 0), `to_number`, digits-only `whole_number`, JS number-to-text | value.rs:334-344, 388-483; dates.rs:152-167; number.rs:4-42 | `to_number` 8, `whole_number` 15, `number_to_string` in every number written; `text_to_number` reached via JSON parsing, `decode`, and `Value::compare` of mixed kinds | I, S, P | **Keep.** `number_to_string` makes answers byte-identical across platforms (I). `whole_number` reads saved text numbers (" 4 ", weeks "1;3", Salesforce) (S). `text_to_number` serves JSON reading and the ordering of mixed number/text ids (P). Apply `whole_number` once per field at parse time. |
| 7 | JavaScript comparison (`compare`/`lt`/`gt`/`le`/`ge`: text vs text by UTF-16, else as numbers, None when not comparable) and `by_key` | value.rs:346-378, 193-199; sort.rs:107-117 | `by_key` 14 call sites (id ordering); `lt/gt/le/ge` ~20 (date comparisons in records.rs:18, 28, 231, 257-260, 387, 436-443; requests.rs:57-68; plan.rs:623, 1233) | P, B | **Keep `by_key` for ids** (ids may be numbers or text; P). For dates already validated by `is_date`, plain text comparison gives the same order, so a typed `Date` can compare directly. |
| 8 | JavaScript-specific sort (V8's binary insertion sort with run detection under 64 items, stable merge above; missing values last, never compared) | sort.rs:1-117 | 26 call sites (`sort_by`, `sort_values`, `sort_as_text`) | P, and safety | **Keep.** Comparators such as `by_key` are not total orders (a number id beside a text id); since Rust 1.81 `slice::sort_by` may panic on such comparators, and with `panic = "abort"` that would kill the call. All `std` sorts that remain (cover.rs:381, 409, 418; records.rs:98, 282) are on integers or `String`s, which is safe. Fix its allocations (section 4). |
| 9 | Identity and key semantics (`same`, `same_zero`; `KeyMap`/`KeySet` keyed by `same_zero`, records/lists by pointer) | value.rs:285-305, 485-615 | `same`/`same_zero` 46; `KeyMap`/`KeySet` 59 | P, S | **Keep, wrapped as an `Id` newtype** around `Value`. 1 and "1" are different ids, -0 = 0, NaN = NaN in sets; saved ids may be numbers (S). |
| 10 | Dynamic object construction inside the engine (`record(vec![…])`, `.with`, `Object::new`) | answers: everywhere; **internal-only**: plan.rs:1111-1134 (meetings rebuilt as fake usual-block records), 915-927 and 1087-1100 (day changes and new hours as fake blocks), 610 (`program.with("active")`), 2213-2224 and 2234-2283 (slot problems as records, merged by stripping a field); hours.rs:40-43 (a copy of the center without covers/absences/meetings); cover.rs:308 (a copy without one teacher's absences), 517 (`ctx_absences` record so `absent_all_day` can be reused) | `record(vec!)` 37, `.with`/`Object::new` 17 | I (answers); C (internal ones) | **Keep for answers; move the internal ones to typed structs** (fake blocks become `Block` values built directly; slot problems become a small struct turned into a record only when merged). |
| 11 | Text lists in one field (`split_dates`: comma/semicolon/space separated; `weeks_of`; week marks "date:week,…") | records.rs:79-100, 139-157, 186-203 | 5 fields (dates, weeks, weekMarks, skippedDates via `includes`, roomIds length) | S | **Keep at the edge**, parse once. Salesforce stores these as one text field (docs/data.md "Rules input"). |
| 12 | Custom (de)serialisation: JSON `parse` (strict as `JSON.parse`, depth 64, duplicate key = last value in first place, lone surrogate to U+FFFD), `stringify`, case-file `encode`/`decode` ("$undefined", `{ "$number": "NaN" }`), interned `Shared` texts | json.rs:14-414 | Used at the wasm edge (wasm/src/lib.rs:105-165), by `door`, and **internally as keys**: plan.rs:272 (`sort_records`), 395 (problem dedup), 2264 (slot-problem grouping), 2919 (`sort_problems`) | I, P | **Keep.** Internally, keep the JSON-text keys (they decide tie order and dedup, P) but compute each once per record per data set, not per question. |
| 13 | Composite text keys built with `format!` and compared as text | plan.rs:269-273 (`id\0json`), 801-807 (R10 duplicate key), 2748-2753 (staffing stretch key), 2854-2862 (segment key), 2915-2920 (problem order); cover.rs:222 (effects order) | 6 sites, several run per 5-minute slot | P | **Keep the semantics**, but beware a typed replacement: these keys collapse values whose *text* is equal (number 1 and text "1"; missing id and "" in plan.rs:2752, 2857). A typed tuple compared with `same` would split them and change answers. |
| 14 | Strings standing for finite states | **Internal only**: `Segment.place: &'static str` (plan.rs:201, read back by string match in cover.rs:149-153, 313); refusal reasons as `&'static str` (dates.rs:50-62, records.rs:175-235); cover group names round-tripped through `Value` (cover.rs:671-686, 704, 737-741); `Thrown.name` (lib.rs:58). **Record fields (saved)**: block `kind`, `repeats`, teacher `role`, day-change `kind`. **Answer fields**: problem `rule`/`kind`, fact `status`, group keys | `.is("…")` 38 calls; `group_kind`/`could_go_in_group` | I (answers), S (record fields), C (internal) | **Enums inside.** Internal ones become enums now (as `WhereKind`, `Counted` and cover.rs's `Slot` already are). Record fields become enums with an `Other(Value)` arm (unknown kinds behave as today: an unknown block kind places the teacher "on shift", plan.rs:2161-2169). Answer fields keep their text via a `name()` method. |
| 15 | JavaScript-style refusals (`Thrown { name: "TypeError" / "Error" / "CoverRefused" }`, `field()` and `items()`) | lib.rs:53-88; records.rs:399-412 | `items(` ~25, `field(` ~12 | P (README rule "where JavaScript refuses, Rust refuses") | **Keep.** A parse-once step must *defer* these errors and raise them at the same point in the same order (section 2, "Ordering of errors"). |
| 16 | Date/time readings as JS read them: `to_minutes` via `to_text` (so a one-item list `["07:30"]` reads as a time), years 0000-0099 checked as 1900-1999, out-of-range years written "+010000", "24:00" allowed as an end | dates.rs:19-36, 100-150 | `to_minutes` 48 calls (34 in plan) | P, S | **Keep at the edge.** Parse each time field once into minutes plus the original value (for the error words). |
| 17 | JS whitespace set (`is_space`, `trim`) | value.rs:174-191 | trim in records, plan, cover | P | **Keep.** But note records.rs:147-149 uses Rust's `str::trim` instead (section 4, Q12). |
| 18 | Retired repeats `every2/3/4` (never apply, still answered by `everyFewWeeks`) | records.rs:60-68, 206-210 | 1 function | S (DATA-46) | **Keep.** |
| 19 | `active` is false only for the boolean `false`; `leadRequired`/`noteRoomOut` true only for boolean `true` | records.rs:14, 26, 40; plan.rs:480, 543, 608; requests.rs:125 | 7 sites | S, B | **Keep**, read once into `bool`. |
| 20 | `includes` on text (a text `skippedDates` searched by substring) | records.rs:390-397 | 3 call sites | S (documented in README "Deliberate differences") | **Keep at the edge.** |

Not compatibility mechanisms, already well typed: `Hours`, `WhereKind`, `Whereabouts.kind`, `Counted`,
cover.rs `Slot`, `Piece`, `Part`, minutes as `i32` once read, slot indices as `usize`.

---

## 2. Typed domain values without changing any answer

### 2.1 Principles that keep every answer identical

1. **Parse with the same functions that read today.** A typed field is computed by calling the existing
   reader once (`truthy`, `whole_number`, `to_minutes`, `is_date`, `split_dates`, `weeks_of`,
   `usual_block_refusal`), never by a new reader. Parity then follows by construction.
2. **Keep the original `Value` beside the typed field** wherever an answer, a problem, an error message
   or a sort key reads it (`rec` stays on every struct; ids stay `Value`).
3. **Tri-states, not `Option`.** `enum Field<T> { Blank, Ok(T), Bad }` where Blank = not truthy. Example:
   an absence `start` of `"0"` is *truthy* (so not a whole-day absence) but not a time, so it is
   `Unusable("notATime")` (plan.rs:1651-1667); `Option<Minutes>` would lose that.
4. **Defer errors.** The parse step stores `Result<…, Thrown>` per list or field and the planner raises
   it exactly where today's code would throw (section 2.4).
5. **One key space for places.** Rooms and special programs share ids today: `places_by_id` lets the later
   one (the program) win (plan.rs:236-242), `prepare_program_days` overwrites `room_hours` for a program
   whose id equals a room's (plan.rs:677-686), and `tally_places` gives both the same tally
   (plan.rs:2315-2328). Separate `RoomId` and `ProgramId` types would change these answers. Use
   `TeacherId(Value)` and one `PlaceId(Value)`.
6. **Counts stay `f64`.** `childCount`/`staffNeeded` accept any finite whole number (plan.rs:741-752), so
   `1e20` is a valid count whose need is written "100000000000000000000"; an integer type would
   overflow or change the text. Minutes can be `i32` (they are already).
7. **Migrate behind a differential test.** For each step keep the old function in `#[cfg(test)]` and
   assert old == new over the case files and random centers (the generator in `compare/centers.mjs`
   already exists; a Rust-side equivalent over `cases/*.json` and `recorded.json` is enough).

### 2.2 The structs (parse once, at the start of `prepare`)

```
struct Time  { minutes: Field<i32>, raw: Value }          // raw kept for "Not a time: …" and keys
struct Block { rec: Value, id: Value, teacher: Value, kind: BlockKind, room: Value,
               start: Time, end: Time, times: Option<&'static str>,      // check_times result, once
               repeat: Repeat, weekday: Option<i32>, from: Field<String>, until: Field<String>,
               dates_exact: Vec<Rc<str>>, weeks: Vec<i32>, refusal: Option<&'static str>,
               weeks_refusal: Option<&'static str>, sort_key: String,
               day_change: bool, off: bool, meeting: bool }
enum BlockKind { Room, Break, Planning, OnShift, Available, Meeting, Other }   // Other keeps rec's text
struct Absence { rec: Value, id: Value, teacher: Value, start: Time, end: Time }
struct Cover   { /* plan.rs:67-75 as now */ start: Time, end: Time, stands_in_for: Value }
struct Teacher { rec: Value, id: Value, name_text: String, role: Role, active_flag: bool,
                 inactive_from: Option<String> }               // active is per date: computed cheaply
struct Room    { rec: Value, id: Value, active: bool, own_hours: Option<Result<(i32,i32),&'static str>>,
                 nap: Field<(i32,i32)>, child_count: Option<Option<f64>>,
                 age_group_ids: Result<Vec<Value>, Thrown> }   // deferred TypeError (plan.rs:2350)
struct SpecialDay { rec, id, date: Value, repeat_until: Value, skipped: Value, closed: bool,
                    no_new: bool, open: Time, close: Time, room_ids: Result<Vec<Value>, Thrown> }
struct Center  { open: Result<i32,Thrown>, close: Result<i32,Thrown>, open_weekdays: Vec<i32>,
                 lead_required: bool, cycle_weeks: i32, week_marks: Result<Vec<(String,i32)>,Thrown>,
                 special_days: …, rec: Value }
```

`refusal` and `weeks_refusal` do not depend on the date (records.rs:206-235, 175-184; the latter depends
only on `cycle_weeks(center)`), so a block that can never apply is known once per data set.

### 2.3 Steps, smallest risk first (each is one pull request with its own check)

**Step 0: no new types, pure speed (zero answer risk).** Details in section 3/4: one `analyse` in
`stand_in_options` (cover.rs:451-505), `places_by_id` computed once per `Work`, `to_minutes`/`read_date`
reading a text `Value` without `to_text()`, index-based sorting in sort.rs, precomputed name texts in the
three name sorts. Check: `cargo test` (cases, recorded fingerprints) unchanged.

**Step 1: internal finite states become enums (zero answer risk).**
- `Segment.place: &'static str` to `WhereKind` (plan.rs:201, 2869; consumers cover.rs:148-154, 313;
  `segment_value` plan.rs:2888 writes the text `segments_of` stored from `kind.name()`).
- Cover groups: `group_kind` returns an enum (cover.rs:677-686); `COVER_GROUPS` index replaces the
  string round trip (cover.rs:731-742). Careful: `cover_group_of` is also a question whose `order`
  argument is a caller list of group names (cover.rs:698-722) and whose answer `group` can be missing,
  which `group_cover_options` turns into a TypeError "no such group" (cover.rs:741). Keep that path: map
  the caller's names to the enum and keep "not found" as the TypeError.
- Problem kinds and rules may stay text; they are answers.

**Step 2: `Time` fields (small, local).** Add `Time::read(&Value)` (calls `to_minutes` once) and
`check_times` on two `Time`s. First consumers, all reading the same record's start/end several times:
`absence_counted` (plan.rs:1650-1715), `valid_record` (1738-1761), `clip` (1492-1509), `usual_range`
(1521-1530), `shrink_hours` (1472-1488, which today reparses every on-shift block's times for every
block: O(b²) text parsing per teacher), `available_blocks` (1534-1561), `apply_new_hours` (1045-1075),
`fine_slots` (2612-2638), `nap_window` (cover.rs:797-805, reparsed per spare slot), `span`
(requests.rs:18-23). Removes ~35 `get("start"/"end")` and ~30 `to_minutes` text allocations.
Subtlety: `to_minutes` reads *any* value through `to_text` (a list `["07:30"]` is a time; a number never
is); `Time::read` must call `to_minutes` itself, not match on `Value::String`.

**Step 3: `Block` (the biggest single win, ~100 of 341 lookups, ~30%).** Build `Block` in `prepare`
(plan.rs:506-516) and `meeting_blocks` (1111-1134, which then builds `Block`s directly instead of fake
records). Consumers: `check_usual_blocks` (764-823), `Ctx::block_applies` (443-450, typed
`repeats_onto` + `in_week`), `apply_day_changes` (885-930), `usual_span` (955-984), `has_usual_week`
(988-1000), `apply_new_hours` (1049-1103), `teacher_hours` (1438-1469), `shrink_hours`, `clip`,
`usual_range`, `available_blocks`, `home_room_of` (1764-1802), `usual_room_blocks` (1805-1835),
`locate_teacher`'s block loop (1906-1939), `usual_place` (2129-2171), `check_teacher_links` (1137-1158).
The single-block questions in records.rs (`blockAppliesOn`, `blocksMeet`, `repeatOf`, `datesOf`,
`repeatLanding`, `everyFewWeeks`) become `Block::read(v)` + the typed function, so both paths share one
reader.
Parity traps to copy exactly:
- **Chosen dates match only exact text.** Validity uses `is_date` (via `to_text`, so `["2026-01-05"]`
  inside the list counts as a date and causes no refusal), but matching uses `same_zero` against the
  date text (records.rs:264), so that list entry never matches. Store `dates_exact` = the `String`
  entries only, and keep the refusal computed from the original list.
- **Weekday** is `whole_number(weekday)` compared with `same` (records.rs:266): "4" and " 4 " match,
  "4.0" and `true` are refused (badWeekday) only for weekly blocks. Chosen-date blocks ignore it.
- **Effective dates** are compared as text after `is_date`; a list holding one date string is a valid
  effective date and compares by its text, which `Field<String>` (the `to_text`) reproduces.
- **Unknown kinds** (missing, "Room", 3) place the teacher on shift (plan.rs:2161-2169) and the R10
  duplicate key uses `kind.to_text()` (plan.rs:801-807): missing kind is "undefined", null is "null",
  number 1 and text "1" collide. Keep `rec` and build that key from it.
- **Sort order** of blocks is `id-text \0 JSON` (plan.rs:259-279); compute `sort_key` from `rec` once.
- Day-change and new-hours blocks (plan.rs:915-927, 1087-1100) carry only id, teacher, kind, room,
  start, end; build them as `Block`s with `day_change = true`.

**Step 4: `Absence` and the cover's times (~30 lookups, ~9%).** `prepare` (517-536),
`absence_counted`, `without_absences` (1564-1587), `locate_teacher` covers and absences (1949-2023,
2065-2124), cover.rs `stand_in_options_from` (517-563: the `ctx_absences` fake record and the
`absent_all_day` call become a typed check), `pieces_of` (cover.rs:301-308). Trap: whole-day means
*neither time truthy* (records.rs:556-557; plan.rs:1652-1654), not "neither time readable".

**Step 5: `Teacher`, `Room`, age groups, programs, program days, special days, center (~95 lookups,
~28%).** `prepare` (459-536), `room_usual_hours`/`own_hours` (1160-1213), `apply_special_days`
(1220-1359), `special_times_refused` (1378-1402), `judge_room` (2346-2469), `judge_program`
(2472-2540), `prepare_program_days` (606-710), `public_place` (2662-2834), cover.rs name sorts.
Traps: `active_on` depends on the date (records.rs:13-19), so store `inactive_from` and compute per
date; `judge_room`'s TypeError for a non-list `ageGroupIds` is thrown only for an active room on a day
that is not programs-only (plan.rs:299-305), so it must stay deferred (`Result` in `Room`).

**Step 6: split `prepare` into `Center::read(data)` (date-independent) and `Day::prepare(&Center,
date)`.** `ask` keeps building a `Center` per question, so nothing is kept between questions and no
answer changes. This is the step that makes section 3's savings possible.

**Step 7 (optional): `requests.rs` reads the typed day instead of re-reading `usual_room_blocks`'
answer** (requests.rs:130-170 rebuilds spans from answer records; 23 lookups).

Result: about two thirds of the 341 `get("…")` calls (~225) leave the planner. What remains (~115) is
legitimately at the edge: question arguments (`request`, `sent`, `problem`, single records), answers
fed back in as arguments (`coverGroupOf`, `groupCoverOptions`, `groupCouldGoIn`, `dayStatus`,
`problemSubjects`), the problem list (dedup and merge), and output construction.

### 2.4 Ordering of errors (the main trap of parse-once)

Today `prepare` throws the *first* problem in a fixed order: records not a record (TypeError,
plan.rs:456) → date not a date (Error, 462) → center open/close not times (Error, 463-464) → teachers,
rooms, age groups not lists or with a null entry (TypeError, 468-487) → usual blocks, meetings
(506-516) → absences, covers, overrides, day changes with a null entry (TypeError via `field`, 496-538)
→ week marks (544) → … → special-day hours not times (Error inside `narrow_all`, 1292-1295) → programs
(607) → program days (612) → program-day times (675) → later, in `analyse`, `judge_room`'s age-group
list (2350) and `fine_slots`/`public_place` override times (2623-2630, 2806). A data set that is wrong in
two ways answers with the first. If `Center::read` raised errors as it met them, a bad teachers list
would beat a bad date and change the answer's `name` from "Error" to "TypeError". So every list/field
in `Center` holds its own `Result`, and `Day::prepare` raises them in today's order. Write one test per
pair of adjacent error sources.

### 2.5 Other places where a typed version is subtly different

- **Duplicate ids:** `uniques` keeps the first after sorting by `id\0json` and flags the rest
  (plan.rs:364-380); all missing ids are one key (they collapse, producing duplicate problems). Keep
  `KeyMap` semantics for `TeacherId`/`PlaceId`.
- **Stretch keys by text:** `segments_of` (plan.rs:2836-2864) and `public_place`'s staffing
  (2745-2756) join slots whose ids have the same *text*; keep text keys or compare `to_text` of ids.
- **Clipped slots between 5-minute marks:** `clip` returns f64 slots so a range starting between marks
  places nobody (plan.rs:1505, 1513-1518; center hours off the marks are flagged but still used). With
  integer minutes, test `from % 5 != 0` and use `(to + 4) / 5`; same answers.
- **Truthiness of "0":** a text "0" is truthy everywhere (programId "0" makes a cover a program cover,
  plan.rs:522; start "0" makes an absence timed and unusable). Number 0 and NaN are not.
- **Number-from-text:** only `whole_number` (digits, JS whitespace) turns text into numbers inside the
  planner; `text_to_number` (hex, exponent, Infinity) is reached only by JSON reading and by ordering a
  number id against a text id (`by_key` → `compare` → `to_number`). Typed ids must keep `by_key`.
- **Sort ties:** all ties are decided by the JSON text of the whole record (#12/#13); typed sorts must
  carry that key.

---

## 3. Performance: what is prepared again per question

### 3.1 What every question pays (plan.rs `prepare`, 453-603)

For every question that plans, whatever it asks:
- `sort_records` (259-279) JSON-stringifies **every** teacher, room, age group, usual block (all
  weekdays, not just the date's), meeting, program and program day, builds a `String` key per record,
  and sorts them (with a key-string clone per insertion, section 4).
- `check_usual_blocks` (764-823) runs `usual_block_refusal` (split_dates allocation), `weeks_refusal`
  (with `cycle_weeks(center)` re-read per block, 783) and `block_applies` for **every** block.
- `apply_special_days` (1220-1359) walks the center's whole special-day list (`special_day_occurs` per
  day, `includes` on skipped dates) and, per room, clones the whole-center list (1349).
- `prepare_program_days` sorts all program days and runs `special_day_occurs` on each.
- Every `Problems::push` JSON-stringifies the problem for dedup (395); `sort_problems` stringifies again.

Of this, only "which blocks apply today", "which special days fall today" and "which program days run
today" depend on the date; the rest is the same for every date of a data set.

### 3.2 Questions that analyse the same day more than once

| Question | Analyses per call | Where | Fix (no answer change) |
|---|---|---|---|
| `standInOptions` | 2 + one per shift (a two-shift teacher: 4) | cover.rs:309 (`pieces_of`, without the teacher's absences), 515 (`stand_in_options_from`, called once at 455 and again per shift at 492) | Analyse `data` once and pass `&Work` to `stand_in_options_from`; `analyse` is deterministic and pure. Saves N+1-1 full analyses. |
| `dayHours` | 2 per date | hours.rs:38 and 44 (the second on a copy without covers, absences, meetings) | With `Center::read` (step 6) the second analysis reuses the teacher/room/block parsing and sorting; only covers/absences/meetings differ. Deriving the usual day from the first analysis is *not* safe: removing meetings changes `all_blocks` and the usual slots (`usual_place` 2133-2139), and shifts for cover-only teachers. |
| `usualHours`, `usualDay`, `usualRoomBlocks` | full `prepare` for one teacher's span or one list | plan.rs:1010, 1840, 1806 | Same `Center` reuse; `usual_hours` needs only the teacher's blocks and the center's closure. |
| `requestChecks` | `why_closed` + `special_days_on` per date (up to 61 dates), then a full `prepare` per open date for `noteRoomOut` | requests.rs:68-73, 84-91, 129-131 | One `Center`, then `Day::prepare` per date; `special_days_on` is computed twice per date (via `why_closed` and at 85). |
| `nextOpenDay` | up to 366 `plan_day`s | plan.rs:2930-2940 | Usually one (the cheap `why_closed` filters first); with `Center` reuse each extra day is cheaper. |
| `standInBlockIds`, `blockAppliesOn`, `blocksMeet` | `week_of_cycle` (parse and sort week marks) per block per date | records.rs:241-252, 120-137; blocksMeet up to `cycleWeeks` dates × 2 blocks (355-360) | Read week marks once per center. |
| Screens asking `coverOptions`, `couldGoIn`, `coverRefusal` for many stretches of one date | 1 each, so N per date | cover.rs:34, 82, 827 | Batch entry point (3.4). |

### 3.3 Repeated work inside one analysis

- `available_blocks` (plan.rs:1534-1561) scans **all** blocks of the center for one teacher; it is called
  per teacher by `available_times` (cover.rs:104-119) and twice per teacher in stand-in options
  (cover.rs:573 and `stand_in_parts` 617): O(teachers × blocks) with text parsing. Index availability
  blocks by teacher in `prepare` (they are excluded from `blocks_by_teacher`, plan.rs:575-582).
- `effects_of` rebuilds `places_by_id` (a `KeyMap`) on every call (cover.rs:190); in stand-in options
  that is per teacher per piece taken. Build it once into `Work`.
- `nap_window` reparses a room's nap times per spare slot per teacher (cover.rs:875).
- `segments_of` (plan.rs:2837-2863) builds a `format!` key per slot per teacher (288 × teachers
  strings); `public_place` builds up to three text keys per slot per place (2732-2784), plus
  `number_to_string` per slot in `effects_of` (cover.rs:234).
- `absence_counted` clones the teacher's shift list per call (`shifts()`, plan.rs:1617-1622).
- `locate_teacher` filters all covers and all absences per teacher (1869-1871, 2065-2070): O(T × C).

### 3.4 What a batch entry point would look like

Keep `ask` exactly as it is. Add, beside it:

```
pub fn ask_many(calls: &[(&str, Vec<Value>)], order: &dyn TextOrder) -> Vec<Answer<Value>>
```

which answers each call exactly as `ask` would, but memoises, for the duration of the batch only:
`Center::read(data)` per distinct records value (by `Rc` pointer, which is how `kvell_hold` already
shares them) and `analyse(data, date)` per (records, date), each as a `Result` so a thrown error is
repeated identically. Per-question checks that today come *before* `analyse` stay before it (e.g.
`check_times` → CoverRefused in cover.rs:79-81, 824-826), so the precedence of errors is unchanged.
`pieces_of`' "without this teacher's absences" and `day_hours`' plain copy are different data and get
their own entries. In the wasm adapter this is one more export, `kvell_ask_many(list)` returning a list
of `{ status, answer }`; the screens' `kvellRules` (which already keeps a day's plan per data set, lib.rs
comment lines 15-16) would send one batch per screen refresh. The crate stays stateless between calls,
as lib.rs promises; a longer-lived cache (a `Center` kept with `kvell_hold`'s records) would be the
adapter's choice and a separate decision.

---

## 4. Quality audit

**Panics.** No `unwrap`, `expect`, `panic!` or `unreachable!` in production code: all 17 `unwrap`s and
the one `panic!` are inside `#[cfg(test)]` (json.rs:425-509, dates.rs:175-253). All indexing was checked;
none is reachable by input. The ones that hold only by an internal invariant (worth making structural
when the code is touched):

| # | Where | Why it can't panic today | Input reaches it? |
|---|---|---|---|
| Q1 | plan.rs:2257, 2273 `slots[p.get("slot").to_number() as usize]` | Only internal problems carry `slot` (set 2037, 2048, 2220, always 0..288); NaN would give 0 | No. A typed slot-problem struct (step 1) removes the `Value` round trip. |
| Q2 | plan.rs:2020, 2110 slice `[from..to.min(SLOTS)]` | `check_times` guarantees start < end on 5-minute marks; `Counted` always gives from < to | Only via validated times. |
| Q3 | hours.rs:47-48 `usual.whereabouts[t]` | Both analyses have the same teachers in the same order (only covers/absences/meetings removed) | No; a shared `Center` makes it structural. |
| Q4 | cover.rs:393 `parts[i]`; 525 `keep[t]`; 708 `values()[0]`; plan.rs:2187 `ids[0]`, 2203 `records[0]`, 2231 `values()[0]`, 2275 `group[0]` | Lengths checked just before | No. |
| Q5 | value.rs:442-443 `as_bytes()[0]`, `&t[1..]`; 407-409 `bits[53]`; number.rs:30, 39 slicing; json.rs:105, 291 `s[i..]`, 268 `src[start..i]` | Non-empty / ASCII / `i ≤ len` / char-boundary invariants hold (stops are ASCII bytes; `hex4` uses `get`) | Yes (all input passes here), but safe. |

**Overflow and conversions.** All checked, none reachable: `as usize` from non-negative minutes
(plan.rs:1517, 1732-1733, 2107); `as i32` from bounded weeks (records.rs:96, 136); NaN `as i64` is 0
(records.rs:351, after the weekday is validated); requests.rs:113 `(to - from) * 1440` is at most ~5e9,
fine in `i64`; `add_days` takes only small internal `n` (the dateHelpers test passes arbitrary ones);
wasm/src/lib.rs:148 `n as u32` saturates and NaN gives 0, which is never a held id.

**Slow paths input can reach (not panics, worth a guard).**
- Q6 json.rs:183 / value.rs:74-80, 96-106: `Object::set` scans the record for every field, so a record of
  n fields parses in O(n²) (and `decode` rebuilds it the same way, json.rs:406-409). A 100,000-field
  record would take seconds. A temporary index during parsing keeps "last value, first place".
- Q7 records.rs:443-448 `special_day_dates`: with `repeatUntil` "9999-12-31" and a far `to` it steps ~52
  weeks × 8,000 years (~400k iterations) and then throws "Not a date: +010000-…" once the year passes 9999
  (dates.rs:144-148 writes it, `read_date` refuses it). Bounded, but cap at `to`.
- Q8 plan.rs:2262-2269 slot-problem grouping by linear search over JSON keys: O(g²) per teacher.

**Clones and allocations in hot paths.**
- Q9 sort.rs:45-87: `insertion_sort` clones each pivot and `merge_sort` copies both halves with `to_vec`
  at every level; with `(String, Value)` items (`sort_records` plan.rs:277, `sort_problems` 2925,
  effects cover.rs:245) that clones key strings O(n log n) times, and usual-block lists are often over 64
  items (merge path). Sort a `Vec<usize>` of indices with the same comparator on the keys, then permute;
  the comparator sees the same pairs in the same sequence, so results are identical.
- Q10 Name sorts call `rec.get("name")` + `to_text()` (two `String`s) and cross into the page's
  `Intl.Collator` per comparison: cover.rs:57-64, 744-754, 1009-1023. Precompute the texts once per item.
- Q11 `Value::get` returns an owned clone (an `Rc` increment for text/lists/records) at all 341 sites;
  `to_minutes` and `read_date` allocate via `to_text()` on every call (48 + ~30 sites). Add a borrowing
  `get_ref` and a `&str` fast path for `Value::String` (same results).
- Also: `Whereabouts` (plan.rs:159-174) is ~5 `Value`s + 2 `Option<Vec>` + a `Box` × 288 slots ×
  teachers, cloned per covered slot (2051) and per absent slot's `cover_ids` (2111); `KeySet::values`
  allocates a fresh `Vec` per call (plan.rs:1447, 2226, 2231; cover.rs:708); `f.with("placeId", …)`
  copies every fact record (cover.rs:538); `check_usual_blocks` and `locate_teacher` clone `rec` per
  block to satisfy the borrow checker (767, 1907) (cheap `Rc`, fine).

**Small correctness notes (found while reading).**
- Q12 (fixed in T26: `weeks_of` now uses the JS `trim`) records.rs:147-149 `weeks_of` used Rust's `str::trim` (Unicode White_Space: strips U+0085, keeps
  U+FEFF) where the rest of the rules use the JS set `is_space`. Outcomes mostly converge because
  `whole_number` re-trims later, but a week written `"1\u{85}"` becomes week 1 here while `whole_number`
  alone would refuse it (badWeeks). Unlikely in real data; no case pinned that reading, so T26 pinned the
  intended one with cases and switched to `trim()` from value.rs.
- Q13 (not fixed) hours.rs:26 says "in the records' order", but the plan's teachers are in `sort_records` order (id
  text, then JSON), not the order sent. Doc wording only.

---

## 5. serde / serde_json: recommendation

**Do not adopt serde in the shipped rules.** Weighed:
- What it would have to reproduce, all of which serde_json does differently by default: JS property
  order (integer-like names first; serde_json's map is sorted or, with `preserve_order`, insertion
  order); duplicate names keeping the last value *in the first place*; `"$undefined"` / `{ "$number":
  "NaN" }`; lone surrogates read as U+FFFD (serde_json refuses them); a 64-deep limit with its own
  message (serde_json's is 128); JS number text ("1e+21", "4" not "4.0"; serde_json writes ryu's form),
  so number.rs stays regardless; and the `Shared` interning with a byte budget that `door-wasm` relies
  on (json.rs:32-66, CLOUD-7). Each needs custom code on top of serde.
- Typed `#[derive(Deserialize)]` structs do not fit: every field must accept any kind of value and read
  it the JS way (section 1, #4-#6), which means a custom deserializer per field; the plain
  `Block::read(&Value)` of section 2 is shorter and reuses the existing readers.
- Size: serde + serde_json would *add* code to a 434,757-byte wasm built for size; json.rs is ~300
  lines of non-test code with no dependencies. No measured benefit exists to justify it.
- sort.rs cannot be replaced by `std` either: comparators like `by_key` are not total orders, and
  `std`'s sorts may panic on those since Rust 1.81 (fatal with `panic = "abort"`).

**Where serde_json is worth it:** as a **dev-dependency only**, for a differential/fuzz test that json.rs
accepts and refuses the same documents as a strict parser and reads the same numbers (excluding the
documented differences). That adds confidence at no size cost.
