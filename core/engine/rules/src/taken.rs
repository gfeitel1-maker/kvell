//! When a person is taken by a center's own plan (R62), and the form of it that is kept (R63), for a person
//! in two plans at once: each is told only when they can't be here (R61), and works out from its own
//! records alone what the other is told.
//!
//! Nothing here reads when they can't be here or time out: so two plans never wait on each other's answer,
//! and an absence recorded or removed never makes what is kept wrong.

use std::collections::BTreeMap;

use crate::dates::{add_days, check_time_pair, day_number, to_time, weekday_of};
use crate::order::TextOrder;
use crate::plan::{CenterRecords, locate_teacher, placed_stretches, prepare_day};
use crate::records::{Activity, Block, Recurrence, Turns, cycle_weeks, items, week_mark_turns};
use crate::value::{Value, list, record};
use crate::{Answer, Thrown};

/// The version of what these questions answer, which each kept form carries: one made by an older version is
/// worked out again. Raised by hand when the answers change; tests/taken/answers.json holds what each version
/// answered for the made-up centers of tests/taken_random.rs, so a change to any of those answers that doesn't
/// raise it fails a test. A kind of record those centers don't have is not watched: add it to them.
pub const TAKEN_VERSION: i32 = 1;

/// The questions this module answers (crate::ask). They have cases and random centers of their own
/// (tests/taken.rs, tests/taken_random.rs, and core/engine/wasm/taken.test.mjs for the build every part
/// ships), apart from `QUESTIONS`.
pub const TAKEN_QUESTIONS: [&str; 3] = ["takenOn", "takenFrom", "takenBetween"];

/// A day's stretches, in minutes, in order, joined where they meet.
type Times = Vec<(i32, i32)>;

/// The last date written with four digits of year: nothing is worked out past it.
const LAST_DAY: i64 = 2_932_896;

fn none() -> Value {
    list(Vec::new())
}

fn date_of(day: i64) -> Answer<Value> {
    add_days(&"1970-01-01".into(), day).map(Value::from)
}

fn day_of(date: &Value) -> Answer<i64> {
    // The words of the refusal are the rules' own ("Not a date: soon").
    weekday_of(date)?;
    day_number(&date.to_text()).ok_or_else(unreadable)
}

fn unreadable() -> Thrown {
    Thrown::type_error("kept times that can't be read")
}

fn times_value(times: &Times) -> Value {
    let stretch = |&(from, to): &(i32, i32)| {
        record(vec![
            ("start", Value::from(to_time(from))),
            ("end", Value::from(to_time(to))),
        ])
    };
    list(times.iter().map(stretch).collect())
}

/// R62: when each of `teacher_ids` is taken on a date, in the order asked: `[{ teacherId, times: [{ start, end
/// }] }]`. Someone who isn't on the list is never taken.
pub fn taken_on(
    data: &Value,
    teacher_ids: &Value,
    date: &Value,
    order: &dyn TextOrder,
) -> Answer<Value> {
    let ids = items(teacher_ids)?;
    let records = CenterRecords::read(&planned_only(data)?)?;
    let taken = times_on(&records, ids, date, order)?;
    let one = |(id, times): (&Value, &Times)| {
        record(vec![
            ("teacherId", id.clone()),
            ("times", times_value(times)),
        ])
    };
    Ok(list(ids.iter().zip(&taken).map(one).collect()))
}

/// R62, for records `planned_only`: from the first minute the day's
/// plan places them to the last, joined where they meet, so a break inside a shift is part of it.
fn times_on(
    records: &CenterRecords,
    ids: &[Value],
    date: &Value,
    order: &dyn TextOrder,
) -> Answer<Vec<Times>> {
    let mut ctx = prepare_day(records, date, order)?;
    let mut out = Vec::with_capacity(ids.len());
    for id in ids {
        out.push(match ctx.teachers.iter().position(|t| t.id.same(id)) {
            Some(t) => placed_stretches(&locate_teacher(&mut ctx, t)?),
            None => Vec::new(),
        });
    }
    Ok(out)
}

/// R63: what is kept of when each of `teacher_ids` is taken, from a date on, for good: `[{ teacherId, version,
/// stretches: [{ from, to, weeks }], days: [{ date, times }] }]`.
/// - `stretches`, one after the other from the date asked, the last with no end (`to` null): in each, `weeks`
///   repeat, the first being the week (Monday to Sunday) its `from` is in. A week is seven days, a day its times.
/// - `days`: the single days that differ from their stretch, in order.
pub fn taken_from(
    data: &Value,
    teacher_ids: &Value,
    from: &Value,
    order: &dyn TextOrder,
) -> Answer<Value> {
    let first = day_of(from)?;
    let mut out = Vec::new();
    for id in items(teacher_ids)? {
        out.push(Kept::work_out(data, id, first, order)?.value(id)?);
    }
    Ok(list(out))
}

