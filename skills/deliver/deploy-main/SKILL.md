---
name: deploy-main
description: Use for an approved builder release of main to the named builder targets. Excludes owner installations and the combined preview.
---

# Merge, then put main live

## When to use

Release main to explicitly authorized builder targets.

## Inputs

Reviewed commit, required checks, named destinations and prior versions.

First read [the rules for every skill](../../README.md#rules-for-every-section) and [this section's](../README.md#rules).

## Allowed changes

Merge or publish only the stages and targets authorized for this run. Exclude the combined preview.

## Execute

For the builders' own places only: the Salesforce org with CLI alias `kvell`, Kvell on Cloudflare
(the Worker `kvell`) and the trial site (the Worker `kvell-try`), both on the builders' own Cloudflare
account. A center's own org, account or computer is [build-to-order](../build-to-order/SKILL.md)'s (there, its alias replaces `kvell` and every `deploy-copy.mjs` command gets `--other-org`: it refuses any alias but `kvell` without it).
Run from the kvell folder, one heavy job at a time on a shared computer.

### 1. Merge

1. **Every check has passed on the pull request's latest commit.** `gh pr view <number> --json
   headRefOid,mergeable` gives the head; `gh pr checks <number>` must show every check passed for it.
   A check still running, or one that passed on an older commit, isn't a pass.
2. **An independent review is done** on that same commit, by someone (or another AI tool) who didn't
   make the change, with what it found settled. A pull request that changes what Salesforce deploys
   also has its full dry run (`RunLocalTests`, not a short run) written on it, for this same commit
   (`salesforce/skills/deploy-to-org`, step 2, which also says what a stack of pull requests needs).
3. **Behind main?** Update the branch by merging main into it (`git merge origin/main`, then push),
   never by rebasing and force-pushing. The new commit needs its checks again, and its dry run when main
   brought anything Salesforce deploys: back to step 1.
4. **Merge on that exact commit:** `gh pr merge <number> --squash --match-head-commit <the head's hash>`,
   so main holds one commit per pull request.
   Type the hash itself, copied from step 1's answer, never a shell variable; GitHub refuses the merge
   if the branch moved since.
5. Wait for main's own run of the checks on the merge commit: find its id with
   `gh run list --branch main --limit 3`, then `gh run watch <id> --interval 60 --exit-status`, which
   reads it once a minute and ends when it does. Put nothing live until it has passed. Note main's head (`git fetch origin && git rev-parse origin/main`).

### 2. Salesforce: the `kvell` org

Compare main's head with the commit last put on the org (the last report of this skill), not only
with this merge: `git diff --name-only <last deployed commit> origin/main -- salesforce/force-app
core/screens core/door/cases sfdx-project.json .forceignore`. Deploy when that lists anything, or when
the last deployed commit isn't known; otherwise say "Salesforce unchanged since <commit>". From a clean
checkout of main's head:

1. **Deploy as one async job:** `node salesforce/skills/deploy-to-org/deploy-copy.mjs deploy --target-org kvell --test-level RunLocalTests --async`
   (a fresh copy with each TypeScript screen as its `.js`, never `sf project deploy start` in the checkout itself, which its project file stops; on a Node of another major version than `.nvmrc`'s it stops and prints the command, `npx -y node@<.nvmrc's version> salesforce/skills/deploy-to-org/deploy-copy.mjs ...`).
   Note the job id it prints.
2. **Read it no more than once every 5 minutes:** `node salesforce/skills/deploy-to-org/deploy-copy.mjs report --job-id <id> --target-org kvell` (never `sf project deploy report` in the checkout itself).
   Reading it nonstop once used up the org's daily API limit. Done means `Status: Succeeded`, with the
   components and tests counted; a failure is reported as it stands, never retried blindly.
3. **Run the Apex tests on their own** ([deploy-to-org](../../../salesforce/skills/deploy-to-org/SKILL.md),
   step 3): `sf apex run test --target-org kvell --test-level RunLocalTests --async`, then
   `sf apex get test --test-run-id <id> --target-org kvell` no more than once every 5 minutes, never a
   `--wait` that polls. Every test must pass in that separate run too.
4. **The permission set:** `sf org assign permset --name Kvell_Admin --target-org kvell` (harmless when
   already given), so a new object, field or tab is open to the admin.
5. **Open the real screens** after a change to the doorway to the rules or the frame (deploy-to-org,
   step 6). Otherwise say they weren't opened.

### 3. Kvell on Cloudflare: the builders' own app

1. `(cd cloudflare && npm install)` once, then `npm run cloudflare:build`; in `cloudflare/`,
   `npx wrangler deploy --dry-run` ends without an error.
2. In `cloudflare/`, `npx wrangler whoami` (or `npx wrangler login` first, the builder signing in
   themselves): it must name the builders' own account. Note its account ID.
3. **What it holds.** The builders' own app holds only made-up test centers; that is all it may ever
   hold. If it might hold anything else, or a center's file was opened there, stop: a person downloads a
   Kvell file from Setup, History, "Back up or move", first (as put-kvell-on-cloudflare step 4 says), and keeps
   it themselves, unread and out of the repository.
4. In `cloudflare/`, `CLOUDFLARE_ACCOUNT_ID=<that id> npx wrangler deploy`. It keeps the records,
   Access and the settings, and prints the address and the new version id. Note the version id.
5. **Check:** `curl -s -o /dev/null -w '%{http_code} %{redirect_url}\n' <the address>` says `302` and a
   `cloudflareaccess.com` sign-in address: Access is still in front. A `403` or `200` means it isn't:
   stop and report.

A deploy keeps the security settings (form keys, email addresses, overseers) as they were; to set or replace them, [set-up-security](../set-up-security/SKILL.md).

### 4. The trial site

1. `npm run trial:build`, then `node --no-warnings --test cloudflare/trial/trial.test.mjs`: all passing.
2. In `cloudflare/`, `npx wrangler deploy --config trial/wrangler.jsonc --dry-run`, then, on the same
   account as section 3, `CLOUDFLARE_ACCOUNT_ID=<that id> npx wrangler deploy --config trial/wrangler.jsonc`.
   Note the version id it prints.
3. **Check:** `curl -sI <the trial's address>` says `200`, with a `content-security-policy` line holding
   `connect-src 'self'`. Open it: the title says only "Kvell (preview)" (D228), and it opens on the demo
   center. [put-trial-online](../../../cloudflare/skills/put-trial-online/SKILL.md), step 7, has the fuller check.

### 5. Report

Say, in one message: the pull request and the merge commit; main's head that was put live (the
next run compares against it); for
Salesforce, the deploy job id with its components and tests, and the separate Apex run's id and count
(or "not affected"); the Cloudflare app's and the trial's version ids; the `302` and `200` checks; and
what wasn't checked (for example, nobody signed in to the Cloudflare app, or the screens weren't opened).

## Verify

Compare each approved target with the merged revision and exercise its smoke checks.

## Recover

On a partial release, inspect actual versions and job IDs before retrying. Hold any target with uncertain state.

## Hand back

Give one result per approved target including version, checks and rollback status.
