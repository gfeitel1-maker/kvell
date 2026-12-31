---
name: type-a-screen
description: Use when defining or reviewing shared screen types and contracts.
---

# Types for the screens, and the same-code check

## When to use

Define or tighten shared screen types.

## Inputs

Screen callers, data contracts and a working baseline.

First read [the rules for every skill](../../README.md#rules-for-every-section) and [this section's](../README.md#rules).

## Allowed changes

Change type declarations and their uses while preserving runtime behavior.

## Execute

Screens are written in TypeScript ([write-a-screen-in-typescript](../write-a-screen-in-typescript/SKILL.md)); this skill keeps what is
shared between them and the check that compares code.

1. **A shape more than one file uses goes in `core/types/kvell.d.ts`,** written from `docs/data.md` and what the rules answer, never
   guessed. The rules' answers there hold exactly the fields the rules in Rust give, with no catch-all, and `scripts/types.test.js`
   compares them with real answers: a field the rules add or drop fails it. A shape only one file uses is a `type` in that file.
2. **The checker is never told to look away.** `npm run -s types` runs strict, writes nothing, and reads the shared types too. No
   `@ts-ignore`, `@ts-expect-error` or `@ts-nocheck`, and no `any` without a comment starting `any:` that says why (`scripts/types.test.js`
   fails each). `npm run lint` then runs the rules in `.oxlintrc.json`, which read the types too (ESLint reads the files with their types
   erased): above all, work started and not waited for is refused. Wait for it; or, where nobody needs to, first see that it says its own
   failures, then write `void` before it. Never turn a rule off in a file. A new rule comes with its planted mistake in `scripts/types.test.js`.
3. **Show Salesforce is sent the same code:** `node skills/change/type-a-screen/same-code.mjs --copy [base]` (base defaults to
   `origin/main`) makes the copy `deploy-copy.mjs` would send and compares it with the deploy folders on the base: a file is the same bytes,
   or (JavaScript) the same code with comments, layout and brackets dropped, and nothing may be added, missing or different. It prints one line
   a file and exits 0 only when all match. Run it on the latest commit, the base freshly fetched, with a stand-in `sf` first on `PATH`.
   Without `--copy` it compares the files the branch changes in the deploy folders with the base's, and ends "Comments only." when only
   comments changed. Either is written on the pull request, and neither replaces the Salesforce dry run, which every pull request that
   changes what Salesforce deploys needs (`CLAUDE.md`).

## Verify

Run the strict type checker and verify existing callers still accept valid inputs and reject invalid ones.

## Recover

Trace each mismatch to the producer or consumer. Keep the existing contract until the disagreement is resolved.

## Hand back

List the types, affected screens and remaining mismatches.
