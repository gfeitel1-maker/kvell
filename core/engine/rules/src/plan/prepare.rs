//! Preparing a day (R1 to R38): the records read, checked and narrowed to the date planned: usual
//! blocks that apply, one-day changes, new hours, meetings, special days and special programs.

use super::*;

/// The day prepared from the records as sent.
pub fn prepare(data: &Value, date: &Value, order: &dyn TextOrder) -> Answer<Ctx> {
    prepare_day(&CenterRecords::read(data)?, date, order)
}

/// One day of a center (audit step 6): what the date makes of records read once. What is wrong with them is
/// raised here, in the order the rules always have: the date, the center's times, its lists, then the
/// date's own.
pub fn prepare_day(records: &CenterRecords, date: &Value, order: &dyn TextOrder) -> Answer<Ctx> {
    let center = &records.center;
    let weekday = weekday_of(date)?;
    let usual_open = center.open.get()?;
    let usual_close = center.close.get()?;
    let lists = records.lists.as_ref().map_err(Clone::clone)?;
    let mut early = Problems::default();
    for p in &lists.problems {
        early.push(p.clone());
    }
    let on_date = |key: &str| -> Answer<Vec<Value>> {
        let all = records.data.get(key).or_else(list(vec![]));
        let mut mine = Vec::new();
        for r in items(&all)? {
            if field(r, "date")?.same(date) {
                mine.push(r.clone());
            }
        }
        sort_records(&list(mine))
    };
    let absences = on_date("absences")?.iter().map(Absence::read).collect();
    // R29: a cover names a room or a special program; inside the rules both are its place.
    let covers = on_date("covers")?.iter().map(Cover::read).collect();
    let overrides = on_date("overrides")?;
    let mut not_here = Vec::new();
    for r in on_date("notHere")? {
        let (start, end) = (Time::read(r.get_ref("start")), Time::read(r.get_ref("end")));
        // R61: times that can't be used count for nothing, and are said.
        if let Some(refused) = check_time_pair(&start, &end) {
            early.add(vec![
                ("rule", s("R61")),
                ("kind", s(refused)),
                ("teacherId", r.get("teacherId")),
                ("recordKind", s("notHere")),
            ]);
            continue;
        }
        not_here.push((r.get("teacherId"), start.get()?, end.get()?));
    }
    let day_changes = on_date("dayChanges")?;
    let mut ctx = Ctx {
        // R2: a weekday the center isn't open (special days may close more, below).
        closed: !center.open_weekdays.contains(&weekday),
        // R13a: the lead check is off unless the center asks for it (D74).
        lead_required: center.lead_required,
        week: crate::records::week_of_cycle(&center.rec, date)?,
        center: center.clone(),
        date: date.clone(),
        weekday,
        usual_open,
        usual_close,
        open: usual_open,
        close: usual_close,
        room_hours: KeyMap::new(),
        age_groups: lists.age_groups.clone(),
        rooms: lists.rooms.clone(),
        rooms_by_id: lists.rooms_by_id.clone(),
        // R5 (D153): one inactive from a day is inactive from that day on.
        active: lists.teachers.iter().map(|t| t.active_on(date)).collect(),
        teachers: lists.teachers.clone(),
        teachers_by_id: lists.teachers_by_id.clone(),
        all_blocks: lists.blocks.clone(),
        usual_blocks: Vec::new(),
        blocks_by_teacher: KeyMap::new(),
        absences,
        not_here,
        covers,
        overrides_by_room: KeyMap::new(),
        problems: early,
        slot_problems: Vec::new(),
        scheduled: KeySet::new(),
        room_usual: KeyMap::new(),
        span: (usual_open, usual_close),
        programs_by_id: Rc::default(),
        running: Vec::new(),
        running_by_id: KeyMap::new(),
        shifts: KeyMap::new(),
    };
    // R37: availability places nobody, so the blocks that place someone are kept apart.
    for (i, b) in ctx.all_blocks.iter().enumerate() {
        if b.kind != BlockKind::Available {
            ctx.usual_blocks.push(i);
            ctx.blocks_by_teacher.entry(&b.teacher, Vec::new).push(i);
        }
    }
    check_usual_blocks(&mut ctx)?;
    check_teacher_links(&mut ctx);
    if let Some(refused) = check_time_pair(&center.open, &center.close) {
        ctx.problem(vec![
            ("rule", s("R11")),
            ("kind", s(refused)),
            ("recordKind", s("center")),
        ]);
    }
    room_usual_hours(&mut ctx)?;
    apply_special_days(&mut ctx, center)?;
    // R43 after the special days, so a day they close changes nothing and flags nothing (D50).
    apply_day_changes(&mut ctx, day_changes);
    prepare_program_days(&mut ctx, records, order)?;
    check_overrides(&mut ctx, overrides);
    Ok(ctx)
}

