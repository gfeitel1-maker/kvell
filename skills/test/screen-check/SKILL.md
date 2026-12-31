---
name: screen-check
description: Use after screen changes to compare rendered views with approved references and investigate differences.
---

# The screen check

## When to use

Compare rendered screens against approved references.

## Inputs

Pinned browser, reference set, revision and relevant screen states.

First read [the rules for every skill](../../README.md#rules-for-every-section) and [this section's](../README.md#rules).

## Allowed changes

Generate comparisons. Replace references only with explicit design approval.

## Execute

Tests can pass while a screen looks wrong. A list can slide under a pinned box, or columns can fall out of
line. This check catches that kind of change. Every picture must match its approved one, or a person looks.

What it takes is listed in `screens.mjs`:

- The preview's whole page as it opens, its bar and Kvell under it (SHOW-780, D254), at 1440 and 375 only: before the
  picture the check measures that the bar runs the window's full width at its top in one line, its title one space in
  (where Kvell's own margin is), and the list of screens, or on a phone the title row, starts right under it. Every
  other picture shows the bar too.
- This week, This week with Time off's pop-up of who is out open (D256, at 1440 and on a phone), and This week with an absent person's pop-up open, holding the stand-in list
- This week in the split-shift center, with a split-shift teacher's pop-up open: nobody can take their whole day, so one list for each shift (R40)
- Coverage's day board, its week, and its month (at 1440 and on a phone)
- Calendar and Rooms
- Teachers with a person open, and a teacher's week
- Time off and To send
- Setup, Setup's History (the day's changes, then Back up or move, D262), and Setup's New school year
- People and access, in a made-up center whose access Kvell keeps itself (`access`): a super admin's whole screen, and at 1440 and
  on a phone one request to decide, a removal, an ending and a stepping down before their yes, and what someone in charge of one department sees (`access-casey`);
  and the same with something done from the account that waits to be seen (`access-named`)
- Someone who isn't available (SHOW-820), in a made-up center where three people have a job in two departments (`joined`), at 1440
  and on a phone: Coverage's day, a room's pop-up with one of them chosen, its week, the stand-in list, Time off's pop-up, a
  teacher's card and week, the hours for payroll, and (`joined-both`) the line that times may have changed; and the Daily summary printed
- The move to People and access, in made-up centers (`core/preview/centers/move.js`), at 1440 and on a phone: an ordinary one, one with
  everything to answer, the same ready for the yes, the check after it, and Setup's two quiet lines (the move's, and "Let someone else use Kvell" in a center one person runs)
- The first setup in the empty center: its box, and its four cards after "Start by hand"
- Coverage with the menu folded to icons, its counts as badges on them (D206), at 1440 only
- In the center whose schedules repeat over several weeks (`cycle`): Coverage's day, Teachers with a person open, and the Calendar with a meeting open
- On a phone only: This week, a teacher's week and a room's week each moved on a week, and Time off's Absences

On every screen in the frame, at every size, the check also measures one spacing rule (SHOW-763, D239) before
taking its pictures: the top bar's left edge and the leftmost card's under it must be one place (`LINE_UP` in
`screens.mjs`). The same check holds the top bar's controls apart (D257): the date between its arrows, the week of the
cycle and the views' controls, side by side, must be at least the house spacing (8px) apart, never touching. A screen out of line stops the run ("could not finish"), naming the screen and both edges: fix the
frame or the screen, never the pictures.

All of them are taken with the demo center (the 10-room school, D274; the split-shift one with the split-shift center, the cycle ones with the cycle center, People and access with the access one, the move with its own, the first setup with the empty one), This week chosen first (Kvell opens on it), at three sizes:
- 1440 by 900 (a computer);
- 1280 by 720 (a short laptop);
- 375 by 812 (a phone).

Some are taken at two more sizes, listed in `SIZES`:
- 1024 by 768, where the right column is at its narrowest: This week, the stand-in list, Coverage by room,
  Teachers with a person open, a teacher's week, Time off and Setup.
- `salesforce-1440`: 1440 by 900 under a fixed 138px header, as Salesforce shows Kvell, so what sticks
  must stick below it. This week, the stand-in list, and Teachers with a person open.

