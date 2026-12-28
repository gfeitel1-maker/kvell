# Moving a center over

How one center goes from today's access (ACCESS-42 to ACCESS-53) to People and access (ACCESS-54 to ACCESS-77), and how a person is erased after that. Who may is [the access question](access-question.md)'s,
what a change does is [changes to access](access-changes.md)'s, and what the doors do around them is [access at the door](access-door.md)'s and [Salesforce's page](access-salesforce.md)'s. The last section lists what this page changes in those.

**This is a design, reviewed twice by a reviewer who didn't write it; what changed after the second review hasn't been reviewed. All seven parts of "The pull requests" are built, so whoever "Who may start it" names can open a move, and nobody else. No center has been moved, made up or real, but on this Mac ("What the rehearsal showed"). On Salesforce nothing has been moved at all: what ran there were check-only runs, which save nothing. 3's Apex compiled and ran in one, with failures only in tests, since fixed; 4's had two compile errors in a test, since fixed; 6's and 7's have never been compiled. The rehearsal in a real Salesforce org hasn't been done, and waits for the owner's word on where ("For the owner"). What this page was wrong or silent on was settled as it was built, and hasn't been reviewed; nor has "The calls the page makes".**

Three limits hold throughout:

- No center moves by itself, or because Kvell was updated. A person who runs its account opens the move, reads it and says yes.
- Nothing here reaches `main`, a site a center uses, or a live Salesforce org without the owner's word. The first real center needs that word again.
- The move touches who may open what, and nothing else about anyone.

Facts marked (to check) are Salesforce's or Cloudflare's published behaviour, not yet seen here. The rehearsal has to show them.

**Words.** *The old permission* is today's one permission that opens every location and says who opens each: on Salesforce the permission set `Kvell_Overseer`, on Cloudflare the emails in the setting `KVELL_OVERSEERS`.
*The account runner* is whoever runs the center's Salesforce or Cloudflare account. *In charge* is holding a position. *Let in* is a let-in by hand. *Off* is a sign-in that can't be used: on Salesforce inactive, frozen, or without Kvell Admin.

## The move in short

| | Step | Who | What changes |
|---|---|---|---|
| 1 | **Open it**, from the account and not from a screen | Account runner | Nothing. One person can now see the move's page |
| 2 | **Look.** Kvell works out who opens each location today and who would after | Kvell | Nothing |
| 3 | **Answer** what Kvell can't know | Account runner | Nothing. The answers are kept as a draft |
| 4 | **Say yes** | Account runner | Kvell looks again. If anything differs from what was read, it stops |
| 5 | **The switch**, one save, all or nothing | Kvell | From here the access question decides |
| 6 | **The tidying**, Salesforce only | Kvell, then the account runner for what only a person can click | Salesforce's own pages are made to agree |
| 7 | **The check**: who opens each location now, beside what they said yes to | Account runner | Nothing |

## Who may start it, and from where

It takes two proofs: something only the account runner can do, then their own yes on a screen that shows them everything. Neither is enough alone.

| | Opening it | Who then sees the page |
|---|---|---|
| **Salesforce** | They run one line, `KvellMove.open();`, in Salesforce's Developer Console (or a builder runs it with them, through the skill). No screen and not the connector can call it. It refuses anyone without both Modify All Data and Manage Users, looked up live, and anyone turned off or frozen, whose session may go on (to check). Whether rights given until a day, or by a permission set that has to be activated in a session, stop counting when they end is to check in the rehearsal | That person alone, and only while all of that still holds. They need Kvell Admin to open Kvell at all, and can give it to themselves |
| **Cloudflare** | They add a setting to the Worker, `KVELL_MOVE`, holding a day and one full email address: `2027-03-02 pat@example.com`. Anything else (two addresses, a domain, `everyone`, a day still to come anywhere in the world) opens nothing. The Worker's log says so, and why whenever the setting opens nothing or someone else opens Kvell, naming nobody and at most once a minute | Whoever Access signs in with that email |
| **One computer** | Not offered: see "Windows" | Nobody |

- An opened move lasts 14 days, on Cloudflare from the day in the setting: with March 2 in it, `until` is March 16. Then the page is gone and the draft with it, until it is opened again.
  On Salesforce the same person can run `open` again before that: the draft stays, Kvell looks again, and it lasts 14 days from then. A draft that has run out stays in the record, where nobody is shown it, until a move is opened again.
  On Cloudflare no zone is settled yet, so a day has come once it has anywhere in the world, and the last day is over once it is over everywhere.
- **After the switch the page stays,** for the same person and 14 days more, with nothing on it but what is left to tidy and the check. Who that is comes from the kept move, not from the setting, so on Cloudflare the setting can be used up, and deleted, without closing it.
- **One at a time.** On Salesforce `open` is refused while someone else has a move open, and names them. `KvellMove.takeOver();` throws their draft away and starts afresh; it is refused while a hold counts or once the center is moved over. On Cloudflare, changing the email in the setting does the same, and the page tells the new person that a draft was thrown away, if any answer had been kept in it. The same person on a new day keeps their draft, with the new day's 14 days, but a super admin has to open Kvell again before the yes: having come while the last one was open doesn't show the sign-in works now. A setting that is deleted closes the page; the draft waits, until its last day, for the setting to be put back.
- **The Cloudflare setting works once.** When the move it opened is saved, runs out or is replaced, Kvell remembers a digest of the setting, and the same one never opens anything again. So one left behind does nothing.
- The page is reached from Setup, Your Center: "Move to People and access". Nobody else sees that line. Someone with the old permission doesn't either, since they don't run the account.
- Someone who may see the page but opens no location, before the move or after it, gets this page by itself, as People and access does. So an account runner who isn't an admin of the center can still finish and check.
- The page shows names, sign-in emails and locations. It shows no schedule, no time out and no reason.
- **The empty queue,** where the package didn't bring it, is made by a job that `open` starts, since Salesforce won't save a queue together with Kvell's records. The same job then looks at who opens what, since that takes too many queries for one call, and the page shows what the last look found. "Look again" starts another. Until the queue is there and a look has finished the page says "Getting Salesforce ready", and yes can't be pressed. If the job failed, the page says so, with "Try again".

## What they are shown first

**Top of the page,** in this order, before anything can be pressed:

1. "Nothing has changed yet." Then the counts: locations, people who can open Kvell today, people who will after.
   Then, always: "Once you say yes, this center can't go back to how it is now. If something is wrong afterwards, a super admin changes who has access in People and access." It is said again beside the yes.
2. **What needs your answer**, one line each. The button to go on is off until every line is answered. No answer is chosen beforehand.
3. **What will be different**, every difference by name. When there is none it says "Everyone opens exactly what they open today."
   On Salesforce it also lists every share the tidying will delete that Kvell didn't make (by hand, or for the center's own reasons): the location, and the person or group it names.
4. **What changes for everyone:**
   - The old permission stops working. Super admins run access in its place.
   - Letting someone in takes two people, unless there is only one super admin.
   - Someone in charge of a location can ask for others to get in. Someone let in can't.
   - A location added later opens to whoever adds it, and to nobody else until it is given a place. Today those with the old permission open it at once.
   - Only a super admin can erase a person's details.
   - On Cloudflare: being let through the sign-in no longer opens anything by itself.
5. **Each location:** "Open today: 14. After: 14. The same people." It opens to the names, each with why today and why after.
6. **Super admins**, by name.

**Why each person opens a location today** is one of: every admin does; they own it; they were chosen; the old permission; Salesforce's own settings.

**Nothing silent.** "Today" is worked out by the code that decides today. "After" is worked out by the access question itself, on the very records that would be saved, never by the code that made those records. For every person and location:

- open in both: nothing to say;
- open today, not after: it must be for one of three reasons, and the page says which beside the name:
  - they were answered "leave out", altogether or for that location;
  - they hold the old permission, weren't confirmed as a super admin, and nothing else opened it to them;
  - on Cloudflare, it is a sign-in Kvell has no name for, which is never brought over;
- open after, not today: it must be a gain the account runner said yes to, by name;
- anything else is a fault in Kvell. The move stops with "Kvell can't explain a difference, so nothing was moved." and a support code.

The reason is worked out from the facts and the answers, never from the new records. Someone who can't use Kvell today (off, or chosen but no longer a Kvell admin) opens nothing today, whatever still names them. So they are no difference, but they are named under "Not brought over".

## From today's facts to the new records

**The tree.** One top part for the center itself, `{ "Id", "Name", "Under": null }`, and one part for each location, `Under` the top. Today's facts hold no divisions, so none is guessed. The top part's name is asked for. It is filled in with the location's own name when there is one location, and is blank otherwise. One given is used as given, and asked for again when it holds nothing but spaces, tabs and line breaks or is over 80 characters, the most a position's title may have.

**The zone.** The locations' time zone when they all have the same real one. Otherwise it must be answered. One answered before the locations agreed is not used. The move can't tell a real zone from any other text, so the door hands it null for one that isn't real.

**People.** Each person who opens something today and is kept, and each holder of the old permission confirmed as a super admin whatever they open, becomes a user: `{ "Id": <their sign-in>, "Person": <a new id>, "Super": false, "Removed": false }`. `From` is the center's own day of the switch, and `To` is null, everywhere below.

| Today | After | Why |
|---|---|---|
| Holds the old permission | Super admin, **and** in charge of the whole center | They lose nothing, and keep opening every location |
| Owns the location | In charge of it | An owner looks after it |
| The location is open to every admin | In charge of it, each of them | They are its admin team |
| Chosen by name | Let in to it | That is what choosing someone is |
| More than one of these | For each location, the first in this list that fits. For someone who holds the old permission and isn't confirmed as a super admin, the first after that one | One reason is enough |
| Opens it only through Salesforce's own settings (a role above, a sharing rule, a share by hand, View All Data) | Must be answered: let in, or leave out | Nobody in Kvell decided it |
| Can look at it in Salesforce but not save | Must be answered: let in, which gains saving, or leave out | There is no look only (ACCESS-55) |

- On any line the account runner can change "in charge" to "let in" or back. Both open the same location. The one difference, asking for others, is said beside it.
- **Positions.** One on the top part and one on each location, always made, even with nobody in it. Being in charge is asked for on a position, and no screen adds one yet, so a location without one could never have anybody put in charge. A title is the center's own word: filled in as "Whole center" and "Department admin", and it can be typed over. It must not hold a person's name ("Erasing", below).
  One that holds a name, is over 80 characters, or has nothing in it but spaces, tabs and line breaks is asked for again, with the words filled in standing in the records until then. The words filled in are never asked about. The name is that of anyone in `People`, brought over or not, and is found exactly as an erasure finds one (HIST-30): whole, its capitals aside by the same rule, and joined to a letter, digit or mark of any alphabet it is another name.
- **Ids.** A location's part has the location's own id, as the doors need. A user has their sign-in's. Everything else (the top part, each `Person`, position and let-in) has the one new id the door hands in, then `-1`, `-2` and so on, in the order they are made: the top part, persons, positions (the whole center's first), let-ins (by location, then person). So nothing is made up by chance inside the move, and the same facts, answers and `now` always give the same records.
- **Not carried over:** a request, since there are none today; a last day, since today has no dates; and someone chosen who can't use Kvell any more.

