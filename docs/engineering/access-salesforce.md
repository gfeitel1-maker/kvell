# How Salesforce keeps and enforces access

What the records, shares, jobs and Apex classes are on Salesforce for a center moved over to People and access. Who may is
[access-question.md](access-question.md), what a change does is [access-changes.md](access-changes.md), what a door does around them is
[access-door.md](access-door.md). This page changes none of their answers; where Salesforce can't follow one exactly, the end says what it does.

**No center is moved over yet.** One thing can move one, the switch of [access-move.md](access-move.md) (`KvellMove`), which only someone with both Modify All Data and Manage Users can open, from the Developer Console. It has never been done in a real org; how is [move-over](../../salesforce/skills/move-over/SKILL.md).

Facts marked (step 0) ran on the real org. Facts marked (to check) are from Salesforce's published behaviour or are estimates, and the first dry run has to show them.

## Two walls

- **Kvell** opens a department only when the question says yes **and** Salesforce lets the person see it. Neither is enough alone.
- **Salesforce** (reports, list views, the API, its own pages) knows nothing of the question. It is made to agree through shares, and can lag it.

So a refusal holds in Kvell from the moment it is saved, whatever became of the shares. A share that is missing shuts someone out until it is written; a share too many shows them records in Salesforce's own pages, never in Kvell.

## What is kept

Two new objects, and a third for which jobs are one person's (below). No permission set of Kvell's gives any right to any; Apex reads and writes the first two in system mode, in one class, `KvellAccessStore`.

**`Kvell_Access__c`**: one record for the center.

| Field | Type | Holds |
|---|---|---|
| `Key__c` | Text(20), required, unique | always `center`, and a validation rule refuses any other, so a second record can't be saved |
| `Body_1__c` to `Body_4__c` | LongTextArea(131072) each | the access records as one JSON text, cut across the four in order: `zone`, `parts`, `users`, `positions`, `letIns`, `requests`, never `record` |
| `Shares_At__c` | Date/Time | when the last full run began that found every department's shares right, or put them right |
| `Seen_Past__c` | LongTextArea(131072) | who Salesforce shows a department that Kvell refuses them, as last looked for (JSON): when that look finished (`At`), the center's day it was for (`Day`), how many people (`People`), and for the 500 with the most departments (`Most`), who, how many and the first three by name, as ids (`User`, `Count`, `First`) |

- One text keeps a field that is missing, one that is null, and an entry that can't be read, exactly as they were. Rows in five objects would not, and would need five reads and a way to lock them together.
- Salesforce may trim spaces at the ends of a field (to check). A cut is moved back until the characters on both sides of it are plain ones (U+0021 to U+007E), so neither is white space of any kind, nor half of one character (an emoji is two to Apex). Unused fields are null.
- A text that would not fit the four fields (524,288 characters), or has nowhere to cut it, refuses the change as `unreadable`; nothing is saved.
- A body that is empty, isn't JSON, or isn't an object is a center moved over whose access holds nothing: every answer is no. Every change is refused as `unreadable`, so what is there is never written over.

**`Kvell_Access_Entry__c`**: one record for each entry of the access record.

| Field | Type | Holds |
|---|---|---|
| `Seq__c` | Number(9,0), required, unique | its place in `record`, from 0 |
| `Body__c` | LongTextArea(131072) | the entry's JSON, exactly as the change made it. Never blank: the store always gives it, as Salesforce can't mark a long text required |
| `What__c` | Text(40), indexed (external id) | a copy of `What`, for finding |
| `User__c` | Text(18), indexed (external id) | a copy of `User`, for finding; blank when it isn't text, or is longer than an id |
| `Alone__c` | Checkbox | set when the page must point it out: `approved`, `super`, `Alone` true |

- **Only ever added to,** but for an erasure (below). A change is handed `record: []` and gives back one entry, which is inserted with the next `Seq__c` (the highest held, plus one, read as the lock is taken). Two at once can't both save.
- The record and its entry are saved both or neither, and each save needs a lock of its own just before it, so what was read before another save is never written over it.
- Salesforce lets a lock go at a rollback past it and at a callout, and `KvellAccessStore` isn't told. Whoever does either must lock and decide again. If they don't and someone else's change was saved in between, that change's entry has the place read with the lock, so the save is refused whole.
- `Body__c` decides; the three copies only find. `removedAt` in what a request shows is read by `What__c = 'removed'` and `User__c` in the person's sign-ins, highest `Seq__c`.
- An entry holds ids, not people's names, so taking out a sign-in's name changes none. An entry too long for its field refuses the change.
- **Erasing a person's details is the one time an entry is changed.** Someone may have put a name in a position's title or a part's name, which `addedPosition`, `removedPart` and `moved` copy. `KvellAccessStore.takeNamesOut` rewrites those texts alone, in the access records and in those entries, in the erasure's own save and under the lock, which an erasure in a center moved over takes before it reads anything. Someone else changing access just then is told apart: "Someone is changing access right now. Please try again in a moment. Nothing was erased."

**The copy.** Each save of the records keeps the same text once more, in the same save, in the center's one `Kvell_Move__c` record ([access-move.md](access-move.md), "The way back in"):

| Field | Type | Holds |
|---|---|---|
| `Copy_1__c` to `Copy_4__c` | LongTextArea(131072) each | the four pieces of the access records, as they are in `Kvell_Access__c` |
| `Copy_Place__c` | Number(9,0) | the `Seq__c` of the newest entry then; -1 when there was none |

- It is the last step of a change to access, of the switch, of an erasure, whether or not the records held the name (it adds no entry, so the place stays), and of putting the copy back. `Shares_At__c` and `Seen_Past__c` aren't in it, so saving those leaves it alone.
- It costs a save one query, which locks that record, and one row. The access records are locked before it always. When someone holds it for longer than Salesforce waits, the change is told as one that finds the lock held.
- Only `KvellWayBack.putBack` reads it, through `KvellAccessStore`; and an erasure, when the record and every entry are lost, to take the name out of the copy that is left (`KvellMove.takeNamesOut`).

