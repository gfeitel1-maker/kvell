---
name: move-over
description: Use when migrating existing Salesforce locations to People and access on the same host.
---

# Move a center on Salesforce over to People and access

## When to use

Migrate Salesforce locations to People and access.

## Inputs

Confirmed org, location membership, current sharing settings and recovery administrator.

First read [the rules for every skill](../../../skills/README.md#rules-for-every-section), [every part's](../../../MENU.md#rules-for-every-part) and [this part's sheet](../README.md).

## Allowed changes

Apply the agreed access migration within that org only.

## Execute

For any person or agent, working with whoever runs the center's Salesforce account. Before the move a location
is open to every Kvell admin, to its owner, to people chosen, and to whoever holds the permission set
`Kvell_Overseer` (**the old permission**). After it, super admins say who opens what, in Kvell's screen People and
access. The design is `docs/engineering/access-move.md`; what it promises is `docs/protocol/access.md` (ACCESS-54 to ACCESS-77).

**Not rehearsed on Salesforce yet, so don't move a real center.** No center has been moved, made up or real. What ran in a
Salesforce org so far were check-only runs, which save nothing; the page and what came after it haven't been compiled there yet. One
made-up center has to be moved for real first, in the org the Kvell project's owner says ("For the owner" in the design), by these steps.
What is marked *(not seen yet)* is from Salesforce's own pages, and that rehearsal has to show it.

### Before anything

**Two yeses, both in words, before step 4:** the center's, from someone who may decide it; and, until one real center has been
moved, the Kvell project owner's too, for the rehearsal as well. Without both, stop here.

**Say what can't be undone**, before they say yes:

- The center can't go back to how it is now. A mistake is put right by a super admin, one person at a time.
- Kvell can't change these afterwards yet: the center's name, its time zone, and the names of the positions.
- Two sign-ins said to be one person, or two people, take several steps to put right.
- Every location gets a new owner in Salesforce, an empty queue called Kvell Departments. Shares made by hand are deleted; the page lists them first.
- An older Kvell must never be deployed there again. A deploy that runs the org's tests is refused; one with its tests turned
  off goes through, and first and last days would stop working ([deploy-to-org](../deploy-to-org/SKILL.md)).

**What only a person can do.** They sign in to Salesforce, run the one line in the Developer Console, read the page, give every
answer, press the yes, and make the changes in Salesforce's Setup. An agent explains each step and reads what they say it shows. It never runs
the line for them, signs in as them, answers for them or presses the yes.

**Who is needed**

| Who | For what |
|---|---|
| **The account runner:** someone with both **Modify All Data** and **Manage Users**, as a System Administrator has | The whole move. It is for one person, and nobody else is shown it. They need Kvell Admin too, to open Kvell. Best an account that stays: Kvell's hourly check runs as whoever pressed the yes, and stops if that account is turned off *(not seen yet)* |
| **The coming super admins,** each with Kvell Admin and an active account | To run access afterwards. Two are better than one: each can check the other |

### Move it

1. **Check what is there.** The org must have a Kvell that knows the move. That it has a class `KvellMove` doesn't show it: the versions
   just before have one that refuses. Whoever deployed it knows the commit: it is new enough if
   `git merge-base --is-ancestor $(git log -1 --format=%H --diff-filter=A -- salesforce/skills/move-over/SKILL.md) <that commit> && echo yes` prints `yes`. If it
   doesn't, or nobody knows the commit, deploy this one first, by [deploy-to-org](../deploy-to-org/SKILL.md), and go on another day, once the center has used it. Its locations must be private
   ([private-locations](../private-locations/SKILL.md)). In these, use the center's alias in place of `kvell`:

   ```sh
   sf data query --target-org kvell --query "SELECT Assignee.Name, Assignee.IsActive FROM PermissionSetAssignment WHERE PermissionSet.Name = 'Kvell_Overseer'"
   sf data query --target-org kvell --query "SELECT LocalPart, IsActive, RunAsUserId FROM EmailServicesAddress WHERE Function.FunctionName = 'Kvell_Requests'"
   ```

   The first lists who holds the old permission by itself. The second says which account Kvell's email runs as. That account, and whoever
   set Kvell up, often hold the old permission only because a setup step gave it to them: they shouldn't become super admins.
   Kvell's email can go on running as that account: nothing about mail needs doing.
2. **Save a backup.** For each location, someone who opens it downloads a Kvell file: **Setup**, **History**, **Back up or move**,
   **Download a Kvell file**. They keep it; nobody else opens it. It holds the location's records and **not** who may open it, so it
   can't undo the move. Also write down, for step 7, who opens each location today. The account runner may open none in Kvell, so someone with
   the old permission reads it out, or someone who opens that location: **Setup**, **Who can open this location**. With one location open to every admin, Setup
   may not have that section: write down who has Kvell Admin instead:
   `sf data query --target-org kvell --query "SELECT Assignee.Name, Assignee.IsActive FROM PermissionSetAssignment WHERE PermissionSet.Name = 'Kvell_Admin'"`
   (it doesn't list who has it through a permission set group).
3. **Pick a quiet hour.** For a few minutes nobody can change who opens a location, or add or remove one. Planning goes on.
   Leave the role setting in step 10 alone until then: changed now, it changes who opens what, and the move stops.
4. **The account runner opens the move.** In Salesforce: the gear at the top right, **Developer Console**, then **Debug**, **Open Execute Anonymous
   Window**. They type this one line, tick **Open Log**, and press **Execute**:

   ```apex
   KvellMove.open();
   ```

   It worked when no error box comes up; the log says "The move is open until" and a day, 14 days on. The same person may run it again: the answers stay.
5. **They open the page.** In Kvell: **Setup**, **Your Center**, **Move to People and access**. Someone who opens no location gets the page by
   itself. It first says "Getting ready" for a few minutes, while Kvell looks at who opens what; then "Nothing has changed yet."
   and how many locations and people it is about. "Look again" looks afresh.
6. **They answer every question,** in any order. The answers are kept, so they can leave and come back.
   - **Super admins,** one yes each, by name. They change who has access and erase people's details. The page says which account Kvell's email runs as: say no to it.
   - **Someone who opens a location only through Salesforce's own settings** (a role above, a sharing rule, a share by hand), or who can look and
     not save: let in, or leave out. Whoever has no Kvell Admin and should stay is given it first, then **Look again**.
   - **Two people with one name or one email:** one person, or two? Ask them; don't guess.
   - **The center's name, the positions' names,** and the time zone if the locations differ. Never a person's name in a position.
7. **They read "What will be different",** every line, the shares it will delete, and each location's **names**, beside what they wrote down
   in step 2. Anyone missing or extra is put right in the answers now. This is the last moment that is easy.
8. **They press "Yes, move this center".** The page says "It's being moved now." for a few minutes. Then it is moved, all of it, or
   nothing is and the page says why. It counts as moved only when the page says "This center is moved over."
9. **Wait for the tidying.** The page lists what is left under "Left to do", and looks again by itself. If something stays there and "Go on" is
   offered, they press it. Kvell already opens each location only to the right people meanwhile.
   If it names the old permission through a permission set group, only they can take it out: Setup, **Permission Set Groups**, that group.
10. **What only they can do in Salesforce,** once it is moved:
    - **People above others.** Setup, **Sharing Settings**, **Edit**; at Kvell Center, untick **Grant Access Using Hierarchies**; **Save**. Else Salesforce's own
      pages show a location to whoever is above someone who opens it.
    - **Kvell Admin of those left out:** Setup, **Users**, the person, **Permission Set Assignments**, **Del**, if they need it no longer. Kvell refuses them either way.
    - **View All Data and Modify All Data:** People and access names who has them. Kvell can't stop them; the account runner decides who should.
    - **Dashboards and emailed reports.** One that runs as a chosen person can still show a location to others. This lists dashboards by who they run as *(not seen yet)*:
      `sf data query --target-org kvell --query "SELECT Title, FolderName, RunningUser.Name FROM Dashboard"`.
      For reports, open **Reports** and look at who is subscribed to those that show Kvell's records. Then press **I have looked**.

### Check it

1. The account runner reloads the page ("Check again" is there only while something is left): Kvell has nothing left to put right, and for each location as many open it as were to ("14 were to open it. 14 do.").
2. A super admin opens **People and access**, in the list of screens. With one location and one admin it isn't in that list: it is in **Setup**, **Your Center**,
   **Let someone else use Kvell**. Everyone is there, and the record says who moved the center and who was named.
3. Someone who opens one location opens Kvell: theirs is there and no other is named, in Kvell and in Salesforce's own list of locations.
   Someone left out sees "You don't have access to Kvell. Please ask whoever manages it at your center."
4. Someone makes a small change to a schedule and undoes it. An admin forwards one made-up request to Kvell's address, where the center uses one.
5. **Come back after more than 3 hours,** 4 to be safe, and not sooner: the tidying's own check counts as the last one until then, so nothing would be said even if the
   hourly check never ran. It must have run by itself. Setup, **Apex Jobs** lists `KvellAccessJob`, Completed with no failures, begun about 10 minutes past
   each hour since the move *(not seen yet)*; and People and access doesn't say "Kvell hasn't been able to check for over 3 hours", with nobody having changed access or pressed
   "Put this right" in those hours, which start a check too. That Setup, **Scheduled Jobs** lists "Kvell: matches who Salesforce shows each
   department" with a next run shows only that it is planned. **Look once more the next day.**
6. **Hand over:** who the super admins are; that letting someone in takes two people, unless there is one super admin; that a location added later opens
   only to whoever adds it; that someone removed needs Kvell Admin given again before they can be let back in; "When every super admin is lost" below; and
   the warning about older versions. Report what was checked and what wasn't.

### When it says no

| What is seen | Why, and what to do |
|---|---|
| "Only someone who runs this Salesforce account can move the center" | They lack Modify All Data or Manage Users. Someone who has both does it; don't give them out for this |
| "... has a move open already" | Someone else opened one, and is named. Ask them. `KvellMove.takeOver();` in place of `open` throws their answers away and starts afresh |
| "Someone is in the Kvell Departments queue in Salesforce" | Setup, **Queues**, **Kvell Departments**, **Edit**: take everyone out, then "Look again" |
| "Something changed since you read this. Please look at it again." | Nothing was moved. Read what is marked New, then press again |
| "Something still needs your answer." | A question is open. Nothing was moved |
| "Kvell ran out of time, so nothing was moved." | Press yes again |
| "This center has too many people and locations for Kvell to move" | Stop: it can't be moved yet. Nothing was changed |
| "Kvell can't explain a difference, so nothing was moved." with a support code | Stop. Give the code to whoever builds Kvell. Don't try to get round it |
| "Kvell couldn't keep who has access, so nothing was moved." | The same: stop |

**If it stops half way.** Before "This center is moved over.", nothing has changed: the block on changing who opens a location ends by itself after 30
minutes, and yes can be pressed again. After it, the center is moved, and only Salesforce's own pages may still show some people more than Kvell does: the account
runner's "Go on", or any super admin's "Put this right" in People and access, does what is left, as often as needed.

**Something wrong after the move** is a super admin's to put right in People and access: let someone in who was left out, end what
someone shouldn't open. The account runner can't, from their page.

### When every super admin is lost

Only when none of them can sign in. Kvell checks it, and names who still can. The locations go on working meanwhile.

1. **Turn off, or freeze, the account of each super admin who has gone**, if it is still active (Setup, **Users**): on purpose, and only for people who have really gone.
2. Whoever is to be the new one needs an active account with Kvell Admin.
3. On the center's yes, the account runner runs this in the Developer Console, as in step 4 above, with that person's Salesforce username:

   ```apex
   KvellWayBack.nameSuperAdmin('riley@example.com');
   ```

   The log says "is a super admin now." They open no location by it. Every super admin is shown it in People and access until one says they have seen it.
4. The new one removes each lost super admin in People and access, and asks for what is needed.

**When the access records themselves are lost or can't be read,** everyone is refused everything. The account runner runs
`KvellWayBack.putBack('riley@example.com');`, with the username of someone who could be named. It puts back Kvell's own copy, and does nothing while the records can be read.
If the log says "The copy was behind", everyone in it came back as removed, and each is asked for again. If it says there is no copy, stop: whoever builds Kvell has to help.

## Verify

Test super admin access, an allowed location and a denied location after signing in again.

## Recover

Pause on unexpected access. Reconcile existing shares and follow the lockout steps before retrying.

## Hand back

Record migration stage, observed access boundaries and unresolved assignments.
