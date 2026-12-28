//! When a job takes a person, and what the person's other departments are told of it
//! (docs/engineering/access-taken.md, which decides every answer), as memoryDoor and
//! core/door/takenTimes.ts have it: what is kept (the rules' R63) read, opened out and put together; the
//! mark that it is to be worked out again; and the one list a department is given. Nothing here plans
//! anything: a browser works the times out by the rules, and sends them.

use std::collections::HashMap;

use kvell_rules::json::stringify;
use kvell_rules::value::{Object, list, number, record, text};
use kvell_rules::{TAKEN_VERSION, Value};

use crate::change::NOTHING;
use crate::one_person::DETAILS;
use crate::people_and_access::is_id;
use crate::place::FIRST_DAY_COVERS;
use crate::{Door, Host, Step, changed, refused};

/// The longest a kept form may be, as JSON.
const LONGEST: usize = 100_000;
const DAY: i64 = 1440;
/// R45: the longest cycle.
const MOST_WEEKS: usize = 8;
const NOT_KEPT: &str = "These times couldn't be kept. Nothing was saved.";

/// One person's own plans: records that move nobody else.
const PLANS: [&str; 4] = [
    "Kvell_Cover__c",
    "Kvell_Day_Change__c",
    "Kvell_Usual_Block__c",
    "Kvell_Meeting__c",
];
/// Of those, the ones about one day.
const OF_ONE_DAY: [&str; 2] = ["Kvell_Cover__c", "Kvell_Day_Change__c"];
/// Records that move nobody.
const MOVES_NOBODY: [&str; 6] = [
    "Kvell_Override__c",
    "Kvell_Request__c",
    "Kvell_Message__c",
    "Kvell_Message_Template__c",
    "Kvell_Daily_Count__c",
    "Kvell_Calendar_Event__c",
];

/// A stretch of a day: minutes from its midnight.
type Time = (i64, i64);

/// Weeks that repeat, from a day (from 1970) to another, or for good.
#[derive(Clone, PartialEq)]
struct Repeating {
    from: i64,
    to: Option<i64>,
    /// Seven days a week, the first the Monday of the week `from` is in.
    days: Vec<Vec<Time>>,
}

/// What is kept of when a job takes someone.
#[derive(Clone)]
struct Kept {
    version: Value,
    stretches: Vec<Repeating>,
    days: Vec<(i64, Vec<Time>)>,
}

/// The start and the end of some time out, each as a minute of its day; none where it has none.
type Clock = (Option<i64>, Option<i64>);

/// What one job says of when its person is taken, read once for however many days are looked at.
struct Busy {
    kept: Option<Kept>,
    /// The days of its time out that counts (R5), each with its start and its end.
    away: Vec<(i64, Clock)>,
}

/// A stretch of a day, in minutes from 1970 on the wall.
type OnWall = (i64, i64);
/// Days from one to another, from 1970.
type Days = (i64, i64);
/// People, by their keys, and the days what is told of them may differ on.
type MayDiffer = Vec<(Value, Vec<Days>)>;

fn day_number(date: &str) -> Option<i64> {
    if !crate::fields::is_date(date) {
        return None;
    }
    crate::time::parse(date).map(|at| (at / 86_400_000.0) as i64)
}

fn day_of(v: &Value) -> Option<i64> {
    day_number(v.as_str()?)
}

fn date_of(day: i64) -> Value {
    let iso = crate::time::iso(day as f64 * 86_400_000.0).unwrap_or_default();
    text(iso.get(..10).unwrap_or_default())
}

/// A moment as the door writes one.
fn moment_of(v: &Value) -> Option<f64> {
    let at = crate::time::parse(v.as_str()?)?;
    (crate::time::iso(at).as_deref() == v.as_str()).then_some(at)
}

/// The dates in any text of a record's fields: what a change says it is about.
fn dates_in(fields: &Value, dates: &mut Vec<i64>) {
    let Some(fields) = fields.as_object() else {
        return;
    };
    for (_, value) in fields.entries() {
        let all = value.as_str().unwrap_or_default().as_bytes();
        let mut at = 0;
        while let Some(found) = all.get(at..at + 10) {
            let is_date = found.iter().enumerate().all(|(i, c)| match i {
                4 | 7 => *c == b'-',
                _ => c.is_ascii_digit(),
            });
            if is_date {
                dates.extend(std::str::from_utf8(found).ok().and_then(day_number));
            }
            at += if is_date { 10 } else { 1 };
        }
    }
}

/// "HH:MM", up to 24:00.
fn minutes_of(v: &Value) -> Option<i64> {
    let [a, b, b':', c, d] = v.as_str()?.as_bytes() else {
        return None;
    };
    if ![a, b, c, d].iter().all(|x| x.is_ascii_digit()) || *c > b'5' {
        return None;
    }
    let two = |x: &u8, y: &u8| i64::from(x - b'0') * 10 + i64::from(y - b'0');
    Some(two(a, b) * 60 + two(c, d)).filter(|total| *total <= DAY)
}

