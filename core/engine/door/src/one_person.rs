//! One person with several jobs (docs/engineering/access-one-person.md, which decides every answer), as
//! memoryDoor's `changePerson` and `jobsOf`: two teachers of a center moved over joined as one person, one
//! job for each department, or taken apart; and what that keeps from being changed meanwhile.

use std::collections::{HashMap, HashSet};

use kvell_rules::Value;
use kvell_rules::value::{Object, list, record, text};

use crate::change::{answer_no, entry, obj};
use crate::erase::{ERASED, capitalized, listed};
use crate::numbers::{NUMBER, number_text, same};
use crate::people_and_access::is_id;
use crate::{Door, Host, Step, Stop, refused};

/// Each said whatever the reason, so it tells nobody what is in a department they don't open.
const NOT_JOINED: &str = "These two can't be joined here. Nothing was saved.";
const NOT_APART: &str = "This can't be taken apart here. Nothing was saved.";
const NUMBER_STAYS: &str = "This ID number can't be changed here.";
const NUMBER_CHANGED: &str = "ID number changed";
/// DATA-81: what is one for all of a person's jobs, and what each is called in the line a history gains.
pub(crate) const DETAILS: [(&str, &str); 4] = [
    ("Name", "name"),
    ("Email__c", "email"),
    ("Mobile__c", "mobile"),
    (NUMBER, "ID number"),
];
/// Said to whoever takes two people apart, of details changed while they were joined (DATA-81): `words`,
/// what they are called.
fn stay_alike(words: &[String]) -> String {
    let (was, is, it, belongs) = match words {
        [_] => ("was", "is", "it", "it belongs"),
        _ => ("were", "are", "them", "they belong"),
    };
    format!(
        "Their {} {was} changed while they were joined, and {is} the same on their cards. Change {it} where {belongs} to the other person.",
        listed(words)
    )
}
/// What a row holds: whose job it is, the job, who joined it and when, and the ID number it had before.
const FIELDS: [&str; 5] = ["Person", "Job", "By", "At", "Number"];

/// Which of a person's details a teacher's entry changed: a card sends those it leaves as they were, too.
fn changed_details(e: &Value) -> impl Iterator<Item = (&'static str, &'static str)> {
    let is_update = e.get_ref("o").is("Kvell_Teacher__c") && e.get_ref("op").is("update");
    let side = |side: &str, field: &str| number_text(e.get_ref(side).get_ref(field));
    DETAILS
        .into_iter()
        .filter(move |(field, _)| is_update && side("before", field) != side("after", field))
}

/// Whose this job was before the others it was joined with became someone else's too, and since when:
/// `[{ Person, At }]`, oldest first.
fn whose_before(r: &Value) -> impl Iterator<Item = &Value> {
    let before = r.get_ref("Before").as_array().unwrap_or_default().iter();
    before
        .filter(|x| x.as_object().is_some() && is_id(x.get_ref("Person")) && is_id(x.get_ref("At")))
}

/// When these two jobs of one person were joined with each other, whoever else came to be joined with both since.
fn first_joined(one: &Value, other: &Value) -> String {
    let at = |r: &Value| r.get_ref("At").as_str().unwrap_or_default().to_string();
    whose_before(one)
        .chain([one])
        .find_map(|x| {
            let mut others = whose_before(other).chain([other]);
            let same = others.find(|y| y.get_ref("Person").same(x.get_ref("Person")))?;
            Some(at(x).max(at(same)))
        })
        .unwrap_or_else(|| at(one)) // never: they are one person's now
}

/// No, whatever the reason: `change_person` says it.
fn no<T>() -> Step<T> {
    refused("")
}

