# When another job takes someone

How Kvell's doors tell each department when one of its people can't be there because of their job in another, and nothing more (DATA-75 to DATA-80). It goes on from [one person with several jobs](access-one-person.md), and all three doors do it: the Rust one (`core/engine/door/src/taken.rs`), `memoryDoor.js` (with `core/door/takenTimes.ts`) and Salesforce's ("On Salesforce", below).
Where nobody is joined, and in a center not moved over, no call answers anything it didn't before, and none is asked that wasn't.

## What is kept

When someone is taken by their work is worked out by the rules (R62), which only a browser that opens the department runs over its records. So it is kept, in the rules' own form (R63), in the job's row of `joined`, and each row may hold three things more. A row without them is one just joined.

| Field | What it holds |
|---|---|
| `Taken` | `{ version, stretches, days }`: when this job takes the person, from the day they were joined |
| `Redo` | A date: `Taken` is to be worked out again from this day. Not there when it stands |
| `Told` | When what this job's department is told of the person last changed. Only the moment |

Nothing else says any of it: not a record, a history line, a Kvell file or a message. Taken apart, the row goes, and the times with it.

## Time out is read, never kept

An absence is an absence of one department, and is read from its record each time, so it is never out of date. It counts while that job is there on that date (R5): an ended job's counts for nothing. When two departments both record a day and one takes theirs away, the other's still shows.
A whole day out is the whole of that date in every department, whatever their time zones. One with only one of its two times (R39) is told to the end of the day, or from its beginning, since it needn't fall inside the work the rules give. That is the day of the department told, so that no odd hour says how far off the other's time zone is.

## The mark

**Every change and every Undo marks in its own save**, in the one place that writes the history, so no change can be kept without it.