/// R27, R31: the special programs running on the date planned, ordered by start time, then name, then id.
fn prepare_program_days(
    ctx: &mut Ctx,
    records: &CenterRecords,
    order: &dyn TextOrder,
) -> Answer<()> {
    let programs = records.programs.as_ref().map_err(Clone::clone)?;
    for p in &programs.problems {
        ctx.problems.push(p.clone());
    }
    ctx.programs_by_id = programs.by_id.clone();
    let days = &programs.days;
    for d in days {
        if let Some(kind) = d.when.until_refusal(&ctx.date) {
            ctx.problem(vec![
                ("rule", s("R31")),
                ("kind", s(kind)),
                ("recordKind", s("programDay")),
                ("recordId", d.id.clone()),
            ]);
        }
    }
    let mut running_ids = KeySet::new();
    for d in days {
        if !d.when.occurs(&ctx.date)? {
            continue;
        }
        let Some(program) = ctx.programs_by_id.get(&d.program_id).cloned() else {
            ctx.problem(vec![
                ("rule", s("R31")),
                ("kind", s("unknownProgram")),
                ("recordKind", s("programDay")),
                ("recordId", d.id.clone()),
            ]);
            continue;
        };
        if !program.active {
            continue;
        }
        let pid = program.id.clone();
        if running_ids.has(&pid) {
            ctx.problem(vec![
                ("rule", s("R31")),
                ("kind", s("duplicate")),
                ("recordKind", s("programDay")),
                ("recordId", d.id.clone()),
                ("programId", pid),
            ]);
            continue;
        }
        let or = |a: &Time, b: &Time| if a.given() { a.clone() } else { b.clone() };
        let start = or(&d.start, &program.start);
        let end = or(&d.end, &program.end);
        if let Some(refused) = check_time_pair(&start, &end) {
            let own = d.own_times();
            ctx.problem(vec![
                ("rule", s("R31")),
                ("kind", s(refused)),
                ("recordKind", s(if own { "programDay" } else { "program" })),
                ("recordId", if own { d.id.clone() } else { pid.clone() }),
                ("programId", pid),
            ]);
            continue;
        }
        let (open, close) = (start.get()?, end.get()?);
        let place = program_where(&records.data, &program.rec)?.get("text");
        ctx.room_hours.set(
            pid.clone(),
            Hours {
                closed: false,
                open,
                close,
                usual_open: open,
                usual_close: close,
            },
        );
        running_ids.add(pid.clone());
        ctx.running.push(RunningProgram {
            id: pid,
            program_day_id: d.id.clone(),
            name: program.name.clone(),
            program,
            place,
            open,
            close,
        });
    }
    // R35: names compared as the places' order compares them ("Club 2" before "Club 10").
    sort_by(&mut ctx.running, |a, b| {
        a.open
            .cmp(&b.open)
            .then_with(|| compare_names(order, &a.name, &b.name))
            .then_with(|| by_key(&a.id, &b.id))
    });
    ctx.running_by_id = KeyMap::new();
    for (i, e) in ctx.running.iter().enumerate() {
        ctx.running_by_id.set(e.id.clone(), i);
    }
    Ok(())
}

/// R22: an override is used only when its times are usable and its room is active.
fn check_overrides(ctx: &mut Ctx, overrides: Vec<Value>) {
    for o in overrides {
        if let Some(refused) = check_times(&o.get("start"), &o.get("end")) {
            ctx.problem(vec![
                ("rule", s("R22")),
                ("kind", s(refused)),
                ("recordKind", s("override")),
                ("recordId", o.get("id")),
            ]);
            continue;
        }
        let room_id = o.get("roomId");
        if !ctx.room_active(&room_id) {
            ctx.problem(vec![
                ("rule", s("R22")),
                ("kind", s("inactiveRoom")),
                ("recordKind", s("override")),
                ("recordId", o.get("id")),
                ("roomId", room_id),
            ]);
            continue;
        }
        ctx.overrides_by_room.entry(&room_id, Vec::new).push(o);
    }
}

/// R6, R12: a child count: a whole number, zero or more (Some(Some(n))); blank is not given (None);
/// anything else can't be judged (Some(None)).
pub(crate) fn read_count(value: &Value) -> Option<Option<f64>> {
    match value {
        Value::Undefined | Value::Null => return None,
        Value::Number(n) if n.is_nan() => return None,
        Value::String(t) if crate::value::trim(t).is_empty() => return None,
        _ => {}
    }
    match whole_number(value) {
        Value::Number(n) if n.is_finite() && n.fract() == 0.0 && n >= 0.0 => Some(Some(n)),
        _ => Some(None),
    }
}

pub(crate) fn count_value(c: Option<Option<f64>>) -> Value {
    match c {
        None => Value::Undefined,
        Some(None) => Value::Null,
        Some(Some(n)) => Value::Number(n),
    }
}

