//! The rules about one record at a time: who is active (R5), how a usual block repeats (R1, R36, R37),
//! when a special day or a special program's day falls (R23, R27), which weekdays the center opens and
//! why it is closed (R34), and where a program or a cover is (R27, R29). What an age group's ratio may
//! be (R6, R12, R28) is early childhood's own (early_childhood.rs).

use std::collections::BTreeSet;

use crate::dates::{Time, add_days, day_number, is_date, weekday_of, whole_between, whole_number};
use crate::sort::{sort_as_text, sort_values};
use crate::value::{KeySet, Value, compare_text, list, record, text, trim};
use crate::{Answer, Thrown};

/// R63: the dates on which what the records say of a day can change, as day numbers. Between two of `starts`,
/// but for `days`, a day's plan depends only on its weekday and its week of the cycle, so the weeks repeat.
/// Each reader of a dated record below says its own (`turns`): a new dated field is added there too, or
/// the kept form would be wrong after its date (the random centers of tests/taken_random.rs look for that).
#[derive(Debug, Default)]
pub(crate) struct Turns {
    /// Something begins, or has ended the day before.
    pub starts: BTreeSet<i64>,
    /// A single day of its own.
    pub days: BTreeSet<i64>,
}

impl Turns {
    fn number(date: &Value) -> Option<i64> {
        day_number(&date.to_text())
    }
    pub(crate) fn starts_on(&mut self, date: &Value) {
        self.starts.extend(Turns::number(date));
    }
    fn ends_on(&mut self, date: &Value) {
        self.starts.extend(Turns::number(date).map(|n| n + 1));
    }
    pub(crate) fn single(&mut self, date: &Value) {
        self.days.extend(Turns::number(date));
    }
}

/// R5 (D153, DATA-68): what whether a teacher is active is read from, once: whether they are on the list at
/// all (a record that is something, and not marked `active: false`; a missing "active" means active), their
/// first day when `firstDay` is a date, and the day they stop being active when `inactiveFrom` is one. The
/// date asked decides the rest.
pub(crate) struct Activity {
    on_list: bool,
    first_day: Option<Value>,
    inactive_from: Option<Value>,
}

impl Activity {
    pub(crate) fn read(teacher: &Value) -> Activity {
        let day = |field: &str| Some(teacher.get(field)).filter(is_date);
        Activity {
            on_list: teacher.truthy() && !matches!(teacher.get("active"), Value::Bool(false)),
            first_day: day("firstDay"),
            inactive_from: day("inactiveFrom"),
        }
    }

    /// Marked inactive, or inactive from a day on or before the date.
    pub(crate) fn has_left(&self, date: &Value) -> bool {
        !self.on_list
            || self
                .inactive_from
                .as_ref()
                .is_some_and(|from| date.is_string() && from.le(date))
    }

    /// The date is before their first day.
    pub(crate) fn starts_after(&self, date: &Value) -> bool {
        self.first_day
            .as_ref()
            .is_some_and(|first| date.is_string() && date.lt(first))
    }

    pub(crate) fn active_on(&self, date: &Value) -> bool {
        !self.has_left(date) && !self.starts_after(date)
    }

    /// R63: their first day, and the day they are inactive from.
    pub(crate) fn turns(&self, turns: &mut Turns) {
        for day in [&self.first_day, &self.inactive_from].into_iter().flatten() {
            turns.starts_on(day);
        }
    }
}

/// R5 (D153): a teacher is active on a date from their first day on, unless marked inactive, or inactive
/// from a day on or before it. No first day means always; a missing "active" means active.
pub fn active_on(teacher: &Value, date: &Value) -> bool {
    Activity::read(teacher).active_on(date)
}

/// R5 (DATA-68): whether a teacher has left by a date: marked inactive, or inactive from a day on or before
/// it. Someone whose first day is still to come isn't active yet, and hasn't left. A plain list of names
/// asks this; a plan, or a choice for a date, asks `active_on`. The screens ask it through the doorway
/// (kvellRules' hasLeft), as `active_on` with the first day set aside, which is the same.
fn has_left(teacher: &Value, date: &Value) -> bool {
    Activity::read(teacher).has_left(date)
}

/// R5: the records with each teacher inactive from their `inactiveFrom` on, as of `today`; the same
/// records when nobody's day has come. For lists of names, so someone who hasn't started stays as they are.
pub fn teachers_as_of(data: &Value, today: &Value) -> Answer<Value> {
    let teachers = data.get("teachers");
    let leaving = |t: &Value| {
        !matches!(t.get("active"), Value::Bool(false))
            && is_date(&t.get("inactiveFrom"))
            && t.get("inactiveFrom").le(today)
    };
    if !teachers.truthy() || !today.truthy() {
        return Ok(data.clone());
    }
    let list_of = items(&teachers)?;
    if !list_of.iter().any(leaving) {
        return Ok(data.clone());
    }
    let out = list_of
        .iter()
        .map(|t| {
            if !matches!(t.get("active"), Value::Bool(false)) && has_left(t, today) {
                t.with("active", Value::Bool(false))
            } else {
                t.clone()
            }
        })
        .collect();
    Ok(data.with("teachers", list(out)))
}

/// R36: a block's repeat: 'weekly' when it says none.
pub fn repeat_of(block: &Value) -> Value {
    Repeat::read(block).value()
}

/// R36 (D163): how many weeks a retired every-few-weeks repeat asked for (2, 3 or 4), else none.
pub fn every_few_weeks(block: &Value) -> Value {
    Block::read(block).every_few_weeks()
}

/// R45 (D197): the weeks a center's usual schedules repeat over: its `cycleWeeks`, a whole number from 1
/// to 8; anything else is 1, every week.
pub fn cycle_weeks(center: &Value) -> i32 {
    match whole_number(&center.get("cycleWeeks")) {
        Value::Number(n) if n.fract() == 0.0 && (1.0..=8.0).contains(&n) => n as i32,
        _ => 1,
    }
}