impl<H: Host> Door<H> {
    /// The rows that say who has several jobs; none when they can't be read, all of them or nothing.
    pub(crate) fn job_rows(&self) -> Option<&[Value]> {
        let Some(joined) = &self.joined else {
            return Some(&[]);
        };
        let rows = joined.as_array().filter(|_| self.access.is_some())?;
        let teachers = self.kept.records.get("teachers").iter();
        let teachers: HashMap<String, &Value> = teachers
            .filter_map(|t| Some((t.get_ref("Id").as_str()?.to_string(), t)))
            .collect();
        let mut jobs = HashSet::new();
        // Each person's departments: one job for each.
        let mut places: HashMap<&str, HashSet<String>> = HashMap::new();
        for r in rows {
            if r.as_object().is_none() || !FIELDS.iter().all(|f| is_id(r.get_ref(f))) {
                return None;
            }
            let job = r.get_ref("Job").as_str()?;
            let place = self.location_of("teachers", teachers.get(job)?);
            let place = place.as_str().filter(|place| !place.is_empty())?;
            let theirs = places.entry(r.get_ref("Person").as_str()?).or_default();
            if !jobs.insert(job) || !theirs.insert(place.to_string()) {
                return None;
            }
        }
        places.values().all(|p| p.len() > 1).then_some(rows)
    }

    /// The rows that name a job, where the rest can't be read too: what a job is kept from doesn't end
    /// because another row is torn.
    fn all_jobs(&self) -> impl Iterator<Item = &Value> {
        let joined = self.joined.as_ref().filter(|_| self.access.is_some());
        let rows = joined.and_then(Value::as_array).unwrap_or_default().iter();
        rows.filter(|r| r.as_object().is_some() && is_id(r.get_ref("Job")))
    }

    /// Every row of whoever has this job; nothing when it is their only one.
    pub(crate) fn jobs_with(&self, job: &Value) -> Vec<Value> {
        let Some(own) = self.all_jobs().find(|r| r.get_ref("Job").same(job)) else {
            return Vec::new();
        };
        let person = own.get_ref("Person");
        if !is_id(person) {
            return vec![own.clone()];
        }
        let of_person = self.all_jobs().filter(|r| r.get_ref("Person").same(person));
        of_person.cloned().collect()
    }

    /// Whether `id` is the key of someone with several jobs, even where the rows can't be read as a whole.
    pub(crate) fn is_key_of_joined(&self, id: &Value) -> bool {
        let rows = self.joined.as_ref().and_then(Value::as_array);
        rows.unwrap_or_default().iter().any(|r| {
            r.as_object().is_some() && (r.get_ref("Person").same(id) || r.get_ref("Id").same(id))
        })
    }

    pub(crate) fn has_joined_at(&self, location: &Value) -> bool {
        let mut rows = self.all_jobs();
        rows.any(|r| self.place_of_job(r.get_ref("Job")).same(location))
    }

    /// These teachers, each person once: by a job whoever asks can open, so nothing says there is another, or
    /// else the first.
    pub(crate) fn each_once(&self, teachers: Vec<Value>) -> Vec<Value> {
        let mut people: Vec<Value> = Vec::new();
        let mut once = Vec::new();
        let opens = |t: &Value| self.opens_record("teachers", t);
        let (opened, others): (Vec<Value>, Vec<Value>) = teachers.into_iter().partition(opens);
        for t in opened.into_iter().chain(others) {
            let theirs = self.jobs_with(t.get_ref("Id"));
            let person = theirs.first().map(|r| r.get("Person"));
            if let Some(person) = person.filter(is_id) {
                if people.iter().any(|p| p.same(&person)) {
                    continue;
                }
                people.push(person);
            }
            once.push(t);
        }
        once
    }

    /// Whether whoever asks may change this person at every job of theirs: they open every one, or it is their
    /// only one.
    pub(crate) fn changes_every_job(&self, id: &Value) -> bool {
        let theirs = self.jobs_with(id);
        let jobs: Vec<Value> = theirs.iter().map(|r| r.get("Job")).collect();
        jobs.is_empty() || self.job_rows().is_some() && self.opens_all(&jobs)
    }