/// R1, R12, R36: usual blocks that can never apply are shown; R10: identical breaks, planning or
/// on-shift blocks for one teacher on one day count once and are flagged.
fn check_usual_blocks(ctx: &mut Ctx) -> Answer<()> {
    let mut today: KeyMap<Value> = KeyMap::new();
    let cycle = ctx.center.cycle_weeks;
    for i in 0..ctx.all_blocks.len() {
        let b = &ctx.all_blocks[i];
        let record_kind = b.record_kind();
        let id = b.id.clone();
        let weekly = matches!(b.repeat, Repeat::Weekly);
        let weeks_refused = b.weeks_refusal(cycle);
        if let Some(refused) = b.refusal()? {
            let rule = if refused == "badRepeat" || !weekly {
                "R36"
            } else {
                "R1"
            };
            ctx.problem(vec![
                ("rule", s(rule)),
                ("kind", s(refused)),
                ("recordKind", s(record_kind)),
                ("recordId", id),
            ]);
            ctx.all_blocks[i].never_applies = true;
        } else if let Some(refused) = weeks_refused {
            // R45: a week the cycle doesn't have.
            ctx.problem(vec![
                ("rule", s("R45")),
                ("kind", s(refused)),
                ("recordKind", s(record_kind)),
                ("recordId", id),
            ]);
            ctx.all_blocks[i].never_applies = true;
        }
        let b = &ctx.all_blocks[i];
        if matches!(b.kind, BlockKind::Room | BlockKind::Available)
            || !ctx.block_applies(i)
            || !ctx.teacher_active(&b.teacher)
        {
            continue;
        }
        // R10's key is the fields' text, so a kind of 1 and one of "1" are alike, and a missing kind
        // ("undefined") is not a null one ("null").
        let key = Value::from(format!(
            "{}|{}|{}|{}",
            b.teacher.to_text(),
            b.kind_raw.to_text(),
            b.start.raw.to_text(),
            b.end.raw.to_text()
        ));
        if let Some(first) = today.get(&key).cloned() {
            let problem = vec![
                ("rule", s("R10")),
                ("kind", s("duplicate")),
                ("teacherId", b.teacher.clone()),
                ("recordKind", s(record_kind)),
                ("recordIds", list(vec![first, b.id.clone()])),
                ("start", b.start.raw.clone()),
                ("end", b.end.raw.clone()),
            ];
            ctx.problem(problem);
        } else {
            today.set(key, b.id.clone());
        }
    }
    Ok(())
}

/// R43 (D195): a teacher's break or planning time changed for one date only, the usual week untouched.
/// A change naming the usual times of the teacher's break (or planning time, by its kind) takes every
/// such block that applies that day off that day; with times of its own, a break (or planning time) at
/// those times is laid over their day as a usual one is (sliced out of room or on-shift time, R4 and R10
/// as ever); with times and no usual times it is one added for the day (an early closure's, D198). Usual
/// times and none of its own skip it: there is no break then, so the teacher counts wherever their other
/// usual blocks place them, and a cover then loses nothing. A closed day changes nothing (D50). One that
/// can't apply changes nothing and is shown: a kind that isn't a break or planning time, times that can't
/// be used (R11), a teacher not on the list (R12), usual times no break or planning time of theirs has
/// that day (one another change took off already included), or neither usual times nor its own.
fn apply_day_changes(ctx: &mut Ctx, changes: Vec<Value>) {
    if ctx.closed {
        return;
    }
    let mut hours = Vec::new();
    for rec in changes {
        let id = rec.get("id");
        let teacher_id = rec.get("teacherId");
        let kind = rec.get("kind");
        let unusable = |ctx: &mut Ctx, rule: &str, why: &str| {
            ctx.problem(vec![
                ("rule", s(rule)),
                ("kind", s(why)),
                ("teacherId", teacher_id.clone()),
                ("recordKind", s("dayChange")),
                ("recordId", id.clone()),
            ]);
        };
        if !ctx.teachers_by_id.has(&teacher_id) {
            ctx.problem(vec![
                ("rule", s("R12")),
                ("kind", s("unknownTeacher")),
                ("recordKind", s("dayChange")),
                ("recordId", id.clone()),
            ]);
            continue;
        }
        // R46 (D203): new hours for the day, laid over after every break or planning change.
        if kind.is("hours") {
            hours.push(rec);
            continue;
        }
        if !(kind.is("break") || kind.is("planning")) {
            unusable(ctx, "R43", "dayChangeKind");
            continue;
        }
        let given = |a: &str, b: &str| !rec.get(a).is_nullish() || !rec.get(b).is_nullish();
        let (usual, timed) = (given("usualStart", "usualEnd"), given("start", "end"));
        let refused = [("usualStart", "usualEnd", usual), ("start", "end", timed)]
            .iter()
            .filter(|(_, _, on)| *on)
            .find_map(|(a, b, _)| check_times(&rec.get(a), &rec.get(b)));
        if let Some(refused) = refused {
            unusable(ctx, "R11", refused);
            continue;
        }
        if !usual && !timed {
            unusable(ctx, "R43", "dayChangeNoBlock");
            continue;
        }
        let named: Vec<usize> = if usual {
            let (from, to) = (
                Time::read(rec.get_ref("usualStart")),
                Time::read(rec.get_ref("usualEnd")),
            );
            ctx.blocks_by_teacher
                .get(&teacher_id)
                .map(|bs| {
                    bs.iter()
                        .copied()
                        .filter(|&b| {
                            let block = &ctx.all_blocks[b];
                            !block.day_change
                                && block.kind_raw.same(&kind)
                                && block.start.ok() == from.ok()
                                && block.end.ok() == to.ok()
                                && ctx.block_applies(b)
                        })
                        .collect()
                })
                .unwrap_or_default()
        } else {
            Vec::new()
        };
        if usual && named.is_empty() {
            unusable(ctx, "R43", "dayChangeNoBlock");
            continue;
        }
        for b in named {
            ctx.all_blocks[b].off = true;
        }
        if timed {
            ctx.all_blocks.push(UsualBlock::new(
                Block::for_the_day(
                    id.clone(),
                    teacher_id.clone(),
                    kind.clone(),
                    Value::Undefined,
                    rec.get_ref("start"),
                    rec.get_ref("end"),
                ),
                true,
                false,
            ));
            let i = ctx.all_blocks.len() - 1;
            ctx.blocks_by_teacher.entry(&teacher_id, Vec::new).push(i);
        }
    }
    // R46: one set of hours a person a day; a second is flagged and changes nothing.
    let mut switched: Vec<Value> = Vec::new();
    for rec in hours {
        let teacher_id = rec.get("teacherId");
        if switched.iter().any(|t| t.same(&teacher_id)) {
            ctx.problem(vec![
                ("rule", s("R46")),
                ("kind", s("duplicate")),
                ("teacherId", teacher_id),
                ("recordKind", s("dayChange")),
                ("recordId", rec.get("id")),
            ]);
            continue;
        }
        if apply_new_hours(ctx, &rec) {
            switched.push(teacher_id);
        }
    }
}

