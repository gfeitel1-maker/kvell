//! Principle 7: special days, special programs and the center as they were read before step 5's second half
//! (T20), kept to show the typed readings answer the same: field by field from the records, each time asked.
//! `old_readings` switches `prepare` over to these for the steps they replace, so a whole day is prepared
//! both ways and the two compared.

use super::*;
use crate::dates::is_date;
use crate::json::{decode, parse};
use crate::order::PlainOrder;
use std::cell::Cell;

thread_local! {
    static OLD: Cell<bool> = const { Cell::new(false) };
}

/// Whether `prepare` is to read the special days and special programs as it did before.
pub(super) fn old_readings() -> bool {
    OLD.with(Cell::get)
}

fn as_before<T>(f: impl FnOnce() -> T) -> T {
    OLD.with(|o| o.set(true));
    let out = f();
    OLD.with(|o| o.set(false));
    out
}

fn room_ids_of(d: &Value) -> Value {
    d.get("roomIds").or_else(list(vec![]))
}

/// R24: a room's own usual hours, from the records.
pub(super) fn old_own_hours(
    center: &Value,
    room: &Value,
) -> Option<Result<(i32, i32), &'static str>> {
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

/// R2a: special days, from the records.
pub(super) fn apply_special_days(ctx: &mut Ctx, special_days: &Value) -> Answer<()> {
    let all = items(special_days)?.to_vec();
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
    let mut today = crate::records::special_days_on(special_days, &ctx.date)?;
    sort_by(&mut today, |a, b| by_key(&a.get("id"), &b.get("id")));
    let mut usable = Vec::new();
    for d in today {
        let only_no_new = d.get("noNewTimeOff").truthy()
            && !d.get("openTime").truthy()
            && !d.get("closeTime").truthy();
        let refused = if d.get("closed").truthy() || only_no_new {
            None
        } else {
            old_special_times_refused(&d, ctx)?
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

fn old_special_span(d: &Value, ctx: &Ctx) -> Answer<(i32, i32)> {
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

pub(super) fn old_special_times_refused(d: &Value, ctx: &Ctx) -> Answer<Option<&'static str>> {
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
    let span = old_special_span(d, ctx)?;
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

/// R27, R31: the special programs running, from the records. The program is kept as the record with
/// `active` set, and read from it each time asked.
pub(super) fn prepare_program_days(
    ctx: &mut Ctx,
    data: &Value,
    order: &dyn TextOrder,
) -> Answer<()> {
    let mut records: KeyMap<Value> = KeyMap::new();
    for p in uniques(&mut ctx.problems, &data.get("programs"), "program")? {
        let active = !matches!(p.get("active"), Value::Bool(false));
        let record = p.with("active", Value::Bool(active));
        Rc::make_mut(&mut ctx.programs_by_id).set(p.get("id"), Program::read(&record));
        records.set(p.get("id"), record);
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
        if !crate::records::special_day_occurs(d, &ctx.date)? {
            continue;
        }
        let Some(program) = records.get(&d.get("programId")).cloned() else {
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
            program: Program::read(&program),
            place,
            open,
            close,
        });
    }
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

/// R28: what a special program needs, from the program's record.
fn old_judge_program(ctx: &mut Ctx, e: usize, tally: Tally) -> JudgedPlace {
    let entry = ctx.running[e].clone();
    let p = entry.program.rec.clone();
    let staff = read_count(&p.get("staffNeeded"));
    let has_group = p.get("ageGroupId").truthy();
    let pid = p.get("id");
    let mut children = Value::Null;
    let mut need: Option<f64> = None;
    let mut need_unknown = Value::Null;
    let mut unknown = |ctx: &mut Ctx, kind: &str, why: &str| {
        ctx.problem(vec![
            ("rule", s("R28")),
            ("kind", s(kind)),
            ("recordKind", s("program")),
            ("recordId", pid.clone()),
            ("programId", pid.clone()),
        ]);
        need_unknown = s(why);
    };
    if staff.is_some() == has_group {
        unknown(ctx, "unclearNeed", "unclearNeed");
    } else if let Some(staff) = staff {
        match staff {
            None => unknown(ctx, "badCount", "badStaffCount"),
            Some(n) => need = Some(n),
        }
    } else {
        let group = ctx.age_groups.get(&p.get("ageGroupId")).cloned();
        let count = read_count(&p.get("childCount"));
        children = match count {
            Some(None) => Value::Null,
            Some(Some(n)) => Value::Number(n),
            None => Value::Number(0.0),
        };
        match group {
            None => unknown(ctx, "missingAgeGroup", "missingAgeGroup"),
            Some(g) if !g.usable => unknown(ctx, "invalidRatio", "invalidRatio"),
            _ if count == Some(None) => unknown(ctx, "badCount", "badCount"),
            _ => {
                need = ratio_need(
                    ctx.age_groups.get(&p.get("ageGroupId")),
                    children.as_number().unwrap_or(0.0),
                    false,
                )
            }
        }
    }
    let required = (0..SLOTS)
        .map(|slot| {
            let minute = slot as i32 * SLOT_MINUTES;
            if minute >= entry.open && minute < entry.close {
                need
            } else {
                Some(0.0)
            }
        })
        .collect();
    JudgedPlace {
        id: entry.id.clone(),
        entry: Some(e),
        children,
        required,
        present: tally.present,
        leads: tally.leads,
        need_unknown,
    }
}

fn val(json: &str) -> Value {
    decode(&parse(json).unwrap())
}

/// Odd values for a field, as JSON text ("" leaves the field out).
const ODD: [&str; 22] = [
    "",
    "null",
    "\"\"",
    "0",
    "\"0\"",
    "false",
    "true",
    "1",
    "\"1\"",
    "8",
    "\"x\"",
    "\" 4 \"",
    "[\"x\"]",
    "[]",
    "{}",
    "-1",
    "2.5",
    "1e20",
    "[\"r1\"]",
    "[\"r1\", \"r2\", \"r3\", \"zz\"]",
    "[null]",
    "[\"r1\", 5]",
];
const TIMES: [&str; 20] = [
    "",
    "null",
    "\"\"",
    "0",
    "\"0\"",
    "false",
    "true",
    "\"09:00\"",
    "\"12:00\"",
    "\"16:00\"",
    "\"06:00\"",
    "\"19:00\"",
    "\"08:03\"",
    "\"24:00\"",
    "\" 08:00\"",
    "\"8:00\"",
    "[\"09:00\"]",
    "[]",
    "900",
    "\"x\"",
];

/// A program as the planner reads it (its record beside, which the old reading held with `active` set, left out).
fn program_fields(p: &Program) -> String {
    format!(
        "{:?} {:?} {} {:?} {:?} {:?} {:?} {:?}",
        p.id, p.name, p.active, p.start, p.end, p.staff_needed, p.age_group_id, p.child_count
    )
}

/// What a prepared day holds that these steps made: the problems, the hours, the programs running.
fn state(ctx: &Ctx) -> String {
    let mut out = vec![
        format!("{} {} {} {:?}", ctx.closed, ctx.open, ctx.close, ctx.span),
        stringify(&list(ctx.problems.list.clone())).unwrap_or_default(),
    ];
    for r in ctx.rooms.iter() {
        out.push(format!("{:?} {:?}", r.id, ctx.room_hours.get(&r.id)));
    }
    for e in &ctx.running {
        out.push(format!(
            "{:?} {:?} {:?} {:?} {} {} {} {:?}",
            e.id,
            e.program_day_id,
            e.name,
            e.place,
            e.open,
            e.close,
            program_fields(&e.program),
            ctx.room_hours.get(&e.id)
        ));
    }
    let mut programs: Vec<String> = ctx
        .programs_by_id
        .iter()
        .map(|(k, v)| format!("{k:?}={}", program_fields(v)))
        .collect();
    programs.sort();
    out.push(programs.join(";"));
    out.join("\n")
}

fn prepared(data: &Value) -> Result<String, String> {
    prepare(data, &Value::from("2026-01-05"), &PlainOrder)
        .map(|ctx| state(&ctx))
        .map_err(|e| format!("{e:?}"))
}

/// A day with `special` days and `programs`/`days` as given; the center's opening and closing as given.
fn data_with(center: &str, special: &str, programs: &str, days: &str) -> Value {
    val(&format!(
        r#"{{ "center": {{ {center} "specialDays": {special} }},
            "rooms": [{{ "id": "r1", "childCount": 8, "ageGroupIds": ["g"] }},
                      {{ "id": "r2", "openTime": "09:00", "ageGroupIds": ["g"] }},
                      {{ "id": "r3", "active": false }}],
            "ageGroups": [{{ "id": "g", "childrenPerTeacher": 4 }}],
            "programs": {programs}, "programDays": {days} }}"#
    ))
}

const CENTER: &str = r#""openTime": "07:00", "closeTime": "18:00","#;

fn both_ways(data: &Value) -> usize {
    let new = prepared(data);
    let old = as_before(|| prepared(data));
    assert_eq!(new, old, "{data:?}");
    usize::from(new.is_ok())
}

#[test]
fn special_days_are_applied_as_before() {
    let mut ok = 0;
    let day = |fields: &str| format!(r#"[{{ "id": "s1", "date": "2026-01-05"{fields} }}]"#);
    // Each field odd, alone and with hours of its own.
    for field in [
        "id",
        "closed",
        "noNewTimeOff",
        "roomIds",
        "skippedDates",
        "repeatUntil",
        "date",
        "openTime",
        "closeTime",
    ] {
        let values = if field.ends_with("Time") {
            &TIMES[..]
        } else {
            &ODD[..]
        };
        for v in values {
            for extra in [
                "",
                r#", "closeTime": "15:00""#,
                r#", "openTime": "09:00", "closeTime": "15:00""#,
            ] {
                let base = format!(r#", "{field}": {v}"#);
                let fields = if v.is_empty() { String::new() } else { base };
                // A field given twice takes the later one in the JSON text; leave the clash out.
                if !extra.is_empty() && extra.contains(&format!("\"{field}\"")) {
                    continue;
                }
                ok += both_ways(&data_with(
                    CENTER,
                    &day(&format!("{fields}{extra}")),
                    "[]",
                    "[]",
                ));
            }
        }
    }
    // Hours against hours, for the center and for rooms.
    for open in TIMES {
        for close in TIMES {
            for rooms in [
                "",
                r#", "roomIds": []"#,
                r#", "roomIds": ["r1"]"#,
                r#", "roomIds": ["r2", "r3"]"#,
            ] {
                let mut fields = String::new();
                if !open.is_empty() {
                    fields.push_str(&format!(r#", "openTime": {open}"#));
                }
                if !close.is_empty() {
                    fields.push_str(&format!(r#", "closeTime": {close}"#));
                }
                ok += both_ways(&data_with(
                    CENTER,
                    &day(&format!("{fields}{rooms}")),
                    "[]",
                    "[]",
                ));
            }
        }
    }
    // Lists of days: odd entries, repeats, several narrowing together.
    for list in [
        "[]",
        "null",
        "5",
        "\"x\"",
        "[null]",
        "[0, \"\", false, true, [], {}]",
        r#"[{ "id": "s1", "date": "2026-01-05", "openTime": "12:00" }, { "id": "s2", "date": "2026-01-05", "closeTime": "11:00" }]"#,
        r#"[{ "id": "s1", "date": "2026-01-05", "openTime": "12:00", "roomIds": ["r1"] }, { "id": "s2", "date": "2026-01-05", "closeTime": "11:00", "roomIds": ["r1"] }]"#,
        r#"[{ "id": 10, "date": "2026-01-05", "closeTime": "15:00" }, { "id": "9", "date": "2026-01-05", "closed": true, "roomIds": ["r2"] }, { "id": 2, "date": "2026-01-05", "openTime": "10:00", "roomIds": ["r1", "r2"] }]"#,
        r#"[{ "id": "s1", "date": "2025-12-29", "repeatUntil": "2026-02-02", "closeTime": "15:00" }, { "id": "s2", "date": "2025-12-29", "repeatUntil": "2026-02-02", "skippedDates": ["2026-01-05"] }, { "id": "s3", "date": "2025-12-29", "repeatUntil": "2026-02-02", "skippedDates": 5 }]"#,
        r#"[{ "id": "s1", "date": "2026-01-05", "repeatUntil": "x" }, { "id": "s2", "date": "2026-01-05", "repeatUntil": "2026-01-01", "closed": true }]"#,
        r#"[{ "id": "s1", "date": "2026-01-05", "closeTime": "15:00", "roomIds": 5 }, null]"#,
        r#"[null, { "id": "s1", "date": "2026-01-05", "closeTime": "15:00", "roomIds": 5 }]"#,
    ] {
        ok += both_ways(&data_with(CENTER, list, "[]", "[]"));
        // With the center's own hours odd, as `prepare` reads them first.
        for center in [
            "",
            r#""openTime": "07:00","#,
            r#""closeTime": "17:00","#,
            r#""openTime": "07:00", "closeTime": "07:00","#,
        ] {
            ok += both_ways(&data_with(center, list, "[]", "[]"));
        }
    }
    assert!(ok > 1500, "{ok}");
}

#[test]
fn programs_and_their_days_are_prepared_as_before() {
    let mut ok = 0;
    let program = |fields: &str| format!(r#"[{{ "id": "p1", "name": "Club"{fields} }}]"#);
    let day = |fields: &str| {
        format!(r#"[{{ "id": "d1", "programId": "p1", "date": "2026-01-05"{fields} }}]"#)
    };
    let times = r#", "start": "10:00", "end": "11:00", "staffNeeded": 1, "roomId": "r1""#;
    for field in [
        "id",
        "name",
        "active",
        "start",
        "end",
        "staffNeeded",
        "ageGroupId",
        "childCount",
        "roomId",
        "place",
    ] {
        let values = if field == "start" || field == "end" {
            &TIMES[..]
        } else {
            &ODD[..]
        };
        for v in values {
            let own = if v.is_empty() {
                String::new()
            } else {
                format!(r#", "{field}": {v}"#)
            };
            // Later fields win in the JSON text, so the odd one comes last.
            ok += both_ways(&data_with(
                CENTER,
                "[]",
                &program(&format!("{times}{own}")),
                &day(""),
            ));
            ok += both_ways(&data_with(
                CENTER,
                "[]",
                &program(&format!(
                    r#", "ageGroupId": "g", "childCount": 8, "start": "10:00", "end": "11:00"{own}"#
                )),
                &day(""),
            ));
        }
    }
    for field in [
        "id",
        "programId",
        "date",
        "repeatUntil",
        "skippedDates",
        "start",
        "end",
    ] {
        let values = if field == "start" || field == "end" {
            &TIMES[..]
        } else {
            &ODD[..]
        };
        for v in values {
            let own = if v.is_empty() {
                String::new()
            } else {
                format!(r#", "{field}": {v}"#)
            };
            for program_times in [times, r#", "staffNeeded": 1"#] {
                ok += both_ways(&data_with(
                    CENTER,
                    "[]",
                    &program(program_times),
                    &day(&own),
                ));
                ok += both_ways(&data_with(
                    CENTER,
                    "[]",
                    &program(program_times),
                    &format!(
                        r#"[{{ "id": "d1", "programId": "p1", "date": "2025-12-29", "repeatUntil": "2026-02-02"{own} }}]"#
                    ),
                ));
            }
        }
    }
    for start in TIMES {
        for end in TIMES {
            let mut own = String::new();
            if !start.is_empty() {
                own.push_str(&format!(r#", "start": {start}"#));
            }
            if !end.is_empty() {
                own.push_str(&format!(r#", "end": {end}"#));
            }
            for program_times in [times, r#", "staffNeeded": 1"#] {
                ok += both_ways(&data_with(
                    CENTER,
                    "[]",
                    &program(program_times),
                    &day(&own),
                ));
            }
        }
    }
    // Lists: odd entries, repeats, one program twice, several running, the same id as a room.
    let t = |id: &str| format!(r#"{{ "id": {id}, "name": "Club"{times} }}"#);
    for (programs, days) in [
        ("[]".to_string(), "[]".to_string()),
        ("null".to_string(), "[]".to_string()),
        ("5".to_string(), "[]".to_string()),
        ("[null]".to_string(), "[]".to_string()),
        (program(times), "[null]".to_string()),
        (program(times), "5".to_string()),
        ("[0, \"\", false, true, [], {}]".to_string(), day("")),
        (program(times), "[0, \"\", false, true, [], {}]".to_string()),
        (format!("[{}, {}]", t("\"p1\""), t("\"p1\"")), day("")),
        (
            format!("[{}, {}, {}, {}]", t("1"), t("\"1\""), t("10"), t("\"r1\"")),
            r#"[{ "id": "d1", "programId": 1, "date": "2026-01-05" }, { "id": "d2", "programId": "1", "date": "2026-01-05" },
                { "id": "d3", "programId": 10, "date": "2026-01-05" }, { "id": "d4", "programId": "r1", "date": "2026-01-05" }]"#.to_string(),
        ),
        (
            program(times),
            r#"[{ "id": "d1", "programId": "p1", "date": "2026-01-05" }, { "id": "d2", "programId": "p1", "date": "2026-01-05" },
                { "id": "d3", "programId": "zz", "date": "2026-01-05" }]"#.to_string(),
        ),
        (
            program(&format!(r#", "active": false{times}"#)),
            day(""),
        ),
        (
            program(&format!(r#", "active": 0{times}"#)),
            day(""),
        ),
        (
            program(times),
            r#"[{ "id": "d1", "programId": "p1", "date": "2025-12-29", "skippedDates": 5 }, null]"#.to_string(),
        ),
        (
            program(times),
            r#"[{ "id": "d1", "programId": "p1", "date": "2025-12-22", "repeatUntil": "2026-01-12", "skippedDates": "2026-01-05" }]"#.to_string(),
        ),
    ] {
        ok += both_ways(&data_with(CENTER, "[]", &programs, &days));
        // Closed by a special day, so only the program holds the day.
        ok += both_ways(&data_with(
            CENTER,
            r#"[{ "id": "s1", "date": "2026-01-05", "closed": true }]"#,
            &programs,
            &days,
        ));
    }
    assert!(ok > 1500, "{ok}");
}

#[test]
fn a_special_days_hours_are_refused_as_before() {
    let date = Value::from("2026-01-05");
    let data = data_with(CENTER, "[]", "[]", "[]");
    let ctx = prepare(&data, &date, &PlainOrder).unwrap();
    let rooms = [
        "",
        ", \"roomIds\": []",
        ", \"roomIds\": [\"r1\"]",
        ", \"roomIds\": [\"r2\"]",
        ", \"roomIds\": [\"r3\"]",
        ", \"roomIds\": [\"zz\", \"r2\"]",
        ", \"roomIds\": 5",
        ", \"roomIds\": \"r1\"",
        ", \"roomIds\": null",
    ];
    let mut checked = 0;
    for open in TIMES {
        for close in TIMES {
            for room in rooms {
                let mut fields = String::from(r#""id": "s1", "date": "2026-01-05""#);
                if !open.is_empty() {
                    fields.push_str(&format!(r#", "openTime": {open}"#));
                }
                if !close.is_empty() {
                    fields.push_str(&format!(r#", "closeTime": {close}"#));
                }
                let rec = val(&format!("{{ {fields}{room} }}"));
                let new = special_times_refused(&SpecialDay::read(&rec), &ctx);
                let old = old_special_times_refused(&rec, &ctx);
                assert_eq!(format!("{new:?}"), format!("{old:?}"), "{rec:?}");
                checked += 1;
            }
        }
    }
    assert_eq!(checked, 20 * 20 * 9);
}

#[test]
fn the_center_is_read_as_before() {
    let values = [
        "",
        "null",
        "\"\"",
        "0",
        "\"0\"",
        "false",
        "true",
        "\"07:00\"",
        "\"07:03\"",
        "\"24:00\"",
        "\" 07:00\"",
        "[\"07:00\"]",
        "[]",
        "900",
        "\"x\"",
        "5",
        "\"1\"",
        "[1, \"2\"]",
        "{}",
    ];
    let mut centers = vec![
        Value::Undefined,
        Value::Null,
        Value::Bool(false),
        Value::Bool(true),
        Value::Number(0.0),
        Value::Number(5.0),
        Value::from(""),
        Value::from("abc"),
        list(vec![]),
        list(vec![val(r#"{ "openTime": "07:00" }"#)]),
        val("{}"),
    ];
    for field in [
        "openTime",
        "closeTime",
        "leadRequired",
        "openWeekdays",
        "cycleWeeks",
        "specialDays",
    ] {
        for v in values {
            if v.is_empty() {
                continue;
            }
            centers.push(val(&format!(r#"{{ "{field}": {v} }}"#)));
            centers.push(val(&format!(
                r#"{{ "openTime": "08:00", "closeTime": "16:00", "{field}": {v} }}"#
            )));
        }
    }
    for rec in &centers {
        let center = Center::read(rec);
        let (open, close) = (
            rec.get("openTime").or_else(s("00:00")),
            rec.get("closeTime").or_else(s("24:00")),
        );
        assert_eq!(center.open.get(), to_minutes(&open), "{rec:?}");
        assert_eq!(center.close.get(), to_minutes(&close), "{rec:?}");
        assert_eq!(
            check_time_pair(&center.open, &center.close),
            check_times(&open, &close),
            "{rec:?}"
        );
        assert_eq!(
            center.lead_required,
            matches!(rec.get("leadRequired"), Value::Bool(true))
        );
        assert_eq!(center.open_weekdays, crate::records::open_weekdays(rec));
        assert_eq!(center.cycle_weeks, crate::records::cycle_weeks(rec));
        let old_days = items(&rec.get("specialDays").or_else(list(vec![]))).map(<[Value]>::len);
        assert_eq!(
            center
                .special_days
                .as_ref()
                .map(Vec::len)
                .map_err(Clone::clone),
            old_days.map_err(|e| e.clone()),
            "{rec:?}"
        );
        // A room's own hours, against the center's.
        for room in [
            "{}",
            r#"{ "openTime": "09:00" }"#,
            r#"{ "closeTime": "16:00" }"#,
            r#"{ "openTime": "09:00", "closeTime": "16:00" }"#,
            r#"{ "openTime": "x" }"#,
            r#"{ "closeTime": 0 }"#,
            r#"{ "openTime": "0", "closeTime": "0" }"#,
            r#"{ "openTime": "17:00", "closeTime": "09:00" }"#,
            r#"{ "openTime": ["09:00"] }"#,
            r#"{ "openTime": "09:03" }"#,
            r#"{ "openTime": "", "closeTime": "" }"#,
            r#"{ "openTime": false, "closeTime": null }"#,
        ] {
            let room = val(room);
            assert_eq!(
                own_hours(&center, &room),
                old_own_hours(rec, &room),
                "{rec:?} {room:?}"
            );
        }
    }
}

/// A program judged from the records read once is judged as it was, problems included.
#[test]
fn a_program_is_judged_as_before() {
    let groups = [
        r#"[{ "id": "g", "childrenPerTeacher": 4 }]"#,
        r#"[{ "id": "g", "childrenPerTeacher": 0 }]"#,
        "[]",
    ];
    let fields = [
        r#", "staffNeeded": 2"#,
        r#", "staffNeeded": 0"#,
        r#", "staffNeeded": "x""#,
        r#", "staffNeeded": null"#,
        r#", "staffNeeded": "3""#,
        r#", "staffNeeded": -1"#,
        r#", "ageGroupId": "g""#,
        r#", "ageGroupId": "g", "childCount": 8"#,
        r#", "ageGroupId": "g", "childCount": "x""#,
        r#", "ageGroupId": "g", "childCount": null"#,
        r#", "ageGroupId": "h", "childCount": 4"#,
        r#", "ageGroupId": 0, "staffNeeded": 1"#,
        r#", "ageGroupId": ["g"], "childCount": 4"#,
        r#", "ageGroupId": "g", "staffNeeded": 1"#,
        "",
    ];
    let mut judged = 0;
    for g in groups {
        for f in fields {
            let data = val(&format!(
                r#"{{ "center": {{ "openTime": "07:00", "closeTime": "18:00" }}, "ageGroups": {g},
                    "programs": [{{ "id": "p1", "name": "Club", "start": "10:00", "end": "11:00"{f} }}],
                    "programDays": [{{ "id": "d1", "programId": "p1", "date": "2026-01-05" }}] }}"#
            ));
            let date = Value::from("2026-01-05");
            let mut new_ctx = prepare(&data, &date, &PlainOrder).unwrap();
            let mut old_ctx = prepare(&data, &date, &PlainOrder).unwrap();
            assert_eq!(new_ctx.running.len(), 1);
            for present in [0, 1, 2, 3] {
                let tally = || Tally {
                    present: vec![present; SLOTS],
                    leads: vec![present.min(1); SLOTS],
                };
                let new = judge_program(&mut new_ctx, 0, tally());
                let old = old_judge_program(&mut old_ctx, 0, tally());
                let show = |p: &JudgedPlace| {
                    format!(
                        "{:?}|{:?}|{:?}|{:?}|{:?}|{:?}|{:?}",
                        p.id, p.entry, p.children, p.required, p.present, p.leads, p.need_unknown
                    )
                };
                assert_eq!(show(&new), show(&old), "{g} {f}");
                judged += 1;
            }
            assert_eq!(
                stringify(&list(new_ctx.problems.list.clone())),
                stringify(&list(old_ctx.problems.list.clone())),
                "{g} {f}"
            );
        }
    }
    assert_eq!(judged, 3 * 15 * 4);
}
