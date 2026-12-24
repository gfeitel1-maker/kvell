# The access question

One question decides who may do what once a center has several departments (protocol ACCESS-54 to
ACCESS-70, planned). It is answered in three places, since the wall must be where the records are:
Rust (`core/engine/access`), Apex (`KvellMay`) and JavaScript beside `core/door/memoryDoor.js`. One
table of cases, `core/door/cases/staticresources/KvellAccessCases.json`, holds all three to the same answers.

**Only the doors ask it, in a center moved over, and none is yet.** Until a center is moved over, who opens a location is decided as ACCESS-42 to
ACCESS-47 say.

## The question

`may(center, user, action, day)` answers `"no"`, `"yes"` or `"alone"`. `"alone"` is a yes that is kept in
the access record as "one super admin". It never throws, whatever it is given: anything it can't read is a no.

- `user`: the id of who is asking.
- `day`: the center's own day, "YYYY-MM-DD". Not a real date (years 0000 to 9999, leap years by the usual rule): every answer is no.
- `center`: plain records, no more than this:

```json
{
  "parts": [{ "Id": "c", "Under": null }, { "Id": "kids", "Under": "c" }],
  "users": [{ "Id": "u1", "Person": "p1", "Super": true, "Removed": false }],
  "positions": [{ "Id": "h1", "Part": "kids", "Holders": [{ "User": "u1", "From": "2026-12-01", "To": null }] }],
  "letIns": [{ "User": "u1", "Part": "c", "From": "2026-12-01", "To": "2026-12-31" }]
}
```

## Reading the records

- A list that is missing or isn't a list is empty. An entry that isn't a record is skipped.
- **An id** is text that isn't empty, compared exactly: capitals count, nothing is trimmed.
- **A user counts** when their `Id` is an id held by no other entry in `users`, their `Person` is an id, and
  `Removed` is false, null or missing (anything else is removed). Someone who doesn't count gets a no to everything.
- **A super admin** is a user who counts and whose `Super` is exactly true.
- **A part's chain** is the part, then what it is under, up to one whose `Under` is null or missing. The
  chain is broken when any `Under` is something else that isn't an id, when any part on it isn't in `parts` exactly once, or
  when it comes back to a part already on it. Several parts may have nothing above them.
- **Dates.** A holder or a let-in runs from `From` to `To`, both days included. `From` must be a real date.
  `To` may be null or missing: no last day. Any other `To` that isn't a real date means it never runs.
- **A position counts** when its `Id` is an id held by no other entry in `positions`. One that doesn't puts nobody in charge.
- **In charge** of a part: a user who counts and holds, that day, a position that counts and whose `Part` is on the part's
  chain, which isn't broken.

## The actions

| `action` | Yes when |
|---|---|
| `{ "do": "open", "part" }` | They are in charge of the part, or a let-in of theirs that runs that day is for a part on its chain, which isn't broken. Opening is planning: there is no look only |
| `{ "do": "name", "part" }` | They may open it; or they are a super admin and the part is in `parts` exactly once, chain broken or not |
| `{ "do": "ask", "part" }` | They are in charge of the part; or its chain isn't broken, they are a super admin, and either nobody is in charge of it that day or they are the only super admin |
| `{ "do": "askSuper" }` | They are a super admin. It asks for someone to be made one |
| `{ "do": "decide", "askedBy", "forPerson", "part" }` | They are a super admin, `forPerson` is an id, and `ask` for `part` is a yes for `askedBy` that day: a request lapses when its asker may no longer ask. When the asker's person or `forPerson` is their own person: `"alone"` if they are the only super admin, else no |
| `{ "do": "decideSuper", "askedBy", "forPerson" }` | The same, with `askSuper` in place of `ask` |
| `{ "do": "runAccess" }` | They are a super admin. It shows the access page and the access record, and takes access away (ending a holder or a let-in, refusing a request). It gives nobody anything |
| `{ "do": "erase" }` | They are a super admin |
| `{ "do": "remove", "user" }` | They are a super admin, `user` is a user who counts, and some super admin has another `Person` than `user` has. It removes the person: every sign-in of theirs |
| `{ "do": "stepDown" }` | They are a super admin, and some super admin has another `Person` than they have. Only for themselves, every sign-in of theirs |

Any other action is a no. A field not named here changes nothing.

- **The only super admin** is counted by person: no other entry in `users` might be someone else who is a super admin.
  For this count alone, an entry is gone only when its `Removed` is exactly true; its `Super` stands unless it is false, null or
  missing; and a `Person` that can't be read is someone else. So doubt never lets anyone decide alone.
- So the last super admin, counted by person too, can't be removed or step down, whichever of their sign-ins is named.
- Being a super admin opens no part, and neither does a person's job: jobs aren't in these records at all.

## What whoever asks it must do

The answer is only as good as the records it was given. Every door that asks this question must:

- **Ask again as it saves,** on records read under the same lock as the save, and refuse when the answer has changed.
  Otherwise two super admins could remove each other at one moment and leave none.
- **Ask when a request is made** as well as when it is decided, and check that the person asked for exists.
  They may work anywhere at the center: letting in someone from another department is what a let-in is for.
- **Never give access on `runAccess`.** Whatever could open a part to someone needs a request and a `decide` for that part: a new holder,
  a let-in, a part moved under another (for the part and for where it goes), and saying two sign-ins are one person or aren't. Who may
  add a part or a user is settled with the doors that do it (step 2's third pull request).
- **Remove every sign-in** of the person removed or stepping down, in the same save; and with a removal everything ACCESS-60 says, so
  nothing opens again if they are ever let back in. Say first when it would leave one super admin deciding alone.
- **Hand over someone whose sign-in is turned off as removed,** so a super admin who can't get in never counts as one.
  The one exception is whoever is being removed ([changes to access](access-changes.md), "What a door must do").
- **Hand over one spelling of an id** (on Salesforce the 18-character one), as text; dates as text too; and never an id
  holding half a character or the replacement character (U+FFFD).
- **Refuse a second user, part or position with an id already held.** An entry that doesn't count can't be removed or named here: the access
  page lists it apart from this question, and whoever runs the center's account repairs it, or names a super admin again when none is left (ACCESS-62).
- **Leave `users` alone when erasing** a person's details: not their `Person`, `Super` or `Removed`.
