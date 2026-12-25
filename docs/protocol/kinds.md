# KIND: the department sheets

Part of [Kvell's protocol](README.md). What one kind of department calls things, and which of Kvell's choices it
uses, is on one page, its sheet. Screens ask the sheet; none knows a department itself. There is one sheet so far,
early childhood's.

Where it lives: `core/screens/lwc/kvellKinds` (the contract, and one file a sheet), read by `kvellWords` for Kvell's own
words. Which word is shown is worked out once, as records are read (`kvellRecords`, by `kvellWords.wordsFor`): a
center's records come with `words`, to show, and `ownWords`, what the center typed. A sheet's word still written on a
screen is listed in `scripts/fixedWords`, one file a screen: `toMove` is to be asked for instead and comes off the
list when it is; `stays` is not the sheet's word, each with why, and how many times where it is more than once.

| ID | Statement | Status |
| --- | --- | --- |
| KIND-1 | A sheet MUST hold only its words, its roles (each with the word for it, the names a spreadsheet may use, whether it is called in and whether it counts), the ways it says a need, its pieces (a nap, "Qualified as lead", a school year), the first setup's steps and made-up example names. It MUST NOT hold a rule, a number, a color or who may open what. | in force |
| KIND-2 | A sheet MUST ask only for what Kvell already does: the roles Kvell stores, every one counted, a need said by ratio, and the pieces and steps there are. | in force |
| KIND-3 | A word MUST be the center's own when it typed one; else, for a plural, one made from the center's own singular (SHOW-2); else its sheet's; else Kvell's, which are early childhood's. On early childhood's sheet a center's words MUST come to what it typed and nothing more, so nothing it sees, saves or sends changes for having a sheet. | in force |
| KIND-4 | Only the words the center typed MUST ever be saved: Setup's boxes, a save of them and a Kvell file MUST hold those alone, never a word that is its sheet's. | in force |
| KIND-5 | Code that ships MUST NOT name a department outside its sheet, but in the places a test lists, each with why; the list only gets shorter, held to a number in the test that only goes down. | in force |
| KIND-6 | A shared screen MUST ask for a sheet's word, never write it itself. The texts that still do are listed screen by screen, and a text that isn't listed, or is listed and gone, or is written more often than listed, fails the build. The lists only get shorter, held to numbers in the test that only go down. "Center" on People and access, and on the move to it, means the whole organization and isn't a sheet's word there. "Admin" is also whoever uses Kvell, so the check doesn't look for it; nor can it see one lower-case word that code keeps by itself, which looks like a name in code. | in force |
| KIND-7 | What a sheet hasn't MUST NOT be offered in Setup: no "New school year" without a school year, and no word to rename for a nap or a role it hasn't. | in force |
| KIND-8 | A location MUST keep which sheet it has, blank meaning early childhood. | planned |
| KIND-9 | A location or a file with a sheet Kvell doesn't know MUST be refused in words, never taken for early childhood. | planned |
| KIND-10 | Rooms, the first setup and the import MUST take from the sheet the roles they offer, the names a spreadsheet may use for each and who is called in (so needs no usual week), the first setup's steps and the made-up names in the template's example rows. The line saying what Coverage waits for MUST count the cards those steps make. A sheet with no nap MUST show no nap box or words in Rooms, on a room's week or in the template; one with no "Qualified as lead" MUST have no such column. | in force |
| KIND-11 | Without a school year on its sheet, the Calendar MUST show a year from January to December (12 months, the arrows a year at a time, special days, special programs and a calendar file read for that year, a date written without a year falling in it, save a file's end date in a month before its start's, which is in the next year), and MUST call it a year wherever it would say school year. With one, the year is September to August (SETUP-40). | in force |
| KIND-12 | The Teachers list MUST take from the sheet who is called in: they are grouped apart, a group for each such role in the sheet's order, and are never "not placed". A teacher's card MUST take from the sheet the roles it offers (a role already stored that the sheet hasn't is still shown, never swapped), a new teacher being an assistant where the sheet has that role, else its first. On a sheet with no "Qualified as lead", the card MUST have no such box, and the Teachers list, the card and a teacher's week MUST say nothing of it. | in force |
