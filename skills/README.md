# Kvell's skills

## Choose the next action

Start with [the owner record](../OWNER.md#before-you-start). Identify the installation,
host, enabled departments, signed-in role and requested outcome. If the target or authority
is unclear, inspect only. Read the shared rules below, then the matching section or host
sheet and one task. Follow another link only when its condition applies.

| Request | Start here | Evidence before finishing |
| --- | --- | --- |
| Prepare an owner handoff | [Build to order](deliver/build-to-order/SKILL.md) | Rehearse the selected outcome with only shipped files |
| Set up a new installation | [Set up](../OWNER.md#set-up) and the selected host | Save and reload. Check sign-in and denied access where supported |
| Pick departments or connect storage | [Independent departments](../OWNER.md#choose-independent-departments) | Confirm the selected build mode and whether edits survive restart |
| Change who can see or assign | For installed departments use [Organization and permissions](../OWNER.md#organization-and-permissions). For host controls use [security setup](deliver/set-up-security/SKILL.md) | Verify effective access and a denial where supported |
| Run today’s schedule | [Daily operations](use/README.md) | Read back the selected date and changed assignment |
| Customize, upgrade or maintain | [Maintain](../OWNER.md#maintain) | Compare against the owner’s baseline and test the changed workflow |
| Restore, move or reopen | [Recover](../OWNER.md#recover) | Verify restored data, access and reconciliation on an isolated copy |

A setup request can mean configuring an existing center. Check the installation record
before creating anything. A failed save calls for a fresh read before retrying. A failed
restore keeps writes paused. Record the target, result, evidence, remaining risks and
next owner decision in the installation’s private record. Never infer release approval.

## Read a skill

Use the description to select one skill. Read **When to use**, **Inputs** and
**Allowed changes** before acting. Check **Verify** and **Recover** before a write.
Follow the applicable branch of **Execute**. Finish with **Hand back**, including
anything blocked or unverified. A skill describes capability. The owner authorizes
the action. Recheck the target whenever a task crosses hosts or accounts.

## Find a procedure

| Section | The job | Skills |
|---|---|---|
| [use](use/README.md) | Running the day in Kvell, for an admin | `operate-kvell` |
| [change](change/README.md) | Making Kvell do something different, in every part | `change-kvell`, `add-protocol-statement`, `update-every-part`, `type-a-screen`, `type-connecting-code`, `write-a-screen-in-typescript` |
| [design](design/README.md) | How Kvell looks and reads | `visual-design`, `styling-conventions` |
| [move](move/README.md) | Backups, and moving from one place to another | `move-kvell` |
| [test](test/README.md) | Trying Kvell the way a center would, and the screen check | `morning-test`, `screen-check` |
| [deliver](deliver/README.md) | Building the Kvell a center picked from the menu, and putting main live on the builders' own places | `build-to-order`, `deploy-main`, `set-up-security` |

Use [the host menu](../MENU.md) for Salesforce, Cloudflare or Windows procedures.
Shared scripts live in `tools/`. The [protocol](../docs/protocol/README.md) defines product
behavior and takes precedence over skills. Stop and report a conflict with the running copy before changing it.
Builder publication and synthetic trial procedures require separate authorization.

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
   `description` of what it does and when to use it, then these headings in order
   `When to use`, `Inputs`, `Allowed changes`, `Execute`, `Verify`, `Recover`, `Hand back`.
   Use level two for these headings and nest procedure details beneath them. Keep scripts beside the skill.
   Under Inputs, it links to its section's rules (copy the line from any skill).
3. **Say a thing once.** A rule for several sections goes above; for one section, in its README; for
   one skill, in that skill. Everywhere else links to it.
4. **List it** in its section's README and in the table above.
5. Run `npx sfdx-lwc-jest -- --maxWorkers=2 scripts/skills.test.js`. It fails on a skill that isn't
   listed or doesn't link to its rules, a file out of place, a part's sheet that leaves a template heading unanswered, or a path that leads nowhere.