fn time_of(minutes: i64) -> Value {
    text(&format!("{:02}:{:02}", minutes / 60, minutes % 60))
}

/// A day's times, in order and never meeting.
fn times_of(v: &Value) -> Option<Vec<Time>> {
    let mut out: Vec<Time> = Vec::new();
    for t in v.as_array()? {
        t.as_object()?;
        let (start, end) = (
            minutes_of(t.get_ref("start"))?,
            minutes_of(t.get_ref("end"))?,
        );
        if start >= end || out.last().is_some_and(|last| start <= last.1) {
            return None;
        }
        out.push((start, end));
    }
    Some(out)
}

impl Repeating {
    fn times(&self, day: i64) -> &[Time] {
        // 1970-01-01 was a Thursday.
        let monday = self.from - (self.from + 3).rem_euclid(7);
        &self.days[(day - monday).rem_euclid(self.days.len() as i64) as usize]
    }

    /// Whether `next` goes on as this did, every day of it, so the two are one.
    fn goes_on_as(&self, next: &Repeating) -> bool {
        let repeats = next.from + (self.days.len() * next.days.len() / 7) as i64 - 1;
        let end = next.to.map_or(repeats, |to| to.min(repeats));
        (next.from..=end).all(|day| self.times(day) == next.times(day))
    }
}

impl Kept {
    /// The kept form, read whole or not at all: only what the rules write, and nothing else it says.
    fn read(v: &Value) -> Option<Kept> {
        v.as_object()?;
        v.get_ref("version").as_number()?;
        let given = v.get_ref("stretches").as_array()?;
        let mut stretches: Vec<Repeating> = Vec::new();
        for (i, s) in given.iter().enumerate() {
            s.as_object()?;
            let from = day_of(s.get_ref("from"))?;
            let is_next = stretches
                .last()
                .is_none_or(|last| last.to == Some(from - 1));
            let to = match s.get_ref("to") {
                Value::Null if i + 1 == given.len() => None,
                to if i + 1 < given.len() => Some(day_of(to).filter(|to| *to >= from)?),
                _ => return None,
            };
            let weeks = s.get_ref("weeks").as_array()?;
            if !is_next || weeks.is_empty() || weeks.len() > MOST_WEEKS {
                return None;
            }
            let mut days = Vec::new();
            for week in weeks {
                let week = week.as_array().filter(|week| week.len() == 7)?;
                for day in week {
                    days.push(times_of(day)?);
                }
            }
            stretches.push(Repeating { from, to, days });
        }
        let first = stretches.first()?.from;
        let mut days: Vec<(i64, Vec<Time>)> = Vec::new();
        for d in v.get_ref("days").as_array()? {
            d.as_object()?;
            let day = day_of(d.get_ref("date"))?;
            if day < first || days.last().is_some_and(|last| day <= last.0) {
                return None;
            }
            days.push((day, times_of(d.get_ref("times"))?));
        }
        let version = v.get("version");
        let kept = Kept {
            version,
            stretches,
            days,
        };
        kept.is_short().then_some(kept)
    }

    fn value(&self) -> Value {
        let times = |times: &Vec<Time>| {
            let one = |t: &Time| record(vec![("start", time_of(t.0)), ("end", time_of(t.1))]);
            list(times.iter().map(one).collect())
        };
        let stretch = |s: &Repeating| {
            let week = |week: &[Vec<Time>]| list(week.iter().map(times).collect());
            record(vec![
                ("from", date_of(s.from)),
                ("to", s.to.map_or(Value::Null, date_of)),
                ("weeks", list(s.days.chunks(7).map(week).collect())),
            ])
        };
        let day =
            |d: &(i64, Vec<Time>)| record(vec![("date", date_of(d.0)), ("times", times(&d.1))]);
        record(vec![
            ("version", self.version.clone()),
            (
                "stretches",
                list(self.stretches.iter().map(stretch).collect()),
            ),
            ("days", list(self.days.iter().map(day).collect())),
        ])
    }

    fn is_short(&self) -> bool {
        stringify(&self.value()).is_some_and(|json| json.len() <= LONGEST)
    }

    /// The day the first stretch begins on.
    fn from(&self) -> i64 {
        self.stretches.first().map_or(0, |s| s.from)
    }