| What changed | Whose times | From |
|---|---|---|
| A cover, or a one-day change to breaks | Its teacher's, before and after | Its date, before and after |
| A usual block, a meeting | Its teacher's, before and after | Today, or an earlier date the change names |
| A teacher, but for their name, email, mobile and ID number alone (DATA-81) | Theirs | The same |
| An absence; a room marked fine for a day; a request, message, template, count or calendar event | Nobody's | |
| Anything else (the department's hours, rooms, age groups, special days, programs), or a teacher who can't be told | Everyone joined there | Today, or an earlier date the change names |

A mark goes back to the earliest day asked of it, and never before the join. Times never worked out, or that can't be read, are wanted from the day of the join; those of another version of the rules' answers (`TAKEN_VERSION`), from today.

## Working them out again

1. **`load`** gives `redo` when anyone of that department's own is marked: `{ jobs: [{ teacherId, from }], covers, dayChanges }`, the last two being every one of theirs from that day on, since a load holds only some weeks. It says to anyone who opens the department that the person has another job, as `notHere` does.
2. The browser asks the rules' `takenFrom` for each, over the records it has just read.
3. **`apply({ taken: [{ teacherId, version, stretches, days }], seen, location })`** keeps them, clears the mark, and answers `{ ok: true }`. It leaves no history line, since nobody did anything.

What the door refuses for several people together is sent again one person at a time, so that one whose times can't be kept doesn't hold up the others.

The browser that saved does it, right after its records are read again and before messages are drafted (`redo` of `kvellSave`'s door). If it was closed first, the next to open the department does. After a join or a taking apart, the browser that made it also loads each of the other departments concerned, over the dates it opens with, and sends theirs (SHOW-855): whoever joins opens them all. It does so after its own are read again, holding nothing on screen up, and leaves a department it can't read within 30 seconds. When another department was chosen meanwhile, the one left is worked out so too, since it isn't read again. It is tried once for each read and never said: what isn't kept stays marked.

**What the door checks:** whoever sends them opens the department; each teacher is there, joined, and named once; it is marked, and from the very day asked; the version is this one; every date and time is one, in order, none meeting, over at most eight weeks that repeat and 100,000 characters; and no change was saved there since `seen`.
Anything else is refused, all of it, "These times couldn't be kept. Nothing was saved." It can't check that the times are right, which would be planning: someone who may change that department's plan could give the wrong ones, as they could by changing the plan.

What was kept of the days before `from` stays. Where the two together would be too long, only the new is kept.

## What a department is told

A `load` with real dates adds, beside `records` and each only when there is any:

- **`notHere`**: `[{ teacherId, date, start, end }]`, for the dates asked and a new school year's first month. It is the times kept and the time out of all that person's other jobs, joined where they meet into one list, so that it doesn't say which is which, nor how many jobs there are. It is in this department's own time, a stretch over its midnight being two. It goes to the rules as it is (R61).
  Everyone who opens the department is given the same. Of two jobs, only days since the later one was joined count.
- **`mayHaveChanged`**: `[teacherId]`, those with a marked job elsewhere, so these times may be old. It is given only to someone who opens every department the person has a job in, since it says that a plan was changed there.

Where who is joined can't be read, nothing is told.

## When it changes meanwhile

What a department is told may change when someone is joined, when a job elsewhere is taken out, when the times worked out again aren't what they were, when time out there is recorded, moved or taken away, when that job ends or begins, and when that department's time zone does.
**`Told` moves only when the list did.** That is so of the department where the change was made too, whose own list moves only when its time zone does: a screen opened there before is refused as anyone's would be. But for a join, whose own moment counts, the door works the list out as it was before the save and as it is after, over every day it may differ on, and moves the row's `Told` only where the two aren't the same. So time out inside work already told, a card saved with nothing but a phone number changed, or times worked out again to the same end say nothing. A moment without a change to go with it would say which kind of change it was.
The days looked at, each once, are those the change names. Where weeks that repeat may differ, they are 60 weeks from each day such weeks begin, enough for the weeks of any two cycles to meet and the clocks to change both ways.

- **A save is refused once** when it adds or changes a cover, a usual block, a meeting or a one-day change of someone whose `Told` is after `seen`: "The times Ana Example can be here changed since you opened it. Nothing was saved." It is the same whatever changed. Recording that they are out, removing anything, and Undo aren't refused: they never put the person anywhere on the strength of what was told.
  Someone who can't be there may still be planned there. That is the rules' to show, not the door's to refuse.
- **The look for changes** (`file.look`, and `changesSince`) gives `told`, the moment, when it is after the one asked about, to someone who opens the department. The frame then reads its records again and says nothing. `kvellSave` takes it for a change not its own, so its `seen` stays as old as it was.
- **No message is drafted for it.** `draftsFor` is given the records without `notHere`, before and after, so what happens in one department never writes to a teacher from another.

**Accepted:** when the last two jobs are taken apart no row is left to hold `Told`, so an open screen shows the old times until its next read. Nothing is refused for it. And joining someone who already has several jobs to more begins the days told from that moment for the jobs that came in.

### On the screens

The screens add nothing to `notHere` and work out nothing from it: it goes to the rules with the records, and what they answer is said through one place, `kvellWhere` ("Not available", `plannedAway`, `plannedAwayText`, `mayHaveChangedText`; SHOW-820). `plannedAway` is the rules' own `plannedNotHere`, so a screen names only people the department itself planned then; a time nobody was planned shows only where one person is looked at (their week, the pop-up's row and card, the stand-in list). It is never counted as an absence. `?center=joined` and `?center=joined-both` open the preview with it (`core/preview/centers/joined.js`).

## On Salesforce

| Here | There |
|---|---|
| `Taken`, `Redo`, `Told` | `Taken__c` (long text), `Redo__c` and `Told__c` (text) of `Kvell_Person_Job__c`, read and saved by `KvellPersonJobs` alone; and beside them, there alone, `Marks__c`, how many changes have marked it, `Length__c` and `Stretches__c`, how long `Taken__c` is and how many stretches one load can tell of it, and `Version__c`, of which version of the rules |
| the kept form, read, put together and carried between time zones | `KvellTaken`, which asks Salesforce nothing |
| the mark, what is told, what is kept | `KvellElsewhere`, asked by `KvellDoor`, `KvellController` and `KvellOnePerson` |
| `load`, `apply({ taken })`, `file.look` | `loadCenter`, `applyChange`, `changesSince` |

- **It reads past the person,** since what someone is told comes from a department they may not open. It answers only a teacher here, a date and two times, and saves only those fields.
- **What a load leaves out as over comes with `redo`.** Salesforce's load holds no usual block or meeting that ended before the dates asked, which the other doors' does. The rules would take it for never there, so those of the marked teachers, over between the day asked from and the first date of the load, are put among its `usualBlocks` and `meetings`.
- **Which records the times were worked out from.** There a history line carries the second it was put in, not the moment its save was done, so `seen` alone can't tell that a change saved while a browser was reading isn't in what it read. So every change that marks a job raises its `Marks__c`, also where it is marked from that day already or was never worked out. A load reads it before the records and gives it with each job in `redo` (`mark`), the browser sends it back with the times, and any other than the one kept by then is refused.
- **The locks.** A mark holds the rows it may change, last of all a change holds. Times coming in hold them first and then ask whether each has the mark they were worked out for, and whether anything here changed since `seen`: a change that comes after waits, and marks them again. When the wait is too long, a change is refused as busy, and times coming in as any that can't be kept.
- **Only the last 100 days.** On Salesforce nothing is told, kept or counted of a day more than 100 days ago, since nobody plans a day gone by; the other doors have no such limit. So the room below never fills up, with the years or with the covers of someone who mostly covers. A load that asks for older dates is told nothing of them, and times never worked out are wanted from there, not from an older join. Days gone by that long are dropped when times are worked out again.
  It is one day for the whole center, 100 before today in GMT and by no location's clock, so that a load and a change go by the same. Three days more are kept, counted and read, since another time zone may move a time to the day beside it.
- **What one call has room for.** Salesforce ends a call that holds more than 6 MB, and nothing can catch that, so a department must never be kept from opening by what is kept at another. For each department a call has room for 800,000 characters of kept times and 12,000 stretches.
  **As many people are told of as fit, those who need the least first.** Everyone joined in the center is gone through in that order, those who need alike by the key of the person. Each takes what they need of the room of every department they have a job at. Whoever doesn't fit at one of them is left out at all of them, and takes nothing. So where everyone fits everyone is told of, whatever each needs, and where not, only the excess is left out.

  How many can be joined at one department with nobody left out, when each has two jobs. At each job a year brings 15 closed days and 10 times out, and 12 days that differ from the usual week; a substitute has no usual week, only covers, entered two weeks ahead:

  | Each person's day at each job | Just joined | From 100 days on, for good | The same where the clocks differ |
  |---|---|---|---|
  | One stretch each weekday | 171 | 139 | 71 |
  | Two (a morning and an afternoon) | 85 | 74 | 37 |
  | One, with 40 days that differ a year | 153 | 122 | 62 |
  | Two, with 40 days that differ a year | 78 | 67 | 33 |
  | A substitute, one cover every weekday | over 300 | 77 | 77 |
  | A substitute, two covers every weekday | 300 | 52 | 43 |
  | A substitute, one cover every other weekday | over 300 | 150 | 150 |
  | A substitute, two covers every other weekday | over 300 | 101 | 80 |

  Where the clocks differ, 85 with one stretch and 42 with two fit when just joined.
  Of 60 people at one department, 45 with a usual week and 15 substitutes who cover every weekday, all are told of, with one stretch a day or two. Where the clocks differ all 60 are with one stretch a day, but only 39 with two: 24 of the 45 and the 15 substitutes, who need less there. Were 400 days kept, some would be left out in each of the four.
  These are worked out with the rules' own answers, not measured in an org.
  *What is counted.* The characters are those of `Taken__c`, at all the person's jobs. The stretches are the most that the weeks and single days of their other jobs could give in any one load, whichever dates it is of (nine weeks and a new school year's 32 days: `Stretches__c`), and each time out there as one, all of them twice where the clocks there ever show another time than here, since midnight may then fall in it (from the first day kept and for twelve years on; New York and Detroit never do, so there they count once); and the time out at this department, which a change here may read. That is more than one load shows, on purpose: counted by the dates asked, a change couldn't know what an open screen was told, and so whether to say it changed. A record with times but no count of stretches is worked out again, from today, and until then taken to need more than it could. Time out is counted before any is read; then only that of those told of is read, on the dates asked, and not the months before a new school year.
  A change works all this out as a load does, before the change and after it. **Of someone left out, no change is told and no save is refused for it**, since the department is told nothing before and nothing after. The person's own change that leaves them out, or brings them back, is told once, as any other that alters the list. That anyone is left out is in `mayHaveChanged` alone, which is sent to whoever opens all their departments. No screen reads it yet, so for now nobody sees it.
  *How big a stretch is.* 300 bytes at most, so 12,000 come to some 3.6 MB of the 6. `KvellElsewhereTest` measures it in an org and fails, with the number, if it is more; it wasn't on December 24, 2026.
  **Accepted:** *someone else's* change, joining or taking apart someone else, or a day going by, may move the edge of the room for whoever stands at it. They then drop out, or come back, and that is not told: an open screen shows what it did until its next read, and a later change to someone left out so isn't refused on it.
