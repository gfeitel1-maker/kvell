# SETUP: center settings, words and special days

Part of [Kvell's protocol](README.md). The center's hours and time zone, its own words (D3, D48), absence reasons, special days (D51), and the printed daily plan (D43).

| ID | Statement | Status |
| --- | --- | --- |
| SETUP-1 | Setup MUST list its sections (the center, words, absence reasons, special days) on the left and show the chosen section's form beside it; the chosen section MUST be shaded with a full outline and marked as current, never with an edge bar (D68, D72, D73). | in force |
| SETUP-2 | The center's name, opening and closing times, open weekdays and time zone MUST be saved together; a blank name, a missing time, a time off the 5-minute marks, closing not after opening, no open weekday, or a time zone the browser doesn't recognise MUST be refused in words (R11). | in force |
| SETUP-3 | Every one of Kvell's words MUST be shown with the center's own word in an input, a blank input meaning Kvell's word, shown as its placeholder; saving MUST keep only the words the center changed, and a word over 40 characters MUST be refused in words. "Back to Kvell's words" MUST fill in Kvell's words and save nothing until the admin saves (D3, D48). | in force |
| SETUP-4 | The admin MAY add, rename, remove and reorder the center's absence reasons, saved in their order; a blank, repeated or over-long reason MUST be refused in words. Words and reasons MUST NOT be saved before the center itself exists (D25). | in force |
| SETUP-5 | Special days MUST be listed newest first with their date, name, what changes and their rooms (none meaning the whole center); the admin MAY add, edit and remove them, and removing MUST ask first (D51). | in force |
| SETUP-6 | A special day MUST change something (closed all day, or an opening or closing time other than the usual one); its times MUST be on 5-minute marks, closing after opening, within the center's usual hours; one that alone would leave no open hours MUST be refused, all in words (R11, D51). | in force |
| SETUP-7 | Setup MUST NOT save anything until the admin presses Save or confirms Remove; a section's unsaved changes MUST be kept while another section is open and when the records reload, and the section MUST say it isn't saved yet. | in force |
| SETUP-8 | Setup's headings, labels and choices MUST use the center's own words (D3, D48). | in force |
| SETUP-9 | The home's "Print the daily plan" MUST print today's plan: for each room in display order, on its own page, what it needs, its coverage stretches with their counts and who is in each, and the covers placed; time runs down the left of each room's table with the room named at the top (D43, D69). It MUST NOT be offered on a closed or not-yet-loaded day, and the plan MUST NOT show on screen. | in force |
| SETUP-10 | The printed plan MUST NOT show an absence reason or a request's text (D25, ACCESS-7). | in force |
| SETUP-11 | Every Setup control MUST be a named button or a labelled input with a visible focus; moving a reason MUST keep focus on that reason and say where it went. | in force |
