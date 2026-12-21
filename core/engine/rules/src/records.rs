//! The rules about one record at a time: who is active (R5), how a usual block repeats (R1, R36, R37),
//! when a special day or a special program's day falls (R23, R27), which weekdays the center opens and
//! why it is closed (R34), and where a program or a cover is (R27, R29). What an age group's ratio may
//! be (R6, R12, R28) is early childhood's own (early_childhood.rs).

use crate::dates::{Time, add_days, is_date, weekday_of, whole_between, whole_number};
use crate::sort::{sort_as_text, sort_values};
use crate::value::{KeySet, Value, compare_text, list, record, text, trim};
use crate::{Answer, Thrown};

/// R5 (D153): what whether a teacher is active is read from, once: whether they are on the list at all (a
/// record that is something, and not marked `active: false`; a missing "active" means active), and the day
/// they stop being active when `inactiveFrom` is a date. The date asked decides the rest (`still_active`).
pub(crate) fn activity(teacher: &Value) -> (bool, Option<Value>) {
    let on_list = teacher.truthy() && !matches!(teacher.get("active"), Value::Bool(false));
    let from = teacher.get("inactiveFrom");
    (on_list, is_date(&from).then_some(from))
}

/// R5 (D153): a teacher read by `activity` is active on a date unless inactive from a day on or before it.
pub(crate) fn still_active(on_list: bool, inactive_from: &Option<Value>, date: &Value) -> bool {
    on_list
        && !inactive_from
            .as_ref()
            .is_some_and(|from| date.is_string() && from.le(date))
}

/// R5 (D153): a teacher is active on a date unless marked inactive, or inactive from a day on or
/// before it. A missing "active" means active.
pub fn active_on(teacher: &Value, date: &Value) -> bool {
    let (on_list, inactive_from) = activity(teacher);
    still_active(on_list, &inactive_from, date)
}

