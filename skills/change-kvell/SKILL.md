---
name: change-kvell
description: Understand a center's own copy of Kvell, change it safely, and move it between vendors. Use when someone at a center asks how their Kvell works, what they have changed in it, for a change of their own, for a newer version of Kvell that keeps their changes, for a backup, or to move their Kvell and its data to another Salesforce, backend or host.
---

# Understand, change and move a center's own Kvell

For any AI tool with a shell, working for a center on its own copy of Kvell. The person may not be
a programmer: say what a change means for the people planning the day, and leave the code out of it
unless they ask.

To use Kvell rather than change it (read the day, assign a cover), use `skills/operate-kvell`.

## 1. Find out what you have

1. You are in the folder that holds `sfdx-project.json` and `force-app/`. Without it, ask where their
   copy is. If it isn't kept in git yet (`git status` says so), run `git init`, then commit everything
   as "Kvell as we got it" before anything else, so every change after it can be seen and taken back.
2. Read `OUR-CHANGES.md`, if it is there: what this center has changed, when and why. Then compare it
   with the code: `git log --oneline` and `git diff <the commit Kvell was as they got it>`. When the
   two disagree, the code is what is true; tell the person, and put the file right.
3. Ask which Salesforce org is theirs and its CLI alias (`sf org list`). **Name it in every `sf`
   command** (`--target-org <alias>`), wherever another skill here says `kvell`.
4. Somebody may have changed Kvell in Salesforce itself. On a branch of its own, with nothing
   uncommitted, run `sf project retrieve start --target-org <alias> --source-dir force-app`, then
   `git status --short` (new files) and `git diff` (changed ones). It brings back only what belongs to
   something in the copy, not something wholly new made in Salesforce, such as a flow: ask whether
   they made any. Show the person, in plain words, anything there that your copy doesn't have, and ask
   whether to keep it. Deploying without asking would undo it. Commit what they keep; take back the rest.

## 2. Understand it

Read in this order, as far as the question needs. Answer from these and the code, never from a guess.

| To know | Read |
|---|---|
| What each piece of code does | `README.md`, then the comment at the top of the module |
| What Kvell does, and must never do | `docs/protocol/README.md`, then the page for that part |
| How a day is worked out: ratios, who is where, what is short | `docs/rules.md`; the code is `coverageRules` |
| What is kept in Salesforce | `docs/data.md`, and `force-app/main/default/objects/` |
| How private things stay private | `docs/SECURITY.md` and `docs/protocol/access.md` |
| How it looks, and why | `skills/visual-design` and `skills/styling-conventions` |

How it fits together, in five lines:
- A screen (`force-app/main/default/lwc/`) never saves anything itself. It sends a change; the frame
  passes it on, and it is told whether that saved.
- `kvellRecords` turns the change into steps, `kvellChangeWords` into words for the history, and
  **one door**, `KvellDoor.apply` (Apex), does all of it or none, checks nobody changed it meanwhile,
  and keeps the history that Undo needs.
- `preview/memoryDoor.js` is the same door without Salesforce, for tests and the preview. A change to
  one is a change to both.
- `coverageRules` works out the day. It has no Salesforce code; keep it so.
- A center's own words ("room", "cover") come from `kvellWords`, never typed into a screen.

Files that mention a `wiki` folder mean notes kept by Kvell's builders. They don't come with the code;
skip that step.

## 3. See whether it needs a change at all

Much is already a setting: hours, ratios, rooms, the center's words, absence reasons, messages'
wording, locations, all in Kvell's Setup. If a setting does it, say where it is and stop.

## 4. Make the change

1. Say what you understood, what people will see, and anything it would take away. Wait for a yes.
2. Work on a branch (`git switch -c <what-it-does>`). Change only what was asked.
3. Write the behaviour down with its test: follow `skills/add-protocol-statement`. Put the center's
   own statements on a page of their own, `docs/protocol/ours.md`, numbered `OURS-1`, `OURS-2`, …, so
   a newer Kvell never uses the same number. If one changes a statement Kvell came with, say which;
   mark Kvell's **retired** and move its tests to yours.
4. A new field or object also needs its place in the Kvell Admin permission set, or nobody can see it.
   Add to Kvell's data; don't rename or remove what is there. Existing records need it.
5. Check, from Kvell's folder (`npm install` once first):
   - `npm run lint`
   - `npx sfdx-lwc-jest -- --maxWorkers=2`

   Both must pass. Never delete, skip or weaken a test to get there; if a test is in the way, tell
   the person what it protects and ask.
6. Look at it: `npm run preview:build`, then serve the `preview` folder
   (any static file server does) and try it, at a computer's width and a phone's. Its people are
   invented and nothing leaves it.
7. Add a line to `OUR-CHANGES.md`: the date, what changed for the people using Kvell, why, who asked,
   the statements (`OURS-3`) and the main files. Commit it with the change.

## 5. Put it in Salesforce

1. Ask for a yes: it changes Kvell for everyone there.
2. If the change touches what is kept (`objects/`), have the person save a copy of their records
   first: in Salesforce, the gear, **Setup**, Quick Find **Data Export**, **Export Now**. If they have
   a sandbox or a second test org, deploy there first.
3. Follow `skills/deploy-to-org` steps 2 to 4, with their alias. The dry run and the Apex tests must
   pass. Never skip tests to make a deploy go through.
