# ACCESS: who is allowed where

Part of [Kvell's protocol](README.md). Kvell is for a center's early childhood admin team only
(D4): not teachers, who may not have Salesforce or Microsoft accounts (D8), and not the front desk.

| ID | Statement | Status |
| --- | --- | --- |
| ACCESS-1 | Kvell MUST give access through one permission set, Kvell Admin, and MUST NOT grant anything to any profile or other permission set. | in force |
| ACCESS-2 | Kvell Admin MUST grant read, create and edit on every Kvell object and access to every field that can carry it, so an admin never meets a field they can't see. | in force |
| ACCESS-3 | Teachers, rooms, age groups and the center MUST NOT be deleted, only made inactive, so the history of past days survives. | in force |
| ACCESS-4 | The Kvell tab MUST be shown only to people with Kvell Admin. | in force |
| ACCESS-5 | Kvell's Apex MUST run as the signed-in person (with sharing, user-mode reads and saves), so someone without Kvell Admin can neither load nor save Kvell records. | in force |
| ACCESS-6 | Kvell MUST NOT have any field that could hold weekly hours, pay or HR records (D5). | in force |
| ACCESS-7 | An absence's reason MUST NOT be shown anywhere but the absences list (D25): not on the grid, not in Assign cover, not in a plan. | in force |
| ACCESS-8 | Teachers MUST NOT be able to sign in to Kvell or receive anything from it except the messages an admin reviews and sends (D27, D30). | planned |
