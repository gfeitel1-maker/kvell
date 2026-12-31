---
name: run-kvell-cloud-here
description: Use to rehearse the Cloudflare app locally on macOS with synthetic data.
---

# Run Kvell on Cloudflare, on this computer

## When to use

Rehearse the Cloudflare app locally on macOS.

## Inputs

Pinned runtime, local Cloudflare dependencies, an unused port and synthetic data.

First read [the rules for every skill](../../../skills/README.md#rules-for-every-section), [every part's](../../../MENU.md#rules-for-every-part) and [this part's sheet](../README.md).

## Allowed changes

Use only the isolated local store and processes started for this rehearsal.

## Execute

For an agent or a builder with a shell and Node, in the kvell folder. What it promises is
`docs/protocol/cloud.md`. Cloudflare's local tool runs the same Worker and Durable Object as
Cloudflare would, on this computer only; no account is needed and nothing leaves the computer.

0. **Node.** Building Kvell's code needs Node 22.13 or newer (`.nvmrc` has the version it is checked with, 22.23.5); an older one says so in a sentence.
1. **Install the local tool, once.** `(cd cloudflare && npm install)` (wrangler, about 150 MB, in
   `cloudflare/node_modules`).
2. **Name the person here.** Make `cloudflare/.dev.vars` with two lines,
   `KVELL_LOCAL_PERSON=<a made-up email>` and `KVELL_OVERSEERS=<the same email>` (named emails
   only: `everyone` makes nobody an overseer, CLOUD-8). The local tool reads it;
   it is never sent to Cloudflare, and Kvell takes the person only for this computer's own address
   (CLOUD-1). Without it, Kvell answers nobody.
3. **Build and start.** `npm run cloudflare:build`, then, in `cloudflare/`, in the background:
   `npx wrangler dev --ip 127.0.0.1 --port 8787 --persist-to <an empty folder>`. Without
   `--persist-to` it keeps the center in `cloudflare/.wrangler/`.
4. **Open it** at `http://localhost:8787`, and give it a made-up center: it opens on the first setup's box; choose the preview's example
   spreadsheet (`core/preview/examples/maple-street-center.xlsx`) or "Start by hand" and work through the four cards, or "Open a Kvell file" with a test center's file (never a real center's).
5. **Try the change.** After a change to the doorway to the rules or the frame, first open This week,
   Coverage (a day with someone out) and Assign cover with the browser's console open: each must draw,
   with no error there (`skills/change/update-every-part` step 5). Saving is real, in the folder from step 3. Email isn't sent; a message fails,
   saying to copy it (CLOUD-5).
6. **Check it kept.** Stop it (Ctrl+C, or end the process), start it again with the same folder,
   reload, and see that everything is still there.
7. **The teacher form** (CLOUD-550). In Setup, Your Center, tick "Teachers can send requests on
   the form page": the location's link shows under it (CLOUD-552). Choose **Copy**, and open the link in a
   private window (so no sign-in comes with it): it shows only "Ask for time off" and its fields. Send a request with a made-up
   address; after "Thanks, your request was sent." it is on Time off as New. Here the form answers
   without Access because nothing stands in front of this computer's address; on a center's account
   Access does, until the center lets `/form/` past it. **Make a new link**: the old link now answers
   as an address that isn't there, and the new one opens the form.
8. **Two admins.** One `.dev.vars` names one person. To try two, use the tests
   (`node --test cloudflare/cloud.test.mjs`), which sign in several made-up admins.
9. **Try a move to People and access** ([move-over-cloudflare](../move-over-cloudflare/SKILL.md)), with made-up people only. One person is signed in at
   a time: change `KVELL_LOCAL_PERSON` and start it again with the same folder to be someone else, so that several have come. Then put its settings
   (`KVELL_MOVE`, later `KVELL_NEW_SUPER_ADMIN`) in `.dev.vars`, a line each, where the skill sends them to Cloudflare. The Worker's log is what the local tool prints.
10. **Clean up.** Stop it and delete the folder, and `cloudflare/.dev.vars`.

## Verify

Open the local app, save a fictional change and check it after reload.

## Recover

Stop your local process. Preserve failed state separately before rebuilding a disposable store.

## Hand back

Report the local URL, fixture and reload result. Identify any remaining process.
