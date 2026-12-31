---
name: deploy-to-org
description: Use for Salesforce validation or authorized deployment to an explicitly confirmed org. Distinguish dry run from release.
---

# Deploy Kvell to an org

## When to use

Validate or deploy to a named Salesforce org.

## Inputs

Owner-confirmed org ID and alias, revision, deployment scope and separate release decision.

First read [the rules for every skill](../../../skills/README.md#rules-for-every-section), [every part's](../../../MENU.md#rules-for-every-part) and [this part's sheet](../README.md).

## Allowed changes

A validation permits a dry run and status checks. Deployment and permission changes require their own authority.

## Execute

Confirm the owner’s org ID and alias before running Salesforce CLI commands.
The examples use the builders’ alias `kvell`. For a delivered installation replace it
in every command with the verified owner alias. Add `--other-org` to each
`deploy-copy.mjs` invocation for a different alias. Stop on a mismatch.
A validation request authorizes only the dry run and its reports.

**The screens are written in TypeScript (D294) and are never deployed from the repository's own folders.**
Salesforce's own TypeScript support does not take Kvell's screens as they are written (it refused `kvellMonth` for
`this.template` and `this.dispatchEvent`, 2026-12-14; whether it would take a `.ts` screen that uses neither is not
known) and the CLI sends files from disk, so **every deploy or dry run from the repository goes through
`deploy-copy.mjs deploy <the options of sf project deploy start>`** (steps 2 and 3, the short run, and
`deploy-main`; `--source-dir` paths are those of the repository). It makes a new copy of the folders
`sfdx-project.json` lists with each TypeScript screen's `.ts` written as its `.js`, sends that, and removes it
(also when it fails or is stopped with Ctrl-C). Nothing is kept, so nothing is stale, and it stops sending anything if a
`.ts` could be left out or doubled. `node salesforce/skills/deploy-to-org/deploy-copy.mjs make <new folder>` only makes the copy, to look at.

**The same command reads a job and ends one:** `deploy-copy.mjs report`, `resume`, `cancel` and `quick`, each with the options of
`sf project deploy report` (`resume`, `cancel`, `quick`) and `--target-org` named, run in a small temporary project outside the repository
(whether the CLI would take those commands in the repository, with its project file, was never tried). Never run
`sf project deploy report`, `resume`, `cancel` or `quick` in the repository itself.

**If a deploy ends in an error with no result ("fetch failed", a dropped connection), it may still have been sent:** `deploy-copy.mjs` says so on stderr. Look at the org's deploy list (Setup, Deployment Status) before running it again, and read a job id you find there with `deploy-copy.mjs report`.

**Its rules:** `--target-org kvell` (also `-o kvell`, `--target-org=kvell`), named once; any other alias (a center's own org,
[build-to-order](../../../skills/deliver/build-to-order/SKILL.md)) is refused unless the command says `--other-org` in words. A path
option that points into the repository where the copy isn't used (an absolute `--source-dir` there; `--metadata-dir`, `--manifest`,
`--results-dir` or `--output-dir` there) is refused: name the repository's own folders as the repository writes them
(`--source-dir core/screens`), and keep any other folder outside it (a `--results-dir` is made absolute from where you ran the command, so
it is not lost with the copy). It stops, saying so, when the Node that runs it has another major version than `.nvmrc`'s (the copy's
types are erased by that Node; this Mac's own is newer): run it as `npx -y node@<the version in .nvmrc> salesforce/skills/deploy-to-org/deploy-copy.mjs ...`
(`--this-node-anyway` goes on with this Node). That check, and the copy, are only for what erases types: a `deploy` without `--metadata-dir`, `make`, and `add-locations/lookup-variant.mjs --whole`; `report`, `resume`, `cancel`, `quick` and a `--metadata-dir` deploy need neither. Options are written apart from their value (`-o kvell`, not `-okvell`), and a path is compared as it really is (links and `..` resolved). Its own lines are on stderr, so `--json` output can be read. If `sf` isn't installed
it says so.

