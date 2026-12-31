---
name: write-a-screen-in-typescript
description: Use when implementing a screen in TypeScript or converting an existing screen. Check generated output and behavior.
---

# Write a screen in TypeScript

## When to use

Implement or convert a TypeScript screen.

## Inputs

Screen contract, current screen, build path and expected behavior.

First read [the rules for every skill](../../README.md#rules-for-every-section) and [this section's](../README.md#rules).

## Allowed changes

Edit source and tests. Keep generated files in the build output.

## Execute

Every screen is a `.ts` file and its only source (D294, Greg: "Convert them all"; what the move cost and how it was proved is in
`docs/engineering/tickets.md`, T30 to T32). There is no `.js` of a screen: one in any `lwc` folder (outside `__tests__`), even beside a
helper's `.ts`, fails `scripts/typescript.test.js`. Tests stay `.js`.

Each part gets the same code with the types erased by the one build step (`core/build/eraseTypes.cjs`, which only removes types and keeps
every line and column): the preview, Windows, Cloudflare and the trial site through `core/build/screens.mjs`, Jest, ESLint, the connector's
hooks. The checker (`npm run -s types`) reads the `.ts` itself.

1. **Write the files** of a screen in its folder, `core/screens/lwc/<name>/`: `<name>.ts`, `<name>.html`, `<name>.css` (when it has styles) and
   `<name>.js-meta.xml`. `tsconfig.json` takes every `.ts` of an `lwc` folder by one pattern, but a new screen also needs its own
   `"c/<name>": ["./core/screens/lwc/<name>/<name>"]` line in `tsconfig.json`'s `paths` (no ending); `scripts/types.test.js` fails without it. Types every screen shares are in `core/types/kvell.d.ts`, written from `docs/data.md` and what the
   rules answer, never guessed.
2. **Only types that erase.** No `enum`, `namespace` or constructor parameter properties (`erasableSyntaxOnly`). A type-only import is
   `import type`.
3. **A property a method sets with `this.x = ...` is declared:** `declare x: T;` in the class (a field written without `declare` would
   start as `undefined` and could hide a value). A decorator's field (`@api`, `@track`) is written as it is, with its type.
4. **Imports between files of one folder, or of the screens' own modules, carry no ending:** `from './x'`, `from 'c/x'`. The build, Jest, the
   checker and the connector's hooks each resolve it to `x.ts`. Never write `./x.js` or `./x.ts`.
5. **Never look away from the checker:** no `@ts-ignore`, `@ts-expect-error` or `@ts-nocheck`, and no `any` without a comment starting `any:`
   that says why, on its line or just above (`scripts/types.test.js` fails each). If the checker finds a real mistake, fixing it changes what
   Kvell does: it is a change of its own, with its protocol statement and test ([add-protocol-statement](../add-protocol-statement/SKILL.md)).
6. **Check it:** `npm run -s types`, `npm run lint`, and the file's own tests (`npx sfdx-lwc-jest -- --maxWorkers=2 <its folder>`).
7. **Salesforce is sent a copy.** Its own TypeScript support refused a screen (2026-12-14, `this.template` and `this.dispatchEvent`), and the
   CLI sends files from disk, so a deploy always goes through `salesforce/skills/deploy-to-org/deploy-copy.mjs`: it writes each `.ts` directly
   in `lwc/<name>/` as its erased `.js` into a copy of the deploy folders and sends that. It refuses a `.ts` anywhere else in an `lwc` folder
   and a `.js` beside a `.ts`. After a successful `deploy --async` it names the `report` command to follow the job.
8. **Show the copy is what was deployed before:** with a stand-in `sf` first on `PATH` (a one-line script that prints a warning and exits 99,
   so a deploy can't start by accident), `node skills/change/type-a-screen/same-code.mjs --copy origin/main` must end "The copy is the same as
   the deploy folders on the base." That shows the copy is unchanged; it never replaces the Salesforce dry run
   ([deploy-to-org](../../../salesforce/skills/deploy-to-org/SKILL.md), step 2), which every pull request that changes what Salesforce deploys needs (`CLAUDE.md`).
9. **Carry it to every part** ([update-every-part](../update-every-part/SKILL.md)), opening the real screens. Report part by part: "changed
   and checked", "not affected", or "not carried yet, written in its sheet". A check not run is never called a pass.

## Verify

Check strict types and rendered behavior. For a conversion compare the emitted runtime code.

## Recover

If conversion changes behavior, separate that change and restore equivalence before continuing.

## Hand back

Report the screen, changed contract and build and browser evidence.
