# Week navigation

A director can inspect next week and return to the starting week.

## Sub-features

- `week-forward` advances seven days by keyboard.
- `week-back` returns by pointer.

## How to get to it (user POV)

Open the Facilities preview on This week.

## Driving it with Chrome

Preconditions: Doctor passed. The five dates start on December 7.

Run `node .cursor/skills/verify-kvell/drive.mjs week ../verify-proof`.

- **Advance.** Press Enter on Next week. December 14 appears in the date strip.
- **Return.** Click Previous week. December 7 reappears.

## Gotchas

The clock is fixed at launch. Do not substitute today's actual date or
measure success by the date heading alone.