/// R45: the week marks a center has set ("this is week 2"), as (Monday, week) pairs, earliest first. A
/// mark is `{ date, week }` (or "date:week" in one text); one whose date isn't a date or whose week isn't one of the cycle's is left out.
fn week_marks(center: &Value, weeks: i32) -> Answer<Vec<(String, i32)>> {
    let mut out = Vec::new();
    // A list of { date, week }, or the one text Salesforce holds ("2026-12-14:2,2027-01-04:1").
    for m in split_dates(&center.get("weekMarks")) {
        let (date, week) = match &m {
            Value::String(t) => match t.split_once(':') {
                Some((d, w)) => (Value::from(d), whole_number(&Value::from(w))),
                None => continue,
            },
            _ => (m.get("date"), whole_number(&m.get("week"))),
        };
        let Value::Number(w) = week else { continue };
        if !is_date(&date) || !(1.0..=f64::from(weeks)).contains(&w) {
            continue;
        }
        out.push((monday_of(&date)?, w as i32));
    }
    out.sort();
    Ok(out)
}

/// R63: each week numbered on the calendar, from its Monday on.
pub(crate) fn week_mark_turns(center: &Value, turns: &mut Turns) -> Answer<()> {
    for (monday, _) in week_marks(center, cycle_weeks(center))? {
        turns.starts_on(&Value::from(monday));
    }
    Ok(())
}

/// The Monday of a date's week.
fn monday_of(date: &Value) -> Answer<String> {
    add_days(date, -i64::from(weekday_of(date)? - 1))
}

/// Whole weeks from one Monday to another (negative when the second is earlier).
fn weeks_between(from: &str, to: &str) -> Answer<i64> {
    let (a, b) = (days_from_epoch(from)?, days_from_epoch(to)?);
    Ok((b - a).div_euclid(7))
}

fn days_from_epoch(date: &str) -> Answer<i64> {
    crate::dates::day_number(date).ok_or_else(|| Thrown::type_error("a date that isn't one"))
}

/// R45 (D197): a date's week in the center's cycle, 1 to its `cycleWeeks`; None when schedules repeat every
/// week. It counts on from the last week mark on or before the date's week, or back from the first mark
/// after it; with no mark, the week of Monday, January 1, 2024 is week 1.
pub fn week_of_cycle(center: &Value, date: &Value) -> Answer<Option<i32>> {
    let weeks = cycle_weeks(center);
    if weeks <= 1 || !is_date(date) {
        return Ok(None);
    }
    let monday = monday_of(date)?;
    let marks = week_marks(center, weeks)?;
    let (from, week) = marks
        .iter()
        .rev()
        .find(|(d, _)| d.as_str() <= monday.as_str())
        .or_else(|| marks.first())
        .cloned()
        .unwrap_or_else(|| ("2024-01-01".to_string(), 1));
    let n = i64::from(weeks);
    let at = (i64::from(week) - 1 + weeks_between(&from, &monday)?).rem_euclid(n) + 1;
    Ok(Some(at as i32))
}

/// R45: the weeks a usual block is in, as whole numbers, from a list or one text ("1, 3" or "1;3"); empty
/// for every week. An entry that isn't a whole number is kept, so the rules flag it.
pub fn weeks_of(block: &Value) -> Vec<Value> {
    split_dates(&block.get("weeks"))
        .into_iter()
        .map(|w| match &w {
            // Only plain digits are a week, as every keeper reads them ("1.0" or "+1" are not).
            Value::String(s)
                if !trim(s).is_empty() && trim(s).bytes().all(|c| c.is_ascii_digit()) =>
            {
                trim(s)
                    .parse::<f64>()
                    .map(Value::Number)
                    .unwrap_or(w.clone())
            }
            _ => w,
        })
        .collect()
}

/// R36: a list of dates however it arrives: a list, or one text with the dates separated by commas,
/// semicolons, spaces or line breaks. An entry that isn't a date is kept, so the rules flag it.
pub fn split_dates(value: &Value) -> Vec<Value> {
    match value {
        Value::Array(a) => a.to_vec(),
        Value::String(s) => s
            .split(|c: char| crate::value::is_space(c) || c == ',' || c == ';')
            .filter(|p| !p.is_empty())
            .map(Value::from)
            .collect(),
        _ => Vec::new(),
    }
}

/// R36: a block's chosen dates as a list.
pub fn dates_of(block: &Value) -> Vec<Value> {
    split_dates(block.get_ref("dates"))
}

/// R1, R37: what a usual block is, by its `kind` read as exact text; anything else (missing, "Room", 3,
/// "meeting") is `Other`, which places its teacher on shift (R1). The kind as it came stays beside it
/// (`Block::kind_raw`) for R10's key, which reads its text.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BlockKind {
    Room,
    Break,
    Planning,
    OnShift,
    Available,
    Other,
}

impl BlockKind {
    pub fn of(kind: &Value) -> BlockKind {
        match kind.as_str() {
            Some("room") => BlockKind::Room,
            Some("break") => BlockKind::Break,
            Some("planning") => BlockKind::Planning,
            Some("onShift") => BlockKind::OnShift,
            Some("available") => BlockKind::Available,
            _ => BlockKind::Other,
        }
    }

    /// Room, on-shift, break or planning: the kinds a teacher's usual hours are made of (R46, R60).
    pub fn working(self) -> bool {
        matches!(
            self,
            BlockKind::Room | BlockKind::OnShift | BlockKind::Break | BlockKind::Planning
        )
    }
}

/// R36: how a block repeats, as `repeat_of` reads it: weekly when it says none (missing, null or "").
#[derive(Clone, Debug)]
pub enum Repeat {
    Weekly,
    Dates,
    /// A repeat Kvell doesn't use (the retired every2/3/4 among them), kept as it came.
    Other(Value),
}

impl Repeat {
    fn read(block: &Value) -> Repeat {
        let r = block.get_ref("repeats");
        if r.is_nullish() || r.is("") || r.is("weekly") {
            Repeat::Weekly
        } else if r.is("dates") {
            Repeat::Dates
        } else {
            Repeat::Other(r.clone())
        }
    }

    /// The repeat as `repeatOf` answers it.
    pub fn value(&self) -> Value {
        match self {
            Repeat::Weekly => text("weekly"),
            Repeat::Dates => text("dates"),
            Repeat::Other(v) => v.clone(),
        }
    }

