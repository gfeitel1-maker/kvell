//! Planning a day (R1 to R38): where each teacher is, what each room and special program needs, which
//! are under, and the problems a person should see. Everything here works from the records alone: no
//! clock, no time zone, nothing random, so the same records and date always plan the same day.

use std::cmp::Ordering;
use std::collections::HashSet;

use crate::dates::{
    SLOT_MINUTES, SLOTS, check_times, is_date, to_minutes, to_time, weekday_of, whole_number,
};
use crate::early_childhood::{is_lead, is_usable_ratio, ratio_need};
use crate::json::stringify;
use crate::order::{TextOrder, compare_names};
use crate::records::{
    active_on, cover_place_id, field, is_availability, items, open_weekdays, program_where,
    repeat_of, repeats_onto, special_day_occurs, special_days_on, usual_block_refusal,
};
use crate::sort::{by_key, sort_by};
use crate::value::{KeyMap, KeySet, Object, Value, compare_text, list, record, text};
use crate::{Answer, Thrown};
use std::rc::Rc;

/// A place's hours on the day planned, in minutes: closed for the day, else open to close; the usual
/// hours are those before special days narrowed them (R2a, R24).
#[derive(Clone, Copy, Debug)]
pub struct Hours {
    pub closed: bool,
    pub open: i32,
    pub close: i32,
    pub usual_open: i32,
    pub usual_close: i32,
}

pub struct Teacher {
    pub rec: Value,
    pub id: Value,
    pub active: bool,
}

pub struct Room {
    pub rec: Value,
    pub id: Value,
    pub active: bool,
}

struct UsualBlock {
    rec: Value,
    never_applies: bool,
    /// R43: a break or planning time a one-day change lays over the day planned (its record the change's).
    day_change: bool,
    /// R43: a usual break or planning time a one-day change moves or skips, so it counts for nothing that day.
    off: bool,
    /// R44: one person's place in a meeting (its record the meeting's, its kind "meeting").
    meeting: bool,
}

impl UsualBlock {
    /// The kind of record a problem with it names.
    fn record_kind(&self) -> &'static str {
        if self.meeting {
            "meeting"
        } else {
            "usualBlock"
        }
    }
}

pub struct Cover {
    pub rec: Value,
    pub id: Value,
    pub teacher_id: Value,
    /// R29: the cover's place: its program when it names one, else its room.
    pub place_id: Value,
    pub program: bool,
    pub two_places: bool,
}

/// R27: a special program running on the day planned.
#[derive(Clone)]
pub struct RunningProgram {
    pub id: Value,
    pub program_day_id: Value,
    pub program: Value,
    pub name: Value,
    pub place: Value,
    pub open: i32,
    pub close: i32,
}

/// Everything about the day planned, read and checked from the records once.
pub struct Ctx {
    pub center: Value,
    pub date: Value,
    pub weekday: i32,
    /// R45: the planned date's week in the center's cycle; None when schedules repeat every week.
    pub week: Option<i32>,
    pub closed: bool,
    usual_open: i32,
    usual_close: i32,
    pub lead_required: bool,
    open: i32,
    close: i32,
    room_hours: KeyMap<Hours>,
    age_groups: KeyMap<Value>,
    pub rooms: Vec<Room>,
    pub rooms_by_id: KeyMap<usize>,
    pub teachers: Vec<Teacher>,
    teachers_by_id: KeyMap<usize>,
    all_blocks: Vec<UsualBlock>,
    usual_blocks: Vec<usize>,
    blocks_by_teacher: KeyMap<Vec<usize>>,
    pub absences: Vec<Value>,
    covers: Vec<Cover>,
    overrides_by_room: KeyMap<Vec<Value>>,
    problems: Problems,
    slot_problems: Vec<Value>,
    scheduled: KeySet,
    room_usual: KeyMap<(i32, i32)>,
    span: (i32, i32),
    programs_by_id: KeyMap<Value>,
    pub running: Vec<RunningProgram>,
    pub running_by_id: KeyMap<usize>,
    /// R39: each teacher's shifts that day, in minutes, and whether they are covers standing in for
    /// shifts (a teacher no usual block places that day), each cover alone.
    shifts: KeyMap<(Vec<(i32, i32)>, bool)>,
}

/// Where a teacher is in one slot.
#[derive(Clone, Debug, PartialEq)]
pub enum WhereKind {
    None,
    Absent,
    Break,
    Planning,
    OnShift,
    Room,
    Conflict,
    /// R44: in a meeting.
    Meeting,
}

impl WhereKind {
    pub fn name(&self) -> &'static str {
        match self {
            WhereKind::None => "none",
            WhereKind::Absent => "absent",
            WhereKind::Break => "break",
            WhereKind::Planning => "planning",
            WhereKind::OnShift => "onShift",
            WhereKind::Room => "room",
            WhereKind::Conflict => "conflict",
            WhereKind::Meeting => "meeting",
        }
    }
    fn breakish(&self) -> bool {
        matches!(self, WhereKind::Break | WhereKind::Planning)
    }
}

#[derive(Clone, Debug)]
pub struct Whereabouts {
    pub kind: WhereKind,
    pub place_id: Value,
    pub room_ids: Option<Vec<Value>>,
    pub cover_id: Value,
    pub cover_ids: Option<Vec<Value>>,
    /// R13: where the teacher would be without the cover.
    pub usual: Option<Box<Whereabouts>>,
    /// R43: the one-day change a break or planning time comes from, when it does.
    pub day_change_id: Value,
    /// R44: the meeting record a meeting comes from.
    pub meeting_id: Value,
    /// R60: the absence an absent slot comes from.
    pub absence_id: Value,
}

