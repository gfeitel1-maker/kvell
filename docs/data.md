# Data: the Salesforce objects

Kvell's records, as built in `salesforce/force-app/main/default/objects/`. The spec's data section
(`wiki/product/spec.md` in the builders' vault beside the kvell folder, section 3) is the source; this page records how it was built.

| Object | Holds | Parent |
|---|---|---|
| `Kvell_Center__c` | A location (D119): hours, open weekdays, words (JSON), absence reasons (one per line), the channels it sends messages by (`Channels__c`, separated by semicolons) and its default channel, Kvell's own email address (`Kvell_Email__c`, text up to 255 characters: where admins forward a teacher's email, shown on Time off, ACCESS-36, LEAVE-61), the first setup's items marked done (`Setup_Done__c`, keys separated by semicolons, SETUP-181), whether drafting messages about changes is turned off (`Drafts_Off__c`, a checkbox, unticked by default, D185, MSG-61), and whether a cover also drafts a message to the room's other teachers (`Tell_Room__c`, a checkbox, unticked by default, D198, MSG-500), hours for payroll (`Hours_For_Payroll__c`, a checkbox, unticked by default; `Pay_Period__c`, Weekly, Every two weeks, Twice a month or Monthly, blank is weekly; `Pay_Period_From__c`, the first day of one pay period, for weekly and every two weeks; `Breaks_In_Totals__c`, a checkbox, unticked by default; D199, SETUP-500: the only fields for them, the hours themselves worked out by R60, never kept, ACCESS-6), how many weeks its usual schedules repeat over (`Cycle_Weeks__c`, a whole number 1 to 8, blank is every week) and the weeks numbered on the calendar (`Week_Marks__c`, each a week's Monday and its number, `2026-12-14:2`, separated by commas; D197, R45, DATA-50), and the teacher form's rules: the hours' notice (`Notice_Needed__c`, a number, blank for none), the form's words after a refusal (`Form_Words__c`, text up to 255) and whether Time off notes a room's other teacher out (`Note_Room_Out__c`, a checkbox; R47, DATA-53), who teachers talk to about time off (`Center_Contact__c`, text up to 255) and whether a decision on time off drafts the teacher a message (`Tell_Teacher__c`, a checkbox; D199, DATA-54), whether Kvell's address takes teachers' own requests (`Teachers_Email__c`, a checkbox; LEAVE-82, DATA-55), and whether the teacher form is turned off (`Form_Off__c`, a checkbox; FORM-24, DATA-56) | none |
| `Kvell_Age_Group__c` | Children per teacher, nap children per teacher | Location |
| `Kvell_Room__c` | Display order, active, child count (upper limit), nap start and end, need lines (`Needs__c`, JSON text, DATA-83) | Location |
| `Kvell_Room_Age_Group__c` | One age group of a room (several allowed, strictest wins) | Room |
| `Kvell_Daily_Count__c` | A room's count for one date, and its source. Retired: never read (R26, D92); kept so nothing held is lost | Room |
| `Kvell_Id_Series__c` | The center's one series of ID numbers (D235, D280, DATA-63): a single record, key "center" (unique and required, so two first adds can't make two), holding the last ID number Kvell made (`Last__c`, a whole number of up to 15 digits). Kept apart from every location so saving it changes none and removing a location keeps it; read by the door alone and by the Kvell admin permission set (read-only). The other keepers hold it as `idLast` in the state they save. | The whole org |
| `Kvell_Access__c` | Who may do what in a center moved over to People and access; none has been yet ([engineering/access-salesforce.md](engineering/access-salesforce.md)): one record, key "center", holding one JSON text cut across four fields, and beside it when Salesforce's shares were last right and who they show too much. Kept by `KvellAccessStore` alone; no permission set names it | The whole org |
| `Kvell_Access_Entry__c` | One entry of the record of changes to who may do what, in order (`Seq__c`), only ever added to, by `KvellAccessStore` alone; no permission set names it | The whole org |
| `Kvell_Move__c` | A center's move to People and access, which only whoever runs the Salesforce account can open ([engineering/access-move.md](engineering/access-move.md), "Salesforce"): one record, key "center", holding how far it is and since when, who opened it and until when, the answers kept as a draft, what the last look at who opens what found (JSON cut across four fields; once moved, who the yes said would open what), and why the last yes moved nothing. Kept by `KvellMove` alone; no permission set names it | The whole org |
| `Kvell_Person_Job__c` | Which teachers are one person (DATA-69), in a center moved over; joined from the teacher's card ([engineering/access-one-person.md](engineering/access-one-person.md)): a record for each job of someone who has several, holding whose it is (`Person__c`, a key), the teacher's id as text (`Job__c`, required and unique, so a job is one person's), who said so and when (`By__c`, `At__c`) and the ID number the job had before (`Number__c`); whose the job was each time before its people were joined with more, and since when (`Before__c`, long text as JSON, blank until then); and when the job takes them (`Taken__c`), from which day that is to be worked out again (`Redo__c`), how many changes have asked for it (`Marks__c`), how much the times are (`Length__c`, `Stretches__c`), which version of the rules worked them out (`Version__c`) and when what its location is told last changed (`Told__c`; [engineering/access-taken.md](engineering/access-taken.md)). Kept by `KvellPersonJobs` alone; no permission set names it | The whole org |
| `Kvell_Teacher__c` | Role, qualified as lead, active, first day (`First_Day__c`, a date, blank for always, DATA-68), inactive from (`Inactive_From__c`, DATA-44), email, mobile, ID number (`Employee_Number__c`, D235: one series for the whole center, made by Kvell when none is typed, never the same for two teachers but one person's own jobs, DATA-63 to DATA-66, DATA-71), preferred channel | Location |
| `Kvell_Usual_Block__c` | Kind (room, break, planning, on shift, available), room, weekday, start, end, effective from and until, repeats (every week or on chosen dates; every 2, 3 or 4 weeks kept only as no longer used, D163), dates, weeks of the cycle (`Weeks__c`, such as `1,3`; blank is every week; D197, R45) | Teacher |
| `Kvell_Absence__c` | Date, start and end (both blank = whole day), reason | Teacher |
| `Kvell_Cover__c` | Room or special program (exactly one), date, start, end, stands in for (a teacher, for a whole-day stand-in, R38, or one shift of it, R40) | Teacher |
| `Kvell_Day_Change__c` | A break or planning time changed for one day only (D195, R43, DATA-48), or a person's hours set for one day (D203, R46, DATA-51): date, kind (break, planning or hours), the switch's key joining a shift switch's people, the usual start and end of the block it changes (blank for one added for that day), and its start and end that day (blank when skipped) | Teacher |
| `Kvell_Meeting__c` | One person in a meeting (D195, R44, DATA-49): its name, a key the meeting's people share, how it repeats (every week on a weekday, in certain weeks of the cycle (DATA-52), or on chosen dates), its start and end, and when it takes effect and ends. Master-detail to the teacher |
| `Kvell_Override__c` | A room marked fine for a time on one date (R20): room, date, start, end, note | Room |
| `Kvell_Special_Day__c` | Date, closed all day, opens, closes, the school-calendar event it came from (D158), and whether it takes no new time off (`No_New_Time_Off__c`, R47, DATA-53) | Location |
| `Kvell_Special_Day_Room__c` | A room the special day applies to (none = whole center) | Special day |
| `Kvell_Program__c` | A special program (D106): active, room or place, usual start and end, age group with child count or staff needed | Location |
| `Kvell_Program_Day__c` | A special program placed on a date, repeating weekly until a last date, days taken off, its own times (blank: the usual) | Location, and Program (lookup, restrict delete) |
| `Kvell_Message__c` | A message to a teacher: date (blank for one the admin wrote about no day, MSG-49), kind (New, Update, Written by the admin, or Room: who is covering in the teacher's room, D198, MSG-501, its Before holding who was covering there when it began; or Time off: a decision on a request, MSG-66), subject, text, Kvell's text, channel, status, who sent it | Teacher |
| `Kvell_Message_Template__c` | The center's message wording (D116): kind (Change, Update, Back, Room, Approved, Not approved: the wording of Kvell's own drafts; Own: a ready-made message), name, subject, text with fill-in fields in braces, a ready-made message's own fill-in fields (one per line) | Location |
| `Kvell_Calendar_Event__c` | An event of the school's calendar that a file added days for, one per event per school year (D158, SETUP-155): its key, the first and last day it added, and fingerprints of the event and of its days. Never shown; it lets the next version of the file see days removed by hand | Location |

The change history and the support log are `Kvell_Change__c` and `Kvell_Support_Log__c` (R16, HIST);
time-off requests are `Kvell_Request__c`. A change and a request belong to a location; the support
log to none.

## Field limits (FILE-4)

The format and length every part keeps for a record's fields, as Salesforce's objects hold them, so a
Kvell file is checked against one contract and refused the same way everywhere (`FIELD_LIMITS` in
kvellFile; its test checks the table against the objects here). Only formats and lengths: a blank
passes this check; which fields a record needs, and Salesforce's own validation rules, are the next
section's. A text's length is counted as Salesforce counts it, an emoji as two (an 80-character name
holds 40 emoji; tried on the org). The screens and the import that write these fields
keep the same limits.

- **Text:** every record's name, a special day's label, an absence's or request's reason, a request's
  kind and a program's place: 80 characters. A center's time zone: 60; its department sheet's name: 40. A teacher's mobile and ID number: 40 each. A
  teacher's email: an email address of at most 80. A request's sender, a message's subject and result,
  message wording's subject, a room marked fine's note, a special day's calendar mark and a calendar
  event's key: 255. A meeting's key and a day change's switch key: 40. A calendar event's two fingerprints: 20. Long text (a request's text, a message's
  text, Kvell's text and day as it was, message wording's text): 32,768.
- **Lists, joined as saved (one character between each):** the center's finished setup items: 255;
  message wording's own fields: 1,000; the center's absence reasons, skipped dates and a block's chosen
  dates: 32,768. The center's words, as saved, and a room's need lines, as saved: 32,768. A block's weeks of the cycle (whole numbers 1 to
  8): 40; the weeks numbered on the calendar (each a date and a week 1 to 8): 32,768.
- **Whole numbers:** the weeks the center's schedules repeat over: 1 digit;
  children per teacher (and at nap time) and a program's staff needed: up to 3
  digits; a room's display order and child count, and a program's child count: up to 4.
- **Choices, in the rules' names:** a teacher's role (lead, assistant, float, substitute, admin); a
  channel (email, outlook, vonage, teams, copy), and a message's only email or copy; a request's source
  (email, paste, upload, form, teacherEmail) and status (new, accepted, setAside, replaced, notApproved); a usual block's kind
  (room, break, planning, onShift, available) and repeat (weekly, dates, and every2 to every4, kept
  only as no longer used); a day change's kind (break, planning, hours); a message's status (draft, sent, failed, discarded) and kind (new, update,
  written, room, timeOff); message wording's kind (change, update, back, room, own, approved, notApproved). Weekdays are 1 to 7.
- **Times** "HH:MM" within the day; **dates** real dates, "YYYY-MM-DD"; a message's sent time a date
  and time as Salesforce sends one ("2026-12-07T10:00:00.000+0000", or ending in Z), its offset at most
  14 hours either way.
- **Email addresses** as Salesforce's Email field keeps them, tried on the org, so Kvell is never
  stricter: letters, digits, dots and the usual symbols before the @, not starting with a dot; then two
  or more parts of letters, digits and inner hyphens, split by single dots (a last part of digits, or of
  one letter, too). Salesforce keeps a domain with other letters in its ASCII form (xn--), so a file
  never holds one.
- **The center's absence reasons:** each no longer than an absence's reason (80); a longer one, edited
  straight in Salesforce, is left out when a file is read, and the check after opening says so.
- **Every record keeper (DATA-47):** the same limits, for every field a change may write through the
  door, are Kvell's field contract, `core/door/fields.json`, in Salesforce's field names: each field's
  type, length and values. Its test holds it to the objects here and to `FIELD_LIMITS`, and the door
  cases' `fieldCases` hold each keeper to it (Salesforce's door and the Rust keeper; the in-memory door
  skips them, D177).

