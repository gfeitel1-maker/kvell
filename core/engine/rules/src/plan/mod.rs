//! Planning a day (R1 to R38): where each teacher is, what each room and special program needs, which
//! are under, and the problems a person should see. Everything here works from the records alone: no
//! clock, no time zone, nothing random, so the same records and date always plan the same day.

use std::cell::OnceCell;
use std::cmp::Ordering;
use std::collections::HashSet;

use crate::dates::{
    SLOT_MINUTES, SLOTS, Time, check_time_pair, check_times, to_minutes, to_time, weekday_of,
    whole_number,
};
use crate::early_childhood::{self as by_ratio, AgeGroup, is_lead};
use crate::json::stringify;
use crate::order::{TextOrder, compare_names};
use crate::records::{
    Absence, Block, BlockKind, Recurrence, Repeat, SpecialDay, field, items, open_weekdays,
    program_where,
};
use crate::sort::{by_key, sort_by};
use crate::value::{KeyMap, KeySet, Object, Value, compare_text, list, record, text};
use crate::{Answer, Thrown};
use std::rc::Rc;

mod center_records;
mod judge;
mod locate;
mod need;
mod prepare;
mod times;
pub(crate) use center_records::*;
pub(crate) use judge::*;
pub(crate) use locate::*;
pub(crate) use need::*;
pub(crate) use prepare::*;
pub(crate) use times::*;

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

/// A teacher read once (audit step 5): the id, name and role as the record gave them, whether they lead,
/// and when they are active. Whether they are active depends on the date (R5), so what that is read from
/// is kept (`active_on`); `Ctx::active` is that for the day planned.
pub struct Teacher {
    pub id: Value,
    pub name: Value,
    pub role: Value,
    /// R13a: their role is "lead".
    pub lead: bool,
    /// R5 (D153): on the list or not, their first day and the day they stop.
    activity: crate::records::Activity,
}

impl Teacher {
    pub fn read(rec: &Value) -> Teacher {
        Teacher {
            id: rec.get("id"),
            name: rec.get("name"),
            role: rec.get("role"),
            lead: is_lead(rec),
            activity: crate::records::Activity::read(rec),
        }
    }

    /// R5 (D153): active on a date from their first day on, unless marked inactive, or inactive from a day
    /// on or before it.
    pub fn active_on(&self, date: &Value) -> bool {
        self.activity.active_on(date)
    }

    /// R5: they haven't left by a date, and their first day is after it.
    pub fn not_started(&self, date: &Value) -> bool {
        self.activity.starts_after(date) && !self.activity.has_left(date)
    }
}

/// A room read once (audit step 5): what the planner reads of it, each as the rules read it before, and
/// the record beside them. What can throw is held as the result, to be raised where the planner reads it.
pub struct Room {
    pub id: Value,
    /// Missing "active" means active.
    pub active: bool,
    /// The nap window's two times, read once (R41).
    pub nap_start: Time,
    pub nap_end: Time,
    /// R6, R12: the child count: a whole number (Some(Some(n))), not given (None), or one that can't be judged.
    pub child_count: Option<Option<f64>>,
    /// R6, R12: the age groups it names. A TypeError when they aren't a list, thrown when the room is judged.
    pub age_group_ids: Result<Vec<Value>, Thrown>,
    /// R24: its own usual hours, as the center's fill in what it leaves out.
    pub own_hours: Option<Result<(i32, i32), &'static str>>,
    /// R64: the lines saying what it needs, beside its children and age groups.
    pub needs: NeedLines,
}

impl Room {
    pub fn read(rec: &Value, center: &Center) -> Room {
        Room {
            id: rec.get("id"),
            active: !matches!(rec.get("active"), Value::Bool(false)),
            nap_start: Time::read(rec.get_ref("napStart")),
            nap_end: Time::read(rec.get_ref("napEnd")),
            child_count: read_count(&rec.get("childCount")),
            age_group_ids: items(&rec.get("ageGroupIds").or_else(list(vec![])))
                .map(<[Value]>::to_vec),
            own_hours: own_hours(center, rec),
            needs: NeedLines::read(&rec.get("needs")),
        }
    }
}

