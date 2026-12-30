# Technician details

A director can inspect a technician's role and placement and resume browsing.

## Sub-features

- `technicians-list` locates Rae Stone.
- `technicians-record` verifies role and placement.
- `technicians-return` restores keyboard focus.

## How to get to it (user POV)

Choose Technicians in the Facilities sidebar and select Rae Stone in the directory.

## Driving it with Chrome

Preconditions: Doctor passed. The synthetic directory includes Rae Stone.

Run `node .cursor/skills/verify-kvell/drive.mjs technicians ../verify-proof`.

- **Open.** Press Enter on Rae Stone. The visible popup contains Plant operator and Plant room.
- **Return.** Press Escape. The popup disappears and focus returns to Rae Stone.

## Gotchas

The directory row's accessible description can mention the same details.
Only text inside the open popup counts as evidence.