**An older Kvell never goes to a center moved over to People and access:** it doesn't know who may open what there, so first and last days
would stop and nobody could change who opens a location. When what `deploy` is about to send has a `KvellCenter` trigger, `KvellLocations` or
`KvellAccess` that doesn't ask `KvellAccessStore`, it asks the org named whether its center is moved over. If it is, or the org can't be asked, it says so and sends nothing.
An older checkout has an older `deploy-copy.mjs`, so the org refuses too: its own test `KvellStaysMovedTest` fails. That holds only where the deploy runs the org's tests
(`RunLocalTests`). Never send a version from before People and access with its tests turned off, or only some run: a center moved over would go on without its access rules:
first and last days would stop, and nobody could change who opens a location. So to take a change back in such an org, go back only to a version that knows People and access. Never delete `Kvell_Access__c`, `Kvell_Access_Entry__c` or `Kvell_Move__c`, or their records: they hold who may open what, and its only copy.

**The same once anyone there has several jobs:** a version that doesn't know one person may (its `KvellDoor`, `KvellErase` or `KvellEraseElsewhere` doesn't ask `KvellPersonJobs`)
would change one job's ID number alone, and erase someone who still has another job. `deploy` asks the org and sends nothing, and there `KvellStaysJoinedTest` fails. While nobody there has several jobs, neither stops the version before (not yet tried in an org). Never delete `Kvell_Person_Job__c` or its records: they alone say who is one person.

**When an update raises the rules' `TAKEN_VERSION`,** the times already worked out for people with several jobs are to be worked out again, which only a browser with Kvell open can do. After such an update, someone who opens each department where one of them works opens it once in Kvell. Until then the other departments are shown the times as they were.

**A plain `sf` command in the repository is stopped by Kvell, not left to Salesforce:** the repository's own
`sfdx-project.json` ends with a package folder that is never there
(`run-salesforce-deploys-through-salesforce-skills-deploy-to-org-deploy-copy-mjs`), so the CLI refuses the project and
names that folder (the copy gets the real file, without it). Jest reads that file by that name, so it can't be
removed. The CLI's refusal is its own and is tried on the Mac (`sf project deploy start --target-org kvell --dry-run`
in the repository must end in an error naming that folder, with nothing sent); if it ever deploys, stop and report.

1. **Connect once.** `sf org login web --alias kvell --instance-url <the org's My Domain URL>`. A
   person logs in in the browser; never type their password. Check with
   `sf org display --target-org kvell`.
2. **Dry run first.** Before it, run [check-apex-here](../check-apex-here/SKILL.md): it finds most Apex compile mistakes in seconds. (An org that already has Kvell, its locations not private yet, takes
   [private-locations](../private-locations/SKILL.md) instead of steps 2 and 3, once; one with no Kvell needs nothing but these.)
   `node salesforce/skills/deploy-to-org/deploy-copy.mjs deploy --target-org kvell --dry-run --test-level RunLocalTests --async`
   from the repository's folder (it runs `sf project deploy start` with those options, in a fresh copy of the
   deploy folders in which a screen written in TypeScript is its erased `.js`, as the top of this page says), once per
   commit tried. It changes nothing, and prints a job id. Read it with
   `node salesforce/skills/deploy-to-org/deploy-copy.mjs report --job-id <id> --target-org kvell` **no more than once every 5 minutes**:
   reading it nonstop once used up the org's daily API limit. The final `report` prints about 20 "returned from org, but not found in the local
   project" warnings, because it runs in an empty temporary project: they are harmless. Fix every component failure it lists,
   then repeat. For a pull request (one that changes what Salesforce deploys), run it on the pull
   request's latest commit and write the result on the pull request: the commit, the job id, the
   components and tests passed, or each failure.
   A change that adds a new object: see the last note below first.
   A full run takes about an hour and the org runs one at a time, so spend them like this:
   - **Apex that Salesforce has never compiled gets a short run first,** without waiting for the review or GitHub's
     checks: the command above with `--test-level RunSpecifiedTests` and `--tests <class>` for each test class that
     calls the Apex you changed (always at least one: the CLI refuses the run without any), leaving out the `…DoorCasesTest` ones, which take most of a full run, unless the change is in them. Read its compile errors and failed tests; its complaints about coverage mean nothing, and it never counts for a merge.
     Apex can't be run on this Mac, and new Apex has failed its first run more often than not.
   - **Pull requests cut from one another get one full run between them,** on the top one's latest commit. Before that run,
     and again before the merge:
     - for each lower one, `git merge-base --is-ancestor <its latest commit> <the top one's latest commit>` succeeds. If it doesn't,
       merge the lower branch into the top one and start again: a fix pushed to a lower one is otherwise lost;
     - each lower one has its own review, on its latest commit, with what it found settled;
     - the top one's base is the branch all of it is meant for (`gh pr view <n> --json baseRefName`; usually `main`), not a lower
       pull request's branch. If you change its base, push a commit after: GitHub doesn't run its checks again for a new base;
     - that base is merged into it, so what the run tries is what the branch will hold.

     Then merge only the top one; the others go in with it (after a squash, close them, naming it).
   - **A full run counts only for the exact commit it ran on.** If the commit to be merged isn't the one written with the
     result, whatever changed since, it needs its run again. If all that came in is main, or another branch, and
     `git diff --stat <the run's commit> <the new commit>` lists nothing Salesforce deploys, say so on the pull request instead.
   - **Get the next work going meanwhile,** on a branch of its own. The commit being tried stays still.