/// The center read once (audit step 5, R2, R11, R24, R45): what the planner reads of it, each as the rules
/// read it before. The record itself stays, as the week marks are still read from it for each date. What
/// can throw is held as the result or the time, to be raised where the planner reads it.
pub struct Center {
    pub rec: Value,
    /// R11: its usual opening and closing, a missing or null one being midnight and the day's end. A time
    /// that isn't one is raised where `prepare` asks for the minutes.
    pub open: Time,
    pub close: Time,
    /// R24: what a room's missing hours fall back to: the center's when it is set, else midnight and the day's end.
    room_open: Time,
    room_close: Time,
    /// R13a: the lead check is on only for `leadRequired: true` (D74).
    pub lead_required: bool,
    /// R2, R34: the weekdays it opens, 1 to 7.
    pub open_weekdays: Vec<i32>,
    /// R45: the weeks its usual schedules repeat over.
    pub cycle_weeks: i32,
    /// R2a: its special days. A TypeError when they aren't a list, thrown where the day's hours are narrowed.
    pub special_days: Result<Vec<SpecialDay>, Thrown>,
}

impl Center {
    pub fn read(rec: &Value) -> Center {
        let set = |key: &str, default: &str| {
            let value = rec.get(key);
            if value.truthy() { value } else { s(default) }
        };
        Center {
            rec: rec.clone(),
            open: Time::read(&rec.get("openTime").or_else(s("00:00"))),
            close: Time::read(&rec.get("closeTime").or_else(s("24:00"))),
            room_open: Time::read(&set("openTime", "00:00")),
            room_close: Time::read(&set("closeTime", "24:00")),
            lead_required: matches!(rec.get("leadRequired"), Value::Bool(true)),
            open_weekdays: open_weekdays(rec),
            cycle_weeks: crate::records::cycle_weeks(rec),
            special_days: items(&rec.get("specialDays").or_else(list(vec![])))
                .map(|all| all.iter().map(SpecialDay::read).collect()),
        }
    }
}

/// A special program read once (audit step 5, R27, R28): what the planner reads of it, each as the rules
/// read it before, and the record beside it (its room and the place typed are read from it by `program_where`).
#[derive(Clone, Debug)]
pub struct Program {
    pub rec: Value,
    pub id: Value,
    pub name: Value,
    /// Missing "active" means active; only `false` is not.
    pub active: bool,
    pub start: Time,
    pub end: Time,
    /// R28: a count of staff it needs, as `read_count` reads it.
    pub staff_needed: Option<Option<f64>>,
    /// R28: the age group it needs staff for, when it names no count.
    pub age_group_id: Value,
    pub child_count: Option<Option<f64>>,
}

impl Program {
    pub fn read(rec: &Value) -> Program {
        Program {
            rec: rec.clone(),
            id: rec.get("id"),
            name: rec.get("name"),
            active: !matches!(rec.get("active"), Value::Bool(false)),
            start: Time::read(rec.get_ref("start")),
            end: Time::read(rec.get_ref("end")),
            staff_needed: read_count(&rec.get("staffNeeded")),
            age_group_id: rec.get("ageGroupId"),
            child_count: read_count(&rec.get("childCount")),
        }
    }

    /// R28: it names an age group.
    pub fn has_group(&self) -> bool {
        self.age_group_id.truthy()
    }
}

/// One day of a special program read once (audit step 5, R27, R31).
pub struct ProgramDay {
    pub id: Value,
    pub program_id: Value,
    pub when: Recurrence,
    /// Its own times; the program's fill in whichever it leaves out.
    pub start: Time,
    pub end: Time,
}

impl ProgramDay {
    pub fn read(rec: &Value) -> ProgramDay {
        ProgramDay {
            id: rec.get("id"),
            program_id: rec.get("programId"),
            when: Recurrence::read(rec),
            start: Time::read(rec.get_ref("start")),
            end: Time::read(rec.get_ref("end")),
        }
    }

    /// R31: it has times of its own (either is given).
    pub fn own_times(&self) -> bool {
        self.start.given() || self.end.given()
    }
}

/// A usual block (or meeting place, or block made for the day) on the day planned: the block read once
/// (`Block`, audit step 3) and what the day does to it.
#[derive(Clone)]
pub(crate) struct UsualBlock {
    block: Rc<Block>,
    never_applies: bool,
    /// R43: a break or planning time a one-day change lays over the day planned (R46: or new hours' block).
    day_change: bool,
    /// R43: a usual break or planning time a one-day change moves or skips, so it counts for nothing that day.
    off: bool,
    /// R44: one person's place in a meeting (its kind "meeting").
    meeting: bool,
}

impl std::ops::Deref for UsualBlock {
    type Target = Block;
    fn deref(&self) -> &Block {
        &self.block
    }
}

impl UsualBlock {
    fn new(block: Block, day_change: bool, meeting: bool) -> UsualBlock {
        UsualBlock {
            block: Rc::new(block),
            never_applies: false,
            day_change,
            off: false,
            meeting,
        }
    }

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
    pub id: Value,
    pub teacher_id: Value,
    /// R11: the times, read once.
    pub start: Time,
    pub end: Time,
    /// R29: the cover's place: its program when it names one, else its room.
    pub place_id: Value,
    pub program: bool,
    pub two_places: bool,
}