**Where each fact is read**

| | Salesforce | Cloudflare |
|---|---|---|
| Who there is | Every account holding Kvell Admin, directly or through a group, off or not; everyone a location's shares or owner name; and every active person **any** permission set or profile lets read Kvell Center (`KvellAccessInSalesforce.setsReading`, `setsSeeingAll` and `holding`), since a center may have copied Kvell Admin | The place's `people` (everyone who ever signed in), every id that owns or was chosen for a location, and every email in the old setting |
| Who opens what | `UserRecordAccess` for each person and location, whatever the reason; then the owner, the box, the shares and the old permission, for the reason | `opensToday` in the door: the box, the owner, the people chosen, the old setting |
| Who can still sign in | Known: active, not frozen, holds Kvell Admin | **Not known.** Kvell can't see whom Access lets in |

**On Cloudflare every person needs an answer.** The remembered list holds people since shut out, and lacks those let in who never came. So each line starts unanswered: "Keep" or "Leave out". It shows the email and the day they last changed something, "never" included.
The account runner can also add someone by email who has never signed in. Their id is made from it as at sign-in, and they are remembered as someone who signs in is.

**Windows.** One computer has one person, who does everything, and an id made from the computer's own user name. Moved over, a changed user name would shut them out of their own center with nobody to let them back in. So Windows isn't moved until it has a sign-in of its own.
The mapping is still defined, and tested in `memoryDoor.js`: that one person is the super admin and in charge of the whole center. `windows/server.ts` offers no way to open a move.

## The first super admins

- **Who:** everyone who holds the old permission, can sign in, and is confirmed by the account runner. Confirming is a yes for each, by name, since it is the one right that can take everyone else's away.
- **When no holder is confirmed,** because nobody holds it, none who does can sign in, or all were unticked, the account runner names at least one from those kept. While a holder is confirmed nobody else can be named: the super admins ask for more afterwards. That person gains running access and erasing, and the page says so. They are **not** put in charge of the whole center, because they don't open it all today. Its top position stays empty, and can be asked for afterwards.
- **A center with no locations** moves as any other when a holder is confirmed: they are the super admin, and in charge of the whole center with nothing in it yet. When none is, nobody can be named, since nobody else there opens anything, so `nameSuper` stays asked and the center can't be moved until it has a location somebody opens, or a holder is confirmed. It is the same in any center where everyone is left out.
- **Unticking a holder** is allowed. They keep what they open for another reason, such as being chosen. The page names every location they would no longer open, and that is all it takes. On Salesforce Kvell can't tell what a role or a rule would still show them without the old permission, so it doesn't count that.
- **An account that isn't a person's** is never confirmed without being asked about: the account Kvell's email address runs as (`EmailServicesAddress.RunAsUserId`), and whoever is making the move. Both are often given the old permission only as a setup step ([private-locations](../../salesforce/skills/private-locations/SKILL.md), step 6). Left in, the mail account would count as a second super admin whom nobody can ask.

**How many.** At least one, always: the switch is refused unless some super admin counts, by person, and can sign in. On Cloudflare, where Kvell can't know that, at least one of them must open Kvell while the move is open, before the yes. That shows the sign-in works now, which having come once last year doesn't. The page says who has, and Kvell keeps it with the draft.
Kvell asks for two. With one, the page says "Dana Example will decide alone, on their own access too. Each time is marked in the access record." and needs a tick. It isn't refused, since a center may have only one admin. After the switch the number can't reach none (ACCESS-62).

## One person with two sign-ins

- Kvell never decides this. It **must be asked** about any two people kept whose names are exactly the same or whose emails are the same, in any case of letters. On Cloudflare a name is only the first part of an email, so two Danas are always asked about.
- The account runner can also say it of any two others, "the same person as".
- What is said joins up: where A is B and B is C, A is C. That is so when B isn't brought over too, as when B opens nothing: otherwise A and C, said to be one person, would count as two super admins and could say yes to each other's requests.
- One person means one `Person` on both users. Each sign-in keeps what it opens; nothing is added up. As a super admin they count once.
- Two holders of the old permission who are one person are one super admin, and the page says that before the tick for one.
- **No single change puts a wrong answer right afterwards,** until the person records of step 3. The page says so at the question. Until then super admins do it the long way:
  - *One person kept as two:* remove one of the two sign-ins, then ask for the other to get what it had. That sign-in is then the only one they use, and on Salesforce it still has Kvell Admin.
  - *Two people kept as one:* removing either takes away both, so another super admin removes them. If they are the only super admin, someone else is made one first. One of the two is let back in by the sign-in they had. The other needs a new sign-in, and is let in as someone new. On Salesforce the account runner first gives Kvell Admin to both sign-ins ("The move goes one way").

## People whose records are unclear

Each is a line under "What needs your answer", or is named under "Not brought over". None is dropped without a word.

| Who | What happens |
|---|---|
| Kvell Admin, but off (inactive, frozen) | Not brought over, and named: "Can't sign in today. If they come back, ask for them in People and access." |
| Chosen for a location, but no longer a Kvell admin | The same |
| The owner of a location who has left | The same. The location is then named if nobody else opens it |
| A location nobody opens today | Named. After the move only those in charge of the whole center open it. When that is a gain, it needs a yes |
| An id with no name or email (an owner from an old record, on Cloudflare) | Not brought over, shown as "A sign-in Kvell has no name for", with its locations. Today's rules still open those to it, so each is a difference, for that reason. It needs no answer |
| Opens a location today without Kvell Admin (a copied permission set, a profile) | Must be answered: leave out, or give them Kvell Admin in Salesforce first and look again. After the move Kvell answers only Kvell Admin's holders. The line names the set or profile. Everyone it brings can be answered at once, with every name shown |
| Old permission without Kvell Admin | The same, and never a super admin until they have it |
| A person who opens nothing today | Not brought over, and not a difference. They are told what they are told today (ACCESS-47) |
| Whoever is making the move, and the account Kvell's mail runs as, when they open something today | Must be answered: keep or leave out. Kvell can't tell whether they are an admin of the center |
| The old setting on Cloudflare holds something that isn't an email | Nobody has the old permission today (CLOUD-8). The page says so, and a super admin is named by hand |
| A location with no name, or an id that can't be read | The move can't go on until it is put right |

## What the move is given, and what it answers

`move(facts, answers, now)` works out the whole move. It reads nothing, saves nothing, keeps nothing between calls, never throws, and changes nothing it is given. The door reads the facts, keeps the answers in the draft, and saves what comes out.

**`facts`**, the same shape on every platform. The door puts each list in order of its ids, compared as text, and the answer's lists follow that order.

| | Holds |
|---|---|
| `Locations` | Each `{ "Id", "Name", "Zone" }`, null for what it hasn't |
| `People` | Everyone in "Who there is" above, each as below |
| `Opens` | Who opens what today: each `{ "User", "Location", "How" }`, by location, then person. Nobody whose `Uses` is `"no"` is in it |
| `Unusable` | What still names someone who can't use Kvell, as owner, chosen or by the old permission: each `{ "User", "Location" }`, `Location` null for the old permission |
| `Shares` | On Salesforce, each share the tidying will delete that Kvell didn't make: `{ "Id", "Location", "To" }`, `To` the person or group it names. Empty elsewhere. It decides nothing. It is here to be shown, and so that the mark covers it |

