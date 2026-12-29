# PRINT: Kvell on paper

Part of [Kvell's protocol](README.md). Whatever Kvell prints, from its own Print (This week's plan, All rooms
or Daily summary, and Print day on Coverage, SETUP-9, SETUP-76, SETUP-96) or from the browser's Print on any
screen, is set out for a printed page, not the screen shrunk (D248). What the plans themselves hold is in
SETUP; these statements say how any page reads on paper. They hold for Kvell's own page (the Windows program,
the Cloudflare app, the trial and the preview); printing from inside Salesforce, under its own header and tabs, is
not a concern (D259).

Where it lives: the shared style file's print rules (`core/screens/lwc/kvellStyles`), which every screen
takes; the frame's (`kvellApp`), which leave out its own parts and head the page; a screen's own only where
its page needs a layout of its own (This week, Rooms' usual rooms, the Calendar's year, the printed plan).
The style sheet of every page that holds Kvell sets the paper's margins and leaves off the preview's and the trial's bar (`core/build/page.css`).
The screen check takes each key screen and both plans in print, Letter width, and stops if anything that only
works on a screen shows, if a list prints empty, or if the Daily summary leaves too little room on its page
(`skills/test/screen-check`).

| ID | Statement | Status |
| --- | --- | --- |
| PRINT-1 | On Kvell's own page, paper MUST NOT carry what only works on a screen: the list of screens, the top bar or title row with its controls and search, the saved line and Undo, buttons, tabs, choices that filter what shows (what is chosen prints instead as one plain line, such as "Every day · All age groups" on Rooms or "Show: All" in History), links whose words only go to another screen or back, a side panel's tools, the Calendar's drop box, or a pop-up over the page. A link whose words are content (a teacher's name in Needs you, a room) MUST print as plain words, in ink, with no arrow, and a list MUST NOT print empty: a list folded on screen (Rooms' age groups and rooms) MUST print open, and fold again after (D248). | in force |
| PRINT-2 | On paper a card, a row, an entry or a room's column MUST NOT be cut across two pages, and a heading MUST NOT be left at the foot of a page without what follows it; a list longer than a page MUST break between its rows, and the Calendar's year between its months; with no hover on paper, a day in Coverage's month MUST be written out whole, never cut short (D248). | in force |
| PRINT-3 | With one thing chosen (a teacher, a room, a request, a message), the page MUST print its card alone, in the page's flow, not the list it was chosen from nor a drawer over it; a chosen teacher's card MUST print every section open (Week, Schedule, Contact, Role), with no arrows, and close again as it was after (D248). | in force |
| PRINT-4 | On paper colour MUST NOT be the only signal: what a fill, a stripe or a drawn icon says on screen MUST print as drawn, beside the words that also say it, whether or not the browser is set to print backgrounds; Rooms MUST print the staffing count in words without dots or empty placement slots and fit every staff member's full schedule details ("2 of 3") (D248). | in force |
| PRINT-5 | A printed screen MUST be headed by one line with the screen's name, and its date or dates where it moves through dates ("Coverage · Mon, Dec 7, 2026"); a plan Kvell prints MUST carry its own title instead, with no other heading over it (D248). | in force |
| PRINT-6 | Every printed page MUST have half-inch margins, on whatever paper the printer holds (Letter or A4): Kvell MUST NOT force a paper size. The Daily summary of a center of about 30 rooms on a usual day (the 30-room test fixture's 32 rooms, DATA-61) MUST fit one Letter page with at least half an inch to spare at its foot; a fuller day MAY run on to a second page, broken only between lines (PRINT-2) (D248, SETUP-76). | in force |
| PRINT-7 | The browser's own Print on Coverage's Day view MUST print what Print day prints, the Daily summary for the date shown (SETUP-96), since the day's board only works on a screen (D248). | in force |
| PRINT-8 | A board that scrolls sideways on screen (Rooms' usual rooms) MUST print every column, wrapped to the page's width, with nothing past the paper's edge (D248). | in force |
| PRINT-9 | This week printed by the browser MUST print what it shows (its counts, its days and the rooms short today) without the plan's choices; while its plan is drawn for Print, only the plan MUST print (D248, SETUP-9). | in force |