3. **Deploy.** `node salesforce/skills/deploy-to-org/deploy-copy.mjs deploy --target-org kvell --test-level RunLocalTests --async`, always every test (never a short run's list), read the same way, at most every 5 minutes. Then run the Apex tests on their own:
   `sf apex run test --target-org kvell --test-level RunLocalTests --async`, which prints a test run id;
   read it with `sf apex get test --test-run-id <id> --target-org kvell` no more than once every 5
   minutes, as the deploy. A deploy once
   reported every test passing while two failed when run alone, so done means `Status: Succeeded`
   AND the separate run showing every test passing.
3a. **Number the teachers already there (D235, D280, DATA-66).** After a deploy that brings the ID number to an
   org that already has teachers, run once, as a user who can see Kvell's records (the org's administrator):
   `sf apex run --target-org kvell --file <a file holding the one line KvellIdNumbers.numberWaiting();>`.
   It gives every teacher with no ID number one, oldest first, plain whole numbers from 1 that skip any number a
   teacher already holds, at every location (it keeps the last number in the one `Kvell_Id_Series__c` record, which it
   makes if there is none). It numbers up to 8,000 teachers in a run and then says in the debug log how many are still
   waiting ("N teachers still have no ID number. Run KvellIdNumbers.numberWaiting(); again."): run it again until it says
   "Every teacher has an ID number."; when nobody is waiting it does nothing. It is not
   needed in a new org. If it is skipped, the first change anyone saves does the same before it is made, but the
   hours screens show no number until then. Check with
   `sf data query --target-org kvell --query "SELECT COUNT() FROM Kvell_Teacher__c WHERE Employee_Number__c = null"`,
   which should say 0. Run it when nobody is working in Kvell: a teacher it numbers counts as changed, so
   a screen already open may refuse one save to that teacher until it is reloaded, and an Undo of an earlier change
   to them is refused. If it stops with `BusyException`, someone was adding a teacher at that moment and nothing
   was numbered in that run: run it again.
4. **Give access.** `sf org assign permset --name Kvell_Admin --target-org kvell` gives the
   logged-in user the Kvell app (App Launcher, then Kvell) and its Kvell tab. For another admin, add `--on-behalf-of <their username>`.
   Whoever says who may open each location needs Kvell Overseer too, given the same way
   (`--name Kvell_Overseer`); until somebody holds it, nobody can change that.
   **In a center moved over to People and access** never give that second one: it opens nothing in Kvell, and shows its holder every location in
   Salesforce's own pages. Kvell Admin alone opens nothing there either; a super admin lets each person in. A deploy never moves a center over: that is
   [move-over](../move-over/SKILL.md), by whoever runs the account.