/// R46: a teacher's usual hours on the day planned: from the start of the first to the end of the last of
/// their usual room, on-shift, break and planning blocks that repeat onto it (R1, R36, R45), as the usual
/// week has them (no change for one day read, and none skipped for it left out); none when they have none.
fn usual_span(ctx: &Ctx, teacher_id: &Value) -> Option<(i32, i32)> {
    let spans: Vec<(i32, i32)> = ctx
        .blocks_by_teacher
        .get(teacher_id)?
        .iter()
        .map(|&b| &ctx.all_blocks[b])
        .filter(|b| {
            !b.day_change
                && !b.meeting
                && !b.never_applies
                && b.kind.working()
                && b.repeats_onto(&ctx.date, ctx.weekday)
                && b.in_week(ctx.week)
        })
        .filter_map(|b| Some((b.start.ok()?, b.end.ok()?)))
        .collect();
    Some((
        spans.iter().map(|x| x.0).min()?,
        spans.iter().map(|x| x.1).max()?,
    ))
}

/// R60: whether a teacher has a usual week at all: a usual room, on-shift, break or planning block, on any
/// day (availability, meetings and one-day changes aren't one).
pub fn has_usual_week(ctx: &Ctx, teacher_id: &Value) -> bool {
    ctx.blocks_by_teacher.get(teacher_id).is_some_and(|bs| {
        bs.iter()
            .map(|&b| &ctx.all_blocks[b])
            .any(|b| !b.day_change && !b.meeting && b.kind.working())
    })
}

/// R46 (D203): a teacher's usual hours on a date, `{ start, end }`, as a shift switch names them; null on a
/// closed day or when they have no usual block that day.
pub fn usual_hours(
    data: &Value,
    teacher_id: &Value,
    date: &Value,
    order: &dyn TextOrder,
) -> Answer<Value> {
    let ctx = prepare(data, date, order)?;
    if ctx.closed {
        return Ok(Value::Null);
    }
    Ok(usual_span(&ctx, teacher_id).map_or(Value::Null, |(a, b)| {
        record(vec![("start", s(&to_time(a))), ("end", s(&to_time(b)))])
    }))
}

/// R46 (D203): `usual_hours` for each teacher named, in order, from one preparation of the date (the day
/// is prepared the same whoever is asked about, so each answer is the one `usual_hours` gives). For the
/// shift switch's list of everyone (T8): one preparation in place of one per teacher. Ids that aren't a
/// list are refused as a list is everywhere, after the records and the date.
pub fn usual_hours_of(
    data: &Value,
    teacher_ids: &Value,
    date: &Value,
    order: &dyn TextOrder,
) -> Answer<Value> {
    let ctx = prepare(data, date, order)?;
    let ids = items(teacher_ids)?;
    Ok(list(
        ids.iter()
            .map(|id| {
                if ctx.closed {
                    return Value::Null;
                }
                usual_span(&ctx, id).map_or(Value::Null, |(a, b)| {
                    record(vec![("start", s(&to_time(a))), ("end", s(&to_time(b)))])
                })
            })
            .collect(),
    ))
}

