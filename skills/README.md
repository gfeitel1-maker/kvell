# Kvell's skills

**Maintaining a delivered installation?** Start with [the owner guide](../OWNER.md).

Everything an AI tool needs to run, change, move, deliver or look after Kvell, sorted by job. Plain
Markdown and scripts, so any tool can follow it. **Start here:** find the job, read that section's README
(its rules), then follow the skill. These skills hold for every version of Kvell; what one version needs
alone is in its own part's folder (`salesforce/skills/`, `windows/skills/`, `cloudflare/skills/`), all
listed in [MENU.md](../MENU.md).

| Section | The job | Skills |
|---|---|---|
| [use](use/README.md) | Running the day in Kvell, for an admin | `operate-kvell` |
| [change](change/README.md) | Making Kvell do something different, in every part | `change-kvell`, `add-protocol-statement`, `update-every-part`, `type-a-screen`, `type-connecting-code`, `write-a-screen-in-typescript` |
| [design](design/README.md) | How Kvell looks and reads | `visual-design`, `styling-conventions` |
| [move](move/README.md) | Backups, and moving from one place to another | `move-kvell` |
| [test](test/README.md) | Trying Kvell the way a center would, and the screen check | `morning-test`, `screen-check` |
| [deliver](deliver/README.md) | Building the Kvell a center picked from the menu, and putting main live on the builders' own places | `build-to-order`, `deploy-main`, `set-up-security` |

`tools/` holds scripts more than one skill uses. What Kvell does is not here: that is its protocol
(`docs/protocol/README.md`), which wins wherever a skill disagrees with it.

**The line between them:** *use* changes the center's day. *Change* changes what Kvell does; *design*,
only how it looks. *Move* changes where Kvell is kept, and nothing it does. *Test* changes nothing.
*Deliver* builds a center's own Kvell from what is already there, and puts main live on the builders' own places. Anything only one part needs is in
that part's folder, and the sections point to it.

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
   part's sheet names the few setup steps that can't go through it.
6. **Ask first, saying what it would do,** before opening a page to people who aren't signed in,
   sending messages, deleting records, agreeing to terms or spending money.
7. **Say what was checked and what wasn't.** A check not run is never called a pass.
8. **Kvell plans coverage.** It is not the official staffing record, and it doesn't replace anyone
   counting the room.

The licence is in `LICENSE.md`: a center may change and use its copy for noncommercial purposes;
selling it needs permission.

## Adding to it

1. **Find its section** from the table. If it is true of one part only, it goes in that part's
   folder ([MENU.md](../MENU.md), "Adding to the menu"). A new section only for a job none of these covers: give it a README with the same three headings
   ("What goes here", "Rules", "Skills"), and a row above.
2. **One folder, one job:** `skills/<section>/<name>/SKILL.md` (for one part,
   `<part>/skills/<name>/SKILL.md`), opening with its `name` (the folder's) and a
   `description` of what it does and when to use it, then numbered steps. Its scripts live beside it.
   Right after the title, it links to its section's rules (copy the line from any skill).
3. **Say a thing once.** A rule for several sections goes above; for one section, in its README; for
   one skill, in that skill. Everywhere else links to it.
4. **List it** in its section's README and in the table above.
5. Run `npx sfdx-lwc-jest -- --maxWorkers=2 scripts/skills.test.js`. It fails on a skill that isn't
   listed or doesn't link to its rules, a file out of place, a part's sheet that leaves a template heading unanswered, or a path that leads nowhere.
