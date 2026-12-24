//! Where each teacher is, slot by slot: their usual place, covers, absences, and the problems a
//! person should see about it.

use super::*;

/// The room a teacher's usual plan puts them in for longest today (R2a: each room's hours left).
pub(crate) fn home_room_of(ctx: &Ctx, t: usize) -> Answer<Value> {
    let teacher = &ctx.teachers[t];
    if ctx.closed || !ctx.active[t] {
        return Ok(Value::Null);
    }
    let mut minutes: KeyMap<f64> = KeyMap::new();
    for &b in ctx
        .blocks_by_teacher
        .get(&teacher.id)
        .map(|v| &v[..])
        .unwrap_or(&[])
    {
        let block = &ctx.all_blocks[b];
        if block.kind != BlockKind::Room
            || !ctx.block_applies(b)
            || check_time_pair(&block.start, &block.end).is_some()
        {
            continue;
        }
        let room_id = block.room.clone();
        if !ctx.room_active(&room_id) {
            continue;
        }
        let Some((from, to)) = clip(&block.start, &block.end, ctx.hours_for(&room_id)) else {
            continue;
        };
        *minutes.entry(&room_id, || 0.0) += (to - from) * f64::from(SLOT_MINUTES);
    }
    let mut ranked: Vec<(Value, f64)> = minutes.iter().map(|(k, v)| (k.clone(), *v)).collect();
    sort_by(&mut ranked, |a, b| by_key(&a.0, &b.0));
    // As the rules always have: a room whose id is null never stays the home room.
    let mut home = Value::Null;
    for (id, m) in ranked {
        if home.is_null() || m > minutes.get(&home).copied().unwrap_or(f64::NAN) {
            home = id;
        }
    }
    Ok(home)
}

/// One usual room block that applies on a day, as the day prepared holds it (audit step 7): who, in which
/// room, and from when to when, the times as the block read them.
pub(crate) struct RoomBlock {
    pub teacher: Value,
    pub room: Value,
    pub start: Time,
    pub end: Time,
}

/// The usual room blocks that apply on the day prepared, in the order the answer gives them: empty on a
/// closed day (R2). R46: a person's rooms in hours switched for the day come after the usual ones they
/// replace. `usual_room_blocks` and the request checks (R47) both read the day through this.
pub(crate) fn room_blocks_of(ctx: &Ctx) -> Vec<RoomBlock> {
    let mut out = Vec::new();
    if ctx.closed {
        return out;
    }
    let switched = (0..ctx.all_blocks.len()).filter(|&b| ctx.all_blocks[b].day_change);
    for b in ctx.usual_blocks.iter().copied().chain(switched) {
        let block = &ctx.all_blocks[b];
        if !(block.kind == BlockKind::Room
            && ctx.block_applies(b)
            && check_time_pair(&block.start, &block.end).is_none())
        {
            continue;
        }
        let room_id = block.room.clone();
        if ctx.teacher_active(&block.teacher)
            && ctx.room_active(&room_id)
            && !ctx.hours_for(&room_id).closed
        {
            out.push(RoomBlock {
                teacher: block.teacher.clone(),
                room: room_id,
                start: block.start.clone(),
                end: block.end.clone(),
            });
        }
    }
    out
}

/// The usual room blocks that apply on a date, as { teacherId, roomId, start, end }.
pub fn usual_room_blocks(
    records: &CenterRecords,
    date: &Value,
    order: &dyn TextOrder,
) -> Answer<Value> {
    let ctx = prepare_day(records, date, order)?;
    Ok(list(
        room_blocks_of(&ctx)
            .into_iter()
            .map(|b| {
                record(vec![
                    ("teacherId", b.teacher),
                    ("roomId", b.room),
                    ("start", b.start.raw),
                    ("end", b.end.raw),
                ])
            })
            .collect(),
    ))
}

