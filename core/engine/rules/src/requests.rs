//! R47 (D195, D197, D204): the checks on a time-off request. The teacher form refuses only on facts
//! about dates (closed days, too little notice, no-new-time-off days), which say nothing about who works
//! at the center; everything about the person or the room is a note for the admin, who decides.

use crate::Answer;
use crate::dates::{
    Time, add_days, check_time_pair, day_number, is_date, to_minutes, whole_between, whole_number,
};
use crate::order::TextOrder;
use crate::plan::{CenterRecords, prepare_day, room_blocks_of};
use crate::records::{special_days_on, why_closed};
use crate::value::{KeySet, Value, list, number, record};

/// FORM-4: a request asks for up to 60 days after its first.
const MOST_DAYS: i64 = 60;

/// The start and end of a time in minutes, or None when the times can't be read.
fn time_span(start: &Time, end: &Time) -> Option<(i32, i32)> {
    if check_time_pair(start, end).is_some() {
        return None;
    }
    Some((start.ok()?, end.ok()?))
}

/// `time_span` of a request's two times as sent.
fn span(start: &Value, end: &Value) -> Option<(i32, i32)> {
    time_span(&Time::read(start), &Time::read(end))
}

/// The part two spans share, or None when they don't meet.
fn overlap(a: (i32, i32), b: (i32, i32)) -> Option<(i32, i32)> {
    let (s, e) = (a.0.max(b.0), a.1.min(b.1));
    (s < e).then_some((s, e))
}

/// R47: what a request runs into, in this order, each { check, refuses, ... }:
/// - `closed`: every day it asks for is closed (R34); then nothing else is checked.
/// - `noNewTimeOff`, with `dates`: its open days on which a special day marked `noNewTimeOff` falls
///   (R23); refuses unless the request is for sick time (D204).
/// - `notice`, with `hours`: it was sent (`sent`: { date, time } on the center's clock) fewer than the
///   center's `noticeHours` (a whole number from 1) before its first open day starts (its start time,
///   else the center's opening time, else midnight); `hours` is the whole hours given, 0 once it has
///   begun. Never for sick time (D197), nor when the center sets no notice or the time sent is unknown.
/// - `roomOut`, with `roomIds`: only when the center sets `noteRoomOut` and the request names its
///   teacher: the rooms where, on one of its open days and in its time, the teacher is usually in and
///   another teacher usually in that room at that time has an absence. Never refuses.
///
/// `request` is { teacherId, startDate, endDate, start, end, sick }; both times blank is the whole day.
/// A request whose first day isn't a date runs into nothing.
pub fn request_checks(
    data: &Value,
    request: &Value,
    sent: &Value,
    order: &dyn TextOrder,
) -> Answer<Value> {
    let center = data.get("center");
    let first = request.get("startDate");
    if !is_date(&first) {
        return Ok(list(vec![]));
    }
    let end = request.get("endDate");
    let mut last = if is_date(&end) && end.gt(&first) {
        end
    } else {
        first.clone()
    };
    let most = Value::from(add_days(&first, MOST_DAYS)?);
    if last.gt(&most) {
        last = most;
    }
    let mut open = Vec::new();
    let mut date = first.clone();
    while date.le(&last) {
        if why_closed(&center, &date)?.is_null() {
            open.push(date.clone());
        }
        date = Value::from(add_days(&date, 1)?);
    }
    if open.is_empty() {
        return Ok(list(vec![record(vec![
            ("check", Value::from("closed")),
            ("refuses", Value::Bool(true)),
        ])]));
    }
    let sick = request.get("sick").truthy();
    let mut out = Vec::new();

    let mut no_new = Vec::new();
    for d in &open {
        if special_days_on(&center.get("specialDays"), d)?
            .iter()
            .any(|s| s.get("noNewTimeOff").truthy())
        {
            no_new.push(d.clone());
        }
    }
    if !no_new.is_empty() {
        out.push(record(vec![
            ("check", Value::from("noNewTimeOff")),
            ("dates", list(no_new)),
            ("refuses", Value::Bool(!sick)),
        ]));
    }

    let notice = whole_number(&center.get("noticeHours"));
    if !sick && whole_between(&notice, 1.0, 9999.0) {
        let sent_date = sent.get("date");
        let sent_time = sent.get("time");
        let starts = [request.get("start"), center.get("openTime")]
            .into_iter()
            .find_map(|t| to_minutes(&t).ok())
            .unwrap_or(0);
        if let (Some(from), Some(to), Ok(at)) = (
            sent_date.as_str().and_then(day_number),
            open[0].as_str().and_then(day_number),
            to_minutes(&sent_time),
        ) {
            let minutes = (to - from) * 1440 + i64::from(starts) - i64::from(at);
            if (minutes as f64) < notice.to_number() * 60.0 {
                out.push(record(vec![
                    ("check", Value::from("notice")),
                    ("hours", number((minutes.max(0) / 60) as f64)),
                    ("refuses", Value::Bool(true)),
                ]));
            }
        }
    }

    let me = request.get("teacherId");
    if matches!(center.get("noteRoomOut"), Value::Bool(true)) && me.truthy() {
        let asked = span(&request.get("start"), &request.get("end")).unwrap_or((0, 1440));
        let mut rooms = KeySet::new();
        let records = CenterRecords::read(data)?;
        for d in &open {
            let ctx = prepare_day(&records, d, order)?;
            let blocks = room_blocks_of(&ctx);
            // The other teachers' absences that day, as spans: whole day when neither time is given.
            let away = |who: &Value| -> Vec<(i32, i32)> {
                ctx.absences
                    .iter()
                    .filter(|a| a.teacher_id.same(who))
                    .filter_map(|a| {
                        if a.whole_day() {
                            Some((0, 1440))
                        } else {
                            time_span(&a.start, &a.end)
                        }
                    })
                    .collect()
            };
            for mine in blocks.iter().filter(|b| b.teacher.same(&me)) {
                let Some(here) = time_span(&mine.start, &mine.end).and_then(|s| overlap(s, asked))
                else {
                    continue;
                };
                for other in blocks
                    .iter()
                    .filter(|b| b.room.same(&mine.room) && !b.teacher.same(&me))
                {
                    let Some(both) =
                        time_span(&other.start, &other.end).and_then(|s| overlap(s, here))
                    else {
                        continue;
                    };
                    if away(&other.teacher)
                        .into_iter()
                        .any(|a| overlap(a, both).is_some())
                    {
                        rooms.add(mine.room.clone());
                    }
                }
            }
        }
        if !rooms.is_empty() {
            out.push(record(vec![
                ("check", Value::from("roomOut")),
                ("roomIds", list(rooms.values())),
                ("refuses", Value::Bool(false)),
            ]));
        }
    }
    Ok(list(out))
}

#[cfg(test)]
mod step_2 {
    use super::*;
    use crate::dates::check_times;

    /// Principle 7: `span` as it read before step 2.
    fn old_span(start: &Value, end: &Value) -> Option<(i32, i32)> {
        if check_times(start, end).is_some() {
            return None;
        }
        Some((to_minutes(start).ok()?, to_minutes(end).ok()?))
    }

    #[test]
    fn span_reads_as_before() {
        let values: Vec<Value> = vec![
            Value::Undefined,
            Value::Null,
            "0".into(),
            "07:30".into(),
            "09:00".into(),
            "09:03".into(),
            "24:00".into(),
            list(vec!["08:00".into()]),
            Value::Number(800.0),
        ];
        for a in &values {
            for b in &values {
                assert_eq!(span(a, b), old_span(a, b), "{a:?} {b:?}");
            }
        }
    }
}