On paper too (D248, `PRINTS` in `screens.mjs`): This week, Coverage's day (which prints the Daily summary), week
and month, the Calendar, Rooms, Teachers and a teacher chosen, Time off, To send, Setup, its History, and This week's two plans
(All rooms and Daily summary), all in the demo center; and the Daily summary once more in the 30-room test fixture
(`?center=thirty-rooms`, the demo before D274, never in the picker or the trial), so a center of about 30 rooms is shown
to fit one page (PRINT-6). Each is opened at 1440 by 900, then laid out as a print is: print media, 720 by 960
(a Letter page inside its half-inch margins). The picture, `print-letter-<name>.png`, is the top 720 by 960 of that
print-styled view: it is never split into pages, so it shows how the page is set out, not where the pages break.
Before it is taken the run stops if anything that only works on a screen shows on paper (a button, tabs, a row of
choices, a link that only goes on, an arrow, the search, the list of screens, a pop-up: PRINT-1), if a list prints
empty or the words a print must show (`text`) are missing (PRINT-1), or if anything runs past the paper's edge
(PRINT-8). Only the page count comes from a real print: the Daily summary, and Coverage's day, are printed on Letter
paper and must come to one page, ending at least half an inch (`spare`, 48px) above the page's foot (PRINT-6).

A page longer than the window is also taken at its bottom, and a very long one at its middle. The names
say which: `1440-today-stand-in-middle.png`. Where a window is open over the page and its content doesn't
fit in its own frame (a person's pop-up with the stand-in list), that window is scrolled to its own end,
not the page behind it; a person's card open beside the page scrolls the same way. Each picture is taken where the
scroll actually got to, and one that shows exactly what another already shows (a page that couldn't
scroll, or whose content stays put while it does) is not taken again.

The approved pictures are in `approved/`. They are made on GitHub's Linux machine (`ubuntu-26.04`), by
Chrome for Testing at the version in `approved/chrome-version.txt`, with its scroll bars hidden. Text is
drawn in that machine's own fonts, so a picture taken on a Mac or Windows never matches them. A run's own pictures go to `.screen-check/` at the top of the repository, which git ignores.

### 1. Run it

**Before a visual PR.** Once `screen-preview.yml` is on the default branch, push the candidate branch.
From a clean checkout of its tip, launch `gh workflow run screen-preview.yml --ref "$(git branch --show-current)"`.
Find that run under Actions → Preview Linux screens by branch and commit. Download its
`screen-preview-<commit>` artifact to a new directory outside the checkout. Compare `commit.txt`
with `git rev-parse HEAD`. Stop on any mismatch. Read `report.txt`, inspect `current/` and `diff/`
as in section 2, and apply section 3 only to changes you intend. The preview allows a completed
comparison to show differences. It cannot approve, commit, or satisfy a required PR check.

**On GitHub, the run that counts.** Every pull request's two "Screens" jobs (`.github/workflows/ci.yml`)
install that Chrome on GitHub's Linux machine and run `npm run screens -- --part 1/2` and `--part 2/2` side by
side, about five minutes each: every picture belongs to exactly one half (`parts.mjs`). The check named
"Screen check", which a merge needs, passes only when both did. When one fails, it keeps its `.screen-check/` folder as the artifact `screen-check-1` or
`screen-check-2` for seven days: go to section 2. When a half comes near ten minutes, make it three parts, in the
workflow and the tests that read it (`scripts/skills.test.js`).

**On your own computer, before and after.** Your computer draws text in its own fonts, so its pictures
never match the approved ones: compared with `approved/`, every picture would show as changed. Compare
your computer with itself instead, before your change and after it. (Running GitHub's Linux machine here,
in Docker or a virtual machine, would match, but is too heavy for a shared computer.)

1. **Before**, on Kvell without your change (before you start, or in a clean checkout of `main`), from
   Kvell's folder (`npm install` once first): `npm run preview:build`, then
   `npm run screens -- --accept --against <a new, empty folder outside the repository>`. It takes the
   pictures into that folder, not into `approved/`, and refuses a folder that already holds pictures it
   didn't take.
2. **After**, with your change: `npm run preview:build`, then `npm run screens -- --against <the same folder>`.
   Each run starts one headless Chrome (Google Chrome, or the one the `KVELL_CHROME` variable names) and
   serves the preview itself, so nothing else needs to be running. It takes ten
   minutes or more. On a shared computer, run it alone, never beside another heavy job.
3. It ends with one of three results, then the Chrome version it used:
   - "all N pictures match": nothing on the screens changed.
   - "N of M pictures changed", then a list: go to step 2 below.
   - "could not finish", and why. For example, the preview didn't load, the page reported an error, or
     Chrome stopped answering. Nothing was compared; fix the cause and run it again. A run never waits
     forever: each step to Chrome gives up after 30 seconds, and the whole run after 20 minutes (a part of
     it after 10). Stopping it
     with Ctrl-C closes Chrome and cleans up.

   Use the same Chrome for both runs: another version draws text a pixel differently. What it lists
   is what your change did on this computer. Then push: only GitHub's run decides, and its pictures are
   the ones to accept (section 3).

To take only some screens while working, add `-- --only today,rooms`; it takes the screens whose names
start so.

### 2. Read a failure

1. Get the failed run's pictures into an empty folder outside the repository: the run's ID is in its
   address (`…/actions/runs/<id>`), then
   `gh run download <id> --repo "$(gh repo view --json nameWithOwner --jq .nameWithOwner)" --name screen-check-1 --dir <empty folder>`,
   from Kvell's folder: `screen-check-1` or `screen-check-2`, whichever half failed, each into a folder of its own.
   Below, `.screen-check/` means that folder (or, for a run on your own computer, the one in the repository).
2. Open `.screen-check/report.txt`. It lists each changed picture and why:
   - **pixels differ**: the screen looks different.
   - **a different size**: should not happen, since every picture is the window's size.
   - **new**: there is no approved picture yet.
   - **no longer taken**: a screen or a scroll position went away.
3. For each one that differs, look at three pictures side by side:
   - `skills/test/screen-check/approved/<name>.png`, the approved picture;
   - `.screen-check/current/<name>.png`, this run's picture;
   - `.screen-check/diff/<name>.png`, with the differences marked in red.
4. Decide, picture by picture:
   - **Meant:** the change you made, and it looks right. Look at the whole picture, not only the marked
     part. Check for anything clipped, hidden under something pinned, overlapping, cramped while room
     sits empty, or columns out of line.
   - **Not meant:** fix the screen, then run it again.

The check is steady: the same screens give the same pictures. It opens the preview on a fixed day (`?today=2026-12-07`,
Monday 7 December 2026, where every example center's records sit as they always have; the preview otherwise takes the
computer's date, D255) at 8:00 AM New York time, reduced motion, no focus, no caret, and no scroll bars. If a
picture changes when nothing was changed, that is a fault in the check, not in Kvell. Report it rather
than accepting it.

#### Moving to a newer Chrome

The Chrome on GitHub's Linux machine stays at the version in `approved/chrome-version.txt` until someone moves it,
since a new version can draw text or edges a pixel differently, so many pictures change at once with
nothing changed in Kvell. To move it:

1. In a pull request of its own, with nothing else changed, set `approved/chrome-version.txt` to the new
   version, written as the report writes it (`Chrome/<version>`). The version must be one Chrome for Testing
   publishes (googlechromelabs.github.io/chrome-for-testing).
2. GitHub's screen check fails with every picture that changed. Look over the differences (section 2).
   They should be small and everywhere (letters, edges), not one screen laid out differently.
3. If so, accept them all (section 3) in that pull request, naming the new version in it. If one screen
   is laid out differently, that is a real change: report it.

#### When GitHub's Linux machine changes

The job runs on GitHub's `ubuntu-26.04` machine, named in `ci.yml` rather than `ubuntu-latest`, so a newer
Ubuntu never arrives by itself and fails every open pull request at once. GitHub still updates that
image every few weeks, and new fonts in it can shift many pictures with Chrome and Kvell unchanged.
Moving to a newer Ubuntu is done the same way, on purpose: change `runs-on` in a pull request of its
own, then steps 3 below. To tell:

1. Open the failed job's "Set up job" step: it names the machine's image and its version. Compare with
   the last run that passed.
2. Run the last passing `main` run again (its page, "Re-run all jobs"). If it now fails the same way,
   the machine changed, not your pull request.
3. Then read that failed `main` run's pictures (section 2). The differences should be small and
   everywhere (letters, edges). If so, accept them all (section 3) in a pull request of their own with
   nothing else changed, naming the image version in it. If one screen is laid out differently, report it.

### 3. Accept new pictures

The new approved pictures come from GitHub's matching preview or failed screen run, never from your own computer, so they match what
GitHub's Linux machine draws. Only when every listed change is meant:

1. For each picture the report lists, done once you have handled every line of it:
   - **pixels differ** or **new**: copy `.screen-check/current/<name>.png` (the downloaded one) over
     `skills/test/screen-check/approved/<name>.png`, then look at the copied picture whole.
   - **no longer taken**: delete `skills/test/screen-check/approved/<name>.png`.
2. Check with `git status` that the changed pictures are exactly the ones the report listed.
3. Commit them on the same branch as the change, so the reviewer sees the before and after in it.
   Say in the pull request which pictures changed and why. GitHub runs the check again on the new commit;
   it must pass.

Never accept pictures just to make the check pass.

Take them from GitHub's run: `npm run screens:accept` takes pictures on the computer it runs on, and
GitHub's check fails on those.

#### A copy kept off GitHub

A center's copy kept somewhere other than GitHub has no run to take pictures from, and GitHub's pictures
won't match its own computer's. Pick one, and write the choice in the copy's `OUR-CHANGES.md`:

- **Its own approved pictures:** on the one computer that runs its checks, run
  `npm run screens:accept`, look at every picture (section 2, step 4), and commit them. They stand for
  that computer and its Chrome only; after either changes, make them again the same way.
- **Its own GitHub repository:** push the copy there; `.github/workflows/ci.yml` runs as it does here,
  and this section's steps hold.

### 4. Add a screen

1. Add a line to `SCREENS` in `screens.mjs`:
   - its `name`;
   - `wide`, the steps that open it, using the helpers in `check.mjs`'s `PRELUDE`;
   - `phone`, only if a phone opens it differently;
   - `center`, only if another example center shows it better;
   - `phoneTop`, only if a phone's top picture should start lower than the page's top.
   - `sizes`, only if just some sizes should take it (their `key`s in `SIZES`, such as `['1440']`).
2. To take it at the 1024 or Salesforce size too, add its name to that size's `only` in `SIZES`.
3. Push. GitHub's screen check fails with its pictures as **new**; accept them from the run (section 3).
4. To take it on paper too, add a line to `PRINTS`: its `name`, the `steps` that open it at a computer's size, and
   `pages` only if it must print to that many Letter pages (with `spare` for the room left at the foot), `text` for
   words that must show on paper. Push, and accept its `print-letter-` picture the same way.

### 5. The words check (a strange sheet)

A screen can read right for early childhood and still not ask the department's sheet for its words. This check
finds that (KIND-15). It builds its own copy of the preview over a made-up department whose every word is
nonsense (`scripts/lib/strangeSheet.js`), retells the example centers in made-up words (`retell.js`), opens
every screen of `screens.mjs` and its printed pages, with the further pop-ups and forms of `words-screens.mjs`,
and reads what each shows or has read out. It takes no pictures, and the copy it builds is under `.screen-check/`,
never in any part's build.

1. Run `npm run words` (about five and a half minutes; GitHub runs it on every pull request, and "Screen check" needs it).
   On a shared computer run it alone. `-- --only more-write,rooms` opens only those; `--all` goes on past a
   screen that fails to open.
2. It prints each text still holding an early childhood word, with the component and where it was opened, and
   how many screens, pop-ups and printed pages it opened (also in `.screen-check/strange/report.txt`).
3. For each: ask the sheet for the word (`kvellWords`). Only where that word must stay, add it to
   `words-left.json` with why and, in `in`, the components that show it (and, in `openings`, the only openings it
   may stand in, where the same component says it rightly elsewhere). A listed text ends where its words
   end. An entry no longer found in one of its components fails, so the list only gets shorter.
4. A new screen in `screens.mjs` needs a line in `SHOWS` (`words-screens.mjs`): what the opening itself
   brings (`component >> selector`), never the screen that holds it; the check fails if it was showing
   before the last click. One that is the screen already there goes in `ALREADY_THERE`. Count it in `OPENED`. A new component with words that nothing opens fails until an opening is added, or it is listed in
   `NOT_OPENED` with why. Steps find a screen by its key, and ask the sheet for a word (`sheetSaid`) or a
   made-up name (`named`), never writing either in English.

Door answers, connector answers and messages Kvell words are held to the same by Jest
(`scripts/strangeAnswers.test.js`).

## Verify

Inspect differences at the required widths and confirm the words and layout checks ran.

## Recover

Distinguish rendering environment drift from a product regression. Rerun the failing case before accepting a change.

## Hand back

Link the differences and report which references, if any, were approved for replacement.
