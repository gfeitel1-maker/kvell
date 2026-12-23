---
name: write-a-screen-in-typescript
description: Write a Kvell screen (a Lightning web component under core/screens/lwc) as a .ts file that is its only source, and prove every part still gets the same code, Salesforce included. Use for a screen already moved, and for each screen that moves next: Greg decided every screen moves (D294, "Convert them all"; T30 was the first, T31 follows).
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

1. **Move the file:** `git mv core/screens/lwc/<name>/<name>.js core/screens/lwc/<name>/<name>.ts`. Keep
   `<name>.html`, the style and `<name>.js-meta.xml` where they are (Salesforce wants that file name).
2. **Write the types, change nothing it does.** The same rules as
   [type-a-screen](../type-a-screen/SKILL.md) step 4 and [type-connecting-code](../type-connecting-code/SKILL.md):
   erasable syntax only (no enum, namespace or parameter property); a field set later is `declare`d, not
   initialised; a cast with a reason; no `any` without `any:`; never `@ts-ignore`. An `@api` field
   written `@api label: string = 'x';` erases to the same field the JavaScript had.
3. **Point the checker at it:** in `tsconfig.json`, the screen's `paths` entry names the `.ts`. Its `include` needs no line:
   one pattern takes every `.ts` under an `lwc` folder, and `scripts/types.test.js` fails for any that the checker doesn't list.
   `scripts/types.test.js` also holds a screen's `.ts` to no `any` without a reason, no `@ts-ignore`, `@ts-expect-error` or `@ts-nocheck`,
   and `scripts/rules.test.js` to the same imports as every file.
4. **Check it:** `npm run -s types`, `npm run lint`, the screen's own tests, and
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
7. **The dry run is still needed** for a pull request that changes this, as for any change to what Salesforce deploys, run through the copy
   ([deploy-to-org](../../../salesforce/skills/deploy-to-org/SKILL.md) step 2). The proof in step 6 says
   what it will be sent; only Salesforce says it takes it.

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