- **Brought over** is being kept, having a name, being able to use Kvell with Kvell Admin (or, on Cloudflare, as far as can be known), and opening something after or being confirmed as a super admin. Only they become users.
- `How` is a list of every reason that is so, in this order: `"old"` (the old permission), `"owns"`, `"everyone"` (open to every admin), `"chosen"`; or, when none of those is, `"salesforce"` (Salesforce's own settings) or `"look"` (can look but not save) alone.

| A person's field | Holds |
|---|---|
| `Id`, `Name`, `Email` | `Name` is null for a sign-in Kvell has no name for |
| `Uses` | `"yes"`; `"unknown"` for everyone on Cloudflare; `"otherSet"`, opens Kvell without Kvell Admin; or `"no"`, off or no longer a Kvell admin |
| `Through` | For `"otherSet"`, the names of the sets and profiles. Empty otherwise |
| `Old`, `Mail`, `Runner` | True or false: holds the old permission; is the account Kvell's mail runs as; is making the move |
| `CameIn` | Whether they opened Kvell since the move was opened. True on Salesforce, where `Uses` says enough |
| `Changed` | The day they last changed something, or null. Only shown |

**`answers`** are the draft. One that is missing, or doesn't fit the facts any more, is as if not given.
One that isn't in the shape here, or that answers one thing twice, is `"unreadable"`: a "leave out" that can't be read must never be passed over.

| | Holds | Must be there |
|---|---|---|
| `Keep` | Each `{ "User", "Yes" }`; false is "leave out" | For everyone with a name on Cloudflare; for a `Runner` or `Mail` who opens something; and for `"otherSet"`, where only false will do. Anyone else is kept unless it says false |
| `Places` | Each `{ "User", "Location", "As" }`: `"inCharge"`, `"letIn"`, or `"leaveOut"` | For `"salesforce"` and `"look"`, where it is `"letIn"` or `"leaveOut"`. Elsewhere it changes in charge to let in, or back |
| `Supers` | Each `{ "User", "Yes" }` | For each holder kept, whose `Uses` is `"yes"` or `"unknown"`. When none of them is a yes, a yes for at least one other who is brought over |
| `One` | True: one super admin is enough | When the super admins are one person |
| `Same` | Each `{ "Users": [two ids], "Yes" }` | For any two brought over with the same name or email, capitals A to Z aside. Where A is B and B is C, A is C, whether B is brought over or not. An answer that says otherwise is asked again, whoever it is about, when it is about someone who is one person with two brought over |
| `Gains` | Each `{ "User", "Location" }`, a yes | For each location open after and not today |
| `Zone`, `Name` | The center's time zone, and the top part's name | When they can't be filled in (above) |
| `Titles` | Each `{ "Location", "Title" }`, `Location` null for the whole center | Never: one missing is the words filled in |

**`now`** is `{ "day", "at", "id", "by", "account" }`: the first three as in access-changes.md, `by` the account runner's sign-in, `account` `"salesforce"` or `"cloudflare"`. `day` is in the zone the center will have. Until that is answered it is the day in UTC, and nothing can be saved.

**The answer:**

| | Holds |
|---|---|
| `Stop` | Null, `"unreadable"` (something given isn't the shape above), or `"unexplained"`, looked for only once nothing is left to ask |
| `Ask` | What must be answered, each `{ "What", "User", "Location", "Users" }` with only the fields it needs. `What` is `keep`, `place`, `super`, `nameSuper` (nobody is one yet), `one`, `same`, `gain`, `zone`, `name`, `title` (one that can't be used), `location` (no name, or an id that can't be read: put right outside the move), or `comeIn` (no super admin has opened Kvell yet) |
| `Center` | The access records, `leftOut` with them, without `record`. Someone not yet answered for is not in them |
| `Entries` | The first entries of the access record, in order |
| `Opens` | Every person and location open today or after: `{ "User", "Location", "Today", "After", "Why" }`. `Today` is `How`, or empty. `After` is `"inCharge"`, `"above"` or `"letIn"`, as `openers` says it (access-door.md), or null. `Why` is there only for a difference: `"leftOut"`, `"notSuper"`, `"noName"` or `"gain"`; null when it isn't answered yet, or can't be explained |
| `NotOver` | Everyone whose `Uses` is `"no"`, in `Unusable` or not, or who has no name: `{ "User", "Why", "Locations" }`, `Why` being `"off"` or `"noName"`. `Locations` are those that still name them, or that they open today; the old permission is none |
| `Nobody` | The locations nobody opens today |

With `"unreadable"` there is nothing but `Stop`. The center is moved only when `Stop` is null and `Ask` is empty.

**What is asked, and when.** `Ask` is in the order `keep`, `place`, `super`, `nameSuper`, `one`, `same`, `gain`, `zone`, `name`, `title`, `location`, `comeIn`; within each, in the order of `People`, but `gain` by location first, and `title` the whole center first.

- Someone with a `keep`, `place` or `super` still to answer is in none of the records, so their `After` is null and so is their `Why`, at every location, one already answered for too, and nothing is in `LeftOut` for them. Nothing else is asked about them yet, but a `same` that another answer contradicts.
- `nameSuper`, `one` and `comeIn` rest on who is brought over, so they are asked only when no `keep`, `place` or `super` is left. A yes in `Supers` for someone who isn't a holder counts only then, and only when no holder is confirmed.
- On Cloudflare everyone with a name is asked about, those who open nothing today too.
- `"inCharge"` doesn't fit where `How` is `"salesforce"` or `"look"`, and `"leaveOut"` doesn't fit anywhere else.

**Why someone lost a location** is worked out from the facts and the answers only, never from the records: no name is `"noName"`; answered "leave out", altogether or there, is `"leftOut"`; a holder not confirmed who opened it for no other reason is `"notSuper"`; anything else is null, and stops the move.

**`leftOut`** holds everyone answered "leave out" altogether who has a name and isn't off, and anyone else who opens something today and is brought over nowhere, once nothing is left to answer about them. Someone left out of one location who still opens another is a user, and isn't in it.

**What can't be read.** These are `"unreadable"` too, since the door never makes them: two people, or two locations, with one id; someone in `Opens` or `Unusable` who isn't in `People`, or a location that isn't in `Locations`; a person and location twice in either; someone in `Opens` whose `Uses` is `"no"`, or in `Unusable` whose isn't; `How` empty or out of order; and an id that is the new id, or starts with it and a hyphen, as those made here do. Whether a list is in order isn't checked. A field that isn't there is null; empty text is null for an email, a zone and a location's id, and so is a name with nothing in it.
What `move` can't notice is a reason that is untrue but well formed. `"old"` for someone who isn't a holder is one, and stops the move as `"unexplained"`.

## The comparison, and what stops it

What the page shows has a **mark**, and the yes sends it back. At the yes Kvell reads the facts and works everything out again, and stops, with nothing saved, when anything in the table is so.

**The mark is a digest** (SHA-256) of the facts, the answers, and `Opens` as answered, written as one text, field by field in the order above. It leaves out:

- `CameIn` and `Changed`, since people go on working between the look and the yes. That a super admin has come in is asked again at the yes, by `Ask`;
- `now`, and the records and entries made with it: their ids and times are new each time. All else in them follows from what the mark covers.

Each door makes and checks its own marks. One is never compared with another platform's, so the three needn't write the text alike, and the shared cases say nothing of it. On Cloudflare a digest can't be made inside a save. So the text is made and its digest checked first, then the text is made again inside the save, which stops if it isn't the same.

**On Salesforce** what Salesforce shows each person takes a query a person, so the switch can't read it. The job that looks again reads it, and hands it to the switch, its last piece. The switch reads everything else itself, works out the move, and checks the mark.
In between, a few minutes, a sharing rule or a setting for the whole org could change unseen. It can't open anything in Kvell, since the question decides from then on. Whoever Salesforce newly shows a location is named in the check at the end, by the daily look and the list of who sees everything.

| What is found | What is said |
|---|---|
| The mark differs: anyone gained or lost a location, the old permission or Kvell Admin; a location was added, removed or renamed; someone was frozen | "Something changed since you read this. Please look at it again." The page shows it afresh, keeps the answers that still fit, and marks what is new |
| An answer is missing, a super admin or the tick for one included | "Something still needs your answer.", and it is named |
| A difference nobody explained | "Kvell can't explain a difference, so nothing was moved." with a support code |
| The records don't read back exactly as made, or don't fit where they are kept | "Kvell couldn't keep who has access, so nothing was moved." |
| The center is moved over already, or this person may no longer make the move | It is refused, in words |
| Anything else about the center would change | On Cloudflare, every record, every history entry and every other part of the state is compared before and after, inside the save. On Salesforce the switch writes only the objects named below, which a test holds |

What was compared is kept with the move, as ids: `Opens`, and what the account runner answered. The check needs it, since not all of today's answers can be worked out again after the switch. Going on after a stop doesn't: every piece after the switch works from the access records.

## The switch

### Cloudflare

One call, one save in SQLite. The place answers one call at a time, so nothing comes between looking and saving. In one transaction: `access` goes into the state, its first entries into the access record, one line into each location's history, the draft becomes the kept comparison, and older versions are shut out ("Going back to an older version"). If any of it fails, none of it is kept and the center is as it was.
Two calls that come at the same moment can both be answered before the first is written. When that write fails, both are told that nothing was saved.
Owners, boxes and people chosen stay stored as they were. Nothing reads them any more. There is no half finished move on Cloudflare.
The mark is a digest of all that `move` was given and what it answered, but for when it was asked. The digest is waited for, so the yes checks it, and then the door works the same out again inside the switch and stops if it differs by a letter.
The door compares everything else it keeps before and after, and takes the switch back if any of it changed. The access records are read back from SQLite inside the same save, and must be what was written. Whoever has the old permission, never signed in and was brought over is remembered with their name and email in that save too, as if they had signed in.
The kept comparison is ids only: who was to open what, the super admins, how many entries the access record had, and the answers without `Name` and `Titles`, `Zone` only when it was used. Those two are the only answers that are typed. While the move is a draft, erasing anyone's details drops both from it in the same save, since either may hold their name, and the page tells the account runner, who types them again.

### Salesforce

Asking who opens what takes a query a person, and Salesforce allows 100 in a call. Giving 60 departments a new owner and their shares can pass 10,000 rows. So it can't all be one save. It is cut so that **the one save that matters is small, and everything before and after it is safe to stop.**

`Kvell_Move__c` keeps the move: one record, private, named by no permission set, changed only by `KvellMove`, and by `KvellAccessStore` for the copy alone (a trigger, as on the access objects). It holds the stage and since when, the id of the last look or yes, who opened it, the draft, what the last look found, why the last yes stopped, the kept comparison, and the copy of the access records ("The way back in").

1. **Hold.** At the yes, the stage becomes `holding`. Until it ends, three things are refused for everyone: changing who can open a location, adding one, removing one. Planning goes on. The words: "Access is being moved just now. Please try again in a few minutes. Nothing was saved." Those three lock this record first, and read the stage once they have it. So one already under way finishes before the hold begins, and one that waited out the switch finds the center moved and is refused, never going on by the old rules. This is asked only in a center not moved over, where there is such a record; one with none pays one small query on those three, and on a load, which asks whether to offer the page ("The calls the page makes").
   A center found moved then is refused in the hold's own words, and trying again is answered by the new rules.
   **Each yes has an id of its own,** as each look has, kept with the hold, and its job carries it. A second yes is refused while a hold counts: "It's being moved now." Once the hold has run out, a new yes has a new id. An older job that Salesforce runs late finds an id that isn't its own, and ends.
2. **Look again** at what Salesforce shows each person, in a job, 100 people a piece. A few minutes for 300 people.
3. **The switch**, the job's last piece, one save. It locks the move's record and reads again, in one go, all that can be read so: every location, share row, permission set and profile that reads Kvell Center or sees all data, everyone who holds one, frozen account, role, and member of a group a share names. With that and what the job found it works out the move. If the yes is its own, the hold still counts, the mark is right and nothing stops it, it adds the `Kvell_Access__c` record, the first `Kvell_Access_Entry__c` entries and a history line for each location, writes the copy, and sets the stage to `moved`.
   The mark is right when the text of what the job found is, character for character, the one kept when the yes was checked, since the answers can't change under a hold and all the rest follows from the two. The job also takes a digest of all it can read in one go, as it begins and as it ends, and stops as if the mark differed when the two aren't the same.
   Of the answers, the words that were typed (`Name`, `Titles`) aren't kept past the switch: the access records hold them, where an erasure looks.
   The copy is read back with the rest before the switch counts as made.
   The center is moved over when this is saved, and not before. Everyone who should open a location is still shown it by the shares it had, so nobody is shut out in between.
4. **The hourly job** is scheduled straight away, in a save of its own. So first and last days work, and shares are matched, however long the rest takes.
5. **Tidying**, a job, 10 departments a piece, each piece a save of its own. For each department: the queue becomes the owner, the box is ticked, and the shares are matched. If one of its shares can't be saved, that department is put back whole, keeps its owner, and is named.
6. **The old permission** is taken from everyone who holds it by itself and is shown every department they open without it, by a share of their own or by owning it, in a save of its own, as `KvellAccessSets` does for someone removed. It has to go: it still shows its holder every location in Salesforce's own pages, and would go on doing so after they stop being a super admin. Held through a group, it is named for the account runner. Someone who opens a department that step 5 had to leave as it was keeps it, and is named too: without it Salesforce would hide that department from them, and so would Kvell. "Go on" takes it once their share is there.
7. **The full matching** is run once. The stage becomes `done` when it has found every share right and nothing above is left.

**Until its piece has run, a location keeps its owner and its box, whoever saves it.** The trigger built now gives a location to the queue at any save and writes no share, so an owner with no share of their own would be shut out by their own change to its hours. It changes to this: a save keeps the owner and box the location had, and only the tidying and a removal (`KvellAccessDepartments.takeFrom`) hand one to the queue. An owner changed by hand is still put back in the same save, to the one before.

**A move that stops half way**

| Stopped | What is so | How it goes on |
|---|---|---|
| Before the yes | Nothing changed | The page shows the draft as it was left |
| While holding or looking again | Nothing changed. The hold counts for 30 minutes from its start, then for nothing, whatever the record says. A switch whose hold has run out refuses itself | Press yes again |
| In the switch | All or none of it. None: as the row above. All: as the rows below | |
| While scheduling or tidying | **Moved over.** Kvell refuses and opens exactly as it should. Salesforce's own pages may still show some people a location Kvell now refuses them, as they did yesterday | "Go on" on the page, or any super admin's "Put this right" on People and access. Either does all that is left, in order: the schedule, the owners and shares, the old permission. A super admin needs no other right for the last two (step 0), and for the first it is to check. Every piece can be done twice without harm |
| The old permission not yet taken | The same: a wider view in Salesforce's own pages only | The same buttons, once each department its holder opens has their share; but through a group only the account runner can. It is named until it is gone |

People and access says at its top "The move isn't finished in Salesforce", with what is left, until the stage is `done`. The way back in doesn't wait for it, nor does the hourly job once it is scheduled.

**Limits,** estimated for 60 departments and 300 admins: the look a query for each person who can read a location, so 300 in 3 pieces, and more in an org shared with others; the switch about 30 queries and 66 rows; the tidying 6 pieces of up to 3,000 share rows each, a department saved whole or put back by itself; the access records about 85,000 characters of 524,288. That is with a few in charge of each location. **Where every location is open to every admin it is far more,** since each of them is put in charge of each: with 60 such locations, 100 admins make about 375,000 characters, 150 about 560,000 and 300 about 1,116,000. From about 140 the records don't fit, and the move stops with "Kvell couldn't keep who has access, so nothing was moved." Nothing is lost by it, but unless many are left out such a center can't be moved until there is another way to say "everyone". What the look found and the kept comparison are written with one letter for each location of a person, in the order of a list of locations: about 60,000 characters for 300 people, in the same four long texts, the one in place of the other at the switch. Time and memory are to be measured in the rehearsal, the switch's above all, since it works out the whole move.

**A center too large to work out is found before the yes.** Apex can't catch running out of memory or time, so a page or a switch that did would only fail, each time. So after each look a job of its own works out the largest move those facts could make, having first kept that it is trying. It has twice a page's memory and six times its time. If it uses more than two thirds of a page's, or Salesforce ends it, or the answers could come to more than their field holds (131,072 characters), the center is too large: the page says "This center has too many people and locations for Kvell to move, so nothing was moved." and shows no lists, and a yes is refused for it. The switch runs in a job too, so what a page can work out fits it. All of this is an estimate until it is measured.

Only Salesforce saying that the job failed counts as its having ended it. A try that never ran, or was called off, says nothing of the center's size: the page then says no look has finished, and "Look again" tries afresh. `Places` is kept by person, not as it is sent, since it can hold thousands: about 21 characters for each person at a location in place of 77.

**A person with another permission set who opens nothing is left out of `People`,** since in an org shared with others that may be everybody who works there. `Changed` is always null on Salesforce: counting who changed what, over a history of any size, could pass the 50,000 rows a call may read.

### The check

The same page, once the center is moved over. On Salesforce it says when the tidying isn't done, and what is left, and is worth reading again after. Reading it saves nothing. "Go on" does what is left, and the tick about dashboards is kept ("The steps outside the records").

- **Each location:** who the yes said would open it, from the kept comparison, beside who opens it now, by the question. "14 were to open it. 14 do." Anyone in one and not the other is named, with the entry of the access record that changed it. One no entry explains, such as someone since turned off, is named as "Changed outside People and access".
- **The super admins** now, and who the yes named.
- **On Salesforce,** what is left in "The steps outside the records", and whoever Salesforce shows a location that Kvell refuses them.

If something is wrong, it says who can put it right: a super admin, in People and access. The account runner can't from here.

## What people working during it see

| Who | What they see |
|---|---|
| Someone planning | Nothing stops, and what they are typing is safe. A save already on its way ends by today's rules, which let in the same people |
| Someone changing who opens a location, or adding or removing one, on Salesforce | The hold's words, for a few minutes |
| Someone left out | Refused from their next click, with today's words for no access. Within half a minute what is on their screen is said to be no longer available (ACCESS-47) |
| Someone with Setup open | Who can open a location says "That's in People and access now." |
| A super admin | "People and access" in the list of screens from their next load |
| On Salesforce, someone who read a location's settings before its owner was changed | Their next change to those settings is refused once as changed since, in the account runner's name. Reloading is enough |

A quiet hour is still best, and the skill says so.

**History.** Every line stays, old "who can open" lines too. Each location gains one: "Who can open this is in People and access now", by the account runner, in Setup's area. It names nobody. Because it is a line made elsewhere, open screens read again within half a minute.

**Undo.** Changes to schedules, rooms and teachers from before the move can still be undone by whoever made them and still opens the location. The move's own line can't: "Moving to People and access can't be undone. Nothing was undone." An Undo of an old who-can-open change is refused already (access-door.md).

**A location opened from a Kvell file and never changed** can be removed whole today (FILE-10). On Salesforce the change of owner counts as a change, so that ends. The page lists any such location, to remove first if it was only for a look.
On Cloudflare and in the preview nothing of the location changes, and the move's own line in its history doesn't count as one. So it can still be removed whole, by whoever opened the file and still opens the location, and a file still being opened goes on.

## The calls the page makes

Two calls, named and answered as `accessPage` and `changeAccess` are ([access-door.md](access-door.md), "Two new calls"), the same on Cloudflare and Salesforce, so one screen uses either.

| The door | The screens call | |
|---|---|---|
| `movePage()` | `KvellMove.page` | Reads, and saves nothing. A refusal is thrown |
| `changeMove(change)` | `KvellMove.change`, the change as text of JSON | One change. A refusal is answered |

On Cloudflare and in the preview both are answered beside the door, by `core/door/moveDesk.ts`, since what they need isn't the door's: the setting, the draft, the days, and a digest that is waited for. The door has the three things that need its records, alike in `memoryDoor.js` and in Rust: `moveLook` (the facts, and what `move` makes of them), `moveOver` (the switch) and `moveCheck`.
`core/door/host.ts` answers `KvellMove.page` and `KvellMove.change` from the desk where it is given one. Kvell on one computer gives it none, so both refuse everyone there.

Each asks first whether whoever calls may see the page ("Who may start it, and from where"). Both may be waited for, as `file.look` is, since Cloudflare's digest is. Neither is a history entry, and the connector offers neither.
`open` and `takeOver` are not among them, and no screen can reach either. With no move open, both calls refuse everyone, and no load says anything of a move.

**A load** has one field more, `move: true`, for someone who may see the page, before the switch and after it. For anyone else the field isn't there at all, so a load is exactly as before.
It puts the line in Setup, Your Center. It is there for someone who opens no location, who then gets this page by itself, and where there is no location yet, beside the first setup. On Salesforce it is what makes every load in a center not moved over ask one small query; an erasure asks one too ("Names typed in a move not made yet").

### `movePage()`

It always answers `{ ok: true, me, stage, until, zone }`: `until` is the last day of the page, and `zone` the center's, null until it is answered.

| `stage` | What is so | On |
|---|---|---|
| `looking` | Kvell is looking at who opens what, or making the queue | Salesforce |
| `draft` | It can be answered and said yes to. A hold that has run out is this again | Both |
| `holding` | A yes was said, and nothing is moved yet | Salesforce |
| `moved` | Moved over, with tidying left | Salesforce |
| `done` | Moved over, and nothing left | Both |

**While `looking` or `holding`** there is nothing more but `salesforce`, so the screen can ask again every few seconds. It keeps what it last showed.

**In `draft`,** what `move` was given and what it answered, as they are above:

| Field | Holds |
|---|---|
| `locations`, `people`, `shares` | `Locations`, `People` and `Shares` of the facts |
| `answers`, `draft` | The answers as kept, and a number that goes up each time they are |
| `ask`, `opens`, `notOver`, `nobody` | `Ask`, `Opens`, `NotOver`, `Nobody` |
| `center` | `parts`, `users` and `positions` of `Center`, positions without `Holders`: the super admins, the top part's name and the titles as they would be. `opens` says the rest |
| `lookedAt` | When the facts were read. Null when no look has finished, or it found a center too large to work out: then the lists are empty, and `mark` is null |
| `mark` | What a yes sends back |

- On Cloudflare the facts are read at every call. On Salesforce they are those of the last look that finished, kept with the draft.
- The screen marks what is new itself, against the page it held before. One opened afresh has nothing to compare with, and marks nothing.
- A `Why` that is null with nothing left in `ask` is a difference Kvell can't explain. The page says so beside it, and yes can still be pressed: the answer to it has the support code.
- When `move` answers `"unreadable"`, the call fails as any problem does, with a support code.

**In `moved` and `done`,** `locations` and `people` as `{ "Id", "Name" }` and `{ "Id", "Name", "Email" }`, of those named here (`Name` null for a location that is gone, and both null for someone whose name was taken out, with `"Erased": true`), and `check`:

| Field of `check` | Holds |
|---|---|
| `opens` | Each `{ "User", "Location", "After", "Now", "Entry" }`, by location, then person, for everyone the yes said would open it or who opens it now. `After` is the kept comparison's, `Now` the same words for today, each null when they don't. `Entry` is there only when one of the two is null |
| `supers` | `{ "said", "now" }`, the ids of the super admins the yes named, and of those who count now |
| `leftOut` | The ids in `leftOut` who aren't users now and may still be able to sign in: on Salesforce those who still hold Kvell Admin, on Cloudflare all of them |

`Entry` is `{ "At", "By", "What" }` of the newest entry since the move's own that gave or took that person something for that location or a part above it, by any sign-in of theirs, removed them, added or removed that location, or moved a part it is under. When there is none it is null, and is said as "Changed outside People and access". Salesforce looks through the newest 1,500 entries at most.

### `changeMove(change)`

It answers `{ ok: true }`, or `{ ok: false, kind, why, message }`, with `kind` as in `changeAccess`: `refused`, `changed`, or `problem` when there is a support code. After any answer the screen reads the page again.

| `change` | What it does | At which `stage` |
|---|---|---|
| `{ "do": "answer", "answers", "draft" }` | Keeps the answers, all of them, in place of those kept. So one is taken back by leaving it out, and many can be given at once. `draft` is the number the page gave | `draft` |
| `{ "do": "look" }` | "Look again", and "Try again" for the queue. On Salesforce it starts the job, which makes the queue first where it isn't there. On Cloudflare there is nothing to start | `draft`; at `looking` it starts no second one |
| `{ "do": "add", "email" }` | Cloudflare only: adds someone who has never signed in | `draft` |
| `{ "do": "yes", "mark" }` | The yes. On Cloudflare `ok` means the center is moved over. On Salesforce it means only that the hold has begun: the screen says "It's being moved now." until `stage` changes | `draft` |
| `{ "do": "goOn" }` | "Go on": what is left that Kvell can do, in order, if anything is. On Cloudflare nothing ever is | `moved`, `done` |
| `{ "do": "sayLooked" }` | "They say they looked" (dashboards and reports): keeps when, and by whom. Cloudflare has no such step, and keeps nothing | `moved`, `done` |

**Refused,** the first that is so, in this order. Nothing is changed by any of them. "Nothing was saved." is added to the words, or "Nothing was moved." for a yes, unless they say so already.

| `why` | When | `message` |
|---|---|---|
| `notYours` | They may not see the page, whether or not a move is open. `movePage` says it too, with nothing added | There's no move here for you to look at. |
| `unreadable` | The change, or an answer in it, isn't the shape above, or doesn't fit where the draft is kept | That didn't go through. Please reload the page and try again. |
| `moved` | `answer`, `look`, `add` or `yes` once the center is moved over | This center is moved over already. |
| `notMoved` | `goOn` or `sayLooked` before it is | This center isn't moved over yet. |
| `holding` | Any change while a hold counts, a second yes too; and one that finds the move's record held by someone else for 10 seconds | It's being moved now. |
| `notHere` | `add` on Salesforce | People are added in Salesforce, by giving them Kvell Admin. |
| `badEmail` | `add`, and it isn't one full email address | That isn't a full email address. |
| `already` | `add`, and someone has that email | They are in the list already. |
| `notReady` | `yes` on Salesforce while it is `looking`, no look has finished, or the queue isn't ready | Getting Salesforce ready. Please try again in a few minutes. |
| `tooLarge` | `yes` on Salesforce, and the last look found a center too large to work out ("The switch") | This center has too many people and locations for Kvell to move, so nothing was moved. |
| `queueHasPeople` | `yes` on Salesforce, and someone is in the queue | Someone is in the Kvell Departments queue in Salesforce. Take them out first. |
| `shown`, `kind` `changed` | `answer`, and `draft` isn't the number now: another tab kept some. Or `yes`, and the mark differs | Something changed since you read this. Please look at it again. |
| `unanswered` | `yes`, and something is still in `Ask`. The page read again names it | Something still needs your answer. |
| `unexplained`, `kind` `problem` | `yes`, and `Stop` says so | Kvell can't explain a difference, so nothing was moved. For support: K7Q-4MX. |
| `notKept` | `yes`, and the records don't read back or don't fit, or the save fails | Kvell couldn't keep who has access, so nothing was moved. |

Anything else that goes wrong is a `problem` with no `why`, in the words every change has, with its support code.
On Salesforce the yes is checked twice: in the call, against the last look, and then by the job, against what it finds. What the job stops for can't be the call's answer, so the page says it, in `stopped`.

### On one platform only

A field that is there only on its own platform. The screen shows that part only when it is.

**`salesforce`, before the switch:**

- `queue`: `"ready"`, `"making"`, `"failed"` ("Try again") or `"hasPeople"`.
- `stopped`: null, or `{ "at", "why", "message" }` of the last yes that moved nothing: a `why` above and its words, null for a problem, or `ranOut`, "Kvell ran out of time, so nothing was moved. Please press yes again." It stays until the next yes. The facts the job found are then the page's. `tooLarge` is there after a look too, with no yes said, and stays until a look finds otherwise.
- `fromFile`: the ids of the locations opened from a Kvell file and never changed in Kvell since, 20 at most. A change made in Salesforce's own pages isn't looked for, so the page says it and does nothing with it.

**`salesforce`, after it:**

- `running`: whether the tidying is under way. "Go on" is offered when it isn't and something is in `left`.
- `left`: what isn't done, each `{ "What", "Location", "User", "Group" }` with only the fields it needs, in the order it is done: `job` (the hourly one), `location` (its owner or shares), `oldPermission` (`Group`, by name, when it comes through one, which only the account runner can put right), `matching`. Looked up as the page opens. `job` and `oldPermission` can be there at `done` too, when they went wrong since.
- `seesAll`, `seenPast` and `sharesAt`, as `KvellPeople.page` gives them. That page has `left` too, for a super admin, as `moveLeft`.
- `looked`: null, or `{ "at", "by" }`.

**`cloudflare`:**

- Before: `thrownAway`, true when this move took the place of someone else's draft; `typedGone`, true when an erasure took out the names and titles typed here and none has been typed since; and `oldSetting`, false when `KVELL_OVERSEERS` holds something that isn't an email, so nobody has the old permission.
- After: `settings`, which of `KVELL_MOVE` and `KVELL_OVERSEERS` are still there to delete.

The preview answers as Cloudflare does.

## The first entries of the access record

- `moved`: `At`, `By`, `What`, `Parts`, `Users`, `Positions` with holders, `LetIns`, all as saved; and `LeftOut`, each `{ "User", "Parts", "Why" }`: what they opened before and don't after, `Why` as in the comparison. Too long for one entry, it goes on in others of the same kind.
  An entry holds at most 400 things, counting each part, user, position, holder, let-in and location lost, which keeps it well within the 131,072 characters Salesforce has for one. A position, or what someone lost, that goes on in the next entry is named there again. A list with nothing in it isn't there. `LeftOut` has one for each person and `Why`.
- `named`, one for each sign-in that is a first super admin, so two for one person with two: `At`, `By`, `What`, `User`, and `Account`: `"salesforce"` or `"cloudflare"`. It is shown as "Dana Example, the first super admin. Pat Example, who runs the Salesforce account, named them."

`By` is the account runner's sign-in, a user of Kvell or not. On Salesforce the name of one who isn't a user is looked up when the entry is shown. The move's own `named` entries raise no notice, as the move's page has said it all.

The ids of everyone answered "leave out", and of every holder of the old permission who wasn't confirmed and is left with nothing, are also kept with the access records, as `leftOut`. It gives and refuses nothing; it only keeps them from counting as new ("A center with one department and one admin").

## The move goes one way

Once the switch is saved, the center can't go back to today's rules. Something wrong after that is put right by a super admin, who changes who has access in People and access. The page says both at its top and beside the yes.

What guards against a mistake comes before the yes: every difference by name, an answer for everything Kvell can't know, a yes for each super admin, one yes to the whole, and a stop when anything has changed since it was read.

| Wrong after the move | How it is put right |
|---|---|
| Someone was left out who shouldn't be | They are asked for, and a super admin says yes. On Salesforce they need Kvell Admin to be in the list, and most still have it |
| Someone opens a location they shouldn't | A super admin ends it, one press for each let-in or position |
| In charge instead of let in, or the other way round | The right one is asked for and approved, then the wrong one is ended |
| Someone shouldn't be a super admin | They step down, and keep everything else. If they won't, another super admin removes them, and each thing they should have is asked for again. If they are the only one, someone else is made one first |
| A wrong answer about two sign-ins | "One person with two sign-ins" |
| No super admin can sign in | "The way back in" |

**On Salesforce, anyone who was removed needs the account runner before they can be let back in.** A removal takes Kvell Admin from every sign-in of theirs, and only its holders can be asked for. So: remove them; wait until People and access no longer says "Still has Kvell's permission in Salesforce"; the account runner gives Kvell Admin to the sign-in in Setup, Permission Sets; then ask for them. Until it is approved the page says that line again, and "Try again" beside it would take the permission away once more. Ending one let-in or one position, or stepping down, takes no permission set and needs none of this.

**No change there is yet can put right** the time zone, the top part's name or a position's title. The page says so beside each.

## Going back to an older version of Kvell

An older version doesn't know the access records. On Cloudflare it would read the state, leave `access` out and write the state back without it: everyone ever removed could come in again, and nobody would be told. So it is stopped, not only advised against:

- **Cloudflare.** At the switch, `kept.ts` keeps the state under a new name (`state over`), and leaves under the old one (`state`) a text that isn't JSON: "Moved over to People and access. This needs a newer Kvell." An older version fails to read it, answers everyone "Kvell couldn't read what it keeps", and writes nothing. Putting the newer one back is the whole repair. A test runs `kept.ts` and `place.ts`, with the keeper built then, as they were on `main` when this was built, against a moved center: it takes them from git by their commit, so `main` moving on changes nothing. A center kept by an older version opens in this one as it was, and stays not moved over.
  Once two teachers there were joined as one person the state moves once more, to `state joined`, with that text under both older names ([access-one-person.md](access-one-person.md)), so that a version that knows `access` and not that is stopped the same way.
- **Salesforce.** An older version would leave the shares as they last were, so removed people stay out. But first and last days would stop, and nobody could change who opens a location. An older checkout runs its own older `deploy-copy.mjs`, so a check there can't stop it. The stop is in the org:
  - **A kept test,** `KvellStaysMovedTest`, looks at the real org. When the center is moved over, it fails unless the `KvellCenter` trigger, `KvellLocations` and `KvellAccess` there ask `KvellAccessStore` (it reads their text: to check). An older checkout doesn't hold this test and doesn't delete it, so Salesforce runs it with the rest and refuses the deploy.
  - **A second kept test,** `KvellStaysJoinedTest`, does the same for a version that knows People and access but not that one person may have several jobs ([access-one-person.md](access-one-person.md)): once anyone is joined, it fails unless `KvellDoor`, `KvellErase` and `KvellEraseElsewhere` ask `KvellPersonJobs`. It is a test of its own because such a version holds a `KvellStaysMovedTest`, which would take the place of ours.
  - **While nothing is at risk neither refuses.** Each checks itself on made-up texts, never on what an older version holds. What else the change for several jobs leaves in the org beside the version before it (`KvellOnePerson`, `KvellPersonJobs` and `KvellOnePersonTest`) asks nothing which that version lacks, and tests nothing of its `KvellDoor`. Putting that version back hasn't been tried in an org.
  - **The version between the two,** which joins people but doesn't tell one job of another, isn't kept out by either test. Its `KvellPersonJobs` lacks what `KvellElsewhere` and its test ask, so Salesforce should refuse it whole until those two are deleted; put back that way, times stop being marked and told, and what is kept goes stale. Not tried in an org either.
  - **`deploy-copy.mjs`** asks the org too, from this version on, so whoever has it hears why before anything is sent. It asks only when what it is about to send doesn't ask `KvellAccessStore`, or `KvellPersonJobs`, and sends nothing when the org can't be asked.
- **What Kvell can't stop:** the account runner restoring Cloudflare's own copy from before the move (30 days), or an older version sent to Salesforce with its tests turned off or only some run. Both skills say what that would open.
- **A Kvell file** holds no access. Opened after the move it is a new location, open to whoever opened it.

## The way back in

For when no super admin can sign in: they left, or lost their account. Departments go on working; only access can't be changed. It must exist before any center is moved. It names one super admin and does nothing else: it opens no department and removes nobody.

| | Salesforce | Cloudflare |
|---|---|---|
| How | The account runner runs `KvellWayBack.nameSuperAdmin('username');` in the Developer Console, with the Salesforce username of whoever is to be named | They set `KVELL_NEW_SUPER_ADMIN` to today's date, the new one's email, the word `lost`, and the email of every super admin there is: `2027-03-02 riley@example.com lost dana@example.com morgan@example.com` |
| Who may | Someone with Modify All Data and Manage Users, looked up live | Whoever can change the Worker's settings |
| Only when | Every super admin is off. Kvell can see that. One who has gone but still has an account is turned off or frozen in Salesforce first, on purpose | Every email marked as a super admin in the records is listed as lost, when Kvell first sees the setting and again as it takes effect, **and none of them opens Kvell for the 14 days between** |
| When it is done | At once, under the access lock | When the person named next signs in, once the 14 days are over and before 30 are |
| Refused | In words that name who can still sign in | In the Worker's log, naming nobody but saying how many emails are marked as a super admin, and on the page every super admin sees |

**Against misuse**

- No screen, no call and not the connector can reach either. Holding Kvell Admin, being a super admin, or a page that tricks someone into pressing a button is not enough.
- **On Salesforce** it can't push out a super admin who can sign in, or add one beside them.
- **On Cloudflare it waits, because Kvell can't see who can still sign in.** The 14 days run from the moment Kvell first sees the setting, by its own clock, so whoever sets it opens Kvell once straight after. If any super admin opens Kvell in that time, the setting is spent for good and all of them are told: "Someone who runs the Cloudflare account tried to name a new super admin." Kvell keeps only the setting's digest, the id it knows whoever it names by, when it first saw it, and whether it is spent. A super admin away for the whole 14 days could still be pushed out, and the skill says so. Departments go on working meanwhile.
- **Used once.** On Cloudflare Kvell must first see the setting within 7 days of its day, and never before that day. Used, spent or run out, its digest is remembered, so one left behind can't bring back someone since removed.
- **Always seen.** The entry `named` says who was named, when, and from which account. On Salesforce `By` is whoever ran it. On Cloudflare there is no `By`, and it is shown as "Named from the Cloudflare account. Kvell can't tell by whom." People and access shows it at the top to every super admin until one of them presses "Seen", which is kept in the record too. Whoever was named, or ran it, can't press it while there is another super admin whom none of it is about, one who is turned off or frozen included. If those have gone, they remove them first, which is in the record as well. When every super admin is one it is about, any of them can press it.
- The lost super admins stay in the records. The new one removes them, one press each, and is warned of being the only one left. On Cloudflare they can decide nothing for themselves until that is done, since Kvell can't see that the others are gone. On Salesforce it can, so they decide alone at once, marked as such.
- Someone removed before can be named. They come back as the same person, with none of what they had.
- The account runner could always change the code or the data. This doesn't widen that. It gives it a proper door with a record (ACCESS-66).

**When the access records themselves are lost or can't be read,** on Salesforce, everyone is refused everything and no change can be made. For that:

- **A copy is saved with every save of the access records,** the switch's and an erasure's too: the same text, beside the move's record, with the place of the newest entry. So the copy is never behind, and nothing has to be worked out again. It costs one more row a save.
- `KvellWayBack.putBack('username');` puts the copy back, only when the records are missing or can't be read. What was taken away stays away, and an erased name stays out, with the one thing left that "As it is built" says.
- If then no super admin can sign in, it makes the one named, by the same rule as above. It adds an entry, `putBack`.
- **If the copy isn't at the newest entry,** someone changed the data past Kvell. Then everyone in it is put back as removed, with no holder, let-in or request, and every location without a part gets one. The one named is the super admin, and everyone else is asked for again. Slow, but it opens nothing to anyone. With no copy that can be read, `putBack` refuses, and a builder has to help.

On Cloudflare the access records are kept in the same save as everything else. If they can't be read, nothing can, and that is Cloudflare's own restore, as today.

**As it is built** (4 of "The pull requests"). It is in `KvellWayBack` and `KvellAccessStore` on Salesforce, and in `cloudflare/wayBack.ts` on Cloudflare. Only whoever runs the account can use either: on Salesforce that is looked up before anything is read, and on Cloudflare it takes the Worker's settings. What naming someone does to the records is one function in the three languages, `nameSuper` ([access-changes.md](access-changes.md), "The way back in"), held to one table. These were left open above, or it was wrong on them, and were settled as it was built, and gone over since by independent reviews of the code. On Salesforce its Apex had two compile errors in a test, since fixed:

- **On both**
  - `named` is also what the move writes for its first super admins. The way back's has `"WayBack": true` too, and only those are pointed out.
  - Super admins see it at the top until one of them says they have seen it: the change `seen`, which must name the newest there is, so what came since is never put away unseen. It is refused to whoever any of it is about, by any sign-in of theirs, while there is a super admin none of it is about (`aboutYou`; [access-changes.md](access-changes.md), "The way back in"). The page offers "Seen" only to someone the door wouldn't refuse, as far as the entries it holds say, and tells anyone else that another super admin has to.
- **On Salesforce**
  - Whoever is named must have a Salesforce account that can use Kvell already: active, not frozen, with Kvell Admin. Otherwise the center would be left with a super admin who can't sign in.
  - "Can't be read" means what refuses everyone: no record, text that isn't one JSON object, a list that is no list, or a time zone Salesforce doesn't know.
  - `putBack` asks for a username that could be named even when nobody has to be, so nothing is half done. When nobody was named it says so.
  - With the record and every entry gone, the copy alone still says that the center was moved over. It is then behind, and opens nothing.
  - "An erased name stays out" holds of the copy by itself too. An erasure writes the copy again whether or not the records held the name, and takes the name out of a copy that is all there is left. Every copy put back gets its titles and names of parts from the entries that hold them, which every erasure rewrites: an erasure adds no entry, so one that isn't behind by its place may be from before it too. In a copy that was behind, whoever ever had their name taken out has it out again, by every sign-in of theirs it holds: the entry `erasedName` says the person too, for a copy from before the sign-in it names. One thing is left: an older copy put there by a data tool after an erasure, when no entry holds that title any more, brings the title as it was. So does all other data restored that way.
  - A copy that was behind says so in its entry, `"Behind": true`. The move's page gives that as the reason why someone opens a location no more.
  - Putting back asks for every department's shares to be matched, as a job. Naming someone doesn't, since it opens nothing.
  - The copy is in the move's own record, five fields of it. A center that has none (only a test's, made without the move) gets one that holds the copy alone. The access records are always locked first and this record second, so two saves can't wait on each other.
- **On Cloudflare**
  - A super admin opening Kvell counts by any sign-in of that person, marked or not, but not by the one the setting names: they are there to be named. That is whoever the setting that waits names, or one that begins to wait just then. Another text in its place hides nobody.
  - It counts whether or not the setting is still there. Taking the setting out and putting it back doesn't start the 14 days again, and a super admin who opens Kvell while it is out still ends it.
  - Whoever is lost is listed, after `lost` in small letters, by every email that is marked as a super admin and isn't removed. The number in the log counts those emails, not people. Another email of theirs that isn't marked needn't be listed, since nobody may remember it, though opening Kvell by it ends the setting. The one named can't be among the lost. A list that leaves one out ends the setting, since it was shown to be wrong.
  - A setting changed while it waits is a new one, with 14 days of its own, and the old one is spent. That is so only once the new one can be used. Until then (no setting at all, not due yet, over 7 days old, or used or ended before) it is as if the setting was taken out: the old one goes on waiting, names nobody meanwhile, and takes effect if it is put back.
  - However it ends but by being used, once Kvell has taken it up, the record gains an entry `triedToName`, which every super admin is shown. One that is no setting at all, isn't due yet, or is over 7 days old, changes nothing and is only said in the log.
  - When a super admin's opening Kvell can't be written down, they are told so and asked to try again, rather than let past as if they hadn't.
  - A place that holds nothing about it, with no such setting, keeps nothing for it and reads nothing more than one small key.

## The steps outside the records, on Salesforce

| Step | Who does it | How it is checked |
|---|---|---|
| The empty queue, `Kvell_Departments` | The package, or the job `KvellMove.open` starts | The move won't go on unless the queue is there, may own a location and has nobody in it. Someone put in it later is found by the daily look |
| Every department owned by the queue | The tidying | None has another owner. Looked up as the page opens |
| The hourly job | The first step after the switch, with `System.schedule`, as the account runner | It is there, and "last found all right" is under 3 hours old. The skill comes back after more than 3 hours to see that it ran by itself: sooner, the tidying's own matching still counts |
| Who the job runs as | It stops if that person's account is turned off (to check). So the move is best made from an account that stays, and the skill says so | People and access says when it is over 3 hours old. "Put this right" then schedules it again, as the super admin who presses it (to check that they may) |
| The old permission taken | The tidying; from a group, the account runner | Nobody holds `Kvell_Overseer`, directly or through a group |
| Kvell Admin of someone left out | The account runner, if they no longer need it | Named on the page. Kvell refuses them either way |
| The role hierarchy | The account runner, after the switch: Setup, Sharing Settings, Edit, Kvell Center, untick "Grant Access Using Hierarchies", Save | The next daily look names nobody reached through a role. Done before the switch, it would change who opens what today, and the move would stop to say so |
| View All Data, Modify All Data | The account runner decides. Kvell can't | Named on People and access |
| Dashboards that run as one chosen person, and reports sent by email | The account runner, by hand. The skill gives the query that lists dashboards by the person they run as (to check), and says where report subscriptions are | They say they looked, and that is kept in the move. Kvell can't check it, and says that |
| Mail to Kvell's address | Nothing to do: whoever forwards is asked about, not the account it runs as | One forward is sent in the rehearsal |

**On Cloudflare:** once the center is moved over, delete `KVELL_MOVE` and `KVELL_OVERSEERS` (the page says so while either is there). `KVELL_OVERSEERS` has to stay until then, since today's rules read it. After the switch nothing does. Access's own list of who may sign in stays the account runner's: someone left out should be taken off it too.

## A center with one department and one admin

It can be moved, or left. Nothing needs it to move until it gets a second department or a second admin. Moved, it has one top part, one department, one person who is the super admin and in charge of the whole center.

The agreed picture has no People and access there, and today's door would put it in the list of screens. So a load answers a fourth value, `peopleAndAccess: "one"`, and the list of screens leaves it out, when all of these are so:

- one department, and one person among the users who count, who is a super admin;
- no request waiting;
- nobody new who could sign in. Those in `leftOut`, and the account Kvell's mail runs as, don't count: otherwise a visitor from last year would keep the page there for good;
- nothing only that page can say: the move isn't finished, the hourly job is late, Salesforce still gives someone removed Kvell's own permission or a share, or someone was named from the account and "Seen" isn't pressed.

Finding who is new and what waits to be seen costs Salesforce five queries, asked only when there is one user, and seven more only where someone was removed. The door still answers `accessPage` and `changeAccess` as ever. When any of these stops being so, the next load says `"all"`. A second person gets in by the one line in Setup ("For the owner").

## Erasing under the new right

Erasing is about a job's record today (a teacher), and about a sign-in for access. Until step 3 gives a person one record, **Kvell can't know that the two are the same human, and never guesses.** So they are two acts, each all or nothing.

### 1. A person's details (HIST-25 to HIST-35), by a super admin

What goes and what stays is as now. Three things change.

**Finding them in a department the super admin doesn't open.** A new call, `findToErase(name)`, for super admins alone, on the access page:

- It takes the whole name, matched as the typed name is at an erasure now. Part of a name finds nobody, so it is no list of who works there.
- It answers `{ id, name }`, and never which department, whether they are active, or anything else.
- When two or more have that name it says only that. The super admin then types the person's ID number too, and Kvell says whether it matches one of them. Without the number, someone who opens that department has to help.
- It also answers `now`, the moment it was read. The erasure sends that back as `seen`, and says `"elsewhere": true` in place of a location, which the door finds from the person. If the person's own record changed since: "Something about this person changed since you looked. Please find them again. Nothing was erased."
- An erasure there asks everything an erasure asks now, but every other reason it can't go on is one sentence, since each would tell something of the schedule: "This person can't be erased yet. Their department has to make them inactive and clear what is still planned. Nothing was erased."
- **On Salesforce** today's erasure reads the person, and what is planned, as whoever is signed in, and adds the history line as them. A super admin who opens nothing there would find nobody. So a new small class, `KvellEraseElsewhere`, asks the question's `erase` first, before anything is read. Then it finds the person, and does those reads and that line, in system mode. `KvellDoor` goes to it before it looks for a location, and only for `elsewhere`. A location they open still goes the way it does now.
- The answer names no room, program or age group. It says "Their name is still in the name of a room, program or age group. Someone who opens that department can rename it."
- The line in that department's history is as now, by the super admin.

In a department they open, everything is as now.

**Names typed in a move not made yet.** The draft holds a center's name and titles, as typed, and a draft that ran out keeps them. So an erasure locks the move's record before anything else, and takes the names out of those two answers in its own save. The draft's number goes up, so a page open elsewhere can't send them back. During a hold it is not refused: it changes no answer about who opens what, and the switch then writes what the erasure left. If the switch has the record just then, or moved the center over while the erasure waited, it is refused: "Access is being moved just now. Please try again in a few minutes. Nothing was erased." That is Salesforce. On Cloudflare and in the preview an erasure while the move is a draft drops the typed name and titles whole, in the same save. Only the name of a center with several locations is asked again, so the page is told (`typedGone`) and says so until a name or a title is typed again, whatever else is answered, and even where one typed before the page knew is sent again by itself: a title left alone goes back to the words filled in.

**Titles, and names kept in the access record.** A name can be in a position's `Title` or a part's `Name`, and in the entries that copied them: `addedPosition`, `removedPart`, `moved`. In the same save, the erasure replaces the names it looks for (HIST-30) in those fields alone, with "Former teacher". It takes the access lock first, as every save that needs it does.
This is the one time an entry is changed: a new way in to `KvellAccessStore` and `kept.ts` that can write only those two fields, and only from an erasure. Everything else in an entry is an id, a date or one of Kvell's own words.

**Titles from now on.** Adding a position, in the move too, refuses a title that holds the full name of anyone on the page: "A title is what the position is called, not who holds it." Only names of two words or more are looked for, as HIST-30 does. So it can't catch a first name alone.
On Cloudflare every name is one word made from the email, and "Admin" for some, so nothing is refused there. The page says beside the field: "Don't put anyone's name in a title."

### 2. A sign-in's name, on People and access

For someone who has been **removed**, a super admin can press "Take their name out". It is a new change, `{ "do": "eraseName", "user" }`:

- Checks: the question's `erase` (`notAllowed`); `user` is someone removed (`gone`); their name isn't out already (`already`).
- Every entry in `users` with that `Person` gains `"Erased": true`. `Id`, `Person`, `Super` and `Removed` stay, so the wall holds and they still count as one person.
- The access record gains `erasedName` with the `User` and the `Person`. From then on every line, old ones too, says "an erased person". The lines hold only ids, so none is rewritten.
- Several are told apart by the day they were removed ("an erased person, removed Jan 4, 2027"), and by a number when that is the same.
- **Cloudflare:** the place forgets the name and email it remembered. **Salesforce:** the account, with its name, is the center's own. Kvell stops showing it.
- **Coming back.** To be let in again they must be able to sign in first: on Salesforce with Kvell Admin given again, on Cloudflare by signing in, when they are refused and their name is remembered afresh. It then shows in one place only, the list to ask from, as "removed Jan 4, 2027, name taken out". Every other line still says "an erased person". Whoever decides is told that a yes brings the name back on the old lines too; `Erased` goes with that yes, and they are the same person as before.
  If they aren't let in, a super admin can take the name out again.

After the first act Kvell offers the second when someone removed has exactly the same name: "Someone with this name was removed from Kvell. If it is the same person, take their name out there too." It is said to super admins only.

**What stays, and is said in the warning:** who made each past change in a department's history (HIST-27 keeps a change's maker); the account in Salesforce; Cloudflare's own copies for up to 30 days; the emails in Cloudflare's settings; and Kvell files already saved.

