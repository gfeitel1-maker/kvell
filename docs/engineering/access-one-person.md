# One person with several jobs

How Kvell's doors keep that two or more teachers, each in a department of their own, are one person (DATA-69 to DATA-74). All three doors do it: the Rust one, `memoryDoor.js` and Salesforce's ("On Salesforce", below).
No screen offers it yet, `core/door/host.ts` answers no call for it and no Apex a screen can call does, so nobody can reach it: not a screen, not the connector.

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
  Meanwhile whoever a row still names as a job is held as below: their ID number stays, they aren't erased, and their location isn't removed. A torn row never lets go of anyone, since what that let through would stay after the row is put right.
- In a center not moved over nobody is joined, whatever is kept.

## The two calls

Neither is a change through `apply`, so nothing that goes that way (a screen's save, a Kvell file, an import, an Undo, the connector) can do what they do, nor can the time-off form or a forwarded email.

**`changePerson(change, { by })`** answers `{ ok: true }` or a refusal, and saves all of it or nothing.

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
- **While joined it stays.** A change that gives one of the jobs another number is refused for everyone, "This ID number can't be changed here. Nothing was saved.", and so is Undo of a change of it, the join's own too, "This ID number can't be changed here. Nothing was undone."
  Another letter case is another number here; the same one typed again is saved. Changing it on every job at once is still to come.
- **Taking apart:** when the job's number had been changed, it gets back the one it had. When it hadn't, the number is that job's own, so the others get the first of the ones they had. Either way, one that someone else has by now isn't used, and the next of the center's series is (DATA-64). Each change is a line, as above.

## What is refused meanwhile

- **Erasing their details.** It comes last, once everything else an erasure asks is so, and doesn't say why: "This person's details can't be erased yet. Nothing was erased.", or, from elsewhere, the one sentence for anyone who can't be erased yet (ACCESS-70).
- **`findToErase`** counts someone's jobs of one name as one person, since two with one name and one number could only be one person. It gives the one in a department whoever asks opens, when there is one, so the id it gives never shows them that there is another job; otherwise the first.
  **Accepted:** jobs whose names are spelled differently are found by each spelling, with the one number they share. A super admin who knows or guesses the spellings and the number can work out that they are one person.
  To say the number is wrong would be untrue, and would tell the same to anyone who knows it is right.
- **Removing a location opened from a Kvell file with everything in it** (FILE-10), while anyone there is joined. It is refused as one with teachers in it, and `load` says it isn't `removable`.

## On Salesforce

| Here | There |
|---|---|
| `joined` | `Kvell_Person_Job__c`: a record for each row, with the same five as text, and `Taken__c`, `Redo__c`, `Told__c`, `Marks__c`, `Length__c`, `Stretches__c` and `Version__c` ([when another job takes someone](access-taken.md), "On Salesforce"). A center where nobody is joined has none |
| `changePerson`, `jobsOf` | `KvellOnePerson.change`, `KvellOnePerson.jobsOf` |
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

## Keeping it

On Salesforce it is records, so nothing here is needed there; an older version is kept out by a test ([access-move.md](access-move.md), "Going back to an older version of Kvell"). In the other doors:


`kept.ts` keeps a state that has `joined` under a third name, `state joined`, and leaves under both older ones, `state` and `state over`, the text that isn't JSON ([access-move.md](access-move.md), "Going back to an older version of Kvell"). A Kvell that knows `access` and not `joined` would read the state, leave
`joined` out and write the rest back; now it can't read it, says so and writes nothing. The first save with `joined` reads it back and is taken back if it isn't what was made, and a state without it is never written over one with it. `rustDoor.ts` names it among the parts of the state it reads.

All three doors are held to the same answers by the last cases of `KvellAccessDoorCases.json`, whose `keeps` says who is joined, every ID number and each line of the history afterwards. Of those about joining, Salesforce plays all but six, whose `joined` its records can't hold: text, and a job joined twice.
Rust and `memoryDoor.js` are held by the random twin run too, which joins and takes apart as well.