**Which jobs are one person's** is a third, `Kvell_Person_Job__c`, a record for each job of someone who has several: [access-one-person.md](access-one-person.md), "On Salesforce". It is private in the same way, behind a trigger of its own (`KvellPersonJobRecords`), and read and written by `KvellPersonJobs` alone.

**What protects both**

- Organization-wide default Private, no tab, no reports, no search, no history, no feed. No permission set of Kvell's names them, so a Kvell user finds nothing through a list view, a report or the API.
- A trigger on each (`KvellAccessRecords`, `KvellAccessEntry`) refuses every insert, update, delete and undelete but the five things `KvellAccessStore` does while it saves (a private static flag, set around its own save and always cleared): changing the record (a change to access, or only `Shares_At__c` and `Seen_Past__c`, which takes no lock and adds no entry), adding an entry, taking a name out of an entry's text for an erasure, making the record where there is none (`moveOver`, for the switch of a center's move alone), and putting back records that were lost, with their entries (`putBack`, for `KvellWayBack` alone). Deleting or restoring the record, deleting or restoring an entry, and changing one for anything else, are refused even then.
- `metadata.test.js` requires `Kvell_Admin` to cover every object and field but those on one named list, which no permission set may name, checked both ways. It also holds that no other class or trigger names either object.
- **What this does not stop:** whoever administers Salesforce can read both, change the code, run Apex by hand that calls `KvellAccessStore` (which, in a center moved over, saves any access with any entry), build a flow on either object that changes the text or adds an entry while Kvell saves, or empty an object without its triggers running. None of these but changing the code can make the record that moves a center over: `KvellAccessStore.moveOver` refuses whoever calls it outside the switch, and `putBack` whoever isn't the way back in. That is outside the wall, and People and access says so by naming them (below).

## Moved over

A center is moved over when `Kvell_Access__c` has its record, **or** any `Kvell_Access_Entry__c` exists. The second is for a record lost some way the trigger didn't see: the center is then moved over with nothing readable, and opens nothing. With no record to lock, every change to access is refused as `unreadable`, and none is made.

- `KvellAccessStore.movedOver()` is the only place that decides. It is asked once a transaction, at most two queries of one row, and remembered.
- **Only the switch moves one,** by `KvellAccessStore.moveOver`: the record and the first entries, read back in the same save and refused whole unless they are exactly what was given. It refuses unless `KvellMove` says that the switch is under way. `metadata.test.js` holds that `KvellMove` alone calls it, once. A test may also make one past the triggers, through `KvellTestAccess`, a test class no shipped code can use.
- **One way only.** The record can't be deleted through a trigger, and no class has a call that removes it.
- **The way back in** (ACCESS-62), when no super admin who can sign in is left or the records are lost, is `KvellWayBack`, run by hand in the Developer Console by whoever runs the account, and by nothing else (access-move.md). It has never been used in a real org.
- If both objects were emptied, Kvell would answer as before the move, until the copy is put back. Every department would still be owned by the empty queue and kept to chosen people, so only those with today's all-locations permission would open anything.
- **A center not moved over:** each class asks `movedOver()` first and, on no, runs today's lines as they are. The one new event, before update on a location, then does nothing at all. The added cost is those two small queries. Erasing keeps three fewer in reserve (`KvellErase`), so a history of any size is erased or refused as today; only a center moved over keeps five more, for the access records and their copy. A load, an erasure, and a change of who opens a location, or that adds or removes one, pay one more, which asks whether there is a move (access-move.md); an erasure while there is one pays up to two more, for a copy left there. Its owners, `Only_People_Chosen__c`, shares and every answer stay. The scheduled job ends at once. The one test whose count of queries takes them in (`KvellCalendarEventTest`, its first change) is raised by exactly that, and the check in `metadata.test.js` that pins the `KvellCenter` trigger's events gains `before update`. No other test there is today changes.

## Ids, day and people

