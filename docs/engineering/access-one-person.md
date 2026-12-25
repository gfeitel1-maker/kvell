# One person with several jobs

How Kvell's doors keep that two or more teachers, each in a department of their own, are one person (DATA-69 to DATA-74), and change or erase that person's details at every job (DATA-81, DATA-82). All three doors join and take apart: the Rust one, `memoryDoor.js` and Salesforce's ("On Salesforce", below).
**Salesforce's door doesn't give details to every job, nor erase them, yet:** "What Apex must do", below.
The teacher's card offers it (SHOW-850 to SHOW-854), through `core/door/host.ts` in the other parts ("On the card", below). The AI connector has no way to it.

A teacher (`Kvell_Teacher__c`) stays what they were: one department's record of someone, with its own name, contact, role and usual week. Here each is called a job. Only someone with two jobs or more has anything new.

## What is kept

A door's saved state may hold `joined`, beside `access` and after it: a list with a row for each job of everyone who has several.

| Field | What it holds |
|---|---|
| `Person` | Whose job it is: a key made as an id of the access records is (`new-` and a number), never one that `access` uses for anything, nor the other way round |
| `Job` | The teacher's id. Each job is in one row at most |
| `By`, `At` | Who joined this job to the others, by id, and when |
| `Number` | The ID number the job had before it was ever joined |

A row may hold three things more, about when that job takes the person: [when another job takes someone](access-taken.md).

- **It isn't there until the first two are joined,** and a door without it works exactly as before, in every answer and everything it keeps. Once there it stays, as an empty list when nobody is joined any more.
- **It is never one of `records`' lists,** which `load` and a Kvell file read whole, nor a field of a teacher, which everyone who opens that department sees. A Kvell file, the history and the access record hold none of it, and `load` only the times someone can't be there.
- **All of it can be read, or none:** every row a record with those five as text, each job a teacher there, no job twice, and everyone with two jobs or more, each in another department. Otherwise nobody is told who is joined, what is kept stays as it is, and nobody is joined or taken apart until it is put right.
  Meanwhile whoever a row still names as a job is held as below: their ID number stays, their other details change only where they are changed, they aren't erased, and their location isn't removed. A torn row never lets go of anyone, since what that let through would stay after the row is put right.
- In a center not moved over nobody is joined, whatever is kept.

## The two calls