    /// DATA-81: a name, email, mobile or ID number just changed at one job, given to the person's others, with a
    /// line in each one's own history that says only that. By someone who opens every one; from anyone else it stays
    /// where it was made.
    pub(crate) fn details_to_every_job(&mut self, touched: &Value, seen: f64) -> Step<()> {
        let here = self.here.clone();
        for e in touched.as_array().unwrap_or_default() {
            let details: Vec<_> = changed_details(e).collect();
            let id = e.get_ref("id");
            if details.is_empty() || !self.changes_every_job(id) {
                continue;
            }
            for r in self.jobs_with(id) {
                let job = r.get("Job");
                let teacher = self.find("teachers", &job).unwrap_or_default();
                let (mut before, mut after) = (Object::new(), Object::new());
                let mut words = Vec::new();
                for (field, word) in &details {
                    let (had, given) = (teacher.get(field), e.get_ref("after").get(field));
                    if number_text(&had) == number_text(&given) {
                        continue;
                    }
                    before.set(field, had.or_else(Value::Null));
                    after.set(field, given);
                    words.push((*word).to_string());
                }
                if words.is_empty() {
                    continue;
                }
                let name = teacher.get("Name");
                self.not_since(&teacher, &name.to_text(), seen)?;
                self.here = self.location_of("teachers", &teacher);
                self.write("teachers", &job, &after)?;
                let o = "Kvell_Teacher__c";
                let touched = entry(o, job, "update", name, obj(before), obj(after));
                self.log(
                    text(&format!("{} changed", capitalized(&listed(&words)))),
                    text("Teachers"),
                    text("Changed"),
                    Value::Null,
                    list(vec![obj(touched)]),
                    Value::Null,
                    Value::Undefined,
                );
                self.here = here.clone();
            }
        }
        Ok(())
    }

    /// Whether an Undo of this entry leaves what it changed at another of the person's jobs, for someone who may
    /// know there is one (DATA-81).
    pub(crate) fn stays_at_others(&self, e: &Value) -> bool {
        let id = e.get_ref("id");
        let details: Vec<_> = changed_details(e).collect();
        if details.is_empty() || !self.changes_every_job(id) {
            return false;
        }
        self.jobs_with(id).iter().any(|r| {
            let other = self.find("teachers", r.get_ref("Job")).unwrap_or_default();
            let holds = |field| {
                number_text(other.get_ref(field)) == number_text(e.get_ref("after").get_ref(field))
            };
            !r.get_ref("Job").same(id) && details.iter().any(|(field, _)| holds(field))
        })
    }

    /// Someone erased has no jobs to be joined by (DATA-82): their rows go, and with them the times kept.
    pub(crate) fn forget_jobs(&mut self, id: &Value) {
        let theirs = self.jobs_with(id);
        let is_theirs = |r: &&Value| {
            theirs
                .iter()
                .any(|x| x.get_ref("Job").same(r.get_ref("Job")))
        };
        let rest = self.all_jobs().filter(|r| !is_theirs(r));
        self.joined = Some(list(rest.cloned().collect()));
    }

    /// While someone has several jobs, the number of one of them isn't changed by itself, nor by Undo.
    pub(crate) fn number_stays(
        &self,
        value: &Value,
        id: &Value,
        current: &Value,
        nothing: &str,
    ) -> Step<()> {
        if number_text(value) != number_text(current) && !self.jobs_with(id).is_empty() {
            return refused(format!("{NUMBER_STAYS} {nothing}"));
        }
        Ok(())
    }

    pub(crate) fn place_of_job(&self, job: &Value) -> Value {
        let teacher = self.find("teachers", job).unwrap_or_default();
        self.location_of("teachers", &teacher)
    }

    /// Whether whoever asks opens the department of every one of these jobs today.
    pub(crate) fn opens_all(&self, jobs: &[Value]) -> bool {
        let opened = self.open();
        jobs.iter().all(|job| {
            let place = self.place_of_job(job);
            opened.iter().any(|c| c.get_ref("Id").same(&place))
        })
    }