/// R46 (D203): a teacher's hours set for one day (a shift switch). The change names the teacher's usual
/// hours that day (`usualStart`, `usualEnd`: from the start of their first block to the end of their last,
/// of their room, on-shift, break and planning blocks that apply) and the new ones (`start`, `end`). Their
/// whole day moves by the difference of the starts, each block keeping its place and room, cut to the new
/// hours; when the new hours are longer, the last room or on-shift stretch runs on to the new end. Their
/// break moves with them. Usual hours that are no longer theirs that day (`dayChangeNoBlock`), or times
/// that can't be used (R11), change nothing and are flagged. A break or planning stretch carries the change's id.
/// Says whether the hours were set.
fn apply_new_hours(ctx: &mut Ctx, rec: &Value) -> bool {
    let id = rec.get("id");
    let teacher_id = rec.get("teacherId");
    let flag = |ctx: &mut Ctx, rule: &str, why: &str| {
        ctx.problem(vec![
            ("rule", s(rule)),
            ("kind", s(why)),
            ("teacherId", teacher_id.clone()),
            ("recordKind", s("dayChange")),
            ("recordId", id.clone()),
        ]);
    };
    let time = |key: &str| Time::read(rec.get_ref(key));
    let (usual_start, usual_end) = (time("usualStart"), time("usualEnd"));
    let (start, end) = (time("start"), time("end"));
    if let Some(refused) =
        check_time_pair(&usual_start, &usual_end).or_else(|| check_time_pair(&start, &end))
    {
        flag(ctx, "R11", refused);
        return false;
    }
    let minutes = |t: Time| t.ok().unwrap_or(0);
    let (usual_start, usual_end) = (minutes(usual_start), minutes(usual_end));
    let (start, end) = (minutes(start), minutes(end));
    let theirs: Vec<usize> = ctx
        .blocks_by_teacher
        .get(&teacher_id)
        .map(|bs| {
            bs.iter()
                .copied()
                .filter(|&b| ctx.block_applies(b) && ctx.all_blocks[b].kind.working())
                .collect()
        })
        .unwrap_or_default();
    if usual_span(ctx, &teacher_id) != Some((usual_start, usual_end)) {
        flag(ctx, "R46", "dayChangeNoBlock");
        return false;
    }
    let shift = start - usual_start;
    // The room or on-shift stretch that ends last runs on to a later end, even when a break ends the day.
    let room_like = |k: BlockKind| matches!(k, BlockKind::Room | BlockKind::OnShift);
    let last_end = theirs
        .iter()
        .map(|&b| &ctx.all_blocks[b])
        .filter(|b| room_like(b.kind))
        .filter_map(|b| b.end.ok())
        .max();
    for &b in &theirs {
        let block = &ctx.all_blocks[b];
        let (Some(from), Some(to)) = (block.start.ok(), block.end.ok()) else {
            continue;
        };
        let (kind, room) = (block.kind_raw.clone(), block.room.clone());
        let runs_on = room_like(block.kind) && Some(to) == last_end;
        let (from, to) = (
            (from + shift).max(start),
            if runs_on { end } else { (to + shift).min(end) },
        );
        ctx.all_blocks[b].off = true;
        if from >= to {
            continue;
        }
        ctx.all_blocks.push(UsualBlock::new(
            Block::for_the_day(
                id.clone(),
                teacher_id.clone(),
                kind,
                room,
                &s(&to_time(from)),
                &s(&to_time(to)),
            ),
            true,
            false,
        ));
        let i = ctx.all_blocks.len() - 1;
        ctx.blocks_by_teacher.entry(&teacher_id, Vec::new).push(i);
    }
    true
}

/// R44 (D195): each person's place in a meeting, as a block of kind "meeting" that repeats as a usual
/// block does (R1, R36: every week on its weekday, or on chosen dates, within its effective dates). It is
/// laid over their day ahead of everything else: in a meeting they are in no room and counted nowhere, so a
/// room they would be in is judged without them (R7), and they aren't free to cover (R41).
pub(super) fn meeting_blocks(data: &Value) -> Answer<Vec<UsualBlock>> {
    Ok(sort_records(&data.get("meetings").or_else(list(vec![])))?
        .into_iter()
        .map(|m| UsualBlock::new(Block::meeting(&m), false, true))
        .collect())
}

/// R12: a usual block, meeting, absence or cover naming a teacher who isn't on the list is shown.
fn check_teacher_links(ctx: &mut Ctx) {
    let mut found = Vec::new();
    for b in &ctx.all_blocks {
        found.push((b.record_kind(), b.teacher.clone(), b.id.clone()));
    }
    for a in &ctx.absences {
        found.push(("absence", a.teacher_id.clone(), a.id.clone()));
    }
    for c in &ctx.covers {
        found.push(("cover", c.teacher_id.clone(), c.id.clone()));
    }
    for (kind, teacher, id) in found {
        if !ctx.teachers_by_id.has(&teacher) {
            ctx.problem(vec![
                ("rule", s("R12")),
                ("kind", s("unknownTeacher")),
                ("recordKind", s(kind)),
                ("recordId", id),
            ]);
        }
    }
}

/// R24: a room's own usual hours: None when it has neither time; Err(kind) when they can't be used.
pub(crate) fn own_hours(center: &Center, room: &Value) -> Option<Result<(i32, i32), &'static str>> {
    let (o, c) = (
        Time::read(room.get_ref("openTime")),
        Time::read(room.get_ref("closeTime")),
    );
    if !o.given() && !c.given() {
        return None;
    }
    let open = if o.given() { &o } else { &center.room_open };
    let close = if c.given() { &c } else { &center.room_close };
    Some(match check_time_pair(open, close) {
        Some(refused) => Err(refused),
        None => Ok((open.ok().unwrap_or(0), close.ok().unwrap_or(0))),
    })
}