impl Whereabouts {
    fn of(kind: WhereKind) -> Whereabouts {
        Whereabouts {
            kind,
            place_id: Value::Undefined,
            room_ids: None,
            cover_id: Value::Undefined,
            cover_ids: None,
            usual: None,
            day_change_id: Value::Undefined,
            meeting_id: Value::Undefined,
            absence_id: Value::Undefined,
        }
    }
    fn in_place(place_id: Value) -> Whereabouts {
        Whereabouts {
            place_id,
            ..Whereabouts::of(WhereKind::Room)
        }
    }
}

/// One stretch of a teacher's day (a plan's `segments`).
#[derive(Clone, Debug)]
pub struct Segment {
    /// Where they are: a finite state inside the rules, written as its name only in the answer (T7).
    pub place: WhereKind,
    pub start: i32,
    pub end: i32,
    pub room_id: Option<Value>,
    pub cover_id: Option<Value>,
    pub room_ids: Option<Vec<Value>>,
    /// R43: the one-day change a break or planning time comes from.
    pub day_change_id: Option<Value>,
    /// R44: the meeting record a meeting comes from.
    pub meeting_id: Option<Value>,
}

/// A room or running program as judged for the day.
pub struct JudgedPlace {
    pub id: Value,
    /// R27: the running program's place in `ctx.running`, for a program.
    pub entry: Option<usize>,
    children: Value,
    pub required: Vec<Option<f64>>,
    pub present: Vec<i32>,
    pub leads: Vec<i32>,
    need_unknown: Value,
}

/// The day planned, and the working behind it that cover and stand-ins ask about.
pub struct Work {
    pub ctx: Ctx,
    pub whereabouts: Vec<Vec<Whereabouts>>,
    pub places: Vec<JudgedPlace>,
    pub segments: Vec<Vec<Segment>>,
    pub plan: Value,
}

impl Work {
    /// The rooms and programs judged, by id (a later one with the same id wins, as the plan's lookups do).
    pub fn places_by_id(&self) -> KeyMap<usize> {
        let mut m = KeyMap::new();
        for (i, r) in self.places.iter().enumerate() {
            m.set(r.id.clone(), i);
        }
        m
    }

    /// A teacher's segments, found by id as the plan's teachers are.
    pub fn segments_of(&self, teacher_id: &Value) -> Answer<&[Segment]> {
        self.ctx
            .teachers
            .iter()
            .position(|t| t.id.same(teacher_id))
            .map(|i| &self.segments[i][..])
            .ok_or_else(|| Thrown::type_error("no such teacher in the plan"))
    }
}

fn s(v: &str) -> Value {
    text(v)
}

/// Records in a fixed order: by id, then by their whole content, so a missing id can't reorder.
fn sort_records(records: &Value) -> Answer<Vec<Value>> {
    let list = items(records)?;
    let mut ids = Vec::with_capacity(list.len());
    for r in list {
        if r.is_nullish() {
            return Err(Thrown::type_error("a record that is missing"));
        }
        ids.push(r.get("id").or_else(s("")).to_text());
    }
    let content = |r: &Value| stringify(r).unwrap_or_else(|| "undefined".into());
    // The order is the text "id, a NUL, the record written out" (T8b). With no NUL in any id, that is
    // the ids' order, then the records' own for ids alike, so a record is written out only when another
    // shares its id: the same order, without writing every record out.
    if ids.iter().any(|id| id.contains('\u{0}')) {
        let mut keyed: Vec<(String, Value)> = list
            .iter()
            .zip(&ids)
            .map(|(r, id)| (format!("{id}\u{0}{}", content(r)), r.clone()))
            .collect();
        sort_by(&mut keyed, |a, b| compare_text(&a.0, &b.0));
        return Ok(keyed.into_iter().map(|(_, r)| r).collect());
    }
    // How many records share each id.
    let mut seen: KeyMap<usize> = KeyMap::new();
    for id in &ids {
        *seen.entry(&s(id), || 0) += 1;
    }
    let shared = |id: &str| seen.get(&s(id)).is_some_and(|n| *n > 1);
    let written: Vec<Option<String>> = list
        .iter()
        .zip(&ids)
        .map(|(r, id)| shared(id).then(|| content(r)))
        .collect();
    let mut at: Vec<usize> = (0..list.len()).collect();
    sort_by(&mut at, |&a, &b| {
        compare_text(&ids[a], &ids[b]).then_with(|| match (&written[a], &written[b]) {
            (Some(x), Some(y)) => compare_text(x, y),
            _ => Ordering::Equal,
        })
    });
    Ok(at.into_iter().map(|i| list[i].clone()).collect())
}

/// The day planned: R1 to R38. Throws (an `Error`) when the day can't be planned: a date that isn't a
/// date, or the center's hours that aren't times.
pub fn plan_day(data: &Value, date: &Value, order: &dyn TextOrder) -> Answer<Value> {
    Ok(analyse(data, date, order)?.plan)
}

/// The day planned, with its working.
pub fn analyse(data: &Value, date: &Value, order: &dyn TextOrder) -> Answer<Work> {
    analyse_with(data, date, order, true)
}

/// The day worked out as far as where everyone is (`ctx` and `whereabouts`, and the places judged), for
/// questions that read only that (R60, T8b): the public plan isn't built, so `segments` is empty and
/// `plan` is null. Every step that can refuse the records still runs, in the same order (a room marked
/// fine is checked as the public plan would check it), so records refused by `analyse` are refused here
/// with the same error.
pub fn analyse_whereabouts(data: &Value, date: &Value, order: &dyn TextOrder) -> Answer<Work> {
    analyse_with(data, date, order, false)
}

