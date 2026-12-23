# The access question

One question decides who may do what once a center has several departments (protocol ACCESS-54 to
ACCESS-70, planned). It is answered in three places, since the wall must be where the records are:
Rust (`core/engine/access`), Apex (`KvellMay`) and JavaScript beside `core/door/memoryDoor.js`. One
table of cases, `core/door/cases/staticresources/KvellAccessCases.json`, holds all three to the same answers.

**Nothing asks it yet.** Until a center is moved over, who opens a location is decided as ACCESS-42 to
ACCESS-47 say.

## The question

`may(center, user, action, day)` answers `"no"`, `"yes"` or `"alone"`. `"alone"` is a yes that is kept in
the access record as "one super admin". It never throws, whatever it is given: anything it can't read is a no.

- `user`: the id of who is asking.
- `day`: the center's own day, "YYYY-MM-DD". Not a real date: every answer is no.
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
- **In charge** of a part: a user who counts and holds, that day, a position whose `Part` is on the part's
  chain, which isn't broken.

## The actions

| `action` | Yes when |
|---|---|
| `{ "do": "open", "part" }` | They are in charge of the part, or a let-in of theirs that runs that day is for a part on its chain, which isn't broken. Opening is planning: there is no look only |
| `{ "do": "name", "part" }` | They may open it; or they are a super admin and the part is in `parts` exactly once, chain broken or not |
| `{ "do": "ask", "part" }` | They are in charge of the part; or its chain isn't broken, they are a super admin, and either nobody is in charge of it that day or they are the only super admin |
| `{ "do": "decide", "askedBy", "forPerson" }` | They are a super admin, `askedBy` is the id of a user who counts, `forPerson` is an id, and neither the asker's person nor `forPerson` is their own person. When one of those two is their own person: `"alone"` if they are the only super admin, else no |
| `{ "do": "runAccess" }` | They are a super admin |
| `{ "do": "erase" }` | They are a super admin |
| `{ "do": "remove", "user" }` | They are a super admin, `user` is a user who counts, and `user` is not the last super admin |
| `{ "do": "stepDown", "user" }` | They are a super admin, `user` is a super admin, and not the last one |

Any other action is a no.

- **The only super admin** is counted by person: no other entry in `users` that isn't removed has `Super` exactly true and
  a `Person` other than theirs. An entry whose `Person` can't be read counts as someone else, so doubt never lets anyone decide alone.
- **The last super admin** is counted by sign-in: no other user is a super admin.
- Being a super admin opens no part, and neither does a person's job: jobs aren't in these records at all.
