# TEACH: the teachers screen and one teacher's week

Part of [Kvell's protocol](README.md). Teachers, their roles and qualifications (D74, D76), their usual schedules and room assignments, and one teacher's week (D42, D69).

| ID | Statement | Status |
| --- | --- | --- |
| TEACH-1 | The Teachers screen MUST list every teacher in name order, never ranked (D23), active first and inactive last, each with their role, whether they are qualified as lead (shown separately from the role, D74), their usual rooms and their contact details, in the center's words. | in force |
| TEACH-2 | Active teachers with no room on their usual schedule from today on MUST be gathered as "Not placed in a room" (D76). | in force |
| TEACH-3 | The list MUST filter by name as the admin types, and MUST say so when no teacher matches or there are none yet. | in force |
| TEACH-4 | Choosing a teacher MUST shade it with a full outline (D73) and show beside the list their name, role, qualified as lead, email, mobile and active to change; saving MUST send the teacher record; moving to another teacher MUST NOT save anything. | in force |
| TEACH-5 | A teacher MUST NOT be deleted from these screens; they MAY be made inactive, and are kept with their past days (ACCESS-3). | in force |
| TEACH-6 | "Add a teacher" MUST create a teacher, and MUST refuse in words a missing name or an email address without an @ and a domain. | in force |
| TEACH-7 | The chosen teacher's usual schedule MUST show each of the center's open weekdays, with their blocks in time order: what it is (room, break, planning time, on shift), the room for a room block, and the times; blocks that ended before today MUST NOT show, and a block on a closed weekday or on no real day MUST still show. | in force |
| TEACH-8 | A block MUST be refused in words when it isn't on a day from Monday to Sunday, a time is missing or unreadable, the end isn't after the start, a time isn't on a 5-minute mark, a room block has no room, or it has no kind Kvell knows; a block that isn't a room block MUST NOT carry a room. | in force |
| TEACH-9 | Changing or removing a block that already applied before today MUST NOT edit those days: the block MUST end the day before today, and a change MUST start today as a new block; a block starting today or later MAY be changed in place or removed. | in force |
| TEACH-10 | A new block MUST start today. | in force |
| TEACH-11 | "Copy Monday to the other weekdays" (the center's first open weekday) MUST ask before acting, then replace every other open weekday's blocks from today on with that day's, by the rule in TEACH-9. | in force |
| TEACH-12 | Each teacher MUST offer "Open their week". | in force |
| TEACH-13 | One teacher's week MUST show the week containing today, the center's open days across the top and time down the left with lines at each hour and half hour (D42, D56, D69), MUST move to the previous and next week, and choosing a day MUST open it on the grid. | in force |
| TEACH-14 | Each day MUST show where the teacher is, as the coverage rules work it out: in a room (by name), covering (tinted like a cover), break, planning time, on shift, absent and double-booked, each in words and never by colour alone. | in force |
| TEACH-15 | An absence's reason and a request's text MUST NOT appear on the Teachers screen or a teacher's week (D25, ACCESS-7). | in force |
| TEACH-16 | A closed day, a day not loaded, a day that can't be worked out, an inactive teacher and an unknown teacher MUST each say so in words. | in force |
| TEACH-17 | One teacher's week MUST offer "Record an absence", opening Leave for that teacher. | in force |
| TEACH-18 | Every control on these screens MUST be a real button or a labelled field with visible focus; a field's error MUST be tied to it. | in force |
