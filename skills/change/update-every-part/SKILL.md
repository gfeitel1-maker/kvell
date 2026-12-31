---
name: update-every-part
description: Use when a shared behavior change must reach multiple adapters. Trace affected parts and verify parity before delivery.
---

# Carry a change across every part

## When to use

Carry one behavior change across supported parts.

## Inputs

Protocol rule, affected hosts, fixtures and previous results.

First read [the rules for every skill](../../README.md#rules-for-every-section) and [this section's](../README.md#rules).

## Allowed changes

Modify affected shared code, adapters and tests. Keep publication separate.

## Execute

Kvell is one product in four parts ([MENU.md](../../../MENU.md)). A change made in one place has to
reach every part it belongs in, or the versions drift apart. Run this from the kvell folder as the
last step of [change-kvell](../change-kvell/SKILL.md) section 4, before the pull request.

1. **Say where the change lives.** If it is the same everywhere (a screen, a rule, a word, the door), it
   belongs in `core/` only, once. If it is true of one place only (Salesforce's email, Cloudflare's
   sign-in), it belongs in that part's folder. Never copy core code into a part.
2. **Follow it to every part.** Go down "The four parts" in MENU.md and, for each, answer: does this
   change reach it, and is anything there out of step? The usual places:
   - A screen calling Salesforce in a new or changed way: Apex in `salesforce/force-app/main/default/classes/`,
     and `core/door/host.ts`, which answers those calls on one computer and on Cloudflare. A test fails
     until the host answers every call the frame makes.
   - Words or facts true of one part alone (how Email goes, which ways to send it has, whose step puts the
     form online): never in a shared screen. Each part gives them as `c/kvellPart`, with the same keys, in its own
     file (`salesforce/force-app/main/default/lwc/kvellPart/kvellPart.ts`, `windows/part.ts`,
     `cloudflare/part.ts`, `core/preview/part.js`); a new key goes in all four. `scripts/partWords.test.js`
     fails if a screen names a part or a part's file lacks a key (SHOW-800, MSG-800).
   - A change to what is saved: `KvellDoor` (Apex), `core/door/memoryDoor.js` and the Rust keeper
     (`core/engine/door`) together. A change to one is a change to all three. Both answer every case in `core/door/cases/staticresources/KvellDoorCases.json`
     (`KvellDoorCasesTest` in Apex, `scripts/memoryDoor.test.js` in Jest): a new behaviour of the door is a new case there.
     Each case also needs its own `@IsTest` method in `KvellDoorCasesTest` (`caseNN` playing case NN - 1), and the
     count it asserts is kept equal to the number of cases, when a case is added or removed;
     `salesforce/doorCases.test.js` fails until both match. The table's `fieldCases` (DATA-47) work the same
     way with `fieldNN` methods playing field case NN - 1. The keeper in Rust (D177; `core/engine/door`, which Kvell on Cloudflare runs from `core/door/kvellDoor.wasm`:
     rebuild it with `npm run door:build` and commit it) answers the same cases (`core/engine/door/tests/cases.rs`, its
     pending list empty and held at 0) and keeps exactly what `memoryDoor` keeps (`core/engine/door/tests/saved*.json`,
     written by `scripts/doorSaved.test.js`), and the twin run (`core/door/compare/twin.mjs`) gives both
     the same random calls from fixed seeds: a change to `memoryDoor` reaches it too.
   - A new kind of record or field: `salesforce/force-app/main/default/objects/`, the Kvell Admin
     permission set, the field contract `core/door/fields.json` (DATA-47), and the Kvell file (FILE
     statements), so a move between parts keeps it.
   - Anything a part can't do yet: write it in that part's sheet ("What doesn't work here") and in
     MENU.md section 2 as "Not built yet". A gap is written down, never left silent.
3. **Build every part:** `npm run build:all` (the preview, the Windows program's page and server,
   Cloudflare's page). It must finish with no error.
**Independent installations:** use the checks in [Maintain](../../../OWNER.md#maintain) and
each affected host's local procedures. Record the exact revision, evidence and missing checks.
Never use the builders' accounts or publish to their repository. The remaining steps describe the
original development project only.

4. **Run every check:** push the branch and open its pull request; GitHub runs the checks that decide a
   merge (D168, `.github/workflows/ci.yml`) on every commit. Every job must pass on the latest commit:
   - "Lint, tests and build": `npm run lint`, the type check (`npm run -s types`: the screens' types,
     [type-a-screen](../type-a-screen/SKILL.md)), the full Jest suite with its coverage minimums (the
     screens, the rules, the door, Salesforce's files, the skills and the menu), the benchmark with its
     ratio guard (`npm run -s bench`), the Node tests of one computer, Cloudflare, the trial site, the AI
     connector, the browser tools and same-code, and `npm run -s build:all` (step 3 again).
   - "Rust engine": `cargo fmt`, `cargo clippy` (every warning an error, for this computer and for
     WebAssembly), `cargo test` (every rules' case) and the WebAssembly build in `core/engine`, then
     `node --no-warnings --test core/engine/wasm/engine.test.mjs core/engine/wasm/taken.test.mjs` and
     `node --no-warnings core/engine/compare/compare.mjs --seeds 1,2,3 --centers 1000`: the rules in Rust
     on random made-up centers from fixed seeds, held to the answers recorded from the rules in JavaScript
     before they were removed (fresh seeds run every night, "Rules compared nightly", not required, looking
     for a question that breaks the engine), the twin run (`core/door/compare/twin.mjs --seeds 1,2,3`:
     the keeper in Rust and `memoryDoor` given the same random calls, any difference printed with the line
     that runs it again; add `--wasm` to run the built `core/door/kvellDoor.wasm` as Cloudflare runs it), and a check that the rules every part ships
     (`core/screens/staticresources/kvellRules.resource`, the WebAssembly the screens run) are exactly
     what `core/engine` builds. `npm run rules:build` puts a new build where every part takes it; a
     difference prints the line that runs it again.
   - "Screen check", on GitHub's Linux machine: pictures of the main screens against the approved ones. A failure
     is read and accepted from the run's pictures ([screen-check](../../test/screen-check/SKILL.md)).

   GitHub's run decides, and takes about 8 minutes. On a computer other work shares, run only the test files you
   touched and push. Where GitHub can't be used, `mac-checks` runs them here: the commands in `.mac-checks`, which are the first two
   jobs' (the Rust ones from `core/engine`, with its pinned Rust). It leaves out the screen check
   ([screen-check](../../test/screen-check/SKILL.md) says how to run that here). Or run one command at
   a time, Jest always with `--maxWorkers=2`. The comparison runs on Node's official build of the
   version in `.nvmrc`, as every job does (`npx -y node@22.23.5`, which `.mac-checks` uses): its answers
   were recorded on it, and another Node may sort a name otherwise.
5. **Open the real screens** when the change touches the doorway to the rules (`core/screens/lwc/kvellRules`,
   `kvellEngine`), the frame every part opens in (`kvellSalesforceApp`), or how a part loads them. The
   tests and the preview can't see a page that loads the rules over the network: a blank first page
   in all three parts once passed every check. In each, open Kvell, then This week, Coverage (a day with
   someone out) and Assign cover, and read the browser's console for errors:
   - one computer: [run-kvell-here](../../../windows/skills/run-kvell-here/SKILL.md);
   - Cloudflare, locally: [run-kvell-cloud-here](../../../cloudflare/skills/run-kvell-cloud-here/SKILL.md);
   - Salesforce: after the dry run (step 6), whoever deploys to the builders' org opens it there
     ([deploy-to-org](../../../salesforce/skills/deploy-to-org/SKILL.md) step 6). Ask for it in the pull
     request if you can't deploy.

   Write what you opened and what you saw on the pull request; a part not opened is said as not opened.
6. **Check Salesforce itself** when anything Salesforce deploys changed (the folders in `sfdx-project.json`, it or a `.forceignore`):
   [deploy-to-org](../../../salesforce/skills/deploy-to-org/SKILL.md) step 2, the dry run, against the
   builders' org. It needs that org's sign-in; if it can't be run, say so. A change that only moves types
   also shows Salesforce is sent the same code with [type-a-screen](../type-a-screen/SKILL.md)'s
   `same-code.mjs --copy` (on the latest commit, against a freshly fetched main), written beside the dry run.
7. **Report part by part:** for each of the four, "changed and checked", "not affected", or "not
   carried yet, written in its sheet". Say which checks ran and which didn't. A check not run is never
   called a pass.

## Verify

Replay the same example across affected parts. Record unsupported cases separately from failures.

## Recover

When one part diverges, isolate the shared rule or adapter and rerun the affected comparisons.

## Hand back

Return a per-part result with the rule ID, evidence and remaining gaps.