## What Salesforce requires (FILE-4)

What Salesforce itself asks of a record a Kvell file brings in, checked with the file before anything
is saved, the same on every part (`SALESFORCE_RULES` in kvellFile; its test checks it against each
object's required fields and validation rules here). A file breaking any is refused whole. Of these, every record
keeper also refuses on any save the times on five minutes, an end after its start, the ratios and a
teacher's first day before the day they are inactive from, in each rule's own words (DATA-62,
D234, DATA-68); the rest only Salesforce refuses outside a file.

- **Required:** the center's open and close times, open weekdays and time zone; an age group's
  children per teacher; a room's child count; a teacher's role; a request's source and status; a usual
  block's teacher, kind, start and end; an absence's teacher and date; a special program's start and
  end; a program day's program and date; a cover's teacher, date, start and end; a day change's
  teacher, date and kind; a special day's date;
  a room marked fine's room, date, start and end; a message's teacher and status.
- **Times** on five minutes, and an end after its start, wherever a record has both (the center's and
  a room's hours, a room's nap, a block, an absence, a special program and its days, a cover, a special
  day's hours, a room marked fine, a day change's usual and new times). An absence's times, a room's
  nap, and each of a day change's two pairs, both or neither; a day change has usual times or new
  times.
- **Ratios** at least 1 child per teacher (and at nap time, when set); a room's child count not below 0.
- **A teacher:** a first day before the day they are inactive from, when both are set.
- **A usual block:** a room block names a room, another kind none; weekly (or with no repeat, Salesforce's
  default) it has a weekday, on chosen dates it has dates; its until not before its from.
- **A special program:** a room or a place, not both; by an age group's ratio, a child count of at least
  1 and no staff needed. Its days, and a special day, repeat until after their date.
- **A cover:** a room or a special program, not both.
- **A special day:** closed with no hours, or open with some.

## Locations (D119, D126, D128)

A location is a `Kvell_Center__c` record. Nine objects name theirs in `Center__c`, a master-detail
that can't be moved to another parent; every other record hangs off a teacher, room or special day
that does, so each reaches exactly one location (DATA-40). It is master-detail so that a record's
sharing is its location's, and `Kvell_Center__c` is private: so Salesforce itself decides who sees
what, in Kvell, reports and lists alike (ACCESS-42). An admin opens a location when

- it isn't kept to the people chosen (`Only_People_Chosen__c` unticked): a
  `Kvell_Center__Share` row with the sharing reason `Every_Kvell_Admin__c` gives everyone inside the org
  (the All Internal Users group) Read/Write, which is nothing without Kvell Admin; or
- they own it, or were chosen: a `Kvell_Center__Share` row with the sharing reason `Chosen__c`,
  which Salesforce keeps when the owner changes. It is Read/Write because saving a detail needs Edit on
  its master; or
- they hold Kvell Overseer (View All and Modify All on locations, so every location); or
- Salesforce's own settings say so (a manual share, a role above the owner's, a wider permission). Kvell
  can't stop those, and shows them in "Who can open this location".

