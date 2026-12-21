//! Time on the day planned: a teacher's hours, the stretches they can be placed in, and how an
//! absence counts against their shifts.

use super::*;

/// The hours a teacher works on a special day: those of the rooms their usual schedule puts them in that day.
pub(crate) fn teacher_hours(ctx: &Ctx, blocks: &[usize]) -> Hours {
    let mut ids = KeySet::new();
    for &b in blocks {
        let block = &ctx.all_blocks[b];
        if block.kind == BlockKind::Room {
            ids.add(block.room.clone());
        }
    }
    let rooms: Vec<Hours> = ids
        .values()
        .iter()
        .filter(|id| ctx.room_active(id))
        .map(|id| ctx.hours_for(id))
        .collect();
    if rooms.is_empty() {
        return ctx.center_hours();
    }
    let open: Vec<&Hours> = rooms.iter().filter(|h| !h.closed).collect();
    if open.is_empty() {
        return Hours {
            closed: true,
            ..ctx.center_hours()
        };
    }
    Hours {
        closed: false,
        open: open.iter().map(|h| h.open).min().unwrap_or(0),
        close: open.iter().map(|h| h.close).max().unwrap_or(0),
        usual_open: open.iter().map(|h| h.usual_open).min().unwrap_or(0),
        usual_close: open.iter().map(|h| h.usual_close).max().unwrap_or(0),
    }
}

/// The hours a usual block shrinks to on a special day (R2a).
fn shrink_hours(ctx: &Ctx, block: &UsualBlock, blocks: &[usize], own: Hours) -> Hours {
    if block.kind == BlockKind::Room {
        return ctx.hours_for(&block.room);
    }
    let in_on_shift = |b: &UsualBlock| {
        b.kind == BlockKind::OnShift
            && check_time_pair(&b.start, &b.end).is_none()
            && matches!((b.start.ok(), block.end.ok()), (Some(x), Some(y)) if x < y)
            && matches!((block.start.ok(), b.end.ok()), (Some(x), Some(y)) if x < y)
    };
    if block.kind == BlockKind::OnShift || blocks.iter().any(|&b| in_on_shift(&ctx.all_blocks[b])) {
        return ctx.center_hours();
    }
    own
}

/// The part of a usual block left after a special day narrows the hours, in slots (which may fall
/// between slots when the center's own hours are off the 5-minute marks). None when nothing is left.
pub(crate) fn clip(start: &Time, end: &Time, hours: Hours) -> Option<(f64, f64)> {
    if hours.closed {
        return None;
    }
    let mut from = start.ok()?;
    let mut to = end.ok()?;
    if hours.open > hours.usual_open {
        from = from.max(hours.open);
    }
    if hours.close < hours.usual_close {
        to = to.min(hours.close);
    }
    if to > from {
        Some((f64::from(from) / 5.0, f64::from(to) / 5.0))
    } else {
        None
    }
}

/// The slots of a range, as the rules step through them: only whole slots count, so a range that
/// starts between two slots places nobody.
pub(crate) fn slot_steps(from: f64, to: f64) -> std::ops::Range<usize> {
    if from.fract() != 0.0 || from >= to {
        return 0..0;
    }
    from as usize..(to.ceil() as usize).min(SLOTS)
}

/// R1, R2a, R11: the slots a usual block places its teacher in that day, as the plan places them.
pub(crate) fn usual_range(ctx: &Ctx, b: usize, blocks: &[usize], own: Hours) -> Option<(f64, f64)> {
    let block = &ctx.all_blocks[b];
    if check_time_pair(&block.start, &block.end).is_some() {
        return None;
    }
    if block.kind == BlockKind::Room && !ctx.room_active(&block.room) {
        return None;
    }
    clip(
        &block.start,
        &block.end,
        shrink_hours(ctx, block, blocks, own),
    )
}

/// R37: a teacher's "available" blocks that repeat onto the day, in minutes, joined where they overlap
/// or touch; None when they marked none.
pub fn available_blocks(ctx: &Ctx, teacher_id: &Value) -> Option<Vec<(i32, i32)>> {
    let mut times: Vec<(i32, i32)> = Vec::new();
    for (i, b) in ctx.all_blocks.iter().enumerate() {
        if b.teacher.same(teacher_id)
            && b.kind == BlockKind::Available
            && ctx.block_applies(i)
            && check_time_pair(&b.start, &b.end).is_none()
        {
            times.push((b.start.ok().unwrap_or(0), b.end.ok().unwrap_or(0)));
        }
    }
    if times.is_empty() {
        return None;
    }
    sort_by(&mut times, |a, b| a.0.cmp(&b.0).then(a.1.cmp(&b.1)));
    let mut joined: Vec<(i32, i32)> = Vec::new();
    for (from, to) in times {
        match joined.last_mut() {
            Some(last) if from <= last.1 => last.1 = last.1.max(to),
            _ => joined.push((from, to)),
        }
    }
    Some(joined)
}

