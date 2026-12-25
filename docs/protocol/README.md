# Kvell's protocol

Kvell behaves by a written protocol: numbered statements of what happens, who is allowed where and
what actions can be taken (Greg, 2026-12-06, D54). Every statement in force has a test that proves
it, and a check fails the build when one doesn't.

## The protocols

| Protocol | What it covers | Document |
| --- | --- | --- |
| ACCESS | Who is allowed where, and what Kvell never holds or shows | [access.md](access.md) |
| ACT | What an admin can do, and what happens when they do | [actions.md](actions.md) |
| SHOW | What the screens show and how | [screens.md](screens.md) |
| DATA | How Salesforce records become what the rules read | [records.md](records.md) |
| ROOMS | The rooms screen and one room's week | [rooms.md](rooms.md) |
| TEACH | The teachers screen and one teacher's week | [teachers.md](teachers.md) |
| LEAVE | Time off: time-off requests and absences | [leave.md](leave.md) |
| SETUP | Center settings, words, special days, the printed plan | [setup.md](setup.md) |
| KIND | The department sheets: what one kind of department calls things and which of Kvell's choices it uses | [kinds.md](kinds.md) |
| MSG | Messages to teachers: drafted, reviewed and sent by the admin | [messages.md](messages.md) |
| HIST | One door for every change: all or nothing, never over a change made unseen, the history, Undo, support codes | [history.md](history.md) |
| IMPORT | Loading a center from a spreadsheet: the template, reading .xlsx and .csv, what it will do, questions, saving in order | [import.md](import.md) |
| FILE | The Kvell file: everything at one location in one file, to keep as a backup or move to another Kvell | [file.md](file.md) |
| DESK | Kvell on one computer, without Salesforce: what it keeps, where, and who can reach it | [desktop.md](desktop.md) |
| CLOUD | Kvell on Cloudflare, shared by several admins: sign-in, what it keeps, and who oversees | [cloud.md](cloud.md) |
| FORM | The teacher's public time-off form: what it asks, what it saves, and how it is kept safe | [form.md](form.md) |
| PRINT | Kvell on paper: what prints from any screen and how a printed page is set out | [print.md](print.md) |
| API | The AI connector: an assistant or a command line operating Kvell as the admin, through the same door, with the admin's yes enforced by Kvell | [api.md](api.md) |
| COVER | How a day is planned: who is where, which rooms are under, what is a problem | [../rules.md](../rules.md) (rules R1 to R47, and R60 to R63) |

COVER keeps its rule numbers as they are (`R6`, `R13a`).

## Statements

A statement is one MUST, MUST NOT or MAY in plain words, with an ID: `ACCESS-3` is ACCESS's third
statement. Each has a status:

- **in force**: Kvell does this today, and a test proves it.
- **planned**: decided but not built yet. It needs its test the day it
  is built and moves to "in force".

A statement's number never changes and is never reused. A statement that stops applying is marked
**retired**, not deleted.

## How a statement is tested

A test proves a statement by naming its ID in its title, or in the title of the `describe` around
it. In Apex the ID goes in a comment on the line directly above `@IsTest`. One test may name
several IDs. A coverage rule's case (`core/engine/rules/cases/`, run by `scripts/coverCases.test.js`)
proves the rules it lists in its `rules`. A Node test file the GitHub checks run (`node --test`, in `.github/workflows/ci.yml`) counts too, by its tests' titles.

```js
test('ACT-5 nothing is saved by closing the panel or moving away', () => {
```

```apex
// ACCESS-5
@IsTest
static void someoneWithoutKvellAdminCanNeitherLoadNorSave() {
```

`scripts/protocol.test.js` checks, on every run:

- every statement in force is named by at least one test;
- every ID a test names is a statement that exists and is in force (a typo, or a planned statement
  claimed as tested, fails);
- every statement has an ID, a MUST, MUST NOT or MAY, and a status, and a row that starts like a
  statement but doesn't read as one fails rather than dropping out;
- no test is skipped, focused or left "to do", and commented-out tests don't count.

The check reads text, so it can't tell a meaningful test from an empty one: that is review's job.
The Jest tests (including the connector's, in `salesforce/connect/__tests__`) run on every pull request (on GitHub, D168); the Apex tests run in Kvell's org on every deploy
(`salesforce/skills/deploy-to-org`).