The `KvellCenter` trigger ticks the box on a location added while another exists, and adds or removes
that row as a location is saved (ACCESS-44): a sharing rule may not travel in an unmanaged package.
`KvellAccess` (Apex, without sharing, checking for itself) reads and changes who (ACCESS-43, ACCESS-46).

- `KvellLocations` (Apex) is the one place that knows which locations an admin can open and which one
  a record belongs to. `KvellDoor.stay` is the one check that a change keeps to its location.
- A location removed would take everything in it, its history too. Kvell removes only an
  empty one, or one opened from a Kvell file and not changed since (FILE-10), through its door (ACCESS-48), and Salesforce refuses while it has teachers, rooms or
  time-off requests (DATA-41, the `KvellCenter` trigger).
- One person with a job at several locations (DATA-69) is a teacher at each, and that they are one is held apart
  from the records, beside who may do what: on Cloudflare in the state it saves, as `joined`
  ([engineering/access-one-person.md](engineering/access-one-person.md)), on Salesforce in `Kvell_Person_Job__c`.
  Each department is told only when the person can't be there: a teacher, a date, a start and an end
  ([engineering/access-taken.md](engineering/access-taken.md)). The times each job takes them are kept with `joined`, never in a record.
- A save holds its location's record for a moment, as any detail does its master.
- To add locations to an org that has records already: `salesforce/skills/add-locations/`; to make
  them private in one that has them: `salesforce/skills/private-locations/`.

