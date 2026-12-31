---
name: build-windows-program
description: Use to package Kvell.exe for one Windows computer and verify the deliverable.
---

# Build the Windows program

## When to use

Package the Windows single-computer edition.

## Inputs

Approved source, pinned build tools and a clean output directory.

First read [the rules for every skill](../../../skills/README.md#rules-for-every-section), [every part's](../../../MENU.md#rules-for-every-part) and [this part's sheet](../README.md).

## Allowed changes

Create the executable and package artifacts. Leave the owner’s data file untouched.

## Execute

Kvell.exe is Node for Windows with Kvell's server and screens packed inside (Node's "single
executable application"). It is built on a Mac or Linux computer; nothing here needs Windows except
step 5.

1. **Know the version.** `node -v` in the kvell folder. Both Node files below must be this version.
2. **Get the two Node files, with the person's yes** (downloads need it), from `https://nodejs.org/dist/<version>/`,
   each into its own new folder:
   - `win-x64/node.exe`, which becomes Kvell.exe;
   - the official build for the computer you build on (for a Mac with Apple silicon,
     `node-<version>-darwin-arm64.tar.gz`, then unpack it). A Node installed by Homebrew can't build
     programs ("Single executable application is disabled"), so it won't do.
   Check each with `shasum -a 256 <file>` against the same name in `SHASUMS256.txt` from that folder.
   A file that doesn't match is deleted, never used. This catches a broken download, not a forged
   one; `SHASUMS256.txt.sig` checks that too, where `gpg` and Node's release keys are installed.
3. **Build.** `windows/skills/build-windows-program/build.sh <official node> <node.exe> <folder>/Kvell.exe`.
   It builds the screens and server (`npm run windows:build`) and writes the program.
   `file Kvell.exe` should mention `PE32+ executable` and `MS Windows`.
4. **Check on this computer.** Build the same for this computer, giving the official node as the
   node to pack too: `windows/skills/build-windows-program/build.sh <official node> <official node> <folder>/kvell-here`;
   on a Mac, then `codesign --sign - --force <folder>/kvell-here`. Run it with
   `KVELL_DATA=<an empty folder> KVELL_NO_BROWSER=1 <folder>/kvell-here`, open the address in
   `<that empty folder>/running.json`,
   and see the first setup's box ("Bring in your spreadsheet"). Run it again: it says Kvell is already open, and starts nothing.
5. **On Windows.** Copy Kvell.exe there and double-click it. Windows may say it protected the
   computer: "More info", then "Run anyway". A black window says Kvell is open, and the browser opens
   at Kvell. Closing that window stops Kvell, after saving. The file is in `%LOCALAPPDATA%\Kvell`.
   Kvell.exe can't check which version of Node it packs: step 2 is what makes sure.
6. **Give it to the center** as the one file. Never with a `kvell.db` from anywhere else.

## Verify

Launch the package on Windows with fictional data and confirm a saved change survives reopening.

## Recover

Keep the previous executable and compatible data together. Isolate build failures before replacing anything.

## Hand back

Provide artifact location, checksum, tested platform and any unverified Windows behavior.