## Which statements come into force, and when

They came into force with the last pull request below, the one from which a center can be moved. The tests that prove each one name its ID, and `scripts/protocol.test.js` fails for any without. They hold in a center moved over; until then ACCESS-42 to 53 do.

| Statements | |
|---|---|
| ACCESS-54 to 60, 62 to 68, 70 | In force as they were written; ACCESS-62 says beside it when the first super admin is named |
| ACCESS-71 | In force too. It was built with the question and this table had left it out |
| ACCESS-69 | In force, reworded: in a center moved over there is no "open to every admin". One not moved goes on by ACCESS-44 when it adds a location |
| ACCESS-61 | Split. "Takes away no history, ends no job, erases nobody" is in force. "Is told that they still have a job" is ACCESS-72, planned until step 3, which is when Kvell can know it |

ACCESS-42 to 48 and 52, CLOUD-4 and CLOUD-8 now say "in a center not moved over", and HIST-25 names the super admin beside today's words. The new ones:

- **ACCESS-73:** a center is moved over only by whoever runs its account, opened from the account and confirmed on the page that names every difference; never by an update, a file or a setting alone.
- **ACCESS-74:** a move is refused when anything differs from what was confirmed, or any difference isn't explained.
- **ACCESS-75:** the switch is all or nothing, and a move stopped at any point opens no location to anyone it wasn't confirmed for.
- **ACCESS-76:** a version of Kvell that doesn't know the access records doesn't answer for a center moved over (Cloudflare), and a deploy of one that runs the org's tests is refused (Salesforce).
- **ACCESS-77:** the way back in names a super admin only when none can sign in (Salesforce), or none has opened Kvell for 14 days since it was asked for (Cloudflare); only once; and is shown to every super admin.