4a. **Kvell's email addresses, one per location (D65, D242).** The deploy creates the email service
   `Kvell_Requests` (`salesforce/force-app/main/default/emailservices/`), but not its address: an address is an
   org setting: a person makes it (the org's owner, or the center's Salesforce admin), or an agent following `skills/deliver/set-up-security` with that person's explicit yes for each address; never an agent on its own (D271).
   Hand them these steps:
   1. In Salesforce, click the gear at the top right, then **Setup**. In **Quick Find** (top left),
      type `Email Services` and click **Email Services**.
   2. Click **Kvell_Requests**. The page should show Apex Class `KvellRequestEmail`, Accept
      Attachments `None`, and Active ticked.
   3. Near the bottom, under **Email Addresses**, click **New Email Address**. Each location gets its
      own address, so do steps 3 to 5 once for each location that takes forwarded requests: mail is
      taken only at the location whose address it came to, and only from an admin who can open that
      location (ACCESS-50, LEAVE-76).
   4. Fill in: **Email Address** a short name for the location, such as `maple` (only the part before
      the @; Salesforce adds a long random part after it, which is what keeps the address secret); **Active** ticked;
      **Context User**: a person who holds Kvell Admin and, with more than one location, Kvell
      Overseer, unless the center is moved over to People and access, so a request can be saved at any of them (requests are saved as them, ACCESS-25; if
      they lose Kvell Admin or are deactivated, forwarded mail is refused until this is changed);
      **Accept Email From**: leave empty (Kvell itself takes mail only from active users holding
      Kvell Admin, by the email address on their Salesforce user).
   5. Click **Save**. The page shows the full address, long and ending in `apex.salesforce.com`.
      Give it to that location's admins only, who may save it as a contact named "Kvell". Then type it
      into Kvell, with that location open: **Setup**, **The center**, **Kvell's email address** (until
      then that box reads "Not set up yet.", D101). Until it is typed there, mail to it is dropped:
      Kvell takes mail only at an address exactly one location holds. Dropped mail gets no reply; each
      is one line in Kvell's support log (Where: "Kvell email address"), saying whether no location or
      two locations hold the address, and holding nothing of the message.
   5b. *To replace a location's address* (it reached people it shouldn't, or spam arrives): on the
      **Kvell_Requests** page, click **New Email Address** and make a new one as in step 4, type the new
      address into that location's **Kvell's email address** in Kvell, tell its admins, then back on
      **Kvell_Requests** click **Edit** on the old address, untick **Active** and **Save** (or delete
      it). Mail to the old address then stops at once.
   6. Mail from anyone who isn't an admin of that location gets no reply and is saved nowhere: it is
      flagged in Kvell's support log as suspicious (Where: "Suspicious mail", with the sender's
      address only, at most 20 lines an hour; ACCESS-51). No Kvell screen or tab shows the support log; whoever
      looks after Kvell reads it. An admin's
      own mail with no text, or too long, is answered by a reply from Salesforce, sent only if
      **Setup > Deliverability** has Access level **All email**.
   7. Only if the center will let teachers email requests (Kvell's **Setup**, **The center**, "Teachers
      may also email time-off requests here", LEAVE-82): give Kvell a shared address to reply from, so
      no admin's own name or address reaches whoever wrote. Without one, Kvell saves teachers' mail
      but sends no reply. In **Quick Find** type `Organization-Wide Addresses`, click it, then **Add**.
      Fill in **Display Name** `Kvell` (exactly that), **Email Address** a shared mailbox the center
      reads (such as its office address), and **Allow All Profiles to Use this From Address** (or at
      least the Context User's profile). Click **Save**; Salesforce emails that mailbox a link, and
      the address works only once someone clicks it. The list then shows its status as Verified.
   Check: an admin forwards an invented email ("Out tomorrow, sick") from the address on their
   Salesforce user; within a minute it shows on Time off under New, "Forwarded by email", with its
   teacher and days read and marked unchecked. With step 7 done and teachers' mail ticked, an invented
   email from an active teacher's own address (as on their teacher record) shows under New, "Emailed by
   a teacher", and its sender gets "Thanks. If this is a time-off request from a staff member, the office
   will see it." from the shared address. Mail is dropped without a reply when the sender's
   own mail server can't prove it sent it (the service requires sender authentication).
5. **Fill link keys, once.** The first deploy that adds the links' Unique Key field (DATA-8), and
   after loading the demo center (`salesforce/load-demo.mjs`, whose links arrive without keys), run
   `sf apex run --target-org kvell --file salesforce/skills/deploy-to-org/backfill-link-keys.apex`. It fills
   the key on links that have none and lists any copies (two links between the same room and age
   group, or special day and room) it left blank; saving that room or special day in Kvell removes
   the copy. Running it again is harmless. Done means the output's `Keys filled:` line and a
   `Copies left blank:` count, which goes in the report.
6. **Open the real screens, then report.** Open Kvell in the org (the Kvell app), then This week, Coverage
   (a day with someone out) and Assign cover, with the browser's console open: each must draw, with no
   error there. Always after a change to the doorway to the rules (`kvellRules`, `kvellEngine`) or the
   frame (`kvellSalesforceApp`): only a real Lightning page loads the rules as the org does. Then
   report what deployed, the test count, what you opened and saw, and anything not checked (for
   example, the screens were not opened by a person).

7. **Turn on the teacher's time-off form (only on the owner's yes: the project's owner for the builders' org, the center for theirs).** The form (D65) is a public
   page, so it ships turned off: a normal deploy adds its page, Apex and the Kvell Time Off Form
   permission set, but no site, so nothing is online (FORM-11). Read `docs/SECURITY.md` first.
   Never do these steps on your own: putting a public page online is the project's owner's decision
   for the builders' org (D88), and for a center, that center's.
   1. *Agent: create the site, inactive.* Make a folder in your scratchpad holding
      `sites/Kvell_Time_Off.site` (a copy of `salesforce/skills/deploy-to-org/time-off-site/sites/Kvell_Time_Off.site-meta.xml`
      with both `REPLACE_WITH_ADMIN_USERNAME` set to the admin's username from
      `sf org display --target-org kvell`) and a `package.xml` listing `Kvell_Time_Off` as a
      `CustomSite` (version 62.0). Never commit the username: the repository is public (D87). Run
      `node salesforce/skills/deploy-to-org/deploy-copy.mjs deploy --target-org kvell --metadata-dir <that folder> --dry-run --async`,
      then the same without `--dry-run`, each read with `deploy-copy.mjs report --job-id <id>
      --target-org kvell` at most every 5 minutes. The site exists but is not active.
   2. *The org's owner: give the site's guest user the form's permission set.* In Salesforce, Setup (the gear,
      top right), type **Sites** in Quick Find and open **Sites**. Click the label **Kvell Time Off**.
      Click **Public Access Settings**, then **View Users**, then the one user listed (its name ends in
      "Site Guest User"). Scroll to **Permission Set Assignments**, click **Edit Assignments**, move
      **Kvell Time Off Form** to the right-hand list and click **Save**. That list should now show
      only Kvell Time Off Form.
   3. *The org's owner: check the site's owner.* Back on the Kvell Time Off site page, the **Guest Record
      Default Owner** should be your own name. (A request belongs to its location, which the guest
      can't open, so the guest can't read one back.)
   4. *An admin: give each location its private link (D241, D269, FORM-25, FORM-29).* Without one, the
      form reaches no location. First look in Kvell, Setup, Your Center, under **Teachers can send
      requests on the form page**: if it says "The form's page isn't online yet…" (no link, and no
      **Make a link**), Kvell can't see the site's address yet: do step 5 first, then come back here.
      Then, for each location that takes the form: tick **Teachers can send requests on the form page**
      (Kvell makes the link at once), or, where it is already ticked and says "This location has no form
      link yet.", press **Make a link**. Kvell makes the key itself (32 random bytes from Salesforce's
      Crypto) and keeps it in the **Kvell Form Link** custom setting, which no permission set grants, so
      the site's guest can't read it. (An active site with no key yet answers every address with an
      empty page, so turning it on first lets nobody in.)
      (By hand instead, in Setup, **Custom Settings**, **Kvell Form Link**, **Manage**, **New**: **Name**
      the location's name, **Location** its Salesforce id, **Key** at least 32 letters and digits, `-` and
      `_` allowed, from your password manager's generator or `openssl rand -hex 32`. Never put one in a
      file or a ticket.)
   5. *The org's owner: turn it on.* On the site page click **Edit**, tick **Active** and click **Save**. If
      you came here from step 4, go back to it now and make the links. The
      link teachers use is then shown in Kvell's Setup under the switch, with **Copy**: the site's
      **Default Web Address** (it ends in `/timeoff`) with `?key=` and that location's key. Share it
      with that location's staff only. Without a key, or with a wrong one, the address shows an empty page, and search engines are asked not to list it (its robots.txt says so too).
   6. *To replace a link* (it went further than staff, or someone left): in Kvell's Setup, under the link,
      **Make a new link**, and answer its question (FORM-27). The old link stops at once; give staff the
      new one. Unticking the switch stops the link taking requests and keeps it, so ticking it again
      brings the same link back (FORM-24).
   7. *Try it.* Open the link in a private browser window. The page should show "Ask for time off"
      and nothing about the center. Send a request with an invented address such as
      `test@example.invalid`; it should say "Thanks, your request was sent." In Kvell, Time off
      should show a new request marked as from the teacher form, with no teacher matched.
      Then open the same address without `?key=`: it should show an empty page, not the form, with no redirect.
   8. *To turn it off,* edit the site and untick **Active**. Nothing else needs undoing.
   Not yet checked in a real org: the page and site have passed a check-only deploy, but nobody has
   opened the form through an active site, so step 7 is its first real test. Report what it showed,
   including what the address without `?key=` answers (an empty page, with no redirect, is expected).