- **Users** are Salesforce user ids, always kept as 18 characters. An id from a screen that is 15 characters and a valid id is made 18 before anything else, for `user`, `sameAs`, and `part` or `under` when it is a location's; any other text is passed on as it came. Ids are compared as text, with their capitals.
- **A department's part** has its `Kvell_Center__c` id (18). Every other new id is 32 random hex characters (`Crypto`), made again if any access record holds it. No counter is kept, so a refused change uses up nothing.
- **Today** is `Datetime.now().format('yyyy-MM-dd', zone)`. Apex reads an unknown zone as GMT, so when `TimeZone.getTimeZone(zone).getID()` is not `zone`, there is no day and every answer is no.
- **Someone turned off** (`left` in access-door.md) is anyone in `users`, or in the door's users, whose Salesforce account is inactive, is frozen, or doesn't hold Kvell Admin directly or through a group. They are handed over as removed, and put back before saving, as that page says. An id in `users` that is no Salesforce account's, or isn't written as its 18 characters, is turned off too.
- `KvellAccessNow` answers the day (`day`), who is off (`off`), the records handed over (`handedOver`), and for `KvellLocations.openTo` which locations people open (`openTo`).
- **The door's users** are everyone who holds Kvell Admin, inactive or frozen too, and everyone in `users`.
- **`known`** is every active user who isn't frozen and holds Kvell Admin. Whoever runs Salesforce gives that set first, as today.
- **Whoever is signed in** can be turned off too: a session may outlast their account being frozen (to check), and with Kvell Admin taken away, another permission set or a profile may still let them call Kvell. So `may`, `opens` and `counts` look that one person up when they are a user there (`KvellAccessNow.isOff`: whether they hold Kvell Admin directly, through a group if not, and whether they are frozen), and hand them over as removed. It is asked as often as the records are read.
- An ordinary call checks nobody else. Only `KvellPeople`, the share matching and `KvellLocations.openTo`, which ask about other people, look up everyone who is off: two queries of `PermissionSetAssignment`, whoever is active and holds Kvell Admin, directly and through a group (Salesforce can't ask for both in one), and one of `UserLogin`, who of them is frozen. That whoever is signed in may read `UserLogin` in system mode is to check, and every ordinary call needs it: a test asks as an ordinary Kvell Admin.

## The lock

`SELECT ... FROM Kvell_Access__c WHERE Key__c = 'center' FOR UPDATE`, in system mode, is the one lock. It is always the **first** lock taken, before the ID number series and before any location or teacher, so two saves never wait on each other.

- **Taken by** every change to access, a location added, a location removed, joining two teachers as one person or taking a job apart, and each piece of the share matching. For `KvellDoor.apply`, that is decided from the first step before anything else is read (a location is added first in a change, and removed alone): `KvellAccessParts.hold`. Records that can't be read are no refusal there: they open nothing, so the door's own checks say that.
- **Under it, in this order:** read the records, who is off, the day; make the change; check what was shown and warned; save the record; insert the entry; write the shares. One savepoint is around it all, and any refusal rolls back to it.
- **Salesforce waits 10 seconds** for a lock, then fails. That is answered as a refusal: "Someone is changing access right now. Please try again in a moment. Nothing was saved."
- **An ordinary save** (a schedule, a room) asks on a fresh read without this lock. Holding it would make every save in every department wait in one line. A removal saved in the same instant can therefore be passed by a save already under way ("Settled here", 3).

## Who owns a department

A queue, `Kvell_Departments`, for `Kvell_Center__c`, with no members, kept in `queues/` with the rest of the package. Queue ownership, and people let in working normally under it, are proven (step 0). Whether an unmanaged package can carry a queue is not (to check): where it isn't there, a job of the move makes it (`KvellMoveStep`), as step 0 did.

In the `KvellCenter` trigger, only when moved over (`KvellAccessDepartments`; `KvellLocations.begin` is still called on insert alone: on an update it would close an open location):

- **Before insert:** `OwnerId` is set to the queue and `Only_People_Chosen__c` to true, whatever was sent.
- **Before update:** both stay as they were, whatever was sent, so an owner changed by hand is put back in the same save. Only `KvellAccessDepartments` itself gives a location to the queue: in the move's tidying (`giveToQueue`), and for someone removed (`takeFrom`). Until the tidying reaches it, a location is its old owner's, who may have no share of their own.
- **Insert** is refused unless Kvell's door is adding it, one at a time; **after undelete,** always, since the door restores none: "Locations are added in Kvell, in Setup. Nothing was saved." The door says what it adds, and which one it removes, in two private fields of `KvellDoor`, set around that one save and cleared after it. Made or restored any other way, one would have no part, open to nobody, and could never be used ("Settled here", 6).
- **After insert and update:** no `Every_Kvell_Admin__c` share is written.
- **Before delete:** refused unless Kvell's door is removing that very one, so its part never stays behind: "Locations are removed in Kvell, in Setup. Nothing was saved." One with no part may be deleted in Salesforce when it is empty, as today, so a stray can be cleared; only when `parts` can be read (a list, every entry with an id) and none there has its id. Whoever deletes it, one with teachers, rooms or requests is refused, as today.
- If the queue isn't there, adding a location is refused: "Kvell isn't set up fully in Salesforce. Please ask whoever manages it. Nothing was saved." Any other save goes through with the owner it had, whatever was sent.

### A location deleted and put back

Seen in Salesforce check-only runs on 2026-12-24, and not found in its documentation. Once a location has been deleted and the delete rolled back, Salesforce refuses the next save of it by someone who reaches it through a share: "insufficient access rights on cross-reference id". Their share is there still, and `UserRecordAccess` says they can edit.
It comes in the same transaction and in the later tests of a class. It comes in a center not moved over too, and whether or not the trigger sets the owner or the box. Whether it lasts into someone's next request isn't known.

So `KvellDoor.removeLocation` does every check, and saves what changes in access, before the delete, and nothing after the delete can refuse. A test that really deletes a location mustn't share a class with one that later saves that location's settings through a share, so those of `KvellAccessSavesTest` are apart, in `KvellAccessRemovalsTest`. Only a delete that itself fails can still be rolled back.

## Shares

**Wanted:** for each department, one `Kvell_Center__Share` row for every person the question lets `open` it today who is not off. `Edit`, reason `Chosen__c`, given to the user, never to a group. That reason exists and is proven; a new one would add nothing. A row is wanted only when all three are so: the person, `Chosen__c` and `Edit`. A location with no part wants none. Access records that can't be read, or whose zone gives no day, want none anywhere: every row goes, `Shares_At__c` stays old, and they come back at the first run after that is put right.

**Matching** a set of departments, always from nothing but the access records:

1. Ask the question once for all of them. `KvellMay` gains two methods that only read the lists once: `opens(center, user, day)` gives the parts one person opens, `whoOpens(center, parts, day)` gives the people for each part. A test holds both equal to `may` for every person and part in every table center.
2. Read every share row of those departments.
3. Delete each row that isn't wanted, whatever its reason (`Chosen__c`, `Every_Kvell_Admin__c`, any other of the org's own, or shared by hand). Rows Salesforce makes itself (`Owner`, sharing rules, roles) can't be deleted and are left.
4. Insert each that is wanted and missing. A second matching then changes nothing.

Deletes go first. Both use `Database.delete/insert(rows, false)`: one row that fails never undoes a refusal, and is tried again. When a row fails in a save, a delete or an insert, the full matching is started at once. While it still fails, People and access names it for someone removed ("Removing someone"); for anyone else the daily look finds it, and `Shares_At__c` stays old.