## Choices made while building (for review)

- **Times are Salesforce Time fields.** A Time field has no time zone, so 9:00 stays 9:00.
- **Words are one JSON field, and absence reasons one text field, on the center record.** The
  spec said one field per term. With about twenty terms, one field is simpler to change, and
  Kvell's own Setup screen edits it, never the raw field.
  Records are read with two lists: `words`, to show (the center's own and its sheet's), and
  `ownWords`, what the center typed, the only one saved (`docs/protocol/kinds.md`).
- **Children of a teacher, room or special day are master-detail.** Deleting the parent deletes
  them, and their sharing follows the parent.
- **Lookups to rooms and age groups refuse deletion while in use.** Rooms are deactivated, not
  deleted. An age group can be removed (D114): Kvell's door first removes its room links and clears
  it from the special programs that name it, each in the history so Undo brings them back
  (ROOMS-47, ACCESS-3).
- **Validation rules refuse what R11 refuses:** an end not after its start, and times off a
  5-minute mark. They also refuse a room block with no room, an effective-until before
  effective-from, and a special day that changes nothing.
- **Teachers, rooms and the center can't be deleted by the admin permission set.** Teachers and rooms
  are deactivated instead, so a teacher's past usual weeks, absences and covers survive. Age groups
  can be deleted by any admin, whoever made them (D114, ACCESS-3), through the door as above.