/// R5: the records with each teacher inactive from their `inactiveFrom` on, as of `today`; the same
/// records when nobody's day has come.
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
            if !matches!(t.get("active"), Value::Bool(false)) && !active_on(t, today) {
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
                if !s.trim().is_empty() && s.trim().bytes().all(|c| c.is_ascii_digit()) =>
            {
                s.trim()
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

/// Principle 7: the readings before step 3 (T17), kept to show the typed `Block` answers the same, value
/// for value and error for error.
#[cfg(test)]
mod step_3 {
    use super::*;
    use crate::json::parse;

    /// R36: a block's repeat: 'weekly' when it says none.
    fn old_repeat_of(block: &Value) -> Value {
        let r = block.get("repeats");
        if r.is_nullish() || r.is("") {
            text("weekly")
        } else {
            r
        }
    }

    /// R36 (D163): how many weeks a retired every-few-weeks repeat asked for (2, 3 or 4), else none.
    fn old_every_few_weeks(block: &Value) -> Value {
        match old_repeat_of(block).to_text().as_str() {
            "every2" => Value::Number(2.0),
            "every3" => Value::Number(3.0),
            "every4" => Value::Number(4.0),
            _ => Value::Null,
        }
    }

    /// R45: whether a block in certain weeks is in a date's week of the cycle. Every week when it names
    /// none, when the center repeats every week, or when the block is on chosen dates.
    fn old_in_week(block: &Value, week: Option<i32>) -> bool {
        let Some(week) = week else { return true };
        if old_repeat_of(block).is("dates") {
            return true;
        }
        let weeks = weeks_of(block);
        weeks.is_empty()
            || weeks
                .iter()
                .any(|w| whole_number(w).same(&Value::Number(f64::from(week))))
    }

    /// R45: why a block's weeks can't be used, when the center's cycle is longer than a week: a week that
    /// isn't a whole number from 1 to the cycle's length.
    fn old_weeks_refusal(block: &Value, weeks: i32) -> Option<&'static str> {
        if weeks <= 1 || old_repeat_of(block).is("dates") {
            return None;
        }
        let bad = weeks_of(block).iter().any(|w| match whole_number(w) {
            Value::Number(n) => !(1.0..=f64::from(weeks)).contains(&n),
            _ => true,
        });
        bad.then_some("badWeeks")
    }

    /// R36: a block's chosen dates as a list.
    fn old_dates_of(block: &Value) -> Vec<Value> {
        split_dates(&block.get("dates"))
    }

    /// R1, R36: why a usual block can never apply, as a problem kind, or None when it can.
    fn old_usual_block_refusal(block: &Value) -> Answer<Option<&'static str>> {
        let repeat = old_repeat_of(block);
        if !(repeat.is("weekly") || repeat.is("dates")) {
            return Ok(Some("badRepeat"));
        }
        if block.is_nullish() {
            return Err(Thrown::type_error("a usual block that is missing"));
        }
        let chosen = repeat.is("dates");
        if !chosen && !whole_between(&whole_number(&block.get("weekday")), 1.0, 7.0) {
            return Ok(Some("badWeekday"));
        }
        let (from, until) = (block.get("effectiveFrom"), block.get("effectiveUntil"));
        if [&from, &until].iter().any(|d| d.truthy() && !is_date(d)) {
            return Ok(Some("notADate"));
        }
        if chosen {
            let dates = old_dates_of(block);
            if dates.is_empty() {
                return Ok(Some("badRepeat"));
            }
            if dates.iter().any(|d| !is_date(d)) {
                return Ok(Some("notADate"));
            }
        }
        if from.truthy() && until.truthy() && until.lt(&from) {
            return Ok(Some("untilBeforeFrom"));
        }
        Ok(None)
    }

    /// R1, R36: whether a usual block applies on a date: within its effective dates (both ends included)
    /// and, by its repeat, every week on its weekday or on its chosen dates only. A block that can never
    /// apply applies on no date. Its kind isn't read. With the center (R45), a block in certain weeks
    /// applies only in those weeks of its cycle; without it, the weeks aren't read.
    fn old_block_applies_in(block: &Value, date: &Value, center: &Value) -> Answer<bool> {
        if !block.truthy() || !is_date(date) || old_usual_block_refusal(block)?.is_some() {
            return Ok(false);
        }
        if old_weeks_refusal(block, cycle_weeks(center)).is_some() {
            return Ok(false);
        }
        Ok(old_repeats_onto(block, date, weekday_of(date)?)
            && old_in_week(block, week_of_cycle(center, date)?))
    }

    /// block_applies_in for a block already known to be usable, the date's weekday known.
    fn old_repeats_onto(block: &Value, date: &Value, weekday: i32) -> bool {
        let (from, until) = (block.get("effectiveFrom"), block.get("effectiveUntil"));
        if from.truthy() && date.lt(&from) {
            return false;
        }
        if until.truthy() && date.gt(&until) {
            return false;
        }
        if old_repeat_of(block).is("dates") {
            return old_dates_of(block).iter().any(|d| d.same_zero(date));
        }
        whole_number(&block.get("weekday")).same(&Value::Number(f64::from(weekday)))
    }

    /// R36: how a block repeats, as the dates it lands on: 'weekly', or 'dates:' and its chosen dates,
    /// sorted, each once. A repeat Kvell doesn't know is kept as typed. R45: a weekly block in certain weeks
    /// is 'weeks:' and its weeks, in order, each once.
    fn old_repeat_landing(block: &Value) -> Value {
        let repeat = old_repeat_of(block);
        if repeat.is("weekly") {
            let mut weeks: Vec<String> = weeks_of(block)
                .iter()
                .map(|w| match whole_number(w) {
                    Value::Number(n) => format!("{n:03}"),
                    other => other.to_text(),
                })
                .collect();
            weeks.sort();
            weeks.dedup();
            if weeks.is_empty() {
                return repeat;
            }
            let shown: Vec<String> = weeks
                .iter()
                .map(|w| match w.trim_start_matches('0') {
                    "" => "0".to_string(),
                    t => t.to_string(),
                })
                .collect();
            return Value::from(format!("weeks:{}", shown.join(",")));
        }
        if !repeat.is("dates") {
            return repeat;
        }
        let mut once = KeySet::new();
        for d in old_dates_of(block) {
            once.add(d);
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

    /// R36: whether two usual blocks can ever fall on the same date (their times aside). With the center
    /// (R45), two weekly blocks in no week in common never meet.
    fn old_blocks_meet_in(a: &Value, b: &Value, center: &Value) -> Answer<bool> {
        if old_usual_block_refusal(a)?.is_some() || old_usual_block_refusal(b)?.is_some() {
            return Ok(false);
        }
        let weeks = cycle_weeks(center);
        if old_weeks_refusal(a, weeks).is_some() || old_weeks_refusal(b, weeks).is_some() {
            return Ok(false);
        }
        if weeks > 1 && !old_repeat_of(a).is("dates") && !old_repeat_of(b).is("dates") {
            let shared = (1..=weeks).any(|w| old_in_week(a, Some(w)) && old_in_week(b, Some(w)));
            if !shared {
                return Ok(false);
            }
        }
        if let Some(chosen) = [a, b].into_iter().find(|x| old_repeat_of(x).is("dates")) {
            for d in old_dates_of(chosen) {
                if old_block_applies_in(a, &d, center)? && old_block_applies_in(b, &d, center)? {
                    return Ok(true);
                }
            }
            return Ok(false);
        }
        let day = whole_number(&a.get("weekday"));
        if !day.same(&whole_number(&b.get("weekday"))) {
            return Ok(false);
        }
        let starts: Vec<Value> = [a.get("effectiveFrom"), b.get("effectiveFrom")]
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
            if old_block_applies_in(a, &d, center)? && old_block_applies_in(b, &d, center)? {
                return Ok(true);
            }
        }
        Ok(false)
    }

    /// R37 (D154): a usual block of kind "available": when a teacher can be called in. It places nobody.
    fn old_is_availability(block: &Value) -> bool {
        block.get("kind").is("available")
    }

    /// Every pairing of the fields that decide how a block repeats, with values the records may hold.
    fn blocks() -> Vec<Value> {
        let field = |v: &str| parse(v).unwrap();
        let repeats = [
            "null",
            "\"\"",
            "\"weekly\"",
            "\"dates\"",
            "\"every2\"",
            "[\"dates\"]",
            "0",
        ];
        let weekdays = ["1", "\" 4 \"", "\"4.0\"", "true", "[1]"];
        let froms = [
            "null",
            "\"2026-01-05\"",
            "[\"2026-01-12\"]",
            "\"2026-1-5\"",
            "0",
        ];
        let untils = ["null", "\"2026-01-04\"", "[\"2026-01-19\"]"];
        let dates = [
            "null",
            "[]",
            "[\"2026-01-05\"]",
            "[[\"2026-01-05\"], \"2026-01-12\"]",
            "\"2026-01-12; 2026-01-05,2026-01-12\"",
            "[\"2026-01-05\", \"soon\", null]",
        ];
        let weeks = ["null", "\"2\"", "[1, \" 2\"]", "\"1; x\"", "[3]"];
        let mut out = vec![
            Value::Undefined,
            Value::Null,
            Value::Bool(false),
            Value::from(0),
            Value::from(""),
            Value::from("x"),
            field("[]"),
            field("{}"),
        ];
        for r in repeats {
            for w in weekdays {
                for f in froms {
                    for u in untils {
                        for d in dates {
                            for k in weeks {
                                out.push(field(&format!(
                                    r#"{{"repeats":{r},"weekday":{w},"effectiveFrom":{f},"effectiveUntil":{u},"dates":{d},"weeks":{k}}}"#
                                )));
                            }
                        }
                    }
                }
            }
        }
        out
    }

    fn day_list() -> Vec<Value> {
        [
            "\"2026-01-04\"",
            "\"2026-01-05\"",
            "\"2026-01-12\"",
            "\"2026-01-19\"",
            "[\"2026-01-05\"]",
            "\"soon\"",
            "null",
        ]
        .iter()
        .map(|d| parse(d).unwrap())
        .collect()
    }

    fn centers() -> Vec<Value> {
        [
            "{}",
            "{\"cycleWeeks\":2}",
            "{\"cycleWeeks\":3,\"weekMarks\":\"2026-01-05:2\"}",
        ]
        .iter()
        .map(|c| parse(c).unwrap())
        .collect()
    }

    #[test]
    fn one_block_read_once_answers_as_every_field_read_apart() {
        let (days, centers) = (day_list(), centers());
        for v in blocks() {
            let b = Block::read(&v);
            assert_eq!(b.refusal(), old_usual_block_refusal(&v), "{v:?}");
            assert!(repeat_of(&v).same(&old_repeat_of(&v)), "{v:?}");
            assert!(every_few_weeks(&v).same(&old_every_few_weeks(&v)), "{v:?}");
            assert!(repeat_landing(&v).same(&old_repeat_landing(&v)), "{v:?}");
            assert_eq!(
                list(dates_of(&v)).to_text(),
                list(old_dates_of(&v)).to_text()
            );
            assert_eq!(is_availability(&v), old_is_availability(&v));
            for weeks in 0..=3 {
                assert_eq!(
                    b.weeks_refusal(weeks),
                    old_weeks_refusal(&v, weeks),
                    "{v:?}"
                );
            }
            for week in [None, Some(1), Some(2), Some(3)] {
                assert_eq!(b.in_week(week), old_in_week(&v, week), "{v:?}");
            }
            for d in &days {
                for weekday in 1..=7 {
                    assert_eq!(b.repeats_onto(d, weekday), old_repeats_onto(&v, d, weekday));
                }
                for c in &centers {
                    assert_eq!(
                        b.applies_in(d, c),
                        old_block_applies_in(&v, d, c),
                        "{v:?} {d:?}"
                    );
                }
            }
        }
    }

    #[test]
    fn two_blocks_read_once_meet_as_before() {
        let all = blocks();
        // Every 97th block against every 89th, each way round: refusals, weeks, chosen dates and weekdays.
        let some: Vec<&Value> = all.iter().step_by(97).chain(all.iter().take(8)).collect();
        let others: Vec<&Value> = all.iter().step_by(89).chain(all.iter().take(8)).collect();
        for c in centers() {
            for a in &some {
                for b in &others {
                    assert_eq!(
                        blocks_meet_in(a, b, &c),
                        old_blocks_meet_in(a, b, &c),
                        "{a:?} {b:?}"
                    );
                    assert_eq!(
                        blocks_meet_in(b, a, &c),
                        old_blocks_meet_in(b, a, &c),
                        "{b:?} {a:?}"
                    );
                }
            }
        }
    }

    #[test]
    fn a_block_made_for_the_day_reads_as_the_record_made_for_it() {
        let id = Value::from("d1");
        let made = Block::for_the_day(
            id.clone(),
            Value::from("t1"),
            Value::from("break"),
            Value::Undefined,
            &Value::from("09:00"),
            &Value::from("09:30"),
        );
        let rec = record(vec![
            ("id", id),
            ("teacherId", Value::from("t1")),
            ("kind", Value::from("break")),
            ("start", Value::from("09:00")),
            ("end", Value::from("09:30")),
        ]);
        let read = Block::read(&rec);
        assert_eq!(format!("{made:?}"), format!("{read:?}"));
    }
}

/// Principle 7: the readings before step 4, kept to show the typed ones answer the same.
#[cfg(test)]
mod step_4 {
    use super::*;
    use crate::json::parse;

    /// R38 as it was written: the record's own start and end, each tested for truth.
    fn old_absent_all_day(data: &Value, date: &Value, teacher_id: &Value) -> Answer<bool> {
        let absences = data.get("absences").or_else(list(vec![]));
        for a in items(&absences)? {
            if field(a, "teacherId")?.same(teacher_id)
                && a.get("date").same(date)
                && !a.get("start").truthy()
                && !a.get("end").truthy()
            {
                return Ok(true);
            }
        }
        Ok(false)
    }

    fn odd() -> Vec<Value> {
        let one = |v: &str| list(vec![v.into()]);
        vec![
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
        ]
    }

    #[test]
    fn a_time_is_given_when_it_is_truthy_whether_or_not_it_is_a_time() {
        for v in odd() {
            assert_eq!(Time::read(&v).given(), v.truthy(), "{v:?}");
        }
    }

    #[test]
    fn absent_all_day_reads_as_before() {
        let values = odd();
        let date = Value::from("2026-01-05");
        let mut lists = Vec::new();
        for a in &values {
            for b in &values {
                lists.push(list(vec![record(vec![
                    ("teacherId", "t1".into()),
                    ("date", date.clone()),
                    ("start", a.clone()),
                    ("end", b.clone()),
                ])]));
            }
        }
        // Other teachers, other dates, the odd shapes a list may hold, and one that is not a list.
        let any = |t: &str, d: &str| record(vec![("teacherId", t.into()), ("date", d.into())]);
        lists.push(list(vec![any("t2", "2026-01-05"), any("t1", "2026-01-06")]));
        lists.push(list(vec![any("t2", "2026-01-05"), any("t1", "2026-01-05")]));
        lists.push(list(vec![Value::Number(5.0), "x".into(), list(vec![])]));
        lists.push(list(vec![any("t1", "2026-01-05"), Value::Null]));
        lists.push(list(vec![Value::Null, any("t1", "2026-01-05")]));
        lists.push(list(vec![Value::Undefined]));
        lists.push(list(vec![]));
        lists.push(Value::Null);
        lists.push("x".into());
        lists.push(Value::Number(5.0));
        lists.push(parse(r#"[{"teacherId":1,"date":"2026-01-05"}]"#).unwrap());
        for absences in lists {
            let data = record(vec![("absences", absences)]);
            for t in ["t1", "t2"] {
                let t = Value::from(t);
                for date in [date.clone(), "2026-01-06".into(), Value::Undefined] {
                    let new = absent_all_day(&data, &date, &t).map_err(|e| (e.name, e.message));
                    let old = old_absent_all_day(&data, &date, &t).map_err(|e| (e.name, e.message));
                    assert_eq!(new, old);
                }
            }
        }
        // No absences at all.
        let none = record(vec![]);
        assert_eq!(
            absent_all_day(&none, &date, &"t1".into()).unwrap(),
            old_absent_all_day(&none, &date, &"t1".into()).unwrap()
        );
    }
}

/// Principle 7: the special days and program days as they were read before step 5's second half (T20),
/// kept to show the typed readings answer the same.
#[cfg(test)]
mod step_5b {
    use super::*;
    use crate::json::{decode, parse};

    /// R23 as it was written: from the record, each time asked.
    fn old_special_day_occurs(d: &Value, date: &Value) -> Answer<bool> {
        if d.is_nullish() {
            return Err(Thrown::type_error("a special day that is missing"));
        }
        let skipped = d.get("skippedDates");
        if includes(&skipped.or_else(list(vec![])), date)? {
            return Ok(false);
        }
        let own = d.get("date");
        if own.same(date) {
            return Ok(true);
        }
        let until = d.get("repeatUntil");
        if !is_date(&own) || !is_date(&until) || !is_date(date) {
            return Ok(false);
        }
        Ok(date.gt(&own) && date.le(&until) && weekday_of(date)? == weekday_of(&own)?)
    }

    /// R23, R31: the repeat-until problem, as the two places that raised it each wrote it.
    fn old_until_refusal(d: &Value, date: &Value) -> Option<&'static str> {
        if d.get("date").same(date) && d.get("repeatUntil").truthy() {
            let until = d.get("repeatUntil");
            if !is_date(&until) {
                return Some("notADate");
            } else if until.lt(&d.get("date")) {
                return Some("untilBeforeFrom");
            }
        }
        None
    }

    fn val(json: &str) -> Value {
        decode(&parse(json).unwrap())
    }

    #[test]
    fn a_day_that_repeats_is_read_once_as_before() {
        let dates = [
            "",
            "null",
            "\"\"",
            "0",
            "\"2026-01-05\"",
            "\"2025-12-29\"",
            "\"2026-01-12\"",
            "\"2026-02-02\"",
            "\"2026-01-01\"",
            "\"2025-12-22\"",
            "\"soon\"",
            "\"2026-1-5\"",
            "[\"2026-01-05\"]",
            "5",
            "true",
            "[]",
        ];
        let skipped = [
            "",
            "null",
            "\"\"",
            "[]",
            "[\"2026-01-05\"]",
            "[\"2026-01-12\"]",
            "\"2026-01-05\"",
            "\"x\"",
            "5",
            "true",
            "{}",
            "[null]",
            "0",
        ];
        let asked = [
            Value::from("2026-01-05"),
            Value::from("2026-01-12"),
            Value::from("2026-01-06"),
            Value::from("2025-12-29"),
            Value::from("soon"),
            Value::Undefined,
            Value::Null,
            Value::Number(5.0),
            list(vec![Value::from("2026-01-12")]),
        ];
        let mut records = vec![
            Value::Undefined,
            Value::Null,
            Value::Bool(false),
            Value::Bool(true),
            Value::Number(0.0),
            Value::from(""),
            Value::from("x"),
            list(vec![]),
            val("{}"),
        ];
        for own in dates {
            for until in dates {
                for skip in skipped {
                    let mut fields = Vec::new();
                    for (k, v) in [
                        ("date", own),
                        ("repeatUntil", until),
                        ("skippedDates", skip),
                    ] {
                        if !v.is_empty() {
                            fields.push(format!("\"{k}\": {v}"));
                        }
                    }
                    records.push(val(&format!("{{ {} }}", fields.join(", "))));
                }
            }
        }
        let mut occurred = 0;
        for d in &records {
            let read = Recurrence::read(d);
            let special = SpecialDay::read(d);
            for date in &asked {
                let old = old_special_day_occurs(d, date);
                assert_eq!(special_day_occurs(d, date), old, "{d:?} {date:?}");
                assert_eq!(special.occurs(date), old, "{d:?} {date:?}");
                if !d.is_nullish() {
                    assert_eq!(read.occurs(date), old, "{d:?} {date:?}");
                }
                assert_eq!(
                    read.until_refusal(date),
                    old_until_refusal(d, date),
                    "{d:?}"
                );
                occurred += usize::from(old == Ok(true));
            }
        }
        assert!(occurred > 1000, "{occurred}");
    }

    #[test]
    fn a_special_day_read_once_holds_what_was_read_from_it_each_time() {
        let values = [
            "",
            "null",
            "\"\"",
            "0",
            "\"0\"",
            "false",
            "true",
            "1",
            "\"x\"",
            "[]",
            "[\"r1\"]",
            "{}",
            "\"09:00\"",
            "\"08:03\"",
            "[\"09:00\"]",
            "5",
        ];
        for field in [
            "id",
            "closed",
            "noNewTimeOff",
            "roomIds",
            "openTime",
            "closeTime",
            "skippedDates",
        ] {
            for v in values {
                let rec = if v.is_empty() {
                    val("{}")
                } else {
                    val(&format!("{{ \"{field}\": {v} }}"))
                };
                let d = SpecialDay::read(&rec);
                assert!(d.id.same(&rec.get("id")));
                assert_eq!(d.closed, rec.get("closed").truthy());
                assert_eq!(d.no_new_time_off, rec.get("noNewTimeOff").truthy());
                assert_eq!(d.open.given(), rec.get("openTime").truthy());
                assert_eq!(d.close.given(), rec.get("closeTime").truthy());
                assert_eq!(d.open.ok(), to_minutes_ok(&rec.get("openTime")));
                let old = items(&rec.get("roomIds").or_else(list(vec![]))).map(<[Value]>::to_vec);
                assert_eq!(format!("{:?}", d.room_ids), format!("{old:?}"), "{rec:?}");
            }
        }
    }

    fn to_minutes_ok(v: &Value) -> Option<i32> {
        crate::dates::to_minutes(v).ok()
    }
}