/// Stretches in minutes, less any time the teacher is absent that day (R3: a whole-day absence leaves none).
pub fn without_absences(
    ctx: &Ctx,
    teacher_id: &Value,
    stretches: &[(i32, i32)],
) -> Vec<(i32, i32)> {
    let mut left = stretches.to_vec();
    for a in ctx
        .absences
        .iter()
        .filter(|a| a.teacher_id.same(teacher_id))
    {
        let (out, back) = match absence_counted(ctx, a) {
            Counted::WholeDay => return Vec::new(),
            Counted::Times(from, to) | Counted::OneTime { from, to, .. } => (from, to),
            Counted::Unusable(_) => continue,
        };
        left = left
            .into_iter()
            .flat_map(|(from, to)| [(from, to.min(out)), (from.max(back), to)])
            .filter(|(s, e)| e > s)
            .collect();
    }
    left
}

/// How an absence counts that day (R3, R11, R39), in minutes.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Counted {
    /// No times: the whole day (R3).
    WholeDay,
    /// Both times, usable.
    Times(i32, i32),
    /// Only one of its two times (R39, D174): the whole shift its time falls in (`shift`), or, with no
    /// shift that way, from the time to the day's end (a start) or from the day's start to it (an end).
    OneTime {
        from: i32,
        to: i32,
        shift: bool,
        /// The shift is the teacher's covers holding the time (no usual block that day).
        cover: bool,
        start_given: bool,
    },
    /// Times that can't be used (R11): the absence counts for nothing, and why.
    Unusable(&'static str),
}

/// R39 (D174): a teacher's shifts that day, in minutes: each stretch their usual blocks place them (a
/// room, a break, planning or on shift), joined where they meet, so a shift has time off on either side.
/// They leave out what the plan leaves out: blocks cut to a special day's hours (R2a), a room inactive or
/// closed that day (R12), a closed day (R2), an inactive teacher (R5). Covers never change them, so a
/// cover assigned after an absence never moves the shift it counts. Only a teacher no usual block places
/// that day (a substitute, or anyone on a closed day with a special program's cover, R30) has their
/// covers as shifts.
pub fn shifts(ctx: &Ctx, teacher_id: &Value) -> Vec<(i32, i32)> {
    ctx.shifts
        .get(teacher_id)
        .map(|(s, _)| s.clone())
        .unwrap_or_default()
}

/// R39: whether a teacher's shifts that day are their covers (no usual block places them that day).
pub fn shifts_are_covers(ctx: &Ctx, teacher_id: &Value) -> bool {
    ctx.shifts.get(teacher_id).is_some_and(|(_, c)| *c)
}

/// The stretches of a teacher's day where they are placed, in minutes.
pub(crate) fn placed_stretches(slots: &[Whereabouts]) -> Vec<(i32, i32)> {
    let mut out: Vec<(i32, i32)> = Vec::new();
    for (i, place) in slots.iter().enumerate() {
        if place.kind == WhereKind::None {
            continue;
        }
        let (from, to) = (i as i32 * SLOT_MINUTES, (i as i32 + 1) * SLOT_MINUTES);
        match out.last_mut() {
            Some(last) if last.1 == from => last.1 = to,
            _ => out.push((from, to)),
        }
    }
    out
}