    fn chosen(&self) -> bool {
        matches!(self, Repeat::Dates)
    }
}

/// A usual block read once (audit step 3), by the same readers that read it field by field before:
/// `Time::read`, `whole_number`, `split_dates`, `weeks_of`. Ids, the room, effective dates and chosen dates
/// stay values, so they compare exactly as before: a chosen date matches only its exact text (`same_zero`,
/// so a list holding a date is a date but matches nothing), the weekday is `whole_number`'s answer compared
/// with `same`, and effective dates compare as JavaScript compares them (as text, after `is_date`). Why it
/// can never apply is worked out once and kept, the TypeError of a missing block included, to be raised
/// where the rules raised it.
#[derive(Clone, Debug)]
pub struct Block {
    pub id: Value,
    pub teacher: Value,
    pub kind: BlockKind,
    /// The kind as it came: R10's duplicate key reads its text (missing "undefined", null "null", 1 and "1" alike).
    pub kind_raw: Value,
    pub room: Value,
    pub start: Time,
    pub end: Time,
    pub repeat: Repeat,
    /// `whole_number` of the weekday: "4" and " 4 " are Thursday, "4.0" and true are no weekday.
    weekday: Value,
    from: Value,
    until: Value,
    /// The chosen dates as listed, every entry kept (`split_dates`).
    dates: Vec<Value>,
    /// R45: the weeks (`weeks_of`), each through `whole_number`.
    weeks: Vec<Value>,
    /// The record is truthy.
    given: bool,
    refusal: Answer<Option<&'static str>>,
}

impl Block {
    pub fn read(block: &Value) -> Block {
        let kind_raw = block.get("kind");
        let mut out = Block {
            id: block.get("id"),
            teacher: block.get("teacherId"),
            kind: BlockKind::of(&kind_raw),
            kind_raw,
            room: block.get("roomId"),
            start: Time::read(block.get_ref("start")),
            end: Time::read(block.get_ref("end")),
            repeat: Repeat::read(block),
            weekday: whole_number(block.get_ref("weekday")),
            from: block.get("effectiveFrom"),
            until: block.get("effectiveUntil"),
            dates: dates_of(block),
            weeks: weeks_of(block).iter().map(whole_number).collect(),
            given: block.truthy(),
            refusal: Ok(None),
        };
        out.refusal = out.refuse(block.is_nullish());
        out
    }

    /// A block made inside the rules for one day (R43's changed break or planning time, R46's new
    /// hours), holding only an id, a teacher, a kind, a room and times, as the record the rules made for it
    /// held: weekly, no weekday (so refused as one, though nothing asks a block made for the day).
    pub fn for_the_day(
        id: Value,
        teacher: Value,
        kind: Value,
        room: Value,
        start: &Value,
        end: &Value,
    ) -> Block {
        let mut out = Block {
            id,
            teacher,
            kind: BlockKind::of(&kind),
            kind_raw: kind,
            room,
            start: Time::read(start),
            end: Time::read(end),
            repeat: Repeat::Weekly,
            weekday: whole_number(&Value::Undefined),
            from: Value::Undefined,
            until: Value::Undefined,
            dates: Vec::new(),
            weeks: Vec::new(),
            given: true,
            refusal: Ok(None),
        };
        out.refusal = out.refuse(false);
        out
    }

    /// R44 (D195): one person's place in a meeting, read as the usual block the rules made of it: the
    /// meeting's id, teacher, repeat, weekday, dates, weeks, times and effective dates, with the kind
    /// "meeting" and no room.
    pub fn meeting(m: &Value) -> Block {
        Block {
            kind: BlockKind::Other,
            kind_raw: text("meeting"),
            room: Value::Undefined,
            given: true,
            ..Block::read(m)
        }
    }

