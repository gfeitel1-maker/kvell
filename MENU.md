# Kvell's menu

Lists what a center can have, which part of this repository makes each piece, and the skill that builds it
(D145). A center picks one place to keep its records, then the ways in and extras that place offers.
Builders work from here: to build a center's choices, follow
[build-to-order](skills/deliver/build-to-order/SKILL.md). To carry a change to every part, follow
[update-every-part](skills/change/update-every-part/SKILL.md).

## The four parts

| Part | What it holds | Its skills |
|---|---|---|
| [core/](core/) | What is the same everywhere: the screens and the coverage rules (`core/screens/`), the one door and the host that answers the screens outside Salesforce (`core/door/`), the build every browser version shares, and the step that erases TypeScript's types (`core/build/`), the rules in Rust, which every part's screens run as WebAssembly (`core/engine/`, built into `core/screens/staticresources/`), the screens' shared types, read only by the TypeScript checker (`core/types/`), the preview with made-up centers (`core/preview/`), and Kvell's logo, which every part shows (`core/brand/`) | [skills/](skills/README.md): `operate-kvell`, `change-kvell`, `add-protocol-statement`, `update-every-part`, `type-a-screen`, `type-connecting-code`, `write-a-screen-in-typescript`, `visual-design`, `styling-conventions`, `move-kvell`, `morning-test`, `screen-check`, `build-to-order`, `deploy-main`, `set-up-security` |
| [salesforce/](salesforce/) | Kvell inside a center's Salesforce org: its records, Apex, permission sets, email and the time-off form (`salesforce/force-app/`), the AI connector (`salesforce/connect/`), and the example-center loader (`salesforce/load-demo.mjs`) | [salesforce/skills/](salesforce/skills/README.md): `deploy-to-org`, `check-apex-here`, `load-demo-center`, `private-locations`, `add-locations`, `move-over` |
| [windows/](windows/) | Kvell on one computer: the program that keeps the records in one file there and opens Kvell in the browser | [windows/skills/](windows/skills/README.md): `build-windows-program`, `run-kvell-here` |
| [cloudflare/](cloudflare/) | Kvell for several admins on the center's own Cloudflare account: Cloudflare Access signs them in, and a Durable Object keeps the records. Apart from it, the trial site (`cloudflare/trial/`, D202): the preview with its example centers, open to anyone with the link, keeping nothing | [cloudflare/skills/](cloudflare/skills/README.md): `put-kvell-on-cloudflare`, `run-kvell-cloud-here`, `put-trial-online`, `move-over-cloudflare` |

[docs/protocol/](docs/protocol/README.md) says what Kvell does everywhere (its protocol). `scripts/` holds the checks
over the whole repository.

## 1. Where the records are kept: pick one

| Choice | Part | Level | Built and put there by |
|---|---|---|---|
| The center's Salesforce org | salesforce | Full | `deploy-to-org` |
| One Windows computer | windows | Part | `build-windows-program` |
| The center's Cloudflare account | cloudflare | Part | `put-kvell-on-cloudflare` |

**Full** means a center can run its day there, with everything the protocol says is in force. **Part**
means less than that: the part's sheet (its `skills/README.md`) says what doesn't work there, or hasn't
been tried. For a place with no part, don't guess: Kvell doesn't run there yet. Adding one (below) is
how it would.

## 2. Ways in and extras

| | Salesforce | One computer | Cloudflare |
|---|---|---|---|
| The screens, for admins | Built: the Kvell app in Salesforce | Built: Kvell.exe opens them in the browser | Built: a web address, behind Cloudflare's sign-in |
| Several admins, each signed in | Built | Not built yet | Built |
| Locations kept to the people chosen | Built | Not built yet | Built |
| People and access: super admins decide who opens what, once a center is moved over to it. It can't go back | Built, never tried in a real org: not for a real center yet (`move-over`) | Not built yet: it has one admin | Built, tried only on a Mac with made-up centers (`move-over-cloudflare`) |
| Saving and opening a Kvell file | Built | Built | Built |
| Erase this person (an overseer takes a former teacher's details out, T24) | Built | Built (the file is compacted) | Built (Cloudflare keeps its own copies for about 30 days) |
| Messages to teachers by email | Built | Not built yet: copied and sent another way | Not built yet: copied and sent another way |
| Time-off requests forwarded by email | Built | Not built yet | Not built yet |
| Teachers email time-off requests to Kvell's address (off by default) | Built | Not built yet | Not built yet |
| The time-off form for teachers, no sign-in | Built (ships turned off) | Not possible: Kvell answers only this computer | Built (ships turned off; the center lets it past Access) |
| An AI assistant, through the connector | Built (`operate-kvell`) | Not built yet | Not built yet |

"Not built yet" is new work: [change-kvell](skills/change/change-kvell/SKILL.md), carried to every part
it belongs in by update-every-part, then this table updated.

## Rules for every part

As well as [the rules for every skill](skills/README.md#rules-for-every-section):

1. Read the part's sheet (`<part>/skills/README.md`) before touching anything there.
2. What is the same everywhere lives in `core/` once, and is never copied into a part. A part holds only
   what is true of it alone.
3. The coverage rules carry no part's code. The screens call Salesforce by its own names
   (`@salesforce/apex/…`) and read its records in four known places (`kvellSalesforceApp`,
   `kvellTimeOffPage`, `kvellRecords`, `kvellFile`); every other part answers those same names itself
   (`core/build/screens.mjs`, `core/door/host.ts`), so the screens stay one copy for all. What is true of one part
   alone (how Email goes, which ways to send it has) comes to the screens as `c/kvellPart`, each part's own file
   with the same keys (SHOW-800); a shared screen never names a part.
4. Name the center's own account or org in every command. Never use a tool's default. Skills in
   `salesforce/skills/` say `kvell`, the builders' own org: use the center's alias in its place.
5. What isn't known is written "not known yet", never guessed.
6. Nothing a person can't undo without their yes, and a rehearsal first wherever the part has one.

## Adding to the menu

1. **A new place to keep records:** make a folder for it at the top, holding only its own code. Copy
   [docs/part-template.md](docs/part-template.md) to `<part>/skills/README.md` and answer every heading,
   starting at Part. Add a row to "The four parts", a row to section 1 and a column to section 2, and its
   build to `package.json` (`<part>:build`, run by `build:all`), a protocol page for what it does
   ([add-protocol-statement](skills/change/add-protocol-statement/SKILL.md) step 1), and its own tests'
   run in `.github/workflows/ci.yml`.
2. **A new way in or extra:** a row in section 2, saying for every place whether it is built.
3. **A new skill for one part:** in `<part>/skills/<name>/`, listed in that part's sheet and in "The four
   parts" above. A skill for every part goes in `skills/` (its README says how).
4. Run `npx sfdx-lwc-jest -- --maxWorkers=2 scripts/skills.test.js`. It fails when a part, a skill or a
   path here leads nowhere.