    /// Opened out for the days from one to another, on the wall. A day before the first kept has none.
    fn opened(&self, from: i64, to: i64, out: &mut Vec<OnWall>) {
        let singles: HashMap<i64, &Vec<Time>> = self.days.iter().map(|d| (d.0, &d.1)).collect();
        for day in from..=to {
            let stretch = self.stretches.iter().rfind(|s| s.from <= day);
            let times = match singles.get(&day) {
                Some(times) => times.as_slice(),
                None => stretch.map(|s| s.times(day)).unwrap_or_default(),
            };
            out.extend(times.iter().map(|t| (day * DAY + t.0, day * DAY + t.1)));
        }
    }

    /// What was kept until the day `made` begins, and `made` from there on; `made` alone where the two
    /// would be too long to keep.
    fn put_on(kept: Option<&Kept>, made: Kept) -> Kept {
        let from = made.from();
        let Some(kept) = kept.filter(|kept| kept.from() < from) else {
            return made;
        };
        let mut stretches = kept.stretches.clone();
        stretches.retain(|s| s.from < from);
        let mut rest = made.stretches.iter().cloned();
        if let (Some(last), Some(first)) = (stretches.last_mut(), rest.next()) {
            if last.goes_on_as(&first) {
                last.to = first.to;
            } else {
                last.to = Some(from - 1);
                stretches.push(first);
            }
        }
        stretches.extend(rest);
        let mut days = kept.days.clone();
        days.retain(|d| d.0 < from);
        days.extend(made.days.iter().cloned());
        let version = made.version.clone();
        let out = Kept {
            version,
            stretches,
            days,
        };
        if out.is_short() { out } else { made }
    }

    fn says_the_same(&self, other: &Kept) -> bool {
        self.stretches == other.stretches && self.days == other.days
    }
}

/// A time as a record holds it (09:30, or Salesforce's 09:30:00.000Z); none for one blank or that isn't one.
fn clock_of(v: &Value) -> Option<i64> {
    crate::cover::wall_clock(v).ok()?;
    minutes_of(&text(v.as_str()?.get(..5)?))
}

/// Whether a change gave this field another value: a step may hold fields it leaves as they were.
fn alters(entry: &Value, field: &str) -> bool {
    let side = |side: &str| entry.get_ref(side).get(field);
    !side("before").same(&side("after"))
}

/// A day, with the days another time zone may move it to.
fn around(day: i64) -> Days {
    (day - 2, day + 2)
}

/// The days of these ranges, each day once: in order, those that meet as one.
fn each_day_once(mut days: Vec<Days>) -> Vec<Days> {
    days.sort_unstable();
    days.dedup_by(|next, last| {
        let meets = next.0 <= last.1 + 1;
        if meets {
            last.1 = last.1.max(next.1);
        }
        meets
    });
    days
}

/// Whether someone's job is there on a date (R5).
fn is_active_on(teacher: &Value, date: &Value) -> bool {
    let (last, first) = (
        teacher.get_ref("Inactive_From__c"),
        teacher.get_ref("First_Day__c"),
    );
    teacher.get_ref("Active__c").truthy()
        && !(last.truthy() && last.le(date))
        && !(first.truthy() && first.gt(date))
}

impl<H: Host> Door<H> {
    // ---------- two time zones ----------

    /// The time zone of a location, when the host knows it.
    fn zone_at(&self, place: &Value) -> Option<String> {
        let center = self.find("centers", place)?;
        let zone = center
            .get_ref("Time_Zone__c")
            .as_str()
            .filter(|z| !z.is_empty())?;
        self.host.local(self.time, zone)?;
        Some(zone.to_string())
    }

    /// The day it is somewhere at an instant.
    fn day_in(&self, zone: Option<&str>, at: f64) -> Option<i64> {
        day_number(&self.host.local(at, zone.unwrap_or("UTC"))?.date)
    }

    /// The clock on the wall in `zone` at an instant, both in minutes from 1970.
    fn wall_at(&self, at: i64, zone: &str) -> Option<i64> {
        let local = self.host.local(at as f64 * 60_000.0, zone)?;
        let (time, half) = local.time.split_once(|c: char| c.is_whitespace())?;
        let (hour, minute) = time.split_once(':')?;
        let (hour, minute): (i64, i64) = (hour.parse().ok()?, minute.parse().ok()?);
        let afternoon = if half.eq_ignore_ascii_case("PM") {
            720
        } else {
            0
        };
        Some(day_number(&local.date)? * DAY + hour % 12 * 60 + minute + afternoon)
    }

    /// A time on the wall in one zone, on the wall in another. One the clocks skip is the time they show then.
    fn on_other_wall(&self, wall: i64, from: &str, to: &str) -> Option<i64> {
        let near = wall - (self.wall_at(wall, from)? - wall);
        self.wall_at(wall - (self.wall_at(near, from)? - near), to)
    }

    // ---------- the mark ----------