    /// R1, R36: why the block can never apply, in the order the rules check: a repeat Kvell doesn't use,
    /// a missing block (TypeError), a weekday that isn't one (weekly only), effective dates that aren't
    /// dates, chosen dates that are none or aren't dates, an until before the from.
    fn refuse(&self, nullish: bool) -> Answer<Option<&'static str>> {
        if matches!(self.repeat, Repeat::Other(_)) {
            return Ok(Some("badRepeat"));
        }
        if nullish {
            return Err(Thrown::type_error("a usual block that is missing"));
        }
        let chosen = self.repeat.chosen();
        if !chosen && !whole_between(&self.weekday, 1.0, 7.0) {
            return Ok(Some("badWeekday"));
        }
        if [&self.from, &self.until]
            .iter()
            .any(|d| d.truthy() && !is_date(d))
        {
            return Ok(Some("notADate"));
        }
        if chosen {
            if self.dates.is_empty() {
                return Ok(Some("badRepeat"));
            }
            if self.dates.iter().any(|d| !is_date(d)) {
                return Ok(Some("notADate"));
            }
        }
        if self.from.truthy() && self.until.truthy() && self.until.lt(&self.from) {
            return Ok(Some("untilBeforeFrom"));
        }
        Ok(None)
    }

    /// R1, R36: why the block can never apply, as a problem kind, or None when it can.
    pub fn refusal(&self) -> Answer<Option<&'static str>> {
        self.refusal.clone()
    }

    /// R45: why the block's weeks can't be used, when the center's cycle is longer than a week: a week
    /// that isn't a whole number from 1 to the cycle's length.
    pub fn weeks_refusal(&self, weeks: i32) -> Option<&'static str> {
        if weeks <= 1 || self.repeat.chosen() {
            return None;
        }
        let bad = self.weeks.iter().any(|w| match w {
            Value::Number(n) => !(1.0..=f64::from(weeks)).contains(n),
            _ => true,
        });
        bad.then_some("badWeeks")
    }

    /// R45: whether the block is in a date's week of the cycle. Every week when it names none, when the
    /// center repeats every week, or when the block is on chosen dates.
    pub fn in_week(&self, week: Option<i32>) -> bool {
        let Some(week) = week else { return true };
        if self.repeat.chosen() {
            return true;
        }
        self.weeks.is_empty()
            || self
                .weeks
                .iter()
                .any(|w| w.same(&Value::Number(f64::from(week))))
    }

    /// `applies_in` for a block already known to be usable, the date's weekday known.
    pub fn repeats_onto(&self, date: &Value, weekday: i32) -> bool {
        if self.from.truthy() && date.lt(&self.from) {
            return false;
        }
        if self.until.truthy() && date.gt(&self.until) {
            return false;
        }
        if self.repeat.chosen() {
            return self.dates.iter().any(|d| d.same_zero(date));
        }
        self.weekday.same(&Value::Number(f64::from(weekday)))
    }

    /// R1, R36: whether the block applies on a date: within its effective dates (both ends included)
    /// and, by its repeat, every week on its weekday or on its chosen dates only. A block that can never
    /// apply applies on no date. Its kind isn't read. With the center (R45), a block in certain weeks
    /// applies only in those weeks of its cycle; without it, the weeks aren't read.
    pub fn applies_in(&self, date: &Value, center: &Value) -> Answer<bool> {
        if !self.given || !is_date(date) || self.refusal()?.is_some() {
            return Ok(false);
        }
        if self.weeks_refusal(cycle_weeks(center)).is_some() {
            return Ok(false);
        }
        Ok(
            self.repeats_onto(date, weekday_of(date)?)
                && self.in_week(week_of_cycle(center, date)?),
        )
    }

    /// R63: its effective dates, and each chosen date.
    pub(crate) fn turns(&self, turns: &mut Turns) {
        turns.starts_on(&self.from);
        turns.ends_on(&self.until);
        if self.repeat.chosen() {
            for date in &self.dates {
                turns.single(date);
            }
        }
    }

    /// R36 (D163): how many weeks a retired every-few-weeks repeat asked for (2, 3 or 4), else none.
    pub fn every_few_weeks(&self) -> Value {
        match self.repeat.value().to_text().as_str() {
            "every2" => Value::Number(2.0),
            "every3" => Value::Number(3.0),
            "every4" => Value::Number(4.0),
            _ => Value::Null,
        }
    }

    /// R36: how the block repeats, as the dates it lands on: 'weekly', or 'dates:' and its chosen dates,
    /// sorted, each once. A repeat Kvell doesn't know is kept as typed. R45: a weekly block in certain
    /// weeks is 'weeks:' and its weeks, in order, each once.
    pub fn repeat_landing(&self) -> Value {
        match &self.repeat {
            Repeat::Weekly => {
                let mut weeks: Vec<String> = self
                    .weeks
                    .iter()
                    .map(|w| match w {
                        Value::Number(n) => format!("{n:03}"),
                        other => other.to_text(),
                    })
                    .collect();
                weeks.sort();
                weeks.dedup();
                if weeks.is_empty() {
                    return self.repeat.value();
                }
                let shown: Vec<String> = weeks
                    .iter()
                    .map(|w| match w.trim_start_matches('0') {
                        "" => "0".to_string(),
                        t => t.to_string(),
                    })
                    .collect();
                Value::from(format!("weeks:{}", shown.join(",")))
            }
            Repeat::Other(v) => v.clone(),
            Repeat::Dates => {
                let mut once = KeySet::new();
                for d in &self.dates {
                    once.add(d.clone());
                }
                let sorted = sort_as_text(&once.values());
                let joined: Vec<String> = sorted
                    .iter()
                    .map(|d| {
                        if d.is_nullish() {
                            String::new()
                        } else {
                            d.to_text()
                        }
                    })
                    .collect();
                Value::from(format!("dates:{}", joined.join(",")))
            }
        }
    }
}

/// R1, R36: whether a usual block applies on a date (`Block::applies_in`).
pub fn block_applies_in(block: &Value, date: &Value, center: &Value) -> Answer<bool> {
    Block::read(block).applies_in(date, center)
}

/// R36: how a block repeats, as the dates it lands on (`Block::repeat_landing`).
pub fn repeat_landing(block: &Value) -> Value {
    Block::read(block).repeat_landing()
}

/// R36: whether two usual blocks can ever fall on the same date (`blocks_meet`).
pub fn blocks_meet_in(a: &Value, b: &Value, center: &Value) -> Answer<bool> {
    blocks_meet(&Block::read(a), &Block::read(b), center)
}

/// R36: whether two usual blocks can ever fall on the same date (their times aside). With the center
/// (R45), two weekly blocks in no week in common never meet.
pub fn blocks_meet(a: &Block, b: &Block, center: &Value) -> Answer<bool> {
    if a.refusal()?.is_some() || b.refusal()?.is_some() {
        return Ok(false);
    }
    let weeks = cycle_weeks(center);
    if a.weeks_refusal(weeks).is_some() || b.weeks_refusal(weeks).is_some() {
        return Ok(false);
    }
    if weeks > 1 && !a.repeat.chosen() && !b.repeat.chosen() {
        let shared = (1..=weeks).any(|w| a.in_week(Some(w)) && b.in_week(Some(w)));
        if !shared {
            return Ok(false);
        }
    }
    if let Some(chosen) = [a, b].into_iter().find(|x| x.repeat.chosen()) {
        for d in &chosen.dates {
            if a.applies_in(d, center)? && b.applies_in(d, center)? {
                return Ok(true);
            }
        }
        return Ok(false);
    }
    let day = &a.weekday;
    if !day.same(&b.weekday) {
        return Ok(false);
    }
    let starts: Vec<Value> = [a.from.clone(), b.from.clone()]
        .into_iter()
        .filter(Value::truthy)
        .collect();
    let starts = sort_as_text(&starts);
    let first = starts.last().cloned().unwrap_or_else(|| text("2001-01-01"));
    let day = day.as_number().unwrap_or(f64::NAN) as i64;
    let date = add_days(&first, (day - i64::from(weekday_of(&first)?) + 7) % 7)?;
    // R45: the first such date both are live, and each of the next weeks of one cycle, so a week both
    // are in is found even when it isn't the first (each block's own dates still decide).
    for k in 0..i64::from(weeks) {
        let d = Value::from(add_days(&text(&date), 7 * k)?);
        if a.applies_in(&d, center)? && b.applies_in(&d, center)? {
            return Ok(true);
        }
    }
    Ok(false)
}

