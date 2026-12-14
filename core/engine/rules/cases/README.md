# The coverage rules' cases

What Kvell's coverage rules (`docs/rules.md`, the COVER part of the protocol) answer, one question per
case. `scripts/coverCases.test.js` asks today's JavaScript rules every case, each by its name in the
rules. The rules in Rust (step 2 of the Rust plan) answer every case alike: `core/engine/rules/tests/cases.rs`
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
  it threw (`kind` is null when it has none).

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