    /// The day a job was joined, where it is; none when its row doesn't say.
    pub(crate) fn joined_day(&self, row: &Value) -> Option<i64> {
        let at = moment_of(row.get_ref("At"))?;
        let zone = self.zone_at(&self.place_of_job(row.get_ref("Job")));
        self.day_in(zone.as_deref(), at)
    }

    fn day_at(&self, place: &Value) -> Option<i64> {
        self.day_in(self.zone_at(place).as_deref(), self.time)
    }

    /// The day from which a job's times are to be worked out, again or at all; none when what is kept stands.
    fn redo_from(&self, row: &Value) -> Option<i64> {
        let joined_on = self.joined_day(row)?;
        let Some(kept) = Kept::read(row.get_ref("Taken")) else {
            return Some(joined_on);
        };
        let marked = match row.get_ref("Redo") {
            Value::Undefined => None,
            day => Some(day_of(day).unwrap_or(joined_on)),
        };
        let is_older = kept.version.as_number() != Some(f64::from(TAKEN_VERSION));
        let today = is_older
            .then(|| self.day_at(&self.place_of_job(row.get_ref("Job"))))
            .flatten();
        let first = [marked, today].into_iter().flatten().min()?;
        Some(first.max(joined_on))
    }

    /// The teachers whose own plan a record of one person is, before the change and after it.
    fn teachers_of(&self, entry: &Value) -> Vec<Value> {
        let named = |side: &str| entry.get_ref(side).get("Teacher__c");
        let mut whose = vec![named("before"), named("after")];
        if let Ok((_, name)) = Self::object_of(entry) {
            let there = self.find(name, entry.get_ref("id")).unwrap_or_default();
            whose.push(there.get("Teacher__c"));
        }
        whose.retain(is_id);
        whose
    }

    /// What `work` answers over the records and rows as they were before the change under way.
    fn before<T>(&mut self, work: impl FnOnce(&Self) -> T) -> T {
        let Some((mut lists, mut joined)) = self.was.take() else {
            return work(self);
        };
        std::mem::swap(&mut self.kept.records, &mut lists);
        std::mem::swap(&mut self.joined, &mut joined);
        let out = work(self);
        std::mem::swap(&mut self.kept.records, &mut lists);
        std::mem::swap(&mut self.joined, &mut joined);
        self.was = Some((lists, joined));
        out
    }

    /// Every day from one on that what is told of someone may differ on, a few weeks at a time: the days
    /// named, and from each day their weeks begin, until weeks of any two cycles have met and the clocks
    /// have changed both ways. After that they repeat.
    pub(crate) fn days_of(&mut self, person: &Value, from: Option<i64>) -> Vec<Days> {
        let Some(from) = from else {
            return vec![];
        };
        let rows = |door: &Self| door.job_rows().unwrap_or_default().to_vec();
        let mut theirs = rows(self);
        theirs.extend(self.before(rows));
        theirs.retain(|r| r.get_ref("Person").same(person));
        let (mut begin, mut named) = (vec![from], vec![]);
        for kept in theirs.iter().filter_map(|r| Kept::read(r.get_ref("Taken"))) {
            begin.extend(kept.stretches.iter().map(|s| s.from));
            named.extend(kept.days.iter().map(|d| d.0));
        }
        let absences = self.kept.records.get("absences").iter();
        let own = absences.filter(|a| {
            let whose = a.get_ref("Teacher__c");
            theirs.iter().any(|r| r.get_ref("Job").same(whose))
        });
        named.extend(own.filter_map(|a| day_of(a.get_ref("Date__c"))));
        for days in [&mut begin, &mut named] {
            days.retain(|day| *day >= from);
            days.sort_unstable();
            days.dedup();
        }
        let weeks = |day: i64| (0..15).map(move |i| (day + 28 * i - 2, day + 28 * i + 25));
        let named = named.into_iter().map(around);
        begin.into_iter().flat_map(weeks).chain(named).collect()
    }

    /// The other departments of these people told now, each only where what it is told isn't what it was
    /// before the change under way (DATA-79). The department of the change is told too where its own time
    /// zone moved, since its list moved with its clock.
    pub(crate) fn tell_others(&mut self, may_differ: &[(Value, Vec<Days>)], place: &Value) {
        if may_differ.is_empty() {
            return;
        }
        let rows = |door: &Self| door.job_rows().unwrap_or_default().to_vec();
        let (had, mut after) = (self.before(rows), rows(self));
        let rows = after.clone();
        let is_theirs = |r: &Value| {
            may_differ
                .iter()
                .any(|(person, _)| person.same(r.get_ref("Person")))
        };
        let busy = self.busy(&rows, is_theirs);
        let was_busy = self.before(|door| door.busy(&had, is_theirs));
        let now = text(&self.now().unwrap_or_default());
        for r in &mut after {
            let theirs = may_differ
                .iter()
                .filter(|(person, _)| person.same(r.get_ref("Person")));
            let days = each_day_once(theirs.flat_map(|(_, days)| days).copied().collect());
            if days.is_empty() {
                continue;
            }
            let at = self.place_of_job(r.get_ref("Job"));
            if at.same(place) && self.zone_at(&at) == self.before(|door| door.zone_at(&at)) {
                continue;
            }
            let differs = days.into_iter().any(|(from, to)| {
                self.on_wall_at(&rows, &busy, r, from, to)
                    != self.before(|door| door.on_wall_at(&had, &was_busy, r, from, to))
            });
            if differs {
                *r = r.with("Told", now.clone());
            }
        }
        if !after.is_empty() {
            self.joined = Some(list(after));
        }
    }