impl Cover {
    /// A cover read once (audit step 4). Its place is `cover_place_id`'s, with the program kept to its own
    /// truthiness: a program id of "0" or [] is a program, 0 and "" are none.
    pub fn read(rec: &Value) -> Cover {
        let program_id = rec.get("programId");
        let room_id = rec.get("roomId");
        let program = program_id.truthy();
        Cover {
            id: rec.get("id"),
            teacher_id: rec.get("teacherId"),
            start: Time::read(rec.get_ref("start")),
            end: Time::read(rec.get_ref("end")),
            two_places: program && room_id.truthy(),
            place_id: if program { program_id } else { room_id },
            program,
        }
    }
}

/// R27: a special program running on the day planned.
#[derive(Clone)]
pub struct RunningProgram {
    pub id: Value,
    pub program_day_id: Value,
    pub program: Program,
    pub name: Value,
    pub place: Value,
    pub open: i32,
    pub close: i32,
}

/// Everything about the day planned: the center's records, shared (`CenterRecords`), and what the date makes
/// of them.
pub struct Ctx {
    pub center: Rc<Center>,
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
    age_groups: Rc<KeyMap<AgeGroup>>,
    pub rooms: Rc<Vec<Room>>,
    pub rooms_by_id: Rc<KeyMap<usize>>,
    pub teachers: Rc<Vec<Teacher>>,
    teachers_by_id: Rc<KeyMap<usize>>,
    /// R5: whether each of `teachers` is active on the date.
    pub active: Vec<bool>,
    all_blocks: Vec<UsualBlock>,
    usual_blocks: Vec<usize>,
    blocks_by_teacher: KeyMap<Vec<usize>>,
    pub absences: Vec<Absence>,
    /// R61: when a person can't be here that day, in minutes, as the records were given it.
    not_here: Vec<(Value, i32, i32)>,
    covers: Vec<Cover>,
    overrides_by_room: KeyMap<Vec<Value>>,
    problems: Problems,
    slot_problems: Vec<Value>,
    scheduled: KeySet,
    room_usual: KeyMap<(i32, i32)>,
    span: (i32, i32),
    programs_by_id: Rc<KeyMap<Program>>,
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
    /// R61: at a time they can't be here.
    NotHere,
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
            WhereKind::NotHere => "notHere",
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
    /// R61: where the plan put them at a time they can't be here, when it put them anywhere.
    pub planned: Option<Box<Whereabouts>>,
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
            planned: None,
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
    /// R64: the need line behind each slot's need, by its name; empty when none is.
    by: Vec<Option<Value>>,
    pub present: Vec<i32>,
    pub leads: Vec<i32>,
    need_unknown: Value,
}

/// The day planned, and the working behind it that cover and stand-ins ask about.
pub struct Work {
    pub ctx: Ctx,
    pub whereabouts: Vec<Vec<Whereabouts>>,
    /// Never changed after `Work::new`: `by_place` below is built from it once and would go stale.
    pub places: Vec<JudgedPlace>,
    pub segments: Vec<Vec<Segment>>,
    pub plan: Value,
    /// `places_by_id`, made the first time it is asked (T12).
    by_place: OnceCell<KeyMap<usize>>,
}

impl Work {
    fn new(ctx: Ctx, whereabouts: Vec<Vec<Whereabouts>>, places: Vec<JudgedPlace>) -> Self {
        Work {
            ctx,
            whereabouts,
            places,
            segments: Vec::new(),
            plan: Value::Null,
            by_place: OnceCell::new(),
        }
    }