/// The records without time out, the times people can't be here, and the rooms marked fine (which move nobody).
fn planned_only(data: &Value) -> Answer<Value> {
    if data.is_nullish() {
        return Err(Thrown::type_error("records that are missing"));
    }
    Ok(["absences", "notHere", "overrides"]
        .into_iter()
        .fold(data.clone(), |data, key| data.with(key, none())))
}

/// The records one person's days are worked out from: the center's own, and only theirs of the rest (nobody
/// else's change where they are), so each of the many days planned reads little. A record that is missing
/// stays, to be refused as the rules refuse it.
fn only_theirs(data: &Value, id: &Value) -> Answer<Value> {
    let mut own = planned_only(data)?;
    for (key, whose) in [
        ("teachers", "id"),
        ("usualBlocks", "teacherId"),
        ("meetings", "teacherId"),
        ("covers", "teacherId"),
        ("dayChanges", "teacherId"),
    ] {
        if let Some(all) = data.get_ref(key).as_array() {
            let theirs = |r: &&Value| r.is_nullish() || r.get_ref(whose).same(id);
            own = own.with(key, list(all.iter().filter(theirs).cloned().collect()));
        }
    }
    Ok(own)
}

/// Every date one of these records turns on (`Turns`).
fn turns_of(own: &Value) -> Answer<Turns> {
    let mut turns = Turns::default();
    let center = own.get("center");
    let each = |of: &Value, key: &str| -> Vec<Value> {
        of.get_ref(key)
            .as_array()
            .map(<[Value]>::to_vec)
            .unwrap_or_default()
    };
    for t in each(own, "teachers") {
        Activity::read(&t).turns(&mut turns);
    }
    for b in each(own, "usualBlocks") {
        Block::read(&b).turns(&mut turns);
    }
    for m in each(own, "meetings") {
        Block::meeting(&m).turns(&mut turns);
    }
    for r in each(own, "covers").iter().chain(&each(own, "dayChanges")) {
        turns.single(r.get_ref("date"));
    }
    // A program's days aren't here: a program takes someone only by a cover, which is a day of its own.
    for d in each(&center, "specialDays") {
        Recurrence::read(&d).turns(&mut turns);
    }
    week_mark_turns(&center, &mut turns)?;
    Ok(turns)
}

/// Weeks that repeat, from a day on.
struct Repeating {
    from: i64,
    /// The Monday the first of `days` is.
    monday: i64,
    /// Each day of the weeks repeating; None where no day of the stretch falls there.
    days: Vec<Option<Times>>,
}

impl Repeating {
    fn at(&self, day: i64) -> usize {
        (day - self.monday).rem_euclid(self.days.len() as i64) as usize
    }

    fn times(&self, day: i64) -> &[(i32, i32)] {
        self.days[self.at(day)].as_deref().unwrap_or_default()
    }

    /// Whether days worked out later fit these weeks, so the same weeks go on repeating.
    fn fits(&self, sample: &[(i64, Times)]) -> bool {
        sample.iter().all(|(day, times)| {
            self.days[self.at(*day)]
                .as_ref()
                .is_none_or(|held| held == times)
        })
    }

    fn take(&mut self, sample: Vec<(i64, Times)>) {
        for (day, times) in sample {
            let at = self.at(day);
            self.days[at] = Some(times);
        }
    }

    /// The fewest weeks that say the same.
    fn shorten(&mut self) {
        let all = self.days.len();
        for fewer in (7..all).step_by(7).filter(|n| all.is_multiple_of(*n)) {
            let mut days: Vec<Option<Times>> = vec![None; fewer];
            let same = self.days.iter().enumerate().all(|(i, held)| {
                let Some(times) = held else { return true };
                days[i % fewer].get_or_insert_with(|| times.clone()) == times
            });
            if same {
                self.days = days;
                return;
            }
        }
    }
}

/// When one person is taken, from a day on.
struct Kept {
    stretches: Vec<Repeating>,
    days: BTreeMap<i64, Times>,
}

impl Kept {
    /// Between two dates something begins or ends on, a day depends only on its weekday and its week of the
    /// cycle, but for the single days (`Turns`). So one of each is planned there, whatever the dates are.
    fn work_out(data: &Value, id: &Value, first: i64, order: &dyn TextOrder) -> Answer<Kept> {
        let own = only_theirs(data, id)?;
        let records = CenterRecords::read(&own)?;
        let turns = turns_of(&own)?;
        let period = 7 * i64::from(cycle_weeks(&own.get("center")));
        let plan = |day: i64| -> Answer<Times> {
            let ids = std::slice::from_ref(id);
            Ok(times_on(&records, ids, &date_of(day)?, order)?.remove(0))
        };
        let mut starts = vec![first];
        starts.extend(turns.starts.range(first + 1..=LAST_DAY));
        let mut stretches: Vec<Repeating> = Vec::new();
        for (i, &start) in starts.iter().enumerate() {
            let end = starts.get(i + 1).map_or(LAST_DAY, |next| next - 1);
            let mut sample = Vec::new();
            for day in start..=end.min(start + period - 1) {
                let mut alike = (day..=end).step_by(period as usize);
                if let Some(day) = alike.find(|d| !turns.days.contains(d)) {
                    sample.push((day, plan(day)?));
                }
            }
            match stretches.last_mut() {
                Some(last) if last.fits(&sample) => last.take(sample),
                _ => {
                    let mut new = Repeating {
                        from: start,
                        // 1970-01-01 was a Thursday.
                        monday: start - (start + 3).rem_euclid(7),
                        days: vec![None; period as usize],
                    };
                    new.take(sample);
                    stretches.push(new);
                }
            }
        }
        stretches.iter_mut().for_each(Repeating::shorten);
        let mut kept = Kept {
            stretches,
            days: BTreeMap::new(),
        };
        for &day in turns.days.range(first..=LAST_DAY) {
            let times = plan(day)?;
            if times != kept.times(day) {
                kept.days.insert(day, times);
            }
        }
        Ok(kept)
    }

