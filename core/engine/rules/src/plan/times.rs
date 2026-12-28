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
        left = less(left, out, back);
    }
    left
}

/// Stretches less the time from `out` to `back`.
fn less(stretches: Vec<(i32, i32)>, out: i32, back: i32) -> Vec<(i32, i32)> {
    stretches
        .into_iter()
        .flat_map(|(from, to)| [(from, to.min(out)), (from.max(back), to)])
        .filter(|(s, e)| e > s)
        .collect()
}

/// `without_absences`, less any time the teacher can't be here (R61) too.
pub fn when_here(ctx: &Ctx, teacher_id: &Value, stretches: &[(i32, i32)]) -> Vec<(i32, i32)> {
    ctx.not_here.iter().filter(|n| n.0.same(teacher_id)).fold(
        without_absences(ctx, teacher_id, stretches),
        |left, &(_, out, back)| less(left, out, back),
    )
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::PlainOrder;
    use crate::json::{decode, parse};

    fn val(json: &str) -> Value {
        decode(&parse(json).unwrap())
    }

    /// Bea works two shifts (08:00 to 12:00 and 13:00 to 17:00), Al has covers only (09:00 to 10:00 and 09:30
    /// to 11:00, which join, and 14:00 to 16:00), Cy has nothing; with the absences given for 2026-01-05.
    fn day(absences: &str) -> Work {
        let data = val(&format!(
            r#"{{ "center": {{ "openTime": "07:00", "closeTime": "18:00" }},
                 "rooms": [{{ "id": "r1", "childCount": 0, "ageGroupIds": ["g"] }}],
                 "ageGroups": [{{ "id": "g", "childrenPerTeacher": 4 }}],
                 "teachers": [{{ "id": "bea" }}, {{ "id": "al" }}, {{ "id": "cy" }}],
                 "usualBlocks": [
                   {{ "id": "b1", "teacherId": "bea", "kind": "room", "roomId": "r1", "weekday": 1, "start": "08:00", "end": "12:00" }},
                   {{ "id": "b2", "teacherId": "bea", "kind": "room", "roomId": "r1", "weekday": 1, "start": "13:00", "end": "17:00" }}],
                 "covers": [
                   {{ "id": "c1", "teacherId": "al", "roomId": "r1", "date": "2026-01-05", "start": "09:00", "end": "10:00" }},
                   {{ "id": "c2", "teacherId": "al", "roomId": "r1", "date": "2026-01-05", "start": "09:30", "end": "11:00" }},
                   {{ "id": "c3", "teacherId": "al", "roomId": "r1", "date": "2026-01-05", "start": "14:00", "end": "16:00" }}],
                 "absences": {absences} }}"#
        ));
        crate::plan::analyse(&data, &"2026-01-05".into(), &PlainOrder).unwrap()
    }

    fn absence(who: &str, start: &str, end: &str) -> Absence {
        Absence::read(&val(&format!(
            r#"{{ "id": "x", "teacherId": "{who}", "date": "2026-01-05", "start": {start}, "end": {end} }}"#
        )))
    }

    fn one(from: i32, to: i32, shift: bool, cover: bool, start_given: bool) -> Counted {
        Counted::OneTime {
            from,
            to,
            shift,
            cover,
            start_given,
        }
    }

    /// R3, R11, R39: how an absence counts, by the teacher's shifts that day.
    #[test]
    fn an_absence_counts_by_the_shift_its_time_falls_in() {
        let work = day("[]");
        let ctx = &work.ctx;
        let counted =
            |who: &str, start: &str, end: &str| absence_counted(ctx, &absence(who, start, end));
        // Bea, two usual shifts (480 to 720, 780 to 1020): a start takes the shift it falls in, up to but
        // not at its end, else the next; an end the shift it falls in, after its start, else the one before;
        // with none that way, from the start to the day's end or from the day's start to the end.
        assert_eq!(
            counted("bea", r#""09:00""#, "null"),
            one(480, 720, true, false, true)
        );
        assert_eq!(
            counted("bea", r#""12:00""#, "null"),
            one(780, 1020, true, false, true)
        );
        assert_eq!(
            counted("bea", r#""17:00""#, "null"),
            one(1020, 1440, false, false, true)
        );
        assert_eq!(
            counted("bea", "null", r#""12:00""#),
            one(480, 720, true, false, false)
        );
        assert_eq!(
            counted("bea", "null", r#""13:00""#),
            one(480, 720, true, false, false)
        );
        assert_eq!(
            counted("bea", "null", r#""08:00""#),
            one(0, 480, false, false, false)
        );
        // Al, covers only (540 to 600, 570 to 660, 840 to 960): every cover holding the time, joined, and
        // never the next or the one before. A start is held from a cover's start up to, not at, its end; an
        // end after a cover's start up to and at its end.
        assert_eq!(
            counted("al", r#""09:00""#, "null"),
            one(540, 600, true, true, true)
        );
        assert_eq!(
            counted("al", r#""09:30""#, "null"),
            one(540, 660, true, true, true)
        );
        assert_eq!(
            counted("al", r#""10:00""#, "null"),
            one(570, 660, true, true, true)
        );
        assert_eq!(
            counted("al", r#""10:30""#, "null"),
            one(570, 660, true, true, true)
        );
        assert_eq!(
            counted("al", r#""11:00""#, "null"),
            one(660, 1440, false, false, true)
        );
        assert_eq!(
            counted("al", r#""14:00""#, "null"),
            one(840, 960, true, true, true)
        );
        assert_eq!(
            counted("al", "null", r#""10:00""#),
            one(540, 660, true, true, false)
        );
        assert_eq!(
            counted("al", "null", r#""09:30""#),
            one(540, 600, true, true, false)
        );
        assert_eq!(
            counted("al", "null", r#""11:00""#),
            one(570, 660, true, true, false)
        );
        assert_eq!(
            counted("al", "null", r#""09:00""#),
            one(0, 540, false, false, false)
        );
        // Cy, no shift at all.
        assert_eq!(
            counted("cy", r#""09:00""#, "null"),
            one(540, 1440, false, false, true)
        );
        assert_eq!(
            counted("cy", "null", r#""09:00""#),
            one(0, 540, false, false, false)
        );
        // Both times: as they are; neither: the whole day, whatever else it holds.
        assert_eq!(
            counted("bea", r#""09:00""#, r#""10:00""#),
            Counted::Times(540, 600)
        );
        assert_eq!(
            counted("bea", r#""10:00""#, r#""09:00""#),
            Counted::Unusable("endNotAfterStart")
        );
        assert_eq!(
            counted("bea", r#""09:00""#, r#""09:03""#),
            Counted::Unusable("notOnFiveMinutes")
        );
        assert_eq!(counted("bea", "null", "null"), Counted::WholeDay);
        assert_eq!(counted("bea", r#""""#, r#""""#), Counted::WholeDay);
        // One time that is no time to begin or end an absence, or no time at all.
        assert_eq!(
            counted("bea", r#""24:00""#, "null"),
            Counted::Unusable("notATime")
        );
        assert_eq!(
            counted("bea", "null", r#""00:00""#),
            Counted::Unusable("notATime")
        );
        assert_eq!(
            counted("bea", r#""08:03""#, "null"),
            Counted::Unusable("notOnFiveMinutes")
        );
        assert_eq!(
            counted("bea", r#""x""#, "null"),
            Counted::Unusable("notATime")
        );
        assert_eq!(
            counted("bea", r#""0""#, "null"),
            Counted::Unusable("notATime")
        );
        assert_eq!(
            counted("bea", "null", r#""x""#),
            Counted::Unusable("notATime")
        );
    }

    /// R3: stretches less the time a teacher is absent.
    #[test]
    fn a_teachers_absences_are_taken_out_of_their_stretches() {
        let stretches = [(480, 720), (780, 1020)];
        let without = |absences: &str| {
            let work = day(absences);
            without_absences(&work.ctx, &"bea".into(), &stretches)
        };
        let of = |start: &str, end: &str| {
            format!(
                r#"{{ "id": "x", "teacherId": "bea", "date": "2026-01-05", "start": {start}, "end": {end} }}"#
            )
        };
        assert_eq!(without("[]"), stretches.to_vec());
        assert_eq!(
            without(&format!("[{}]", of(r#""09:00""#, r#""10:00""#))),
            vec![(480, 540), (600, 720), (780, 1020)]
        );
        // An absence that is a whole stretch leaves none of it, and nothing empty.
        assert_eq!(
            without(&format!("[{}]", of(r#""08:00""#, r#""12:00""#))),
            vec![(780, 1020)]
        );
        // One time alone is the shift it falls in.
        assert_eq!(
            without(&format!("[{}]", of(r#""12:00""#, "null"))),
            vec![(480, 720)]
        );
        // Several, one of them whole-day: none left.
        assert_eq!(
            without(&format!(
                "[{}, {}]",
                of(r#""09:00""#, r#""10:00""#),
                of("null", "null")
            )),
            Vec::<(i32, i32)>::new()
        );
        // Times that can't be used count for nothing, and don't stop the ones that can.
        assert_eq!(
            without(&format!("[{}]", of(r#""08:03""#, "null"))),
            stretches.to_vec()
        );
        assert_eq!(
            without(&format!(
                "[{}, {}, {}]",
                of(r#""10:00""#, r#""09:00""#),
                of(r#""x""#, r#""y""#),
                of(r#""09:00""#, r#""10:00""#)
            )),
            vec![(480, 540), (600, 720), (780, 1020)]
        );
        // Another teacher's absence takes nothing out.
        assert_eq!(
            without(r#"[{ "id": "x", "teacherId": "al", "date": "2026-01-05" }]"#),
            stretches.to_vec()
        );
    }

    /// R11: a time range as slots: whole slots start from the start's, and the end's is rounded up.
    #[test]
    fn a_range_of_times_is_a_range_of_slots() {
        assert_eq!(slot_range(&"07:30".into(), &"09:00".into()), Ok((90, 108)));
        assert_eq!(slot_range(&"07:33".into(), &"09:03".into()), Ok((90, 109)));
        assert_eq!(slot_range(&"00:00".into(), &"24:00".into()), Ok((0, 288)));
        for (start, end, message) in [
            (Value::from("x"), Value::from("09:00"), "Not a time: x"),
            (
                Value::from("09:00"),
                Value::Undefined,
                "Not a time: undefined",
            ),
            (Value::from("0"), Value::from("09:00"), "Not a time: 0"),
        ] {
            assert_eq!(
                slot_range(&start, &end).map_err(|e| e.message),
                Err(message.to_string())
            );
        }
    }
}
