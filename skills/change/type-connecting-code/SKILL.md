---
name: type-connecting-code
description: Use when typing the code between screens, the engine and host adapters.
---

# Type the connecting code

## When to use

Add types at a host or engine boundary.

## Inputs

Adapter source, callers and comparable before and after builds.

First read [the rules for every skill](../../README.md#rules-for-every-section) and [this section's](../README.md#rules).

## Allowed changes

Change erasable types and the corresponding build inputs only.

## Execute

The code that runs in production outside the screens (`core/door`, `cloudflare`, `windows`,
`salesforce/connect`) is TypeScript: one set of code, with a build step that only erases the types
(`core/build/eraseTypes.cjs`, the choice and what was tried are in `docs/engineering/tickets.md`, T27).
The screens are TypeScript too ([write-a-screen-in-typescript](../write-a-screen-in-typescript/SKILL.md)).
`core/door/memoryDoor.js` stays JavaScript until the keeper in Rust replaces it (`core/door/memoryDoor.d.ts` says what
it takes and answers, for the files that import it). The connector's entry points and `hooks.mjs`
(`salesforce/connect`) stay JavaScript too: on Node 22.15 to 22.17 they run before the hooks that read TypeScript exist.
What Kvell uses of Node is declared in `core/types/node/node.d.ts`, not taken from Node's type package. Tests, build
configurations (`rollup.config.mjs`) and the comparison tools stay JavaScript; `scripts/types.test.js` lists
every other `.js` it allows, and fails on a new one.

1. **Write it as erasable TypeScript.** No enums, namespaces or parameter properties (`erasableSyntaxOnly`);
   `import type` for a type (`verbatimModuleSyntax`); a relative import names its file with `.ts`. A field
   set later than its class's constructor is `declare`d, so nothing is made of it earlier than it was.
2. **To move a file:** `git mv x.js x.ts`, then give each thing its type from the real shapes
   (`docs/data.md`, `docs/protocol`, `core/types/kvell.d.ts`, `core/types/door.d.ts`,
   `core/door/fields.json`). Add the file's folder to `tsconfig.json`'s `include` if it is new.
3. **Type it, change nothing it does.** Data from outside (an HTTP body, a SQLite row, the WebAssembly's
   text, Salesforce's answer) is `unknown`, narrowed only where the code already checks it; where it
   doesn't, a cast with a comment saying what makes it so. A cast `(x as T)` or `!` is erased and brackets
   don't count as code, so it changes nothing. No `any` without a comment starting `any:`, and never
   `@ts-ignore`, `@ts-expect-error` or `@ts-nocheck`. If the checker finds a real mistake, don't fix it
   in the same pull request: list it (file, line, what goes wrong) and fix it in its own, with its
   protocol statement and test ([add-protocol-statement](../add-protocol-statement/SKILL.md)).
4. **Check it:** `npm run -s types`, `npm run lint` (ESLint reads the `.ts` files with their types erased, then oxlint
   runs the rules that need the types: [type-a-screen](../type-a-screen/SKILL.md), rule 2),
   the file's tests (`npx sfdx-lwc-jest -- --maxWorkers=2 <its tests>` for Jest ones, `node --no-warnings
   --test <file>` for the others), and `npm run build:all` with `npm run trial:build`.
5. **Show it is the same code:** fetch main, then on the pull request's latest commit run
   `node skills/change/type-connecting-code/same-code.mjs`. It erases the types from each `.ts` file that
   has a `.js` or `.mjs` of the same name on main and compares it with that, as code with comments and
   layout dropped (the file extension in an import's own path counts as the same), and ends "Same code."
   or says which statements differ. Build main's bundles (`windows/dist`, `cloudflare/public`,
   Wrangler's `deploy --dry-run --outdir`) into a folder before the change, and compare them after with
   `node skills/change/type-connecting-code/same-code.mjs --built <before> <after>`. Write both outputs on the
   pull request, and say for each difference why it is meant.
6. **Nothing Salesforce deploys changes:** `sfdx-project.json` lists its folders; a pull request that
   touches only the rest needs no Salesforce dry run (`git diff --name-only origin/main | grep -E
   '^(salesforce/force-app|core/screens|core/door/cases)/' | grep -v __tests__` is empty).
7. **Carry it to every part** ([update-every-part](../update-every-part/SKILL.md)).

## Verify

Run the same-code comparison below and the affected adapter tests.

## Recover

If output differs, isolate the first runtime difference and separate any behavior change from the typing work.

## Hand back

Report compared artifacts, adapter coverage and unresolved differences.