## Rehearsing it

Made-up copies, one for each kind of center. Every name is invented.

| | The copy | What it has to show |
|---|---|---|
| 1 | One location, one admin; on Cloudflare two past visitors, on Salesforce the mail account with Kvell Admin | Nothing new on any screen, but while a notice waits |
| 2 | One location, four admins, nobody with the old permission | A super admin is named; nobody's locations change |
| 3 | Five locations, some open and some kept to people chosen, two with the old permission | The ordinary move |
| 4 | An owner who left, someone chosen who left, a location nobody opens; on Cloudflare, an owner with no name | Every one is named, and none of them stops the move |
| 5 | One person with two sign-ins, both with the old permission | One super admin, and the tick |
| 6 | Two people with one name | Asked, and kept as two |
| 7 | Salesforce: opened by a role above, by a share by hand, and read only | Each must be answered |
| 8 | Salesforce: the mail account and the builder hold the old permission | Neither becomes a super admin unasked. With both unticked, one of the real admins can be named, and the move goes through |
| 9 | Cloudflare: twelve remembered, four since shut out, two who never came | Nobody is brought over without a yes |
| 10 | 60 departments, 300 admins | Limits and time |
| 11 | Salesforce: three people with a copied permission set, and a location shared by hand with a group | All three named and answered; the share listed |