What saves call, all in `KvellAccessShares`: `match(departments, people)`, in a save, after its records are saved, those departments whole and those people's rows in every other (it takes the lock again and reads the records afresh, so what is saved decides);
and `matchEverything()`, as the job. In a center not moved over both do nothing. `KvellAccessJob` is the job, and one piece of it writes at most 9,000 rows, deletes first; what is left waits for the next run.

**When**

| Moment | Departments matched |
|---|---|
| A change to access | in the same save, those where `whoOpens` differs before and after; and in every other, the rows of anyone the change's entry names as `User`, every sign-in of someone removed included |
| A location added | that one, straight after its insert and before the next step, which runs as the person |
| A location removed | none; its shares go with it |
| Every hour | all: every `Kvell_Center__c` record, with a part or not |

The second half of the first row is for access that had already run out: ending it changes no answer, but its share may still be there.

- **In a save, at most 5,000 share rows.** Beyond that (a division moved under another, in a very large center) deletes are done first and the full matching is started for the rest. Until it ends, people newly let in wait. If the deletes alone pass 5,000, the rest wait too (those of the people named go first), and those people still see the departments in Salesforce's own pages, never in Kvell.
- **The hourly job** is what makes dates work: a first day adds shares, a last day removes them, within the hour after midnight wherever the center is. It is also the repair. A failed run, a share made or deleted by hand, or an account turned back on is put right by the next one. Hourly costs little and needs no memory of which nights were missed; nightly would leave a failed night wrong for a day.
- It is one scheduled job (`KvellAccessHourly`) that starts a batch over the departments, 10 at a time, each piece under the lock with a fresh read. If a batch is waiting or still running, the hourly start does nothing. A full matching asked for by a save or by `finish` is always started, unless one is waiting that hasn't begun: one already running may be past those departments, and matching twice does no harm. If Salesforce takes no more jobs at that moment, the save goes through all the same and the hourly job does it. `Shares_At__c` is set only when every piece finished with no failed row.
- The scheduled class only finds the worker by name (`Type.forName`), so a waiting job shouldn't block a deploy of the worker (to check).
- The job runs as whoever scheduled it, and is expected to stop if that person's account is turned off (to check). Kvell can't rely on it silently: when `Shares_At__c` is over 3 hours old, People and access says so. The move schedules it (`KvellMoveStep`), and "Put this right" does it again when it is that late. `KvellAccessJob` tells `KvellMove` when every share is right, which is when the move is done.

## Who still sees a department in Salesforce

With the queue as owner, nobody sees one by owning it. These still do, in Salesforce's own pages and never in Kvell:

| Who | How Kvell finds them |
|---|---|
| Anyone with View All Data or Modify All Data | live: `PermissionSetAssignment` by the set's or profile's permission, active users |
| Anyone with View All on Kvell Center, today's all-locations admins among them | live: `ObjectPermissions`, then who holds those sets |
| A role above someone let in, if they can read Kvell Center (step 0) | looked for once a day |
| Anyone reached by a sharing rule, or put in the queue, who can read Kvell Center | looked for once a day |
| Whoever can open a Salesforce dashboard that runs as one chosen person, or was sent a report by email | Kvell can't find these, and People and access says so |

- The daily look is the last part of the first hourly run of the center's day, never of a matching a save asked for. While there is no day (the records can't be read, or their zone isn't one Salesforce knows) every hourly run looks, so whoever is reached meanwhile is still found. It only reads, on a fresh read of the access records, so it takes no lock. It takes every active user a permission set or profile lets read Kvell Center (`ObjectPermissions`, then who holds those, directly or through a group), not only Kvell Admin's holders: a center may have copied that set. The first two rows' people are left out, being named already. For each, it asks `UserRecordAccess` which `Kvell_Center__c` records, with a part or not, they can read, and counts those the question refuses, in `Seen_Past__c`. A look that doesn't finish leaves the last one, and the page shows when that was. Salesforce allows one user and 200 records a query, so 100 people a piece, or fewer past 200 departments. A test is allowed 100 queries in all and sees the org's real users, so a test's look asks only about the people it made; otherwise a center with many admins could not install Kvell.
- A role above is stopped by a person's click in Setup: Sharing Settings, Kvell Center, untick "Grant Access Using Hierarchies". Kvell can't click it; the move's steps include it, and the daily look shows whether it was missed.
- All of these are named on People and access, to a super admin only (ACCESS-66).

## Removing someone

Salesforce won't save a permission set taken away together with Kvell's own records, so it is two saves.

1. **The refusal, whole and first.** The access record, its entry, every share row naming any of the person's sign-ins (all but `Owner` and Salesforce's own), and any department they still own given to the queue. When this is saved they open nothing in Kvell, and see nothing in Salesforce through a share, but for a row Salesforce wouldn't delete, which is named below until it goes.
2. **The permission sets**, in a queued job the first save starts, so a refused change starts none. It takes only Kvell's own two, `Kvell_Admin` and `Kvell_Overseer`, from each sign-in, and only when that sign-in is still removed as it runs, read under the access lock and held until the sets are gone, so letting them back in at that moment can't be crossed (that a set can be taken in the save that holds the lock: to check). A super admin needs no other right for this (step 0).

It matters that both happen: with the sets kept, a removed person would still see any location shared with every admin (step 0), which a center not wholly right might still have.

**What the page says is left** is looked up as it opens, never remembered, for each removed sign-in:

