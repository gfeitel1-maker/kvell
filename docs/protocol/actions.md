# ACT: what an admin can do, and what happens

Part of [Kvell's protocol](README.md). Every action here is an admin's (ACCESS-1). Kvell never
suggests who should cover (D23) and never changes a schedule on its own.

| ID | Statement | Status |
| --- | --- | --- |
| ACT-1 | An admin MAY open Kvell, which MUST open on the center's today in the center's time zone, and MAY move a day back, a day forward, or back to today. | in force |
| ACT-2 | Each day MUST be planned only from its own records: a day outside the records held MUST show "Loading…", never a plan made without them, and MUST ask for its records. | in force |
| ACT-3 | A load MUST ask for at most 62 days; a missing, backwards or longer range MUST be refused. | in force |
| ACT-4 | When records from an older, slower load arrive after a newer one, they MUST NOT replace it. | in force |
| ACT-5 | An admin MAY choose a room's under stretch to open Assign cover. Closing it, pressing Escape or moving to another day MUST put it away and MUST NOT save anything. | in force |
| ACT-6 | A cover MUST be saved only when the admin chooses a teacher in Assign cover, for that teacher, room, date and stretch. | in force |
| ACT-7 | A save MUST go through Salesforce's own checks. A refusal (a time that isn't a time, a validation rule) MUST be shown in its own words, and nothing is saved. | in force |
| ACT-8 | After a save, the day MUST be loaded again, so the grid shows what Salesforce now holds. | in force |
| ACT-9 | An admin MUST be able to undo, one step at a time (R15). | planned |
| ACT-10 | Every change MUST be recorded in history (R16). | planned |
| ACT-11 | Messages to teachers MUST be drafted for the admin to review and send, never sent automatically (R18, D30). | planned |
