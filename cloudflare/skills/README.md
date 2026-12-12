# Cloudflare

Kvell shared by several admins, on the center's own Cloudflare account (D142,
`docs/protocol/cloud.md`). Checked 2026-12-11 on a Mac, with Cloudflare's local tool (wrangler 4.173.1);
not yet put on a real account.

**Level:** Part.

## What it is

Cloudflare runs small programs (Workers) and keeps their records (Durable Objects, SQLite inside).
Kvell uses the free plan: 100,000 requests a day, and up to 5 GB kept, by Cloudflare's own limits
pages (checked 2026-12-11). Cloudflare Access, which signs people in, is free for up to 50 people. The
center agrees to Cloudflare's terms when it makes its account; that is the center's to do, never a
builder's or an agent's.

## Putting Kvell there

Not written yet (CLOUD-6, planned): a skill on this shelf will put Kvell on a center's account and
turn Access on in front of it, once that has been done for real. Until then,
[run-kvell-cloud-here](run-kvell-cloud-here/SKILL.md) runs it on a Mac, with nothing sent to Cloudflare.
Taken back by deleting the Worker (`kvell`) in the center's Cloudflare dashboard, which deletes what it
keeps too: save a Kvell file first.

## Signing in, and who sees what

Cloudflare Access signs each admin in, with the ways the center turns on there (a one-time code by
email is the simplest); Kvell checks Access's signed note on every request and answers nobody else
(CLOUD-1). Each admin is known by their email; their first name is its first part, up to a dot,
dash, underscore or plus. The overseers are the emails in the `KVELL_OVERSEERS` setting, or every
admin when it says `everyone`; when it is empty, nobody (CLOUD-4). The settings are kept in
Cloudflare's dashboard, and putting Kvell there again keeps them (`keep_vars`). Kvell also answers at
its `workers.dev` address, where it checks Access's note just the same. Locations kept to the people chosen work as in Salesforce (ACCESS-42 to ACCESS-48), among
the admins who have signed in at least once. Someone taken out of Access can't get in, but stays in
Kvell's list of people.

## Where the records are kept

One Durable Object, `KvellPlace`, on the center's account, with its own SQLite storage, kept as on one
computer (`core/door/kept.js`). Every call from every admin is answered there, one at a time, through the
one door (`core/door/memoryDoor.js`), and kept before it answers (CLOUD-2, CLOUD-3). One call takes at most 10 MB (a Kvell file's largest kind of
record comes in one); a history entry or state too large for one Cloudflare value (2 MB) is kept in pieces. Cloudflare can
reach it, as it can anything on its servers; so can anyone the center lets into its Cloudflare account.

## Email and the time-off form

Not possible here yet: no email goes out (an email message is marked failed, saying to copy it and
send it another way, CLOUD-5), forwarded requests don't come in, and there is no form online.

## Backups, and leaving

Cloudflare's docs say a Durable Object's SQLite can be put back to any moment in the last 30 days;
whether the free plan includes that is not known yet. Setup's "Back up or move" saves and opens a
Kvell file as everywhere (FILE-1 to FILE-10); that is the backup to keep, and how a center leaves.

## What doesn't work here

CLOUD-6 (putting it on a real account, with Access) isn't done yet, so nothing here has run on
Cloudflare itself, only on the Mac. MSG statements about email, FORM, API (the AI connector), and
everything Salesforce's own pages do. A center with no time zone set is read in UTC. Two admins
working at once has been tested with made-up calls, not yet by two people.

## Skills

First read [the rules for every part](../../MENU.md#rules-for-every-part).

| Skill | Use it to |
|---|---|
| [run-kvell-cloud-here](run-kvell-cloud-here/SKILL.md) | Run Kvell on Cloudflare on this Mac, with a made-up center |