/// R37 (D154): a usual block of kind "available": when a teacher can be called in. It places nobody.
pub fn is_availability(block: &Value) -> bool {
    BlockKind::of(block.get_ref("kind")) == BlockKind::Available
}

/// R23: whether a special day (or a program's day, R27) applies on a date: its own date, and when it
/// repeats, every week on that weekday up to and including its repeat-until date, except the dates skipped.
pub fn special_day_occurs(d: &Value, date: &Value) -> Answer<bool> {
    if d.is_nullish() {
        return Err(Thrown::type_error("a special day that is missing"));
    }
    Recurrence::read(d).occurs(date)
}

/// When a special day or a special program's day falls (audit step 5, R23, R27), read once: its own date,
/// the date it repeats until and the dates skipped. The one place that says whether it applies on a date,
/// and whether its repeat-until can be used, for both kinds of day.
#[derive(Clone, Debug)]
pub struct Recurrence {
    pub date: Value,
    pub until: Value,
    /// The dates skipped, a missing or null list being none.
    skipped: Value,
}

impl Recurrence {
    pub fn read(d: &Value) -> Recurrence {
        Recurrence {
            date: d.get("date"),
            until: d.get("repeatUntil"),
            skipped: d.get("skippedDates").or_else(list(vec![])),
        }
    }

    /// Whether it applies on a date. A TypeError where the dates skipped are neither a list nor a text.
    pub fn occurs(&self, date: &Value) -> Answer<bool> {
        if includes(&self.skipped, date)? {
            return Ok(false);
        }
        if self.date.same(date) {
            return Ok(true);
        }
        if !is_date(&self.date) || !is_date(&self.until) || !is_date(date) {
            return Ok(false);
        }
        Ok(date.gt(&self.date)
            && date.le(&self.until)
            && weekday_of(date)? == weekday_of(&self.date)?)
    }

    /// R63: a day that repeats, from its date to its last, each date skipped a day of its own; else its one date.
    pub(crate) fn turns(&self, turns: &mut Turns) {
        if !is_date(&self.until) || !self.until.gt(&self.date) {
            turns.single(&self.date);
            return;
        }
        turns.starts_on(&self.date);
        turns.ends_on(&self.until);
        match &self.skipped {
            Value::Array(dates) => dates.iter().for_each(|d| turns.single(d)),
            // One text holding the dates (`includes`): every date written in it.
            Value::String(s) => (0..s.len())
                .filter_map(|i| s.get(i..i + 10))
                .for_each(|d| turns.single(&d.into())),
            _ => {}
        }
    }

    /// R23, R31: shown on the day's own date, a repeat-until that isn't a date or is before it; it repeats nothing.
    pub fn until_refusal(&self, date: &Value) -> Option<&'static str> {
        if !(self.date.same(date) && self.until.truthy()) {
            None
        } else if !is_date(&self.until) {
            Some("notADate")
        } else if self.until.lt(&self.date) {
            Some("untilBeforeFrom")
        } else {
            None
        }
    }
}

/// A special day read once (audit step 5, R2a, R11, R23, R24, R47): what the planner reads of it, each as the
/// rules read it before. A record that is missing (null or not there) is kept as a special day with nothing
/// set, and refused where it is asked whether it applies, as before; a list of rooms that isn't a list is
/// held as the result, to be raised where it was first read.
#[derive(Clone, Debug)]
pub struct SpecialDay {
    missing: bool,
    pub id: Value,
    pub when: Recurrence,
    pub closed: bool,
    /// R47: takes no new time off, so it may change no hours.
    pub no_new_time_off: bool,
    pub open: Time,
    pub close: Time,
    /// The rooms it is for: none means the whole center. A TypeError when they aren't a list.
    pub room_ids: Result<Vec<Value>, Thrown>,
}

impl SpecialDay {
    pub fn read(d: &Value) -> SpecialDay {
        SpecialDay {
            missing: d.is_nullish(),
            id: d.get("id"),
            when: Recurrence::read(d),
            closed: d.get("closed").truthy(),
            no_new_time_off: d.get("noNewTimeOff").truthy(),
            open: Time::read(d.get_ref("openTime")),
            close: Time::read(d.get_ref("closeTime")),
            room_ids: items(&d.get("roomIds").or_else(list(vec![]))).map(<[Value]>::to_vec),
        }
    }

    /// R23: whether it applies on a date; a TypeError for a record that is missing.
    pub fn occurs(&self, date: &Value) -> Answer<bool> {
        if self.missing {
            return Err(Thrown::type_error("a special day that is missing"));
        }
        self.when.occurs(date)
    }

    /// The rooms it names, once they are known to be a list.
    pub fn rooms(&self) -> Answer<&[Value]> {
        self.room_ids.as_deref().map_err(Clone::clone)
    }
}

/// Whether a list holds a value, or a text holds a value's text.
pub fn includes(container: &Value, v: &Value) -> Answer<bool> {
    match container {
        Value::Array(a) => Ok(a.iter().any(|x| x.same_zero(v))),
        Value::String(s) => Ok(s.contains(&v.to_text())),
        _ => Err(Thrown::type_error("not a list")),
    }
}

/// A field of a record, or a TypeError where the record is missing (null or undefined), as reading a
/// field of one is in the rules in JavaScript: records not shaped as docs/data.md says are refused,
/// never quietly answered (core/engine/rules/cases/README.md, "Misshapen records").
pub fn field(record: &Value, key: &str) -> Answer<Value> {
    if record.is_nullish() {
        return Err(Thrown::type_error("a record that is missing"));
    }
    Ok(record.get(key))
}

/// The items of a list, or a TypeError as the rules give for one that isn't.
pub fn items(v: &Value) -> Answer<&[Value]> {
    v.as_array().ok_or_else(|| Thrown::type_error("not a list"))
}

/// R23: the special days that apply on a date, repeats included.
pub fn special_days_on(special_days: &Value, date: &Value) -> Answer<Vec<Value>> {
    let all = special_days.or_else(list(vec![]));
    let mut out = Vec::new();
    for d in items(&all)? {
        if special_day_occurs(d, date)? {
            out.push(d.clone());
        }
    }
    Ok(out)
}