- **Times that aren't read are worked out again as any are.** The version of the rules is beside them (`Version__c`), so a load asks from the same day for them as for those it reads, and that is the day `apply` holds them to. Times coming in for several people at once, with more to read than there is room for, are refused and come person by person; one person's always fit.
- **Only what may differ is compared,** since Salesforce gives a call 10 seconds: the days on which the times kept before and after aren't the same, weeks that repeat looked at once round; and where a time zone changed, the days one of the two jobs takes them on which the two zones' clocks aren't alike, for the department told of it: the others, and the one whose zone changed. What is told is the same as by comparing every day.
- **The moment is Salesforce's,** in whole seconds for the history. `Told` is written a little before the save it belongs to is there for others to read, as a history line's time is, so a look in that instant can miss it.
- **What is changed past Kvell's door marks nothing:** a record edited in Salesforce's own pages, or by someone's own import. The next change to that person through Kvell does.

### What it costs

Queries, counted by reading the code; `KvellElsewhereTest` holds those marked * to no more than the number in an org, and a failure says how many there were, with a hundred people joined, and to 4,000 ms of the 10,000 Salesforce allows; among them a school year that begins months from now, in one time zone and across two, and a time zone changed to one with the same clocks, which are the longest to compare. All held in an org on December 24, 2026, when 400 days were kept.