- "Still has Kvell's permission in Salesforce." with a button to try again (`KvellPeople.finish`), while the job hasn't run or it failed.
- "Salesforce still shows them a department." with the same button, while any share row Kvell can delete names them.
- "Has Kvell's permission through a group in Salesforce. Whoever runs Salesforce has to take them out of it." Kvell never changes a group.
- "Can still read Kvell's records through" and the name of any other permission set or profile that lets them read Kvell Center. "Whoever runs Salesforce has to take that away."
- "Their Salesforce account is still on. Whoever runs Salesforce can turn it off." Kvell never freezes or turns off an account.

Nothing takes sets on a schedule: someone coming back is given Kvell Admin first, while still removed, and a scheduled job would take it again.

**Taking their name out** (`eraseName`) is one save: the mark on every sign-in of theirs, and its entry. The account, with its name, is the center's own, so Kvell changes nothing in it and stops showing it: `people`, `seesAll` and `seenPast` give no name nor email for someone erased who can't sign in, and list them after the others, since the lists go by name. Then the same job takes Kvell's own two sets from their sign-ins, if they have been given any since. Someone given Kvell Admin again can sign in, so `people` names them, to be asked for.
`KvellErase.namesSomeone` says whether a position's title holds a name, by the matching an erasure uses, when one is added and when a center is moved over (`KvellMayMove`).

## The calls

| access-door.md | Apex |
|---|---|
| `accessPage` | `KvellPeople.page()`: a refusal is thrown, as `core/door/host.ts` throws it |
| `changeAccess(change)` | `KvellPeople.change(change)`: text of JSON in, the door's answer out |
| `findToErase(name, idNumber)` | `KvellPeople.findToErase(name, idNumber)`: a refusal is thrown. It saves nothing |
| (Salesforce only) | `KvellPeople.older(before)`: super admins only; the entries of the access record just before that place, 500 at most, as `{ ok, from, record }`. Ask again from `from`, until it is 0 |
| (Salesforce only) | `KvellPeople.finish(user)`: super admins only; starts the full matching and, when `user` is someone removed, gives the queue any department they still own and starts the sets job for that person's removed sign-ins and nobody else's, since another may be on their way back. With no `user`, as beside "over 3 hours old", the matching alone. When the center's move left something to do, it goes on with all of that, which ends with the matching. It answers `{ ok: true }`, and `page` says what is left |

- `KvellPeople` is `with sharing`, answers only through the question, and is added to `Kvell_Admin`'s class access. A center not moved over is told "People and access isn't set up here."
- For a super admin, `page` has one field more, `salesforce`. Other keepers don't send it, and the screen shows that part only when it is there:
  - `entries`, how many the access record holds, and `from`, the place of the first in `record` (null when there are none). `record` is the newest 500, fewer when their text passes 150,000 characters (500 of the usual length), so the answer stays inside Salesforce's memory;
  - `seesAll`: `{ count, people: [{ id, name }] }`, 500 people at most, by name, those whose name was taken out last and with none;
  - `seenPast`: `{ at, day, people, most: [{ id, name, count, first: [names] }] }`, null until the daily look has run, with no name for someone whose name was taken out;
  - `left`, by removed sign-in, one with nothing left out: `{ sets, shares, group, reads: [names], on }`, in the order of the list under "Removing someone". `shares` is also true while they still own a department;
  - `sharesAt`, null until a full run has found every share right;
  - `moveLeft`, what the center's move left to do in Salesforce, as `left` in access-move.md; empty when nothing is.
- A change someone else's gets ahead of, so that its entry's place is taken, is told the same as one that finds the lock held.
- What anyone with Kvell Admin can send is read before the lock is taken, so a long text can't hold it: a change is parsed and looked over for half a character first, and what that found is said once it is known who asks. One of over 100,000 characters is `unreadable`, on Salesforce only; the longest real one, a yes that says back 800 people a move opens a part to, is about 20,000.
- `KvellMayChange` is the change of access-changes.md in Apex, as `KvellMay` is the question: no query, no save, held to its 543 cases, and `KvellMayChange.nameSuper`, which only `KvellWayBack` calls, to the 16 of who is named. Its `now.id` is made as above.
- `email` in `people` is that account's email in Salesforce; where two of one name share the email as well, both have their username instead, which no two accounts share.
- `KvellController.loadCenter` has `peopleAndAccess` as access-door.md says (`KvellAccessStore.peopleAndAccess`), and only in a center moved over.
- `KvellMove.page()` and `KvellMove.change(change)` are the two calls of the move's page (access-move.md, "The calls the page makes"), for whoever opened the move alone. `KvellMove` is in `Kvell_Admin`'s class access, and asks who asks first at each.
- The connector offers none of these calls.

**What must ask, once moved over.** Everything goes through `KvellAccessStore.may(action)` for whoever is signed in, or `opens()` for every part at once and `counts()` for whether they are a user who counts on a day that can be read.
All three read the records, and whether that person is turned off, once a transaction, and again after `lock()` or `save()`. `mayNow(action)` reads both again first.

