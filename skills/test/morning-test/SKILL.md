---
name: morning-test
description: Use to measure a simulated morning absence through coverage, messages and print, or prepare a facilitated admin walkthrough.
---

# The real-morning test

## When to use

Measure the work of handling a morning absence.

## Inputs

Synthetic center, scenario, browser and baseline counts.

First read [the rules for every skill](../../README.md#rules-for-every-section) and [this section's](../README.md#rules).

## Allowed changes

Use disposable preview state. Keep real messages and staff data out of the rehearsal.

## Execute

The question it answers: when a teacher calls in sick at 6:40 AM on a weekday, how much work does
Kvell make the admin do before the day is safe, and where does the admin get stuck? It has two parts:

- **The automated morning** (`morning.mjs`): headless Chrome plays the admin in the preview with real
  mouse clicks and key presses, and counts everything.
- **The session with a real admin** (`facilitator-guide.md`): the same morning, 30 minutes, on the
  made-up center, watched and written down.

Only invented data is ever used: the preview's example centers (`core/preview/centers/`, D95). Nothing is
saved anywhere; the preview forgets every change on reload.

### Run the automated morning

1. Build the preview: `npm run -s preview:build`.
2. Serve it, from the repository root: `python3 -m http.server 5310 --directory core/preview --bind 127.0.0.1`
   (any free port works; say which with `PORT`). Start it in the background.
3. Run, from the repository root:
   ```
   PORT=5310 DEBUG_PORT=9335 node skills/test/morning-test/morning.mjs .shots/morning/link-1440 1440 900
   ```
   - `CENTERS=demo,split` runs some centers only (default: demo, split, large, messy).
     `cycle` and `locations` can be named too; `locations` plays the morning in the first location the preview opens on.
   - `ROUTE=today` goes from Time off to This week's rooms short instead of the link Time off offers after Save; a room chosen there opens its pop-up over This week, which closes after one cover (SHOW-70).
   - `AX=1` also writes, per screenshot, what a screen reader is told and anything cut off; a line
     `CUT OFF on …` is a defect.
   - Run it again at `1024 768`: narrower windows change the panels.
   - One Chrome at a time on a shared Mac: run the sizes one after the other, never in parallel.
4. Stop the server. Never commit `.shots/`.

A run takes about 30 seconds per center. It uses one headless Chrome and the preview server.

### What it does, step by step

For each center it opens `?center=<key>` fresh and:

1. **Picks who calls in sick.** Scenario setup, not counted: the teacher working in a room today whose
   whole-day absence leaves the most rooms short, worked out with the coverage rules
   (`planDay`, asked of the rules as every part ships them, `kvellRules.resource`).
2. **Records the absence** as the admin would after the call: Time off, the Absences tab, then
   Record absence in the top bar (D218), types the name until the teacher is among five matches, chooses them, picks Sick, Save.
3. **Covers every short room.** It follows the way on the screen offers (the link after Save, then
   "Next room under" on the board). The room's pop-up stays open after each cover and moves on to the
   room's next short time (D191); once the room has none, it presses Close and takes "Next room under". In the room's pop-up, Search shows nobody until something is
   typed (D187), so it types each vowel in turn to see who there is, then chooses **only from the one
   fact each card says** (Kvell suggests no one, D23), in this order:
   - free for the whole gap;
   - in a room with one to spare;
   - free or spare for part of the gap;
   - someone not scheduled (who must be phoned and asked);
   - someone whose break or planning time it takes;
   - otherwise whoever's move leaves the fewest short.
   Never someone absent, already in the room or double-booked. Ties keep the cards' A to Z order. It
   types their name, chooses their card, then the gap. When the pop-up asks first about a break or
   planning time in those times (ACT-83), it presses Skip it and notes the question. A cover counts as
   saved when the pop-up, still open, says "<name> is now covering" once for each piece of the gap
   (D200).
4. **Reviews and sends every drafted message** in To send: opens each one, uses Kvell's text when the
   day changed after an edit, then Send, or Copy the text and Mark as sent when it can't be emailed.
5. **Prints the daily plan** from This week (the print dialog is stubbed) and saves what would print as
   `daily-plan.pdf`, counting its pages.

At the end it checks with the coverage rules that no room is short. A center that isn't fully
covered says `NOT FINISHED`. A click that saves nothing stops the run with the reason, so a fault in
the test is never counted as the app's.

### What it reports

Per center, on screen and in `results-<route>-<width>.json`:

- **clicks, keystrokes, screens visited** (in order), covers made, messages sent, pages printed;
- **seconds**: the run's wall time, the app's own share (wall time minus the test's pauses and
  screenshots), and an **estimate for a person** (keystroke-level model: 1.3 s per click, 0.28 s per
  key, 1.35 s to think on each new screen or choice, 0.5 s per cover option read before the one chosen);
- each phase separately (record absence, cover rooms, send messages, print plan);
- each cover: the stretch, the teacher chosen, the facts that decided it, and how far down the list
  they were;
- **GAP lines**: every moment the admin needed something the screen didn't give (who can be phoned,
  where to go next, a way on hidden under a panel, a message that can't be
  emailed);
- a numbered screenshot per step in `<outDir>/<center>/`.

### Reading the results

- Compare the same center, size and route before and after a change: fewer clicks, fewer options
  read and fewer GAP lines are the goal.
- The estimate for a person is a model, not a measurement. Only the session with a real admin
  measures a real morning.
- The preview's now line shows the real clock, not 6:40 AM; the scenario's time is in the story only.

### The session with a real admin

`facilitator-guide.md` in this folder is the script for a 30-minute session: setup, consent, the
scenario to read aloud, what to watch, the questions afterwards and the sheet to fill in.

## Verify

Confirm the intended absence, coverage, message and print outcomes before comparing counts.

## Recover

Capture the first blocked action. Restart with the same fixture and label interrupted runs separately.

## Hand back

Report completed tasks, actions, elapsed time and points of confusion per fixture.
