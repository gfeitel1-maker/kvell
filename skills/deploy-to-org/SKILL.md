---
name: deploy-to-org
description: Deploy Kvell to a Salesforce org and run its Apex tests. Use when a change needs checking in a real org, or when setting Kvell up in a new org.
---

# Deploy Kvell to an org

Plain steps for any agent with a shell and the Salesforce CLI (`sf`). Kvell's own org has the CLI
alias `kvell`. Always name the org; the CLI's default org may belong to another project.

1. **Connect once.** `sf org login web --alias kvell --instance-url <the org's My Domain URL>`. A
   person logs in in the browser; never type their password. Check with
   `sf org display --target-org kvell`.
2. **Dry run first.** `sf project deploy start --target-org kvell --dry-run --test-level RunLocalTests --wait 20`.
   It changes nothing. Fix every component failure it lists, then repeat.
3. **Deploy.** The same command without `--dry-run`. Done means `Status: Succeeded` and every Apex
   test passing.
4. **Give access.** `sf org assign permset --name Kvell_Admin --target-org kvell` gives the
   logged-in user the Kvell tab. For another admin, add `--on-behalf-of <their username>`.
5. **Report** what deployed, the test count, and anything not checked (for example, the screens
   were not opened by a person).

Files the CLI must skip (Jest tests, editor settings) are listed in `.forceignore`.

Things an org refused that local checks missed, now guarded by `scripts/metadata.test.js`:
- `startingNumber` belongs inside `<nameField>`, not at the object level.
- A new object that an Apex test queries in user mode must already be in the org: deploy
  `objects` and `permissionsets` first (`--source-dir` each), then the full deploy with tests.