| Class | Now | Moved over |
|---|---|---|
| `KvellLocations.all` (so `named`, `toOpen`, `only`; and by them `KvellController.loadCenter` and `loadHistory`, `KvellFile.readPart`, `KvellDoor.arrive`) | what Salesforce shows the person | that, less what the question refuses |
| `KvellLocations.any` | there is a location at all | the same |
| `KvellLocations.noneToOpen` | there is a location, and they open none | that; or there is no location, and they aren't a user who counts or there is no day. A user who counts is still asked to set up the first |
| `KvellDoor.mayBegin` | with no location, anyone | only a user who counts, on a day that can be read; otherwise the words for no access, before its other checks |
| `KvellLocations.openTo` | `UserRecordAccess` | the question, for each person, those turned off or frozen handed over as removed |
| `KvellLocations.begin`, `keep`; the `KvellCenter` trigger; `KvellAccess.share` | chosen people, every admin | "Who owns a department" above |
| `KvellAccess.whoCanOpen`, `change`; `KvellDoor`'s `whoOpens` and `notWhoOpens` (its owner or box sent as a plain field); an Undo of either, or of a `whoOpens` from before the move | read and change who | "That's in People and access now." (and " Nothing was saved.", or " Nothing was undone.") |
| `KvellAccess.isOverseer`, as used by `KvellAccess.canErase` (what a load says) and `KvellErase.erase` | the custom permission | the question's `erase`, and a location the person opens |
| `KvellOnePerson.change`, `jobsOf` | refused, and no jobs | every department of the jobs it is about, by `KvellLocations.all` |
| `KvellDoor.erase` with `elsewhere`, `KvellPeople.findToErase` | there is neither | the question's `erase`, asked by `KvellEraseElsewhere` before anything is read; then it finds the person, reads what is planned and adds the history line in system mode, as the super admin may open nothing there. It says nothing of the department |
| `KvellController.changesSince`, `KvellFile.soFar` | a user-mode query | also the question, for that location (`KvellLocations.isRefused`) |
| `KvellController.sendMessages` | a user-mode query | every message's location is asked before anything else is checked or any is held; none given, or one that is no message, is refused in the same words. Once the messages and teachers are held, their location is asked again (`mayNow`), before any email is made. Someone Salesforce lets change no message is told that instead, as today |
| `KvellDoor.create` of a location | the person owns it | part, let-in from today, entry, queue, share (`KvellAccessParts.added`), before the next step or the history entry, which are saved as the person |
| `KvellDoor.removeLocation`, `KvellLocations.readyToGo`, `remove` | removed, over several calls if large | refused at the first call when a part is under it; its part, and the entry saying what went, are saved in the call that deletes it, before the delete (`KvellAccessParts.removed`), which is the last thing done. What is in it is said first, as today |
| `KvellDoor.undo` | an own change, at a location the person can open | the same, by `arrive`; it adds and removes no location, and changes nobody's access |
| `KvellDoor.alreadyHas` | names a teacher the person can see | names them only at a location the question opens |
| `KvellAnswers.heldWords` | the words of a location Salesforce shows, or of the only one it shows | only one the question opens, or the only one it opens |
| `KvellRequestEmail` | saved as the user the address runs as | the forwarder is asked by the question, then both kinds of mail are saved in system mode and without sharing, as that user may open nothing |
| `KvellIdNumbers.numberLegacy` | numbers every location's teachers who have none, in the save of anyone's change | the same: one series runs across the center, and nobody is told whom it numbered |
| `KvellFormLink`, `KvellApi` | through `KvellLocations` | the same, nothing more |
| `KvellTimeOffForm` | a guest, by the location's key | unchanged: no login, nobody to ask |

Whoever today's all-locations permission shows every location is shown them by a user-mode query still, so such a query is never enough alone: it is of a location already asked about, or it asks.

## Reads past the person

Every class that queries `Kvell_Center__c`, or anything under it, in system mode or without sharing (an inner class as `Outer.Inner`). `metadata.test.js` finds them, and a new one fails the build until it is added here with why.

| Class | Why it may |
|---|---|
| `KvellAccess` | Before a center is moved over, it reads who a location is shared with, to say or change it, once it has checked who asks. Moved over, `whoCanOpen` is refused first |
| `KvellAccessDepartments` | Which departments someone removed still owns, to give them to the queue, or to say so to a super admin. `KvellPeople` has asked who asks |
| `KvellAccessJob` | A job, for nobody: it matches every department's shares, and looks for who Salesforce shows too much. Only ids are kept, for a super admin |
| `KvellAccessNow` | `openTo` asks the question about people who may not be signed in, so it needs every location's id; it answers only those the question opens. `departmentNames` gives every location's name to `KvellPeople`, which shows a super admin all of them and anyone else only those they may ask for, and their ids to `KvellWayBack`, which gives each a part when a copy that was behind is put back, and shows none |
| `KvellAccessShares` | It makes Salesforce's shares match the question, so it reads every share whoever is saving. It says of them only whether one still names someone removed, to a super admin |
| `KvellElsewhere` | When someone's other jobs take them, and their time out there, whichever location those are at ([access-taken.md](access-taken.md)). What it answers is a teacher of the location asked about, dates and times, joined into one list; `KvellDoor` and `KvellController` have asked who opens that location |
| `KvellEraseElsewhere` | One person by their whole name, for a super admin alone, answering only an id and a name; then whether anything keeps them from being erased, answered in one sentence whatever it is. For someone with several jobs, also what an erasure asks of the others and the line in each history, for `KvellErase.carryOut` alone |
| `KvellErase.Eraser` | Erasing must find a person's details wherever they are at that location, and at that of every other job of theirs (DATA-82), once the door and `KvellErase.erase` have checked who asks |
| `KvellIdNumbers.Everywhere` | One series of ID numbers runs across every location, so making or checking one reads them all. `KvellDoor.alreadyHas` decides whether a name is said |
| `KvellLocations.Everywhere` | Where a record belongs, whether there is a location at all, and what a location holds before it is removed. It answers ids and yes or no, never shown |
| `KvellMoveFacts` | Who opens each location today and why, for a center's move: `KvellMove` has asked that whoever asks opened the move and runs the Salesforce account |
| `KvellMoveTidy` | A job, once the center is moved over: only the ids of every department, to give each to the queue. It says nothing of them |
| `KvellPersonJobs` | Which department each job of someone who has several is in, to know whether whoever asks opens every one. It answers `KvellOnePerson`, `KvellDoor`, `KvellElsewhere` and the two that erase, which never say what it answered of a department not opened |
| `KvellSheets` | Whether a location about to have its department sheet changed has any room or teacher (KIND-8), asked by the location's trigger; it answers only by refusing the change |
| `KvellRequestEmail.AsTeacher` | A teacher's own email, from someone with no login: it finds the one teacher with that address, or whether all who have it are one person, and answers nothing of them |
| `KvellRequestEmail.ByAddress` | Which location an email came to, by its address, before there is anyone to ask about |
| `KvellTimeOffForm.Guarded` | The teacher form's guest, who has no login: only the location whose key was given, and nothing read is shown but a refusal's words |

