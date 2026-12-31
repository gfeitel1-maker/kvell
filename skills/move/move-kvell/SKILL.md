---
name: move-kvell
description: Use for location exports, backups or host migration. For installed department storage follow OWNER.md recovery first.
---

# Back up a center's Kvell, or move it somewhere else

## When to use

Back up a location or move to another host.

## Inputs

Confirmed source and destination, storage mode, owner approval and recovery point.

First read [the rules for every skill](../../README.md#rules-for-every-section) and [this section's](../README.md#rules).

## Allowed changes

Export or rehearse in isolation. Keep the original intact until an approved switch.

## Execute

Identify the storage mode before copying anything. For `--install` departments use
[installation recovery](../../../OWNER.md#recover) and stop here. A location export
cannot restore department revisions, grants or shared job links. Continue below
only for editions with location exports.

**"Moving over to People and access" is something else:** the center stays where it is, and super admins decide who opens what. That is
`salesforce/skills/move-over` or `cloudflare/skills/move-over-cloudflare`.

What moves is three things, kept apart: what Kvell does (the protocol, `docs/protocol`), the
center's own changes (`OUR-CHANGES.md` and the `OURS` statements), and its data (a **Kvell file**,
`docs/protocol/file.md`: everything at one location, in no vendor's format).

**You run the move without reading what's in it.** A Kvell file says why people were absent. The
person saves it and opens it, in Kvell, on their own computer. Never open, print, copy, upload or
commit one, or ask for one in the chat. To help with a problem, go by what Kvell says on the screen.

### Back up

In Kvell, **Setup**, **History**, then under **Back up or move**, **Download a Kvell file**. One for each location.
Opened in the same Kvell only to look, it adds a second location: change nothing in it, then remove it
there (**Setup**, **The center**, **Remove this location**). Once changed, it can't be removed.

A Kvell file never holds who may open the location, so it is no copy of that. In a center moved over to People and access, one opened there is a
new location, open to whoever opened it and nobody else.

### Move

**Where another skill here says `kvell` in a command, use the center's own alias** (`sf org list`).

1. Say what will move and what won't. Won't: sign-ins and who may open each location; the email
   address Kvell receives time-off requests at, and the time-off form's link (both are set up
   again); who changed what before the move (the old history stays in the file). Find out who may
   sign in at the new place and what it costs. Those are the person's to agree to, accounts and
   terms included.
2. Put Kvell in the new place. Another Salesforce: `salesforce/skills/deploy-to-org`, with its alias, then give
   each admin the Kvell Admin permission set. One computer, without Salesforce:
   `windows/skills/build-windows-program`, then start Kvell.exe there; it has one admin,
   no email and no form (its sheet, `windows/skills/README.md`, says what else). Cloudflare:
   `cloudflare/skills/put-kvell-on-cloudflare`, without working through its step 9's first setup (step 5
   here opens the files). Anywhere else: its part's sheet, listed in
   `MENU.md`, and "Another backend" below.
3. Bring the center's own changes: deploy their copy, not Kvell as it comes, and run the checks
   (`skills/change/change-kvell`, section 4, step 5). Every `OURS` test must pass there.
4. Choose a quiet time, and ask everyone to stop changing things in the old Kvell. What is changed
   there after the file is saved doesn't move.
5. The person saves a Kvell file for each location in the old Kvell, and opens each in the new one:
   in a new Kvell, the first setup's box, **Open a Kvell file**; after that,
   **Setup**, **History**, then under **Back up or move**, **Open a Kvell file**. Change nothing else there until it has finished. If it
   stops part way, the same person opening the same file again goes on.
6. Kvell checks, and says **Everything arrived** or lists what didn't. Anything listed: stop, and
   find out why before anyone uses it. Then have the person look at today and one teacher's week in both.
7. Set up what doesn't move: who can open each location, the email address, the form's link, where
   the new place has them. The new Kvell starts not moved over to People and access, even when the old one was: have the person write down
   first, from People and access, who opens what and who the super admins are. Whoever was removed there must not be let in at the new place by habit.
8. Keep the old Kvell as it was until the person says they are done with it. Never delete it, or the
   file, yourself.

### Another backend

Kvell comes with Salesforce, on one computer (`windows/`), and on Cloudflare (`cloudflare/`, so far run for real only on the builders' own account). Nearly all of it doesn't know which:
The rules (`core/engine`, shipped as `kvellRules.resource`) and the screens have no Salesforce code. The pieces in `core/screens/lwc/` that know
it are `kvellSalesforceApp` and `kvellTimeOffPage`, which call it by name, and `kvellRecords` and
`kvellFile`, which know its field names; every part answers those names itself (MENU.md, rule 3). Moving to another means building what they talk to:
- **Answering the screens:** `core/door/host.ts` answers every call `kvellSalesforceApp` makes to
  Salesforce, by name and in its shapes, without Salesforce (DESK-6); a new backend answers the same
  calls. Kvell on one computer and on Cloudflare run the screens unchanged that way.
- **Reading and saving:** `core/door/memoryDoor.js` shows all of it in JavaScript, and is the one to
  follow; on one computer it is the door itself, and Cloudflare runs the same door in Rust
  (`core/door/rustDoor.ts` over `core/door/kvellDoor.wasm`). Both save to SQLite after each change
  (`core/door/kept.ts`, used by `windows/store.ts` and `cloudflare/place.ts`).
  `core/door/cases/staticresources/KvellDoorCases.json` is the test: the new one must answer every case the same (the Kvell file's own are in `kvellFile`'s tests).
- **The Kvell file:** give `kvellFile` the four things its first comment lists, and the center's own
  file opens there.
- **Email and the form:** `KvellRequestEmail` and `KvellTimeOffForm` (Apex, in
  `salesforce/force-app/main/default/classes/`) take in time-off requests; on Cloudflare the form is the
  record keeper's (`core/engine/door/src/form.rs`). A move
  without them is fine if the person agrees: they paste requests in instead.
- **Sign-in, and who may see what:** `docs/protocol/access.md`. Salesforce does much of this
  today, so it is the part most easily lost. Nothing may be reachable without signing in but the
  time-off form.

Every statement in `docs/protocol` still has to be true there. Say plainly which ones you couldn't
prove. Keep the data where the center controls it, and say where that is.

Write what you learn about the new place as a part of its own: copy
[part-template.md](../../../docs/part-template.md) to `<part>/skills/README.md` (MENU.md, "Adding to the menu").

## Verify

Compare restored locations, record counts, assignments and access. Check that the source is unchanged.

## Recover

On mismatch, stop the switch and reconcile newer writes using [recovery](../../../OWNER.md#recover).

## Hand back

Record what moved, what stays behind and which access settings need rebuilding.
