---
name: run-kvell-here
description: Use to run and test the single-computer edition from source with a local data file.
---

# Run Kvell on this computer, from its source

## When to use

Run the single-computer edition from source.

## Inputs

Pinned Node, dependencies, a free local port and isolated synthetic storage.

First read [the rules for every skill](../../../skills/README.md#rules-for-every-section), [every part's](../../../MENU.md#rules-for-every-part) and [this part's sheet](../README.md).

## Allowed changes

Start a local instance and change only disposable test records.

## Execute

For an agent or a builder with a shell and Node, in the kvell folder. What it promises is
`docs/protocol/desktop.md`.

0. **Node.** Running from source needs Node 22.18 or newer (`.nvmrc` has the one Kvell is checked with, 22.23.5; building alone needs 22.13).
   An older Node is told so in a sentence by `npm run windows`; Kvell.exe carries its own Node.
1. **Build.** `npm run windows:build` (the screens and the server, into `windows/dist/`). Again after
   any change to the screens or `windows/`.
2. **Start it with a folder of its own**, never the person's real one:
   `KVELL_DATA=<an empty folder> KVELL_NO_BROWSER=1 npm run windows`, in the background. It says
   "Kvell is open", and where it keeps its file. Without `KVELL_DATA` it uses the person's own Kvell
   folder (DESK-4), which may hold a real center.
3. **Open it.** The address, with its key, is in `<folder>/running.json` (`url`). Open exactly that,
   in one browser tab; the key is new each start, so restarting needs the new address. A page without
   the key says to open Kvell from its own icon. Don't paste the address anywhere else.
4. **Give it a made-up center.** It opens on the first setup's box: choose the preview's example
   spreadsheet (`core/preview/examples/maple-street-center.xlsx`), "Start by hand", or "Open a Kvell file"
   with one saved from the preview or a test center (never a real center's file).
5. **Try the change.** After a change to the doorway to the rules or the frame, first open This week,
   Coverage (a day with someone out) and Assign cover with the browser's console open: each must draw,
   with no error there (`skills/change/update-every-part` step 5). Saving is real: every change is in `<folder>/kvell.db`. Email isn't sent; a
   message fails, saying to copy it (DESK-5).
6. **Check it kept.** Stop it (Ctrl+C where it runs in front, or `kill` the `pid` in `<folder>/running.json`), start it again with the same folder,
   open the new address, and see that everything is still there.
7. **Clean up.** Stop it and delete the folder. Nothing else was written but what a browser keeps
   for that address (the location last shown).

Its automatic tests: `npm run -s windows:build`, then `node --no-warnings --test windows/server.test.mjs` (the file and the server; unbuilt, Kvell says to build first)
and `npx sfdx-lwc-jest -- --maxWorkers=2 core/door` (each call the screens make).

## Verify

Open the local address and verify a synthetic edit after restarting with the same test storage.

## Recover

Check the port and selected file before restarting. Stop only the process you launched.

## Hand back

Return the launch command, test storage location, restart result and cleanup status.