## Limits

For 60 departments under 8 divisions. Lengths were measured on made-up records of that shape; time and memory were not, and are the first thing the dry run measures.

| | Now: 300 users | After 5 years | Salesforce's limit |
|---|---|---|---|
| The access records, kept twice | 85,000 characters | 336,000 (800 users, 500 of them removed; 1,800 let-ins; 120 positions of 5) | 524,288 in the four fields |
| Memory to read them | under 1 MB (estimate) | about 2.5 MB (estimate) | 6 MB a call, 12 MB in a job |
| Waiting requests | 400 at most, 100 of them one sign-in's, the last 100 for super admins only ([access-changes.md](access-changes.md), `tooMany`), about 80,000 characters | the same | 10 seconds of processor time a call, for what the page says of each |
| Entries, at 1,500 a year | | 7,500, about 285 characters each | none on number; about 2 KB of storage each, so 15 MB |
| One entry removing a department with 300 let-ins and 50 holders | 39,300 characters | | 131,072 |
| Shares, typical | 2,000 | 2,000 | |
| Shares, everyone opening everything | 18,000 | 18,000 | 10,000 rows a save, so 10 departments a piece (3,000) |
| Queries added to an ordinary call | 4, or 5 for someone who holds Kvell Admin through a group; 3 or 4 more in a send | the same | 100 |
| Who Salesforce shows too much (`Seen_Past__c`) | up to 60,000 characters | the same, 500 people at most | 131,072 |
| Queries in a change to access | about 20 | about 20 | 100 |
| Queries in the page for a super admin | about 50, up to 20 of them the entries, 25 at a time | the same | 100 |
| Who opens each part, in the page for whoever is in charge at the top | | about 3,400 people over 65 parts, 145,000 characters; under 1 MB (estimate) | 6 MB a call |
| Jobs | 1 scheduled, 7 pieces an hour; once a day, one more for each 100 people who can read Kvell Center | the same | 100 scheduled, 5 batches at once |

- **The entries can't all go to the page after some years:** 7,500 are over 2 million characters, and building the answer would pass 6 MB. See "Settled here", 2.
- **The page of a center that size** is `KvellPeopleTest`'s to prove, with 400 requests waiting, 500 entries of 150,000 characters and 500 people in `Seen_Past__c`: it fails past 5 MB, or past any of Salesforce's limits. It can't make 500 real accounts, so what is left of that many removed people isn't in it. If it doesn't fit, fewer characters of entries is the thing to change, since `older` gives the rest.
- **Who opens each part** of a center that size is `KvellPeopleTest`'s to prove too, of the records alone: it fails past 2 MB more, or five seconds of processor time.
- A free Developer Edition org has 5 MB of data storage (to check), about 2,500 records of every kind, so it can't hold a center this size, with or without access.
- Reading 336,000 characters on every ordinary call is the likeliest thing here to be too slow. `KvellAccessStoreTest` fails when that read takes over 3 MB, or over two seconds of processor time (four times what is wanted, since time varies from run to run), and says how much; the exact figures of a run that passes are only in its debug log. If the read goes past half a second or 3 MB, ended let-ins are the ones to move out, not the design to change.

## The shared door cases

`KvellAccessDoorCasesTest` plays the 465 cases as `KvellDoorCasesTest` does: one method a case, the table's ids mapped to real ones, a real user made for each person, and `keepers.salesforce` where an answer rightly differs.

**Played: 447**, every one that isn't listed below. None has run yet: their first run is the dry run.

