# Coverage rules: where each one lives and what tests it

The rules are written out in full in the project wiki (`../wiki/product/spec.md`, section 4). This
page maps each rule number to its code and its tests. A test checks that every rule marked
**built** here has at least one test whose name starts with its number
(`scripts/rules.test.js`).

Code: `force-app/main/default/lwc/coverageRules/coverageRules.js`
Tests: `force-app/main/default/lwc/coverageRules/__tests__/coverageRules.test.js`

| Rule | In plain words | Status |
|---|---|---|
| R1 | A usual block applies on its weekday, within its effective dates (both ends included) | built |
| R2 | A closed day or closed weekday: nobody planned, no room under, a cover is a problem | built |
| R3 | An absence removes the teacher from everything for its time | built |
| R4 | A cover moves its teacher out of their usual place, breaks included | built |
| R5 | An inactive teacher's blocks and covers count for nothing | built |
| R6 | A room needs children ÷ children per teacher, rounded up; nap figure in the room's nap window | built |
| R7 | Present = teachers placed in the room by usual blocks or covers, minus absent and moved | built |
| R8 | Under = fewer present than required, as stretches with the shortfall | built |
| R9 | Mixed-age rooms: the age group needing the most teachers wins | built |
| R10 | Double-booked or duplicate placements, and a cover over a break, are problems | built |
| R11 | End not after start is refused; outside opening hours is allowed and flagged | built |
| R12 | Closed-day covers, inactive teachers or rooms, no age group, count over limit, bad ratio | built |
| R13 | The parts of a cover its room doesn't need are flagged | built |
| R13a | A room that needs a teacher but has no lead present is flagged | built |
| R14 | Assign cover lists every active teacher alphabetically, with facts and effects, no ranking | built |
| R15 | Undo, one step at a time | later (screens) |
| R16 | Every change recorded in history | later (server) |
| R17 | Removing an absence never removes a cover | later (server) |
| R18 | Messages are drafted, never sent automatically | later (server) |
| R19 | Messages go by each teacher's channel; failures shown | later (server) |

## Technical calls made while building (for review)

- **Double-booked counts nowhere.** A teacher placed in two rooms at once counts toward neither,
  so the shortfall shows instead of one room looking covered by someone who can't be there.
- **Requirements apply during opening hours.** Outside them a room needs no teachers; blocks there
  are still flagged (R11).
- **Usual blocks on a closed day are not problems**, since they repeat weekly; only covers are.
- **A cover that provides the room's only lead is still needed** (R13 with D35).
- **A cover during its teacher's absence** is shown as a problem (filed under R3), since it fills
  nothing.