**For each copy:**

1. Load every location as every person, before and after. The records must be the same, list by list and field by field, but for what a load says of access itself (`canErase`, `limited`, `peopleAndAccess`), the owner and box on Salesforce, and each location's one new line of history.
2. Try each person at each location with a load, a save, a message, the history and a Kvell file. Someone refused before is refused after.
3. Stop it at every step and go on, once as the account runner and once as a super admin. After each stop, check who opens what. Between the switch and a location's piece, save its settings as its owner, who has no share: they still open it.
   Press yes twice; let a hold run out and let the first job run late; have a second person open it while it is a draft, holding and tidying.
4. Change one fact between the look and the yes, each kind in turn. It must stop every time. Then change only a schedule, and let someone new open Kvell who was already on the list: it must not stop.
5. After the move, let someone new arrive: they open nothing. On Cloudflare, put back a `KVELL_MOVE` already used, and it opens nothing; delete `KVELL_OVERSEERS`, and nothing changes. Then, as a super admin, put right one of each wrong answer in "The move goes one way", both kinds about two sign-ins included, and put someone in charge of a location where nobody was. Look at the check before and after.
6. Put the older version over it, from the older checkout and by its own skill.
7. Lose every super admin, and come back in. Try it while one can still sign in, and be refused. On Cloudflare, have one open Kvell on the 13th day. Then lose the records, and put them back.