fn analyse_with(data: &Value, date: &Value, order: &dyn TextOrder, public: bool) -> Answer<Work> {
    let mut ctx = prepare(data, date, order)?;
    let mut whereabouts = Vec::with_capacity(ctx.teachers.len());
    for i in 0..ctx.teachers.len() {
        let slots = locate_teacher(&mut ctx, i)?;
        whereabouts.push(slots);
    }
    let tally = tally_places(&ctx, &whereabouts);
    // R30: a closed day with a special program running holds only the programs; the rooms stay closed.
    let programs_only = ctx.closed && !ctx.running.is_empty();
    let mut places = Vec::new();
    if !programs_only {
        for i in 0..ctx.rooms.len() {
            if ctx.rooms[i].active {
                let t = tally.get(&ctx.rooms[i].id).cloned().unwrap_or_default();
                places.push(judge_room(&mut ctx, i, t)?);
            }
        }
    }
    // R27: each special program running that day comes after the rooms.
    for i in 0..ctx.running.len() {
        let t = tally.get(&ctx.running[i].id).cloned().unwrap_or_default();
        places.push(judge_program(&mut ctx, i, t));
    }
    not_needed_covers(&mut ctx, &places, &whereabouts)?;
    if !public {
        for r in &places {
            fine_slots(&ctx, &r.id, ctx.hours_for(&r.id))?;
        }
        return Ok(Work {
            ctx,
            whereabouts,
            places,
            segments: Vec::new(),
            plan: Value::Null,
        });
    }
    let hours = if ctx.closed {
        if programs_only {
            program_span(&ctx)
        } else {
            Value::Null
        }
    } else {
        day_hours(&ctx)
    };
    let mut public = Vec::with_capacity(places.len());
    for r in &places {
        public.push(public_place(r, &ctx)?);
    }
    let segments: Vec<Vec<Segment>> = whereabouts.iter().map(|slots| segments_of(slots)).collect();
    let mut teachers = Vec::with_capacity(ctx.teachers.len());
    for (i, t) in ctx.teachers.iter().enumerate() {
        teachers.push(record(vec![
            ("teacherId", t.id.clone()),
            ("scheduled", Value::Bool(ctx.scheduled.has(&t.id))),
            ("homeRoomId", home_room_of(&ctx, i)?),
            (
                "segments",
                list(segments[i].iter().map(segment_value).collect()),
            ),
        ]));
    }
    let mut plan = Object::new();
    plan.set("date", date.clone());
    plan.set("closed", Value::Bool(ctx.closed));
    if programs_only {
        plan.set("programsOnly", Value::Bool(true));
    }
    plan.set("hours", hours);
    plan.set("rooms", list(public));
    plan.set("teachers", list(teachers));
    plan.set("problems", list(sort_problems(&ctx.problems.list)));
    Ok(Work {
        ctx,
        whereabouts,
        places,
        segments,
        plan: Value::Object(Rc::new(plan)),
    })
}

#[derive(Clone, Default)]
struct Tally {
    present: Vec<i32>,
    leads: Vec<i32>,
}

fn uniques(ctx_problems: &mut Problems, records: &Value, record_kind: &str) -> Answer<Vec<Value>> {
    let mut kept: KeyMap<Value> = KeyMap::new();
    for r in sort_records(&records.or_else(list(vec![])))? {
        let id = r.get("id");
        if kept.has(&id) {
            ctx_problems.add(vec![
                ("rule", s("R12")),
                ("kind", s("duplicate")),
                ("recordKind", s(record_kind)),
                ("recordId", id),
            ]);
        } else {
            kept.set(id, r);
        }
    }
    Ok(kept.iter().map(|(_, r)| r.clone()).collect())
}

/// The problems found, each kept once (by its whole content).
#[derive(Default)]
pub struct Problems {
    list: Vec<Value>,
    seen: HashSet<String>,
}

impl Problems {
    fn add(&mut self, fields: Vec<(&str, Value)>) {
        let entry = record(fields);
        self.push(entry);
    }
    fn push(&mut self, entry: Value) {
        let key = stringify(&entry).unwrap_or_default();
        if self.seen.insert(key) {
            self.list.push(entry);
        }
    }
}

impl Ctx {
    fn problem(&mut self, fields: Vec<(&str, Value)>) {
        self.problems.add(fields);
    }

    /// A room's hours that day (R24), or the center's.
    pub fn hours_for(&self, room_id: &Value) -> Hours {
        self.room_hours.get(room_id).copied().unwrap_or(Hours {
            closed: self.closed,
            open: self.open,
            close: self.close,
            usual_open: self.usual_open,
            usual_close: self.usual_close,
        })
    }

    fn center_hours(&self) -> Hours {
        self.hours_for(&Value::Undefined)
    }

    fn room_active(&self, id: &Value) -> bool {
        self.rooms_by_id
            .get(id)
            .is_some_and(|&i| self.rooms[i].active)
    }

    fn teacher_active(&self, id: &Value) -> bool {
        self.teachers_by_id
            .get(id)
            .is_some_and(|&i| self.teachers[i].active)
    }

    /// R24: a room's usual hours (the center's for a room that isn't active or known).
    fn usual_of(&self, room_id: &Value) -> (i32, i32) {
        self.room_usual
            .get(room_id)
            .copied()
            .unwrap_or((self.usual_open, self.usual_close))
    }

