# Security

How Kvell keeps a center's records safe. Each protection is a statement in
[the protocol](protocol/README.md), proved by a test.

## The teacher's time-off form

A teacher opens a link, with no login, and asks for time off (D65). It is Kvell's only public page that
takes anything in (the trial site, D202, is public but holds and sends nothing), so the spec asked for this review and spam protection before it was built. What it does is in
[protocol/form.md](protocol/form.md) (FORM-1 to FORM-12, FORM-22 to FORM-25); who may do what is ACCESS-28 to ACCESS-30
in [protocol/access.md](protocol/access.md).

### How it is put together

- `KvellTimeOff.page` is a Visualforce page for a Salesforce Site. It shows one Lightning component
  (`kvellTimeOffPage`, through the Lightning Out app `kvellTimeOffFormApp`) and nothing else.
- The form (`kvellTimeOffForm`) loads no data. Sending calls one Apex method,
  `KvellTimeOffForm.send`, as the site's guest user.
- The guest user gets one permission set, Kvell Time Off Form. It is never given to a person.
- Kvell ships no site. The site's file is in `salesforce/skills/deploy-to-org/time-off-site/`, outside the
  package, and is created inactive. Turning the form on is the project's owner's decision for the builders' org,
  and for each center its own (D88, `salesforce/skills/deploy-to-org`).

### Threats considered, and the protections

| Threat | Protection | Statement |
| --- | --- | --- |
| Someone reads the center's records through the public page: staff names, schedules, absences, reasons. | The page loads nothing. The guest has no access to any object except creating a request and, because Salesforce requires it of whoever makes a record that belongs to a location, read on the location object with none of its fields readable. Every location is private to people outside the org, and so is everything that belongs to one, so the guest can read no location, nor even the request it made. The server answers only with an outcome and the fields to fix. | FORM-2, ACCESS-28, ACCESS-30, ACCESS-40 |
| Someone finds out who works at the center by trying addresses. | Every request that goes gets the same "Thanks, your request was sent.", matched or not. The limit per address counts any address the same way, so its message says nothing about who works there. | FORM-5, FORM-9 |
| Someone learns which locations there are by trying links. | A link that names a location that isn't there gets the same answer as a form that is turned off; one that names none is for the first location there was, and says nothing of the others. | FORM-22 |
| Anyone on the internet finds the form, or a link spreads beyond staff (D241). | The form is reached only by a private link: on Salesforce each location's own key (`?key=`), kept in the Kvell Form Link custom setting, which no permission set grants, so the guest can't read it; on Cloudflare each location's own key in the address (CLOUD-551), made by Kvell and kept by it beside the records, never in them (CLOUD-552). The key is compared whole, by digest, in constant time, and a key two locations share opens neither. Without it the page answers as an address the site doesn't have and the call as a form not turned on. "Make a new link" in Setup replaces the link at once (D269). The key sits in the address, so it is written in Cloudflare's and Salesforce's site logs and in the browser history of anyone who opened the form; no referrer is sent, so it isn't passed to other sites. Replace the key when a log or a shared computer may have shown it to someone who shouldn't have it. Every answer, the page's own tag and the site's robots.txt ask search engines to list nothing. | FORM-25, CLOUD-551 |
| Someone changes or deletes requests, or makes an absence directly. | The guest can create a request and nothing else: no edit, no delete, no other object. A request does nothing until an admin accepts it. | FORM-3, ACCESS-28, ACCESS-30 |
| The Apex is tricked into doing more than saving a request. | It runs with sharing as the guest and checks that the guest may create the request and every field it fills. Only its inner `Guarded` class steps outside the guest's access, for five fixed jobs (find the location the link names, find one active teacher's Id by address there, count today's form requests there, say why the dates are refused, save the checked request), and it returns nothing it read but a refusal's words, which say only what the center wrote for it (closed days, no-new-time-off days, notice; never who works there). Field values are bound, never pasted into a query. | ACCESS-29 |
| Bad or oversized input: very long text, fake dates, odd times, script in the note. | Every field is checked on the server whatever the page did: lengths, real dates within a week back and a year ahead, at most 60 days at a time, times on 5-minute marks with the end after the start, one of three kinds, control characters removed. Kvell's screens show text as text, never as markup (Lightning escapes it). | FORM-4 |
| Bots filling the form. | A hidden field a person never sees or reaches with Tab; a form sent less than 3 seconds after it opened. Both are thanked and dropped, so a bot can't tell it failed. | FORM-7, FORM-8 |
| Spam or a flood filling the admin's list. | At most 3 form requests per address a day and 50 for each location a day. Each request lands as New for the admin to set aside or mark Not approved (LEAVE-81), never as an absence. | FORM-9, FORM-10, FORM-3 |
| A request claims to be from a teacher it isn't. | Linking by address is only a convenience for the admin: an address that matches no active teacher, or more than one, saves with no teacher, and Time off shows it as unmatched. Anyone can type a teacher's address, so the admin still checks every request before accepting it, as with a forwarded email. | FORM-6 |
| The page is framed by another site, or the link is listed by search engines. | The site file sets clickjack protection to same origin only, and the page asks search engines not to list it and sends no referrer. | FORM-11 |
| The form is put online by mistake. | Kvell ships no site and no guest assignment; the form needs a person to create the site, give the guest the permission set and activate it. Until then the Apex answers that the form isn't taking requests; and since FORM-24 the location's form is off until it is ticked in Setup. | FORM-11, FORM-24, ACCESS-29 |
| Someone emails Kvell's address pretending to be a teacher, or floods it. | Only while the location takes teachers' own mail (off by default); the sender's address must match exactly one person among the active teachers (someone with several jobs is one); at most 3 a day from each; it lands as a New request for the admin to check, never as an absence. | LEAVE-82, LEAVE-51 |