/// Whether the center opens on a date, its hours and the teachers its usual plan schedules;
/// null on a closed day.
pub fn usual_day(data: &Value, date: &Value, order: &dyn TextOrder) -> Answer<Value> {
    let ctx = prepare(data, date, order)?;
    if ctx.closed {
        return Ok(Value::Null);
    }
    let mut scheduled = Vec::new();
    for (t, active) in ctx.teachers.iter().zip(&ctx.active) {
        if !active {
            continue;
        }
        let blocks = applying_blocks(&ctx, &t.id);
        let own = teacher_hours(&ctx, &blocks);
        if blocks
            .iter()
            .any(|&b| usual_range(&ctx, b, &blocks, own).is_some())
        {
            scheduled.push(t.id.clone());
        }
    }
    Ok(record(vec![
        ("hours", day_hours(&ctx)),
        ("scheduled", list(scheduled)),
    ]))
}

/// One teacher's place in every slot of the day.
pub(crate) fn locate_teacher(ctx: &mut Ctx, t: usize) -> Answer<Vec<Whereabouts>> {
    let mut slots = vec![Whereabouts::of(WhereKind::None); SLOTS];
    let teacher_id = ctx.teachers[t].id.clone();
    let active = ctx.active[t];
    let mut covers: Vec<usize> = (0..ctx.covers.len())
        .filter(|&c| ctx.covers[c].teacher_id.same(&teacher_id))
        .collect();
    if ctx.closed {
        // R2, R12: nobody is planned; a cover on a closed day can't apply. R30: except a cover to a special program.
        for &c in &covers {
            if !ctx.covers[c].program {
                let id = ctx.covers[c].id.clone();
                ctx.problem(vec![
                    ("rule", s("R12")),
                    ("kind", s("coverOnClosedDay")),
                    ("coverId", id),
                ]);
            }
        }
        covers.retain(|&c| ctx.covers[c].program);
        if covers.is_empty() {
            // R61: a special program running can still be covered (R30), so who can't be here is known.
            if !ctx.running.is_empty() {
                not_here(ctx, t, &mut slots);
                absent_not_here(ctx, &teacher_id, &mut slots);
            }
            return Ok(slots);
        }
    }
    // R1 and R5: usual blocks, ignored for an inactive teacher (and on a closed day, R30).
    let blocks = if ctx.closed {
        Vec::new()
    } else {
        applying_blocks(ctx, &teacher_id)
    };
    // R44: a meeting alone is no usual schedule to flag (a teacher who left may still be listed in one).
    // R5: nor is the usual schedule of someone who hasn't started: it waits for their first day.
    let not_started = ctx.teachers[t].not_started(&ctx.date);
    if !active && !not_started && blocks.iter().any(|&b| !ctx.all_blocks[b].meeting) {
        ctx.problem(vec![
            ("rule", s("R12")),
            ("kind", s("inactiveTeacher")),
            ("teacherId", teacher_id.clone()),
        ]);
    }
    let mut usual: Vec<Vec<usize>> = vec![Vec::new(); SLOTS];
    let own = teacher_hours(ctx, &blocks);
    if active {
        for &b in &blocks {
            let block = &ctx.all_blocks[b];
            let (id, room) = (block.id.clone(), block.room.clone());
            let (start, end) = (block.start.clone(), block.end.clone());
            let is_room = block.kind == BlockKind::Room;
            let hours = if is_room && ctx.room_active(&room) {
                ctx.usual_of(&room)
            } else {
                ctx.span
            };
            let record_kind = if block.day_change {
                "dayChange"
            } else {
                block.record_kind()
            };
            if !valid_times(ctx, &id, &start, &end, record_kind, hours) {
                continue;
            }
            if is_room && !ctx.room_active(&room) {
                ctx.problem(vec![
                    ("rule", s("R12")),
                    ("kind", s("inactiveRoom")),
                    ("recordKind", s("usualBlock")),
                    ("recordId", id),
                ]);
                continue;
            }
            // R2a: on a special day, usual blocks shrink to the day's (or the room's) hours.
            let Some((from, to)) = usual_range(ctx, b, &blocks, own) else {
                continue;
            };
            for slot in &mut usual[slot_steps(from, to)] {
                slot.push(b);
            }
            ctx.scheduled.add(teacher_id.clone());
        }
    }
    for (i, here) in usual.iter().enumerate() {
        slots[i] = usual_place(ctx, &teacher_id, here, i);
    }
    // R39: the shifts their usual blocks make, before any cover.
    let usual_shifts = placed_stretches(&slots);
    // R4: a cover moves its teacher. R5: an inactive teacher's covers count for nothing.
    let mut cover_slots: Vec<Vec<usize>> = vec![Vec::new(); SLOTS];
    let mut cover_stretches: Vec<(i32, i32)> = Vec::new();
    for &c in &covers {
        let (cid, place_id) = (ctx.covers[c].id.clone(), ctx.covers[c].place_id.clone());
        let (start, end) = (ctx.covers[c].start.clone(), ctx.covers[c].end.clone());
        if let Some(refused) = check_time_pair(&start, &end) {
            ctx.problem(vec![
                ("rule", s("R11")),
                ("kind", s(refused)),
                ("recordKind", s("cover")),
                ("recordId", cid),
            ]);
            continue;
        }
        if !active {
            ctx.problem(vec![
                ("rule", s("R12")),
                (
                    "kind",
                    s(if not_started {
                        "notStarted"
                    } else {
                        "inactiveTeacher"
                    }),
                ),
                ("teacherId", teacher_id.clone()),
                ("coverId", cid),
            ]);
            continue;
        }
        if ctx.covers[c].program {
            // R29: a cover names a room or a special program, never both; it staffs a program only on a day it runs.
            if ctx.covers[c].two_places {
                ctx.problem(vec![
                    ("rule", s("R29")),
                    ("kind", s("twoPlaces")),
                    ("recordKind", s("cover")),
                    ("recordId", cid),
                ]);
                continue;
            }
            if !ctx.running_by_id.has(&place_id) {
                ctx.problem(vec![
                    ("rule", s("R29")),
                    ("kind", s("programNotRunning")),
                    ("coverId", cid),
                    ("programId", place_id),
                ]);
                continue;
            }
        } else {
            if !ctx.room_active(&place_id) {
                ctx.problem(vec![
                    ("rule", s("R12")),
                    ("kind", s("inactiveRoom")),
                    ("recordKind", s("cover")),
                    ("recordId", cid),
                ]);
                continue;
            }
            if ctx.hours_for(&place_id).closed {
                // R2a, R12: a cover in a room closed for the day can't apply.
                ctx.problem(vec![
                    ("rule", s("R12")),
                    ("kind", s("coverInClosedRoom")),
                    ("coverId", cid),
                ]);
                continue;
            }
        }
        let h = ctx.hours_for(&place_id);
        valid_times(ctx, &cid, &start, &end, "cover", (h.open, h.close));
        let (from, to) = slot_range_of(&start, &end)?;
        let to = to.min(SLOTS);
        if to > from {
            cover_stretches.push((from as i32 * SLOT_MINUTES, to as i32 * SLOT_MINUTES));
        }
        for slot in &mut cover_slots[from..to.min(SLOTS)] {
            slot.push(c);
        }
    }
    for (i, here) in cover_slots.iter().enumerate() {
        if here.is_empty() {
            continue;
        }
        if slots[i].kind == WhereKind::Meeting {
            // R10, R44: someone in a meeting can't be in a room too.
            let first = ctx.covers[here[0]].id.clone();
            ctx.problem(vec![
                ("rule", s("R44")),
                ("kind", s("coverOverMeeting")),
                ("teacherId", teacher_id.clone()),
                ("coverId", first),
                ("meetingId", slots[i].meeting_id.clone()),
                ("slot", Value::from(i as i32)),
            ]);
        }
        if slots[i].kind.breakish() {
            // R4, R10: covering over a break or planning time loses it.
            let first = ctx.covers[here[0]].id.clone();
            ctx.problem(vec![
                ("rule", s("R10")),
                ("kind", s("coverOverBreak")),
                ("teacherId", teacher_id.clone()),
                ("coverId", first),
                ("slot", Value::from(i as i32)),
            ]);
        }
        let usual_here = slots[i].clone();
        slots[i] = place_from_covers(ctx, &teacher_id, here, i, usual_here);
    }
    // R39: the teacher's shifts: their usual blocks', or, with none that day, their covers, each alone.
    let shifts = if usual_shifts.is_empty() {
        sort_by(&mut cover_stretches, |a, b| {
            a.0.cmp(&b.0).then(a.1.cmp(&b.1))
        });
        (cover_stretches, true)
    } else {
        (usual_shifts, false)
    };
    ctx.shifts.set(teacher_id.clone(), shifts);
    // R3: an absence removes the teacher from everything for its time.
    let absences: Vec<Absence> = ctx
        .absences
        .iter()
        .filter(|a| a.teacher_id.same(&teacher_id))
        .cloned()
        .collect();
    for absence in absences {
        let (from, to) = match absence_counted(ctx, &absence) {
            Counted::WholeDay => (0, SLOTS),
            Counted::Unusable(refused) => {
                ctx.problem(vec![
                    ("rule", s("R11")),
                    ("kind", s(refused)),
                    ("recordKind", s("absence")),
                    ("recordId", absence.id.clone()),
                ]);
                continue;
            }
            Counted::Times(..) => slot_range_of(&absence.start, &absence.end)?,
            Counted::OneTime {
                from,
                to,
                shift,
                cover,
                start_given,
            } => {
                // R39 (D174): said, so the admin confirms or fixes the times; never settled silently.
                // Not for an inactive teacher, placed nowhere (R5): their absences count for nothing.
                if !active {
                    continue;
                }
                ctx.problem(vec![
                    ("rule", s("R39")),
                    ("kind", s("oneTimeAbsence")),
                    ("teacherId", teacher_id.clone()),
                    ("recordId", absence.id.clone()),
                    ("given", s(if start_given { "start" } else { "end" })),
                    ("shift", Value::Bool(shift)),
                    ("cover", Value::Bool(cover)),
                    ("start", text(&to_time(from))),
                    ("end", text(&to_time(to))),
                ]);
                ((from / SLOT_MINUTES) as usize, (to / SLOT_MINUTES) as usize)
            }
        };
        for slot in &mut slots[from..to.min(SLOTS)] {
            for cover_id in slot.cover_ids.clone().unwrap_or_default() {
                ctx.problem(vec![
                    ("rule", s("R3")),
                    ("kind", s("coverDuringAbsence")),
                    ("teacherId", teacher_id.clone()),
                    ("coverId", cover_id),
                ]);
            }
            *slot = Whereabouts {
                absence_id: absence.id.clone(),
                ..Whereabouts::of(WhereKind::Absent)
            };
        }
    }
    not_here(ctx, t, &mut slots);
    merge_slot_problems(ctx, &teacher_id, &slots);
    Ok(slots)
}