8. **An org that already has Kvell** may need one of these first, once. A new org needs neither: steps
   1 to 5 are all.
   - Its locations aren't private yet (`sf data query --target-org kvell --query "SELECT
     InternalSharingModel FROM EntityDefinition WHERE QualifiedApiName = 'Kvell_Center__c'"` says anything
     but `Private`): [private-locations](../private-locations/SKILL.md), instead of steps 2 and 3.
   - Its records don't belong to a location yet (D119; a deploy says "Cannot add master-detail relationship
     due to existing data rows"): [private-locations](../private-locations/SKILL.md) steps 1 to 4, then [add-locations](../add-locations/SKILL.md);
     when it reaches its step 4, do private-locations step 5 as that step, then add-locations steps 6 and 7. The two have never been run together.
   - It had Kvell before D163 (`sf data query --target-org kvell --use-tooling-api --query "SELECT Id FROM
     ValidationRule WHERE ValidationName = 'First_Date_Needed'"` finds one): that old rule still asks a block
     repeating every 2, 3 or 4 weeks for a First date, so a usual schedule or a Kvell file from before D163 is
     refused. Remove the rule alone, never the field: copy `salesforce/skills/deploy-to-org/retire-first-date` to a folder
     outside the repository (your scratchpad; `deploy-copy.mjs` refuses a folder inside it), then
     `node salesforce/skills/deploy-to-org/deploy-copy.mjs deploy --target-org kvell --metadata-dir <that copy> --dry-run --async`, then the same without `--dry-run`, each
     read with `deploy-copy.mjs report --job-id <id> --target-org kvell` at most every 5 minutes.
     It deletes only the rule (`destructiveChanges.xml`); the First Date field and what it holds stay in the
     org, unused, because deleting them deletes data, which is the org owner's call. Once the query finds no rule,
     skip this. Done in kvell's own org on 2026-12-13.