/// R3, R11, R39: how an absence counts that day. One with only a start takes the shift that start falls
/// in (from its start up to, not at, its end), else the next one; one with only an end takes the shift
/// that end falls in (after its start, up to and at its end), else the one before. Never more than one
/// shift, so never the teacher's other shift. With no shift that way, it runs from the start to the
/// day's end, or from the day's start to the end. Its one time must be a time on a 5-minute mark (R11).
pub fn absence_counted(ctx: &Ctx, absence: &Absence) -> Counted {
    let (start, end) = (&absence.start, &absence.end);
    let start_given = start.given();
    if absence.whole_day() {
        return Counted::WholeDay;
    }
    if start_given && end.given() {
        return match check_time_pair(start, end) {
            Some(refused) => Counted::Unusable(refused),
            None => Counted::Times(start.ok().unwrap_or(0), end.ok().unwrap_or(0)),
        };
    }
    let Some(at) = (if start_given { start } else { end }).ok() else {
        return Counted::Unusable("notATime");
    };
    if at % SLOT_MINUTES != 0 {
        return Counted::Unusable("notOnFiveMinutes");
    }
    let day = 24 * 60;
    if (start_given && at >= day) || (!start_given && at <= 0) {
        // A start at midnight at the day's end, or an end at midnight at its start, is no time to
        // begin or end an absence that day.
        return Counted::Unusable("notATime");
    }
    let shifts = shifts(ctx, &absence.teacher_id);
    let cover = shifts_are_covers(ctx, &absence.teacher_id);
    let found = if cover {
        // Covers standing in for shifts: every cover holding the time, joined (they all hold it, so they
        // meet), never the next or the one before, so a cover assigned later never moves or shrinks the
        // absence unless it holds the time itself, and then only widens it.
        let holding = |&&(from, to): &&(i32, i32)| {
            if start_given {
                from <= at && at < to
            } else {
                from < at && at <= to
            }
        };
        shifts
            .iter()
            .filter(holding)
            .fold(None, |joined, &(from, to)| match joined {
                None => Some((from, to)),
                Some((a, b)) => Some((a.min(from), b.max(to))),
            })
    } else if start_given {
        shifts.iter().find(|(_, to)| at < *to).copied()
    } else {
        shifts.iter().rev().find(|(from, _)| *from < at).copied()
    };
    let (from, to, shift) = match found {
        Some((from, to)) => (from, to, true),
        None if start_given => (at, day, false),
        None => (0, at, false),
    };
    Counted::OneTime {
        from,
        to,
        shift,
        cover: cover && shift,
        start_given,
    }
}

pub(crate) fn applying_blocks(ctx: &Ctx, teacher_id: &Value) -> Vec<usize> {
    ctx.blocks_by_teacher
        .get(teacher_id)
        .map(|bs| {
            bs.iter()
                .copied()
                .filter(|&b| ctx.block_applies(b))
                .collect()
        })
        .unwrap_or_default()
}

pub fn slot_range(start: &Value, end: &Value) -> Answer<(usize, usize)> {
    slot_range_of(&Time::read(start), &Time::read(end))
}

/// `slot_range` for two times already read.
pub fn slot_range_of(start: &Time, end: &Time) -> Answer<(usize, usize)> {
    let (s, e) = (start.get()?, end.get()?);
    Ok((
        (s / SLOT_MINUTES) as usize,
        ((e + SLOT_MINUTES - 1) / SLOT_MINUTES) as usize,
    ))
}

/// R11: whether a record's id and times (already read) are usable, flagging it when not, and when outside opening hours.
pub(crate) fn valid_times(
    ctx: &mut Ctx,
    id: &Value,
    start: &Time,
    end: &Time,
    record_kind: &str,
    hours: (i32, i32),
) -> bool {
    if let Some(reason) = check_time_pair(start, end) {
        ctx.problem(vec![
            ("rule", s("R11")),
            ("kind", s(reason)),
            ("recordKind", s(record_kind)),
            ("recordId", id.clone()),
        ]);
        return false;
    }
    let (start, end) = (start.ok().unwrap_or(0), end.ok().unwrap_or(0));
    if start < hours.0 || end > hours.1 {
        ctx.problem(vec![
            ("rule", s("R11")),
            ("kind", s("outsideOpeningHours")),
            ("recordKind", s(record_kind)),
            ("recordId", id.clone()),
        ]);
    }
    true
}

/// Principle 7: the readings before step 2, kept to show the typed ones answer the same.
#[cfg(test)]
mod step_2 {
    use super::*;

    fn old_clip(block: &Value, hours: Hours) -> Option<(f64, f64)> {
        if hours.closed {
            return None;
        }
        let mut from = to_minutes(&block.get("start")).ok()?;
        let mut to = to_minutes(&block.get("end")).ok()?;
        if hours.open > hours.usual_open {
            from = from.max(hours.open);
        }
        if hours.close < hours.usual_close {
            to = to.min(hours.close);
        }
        if to > from {
            Some((f64::from(from) / 5.0, f64::from(to) / 5.0))
        } else {
            None
        }
    }

