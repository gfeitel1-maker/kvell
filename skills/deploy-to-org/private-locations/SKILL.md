---
name: private-locations
description: Make the locations in a Salesforce org that already has Kvell private (ACCESS-42), once, without locking anybody out. Use for the first deploy that makes Kvell_Center__c Private, or when that deploy's KvellAccessTest fails saying Salesforce doesn't keep locations private yet.
---

# Make locations private in an org that already has Kvell

Two deploys, not one. Salesforce runs a deploy's tests before its sharing changes take hold, so a
single deploy of everything is refused by Kvell's own tests (safely: nothing changes). A dry run of
everything is refused the same way, for good, until step 1 has really been deployed.

Plain steps for any agent with a shell and the Salesforce CLI (`sf`), run from the repository. Only
whoever coordinates the deploy runs these. Nobody should use Kvell from step 1 until step 2 is
done: for the few minutes Salesforce takes to work the sharing out, an admin may see no location,
and the Kvell already there would offer its first setup.

1. **The sharing alone.** In one command, first with `--dry-run`, then without:

   ```sh
   sf project deploy start --target-org kvell --test-level NoTestRun --wait 20 \
     --source-dir force-app/main/default/objects/Kvell_Center__c \
     --source-dir force-app/main/default/sharingRules \
     --source-dir force-app/main/default/customPermissions \
     --source-dir force-app/main/default/permissionsets/Kvell_Overseer.permissionset-meta.xml
   ```

   Every location already there is left open to every Kvell admin: the new box is unticked.
2. **Check that nobody is locked out, before going on.**
   `sf data query --target-org kvell --query "SELECT Parent.Name, RowCause, AccessLevel, UserOrGroup.Name FROM Kvell_Center__Share"`
   must list, for every location, a row with RowCause `Rule`, AccessLevel `Edit` and All Internal Users.
   If it doesn't after a few minutes, a person recalculates: Setup (the gear, top right), **Sharing
   Settings**, **Manage sharing settings for** Kvell Center, **Recalculate**. Check again. To go back,
   the person sets Kvell Center to **Public Read/Write** on that same page (**Edit**), which puts it as
   it was.
3. **The rest**, as `deploy-to-org` steps 2 and 3 say, dry run first. Every test should pass now.
4. **Give somebody Kvell Overseer.** Until someone holds it, nobody can change who opens a location.
   `sf org assign permset --name Kvell_Overseer --target-org kvell` gives it to the logged-in user; for
   another, add `--on-behalf-of <their username>`. They must hold Kvell Admin too. Give it also to the user
   Kvell's email address runs as (`deploy-to-org` step 4a), if there is more than one location.
5. **Check by eye.** Someone with Kvell Admin and not Kvell Overseer opens Kvell: their locations are
   there. With several locations, Setup lists "Who can open this location".

In an org with no Kvell yet, the first deploy has nobody to lock out but the same refusal: do step 1,
then step 3. Step 1 then needs the fields, classes and triggers the object names, so deploy everything
with `--test-level NoTestRun` instead, then run the tests on their own.

Checked: step 1's dry run, and the tests against a copy of Kvell with private locations, check-only.
Not yet checked: the real deploy, how long Salesforce takes to share, and steps 4 and 5.
