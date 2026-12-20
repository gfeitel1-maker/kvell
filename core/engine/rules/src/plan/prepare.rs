//! Preparing a day (R1 to R38): the records read, checked and narrowed to the date planned: usual
//! blocks that apply, one-day changes, new hours, meetings, special days and special programs.

use super::*;

pub fn prepare(data: &Value, date: &Value, order: &dyn TextOrder) -> Answer<Ctx> {
    // The records are a record (or a list, which JavaScript lets through as one): missing records, or
    // records given as a text, a number or true/false, are refused as the rules in JavaScript refuse them.
    if !matches!(data, Value::Object(_) | Value::Array(_)) {
        return Err(Thrown::type_error("records that aren't a record"));
    }
    let center = data
        .get("center")
        .or_else(Value::Object(Rc::new(Object::new())));
    let weekday = weekday_of(date)?;
    let usual_open = to_minutes(&center.get("openTime").or_else(s("00:00")))?;
    let usual_close = to_minutes(&center.get("closeTime").or_else(s("24:00")))?;
    let mut early = Problems::default();
    // R12: one record per id; a repeated id is kept once and shown. Missing "active" means active.
    // R5 (D153): one inactive from a day is inactive from that day on.
    let teachers: Vec<Teacher> = uniques(&mut early, &data.get("teachers"), "teacher")?
        .into_iter()
        .map(|t| Teacher {
            id: t.get("id"),
            active: active_on(&t, date),
            rec: t,
        })
        .collect();
    let rooms: Vec<Room> = uniques(&mut early, &data.get("rooms"), "room")?
        .into_iter()
        .map(|r| Room {
            id: r.get("id"),
            active: !matches!(r.get("active"), Value::Bool(false)),
            rec: r,
        })
        .collect();
    let mut age_groups = KeyMap::new();
    for g in uniques(&mut early, &data.get("ageGroups"), "ageGroup")? {
        age_groups.set(g.get("id"), g);
    }
    let mut rooms_by_id = KeyMap::new();
    for (i, r) in rooms.iter().enumerate() {
        rooms_by_id.set(r.id.clone(), i);
    }
    let mut teachers_by_id = KeyMap::new();
    for (i, t) in teachers.iter().enumerate() {
        teachers_by_id.set(t.id.clone(), i);
    }
    let on_date = |key: &str| -> Answer<Vec<Value>> {
        let all = data.get(key).or_else(list(vec![]));
        let mut mine = Vec::new();
        for r in items(&all)? {
            if field(r, "date")?.same(date) {
                mine.push(r.clone());
            }
        }
        sort_records(&list(mine))
    };
    let all_blocks: Vec<UsualBlock> = sort_records(&data.get("usualBlocks").or_else(list(vec![])))?
        .into_iter()
        .map(|rec| UsualBlock {
            rec,
            never_applies: false,
            day_change: false,
            off: false,
            meeting: false,
        })
        .chain(meeting_blocks(data)?)
        .collect();
    let absences = on_date("absences")?;
    // R29: a cover names a room or a special program; inside the rules both are its place.
    let covers = on_date("covers")?
        .into_iter()
        .map(|c| {
            let program = c.get("programId").truthy();
            Cover {
                id: c.get("id"),
                teacher_id: c.get("teacherId"),
                place_id: if program {
                    cover_place_id(&c)
                } else {
                    c.get("roomId")
                },
                program,
                two_places: program && c.get("roomId").truthy(),
                rec: c,
            }
        })
        .collect();
    let overrides = on_date("overrides")?;
    let day_changes = on_date("dayChanges")?;
    let mut ctx = Ctx {
        // R2: a weekday the center isn't open (special days may close more, below).
        closed: !open_weekdays(&center).contains(&weekday),
        // R13a: the lead check is off unless the center asks for it (D74).
        lead_required: matches!(center.get("leadRequired"), Value::Bool(true)),
        week: crate::records::week_of_cycle(&center, date)?,
        center,
        date: date.clone(),
        weekday,
        usual_open,
        usual_close,
        open: usual_open,
        close: usual_close,
        room_hours: KeyMap::new(),
        age_groups,
        rooms,
        rooms_by_id,
        teachers,
        teachers_by_id,
        all_blocks,
        usual_blocks: Vec::new(),
        blocks_by_teacher: KeyMap::new(),
        absences,
        covers,
        overrides_by_room: KeyMap::new(),
        problems: early,
        slot_problems: Vec::new(),
        scheduled: KeySet::new(),
        room_usual: KeyMap::new(),
        span: (usual_open, usual_close),
        programs_by_id: KeyMap::new(),
        running: Vec::new(),
        running_by_id: KeyMap::new(),
        shifts: KeyMap::new(),
    };
    // R37: availability places nobody, so the blocks that place someone are kept apart.
    for (i, b) in ctx.all_blocks.iter().enumerate() {
        if !is_availability(&b.rec) {
            ctx.usual_blocks.push(i);
            ctx.blocks_by_teacher
                .entry(&b.rec.get("teacherId"), Vec::new)
                .push(i);
        }
    }
    check_usual_blocks(&mut ctx)?;
    check_teacher_links(&mut ctx);
    let center = ctx.center.clone();
    if let Some(refused) = check_times(
        &center.get("openTime").or_else(s("00:00")),
        &center.get("closeTime").or_else(s("24:00")),
    ) {
        ctx.problem(vec![
            ("rule", s("R11")),
            ("kind", s(refused)),
            ("recordKind", s("center")),
        ]);
    }
    room_usual_hours(&mut ctx)?;
    apply_special_days(&mut ctx, &center.get("specialDays").or_else(list(vec![])))?;
    // R43 after the special days, so a day they close changes nothing and flags nothing (D50).
    apply_day_changes(&mut ctx, day_changes);
    prepare_program_days(&mut ctx, data, order)?;
    check_overrides(&mut ctx, overrides);
    Ok(ctx)
}