    /// In the same save as a change: which jobs here are to be worked out again and from which day, and which
    /// people's other departments are told something else now.
    pub(crate) fn mark_taken(&mut self, touched: &Value) {
        let Some(rows) = self.job_rows().filter(|rows| !rows.is_empty()) else {
            return;
        };
        let rows = rows.to_vec();
        let here: Vec<&Value> = rows
            .iter()
            .filter(|r| self.place_of_job(r.get_ref("Job")).same(&self.here))
            .collect();
        let Some(today) = self.day_at(&self.here).filter(|_| !here.is_empty()) else {
            return;
        };
        let mut redo: HashMap<String, i64> = HashMap::new();
        let mut may_differ: MayDiffer = Vec::new();
        for e in touched.as_array().unwrap_or_default() {
            let o = e.get_ref("o").to_text();
            if MOVES_NOBODY.contains(&o.as_str()) {
                continue;
            }
            let is_plan = PLANS.contains(&o.as_str());
            let whose = match o.as_str() {
                "Kvell_Absence__c" => self.teachers_of(e),
                "Kvell_Teacher__c" => vec![e.get("id")],
                _ if is_plan => self.teachers_of(e),
                _ => vec![],
            };
            let theirs: Vec<&&Value> = here
                .iter()
                .filter(|r| whose.is_empty() || whose.iter().any(|id| id.same(r.get_ref("Job"))))
                .collect();
            let mut dates = Vec::new();
            dates_in(e.get_ref("before"), &mut dates);
            dates_in(e.get_ref("after"), &mut dates);
            let there = Self::object_of(e).ok();
            let there = there.and_then(|(_, name)| self.find(name, e.get_ref("id")));
            let own_day = there.and_then(|r| day_of(r.get_ref("Date__c")));
            for r in &theirs {
                let days: Vec<Days> = match o.as_str() {
                    "Kvell_Absence__c" => {
                        let days = dates.iter().copied().chain(own_day);
                        days.map(around).collect()
                    }
                    "Kvell_Teacher__c"
                        if ["Active__c", "Inactive_From__c", "First_Day__c"]
                            .iter()
                            .any(|f| alters(e, f)) =>
                    {
                        let absences = self.kept.records.get("absences").iter();
                        let own =
                            absences.filter(|a| a.get_ref("Teacher__c").same(r.get_ref("Job")));
                        own.filter_map(|a| day_of(a.get_ref("Date__c")))
                            .map(around)
                            .collect()
                    }
                    "Kvell_Center__c" if alters(e, "Time_Zone__c") => {
                        self.days_of(r.get_ref("Person"), self.joined_day(r))
                    }
                    _ => vec![],
                };
                if !days.is_empty() {
                    may_differ.push((r.get("Person"), days));
                }
            }
            let is_details_alone = o == "Kvell_Teacher__c" && {
                let sides = [e.get_ref("before"), e.get_ref("after")];
                let mut fields = sides
                    .iter()
                    .filter_map(|side| side.as_object())
                    .flat_map(Object::entries);
                fields.all(|(field, _)| DETAILS.iter().any(|(detail, _)| field == *detail))
            };
            if o == "Kvell_Absence__c" || is_details_alone {
                continue;
            }
            if OF_ONE_DAY.contains(&o.as_str()) {
                dates.extend(own_day);
            } else {
                dates.push(today);
            }
            let first = dates.into_iter().min().unwrap_or(today);
            for r in theirs {
                let day = redo.entry(r.get_ref("Job").to_text()).or_insert(first);
                *day = first.min(*day);
            }
        }
        let after = rows.iter().map(|r| {
            if here
                .iter()
                .any(|own| own.get_ref("Job").same(r.get_ref("Job")))
            {
                let first = redo.get(&r.get_ref("Job").to_text());
                let Some(first) = first.filter(|_| !r.get_ref("Taken").is_undefined()) else {
                    return r.clone();
                };
                return match r.get_ref("Redo") {
                    Value::Undefined => r.with("Redo", date_of(*first)),
                    day => match day_of(day) {
                        Some(day) => r.with("Redo", date_of(day.min(*first))),
                        None => r.clone(),
                    },
                };
            }
            r.clone()
        });
        let after = list(after.collect());
        self.joined = Some(after);
        self.tell_others(&may_differ, &self.here.clone());
    }

