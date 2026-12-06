---
name: load-demo-center
description: Load Kvell's made-up demo center (30 rooms, 95 teachers, one demo day of absences and covers) into a Salesforce org, so the Kvell tab has something to show. Use on an empty org after deploying Kvell.
---

# Load the demo center into an org

Plain steps for any agent with a shell, Node and the Salesforce CLI (`sf`). The org is the one with
CLI alias `kvell`; Kvell must already be deployed there, and the logged-in user given Kvell Admin
(`skills/deploy-to-org`, steps 3 and 4). Every name in the
demo center is invented (`preview/syntheticCenter.js`); never load real staff or children.

1. **Choose the demo day.** It defaults to the coming Monday (today, if today is Monday). It must
   be a real date, Monday to Friday; the loader refuses anything else before it sends a record.
   Absences, covers, a daily count and a field trip land on that day; every other weekday shows the
   usual week.
2. **Load.** From the repo folder: `node --no-warnings scripts/load-demo.mjs` (or add a date,
   `YYYY-MM-DD`). Done means a line starting `Loaded 1274 of 1274 records.`
3. **If it refuses** ("the org already has … record(s)"), the org has Kvell records, perhaps from
   an earlier load. The loader only adds records, never changes or deletes them; ask the person
   what they want before doing anything else.
4. **If it fails partway** ("Failed while loading"), the records saved before the failure stay in
   the org, so a second run will refuse. Report Salesforce's message and how far it got; removing
   the partial records is deleting data, so ask the person first.
5. **Check** in the Kvell tab: go to the demo day. It should show 30 rooms, with short stretches
   marked where teachers are out.

How it works: `preview/demoRecords.js` turns the demo center into records for
`sf data import tree`; `scripts/demoRecords.test.js` proves the records, read back, plan the same
day as the demo center.
