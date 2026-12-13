---
name: screen-check
description: The screen check (D164). It takes pictures of each main screen in Kvell's preview at computer, laptop and phone sizes and under a Salesforce-like header, scrolled top, middle and bottom where long, and compares them with the approved pictures kept in the repository. Use to run the check, to read a failure, or to accept new pictures after a change that is meant to look different. mac-checks runs it before every merge.
---

# The screen check

First read [the rules for every skill](../../README.md#rules-for-every-section) and [this section's](../README.md#rules).

Tests can pass while a screen looks wrong. A list can slide under a pinned box, or columns can fall out of
line. This check catches that kind of change. Every picture must match its approved one, or a person looks.

What it takes is listed in `screens.mjs`:

- Today, and Today with a stand-in list open
- Coverage by room, by week and by teacher
- Calendar and Rooms
- Teachers with a person open
- Time off and To send
- Setup, and Setup's New school year

All of them are taken with the demo center at three sizes:
- 1440 by 900 (a computer);
- 1280 by 720 (a short laptop);
- 375 by 812 (a phone).

Some are taken at two more sizes, listed in `SIZES`:
- 1024 by 768, where the right column is at its narrowest: Today, the stand-in list, Coverage by room,
  Teachers with a person open, and Time off.
- `salesforce-1440`: 1440 by 900 under a fixed 138px header, as Salesforce shows Kvell, so what sticks
  must stick below it. Today, the stand-in list, and Teachers with a person open.

A page longer than the window is also taken at its bottom, and a very long one at its middle. The names
say which: `1440-today-stand-in-middle.png`.

The approved pictures are in `approved/`. A run's own pictures go to `.screen-check/` at the top of the
repository, which git ignores.

## 1. Run it

1. From Kvell's folder (`npm install` once first), build the preview: `npm run preview:build`.
2. Run `npm run screens`. It starts one headless Google Chrome and serves the preview itself, so nothing
   else needs to be running. It takes about two and a half minutes. On a shared computer, don't run it at
   the same time as another heavy job.
3. It ends with one of three results, then the Chrome version it used:
   - "all N pictures match": nothing on the screens changed.
   - "N of M pictures changed", then a list: go to step 2 below.
   - "could not finish", and why. For example, the preview didn't load, the page reported an error, or
     Chrome stopped answering. Nothing was compared; fix the cause and run it again. A run never waits
     forever: each step to Chrome gives up after 30 seconds, and the whole run after 10 minutes. Stopping it
     with Ctrl-C closes Chrome and cleans up.

`mac-checks` runs the same check after the build, so a pull request can't pass with a screen changed and
not accepted.

To take only some screens while working, add `-- --only today,rooms`; it takes the screens whose names
start so. A full run is still needed before merging.

## 2. Read a failure

1. Open `.screen-check/report.txt`. It lists each changed picture and why:
   - **pixels differ**: the screen looks different.
   - **a different size**: should not happen, since every picture is the window's size.
   - **new**: there is no approved picture yet.
   - **no longer taken**: a screen or a scroll position went away.
2. For each one that differs, look at three pictures side by side:
   - `skills/test/screen-check/approved/<name>.png`, the approved picture;
   - `.screen-check/current/<name>.png`, this run's picture;
   - `.screen-check/diff/<name>.png`, with the differences marked in red.
3. Decide, picture by picture:
   - **Meant:** the change you made, and it looks right. Look at the whole picture, not only the marked
     part. Check for anything clipped, hidden under something pinned, overlapping, cramped while room
     sits empty, or columns out of line.
   - **Not meant:** fix the screen, then run it again.

The check is steady: the same screens give the same pictures. It uses the preview's own day (Monday
7 December 2026) at 8:00 AM New York time, reduced motion, no focus, no caret, and no scroll bars. If a
picture changes when nothing was changed, that is a fault in the check, not in Kvell. Report it rather
than accepting it.

### After Chrome updates

Google Chrome updates itself, and a new version can draw text or edges a pixel differently, so many
pictures change at once with nothing changed in Kvell. The report's last line names the version, and
says so when it differs from the one the approved pictures were taken with (`approved/chrome-version.txt`).
Then:

1. On `main`, with nothing else changed, run `npm run screens`.
2. Look over the differences. They should be small and everywhere (letters, edges), not one screen
   laid out differently.
3. If so, accept them all (section 3) in a pull request of their own. Name the new Chrome version in it.
   If one screen is laid out differently, that is a real change: report it.

## 3. Accept new pictures

Only when every listed change is meant:

1. Run `npm run screens:accept`. It takes every picture again and makes them the approved ones. It also
   removes approved pictures nobody takes any more, and records the Chrome version in
   `approved/chrome-version.txt` (not with `--only`).
2. Look at each new or changed picture in `approved/` (`git status` lists them).
3. Commit them in the same pull request as the change, so the reviewer sees the before and after in it.
   Say in the pull request which pictures changed and why.

Never accept pictures just to make the check pass.

## 4. Add a screen

1. Add a line to `SCREENS` in `screens.mjs`:
   - its `name`;
   - `wide`, the steps that open it, using the helpers in `check.mjs`'s `PRELUDE`;
   - `phone`, only if a phone opens it differently;
   - `center`, only if another example center shows it better;
   - `phoneTop`, only if a phone's top picture should start lower than the page's top.
2. To take it at the 1024 or Salesforce size too, add its name to that size's `only` in `SIZES`.
3. Run `npm run screens:accept -- --only <its name>`, look at its pictures, and commit them.