    /// Refused unless whoever asks opens every one of these jobs' departments, these are the jobs they saw
    /// (`told`: one taken apart since leaves no other sign on a job whose number stayed), and none of it
    /// changed since they read it.
    fn may_change_jobs(&self, jobs: &[Value], told: &Value, seen: f64) -> Step<()> {
        let told = told.as_array().unwrap_or_default();
        let is_told = |job: &Value| told.iter().any(|t| t.same(job));
        if told.len() != jobs.len() || !jobs.iter().all(is_told) {
            return no();
        }
        let read = crate::time::iso(seen).unwrap_or_default();
        let is_newer = |job: &Value| {
            let teacher = self.find("teachers", job).unwrap_or_default();
            self.modified(&teacher).gt(&Value::Number(seen))
        };
        let mut rows = self.all_jobs();
        let is_joined_since = rows.any(|r| {
            jobs.iter().any(|job| job.same(r.get_ref("Job")))
                && r.get_ref("At")
                    .as_str()
                    .is_some_and(|at| at > read.as_str())
        });
        if !self.opens_all(jobs) || jobs.iter().any(is_newer) || is_joined_since {
            return no();
        }
        Ok(())
    }

    /// `number` for each of these jobs that has another, with a line in the history of its own department
    /// that says only that.
    fn give_number(&mut self, jobs: &[Value], number: &str) -> Step<()> {
        for job in jobs {
            let teacher = self.find("teachers", job).unwrap_or_default();
            let had = teacher.get(NUMBER);
            if number_text(&had) == number {
                continue;
            }
            self.here = self.location_of("teachers", &teacher);
            let after = Object::of(vec![(NUMBER, text(number))]);
            self.write("teachers", job, &after)?;
            let before = record(vec![(NUMBER, had)]);
            let name = teacher.get("Name");
            let o = "Kvell_Teacher__c";
            let touched = entry(o, job.clone(), "update", name, before, obj(after));
            self.log(
                text(NUMBER_CHANGED),
                text("Teachers"),
                text("Changed"),
                Value::Null,
                list(vec![obj(touched)]),
                Value::Null,
                Value::Undefined,
            );
        }
        Ok(())
    }

    /// Whether no teacher but those `among` has this number.
    fn is_free(&self, number: &str, among: &[Value]) -> bool {
        let mut teachers = self.kept.records.get("teachers").iter();
        !teachers.any(|t| {
            !among.iter().any(|id| id.same(t.get_ref("Id")))
                && same(&number_text(t.get_ref(NUMBER)), number)
        })
    }

    /// Two teachers, and everyone either is joined with already, are one person from now on.
    fn join(&mut self, change: &Value, seen: f64) -> Step<()> {
        let Some(rows) = self.job_rows().map(<[Value]>::to_vec) else {
            return no();
        };
        let (one, other, keep) = (change.get("one"), change.get("other"), change.get("keep"));
        if !keep.same(&one) && !keep.same(&other) {
            return no();
        }
        let mut jobs: Vec<Value> = Vec::new();
        let mut person = None;
        for id in [&one, &other] {
            let card = self.find("teachers", id);
            let is_card = card.is_some_and(|t| {
                !t.get_ref(ERASED).truthy() && !number_text(t.get_ref(NUMBER)).is_empty()
            });
            if !is_card {
                return no();
            }
            let theirs = self.jobs_with(id);
            person = person.or_else(|| theirs.first().map(|r| r.get("Person")));
            if theirs.is_empty() {
                jobs.push(id.clone());
            }
            jobs.extend(theirs.iter().map(|r| r.get("Job")));
        }
        // Two in one department, or joined already.
        let places: Vec<Value> = jobs.iter().map(|job| self.place_of_job(job)).collect();
        if (1..places.len()).any(|i| places[..i].iter().any(|p| p.same(&places[i]))) {
            return no();
        }
        self.may_change_jobs(&jobs, change.get_ref("jobs"), seen)?;
        let number_of = |door: &Self, job: &Value| {
            let teacher = door.find("teachers", job).unwrap_or_default();
            number_text(teacher.get_ref(NUMBER))
        };
        let number = number_of(self, &keep);
        if !self.is_free(&number, &jobs) {
            return no();
        }
        let person = match person {
            Some(person) => person,
            None => self.take_access_id(&self.access.clone().unwrap_or_default()),
        };
        let is_job = |job: &Value| jobs.iter().any(|j| j.same(job));
        let mut after: Vec<Value> = rows
            .iter()
            .filter(|r| r.get_ref("Person").same(&person) || !is_job(r.get_ref("Job")))
            .cloned()
            .collect();
        let at = self.now().map_err(Stop::Fault)?;
        for job in &jobs {
            if after.iter().any(|r| r.get_ref("Job").same(job)) {
                continue;
            }
            let had = rows.iter().find(|r| r.get_ref("Job").same(job));
            let number = had.map(|r| r.get("Number"));
            let mut row = vec![
                ("Person", person.clone()),
                ("Job", job.clone()),
                ("By", self.actor.clone()),
                ("At", text(&at)),
                (
                    "Number",
                    number.unwrap_or_else(|| text(&number_of(self, job))),
                ),
            ];
            if let Some(had) = had {
                let last = record(vec![("Person", had.get("Person")), ("At", had.get("At"))]);
                let before = whose_before(had).cloned().chain([last]);
                row.push(("Before", list(before.collect())));
            }
            after.push(record(row));
        }
        self.joined = Some(list(after));
        self.give_number(&jobs, &number)
    }