/// R61: a person counts nowhere at a time they can't be here, and one planned then is a problem, said once
/// for each stretch with the rooms they would be in and the covers that fill nothing. Time an absence takes
/// stays the absence's (R3); an inactive person is planned nowhere (R5).
fn not_here(ctx: &mut Ctx, t: usize, slots: &mut [Whereabouts]) {
    if !ctx.active[t] {
        return;
    }
    let teacher_id = ctx.teachers[t].id.clone();
    for (_, from, to) in ctx.not_here.iter().filter(|n| n.0.same(&teacher_id)) {
        for slot in &mut slots[(from / SLOT_MINUTES) as usize..(to / SLOT_MINUTES) as usize] {
            if matches!(slot.kind, WhereKind::Absent | WhereKind::NotHere) {
                continue;
            }
            let was = std::mem::replace(slot, Whereabouts::of(WhereKind::NotHere));
            if was.kind != WhereKind::None {
                slot.planned = Some(Box::new(was));
            }
        }
    }
    for (from, to) in stretches(slots, |_| Value::Bool(true), |w| w.planned.is_some()) {
        let (mut rooms, mut covers) = (KeySet::new(), KeySet::new());
        for was in slots[from..to].iter().filter_map(|w| w.planned.as_ref()) {
            let places = was.room_ids.iter().flatten().chain([&was.place_id]);
            for id in places.filter(|id| ctx.rooms_by_id.has(id)) {
                rooms.add(id.clone());
            }
            for id in was.cover_ids.iter().flatten() {
                covers.add(id.clone());
            }
        }
        let sorted = |ids: KeySet| list(crate::sort::sort_values(&ids.values(), by_key));
        let (start, end) = times(from, to);
        ctx.problem(vec![
            ("rule", s("R61")),
            ("kind", s("plannedNotHere")),
            ("teacherId", teacher_id.clone()),
            ("roomIds", sorted(rooms)),
            ("coverIds", sorted(covers)),
            ("start", start),
            ("end", end),
        ]);
    }
}