- **A cover is never moved to another teacher**, so none leaves its location (DATA-40): it is removed
  and added again (HIST-19).
- **A special program's days are a lookup, not master-detail** (D106): a program a day or a cover
  names can't be deleted from under it. Kvell's door removes a program's days with it (each in the
  history, so Undo brings them back) and refuses to remove a program a cover staffs (ACT-68). Like
  special days, any admin may change or remove any program or program day (ACCESS-37).
- **Message wording is one object for both kinds** (D116, DATA-38). The wording of Kvell's own drafts
  is a record of kind Change, Update or Back, made the first time the center changes it and removed by
  "Use Kvell's wording"; with none, Kvell's own wording in `kvellMessages` is used. A ready-made
  message is a record of kind Own. Fill-in fields are written in the text itself, in braces
  (`{First name}`), so the text reads as the teacher will read it; a ready-made message's own fields
  are listed one per line. Like special days, the records are the center's: any admin may change or
  remove one (ACCESS-39), through the door, so Undo takes it back.
- **A message's date is optional** (MSG-49, MSG-50). Kvell's drafts always have one (one unsent
  message per teacher and day); a message the admin writes has the day chosen for its `{Day}`, or
  none. Written messages are kind Written, which Kvell never redrafts or discards. Messages are never
  deleted, so writing them isn't offered to Undo; Don't send takes one back.
