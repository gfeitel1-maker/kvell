---
name: load-demo-center
description: Load one of Kvell's made-up example centers (the demo center of 30 rooms and 95 teachers by default, or the small, split-shift, large, messy or empty one) into a Salesforce org, so the Kvell tab has something to show. Use on an empty org after deploying Kvell.
---

# Load an example center into an org

First read [the rules for every skill](../../../skills/README.md#rules-for-every-section), [every part's](../../../MENU.md#rules-for-every-part) and [this part's sheet](../README.md).

Plain steps for any agent with a shell, Node and the Salesforce CLI (`sf`). The org is the one with
CLI alias `kvell`; Kvell must already be deployed there, and the logged-in user given Kvell Admin
(`salesforce/skills/deploy-to-org`, steps 3 and 4). Every name in the
example center is invented (`core/preview/centers/`, DATA-20); never load real staff or children.

1. **Choose the center** (D95). The same centers the preview's picker shows (`?center=`):
   | Key | What it is |
   |---|---|
   | `demo` (default) | 30 rooms, 95 teachers, full days, two leads and an assistant per room |
   | `small` | 10 rooms (three infant rooms, two each of ones, twos and threes, one pre-K, D273), 25 teachers, part-timers on mornings, two floats covering lunches |
   | `split` | split shifts, a teacher in two rooms, a mixed-age room, a 6:30 AM room and a 6:30 PM room |
   | `large` | 60 rooms in two buildings, 140 teachers with 10 substitutes, short Fridays, one room shut on Wednesday afternoons (about 1,600 records) |
   | `messy` | missing emails, an inactive room still in use, overlapping blocks, a teacher leaving, one starting |
   | `empty` | nothing: loads no records, so Kvell opens on the first setup's box |
2. **Choose the demo day.** It defaults to the coming Monday (today, if today is Monday). It must
   be a real date, Monday to Friday; the loader refuses anything else before it sends a record.
   Absences, covers and a field trip land on that day; every other weekday shows the
   usual week. The demo center's special programs (D106) move with it: an after-school club on the
   demo day, and a family gym on that week's Saturday and the next.
   Every center but `demo` is built around that day: its absences land on it, and the dates that
   depend on it (the messy center's teacher starting next week, the large center's Fridays and
   Wednesdays) are counted from its week.
3. **Load.** It always loads into the org whose alias is `kvell`, whatever was named in step 1: check
   with `sf org display --target-org kvell` that this is the one. From the repo folder: `node --no-warnings salesforce/load-demo.mjs [center] [YYYY-MM-DD]`,
   for example `node --no-warnings salesforce/load-demo.mjs small 2027-01-04`. With no center it loads
   `demo`. Done means a line starting `Loaded N of N records.` (1279 for `demo`). For `empty` it
   only checks the org has no Kvell records and says `Nothing to load`.
4. **If it refuses** ("the org already has … record(s)"), the org has Kvell records, perhaps from
   an earlier load. The loader only adds records, never changes or deletes them; ask the person
   what they want before doing anything else.
5. **If it fails partway** ("Failed while loading"), the records saved before the failure stay in
   the org, so a second run will refuse. Report Salesforce's message and how far it got; removing
   the partial records is deleting data, so ask the person first.
6. **Check** in the Kvell tab: go to the demo day. The demo center shows 30 rooms, with short
   stretches marked where teachers are out; another center shows its own rooms (6, or 60 for
   `large`), and `empty` opens on the first setup's box ("Bring in your spreadsheet").

How it works: `core/preview/demoRecords.js` turns a center into records for `sf data import tree`;
`scripts/demoRecords.test.js` and `scripts/exampleCenters.test.js` prove the records, read back,
plan every day of the week the same as the center itself (DATA-21). The loader has not yet been run
against an org with any center but `demo`.
