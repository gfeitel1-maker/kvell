# ROOMS: the rooms screen and one room's week

Part of [Kvell's protocol](README.md). Rooms and age groups set up (D60, D76), and one room's week with time down the left (D42, D69).

| ID | Statement | Status |
| --- | --- | --- |
| ROOMS-1 | The Rooms screen MUST list every room, active and inactive, in display order then name, each with its age groups and their ratios and nap figures, its child count, its nap window and whether it is active (D22, D28, D33, D40). | in force |
| ROOMS-2 | Choosing a room or an age group MUST shade its row with a full outline, never an edge bar (D73), mark it pressed, and open its editor beside the lists (D72). | in force |
| ROOMS-3 | The room editor MUST let the admin set the name, display order, child count, nap start and end, active, and the room's age groups (several allowed, D40); "Add a room" MUST open an empty one. Saving MUST send the room with its age groups. | in force |
| ROOMS-4 | The Rooms screen MUST NOT delete a room or an age group; a room is made inactive instead (ACCESS-3). | in force |
| ROOMS-5 | Before anything is sent, the editor MUST check what Salesforce's validation rules and field sizes check and say in words, beside the field, what is wrong: a name is needed; a child count is a whole number 0 or more; nap times are both set or both blank, on 5-minute marks, with the end after the start; children per teacher is a whole number 1 or more, and the nap figure blank or 1 or more. | in force |
| ROOMS-6 | The Rooms screen MUST list every age group with its children per teacher, its nap figure ("Same" when blank) and how many rooms use it, and MUST let the admin change one or add one. | in force |
| ROOMS-7 | Each room on the Rooms screen MUST offer "Open its week", which opens that room's week. | in force |
| ROOMS-8 | One room's week MUST show the week containing today, Monday to Sunday across the top and time down the left with the grid's hour lines (D56, D69), each day the room's coverage marks and counts exactly as the day grid draws them (D67, D70); a closed day MUST say so in words; previous and next week MUST move a week at a time. | in force |
| ROOMS-9 | One room's week MUST head the grid with the room's age groups and ratios, its child count and its nap window. | in force |
| ROOMS-10 | Choosing an under stretch on one room's week MUST open that day on the grid with Assign cover for that stretch; the week MUST NOT name or suggest any teacher (D23). | in force |
| ROOMS-11 | A room that doesn't exist MUST say so; an inactive room MUST say it isn't planned; a day the records don't cover yet MUST say "Not loaded yet" and ask for it to be loaded, never show a plan made without its records. | in force |
| ROOMS-12 | Every term on the Rooms screen and one room's week MUST come from the center's words (D48), and a missing name MUST show as "(no name)". | in force |
| ROOMS-13 | Both screens MUST work by keyboard and screen reader: every action a real button with a name, every input labelled, each error tied to its field with focus moved to the first one, today marked as the current date; Escape MUST close the editor. | in force |
