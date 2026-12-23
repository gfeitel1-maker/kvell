---
name: type-a-screen
description: Give one of Kvell's screens (or a plain module beside them) TypeScript types, written as comments the TypeScript checker reads, as a pure translation with no change in behaviour. Use for each file of the Rust plan's step 3 (the screens in TypeScript), smallest first.
---

# Type a screen

First read [the rules for every skill](../../README.md#rules-for-every-section) and [this section's](../README.md#rules).

The screens stay JavaScript. Their types are comments (JSDoc) that the TypeScript checker reads
(`npm run types`, which runs `tsc -p tsconfig.json`: strict, nothing written out), so every part keeps
running and deploying the same files, with no build step. Types every screen shares are in
`core/types/kvell.d.ts`, which only the checker reads. Why not `.ts` files: Salesforce compiles a
`.ts` screen itself and checks it with its own types, which refused `this.template` and
`this.dispatchEvent` on a screen (tried on the builders' org, 2026-12-14); and the tests, the preview,
the Windows program and Cloudflare would each need a TypeScript build. Since T27 they have one (the
connecting code is TypeScript, [type-connecting-code](../type-connecting-code/SKILL.md)), and every screen is to
move to `.ts` (D294, Greg: "Convert them all"; `kvellMonth` is the first, T30, and the rest follow in T31,
[write-a-screen-in-typescript](../write-a-screen-in-typescript/SKILL.md)): Salesforce is sent a copy with its types erased.
Until a screen has moved it stays JavaScript with the comment types this skill writes.

1. **Pick the next file,** smallest first, among those `tsconfig.json`'s `include` doesn't list yet.
   The rules' doorway (`kvellRules`) was the first, so the answers the screens read are typed.
2. **Mark it typed:** `// @ts-check` on a line of its own above the first `import` or other statement
   (further down, TypeScript ignores it), and the types it uses from the shared file in one comment:
   `/** @import { Records, Id } from 'kvell/types' */`. Add the file to `include` in `tsconfig.json`.
   `scripts/types.test.js` fails a marker below the first statement, and any `.js` or `.mjs` file in
   Kvell marked and not checked, or checked and not marked.
3. **Run `npm run -s types`** and give each thing it asks about its type, in a comment just above it:
   `/** @type {Records | undefined} */` above an `@api` field, `/** @param {KeyboardEvent} event */`
   above a method, `/** @typedef … */` for a shape only this file uses. A shape more than one file
   uses goes in `core/types/kvell.d.ts`, written from `docs/data.md` and what the rules answer, never
   guessed. The rules' answers there hold exactly the fields the rules in Rust give, with no catch-all,
   and `scripts/types.test.js` compares them with real answers: a field the rules add or drop fails it.
4. **Change nothing it does.** Only comments, and a cast where the file already counts on something
   the checker can't see, with a comment saying why (`/** @type {Records} */ (this.data)` in a
   method offered only once there are records). Never `@ts-ignore`, `@ts-expect-error` or
   `@ts-nocheck`, and no `any` without a comment starting `any:` that says why, on its line or just
   above (`scripts/types.test.js` fails each).
   If the checker finds a real mistake (a value that can really be missing, a wrong field), stop: fixing
   it changes what Kvell does, so it is a change of its own, with its protocol statement and test
   ([add-protocol-statement](../add-protocol-statement/SKILL.md)), in its own pull request.
5. **Check it:** `npm run -s types`, `npm run lint`, and the file's own tests
   (`npx sfdx-lwc-jest -- --maxWorkers=2 <its folder>`). The screen check must show no change.
6. **Show it changes only comments:** fetch main, then on the pull request's latest commit run
   `node skills/change/type-a-screen/same-code.mjs`. It compares every file the branch changes in a
   folder Salesforce deploys (`sfdx-project.json`'s package folders) with main's, as code with comments,
   layout and brackets dropped, and must end "Comments only." Write its output on the pull request;
   that stands in for the Salesforce dry run, since Salesforce gets the same code. A batch that
   isn't comments only (a fix found on the way belongs in its own pull request) needs the dry run.
7. **Carry it to every part** ([update-every-part](../update-every-part/SKILL.md)): for the doorway or
   the frame, opening the real screens. Say in the pull request what the checker found and how each
   finding was settled.