    /// One job is someone else's than the others from now on. Whichever side's number was changed gets one it
    /// had, or the next. Answers what to say of the details they still share, if any.
    fn take_apart(&mut self, change: &Value, seen: f64) -> Step<Option<String>> {
        if self.job_rows().is_none() {
            return no();
        }
        let job = change.get("job");
        let theirs = self.jobs_with(&job);
        let jobs: Vec<Value> = theirs.iter().map(|r| r.get("Job")).collect();
        let (own, others): (Vec<&Value>, Vec<&Value>) =
            theirs.iter().partition(|r| r.get_ref("Job").same(&job));
        let [row] = own[..] else {
            return no();
        };
        self.may_change_jobs(&jobs, change.get_ref("jobs"), seen)?;
        let teacher = self.find("teachers", &job).unwrap_or_default();
        let held = number_text(teacher.get_ref(NUMBER));
        let is_own = same(&number_text(row.get_ref("Number")), &held);
        let changing = if is_own { &others } else { &own };
        let ids: Vec<Value> = changing.iter().map(|r| r.get("Job")).collect();
        self.made_last = 0.0;
        let had = changing.iter().map(|r| r.get_ref("Number").to_text());
        let free = had.into_iter().find(|n| self.is_free(n, &ids));
        let number = match free {
            Some(number) => number,
            None => self.next_number(&HashSet::new())?,
        };
        self.keep_last();
        let alike = self.still_alike(row, &others);
        let person = row.get_ref("Person");
        let rows = self.all_jobs().filter(|r| {
            !r.get_ref("Job").same(&job) && (others.len() > 1 || !r.get_ref("Person").same(person))
        });
        self.joined = Some(list(rows.cloned().collect()));
        // Those still joined, of what this job told them.
        let days = self.days_of(person, self.joined_day(row));
        self.tell_others(&[(person.clone(), days)], &Value::Null);
        self.give_number(&ids, &number)?;
        Ok((!alike.is_empty()).then(|| stay_alike(&alike)))
    }

    /// DATA-81: which of a name, email and mobile are the same at both sides now, and at one of them not what
    /// they were when the two were joined, by what each is called. Kvell can't know whose it is, so it stays, and
    /// whoever takes them apart is told.
    fn still_alike(&self, own: &Value, others: &[&Value]) -> Vec<String> {
        let mut alike = HashSet::new();
        for other in others {
            let from = first_joined(own, other);
            let sides = [own, *other].map(|r| {
                let job = r.get_ref("Job");
                let card = self.find("teachers", job).unwrap_or_default();
                (card, self.when_joined(job, &from))
            });
            let [(one, _), (two, _)] = &sides;
            for (field, _) in DETAILS {
                let now = number_text(one.get_ref(field));
                let is_other = |had: &String| *had != now;
                if now == number_text(two.get_ref(field))
                    && sides
                        .iter()
                        .any(|(_, had)| had.get(field).is_some_and(is_other))
                {
                    alike.insert(field);
                }
            }
        }
        DETAILS
            .into_iter()
            .filter(|(field, _)| *field != NUMBER && alike.contains(field))
            .map(|(_, word)| word.to_string())
            .collect()
    }

