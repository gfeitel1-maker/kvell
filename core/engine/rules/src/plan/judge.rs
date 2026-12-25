//! Judging each room and special program against what it needs, and writing the plan's answer.

use super::*;

/// A room or running program for the day: what it needs (`need_of`), and who is there.
pub(crate) fn judge_place(ctx: &mut Ctx, place: Place, tally: Tally) -> Answer<JudgedPlace> {
    let need = need_of(ctx, place)?;
    let (id, entry) = match place {
        Place::Room(i) => (ctx.rooms[i].id.clone(), None),
        Place::Program(e) => (ctx.running[e].id.clone(), Some(e)),
    };
    Ok(JudgedPlace {
        id,
        entry,
        children: need.children,
        required: need.required,
        by: need.by,
        present: tally.present,
        leads: tally.leads,
        need_unknown: need.unknown,
    })
}

/// R13: the parts of a cover its room doesn't need; only during opening hours (D49).
pub(crate) fn not_needed_covers(
    ctx: &mut Ctx,
    places: &[JudgedPlace],
    whereabouts: &[Vec<Whereabouts>],
) -> Answer<()> {
    let mut by_place: KeyMap<usize> = KeyMap::new();
    for (i, r) in places.iter().enumerate() {
        by_place.set(r.id.clone(), i);
    }
    // Covers already called not needed are counted as gone, so two covers only needed together aren't both flagged.
    let mut gone: KeyMap<(Vec<i32>, Vec<i32>)> = KeyMap::new();
    for r in places {
        gone.set(r.id.clone(), (vec![0; SLOTS], vec![0; SLOTS]));
    }
    for (t, slots) in whereabouts.iter().enumerate() {
        let lead = ctx.teachers[t].lead;
        let mut marks: KeyMap<Vec<bool>> = KeyMap::new();
        for (i, place) in slots.iter().enumerate() {
            if !place.cover_id.truthy() {
                continue;
            }
            let r = &places[*by_place
                .get(&place.place_id)
                .ok_or_else(|| Thrown::type_error("a cover's place that isn't planned"))?];
            let Some(need) = r.required[i] else { continue };
            let minute = i as i32 * SLOT_MINUTES;
            let hours = ctx.hours_for(&place.place_id);
            if minute < hours.open || minute >= hours.close {
                continue;
            }
            let anyway = place
                .usual
                .as_ref()
                .is_some_and(|u| u.kind == WhereKind::Room && u.place_id.same(&place.place_id));
            let g = gone
                .get_mut(&place.place_id)
                .ok_or_else(|| Thrown::type_error("a cover's place that isn't planned"))?;
            let others_lead = r.leads[i] - g.1[i] - i32::from(lead) > 0;
            // R33: the lead check never applies to a special program.
            let lead_ok =
                !ctx.lead_required || r.entry.is_some() || need == 0.0 || !lead || others_lead;
            let spare = f64::from(r.present[i] - g.0[i] - 1) >= need && lead_ok;
            if anyway || spare {
                marks.entry(&place.cover_id, || vec![false; SLOTS])[i] = true;
                if !anyway {
                    g.0[i] += 1;
                    if lead {
                        g.1[i] += 1;
                    }
                }
            }
        }
        for (cover_id, m) in marks.iter() {
            for (from, to) in stretches(m, |_| Value::Bool(true), |v| *v) {
                ctx.problem(vec![
                    ("rule", s("R13")),
                    ("kind", s("coverNotNeeded")),
                    ("coverId", cover_id.clone()),
                    ("start", Value::from(to_time(from as i32 * SLOT_MINUTES))),
                    ("end", Value::from(to_time(to as i32 * SLOT_MINUTES))),
                ]);
            }
        }
    }
    Ok(())
}

/// R20: which override, if any, marks each slot of a room fine, within the room's open hours; where
/// two overlap, the one lasting longer, then the first by id.
pub(crate) fn fine_slots(ctx: &Ctx, room_id: &Value, hours: Hours) -> Answer<Vec<Option<Value>>> {
    let mut fine: Vec<Option<Value>> = vec![None; SLOTS];
    // The end of the override each slot holds, in minutes, read once with it.
    let mut held: Vec<i32> = vec![0; SLOTS];
    if hours.closed {
        return Ok(fine);
    }
    for o in ctx
        .overrides_by_room
        .get(room_id)
        .map(|v| &v[..])
        .unwrap_or(&[])
    {
        let (opens, closes) = (Time::read(o.get_ref("start")), Time::read(o.get_ref("end")));
        let (from, to) = slot_range_of(&opens, &closes)?;
        let start = (from as f64).max(f64::from(hours.open) / 5.0);
        let end = (to as f64).min(f64::from(hours.close) / 5.0);
        let end_minutes = closes.get()?;
        for i in slot_steps(start, end) {
            if fine[i].is_none() || end_minutes > held[i] {
                fine[i] = Some(o.clone());
                held[i] = end_minutes;
            }
        }
    }
    Ok(fine)
}