/// R24: each room's usual hours before special days; the usual span is the center's widened to every active room's (R25).
fn room_usual_hours(ctx: &mut Ctx) -> Answer<()> {
    let (mut open, mut close) = (ctx.usual_open, ctx.usual_close);
    for i in 0..ctx.rooms.len() {
        if !ctx.rooms[i].active {
            continue;
        }
        let own = ctx.rooms[i].own_hours;
        let id = ctx.rooms[i].id.clone();
        if let Some(Err(refused)) = own {
            ctx.problem(vec![
                ("rule", s("R24")),
                ("kind", s(refused)),
                ("recordKind", s("room")),
                ("recordId", id.clone()),
            ]);
        }
        let hours = match own {
            Some(Ok(h)) => h,
            _ => (ctx.usual_open, ctx.usual_close),
        };
        ctx.room_usual.set(id, hours);
        open = open.min(hours.0);
        close = close.max(hours.1);
    }
    ctx.span = (open, close);
    Ok(())
}

/// R2a: special days close the whole day, or open late or close early, for the center or chosen rooms; R24: they narrow each room's own hours.
fn apply_special_days(ctx: &mut Ctx, center: &Center) -> Answer<()> {
    let all = center.special_days.as_ref().map_err(Clone::clone)?;
    // R23: a repeat-until that can't be used is shown on the special day's own date; it repeats nothing.
    for d in all {
        if let Some(kind) = d.when.until_refusal(&ctx.date) {
            ctx.problem(vec![
                ("rule", s("R23")),
                ("kind", s(kind)),
                ("recordKind", s("specialDay")),
                ("recordId", d.id.clone()),
            ]);
        }
    }
    let mut today: Vec<&SpecialDay> = Vec::new();
    for d in all {
        if d.occurs(&ctx.date)? {
            today.push(d);
        }
    }
    sort_by(&mut today, |a, b| by_key(&a.id, &b.id));
    let mut usable = Vec::new();
    for d in today {
        // R47: a day that takes no new time off may change no hours.
        let only_no_new = d.no_new_time_off && !d.open.given() && !d.close.given();
        let refused = if d.closed || only_no_new {
            None
        } else {
            special_times_refused(d, ctx)?
        };
        if let Some(r) = refused {
            ctx.problem(vec![
                ("rule", s("R11")),
                ("kind", s(r)),
                ("recordKind", s("specialDay")),
                ("recordId", d.id.clone()),
            ]);
        }
        for room_id in d.rooms()? {
            if !ctx.room_active(room_id) {
                ctx.problem(vec![
                    ("rule", s("R12")),
                    ("kind", s("inactiveRoom")),
                    ("recordKind", s("specialDay")),
                    ("recordId", d.id.clone()),
                    ("roomId", room_id.clone()),
                ]);
            }
        }
        if refused.is_none() {
            usable.push(d);
        }
    }
    // Special days each fine alone can together leave no hours: the day (or room) closes, and the
    // special day that emptied it is shown; one that emptied the center's own hours is said once.
    let mut emptied_day = KeySet::new();
    let mut narrow_all = |ctx: &mut Ctx,
                          start: Hours,
                          days: &[&SpecialDay],
                          room_id: Option<&Value>|
     -> Answer<Hours> {
        let mut hours = start;
        for d in days {
            let mut next = hours;
            if d.closed {
                next.closed = true;
            } else {
                if d.open.given() {
                    next.open = hours.open.max(d.open.get()?);
                }
                if d.close.given() {
                    next.close = hours.close.min(d.close.get()?);
                }
                if !next.closed && next.close <= next.open {
                    next.closed = true;
                    let for_room = room_id.filter(|r| r.truthy());
                    if for_room.is_none() {
                        emptied_day.add(d.id.clone());
                    }
                    if for_room.is_none() || !emptied_day.has(&d.id) {
                        let mut fields = vec![
                            ("rule", s("R11")),
                            ("kind", s("endNotAfterStart")),
                            ("recordKind", s("specialDay")),
                            ("recordId", d.id.clone()),
                        ];
                        if let Some(r) = for_room {
                            fields.push(("roomId", r.clone()));
                        }
                        ctx.problem(fields);
                    }
                }
            }
            hours = next;
        }
        Ok(hours)
    };
    let mut whole_center: Vec<&SpecialDay> = Vec::new();
    for &x in &usable {
        if x.rooms()?.is_empty() {
            whole_center.push(x);
        }
    }
    let start = Hours {
        closed: ctx.closed,
        open: ctx.usual_open,
        close: ctx.usual_close,
        usual_open: ctx.usual_open,
        usual_close: ctx.usual_close,
    };
    let day = narrow_all(ctx, start, &whole_center, None)?;
    ctx.closed = day.closed;
    ctx.open = day.open;
    ctx.close = day.close;
    for i in 0..ctx.rooms.len() {
        // R24: each room starts from its own usual hours; the center's special days, then its own, narrow them.
        let id = ctx.rooms[i].id.clone();
        let (uo, uc) = ctx.usual_of(&id);
        let start = Hours {
            closed: day.closed,
            open: uo,
            close: uc,
            usual_open: uo,
            usual_close: uc,
        };
        let mut days = whole_center.clone();
        for &x in &usable {
            if x.rooms()?.iter().any(|r| r.same_zero(&id)) {
                days.push(x);
            }
        }
        let hours = narrow_all(ctx, start, &days, Some(&id))?;
        ctx.room_hours.set(id, hours);
    }
    Ok(())
}

