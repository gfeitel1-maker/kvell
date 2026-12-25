# Changes to access

How access changes once a center has several departments (protocol ACCESS-54 to ACCESS-70, planned): asking, deciding, ending,
removing, taking a name out, stepping down, and saying that what was done from the account was seen. Who may do each is [the access question](access-question.md)'s, always; this page says what a change does.

`change(center, by, change, now)` takes the center's access records, the id of who is asking, one change and the moment, and answers

- `{ "ok": true, "center": <the records after it>, "alone": true|false, "warn": null|"oneSuperAdmin" }`, or
- `{ "ok": false, "why": <one of the words below> }`, and nothing has changed.

It changes nothing it is given, keeps nothing between calls and never throws. **Only the doors call it, in a center moved over, and none is yet: only a test can open a move.** They (Cloudflare, the
preview, Salesforce to come) read the records, call it and save what it gives, all under one lock.

`now` is `{ "day": "2026-12-23", "at": "2026-12-23T19:04:00.000Z", "id": "<a new id>", "known": [{ "Id": "u9", "Name": "Riley Example" }] }`. `day` is the
center's own day. `at` is kept as given. `id` is an id nothing in the records holds. `known` is everyone the sign-in lets through, users of Kvell or not, and
nobody whose sign-in is turned off; missing or not a list, it is nobody. For an `addPosition` it has `"titleNames": true` too when the title holds someone's name, which the door works out; anything but exactly true says it doesn't. For a `seen` it has `"toSee"`, the newest place in the record that waits to be seen ("The way back in"), when there is one, and `"aboutYou": true` when some of what waits is about whoever asks (below); anything but exactly true says it isn't.

Words the question defines (an id, a user who counts, a position that counts, a super admin, a chain) mean the same here. **Given** means neither missing nor null.
**Time hasn't ended** means a `To` that isn't given, or is a real date not before `now.day`, whatever the `From`.
**Someone removed** is an entry in `users` whose `Id` is an id no other entry there holds, whose `Person` is an id and whose `Removed` is exactly true.

## The records

An entry in `users` has `"Erased": true` when that person's name was taken out: they are removed, by every sign-in, and no name is said of them. It is there only while that is so, and nothing here or in the question reads it but `eraseName` and a yes that lets them back in.

Those the question reads, and two more lists. A list that is missing or null is empty, and is written only when something goes in it; so are a position's `Holders`, which
are empty too when they are anything else. Fields and entries this page doesn't name are kept as they are, in their places; new entries go last.

- `requests`, waiting ones only: `{ "Id", "Want", "Part", "Position", "Under", "User", "SameAs", "From", "To", "AskedBy", "AskedAt" }`, holding only the
  fields its `Want` uses (the table below), those not given left out. Anything else in the ask is ignored and not kept.
- `record`, only ever added to, but that erasing a person's details takes their name out of an `addedPosition`'s `Title`, a `removedPart`'s `Name` and titles, and the names and titles in `moved` ([access-door.md](access-door.md), "Erasing a person"): `{ "At": now.at, "By": <the id of who is asking>, "What", ... }`, one entry a change, last, with these fields and no others:

| `What` | Its other fields |
|---|---|
| `asked`, `refused`, `withdrew` | The request's fields listed above, but `Id` |
| `approved` | The same; `"Alone": true` when the question answered `"alone"`; `"NewPerson": true` when it added someone to `users` as a new person; `"Back": true` when it brought back someone removed; and what went |
| `ended` | `Position`, `User` and `Times`, the `From` and `To` of each holder entry taken out; or, for a let-in, `LetIn` (its `Id`) and its `User`, `Part`, `From` and `To`, as they were |
| `removed` | `User`, the one named. Their other sign-ins are the entries in `users` with the same `Person`. And what went |
| `erasedName` | `User`, the one named, and `Person`, whose it is, so an older copy of the records that doesn't have that sign-in yet still knows whose name it was. No name, as in every entry |
| `steppedDown` | What went |
| `addedPosition` | `Position` (its new `Id`), `Part`, `Title` |
| `seen` | None |

`named`, `putBack` and `triedToName` are the way back in's (below). Two kinds are written by the center's move: `moved` and `named` ([access-move.md](access-move.md), "The first entries of the access record"). The move also keeps `leftOut` beside these lists, the ids it left out. Every change keeps it as it is.

**What went** is everything else the change took out, so the record alone says what someone had and when: `Holders`, each `{ "Position", "User", "From", "To" }`; `LetIns`, each
`{ "LetIn", "User", "Part", "From", "To" }`; and `Requests`, each with the request's fields listed above but `Id`. `Position` and `LetIn` are the `Id`s. Each list is there only when something is in it, in the records' own order.
In it and in `Times`, a holder's or a let-in's fields are as they were: one it never had is left out, and a null stays.