/// R27, R31: the special programs running on the date planned, ordered by start time, then name, then id.
pub(crate) fn prepare_program_days(
    ctx: &mut Ctx,
    data: &Value,
    order: &dyn TextOrder,
) -> Answer<()> {
    for p in uniques(&mut ctx.problems, &data.get("programs"), "program")? {
        let active = !matches!(p.get("active"), Value::Bool(false));
        ctx.programs_by_id
            .set(p.get("id"), p.with("active", Value::Bool(active)));
    }
    let days = sort_records(&data.get("programDays").or_else(list(vec![])))?;
    for d in &days {
        if d.get("date").same(&ctx.date) && d.get("repeatUntil").truthy() {
            let until = d.get("repeatUntil");
            if !is_date(&until) {
                ctx.problem(vec![
                    ("rule", s("R31")),
                    ("kind", s("notADate")),
                    ("recordKind", s("programDay")),
                    ("recordId", d.get("id")),
                ]);
            } else if until.lt(&d.get("date")) {
                ctx.problem(vec![
                    ("rule", s("R31")),
                    ("kind", s("untilBeforeFrom")),
                    ("recordKind", s("programDay")),
                    ("recordId", d.get("id")),
                ]);
            }
        }
    }
    let mut running_ids = KeySet::new();
    for d in &days {
        if !special_day_occurs(d, &ctx.date)? {
            continue;
        }
        let Some(program) = ctx.programs_by_id.get(&d.get("programId")).cloned() else {
            ctx.problem(vec![
                ("rule", s("R31")),
                ("kind", s("unknownProgram")),
                ("recordKind", s("programDay")),
                ("recordId", d.get("id")),
            ]);
            continue;
        };
        if !program.get("active").truthy() {
            continue;
        }
        let pid = program.get("id");
        if running_ids.has(&pid) {
            ctx.problem(vec![
                ("rule", s("R31")),
                ("kind", s("duplicate")),
                ("recordKind", s("programDay")),
                ("recordId", d.get("id")),
                ("programId", pid),
            ]);
            continue;
        }
        let or = |a: Value, b: Value| if a.truthy() { a } else { b };
        let start = or(d.get("start"), program.get("start"));
        let end = or(d.get("end"), program.get("end"));
        if let Some(refused) = check_times(&start, &end) {
            let own = d.get("start").truthy() || d.get("end").truthy();
            ctx.problem(vec![
                ("rule", s("R31")),
                ("kind", s(refused)),
                ("recordKind", s(if own { "programDay" } else { "program" })),
                ("recordId", if own { d.get("id") } else { pid.clone() }),
                ("programId", pid),
            ]);
            continue;
        }
        let (open, close) = (to_minutes(&start)?, to_minutes(&end)?);
        let place = program_where(data, &program)?.get("text");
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
            program_day_id: d.get("id"),
            name: program.get("name"),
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
pub(crate) fn check_overrides(ctx: &mut Ctx, overrides: Vec<Value>) {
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
pub(crate) fn check_usual_blocks(ctx: &mut Ctx) -> Answer<()> {
    let mut today: KeyMap<Value> = KeyMap::new();
    for i in 0..ctx.all_blocks.len() {
        let b = ctx.all_blocks[i].rec.clone();
        let record_kind = ctx.all_blocks[i].record_kind();
        if let Some(refused) = usual_block_refusal(&b)? {
            let rule = if refused == "badRepeat" || !repeat_of(&b).is("weekly") {
                "R36"
            } else {
                "R1"
            };
            ctx.problem(vec![
                ("rule", s(rule)),
                ("kind", s(refused)),
                ("recordKind", s(record_kind)),
                ("recordId", b.get("id")),
            ]);
            ctx.all_blocks[i].never_applies = true;
        } else if let Some(refused) =
            crate::records::weeks_refusal(&b, crate::records::cycle_weeks(&ctx.center))
        {
            // R45: a week the cycle doesn't have.
            ctx.problem(vec![
                ("rule", s("R45")),
                ("kind", s(refused)),
                ("recordKind", s(record_kind)),
                ("recordId", b.get("id")),
            ]);
            ctx.all_blocks[i].never_applies = true;
        }
        if b.get("kind").is("room")
            || is_availability(&b)
            || !ctx.block_applies(i)
            || !ctx.teacher_active(&b.get("teacherId"))
        {
            continue;
        }
        let key = Value::from(format!(
            "{}|{}|{}|{}",
            b.get("teacherId").to_text(),
            b.get("kind").to_text(),
            b.get("start").to_text(),
            b.get("end").to_text()
        ));
        if let Some(first) = today.get(&key).cloned() {
            ctx.problem(vec![
                ("rule", s("R10")),
                ("kind", s("duplicate")),
                ("teacherId", b.get("teacherId")),
                ("recordKind", s(record_kind)),
                ("recordIds", list(vec![first, b.get("id")])),
                ("start", b.get("start")),
                ("end", b.get("end")),
            ]);
        } else {
            today.set(key, b.get("id"));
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
pub(crate) fn apply_day_changes(ctx: &mut Ctx, changes: Vec<Value>) {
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
            let (from, to) = (rec.get("usualStart"), rec.get("usualEnd"));
            ctx.blocks_by_teacher
                .get(&teacher_id)
                .map(|bs| {
                    bs.iter()
                        .copied()
                        .filter(|&b| {
                            let block = &ctx.all_blocks[b];
                            !block.day_change
                                && block.rec.get("kind").same(&kind)
                                && to_minutes(&block.rec.get("start")).ok()
                                    == to_minutes(&from).ok()
                                && to_minutes(&block.rec.get("end")).ok() == to_minutes(&to).ok()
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
            ctx.all_blocks.push(UsualBlock {
                rec: record(vec![
                    ("id", id.clone()),
                    ("teacherId", teacher_id.clone()),
                    ("kind", kind.clone()),
                    ("start", rec.get("start")),
                    ("end", rec.get("end")),
                ]),
                never_applies: false,
                meeting: false,
                day_change: true,
                off: false,
            });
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
pub(crate) fn usual_span(ctx: &Ctx, teacher_id: &Value) -> Option<(i32, i32)> {
    let spans: Vec<(i32, i32)> = ctx
        .blocks_by_teacher
        .get(teacher_id)?
        .iter()
        .map(|&b| &ctx.all_blocks[b])
        .filter(|b| {
            let kind = b.rec.get("kind");
            !b.day_change
                && !b.meeting
                && !b.never_applies
                && (kind.is("room")
                    || kind.is("onShift")
                    || kind.is("break")
                    || kind.is("planning"))
                && repeats_onto(&b.rec, &ctx.date, ctx.weekday)
                && crate::records::in_week(&b.rec, ctx.week)
        })
        .filter_map(|b| {
            Some((
                to_minutes(&b.rec.get("start")).ok()?,
                to_minutes(&b.rec.get("end")).ok()?,
            ))
        })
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
        bs.iter().map(|&b| &ctx.all_blocks[b]).any(|b| {
            let kind = b.rec.get("kind");
            !b.day_change
                && !b.meeting
                && (kind.is("room")
                    || kind.is("onShift")
                    || kind.is("break")
                    || kind.is("planning"))
        })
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
pub(crate) fn apply_new_hours(ctx: &mut Ctx, rec: &Value) -> bool {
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
    if let Some(refused) = check_times(&rec.get("usualStart"), &rec.get("usualEnd"))
        .or_else(|| check_times(&rec.get("start"), &rec.get("end")))
    {
        flag(ctx, "R11", refused);
        return false;
    }
    let minutes = |v: Value| to_minutes(&v).unwrap_or(0);
    let (usual_start, usual_end) = (minutes(rec.get("usualStart")), minutes(rec.get("usualEnd")));
    let (start, end) = (minutes(rec.get("start")), minutes(rec.get("end")));
    let working = |k: &Value| k.is("room") || k.is("onShift") || k.is("break") || k.is("planning");
    let theirs: Vec<usize> = ctx
        .blocks_by_teacher
        .get(&teacher_id)
        .map(|bs| {
            bs.iter()
                .copied()
                .filter(|&b| ctx.block_applies(b) && working(&ctx.all_blocks[b].rec.get("kind")))
                .collect()
        })
        .unwrap_or_default();
    if usual_span(ctx, &teacher_id) != Some((usual_start, usual_end)) {
        flag(ctx, "R46", "dayChangeNoBlock");
        return false;
    }
    let shift = start - usual_start;
    // The room or on-shift stretch that ends last runs on to a later end, even when a break ends the day.
    let room_like = |k: &Value| k.is("room") || k.is("onShift");
    let last_end = theirs
        .iter()
        .map(|&b| &ctx.all_blocks[b].rec)
        .filter(|r| room_like(&r.get("kind")))
        .filter_map(|r| to_minutes(&r.get("end")).ok())
        .max();
    for &b in &theirs {
        let r = ctx.all_blocks[b].rec.clone();
        let (Ok(from), Ok(to)) = (to_minutes(&r.get("start")), to_minutes(&r.get("end"))) else {
            continue;
        };
        let kind = r.get("kind");
        let runs_on = room_like(&kind) && Some(to) == last_end;
        let (from, to) = (
            (from + shift).max(start),
            if runs_on { end } else { (to + shift).min(end) },
        );
        ctx.all_blocks[b].off = true;
        if from >= to {
            continue;
        }
        ctx.all_blocks.push(UsualBlock {
            rec: record(vec![
                ("id", id.clone()),
                ("teacherId", teacher_id.clone()),
                ("kind", kind),
                ("roomId", r.get("roomId")),
                ("start", s(&to_time(from))),
                ("end", s(&to_time(to))),
            ]),
            never_applies: false,
            meeting: false,
            day_change: true,
            off: false,
        });
        let i = ctx.all_blocks.len() - 1;
        ctx.blocks_by_teacher.entry(&teacher_id, Vec::new).push(i);
    }
    true
}

/// R44 (D195): each person's place in a meeting, as a block of kind "meeting" that repeats as a usual
/// block does (R1, R36: every week on its weekday, or on chosen dates, within its effective dates). It is
/// laid over their day ahead of everything else: in a meeting they are in no room and counted nowhere, so a
/// room they would be in is judged without them (R7), and they aren't free to cover (R41).
pub(crate) fn meeting_blocks(data: &Value) -> Answer<Vec<UsualBlock>> {
    Ok(sort_records(&data.get("meetings").or_else(list(vec![])))?
        .into_iter()
        .map(|m| UsualBlock {
            rec: record(vec![
                ("id", m.get("id")),
                ("teacherId", m.get("teacherId")),
                ("kind", s("meeting")),
                ("weekday", m.get("weekday")),
                ("repeats", m.get("repeats")),
                ("dates", m.get("dates")),
                ("weeks", m.get("weeks")),
                ("start", m.get("start")),
                ("end", m.get("end")),
                ("effectiveFrom", m.get("effectiveFrom")),
                ("effectiveUntil", m.get("effectiveUntil")),
            ]),
            never_applies: false,
            day_change: false,
            off: false,
            meeting: true,
        })
        .collect())
}

/// R12: a usual block, meeting, absence or cover naming a teacher who isn't on the list is shown.
pub(crate) fn check_teacher_links(ctx: &mut Ctx) {
    let mut found = Vec::new();
    for b in &ctx.all_blocks {
        found.push((b.record_kind(), b.rec.clone()));
    }
    for a in &ctx.absences {
        found.push(("absence", a.clone()));
    }
    for c in &ctx.covers {
        found.push(("cover", c.rec.clone()));
    }
    for (kind, r) in found {
        if !ctx.teachers_by_id.has(&r.get("teacherId")) {
            ctx.problem(vec![
                ("rule", s("R12")),
                ("kind", s("unknownTeacher")),
                ("recordKind", s(kind)),
                ("recordId", r.get("id")),
            ]);
        }
    }
}

/// R24: a room's own usual hours: None when it has neither time; Err(kind) when they can't be used.
pub(crate) fn own_hours(center: &Value, room: &Value) -> Option<Result<(i32, i32), &'static str>> {
    let (o, c) = (room.get("openTime"), room.get("closeTime"));
    if !o.truthy() && !c.truthy() {
        return None;
    }
    let or = |a: Value, b: Value, d: &str| {
        if a.truthy() {
            a
        } else if b.truthy() {
            b
        } else {
            s(d)
        }
    };
    let open = or(o, center.get("openTime"), "00:00");
    let close = or(c, center.get("closeTime"), "24:00");
    Some(match check_times(&open, &close) {
        Some(refused) => Err(refused),
        None => Ok((
            to_minutes(&open).unwrap_or(0),
            to_minutes(&close).unwrap_or(0),
        )),
    })
}

/// R24: each room's usual hours before special days; the usual span is the center's widened to every active room's (R25).
pub(crate) fn room_usual_hours(ctx: &mut Ctx) -> Answer<()> {
    let (mut open, mut close) = (ctx.usual_open, ctx.usual_close);
    for i in 0..ctx.rooms.len() {
        if !ctx.rooms[i].active {
            continue;
        }
        let own = own_hours(&ctx.center, &ctx.rooms[i].rec);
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

pub(crate) fn room_ids_of(d: &Value) -> Value {
    d.get("roomIds").or_else(list(vec![]))
}

/// R2a: special days close the whole day, or open late or close early, for the center or chosen rooms; R24: they narrow each room's own hours.
pub(crate) fn apply_special_days(ctx: &mut Ctx, special_days: &Value) -> Answer<()> {
    let all = items(special_days)?.to_vec();
    // R23: a repeat-until that can't be used is shown on the special day's own date; it repeats nothing.
    for d in &all {
        if d.get("date").same(&ctx.date) && d.get("repeatUntil").truthy() {
            let until = d.get("repeatUntil");
            if !is_date(&until) {
                ctx.problem(vec![
                    ("rule", s("R23")),
                    ("kind", s("notADate")),
                    ("recordKind", s("specialDay")),
                    ("recordId", d.get("id")),
                ]);
            } else if until.lt(&d.get("date")) {
                ctx.problem(vec![
                    ("rule", s("R23")),
                    ("kind", s("untilBeforeFrom")),
                    ("recordKind", s("specialDay")),
                    ("recordId", d.get("id")),
                ]);
            }
        }
    }
    let mut today = special_days_on(special_days, &ctx.date)?;
    sort_by(&mut today, |a, b| by_key(&a.get("id"), &b.get("id")));
    let mut usable = Vec::new();
    for d in today {
        // R47: a day that takes no new time off may change no hours.
        let only_no_new = d.get("noNewTimeOff").truthy()
            && !d.get("openTime").truthy()
            && !d.get("closeTime").truthy();
        let refused = if d.get("closed").truthy() || only_no_new {
            None
        } else {
            special_times_refused(&d, ctx)?
        };
        if let Some(r) = refused {
            ctx.problem(vec![
                ("rule", s("R11")),
                ("kind", s(r)),
                ("recordKind", s("specialDay")),
                ("recordId", d.get("id")),
            ]);
        }
        for room_id in items(&room_ids_of(&d))?.to_vec() {
            if !ctx.room_active(&room_id) {
                ctx.problem(vec![
                    ("rule", s("R12")),
                    ("kind", s("inactiveRoom")),
                    ("recordKind", s("specialDay")),
                    ("recordId", d.get("id")),
                    ("roomId", room_id),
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
    let mut narrow_all =
        |ctx: &mut Ctx, start: Hours, days: &[Value], room_id: Option<&Value>| -> Answer<Hours> {
            let mut hours = start;
            for d in days {
                let mut next = hours;
                if d.get("closed").truthy() {
                    next.closed = true;
                } else {
                    let (o, c) = (d.get("openTime"), d.get("closeTime"));
                    if o.truthy() {
                        next.open = hours.open.max(to_minutes(&o)?);
                    }
                    if c.truthy() {
                        next.close = hours.close.min(to_minutes(&c)?);
                    }
                    if !next.closed && next.close <= next.open {
                        next.closed = true;
                        let for_room = room_id.filter(|r| r.truthy());
                        if for_room.is_none() {
                            emptied_day.add(d.get("id"));
                        }
                        if for_room.is_none() || !emptied_day.has(&d.get("id")) {
                            let mut fields = vec![
                                ("rule", s("R11")),
                                ("kind", s("endNotAfterStart")),
                                ("recordKind", s("specialDay")),
                                ("recordId", d.get("id")),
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
    let mut whole_center = Vec::new();
    for x in &usable {
        if !room_ids_of(x).get("length").truthy() {
            whole_center.push(x.clone());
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
        for x in &usable {
            if crate::records::includes(&room_ids_of(x), &id)? {
                days.push(x.clone());
            }
        }
        let hours = narrow_all(ctx, start, &days, Some(&id))?;
        ctx.room_hours.set(id, hours);
    }
    Ok(())
}

/// R25: the usual hours a special day is judged against.
pub(crate) fn special_span(d: &Value, ctx: &Ctx) -> Answer<(i32, i32)> {
    let named: Vec<Value> = items(&room_ids_of(d))?
        .iter()
        .filter(|id| ctx.room_active(id))
        .cloned()
        .collect();
    if named.is_empty() {
        return Ok(ctx.span);
    }
    let hours: Vec<(i32, i32)> = named.iter().map(|id| ctx.usual_of(id)).collect();
    Ok((
        hours.iter().map(|h| h.0).min().unwrap_or(0),
        hours.iter().map(|h| h.1).max().unwrap_or(0),
    ))
}

pub(crate) fn special_times_refused(d: &Value, ctx: &Ctx) -> Answer<Option<&'static str>> {
    let (o, c) = (d.get("openTime"), d.get("closeTime"));
    let refused = if o.truthy() && c.truthy() {
        check_times(&o, &c)
    } else if !(o.truthy() || c.truthy()) {
        Some("nothingToChange")
    } else {
        check_times(&o.or_else(s("00:00")), &c.or_else(s("24:00")))
    };
    if refused.is_some() {
        return Ok(refused);
    }
    let span = special_span(d, ctx)?;
    // D51 narrows the day; it never widens it.
    if (o.truthy() && to_minutes(&o)? < span.0) || (c.truthy() && to_minutes(&c)? > span.1) {
        return Ok(Some("widensHours"));
    }
    let open = if o.truthy() { to_minutes(&o)? } else { span.0 };
    let close = if c.truthy() { to_minutes(&c)? } else { span.1 };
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
    for room in &ctx.rooms {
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