/// R23: every date from `from` to `to` (both included) a special day applies on, repeats included.
pub fn special_day_dates(d: &Value, from: &Value, to: &Value) -> Answer<Vec<Value>> {
    if d.is_nullish() {
        return Err(Thrown::type_error("a special day that is missing"));
    }
    let own = d.get("date");
    if !is_date(&own) {
        return Ok(Vec::new());
    }
    let until = d.get("repeatUntil");
    let last = if is_date(&until) && until.gt(&own) {
        until
    } else {
        own.clone()
    };
    let mut out = Vec::new();
    let mut date = own;
    while date.le(&last) && date.le(to) {
        if date.ge(from) && special_day_occurs(d, &date)? {
            out.push(date.clone());
        }
        date = Value::from(add_days(&date, 7)?);
    }
    Ok(out)
}

/// R34: the center's open weekdays, 1 to 7 in order, each once: Monday to Friday when it sets none;
/// a weekday sent as text is read as the number; anything else is left out.
pub fn open_weekdays(center: &Value) -> Vec<i32> {
    let set = center.get("openWeekdays");
    let listed: Vec<Value> = match set.as_array() {
        Some(a) => a.to_vec(),
        None => (1..=5).map(Value::from).collect(),
    };
    (1..=7)
        .filter(|n| {
            listed
                .iter()
                .any(|v| whole_number(v).same(&Value::from(*n)))
        })
        .collect()
}

/// R34: why the center is closed on a date: { specialDays, weekday }, or null when nothing closes it.
pub fn why_closed(center: &Value, date: &Value) -> Answer<Value> {
    let weekday = weekday_of(date)?;
    let mut closing = Vec::new();
    for d in special_days_on(&center.get("specialDays"), date)? {
        if d.get("closed").truthy()
            && !d
                .get("roomIds")
                .or_else(list(vec![]))
                .get("length")
                .truthy()
        {
            closing.push(d);
        }
    }
    let closed_weekday = !open_weekdays(center).contains(&weekday);
    if closing.is_empty() && !closed_weekday {
        return Ok(Value::Null);
    }
    let mut names = KeySet::new();
    for d in &closing {
        let label = d.get("label");
        let name = label.as_str().map(trim).unwrap_or("");
        if !name.is_empty() {
            names.add(Value::from(name));
        }
    }
    Ok(record(vec![
        ("specialDays", list(names.values())),
        (
            "weekday",
            if closed_weekday {
                Value::from(weekday)
            } else {
                Value::Null
            },
        ),
    ]))
}

/// R29: the place a cover staffs: its special program when it names one, else its room.
pub fn cover_place_id(cover: &Value) -> Value {
    let program = cover.get("programId");
    if program.truthy() {
        program
    } else {
        cover.get("roomId")
    }
}

/// R27: where a special program is: { text, roomId }: its room's name when it names a room that is
/// there with a name, else the place typed; blank when neither.
pub fn program_where(data: &Value, program: &Value) -> Answer<Value> {
    let room_id = program.get("roomId");
    if room_id.truthy() {
        let rooms = data.get("rooms").or_else(list(vec![]));
        let mut found = None;
        for r in items(&rooms)? {
            if field(r, "id")?.same(&room_id) {
                found = Some(r);
                break;
            }
        }
        if let Some(room) = found {
            let name = room.get("name");
            let name = name.as_str().map(trim).unwrap_or("");
            if !name.is_empty() {
                return Ok(record(vec![
                    ("text", Value::from(name)),
                    ("roomId", room.get("id")),
                ]));
            }
        }
    }
    let place = program.get("place");
    Ok(record(vec![
        ("text", Value::from(place.as_str().map(trim).unwrap_or(""))),
        ("roomId", Value::Null),
    ]))
}

/// An absence read once (audit step 4): its teacher, id and two times, as the rules read each wherever
/// they asked. The times are `Time`s, so a start of "0" is given (truthy) yet no time: `whole_day` is
/// "neither time given", never "neither time readable".
#[derive(Clone, Debug)]
pub struct Absence {
    pub id: Value,
    pub teacher_id: Value,
    pub start: Time,
    pub end: Time,
}

impl Absence {
    pub fn read(rec: &Value) -> Absence {
        Absence {
            id: rec.get("id"),
            teacher_id: rec.get("teacherId"),
            start: Time::read(rec.get_ref("start")),
            end: Time::read(rec.get_ref("end")),
        }
    }

    /// R3, R38: no time given (neither is truthy): away the whole day.
    pub fn whole_day(&self) -> bool {
        !self.start.given() && !self.end.given()
    }

    /// Whether a record of the data is one teacher's on a date. The teacher is read first, so a missing
    /// record is the TypeError `field` throws, at that record.
    pub fn is_of_on(rec: &Value, teacher_id: &Value, date: &Value) -> Answer<bool> {
        Ok(field(rec, "teacherId")?.same(teacher_id) && rec.get_ref("date").same(date))
    }
}

/// R38: the teacher has an absence on the date with no times: away the whole day.
pub fn absent_all_day(data: &Value, date: &Value, teacher_id: &Value) -> Answer<bool> {
    let absences = data.get("absences").or_else(list(vec![]));
    for a in items(&absences)? {
        if Absence::is_of_on(a, teacher_id, date)? && Absence::read(a).whole_day() {
            return Ok(true);
        }
    }
    Ok(false)
}

/// R38 (D163): the covers that put someone in an absent teacher's place on a date, in time order.
pub fn stand_in_covers(data: &Value, date: &Value, teacher_id: &Value) -> Answer<Value> {
    let covers = data.get("covers").or_else(list(vec![]));
    let mut mine = Vec::new();
    for c in items(&covers)? {
        let s = c.get("standsInFor");
        if field(c, "date")?.same(date) && s.truthy() && s.same(teacher_id) {
            mine.push(c.clone());
        }
    }
    let sorted = sort_values(&mine, |a, b| {
        compare_text(&a.get("start").to_text(), &b.get("start").to_text())
            .then_with(|| compare_text(&a.get("id").to_text(), &b.get("id").to_text()))
    });
    Ok(list(sorted))
}