    // ---------- what the other departments are told ----------

    /// When what this job's department is told of its person last changed (ms).
    fn told_at(rows: &[Value], own: &Value) -> f64 {
        let theirs = rows
            .iter()
            .filter(|r| r.get_ref("Person").same(own.get_ref("Person")));
        let mut at = theirs.filter_map(|r| moment_of(r.get_ref("At")));
        let first = moment_of(own.get_ref("Told")).unwrap_or(0.0);
        at.by_ref().fold(first, f64::max)
    }

    /// When what this location is told last changed, if it did since.
    pub(crate) fn told_since(&self, place: &Value, since: &Value) -> Option<Value> {
        let rows = self.job_rows()?;
        let own = rows
            .iter()
            .filter(|r| self.place_of_job(r.get_ref("Job")).same(place));
        let at = own.map(|r| Self::told_at(rows, r)).fold(0.0, f64::max);
        let at = text(&crate::time::iso(at)?);
        at.gt(since).then_some(at)
    }

    /// Refused when a change plans someone whose times elsewhere changed since it was worked out, in the same
    /// words whatever changed.
    pub(crate) fn not_told_since(&self, touched: &Value, seen: f64) -> Step<()> {
        let Some(rows) = self.job_rows().filter(|rows| !rows.is_empty()) else {
            return Ok(());
        };
        for e in touched.as_array().unwrap_or_default() {
            let is_plan = PLANS.iter().any(|o| e.get_ref("o").is(o));
            if !is_plan || e.get_ref("op").is("delete") {
                continue;
            }
            for id in self.teachers_of(e) {
                let own = rows.iter().find(|r| r.get_ref("Job").same(&id));
                // Only the person receiving the assignment needs fresh availability.
                // A removal or moving work away must still be possible.
                let assigned = self
                    .find(Self::object_of(e)?.1, e.get_ref("id"))
                    .is_some_and(|row| row.get_ref("Teacher__c").same(&id));
                let waiting = assigned
                    && own.is_some_and(|own| {
                        rows.iter().any(|r| {
                            !r.get_ref("Job").same(&id)
                                && r.get_ref("Person").same(own.get_ref("Person"))
                                && self.redo_from(r).is_some()
                        })
                    });
                if waiting || own.is_some_and(|own| Self::told_at(rows, own) > seen) {
                    let name = self.name_of("teachers", &id);
                    return changed(format!(
                        "The times {name} can be here changed since you opened it. {NOTHING}"
                    ));
                }
            }
        }
        Ok(())
    }

    /// What each job of these people says of when they are taken, by its teacher, the absences gone
    /// through once.
    fn busy(&self, rows: &[Value], is_asked: impl Fn(&Value) -> bool) -> HashMap<String, Busy> {
        let mut out: HashMap<String, Busy> = HashMap::new();
        let mut teachers: HashMap<String, Value> = HashMap::new();
        for r in rows.iter().filter(|r| is_asked(r)) {
            let job = r.get_ref("Job").to_text();
            let teacher = self.find("teachers", r.get_ref("Job")).unwrap_or_default();
            teachers.insert(job.clone(), teacher);
            let kept = Kept::read(r.get_ref("Taken"));
            out.insert(job, Busy { kept, away: vec![] });
        }
        for a in self.kept.records.get("absences") {
            let Some(job) = a.get_ref("Teacher__c").as_str() else {
                continue;
            };
            let (Some(busy), Some(teacher)) = (out.get_mut(job), teachers.get(job)) else {
                continue;
            };
            let Some(day) = day_of(a.get_ref("Date__c")) else {
                continue;
            };
            if is_active_on(teacher, a.get_ref("Date__c")) {
                let start = clock_of(a.get_ref("Start_Time__c"));
                let end = clock_of(a.get_ref("End_Time__c"));
                busy.away.push((day, (start, end)));
            }
        }
        out
    }