/// R25: the usual hours a special day is judged against.
fn special_span(d: &SpecialDay, ctx: &Ctx) -> Answer<(i32, i32)> {
    let named: Vec<&Value> = d.rooms()?.iter().filter(|id| ctx.room_active(id)).collect();
    if named.is_empty() {
        return Ok(ctx.span);
    }
    let hours: Vec<(i32, i32)> = named.iter().map(|id| ctx.usual_of(id)).collect();
    Ok((
        hours.iter().map(|h| h.0).min().unwrap_or(0),
        hours.iter().map(|h| h.1).max().unwrap_or(0),
    ))
}

pub(crate) fn special_times_refused(d: &SpecialDay, ctx: &Ctx) -> Answer<Option<&'static str>> {
    let (o, c) = (&d.open, &d.close);
    let refused = if o.given() && c.given() {
        check_time_pair(o, c)
    } else if !(o.given() || c.given()) {
        Some("nothingToChange")
    } else {
        // The one given is read as it is; the other is midnight, or the day's end, when missing or null.
        let or = |t: &Time, default: &str| {
            if t.raw.is_nullish() {
                Time::read(&s(default))
            } else {
                t.clone()
            }
        };
        check_time_pair(&or(o, "00:00"), &or(c, "24:00"))
    };
    if refused.is_some() {
        return Ok(refused);
    }
    let span = special_span(d, ctx)?;
    // D51 narrows the day; it never widens it.
    if (o.given() && o.get()? < span.0) || (c.given() && c.get()? > span.1) {
        return Ok(Some("widensHours"));
    }
    let open = if o.given() { o.get()? } else { span.0 };
    let close = if c.given() { c.get()? } else { span.1 };
    Ok(if close <= open {
        Some("endNotAfterStart")
    } else {
        None
    })
}

pub(crate) fn hours_value(open: i32, close: i32) -> Value {
    record(vec![
        ("open", Value::from(to_time(open))),
        ("close", Value::from(to_time(close))),
    ])
}

/// R25, R32: the day's hours: the center's after its special days, widened to every open room's own and every program running.
pub(crate) fn day_hours(ctx: &Ctx) -> Value {
    let (mut open, mut close) = (ctx.open, ctx.close);
    for room in ctx.rooms.iter() {
        let h = ctx.hours_for(&room.id);
        if !room.active || h.closed {
            continue;
        }
        open = open.min(h.open);
        close = close.max(h.close);
    }
    for e in &ctx.running {
        open = open.min(e.open);
        close = close.max(e.close);
    }
    hours_value(open, close)
}