/// R38, ACT-78: the ids of a teacher's usual blocks that apply on a date (any kind), sorted.
pub fn stand_in_block_ids(data: &Value, date: &Value, teacher_id: &Value) -> Answer<Value> {
    let blocks = data.get("usualBlocks").or_else(list(vec![]));
    let mut ids = Vec::new();
    for b in items(&blocks)? {
        if field(b, "teacherId")?.same(teacher_id)
            && block_applies_in(b, date, &data.get("center"))?
        {
            ids.push(b.get("id"));
        }
    }
    Ok(list(sort_as_text(&ids)))
}

/// R34, R30: a day's status from its plan: 'open', 'closed', or 'programsOnly'.
pub fn day_status(plan: &Value) -> Answer<Value> {
    if plan.is_nullish() {
        return Err(Thrown::type_error("no plan"));
    }
    Ok(text(if !plan.get("closed").truthy() {
        "open"
    } else if plan.get("programsOnly").truthy() {
        "programsOnly"
    } else {
        "closed"
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A time is given when it is truthy, whether or not it is a time.
    #[test]
    fn a_time_is_given_when_it_is_truthy_whether_or_not_it_is_a_time() {
        let one = |v: &str| list(vec![v.into()]);
        let values: Vec<Value> = vec![
            Value::Undefined,
            Value::Null,
            "".into(),
            "0".into(),
            "08:00".into(),
            "08:03".into(),
            " 08:00".into(),
            "24:00".into(),
            one("08:00"),
            list(vec![]),
            Value::Number(0.0),
            Value::Number(f64::NAN),
            Value::Number(800.0),
            Value::Bool(false),
            Value::Bool(true),
            "false".into(),
        ];
        for v in values {
            assert_eq!(Time::read(&v).given(), v.truthy(), "{v:?}");
        }
    }

    fn val(json: &str) -> Value {
        crate::json::decode(&crate::json::parse(json).unwrap())
    }

    /// R45: a block on chosen dates has no week of the cycle, so weeks left on it are never refused; the
    /// same weeks on a weekly block are.
    #[test]
    fn a_block_on_chosen_dates_is_never_refused_for_its_weeks() {
        let dates = Block::read(&val(
            r#"{"repeats":"dates","dates":["2026-01-05"],"weeks":[3]}"#,
        ));
        assert_eq!(dates.weeks_refusal(2), None);
        assert!(dates.in_week(Some(1)));
        let weekly = Block::read(&val(r#"{"weekday":1,"weeks":[3]}"#));
        assert_eq!(weekly.weeks_refusal(2), Some("badWeeks"));
        assert_eq!(weekly.weeks_refusal(1), None);
    }

    /// R45: a week is trimmed as the rest of the rules trim (the JavaScript space set), as every keeper reads
    /// it: U+0085 is not space, so "1\u{85}" is not a week (the block is refused); U+FEFF and the no-break
    /// space are, so they are trimmed off.
    #[test]
    fn a_week_is_trimmed_as_the_rules_trim() {
        // Each week as the number it is read as, or None where it stays text (and so is refused).
        let weeks = |json: &str| -> Vec<Option<f64>> {
            weeks_of(&val(json))
                .iter()
                .map(|w| match whole_number(w) {
                    Value::Number(n) => Some(n),
                    _ => None,
                })
                .collect()
        };
        assert_eq!(weeks(r#"{"weeks":["\u00851","1\u0085"]}"#), [None, None]);
        assert_eq!(
            weeks(r#"{"weeks":["\ufeff1","1\u00a0"]}"#),
            [Some(1.0), Some(1.0)]
        );
        let odd = Block::read(&val(r#"{"weekday":1,"weeks":"1\u0085"}"#));
        assert_eq!(odd.weeks_refusal(2), Some("badWeeks"));
    }

    /// A block made inside the rules for one day holds only what it was given, is weekly, has no weekday
    /// (so, were it asked, it is refused as one) and no chosen dates, weeks or effective dates.
    #[test]
    fn a_block_made_for_the_day_holds_only_what_it_was_given() {
        let made = Block::for_the_day(
            "d1".into(),
            "t1".into(),
            "break".into(),
            Value::Undefined,
            &"09:00".into(),
            &"09:30".into(),
        );
        assert!(made.id.same(&"d1".into()) && made.teacher.same(&"t1".into()));
        assert_eq!(made.kind, BlockKind::Break);
        assert!(made.kind_raw.same(&"break".into()) && made.room.is_nullish());
        assert_eq!((made.start.ok(), made.end.ok()), (Some(540), Some(570)));
        assert!(matches!(made.repeat, Repeat::Weekly));
        assert_eq!(made.refusal(), Ok(Some("badWeekday")));
        assert!(made.dates.is_empty() && made.weeks.is_empty() && made.given);
        assert!(!made.from.truthy() && !made.until.truthy());
        assert_eq!(made.weeks_refusal(3), None);
        assert!(made.in_week(Some(2)));
    }

    /// R23, R31: a repeating day falls on its own date, and on its weekday up to and including its
    /// repeat-until date, except the dates skipped; its repeat-until is refused only on its own date.
    #[test]
    fn a_repeating_day_falls_where_it_says_and_refuses_an_until_that_cant_be_used() {
        let day = val(
            r#"{ "date": "2026-01-05", "repeatUntil": "2026-01-19", "skippedDates": ["2026-01-12"] }"#,
        );
        for (date, falls) in [
            ("2025-12-29", false),
            ("2026-01-05", true),
            ("2026-01-06", false),
            ("2026-01-12", false),
            ("2026-01-19", true),
            ("2026-01-26", false),
            ("soon", false),
        ] {
            assert_eq!(special_day_occurs(&day, &date.into()), Ok(falls), "{date}");
            assert_eq!(
                Recurrence::read(&day).occurs(&date.into()),
                Ok(falls),
                "{date}"
            );
            assert_eq!(
                SpecialDay::read(&day).occurs(&date.into()),
                Ok(falls),
                "{date}"
            );
        }
        // Skipped dates given as one text hold what the text holds; none given skip nothing; anything else
        // is not a list.
        let text = val(r#"{ "date": "2026-01-05", "skippedDates": "2026-01-05" }"#);
        assert_eq!(special_day_occurs(&text, &"2026-01-05".into()), Ok(false));
        let none = val(r#"{ "date": "2026-01-05", "skippedDates": null }"#);
        assert_eq!(special_day_occurs(&none, &"2026-01-05".into()), Ok(true));
        let bad = val(r#"{ "date": "2026-01-05", "skippedDates": 5 }"#);
        assert_eq!(
            special_day_occurs(&bad, &"2026-01-05".into()),
            Err(Thrown::type_error("not a list"))
        );
        // A record that is missing is refused where it is asked whether it applies.
        for missing in [Value::Null, Value::Undefined] {
            let refused = Err(Thrown::type_error("a special day that is missing"));
            assert_eq!(special_day_occurs(&missing, &"2026-01-05".into()), refused);
            assert_eq!(
                SpecialDay::read(&missing).occurs(&"2026-01-05".into()),
                refused
            );
        }
        // The repeat-until: fine when it is the day itself or later, refused before it or when it isn't a
        // date, and only said on the day's own date.
        for (until, own, other) in [
            (r#""2026-01-05""#, None, None),
            (r#""2026-01-12""#, None, None),
            (r#""2026-01-04""#, Some("untilBeforeFrom"), None),
            (r#""soon""#, Some("notADate"), None),
            (r#"["2026-01-12"]"#, None, None),
            ("5", Some("notADate"), None),
            ("null", None, None),
            (r#""""#, None, None),
        ] {
            let day = val(&format!(
                r#"{{ "date": "2026-01-05", "repeatUntil": {until} }}"#
            ));
            let read = Recurrence::read(&day);
            assert_eq!(read.until_refusal(&"2026-01-05".into()), own, "{until}");
            assert_eq!(read.until_refusal(&"2026-01-12".into()), other, "{until}");
        }
    }

    /// R36, R45: whether two usual blocks can ever fall on one date.
    #[test]
    fn two_blocks_meet_when_a_date_is_in_both() {
        let meet = |a: &str, b: &str, center: &str| blocks_meet_in(&val(a), &val(b), &val(center));
        let monday = r#"{ "weekday": 1 }"#;
        assert_eq!(meet(monday, monday, "{}"), Ok(true));
        assert_eq!(meet(monday, r#"{ "weekday": 2 }"#, "{}"), Ok(false));
        assert_eq!(meet(monday, r#"{ "weekday": "1" }"#, "{}"), Ok(true));
        // Effective dates: both must be live on one of the dates.
        let from = |d: &str| format!(r#"{{ "weekday": 1, "effectiveFrom": "{d}" }}"#);
        assert_eq!(
            meet(&from("2026-01-05"), &from("2026-02-02"), "{}"),
            Ok(true)
        );
        assert_eq!(
            meet(&from("2026-02-02"), &from("2026-01-05"), "{}"),
            Ok(true)
        );
        let until = r#"{ "weekday": 1, "effectiveUntil": "2026-01-12" }"#;
        assert_eq!(meet(until, &from("2026-02-02"), "{}"), Ok(false));
        assert_eq!(meet(until, &from("2026-01-12"), "{}"), Ok(true));
        assert_eq!(meet(until, &from("2026-01-13"), "{}"), Ok(false));
        // Weeks of a cycle: they must share one.
        let cycle = r#"{ "cycleWeeks": 2 }"#;
        let weeks = |w: &str| format!(r#"{{ "weekday": 1, "weeks": {w} }}"#);
        assert_eq!(meet(&weeks("[1]"), &weeks("[2]"), cycle), Ok(false));
        assert_eq!(meet(&weeks("[1]"), &weeks("[1, 2]"), cycle), Ok(true));
        assert_eq!(meet(&weeks("[2]"), monday, cycle), Ok(true));
        assert_eq!(meet(&weeks("[3]"), monday, cycle), Ok(false));
        assert_eq!(meet(&weeks("[1]"), &weeks("[2]"), "{}"), Ok(true));
        // Chosen dates: one both are live on.
        let on = |d: &str| format!(r#"{{ "repeats": "dates", "dates": {d} }}"#);
        assert_eq!(meet(&on(r#"["2026-01-05"]"#), monday, "{}"), Ok(true));
        assert_eq!(meet(&on(r#"["2026-01-06"]"#), monday, "{}"), Ok(false));
        assert_eq!(
            meet(
                &on(r#"["2026-01-05", "2026-01-06"]"#),
                &on(r#"["2026-01-06"]"#),
                "{}"
            ),
            Ok(true)
        );
        assert_eq!(
            meet(&on(r#"["2026-01-05"]"#), &on(r#"["2026-01-06"]"#), "{}"),
            Ok(false)
        );
        // A block that can never apply meets none; one that is missing is refused.
        assert_eq!(
            meet(r#"{ "weekday": 1, "repeats": "every2" }"#, monday, "{}"),
            Ok(false)
        );
        assert_eq!(meet(r#"{ "weekday": "x" }"#, monday, "{}"), Ok(false));
        assert_eq!(
            meet("null", monday, "{}"),
            Err(Thrown::type_error("a usual block that is missing"))
        );
    }

    /// R1, R36: whether a block applies on a date; a date that isn't one is no date it applies on.
    #[test]
    fn a_block_applies_on_a_date_only_when_the_date_is_one() {
        let monday = val(r#"{ "weekday": 1 }"#);
        let on = |date: Value| block_applies_in(&monday, &date, &val("{}"));
        assert_eq!(on("2026-01-05".into()), Ok(true));
        assert_eq!(on("2026-01-06".into()), Ok(false));
        for not_a_date in [
            Value::from("soon"),
            Value::from("2026-02-30"),
            Value::Null,
            Value::Undefined,
            Value::Number(5.0),
        ] {
            assert_eq!(on(not_a_date.clone()), Ok(false), "{not_a_date:?}");
        }
    }
}
