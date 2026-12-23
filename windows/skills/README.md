# Windows

Kvell on one computer, with no outside service at all (D141, `docs/protocol/desktop.md`). Checked 2026-12-11
on a Mac; not yet on Windows.

**Level:** Part.

## What it is

The center's own computer. Nothing to pay and no terms to agree to: Kvell runs on Node (22.18 or newer to run from its source; Kvell.exe carries its own) (free, MIT
licence), packed inside the program. Windows may warn the first time it opens, because the program
isn't signed (D16: no paid certificate).

## Putting Kvell there

[build-windows-program](build-windows-program/SKILL.md) makes `Kvell.exe`; [run-kvell-here](run-kvell-here/SKILL.md)
starts it from its source, to try a change. Taken back by deleting the
program; the center's file stays in its folder (below) until that is deleted too.

## Signing in, and who sees what

No sign-in: whoever is signed in to the computer is the one admin. Only that computer can reach
Kvell, and only through the page Kvell opens (DESK-1), or a program run by the same person, which
can read the key Kvell keeps in its folder. Several people, and several locations kept
apart for different people, are not possible here yet.

## Where the records are kept

One SQLite file, `kvell.db`, in the person's own folder: `%LOCALAPPDATA%\Kvell` on Windows,
`~/Library/Application Support/Kvell` on a Mac (DESK-4). The door is `core/door/memoryDoor.js`, saved
after every change (DESK-2). Anyone who can open that folder on the computer can read it.

## Email and the time-off form

Not built yet: no email goes out. The screens offer Email greyed, "not available now", and every message goes by Copy (`windows/part.js`, MSG-800 to MSG-802); one sent by Email anyway is marked failed, saying to copy it (DESK-5); Kvell's email address is greyed, "not available now" (MSG-803), forwarded
requests don't come in, and there is no form online.

## Backups, and leaving

Nothing is kept anywhere else. Setup's History, "Back up or move", saves and opens a Kvell file as everywhere
(FILE-1 to FILE-10); that is the backup to keep. Copying the folder while Kvell is closed is one too.

## What doesn't work here

MSG statements about email, FORM, API (the AI connector), the ACCESS statements about several
people, and everything Salesforce's own pages do. DESK-7 (the one Windows program) isn't proven
until it has run on Windows. Printing and texting the day's plan haven't been tried here by hand.

## Skills

First read [the rules for every part](../../MENU.md#rules-for-every-part).

| Skill | Use it to |
|---|---|
| [build-windows-program](build-windows-program/SKILL.md) | Build Kvell.exe, Kvell on one Windows computer |
| [run-kvell-here](run-kvell-here/SKILL.md) | Start Kvell on one computer from its source, with a made-up center |
