# Kvell code

Project rules and Greg's decisions are in the project folder above (`../CLAUDE.md` loads from
there, and `../wiki/decisions.md`, `../wiki/product/spec.md`). This file covers the code only.

- Branch and open a pull request for every change; never commit to `main`. CI must pass and an
  independent review must be done before merging.
- The coverage rules live in `force-app/main/default/lwc/coverageRules/` as plain JavaScript with
  no Salesforce imports, so Part B (Windows) can reuse them. Keep it that way.
- Every rule number in `docs/rules.md` marked "built" needs a test whose name starts with that
  number; `scripts/rules.test.js` checks it. A new or changed rule updates the spec in the wiki,
  `docs/rules.md` and its tests together.
- Run tests with limited workers: `npx sfdx-lwc-jest -- --maxWorkers=2`. Lint: `npm run lint`.
- Kvell's own Salesforce org has the CLI alias `kvell` (D53). Every `sf` command names it
  (`--target-org kvell`). How to deploy: `skills/deploy-to-org/SKILL.md`.
- Repeatable work is written down as a skill folder in `skills/` (a `SKILL.md` with plain steps),
  so any agent system can use it.
- Example data is invented. Never real staff, children or families.
