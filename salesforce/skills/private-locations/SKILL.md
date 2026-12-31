---
name: private-locations
description: Use when restricting Salesforce location visibility to authorized people and checking denied access.
---

# Make locations private in an org that already has Kvell

## When to use

Restrict Salesforce location visibility.

## Inputs

Verified org, existing locations, approved membership and an authorized recovery user.

First read [the rules for every skill](../../../skills/README.md#rules-for-every-section), [every part's](../../../MENU.md#rules-for-every-part) and [this part's sheet](../README.md).

## Allowed changes

Change the specified sharing model, permissions and location shares only.

## Execute

**An org with no Kvell needs none of this**, a center's live ("production") one included: its locations
are private from the start and Kvell shares the first as it is made, so `deploy-to-org` steps 1 to 5 are all.

Where Kvell is already, it takes two deploys. Salesforce runs a deploy's tests before its sharing
changes take hold, and Kvell's tests need them: one deploy of everything is refused, harmlessly, by
KvellAccessTest saying "Salesforce doesn't keep locations private here yet". A dry run of everything is
refused the same way until step 2 has really been deployed.

Plain steps for any agent with a shell and the Salesforce CLI (`sf`), run from the repository. Only
whoever coordinates the deploy runs these. Between step 2 and step 5 nobody should use Kvell: after
step 2 nobody but its owner (and Salesforce's own administrators) sees a location until step 3, and
the Kvell already there would open on its first setup.

1. **Switch forwarded mail off**, if the org has an address for it (`deploy-to-org` step 4a); it would be
   refused or misfiled meanwhile. A person does it: Setup (the gear, top right), **Email Services**, the
   Kvell service, **Edit** beside its address, untick **Active**, **Save**.
2. **The sharing alone.** In one command, first with `--dry-run`, then without:

   (For a center's own org, use its alias in place of `kvell` and add `--other-org`: `deploy-copy.mjs` refuses any alias but `kvell` without it.)

   ```sh
   node salesforce/skills/deploy-to-org/deploy-copy.mjs deploy --target-org kvell --wait 20 \
     --source-dir salesforce/force-app/main/default/objects/Kvell_Center__c \
     --source-dir salesforce/force-app/main/default/customPermissions \
     --source-dir salesforce/force-app/main/default/permissionsets/Kvell_Overseer.permissionset-meta.xml
   ```

   It holds no Apex, so Salesforce runs no tests for it, in production either; don't add
   `--test-level NoTestRun`, which production refuses. Every location stays open to every Kvell admin as
   far as Kvell goes: the new box on it is unticked. Salesforce may take about 30 seconds after the deploy says it
   succeeded to make locations private; go straight on to step 3 all the same.
3. **Share the locations already there, straight away.** As a Salesforce administrator:

   ```sh
   sf org assign permset --name Kvell_Overseer --target-org kvell
   sf apex run --target-org kvell --file salesforce/skills/private-locations/share-locations.apex
   ```

   The first lets whoever runs the second see every location, and the new box. Done means the output says
   `Shared now:` with the number of locations. If Salesforce refuses, it may still be making locations
   private: wait a few minutes and run it again. Running it again is always harmless.
4. **Check that nobody is locked out, before going on.** Four questions:

   ```sh
   sf data query --target-org kvell --query "SELECT InternalSharingModel FROM EntityDefinition WHERE QualifiedApiName = 'Kvell_Center__c'"
   sf data query --target-org kvell --query "SELECT Id FROM Group WHERE Type = 'Organization'"
   sf data query --target-org kvell --query "SELECT ParentId, AccessLevel, UserOrGroupId FROM Kvell_Center__Share WHERE RowCause = 'Every_Kvell_Admin__c'"
   sf data query --target-org kvell --query "SELECT Id, Name FROM Kvell_Center__c WHERE Only_People_Chosen__c = false"
   ```

   The first must say `Private`; if it says `ReadWrite`, Salesforce hasn't finished yet (step 2): ask it again. Every location the fourth lists must be a `ParentId` in the third, with AccessLevel `Edit` and a
   `UserOrGroupId` that is the Id the second gives (All Internal Users; compare the Ids, since Salesforce may
   leave that group's name blank). If one is missing, do step 3 again. If that doesn't put it right, stop
   and go back: a person opens Setup, **Sharing Settings**, **Edit**, sets Kvell Center to **Public
   Read/Write** and presses **Save**, which puts it as it was; then switch forwarded mail back on.
5. **The rest**, as `deploy-to-org` steps 2 and 3 say, dry run first. Every test should pass now. From
   here on Kvell shares each location itself.
6. **Say who looks after all the locations.** Until somebody holds Kvell Overseer, nobody can change who
   opens one. Step 3 gave it to the logged-in user; to give it to another,
   `sf org assign permset --name Kvell_Overseer --target-org kvell --on-behalf-of <their username>`. They must hold
   Kvell Admin too. Give both to the user Kvell's email address runs as, if there is more than one
   location. Take it from the logged-in user if they shouldn't keep it (Setup, **Users**, their name,
   **Permission Set Assignments**, **Del**).
   Write down who got it only for this setup (the email's user, whoever deployed): when the center is moved over to People and access
   ([move-over](../move-over/SKILL.md)), whoever holds it is asked about as a super admin, and those two shouldn't be one. In a center already
   moved over, skip this step: super admins decide there, and nobody is given it.
7. **Check by eye, then switch forwarded mail back on** (step 1, ticking **Active**). Someone with
   Kvell Admin and not Kvell Overseer opens Kvell: their locations are there. With several locations,
   Setup lists "Who can open this location".

What has been checked, for real, in the `kvell` org: step 2's deploy succeeded, and Salesforce made the
center private about 30 seconds after it, so step 4's first question answered `ReadWrite` until then;
step 3's script ran before that had finished, and its share was still there after; step 5's deploy passed
all 155 tests, and the separate run 165 of 165. Not checked yet: a production org; installing Kvell as an
unmanaged package; a person opening the screens; and that the script may run in step 3 as anyone but a
Salesforce administrator.

## Verify

Verify allowed and denied reads using separate accounts. Compare the resulting shares against approved membership.

## Recover

If visibility is wrong, pause rollout and reconcile the affected grants with the owner before proceeding.

## Hand back

Report the sharing model, tested roles and remaining access risks.
