# Kvell code

Project rules and Greg's decisions are in the project folder above (`../CLAUDE.md` loads from
there, and `../wiki/decisions.md`, `../wiki/product/spec.md`). This file covers the code only.

- Branch and open a pull request for every change; never commit to `main`. The checks must pass
  and an independent review must be done before merging. For now the checks run on this Mac, not
  on GitHub (D107: no paid GitHub minutes): run `mac-checks` in this folder on the pull request's
  latest commit (it runs the commands in `.mac-checks`: lint and the full Jest suite), write the
  result on the pull request, and merge with `--match-head-commit` on that commit.
- The coverage rules live in `force-app/main/default/lwc/coverageRules/` as plain JavaScript with
  no Salesforce imports, so Part B (Windows) can reuse them. Keep it that way.
- Kvell behaves by its protocol (`docs/protocol/README.md`): numbered statements of what happens,
  who is allowed where and what actions can be taken, with the coverage rules (`docs/rules.md`)
  as its COVER part. Every statement in force needs a test that names its ID;
  `scripts/protocol.test.js` fails the build otherwise. A new or changed behaviour updates the
  spec in the wiki, the protocol and its tests together.
- Run tests with limited workers: `npx sfdx-lwc-jest -- --maxWorkers=2`. Lint: `npm run lint`.
- Kvell's own Salesforce org has the CLI alias `kvell` (D53). Every `sf` command names it
  (`--target-org kvell`). How to deploy: `skills/deploy-to-org/SKILL.md`.
- Repeatable work is written down as a skill folder in `skills/` (a `SKILL.md` with plain steps),
  so any agent system can use it.
- Example data is invented. Never real staff, children or families.
