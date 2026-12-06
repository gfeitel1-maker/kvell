# DATA: from Salesforce records to the rules

Part of [Kvell's protocol](README.md). `kvellRecords` is the one place that knows Kvell's object
and field names; the rules never see Salesforce ([../data.md](../data.md)).

| ID | Statement | Status |
| --- | --- | --- |
| DATA-1 | Salesforce records MUST become the rules' input in one place, with names, picklist values, times and links translated. | in force |
| DATA-2 | An odd value MUST pass through as it came, both when read from Salesforce and when written back to it (an unknown weekday, kind, role, source or status), so the rules or Salesforce show it as a problem, never quietly fixed or dropped. | in force |
| DATA-3 | A time MUST be read in every form Salesforce sends it ("12:00:00.000Z", seen in Kvell's org on 2026-12-06). A time with seconds is not trimmed to fit. | in force |
| DATA-4 | With no records, the rules MUST still get a usable center; with more than one center record, the first by id MUST be used. | in force |
| DATA-5 | The Apex loader MUST only read, and MUST read only fields its objects have. | in force |
| DATA-6 | A change MUST be written back in one place: a record in the rules' shape becomes Salesforce fields (only the keys given; blank clears), and links change by exactly what was added and removed, worked out from the links Salesforce holds at that moment; a link held twice MUST be removed down to one. | in force |
| DATA-7 | A request's link to the earlier request it changes (Replaces), an absence's link to the request that recorded it (Request), the admin's "separate" answer and the Replaced status MUST be read and written like any other field; when a request was added MUST be read and never written. | in force |
| DATA-8 | A new link (a room's age group, a special day's room) MUST carry a key made of its two records' ids ("roomId:ageGroupId", "specialDayId:roomId"), which Salesforce holds unique, so two admins saving at the same moment can't both make it. Salesforce refusing a link as a copy MUST be taken as done (the link exists): no error is shown, and the records reload as after any save. Links made before keys get theirs from the backfill in `skills/deploy-to-org`. | in force |
| DATA-9 | Messages to teachers, the center's channels and default channel, and a teacher's own channel MUST be read and written like any other record, with Salesforce's channel names ("Salesforce Email") becoming Kvell's ("email") and back; who sent a message and when MUST be read but never written from the screens (Salesforce records them, MSG-14). | in force |
| DATA-20 | Every example center (D95) MUST be invented: teachers' names come only from Kvell's made-up name lists, an address can never reach anyone (`.invalid`), and the center's name says "(synthetic)". | in force |
| DATA-21 | Every example center MUST load by the same path as a real org: written as records (`preview/demoRecords.js`) with each teacher's email and qualified-as-lead mark and each usual block's effective dates when it has them, then read back through kvellRecords, it MUST plan every day of its week exactly as it does itself. The empty center MUST be exactly what kvellRecords reads from an org with no Kvell records. | in force |
| DATA-22 | The coverage rules MUST plan every day of a week for every example center without failing, and show the problems the center was made to have and no others (each center's expected rooms under and problem kinds are checked). | in force |