A test clock gives the case's time. A case with an unreadable access writes that text into the fields. Bases are made without records Salesforce can't hold (a block of a teacher who isn't there), and with what it requires and the table leaves out (a location's hours and days, a room's number of children, where a request came from). Ids Kvell makes are compared by where they appear, not by their text, so 24 and 185 to 187 prove everything but which id is used up, and 23 all but that the clock stands still.

- In a base moved over, a location keeps the owner, the box and the shares it had, and whoever the question lets in is shown it too. So Salesforce shows people more than the question opens, and the question alone refuses them.
- Every change to access, an earlier one too, is made by `KvellPeople.change`. The shares an earlier one took are then put back, so that the question alone refuses what follows; `KvellPeopleTest` proves they go. The second save of a removal comes once a case's calls are over.
- Someone turned off has no Kvell Admin, but two keep it and are frozen. Whoever makes a case's call does, since without it Salesforce refuses them before Kvell is asked; that Kvell refuses someone without it all the same is `KvellAccessAsksTest`'s to prove. Someone the access records don't list does too, since Kvell finds them only by it.
- `KvellPeople.page()` and `findToErase` throw a refusal, which the test compares as an answer. Its `salesforce` is looked at apart, and an org's own admins are left out of `people`.
- Who is joined is made as records past the trigger, and `keeps` is compared with the records: who is joined, the numbers and the last one made, and that each line of the history is there, whatever their order. An Undo after joining names the newest line there is.
- When a job takes someone is kept as text, and compared as what it says (cases 346 on). The mark Salesforce's load gives with times to work out again is left out of the answer, and sent back as the newest with a case's own times. In 388, 389 and 391, refused because someone's times elsewhere changed since, what the earlier calls told is put two minutes from now, after the call's `seen`: Salesforce's own clock made the records, and a test can't set it.
- In 437 to 439 and 457 to 459, refused because something changed since the call's records were read, the call read after the base was made and before the earlier call, a second apart: Salesforce keeps only the second of a save.
- 450 and 462 make their first two calls before the test's own count of queries starts, since all four don't surely fit in 100, and undo the newest line of the department the Undo is in, which in the other department is the one an earlier call left there.
- 92 undoes a change to access: here it names that change's own entry.
- 191 and 192 undo a change kept from before the move, which the test makes as whoever made it.

**Not played: 18**, listed by number and reason in the test. A Jest check holds that played and not played make up the whole table.

| Cases | Why Apex can't |
|---|---|
| 73, 74, 77 | a record that belongs to no location, which Salesforce doesn't allow |
| 110, 111, 188 | a new id already in use, but Salesforce or chance picks them |
| 120 | a `record` that isn't a list; here it is records |
| 292, 293, 294 | who is joined kept as text; here it is records |
| 295, 296, 297 | one job joined twice, which Salesforce refuses to save |
| 351, 411, 412 | a day off with one of its two times alone, which Salesforce refuses to save |
| 409 | a usual time moved to another teacher, which Salesforce doesn't allow |
| 425 | who changed another job and when, which Salesforce says by a first name and its own clock (KvellAccessSavesTest has it) |

**Answered otherwise: 7**, cases 5, 127, 128, 129, 130, 144 and 145, each with its answer and why in the table's `keepers.salesforce`. In 5 (not moved over, someone who opens nothing) Salesforce answers no records today, and keeps doing so. In 127 to 130 one of the users is no account, so Salesforce says she is turned off ("Ids, day and people"); the other doors, told only who was turned off, call her a user. 144 and 145 are refused as everywhere, in Salesforce's own words for `unknownPerson` ("Settled here", 1).

## The pull requests

Each needs the Salesforce dry run, a security review, and every existing test unchanged for a center not moved over, but for those "Moved over" names. None can move a center.

1. **What is kept** (built; its first dry run is still to come). The two objects, their triggers, `KvellAccessStore` (moved over, read, lock, save), the queue, the metadata checks. *Proved by:* a plain edit refused, as a system administrator too; an entry never changed; a second record refused; every table center read back exactly as saved, one of 336,000 characters with its time and memory, one with an emoji and one with spaces where the cut would fall; every change refused with the record gone; a Kvell Admin finding neither object (with this change's permission sets, only once it is really deployed); the entries' order kept, and no two in one place.
2. **The change** (built). `KvellMayChange`. Only 5 makes a change by it; 4 uses how it takes out and puts in. *Proved by:* the change cases.
3. **Shares** (built; its first dry run is still to come). `KvellMay`'s two methods, matching, the trigger's part, the hourly job and daily look. *Proved by:* an open location edited in a center not moved over, its box and shares unchanged; one made, restored or deleted outside Kvell refused once moved over, and a stray with no part cleared; a share left by access that ran out gone when it is ended; a row of the wrong kind replaced; the look over someone with a copied set; the two methods equal to `may` over every table center; and step 0's tests on the real code: queue ownership, a position's first and last day, shares worked out again from nothing, a failed run put right by the next.
4. **Every call asks.** The table above, for reads, saves, files, email and erasing. Built; its first dry run is still to come. *Proved by:* door cases 0 to 126 and 189 to 192, less those not played and the eleven that are 5's; a frozen forwarder refused; someone frozen, or without Kvell Admin, refused while signed in; a send stopped by access taken away while it waited; the Jest list of classes.
5. **People and access.** `KvellPeople`, the two saves of a removal, who sees past it, what is left. Built; its first dry run is still to come. *Proved by:* door cases 127 to 188, less those not played, and eleven before them (20 to 24, 26, 55, 56, 62, 63 and 65), and 193 to 211; step 0's removal test on the real code; a sets job made to fail, then `finish`, which leaves another removed person's sets alone; a share row left behind, named until it goes.

1 and 2 can be built side by side; 3 needs 1; 4 needs 1 and 3; 5 needs them all. Not proven by any of them, and left for the move: that Salesforce runs the job every hour on its own, and real people signing in.

**Also left for the move, and needed before any center is moved:**

- **The way back in** (ACCESS-62), and what puts back a record that is lost or can't be read. Built since: `KvellWayBack`, whose Apex had two compile errors in a test, since fixed.
- The queue made where the package didn't bring it.
- A look by hand for dashboards on Kvell's records that run as one chosen person, beside unticking the hierarchy.

## Settled here

Choices the other pages leave open. None changes who may do what.

1. **Who can be given access.** On Salesforce only, `unknownPerson` is said as "That person can't be given access. They need the Kvell Admin permission set in Salesforce first."
2. **How much of the access record the page shows.** The newest 500 entries, how many there are, and a way to ask for older ones. `pointOut` still covers all of them, by place in the whole record.
3. **An ordinary save doesn't wait for the access lock.** The gap is a save already running at the moment of a removal; closing it would make every department save one at a time. A send, which can't be undone, asks again once it holds its messages, so its gap is only the moment before the emails go.
4. **What removing someone takes.** Kvell's own two permission sets, when given directly. One that comes through a group is named for whoever runs Salesforce, since a group can hold other work.
5. **A frozen account, or one without Kvell Admin, is turned off.** Neither can use Kvell, so neither counts as a second super admin.
6. **Locations are made, restored and deleted only through Kvell** once a center is moved over, so access comes and goes with them. A stray with no part may still be deleted when empty.
7. **On a first day someone gets in once the hourly job has run,** within the hour after midnight. Loading a screen never writes the missing share: DATA-5 stands (the loader only reads). If the job has stopped, People and access says so.
8. **What one job tells another's department goes back 100 days.** Nothing of an older day is told, kept or counted, since nobody plans a day gone by, and where more people are joined at one department than a call has room for, those who need the most are left out ([when another job takes someone](access-taken.md), "On Salesforce"). The other doors have neither limit.