## The order of the checks

1. `"unreadable"`: `now`, the center or the change isn't a record; `now.day` isn't a real date, `now.at` isn't text, or `now.id` isn't an id, or is the `Id` of anything in `parts`, `users`,
   `positions`, `letIns` or `requests`, or a `Person` in `users`; one of those five lists, or `record`, is given and isn't a list; or the change's `do` isn't one below.
2. Whoever asks isn't a user who counts: `"notAUser"`.
3. The change's own checks, in the order written: the first that fails is the answer. The question is asked for `now.day`, on the records as they were given.

## The changes

**`{ "do": "ask", "want", ... }`** adds a request with `now.id`, and gives nobody anything.

| `want` | Its fields | The question |
|---|---|---|
| `"hold"` | `position`, `user`, `sameAs`?, `from`, `to`? | `ask` for the position's `Part` |
| `"letIn"` | `part`, `user`, `sameAs`?, `from`, `to`? | `ask` for `part` |
| `"super"` | `user`, `sameAs`? | `askSuper` |
| `"place"` | `part`, `under` | `ask` for `part`, and `ask` for `under` |

Checked in this order:

1. `want` is one of these: `"unreadable"`.
2. For `hold`, the position counts: `"gone"` for a super admin, who sees every position, and `"notAllowed"` for anyone else, as for one they may not ask for.
3. The question says yes, both times for `place`: `"notAllowed"`.
4. For `place`, `part` isn't on `under`'s chain: `"loop"`.
5. But for `place`, `user` is the `Id` of exactly one entry in `known`, and either no entry in `users` has that `Id`, or they are a user who counts or someone removed; and `sameAs`, when
   given, is a user who counts or someone removed, and no entry in `users` has `user`'s `Id`: `"unknownPerson"`. So someone removed is let back in as anyone is let in, by a request and a decision: by the sign-in they had, or
   by a new one said to be theirs, and the old one then stays removed. Either way they are the same person, never two.
6. For `hold` and `letIn`, `from` is a real date, and `to`, when given, is a real date not before `from` nor before `now.day`: `"badDates"`.
7. They don't have it already: for `super`, `user` is a super admin; for `hold`, that position has a holder entry of `user`'s whose time hasn't ended and meets the time asked for; for `letIn`, there is
   a let-in of `user`'s for that very part of which the same is true; for `place`, the part's `Under` is `under`: `"already"`. Two times meet unless one's `To` is a real date before the other's `From`, a real date too.
   So next season can be asked for while this one runs.
8. No waiting request has the same `Want`, `Part`, `Position`, `Under` and `User`: `"already"`.
9. Fewer than 100 waiting requests have who is asking as their `AskedBy` (each sign-in counts for itself), and fewer than 300 wait in all, or fewer than 400 where a super admin asks: `"tooMany"`. A request waits until it is decided, withdrawn or closed, though its last day is past or its asker is no longer in charge, so several people together can stop anyone but a super admin asking. So nobody can ask until the page that decides on them is too large to open. Deciding isn't refused for it, however many wait.

**`{ "do": "decide", "request", "yes": true|false, "sameAs"? }`.** `runAccess` must be yes (`"notAllowed"`). The request is the one entry in `requests` with that `Id` (`"gone"` for none, or several).
`yes` is true or false (`"unreadable"`).