fn num(n: f64) -> Value {
    Value::Number(n)
}

fn need_value(n: Option<f64>) -> Value {
    n.map_or(Value::Null, num)
}

pub(crate) fn times(from: usize, to: usize) -> (Value, Value) {
    (
        Value::from(to_time(from as i32 * SLOT_MINUTES)),
        Value::from(to_time(to as i32 * SLOT_MINUTES)),
    )
}

pub(crate) struct Slot {
    need: Option<f64>,
    have: i32,
    lead: bool,
    fine: Value,
}

pub(crate) fn public_place(r: &JudgedPlace, ctx: &Ctx) -> Answer<Value> {
    let hours = ctx.hours_for(&r.id);
    let fine = fine_slots(ctx, &r.id, hours)?;
    // A slot is marked fine only where the room would otherwise be under.
    let slots: Vec<Slot> = (0..SLOTS)
        .map(|i| {
            let need = r.required[i];
            let under = need.is_some_and(|n| f64::from(r.present[i]) < n);
            Slot {
                need,
                have: r.present[i],
                lead: r.leads[i] > 0,
                fine: if under {
                    fine[i]
                        .as_ref()
                        .map_or(Value::Null, |o| o.get("id").or_else(Value::Null))
                } else {
                    Value::Null
                },
            }
        })
        .collect();
    let mut own_end: KeyMap<Value> = KeyMap::new();
    for o in ctx
        .overrides_by_room
        .get(&r.id)
        .map(|v| &v[..])
        .unwrap_or(&[])
    {
        own_end.set(o.get("id"), o.get("end"));
    }
    let mut out = Object::new();
    out.set("roomId", r.id.clone());
    // R27: a special program's entry says what it is: its name, where it is, and what it needs.
    match r.entry {
        Some(e) => {
            let entry = &ctx.running[e];
            out.set("kind", s("program"));
            out.set("programId", entry.id.clone());
            out.set("programDayId", entry.program_day_id.clone());
            out.set("name", entry.name.clone());
            out.set("place", entry.place.clone());
            out.set(
                "staffNeeded",
                match entry.program.staff_needed {
                    Some(Some(n)) => num(n),
                    _ => Value::Null,
                },
            );
            let group = entry.program.age_group_id.clone();
            out.set(
                "ageGroupId",
                if group.truthy() { group } else { Value::Null },
            );
        }
        None => out.set("kind", s("room")),
    }
    out.set(
        "hours",
        if hours.closed {
            Value::Null
        } else {
            hours_value(hours.open, hours.close)
        },
    );
    out.set("children", r.children.clone());
    out.set("needUnknown", r.need_unknown.clone());
    let need_text =
        |n: Option<f64>| Value::from(n.map_or("null".to_string(), crate::number::number_to_string));
    // R6: what the room needs through the day ("?" shows as need: null), and R64: the need line that
    // makes it so, when one does.
    let line = |i: usize| r.by.get(i).and_then(Option::as_ref);
    let indices: Vec<usize> = (0..SLOTS).collect();
    let required = stretches(
        &indices,
        |&i| {
            let need = need_text(slots[i].need);
            match line(i) {
                None => need,
                Some(name) => Value::from(format!("{}|{}", need.to_text(), name.to_text())),
            }
        },
        |_| true,
    )
    .into_iter()
    .map(|(f, t)| {
        let (start, end) = times(f, t);
        let mut fields = vec![
            ("need", need_value(slots[f].need)),
            ("start", start),
            ("end", end),
        ];
        if let Some(name) = line(f) {
            fields.push(("by", name.clone()));
        }
        record(fields)
    })
    .collect();
    out.set("required", list(required));
    // R7, R8, R20: teachers present against required; a stretch marked fine names its override.
    let staffing = stretches(
        &slots,
        |x| {
            Value::from(format!(
                "{}|{}|{}",
                need_text(x.need).to_text(),
                x.have,
                x.fine.or_else(s("")).to_text()
            ))
        },
        |x| x.need != Some(0.0) || x.have > 0 || !x.fine.is_null(),
    )
    .into_iter()
    .map(|(f, t)| {
        let (start, end) = times(f, t);
        let x = &slots[f];
        let mut fields = vec![
            ("need", need_value(x.need)),
            ("have", Value::from(x.have)),
            ("start", start),
            ("end", end),
        ];
        if !x.fine.is_null() {
            fields.push(("overrideId", x.fine.clone()));
        }
        record(fields)
    })
    .collect();
    out.set("staffing", list(staffing));
    // R8, R20: under when fewer present than required, never while marked fine.
    let short = |x: &Slot| x.need.map(|n| n - f64::from(x.have));
    let under = stretches(
        &slots,
        |x| {
            Value::from(crate::number::number_to_string(
                short(x).unwrap_or(f64::NAN),
            ))
        },
        |x| x.need.is_some_and(|n| f64::from(x.have) < n) && x.fine.is_null(),
    )
    .into_iter()
    .map(|(f, t)| {
        let (start, end) = times(f, t);
        record(vec![
            ("short", need_value(short(&slots[f]))),
            ("start", start),
            ("end", end),
        ])
    })
    .collect();
    out.set("under", list(under));
    // R21: the room's overrides as they apply today, with who marked it and why.
    let mut overrides = Vec::new();
    for (f, t) in stretches(
        &fine,
        |o| o.as_ref().map_or(Value::Null, |o| o.get("id")),
        Option::is_some,
    ) {
        let o = fine[f].as_ref().cloned().unwrap_or_default();
        let (start, end) = times(f, t);
        let end_of = own_end.get(&o.get("id")).cloned().unwrap_or_default();
        let until = to_minutes(&end_of)?.min(hours.close);
        let by = o.get("by");
        let note = o.get("note");
        overrides.push(record(vec![
            ("overrideId", o.get("id")),
            ("start", start),
            ("end", end),
            ("until", Value::from(to_time(until))),
            ("by", if by.is_string() { by } else { s("") }),
            ("note", if note.is_string() { note } else { s("") }),
        ]));
    }
    out.set("overrides", list(overrides));
    // R13a: needs a teacher but no lead is present, only when the center asks (D74); never a program (R33).
    let program = r.entry.is_some();
    let no_lead = stretches(
        &slots,
        |_| Value::Bool(true),
        |x| ctx.lead_required && !program && x.need.is_some_and(|n| n >= 1.0) && !x.lead,
    )
    .into_iter()
    .map(|(f, t)| {
        let (start, end) = times(f, t);
        record(vec![("start", start), ("end", end)])
    })
    .collect();
    out.set("noLead", list(no_lead));
    Ok(Value::Object(Rc::new(out)))
}