**Where.** Copies 1 to 6 and 9 run in the shared table and the tests, in Rust and in `memoryDoor.js`, and 9 once more in Cloudflare's local tool on this Mac. Random made-up centers are moved too, and compared against a slow, obvious version, as the question was.
On Salesforce the tests cover each piece, and a dry run saves nothing. **A dry run can't show** a job started in one save and finished in another, the hourly job running by itself, frozen accounts and roles of people really signed in, or the time a real change of owner takes. Nor can it show an older version being refused. That needs one real move of a made-up center in a real org ("For the owner"), sent from the last pull request's branch before it is merged.

### What the rehearsal showed

**On Cloudflare, on this Mac, 2026-12-24,** by whoever built 7, so not yet "by someone who didn't write it". Kvell ran in Cloudflare's own local tool (wrangler 4.173.1), which signs in one made-up person at a time and sends nothing anywhere.
The steps were those of [move-over-cloudflare](../../cloudflare/skills/move-over-cloudflare/SKILL.md), in its order. The center was made up: Maple, open to every admin, and Oak, kept to people chosen; Dana with the old permission, Pat running the account, Sam, Riley, and Gus, who no longer works there.

| Tried | What happened |
|---|---|
| `KVELL_MOVE` holding `everyone`, a domain, two emails, or a day still to come | No move opened, and the log said why |
| Dana and Sam with Pat's move open | Neither was told of it, and both calls refused them |
| Pat's page | Six questions to begin with, more as they were answered. Kai was added by email and brought over |
| Someone else chosen at Oak between the look and the yes | "Something changed since you read this. Please look at it again. Nothing was moved.", with what was new marked. The answers stayed |
| The yes | Moved. "5 were to open it. 5 do." and "3 were to open it. 3 do." |
| Each person after it, one by one | Everyone kept opened just what they did, Kai too. Gus, and someone new, opened nothing |
| The used `KVELL_MOVE` put back, and Gus named in `KVELL_OVERSEERS` | Neither did anything |
| Both settings deleted | Nobody's access changed, Pat's page stayed, and nothing was left to do on it |
| A schedule changed after the move, and undone | Both saved |
| `KVELL_NEW_SUPER_ADMIN` set, then Dana opened Kvell | It waited; then it was over for good, and Dana's page says someone tried |
| The same with a super admin missing from the list, and in a center not moved over | It named nobody, and the log said why |

The preview's `?center=move-door` was moved the same way, from the line in Setup to "This center is moved over."
The skill gained one thing from it: a center still in its first setup shows "Move to People and access" at the top, as it has no Setup yet.

