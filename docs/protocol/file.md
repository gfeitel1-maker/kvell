# FILE: the Kvell file

Part of [Kvell's protocol](README.md). Everything one location holds, in one file that belongs to no
vendor (D138): a center keeps it as a backup, or moves with it from one Kvell to another. Opening one
adds a new location, so it never touches what is already there.

Where it lives: `core/screens/lwc/kvellFile` makes, reads, opens and checks a file, in plain
JavaScript with no Salesforce import, so another Kvell can use it; the screen is `kvellFilePanel`, and
Salesforce's side is `KvellFile` (Apex, which only reads) and the door's `fill` step (`KvellDoor`).
A Kvell on another backend gives `kvellFile` the same four things: `part`, `look`, `soFar`, `apply`.

## The file

JSON, named "Cedar Example 2026-12-11.kvell":

```json
{ "kvellFile": 1, "id": "…32 letters and digits…", "savedAt": "2026-12-11T15:00:00.000Z", "location": "Cedar Example",
  "counts": { "rooms": 30 }, "records": { "center": {}, "words": {}, "rooms": [{ "ref": "rooms-1", "name": "…", "ageGroupIds": ["ageGroups-2"] }] },
  "history": [{ "at": "…", "by": "…", "label": "Changed Toddlers 1", "area": "Rooms", "action": "Changed" }] }
```

A record's fields are the rules' own ([data.md](../data.md), "Rules input"). A record names another by
its `ref`. A changed shape that an older Kvell couldn't read gets the next `kvellFile` number.

| ID | Statement | Status |
| --- | --- | --- |
| FILE-1 | A Kvell file MUST hold everything at one location, whatever its date: the center's settings and words, age groups, rooms, teachers, usual weeks, absences, time-off requests, covers, special days, special programs, rooms marked fine, messages and their wording, and the history's lines (what, who and when, never what a change touched, D25); in the rules' own names, with no vendor's ids or field names; and MUST NOT hold the address Kvell receives mail at or the support log, which belong to that copy of Kvell. | in force |
| FILE-2 | A file MUST be of one moment: when anything changed while it was being made it MUST be made again, and when that keeps happening Kvell MUST say so and make none. | in force |
| FILE-3 | A file MUST be read as the signed-in admin, from a location they can open and no other; someone who can't see everything there MUST be refused, never given a file with holes. | in force |
| FILE-4 | A file MUST be checked whole before anything is saved: one that isn't a Kvell file, is from a newer Kvell, holds fewer or more records than it says, names one twice or names one that isn't in it MUST be refused in plain words, as MUST one with any field the open writes that isn't what it must be, by the field limits every part keeps (docs/data.md, "Field limits"): names, labels, words and other text as text, no longer than its field takes; an email address as one; times as HH:MM within the day; dates as real dates (YYYY-MM-DD), and a message's sent time as a date and time as Salesforce sends one; whole numbers no longer than their field takes; yes-or-no fields as yes or no; weekdays as 1 (Monday) to 7; a choice (a role, a status, a channel) as one its field takes; message wording's fields and the center's absence reasons, channels and finished setup items as lists; each name in a link list (a room's age groups, a special day's rooms) naming a record of the right list, never blank; the file's id as text; and each record's name used once in the whole file, never one every object has (such as constructor), the center's own (center) or one with a colon. Nothing is saved from a file refused. A skipped date or a usual block's chosen date that isn't a date (one edited straight in Salesforce) doesn't refuse the file: it is left out, and the check after opening says how many, in plain words ("1 skipped date couldn't be read and was left out."). The center's id and Kvell's own email address in a file are never brought in (FILE-7). A file saved before Kvell kept a kind of record (the school calendar's events, SETUP-155) has no list of it and says no count for it, and MUST open as one with none. | in force |
| FILE-5 | A file MUST open as a new location, under a name no other there has, and MUST NOT change anything already there. Its records MUST come in through the door (HIST-1), each part all or nothing, up to 200 of a kind at once, and only into the location that file made, with nothing else done there since; covers and sent messages among them, as no other change may make (HIST-19). A refusal MUST name the record. The history MUST say they came from a Kvell file, with nothing of what is in them; opening one can't be undone. | in force |
| FILE-6 | When all of it is in, Kvell MUST read it back, compare every record with the file, and say that everything arrived, with how many of each, or name what didn't or isn't the same, never with a private detail (D25). | in force |
| FILE-7 | Who made, sent or edited a record and when it was made MUST stay in the file, not be brought in as if it happened here, except when a message was sent: that comes with it, so it stays sent. Nothing is sent to a teacher by opening a file. Where the file holds time-off requests not read yet, the report MUST say they now show the day it was opened. | in force |
| FILE-8 | An opening that stopped part way MUST go on from there when the same file is opened again, into the location it made and under the name it has there, with nothing brought in twice; once anything else has been changed there it isn't gone on with, and opens as another location. | in force |
| FILE-9 | Setup's "Back up or move" MUST save the file to the computer and open one, saying before saving that it holds private details, and before opening that nothing already there changes; how far it is; and why when it fails, with Try again. It MUST go on whatever screen the admin looks at meanwhile, how it went being there when they come back. One at a time. Before there is a center, Today's "Set up Kvell" MUST offer to open one (SETUP-105), and Back up or move MUST then only open one, there being nothing to save. | in force |
| FILE-10 | A location opened from a Kvell file MAY be removed with everything in it by the admin who opened it, as ACCESS-48 says, while nothing has been changed there since by anyone, in Kvell or in Salesforce's own pages (a save by anyone else in the very second the file was last added to counting as since, HIST-3), and no time-off request has come in, even while it was being opened; once something has, only as any other location. It MUST ask first, saying how many rooms and teachers go with it, that the file isn't removed and that it can't be undone. One too full to remove in one call MUST go over several, and stopped part way it MUST still be removable. | in force |
| FILE-11 | A Kvell file MUST carry a cover's stand-in (`standsInFor`) as a reference to the teacher in the file, and opening it MUST point it at that teacher as made there (R38). A file saved by an older Kvell with a block's first date (D154) MUST open with the first date left out and the block's repeat as it was (DATA-46), the check finding nothing missing. | in force |