    fn times(&self, day: i64) -> &[(i32, i32)] {
        if let Some(times) = self.days.get(&day) {
            return times;
        }
        self.stretches
            .iter()
            .rfind(|s| s.from <= day)
            .map(|s| s.times(day))
            .unwrap_or_default()
    }

    fn value(&self, id: &Value) -> Answer<Value> {
        let mut stretches = Vec::new();
        for (i, s) in self.stretches.iter().enumerate() {
            let to = match self.stretches.get(i + 1) {
                Some(next) => date_of(next.from - 1)?,
                None => Value::Null,
            };
            let week = |days: &[Option<Times>]| {
                let day = |d: &Option<Times>| d.as_ref().map_or_else(none, times_value);
                list(days.iter().map(day).collect())
            };
            stretches.push(record(vec![
                ("from", date_of(s.from)?),
                ("to", to),
                ("weeks", list(s.days.chunks(7).map(week).collect())),
            ]));
        }
        let mut days = Vec::new();
        for (&day, times) in &self.days {
            days.push(record(vec![
                ("date", date_of(day)?),
                ("times", times_value(times)),
            ]));
        }
        Ok(record(vec![
            ("teacherId", id.clone()),
            ("version", Value::from(TAKEN_VERSION)),
            ("stretches", list(stretches)),
            ("days", list(days)),
        ]))
    }

    /// What was kept, read back: anything it doesn't hold as `value` writes it is refused, never guessed.
    fn read(kept: &Value) -> Answer<Kept> {
        let mut stretches: Vec<Repeating> = Vec::new();
        let given = kept.get("stretches");
        let given = items(&given)?;
        for (i, s) in given.iter().enumerate() {
            let from = day_of(s.get_ref("from"))?;
            // Each ends the day before the next, and the last has no end.
            let ends = match given.get(i + 1) {
                Some(next) => Some(day_of(next.get_ref("from"))? - 1),
                None => None,
            };
            let to = s.get_ref("to");
            let says = if to.is_null() {
                None
            } else {
                Some(day_of(to)?)
            };
            if says != ends || ends.is_some_and(|end| end < from) {
                return Err(unreadable());
            }
            let mut days = Vec::new();
            for week in items(s.get_ref("weeks"))? {
                let week = items(week)?;
                if week.len() != 7 {
                    return Err(unreadable());
                }
                for day in week {
                    days.push(Some(read_times(day)?));
                }
            }
            if days.is_empty() {
                return Err(unreadable());
            }
            stretches.push(Repeating {
                from,
                monday: from - (from + 3).rem_euclid(7),
                days,
            });
        }
        if stretches.is_empty() {
            return Err(unreadable());
        }
        let mut days = BTreeMap::new();
        for d in items(&kept.get("days"))? {
            days.insert(day_of(d.get_ref("date"))?, read_times(d.get_ref("times"))?);
        }
        Ok(Kept { stretches, days })
    }
}

fn read_times(value: &Value) -> Answer<Times> {
    let mut out = Vec::new();
    for t in items(value)? {
        let time = |key: &str| crate::dates::Time::read(t.get_ref(key));
        let (start, end) = (time("start"), time("end"));
        if check_time_pair(&start, &end).is_some() {
            return Err(unreadable());
        }
        out.push((start.get()?, end.get()?));
    }
    Ok(out)
}

/// R63: what is kept of one person, opened out for the days from one date to another, both included: `[{ date,
/// start, end }]`, in order. It reads nothing else, so it needs none of the records it was worked out from.
/// A day before the first kept has none.
pub fn taken_between(kept: &Value, from: &Value, to: &Value) -> Answer<Value> {
    let (first, last) = (day_of(from)?, day_of(to)?);
    let kept = Kept::read(kept)?;
    let mut out = Vec::new();
    for day in first..=last {
        let date = date_of(day)?;
        for &(start, end) in kept.times(day) {
            out.push(record(vec![
                ("date", date.clone()),
                ("start", Value::from(to_time(start))),
                ("end", Value::from(to_time(end))),
            ]));
        }
    }
    Ok(list(out))
}