    #[test]
    fn clip_and_slot_range_read_as_before() {
        let one = |v: &str| list(vec![v.into()]);
        let values: Vec<Value> = vec![
            Value::Undefined,
            Value::Null,
            "".into(),
            "0".into(),
            "07:30".into(),
            "09:00".into(),
            "12:00".into(),
            "24:00".into(),
            "07:33".into(),
            "7:30".into(),
            one("08:00"),
            Value::Number(730.0),
            Value::Bool(true),
        ];
        let hours = [
            Hours {
                closed: true,
                open: 0,
                close: 0,
                usual_open: 0,
                usual_close: 0,
            },
            Hours {
                closed: false,
                open: 0,
                close: 1440,
                usual_open: 0,
                usual_close: 1440,
            },
            Hours {
                closed: false,
                open: 600,
                close: 1440,
                usual_open: 0,
                usual_close: 1440,
            },
            Hours {
                closed: false,
                open: 0,
                close: 650,
                usual_open: 0,
                usual_close: 1440,
            },
            Hours {
                closed: false,
                open: 543,
                close: 647,
                usual_open: 480,
                usual_close: 1000,
            },
        ];
        for a in &values {
            for b in &values {
                let block = record(vec![("start", a.clone()), ("end", b.clone())]);
                for h in hours {
                    assert_eq!(
                        clip(&Time::read(a), &Time::read(b), h),
                        old_clip(&block, h),
                        "{a:?} {b:?}"
                    );
                }
                let old = to_minutes(a).and_then(|s| to_minutes(b).map(|e| (s, e)));
                let new = slot_range(a, b);
                assert_eq!(
                    new.map_err(|e| e.message),
                    old.map(|(s, e)| (
                        (s / SLOT_MINUTES) as usize,
                        ((e + SLOT_MINUTES - 1) / SLOT_MINUTES) as usize
                    ))
                    .map_err(|e| e.message)
                );
            }
        }
    }
}

/// Principle 7: the readings before step 4 (an absence read from its record each time it is asked about),
/// kept to show the typed ones answer the same.
#[cfg(test)]
mod step_4 {
    use super::*;
    use crate::PlainOrder;
    use crate::json::parse;

    /// R3, R11, R39 as it was written: from the absence's record.
    fn old_absence_counted(ctx: &Ctx, absence: &Value) -> Counted {
        let (start, end) = (
            Time::read(absence.get_ref("start")),
            Time::read(absence.get_ref("end")),
        );
        let start_given = start.given();
        if !start_given && !end.given() {
            return Counted::WholeDay;
        }
        if start_given && end.given() {
            return match check_time_pair(&start, &end) {
                Some(refused) => Counted::Unusable(refused),
                None => Counted::Times(start.ok().unwrap_or(0), end.ok().unwrap_or(0)),
            };
        }
        let Some(at) = (if start_given { &start } else { &end }).ok() else {
            return Counted::Unusable("notATime");
        };
        if at % SLOT_MINUTES != 0 {
            return Counted::Unusable("notOnFiveMinutes");
        }
        let day = 24 * 60;
        if (start_given && at >= day) || (!start_given && at <= 0) {
            // A start at midnight at the day's end, or an end at midnight at its start, is no time to
            // begin or end an absence that day.
            return Counted::Unusable("notATime");
        }
        let teacher_id = absence.get("teacherId");
        let shifts = shifts(ctx, &teacher_id);
        let cover = shifts_are_covers(ctx, &teacher_id);
        let found = if cover {
            // Covers standing in for shifts: every cover holding the time, joined (they all hold it, so they
            // meet), never the next or the one before, so a cover assigned later never moves or shrinks the
            // absence unless it holds the time itself, and then only widens it.
            let holding = |&&(from, to): &&(i32, i32)| {
                if start_given {
                    from <= at && at < to
                } else {
                    from < at && at <= to
                }
            };
            shifts
                .iter()
                .filter(holding)
                .fold(None, |joined, &(from, to)| match joined {
                    None => Some((from, to)),
                    Some((a, b)) => Some((a.min(from), b.max(to))),
                })
        } else if start_given {
            shifts.iter().find(|(_, to)| at < *to).copied()
        } else {
            shifts.iter().rev().find(|(from, _)| *from < at).copied()
        };
        let (from, to, shift) = match found {
            Some((from, to)) => (from, to, true),
            None if start_given => (at, day, false),
            None => (0, at, false),
        };
        Counted::OneTime {
            from,
            to,
            shift,
            cover: cover && shift,
            start_given,
        }
    }
    /// Stretches less the time a teacher is absent, as it was written.
    fn old_without_absences(
        ctx: &Ctx,
        absences: &[Value],
        teacher_id: &Value,
        stretches: &[(i32, i32)],
    ) -> Vec<(i32, i32)> {
        let mut left = stretches.to_vec();
        for a in absences
            .iter()
            .filter(|a| a.get("teacherId").same(teacher_id))
        {
            let (out, back) = match old_absence_counted(ctx, a) {
                Counted::WholeDay => return Vec::new(),
                Counted::Times(from, to) | Counted::OneTime { from, to, .. } => (from, to),
                Counted::Unusable(_) => continue,
            };
            left = left
                .into_iter()
                .flat_map(|(from, to)| [(from, to.min(out)), (from.max(back), to)])
                .filter(|(s, e)| e > s)
                .collect();
        }
        left
    }

