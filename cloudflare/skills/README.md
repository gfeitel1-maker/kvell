# Cloudflare

Kvell shared by several admins, on the center's own Cloudflare account (D142,
`docs/protocol/cloud.md`). Checked 2026-12-11 on a Mac, with Cloudflare's local tool (wrangler 4.173.1),
and put on a real account with Access in front of it on 2026-12-12 (the builders' own, at its
`workers.dev` address).

**Level:** Part.

## What it is

Cloudflare runs small programs (Workers) and keeps their records (Durable Objects, SQLite inside).
Kvell uses the free plan: 100,000 requests a day, and up to 5 GB kept, by Cloudflare's own limits
pages (checked 2026-12-11). Cloudflare Access, which signs people in, is free for up to 50 people. The
center agrees to Cloudflare's terms when it makes its account; that is the center's to do, never a
builder's or an agent's.

## Putting Kvell there

[put-kvell-on-cloudflare](put-kvell-on-cloudflare/SKILL.md) puts Kvell on a center's account and
turns Access on in front of it (CLOUD-6). To try a change first,
[run-kvell-cloud-here](run-kvell-cloud-here/SKILL.md) runs it on a Mac, with nothing sent to Cloudflare.
Taken back by deleting the Worker (`kvell`) in the center's Cloudflare dashboard, which deletes what it
keeps too: download a Kvell file first.

**The trial site** is not a center's Kvell: it is the preview with its example centers (`core/preview`), built by
`npm run trial:build` into `cloudflare/trial/public/` and served as plain files by its own Worker,
`kvell-try`, on the builders' own account, to anyone with the link (D202). It runs wholly in the
visitor's browser and keeps nothing; a reload starts the example center again (CLOUD-580 to
CLOUD-582). Put online by [put-trial-online](put-trial-online/SKILL.md). Checked on this Mac with
Cloudflare's local tool (wrangler 4.173.1) on 2026-12-18; online on the builders' own account, last
put there from main on 2026-12-20 (D231). The builders' own app and the trial site are put live by
[deploy-main](../../skills/deliver/deploy-main/SKILL.md).

## Signing in, and who sees what

Cloudflare Access signs each admin in, with the ways the center turns on there (a one-time code by
email is the simplest); Kvell checks Access's signed note on every request and answers nobody else
(CLOUD-1). Each admin is known by their email; their first name is its first part, up to a dot,
dash, underscore or plus. The overseers are the emails named in the `KVELL_OVERSEERS` setting (D243);
when it is empty, nobody (CLOUD-4), and when it holds anything but emails (`everyone`, `*`, a domain),
nobody either, said in the Worker's log (CLOUD-8). The settings are kept in
Cloudflare, sent there by [put-kvell-on-cloudflare](put-kvell-on-cloudflare/SKILL.md), and putting
Kvell there again keeps them. Kvell's address is its `workers.dev` one, with Access in front of it. Locations kept to the people chosen work as in Salesforce (ACCESS-42 to ACCESS-48), among
the admins who have signed in at least once. Someone taken out of Access can't get in, but stays in
Kvell's list of people.

That is a center not moved over. One can be moved to **People and access**, once and for good, by whoever runs its
Cloudflare account: super admins then decide who opens what, and `KVELL_OVERSEERS` does nothing (ACCESS-54 to
ACCESS-77, CLOUD-4). How: [move-over-cloudflare](move-over-cloudflare/SKILL.md). No center has been moved.

## Where the records are kept

One Durable Object, `KvellPlace`, on the center's account, with its own SQLite storage, kept as on one
computer (`core/door/kept.ts`). Every call from every admin is answered there, one at a time, through the
one door (the record keeper in Rust, `core/door/rustDoor.ts` over `core/door/kvellDoor.wasm`; a refusal leaves it open; if the
keeper itself fails, it is opened again from what is kept, CLOUD-7), and kept before it answers (CLOUD-2, CLOUD-3). One call takes at most 10 MB (a Kvell file's largest kind of
record comes in one); a history entry or state too large for one Cloudflare value (2 MB) is kept in pieces. Cloudflare can
reach it, as it can anything on its servers; so can anyone the center lets into its Cloudflare account.