For a center's security settings (form links, email addresses, overseers) step by step, with a check after: [set-up-security](../../../skills/deliver/set-up-security/SKILL.md).

Files the CLI must skip (Jest tests, editor settings) are listed in `.forceignore`.

Things an org refused that local checks missed, now guarded by `salesforce/metadata.test.js`:
- `startingNumber` belongs inside `<nameField>`, not at the object level.
- A new object that an Apex test queries in user mode must already be in the org, or the dry run
  and the deploy fail in KvellAccessTest with "sObject type '…' is not supported" (its test admins get
  the permission sets as the org holds them). In an org that already has Kvell, deploy
  `salesforce/force-app/main/default/objects` and `salesforce/force-app/main/default/permissionsets` first
  (`--source-dir` each, `--target-org kvell`, through `deploy-copy.mjs deploy`), then the dry run and the full deploy with tests. That
  first deploy holds no Apex, so it runs no tests, but it is real: it leaves the new objects, empty, in
  the org. It works only when the permission sets name no class, tab or app the org doesn't have yet;
  otherwise (not tried yet) adding them with more `--source-dir` makes that deploy run the tests, which
  may fail the same way: if it does, stop and report.
  An object no permission set may name (`NOBODYS` in `salesforce/metadata.test.js`) needs no first deploy: its test expects that very
  refusal, and a first deploy would leave the object in the org without its triggers. Go straight to the dry run. There the test admins
  hold the sets as the org has them, not as the change has them, so `KvellAccessStoreTest.aKvellAdminFindsNeitherObject` proves the
  change's own sets only in the separate Apex run after the real deploy (step 3): look for it there.

## Verify

Match the final job ID, target and test results. After an approved deployment verify the changed workflow.

## Recover

Check Deployment Status before retrying an uncertain job. Reconcile metadata and records before any rollback.

## Hand back

Provide the org alias, revision, job ID, test outcome and whether anything went live.
