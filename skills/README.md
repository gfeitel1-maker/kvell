# Kvell's skills

Everything an AI tool needs to run, change, move or look after Kvell, sorted by job. Plain Markdown
and scripts, so any tool can follow it. **Start here:** find the job, read that section's README (its
rules), then follow the skill.

| Section | The job | Skills |
|---|---|---|
| [use](use/README.md) | Running the day in Kvell, for an admin | `operate-kvell` |
| [change](change/README.md) | Making Kvell do something different | `change-kvell`, `add-protocol-statement` |
| [design](design/README.md) | How Kvell looks and reads | `visual-design`, `styling-conventions` |
| [move](move/README.md) | Backups, and moving between vendors | `move-kvell` |
| [test](test/README.md) | Trying Kvell the way a center would | `morning-test` |
| [vendors](vendors/README.md) | What is true of one vendor only, a shelf each | Salesforce: `deploy-to-org`, `load-demo-center`, `private-locations`, `add-locations`; Cloudflare: `run-kvell-cloud-here`; this computer: `build-windows-program`, `run-kvell-here` |

`tools/` holds scripts more than one skill uses. What Kvell does is not here: that is its protocol
(`docs/protocol/README.md`), which wins wherever a skill disagrees with it.

**The line between them:** *use* changes the center's day. *Change* changes what Kvell does; *design*,
only how it looks. *Move* changes where Kvell is kept, and nothing it does. *Test* changes nothing.
Anything only one vendor needs is on that vendor's shelf, and the other sections point to it.

## Rules for every section

A section's README adds its own rules. They never loosen these.

1. **Never type or ask for a password or a key,** or put one in a file. The person signs in themselves.
2. **Real people stay out of it.** No real staff, children or families in a test, an example, the
   preview or a commit. Never open, print, copy or upload a Kvell file. A safety copy of a center's
   records, where a skill asks for one, stays unread and out of this repository.
3. **Why somebody is absent shows only in Time off.** It is private, and tests guard it.
4. **Kvell never picks or ranks who should cover.** It gives the facts; a person decides. If they ask
   for this, say why Kvell doesn't, and that it is theirs to choose.
5. **What is saved changes only through Kvell's one door,** and its history stays on. A
   vendor's shelf names the few setup steps that can't go through it.
6. **Ask first, saying what it would do,** before opening a page to people who aren't signed in,
   sending messages, deleting records, agreeing to terms or spending money.
7. **Say what was checked and what wasn't.** A check not run is never called a pass.
8. **Kvell plans coverage.** It is not the official staffing record, and it doesn't replace anyone
   counting the room.

The licence is in `LICENSE.md`: a center may change and use its copy for noncommercial purposes;
selling it needs permission.

## Adding to it

1. **Find its section** from the table. If it is true of one vendor only, it goes on that vendor's
   shelf. A new section only for a job none of these covers: give it a README with the same three headings
   ("What goes here", "Rules", "Skills"), and a row above.
2. **One folder, one job:** `skills/<section>/<name>/SKILL.md` (on a shelf,
   `skills/vendors/<vendor>/<name>/SKILL.md`), opening with its `name` (the folder's) and a
   `description` of what it does and when to use it, then numbered steps. Its scripts live beside it.
   Right after the title, it links to its section's rules (copy the line from any skill).
3. **Say a thing once.** A rule for several sections goes above; for one section, in its README; for
   one skill, in that skill. Everywhere else links to it.
4. **List it** in its section's README and in the table above.
5. Run `npx sfdx-lwc-jest -- --maxWorkers=2 scripts/skills.test.js`. It fails on a skill that isn't
   listed or doesn't link to its rules, a file out of place, a shelf that doesn't take up every question, or a path that leads nowhere.
