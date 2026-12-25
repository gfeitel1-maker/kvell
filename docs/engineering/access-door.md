# Access at the door

How Kvell's doors use [the access question](access-question.md) and [changes to access](access-changes.md) (ACCESS-54 to ACCESS-71). Those two pages decide who may and what a
change does; this one says what a door reads, saves, answers and refuses around them. It is for the Rust door and `memoryDoor.js`; Salesforce's follows.
**No center has been moved over yet.** One is moved only by whoever runs its account ([access-move.md](access-move.md)); until then nothing here changes for anyone there.

## Moved over or not

A door's saved state may hold `access`: the center's access records. **A door whose state has no `access` works exactly as today**, in every answer and everything it keeps. A door whose state has it, whatever it
holds, null too, is moved over: one that can't be read opens nothing. Only the move puts it there ([access-move.md](access-move.md)), which only whoever runs the account can open, and nothing takes it away. A Kvell file, `load`, a history entry and an Undo never hold any of it,
and it is never one of `records`' lists, which `load` and a Kvell file read whole.

`access` holds `parts`, `users`, `positions`, `letIns`, `requests`, `record`, and `zone`, the time zone whose day is "today" for access. A `zone` that isn't text, is empty or is unknown gives no day, so every answer is a no: never this
computer's own zone, nor UTC. The day is worked out from the door's clock, which every call first moves up to the real one, as `load` does (`tick(0)`): some calls don't today, and would answer for a day that is over.
A department's part has its location's `Id`, and its name is the location's; any other part has a `Name`. Users' names are the door's `users`, as now; taking someone's name out takes them out of it, and out of `emails`. A user who isn't in `left` can sign in; one in `left` is turned off,
and asking anything, by any call, is someone who isn't a user who counts, before anything else is looked at. `left` is what the door was opened with. Cloudflare gives none, so there nobody is ever turned off: only removing them in Kvell keeps someone out.
`known` is everyone in the door's `users` who isn't turned off.

Whenever the question or a change is asked, the door hands over the records as `access-changes.md` says under "What a door must do": those turned off as removed, but for a `remove` or an `eraseName` the person it is about as
stored; and it puts back only their `Removed` before saving, left out again when it was missing. It makes `now.id` as it makes a record's, `new-` and the next number, passing over any that is an `Id` or a `Person` in `access`.

## What today's calls do, once moved over

- **Who opens a location** is the question's `open` for its part, and nothing else: not `Only_People_Chosen__c`, the owner, the people chosen or `overseers`. Every call that asks today who opens a location asks this, reads and
  writes alike, at the moment it answers; a location with no part opens to nobody. `load`'s `limited` stays as stored. A record whose location can't be found opens to nobody, unless there is only one location, whose it is.
- **Someone who opens none** is told what they are told today (ACCESS-47), and `load` gives them every list empty: with one location, today it gives them all of it. The history gives them nothing either, an entry with no location included.
  Someone who isn't a user who counts is told the same where there is no location at all (`noneToOpen` is true), in place of being asked to set one up.
- **Calls that ask nobody today** ask too:
  - `send`, before anything else it checks: when it is given no ids, or any id that isn't a message at a location they open, there or not, "Nothing was sent: some of those messages are no longer available. Please reload the page."
  - `file.look` with a `since`, which then takes `by`: no entries for a location they don't open. Without a `since` it only gives the time, and asks nobody, as today.
  - `file.soFar`: null when they don't open the file's location.
  - The teacher form has no user, and stays as it is (ACCESS-67).
- **`whoOpens`** in a change, when its step's turn comes, and `whoCanOpen`, before it looks for the location, are refused for everyone: "That's in People and access now." with "Nothing was saved." after it for a change.
  For everyone means someone turned off too. A location's `OwnerId` or `Only_People_Chosen__c` sent as a plain field is refused in the same words, and so is an Undo that would put either back, or undo a `whoOpens` from before the move, with "Nothing was undone." after them.
  `whoCanOpen` throws it, and `host.ts` says those words, not its own for a location that isn't there.
