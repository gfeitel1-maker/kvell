//! One person with several jobs (docs/engineering/access-one-person.md, which decides every answer), as
//! memoryDoor's `changePerson` and `jobsOf`: two teachers of a center moved over joined as one person, one
//! job for each department, or taken apart; and what that keeps from being changed meanwhile.

use std::collections::{HashMap, HashSet};

use kvell_rules::Value;
use kvell_rules::value::{Object, list, record, text};

use crate::change::{answer_no, entry, obj};
use crate::erase::ERASED;
use crate::numbers::{NUMBER, number_text, same};
use crate::people_and_access::is_id;
use crate::{Door, Host, Step, Stop, refused};

/// Each said whatever the reason, so it tells nobody what is in a department they don't open.
const NOT_JOINED: &str = "These two can't be joined here. Nothing was saved.";
const NOT_APART: &str = "This can't be taken apart here. Nothing was saved.";
const NUMBER_STAYS: &str = "This ID number can't be changed here.";
const NUMBER_CHANGED: &str = "ID number changed";
/// What a row holds: whose job it is, the job, who joined it and when, and the ID number it had before.
const FIELDS: [&str; 5] = ["Person", "Job", "By", "At", "Number"];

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
            let had = had.map(|r| r.get("Number"));
            after.push(record(vec![
                ("Person", person.clone()),
                ("Job", job.clone()),
                ("By", self.actor.clone()),
                ("At", text(&at)),
                ("Number", had.unwrap_or_else(|| text(&number_of(self, job)))),
            ]));
        }
        self.joined = Some(list(after));
        self.give_number(&jobs, &number)
    }

    /// One job is someone else's than the others from now on. Whichever side's number was changed gets one it
    /// had, or the next.
    fn take_apart(&mut self, change: &Value, seen: f64) -> Step<()> {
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
        let person = row.get_ref("Person");
        let rows = self.all_jobs().filter(|r| {
            !r.get_ref("Job").same(&job) && (others.len() > 1 || !r.get_ref("Person").same(person))
        });
        // Those still joined are told less now, if this job told them anything.
        let absences = self.kept.records.get("absences");
        let is_told = !row.get_ref("Taken").is_undefined()
            || absences.iter().any(|a| a.get_ref("Teacher__c").same(&job));
        let now = text(&self.now().map_err(Stop::Fault)?);
        let after = rows.map(|r| {
            if is_told && r.get_ref("Person").same(person) {
                r.with("Told", now.clone())
            } else {
                r.clone()
            }
        });
        self.joined = Some(list(after.collect()));
        self.give_number(&ids, &number)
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
                match seen {
                    Some(seen) if is_apart => door.take_apart(change, seen)?,
                    Some(seen) if does.is("join") => door.join(change, seen)?,
                    _ => return no(),
                }
                Ok(record(vec![("ok", true.into())]))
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