    fn times() -> Vec<Value> {
        let one = |v: &str| list(vec![v.into()]);
        vec![
            Value::Undefined,
            Value::Null,
            "".into(),
            "0".into(),
            "00:00".into(),
            "07:00".into(),
            "08:03".into(),
            "09:00".into(),
            "12:00".into(),
            "14:00".into(),
            "24:00".into(),
            one("09:00"),
            Value::Number(900.0),
            Value::Bool(true),
        ]
    }

    /// A center where t1 works two shifts, t2 has covers only (a substitute), t3 nothing; absences for
    /// all three in every pairing of odd times.
    #[test]
    fn counting_an_absence_and_taking_it_out_of_stretches_read_as_before() {
        let times = times();
        let mut records = Vec::new();
        for who in ["t1", "t2", "t3"] {
            for (i, a) in times.iter().enumerate() {
                for (j, b) in times.iter().enumerate() {
                    records.push(record(vec![
                        ("id", format!("{who}-{i}-{j}").as_str().into()),
                        ("teacherId", who.into()),
                        ("date", "2026-01-05".into()),
                        ("start", a.clone()),
                        ("end", b.clone()),
                    ]));
                }
            }
        }
        let mut data = parse(
            r#"{ "center": { "openTime": "07:00", "closeTime": "18:00" },
                 "rooms": [{ "id": "r1", "childCount": 0, "ageGroupIds": ["g"] }],
                 "ageGroups": [{ "id": "g", "childrenPerTeacher": 4 }],
                 "teachers": [{ "id": "t1" }, { "id": "t2" }, { "id": "t3" }],
                 "usualBlocks": [
                   { "id": "b1", "teacherId": "t1", "kind": "room", "roomId": "r1", "weekday": 1, "start": "08:00", "end": "12:00" },
                   { "id": "b2", "teacherId": "t1", "kind": "room", "roomId": "r1", "weekday": 1, "start": "13:00", "end": "17:00" }],
                 "covers": [
                   { "id": "c1", "teacherId": "t2", "roomId": "r1", "date": "2026-01-05", "start": "09:00", "end": "10:00" },
                   { "id": "c2", "teacherId": "t2", "roomId": "r1", "date": "2026-01-05", "start": "09:30", "end": "11:00" },
                   { "id": "c3", "teacherId": "t2", "roomId": "r1", "date": "2026-01-05", "start": "14:00", "end": "16:00" }] }"#,
        )
        .unwrap();
        data = data.with("absences", list(records.clone()));
        let date = Value::from("2026-01-05");
        let work = crate::plan::analyse(&data, &date, &PlainOrder).unwrap();
        let ctx = &work.ctx;
        assert_eq!(ctx.absences.len(), records.len());
        let mut counted = std::collections::HashSet::new();
        for rec in &records {
            let old = old_absence_counted(ctx, rec);
            assert_eq!(
                absence_counted(ctx, &Absence::read(rec)),
                old,
                "{}",
                crate::json::stringify(rec).unwrap()
            );
            counted.insert(std::mem::discriminant(&old));
        }
        // Every way an absence counts was met.
        assert_eq!(counted.len(), 4);
        // Taking them out of stretches, in the order the plan keeps them.
        let kept = sort_records(&list(records)).unwrap();
        for who in ["t1", "t2", "t3"] {
            let who = Value::from(who);
            for stretches in [
                vec![(0, 1440)],
                vec![(480, 720), (780, 1020)],
                vec![(0, 300), (540, 600), (1000, 1100)],
                vec![],
            ] {
                assert_eq!(
                    without_absences(ctx, &who, &stretches),
                    old_without_absences(ctx, &kept, &who, &stretches)
                );
            }
        }
    }
}