## Email and the time-off form

Email isn't built yet: no email goes out. The screens offer Email greyed, "not available now", and every
message goes by Copy (`cloudflare/part.ts`, MSG-800 to MSG-802); one kept by Email from before is shown as
Copy, and one sent by Email anyway is marked failed, saying to copy it (CLOUD-5). Forwarded requests don't
come in: Setup shows Kvell's email address greyed, "not available now", and Time off shows no address (MSG-803).

The teacher's time-off form is built (CLOUD-550, FORM): `/form/<a location's key>` is a page holding
only the form, and `/form/<a location's key>/send` its one call; both answer without a sign-in once the
center lets `/form/` past Access, and nothing else does. Each location's key is made and kept by Kvell
itself, in the place's own storage beside the records (D241, D269, CLOUD-551, CLOUD-552): turning the
form on in Setup makes it, Setup shows the link with Copy and Make a new link, a wrong or missing key is
answered as an address that isn't there, and making a new link stops the old one at once. Search engines
are asked to list nothing (a header on every answer, the page's own tag, `/robots.txt`). It ships off
twice over: Access stands in front of the addresses until the center's person adds `/form/` as a public
path, and each location's form is off until Setup's "Teachers can send requests on the form page" is
ticked. Both are the center's own steps, in [put-kvell-on-cloudflare](put-kvell-on-cloudflare/SKILL.md),
"The teacher form"; Setup says the Access step is needed, in plain words. The checks, the limits
(3 a day from one address, 50 a day at a location) and the refusals are the record keeper's, as
Salesforce's. A request is saved as made by "the teacher form", in the history too, and no admin can
undo it (set it aside instead). Its day and the daily limits are counted on the location's clock.

## Backups, and leaving

Cloudflare's docs say a Durable Object's SQLite can be put back to any moment in the last 30 days;
whether the free plan includes that is not known yet. Setup's History, "Back up or move", saves and opens a
Kvell file as everywhere (FILE-1 to FILE-10); that is the backup to keep, and how a center leaves.
Never put back Cloudflare's own copy from before a center was moved over: everyone removed since would come back with it.

## What doesn't work here

MSG statements about email, API (the AI connector), and everything Salesforce's own pages do.
The teacher form has been tried only on this Mac (run-kvell-cloud-here), never on a real account:
letting `/form/` past Access is written from Cloudflare's docs and not yet tried. Making a new form link
isn't kept in History here (FORM-27 on Salesforce keeps it): the record keeper keeps only changes to
records, and the keys are kept beside them, not in them (D269).
It has run on Cloudflare for real once, with one admin signed in through Access; letting in single
email addresses (Cloudflare's Zero Trust) hasn't been tried. Putting a newer Kvell over one already there has been done once (2026-12-20, the
builders' own account) but not yet checked by anyone signing in. A center with no time zone set is read in UTC. Two admins
working at once has been tested with made-up calls, not yet by two people. Moving a center over, and naming a super
admin again, have been tried on this Mac with made-up centers (2026-12-24), never on a real account.

## Skills

First read [the rules for every part](../../MENU.md#rules-for-every-part).

| Skill | Use it to |
|---|---|
| [put-kvell-on-cloudflare](put-kvell-on-cloudflare/SKILL.md) | Put Kvell on a center's Cloudflare account, with Access signing its admins in |
| [run-kvell-cloud-here](run-kvell-cloud-here/SKILL.md) | Run Kvell on Cloudflare on this Mac, with a made-up center |
| [put-trial-online](put-trial-online/SKILL.md) | Put the trial site (the example centers, open to anyone with the link) on the builders' own account |
| [move-over-cloudflare](move-over-cloudflare/SKILL.md) | Move a center over to People and access, once; or name a super admin again when all are lost |
