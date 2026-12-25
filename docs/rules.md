# Coverage rules: where each one lives and what tests it

The COVER part of [Kvell's protocol](protocol/README.md): each built rule is a statement in force, proved by a test that names it.

The rules are written out in full in the project wiki (`../wiki/product/spec.md`, section 4). This
page maps each rule number to its code and its tests. Every rule marked **built** here must have
at least one test that names its number (`scripts/protocol.test.js`).

Code: `core/engine/rules` (Rust), built as WebAssembly into the static resource
`core/screens/staticresources/kvellRules.resource` (`npm run rules:build`), which every part's screens ask through one
doorway, `core/screens/lwc/kvellRules/kvellRules.ts`. They were first written in JavaScript; step 2c of the
Rust plan removed that copy, and the rules in Rust stay held to what it answered (below).
Tests: `core/screens/lwc/kvellRules/__tests__/`, asking the rules through `core/preview/testRules.js`
Cases: `core/engine/rules/cases/`, the questions the rules answer and today's answers, each listing the
rules it proves; `scripts/coverCases.test.js` asks the rules every one, by the question's name in the rules, and the rules in Rust
(`core/engine/rules`) answer them: `cargo test` in `core/engine` asks them every case, and
`core/engine/compare/compare.mjs` asks them about 3,000 random made-up centers and fails on any answer that differs from
the one recorded from the rules in JavaScript before they were removed. Its `README.md` says how to read the cases and how to record them again.

| Rule | In plain words | Status |
|---|---|---|
| R1 | A usual block applies on its weekday, within its effective dates (both ends included); how it repeats is R36 | built |
| R2 | A closed day or closed weekday: nobody planned, no room under, a cover is a problem | built |
| R2a | A special day closes the whole day, opens late or closes early, for the center or chosen rooms; usual schedules shrink to fit | built |
| R3 | An absence removes the teacher from everything for its time | built |
| R4 | A cover moves its teacher out of their usual place, breaks included | built |
| R5 | An inactive teacher's blocks and covers count for nothing; one inactive from a day (D153) is inactive on that day and after, every screen judging the date it plans or acts on, and a plain list of names judging today. One with a first day (DATA-68) isn't active before it: a plan and a choice for a date leave them out until then, their usual schedule before it is no problem to say, and a cover before it counts for nothing and is said. They haven't left, though (the doorway's `hasLeft`): a plain list of names, and the word "inactive", ask whether someone has left | built |
| R6 | A room needs its set child count ÷ children per teacher, rounded up; nap figure in the room's nap window. Its daily child count is retired (R26) | built |
| R7 | Present = teachers placed in the room by usual blocks or covers, minus absent and moved | built |
| R8 | Under = fewer present than required, as stretches with the shortfall | built |
| R9 | Mixed-age rooms: the age group needing the most teachers wins | built |
| R10 | Double-booked or duplicate placements, and a cover over a break, are problems | built |
| R11 | End not after start is refused; outside opening hours is allowed and flagged | built |
| R12 | Closed-day covers, inactive teachers or rooms, no age group, a child count that can't be judged, bad ratio | built |
| R13 | The parts of a cover its room doesn't need are flagged | built |
| R13a | Only when a center turns on the lead check (off by default, D74): a room that needs a teacher but has no lead present is flagged | built |
| R14 | The rules' grouped list (a teacher's Assign cover, TEACH-21, and the connector's who could cover, API-19) gives every active teacher with facts and effects, grouped by the facts for the stretch (free, on a break or planning time, in another room, not scheduled, already in this room, absent, and last those who can't be here for any of it, R61; SHOW-101) and alphabetical within each group, never ranked or suggested (D23, D98); a teacher's availability that day is one more fact, never a group or an order (R37); the stand-in list (R38) groups those it lists the same way | built |
| R15 | Undo, one step at a time | built |
| R16 | Every change recorded in history | built |
| R17 | Removing an absence never removes a cover | later (server) |
| R18 | Messages are drafted, never sent automatically | built |
| R19 | Messages go by each teacher's channel; failures shown | built |
| R20 | An override (the admin marking a room fine for a time on one date, D92) takes that room out of "under" for those times, within its open hours; its counts stay as they are; after the override ends the room is judged again, and nothing else (a cover, a changed schedule) removes it | built |
| R21 | Each override is listed on its room with who marked it, its note and the time it is fine until (its end, or the room's closing if earlier); where two overlap, the one lasting longer is said; the grouped list's facts and effects (R14) are unchanged by it | built |
| R22 | An override with unusable times, or for a room that is inactive or gone, changes nothing and is flagged; one on another date or a closed day marks nothing | built |
| R23 | A special day MAY repeat every week on its date's weekday until a chosen last date (both ends included); each repeat is that day's special day, except a day taken off the repeat; a last date that isn't a real date, or is before the first, repeats nothing and is flagged on the first date | built |
| R24 | A room MAY have its own opening and closing time, a blank one being the center's; the room is judged within its own hours (open from its opening, needing nobody after its closing), special days still narrow them, and hours that can't be used (off the 5-minute marks, closing not after opening) are flagged and the center's are used | built |
| R25 | "Outside opening hours" follows the rooms: a room's usual block is judged against its room's own hours, other blocks against the center's widened to every room's; a special day against the hours of the rooms it names (the whole center: every room's); the day's hours run from the earliest open room to the latest | built |
| R26 | Ratio is judged by each room's set child count only: a daily child count is never read, so it neither changes a room's need nor is flagged (D92 sets R6's daily count aside; a day with fewer children is the admin's override, R20) | built |
| R27 | A special program (D106) MAY be placed on a date, repeating weekly until a last date except days taken off (as R23); on each date it falls on, an active program is one more entry of the day's rooms, after the real rooms (kind "program", its id as roomId, with its name, its place: its room's name or the place typed, and its hours: the day's own, else the program's usual hours); an inactive program runs nowhere. Real rooms are kind "room" | built |
| R28 | A program needs, during its hours only, the staff it says it needs, or its age group's ratio for its children (rounded up, as R6, no nap figure); one naming both or neither, a count that isn't a whole number of zero or more, or an age group missing or with an unusable ratio needs "?" and is flagged | built |
| R29 | Only covers staff a program, never usual schedules: a cover naming a program counts toward it as a room cover counts toward a room (counts, under, not needed, the grouped list's facts and effects (R14), teachers' segments), and its teacher is not in their own room then; a cover naming both a room and a program, or a program not running that day, staffs nothing and is flagged | built |
| R30 | A program runs on a closed day: the center stays closed (the closed-day sentence still applies), the day's rooms hold only the programs running (`programsOnly`), their covers count and are not covers on a closed day, and a cover in a room still is | built |
| R31 | A program day naming a program that isn't there, a second day of one program on one date (the first by id runs), times that can't be used (the day's own or the program's), or a last repeat that isn't a date after the first is flagged; one with unusable times doesn't run | built |
| R32 | The day's hours widen to every program running; on a closed day with programs running, the day's hours are the programs' own, earliest start to latest end | built |
| R33 | The lead check (R13a) never applies to a special program: a program's noLead is always empty, even when the center asks for a lead, so nothing counts or lists a program for leads, a cover there is never kept for its lead (R13), and choosing a lead from a program loses it nothing | built |
| R34 | The day's status is worked out in one place: open, closed, or programs only (R30); the center's open weekdays are Monday to Friday when none are set, a weekday sent as text is read as its number, and a list with none usable opens on none; why a day is closed is the names of the special days closing the whole center (each once), else the weekday it never opens; the next open day is the first the rules plan open within a year after, not stopped at the records held, since opening depends only on the open weekdays and special days | built |
| R35 | Places (rooms and special programs) are named, placed and ordered in one place: rooms by display order (blank as 0), then name read as a person reads it ("Room 2" before "Room 10", letter case aside; the one name order, `compareNames`, every list of people or places uses), then id; then the special programs, by start time, then name, then id; a program is where its room is when it names one that is there with a name, else the place typed; a cover staffs its program when it names one, else its room (R29) | built |
| R36 | A usual block repeats every week (the default) or on chosen dates (D154, D163); a block on chosen dates applies on those dates only, its weekday not read. Chosen dates are written as one text, separated by commas, semicolons, spaces or line breaks, split the same way by every part (`splitDates`, and Apex's door). Effective dates still bound every kind. A repeat Kvell doesn't know, chosen dates with none, or any date that isn't a date (one bad entry among good chosen dates included) is flagged and the block never applies, in every part. Kvell once let a block repeat every 2, 3 or 4 weeks (D154); one saved or read that way is never turned into every week: it is a repeat Kvell doesn't know (`everyFewWeeks` says how many weeks it asked for, so the screens say so in plain words, TEACH-62), flagged, and applies on no day until the admin changes it. One function, `blockAppliesOn(block, date)`, decides it for every screen and every part; two blocks repeat alike when they land on the same dates (`repeatLanding`), and two blocks meet only on a date both apply (`blocksMeet`) | built |
| R37 | Availability (a usual block of kind "available", D154) says when a teacher can be called in. It places nobody: it is never in a room, never counts toward a room's need, never makes a room covered, never double-books or clashes with real placements, and is never used to rank, sort, filter or suggest anyone (D23), with one exception (D175, Greg: "One person who can cover the day first, if available, then two people."): for a stand-in split by shift (R40), who can take the whole absent teacher's day is listed first under "Can take the whole day", then everyone else under "Can take part of it"; nobody is hidden, and within each section this rule holds. The grouped list (R14) gives it as one more plain fact beside the teacher (`available`: the times that day, overlapping ones joined, less any time the teacher is absent, R3, or can't be here, R61; a whole-day absence leaves none) | built |
| R38 | A whole-day stand-in (D163): when a teacher is absent the whole day (an absence with no times), one person can be put in their place (or, for a day of two shifts or more that nobody can take whole, one for each shift, R40). They take the absent teacher's day as Kvell shows it without the absence (`standInPieces`): each stretch that teacher would be in a room or special program (their usual blocks and their own covers), the same rooms and times, joined where one place runs on; the absent teacher's break and planning time, time on shift in no room and any double-booked time are left out, so those stay gaps and the break cover around them is unchanged. The stand-in's time is ordinary covers, one per piece, each naming the absent teacher (`standsInFor`), so ratio (anyone in a room counts, R8), problems, messages, Undo and the door treat it as any cover; a stand-in leaves their own room as any cover does (R4). Who could stand in (`standInOptions`) is every active teacher of any role but the one absent and anyone absent the whole day, with their role, the facts for those times, what choosing them would do and when they are available, grouped and ordered as the grouped list (R14) groups them (`groupStandInOptions`: someone already in the absent teacher's room for part of the day goes under "already in" ahead of their break), never ranked or suggested (D23). Each also has the part of the day they can take (`takes`: the pieces less any time they are absent or can't be here, R61, and, when they said when they are available that day, outside it) and the rest (`misses`, each with why); putting them in puts them in for `takes`, and the rest stays uncovered (what choosing them would do is for `takes`). The door puts one in only while the teacher is still absent the whole day, as the screen read their day (ACT-78), and a stand-in's covers come off together, with Take out on Today, in Coverage or in a teacher's week, or with a special program's day that takes off one of its pieces (ACT-77, ACT-79). `standInBlockIds` gives the absent teacher's blocks that day, sent with the change (ACT-78) | built |
| R39 | An absence with only one of its two times (D174; Kvell's screens and Salesforce never save one, but the door on one computer or in the cloud and older records may hold one) counts as one whole shift, never the teacher's other shift: absence is by shift. A teacher's shifts that day are the stretches their usual blocks place them (`shifts`; every kind but availability, R37), joined where they meet, so a break inside a shift is part of it and a shift has time off on either side. A shift leaves out what the plan leaves out: usual blocks are cut to a special day's hours (R2a), a block in a room inactive or closed that day counts for nothing (R12), a closed day has none (R2), and an inactive teacher has none (R5). Covers never change a teacher's shifts, so a cover assigned after the absence (one the grouped list offered, R14, or a stand-in's) never grows the shift it counts or joins two shifts. Only a teacher no usual block places that day (a substitute, or anyone on a closed day with a special program's cover, R30) has their covers, in rooms and special programs, in place of shifts, and then only the covers the time falls in (a start at or after a cover's start, before its end; an end after its start, up to and at its end), joined where more than one holds it, never the next or the one before and never joined to a cover not holding it, so a cover assigned later never moves or shrinks the absence unless it holds the time, where the grouped list (R14) already shows them absent (a recommendation, not yet Greg's words). The problem then says it counted their cover, not a shift (`cover`). A start alone takes the shift it falls in (at or after the shift's start, before its end), else the next one; an end alone takes the shift it falls in (after the shift's start, up to and at its end), else the one before. With no shift that way (after the last, before the first, or no block or cover that day), it runs from the start to the day's end or from the day's start to the end. It counts as those times everywhere an absence counts (R3, R37, the grouped list's facts, R14, a stand-in's `out`); it is not a whole day, so no stand-in (R38). It is always said (`oneTimeAbsence`, with the times it counts, whether they are a shift and whether that shift is their cover), never settled silently, so the admin confirms or fixes the times; but not for an inactive teacher, whose absences count for nothing (R5), and nothing on a closed day with no special program's cover of theirs. Its one time must still be a time on a 5-minute mark, and a start at midnight at the day's end or an end at midnight at its start is no time to begin or end one (`notATime`); otherwise it is refused (R11) and counts for nothing. The screens read the times it counts from this problem | built |
| R40 | A stand-in shift by shift (D175, Greg: "One person who can cover the day first, if available, then two people."). It applies to a teacher absent the whole day whose usual blocks give them two shifts or more that day (R39's shifts, worked out without the absence); a teacher whose shifts are their covers (no usual block that day, such as a substitute) always has R38's stand-in for the whole day (a recommendation, not Greg's words). The day's pieces (R38) are clipped at the shifts' edges, and a piece or part of one outside every shift (a cover of theirs between or around shifts) goes with the nearest shift, the earlier on a tie (a recommendation). Each shift (`shifts`) has its usual shift's own times (`start`, `end`), the stretches of its pieces outside them (`extra`), its pieces and who could take that shift alone (`options`, as R38 lists them for those pieces: what each takes and misses, SHOW-165); a shift with no piece is left out, and with fewer than two left the day is R38's. `options` stays R38's whole list. `byShift` says nobody can take the whole day (every piece, nothing missed), so one person is put in for each shift. Nobody is filtered out of any list: when someone can take the whole day the screen lists those who can first, under "Can take the whole day", then everyone else under "Can take part of it" (Greg's words above; the exception R37 and SHOW-165 name), and the shift lists appear only when nobody can (a recommendation); within each list R37 and SHOW-165 hold. Kvell never suggests who (D23). Each shift's stand-in is its own change of ordinary covers naming the absent teacher (ACT-80); one person's covers in that teacher's place that day still come off together (ACT-79), so one person in for every shift is one stand-in for the day (ACT-81); and nobody is put in for a time someone already stands in for them (ACT-82) | built |
| R41 | Who could go in to a gap (D187, Greg: "go with your recommendations"). For a place (a room or a special program running that day) and a gap in it, `couldGoIn` answers every active teacher of any role in name order (R35), nobody left out, each with the plain facts the pop-up says. Someone **could go in** (`can`) when, for at least 15 minutes of the gap in all (or all of a shorter gap), they are not absent, not at a time they can't be here (R61), not on a break or planning time, not already counted in this place, and either on shift in no place, not scheduled, or in another place that keeps its need, and its lead when the center requires one (R13a; never for a special program, R33), without them then (no effect, D36); `gives` is those times, joined, and `whole` says that is all of the gap. Availability (R37) is not read. `group` is by role alone: substitutes and floaters (`subs`), admins (`admins`), and everyone else (`teachers`). `fact` is one plain fact: for someone who could go in, `spare` when any of their time is in a place with some to spare (that place, the one with least to spare if they move between places, how many it has to spare at the least, and `nap` when all of it falls in that room's nap window), else `free`, else `notScheduled`; for anyone else, in this order, `absent`, `notHere` or `here` when that is the whole gap, `short` (the place they would leave under, the one left shortest if they move between places, and by how many at the most), `onlyLead` (the place they are the only lead of, R13a), `break`, `absent`, `notHere`, `here`, `doubleBooked`, `inRoom` (a place whose need can't be judged), `free`, `notScheduled`. `groupCouldGoIn` gives the list a center can turn on: only those who could go in, in Greg's three groups in his order (`subs`, `teachers`, `admins`), empty groups left out, within each those who can take the whole gap first, then by name, then by id. Nothing else orders or hides anyone; nobody is scored, starred or picked (D23). A stretch the rules refuse is refused as `coverOptions` refuses it | built |
| R43 | A break or planning time changed for one day only (D195, `dayChanges`). A day change names its teacher, date and kind (`break` or `planning`; `hours` is R46's), and the usual times of the block it changes, the new times for that day, or both. Usual times and new times: that day the usual block of that kind with exactly those times (one that applies that day, R1, R36) is replaced by the new times. Usual times alone: that block is skipped that day, so the teacher counts wherever the rest of their day puts them (their own room, R7), and a cover over that time is no longer over a break (R10). New times alone: a break or planning time added for that day (an early closure's breaks, D198). The usual week is never changed. A day change on a closed day changes nothing (D50). One naming a teacher who isn't on the list (`unknownTeacher`), a kind that isn't break or planning (`dayChangeKind`), times that can't be used (R11), neither usual times nor new times, or usual times no usual block of that teacher, kind and day has (`dayChangeNoBlock`, so a block moved since is never matched by guess) changes nothing and is flagged. A stretch from a day change carries its id (`dayChangeId`) | built |
| R44 | A meeting takes its people out of their rooms for its time (D195, `meetings`). A meeting is one record a person (its `teacherId`), the people of one meeting sharing its `key` and `name`; each repeats as a usual block does (every week on its weekday, in the weeks of the cycle it names, R45, or on chosen dates, within its effective dates, R1, R36). For its time the person is in the meeting (a stretch of place `meeting` carrying its `meetingId`), ahead of anything else in their usual day, a break included: they count in no room, so a room they would be in is judged without them and may go under (R7), and they could not go in anywhere (R41, fact `meeting`; in the grouped list's groups, R14, with those away). An absence takes them out of the meeting too (R3). A cover during it puts them in the cover's room and is flagged (`coverOverMeeting`), since they can't be in two places. It is not an absence: it has no reason and counts as no time out. A teacher who is not active is in no meeting, and a meeting alone is not flagged as an inactive teacher's usual schedule (R12). One with times that can't be used (R11), a missing or unknown weekday or dates (R1, R36), or naming a teacher who isn't on the list (R12) is flagged, naming the meeting (`recordKind` `meeting`), and changes nothing | built |
| R45 | A center's usual schedules repeat over `cycleWeeks` weeks, 1 to 8 (D197); anything else, or none, is 1, every week, and then nothing below is read. Each date is in a week of the cycle (`weekOfCycle`, 1 to `cycleWeeks`): counted on from the last week numbered on the calendar (`weekMarks`, a week's Monday and its number) on or before the date's week, or back from the first one after it; with none numbered, the week of Monday, January 1, 2024 is week 1; a mark whose date isn't a date or whose week isn't one of the cycle's is skipped. A weekly usual block may name the weeks it is in (`weeks`, a list or one text "1,3"; none is every week): with the center given, `blockAppliesOn` (R36) also needs the date's week to be one of them, and `blocksMeet` says two weekly blocks in no week in common never meet; the day's plan reads them so. A weekly meeting is read by its weeks the same way (R44), and a week the cycle doesn't have is flagged on it. A block on chosen dates isn't read by its weeks. A week that isn't a whole number from 1 to `cycleWeeks` is flagged (`badWeeks`) and the block applies on no day, in every part; while the center repeats every week, weeks aren't read at all. A block's weeks are part of how it repeats (`repeatLanding`: `weeks:1,3`). The keepers read the center's cycle from the block's teacher's center (DATA-50) | built |
| R46 | A person's hours set for one day (D203, a shift switch, `dayChanges` of kind `hours`). The day change names their usual hours that day (`usualStart`, `usualEnd`: from the start of their first usual block that isn't availability or a meeting to the end of their last, as `usualHours(data, teacherId, date)` gives them, after R45's weeks; null on a closed day or one they have none) and their new hours (`start`, `end`); the people of one switch share a `switchKey`. Breaks and planning time changed for that day (R43) are placed first. Then the whole day moves by the difference of the starts and is cut to the new hours: each usual room, on-shift, break or planning stretch of theirs that day moves by that much, inside the new hours; the room or on-shift stretch that ends last runs on to the new end (even when a break ends the day), so a longer day stays in their last room and a shorter one is cut. They keep their own rooms, and their break moves with their hours (a break or planning stretch carries the change's id, `dayChangeId`). The day's rooms (`usualRoomBlocks`) read with the switched hours. The usual week is never changed, and a meeting stays where it is. A second set of hours for the same person that day changes nothing and is flagged (`duplicate`). Usual hours that are no longer theirs that day (`dayChangeNoBlock`) or new times that can't be used (R11) change nothing and are flagged. Kvell never suggests who should switch | built |
| R47 | What a time-off request runs into (D195, D197, D204; `requestChecks`), given it as { teacherId, startDate, endDate, start, end, sick } and when it came, { date, time } on the center's clock (null when unknown). Its days run from its first to its last (an end before its first is the first alone), at most 60 days on (FORM-4). In order: `closed` when every one is closed (R34), and then nothing else; `noNewTimeOff` with its open days on which a special day marked `noNewTimeOff` falls (R23, rooms or none); `notice` with the whole hours given (0 once begun) when the center's `noticeHours` is a whole number from 1 and it came fewer hours before its first open day starts (its start time, else the center's `openTime`, else midnight), never for sick time; `roomOut` with the rooms where, on one of its open days and in its time, its teacher usually is (`usualRoomBlocks`) and another teacher usually there then has an absence, only when the center sets `noteRoomOut` and the request names its teacher; time that other teacher can't be here (R61) is no absence, and is not noted. Each says whether the teacher form refuses: `closed` and `notice` do, `noNewTimeOff` unless sick time, `roomOut` never. A special day marked `noNewTimeOff` with no times is no `nothingToChange` problem (R11). | built |
| R60 | Each person's hours on a day, for a center that turns on hours for payroll (D199, `dayHours(data, date)`). Worked out from the day as planned, never typed in or kept (ACCESS-6), in minutes, counted in the plan's 5-minute slots so a minute counts once however placements overlap; no pay rates and no judging of overtime (D122). For each person with any of them that day, in the records' order: **worked**, every minute placed in a room or special program (usual block, cover or stand-in), on shift, in planning time or in a meeting, two places at once counting once; **break**, the minutes of a break they take (a break a scheduled duty takes, in whole or in part, a cover, R10, or a meeting, R44, is worked, and the day is marked `breakLost`, with the break minutes taken, `breakLostMinutes`, and what took them, `breakLostTo`: `cover`, `meeting`, in that order (D230); the break is the one their day has once one-day changes apply, R43, so moving or skipping a break for the day doesn't lose it (a duty at its new time does), and a day with no break has none to lose; a cover over their meeting over their break is both; planning time a duty takes is just worked); **timeOut**, by absence (`absenceId`, `minutes`), the worked minutes of their usual day the absence took away, a break inside an absence being neither time out nor break (the screens find each absence's reason; the rules never read one, D25); **usual**, the minutes their day works on that date as scheduled (its week in the cycle, special days and one-day changes applied: a shift switch, R46, or a break moved or skipped, R43; with no covers, meetings or absences); **beyond**, the minutes worked outside their usual day's worked minutes; and for someone with no usual week at all (no usual room, on-shift, break or planning block on any day: a substitute, an admin), **asNeeded**, every minute worked, in place of beyond. Time the plan has them working while they can't be here (R61) is in none of these but in **plannedNotHere**, there only when there is any, so an hour planned is never dropped without a word; a break then is no break taken and none lost. A closed day has none (R2); an inactive person none (R5). | built |
| R61 | When a person can't be here, given to the rules beside the records (`notHere`: a teacher, a date, a start and an end; the whole day is 00:00 to 24:00). Then they count nowhere, as someone in two rooms at once counts in neither (R10): not in a room, on shift, in a meeting or on a break, and a cover then fills nothing. Being planned then, a break included, is a problem of its own kind (`plannedNotHere`), said once for each stretch with the rooms they would be in and the covers that fill nothing; a cover over their break or meeting isn't said as well. As a choice for a time, the fact has its own name, `notHere`, apart from `absent` and from `notAvailable` (outside the hours they gave, R37): in the facts for a cover (R14, where it is a group of its own, last, when it is all of the time asked about; someone who can't be here for part of it is grouped by the rest), in who could go in (R41), and in why a stand-in can't take a piece (R38); it comes off their availability (R37). Someone who can't be here is still listed (R14). An absence and time they can't be here at once is the absence (R3). It takes nothing away from a stand-in for them: their day is read without it (R38). It counts for nothing for an inactive teacher (R5) or someone not on the list, and on a closed day matters only to a special program's cover and who could take it (R30). Times that can't be used count for nothing and are said (R11). Nothing says why they can't be here. With none given, nothing changes | built |
| R62 | When a person is taken by the center's own plan on a date (`takenOn(data, teacherIds, date)`), for each asked: the stretches from the first minute the day's plan places them to the last, joined where they meet, so a break inside a shift is part of it and the gap between two shifts is not. Their usual blocks as the day has them, covers, one-day changes, meetings and time in two rooms at once all count; availability (R37) doesn't. It reads neither the times they can't be here (R61) nor time out: two plans that each ask it of the other never wait on each other's answer, and recording or removing an absence changes nothing. An absence with one time (R39) counts inside what is taken when it counts as a shift, and outside it when no shift lies that way, so whoever reads both reads that absence's own times. Someone not on the list, or not active that day (R5), is never taken | built |
| R63 | What R62 answers, in a form to keep (`takenFrom(data, teacherIds, from)`), true for every day from the one asked, for good: `stretches`, one after the other, each from a date to a date (the last with no end) with the weeks that repeat in it, 1 to 8 (R45), the first the week its first day is in; and `days`, the single days that differ. A new stretch begins only where something in the records begins or ends (a usual block's or a meeting's effective dates, a first day or a day inactive from, a special day that repeats, a week numbered on the calendar), so a far date costs no more than a near one. `takenBetween(kept, from, to)` opens it out for the days asked, `{ date, start, end }` each, and needs none of the records; a form it can't read is refused, never read as not taken. Each form carries the version of the rules' answers it was worked out by (`TAKEN_VERSION`), raised when they change, so one kept by an older version is worked out again | built |
| R64 | What a room needs MAY also be said in need lines, kept with it (`needs`; no screen writes one yet, and nothing sends one). A line says when: its weekdays (none: every day the center opens), a first and a last date (either blank: no beginning, no end), a start and an end (blank: from the room's opening, to its closing); and any of three things: at least this many people (`atLeast`), children for each person (`childrenPerPerson`), and a number of children (`children`). Its name is shown, never judged. At each minute the room is open, of the lines in force: the **children** are the line's count, else the room's own; of several, the line for the fewest dates (only weekdays the center opens are counted; dates with no beginning or end are more than any with both, and among those fewer weekdays come first, then a line that has one of the two), then for the fewest of the room's usual hours, then the larger count. The **ratio** is the usual one, each age group's own (R6, R9) or, in place of them all, that of a line that says a ratio and nothing else, not even when; any other line's ratio replaces the usual one for its time, stricter or looser, as an age group's nap ratio does, and where those overlap, nap's included, the strictest wins. The need is the children by that ratio, rounded up, or the largest `atLeast` if that is more; with no children it is nobody, whatever a line says is the least. A place with lines but no age group, no children (a blank count or 0) and no line saying children or a ratio (a gate) needs its lines' numbers alone, and nobody at any other time or on any other day. Children with no ratio still need "?" (R12), and so does a room naming only age groups that can't be used, even with no children: a number never hides a missing ratio. Outside the room's hours a line counts for nothing; one for the day partly or wholly outside its usual hours is flagged (R11). Where lines with days, dates or hours make the need other than it would be without them, that stretch of `required` names the line that does (`by`, "" for one with no name), the first in the list where several do; a line that changes nothing is never named. The room's `children` is the most there at any minute of the day. With no lines a room is judged exactly as before; so is one that names an age group, on a day none of its lines is for. A special program has no lines | built |
| R65 | A need line that can't be read, or asks for nothing, leaves the room's need "?" all day on the days it is for, and is flagged by its place in the list and its name (`badNeedLine`); when its days are what can't be read (a weekday that isn't Monday to Sunday, a date that isn't one, a last date before the first, or something that isn't a line at all), that is every day; so are lines that aren't a list. A number of people or of children is a whole number of zero or more, a ratio a number of one or more, and times are as everywhere (R11). On a day the room is closed nobody is needed and nothing is said | built |

## Shared words (D178)

The words the rules use for their general ideas, so they carry to any kind of program Kvell may plan
later. The crate's doc comment (`core/engine/rules/src/lib.rs`) says where each lives in the code.

| Word | Meaning |
|---|---|
| Staff | Anyone Kvell puts in a place; in early childhood a teacher of any role. The code and records keep "teacher" |
| Place | Where staff are put and the need judged: a room, or a special program running that day (R27, R29) |
| Usual schedule | Someone's usual places and times, repeating, made of usual blocks (D48). A shift is one stretch of a day, usual blocks joined where they meet (D174) |
| Need | How many staff a place needs in each 5-minute slot: a number set on the place, or its children by ratio (R6, R9, R28), or what its need lines say (R64). Worked out in one place (`core/engine/rules/src/plan/need.rs`). Fewer present is under (D22) |
| Early childhood | The first set of rules (`core/engine/rules/src/early_childhood.rs`): what a ratio may be, the need by ratio and who counts as a lead (R6, R9, R12, R13a) |

## Decided by Greg while building

- **A room marked fine stays judged by its set child count** (D28, D92): the override doesn't
  change the count, the need or who is counted; it only stops those times being called under, so
  they aren't counted on Today, the screens list or the calendar. The admin says it, never Kvell.
- **Ratios are checked during opening hours only** (D49). Blocks outside them are flagged as
  outside hours, and a cover there is never called "not needed".
- **Usual schedules on a closed day are not problems** (D50); only covers placed on it are.
- **Special days** (D51): close the whole day, or open late or close early, for the whole center
  or for chosen rooms, like Shoresh's half-day groups.
- **Each room its own hours** (confirmed for D95, spec section 10): a room may open earlier or
  close later (or keep shorter hours) than the center; blank means the center's. The split-shift
  center's Early Room opens at 6:30 and its Late Room closes at 6:30 PM, judged like any open time.
- **Special days repeat weekly** (confirmed for D95, spec section 10): "every Friday closes at 3:30
  until June 18" is one special day; one Friday can be taken off it, the rest staying.
- **Daily child counts set aside** (D92): R6's daily count is retired (R26). Ratio is judged by the
  room's set child count, and a day with fewer children is the admin's override (R20). Daily count
  records already in Salesforce are left there, unread.

## Technical calls made while building (for review)

- **Double-booked counts nowhere.** A teacher placed in two rooms at once counts toward neither,
  so the shortfall shows instead of one room looking covered by someone who can't be there.
- **Times are on 5-minute marks.** Anything else is refused (R11), so no time is quietly widened.
- **Records are sorted by id first**, so the result never depends on the order they arrive in.
- **On a special day, usual schedules shrink to the day's or the room's hours.** A teacher whose
  room closes early shows as not scheduled after that, breaks and planning included; a float keeps
  the center's hours, and so does on-shift (float) time of a teacher whose room closed, with any
  break or planning in it; a break or planning outside that on-shift time still ends when the
  teacher's room closes. A teacher whose rooms are all closed for the day isn't scheduled, so an
  absence that day isn't counted. The home room counts only the hours each room has left. Usual
  blocks are judged against the usual hours, so a special day doesn't flag every weekly schedule
  (break round, 2026-12-06).
- **A special day only narrows the hours.** One that would widen them, or names a missing room, is
  flagged. Special days that are each fine alone but together leave no hours close the day (or the
  room), and the one that emptied it is flagged as leaving no hours, so the closing is explained.
- **A cover that provides the room's only lead is still needed**, when the center has the lead check
  on (R13 with R13a, D74); with it off, the ratio alone decides. A cover into the teacher's own usual
  room is never needed.
- **"Not needed" is judged in a fixed order, with earlier spare covers counted as gone.** Two
  covers that are only needed together are never both flagged (found in the 2026-12-05 break round).
- **A cover during its teacher's absence** is shown as a problem (filed under R3), since it fills
  nothing.
- **Incoming data is checked, not trusted** (break round, 2026-12-05). Repeated ids are kept once
  and flagged; a missing "active" means active; a weekday sent as text is read as its number; a
  blank child count needs nobody; a count that isn't a whole number of zero or more, an impossible
  weekday or date (the block then never applies), or a record naming an unknown teacher is flagged. A cover is refused for a room that doesn't exist or is inactive.
- **A room's own hours start from the room, then special days narrow them** (calendar round,
  2026-12-06). A whole-center early close later than a room's own closing changes nothing for it; a
  usual schedule shrinks only where a special day narrows the room's own hours, so a 6:30 opener in a
  6:30 room is never cut to the center's 7:00. A special day that empties the center's own hours is
  flagged once, not again for every room.
- **A repeat's weekday is its first date's.** One special day repeats on one weekday; a calendar file
  repeating on two weekdays becomes two repeats. A day taken off a repeat is kept on the special day
  (its skipped dates), so removing it from the Calendar never deletes the rest.
- **An unknown need hides "under" and "no lead".** When a room's child count or ratio can't be
  worked out, the room shows "?" and the problem, not shortfalls it can't judge (R6).
- **The plan says why a need is unknown** (wording round, 2026-12-07). Each entry of the day's rooms
  carries `needUnknown`, null when its need is known, else one of `NEED_UNKNOWN_REASONS`: badCount
  (the child count), badStaffCount (the staff a program says it needs, flagged as badCount),
  noAgeGroup, missingAgeGroup, invalidRatio, unclearNeed. A room's is the first thing to fix: its
  child count, then its age groups (none, one not on the list, then an unusable ratio); a program's
  is the problem R28 flagged. Screens never work it out again: `needUnknownWords` in kvellGrid is
  the one place that words it, for Coverage ("Need unknown: …") and the setup needs on Rooms and the
  Calendar. Whether a ratio can be used is `isUsableRatio` here, for the rules and the screens alike.
- **Cover answers are kept, and refuse in values** (architecture round, 2026-12-07; the
  rules in Rust, step 2c). The doorway keeps planDay's plan per data set and date, and each cover
  answer per data set, date and stretch, so a screen asking again works nothing out again (ACT-15).
  Inside the rules each of these questions works its day out again: asking about several stretches
  of one day (a teacher's Assign cover, "also cover" after a save) plans that day once per stretch, which the
  rules in JavaScript did once in all, and so do a stand-in's answer and the next open day (which
  plans day after day until one opens). `usualDay`, `usualRoomBlocks` and `nextOpenDay` are kept per
  data set and date too; the plan, `usualDay`, `usualRoomBlocks`, each cover answer and a stand-in's
  answer (its parts as they are first read) come back frozen all through, as they are shared. The screens and the
  connector ask through the doorway's one cover call, `coverFor(data, date, placeId, start, end)`:
  { refused, options }, where refused is why the stretch can't be asked about (a time's refusal,
  notATime, notOnFiveMinutes or endNotAfterStart; noSuchRoom, neither an active room nor a special
  program running that day) or null, and options is everyone who could cover it, none when refused.
  A refusal is a value, never thrown; the connector refuses in its words. coverFor asks the rules'
  `coverOptions` alone: for a stretch refused it throws a `CoverRefused` whose kind is what
  `coverRefusal` answers (the doorway's tests hold the two alike), and the rules' cases ask those two
  by name.
- **A stand-in is asked in one call** (R38, D163). `standInFor(data, date, teacherId)` answers
  { allDay, covers, pieces, blockIds, options }: whether the teacher is absent the whole day, the covers
  putting someone in their place, the day a stand-in takes, the usual blocks it was worked out from,
  and who could take it. It is kept per data set, date and teacher; the pieces, block ids and options
  are worked out the first time they are read (a day the rules can't plan throws on every read), the
  pieces and options by one question, `standInOptions`, whichever is read first. Inside the rules it
  is `absentAllDay`, `standInCovers`, `standInPieces`, `standInBlockIds` and `standInOptions`, which
  the rules' cases ask by name.
- **A day is planned only when its records are held, asked in one place** (architecture round,
  2026-12-07). `coverageHeld`, plain TypeScript beside these rules, answers `heldDay(data, date)`:
  { status: planned, plan }, notLoaded (no records yet, or outside `data.range`) or unworkable (the
  rules can't plan it, as when the center's opening hours aren't times), so no screen plans a day it
  doesn't hold as if nobody were out (ACT-2). An unworkable day is kept per data set and date, so it
  isn't tried again on every draw, and every screen says it in `kvellGrid`'s one wording
  (`unworkableText`, `unworkableShort`), never as not loaded. The rules themselves not ready, or
  stopped by a failure of their own, say nothing about the records: heldDay answers unworkable with
  `stopped` for that draw alone, never kept, the same words say "Kvell's rules stopped working.
  Reload the page." ("Reload page" in a week's or month's day), and the screens are drawn again once
  the rules are back (the doorway's `onRulesBack`). It is also the one definition of the dates read around a
  date (`windowAround`, `centeredOn`) and of the dates today's screens need held (`neededForToday`:
  from today's Monday or the first of its month, whichever is earlier, to 31 days after today; ACT-1,
  ACT-17, SHOW-22). The Time off screen still checks its own dates through `isHeld`, handed on by
  kvellAcceptPlan.
- **Cover facts** are: onShift (at work, not in a room), notScheduled, inThisRoom, inRoom,
  covering, break, planning, absent, doubleBooked. They are grouped beside `coverFor` here
  (`groupCoverOptions`, `coverGroupOf`, `COVER_GROUPS`, R14), so a teacher's Assign cover (`kvellTeacherWeek`), the stand-in list and the
  connector group alike; the room's pop-up lists people A to Z instead (R41, SHOW-206). Every screen, the messages and the connector word a teacher's place and facts through one
  module, `kvellWhere`, in the center's own words.

- **Special programs are entries of the day's rooms** (D106, R27 to R32). A program running that day
  has the same shape as a room (roomId is the program's id; required, staffing, under, noLead,
  overrides), plus kind "program", programId, programDayId, name, place, staffNeeded and ageGroupId,
  so counts, the grouped list (R14) and teachers' days work unchanged. A program's noLead is always empty (R33). A program's problems name it by
  programId (and recordKind "program" or "programDay"), never as a room. Programs come after the
  rooms, by start time, then name. A program held in a room doesn't change that room's own need.
  A day's program entries are the plan's rooms of kind "program"; `programDayDates` /
  `programDayOccurs` give the dates a program day falls on (R23's repeat, shared with special days).
- **One owner for the day's status and for places** (architecture round, 2026-12-07). Screens and the
  connector never read `plan.closed` and `plan.programsOnly` together, or a center's open weekdays,
  themselves: `dayStatus(plan)`, `openWeekdays(center)`, `whyClosed(center, date)`,
  `isOpenOn(center, date)` and `nextOpenDay(data, date)` in the rules say it (R34). What a place
  is, where a program is, the order places are shown in and the place a cover staffs come from
  `coveragePlaces` beside the rules (R35), plain TypeScript over them. The pieces the rules' own plan
  needs (where a program is, the name order, a cover's place) are the rules' own, and coveragePlaces
  hands them on. "Next … under" names and
  opens the same place (`nextPlaceUnder`). Special days that each narrow the hours but together
  leave none close the plan's day (R11) without being a reason `whyClosed` gives; screens that only
  ask whether the center opens (Time off counting closed days) don't see that rare case.
- **The Calendar's rules out of its screen** (architecture round, 2026-12-07). What a special day or
  a special program may be before it is saved, and how a special day is said and sent, live in
  `kvellCalendarRules` (plain TypeScript over these rules); Setup and the Calendar both use it and
  show its one editor, `kvellSpecialDayEditor` (D109). Which days a school calendar dropped in would
  add is planned in `kvellCalendarPlan`, beside the file reader `kvellCalendarFile`.
- **Schedules the center defines** (D154, D163, R36, R37). A usual schedule repeats every week; a block
  on chosen dates covers the odd day. Every 2, 3 or 4 weeks and its first date were taken out (D163):
  "rotating" staff are those who move between rooms, not schedules that repeat every few weeks. A block
  still set that way is kept as it was and flagged, never quietly made every week. Availability is kept with the
  usual blocks (`allBlocks`) but left out of what places anyone (`usualBlocks`); only another
  availability clashes with it in the editor, and the grouped list's groups (R14) ignore it.

## Problem kinds

Every kind of problem the rules report (`PROBLEM_KINDS` in the code), what it names, and what it
means in plain words. A check (`scripts/rules.test.js`) keeps this table and the code's list
equal. Screens find the teachers and rooms a problem is about with `problemSubjects`, whatever
fields it uses.

| Kind | Rule | Names | In plain words |
|---|---|---|---|
| badCount | R12, R28 | room or program | A room's or program's child count (or a program's staff needed) isn't a whole number of zero or more, so its need can't be worked out |
| badNeedLine | R65 | room, line | A line saying what a room needs can't be read, or asks for nothing, so the room's need shows "?" on the days it is for |
| badRepeat | R36 | usual block | A usual block's repeat isn't one Kvell knows (every 2, 3 or 4 weeks included, D163), or a block on chosen dates has none, so it never applies |
| badWeekday | R1, R36 | usual block | A usual block's weekday isn't Monday to Sunday (one on chosen dates needs none), so it never applies |
| badWeeks | R45 | usual block | A usual block names a week the center's cycle doesn't have, or one that isn't a week, so it never applies |
| coverDuringAbsence | R3 | teacher, cover | A cover during its teacher's absence fills nothing |
| coverInClosedRoom | R12 | cover | A cover in a room closed for the day can't apply |
| coverNotNeeded | R13 | cover, times | Part of a cover the room doesn't need |
| coverOnClosedDay | R12 | cover | A cover on a closed day can't apply |
| coverOverBreak | R10 | teacher, cover, times | A cover over the teacher's own break or planning time, so it's lost |
| coverOverMeeting | R44 | teacher, cover, meeting, times | A cover during the teacher's own meeting, so they'd be in two places at once |
| dayChangeKind | R43 | teacher, day change | A change to one day names a kind that isn't a break, planning time or hours (R46), so it changes nothing |
| dayChangeNoBlock | R43, R46 | teacher, day change | A change to one day names usual times no break or planning time of that teacher has that day, or no times at all, or (R46) usual hours that aren't theirs that day, so it changes nothing |
| doubleBooked | R10 | teacher, records, times | In two rooms at once, so counted in neither |
| duplicate | R10, R12, R31, R46 | records, or a repeated record | The same thing entered twice (or one program placed twice on one date); it counts once |
| endNotAfterStart | R11, R22, R24, R31, R61 | record | An end that isn't after its start, a room closing before it opens, or a special day that would leave no hours |
| inactiveRoom | R12, R22 | record, room | A record uses a room that's inactive or doesn't exist |
| inactiveTeacher | R5, R12 | teacher | An inactive teacher still has usual blocks or covers |
| invalidRatio | R12, R28 | room or program | An age group's children per teacher is below one, so it can't be used |
| missingAgeGroup | R12, R28 | room or program | A room names an age group that doesn't exist |
| noAgeGroup | R6, R12 | room | A room has no usable age group, so its need shows "?" |
| notADate | R1, R23, R31, R36 | usual block, special day or program day | A usual block's effective date or chosen date isn't a real date, so it never applies; or a special day's last repeat isn't a date, so it doesn't repeat |
| notATime | R11, R22, R24, R31, R39, R61 | record | A time that isn't a time, or an absence's one time that can't begin or end it (a start of 24:00, an end of 00:00) |
| notStarted | R5, R12 | teacher, cover | A cover before its teacher's first day fills nothing |
| notOnFiveMinutes | R11, R22, R24, R31, R61 | record | A time that isn't on a 5-minute mark |
| nothingToChange | R11 | special day | A special day that neither closes nor changes the hours |
| oneTimeAbsence | R39 | teacher, absence, times | An absence with only one of its two times, counted as the whole shift its time falls in (or to the day's end or from its start, with no shift that way); the admin confirms or fixes its times |
| outsideOpeningHours | R11, R25 | record | Allowed, but outside opening hours: its room's own (a program's: its hours that day), or the center's widened to every room's (D39); or a room's need line outside its usual hours (R64) |
| plannedNotHere | R61 | teacher, rooms, covers, times | A teacher is planned at a time they can't be here, so they count nowhere then and a cover then fills nothing |
| programNotRunning | R29 | cover, program | A cover names a special program that doesn't run that day (not placed on it, inactive or gone), so it staffs nothing |
| twoPlaces | R29 | cover | A cover names both a room and a special program, so it staffs neither |
| unclearNeed | R28 | program | A special program names both how many staff it needs and an age group, or neither, so its need shows "?" |
| unknownProgram | R31 | program day | A program day names a special program that isn't there |
| unknownTeacher | R12 | record | A record names a teacher who isn't on the list |
| untilBeforeFrom | R1, R23, R31 | usual block, special day or program day | A usual block's "effective until" is before its "effective from", or a special day's last repeat is before its first day |
| widensHours | R11, R25 | special day | A special day that would open earlier or close later than the usual hours of what it applies to |
