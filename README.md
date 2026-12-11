# Kvell

Teacher coverage for early childhood admin teams. Salesforce unmanaged package first, then a
Windows program with the center's own backend.

The product decisions and the builders' spec live in the project wiki
(`../wiki/decisions.md`, `../wiki/product/spec.md`). This repository holds the code.

## Trying it without Salesforce

`preview/syntheticCenter.js` is a made-up center: 30 rooms, three teachers per room (two leads and an assistant),
5 floats, and a demo Monday with absences, covers and a room closing early. Build the preview with
`npm run preview:build`, then serve the `preview` folder (the project's `kvell-preview` launch
setting does this on port 5310). Every name in it is invented.
In the preview you can move between days and assign cover; covers you choose last until the page
is reloaded. A change that moves a teacher drafts a message in To send, as in Salesforce; the
preview never sends anything.

## How the code fits together

| Module (`force-app/main/default/lwc/`) | What it does |
|---|---|
| `coverageRules` | The rules: plans a day, lists cover options, says what a problem is about. Plain JavaScript, no Salesforce, reused by the Windows version |
| `kvellRecords` | Salesforce records to the rules input (`docs/data.md`), and a change as steps for Kvell's door. The only code that knows field names |
| `kvellChangeWords` | A change in plain words for the history, Undo, refusals and the notice of changes made elsewhere (HIST). Plain JavaScript, no field names |
| `kvellApp` | The screens without Salesforce: the frame, chosen date, toolbar, daily view, Assign cover; its screens described once in `screens.js` |
| `kvellSalesforceApp` | Kvell in Salesforce: loads records through `KvellController` (Apex) and saves covers |
| `kvellHome` | The round-up home Kvell opens on: today's rooms that need a look, who's out, covers, the week and month (D64) |
| `kvellDailyView` | The grid: rooms across, time down |
| `kvellGrid` | One room's day laid out as a column, and how time is shown and read aloud |
| `kvellCoverPanel` | Assign cover: everyone, grouped by the facts and alphabetical within each group, with facts and effects |
| `kvellCoverSession` | Assign cover's conversation without a screen: the change sent, what each answer says, what is offered next (grid and Today's phone sheet) |
| `kvellMessages` | Messages to teachers: whom a saved change moves and what to tell them (R18, R19). Plain JavaScript on top of `coverageRules`, reused by the Windows version |
| `kvellToSend` | To send: the drafted messages to review, change and send, and the last 30 days sent and failed |
| `kvellWhere` | Where a teacher is and why, worded once in the center's words for every screen, the messages and the connector |
| `kvellWords`, `kvellStyles` | The center's words (with its plurals and counts: "3 teachers"), and the one visual system |

The preview (`preview/app.js`) stands in for `kvellSalesforceApp`, so everything but loading and
saving is tried without an org. Test centers shared by every test are in `preview/testCenters.js`.

## In Salesforce

Kvell's own org has the CLI alias `kvell`. Repeatable steps are skill folders in `skills/`, each a
`SKILL.md` with plain steps any agent can follow:
- `add-protocol-statement`: add or change a protocol statement together with the test that proves it.
- `deploy-to-org`: deploy to the org and run the Apex tests.
- `load-demo-center`: fill an empty org with the made-up demo center, from `preview/demoRecords.js`.
- `visual-design`: the design rules, steps and review checklist, with `shoot.mjs` to screenshot every screen.
- `styling-conventions`: the catalogue of tokens, shared classes and layout patterns to use.
- `morning-test`: measure a real sick-call morning end to end in the preview.
- `change-kvell`: for a center's own AI tool: understand its copy of Kvell, change it, take a newer version keeping its changes, and back it up or move it to another vendor.
- `operate-kvell`: operate Kvell as the admin through the AI connector.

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
