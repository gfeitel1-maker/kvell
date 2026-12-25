---
name: change-kvell
description: Understand a center's own copy of Kvell and change it safely. Use when someone at a center asks how their Kvell works, what they have changed in it, for a change of their own, or for a newer version of Kvell that keeps their changes. A backup, or a move to another place, is move-kvell's.
---

# Understand and change a center's own Kvell

First read [the rules for every skill](../../README.md#rules-for-every-section) and [this section's](../README.md#rules).

For any AI tool with a shell, working for a center on its own copy of Kvell. The person may not be
a programmer: say what a change means for the people planning the day, and leave the code out of it
unless they ask.

To use Kvell rather than change it (read the day, assign a cover), use `skills/use/operate-kvell`; to
back it up or move it, `skills/move/move-kvell`.

## 1. Find out what you have

1. You are in the folder that holds `sfdx-project.json` and `salesforce/force-app/`. Without it, ask where their
   copy is. If it isn't kept in git yet (`git status` says so), run `git init`, then commit everything
   as "Kvell as we got it" before anything else, so every change after it can be seen and taken back.
2. Read `OUR-CHANGES.md`, if it is there: what this center has changed, when and why. Then compare it
   with the code: `git log --oneline` and `git diff <the commit Kvell was as they got it>`. When the
   two disagree, the code is what is true; tell the person, and put the file right.
3. Ask which Salesforce org is theirs and its CLI alias (`sf org list`). **Name it in every `sf`
   command** (`--target-org <alias>`), wherever another skill here says `kvell`. A center running
   Kvell on one computer (Kvell.exe) or on Cloudflare has no org: skip this step and step 4.
4. Somebody may have changed Kvell in Salesforce itself. Make the copy Salesforce is sent twice, outside the repository:
   `node salesforce/skills/deploy-to-org/deploy-copy.mjs make <folder A>` and again `... make <folder B>` (a TypeScript screen is its `.js`
   there; the repository's own project file stops a retrieve from it). In folder B run
   `sf project retrieve start --target-org <alias> --source-dir salesforce/force-app --source-dir core/screens`, then
   `git diff --no-index <folder A> <folder B>` (new files and changed ones). It brings back only what belongs to
   something in the copy, not something wholly new made in Salesforce, such as a flow: ask whether
   they made any. Show the person, in plain words, anything there that your copy doesn't have, and ask
   whether to keep it. Deploying without asking would undo it. Commit what they keep; take back the rest.
   **A change to a screen that is a `.ts` here
   comes back as its `.js`:** never copy that `.js` into the repository (a `.js` beside a `.ts` stops every build). Make the same change in the
   `.ts`, keeping its types (erasing keeps every line where it was, so a changed line of the `.js` is that line of the `.ts`), then
   `node salesforce/skills/deploy-to-org/deploy-copy.mjs make <folder C>` and `git diff --no-index <folder B>/core/screens/lwc/<name>/<name>.js <folder C>/core/screens/lwc/<name>/<name>.js`
   must show nothing (the `.ts`, erased, is what Salesforce has).

## 2. Understand it

Read in this order, as far as the question needs. Answer from these and the code, never from a guess.

| To know | Read |
|---|---|
| What each piece of code does | `README.md`, then the comment at the top of the module |
| What Kvell does, and must never do | `docs/protocol/README.md`, then the page for that part |
| How a day is worked out: ratios, who is where, what is short | `docs/rules.md`; the code is `core/engine/rules` (Rust) |
| What is kept in Salesforce | `docs/data.md`, and `salesforce/force-app/main/default/objects/` |
| How private things stay private | `docs/SECURITY.md` and `docs/protocol/access.md` |
| Kvell on one computer, without Salesforce | `docs/protocol/desktop.md`, then `windows/` |
| Kvell on Cloudflare, several admins | `docs/protocol/cloud.md`, then `cloudflare/` |
| How it looks, and why | `skills/design/visual-design` and `skills/design/styling-conventions` |

How it fits together, in five lines:
- A screen (`core/screens/lwc/`) never saves anything itself. It sends a change; the frame
  passes it on, and it is told whether that saved.
- `kvellRecords` turns the change into steps, `kvellChangeWords` into words for the history, and
  **one door**, `KvellDoor.apply` (Apex), does all of it or none, checks nobody changed it meanwhile,
  and keeps the history that Undo needs.
- `core/door/memoryDoor.js` is the same door without Salesforce, for tests, the preview and Kvell on one
  computer; Kvell on Cloudflare runs the same door in Rust (`core/engine/door`, built into
  `core/door/kvellDoor.wasm` by `npm run door:build`). A change to one is a change to all three.
- Kvell on one computer and on Cloudflare answer the screens' calls to Salesforce in `core/door/host.ts`. A new or changed
  call is a change there too; a test fails until it is.
- The rules work out the day: written in Rust (`core/engine/rules`), built as WebAssembly
  (`npm run rules:build`, into the static resource `core/screens/staticresources/kvellRules.resource`
  that every part ships). Tests ask them through `core/preview/testRules.js`. Screens ask
  the rules only through `kvellRules`, their one doorway (a few large calls about the records,
  `planDay`, `coverFor`, `standInFor`, and small ones given one record), and take plain date and time
  helpers from `kvellDateTime`, which keeps its own; a test holds them to it.
- A center's own words ("room", "cover") come from `kvellWords`, never typed into a screen.
- What a kind of department calls things is on its sheet (`core/screens/lwc/kvellKinds`, `docs/protocol/kinds.md`), read
  through `kvellWords`. A screen's texts that still write one ("teacher", "school year") are listed in
  `scripts/fixedWords/<screen>.json`; change one to ask for the word and take it off the list, and delete the file with its last.
  Then lower the count in `scripts/kinds.test.js` (`MOST_LISTED`); it never goes up.

Files that mention a `wiki` folder mean notes kept by Kvell's builders. They don't come with the code;
skip that step.

## 3. See whether it needs a change at all

Much is already a setting: hours, ratios, rooms, the center's words, absence reasons, messages'
wording, locations, all in Kvell's Setup. If a setting does it, say where it is and stop.

## 4. Make the change

Work this way throughout, whoever makes the change. A practice named in brackets is also a skill some
AI tools have: if yours has it, use it for that part; if not, the line itself is the practice.

- **Test first** (tdd): for a fix or anything new, write the test that fails without it, watch it fail,
  then make it pass.
- **Pin before moving** (working-with-legacy-code): before moving or reshaping code, write tests of what
  it does today and see them pass. Then move it; the same tests must still pass.
- **One named step at a time** (refactoring-patterns): a move is a named step that keeps what the code
  does (extract a function, move it, rename it), with every test passing after each step. A change of
  what Kvell does is a step of its own, never folded into a move.
- **Small doorways** (codebase-design): when a change makes or reshapes the way one part calls another
  (the rules, the door), keep the calls few, each doing much and hiding what is behind it. Write the
  design in the pull request.
- **Cause before fix** (diagnosing-bugs): when something breaks, or two versions answer differently,
  first make it fail on demand, then fix what that shows.
- **Kvell's words** (domain-modeling, domain-driven-design): name things in code as the protocol and the
  screens do (room, cover, stand-in, time off, location).
- **Skills and instructions** (writing-for-agents): a skill folder or a `CLAUDE.md` is written for an
  agent that opens it cold: numbered steps, each meaning said once.
- **Measure a speed change** (D229): a change made to be faster is measured before and after with
  `npm run -s bench` (`scripts/engineering/bench.js`), on a quiet computer, one heavy job at a time.
  Write both sets of numbers in the pull request and add a row to `docs/engineering/benchmarks.md`,
  with the rules' WebAssembly size; a speed change never changes an answer, so the rules' cases and
  the random comparison must pass unchanged. GitHub's run guards the ratios, not the times.
- **Kvell's own rules come first** wherever one of these skills asks for more: change only what the
  task needs, and mention, rather than fix, anything else you notice.

1. Say what you understood, what people will see, and anything it would take away. Wait for a yes.
2. Work on a branch (`git switch -c <what-it-does>`). Change only what was asked.
3. Write the behaviour down with its test: follow `skills/change/add-protocol-statement`. Put the center's
   own statements on a page of their own, `docs/protocol/ours.md`, numbered `OURS-1`, `OURS-2`, …, so
   a newer Kvell never uses the same number. Add that page to `PROTOCOL_DOCS` and `OURS` to `ID` in
   `scripts/protocol.test.js` (add-protocol-statement step 1), or the check can't see it. If one changes a statement Kvell came with, say which;
   mark Kvell's **retired** and move its tests to yours. A change to how a day is worked out also
   re-records the rules' cases (add-protocol-statement, step 4): every answer its list says changed
   must be one the person asked for.
4. A new field or object also needs its place in the Kvell Admin permission set, or nobody can see it.
   Add to Kvell's data; don't rename or remove what is there. Existing records need it.
5. Check: push the branch and open its pull request. GitHub runs every check (D168,
   `.github/workflows/ci.yml`: lint, the screens' type check, the tests with their coverage, the
   benchmark's ratio guard, the Node tests of one computer, Cloudflare, the trial site, the connector,
   the browser tools and same-code, `npm run build:all`, Rust's checks of `core/engine`, and the screen
   check on GitHub's Linux machine). A copy kept
   off GitHub runs each `run:` command in that file from Kvell's folder (`npm install` once first) instead,
   the Rust ones from `core/engine`, which need [rustup](https://rustup.rs) installed: the folder's
   `rust-toolchain.toml` has it fetch the right Rust.

   All must pass on the latest commit. Never delete, skip or weaken a test to get there; if a test is in the way, tell
   the person what it protects and ask.
6. Look at it: `npm run preview:build`, then serve the `core/preview` folder
   (any static file server does) and try it, at a computer's width and a phone's. Its people are
   invented and nothing leaves it. If the change touches the doorway to the rules or the frame Kvell
   opens in, open the real screens too, not only the preview: `skills/change/update-every-part` step 5.
7. If the change alters what a screen shows, look at it in pictures before anyone reviews it:
   1. Read the screen check on the pull request ([screen-check](../../test/screen-check/SKILL.md)). It
      takes every main screen at a computer's size, a short laptop's and a phone's, some also at 1024
      wide and under Salesforce's header, scrolled top, middle and bottom where long, and lists each one that changed, with its difference marked.
   2. If the change shows something the check doesn't take, take that too:
      - with the changed part open, and anything long on it at its longest (every group opened);
      - scrolled to the top, the middle and the bottom of the page, and of each long list on it.

      `skills/tools/browser.mjs` can drive the preview for this, as `check.mjs` does.
   3. Look at every changed picture yourself. Check for anything clipped, hidden under something
      pinned at the top, overlapping, cramped into a narrow column while room sits empty beside it, or
      columns that no longer line up. Fix what you find and run it again.
   4. When every change is meant, accept them from GitHub's run (screen-check, section 3) and commit the
      new approved pictures with the change.
8. Have the change reviewed by someone (or another AI tool) who didn't make it. Give them the change
   itself, not your conclusions about it, so the reading is their own. Give them the pictures from
   step 7 too: the changed approved pictures in the pull request, and any you took by hand. Say which
   screens and widths they show. Name the practices above that the change leaned on, for the reviewer to
   check it against: a move, that its tests were pinned first and each step kept what Kvell does; a new
   doorway, that it is small. The reviewer says what they found and what they didn't check, without
   scores.
9. Add a line to `OUR-CHANGES.md`: the date, what changed for the people using Kvell, why, who asked,
   the statements (`OURS-3`) and the main files. Commit it with the change.
10. Carry it to every part it belongs in: [update-every-part](../update-every-part/SKILL.md).

## 5. Put it where the center runs Kvell

- **One computer:** build Kvell.exe again (`windows/skills/build-windows-program`) and give the
  center the new one; their file stays where it is.
- **Cloudflare:** try it on the Mac with `cloudflare/skills/run-kvell-cloud-here`, then put the new
  Kvell on the center's account with `cloudflare/skills/put-kvell-on-cloudflare`; its records and
  settings stay.
- **Salesforce:**

1. Ask for a yes: it changes Kvell for everyone there.
2. If the change touches what is kept (`objects/`), have the person save a copy of their records
   first: in Salesforce, the gear, **Setup**, Quick Find **Data Export**, **Export Now**. If they have
   a sandbox or a second test org, deploy there first.
3. Follow `salesforce/skills/deploy-to-org`, with their alias: its step 8 first if it applies, then
   steps 2 to 4, and step 5 if it applies. The dry run and the Apex tests must
   pass. Never skip tests to make a deploy go through.
4. Open Kvell and do the thing that changed. Say what you saw, and what you didn't check.
5. To take it back: `git revert <its commit>`, then deploy again. A new field is left where it is;
   removing one removes what people typed in it.

## 6. Take a newer Kvell, keeping their changes

1. Commit everything, and make a branch (`git switch -c newer-kvell`).
2. Fetch the newer Kvell from where they got it: `git remote add kvell <its address>` once, then
   `git fetch kvell`. If their copy began as a download, with no history in common, unpack the version
   they *first got* and the newer one into two folders and compare those: what differs between them is
   what is new. Bring that in by hand.
3. `git merge kvell/main`. Where both changed the same place, read `OUR-CHANGES.md` for what the
   center wanted and Kvell's statement for what is new. Keep both where they can both be true. Where
   they can't, it is the person's choice: say what each one does.
4. If Kvell now does something they had built, offer to use Kvell's own and let theirs go: less to
   keep up. Say so in `OUR-CHANGES.md`.
5. Check and deploy as above. Every `OURS` test must still pass: that is what says their changes
   came through.
