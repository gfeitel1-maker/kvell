//! The rules about one record at a time: who is active (R5), how a usual block repeats (R1, R36, R37),
//! when a special day or a special program's day falls (R23, R27), which weekdays the center opens and
//! why it is closed (R34), and where a program or a cover is (R27, R29). What an age group's ratio may
//! be (R6, R12, R28) is early childhood's own (early_childhood.rs).

use crate::dates::{add_days, is_date, weekday_of, whole_between, whole_number};
use crate::sort::{sort_as_text, sort_values};
use crate::value::{KeySet, Value, compare_text, list, record, text, trim};
use crate::{Answer, Thrown};

/// R5 (D153): a teacher is active on a date unless marked inactive, or inactive from a day on or
/// before it. A missing "active" means active.
pub fn active_on(teacher: &Value, date: &Value) -> bool {
    if !teacher.truthy() || matches!(teacher.get("active"), Value::Bool(false)) {
        return false;
    }
    let from = teacher.get("inactiveFrom");
    !(is_date(&from) && date.is_string() && from.le(date))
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
    let r = block.get("repeats");
    if r.is_nullish() || r.is("") {
        text("weekly")
    } else {
        r
    }
}

/// R36 (D163): how many weeks a retired every-few-weeks repeat asked for (2, 3 or 4), else none.
pub fn every_few_weeks(block: &Value) -> Value {
    match repeat_of(block).to_text().as_str() {
        "every2" => Value::Number(2.0),
        "every3" => Value::Number(3.0),
        "every4" => Value::Number(4.0),
        _ => Value::Null,
    }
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

/// R45: whether a block in certain weeks is in a date's week of the cycle. Every week when it names
/// none, when the center repeats every week, or when the block is on chosen dates.
pub fn in_week(block: &Value, week: Option<i32>) -> bool {
    let Some(week) = week else { return true };
    if repeat_of(block).is("dates") {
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
pub fn weeks_refusal(block: &Value, weeks: i32) -> Option<&'static str> {
    if weeks <= 1 || repeat_of(block).is("dates") {
        return None;
    }
    let bad = weeks_of(block).iter().any(|w| match whole_number(w) {
        Value::Number(n) => !(1.0..=f64::from(weeks)).contains(&n),
        _ => true,
    });
    bad.then_some("badWeeks")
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
    split_dates(&block.get("dates"))
}

/// R1, R36: why a usual block can never apply, as a problem kind, or None when it can.
pub fn usual_block_refusal(block: &Value) -> Answer<Option<&'static str>> {
    let repeat = repeat_of(block);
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
        let dates = dates_of(block);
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
pub fn block_applies_in(block: &Value, date: &Value, center: &Value) -> Answer<bool> {
    if !block.truthy() || !is_date(date) || usual_block_refusal(block)?.is_some() {
        return Ok(false);
    }
    if weeks_refusal(block, cycle_weeks(center)).is_some() {
        return Ok(false);
    }
    Ok(
        repeats_onto(block, date, weekday_of(date)?)
            && in_week(block, week_of_cycle(center, date)?),
    )
}

/// block_applies_in for a block already known to be usable, the date's weekday known.
pub fn repeats_onto(block: &Value, date: &Value, weekday: i32) -> bool {
    let (from, until) = (block.get("effectiveFrom"), block.get("effectiveUntil"));
    if from.truthy() && date.lt(&from) {
        return false;
    }
    if until.truthy() && date.gt(&until) {
        return false;
    }
    if repeat_of(block).is("dates") {
        return dates_of(block).iter().any(|d| d.same_zero(date));
    }
    whole_number(&block.get("weekday")).same(&Value::Number(f64::from(weekday)))
}

/// R36: how a block repeats, as the dates it lands on: 'weekly', or 'dates:' and its chosen dates,
/// sorted, each once. A repeat Kvell doesn't know is kept as typed. R45: a weekly block in certain weeks
/// is 'weeks:' and its weeks, in order, each once.
pub fn repeat_landing(block: &Value) -> Value {
    let repeat = repeat_of(block);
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
    for d in dates_of(block) {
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
pub fn blocks_meet_in(a: &Value, b: &Value, center: &Value) -> Answer<bool> {
    if usual_block_refusal(a)?.is_some() || usual_block_refusal(b)?.is_some() {
        return Ok(false);
    }
    let weeks = cycle_weeks(center);
    if weeks_refusal(a, weeks).is_some() || weeks_refusal(b, weeks).is_some() {
        return Ok(false);
    }
    if weeks > 1 && !repeat_of(a).is("dates") && !repeat_of(b).is("dates") {
        let shared = (1..=weeks).any(|w| in_week(a, Some(w)) && in_week(b, Some(w)));
        if !shared {
            return Ok(false);
        }
    }
    if let Some(chosen) = [a, b].into_iter().find(|x| repeat_of(x).is("dates")) {
        for d in dates_of(chosen) {
            if block_applies_in(a, &d, center)? && block_applies_in(b, &d, center)? {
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
        if block_applies_in(a, &d, center)? && block_applies_in(b, &d, center)? {
            return Ok(true);
        }
    }
    Ok(false)
}

/// R37 (D154): a usual block of kind "available": when a teacher can be called in. It places nobody.
pub fn is_availability(block: &Value) -> bool {
    block.get("kind").is("available")
}

/// R23: whether a special day (or a program's day, R27) applies on a date: its own date, and when it
/// repeats, every week on that weekday up to and including its repeat-until date, except the dates skipped.
pub fn special_day_occurs(d: &Value, date: &Value) -> Answer<bool> {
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

/// R38: the teacher has an absence on the date with no times: away the whole day.
pub fn absent_all_day(data: &Value, date: &Value, teacher_id: &Value) -> Answer<bool> {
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