    /// What each detail of a job changed after `from` was before the first of those changes, as its department's
    /// history has it.
    fn when_joined(&self, job: &Value, from: &str) -> HashMap<&'static str, String> {
        let place = self.place_of_job(job);
        let mut had = HashMap::new();
        for e in self.history.iter() {
            let is_since = e.get("at").as_str().is_some_and(|at| at > from);
            if !is_since || !e.get("location").same(&place) {
                continue;
            }
            let whole = e.whole();
            let records = whole.get_ref("records").as_array().unwrap_or_default();
            for r in records.iter().filter(|r| r.get_ref("id").same(job)) {
                for (field, _) in changed_details(r) {
                    let before = || number_text(r.get_ref("before").get_ref(field));
                    had.entry(field).or_insert_with(before);
                }
            }
        }
        had
    }

    /// Two teachers said to be one person, or one of a person's jobs taken apart from the others:
    /// { do: "join", one, other, keep, jobs, seen }, `keep` being the one whose ID number stays, or
    /// { do: "apart", job, jobs, seen }, `jobs` being every job it is about as whoever asks saw them. A call of
    /// its own, so no change through `apply` (a file's, an import's, an Undo) can do either.
    pub fn change_person(&mut self, change: &Value, by: Option<&Value>) -> Result<Value, String> {
        let by = self.asking(by)?;
        let does = change.get("do");
        let is_apart = does.is("apart");
        let said = answer_no("refused", if is_apart { NOT_APART } else { NOT_JOINED });
        if self.access.is_none() {
            return Ok(said);
        }
        self.tick(1000.0);
        let done = self.as_by(by, |door| {
            door.atomically(|door| {
                let seen = crate::time::parse(&change.get("seen").or_else(text("")).to_text());
                let seen = seen.map(|seen| (seen / 1000.0).floor() * 1000.0);
                let said = match seen {
                    Some(seen) if is_apart => door.take_apart(change, seen)?,
                    Some(seen) if does.is("join") => door.join(change, seen).map(|()| None)?,
                    _ => return no(),
                };
                let mut answer = vec![("ok", true.into())];
                answer.extend(said.map(|said| ("said", text(&said))));
                Ok(record(answer))
            })
        })?;
        Ok(if done.get_ref("ok").truthy() {
            done
        } else {
            said
        })
    }

    /// The jobs of whoever has this one, when they have several and whoever asks opens every one of them;
    /// otherwise none, whatever the reason.
    pub fn jobs_of(&mut self, job: &Value, by: Option<&Value>) -> Result<Value, String> {
        let by = self.asking(by)?;
        self.tick_for_access();
        self.as_by(by, |door| {
            let is_read = door.job_rows().is_some();
            let theirs = if is_read { door.jobs_with(job) } else { vec![] };
            let ids: Vec<Value> = theirs.iter().map(|r| r.get("Job")).collect();
            let told = if door.opens_all(&ids) { theirs } else { vec![] };
            let jobs = told.iter().map(|r| {
                let by = r.get_ref("By").as_str().and_then(|by| door.users.get(by));
                record(vec![
                    ("id", r.get("Job")),
                    ("location", door.place_of_job(r.get_ref("Job"))),
                    ("by", by.cloned().unwrap_or_default().or_else(Value::Null)),
                    ("at", r.get("At")),
                    ("number", r.get("Number")),
                ])
            });
            Ok(record(vec![
                ("ok", true.into()),
                ("now", door.now()?.into()),
                ("jobs", list(jobs.collect())),
            ]))
        })
    }
}