| Call | Queries |
|---|---|
| Any, in a center not moved over | none * |
| Any, where nobody is joined | 1: whether anyone is * |
| A load, with people joined here | 5 *, 1 more for every 2,000 jobs joined in the center after the first, and 2 more when any are to be worked out again, 4 when from before the dates asked * |
| A look for changes | 2 * |
| A change that marks | 3 *, and 1 for each kind of record whose entry doesn't say whose it is or its day; 3 more when time out, a first or last day or the time zone changed (6 *); 1 save |
| Times coming in | 6 *, and 1 of the history; 1 save |
| One of three jobs taken apart | 4 more than before |

### The connector

It opens Kvell without a screen, so it does the browser's part (API-502). `KvellApi`'s read gives `notHere` and `redo`; after a save the connector runs `takenFrom` over the records read again and sends `{ action: 'taken', taken, seen, location }`. It is given no `mayHaveChanged`, which it has nowhere to show. `history` with `since` gives `told`.

## How it is held

The last cases of `KvellAccessDoorCases.json`, in the Rust and JavaScript doors, and in Apex all but four ([access-salesforce.md](access-salesforce.md), "The shared door cases"); `KvellTakenTest` and `KvellElsewhereTest`, for what only Salesforce does and what it costs; `salesforce/connect/__tests__/taken.test.js`, for the connector; `scripts/takenAtDoor.test.js`, for the kept form against the rules' own and for what someone who opens one of two can find; `kvellSalesforceAppTaken.test.js`, through the frame; and the random twin run, with rows kept, marked, told and torn.
