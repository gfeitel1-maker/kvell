---
name: write-a-screen-in-typescript
description: Convert Kvell screens (Lightning web components under core/screens/lwc) from JavaScript with JSDoc types to .ts files that are their only source, with a tool and a proof, a folder at a time, and prove every part still gets the same code, Salesforce included. Use for each folder that moves next: Greg decided every screen moves (D294, "Convert them all"; T30 was the first, T31 made the tool).
---

# Write a screen in TypeScript

First read [the rules for every skill](../../README.md#rules-for-every-section) and [this section's](../README.md#rules).

`kvellMonth` is the first screen written as a `.ts` file (T30, D294: every screen moves; what it cost is in
`docs/engineering/tickets.md`). A screen's `.ts` is its only source: there is no `.js` beside it, and one beside
it stops every build. Each part gets the same code with the types erased by the one build step
(`core/build/eraseTypes.cjs`): the preview, Windows, Cloudflare and the trial site through
`core/build/screens.mjs`, Jest, ESLint, the connector's hooks, the checker (`npm run types`, which reads
the `.ts` itself). **Salesforce is the exception:** its own TypeScript support refused this screen (2026-12-14, for `this.template` and
`this.dispatchEvent`; not known for a screen using neither) and the CLI sends files from disk, so a deploy goes
through `deploy-copy.mjs` (below). The first one passed a dry run that way (394 of 394 components, 493 of 493 tests).

## Convert one folder (the whole recipe)

Converting a folder changes only files in that folder, plus the importer lines the tool prints (below). No list,
`tsconfig.json` line, test key or ticket number is edited per folder: `tsconfig.json` names a screen without its ending
and takes every `.js` and `.ts` of a screen folder by one pattern each, the scanning tests read a path written `.js` as the `.ts`
that replaced it (`scripts/lib/sourceFiles.js`), and the checks below are the proof.

Run from the repository root, in the folder's own branch (start it from a fetched `origin/main`). `<dir>` is `core/screens/lwc/<name>`.

1. **Convert:** `node skills/change/write-a-screen-in-typescript/jsdoc-to-ts.mjs <dir>/*.js` shows what it would do. Add `--write`
   to do it: each file that has nothing left for a person is `git mv`d to `.ts` and rewritten (JSDoc types become TypeScript syntax; every
   description stays word for word; `// @ts-check` goes; the sentence "Types: written as comments the TypeScript checker reads" becomes
   "Types: written in TypeScript"). The converted file opens with its header comment, then the file's own imports, the `import type` lines (merged by module), the types, then the code. A file with something it can't be sure of is left as `.js` and the tool names each line (`STOP <file>:<line>: why`);
   see "When the tool stops" below. Test files in `__tests__` stay `.js`.
