# LEAVE: leave requests and absences

Part of [Kvell's protocol](README.md). Time-off requests to process (D65, D66) and the absences list, the only place a reason is shown (D25).

| ID | Statement | Status |
| --- | --- | --- |
| LEAVE-1 | Reading a request MUST take the sender from its "From:" line (for a forwarded email, the first one that is a teacher's) and MUST match a teacher only when exactly one has that address, compared without case; otherwise no teacher is matched. | in force |
| LEAVE-2 | Reading a request MUST find its first day off and the end of its range, written as today, tomorrow, a weekday (the next one on or after the day), "Dec 9", "December 9", "12/9", "Dec 21-23" or "21st to 23rd"; it MUST NOT read the day someone returns ("back on the 28th") or the date the email was sent as a day off, and words like "tomorrow" MUST count from the date the email was sent when it gives one on or before today. | in force |
| LEAVE-3 | Reading a request MUST find a range of times written like "1-5pm" or "from 9 to 11:30", and MUST NOT read dates, or numbers without a sign of a time (am, pm, minutes, "from", "between"), as times. | in force |
| LEAVE-4 | Reading a request MUST guess its kind from its words: sick (sick, ill, doctor...), vacation (vacation, trip, holiday), otherwise other; the first one mentioned wins. | in force |
| LEAVE-5 | Whatever reading a request can't read MUST stay empty rather than be guessed, and the same text on the same day MUST always give the same answer. | in force |
| LEAVE-6 | An uploaded email file (.eml) MUST show only its From, Date and Subject lines and its plain-text body, decoded; any other text file MUST show as it is. | in force |
| LEAVE-7 | The requests list MUST show who, when, where it came from and its kind, filtered by kind (All, Sick, Vacation, Other) and status (New, Set aside, Accepted); the chosen request and filters MUST be shaded with a full outline and say they are chosen, never an accent on one edge (D73). | in force |
| LEAVE-8 | A request's message MUST be shown only on the leave screen, beside the chosen request, as it came (D25, like a reason). | in force |
| LEAVE-9 | The teacher, days and times read from a pasted, uploaded or forwarded message MUST be marked "Read from the message, not checked yet" with a dashed outline until the admin changes one or says they are right (D66); a teacher form request and an accepted one MUST NOT be marked. | in force |
| LEAVE-10 | When no teacher is matched, the screen MUST say so and let the admin choose among the active teachers; Accept MUST refuse, in words, a request with no teacher or no first day. | in force |
| LEAVE-11 | Accept MUST record one absence for each day of the request the center is open and that teacher isn't already recorded absent for that time, whole day or with its times, with its kind as the reason, then mark the request accepted and say what was recorded and skipped; nothing becomes an absence before Accept (D65). Wrong dates or times, a range over 60 days, or no day left to record MUST be refused in words with nothing saved. | in force |
| LEAVE-12 | Set aside MUST put a request away and Move back to new MUST bring it back, changing only its status; Save changes MUST keep what the admin corrected without accepting it. | in force |
| LEAVE-13 | Add a request MUST take pasted text or a .txt or .eml file read in the browser, and save it as a new request (source paste or upload) with what was read from it; an empty message, one over 32,000 characters, another kind of file, a file over 1 MB or one that can't be read MUST be refused in words. | in force |
| LEAVE-14 | Where requests are chosen and added, the screen MUST say plainly that forwarding emails to Kvell and the teacher form are not built yet. | in force |
| LEAVE-15 | The absences list MUST show the absences in the records held, newest first, with date, teacher, times or whole day, and reason (the only place a reason is shown, D25), filtered by teacher, and MUST say which dates are held. | in force |
| LEAVE-16 | Record absence MUST take an active teacher (found by search), a date, whole day or start and end, and a reason from the center's list, and MUST save without a preview (D37); a missing teacher, date or time, wrong times, or a clash with an absence already recorded for that teacher MUST be refused in words. | in force |
| LEAVE-17 | Removing an absence MUST ask first, and Keep MUST leave it as it is. | in force |
| LEAVE-18 | The leave screen MUST NOT suggest, rank or name anyone to cover (D23). | in force |
| LEAVE-19 | The leave screen's terms for teacher, absence, absent and reason MUST be the center's own words (D48). | in force |
| LEAVE-20 | Every control on the leave screen MUST be a real button with a name, every input MUST have a label, groups of toggles MUST be named, and what was done MUST be announced. | in force |
| LEAVE-21 | Missing or odd data (no lists, an unknown kind, status or source, a blank message or name, a teacher not on the list, times that can't be read, long text) MUST show in words, never an id, a blank or a broken screen. | in force |