    /// When someone can't be at this job, for work or time out at their others, as one list, in this
    /// location's own time.
    fn on_wall_at(
        &self,
        rows: &[Value],
        busy: &HashMap<String, Busy>,
        own: &Value,
        from: i64,
        to: i64,
    ) -> Vec<OnWall> {
        let zone = self.zone_at(&self.place_of_job(own.get_ref("Job")));
        let mut all: Vec<OnWall> = Vec::new();
        for other in rows {
            if !other.get_ref("Person").same(own.get_ref("Person"))
                || other.get_ref("Job").same(own.get_ref("Job"))
            {
                continue;
            }
            let at = (moment_of(own.get_ref("At")), moment_of(other.get_ref("At")));
            let (Some(one), Some(two)) = at else {
                continue;
            };
            let Some(joined_on) = self.day_in(zone.as_deref(), one.max(two)) else {
                continue;
            };
            let first = from.max(joined_on);
            if first > to {
                continue;
            }
            let there = self.zone_at(&self.place_of_job(other.get_ref("Job")));
            let zones = zone
                .as_deref()
                .zip(there.as_deref())
                .filter(|(here, there)| here != there);
            let more = if zones.is_some() { 2 } else { 0 };
            let Some(said) = busy.get(&other.get_ref("Job").to_text()) else {
                continue;
            };
            let mut opened: Vec<OnWall> = Vec::new();
            if let Some(kept) = &said.kept {
                kept.opened(first - more, to + more, &mut opened);
            }
            // Time out without a start or an end runs from or to midnight here, so that no odd hour says
            // how far off the other zone is.
            let sides = |(start, end): OnWall| (Some(start), Some(end));
            let mut times: Vec<(Option<i64>, Option<i64>)> =
                opened.into_iter().map(sides).collect();
            for &(day, clock) in &said.away {
                let is_time = clock.0.unwrap_or(0) < clock.1.unwrap_or(DAY);
                let is_whole = clock == (None, None);
                let day_is_in = |more: i64| day >= first - more && day <= to + more;
                if is_whole && day_is_in(0) {
                    all.push((day * DAY, (day + 1) * DAY)); // a whole day is the whole day
                } else if !is_whole && day_is_in(more) && is_time {
                    let at = |minutes: i64| day * DAY + minutes;
                    times.push((clock.0.map(at), clock.1.map(at)));
                }
            }
            for (start, end) in times {
                let here = |wall: i64| {
                    let there =
                        zones.and_then(|(here, there)| self.on_other_wall(wall, there, here));
                    there.unwrap_or(wall)
                };
                let (start, end) = match (start.map(here), end.map(here)) {
                    (Some(start), Some(end)) => (start, end),
                    (Some(start), None) => (start, (start.div_euclid(DAY) + 1) * DAY),
                    (None, Some(end)) => ((end - 1).div_euclid(DAY) * DAY, end),
                    (None, None) => continue,
                };
                for day in start.div_euclid(DAY)..=(end - 1).div_euclid(DAY) {
                    let (s, e) = (start.max(day * DAY), end.min((day + 1) * DAY));
                    if s < e && day >= first && day <= to {
                        all.push((s, e));
                    }
                }
            }
        }
        all.sort_by_key(|s| s.0);
        let mut out: Vec<OnWall> = Vec::new();
        for (start, end) in all {
            match out.last_mut() {
                // Joined where they meet, within a day.
                Some(last)
                    if start <= last.1 && start.div_euclid(DAY) == last.0.div_euclid(DAY) =>
                {
                    last.1 = last.1.max(end);
                }
                _ => out.push((start, end)),
            }
        }
        out
    }

    /// The same as it is told: `{ teacherId, date, start, end }`, each with its day.
    fn not_here_at(
        &self,
        rows: &[Value],
        busy: &HashMap<String, Busy>,
        own: &Value,
        from: i64,
        to: i64,
    ) -> Vec<(i64, Value)> {
        let told = |(start, end): OnWall| {
            let day = start.div_euclid(DAY);
            let one = record(vec![
                ("teacherId", own.get("Job")),
                ("date", date_of(day)),
                ("start", time_of(start - day * DAY)),
                ("end", time_of(end - day * DAY)),
            ]);
            (day, one)
        };
        let times = self.on_wall_at(rows, busy, own, from, to);
        times.into_iter().map(told).collect()
    }

