# Access at the door

How Kvell's doors use [the access question](access-question.md) and [changes to access](access-changes.md) (ACCESS-54 to ACCESS-70, planned). Those two pages decide who may and what a
change does; this one says what a door reads, saves, answers and refuses around them. It is for the Rust door and `memoryDoor.js`; Salesforce's follows.
**No center has been moved over, and nothing here can move one** (that comes later), so nothing changes for anyone yet.

## Moved over or not

A door's saved state may hold `access`: the center's access records. **A door whose state has no `access` works exactly as today**, in every answer and everything it keeps. A door whose state has it, whatever it
holds, is moved over: one that can't be read opens nothing. No call puts it there, and none takes it away. A Kvell file, `load`, a history entry and an Undo never hold any of it.

`access` holds `parts`, `users`, `positions`, `letIns`, `requests`, `record`, and `zone`, the time zone whose day is "today" for access. A `zone` that is missing or unknown gives no day, so every answer is a no.
A department's part has its location's `Id`, and its name is the location's; any other part has a `Name`. Users' names are the door's `users`, as now. A user who isn't in `left` can sign in; one in `left` is turned off.
`known` is everyone in the door's `users` who isn't turned off.

Whenever the question or a change is asked, the door hands over the records as `access-changes.md` says under "What a door must do": those turned off as removed, but for a `remove` the person being removed as
stored; and it puts back only their `Removed` before saving. It makes `now.id` as it makes any new id, one that nothing in `access` holds.

## What today's calls do, once moved over

- **Who opens a location** is the question's `open` for its part, and nothing else: not `Only_People_Chosen__c`, the owner, the people chosen or the overseers. Every call that asks today who opens a location asks this, reads and
  writes alike, at the moment it answers; a location with no part opens to nobody. Someone who opens none is told what they are told today (ACCESS-47).
- **`whoOpens`** in a change, and `whoCanOpen`, are refused for everyone: "That's in People and access now." with "Nothing was saved." after it for a change.
- **A location added,** by hand or from a file, by whom today's rules let: also adds its part (`Under` null) and a let-in for whoever added it, from today with no end, and one entry to the record: `What` `addedPart`, `Part`, `LetIn`.
  Whoever adds one must be a user who counts.
- **A location removed** (ACCESS-48): refused when another part is under its part, "Another department is under this one. Move it first. Nothing was saved." Otherwise its part goes, with its positions, let-ins and every waiting request that names the part,
  or one of its positions; one entry: `What` `removedPart`, `Part`, `Name` (the location's), and what went, as `access-changes.md` writes it, with `Positions` (`Position`, `Title`) before the rest.
- **Erasing a person's details** needs the question's `erase`, in place of being an overseer, and still a location they open. `canErase` says the same.

All or nothing, as ever: a refused change leaves `access` as it was too.

## Two new calls

Neither is a history entry, so neither can be undone. In a center not moved over both are refused: "People and access isn't set up here." Someone who isn't a user who counts gets today's words for no access.

**`accessPage()`** answers `{ ok: true, me, day, ... }`:

- **For a super admin**, everything: `parts` (each with its name), `users`, `positions`, `letIns`, `requests` and `record`, as stored, and `people`: everyone in the door's `users` or in `access`'s, each
  `{ id, name, standing }`, `standing` being `user`, `new` (not in `access`'s users), `removed`, `off` (turned off) or `unclear` (an entry that doesn't count for another reason). Nothing from any schedule.
  Each request also has `may` (`"no"`, `"yes"` or `"alone"`, what deciding yes would be for them) and `shows`. And `pointOut`: the places in `record` of every super admin made by a decision marked alone.
- **For anyone else who may ask for some part:** the same shape holding only the parts they may ask for and the positions on those, the requests they asked for, and `people`. No users, let-ins or record.
- **For anyone else:** refused, "You can't change who has access. Please ask whoever is in charge."

**`changeAccess(change)`** makes one of the changes of `access-changes.md`. The change may also carry `sure` and `shows`. In order:

1. The change is worked out. A refusal is answered `{ ok: false, kind: "refused", why, message }`, `why` being that page's word.
2. A decision that says yes and doesn't carry `shows` equal to what the request shows now: `{ ok: false, kind: "changed", why: "shown", message }`.
3. A change that warns and doesn't carry `sure: true`: `{ ok: false, kind: "warn", why: "oneSuperAdmin", message }`.
4. Saved: `{ ok: true, alone, id }`, `id` being the new request's, let-in's or position's, and null when there is none.

**What a request shows** is worked out from the records alone, so what was shown can be compared with what is so now:
`{ "opens": [part ids], "to": [user ids], "who": "user"|"removed"|"new"|"sameAs"|null, "person": <user id>|null, "removedAt": <text>|null, "users": <number>|null }`.
`opens` is every part an approval would open, in the records' order: the part and all under it; none for `super`. `to` is who it would open them to, in the records' order: the request's `User`; or, for `place`, every user who counts with a holder entry or let-in, whose time hasn't ended, on `Under`'s
chain and not on the part's own. `who` is null for `place`; `person` is the `SameAs`, or null. `removedAt` is the `At` of the last `removed` entry in the record whose `User` is any sign-in of that person, for someone removed or a new sign-in of someone removed. `users` is how many entries `users` holds, for someone new, else null.

## The words

| `why` | `message` (a change adds "Nothing was saved.") |
|---|---|
| `notAUser` | today's words for no access |
| `notAllowed` | You can't make that change. |
| `gone` | That isn't there any more. Please reload the page. |
| `unknownPerson` | That person can't be given access. They need to sign in to Kvell once first. |
| `badDates` | Please check the dates. |
| `already` | They already have that, or someone has already asked for it. |
| `loop` | A department can't go under itself. |
| `whichPerson` | Please say whether this is someone new or another sign-in of someone here. |
| `lastSuperAdmin` | Kvell needs at least one super admin. Make someone else a super admin first. |
| `unreadable` | That didn't go through. Please reload the page and try again. |
| `shown` | Something changed since you opened this. Please look at it again. |
| `oneSuperAdmin` | This leaves one super admin, who will decide alone. |

## Keeping it

`state()` holds `access` only when moved over. The access record is kept one row an entry, as history is, and only ever added to, never written over, since on Cloudflare one stored value can hold only so much. A
change to access is written with everything else before it is answered (CLOUD-2). `core/door/host.ts` answers the two calls as `KvellPeople.page` and `KvellPeople.change`, one of which changes records. Rust and `memoryDoor.js` keep and answer the same, held to
`KvellAccessDoorCases.json`, which Salesforce's door will answer too, and to the random twin run.