/// R30, R32: on a closed day, the hours from the earliest program running to the latest.
pub(crate) fn program_span(ctx: &Ctx) -> Value {
    hours_value(
        ctx.running.iter().map(|e| e.open).min().unwrap_or(0),
        ctx.running.iter().map(|e| e.close).max().unwrap_or(0),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::json::{decode, parse};
    use crate::order::PlainOrder;

    fn val(json: &str) -> Value {
        decode(&parse(json).unwrap())
    }

    /// R24: a room's own hours; what it leaves out falls back on the center's when that is set (truthy), else
    /// on midnight or the day's end. The fall-back doesn't take the center's opening as `prepare` defaults it
    /// (a missing or null one only), so a center whose opening is "" or 0 still gives its rooms midnight.
    #[test]
    fn a_rooms_own_hours_fall_back_on_what_the_center_sets() {
        let hours = |center: &str, room: &str| {
            let center = Center::read(&val(center));
            own_hours(&center, &val(room))
        };
        assert_eq!(hours("{}", r#"{ "id": "r" }"#), None);
        assert_eq!(
            hours("{}", r#"{ "openTime": "", "closeTime": null }"#),
            None
        );
        assert_eq!(
            hours("{}", r#"{ "openTime": "09:00" }"#),
            Some(Ok((540, 1440)))
        );
        assert_eq!(
            hours("{}", r#"{ "closeTime": "12:00" }"#),
            Some(Ok((0, 720)))
        );
        let seven = r#"{ "openTime": "07:00", "closeTime": "18:00" }"#;
        assert_eq!(
            hours(seven, r#"{ "openTime": "09:00" }"#),
            Some(Ok((540, 1080)))
        );
        assert_eq!(
            hours(seven, r#"{ "closeTime": "12:00" }"#),
            Some(Ok((420, 720)))
        );
        assert_eq!(
            hours(seven, r#"{ "openTime": "08:00", "closeTime": "16:00" }"#),
            Some(Ok((480, 960)))
        );
        for set in [r#""""#, "0", "false"] {
            let center = format!(r#"{{ "openTime": {set}, "closeTime": {set} }}"#);
            assert_eq!(
                hours(&center, r#"{ "closeTime": "12:00" }"#),
                Some(Ok((0, 720))),
                "{set}"
            );
            assert_eq!(
                hours(&center, r#"{ "openTime": "09:00" }"#),
                Some(Ok((540, 1440))),
                "{set}"
            );
        }
        // A center time that is set but no time gives the room's missing hour no time.
        assert_eq!(
            hours(r#"{ "openTime": "0" }"#, r#"{ "closeTime": "12:00" }"#),
            Some(Err("notATime"))
        );
        // The room's own times are checked as a pair.
        assert_eq!(
            hours("{}", r#"{ "openTime": "x", "closeTime": "12:00" }"#),
            Some(Err("notATime"))
        );
        assert_eq!(
            hours("{}", r#"{ "openTime": "09:03" }"#),
            Some(Err("notOnFiveMinutes"))
        );
        assert_eq!(
            hours("{}", r#"{ "openTime": "12:00", "closeTime": "09:00" }"#),
            Some(Err("endNotAfterStart"))
        );
    }

    /// R11, R25, R47: why a special day's hours can't be used, if they can't: nothing to change, a time that
    /// isn't one (the other, when missing or null, being midnight or the day's end), hours outside the usual
    /// span (the center's, or the rooms named), a day that ends not after its start.
    #[test]
    fn a_special_days_hours_are_refused_for_their_reason() {
        let data = val(
            r#"{ "center": { "openTime": "07:00", "closeTime": "18:00" },
                 "rooms": [{ "id": "r1", "openTime": "08:00", "closeTime": "16:00", "childCount": 0 },
                           { "id": "r2", "active": false, "childCount": 0 }] }"#,
        );
        let ctx = prepare(&data, &"2026-01-05".into(), &PlainOrder).unwrap();
        let refused = |fields: &str| {
            let comma = if fields.is_empty() { "" } else { ", " };
            let day = SpecialDay::read(&val(&format!(r#"{{ "id": "s"{comma}{fields} }}"#)));
            special_times_refused(&day, &ctx).unwrap()
        };
        assert_eq!(refused(""), Some("nothingToChange"));
        assert_eq!(
            refused(r#""openTime": null, "closeTime": """#),
            Some("nothingToChange")
        );
        // The usual span is the center's 07:00 to 18:00: the edges are allowed, past them widens.
        assert_eq!(refused(r#""openTime": "07:00""#), None);
        assert_eq!(refused(r#""openTime": "06:55""#), Some("widensHours"));
        assert_eq!(refused(r#""closeTime": "18:00""#), None);
        assert_eq!(refused(r#""closeTime": "18:05""#), Some("widensHours"));
        assert_eq!(
            refused(r#""openTime": "09:00", "closeTime": "17:00""#),
            None
        );
        assert_eq!(
            refused(r#""openTime": "06:00", "closeTime": "17:00""#),
            Some("widensHours")
        );
        assert_eq!(
            refused(r#""openTime": "09:00", "closeTime": "19:00""#),
            Some("widensHours")
        );
        // Starting or ending where the day does (or after) leaves no day.
        assert_eq!(
            refused(r#""openTime": "09:00", "closeTime": "09:00""#),
            Some("endNotAfterStart")
        );
        assert_eq!(
            refused(r#""openTime": "10:00", "closeTime": "09:00""#),
            Some("endNotAfterStart")
        );
        assert_eq!(refused(r#""openTime": "18:00""#), Some("endNotAfterStart"));
        assert_eq!(refused(r#""closeTime": "07:00""#), Some("endNotAfterStart"));
        // Times that are none, alone or as the other of a pair.
        assert_eq!(refused(r#""openTime": "09:03""#), Some("notOnFiveMinutes"));
        assert_eq!(refused(r#""openTime": "x""#), Some("notATime"));
        assert_eq!(
            refused(r#""openTime": "09:00", "closeTime": "x""#),
            Some("notATime")
        );
        assert_eq!(
            refused(r#""openTime": 0, "closeTime": "12:00""#),
            Some("notATime")
        );
        assert_eq!(
            refused(r#""openTime": "", "closeTime": "12:00""#),
            Some("notATime")
        );
        assert_eq!(
            refused(r#""openTime": "12:00", "closeTime": """#),
            Some("notATime")
        );
        assert_eq!(refused(r#""openTime": null, "closeTime": "12:00""#), None);
        assert_eq!(refused(r#""openTime": "12:00", "closeTime": null"#), None);
        assert_eq!(
            refused(r#""openTime": "12:00", "closeTime": "09:03""#),
            Some("notOnFiveMinutes")
        );
        // A day for a room is judged against that room's own usual hours (08:00 to 16:00); one for a room
        // that isn't active, or none named, against the center's.
        assert_eq!(refused(r#""roomIds": ["r1"], "openTime": "08:00""#), None);
        assert_eq!(
            refused(r#""roomIds": ["r1"], "openTime": "07:55""#),
            Some("widensHours")
        );
        assert_eq!(refused(r#""roomIds": ["r1"], "closeTime": "16:00""#), None);
        assert_eq!(
            refused(r#""roomIds": ["r1"], "closeTime": "16:05""#),
            Some("widensHours")
        );
        assert_eq!(refused(r#""roomIds": ["r2"], "openTime": "07:00""#), None);
        assert_eq!(
            refused(r#""roomIds": ["r2"], "openTime": "06:55""#),
            Some("widensHours")
        );
        assert_eq!(
            refused(r#""roomIds": [], "closeTime": "18:05""#),
            Some("widensHours")
        );
        // The rooms are a list, or the question is a TypeError.
        let day = SpecialDay::read(&val(r#"{ "id": "s", "roomIds": 5, "openTime": "09:00" }"#));
        assert_eq!(
            special_times_refused(&day, &ctx).map_err(|e| e.name),
            Err("TypeError")
        );
    }
}