/// R3, R61: on a closed day, where an absence is otherwise left unsaid, the time they can't be here that an
/// absence takes too is the absence's.
fn absent_not_here(ctx: &Ctx, teacher_id: &Value, slots: &mut [Whereabouts]) {
    for absence in ctx
        .absences
        .iter()
        .filter(|a| a.teacher_id.same(teacher_id))
    {
        let (from, to) = match absence_counted(ctx, absence) {
            Counted::WholeDay => (0, SLOTS),
            Counted::Times(from, to) | Counted::OneTime { from, to, .. } => {
                ((from / SLOT_MINUTES) as usize, (to / SLOT_MINUTES) as usize)
            }
            Counted::Unusable(_) => continue,
        };
        for slot in &mut slots[from..to] {
            if slot.kind == WhereKind::NotHere {
                *slot = Whereabouts {
                    absence_id: absence.id.clone(),
                    ..Whereabouts::of(WhereKind::Absent)
                };
            }
        }
    }
}

fn usual_place(ctx: &mut Ctx, teacher_id: &Value, blocks: &[usize], slot: usize) -> Whereabouts {
    if blocks.is_empty() {
        return Whereabouts::of(WhereKind::None);
    }
    // R44: a meeting wins over everything else in the usual day, a break included.
    if let Some(&b) = blocks.iter().find(|&&b| ctx.all_blocks[b].meeting) {
        return Whereabouts {
            meeting_id: ctx.all_blocks[b].id.clone(),
            ..Whereabouts::of(WhereKind::Meeting)
        };
    }
    // Breaks and planning are slices cut out of room time; they win where they overlap.
    for &b in blocks {
        let block = &ctx.all_blocks[b];
        let away = match block.kind {
            BlockKind::Break => WhereKind::Break,
            BlockKind::Planning => WhereKind::Planning,
            _ => continue,
        };
        // R43: a break or planning time changed for the day says which change it comes from.
        return Whereabouts {
            day_change_id: if block.day_change {
                block.id.clone()
            } else {
                Value::Undefined
            },
            ..Whereabouts::of(away)
        };
    }
    let rooms: Vec<(Value, Value)> = blocks
        .iter()
        .map(|&b| &ctx.all_blocks[b])
        .filter(|b| b.kind == BlockKind::Room)
        .map(|b| (b.id.clone(), b.room.clone()))
        .collect();
    if rooms.is_empty() {
        return Whereabouts::of(WhereKind::OnShift);
    }
    room_place(ctx, teacher_id, &rooms, slot, "usualBlock")
}