- **Required:** the center's time zone, open weekdays and hours; each room's child count.
- **Not prevented at the data level yet:** the same age group linked to a room twice. If it
  happens, the rules count it once and show the repeat as a problem (R12).
- **Absence reason is text**, chosen in Kvell from the center's list, so a center can change its
  list without a Salesforce change.
- **Checked locally first (D19).** `salesforce/metadata.test.js` checks what can be checked
  without an org: well-formed files, names, relationships, validation rules naming real fields, and
  the admin permission set. Deploy errors only an org can find are caught by the dry run
  (`salesforce/skills/deploy-to-org`, step 2).

## From records to the rules

Three steps, each in one place:

1. **`KvellController.loadCenter(fromDate, toDate, locationId, firstDay)`** (Apex) queries, nothing else, one
   location's records (DATA-39): the setup
   records whole, and the dated records in range (up to two months), except special days and
   programs' days, which all come, whatever their dates (SETUP-13), and usual blocks, which come
   from the first date on however far ahead, so a new school year prepared months ahead is held;
   with `firstDay` (that year's first day, while one is prepared) the covers from it to 31 days
   after come too (DATA-43). It runs as the signed-in
   admin, with sharing and field access applied (user mode). It reads Salesforce's time first and
   answers `{ now, me, location, locations, noneToOpen, records }`, so a change made from the records carries when they were read
   (HIST-3).
2. **`kvellRecords.toCenterData(records)`** (JavaScript) is the only code that knows object and
   field names, picklist values and how Salesforce sends times. It passes odd values through
   unchanged so the rules show them. Its writing half, `toRecordFields`, is the only code that
   writes them: saves, the preview's records (`core/preview/asRecords.js`) and the demo loader
   (`core/preview/demoRecords.js`) all go through it. `salesforce/metadata.test.js` checks that every
   field `toCenterData` reads is one `loadCenter` queries.
3. **`planDay(data, date)`**, asked of the rules through `kvellRules`, works out the day.

Kvell on one computer holds the same Salesforce-shaped records in the in-memory door
(`core/door/memoryDoor.js`), and Kvell on Cloudflare in the record keeper in Rust (`core/door/rustDoor.ts`,
which keeps them as memoryDoor does, CLOUD-7); `core/door/host.ts` answers step 1 from either, so steps 2 and 3 are the
same code everywhere. The teacher form's keys are never among the records: on Salesforce in the Kvell Form Link
custom setting (FORM-25); on Cloudflare in the place's own storage beside the records, under
`formKeys`, one key per location id (CLOUD-552), read only by Setup's form link and the form's own
check; in the preview and the trial only in the page's memory (FORM-30).

Saving goes the other way through one module, **`kvellSave`** (plain TypeScript, no Salesforce
imports): a change is described (`kvellChangeWords.describeChange`, plain words, no field names) and turned into door steps (`kvellRecords.toDoorSteps`), sent
to the door, the records read again, and the messages it calls for drafted and saved, one change at
a time. Where it is sent is an adapter: Aura in `kvellSalesforceApp`, REST in the connector
(`salesforce/connect/session.ts`), and the in-memory door (`core/door/memoryDoor.js`) in the preview and the
tests; on one computer and on Cloudflare, `kvellSalesforceApp`'s same calls reach that door through `core/door/host.ts`. The in-memory door holds Salesforce-shaped records and refuses what KvellDoor refuses; one
table of cases (`core/door/cases/staticresources/KvellDoorCases.json`, run against both doors) checks it.

## Rules input

What `planDay` and the rules' other questions take, whoever builds it. Times are "HH:MM" in the center's own
wall-clock time; dates are "YYYY-MM-DD"; weekdays are 1 (Monday) to 7 (Sunday).

| Key | Each record |
|---|---|
| `center` | `sheet` (the department sheet's name, only when it has one: blank is early childhood, KIND-8), `openTime`, `closeTime`, `openWeekdays` (list), `timeZone`, `specialDays`: `{ id, date, label, closed, noNewTimeOff, openTime, closeTime, repeatUntil, skippedDates, fromCalendar, roomIds }` (`noNewTimeOff`: no new time off that day, R47) (`fromCalendar`: the mark of the school-calendar event the day was added from, null when added by hand; not read by the rules, D158), `leadRequired` (true turns on the lead check, R13a; off by default, D74; Kvell has no setting for it, D135), `setupDone` (list): the first setup's items marked done, by key (SETUP-181; not read by the rules; for the screens), `channels` (list) and `defaultChannel`: how the center sends messages, and the one used when a teacher's own isn't set up (D29, R19; not read by the rules; for messages), `cycleWeeks`: how many weeks the usual schedules repeat over, 1 to 8 (1 when blank, every week), and `weekMarks` (list of `{ date, week }`, or one text `date:week,…`): the weeks numbered on the calendar (D197, R45), `kvellEmail`: Kvell's own email address (`Kvell_Email__c`), where admins forward a teacher's email; text, or nothing when blank, and written as null when emptied (ACCESS-36, LEAVE-61; not read by the rules; for the screens), `draftsOff`: true when the center has turned off drafting messages about changes (`Drafts_Off__c`; false unless ticked; D185, MSG-61; not read by the rules; for messages), `tellRoom`: true when a cover also drafts a message to the room's other teachers (`Tell_Room__c`; false unless ticked; D198, MSG-500; not read by the rules; for messages), `noticeHours` (null for none), `formWords` (not read by the rules; the form's) and `noteRoomOut` (false unless ticked): the teacher form's rules and Time off's room note (R47, DATA-53), `centerContact` (null for none) and `tellTeacher` (false unless ticked): telling the teacher (D199, MSG-66, DATA-54; not read by the rules), `teachersEmail` (false unless ticked; LEAVE-82, not read by the rules), `formOff` (false unless turned off; FORM-24, not read by the rules), `payrollHours`, `payPeriod` (`weekly` / `twoWeeks` / `twiceMonthly` / `monthly`, weekly when blank), `payPeriodFrom` and `breaksInTotals`: hours for payroll (D199, SETUP-500; not read by the rules; for Time off's Hours, which asks the rules `dayHours`, R60) |
| `ageGroups` | `{ id, name, childrenPerTeacher, napChildrenPerTeacher }` |
| `rooms` | `{ id, name, displayOrder, active, childCount, napStart, napEnd, ageGroupIds, needs }`; `needs` (list, in the order shown): the lines saying what the room needs beside its children and age groups, `{ name, weekdays (list), from, until, start, end, atLeast, childrenPerPerson, children }`, each blank when not said (R64). Every keeper holds them as JSON text (`Needs__c`, DATA-83) and no screen writes them yet; blank or an empty list is left out; whatever is given that isn't a list leaves the need "?" (R65) |
| `teachers` | `{ id, name, role: 'lead' / 'assistant' / 'float' / 'substitute' / 'admin', active, firstDay, inactiveFrom }` (`firstDay`: the first day they count as active, there only when they have one, DATA-68; `inactiveFrom`: the first day they don't, DATA-44; R5); `qualifiedLead`: qualified as lead, apart from the role (`Qualified_As_Lead__c`, D74, TEACH-1; not read by the rules; for the screens); `email` and `mobile`: how the teacher is reached (not read by the rules; for messages); `employeeNumber`: the teacher's ID number (`Employee_Number__c`, D235, D280, DATA-63 to DATA-66; not read by the rules; for the hours screens and the Kvell file); `preferredChannel`: the channel the teacher's messages go by (D29, R19; not read by the rules; for messages) |
| `usualBlocks` | `{ id, teacherId, kind: 'room' / 'break' / 'planning' / 'onShift' / 'available', roomId, weekday (null on chosen dates), start, end, effectiveFrom, effectiveUntil, repeats: 'weekly' / 'dates', dates, weeks }` (R36, R37; `weeks`: the weeks of the center's cycle a weekly block is in, a list or one text "1,3", none for every week, R45; a block saved under D154 may still read 'every2' / 'every3' / 'every4', which never applies, DATA-46) |
| `absences` | `{ id, teacherId, date, start, end, reason, requestId }` (both times blank = whole day; the rules never read the reason; `requestId`: the request whose Accept recorded it, LEAVE-27, not read by the rules) |
| `notHere` | `{ teacherId, date, start, end }`: a time a person can't be here (R61); the whole day is "00:00" to "24:00". Not a record of its own: the door gives it beside the records, for someone with a job at another location too (DATA-75) |
| `covers` | `{ id, teacherId, roomId, date, start, end }`, or `programId` in place of `roomId` for a cover of a special program (R29); `standsInFor`, the absent teacher whose place a whole-day stand-in takes (R38) |
| `dayChanges` | `{ id, teacherId, date, kind: 'break' / 'planning' / 'hours', switchKey, usualStart, usualEnd, start, end }`: a break or planning time changed for one day only (R43): usual times and new times move or resize the usual block with those times, usual times alone skip it, new times alone add one for that day; of kind `hours` (R46), a person's hours that day, usual and new, the people of one shift switch sharing `switchKey` |
| `meetings` | `{ id, teacherId, name, key, repeats: 'weekly' / 'dates', weekday, dates, weeks, start, end, effectiveFrom, effectiveUntil }`: one person in a meeting (R44); a meeting's people share its `key`; a weekly one's `weeks` are the weeks of the cycle it is in (R45, none: every week) |
| `programs` | `{ id, name, active, roomId, place, start, end, ageGroupId, childCount, staffNeeded }`: a special program (D106); either `ageGroupId` with `childCount`, or `staffNeeded` (R28); a blank count is null (Windows' in-memory door still keeps `''`, D177) |
| `overrides` | `{ id, roomId, date, start, end, note, by, byId, at }`: rooms marked fine for a time (R20); `by` (who marked it, by first name), `byId` and `at` (when) are not read by the rules, for the screens |
| `programDays` | `{ id, programId, date, repeatUntil, skippedDates, start, end }`: a program placed on a date, repeating weekly as a special day does (R27); blank times are the program's usual ones |
| `words` | the center's renamed words (not read by the rules; for the screens) |
| `requests` | `{ id, teacherId, source, kind, reason, status, text, from, startDate, endDate, start, end, checked, replacesId, separate, added }`: time-off requests (D65; not read by the rules; for Time off). `reason` is the center's own, as it is (DATA-28); both times blank = whole day; `replacesId`: the earlier request it changes (LEAVE-27) |
| `messages` | `{ id, teacherId, date, subject, body, kvellText, before, status, channel, kind, edited, editedBy, editedByName, changedSinceEdit, sentAt, sentBy, result }`: messages to teachers (R18), drafts and those sent or failed lately (not read by the rules; for To send and Assign cover's "ready to send"); `date` is null for one the admin wrote about no day (MSG-49) |
| `messageTemplates` | `{ id, name, kind: 'change' / 'update' / 'back' / 'room' / 'own' / 'approved' / 'notApproved', subject, body, fields }`: the center's message wording (not read by the rules; for messages, D116) |
| `calendarEvents` | `{ id, name, key, first, last, eventPrint, datesPrint }`: the events of the school's calendar a file added days for, one per event per school year (not read by the rules; for the calendar file, SETUP-155) |

A missing `active` means active. Anything that doesn't fit is shown as a problem, never dropped
quietly (docs/rules.md, "Problem kinds").
