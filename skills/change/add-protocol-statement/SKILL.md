---
name: add-protocol-statement
description: Use when adding or revising a behavior contract. Connect its identifier, implementation and executable checks.
---

# Add a protocol statement

## When to use

Define a new behavior or revise an existing rule.

## Inputs

User decision, relevant protocol section, existing identifiers and an observable example.

First read [the rules for every skill](../../README.md#rules-for-every-section) and [this section's](../README.md#rules).

## Allowed changes

Edit the applicable contract and checks. Keep implementation changes within the approved scope.

## Execute

Plain steps for any agent. The protocol is explained in `docs/protocol/README.md`.

1. **Find its protocol** in the table in `docs/protocol/README.md`: ACCESS (who is allowed where),
   ACT (what an admin can do and what happens), SHOW (what the screens show), DATA (records to the
   rules), ROOMS, TEACH, LEAVE, SETUP, MSG, HIST (the one door, history, Undo), IMPORT, FILE (the
   Kvell file), DESK (Kvell on one computer), CLOUD (Kvell on Cloudflare), PRINT (Kvell on paper), FORM, API (the connector), or COVER (how a day is
   planned: `docs/rules.md`). A new protocol is a new page in
   `docs/protocol/`, listed in `README.md` and in `PROTOCOL_DOCS` and `ID` in
   `scripts/protocol.test.js` (a test fails if a page isn't read).
2. **Write the statement** as a new row with the next unused number (when several agents work in
   parallel, each takes only numbers from the range its brief reserves for it, so two branches
   never pick the same number; without a reserved range, ask the coordinator for one): one MUST, MUST NOT or MAY in
   plain words, citing the decision it comes from (`D23`). Never renumber or reuse a number; mark a
   statement that no longer applies **retired**.
3. **Status.** "planned" if it isn't built yet. "in force" only once a test proves it.
4. **Write the test** and put the ID at the start of its title (Jest), or in a comment directly
   above `@IsTest` (Apex). The test must fail if the behaviour breaks.
   A coverage rule (COVER) also gets its cases, which the rules in Rust must answer too:
   1. In the rule's test, ask the rule's own question, by its name in the rules, from
      `kvell-test/testRules` (`core/preview/testRules.js`): a case is recorded only from a call to one of
      the rules' questions (`scripts/coverCases/questions.js`). A new question is added to that list, to
      the rules in Rust (`QUESTIONS` in `core/engine/rules/src/lib.rs`) and to `testRules`.
   2. Make the change in the rules in Rust (`core/engine/rules`), then `npm run rules:build`: the tests ask
      the build every part ships.
   3. Record on Node's official build of the version in `.nvmrc` (22.23.5): name order depends on
      Node's language data (ICU), so both recorders refuse any other Node, or the same version with
      other language data (Homebrew's, say), saying which. `npx -y node@22.23.5` runs it without
      installing anything else (npm fetches it once and keeps it). Run
      `npx -y node@22.23.5 scripts/coverCases/record.mjs`. It rewrites `core/engine/rules/cases/` from the tests and
      ends with a list of answers changed, cases gone or new, and rules a case proves.
   4. Check that list: every new case is the new rule, and every changed answer is a change the rule
      was meant to make. Copy the list into the pull request, and commit the case files with the test.
   5. Run the random comparison, on the same Node: `npx -y node@22.23.5 --no-warnings
      core/engine/compare/compare.mjs --seeds 1,2,3 --centers 1000`. It lists every center and
      question whose answers differ from the recording. Check each one is the change meant, then record
      again with `--record --accept-changes` (without `--accept-changes` it writes nothing while
      anything differs), and copy the list it accepted into the pull request with why each answer
      changed. If it says the questions asked changed, something changed `centers.mjs` or `compare.mjs`
      instead: it records nothing, even with `--accept-changes`; put that back.
5. **Check.** `npx sfdx-lwc-jest -- --maxWorkers=2` must pass; `scripts/protocol.test.js` fails
   if a statement in force has no test or a test names an ID that isn't in force. It reads Jest's tests
   and Node's in `windows/` and `cloudflare/` (`node --no-warnings --test windows/server.test.mjs` and
   `node --no-warnings --test cloudflare/cloud.test.mjs`, which must pass too). Apex tests run
   in the org with `salesforce/skills/deploy-to-org`.
6. **Keep the wiki in step.** A change in behaviour also updates the builders' wiki (`wiki/product/spec.md`, beside the kvell folder) in the
   same piece of work (an agent whose brief limits its files says so in its report, and the
   coordinator updates the spec before merging), and a decision of the project's owner goes
   in its `decisions.md`.

**Coordinators of parallel work:** every brief that may add protocol statements, fix rounds
included, names its own reserved range of numbers. Twice a round of parallel fixers without ranges
picked the same number (SHOW-28, SHOW-93); a merge then has to renumber and fix the tests.

## Verify

Find the statement by ID and demonstrate a passing example and a counterexample the check rejects.

## Recover

Resolve duplicate or conflicting statements with the owner before treating the rule as settled.

## Hand back

Link the statement, executable check and any unimplemented behavior.
