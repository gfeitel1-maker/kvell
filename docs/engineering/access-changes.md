# Changes to access

How access changes once a center has several departments (protocol ACCESS-54 to ACCESS-70, planned): asking, deciding, ending,
removing, stepping down. Who may do each is [the access question](access-question.md)'s, always; this page says what a change does.

`change(center, by, change, now)` takes the center's access records, the id of who is asking, one change and the moment, and answers

- `{ "ok": true, "center": <the records after it>, "alone": true|false, "warn": null|"oneSuperAdmin" }`, or
- `{ "ok": false, "why": <one of the words below> }`, and nothing has changed.

It changes nothing it is given, keeps nothing between calls and never throws. **Nothing calls it yet.** The doors that will (Cloudflare,
the preview, Salesforce) read the records, call it and save what it gives, all under one lock.

`now` is `{ "day": "2026-12-23", "at": "2026-12-23T19:04:00.000Z", "id": "<a new id>", "known": [{ "Id": "u9", "Name": "Riley Example" }] }`. `day` is the
center's own day. `at` is kept as given. `id` is an id nothing in the records holds. `known` is everyone the sign-in has let through, users of Kvell or not.

## The records

Those the question reads, and two more lists. A list that is missing or isn't one is empty, and is written only when something goes in it.
Fields and entries this page doesn't name are kept as they are, in their places; new entries go last.

- `requests`, waiting ones only: `{ "Id", "Want", "Part", "Position", "Under", "User", "SameAs", "From", "To", "AskedBy", "AskedAt" }`, holding only the
  fields its `Want` uses, those not given left out.
- `record`, only ever added to: `{ "At", "By", "What", ... }`, one entry a change, last. `What` is `asked`, `approved`, `refused`, `withdrew`, `ended`, `removed`,
  `steppedDown` or `addedPosition`. With it go the request's own fields but `Id` (for asked, approved, refused, withdrew), or the change's own fields but `do`, and `"Alone": true` when
  the question answered `"alone"`. `By` is the user's id.

## The order of the checks

1. `now` can't be used (a day that isn't a real date, an `at` that isn't text, an `id` that isn't an id or is the `Id` of anything in `parts`, `users`, `positions`, `letIns`, `requests`), or the center or change
   isn't a record, or the change's `do` isn't one below: `"unreadable"`.
2. Whoever asks isn't a user who counts: `"notAUser"`.
3. The change's own checks, in the order written. The question is asked for `now.day`.

## The changes

**`{ "do": "ask", "want", "user", "sameAs"?, ... }`** adds a request with `now.id`, and gives nobody anything.

| `want` | Its fields | The question |
|---|---|---|
| `"hold"` | `position`, `from`, `to`? | `ask` for the position's `Part` |
| `"letIn"` | `part`, `from`, `to`? | `ask` for `part` |
| `"super"` | none | `askSuper` |
| `"place"` | `part`, `under`; no `user` | `ask` for `part`, and `ask` for `under` |

Checked in this order: `want` is one of these (`"unreadable"`); the position counts, as the question reads it (`"gone"`); the question says yes (`"notAllowed"`); for `place`, `under` isn't
`part` nor anything under it (`"loop"`); `user` is the `Id` of exactly one entry in `known`, and isn't in `users`, or is a user who counts (`"unknownPerson"`); `sameAs`, when given, is a user who counts and `user` isn't in `users`
yet (`"unknownPerson"`); `from` is a real date, `to` is left out, null, or a real date not before `from` nor before `now.day` (`"badDates"`); the user doesn't have it already: for `super`, is one; for `hold`, is a holder of that
position whose time hasn't ended; for `letIn`, a let-in of theirs to that part whose time hasn't ended (`"already"`); no waiting request has the same `Want`, `Part`, `Position`, `Under` and `User` (`"already"`).

**`{ "do": "decide", "request", "yes": true|false }`.** The request is the one entry in `requests` with that `Id` (`"gone"`). `yes` is true or false (`"unreadable"`).

- **No:** the question's `runAccess` must be yes (`"notAllowed"`). The request goes. Nothing else changes.
- **Yes:** the question is `decide` with the request's `AskedBy`, for its part (for `place`, for the part and again for `Under`: both must be yes or alone), or `decideSuper`. The person it is for is the user's
  `Person`; for someone not in `users` yet, `SameAs`'s `Person`, or else `now.id`. For `place` it is the asker's own `Person`. No is `"notAllowed"`. Then everything the ask checked is checked again as things are now, but for the
  question, `from`, and the waiting request being this one, with the same words. Then:
  - someone not in `users` is added: `{ "Id", "Person", "Super": false, "Removed": false }`;
  - `hold` adds `{ "User", "From", "To" }` to the position's `Holders`; `letIn` adds `{ "Id": now.id, "User", "Part", "From", "To" }` to `letIns` (`To` null when none); `super` sets the user's
    `Super` to true; `place` sets the part's `Under`;
  - the request goes.

**`{ "do": "withdraw", "request" }`.** Only by its `AskedBy` (`"gone"` for anyone else, as for none). The request goes.

**`{ "do": "end", "position", "user" }` or `{ "do": "end", "letIn" }`** takes access away. `runAccess` must be yes (`"notAllowed"`). It takes out every holder entry of that user on the one position with that
`Id`, or the one let-in with that `Id`. None to take out, or an `Id` held twice: `"gone"`.

**`{ "do": "remove", "user" }`.** `remove` must be yes; when it isn't: `"notAllowed"` for someone who isn't a super admin, `"gone"` when `user` isn't a user who counts, else `"lastSuperAdmin"`. In one change, for **every** entry in `users` with that `Person`, whether it counts or
not: `Removed` becomes true and `Super` false; their holder entries and let-ins go; requests by them, for them or whose `SameAs` is one of them go. The rest of each entry stays, so history keeps its names.

**`{ "do": "stepDown" }`.** `stepDown` must be yes; when it isn't: `"notAllowed"` for someone who isn't a super admin, else `"lastSuperAdmin"`. `Super` becomes false on every entry with their `Person`. Requests they asked
for with `want` `super` go.

**`{ "do": "addPosition", "part", "title" }`.** `runAccess` must be yes (`"notAllowed"`), `part` in `parts` exactly once (`"gone"`), `title` text with something in it besides spaces, at most 80 characters (`"unreadable"`). Adds an empty
position: `{ "Id": now.id, "Part", "Title", "Holders": [] }`.

`warn` is `"oneSuperAdmin"` when the change is a yes and leaves one person as super admin where there were more, and null otherwise.

## Always true

- No change but an approved request gives anyone anything: after any other change, nobody opens a part, or may ask or decide, who couldn't before, except that the only super admin left may decide alone,
  and may ask where nobody is in charge any more.
- After any change, someone is a super admin if someone was.
- The record only grows, and what was in it is unchanged.
- Adding a part, and the first super admin, are the doors' own: a department someone adds starts open to them alone (ACCESS-69), and whoever runs the account names the first (ACCESS-62).