2. **Commit it,** then **prove it:** `node skills/change/write-a-screen-in-typescript/prove-conversion.mjs origin/main` (the commit the branch
   started at, if main has moved). It reads the new files from the commit and refuses a tree with uncommitted changes. For each converted file it
   checks four things, each anchored to a place in the code:
   the erased `.ts` is the same code as the old `.js` (the same syntax tree, and the same tokens in the same order);
   each piece of prose in the comments (a description, one tag's words, a `//` line) is there, word for word, before the same code token, and none is new
   (comments come from a real parse, so a comment after a template literal is read too); each type the comments held is written on the same parameter, field, variable, return,
   cast (covering the same expression), typedef, import or type parameter, with the same optional mark, and no new type, `?`, `!`, `satisfies`, type
   argument, default, member modifier, overload signature or `any` is there, and no TypeScript form it doesn't compare (`extends`, `implements`, `abstract`, `declare`
   anything, `export type ... from`, a class's type parameters, ...); types are compared by their tokens (a space inside a quote counts); no new `@ts-ignore`. A type's own
   description may move with the type (it is matched to the type's name). Each `@overload` is compared with its signature, in order (parameters, optional marks, return), and a
   `@typedef` with `@template` with its generic type. A `@type` above a function, a method or an object property that holds one is read as its parameters and return.
   **Every type tag of the old file must be matched to a place in the new one:** one no place was found for (a `@type` above `this.x = ...`, above a statement, or in a dead
   comment) fails and prints its old text and line, unless the new file writes the same type somewhere new (a `declare x: T`, an annotation, a cast) or a `// by hand:` comment
   on a line says `old line <n>` (it then says why the tag was dead or where it went). It must end "file(s) proved". It fails when no file was moved,
   when a `.ts` has no `.js` of the same name on the base, and when a `.js` is gone with no `.ts`. **It also fails when the branch changed any other file** (a shared
   type in `core/types`, an existing `.ts`, a `.d.ts`, a test, anything), unless every line changed is an import of a converted screen by its old `.js` name now its `.ts` name
   (the lines the tool printed), or the file is named with `--also <file>` (it is then listed as a note: a person says why in the pull request). Loosening a shared type to quiet `tsc`
   is exactly what this is for.
   **Read every note it prints:** each `declare` field with its line, its whole type, the lines where it is set and the old written type (if any); each `// by hand: <why>` place with its
   line, the reason, its whole type and the old type it replaces; a by-hand `any` that the old file did not have fails; a `// by hand:` marker with no type on its line is listed.
3. **Check it, light (this folder only):** `npm run -s types` (the checker reads the whole project: about 10 seconds) and
   `npx eslint <dir>`; `npx sfdx-lwc-jest -- --maxWorkers=2 <name>` (the folder's own tests); `npx sfdx-lwc-jest -- --maxWorkers=2 scripts/types.test.js scripts/typescript.test.js scripts/skills.test.js scripts/lists.test.js scripts/oneSavedLine.test.js scripts/partWords.test.js`.
   On this shared Mac run heavy ones as `lockf -k <the lock file the coordinator names> <command>`. GitHub runs everything else.
4. **Show Salesforce is sent the same code:** with a stand-in `sf` first on `PATH` (so a deploy can't start by accident: a one-line script that
   prints a warning and exits 99), `node skills/change/type-a-screen/same-code.mjs --copy origin/main` must end "The copy is the same as the deploy folders on the base."
   Every converted file reads "same code (erased from its .ts)". That is the proof that lets a typing batch skip its own dry run
   (below).
5. **Write it in the pull request:** the proof's output, the `--copy` output, and every place the tool stopped or `tsc` found a real mistake.

### Rules the tool and the proof keep

- Imports between files of one folder stay **without an ending** (`from './screens'`): that is how Salesforce reads them (it
  resolves `./x` to `x.js`), and the copy's text for each import is unchanged. Rollup (`core/build/screens.mjs`: `tsSiblings`),
  Jest, `tsc` (`moduleResolution: Bundler`) and the connector (`salesforce/connect/hooks.mjs`) each resolve `./x` to `x.ts` when only
  that is there. Never add `.ts` to an import.
- A file that Node scripts import by its `.js` name (`core/engine/compare`, `core/engine/wasm/engine.test.mjs`, `skills/test/morning-test`,
  `core/preview/demoRecords.js`, `core/preview/examples/make-examples.mjs`): the tool rewrites that import line to `.ts` and prints it. Plain Node
  (22.18 and later) runs a `.ts` that has no decorator and no import without an ending; the preview's Rollup erases the types. If a Node script can't take the `.ts`,
  stop and write it in the ticket.
- Tests and tools that name a screen file (`scripts/oneSavedLine.test.js`, `partWords`, `lists`, `styles`, `rules`, `salesforce/metadata.test.js`, `core/door/__tests__/host.test.js`)
  keep the `.js` name they have: they read it through `readSource`/`asSource` (`scripts/lib/sourceFiles.js`), which finds the `.ts`, and a text they scan is the erased JavaScript
  with its columns where they were (a regex for `const X = {` over a typed `const X: T = {` needs `const X\s*= {`). `scripts/typescript.test.js` fails a name that points at
  nothing, and an `import` that still names a `.js` that has become `.ts`. A new test that names a screen file does the same.
- Helper files (`<name>/screens.ts`, `leaveShared.ts`) are `.ts` beside the screen's own. `deploy-copy.mjs` takes a `.ts` directly in a screen folder, refuses any other `.ts`,
  and a `.js` beside a `.ts`.
- A property set in a method needs `declare x: T;` (see "what `npm run types` shows").

### What `npm run types` shows after converting (run on all 91 remaining files; 81 convert, 10 stop and stay `.js`)

Expect 57 errors in the 81, in three kinds. None is a mistake in the code. `npm run types` names the repository's own `tsc`
(`node node_modules/typescript/bin/tsc`): the converter's TypeScript 6 package also installs a `tsc` into `node_modules/.bin`, which is the wrong one.

- **TS2339 / TS2551, "Property 'x' does not exist on type 'Screen'" (51: kvellApp 26, kvellSalesforceApp 9, kvellHistory 3, kvellHeading 3, kvellTeacherWeek 2, kvellRoomWeek 2,
  kvellPrintPlan 2, kvellHome 2, kvellCalendar 2).** A property the JavaScript only set with `this.x = …` in a method. Add `declare x: T;` in the class, in the file's own words, with `T` the union of
  the types of every value assigned to `this.x` in the class (TypeScript's rule in JavaScript files), plus `undefined` when it is read before it is set. A `declare` is erased, so the code is
  the same. Never `x!`, a default or an initial value (they change the code or the type). The proof prints each `declare` with its type; read it against the assignments.
- **TS2345, `Set<unknown>` is not assignable to `Set<string>` (3: kvellRoomPopup 1, kvellUsualRooms 2).** `new Set()` was `Set<any>` to the JavaScript checker and is `Set<unknown>` now.
  Write the type on the variable the set is put in, as the exact type the code uses (here `Set<string>`: no code change, and not looser than before), and mark the line
  `// by hand: <why>` so the proof lists it for a person instead of failing it.
- **TS2322, `string | null | undefined` is not assignable to `string | null` (3: kvellPrintDay 2, kvellSalesforceApp 1).** A bracketed JSDoc parameter `[now=today]` is `T | undefined` to the JavaScript checker; `now: T = today` is only `T`.
  Write the exact old type, `now: T | undefined = today` (no code change), with `// by hand: <why>` on that line.
- Anything else is new: write it in the pull request with its file and line and do not fix it (see below).

The six that need a decision (TS2345, TS2322) are each fixed by writing **the exact old type** (never a looser one: no `any`, no `unknown`, no `!`) and never by changing code. If the exact old type
isn't clear, leave the file `.js` and write what you found in the ticket.

### When the tool stops

Each `STOP` line names a file and line, and the file is left as it was (nothing half-written). Do those by hand in the same commit, then run steps 2 to 5; the proof is the same. What it leaves, and what to do:
- `@overload` (and the `@param` of a name an overload repeats: "two type comments for one parameter"): write TypeScript overload signatures above the implementation, one for each, in the same order, with the same parameters (names, optional marks) and return; the proof compares them. Write a `@typedef` that has a `@template` as `type Name<T extends C> = ...`.
- Two `@type` comments on one field or variable ("two type comments for one parameter, field or variable"): keep the one that is the type, put the other's words in the description; or write the union by hand.
- One comment holding `@typedef` or `@import` and also `@param`, `@returns`, `@type` or `@template` ("split it into two comments by hand"): split the comment in two, the declarations first (the words stay before the same code).
- `Object`, `Function`, `*`, `?T`, `Array.<T>`, `function(...)` in a type: write the exact type (`Record<string, unknown>`, `(...args: never[]) => unknown`,
  `unknown` or the real shape, `T | null`, `T[]`); if the JSDoc's meaning is unclear, leave the stop in the ticket.
- an `any` with no `any:` reason beside it, and any other comment it can't place ("a comment with type tags that no code reaches", a `@type` above a statement it doesn't know, `@type` on an object property,
  "a type tag would be left in the output"): put the type on a variable or write a cast. The tool never writes a file that would still hold a `@param {`, `@returns {` or `@type {`.
- If the checker reports a real mistake after conversion (not one of the gaps above): **write it in the pull request and
  the ticket with file and line, and do not fix it** here; this change is behaviour-neutral. If a type must be loosened for the file to pass, loosen it with an `any:` reason,
  never `@ts-ignore`, and write that down too.

## The checks behind each step (as for the first screen)

4. **Check it (the first screen's list):** `npm run -s types`, `npm run lint`, the screen's own tests, and
   `npx sfdx-lwc-jest -- --maxWorkers=2 scripts/types.test.js scripts/consistency.test.js scripts/styles.test.js scripts/partWords.test.js scripts/oneSavedLine.test.js scripts/typescript.test.js`
   (every test that scans the screens reads `.ts` too: list files with `scripts/lib/sourceFiles.js`, never a pattern that names `.js` alone;
   `scripts/typescript.test.js` fails a test or tool that does).
5. **Show every part gets the same code:** build `build:all` and `trial:build` before and after (the
   build before from the commit the branch started at) and
   `node skills/change/type-connecting-code/same-code.mjs --built <before> <after>` on each output folder.
   It must say "Same code." Open the screen in the real preview (`npm run preview:build`, serve
   `core/preview`) and use it: what the screen's `@api` fields, method and events do.
6. **Show Salesforce gets today's files:** on the latest commit, with main fetched,
   `node skills/change/type-a-screen/same-code.mjs --copy origin/main` builds the copy Salesforce is sent
   and compares every file of the deploy folders with main's: the same bytes, or the screen's `.js` as the
   same code. It must end "The copy is the same as the deploy folders on the base." (run it against the
   commit the branch started at when main has moved on with other changes).
7. **The dry run:** a pull request that changes what Salesforce deploys needs the dry run run through the copy
   ([deploy-to-org](../../../salesforce/skills/deploy-to-org/SKILL.md) step 2). **Recommended for a conversion batch:** the first and the last batch get their own
   dry run; a batch in between whose `--copy` output (step 4 above of the recipe) shows only "same bytes" and "same code (erased from its .ts)" for every file, and
   ends "The copy is the same as the deploy folders on the base.", writes that output on the pull request instead, as CLAUDE.md allows a typing batch to
   with "Comments only." (here the proof is stronger: every file's code is compared, and the helper `.ts` files are sent as the `.js` the CLI reads).
   The coordinator confirms the rule before it is used. The dry run before any deploy still covers it.

## How Salesforce is sent it

`node salesforce/skills/deploy-to-org/deploy-copy.mjs deploy --target-org kvell <the options of sf project deploy start>` (`npx -y node@<the version in .nvmrc>` when this Node has another major version; it stops and says so):
a fresh copy of the folders `sfdx-project.json` lists, in a new folder outside the repository, each screen's
`.ts` written as its `.js`, then `sf project deploy start` with those options inside it, then the copy removed.
It is never kept or committed, so it can't be stale. It stops, sending nothing, for a `.ts` that is not a
screen's own file, a `.js` beside a `.ts`, a missing folder, or a copy that isn't exactly the folders' files;
`salesforce/skills/deploy-to-org/deploy-copy.test.mjs` holds each. A deploy or dry run started in the
repository itself is stopped by Kvell's own doing: the repository's `sfdx-project.json` ends with a package folder that is
never there, so the CLI refuses the project and names it (the copy gets the real file). Not provable without `sf`:
the CLI's refusal is tried on the Mac, `sf project deploy start --target-org kvell --dry-run` in the repository. Reading a job is
the same tool, `deploy-copy.mjs report --job-id <id> --target-org kvell` (also `resume`, `cancel`, `quick`), which runs in a small
temporary project outside the repository, so it doesn't depend on what the CLI does with the repository's file.
It also refuses an org other than `kvell` unless `--other-org` is added, and a path option pointing into the repository.
