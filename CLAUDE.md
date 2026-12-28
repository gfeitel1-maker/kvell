# Kvell: teacher coverage

**Maintaining a delivered installation?** Start with [the owner guide](OWNER.md). The builder procedures below apply only to the original development project. For an independent copy follow the owner guide and local safeguards. If ownership is unclear, stay read-only.

The project's rules and its code rules, in one file. `~/Dev/ECC Teacher App/CLAUDE.md` imports
this file and the vault's `project-boundaries.md` (ownership and what stays apart, kept out of this
public repository), so every session in the project loads both. Change this file by pull request like
any other file. Everything here is for this project only.

A program (Salesforce first, then Windows) an early childhood center's admin team uses to plan which teacher is in which
room when, and to cover the day when teachers are out.

## Read the wiki first

`~/Dev/ECC Teacher App/wiki/` is the project's Obsidian vault; below, `wiki/…` means this vault,
never `~/Dev/wiki`. Read `wiki/decisions.md` before asking Greg anything about scope, users or
direction: what is there is settled. When Greg decides something new, add it to
`wiki/decisions.md` the same day and fix every page that said otherwise. Greg should never have to
give the same instruction twice (Greg, 2026-12-05). The vault's own rules are in `wiki/README.md`;
the vault commits straight to `main` (kvell never does).

## Settled, in brief (details and dates in `wiki/decisions.md`)

- Users are the early childhood admin team. Not teachers (who may not have Microsoft accounts),
  not the front desk. Teachers may send a time-off request through a form with no login (D65).
- Coverage only: no pay or HR records; hours for payroll are an optional center setting (D199).
  Rooms are judged by each age group's ratio, which each center sets. Kvell never suggests who
  should cover.
- Teachers get messages about changes; the admin reviews and sends them.
- Salesforce unmanaged package first, then a Windows program using the center's own backend
  (such as a free cloud account). Centers run it; not a subscription. No paid signing certificate.
- One visual system on every screen: warm grey, white and blue; one button, one card.
- The builders' spec is `wiki/product/spec.md`.
- Start from scratch: the original prototype in `~/Dev/ECC Teacher App/from-zip/` is kept unchanged
  as reference for the idea; its code is not carried forward.
- Write recommendations as recommendations. Only Greg's quoted words go in `wiki/decisions.md`;
  open readings go in `wiki/open-questions.md`.

## Boundaries

- Ownership, and what stays apart from other work: `wiki/project-boundaries.md`. Nothing in this
  repository (code, docs, commits, PRs) names the organization that owns the original.
- Example data is made up. Never real staff, children or families, and never one center's brand
  in the product.
- Kvell's Salesforce org is its own Developer Edition org, CLI alias `kvell` (D53). Every `sf`
  command here names `--target-org kvell` (or `--target-dev-hub kvell`); never use the CLI's
  default orgs, which belong to other work.

## Code

Paths here are relative to the kvell repo (or the worktree you are in).

- Branch and open a pull request for every change; never commit to `main`. The checks run on GitHub
  (D168, `.github/workflows/ci.yml`: lint, the screens' type check (`npm run -s types`, `skills/change/type-a-screen`), the full Jest suite, the Node tests, the benchmark's ratio guard (`npm run -s bench`), `npm run build:all`, Rust's
  formatter, checker and tests of `core/engine`, and the screen check on GitHub's Linux machine, `skills/test/screen-check`). A pull request that changes anything
  Salesforce deploys (the folders in `sfdx-project.json`, it or a `.forceignore`) also needs the Salesforce dry run on this Mac
  (`salesforce/skills/deploy-to-org`, step 2: one full async job per head commit, a short run before it being extra and never counting for a merge, read at most every 5 minutes with `deploy-copy.mjs report`; always through `deploy-copy.mjs deploy`, which sends a screen written in TypeScript as its erased `.js`: `skills/change/write-a-screen-in-typescript`), its result written on the pull request; pull requests cut from one another take one full run between them, on the top one, as that skill says. Merge only when
  every GitHub check has passed on the pull request's latest commit and an independent review is done,
  with `--match-head-commit` on that commit.
- The coverage rules live in `core/engine/rules` (Rust), built as WebAssembly into the static resource
  `core/screens/staticresources/kvellRules.resource` (`npm run rules:build`), which every part ships;
  screens ask them only through `core/screens/lwc/kvellRules`. Keep them free of any platform's code.
- Engine work follows D229: the move to Rust kept behaviour equal (except the recorded deliberate
  differences, `core/engine/rules/tests/deliberate.rs`); engine changes now make it idiomatic Rust: typed
  domain inside (distinct ids, exact minutes, enums for states), JavaScript compatibility only at the
  edges where data comes in and goes out, each custom foundation kept only with a written reason. Keep
  the parity tests (the recorded cases in `core/engine/rules/cases/*.json`, run by
  `core/engine/rules/tests/cases.rs`, and `core/engine/door/tests/saved*.json`), and add tests drawn from the
  rules themselves and invariants, since two versions can agree on the same mistake. Measure before and
  after any speed change.
- Kvell behaves by its protocol (`docs/protocol/README.md`): numbered statements of what happens,
  who is allowed where and what actions can be taken, with the coverage rules (`docs/rules.md`)
  as its COVER part. Every statement in force needs a test that names its ID;
  `scripts/protocol.test.js` fails the build otherwise. A new or changed behaviour updates the
  spec in the wiki, the protocol and its tests together.
- Run tests with limited workers: `npx sfdx-lwc-jest -- --maxWorkers=2`. Lint: `npm run lint`.
- The code that connects the parts (`core/door`, `cloudflare`, `windows`, `salesforce/connect`) and every screen are TypeScript with
  only erasable syntax (`skills/change/type-connecting-code`, `skills/change/write-a-screen-in-typescript`; D294). A `.js` source file in any `lwc` folder fails a test.
  One build step, `core/build/eraseTypes.cjs`, only erases the types, for Rollup, Jest, Node run directly and the
  linter. `scripts/types.test.js` lists the few `.js` files allowed there and fails on a new one.
- Rust (`core/engine`): run `cargo` from that folder, so its pinned Rust and two-job limit apply.
- How to deploy to the `kvell` org: `salesforce/skills/deploy-to-org/SKILL.md`.
- Kvell is one repository in four parts (D145): `core/` (the same everywhere: screens, rules, the
  door), then `salesforce/`, `windows/` and `cloudflare/`, each holding only what is true of it alone.
  `MENU.md` lists the parts, what a center can pick, and the skill that builds each. A change reaches
  every part it belongs in before its pull request (`skills/change/update-every-part`).
- Repeatable work is written down as a skill folder, so any agent system can use it: for every part in
  its section of `skills/` (use, change, design, move, test, deliver), for one part in `<part>/skills/`.
  `skills/README.md` has the sections, the rules every one keeps, and how to add to them;
  `scripts/skills.test.js` holds it to that.

## Shared editor requirements

@AGENTS.md

Apply these requirements together with the rules above. Read the private handoff before editing.
