# ACT: what an admin can do, and what happens

Part of [Kvell's protocol](README.md). Every action here is an admin's (ACCESS-1). Kvell never
suggests who should cover (D23) and never changes a schedule on its own. Undo, history and messages to teachers are
planned as COVER rules R15 to R19 ([../rules.md](../rules.md)).

| ID | Statement | Status |
| --- | --- | --- |
| ACT-1 | An admin MAY open Kvell, which MUST open on the center's today in the center's time zone, with that today's month and the 31 days after it held wherever the center is, and MAY move a day back, a day forward, or back to today. | in force |
| ACT-2 | Each day MUST be planned only from its own records: a day outside the records held MUST show "Loading…", never a plan made without them, and MUST ask for its records. | in force |
| ACT-3 | A load's first and last dates MUST be at most 62 days apart; a missing, backwards or longer range MUST be refused. | in force |
| ACT-4 | When records from an older, slower load arrive after a newer one, they MUST NOT replace it. | in force |
| ACT-5 | An admin MAY choose a room's under stretch to open Assign cover. Closing it, pressing Escape or moving to another day MUST put it away and MUST NOT save anything; it MUST also close, saving nothing, when records reload with its room no longer active or no longer on the list (SHOW-26). | in force |
| ACT-6 | A cover MUST be saved only when the admin chooses a teacher in Assign cover, for that teacher, room, date and stretch. | in force |
| ACT-7 | A save MUST go through Salesforce's own checks. A refusal (a time that isn't a time, a validation rule) MUST be shown in its own words, not Salesforce's wrapper, in whichever shape Salesforce sends them (a list, the words alone), and nothing is saved. | in force |
| ACT-8 | After a save, the day MUST be loaded again, so the grid shows what Salesforce now holds; if the newest load then fails, the records MUST be loaded once more before the save is answered. | in force |
| ACT-12 | A record saved on any screen (rooms, teachers, absences, requests, settings) MUST go through Salesforce's record service, which applies each admin's access and the validation rules, with links changed by exactly what was added and removed; a new special day whose rooms cannot all be linked MUST be removed again, so a closed day with no rooms never reads as the whole center closed, and if removing it fails too, the refusal MUST be shown with a sentence saying the new special day couldn't be removed and should be checked in Setup; a refusal MUST be shown in its own words, and after a save the records MUST be loaded again. | in force |
| ACT-13 | When another load starts while a save's reload is under way (a screen asking for other dates), the save MUST NOT be answered, and the next change MUST NOT start, until the newest load has finished, so both see records read after the save. A save made while a load is under way MUST reload the dates that load asked for, so they still arrive. | in force |
| ACT-14 | When nothing could be loaded as Kvell opened, Kvell MUST offer Try again beside the reason, which loads the center's today again. | in force |
| ACT-15 | When records arrive (a load or the reload after a save), each day MUST be worked out at most once for those records, shared by every screen that shows it, and only the days a screen shows MAY be worked out: the home and the counts beside the screens work out today alone, and only Calendar works out its week and month, so a save never freezes the page while days nobody sees are planned. | in force |
| ACT-16 | Once a cover chosen in Assign cover has saved, the grid MUST say so in the center's words: who now covers which room and when ("Avery Elmstead is now covering Infants 3, 10:45 AM to 11:15 AM."), only once the answer to that cover's own save says yes, never because records arrived; a refused cover MUST say it wasn't saved, with the refusal's own words. The line MUST clear when Assign cover opens again, the day changes or another screen is chosen. | in force |
| ACT-17 | Today MUST be worked out again whenever a screen asks for records or another screen is chosen, so after midnight Kvell moves on to the new today without being opened again, loading the new today's week, month and the 31 days after it when they aren't held. | in force |