- **A location added,** by hand or from a file, by whom today's rules let: also adds its part (`{ "Id", "Under": null }`) and a let-in for whoever added it, from today with no end (`{ "Id", "User", "Part", "From", "To": null }`, its id made right after the location's, as `now.id` is), and one entry to the
  record: `At`, `By`, `What` `addedPart`, `Part`, `LetIn`. Whoever adds one must be a user who counts, on a day that can be read, even where there is no location yet: otherwise the words for no access. Refused as `unreadable` when `parts` already holds the location's id.
- **A location removed** (ACCESS-48): after today's checks, refused when any entry in `parts` has its part as `Under`, "Another department is under this one. Move it first. Nothing was saved." Otherwise its part goes, with every position and let-in whose `Part` it is and every
  waiting request whose `Part` or `Under` it is, or whose `Position` is one of those; one entry: `At`, `By`, `What` `removedPart`, `Part`, `Name` (the location's), and what went, as `access-changes.md` writes it, with `Positions` (`Position`, `Title`, as they were) before the rest.
- **Both** are refused as `unreadable`, before anything else here is looked at, when one of the lists in `access` is given and isn't a list.
- **A load says what they may see of People and access**, for its place in the menu: `peopleAndAccess`, `"all"` for a super admin (the question's `runAccess`), `"one"` for one who runs everything alone with nothing waiting there for them ([access-move.md](access-move.md), "A center with one department and one admin"), `"ask"` for anyone else who may ask for some part, `"none"` for the rest, and when no day can be read. In a center not moved over the field isn't there at all. It also has `move: true`, moved over or not, for whoever a move is open to ([access-move.md](access-move.md), "The calls the page makes").
- **A load says there are several departments to whoever opens only one of them**, moved over only: `severalDepartments: true`, and nothing about which; no field otherwise (SHOW-850). Whoever opens two sees that from `locations`.
- **Erasing a person's details** needs the question's `erase`, and still a location they open, but for the one way in "Erasing a person" below: "Only a super admin can erase a person's details. Nothing was erased." `canErase` is the question's `erase`.

All or nothing, as ever: a refused change leaves `access` as it was too, and so does a call that throws or can't be kept.

## Two new calls

Both take `by`, as every call does. Neither is a history entry, so neither can be undone. In a center not moved over both are refused, "People and access isn't set up here." and no more, and nothing moves, not even the clock. Someone who isn't a user who counts gets today's words
for no access, "You don't have access to Kvell. Please ask whoever manages it at your center." What refuses `accessPage`, or a center not moved over, is `{ ok: false, kind: "refused", message }`.
`accessPage` saves nothing and takes no id. `changeAccess` moves the clock on as a change does and takes one id first, whatever it then answers.

**`accessPage()`** answers `{ ok: true, me, day, zone, ... }`, `zone` being the time zone `access` holds, whose clock `day` and every time shown are on:

- **For a super admin** (the question's `runAccess`), everything: `parts` (each with its `Name`, null when it has none), `users`, `positions`, `letIns`, `requests` and `record`, as stored (one that is missing or isn't a list is shown empty), and `people`: everyone in the door's `users` or in `access`'s, each
  `{ id, name, standing }`, each id once, the door's `users` first; `name` is null when the door has none. `standing` is the first of these that is so, as stored: `removed` (someone removed), `unclear` (an entry that doesn't count for another reason),
  `off` (turned off), `new` (not in `access`'s users), `user`. Nothing from any schedule.
  **Someone removed whose name was taken out** (their entry's `Erased` is true) has `erased: true` and `removedAt` too, the `At` of the last `removed` entry whose `User` is any sign-in of theirs, or null. Their `name` is null, unless the door knows it again and they aren't turned off: they signed in since, and can be asked for.
  **Two or more people in `people` whose names are exactly the same** each have `email` too, the one they sign in with, where the door was given it (its `emails`, `{ id: email }`), so nobody is given access in another's place: on Cloudflare a name can be only a first name. Nobody else's email is ever given, nor one the
  door doesn't know. It is the same list, by the same rule, for anyone who may ask.
  Each request also has `may` and `shows`. `may` is what their deciding yes, saying back the request's own `sameAs`, would be now: `"yes"`, `"alone"`, or `"no"` when it would be refused for any reason. And `pointOut`: the places in `record`, from 0, of every super admin made by a decision marked alone. And `toSee`, the places of what was done from the account and waits for a super admin to say they have seen it ([access-changes.md](access-changes.md), "The way back in"), empty when nothing does; the change `seen` says it, with the last of these as its `to`, and is refused (`aboutYou`) to whoever any of it is about while there is another super admin whom none of it is about. Nobody else is told of any.
- **For anyone else who may ask for some part** (the question's `ask`): only `parts`, those they may ask for, without `Under` when it isn't one of these, null included, so nobody is told what is above; the `positions` on those; `requests`, those they asked for and whose every part they may still ask for, as stored; and `people`.
  And `openers`, who opens each of those parts today (ACCESS-71): for each, in `parts`' order, `{ part, people: [{ id, how }] }`, each user once, `how` being the first of these that is so: `inCharge` (they hold a position on that very part), `above` (they hold one on a part above it) or `letIn` (let in by hand, there or above).
  Those in charge come first, then `above`, then `letIn`, each in `users`' order. It is the question's `open` that says, each time: of the records as handed over, then without the let-ins, then with every part apart from the others too. So whoever is turned off, removed or doesn't count, and any time that is over or hasn't begun, is left out.
  That someone opens a part by a position above it, or by hand, is all it says: never which part or position, its name, title or id, how many there are, or that a let-in was to a part above.
  Nothing else: no `may` or `shows` either, since who a move would open a part to is about parts they may not ask for.
- **For anyone else:** refused, "You can't change who has access. Please ask whoever is in charge."

**`changeAccess(change)`** makes one of the changes of `access-changes.md`. The change may also carry `sure` and `shows`. In order:

1. The change is worked out; one with half a character or U+FFFD in any text of it, a field's name too, is `unreadable`. A refusal is answered `{ ok: false, kind: "refused", why, message }`, `why` being that page's word, in that page's order: records or a day that can't be read are `unreadable`
   whoever asks, a user or not, but for someone turned off, who is `notAUser` first. `accessPage` says the words for no access there.
   An `addPosition` whose title holds the full name of anyone in `people`, as `accessPage` would give it just then, is `namesSomeone`: names of two words or more, found whole as an erasure finds them (HIST-30), so never a first name alone.
2. A decision that says yes and doesn't carry `shows` equal to what the request showed just before it (every field the same, lists in the same order, whatever order the fields come in): `{ ok: false, kind: "changed", why: "shown", message }`.
3. A change that warns and doesn't carry `sure: true`: `{ ok: false, kind: "warn", why: "oneSuperAdmin", message }`.
4. Saved: `{ ok: true, alone, id }`, `id` being the new request's, let-in's or position's, and null when there is none. An `eraseName` saved takes every sign-in of that person out of `users` and `emails`; if the call can't be kept, they are there again.

**What a request shows** is worked out from the records alone, as stored and not as handed over, so someone turned off is still shown, and what was shown can be compared with what is so now:
`{ "opens": [part ids], "to": [user ids], "who": "user"|"removed"|"new"|"sameAs"|null, "person": <user id>|null, "removedAt": <text>|null, "users": <number>|null }`.
`opens` is every part an approval would open, in `parts`' order: those whose chain, not broken, has the request's part on it (for `hold`, the position's `Part`); none for `super`. `to` is who it would open them to: the request's `User`; or, for `place`, in `users`' order, every user who counts with a holder entry or
let-in, whose time hasn't ended, on `Under`'s chain and not on the part's own. `who` is `user` for a user who counts, `removed` for someone removed, `sameAs` or `new` for someone not in `users`, with a `SameAs` or without; null for `place` and for anyone else. `person` is the request's `SameAs`, or null. `removedAt` is the `At` of the last `removed` entry in the record whose `User` is any sign-in of that person, for someone removed or a new sign-in of someone removed. `users` is how many entries `users` holds, for someone new, else null.

**No call reaches the way back in** ([access-move.md](access-move.md)). A door has two things for it that no screen, connector or `host.ts` can ask for, and that only the center's place on Cloudflare uses: `nameSuperAdmin(user)`, `{ ok: true }` or `{ ok: false, why }`, and `triedToName()`, which adds that entry. Each is `{ ok: false, why: "notMoved" }` in a center not moved over. Each moves the door's clock on, as a change does. Neither asks who may, or is a history entry: the place settles it, and keeps what they did with its own note of the setting, in one save. Salesforce has its own, `KvellWayBack`.

## Erasing a person

A person's record in a department (a teacher) and a sign-in are two things, and Kvell can't know that both are the same human, so it never erases one because of the other. A sign-in's name is `eraseName`'s ([access-changes.md](access-changes.md)). A person's details are the erasure of HIST-25 to HIST-35, with these in a center moved over:

**`findToErase(name, idNumber)`** finds one person by their whole name in every department, for whoever the question's `erase` lets. It saves nothing. Anyone else is refused, "Only a super admin can erase a person's details."; a center not moved over and someone who isn't a user who counts are answered as by `accessPage`.
It answers `{ ok: true, now, found }`, and never which department, whether they are active, or anything else of them. `now` is the moment it was read. `found` is:

| `found` | When |
|---|---|
| `none` | nobody has that name. It is matched as the typed name is at an erasure, so part of a name finds nobody; nor is anyone found whose details were erased |
| `one` | one person has it, and the ID number too when one was given. Only then are there `id` and `name` |
| `several` | two or more do. The screen then asks for the ID number, which someone who opens that department can see |
| `otherNumber` | someone has that name, but nobody of that name has the ID number given, even when only one person has the name |

**`{ erase, name, seen, elsewhere: true }`** erases them, sent like any erasure, with no location (one that is sent is ignored): the door finds it from the person. `seen` is the `now` they were found at, and `jobs` what `jobsOf` gives of them then ([one person with several jobs](access-one-person.md), "Erasing them"). Anything but exactly `true`, or a center not moved over, is an erasure as before. It asks everything an erasure asks, but says less, since each reason would tell something of the schedule. The name typed is looked at first, before `seen`: answered otherwise, any id would tell whether it is someone there, and when they last changed.

- Changed since, for the right name alone: `{ ok: false, kind: "changed" }`, "Something about this person changed since you looked. Please find them again. Nothing was erased."
- Any other reason, a wrong name and someone who isn't there or was erased already included: "This person can't be erased yet. Their department has to make them inactive and clear what is still planned. Nothing was erased."
- What it says when done names no room, program or age group: "Their name is still in the name of a room, program or age group. Someone who opens that department can rename it." Whatever else it left (HIST-30, HIST-34) is one sentence, since why would tell of other people there: "Their name or some of their details may still be in other text there. Someone who opens that department can look."
- On Salesforce, one too large for its limits (HIST-31) is refused with "Kvell can't erase this person in one go. Nothing was erased.", which doesn't say that the department's history is long. The sentence above would send them to a department that could never clear it.
- The line in that department's history is as for any erasure, made by the super admin.

**Names in `access`.** Any erasure in a center moved over, there or in a department they open, puts "Former teacher" in place of the names it looks for (HIST-30) in every position's `Title`, every part's `Name`, and the entries of `record` that copied them: the `Title` of `addedPosition`, the `Name` and each `Positions` `Title` of `removedPart`, and each `Parts` `Name` and `Positions` `Title` of `moved`. Nothing else in `access` changes, no entry is added, and it is saved with the rest or not at all.
The names looked for are worked out from the person's own location, as for the rest of the erasure. So someone else of the same whole name in a title elsewhere is taken out too. Of someone with several jobs, they are the names looked for at every one of their locations.

**Someone with several jobs** is erased at every one in one save (DATA-82), what is asked and said of the others being in [one person with several jobs](access-one-person.md), "Erasing them".

**The offer.** When someone removed, whose name isn't out already, has exactly the name of the person erased (compared as the typed name is), the answer ends: "Someone with this name was removed from Kvell. If it is the same person, take their name out there too." Kvell does nothing about it by itself.

## The words

| `why` | `message` (a change adds "Nothing was saved.") |
|---|---|
| `notAUser` | today's words for no access |
| `notAllowed` | You can't make that change. |
| `gone` | That isn't there any more. Please reload the page. |
| `unknownPerson` | That person can't be given access. They need to sign in to Kvell once first. |
| `badDates` | Please check the dates. |
| `already` | They already have that, or someone has already asked for it. |
| `already`, for an `eraseName` | Their name was taken out already. |
| `tooMany` | Too many requests are waiting already. Some have to be decided or withdrawn first. |
| `loop` | A department can't go under itself. |
| `whichPerson` | Please say whether this is someone new or another sign-in of someone here. |
| `lastSuperAdmin` | Kvell needs at least one super admin. Make someone else a super admin first. |
| `namesSomeone` | A title is what the position is called, not who holds it. |
| `aboutYou` | Some of this is about you, so another super admin has to say they have seen it. If the other super admins have left, remove them first. |
| `unreadable` | That didn't go through. Please reload the page and try again. |
| `shown` | Something changed since you opened this. Please look at it again. |
| `oneSuperAdmin` | This leaves one super admin, who will decide alone. |

## The screen

`c-kvell-people` draws the page. `c/kvellPeopleWords` puts it in words, from the page alone; `c/kvellPeopleDesk` makes the calls for every part (`kvellSalesforceApp`, which Windows and Cloudflare show too, and the preview) and holds to this: nothing is said to be done before the door says so, a
refusal or a warning is said in the door's words, and after any answer but a warning the page is read again first. So for `gone` the screen leaves out the door's "Please reload the page", and names the request.
The door can't tell what a removal's card listed, so the page is read again just before a removal, an ending or a stepping down is sent, and one that would do anything else is shown again instead. A yes or no pressed just before another location is chosen is waited for, and one refused is said there (SHOW-137). What only one part can say (who sees past Kvell there, what a removal leaves) is `c/kvellPart`'s `people`.

- The list of screens has it only where the load's `peopleAndAccess` is `"all"` or `"ask"`. Where it is `"one"` the list leaves it out, and a quiet line at the end of Setup's Your Center, "Let someone else use Kvell", opens it. A load without the field, from a center not moved over, changes nothing on any screen, and none of the calls is made.
- A department whose first setup isn't finished shows only that (SETUP-180), so the first setup has a way to People and access where it is offered.
- Someone who opens no location but has `"all"` or `"ask"` gets this screen by itself, with a button to look again.
- In a center moved over, Setup's "Who can open this location" only points to it, and never calls `whoCanOpen`.
- What `toSee` names is at the top for a super admin, with "Seen", until one of them presses it. One the door would refuse has no button, and is told that another super admin has to; where some of it is in entries the page doesn't hold it can't tell, so the button is there and the door says why.
- `?center=access` in the preview opens a made-up center moved over (`core/preview/centers/access.js`); `?center=access-casey` opens it as someone in charge of one department, and `?center=access-named` opens it with something to see.
- A super admin ends one let-in, or one person's being in charge, by "End" beside it, and steps down by "Step down" beside their own name; each is a card of its own first, with what it does, what they then no longer open, and what stays. Ending takes every time that person holds that position. The only super admin has no "Step down", and is told why.
  Where ending one's own access or stepping down closes what is on screen, what is shown next says it was done, never that someone took it away.
- **Taking a name out:** "Everyone who signs in" lists those removed whose name Kvell knows, each with "Take their name out", which opens a card of its own first, as removing does, with what still names them ("nameStays" in `c/kvellPart` says it of each part). From then on they are "an erased person" on every line, old ones too, whatever name the door gives.
  Several are told apart by the day they were removed, "an erased person (removed Jan 4, 2027)", and by a number where that is the same. Only the list to ask from says the name of one who can sign in again: "Sam Example, removed Jan 4, 2027, name taken out". The card of a request that would let them back in says a yes puts their name back; until one is given, "Take it out again" is beside them.
- **Erasing someone's details in a department they don't open:** "Erase a person's details", for super admins alone (`c/kvellPeopleErase`). They type the whole name and press "Find"; the ID number is asked for only where several have that name. For one person it shows the warning a teacher's card shows (`c/kvellErasePerson`), with the name to type again. The door's words are said as they are, and the page is read again, so whoever the offer is about is in the list of those removed, with "Take their name out" beside them.
- Not on the screen yet, though the door does them: adding a position, and asking for a department to be moved. When a position can be added there, the title's field says: "Don't put anyone's name in a title." On Cloudflare every name is one word, so the door refuses none there.
- Someone in charge of a department has a card for each they may ask for, "Who can open Camp", from the page's `openers`: "In charge of Camp", "Through a position above" or "Let in by hand". With several they have "Who is in charge here" too, which says which are empty.
- To settle before any center is moved over: the agreed picture has none of this in a center with one department and one admin, but a door says `"all"` to a lone super admin there, so the list of screens would have it. Hidden, there must be another way for a second admin to get in.

## Keeping it

`state()` holds `access`, after everything but `joined` ([one person with several jobs](access-one-person.md)), only when moved over. `core/door/kept.ts` keeps the access record one row an entry, as history is, only ever added to, since the rest of the state is written again whole at every change: the kept state holds `record` as an empty list, and reading
puts the rows back in it. The one time a row is written over is an erasure, which rewrites the entries that held the person's name, in the same save. A `record` that isn't a list stays in the state as it is. The table for it is made only for a center moved over, so any other keeps exactly what it does today. **A state without `access` is never written over one that has it:** `kept.ts` throws instead, as
for any save that fails, since a center that lost it would open as before (`rustDoor.ts` names each field of the state it reads, and would drop this one). An
older version of Kvell has no such check and would do exactly that. So a state with `access` is kept under a name of its own, `state over`, and under `state` is left a text that isn't JSON: an older version can't read it, says so to everyone and writes nothing ([access-move.md](access-move.md), "Going back to an older version of Kvell"). A
change to access is written with everything else before it is answered (CLOUD-2). On Cloudflare that is one save with the names and emails the place remembers, so a name taken out goes from them with the change or not at all, and is remembered again only by a new sign-in, let in or not. `core/door/host.ts` answers the two calls as `KvellPeople.page` and `KvellPeople.change` (a change in text, as the screens send it, or as it is); the second changes records, and is answered as `applyChange` is when it fails or can't be kept. The first throws a refusal, as other reads do, and so does `KvellPeople.findToErase`, which gives `findToErase`. It answers Salesforce's own two as well, for a super admin alone: `KvellPeople.older` gives the entries before a place, though the page already gives them all, and `KvellPeople.finish` says `{ ok: true }`, as a removal here leaves nothing to finish. Rust and `memoryDoor.js` keep and answer the same, held to
`KvellAccessDoorCases.json`, which Salesforce's door answers too ([access-salesforce.md](access-salesforce.md) says which cases), and to the random twin run.
