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
3. **Deploy.** The same command without `--dry-run`. Then run the Apex tests on their own:
   `sf apex run test --target-org kvell --test-level RunLocalTests --wait 20`. A deploy once
   reported every test passing while two failed when run alone, so done means `Status: Succeeded`
   AND the separate run showing every test passing.
   Before any of this, an agent that wrote or changed Apex runs a check-only deploy of the classes
   with their tests (`--dry-run --source-dir force-app/main/default/classes --test-level
   RunSpecifiedTests --tests KvellControllerTest --tests KvellRequestEmailTest`): Apex can't be run
   locally, and untested Apex has failed at deploy.
4. **Give access.** `sf org assign permset --name Kvell_Admin --target-org kvell` gives the
   logged-in user the Kvell app (App Launcher, then Kvell) and its Kvell tab. For another admin, add `--on-behalf-of <their username>`.
4a. **Kvell's email address, once per org (D65).** The deploy creates the email service
   `Kvell_Requests` (`force-app/main/default/emailservices/`), but not its address: an address is an
   org setting, so a person makes it (Greg, or the center's Salesforce admin). An agent never does.
   Hand them these steps:
   1. In Salesforce, click the gear at the top right, then **Setup**. In **Quick Find** (top left),
      type `Email Services` and click **Email Services**.
   2. Click **Kvell_Requests**. The page should show Apex Class `KvellRequestEmail`, Accept
      Attachments `None`, and Active ticked.
   3. Near the bottom, under **Email Addresses**, click **New Email Address**.
   4. Fill in: **Email Address** `kvell` (only the part before the @); **Active** ticked;
      **Context User**: a person who holds Kvell Admin (requests are saved as them, ACCESS-25; if
      they lose Kvell Admin or are deactivated, forwarded mail is refused until this is changed);
      **Accept Email From**: leave empty (Kvell itself takes mail only from active users holding
      Kvell Admin, by the email address on their Salesforce user).
   5. Click **Save**. The page shows the full address, long and ending in `apex.salesforce.com`.
      Give it to the admins, who may save it as a contact named "Kvell".
   6. Refusals (mail from someone else, with no text, or too long) are answered by a reply from
      Salesforce, sent only if **Setup > Deliverability** has Access level **All email**.
   Check: an admin forwards an invented email ("Out tomorrow, sick") from the address on their
   Salesforce user; within a minute it shows on Time off under New, "Forwarded by email", with its
   teacher and days read and marked unchecked. Mail is dropped without a reply when the sender's
   own mail server can't prove it sent it (the service requires sender authentication).
5. **Fill link keys, once.** The first deploy that adds the links' Unique Key field (DATA-8), and
   after loading the demo center (`scripts/load-demo.mjs`, whose links arrive without keys), run
   `sf apex run --target-org kvell --file skills/deploy-to-org/backfill-link-keys.apex`. It fills
   the key on links that have none and lists any copies (two links between the same room and age
   group, or special day and room) it left blank; saving that room or special day in Kvell removes
   the copy. Running it again is harmless. Done means the output's `Keys filled:` line and a
   `Copies left blank:` count, which goes in the report.
6. **Report** what deployed, the test count, and anything not checked (for example, the screens
   were not opened by a person).

Files the CLI must skip (Jest tests, editor settings) are listed in `.forceignore`.

Things an org refused that local checks missed, now guarded by `scripts/metadata.test.js`:
- `startingNumber` belongs inside `<nameField>`, not at the object level.
- A new object that an Apex test queries in user mode must already be in the org: deploy
  `objects` and `permissionsets` first (`--source-dir` each), then the full deploy with tests.