### On Cloudflare (CLOUD-550)

The same form, the same checks and the same answers, with Cloudflare's pieces in place of Salesforce's:

- Kvell on Cloudflare answers anyone only at a location's two form addresses: `/form/<key>` (a page
  holding only the form, its script written into it and allowed by its hash alone, so the page can
  load nothing else and can't be framed) and `/form/<key>/send` (its one call). The key is the
  location's own (D241, D269, CLOUD-551, CLOUD-552): made by the Worker from cryptographic random
  (32 bytes), kept by Kvell beside the records, never in them, so no screen but Setup's form link,
  no history and no Kvell file holds it, and no line Kvell writes to the log names it. Cloudflare's
  own request logs (turned on in `wrangler.jsonc`) do record every address asked for, the key in
  it, and keep it for the days the center's Cloudflare plan keeps logs: anyone who can read the
  account's logs can read the link. A center can keep that to the people who run Kvell (the
  account's members), and make a new link in Setup when someone else may have seen a log. It is compared whole, by digest, in constant time against
  every location's; without one that opens a form the addresses are answered as any address that
  isn't Kvell's, so a stranger can't tell there is a form. "Make a new link" replaces the link at
  once. Every answer, `/robots.txt` and the page's own tag ask search engines to list nothing.
  Everything else still answers only someone Cloudflare Access signed in (CLOUD-1). The form stays
  behind Access, and each location's form stays off, until the center lets `/form/*` and
  `/form/*/send` past Access as public paths and ticks the form on in Setup.
- **The trade-off of the wildcard.** With one key per location the public paths can't be exact, so
  Access lets any `/form/<anything>` through and the Worker's key check is the only gate there. A
  path not shaped as a key is refused in the Worker before reaching the records; one shaped as a key
  costs one lookup in the place, answered the same as any other address that isn't Kvell's. That
  place is the same one that answers the admins, one call at a time, so a flood of key-shaped
  `/form/…` requests from the internet can slow Kvell down for the admins while it lasts (the
  optional Cloudflare rate rule in put-kvell-on-cloudflare bounds it, for a center with its own domain). Making
  a new link isn't kept in History on Cloudflare (the record keeper keeps only changes to records);
  on Salesforce it is.
- `/form/send` takes only a POST of JSON (any other type is refused, so another site's page can't
  send one without a browser asking first, which Kvell never answers) of at most 16 KB, counted as it
  arrives. It reads no sign-in and no cookie, passes on only the form's ten fields, and answers only
  the outcome, the fields to fix and a refusal's words.
- Every check is the record keeper's (`core/engine/door/src/form.rs`), mirroring `KvellTimeOffForm`
  line for line, including the same answer for a matched and an unmatched address. The form's call is
  its own: no admin call reaches it, and it reaches no admin call. A request is saved as made by "the
  teacher form", never by an admin, and no admin can undo it.
- The daily limits are counted on the location's clock. A limit per address on the internet is an
  optional Cloudflare rule, only for a center with its own domain there (put-kvell-on-cloudflare).

### What these protections don't cover

- **The fill-time check can be faked.** The page reports how long it was open, so a script written
  for this form can claim any time. It stops simple bots; the limits per address and per day are
  what bound a determined one. A signed start time would need a secret stored in the org, which
  Kvell doesn't have yet.