    /// R1, R36: a usual block applies on the day planned when it repeats onto it.
    fn block_applies(&self, b: usize) -> bool {
        let block = &self.all_blocks[b];
        !block.never_applies
            && !block.off
            && (block.day_change
                || (repeats_onto(&block.rec, &self.date, self.weekday)
                    && crate::records::in_week(&block.rec, self.week)))
    }
}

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
fn prepare_program_days(ctx: &mut Ctx, data: &Value, order: &dyn TextOrder) -> Answer<()> {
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
fn read_count(value: &Value) -> Option<Option<f64>> {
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

fn count_value(c: Option<Option<f64>>) -> Value {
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
fn usual_span(ctx: &Ctx, teacher_id: &Value) -> Option<(i32, i32)> {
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
fn meeting_blocks(data: &Value) -> Answer<Vec<UsualBlock>> {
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
fn check_teacher_links(ctx: &mut Ctx) {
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
fn own_hours(center: &Value, room: &Value) -> Option<Result<(i32, i32), &'static str>> {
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
fn room_usual_hours(ctx: &mut Ctx) -> Answer<()> {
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

fn room_ids_of(d: &Value) -> Value {
    d.get("roomIds").or_else(list(vec![]))
}

/// R2a: special days close the whole day, or open late or close early, for the center or chosen rooms; R24: they narrow each room's own hours.
fn apply_special_days(ctx: &mut Ctx, special_days: &Value) -> Answer<()> {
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
fn special_span(d: &Value, ctx: &Ctx) -> Answer<(i32, i32)> {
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

fn special_times_refused(d: &Value, ctx: &Ctx) -> Answer<Option<&'static str>> {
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

fn hours_value(open: i32, close: i32) -> Value {
    record(vec![
        ("open", Value::from(to_time(open))),
        ("close", Value::from(to_time(close))),
    ])
}

/// R25, R32: the day's hours: the center's after its special days, widened to every open room's own and every program running.
fn day_hours(ctx: &Ctx) -> Value {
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
fn program_span(ctx: &Ctx) -> Value {
    hours_value(
        ctx.running.iter().map(|e| e.open).min().unwrap_or(0),
        ctx.running.iter().map(|e| e.close).max().unwrap_or(0),
    )
}

/// The hours a teacher works on a special day: those of the rooms their usual schedule puts them in that day.
fn teacher_hours(ctx: &Ctx, blocks: &[usize]) -> Hours {
    let mut ids = KeySet::new();
    for &b in blocks {
        let rec = &ctx.all_blocks[b].rec;
        if rec.get("kind").is("room") {
            ids.add(rec.get("roomId"));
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
fn shrink_hours(ctx: &Ctx, block: &Value, blocks: &[usize], own: Hours) -> Hours {
    if block.get("kind").is("room") {
        return ctx.hours_for(&block.get("roomId"));
    }
    let in_on_shift = |b: &Value| {
        b.get("kind").is("onShift")
            && check_times(&b.get("start"), &b.get("end")).is_none()
            && matches!((to_minutes(&b.get("start")), to_minutes(&block.get("end"))), (Ok(x), Ok(y)) if x < y)
            && matches!((to_minutes(&block.get("start")), to_minutes(&b.get("end"))), (Ok(x), Ok(y)) if x < y)
    };
    if block.get("kind").is("onShift")
        || blocks.iter().any(|&b| in_on_shift(&ctx.all_blocks[b].rec))
    {
        return ctx.center_hours();
    }
    own
}

/// The part of a usual block left after a special day narrows the hours, in slots (which may fall
/// between slots when the center's own hours are off the 5-minute marks). None when nothing is left.
fn clip(block: &Value, hours: Hours) -> Option<(f64, f64)> {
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

/// The slots of a range, as the rules step through them: only whole slots count, so a range that
/// starts between two slots places nobody.
fn slot_steps(from: f64, to: f64) -> std::ops::Range<usize> {
    if from.fract() != 0.0 || from >= to {
        return 0..0;
    }
    from as usize..(to.ceil() as usize).min(SLOTS)
}

/// R1, R2a, R11: the slots a usual block places its teacher in that day, as the plan places them.
fn usual_range(ctx: &Ctx, b: usize, blocks: &[usize], own: Hours) -> Option<(f64, f64)> {
    let rec = &ctx.all_blocks[b].rec;
    if check_times(&rec.get("start"), &rec.get("end")).is_some() {
        return None;
    }
    if rec.get("kind").is("room") && !ctx.room_active(&rec.get("roomId")) {
        return None;
    }
    clip(rec, shrink_hours(ctx, rec, blocks, own))
}

/// R37: a teacher's "available" blocks that repeat onto the day, in minutes, joined where they overlap
/// or touch; None when they marked none.
pub fn available_blocks(ctx: &Ctx, teacher_id: &Value) -> Option<Vec<(i32, i32)>> {
    let mut times: Vec<(i32, i32)> = Vec::new();
    for (i, b) in ctx.all_blocks.iter().enumerate() {
        let rec = &b.rec;
        if rec.get("teacherId").same(teacher_id)
            && is_availability(rec)
            && ctx.block_applies(i)
            && check_times(&rec.get("start"), &rec.get("end")).is_none()
        {
            times.push((
                to_minutes(&rec.get("start")).unwrap_or(0),
                to_minutes(&rec.get("end")).unwrap_or(0),
            ));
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
        .filter(|a| a.get("teacherId").same(teacher_id))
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
fn placed_stretches(slots: &[Whereabouts]) -> Vec<(i32, i32)> {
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
pub fn absence_counted(ctx: &Ctx, absence: &Value) -> Counted {
    let (start, end) = (absence.get("start"), absence.get("end"));
    let start_given = start.truthy();
    if !start_given && !end.truthy() {
        return Counted::WholeDay;
    }
    if start_given && end.truthy() {
        return match check_times(&start, &end) {
            Some(refused) => Counted::Unusable(refused),
            None => Counted::Times(
                to_minutes(&start).unwrap_or(0),
                to_minutes(&end).unwrap_or(0),
            ),
        };
    }
    let Ok(at) = to_minutes(if start_given { &start } else { &end }) else {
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

fn applying_blocks(ctx: &Ctx, teacher_id: &Value) -> Vec<usize> {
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
    let (s, e) = (to_minutes(start)?, to_minutes(end)?);
    Ok((
        (s / SLOT_MINUTES) as usize,
        ((e + SLOT_MINUTES - 1) / SLOT_MINUTES) as usize,
    ))
}

/// R11: whether a record's times are usable, flagging it when not, and when outside opening hours.
fn valid_record(ctx: &mut Ctx, rec: &Value, record_kind: &str, hours: (i32, i32)) -> bool {
    if let Some(reason) = check_times(&rec.get("start"), &rec.get("end")) {
        ctx.problem(vec![
            ("rule", s("R11")),
            ("kind", s(reason)),
            ("recordKind", s(record_kind)),
            ("recordId", rec.get("id")),
        ]);
        return false;
    }
    let (start, end) = (
        to_minutes(&rec.get("start")).unwrap_or(0),
        to_minutes(&rec.get("end")).unwrap_or(0),
    );
    if start < hours.0 || end > hours.1 {
        ctx.problem(vec![
            ("rule", s("R11")),
            ("kind", s("outsideOpeningHours")),
            ("recordKind", s(record_kind)),
            ("recordId", rec.get("id")),
        ]);
    }
    true
}

/// The room a teacher's usual plan puts them in for longest today (R2a: each room's hours left).
fn home_room_of(ctx: &Ctx, t: usize) -> Answer<Value> {
    let teacher = &ctx.teachers[t];
    if ctx.closed || !teacher.active {
        return Ok(Value::Null);
    }
    let mut minutes: KeyMap<f64> = KeyMap::new();
    for &b in ctx
        .blocks_by_teacher
        .get(&teacher.id)
        .map(|v| &v[..])
        .unwrap_or(&[])
    {
        let rec = &ctx.all_blocks[b].rec;
        if !rec.get("kind").is("room")
            || !ctx.block_applies(b)
            || check_times(&rec.get("start"), &rec.get("end")).is_some()
        {
            continue;
        }
        let room_id = rec.get("roomId");
        if !ctx.room_active(&room_id) {
            continue;
        }
        let Some((from, to)) = clip(rec, ctx.hours_for(&room_id)) else {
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

/// The usual room blocks that apply on a date, as { teacherId, roomId, start, end }.
pub fn usual_room_blocks(data: &Value, date: &Value, order: &dyn TextOrder) -> Answer<Value> {
    let ctx = prepare(data, date, order)?;
    if ctx.closed {
        return Ok(list(vec![]));
    }
    let mut out = Vec::new();
    // R46: a person's rooms in hours switched for the day come after the usual ones they replace.
    let switched = (0..ctx.all_blocks.len()).filter(|&b| ctx.all_blocks[b].day_change);
    for b in ctx.usual_blocks.iter().copied().chain(switched) {
        let rec = &ctx.all_blocks[b].rec;
        if !(rec.get("kind").is("room")
            && ctx.block_applies(b)
            && check_times(&rec.get("start"), &rec.get("end")).is_none())
        {
            continue;
        }
        let room_id = rec.get("roomId");
        if ctx.teacher_active(&rec.get("teacherId"))
            && ctx.room_active(&room_id)
            && !ctx.hours_for(&room_id).closed
        {
            out.push(record(vec![
                ("teacherId", rec.get("teacherId")),
                ("roomId", room_id),
                ("start", rec.get("start")),
                ("end", rec.get("end")),
            ]));
        }
    }
    Ok(list(out))
}

/// Whether the center opens on a date, its hours and the teachers its usual plan schedules;
/// null on a closed day.
pub fn usual_day(data: &Value, date: &Value, order: &dyn TextOrder) -> Answer<Value> {
    let ctx = prepare(data, date, order)?;
    if ctx.closed {
        return Ok(Value::Null);
    }
    let mut scheduled = Vec::new();
    for t in &ctx.teachers {
        if !t.active {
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
fn locate_teacher(ctx: &mut Ctx, t: usize) -> Answer<Vec<Whereabouts>> {
    let mut slots = vec![Whereabouts::of(WhereKind::None); SLOTS];
    let teacher_id = ctx.teachers[t].id.clone();
    let active = ctx.teachers[t].active;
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
    if !active && blocks.iter().any(|&b| !ctx.all_blocks[b].meeting) {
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
            let rec = ctx.all_blocks[b].rec.clone();
            let is_room = rec.get("kind").is("room");
            let hours = if is_room && ctx.room_active(&rec.get("roomId")) {
                ctx.usual_of(&rec.get("roomId"))
            } else {
                ctx.span
            };
            let record_kind = if ctx.all_blocks[b].day_change {
                "dayChange"
            } else {
                ctx.all_blocks[b].record_kind()
            };
            if !valid_record(ctx, &rec, record_kind, hours) {
                continue;
            }
            if is_room && !ctx.room_active(&rec.get("roomId")) {
                ctx.problem(vec![
                    ("rule", s("R12")),
                    ("kind", s("inactiveRoom")),
                    ("recordKind", s("usualBlock")),
                    ("recordId", rec.get("id")),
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
        let (rec, cid, place_id) = (
            ctx.covers[c].rec.clone(),
            ctx.covers[c].id.clone(),
            ctx.covers[c].place_id.clone(),
        );
        if let Some(refused) = check_times(&rec.get("start"), &rec.get("end")) {
            ctx.problem(vec![
                ("rule", s("R11")),
                ("kind", s(refused)),
                ("recordKind", s("cover")),
                ("recordId", rec.get("id")),
            ]);
            continue;
        }
        if !active {
            ctx.problem(vec![
                ("rule", s("R12")),
                ("kind", s("inactiveTeacher")),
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
                    ("recordId", rec.get("id")),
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
                    ("recordId", rec.get("id")),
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
        valid_record(ctx, &rec, "cover", (h.open, h.close));
        let (from, to) = slot_range(&rec.get("start"), &rec.get("end"))?;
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
    let absences: Vec<Value> = ctx
        .absences
        .iter()
        .filter(|a| a.get("teacherId").same(&teacher_id))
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
                    ("recordId", absence.get("id")),
                ]);
                continue;
            }
            Counted::Times(..) => slot_range(&absence.get("start"), &absence.get("end"))?,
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
                    ("recordId", absence.get("id")),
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
                absence_id: absence.get("id"),
                ..Whereabouts::of(WhereKind::Absent)
            };
        }
    }
    merge_slot_problems(ctx, &teacher_id, &slots);
    Ok(slots)
}

fn usual_place(ctx: &mut Ctx, teacher_id: &Value, blocks: &[usize], slot: usize) -> Whereabouts {
    if blocks.is_empty() {
        return Whereabouts::of(WhereKind::None);
    }
    // R44: a meeting wins over everything else in the usual day, a break included.
    if let Some(&b) = blocks.iter().find(|&&b| ctx.all_blocks[b].meeting) {
        return Whereabouts {
            meeting_id: ctx.all_blocks[b].rec.get("id"),
            ..Whereabouts::of(WhereKind::Meeting)
        };
    }
    // Breaks and planning are slices cut out of room time; they win where they overlap.
    for &b in blocks {
        let block = &ctx.all_blocks[b];
        let kind = block.rec.get("kind");
        let away = if kind.is("break") {
            WhereKind::Break
        } else if kind.is("planning") {
            WhereKind::Planning
        } else {
            continue;
        };
        // R43: a break or planning time changed for the day says which change it comes from.
        return Whereabouts {
            day_change_id: if block.day_change {
                block.rec.get("id")
            } else {
                Value::Undefined
            },
            ..Whereabouts::of(away)
        };
    }
    let rooms: Vec<(Value, Value)> = blocks
        .iter()
        .map(|&b| &ctx.all_blocks[b].rec)
        .filter(|r| r.get("kind").is("room"))
        .map(|r| (r.get("id"), r.get("roomId")))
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
    // A break (or meeting) lost to an absence isn't lost to the cover, so that slot isn't a cover over it.
    let from_breaks: Vec<Value> = ctx
        .problems
        .list
        .iter()
        .filter(|p| {
            is_break(p) && slots[p.get("slot").to_number() as usize].kind != WhereKind::Absent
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

fn tally_places(ctx: &Ctx, whereabouts: &[Vec<Whereabouts>]) -> KeyMap<Tally> {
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
        let lead = is_lead(&ctx.teachers[t].rec);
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

fn judge_room(ctx: &mut Ctx, i: usize, tally: Tally) -> Answer<JudgedPlace> {
    let room = ctx.rooms[i].rec.clone();
    let id = ctx.rooms[i].id.clone();
    let ids_value = room.get("ageGroupIds").or_else(list(vec![]));
    let age_group_ids = items(&ids_value)?.to_vec();
    let groups: Vec<Option<Value>> = age_group_ids
        .iter()
        .map(|g| ctx.age_groups.get(g).cloned())
        .collect();
    if groups.iter().any(|g| {
        g.as_ref()
            .is_some_and(|g| g.truthy() && !is_usable_ratio(&g.get("childrenPerTeacher")))
    }) {
        ctx.problem(vec![
            ("rule", s("R12")),
            ("kind", s("invalidRatio")),
            ("roomId", id.clone()),
        ]);
    }
    if groups
        .iter()
        .any(|g| g.as_ref().is_none_or(|g| !g.truthy()))
    {
        ctx.problem(vec![
            ("rule", s("R12")),
            ("kind", s("missingAgeGroup")),
            ("roomId", id.clone()),
        ]);
    }
    let (nap_start, nap_end) = (room.get("napStart"), room.get("napEnd"));
    // R11: a nap window that can't be used is ignored, and shown.
    if (nap_start.truthy() || nap_end.truthy())
        && let Some(refused) = check_times(&nap_start, &nap_end)
    {
        ctx.problem(vec![
            ("rule", s("R11")),
            ("kind", s(refused)),
            ("recordKind", s("room")),
            ("recordId", id.clone()),
        ]);
    }
    let nap =
        if nap_start.truthy() && nap_end.truthy() && check_times(&nap_start, &nap_end).is_none() {
            Some((to_minutes(&nap_start)?, to_minutes(&nap_end)?))
        } else {
            None
        };
    let hours = ctx.hours_for(&id);
    let children = if hours.closed {
        Value::Number(0.0)
    } else {
        let limit = read_count(&room.get("childCount"));
        if limit == Some(None) {
            ctx.problem(vec![
                ("rule", s("R12")),
                ("kind", s("badCount")),
                ("recordKind", s("room")),
                ("roomId", id.clone()),
            ]);
        }
        match limit {
            None => Value::Number(0.0),
            other => count_value(other),
        }
    };
    let mut required = Vec::with_capacity(SLOTS);
    let mut no_age_group = false;
    for slot in 0..SLOTS {
        let minute = slot as i32 * SLOT_MINUTES;
        let is_open = !hours.closed && minute >= hours.open && minute < hours.close;
        let rule = if is_open {
            let napping = nap.is_some_and(|(a, b)| minute >= a && minute < b);
            ratio_need(
                age_group_ids.iter().filter_map(|id| ctx.age_groups.get(id)),
                children.as_number().unwrap_or(0.0),
                napping,
            )
        } else {
            Some(0.0)
        };
        if rule.is_none() {
            no_age_group = true;
        }
        // A count that can't be judged leaves the need unknown ("?"), never "needs nobody".
        required.push(if is_open && children.is_null() {
            None
        } else {
            rule
        });
    }
    // R6, R12: a room with no age group has no requirement; it shows "?" and is a problem.
    if no_age_group {
        ctx.problem(vec![
            ("rule", s("R12")),
            ("kind", s("noAgeGroup")),
            ("roomId", id.clone()),
        ]);
    }
    let need_unknown = if required.contains(&None) {
        s(if children.is_null() {
            "badCount"
        } else if age_group_ids.is_empty() {
            "noAgeGroup"
        } else if groups
            .iter()
            .any(|g| g.as_ref().is_none_or(|g| !g.truthy()))
        {
            "missingAgeGroup"
        } else {
            "invalidRatio"
        })
    } else {
        Value::Null
    };
    Ok(JudgedPlace {
        id,
        entry: None,
        children,
        required,
        present: tally.present,
        leads: tally.leads,
        need_unknown,
    })
}

/// R28: what a special program needs while it runs.
fn judge_program(ctx: &mut Ctx, e: usize, tally: Tally) -> JudgedPlace {
    let entry = ctx.running[e].clone();
    let p = entry.program.clone();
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
            Some(g) if !is_usable_ratio(&g.get("childrenPerTeacher")) => {
                unknown(ctx, "invalidRatio", "invalidRatio")
            }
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

/// R13: the parts of a cover its room doesn't need; only during opening hours (D49).
fn not_needed_covers(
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
        let lead = is_lead(&ctx.teachers[t].rec);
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
fn fine_slots(ctx: &Ctx, room_id: &Value, hours: Hours) -> Answer<Vec<Option<Value>>> {
    let mut fine: Vec<Option<Value>> = vec![None; SLOTS];
    if hours.closed {
        return Ok(fine);
    }
    for o in ctx
        .overrides_by_room
        .get(room_id)
        .map(|v| &v[..])
        .unwrap_or(&[])
    {
        let (from, to) = slot_range(&o.get("start"), &o.get("end"))?;
        let start = (from as f64).max(f64::from(hours.open) / 5.0);
        let end = (to as f64).min(f64::from(hours.close) / 5.0);
        let end_minutes = to_minutes(&o.get("end"))?;
        for slot in &mut fine[slot_steps(start, end)] {
            let longer = match slot {
                None => true,
                Some(f) => end_minutes > to_minutes(&f.get("end"))?,
            };
            if longer {
                *slot = Some(o.clone());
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

fn times(from: usize, to: usize) -> (Value, Value) {
    (
        Value::from(to_time(from as i32 * SLOT_MINUTES)),
        Value::from(to_time(to as i32 * SLOT_MINUTES)),
    )
}

struct Slot {
    need: Option<f64>,
    have: i32,
    lead: bool,
    fine: Value,
}

fn public_place(r: &JudgedPlace, ctx: &Ctx) -> Answer<Value> {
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
                match read_count(&entry.program.get("staffNeeded")) {
                    Some(Some(n)) => num(n),
                    _ => Value::Null,
                },
            );
            let group = entry.program.get("ageGroupId");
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
    // R6: what the room needs through the day ("?" shows as need: null).
    let required = stretches(&slots, |x| need_text(x.need), |_| true)
        .into_iter()
        .map(|(f, t)| {
            let (start, end) = times(f, t);
            record(vec![
                ("need", need_value(slots[f].need)),
                ("start", start),
                ("end", end),
            ])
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

fn segments_of(slots: &[Whereabouts]) -> Vec<Segment> {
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

fn segment_value(seg: &Segment) -> Value {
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

fn sort_problems(problems: &[Value]) -> Vec<Value> {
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

/// R34: the first day after `date` the center opens, as the rules plan it, looking up to a year ahead; null when none.
pub fn next_open_day(data: &Value, date: &Value, order: &dyn TextOrder) -> Answer<Value> {
    for n in 1..=366 {
        let next = Value::from(crate::dates::add_days(date, n)?);
        if crate::records::why_closed(&data.get("center"), &next)?.is_null()
            && !plan_day(data, &next, order)?.get("closed").truthy()
        {
            return Ok(next);
        }
    }
    Ok(Value::Null)
}

/// The teachers and rooms a problem is about, whatever fields it names them by: { teacherIds, roomIds }, each sorted, each once.
pub fn problem_subjects(problem: &Value, data: &Value) -> Answer<Value> {
    // Answered from the problem alone when it names no record to look up: the records may be missing
    // then (the screens ask that way). A record looked up in missing records is refused, as in JavaScript.
    if problem.is_nullish() {
        return Err(Thrown::type_error("no problem"));
    }
    let mut teacher_ids = KeySet::new();
    let mut room_ids = KeySet::new();
    // The first record in a list with an id, as Array.prototype.find goes: a missing record before it is refused.
    let first = |all: &Value, id: &Value| -> Answer<Option<Value>> {
        for r in items(all)? {
            if field(r, "id")?.same(id) {
                return Ok(Some(r.clone()));
            }
        }
        Ok(None)
    };
    let find = |key: &str, id: &Value| -> Answer<Option<Value>> {
        first(&field(data, key)?.or_else(list(vec![])), id)
    };
    let from_record =
        |kind: &Value, id: &Value, teacher_ids: &mut KeySet, room_ids: &mut KeySet| -> Answer<()> {
            match kind.as_str().unwrap_or("") {
                k @ ("usualBlock" | "absence" | "cover" | "override" | "dayChange" | "meeting") => {
                    let key = match k {
                        "usualBlock" => "usualBlocks",
                        "meeting" => "meetings",
                        "absence" => "absences",
                        "cover" => "covers",
                        "dayChange" => "dayChanges",
                        _ => "overrides",
                    };
                    if let Some(r) = find(key, id)? {
                        if r.get("teacherId").truthy() {
                            teacher_ids.add(r.get("teacherId"));
                        }
                        if r.get("roomId").truthy() {
                            room_ids.add(r.get("roomId"));
                        }
                    }
                }
                "teacher" => teacher_ids.add(id.clone()),
                "room" => room_ids.add(id.clone()),
                "ageGroup" => {
                    let rooms = field(data, "rooms")?.or_else(list(vec![]));
                    for room in items(&rooms)? {
                        if crate::records::includes(
                            &field(room, "ageGroupIds")?.or_else(list(vec![])),
                            id,
                        )? {
                            room_ids.add(room.get("id"));
                        }
                    }
                }
                "specialDay" => {
                    let days = field(data, "center")?
                        .get("specialDays")
                        .or_else(list(vec![]));
                    if let Some(d) = first(&days, id)? {
                        for r in items(&d.get("roomIds").or_else(list(vec![])))? {
                            room_ids.add(r.clone());
                        }
                    }
                }
                _ => {}
            }
            Ok(())
        };
    if problem.get("teacherId").truthy() {
        teacher_ids.add(problem.get("teacherId"));
    }
    if problem.get("roomId").truthy() {
        room_ids.add(problem.get("roomId"));
    }
    if problem.get("coverId").truthy() {
        from_record(
            &s("cover"),
            &problem.get("coverId"),
            &mut teacher_ids,
            &mut room_ids,
        )?;
    }
    let kind = problem.get("recordKind");
    if kind.truthy() && !problem.get("recordId").is_undefined() {
        from_record(
            &kind,
            &problem.get("recordId"),
            &mut teacher_ids,
            &mut room_ids,
        )?;
    }
    for id in items(&problem.get("recordIds").or_else(list(vec![])))? {
        from_record(&kind, id, &mut teacher_ids, &mut room_ids)?;
    }
    Ok(record(vec![
        (
            "teacherIds",
            list(crate::sort::sort_values(&teacher_ids.values(), by_key)),
        ),
        (
            "roomIds",
            list(crate::sort::sort_values(&room_ids.values(), by_key)),
        ),
    ]))
}

#[cfg(test)]
mod sort_records_tests {
    use super::*;
    use crate::json::parse;

    /// The order as it was first written: every record keyed "id, a NUL, the record written out".
    fn as_first_written(records: &Value) -> Vec<Value> {
        let mut keyed: Vec<(String, Value)> = items(records)
            .unwrap()
            .iter()
            .map(|r| {
                let id = r.get("id").or_else(s("")).to_text();
                let content = stringify(r).unwrap_or_else(|| "undefined".into());
                (format!("{id}\u{0}{content}"), r.clone())
            })
            .collect();
        sort_by(&mut keyed, |a, b| compare_text(&a.0, &b.0));
        keyed.into_iter().map(|(_, r)| r).collect()
    }

    fn written(list: &[Value]) -> Vec<String> {
        list.iter().map(|r| stringify(r).unwrap()).collect()
    }

    #[test]
    fn t8b_the_same_order_as_first_written() {
        // Ids alike, a prefix of another, numbers beside text, missing, empty, letters past ASCII and
        // past the first 65,536, records alike but for one field; short lists and one past 64.
        let tricky = r#"[{"id":"b","x":2},{"id":"a","x":9},{"id":"a","x":1},{"id":"ab"},{"id":1},{"id":"1","y":0},
            {"x":3},{"id":""},{"id":"é"},{"id":"e"},{"id":"😀"},{"id":"￿"},{"id":"a","x":1,"z":null},
            {"id":null},{"id":true},{"id":[1,2]},{"id":{"k":1}},{"id":"a\u0000"}]"#;
        let small = parse(tricky).unwrap();
        let mut long = items(&small).unwrap().to_vec();
        for i in 0..80 {
            long.push(
                parse(&format!(
                    r#"{{"id":"{}","n":{}}}"#,
                    ["b", "a", "ab", "é"][i % 4],
                    i % 7
                ))
                .unwrap(),
            );
        }
        let long = list(long);
        let no_nul = list(items(&small).unwrap()[..17].to_vec());
        for records in [&small, &long, &no_nul] {
            assert_eq!(
                written(&sort_records(records).unwrap()),
                written(&as_first_written(records))
            );
        }
    }
}
