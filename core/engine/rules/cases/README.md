# The coverage rules' cases

What Kvell's coverage rules (`docs/rules.md`, the COVER part of the protocol) answer, one question per
case, recorded first from the rules in JavaScript and, since step 2c of the Rust plan removed them, from
the rules in Rust. `scripts/coverCases.test.js` asks the rules every case, each by its name in the
rules, as the tests ask them (`core/preview/testRules.js`): `core/engine/rules/tests/cases.rs`
asks them every one (`cargo test` in `core/engine`), and `core/engine/compare/compare.mjs` asks every one again
through the WebAssembly build.

The cases ask the rules' questions (`scripts/coverCases/questions.js`), not the doorway's calls: the
doorway (`kvellRules`) offers the screens a few large calls made of them (`coverFor` is `coverRefusal`
with `coverOptions`; `standInFor` is the stand-in questions together), and the cases keep asking the
smaller questions, so each answer is pinned on its own.

## A case file

One file per test file the cases were recorded from:

```json
{
  "about": "…",
  "centers": { "3f9c0a1b2d": { "center": { "openTime": "07:00", … }, "rooms": [ … ], … } },
  "cases": [
    { "name": "R1 a usual block applies only on its weekday", "rules": ["R1"],
      "ask": "planDay", "with": [{ "$center": "3f9c0a1b2d" }, "2026-12-08"], "answer": { … } }
  ]
}
```

- `name`: the test the case was recorded from.
- `rules`: the coverage rules the case proves. It is empty for a case the test used only to set up
  another. Such a case still pins its answer, but proves no rule. `scripts/protocol.test.js` counts
  each case as a test of every rule in its `rules`.
- `ask`: the question asked, by its name in the rules (one of `scripts/coverCases/questions.js`).
- `with`: its arguments, in order. `{ "$center": "<key>" }` is a center, kept once in the file's
  `centers`. Each case gets a fresh copy of it.
- `answer`: what the rule answers. A case that throws has `throws` instead: `{ "name", "kind" }` of what
  it threw (`kind` is null when it has none), and for an `Error` or a `CoverRefused`, the `message` a
  person reads ("Not a date: null", "Refused: noSuchRoom"), which the rules in Rust must say word for word.
  A `TypeError`'s words come from the language and may differ.

JSON can't hold everything JavaScript can, so three values are written this way, in `with`, `centers`
and `answer` alike:

| Value | Written |
|---|---|
| `undefined` (a field present but unset, an array slot, or no answer at all) | `"$undefined"` |
| `Infinity`, `-Infinity`, `NaN` | `{ "$number": "Infinity" }` (and so on) |

## Recording them

The cases are recorded from the tests by `node scripts/coverCases/record.mjs`, so their answers are what
today's rules answer. It notes each call a test makes itself to one of those questions, in a test whose title
names a coverage rule. A call proves the test's rules when the test checks its answer: the test hands it,
or a part of it, to `expect`, or expects a plain value worked out since its last `expect`, or the call throws.

Record again only when a rule changes what it answers on purpose. The run ends with a list of every case
whose answer changed, every case gone or new, and every change to the rules a case proves. Review that
list and the answers of the cases it names, not the whole difference.

## Misshapen records

Records not shaped as `docs/data.md` says (a list entry that is null, a list that is text, records that
aren't a record) can't come from Kvell's own screens and doors, but the rules still meet them. Since the
screens moved to the rules in Rust (the Rust plan, step 2c), only Rust remains, so copying JavaScript's
accidents on such records is not worth it. One rule holds instead:

- **Where the rules in JavaScript refuse, Rust refuses.** It never quietly answers where JavaScript
  throws. A `TypeError` from misshapen records is a `TypeError` in both, though its words may differ.
  `misshapenRecords.json` pins the cases.
- **Where JavaScript answers nonsense on records that can't happen, Rust may refuse (a `TypeError`) or
  answer sensibly.** Each such place is listed below, with the case or test that pins Rust's answer.

### Deliberate differences

| Where | JavaScript | Rust | Pinned by |
|---|---|---|---|
| A list sent as text where JavaScript goes through it item by item: a whole list (`teachers: "abc"`, `rooms: ""`) or one inside a record (`roomIds: "r1"`, `recordIds: "c1"`). Text where a list is only searched, as `skippedDates`, is read as JavaScript reads it, and R36's dates may be text on purpose | goes through the text letter by letter (none for `""`) | refuses: a `TypeError` | `tests/deliberate.rs` |
| `toTime` before midnight (minutes below 0; only whole minutes from 0 to 1440 reach it) | `"-1:-5"` | `"-1:55"` | `dates::tests::a_time_before_midnight_is_written_deliberately` |
| A lone half of a UTF-16 pair in text (`"\ud800"`) crossing into WebAssembly | kept | read as U+FFFD; ids are never like that, and names are put in order by the page's `Intl.Collator` | `json::tests::a_lone_surrogate_is_read_as_the_replacement_character` |
| A `Date` object where a date is written (`"YYYY-MM-DD"`) | reads it as the `Date`'s local words ("Not a date: Mon Dec 07 2026 …") | is given its ISO text when it crosses into WebAssembly ("Not a date: 2026-12-07T00:00:00.000Z") | `core/engine/wasm/engine.test.mjs` |
| A hole in a list (`[, record]`) | skips it in `filter` and `find` | is given null for it when it crosses into WebAssembly, and refuses: a `TypeError` | `core/engine/wasm/engine.test.mjs` |
| Lists and records nested more than 64 deep crossing into WebAssembly | read | refused cleanly as unreadable | `json::tests::json_nested_too_deep_is_refused_cleanly` |

A repeat named `"constructor"` (or any other name every JavaScript object has) used to read as a retired
repeat in JavaScript; that was a mistake and both now answer null (`misshapenRecords.json`, R36).