- **No CAPTCHA.** One would need an account with a CAPTCHA provider and accepting its terms,
  which is the project's owner's decision. The site's own Salesforce limits on guest traffic still apply.
- **Anyone with the link can send.** Spreading the link only to staff is the center's job; the
  limits above bound what a leaked link can do.
- **Guest sharing isn't tested in Apex.** A site's guest user can't be made in an Apex test, so the
  tests use a user holding only the form's grants. They prove the object and field access; that a
  guest can't read requests rests on Salesforce's guest rules and the objects' outside sharing,
  which `salesforce/metadata.test.js` checks.

## Who may open a location

One Salesforce may hold several locations, each with its own staff (D119, D126). Salesforce keeps them
apart (`docs/data.md`, Locations), so a wall doesn't rest on Kvell's own code asking.

This is so in a center not moved over to People and access, and none has been yet. In one that is, super admins decide who
opens what (ACCESS-54 to ACCESS-72), and Kvell itself refuses everyone else, whatever Salesforce shows them. Moving one:

| Threat | Protection | Statement |
| --- | --- | --- |
| Someone moves a center over who shouldn't, or gives themselves access by it. | Only whoever runs the account can open a move, from outside Kvell; the page names every difference, and nothing is moved without a yes to exactly that. Nobody else is shown it. | ACCESS-73, ACCESS-74 |
| A move that stops half way opens something. | It is one save, all or nothing. | ACCESS-75 |
| An older Kvell, put there afterwards, forgets who was removed. | On Cloudflare it can't read what is kept, and writes nothing. On Salesforce the org's own test refuses the deploy. Kvell can't stop a deploy with the tests turned off, or Cloudflare's own copy from before the move being put back. | ACCESS-76 |
| Someone who runs the account makes a super admin quietly. | Only when none can sign in, or on Cloudflare none opened Kvell for 14 days; it works once, and every super admin is shown it. | ACCESS-77 |

In a center not moved over:

| Threat | Protection | Statement |
| --- | --- | --- |
| An admin of one location reads or changes another's records, in Kvell or past it (a report, a list, Salesforce's own pages). | Locations are private, and every record is controlled by its location. Kvell's Apex reads and saves as the admin; the door also refuses any record of another location. | ACCESS-42, HIST-21 |
| An admin lets themselves, or a friend, in. | Only a Kvell overseer's change is taken, checked on the server; the field and the owner can't be set through the door, and Kvell Admin can't edit the field. | ACCESS-43 |
| Someone learns which locations there are, or who could be let in. | One they can't open is answered exactly as one that isn't there; having none to open says only that. Who could be chosen is told to overseers alone. | ACCESS-42, ACCESS-46, ACCESS-47 |
| Someone who isn't an admin of the location (a stranger, or an admin of another location) mails its address. | No reply and nothing saved; one support-log line flags it as suspicious with the sender's address only, at most 20 an hour. | ACCESS-51 |
| A forwarded email lands in another location because the address runs as someone who opens them all. | Each location has its own secret address (D242); mail acts only on the location whose address it came to, and only from an admin who can open that location. | LEAVE-76, ACCESS-50 |
| Someone outside learns or guesses Kvell's address, or forges a sender. | Each address has a short part the center chooses before the @ and a long random part Salesforce generates after it, which keeps it secret (ACCESS-50); mail to an address no location holds, or two hold, is dropped unanswered and logged without its content. Forged senders are stopped by Salesforce's SPF and DKIM check, which drops mail that fails it, and the sender must then still be an active Kvell admin who can open that location (or, where allowed, one active teacher there). The envelope's sender isn't compared with the From line: forwarding and mail gateways rewrite it, and a forger can set both. A center replaces an address by making a new one and turning the old one off. | ACCESS-50, ACCESS-25, ACCESS-49 |
| A location, and its history, is deleted. | Kvell's door removes only an empty one, or one that same admin opened from a Kvell file and nobody has changed since (in Kvell or past it), for an admin who can open it and another. An overseer could from Salesforce's own pages, since Salesforce gives Delete with Modify All. Either way it is refused while the location has teachers, rooms or time-off requests. | ACCESS-45, ACCESS-48, DATA-41, FILE-10 |

What this doesn't cover: a Salesforce administrator (or anyone with View All Data) sees everything, as
in any Salesforce; a location's owner can share it from Salesforce's own pages; and if the org uses roles,
people above an owner see the owner's locations ("Grant Access Using Hierarchies", which a custom object
has ticked unless someone unticks it). "Who can open this location" lists whoever that lets in. An
ordinary location is shared with everyone inside the org, by Kvell's own Apex; without Kvell Admin that
opens nothing.