pub(crate) fn segments_of(slots: &[Whereabouts]) -> Vec<Segment> {
    let key = |p: &Whereabouts| {
        let ids = p
            .room_ids
            .as_ref()
            .map(|ids| {
                ids.iter()
                    .map(|v| {
                        if v.is_nullish() {
                            String::new()
                        } else {
                            v.to_text()
                        }
                    })
                    .collect::<Vec<_>>()
                    .join(",")
            })
            .unwrap_or_default();
        Value::from(format!(
            "{}|{}|{}|{}|{}|{}",
            p.kind.name(),
            p.place_id.or_else(s("")).to_text(),
            p.cover_id.or_else(s("")).to_text(),
            ids,
            p.day_change_id.or_else(s("")).to_text(),
            p.meeting_id.or_else(s("")).to_text()
        ))
    };
    stretches(slots, key, |p| p.kind != WhereKind::None)
        .into_iter()
        .map(|(f, t)| {
            let p = &slots[f];
            Segment {
                place: p.kind.clone(),
                start: f as i32 * SLOT_MINUTES,
                end: t as i32 * SLOT_MINUTES,
                room_id: p.place_id.truthy().then(|| p.place_id.clone()),
                cover_id: p.cover_id.truthy().then(|| p.cover_id.clone()),
                room_ids: if p.kind == WhereKind::Conflict {
                    Some(p.room_ids.clone().unwrap_or_default())
                } else {
                    None
                },
                day_change_id: (!p.day_change_id.is_nullish()).then(|| p.day_change_id.clone()),
                meeting_id: (!p.meeting_id.is_nullish()).then(|| p.meeting_id.clone()),
            }
        })
        .collect()
}

pub(crate) fn segment_value(seg: &Segment) -> Value {
    let mut fields = vec![
        ("place", s(seg.place.name())),
        ("start", Value::from(to_time(seg.start))),
        ("end", Value::from(to_time(seg.end))),
    ];
    if let Some(r) = &seg.room_id {
        fields.push(("roomId", r.clone()));
    }
    if let Some(c) = &seg.cover_id {
        fields.push(("coverId", c.clone()));
    }
    if let Some(ids) = &seg.room_ids {
        fields.push(("roomIds", list(ids.clone())));
    }
    if let Some(d) = &seg.day_change_id {
        fields.push(("dayChangeId", d.clone()));
    }
    if let Some(m) = &seg.meeting_id {
        fields.push(("meetingId", m.clone()));
    }
    record(fields)
}

pub(crate) fn sort_problems(problems: &[Value]) -> Vec<Value> {
    let mut keyed: Vec<(String, Value)> = problems
        .iter()
        .map(|p| {
            (
                format!(
                    "{}|{}|{}",
                    p.get("rule").to_text(),
                    p.get("kind").to_text(),
                    stringify(p).unwrap_or_default()
                ),
                p.clone(),
            )
        })
        .collect();
    sort_by(&mut keyed, |a, b| compare_text(&a.0, &b.0));
    keyed.into_iter().map(|(_, p)| p).collect()
}