- **No:** the request goes. Nothing else changes.
- **Yes:** the ask's checks are made again on the request's fields, as things are now, with the same words, in this order: 1, 2, 5, 3, 4, 6, 7. Two things differ:
  - Check 3's question is `decide` with the request's `AskedBy`, for its part (for `hold`, the position's `Part` now; for `place`, for the part and again for `Under`), or `decideSuper` for `super`. One no is
    `"notAllowed"`; one `"alone"` makes the whole decision alone. `forPerson` is the user's `Person`, removed or not; for someone not in `users` yet, `SameAs`'s `Person`, removed or not, or else `now.id`.
    For `place` it is the asker's `Person`, unless the move would open the part to whoever is deciding: then it is their own. It would when any sign-in of their `Person` has a holder entry on any position, or a let-in, whose time
    hasn't ended, for a part that is on `Under`'s chain and not on the part's own.
  - Last, for someone not in `users` yet, the decision's own `sameAs` must be there and say what the request does: its `SameAs`, or null when it has none, which means someone new to Kvell. Otherwise,
    or when it is missing (undefined counts as missing, only null as null): `"whichPerson"`. For anyone else it is ignored.
    Kvell can't tell that two sign-ins are one person; whoever decides must be shown what was said, and say it back.

  Then:
  - someone not in `users` is added: `{ "Id", "Person", "Super": false, "Removed": false }`, `Person` being `forPerson` above. Any holder entry, let-in or request by them that was already there goes first,
    so being added opens nothing but what was approved;
  - someone removed is back: `Removed` and `Super` become false on that one entry, and the rest of it stays. What was already there goes first, as for someone added. Their other sign-ins stay removed;
  - someone let back in either way has their name again: `Erased` goes from every entry with their `Person`;
  - `hold` adds `{ "User", "From", "To" }` to the position's `Holders`; `letIn` adds `{ "Id": now.id, "User", "Part", "From", "To" }` to `letIns` (`To` null when none, for both); `super` sets
    `Super` to true on the user's own entry; `place` sets the part's `Under`;
  - the request goes.

**`{ "do": "withdraw", "request" }`.** The one entry in `requests` with that `Id`, and only by its `AskedBy` (`"gone"` for anyone else, as for none or several). The request goes.

**`{ "do": "end", "position", "user" }` or `{ "do": "end", "letIn" }`** takes access away. `runAccess` must be yes (`"notAllowed"`). Exactly one of `position` and `letIn` is given (`"unreadable"`). It takes out every
holder entry of that user, past and to come, on the one position with that `Id`, or the one let-in with that `Id`. The user needn't count. None to take out, something that isn't an id, or an `Id` held twice: `"gone"`.

**`{ "do": "remove", "user" }`.** `remove` must be yes; when it isn't: `"notAllowed"` for someone who isn't a super admin, `"gone"` when `user` isn't a user who counts,
else `"lastSuperAdmin"`. In one change, for **every** entry in `users` with that `Person`, whether it counts or not: `Removed` becomes true and `Super` false; every holder entry (on any position, counting or not) and
let-in whose `User` is its `Id`, when that is an id, goes; so does every request whose `AskedBy`, `User` or `SameAs` is its `Id`. The rest of each entry stays, so history keeps its names.

**`{ "do": "eraseName", "user" }`** takes out the name of someone removed. The question's `erase` must be yes (`"notAllowed"`). `user` is someone removed, and every entry with their `Person` has `Removed` exactly true (`"gone"`): someone
back by another sign-in keeps their name. It isn't out already: `"already"` when every one of those entries has `Erased` exactly true and none of their `Id`s is in `known`. One known again since, by signing in and not being let in, can be
taken out again. `Erased` becomes true on every entry with that `Person`. Everything else stays, `Id` and `Person` too, so they still count as one person and are refused as before.

**`{ "do": "stepDown" }`.** `stepDown` must be yes; when it isn't: `"notAllowed"` for someone who isn't a super admin, else `"lastSuperAdmin"`. `Super` becomes false on every entry with their `Person`. Requests with
`Want` `super` whose `AskedBy`, `User` or `SameAs` is the `Id` of one of those entries go, so an older request can't undo it.

**`{ "do": "addPosition", "part", "title" }`.** `runAccess` must be yes (`"notAllowed"`), `part` in `parts` exactly once (`"gone"`), `title` text with something in it besides spaces, tabs and line breaks
(U+0020, U+0009, U+000A, U+000D), and at most 80 long, counted in UTF-16 units as JavaScript and Apex do (`"unreadable"`), and `now.titleNames` not true (`"namesSomeone"`). Adds an empty position, the title kept as given: `{ "Id": now.id, "Part", "Title", "Holders": [] }`.

**`{ "do": "seen", "to" }`** says that a super admin has seen what was done from the account. `runAccess` must be yes (`"notAllowed"`), and `to` is the number `now.toSee` (`"gone"`, as when nothing waits), so saying it of an older one never says it of what came since. It gives and takes nothing.
Last, `now.aboutYou` isn't true (`"aboutYou"`): nobody puts away the word of what named them, or of what they did, while another super admin, whom none of it is about, may not have seen it.

`alone` is true only for an approved request the question answered `"alone"`. `warn` is `"oneSuperAdmin"` when a `remove` or `stepDown` takes away someone who was a super admin, or might have been as the question counts the only
one, and the super admins who count are then one person. It is null otherwise.

## The way back in

`nameSuper(center, user, now)` makes `user` a super admin when none can sign in ([access-move.md](access-move.md), "The way back in"). It is no change: nobody can ask for it, `change` never comes to it, and whoever calls it has settled that it may be. `now` is `{ "at", "id", "account", "by"? }`, `account` being `"cloudflare"` or `"salesforce"`, and `by` who ran it, where that is known.
It answers `{ "ok": true, "center" }`, or `{ "ok": false, "why" }` in this order: `"unreadable"`, as check 1 above but for the day and the change; `"unknownPerson"` for an entry that is there and is neither a user who counts nor someone removed, or for no id; `"already"` for a super admin.

- A user who counts gets `Super` true, and keeps what they have.
- Someone removed is back, as the same person, their name with them. Someone not in `users` is added, `Person` being `now.id`. Either is a super admin with nothing else: any holder entry, let-in or request by them that was already there goes first.
- Nobody else is changed, the super admins who were lost included.

| `What` | Its fields beside `At` | Who writes it |
|---|---|---|
| `named` | `By` where it is known, `User`, `Account`, `"WayBack": true`, `NewPerson` or `Back` as in `approved`, and what went. The move's own `named` have no `WayBack` | `nameSuper` |
| `putBack` | `By`, `Account`, and `"Behind": true` when the copy was behind and everyone in it was put back as removed | Salesforce |
| `triedToName` | `Account` | Cloudflare, for a setting that ended without being used |

**What waits to be seen** is each of these, but the move's own `named`, after the last `seen` in the record. **It is about** a super admin when one of them has as its `User` or `By` any sign-in of theirs. `now.aboutYou` is true when it is about whoever asks and there is another super admin, by person, whom none of it is about, in the records as they are stored: one whose sign-in is turned off is still another, since it can be turned on again. Once those are removed, or when every super admin is one it is about, any of them can say it; otherwise nobody ever could.

## What a door must do

Beside what the question asks of it:

- **Show whoever decides** who asked and for whom; for someone not in `users` yet, "the same person as Dana Example" or "someone new, not another sign-in of anyone here"; for someone removed, whether by their old sign-in or a
  new one said to be theirs, that they were, and when; and for a move, everyone it would open the part to. Never fill in the decision's `sameAs` without showing it.
- **Let whoever asks and whoever decides see and name everyone here** for "the same person as", those removed or turned off too, and those whose details were erased in some way they can be told by. Otherwise one person could be
  added as a second.
- **Show it again** instead of saving a yes, when what the request would open, or to whom, isn't what was shown: a part may have been moved under another since. The same when the request is for someone new and anyone was
  added since it was made: they may be the same person.
- **Show `warn` before saving,** and save only on a yes to it.
- **Give every let-in it makes itself an `Id`** no other has. One without can only be taken away by removing its user.
- **Hand over whoever is being removed as they are stored,** for a `remove`: every entry with the `Person` of the user named, turned off or not, and everyone else whose sign-in is turned off as removed, as always. Otherwise someone turned
  off first is `"gone"` here, stays in the records, and has everything back the day their sign-in is turned on. This is the one exception to the question's rule on sign-ins that are turned off, and it lets nobody in:
  `remove` counts only super admins who are someone else. The door itself refuses whoever asks by a sign-in that is turned off, before anything else.
- **Hand over whoever's name is being taken out as they are stored** too, for an `eraseName`: someone only turned off is still here, and is `"gone"`.
- **Forget the name and email** of every sign-in of that person once an `eraseName` is saved, in the same save, where the door keeps them, and give them to nobody from then on, until they can sign in again.
- **Say whether a title names someone** (`titleNames`): whether it holds, whole, the name of anyone on the access page, matched as an erasure matches a name (HIST-30). Only names of two words or more are looked for.
- **Not save as removed** anyone it handed over as removed only because their sign-in is turned off: put back only their `Removed`, and save every other field as the change left it, so stepping down isn't undone.
- **Point out on the access page** any super admin made by a decision marked alone (`approved`, `Want` `super`, `Alone`): it may be the same human's second sign-in, whether added just then or let in earlier, and the next super
  admin, or whoever runs the account, is the one who can tell.

## Always true

- No change but an approved request gives anyone anything: after any other change, nobody opens a part, or may ask or decide, who couldn't before, except that where nobody is in charge any more a super admin may ask, and
  another decide on it; and the only super admin left may ask for any part and decide alone. That is what the question answers. One refusal is this page's own and can end too: a super admin a waiting
  move would open the part to may decide on it once whatever would have opened it to them has ended, and it then opens nothing to them.
- An approved request opens only what it asked for: a position's part or a let-in's, and what is under it, to its user; or a moved part, and what is under it, to those who open what it went under. Whoever decided is
  neither who asked, nor who it is for, nor someone it opens anything to, counted by `Person`, unless they are the only super admin and it is marked alone.
- After any change, someone is a super admin if someone was. Putting back a copy that was behind is no change: it makes one itself.
- After a removal, no holder entry, let-in or request names any sign-in of that person.
- The record only grows, by one entry a change, and what was in it is unchanged.
- Adding a part, and the first super admin, are the doors' own: a department someone adds starts open to them alone (ACCESS-69), and whoever runs the account names the first (ACCESS-62).