**In the tests, not by hand:** copies 1 to 6 and 9 on Cloudflare and in the preview's door, random centers against the slow version, a write made to fail at every point, an older Kvell put over a moved center, the whole way back in with its 14 days, and every shared case answered and kept the same in a center not moved over, with a move open for someone else as with none. No Kvell file was saved before this move (the skill's step 2).

**Not rehearsed:**

- **Salesforce, all of it.** [move-over](../../salesforce/skills/move-over/SKILL.md) has been followed by nobody. No org was used for it, and what ran in one before were check-only runs.
- **A real Cloudflare account:** Access signing people in, the settings sent and deleted by the skill's own commands, its log read from there, and a newer or older Kvell put over a moved center there.
- **On Salesforce, in that rehearsal, who runs the account:** someone whose permission set with the two rights has run out, someone whose set needs a session to be activated, one with both rights through a permission set group, and one whose group mutes one of them. No test makes these. Each must be let in or refused as Salesforce itself would.
- **Real days passing** on Cloudflare: the 14 days of a move, and of the way back in, were seen only with a test's clock.
- **The skills followed by someone who didn't write them,** which the table below asks for.

## The pull requests

Each goes into `departments`, with GitHub's checks and a security review. Those that touch Salesforce need the dry run. Until the last one, opening a move was refused outside a test, by a flag only a test could set. 7 took it away.

| | What | Proved by | Anyone sees a change? |
|---|---|---|---|
| 1 | **Working out the move.** `move(facts, answers, now)`: the shapes in "What the move is given, and what it answers", exactly. No reads and no saves. The mark isn't in it: 2 and 3 each make their own. In Rust (`core/engine/access`), TypeScript (`core/door/moveAccess.ts`) and Apex (`KvellMayMove`), with one table, `KvellAccessMoveCases.json` | Every row of the tables above as a case, most of them stops; the three alike; random centers in which each difference is explained or stops the move | No |
| 2 | **The switch on Cloudflare and in the preview.** The draft, the look, the mark, the switch, the two calls and a load's `move`, the history line and its Undo; `kept.ts`'s new name for the state; `KVELL_MOVE` | Copies 1 to 6 and 9; two looks with nothing changed have one mark; a setting already used opens nothing, and the check still opens; a write made to fail at every point; `main`'s own `kept.ts` and `place.ts` refused by a moved center; an old state opened by this version stays not moved | No |
| 3 | **The switch on Salesforce.** `Kvell_Move__c` and its trigger, `KvellMove`, the look, the mark, the hold, the switch, the two calls and a load's `move`, the hourly job, the tidying, the trigger's change, the old permission, the kept test and `deploy-copy.mjs` | Copies 1 to 8, 10 and 11 in tests; two looks with nothing changed have one mark; an owner with no share saving before the tidying; each piece run twice; each stop in the table; the three held changes refused, then let go after 30 minutes; the number of queries in a center not moved over raised by exactly the one, on a load and the three held changes, and by none elsewhere | No |
| 4 | **The way back in**, on both, and the copy | Refused for everyone it should be; refused while one super admin can sign in, or opens Kvell while it waits; used once; the copy the same as the records after every change; one that is behind opens nothing | No |
| 5 | **Erasing.** `findToErase`, erasing where they don't open, titles and names in the access record, `eraseName`, the check on titles | A17 with someone refused at each step; someone erased let back in, on each platform; nothing but a name in any answer; two of one name; the seeded erasure check widened to titles and entries | No |
| 6 | **The page**, before the yes and for the check, that the move goes one way, the words for the new entries, and the one-admin center. **The owner sees a picture of the page first** | Screen pictures, keyboard and screen reader checks; every "must be answered" holds the button off; a stop and a "Go on" | Only in the preview's made-up centers |
| 7 | **Ready.** The flag taken away, statements in force, the skills (a new `move-over` for Salesforce and one for Cloudflare, and `deploy-to-org`, `private-locations`, `put-kvell-on-cloudflare` and `move-kvell` brought up to date), and the written result of the rehearsal | `protocol.test.js`; the rehearsal followed from the skill alone by someone who didn't write it; every center not moved over the same as before in every shared case | Not until a center is moved |

**6 is built**, still to be reviewed and seen as pictures from GitHub's machine. Its Apex has never been compiled. The page is `kvellMove`, its words `kvellMoveWords`, its calls `kvellMoveDesk`; what is true of one platform is in each part's `kvellPart` (`move`). It opens from a line in Setup, Your Center, that is there only on a load's `move: true`. The whole center's position is always made, so its title is always asked for, with a line saying so where nobody would hold it. The preview plays it at `?center=move`, `move-ready`, `move-ordinary`, `move-done`, `move-door` and `one-admin` (`core/preview/centers/move.js`). With 4 it has the notice of what was done from the account, its "Seen" button and the words for those entries (`?center=access-named`, and `access-named-riley` for one it is about), and `"one"` looks for what waits to be seen.

**5 went first, and is built.** It needed only what was built before it. It leaves out the entries that belong to the move (`moved`, `named`), since nothing writes them yet. Of those only `moved` holds names and titles, so 2 and 3, which write it, each add it to what an erasure looks through. The copy an erasure saves came with 4.
The check that a title holds nobody's full name is one in each language, by the matching an erasure uses (HIST-30), and both adding a position and the move ask it: `holds_full_name` in `core/engine/access/src/names.rs`, `namesSomeone` in `core/door/wholeName.ts`, and `KvellErase.namesSomeone`.
Bringing the matching together also changed what erasing finds with the keeper in Rust, which Cloudflare runs: it now matches ten letters that have a second small form (the micro sign with the Greek mu, U+00B5, and nine Cyrillic ones, U+1C80 to U+1C88) with their usual small letters and capitals, as `memoryDoor.js` and `KvellErase` already did. A shared case of each door table holds it.

**3 is built. Its Apex compiled and ran once on Salesforce, as a check-only run with failures only in tests, since fixed.** Its Apex tests play copies 1 to 8, 10 and 11, copy 10 as made-up facts and not real accounts, and do each job in turn within one test, since a test may have Salesforce run only one. So a job started from a job, the hourly job by itself, the lock two people wait for, and a save of a queue, a schedule or a permission set beside Kvell's records are still to be seen. To check besides: that a super admin may schedule the hourly job, that whoever runs the account can ask `UserRecordAccess` about others, and that a test reads the text of Apex.

**4 is built. Its Apex had two compile errors in a test, since fixed.** The Cloudflare half ran in the tests of `cloudflare/wayBack.test.mjs`. On Salesforce, `KvellAccessDoorCasesTest` compares the copy with the records after every shared case, `KvellMoveSwitchTest` after the switch, `KvellAccessStoreTest` after names are taken out and after a save that fails, and `KvellWayBackTest` has the way back itself. Not to be seen in a test: two people at once, one of them waiting for the copy's record; and how much memory and time the second long row costs a large center, which the dry run has to measure.

1 came next, and then 2 and 3 side by side, and then 4 and 6 side by side, all built. 7 needed them all.

**7 is built, but for its rehearsal on Salesforce.** The flag is gone from `KvellMove`, `KvellWayBack` and `cloudflare/place.ts`. What decides now is only what "Who may start it" and "The way back in" say, and tests hold that nobody else is shown or can call either. Its Apex hasn't been compiled. Whether 7 may be merged before a made-up center has been moved for real on Salesforce is the owner's to say: from then on a Salesforce center could be moved, though its skill says not to.

After 7 there are two separate yeses, both the owner's: bringing `departments` into `main`, and the first real center.

## What this changes in the other pages

Changed in the pull request that builds each.

- **access-question.md:** nothing.
- **access-changes.md:** the changes `eraseName` and `seen` (a super admin has looked at who was named from the account; it gives and takes nothing); `Erased` on a user, gone when they are let back in; `leftOut`, kept as it is; a reason for a title that holds a name; the entries `moved`, `named`, `seen`, `putBack`, `triedToName`, `erasedName`; and "what was in the record is unchanged" gains the erasure's two fields.
- **access-door.md:** "No call puts it there, and none takes it away" becomes: only the move puts it there, and nothing takes it away. `peopleAndAccess` gains `"one"`. The call `findToErase`, and an erasure `elsewhere`. The calls `movePage` and `changeMove`, and a load's `move`. The access page's `toSee`, and what a door does for the way back in, which no call reaches. On Cloudflare a name taken out is remembered again only by a new sign-in. The state's new name. What it left to settle about one department and one admin is settled here.
- **access-salesforce.md:** the store's one way to make the record; `finish` goes on with everything the move left; `KvellMove.page` and `KvellMove.change` among the calls, with `KvellMove` in `Kvell_Admin`'s class access; the trigger keeps an owner until the tidying; two entry fields can be rewritten by an erasure; a copy saved with every save; `Kvell_Move__c` on the list of objects no permission set names.
  "Reads past the person" gains `KvellMove` (who opens each location today, for the account runner alone) and `KvellEraseElsewhere` (one person by whole name, for a super admin alone, answering only an id and a name).
- **The agreed architecture, section 9,** says that after the move Cloudflare's old email setting is "only the way back in if all are lost". Here it isn't: the way back has a setting of its own, `KVELL_NEW_SUPER_ADMIN`. The old one, left as it was, would go on naming whoever it named years ago, with no day, no wait and no single use. Section 9 is kept outside this repository, so it wasn't changed with 4: it is still to be done, by whoever keeps it.

**Not in this piece,** and to know about: no change yet adds a division, renames a position or the top part, changes the time zone, or says two sign-ins are or aren't one person. A center moved now is a flat tree until a division can be added. That is needed before a center with real divisions uses it, not before the move.
Nor does any screen add a position, though the door can. Every location moved has one. A location added later has none, so nobody can be put in charge of it alone until a screen can add one. Until then whoever is in charge of the whole center asks for others there, or a super admin where nobody is.

## For the owner

**Settled (D315):**

- **In a center with one admin,** Setup, Your Center has one quiet line, "Let someone else use Kvell". It opens People and access.
- **Where a location is open to every admin today,** all of those admins become in charge of it. The account runner can change any of them before saying yes.

**Still open. Where may one made-up center be moved for real on Salesforce?** A dry run can't show the parts that run by themselves, such as the hourly job. Nothing from this work goes live in Salesforce without your word. All of these use made-up people only.

- **A. In a separate free Salesforce org, made for this.** You would sign up for it and accept Salesforce's terms. Nothing has to be put back, today's work isn't held up, and it stays moved, so the job can be watched for longer. *My pick.*
- **B. On Kvell's own org.** Nothing to sign up for. But that org gets every change merged to `main`, and I expect those deploys to fail while the new version is on it (not tried). So they stop until it is cleaned out. Kvell has no way to do that: a builder would delete the new version and its access records from the org, and give the made-up locations their owners back, by hand. Nobody has tried it, so I can't say how long it takes. A deploy from `main` has to pass before it counts as finished.
- **C. Not yet.** Dry runs only, and only Cloudflare centers can be moved. I would not move a real Salesforce center before A or B is done.
