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
is reloaded.

## How the code fits together

| Module (`force-app/main/default/lwc/`) | What it does |
|---|---|
| `coverageRules` | The rules: plans a day, lists cover options, says what a problem is about. Plain JavaScript, no Salesforce, reused by the Windows version |
| `kvellRecords` | Salesforce records to the rules input (`docs/data.md`). The only code that knows field names |
| `kvellApp` | The screens without Salesforce: chosen date, toolbar, daily view, Assign cover |
| `kvellSalesforceApp` | Kvell in Salesforce: loads records through `KvellController` (Apex) and saves covers |
| `kvellHome` | The round-up home Kvell opens on: today's rooms that need a look, who's out, covers, the week and month (D64) |
| `kvellDailyView` | The grid: rooms across, time down |
| `kvellGrid` | One room's day laid out as a column, and how time is shown and read aloud |
| `kvellCoverPanel` | Assign cover: everyone, alphabetically, with facts and effects |
| `kvellWords`, `kvellStyles` | The center's words, and the one visual system |

The preview (`preview/app.js`) stands in for `kvellSalesforceApp`, so everything but loading and
saving is tried without an org. Test centers shared by every test are in `preview/testCenters.js`.

## In Salesforce

Kvell's own org has the CLI alias `kvell`. Repeatable steps are skill folders in `skills/`:
`deploy-to-org` (deploy and run the Apex tests) and `load-demo-center` (fill an empty org with the
made-up demo center, from `preview/demoRecords.js`).

## Licence

Kvell is free to read, fork and use for noncommercial purposes under the
[PolyForm Noncommercial License 1.0.0](LICENSE.md). Selling it or using it commercially needs
the copyright holder's permission.