fn place_from_covers(
    ctx: &mut Ctx,
    teacher_id: &Value,
    covers: &[usize],
    slot: usize,
    usual: Whereabouts,
) -> Whereabouts {
    let records: Vec<(Value, Value)> = covers
        .iter()
        .map(|&c| (ctx.covers[c].id.clone(), ctx.covers[c].place_id.clone()))
        .collect();
    let mut place = room_place(ctx, teacher_id, &records, slot, "cover");
    let ids: Vec<Value> = records.iter().map(|r| r.0.clone()).collect();
    if place.kind == WhereKind::Room {
        place.cover_id = ids[0].clone();
    }
    place.cover_ids = Some(ids);
    place.usual = Some(Box::new(usual));
    place
}

/// R10: in two rooms at once is double-booked and counts in neither; the same room twice counts once and is flagged.
fn room_place(
    ctx: &mut Ctx,
    teacher_id: &Value,
    records: &[(Value, Value)],
    slot: usize,
    record_kind: &str,
) -> Whereabouts {
    if records.len() == 1 {
        return Whereabouts::in_place(records[0].1.clone());
    }
    let mut room_ids = KeySet::new();
    for r in records {
        room_ids.add(r.1.clone());
    }
    let ids = crate::sort::sort_values(
        &records.iter().map(|r| r.0.clone()).collect::<Vec<_>>(),
        by_key,
    );
    let base = |kind: &str| {
        record(vec![
            ("rule", s("R10")),
            ("kind", s(kind)),
            ("teacherId", teacher_id.clone()),
            ("recordKind", s(record_kind)),
            ("recordIds", list(ids.clone())),
            ("slot", Value::from(slot as i32)),
        ])
    };
    if room_ids.len() > 1 {
        ctx.slot_problems.push(base("doubleBooked"));
        return Whereabouts {
            room_ids: Some(crate::sort::sort_values(&room_ids.values(), by_key)),
            ..Whereabouts::of(WhereKind::Conflict)
        };
    }
    ctx.slot_problems.push(base("duplicate"));
    Whereabouts::in_place(room_ids.values()[0].clone())
}