Neither is a change through `apply`, so nothing that goes that way (a screen's save, a Kvell file, an import, an Undo, the connector) can do what they do, nor can the time-off form or a forwarded email.

**`changePerson(change, { by })`** answers `{ ok: true }` or a refusal, and saves all of it or nothing. Taking apart may answer `said` too, a sentence for whoever did it ("Their details", below).

- `{ do: 'join', one, other, keep, jobs, seen }`: these two teachers are one person from now on, with everyone either is joined with already. `keep` is the one of the two whose ID number stays.
- `{ do: 'apart', job, jobs, seen }`: this job is someone else's than the others from now on. With three jobs the other two stay joined.

`seen` is when what whoever asks decided on was read, as in any change. `jobs` is every job it is about as they saw them then, in any order: the two teachers, or the one, and what `jobsOf` gave of each.
Both are needed: a job taken apart whose number stayed isn't changed and has no row left, so only `jobs` shows that it was.

**`jobsOf(job, { by })`** answers `{ ok: true, now, jobs }`, a job being `{ id, location, by, at, number }`: `by` the name of who joined it, or null, and `number` the one it had before. `jobs` is empty for someone with one job.

## Who may

**Someone who opens the department of every job it is about, that day:** both teachers', and those of everyone either is joined with already. It is the access question's `open`, so being a super admin alone isn't enough.

**A refusal says the same whatever the reason:** "These two can't be joined here. Nothing was saved.", or "This can't be taken apart here. Nothing was saved." The reasons are a center not moved over; a department not opened, of either teacher or of a third job; two in one department, now or
after joining; someone not there, or erased; a number to keep that is neither's; jobs that aren't the ones in `jobs`, or something about any of them changed since `seen`, another join too; `joined` that can't be read; and a change that can't be read. To tell them apart would tell someone what is in a department they don't open.

**`jobsOf` gives no jobs, whatever the reason,** to anyone who doesn't open every one of the departments: what it answers of someone with one job.

Kvell never says that two teachers may be one person, whether their names or numbers are alike or not.

## The ID number

- **Joining** gives every job the number of `keep`. A job that had another gets a line in its own department's history, "ID number changed", as an ordinary change of that teacher by whoever joined them. A department where nothing changed gets no line. Nothing else of any teacher changes.
- **The same number** is then right on that person's jobs, and still refused on anyone else's (DATA-65). Of the jobs that hold it, the refusal names one that whoever asks can open, when there is one, so "Another teacher" never gives away a second job.
- **While joined it is one number.** Someone who opens every department of theirs changes it at every job at once ("Their details", below). From anyone else a change of it is refused, "This ID number can't be changed here. Nothing was saved."
  Undo of a change of it is refused for everyone, the join's own too, "This ID number can't be changed here. Nothing was undone.", since it would leave two numbers. Another letter case is another number here; the same one typed again is saved.
- **Taking apart:** when the job's number had been changed, it gets back the one it had. When it hadn't, the number is that job's own, so the others get the first of the ones they had. Either way, one that someone else has by now isn't used, and the next of the center's series is (DATA-64). Each change is a line, as above.

## Their details

A name, email, mobile or ID number is the person's, so changed at one job it is changed at every one (DATA-81). How they get messages, their role and everything else are each department's own.

- **Only for someone who opens every department they have a job in,** that day, and only while who is joined can be read. From anyone else a name, email or mobile stays where it was changed, and an ID number is refused, as above. They aren't told that there is another job.
- **Only what the change altered goes.** A screen saves a whole card, so an email that merely stands in it is not one given to the others. Nor is anything written where it is so already.
- **In the same save,** or none of it. When another of the jobs was changed since `seen`, it is refused as any change is, naming who and when: whoever asks opens that department.
- **Each other department gets one line** of its own, by whoever made the change: "Email changed", "Name and mobile changed", "Name, email, mobile and ID number changed". It is an ordinary change of that teacher, in its own group, and holds only what was there before and after.
  The door makes those words. The label the screen sent, the file it came from and its group stay in the first department, since they may name what is there.
- **Undo puts back one department's.** Each line is undone by itself, by whoever made it. While another job still has the change, the answer ends " Put back here only: their other jobs keep the change.", for someone who opens them all; the history's line doesn't say it.
- **Taken apart, each job keeps what it was given,** and so does its history. Whoever takes them apart is told which of a name, email and mobile changed while they were joined and are the same at both sides now: "Their name and email were changed while they were joined, and are the same on their cards. Change them where they belong to the other person."
  They open every department, so it tells them nothing they may not know. It isn't put back by itself, because Kvell can't know which of the two people a change was about: a wrong guess would send messages to the wrong address without a word. What each had before is in its department's history, to put back by hand.
  **Accepted:** until someone does, one person's details stand on another's card. Their department's history keeps the line even after, and erasing the first person doesn't look there, as for anything typed on the wrong card.
- **No times are marked to be worked out again** for it, as for an ID number alone ([when another job takes someone](access-taken.md)).

## Erasing them

One erasure takes every job, whichever they are erased from (DATA-82).

- **What it asks:** everything an erasure asks of the job named, as of anyone, and in the same words. Then, last, of the others, in the order they were joined:

| What is so of any other job | Someone who opens every department of theirs | Anyone else | From elsewhere, whoever asks |
|---|---|---|---|
| Who is joined can't be read | "This person's details can't be erased yet. Nothing was erased." | the same | ACCESS-70's one sentence |
| A job changed, or joined, since `seen` | `changed`: "Something about this person changed since you opened it. Nothing was erased." | the same | `changed`: "Something about this person changed since you looked. Please find them again. Nothing was erased." |
| Still active, today there | "Ana Example is still active at Summer Camp. Make them inactive there first. Nothing was erased." | "This person's details can't be erased yet. Nothing was erased." | ACCESS-70's one sentence |
| Something still planned from today on, there | "Ana Example still has a cover from today on at Summer Camp. Take those off first. Nothing was erased." | the same | the same |

- **What is looked for:** every name, address and mobile they have or had at any of the jobs, at each department. So one spelled another way in one of them is found in the others. Each department's own other teachers, rooms, programs and age groups protect their names there, and only there (HIST-30, HIST-32).
- **What is written:** each job's record, what was theirs and the history there, with one line in each, "Erased a person's details". The rows of `joined` go, and the times kept with them. The answer's `entryId` is the line of the department erased from.
- **Names in `access`** are the whole center's. A name goes from them only when it is looked for in every one of the departments: one that another person has, or a room, stays.
- **What is said of what is left** (HIST-34): of the department erased from, as of anyone, but to someone who doesn't open them all only what that department's own record and history of the person find. A room there with the name they have at camp is left as any is, and falls under the one sentence below: to name it would tell the other name.
  Of another, for someone who opens them all, the same words after its name: "Summer Camp: Their name is still in the room Ana Example Room. ...". For anyone else one sentence, however many: "Their name or some of their details may still be in text you can't open. Someone who opens it can look." From elsewhere, all of it is said as of one department.
- **Someone removed from Kvell with their name** (ACCESS-70) is looked for by the name at the job erased from, and by those of the others only for someone who opens them all. To anyone else nothing is said of another name's.

**Accepted:** a super admin who opens one of the departments can learn from "can't be erased yet", or from that last sentence, that there is something of this person elsewhere, but not where or what. The sentence speaks of text they can't open even when it is in their own department, since to say so would be to say where. To say nothing would leave a name behind that nobody knows of. It goes past DATA-70 only here, and only to someone who may erase anyone.

## What else is held meanwhile

- **`findToErase`** counts someone's jobs of one name as one person, since two with one name and one number could only be one person. It gives the one in a department whoever asks opens, when there is one, so the id it gives never shows them that there is another job; otherwise the first.
  **Accepted:** jobs whose names are spelled differently are found by each spelling, with the one number they share. A super admin who knows or guesses the spellings and the number can work out that they are one person.
  To say the number is wrong would be untrue, and would tell the same to anyone who knows it is right.
- **Removing a location opened from a Kvell file with everything in it** (FILE-10), while anyone there is joined. It is refused as one with teachers in it, and `load` says it isn't `removable`.

## On the card

- `c/kvellPersonDesk` makes the calls for every part, as `c/kvellPeopleDesk` does for People and access: `KvellOnePerson.jobsOf`, `KvellOnePerson.save`, and the ordinary `KvellController.loadCenter` of the other department, over one day, for its cards. So the search shows only what this person could read by opening that department.
- What is sent as `seen` is the oldest moment anything on the page was read: the records, the jobs or the other department's cards. `jobs` is every job either card was said to have.
- What taking apart answers is said on the card (SHOW-853): `said` as it is, then the details in `unsure`, which only Salesforce answers, when the history since the join is too long to read to its end: "Their email and mobile are the same on their cards. If one belongs to the other person, change it." ("the same on their cards too" after a `said`.) The words are the same for two jobs and for more.
- In a center moved over with several departments, the card has First day and Last day for everyone (SHOW-850, SHOW-854). A load says `severalDepartments: true` to whoever opens only one of them, and nothing about which.
- The frame gives the card `departments` with the records, those the load says this person opens, only when it also gives `peopleAndAccess` and they open more than one. Only then is there the section.
- Only the Teachers screen passes a card what it needs for the section. A card opened from a room or a week has the two days, and not the section.
- After a join or a taking apart, `kvellPersonDesk` has the part work out the other departments' times before the records on screen are read again (SHOW-855, [when another job takes someone](access-taken.md)).

## On Salesforce

| Here | There |
|---|---|
| `joined` | `Kvell_Person_Job__c`: a record for each row, with the same five as text, and `Taken__c`, `Redo__c`, `Told__c`, `Marks__c` and `Length__c` ([when another job takes someone](access-taken.md), "On Salesforce"). A center where nobody is joined has none |
| `changePerson`, `jobsOf` | `KvellOnePerson.change` (a screen sends it as JSON, to `KvellOnePerson.save`), `KvellOnePerson.jobsOf` |
| what reads and keeps `joined` | `KvellPersonJobs`, alone |

- **Nobody can look it up.** The object is private, in no permission set, with no tab, report, search, history or feed, so a Kvell user's own query, list or report finds nothing.
  `Job` is the teacher's id as text, not a link to the teacher: Salesforce would show a link on the teacher's own page, and can't keep one from being used twice. Whoever administers Salesforce can read it, as they can everything ([access-salesforce.md](access-salesforce.md), "What protects both").
- **A job once at most** is Salesforce's own rule there (`Job__c` is unique), so two saves at once can't join one job twice.
- **Only Kvell writes it.** A trigger (`KvellPersonJobRecords`) refuses every save, delete and restore but `KvellPersonJobs`' own.
- **The locks,** in the order every other change takes them: the access records, the teachers, the ID numbers' record (an Undo takes them so too). So of two joins at once the second waits, then finds what the first did. When the wait is too long the answer is the same one sentence.
  A change of an ID number, and an erasure, ask who is joined once they hold the teacher.
- **What it costs:** one small query in a change of an ID number, an erasure, a refusal of a number someone has, or a look at whether a location opened from a file may go; and none in a center not moved over. A load, a look for changes and most changes ask it too, for the times someone can't be there ([access-taken.md](access-taken.md), "What it costs").
- **What goes wrong inside** is kept for support ("One person's jobs"), and whoever asked is told the same one sentence.
- **A teacher deleted in Salesforce's own pages** by whoever administers it leaves a row that names nobody, so none of it can be read, as above, until the row is put right.

## What Apex must do

Nothing here is built. Until it is, `KvellDoor` refuses another ID number while joined, for everyone; a name, email or mobile stays in its department; `KvellErase` and `KvellEraseElsewhere` refuse anyone joined; and `KvellRequestEmail` drops a joined person's email. Two shared cases that Salesforce plays, the refusals of an erasure, have another job still active, so that they are right before and after.
The new shared cases are listed in `KvellAccessDoorCasesTest` as not played ([access-salesforce.md](access-salesforce.md)): take each out of the list as it is built.

**Details (DATA-81).**

- After the change's own writes and its line, and in the same transaction: for each teacher updated, the fields of the four whose value really changed, then the rows of that person (`KvellPersonJobs`), then whether the question's `open` says yes to every one's department.
- The other jobs' rows are locked with the first, before any is read to compare: all the teachers of one person, by id, in one query. The order of the locks stays: the access records, the teachers, the ID numbers' record.
- `KvellPersonJobs.isJoined`'s refusal of an ID number is asked only when the above says no. The number is still checked against everyone else's (DATA-65).
- The writes and lines for the other departments are in system mode by one save for all of them, not one for each. A department's line says the maker, as every line does.
- Taking apart (`KvellOnePerson`) answers `said`: the lines of the history since the join, of those teachers, at their own departments, say which of the three changed. One query, bounded by the date of the join.

**Erasing (DATA-82).**

- **Three jobs must fit in one erasure's queries.** By the arithmetic at the top of `KvellErase.cls`, not measured, one erasure in a center moved over takes about 48 of a transaction's 100, and about 33 of those are for each job. Job after job, two would take about 81 and three about 114, so three could never be erased.
  So every query that takes one location or one teacher must take all of theirs: `Center__c IN :places`, `Teacher__c IN :jobs`. The rows are then put in each department's own pile and worked on as now. What is planned, with its six subqueries, is asked once for all the jobs, each time it is asked.
  The history's batches are over all the departments' entries together, oldest first; each entry is matched with its own department's names to look for and names protected.
- **The first read of every department comes before the second of any,** since what was theirs at one is looked for at all.
- **A test must count the queries** (`Limits.getQueries()`) for someone with three jobs in a center moved over, with something in every kind of record looked through, and hold the count well under 100. Nobody may be able to join anyone on a screen before it passes. **The teacher's card offers joining (SHOW-850), so what adds it is merged and deployed only after this is, and after that test has passed in an org.** Until then someone joined on Salesforce can't be erased, a time-off email from an address on both cards is dropped, and a changed name or mobile stays at one job.
- **The limits of HIST-31 are for all the jobs together:** 20,000 entries read, 2,000 rewritten, 2,000 of any other kind, and the rows, heap and time. Over any of them it refuses whole, "This person has too much history for Kvell to erase in one go. Nothing was erased." (from elsewhere, its own sentence), and never erases some of the jobs.
- What another job needs is read in system mode, since whoever erases may not open it. Nothing read that way goes into an answer but as the table above says.
- What is left at the department erased from is worked out a second time from that job's own names, addresses and mobiles, for a super admin who doesn't open them all: both answers come from what was read already, so it takes no query. The name of someone removed is compared as "Erasing them" says.
- Each other job is judged by its own department's date: cases 444 to 446 have the two a day apart.
- All the teachers are locked at once, by id, after the access records. The checks of the other jobs are asked again just before the first write, as the first job's are now.

**A teacher's own email (LEAVE-82).** Only Salesforce takes one, so nothing in the other two doors matches an address among every location's. Their time-off form looks only at its own location's teachers (FORM-6), where a person has one job at most, so it links the right job already; a Rust test holds it.

- `KvellRequestEmail.AsTeacher` finds the active teachers with the address among every location's, and drops the email unless there is one. Someone with two jobs and one address is two. When every one found is a job of one person (`KvellPersonJobs`, all rows readable), they must count as one, and the request is made for the job at the location whose address it came to, when that is one of them and takes teachers' mail. The query's `LIMIT 2` must go: a limit of 200 is plenty, and more than that is no match.
- Anyone else with the address among them, or rows that can't be read, and it is dropped as now. The reply stays the same to everyone. The day's limit of 3 counts all of that person's jobs together.
- LEAVE-82 then says, in place of "matches exactly one active teacher, among every location's": "matches exactly one person among every location's active teachers, one with several jobs (DATA-69) counting once". It is changed with the Apex, since until then it isn't so.

## Keeping it

On Salesforce it is records, so nothing here is needed there; an older version is kept out by a test ([access-move.md](access-move.md), "Going back to an older version of Kvell"). In the other doors:


`kept.ts` keeps a state that has `joined` under a third name, `state joined`, and leaves under both older ones, `state` and `state over`, the text that isn't JSON ([access-move.md](access-move.md), "Going back to an older version of Kvell"). A Kvell that knows `access` and not `joined` would read the state, leave
`joined` out and write the rest back; now it can't read it, says so and writes nothing. The first save with `joined` reads it back and is taken back if it isn't what was made, and a state without it is never written over one with it. `rustDoor.ts` names it among the parts of the state it reads.

All three doors are held to the same answers by the last cases of `KvellAccessDoorCases.json`, whose `keeps` says who is joined, every ID number and each line of the history afterwards. Salesforce plays those it can: not the six whose `joined` its records can't hold (text, and a job joined twice), nor what it doesn't do yet.
Rust and `memoryDoor.js` are held by the random twin run too, which joins and takes apart as well.
