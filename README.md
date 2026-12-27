# Kvell

**Maintaining a delivered installation?** Start with [the owner guide](OWNER.md).

Teacher coverage for early childhood admin teams. Salesforce unmanaged package first, then a
Windows program with the center's own backend.

The product decisions and the builders' spec live in the project wiki
(`../wiki/decisions.md`, `../wiki/product/spec.md`). This repository holds the code.

The code is in four parts: `core/` (the same everywhere), `salesforce/`, `windows/` and `cloudflare/`.
[MENU.md](MENU.md) says what each holds, what a center can pick, and the skill that builds each.

## Trying it without Salesforce

The preview opens on the demo center (`core/preview/centers/demo.js`, D274), a made-up 10-room school: three infant
rooms, two each of ones, twos and threes, and one pre-K, with part-timers and two floats, and a busy day with absences,
covers, a room closing early, special programs, time-off requests and messages. Its picker holds the other example
centers (split shifts, a large center, messy records, a two-week cycle, an empty Kvell, three locations). It opens on today's date, its
made-up days placed around it (on a weekend, the next open day; D255; `?today=2026-12-07` fixes the day). Build the preview with
`npm run preview:build`, then serve the `core/preview` folder (the project's `kvell-preview` launch
setting does this on port 5310). Every name in it is invented.
In the preview you can move between days and assign cover; covers you choose last until the page
is reloaded. A change that moves a teacher drafts a message in To send, as in Salesforce; the
preview never sends anything.
The same preview is online for anyone with the link as the trial site (`npm run trial:build`,
`cloudflare/skills/put-trial-online`, D202).

## Kvell on one computer

The same screens and rules, kept in one file on the admin's own computer instead of Salesforce
(`windows/`, `docs/protocol/desktop.md`). Build it with `npm run windows:build` and start it with
`npm run windows`; it opens the browser at Kvell. Packed as one Windows program, it is `Kvell.exe`
(`windows/skills/build-windows-program`).

## Kvell on Cloudflare

The same screens and rules, shared by several admins on the center's own Cloudflare account, with
Cloudflare Access signing each one in (`cloudflare/`, `docs/protocol/cloud.md`). Run it on this Mac with
`npm run cloudflare:dev` (`cloudflare/skills/run-kvell-cloud-here`), and put it on a center's account with
`cloudflare/skills/put-kvell-on-cloudflare`.

## How the code fits together