fn without_slot(p: &Value) -> Value {
    let mut o = p.as_object().cloned().unwrap_or_default();
    o.remove("slot");
    Value::Object(Rc::new(o))
}

/// Slot-level problems for one teacher become stretches with start and end times.
fn merge_slot_problems(ctx: &mut Ctx, teacher_id: &Value, slots: &[Whereabouts]) {
    let (mine, rest): (Vec<Value>, Vec<Value>) = std::mem::take(&mut ctx.slot_problems)
        .into_iter()
        .partition(|p| p.get("teacherId").same(teacher_id));
    ctx.slot_problems = rest;
    // R44: a cover over a meeting is merged into stretches the same way.
    let is_break = |p: &Value| {
        (p.get("kind").is("coverOverBreak") || p.get("kind").is("coverOverMeeting"))
            && p.get("teacherId").same(teacher_id)
    };
    // A break (or meeting) lost to an absence, or to a time they can't be here (R61), isn't lost to the
    // cover, so that slot isn't a cover over it.
    let from_breaks: Vec<Value> = ctx
        .problems
        .list
        .iter()
        .filter(|p| {
            let kind = &slots[p.get("slot").to_number() as usize].kind;
            is_break(p) && !matches!(kind, WhereKind::Absent | WhereKind::NotHere)
        })
        .cloned()
        .collect();
    ctx.problems.list.retain(|p| !is_break(p));
    let mut groups: Vec<(String, Vec<Value>)> = Vec::new();
    for p in mine.into_iter().chain(from_breaks) {
        let key = stringify(&without_slot(&p)).unwrap_or_default();
        match groups.iter_mut().find(|g| g.0 == key) {
            Some(g) => g.1.push(p),
            None => groups.push((key, vec![p])),
        }
    }
    for (_, group) in groups {
        let mut marks = vec![false; SLOTS];
        for p in &group {
            marks[p.get("slot").to_number() as usize] = true;
        }
        let base = without_slot(&group[0]);
        for (from, to) in stretches(&marks, |_| Value::Bool(true), |v| *v) {
            ctx.problems.push(
                base.with("start", Value::from(to_time(from as i32 * SLOT_MINUTES)))
                    .with("end", Value::from(to_time(to as i32 * SLOT_MINUTES))),
            );
        }
    }
}

/// Runs of consecutive slots with an equal key (compared as the rules compare keys), as slot ranges.
pub fn stretches<T>(
    values: &[T],
    key_of: impl Fn(&T) -> Value,
    include: impl Fn(&T) -> bool,
) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    let mut current: Option<(Value, usize)> = None;
    for i in 0..=values.len() {
        let keep = i < values.len() && include(&values[i]);
        let key = if keep {
            key_of(&values[i])
        } else {
            Value::Null
        };
        if let Some((k, from)) = &current
            && (!keep || !key.same(k))
        {
            out.push((*from, i));
            current = None;
        }
        if keep && current.is_none() {
            current = Some((key, i));
        }
    }
    out
}

pub(crate) fn tally_places(ctx: &Ctx, whereabouts: &[Vec<Whereabouts>]) -> KeyMap<Tally> {
    let mut tally: KeyMap<Tally> = KeyMap::new();
    for id in ctx
        .rooms
        .iter()
        .map(|r| &r.id)
        .chain(ctx.running.iter().map(|e| &e.id))
    {
        tally.set(
            id.clone(),
            Tally {
                present: vec![0; SLOTS],
                leads: vec![0; SLOTS],
            },
        );
    }
    for (t, slots) in whereabouts.iter().enumerate() {
        let lead = ctx.teachers[t].lead;
        for (i, place) in slots.iter().enumerate() {
            if place.kind != WhereKind::Room {
                continue;
            }
            if let Some(counted) = tally.get_mut(&place.place_id) {
                counted.present[i] += 1;
                if lead {
                    counted.leads[i] += 1;
                }
            }
        }
    }
    tally
}