    /// The rooms and programs judged, by id (a later one with the same id wins, as the plan's lookups
    /// do). Made once per day worked out, however often cover asks it.
    pub fn places_by_id(&self) -> &KeyMap<usize> {
        self.by_place.get_or_init(|| {
            let mut m = KeyMap::new();
            for (i, r) in self.places.iter().enumerate() {
                m.set(r.id.clone(), i);
            }
            m
        })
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
    analyse_day(&CenterRecords::read(data)?, date, order)
}

/// `analyse` for records read already.
pub fn analyse_day(records: &CenterRecords, date: &Value, order: &dyn TextOrder) -> Answer<Work> {
    analyse_with(records, date, order, true)
}

/// The day worked out as far as where everyone is (`ctx` and `whereabouts`, and the places judged), for
/// questions that read only that (R60, T8b): the public plan isn't built, so `segments` is empty and
/// `plan` is null. Every step that can refuse the records still runs, in the same order (a room marked
/// fine is checked as the public plan would check it), so records refused by `analyse` are refused here
/// with the same error.
pub fn analyse_whereabouts(
    records: &CenterRecords,
    date: &Value,
    order: &dyn TextOrder,
) -> Answer<Work> {
    analyse_with(records, date, order, false)
}

fn analyse_with(
    records: &CenterRecords,
    date: &Value,
    order: &dyn TextOrder,
    public: bool,
) -> Answer<Work> {
    let mut ctx = prepare_day(records, date, order)?;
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
                places.push(judge_place(&mut ctx, Place::Room(i), t)?);
            }
        }
    }
    // R27: each special program running that day comes after the rooms.
    for i in 0..ctx.running.len() {
        let t = tally.get(&ctx.running[i].id).cloned().unwrap_or_default();
        places.push(judge_place(&mut ctx, Place::Program(i), t)?);
    }
    not_needed_covers(&mut ctx, &places, &whereabouts)?;
    if !public {
        for r in &places {
            fine_slots(&ctx, &r.id, ctx.hours_for(&r.id))?;
        }
        return Ok(Work::new(ctx, whereabouts, places));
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
        segments,
        plan: Value::Object(Rc::new(plan)),
        ..Work::new(ctx, whereabouts, places)
    })
}

#[derive(Clone, Default)]
pub(crate) struct Tally {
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
        self.teachers_by_id.get(id).is_some_and(|&i| self.active[i])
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
                || (block.repeats_onto(&self.date, self.weekday) && block.in_week(self.week)))
    }
}

/// R34: the first day after `date` the center opens, as the rules plan it, looking up to a year ahead; null when none.
pub fn next_open_day(data: &Value, date: &Value, order: &dyn TextOrder) -> Answer<Value> {
    // Read at the first day that isn't plainly closed, so what is wrong with the records comes after that.
    let mut records = None;
    for n in 1..=366 {
        let next = Value::from(crate::dates::add_days(date, n)?);
        if !crate::records::why_closed(&data.get("center"), &next)?.is_null() {
            continue;
        }
        let records = match &mut records {
            Some(read) => read,
            none => none.insert(CenterRecords::read(data)?),
        };
        if !analyse_day(records, &next, order)?.ctx.closed {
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
    // R61: every room a person planned while they can't be here would be in.
    for id in items(&problem.get("roomIds").or_else(list(vec![])))? {
        room_ids.add(id.clone());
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

#[cfg(test)]
mod cover_tests {
    use super::*;
    use crate::json::{decode, parse};

    fn read(json: &str) -> Cover {
        Cover::read(&decode(&parse(json).unwrap()))
    }

    /// R29: a cover names a room or a special program; with a program it is a program cover, and naming a
    /// room too is two places. A program id of "0" or a list is a program; 0, "" and none are not.
    #[test]
    fn a_cover_is_a_program_cover_when_its_program_id_is_truthy() {
        let c = read(
            r#"{ "id": "c1", "teacherId": "t1", "roomId": "r1", "start": "08:00", "end": "09:03" }"#,
        );
        assert!(!c.program && !c.two_places && c.place_id.same(&"r1".into()));
        assert!(c.id.same(&"c1".into()) && c.teacher_id.same(&"t1".into()));
        assert_eq!((c.start.ok(), c.end.ok()), (Some(480), Some(543)));
        assert!(c.start.given() && check_time_pair(&c.start, &c.end).is_some());
        let c = read(r#"{ "programId": "p1", "roomId": "r1" }"#);
        assert!(c.program && c.two_places && c.place_id.same(&"p1".into()));
        let c = read(r#"{ "programId": "p1" }"#);
        assert!(c.program && !c.two_places && c.place_id.same(&"p1".into()));
        for program in [r#""0""#, "[]", "true", "1"] {
            let c = read(&format!(r#"{{ "programId": {program}, "roomId": "r1" }}"#));
            assert!(c.program && c.two_places, "{program}");
        }
        for program in ["0", r#""""#, "false", "null"] {
            let c = read(&format!(r#"{{ "programId": {program}, "roomId": "r1" }}"#));
            assert!(
                !c.program && !c.two_places && c.place_id.same(&"r1".into()),
                "{program}"
            );
        }
        let c = read(r#"{ "programId": "p1", "roomId": "" }"#);
        assert!(c.program && !c.two_places);
        let c = read("{}");
        assert!(!c.program && !c.two_places && c.place_id.is_nullish());
        assert!(!c.start.given() && !c.end.given());
    }
}