4. Open Kvell and do the thing that changed. Say what you saw, and what you didn't check.
5. To take it back: `git revert <its commit>`, then deploy again. A new field is left where it is;
   removing one removes what people typed in it.

## 6. Take a newer Kvell, keeping their changes

1. Commit everything, and make a branch (`git switch -c newer-kvell`).
2. Fetch the newer Kvell from where they got it: `git remote add kvell <its address>` once, then
   `git fetch kvell`. If their copy began as a download, with no history in common, unpack the version
   they *first got* and the newer one into two folders and compare those: what differs between them is
   what is new. Bring that in by hand.
3. `git merge kvell/main`. Where both changed the same place, read `OUR-CHANGES.md` for what the
   center wanted and Kvell's statement for what is new. Keep both where they can both be true. Where
   they can't, it is the person's choice: say what each one does.
4. If Kvell now does something they had built, offer to use Kvell's own and let theirs go: less to
   keep up. Say so in `OUR-CHANGES.md`.
5. Check and deploy as above. Every `OURS` test must still pass: that is what says their changes
   came through.

## 7. Back up, or move to another vendor

What moves is three things, kept apart: what Kvell does (the protocol, `docs/protocol`), the
center's own changes (`OUR-CHANGES.md` and the `OURS` statements), and its data (a **Kvell file**,
`docs/protocol/file.md`: everything at one location, in no vendor's format).

**You run the move without reading what's in it.** A Kvell file says why people were absent. The
person saves it and opens it, in Kvell, on their own computer. Never open, print, copy, upload or
commit one, or ask for one in the chat. To help with a problem, go by what Kvell says on the screen.

To back up: in Kvell, **Setup**, **Back up or move**, **Save a Kvell file**. One for each location.
Opened in the same Kvell only to look, it adds a second location: change nothing in it, then remove it
there (**Setup**, **The center**, **Remove this location**). Once changed, it can't be removed.

To move:
1. Say what will move and what won't. Won't: sign-ins and who may open each location; the email
   address Kvell receives time-off requests at, and the time-off form's link (both are set up
   again); who changed what before the move (the old history stays in the file). Find out who may
   sign in at the new place and what it costs. Those are the person's to agree to, accounts and
   terms included.
2. Put Kvell in the new place. Another Salesforce: `skills/deploy-to-org`, with its alias, then give
   each admin the Kvell Admin permission set. Anywhere else: see "Another backend" below.
3. Bring the center's own changes: deploy their copy, not Kvell as it comes, and run the checks
   (section 4, step 5). Every `OURS` test must pass there.
4. Choose a quiet time, and ask everyone to stop changing things in the old Kvell. What is changed
   there after the file is saved doesn't move.
5. The person saves a Kvell file for each location in the old Kvell, and opens each in the new one:
   in a new Kvell's first setup, **Already use Kvell? Open a Kvell file**; after that, **Setup**,
   **Back up or move**, **Open a Kvell file**. Change nothing else there until it has finished. If it
   stops part way, the same person opening the same file again goes on.
6. Kvell checks, and says **Everything arrived** or lists what didn't. Anything listed: stop, and
   find out why before anyone uses it. Then have the person look at today and one teacher's week in both.
7. Set up what doesn't move: who can open each location, the email address, the form's link.
8. Keep the old Kvell as it was until the person says they are done with it. Never delete it, or the
   file, yourself.

**Another backend.** Kvell comes with Salesforce only. Nearly all of it doesn't know that:
`coverageRules` and the screens have no Salesforce code, and the pieces that know it are
`kvellSalesforceApp` and `kvellTimeOffPage`, which talk to it, and `kvellRecords` and `kvellFile`, which
know its field names. Moving to another means building what they talk to:
- **Reading and saving:** `preview/memoryDoor.js` shows all of it in JavaScript, and is the one to
  follow. `scripts/doorCases.json` is the test: the new one must answer every case the same (the Kvell file's own are in `kvellFile`'s tests).
- **The Kvell file:** give `kvellFile` the four things its first comment lists, and the center's own
  file opens there.
- **Email and the form:** `KvellRequestEmail` and `KvellTimeOffForm` take in time-off requests. A move
  without them is fine if the person agrees: they paste requests in instead.
- **Sign-in, and who may see what:** `docs/protocol/access.md`. Salesforce does much of this
  today, so it is the part most easily lost. Nothing may be reachable without signing in but the
  time-off form.

Every statement in `docs/protocol` still has to be true there. Say plainly which ones you couldn't
prove. Keep the data where the center controls it, and say where that is.

## Never

- Type or ask for a password or a key, or put one in a file. The person signs in themselves
  (`sf org login web --alias <alias>`).
- Put real staff, children or families in a test, an example, the preview or a commit, or read a Kvell file.
- Show why somebody is absent anywhere but Time off. It is private, and tests guard it.
- Have Kvell pick or rank who should cover. It gives the facts; a person decides. If they ask for
  this, say why Kvell doesn't, and that it is theirs to choose.
- Change what is saved except through the one door, or turn off the history.
- Open a page to people who aren't signed in, send messages by themselves, or delete records,
  without asking first and saying what it would do.
- Take Kvell to be more than it is: it plans coverage. It is not the official staffing record, and it
  doesn't replace anyone counting the room.

The licence is in `LICENSE.md`: the center may change and use its copy for noncommercial purposes;
selling it needs permission.