| Module (`core/screens/lwc/`) | What it does |
|---|---|
| `kvellRules` | The rules' one doorway: every screen and the connector ask the rules through it, and wait for `rulesReady()` before the first screen draws. It runs the rules in Rust, built as WebAssembly (the static resource `kvellRules`, in `core/screens/staticresources/`). Its questions about a center's records are a few large calls (`planDay`, `coverFor`, `standInFor`, …); the rest are small, given one record. Plain date and time helpers are `kvellDateTime`'s own |
| `kvellEngine` | The page's side of the rules as WebAssembly: starts them and passes questions and answers across. Only `kvellRules` uses it |
| `kvellRecords` | Salesforce records to the rules input (`docs/data.md`), and a change as steps for Kvell's door. The only code that knows field names |
| `kvellChangeWords` | A change in plain words for the history, Undo, refusals and the notice of changes made elsewhere (HIST). Plain TypeScript, no field names |
| `kvellApp` | The screens without Salesforce: the frame, chosen date, toolbar, daily view, the room's pop-up; its screens described once in `screens.ts` |
| `kvellSalesforceApp` | Kvell in Salesforce: loads records through `KvellController` (Apex) and saves covers |
| `kvellHome` | This week, the start page Kvell opens on (D207, D214): the week's four counts (Coverage, Time off with who is out, Messages and Requests, the last two opening To send's and Time off's own lists in a pop-up there, D237), the school week's days, the rooms short on the chosen day right under them (each opening its pop-up there, D236), and the day's plan to print, email or text |
| `kvellDailyView` | The grid: rooms across, time down |
| `kvellGrid` | One room's day laid out as a column, and how time is shown and read aloud |
| `kvellRoomPopup` | The Coverage board's pop-up for one room: its people on one clock, its gaps, Search for who to put in (each with one plain fact), placing by dragging or choosing; who covers there, and "It's fine: fewer children" |
| `kvellStandIn` | A whole-day stand-in on This week: the day the person would take, everyone who could, with plain facts and never ranked, Put in and Take out (R38); or one shift of it (R40) |
| `kvellDayLine` | Coverage's day line under the top bar: the day's notice, Change breaks for this day and Switch hours on one line, each only when it applies (D209) |
| `kvellEarlyBreaks` | On Coverage, a day that closes early: its breaks, one line per usual time, each changed or skipped for that day only (D198, D201; R43) |
| `kvellShiftSwitch` | On Coverage's day: Switch hours, a pop-up setting two or three people's hours for that day only, each keeping their own room, and each switch's Put back (D203, D209; R46) |
| `kvellCycleWeek` | Beside Coverage's date, where the center's schedules repeat over several weeks: which week of the cycle it is ("Week 2 of 4"), and numbering that week another (D197; R45) |
| `kvellMeetings` | On the Calendar, the center's meetings: each one's name, day or weekday, times and people, who are out of their rooms for its time (D195, R44) |
| `kvellStandInDay` | Who is in an absent teacher's place on This week: one stand-in for the day or, when nobody can take the whole day, one for each shift (R40) |
| `kvellCoverSession` | Putting in a cover, as a conversation without a screen: the change sent, what each answer says, what is offered next (the board and This week's phone sheet) |
| `kvellMessages` | Messages to teachers: whom a saved change moves and what to tell them (R18, R19). Plain TypeScript on top of `kvellRules`, reused by the Windows version |
| `kvellToSend` | To send: the drafted messages to review, change and send, and the last 30 days sent and failed |
| `kvellWhere` | Where a teacher is and why, worded once in the center's words for every screen, the messages and the connector |
| `kvellKinds` | The department sheets, one file each: what a kind of department calls things and which of Kvell's choices it uses. Early childhood's is the only one so far (`docs/protocol/kinds.md`) |
| `kvellWords`, `kvellStyles` | The center's words (with its plurals and counts: "3 teachers"), and the one visual system |

The preview (`core/preview/app.js`) stands in for `kvellSalesforceApp`, so everything but loading and
saving is tried without an org. Test centers shared by every test are in `core/preview/testCenters.js`.

## In Salesforce

Kvell's own org has the CLI alias `kvell`. Deploying to it, and every other repeatable job, is a skill
any AI tool can follow: [skills/README.md](skills/README.md) lists them by section.

## Sending messages from Salesforce

To send emails teachers through Salesforce's own email (`KvellController.sendMessages`), from the
org, to each teacher's Email. Two things in the org decide whether it can:
- **Email deliverability** (Setup, Deliverability) must allow all email. Developer Edition and new
  orgs often start at "System email only", and then every message fails saying so.
- **Salesforce's daily email limit** for the org (it depends on the edition; check it in the org).
  Kvell checks there is room before sending a batch, and when there isn't, sends none and says so.

A message that can't go by email can always be copied and marked as sent.

## Licence

Kvell is free to read, fork and use for noncommercial purposes under the
[PolyForm Noncommercial License 1.0.0](LICENSE.md). Selling it or using it commercially needs
the copyright holder's permission.

One file is under a different licence: `skills/deliver/set-up-security/by-hand-requirements.json`
holds requirement texts copied, with credit, from [OWASP ASVS 5.0.0](https://github.com/OWASP/ASVS);
its API entries hold only an ID and a short Kvell note describing each prevention item of the
[OWASP API Security Top 10 2023](https://owasp.org/API-Security/). It is under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), not PolyForm.