    /// What a load adds for this location's own people with several jobs, each only when there is any: when
    /// they can't be here (`notHere`), whose times may have changed, for someone who opens all their
    /// departments (`mayHaveChanged`), and what working out their times here again needs (`redo`).
    pub(crate) fn several_jobs_at(
        &self,
        place: &Value,
        dates: [&Value; 3],
    ) -> Vec<(&'static str, Value)> {
        let rows = self.job_rows().unwrap_or_default();
        let [from, to, first_day] = dates.map(day_of);
        let (Some(from), Some(to), false) = (from, to, rows.is_empty()) else {
            return vec![];
        };
        let (mut not_here, mut changed, mut redo) = (vec![], vec![], vec![]);
        let at_place = |r: &&Value| self.place_of_job(r.get_ref("Job")).same(place);
        let here: Vec<&Value> = rows.iter().filter(at_place).collect();
        let busy = self.busy(rows, |r| {
            here.iter()
                .any(|own| own.get_ref("Person").same(r.get_ref("Person")))
        });
        for own in here.iter().copied() {
            let job = own.get_ref("Job");
            let mut days = self.not_here_at(rows, &busy, own, from, to);
            if let Some(first) = first_day {
                let month = self.not_here_at(rows, &busy, own, first, first + FIRST_DAY_COVERS);
                days.extend(month.into_iter().filter(|d| d.0 < from || d.0 > to));
            }
            not_here.extend(days.into_iter().map(|d| d.1));
            let theirs = || {
                rows.iter()
                    .filter(|r| r.get_ref("Person").same(own.get_ref("Person")))
            };
            let is_other_marked =
                theirs().any(|r| !r.get_ref("Job").same(job) && self.redo_from(r).is_some());
            let jobs: Vec<Value> = theirs().map(|r| r.get("Job")).collect();
            if is_other_marked && self.opens_all(&jobs) {
                changed.push(job.clone());
            }
            if let Some(day) = self.redo_from(own) {
                redo.push((job.clone(), date_of(day)));
            }
        }
        let mut out = vec![];
        if !not_here.is_empty() {
            out.push(("notHere", list(not_here)));
        }
        if !changed.is_empty() {
            out.push(("mayHaveChanged", list(changed)));
        }
        if !redo.is_empty() {
            let since = |name: &str| {
                let is_asked = |r: &&Value| {
                    redo.iter().any(|(job, from)| {
                        job.same(r.get_ref("Teacher__c")) && r.get_ref("Date__c").ge(from)
                    })
                };
                let rows = self.kept.records.get(name).iter();
                list(rows.filter(is_asked).cloned().collect())
            };
            let (covers, day_changes) = (since("covers"), since("dayChanges"));
            let jobs = redo.iter().map(|(job, from)| {
                record(vec![("teacherId", job.clone()), ("from", from.clone())])
            });
            out.push((
                "redo",
                record(vec![
                    ("jobs", list(jobs.collect())),
                    ("covers", covers),
                    ("dayChanges", day_changes),
                ]),
            ));
        }
        out
    }

    // ---------- the times worked out ----------

    /// { taken, seen, location }: the times of jobs marked here, worked out by a browser from a load read at
    /// `seen`, kept from the day each was asked from; refused, all of them, when anything here changed since.
    pub(crate) fn keep_taken(&mut self, change: &Value, seen: f64) -> Step<Value> {
        self.arrive(&change.get("location"), NOTHING)?;
        let read = text(&crate::time::iso(seen).unwrap_or_default());
        let last = self
            .history
            .iter()
            .rfind(|e| e.get("location").same(&self.here));
        if last.is_some_and(|e| e.get("at").gt(&read)) {
            return refused(NOT_KEPT);
        }
        let mut rows = self.job_rows().unwrap_or_default().to_vec();
        let given = change.get("taken");
        let given = given.as_array().unwrap_or_default();
        let mut made: Vec<(usize, Kept)> = Vec::new();
        for t in given {
            let at = rows.iter().position(|r| {
                t.as_object().is_some()
                    && r.get_ref("Job").same(t.get_ref("teacherId"))
                    && self.place_of_job(r.get_ref("Job")).same(&self.here)
            });
            let (Some(at), Some(kept)) = (at, Kept::read(t)) else {
                return refused(NOT_KEPT);
            };
            let is_asked = kept.version.same(&number(f64::from(TAKEN_VERSION)))
                && self.redo_from(&rows[at]) == Some(kept.from())
                && made.iter().all(|(other, _)| *other != at);
            if !is_asked {
                return refused(NOT_KEPT);
            }
            made.push((at, kept));
        }
        if made.is_empty() {
            return refused(NOT_KEPT);
        }
        let mut news = Vec::new(); // people, and the first day what is kept of them differs on
        for (at, made) in made {
            let had = Kept::read(rows[at].get_ref("Taken"));
            let from = made.from();
            let kept = Kept::put_on(had.as_ref(), made);
            if !had.as_ref().is_some_and(|had| had.says_the_same(&kept)) {
                let before = had.filter(|_| kept.from() == from);
                let from = before.map_or(from, |had| had.from().min(from));
                news.push((rows[at].get("Person"), from));
            }
            let mut own = rows[at].as_object().cloned().unwrap_or_default();
            own.remove("Redo");
            own.set("Taken", kept.value());
            rows[at] = crate::change::obj(own);
        }
        self.joined = Some(list(rows));
        let mut may_differ: MayDiffer = Vec::new();
        for (person, from) in news {
            let days = self.days_of(&person, Some(from));
            may_differ.push((person, days));
        }
        self.tell_others(&may_differ, &self.here.clone());
        Ok(record(vec![("ok", true.into())]))
    }
}
