//! Finding cover (R14) and a whole-day stand-in (R38): everyone who could be chosen, with the plain facts
//! about where each is and what choosing them would do, grouped as Assign cover shows them. Nobody is
//! ranked, recommended or picked (D23).

use crate::dates::{SLOT_MINUTES, SLOTS, check_time_pair, check_times, to_minutes, to_time};
use crate::order::{TextOrder, name_text};
use crate::plan::{
    CenterRecords, Counted, WhereKind, Work, absence_counted, analyse, analyse_day,
    available_blocks, shifts, shifts_are_covers, slot_range, stretches, when_here,
    without_absences,
};
use crate::records::{Absence, items};
use crate::sort::{by_key, sort_by, sort_by_keys};
use crate::value::{KeyMap, Value, compare_text, list, record, text};
use crate::{Answer, Thrown};

fn s(v: &str) -> Value {
    text(v)
}

/// R11, R14: why the rules refuse to list who could cover a stretch: a time's refusal, or noSuchRoom
/// when the place is neither an active room nor a special program running that day; null when they answer.
pub fn cover_refusal(
    data: &Value,
    date: &Value,
    place_id: &Value,
    start: &Value,
    end: &Value,
    order: &dyn TextOrder,
) -> Answer<Value> {
    if let Some(refused) = check_times(start, end) {
        return Ok(s(refused));
    }
    let work = analyse(data, date, order)?;
    Ok(refusal_in(&work, place_id))
}

fn refusal_in(work: &Work, place_id: &Value) -> Value {
    let ctx = &work.ctx;
    let room = ctx
        .rooms_by_id
        .get(place_id)
        .is_some_and(|&i| ctx.rooms[i].active);
    if room || ctx.running_by_id.has(place_id) {
        Value::Null
    } else {
        s("noSuchRoom")
    }
}

/// The active teachers in name order (R35), then by id: how every list of who could cover is ordered.
fn in_name_order(work: &Work, order: &dyn TextOrder, keep: impl Fn(usize) -> bool) -> Vec<usize> {
    let mut chosen: Vec<usize> = (0..work.ctx.teachers.len())
        .filter(|&t| work.ctx.active[t] && keep(t))
        .collect();
    let teachers = &work.ctx.teachers;
    sort_by_keys(
        &mut chosen,
        |&t| (name_text(&teachers[t].name), &teachers[t].id),
        |a, b| order.names(&a.0, &b.0).then_with(|| by_key(a.1, b.1)),
    );
    chosen
}

/// R14: everyone who could be chosen to cover a place for a time, alphabetically, with the facts for
/// that time, what choosing them would do to other rooms (D36) and when they are available (R37). A
/// stretch the rules refuse throws a CoverRefused naming why.
pub fn cover_options(
    data: &Value,
    date: &Value,
    place_id: &Value,
    start: &Value,
    end: &Value,
    order: &dyn TextOrder,
) -> Answer<Value> {
    if let Some(refused) = check_times(start, end) {
        return Err(Thrown::cover_refused(refused));
    }
    let work = analyse(data, date, order)?;
    if let Some(refused) = refusal_in(&work, place_id).as_str() {
        return Err(Thrown::cover_refused(refused));
    }
    let mut out = Vec::new();
    for t in in_name_order(&work, order, |_| true) {
        let teacher = &work.ctx.teachers[t];
        out.push(record(vec![
            ("teacherId", teacher.id.clone()),
            ("name", teacher.name.clone()),
            (
                "facts",
                list(facts_in_window(&work, &teacher.id, place_id, start, end)?),
            ),
            ("effects", list(effects_of(&work, t, place_id, start, end)?)),
            ("available", available_times(&work, &teacher.id)),
        ]));
    }
    Ok(list(out))
}

/// R37: when a teacher is available that day, less any time they are absent or can't be here (R61), as
/// [{ start, end }].
fn available_times(work: &Work, teacher_id: &Value) -> Value {
    let Some(joined) = available_blocks(&work.ctx, teacher_id) else {
        return list(vec![]);
    };
    list(
        when_here(&work.ctx, teacher_id, &joined)
            .into_iter()
            .map(|(a, b)| {
                record(vec![
                    ("start", Value::from(to_time(a))),
                    ("end", Value::from(to_time(b))),
                ])
            })
            .collect(),
    )
}

fn facts_in_window(
    work: &Work,
    teacher_id: &Value,
    place_id: &Value,
    start: &Value,
    end: &Value,
) -> Answer<Vec<Value>> {
    let (s0, e) = (to_minutes(start)?, to_minutes(end)?);
    let mut facts = Vec::new();
    let mut cursor = s0;
    let gap = |from: i32, to: i32| {
        record(vec![
            ("status", s("notScheduled")),
            ("start", Value::from(to_time(from))),
            ("end", Value::from(to_time(to))),
        ])
    };
    for seg in work.segments_of(teacher_id)? {
        let from = s0.max(seg.start);
        let to = e.min(seg.end);
        if to <= from {
            continue;
        }
        if from > cursor {
            facts.push(gap(cursor, from));
        }
        let room = seg.room_id.clone().unwrap_or_default();
        let status = match &seg.place {
            WhereKind::Room if room.same(place_id) => "inThisRoom",
            WhereKind::Room if seg.cover_id.is_some() => "covering",
            WhereKind::Room => "inRoom",
            WhereKind::Conflict => "doubleBooked",
            other => other.name(),
        };
        let mut fields = vec![
            ("status", s(status)),
            ("start", Value::from(to_time(from))),
            ("end", Value::from(to_time(to))),
        ];
        if room.truthy() && !room.same(place_id) {
            fields.push(("roomId", room));
        }
        facts.push(record(fields));
        cursor = to;
    }
    if cursor < e {
        facts.push(gap(cursor, e));
    }
    Ok(facts)
}

/// What changes for other rooms if this teacher covers the chosen place for the window: new or deeper
/// shortfalls, and rooms newly without a lead (D36).
fn effects_of(
    work: &Work,
    t: usize,
    chosen: &Value,
    start: &Value,
    end: &Value,
) -> Answer<Vec<Value>> {
    let ctx = &work.ctx;
    let teacher = &ctx.teachers[t];
    // A cover that couldn't apply changes nothing. R30: on a closed day only a program running can be covered.
    if (ctx.closed && !ctx.running_by_id.has(chosen))
        || ctx.hours_for(chosen).closed
        || !ctx.active[t]
    {
        return Ok(Vec::new());
    }
    let by_place = work.places_by_id();
    let lead = teacher.lead;
    let mut worse: KeyMap<Vec<f64>> = KeyMap::new();
    let mut lost: KeyMap<Vec<bool>> = KeyMap::new();
    let (from, to) = slot_range(start, end)?;
    for i in from..to.min(SLOTS) {
        let place = &work.whereabouts[t][i];
        // Only a teacher counted in another room leaves it short.
        if place.kind != WhereKind::Room || place.place_id.same(chosen) {
            continue;
        }
        let r = &work.places[*by_place
            .get(&place.place_id)
            .ok_or_else(|| Thrown::type_error("a place that isn't planned"))?];
        let Some(need) = r.required[i] else { continue };
        let before = (need - f64::from(r.present[i])).max(0.0);
        let after = (need - f64::from(r.present[i] - 1)).max(0.0);
        if after > before {
            worse.entry(&r.id, || vec![0.0; SLOTS])[i] = after;
        }
        // R33: taking a lead out of a special program loses nothing.
        if ctx.lead_required && r.entry.is_none() && lead && need >= 1.0 && r.leads[i] == 1 {
            lost.entry(&r.id, || vec![false; SLOTS])[i] = true;
        }
    }
    let mut effects: Vec<(String, Value)> = Vec::new();
    let mut add = |id: &Value, kind: &str, f: usize, t: usize, short: Option<f64>| {
        let (start, end) = (
            to_time(f as i32 * SLOT_MINUTES),
            to_time(t as i32 * SLOT_MINUTES),
        );
        let rank = if kind == "under" { 0 } else { 1 };
        let key = format!("{}|{}|{}", id.to_text(), start, rank);
        let mut fields = vec![("roomId", id.clone()), ("kind", s(kind))];
        if let Some(n) = short {
            fields.push(("short", Value::Number(n)));
        }
        fields.push(("start", Value::from(start)));
        fields.push(("end", Value::from(end)));
        effects.push((key, record(fields)));
    };
    for (id, values) in worse.iter() {
        for (f, t) in stretches(
            values,
            |v| Value::from(crate::number::number_to_string(*v)),
            |v| *v > 0.0,
        ) {
            add(id, "under", f, t, Some(values[f]));
        }
    }
    for (id, marks) in lost.iter() {
        for (f, t) in stretches(marks, |_| Value::Bool(true), |v| *v) {
            add(id, "noLead", f, t, None);
        }
    }
    sort_by(&mut effects, |a, b| compare_text(&a.0, &b.0));
    Ok(effects.into_iter().map(|(_, e)| e).collect())
}

/// A piece of an absent teacher's day (R38): a room or a running program, and its times.
#[derive(Clone)]
struct Piece {
    program: bool,
    place: Value,
    start: i32,
    end: i32,
}

impl Piece {
    /// The piece's place as its record says it: { roomId } or { programId }.
    fn place_fields(&self) -> (&'static str, Value) {
        if self.program && self.place.truthy() {
            ("programId", self.place.clone())
        } else if self.program {
            ("roomId", Value::Undefined)
        } else {
            ("roomId", self.place.clone())
        }
    }
    /// R29: the place it staffs.
    fn place_id(&self) -> Value {
        self.place_fields().1
    }
    /// The piece as standInPieces says it: { roomId or programId, start, end }.
    fn value(&self) -> Value {
        let key = if self.program { "programId" } else { "roomId" };
        record(vec![
            (key, self.place.clone()),
            ("start", Value::from(to_time(self.start))),
            ("end", Value::from(to_time(self.end))),
        ])
    }
}

/// A teacher's shifts that day, in minutes (R39).
type Shifts = Vec<(i32, i32)>;

/// R38 (D163): an absent teacher's day as Kvell shows it without their absence, as the pieces a
/// stand-in takes: each stretch they would be in a room or special program, joined where one place
/// runs on, in time order. A time they can't be here (R61) is set aside too: the day still needs someone.
/// With them, R40 (D175): the teacher's shifts that day from their usual blocks (R39), in minutes; none
/// for a teacher whose shifts are their covers (a substitute).
fn pieces_of(
    data: &Value,
    records: &CenterRecords,
    date: &Value,
    teacher_id: &Value,
    order: &dyn TextOrder,
) -> Answer<(Vec<Piece>, Shifts)> {
    let absences = data.get("absences").or_else(list(vec![]));
    let mut kept = Vec::new();
    for a in items(&absences)? {
        if !Absence::is_of_on(a, teacher_id, date)? {
            kept.push(a.clone());
        }
    }
    let mut records = records.with_absences(list(kept));
    let not_here = data.get("notHere");
    if not_here.truthy() {
        let others = items(&not_here)?.iter();
        let others = others.filter(|n| !n.get("teacherId").same(teacher_id));
        records = records.with_not_here(list(others.cloned().collect()));
    }
    let work = analyse_day(&records, date, order)?;
    let mut pieces: Vec<(Value, i32, i32)> = Vec::new();
    let mine = work.ctx.teachers.iter().position(|t| t.id.same(teacher_id));
    for seg in mine.map(|i| &work.segments[i][..]).unwrap_or(&[]) {
        if seg.place != WhereKind::Room {
            continue;
        }
        let room = seg.room_id.clone().unwrap_or_default();
        match pieces.last_mut() {
            Some(last) if last.0.same(&room) && last.2 == seg.start => last.2 = seg.end,
            _ => pieces.push((room, seg.start, seg.end)),
        }
    }
    let pieces = pieces
        .into_iter()
        .map(|(place, start, end)| Piece {
            program: work.ctx.running_by_id.has(&place),
            place,
            start,
            end,
        })
        .collect();
    let shifts = if shifts_are_covers(&work.ctx, teacher_id) {
        Vec::new()
    } else {
        shifts(&work.ctx, teacher_id)
    };
    Ok((pieces, shifts))
}

/// R40 (D175): one shift of an absent teacher's day: the usual shift's times, its pieces, and the
/// stretches of them outside the shift (`extra`: a cover of theirs between or around shifts).
struct Part {
    start: i32,
    end: i32,
    pieces: Vec<Piece>,
    extra: Vec<(i32, i32)>,
}

/// How far a stretch is from a shift, in minutes (0 when they touch).
fn distance((from, to): (i32, i32), (start, end): (i32, i32)) -> i32 {
    if to <= start {
        start - to
    } else if from >= end {
        from - end
    } else {
        0
    }
}

/// R40 (a recommendation, not Greg's words): the pieces of an absent teacher's day split by their
/// usual shifts (R39), each piece clipped at the shifts' edges; a piece, or part of one, outside every
/// shift goes with the nearest shift, the earlier on a tie. A shift with no piece is left out.
fn parts_of(pieces: &[Piece], shifts: &[(i32, i32)]) -> Vec<Part> {
    let mut parts: Vec<Part> = shifts
        .iter()
        .map(|&(start, end)| Part {
            start,
            end,
            pieces: Vec::new(),
            extra: Vec::new(),
        })
        .collect();
    if parts.is_empty() {
        return parts;
    }
    for p in pieces {
        // Cut the piece at every shift edge inside it, then give each bit to its shift or the nearest.
        let mut cuts = vec![p.start, p.end];
        for &(from, to) in shifts {
            cuts.extend([from, to].into_iter().filter(|&t| p.start < t && t < p.end));
        }
        cuts.sort_unstable();
        cuts.dedup();
        for w in cuts.windows(2) {
            let bit = (w[0], w[1]);
            let inside = shifts
                .iter()
                .position(|&(from, to)| from <= bit.0 && bit.1 <= to);
            let i = inside.unwrap_or_else(|| {
                (0..shifts.len())
                    .min_by_key(|&i| (distance(bit, shifts[i]), i))
                    .unwrap_or(0)
            });
            let part = &mut parts[i];
            if inside.is_none() {
                match part.extra.last_mut() {
                    Some(last) if last.1 == bit.0 => last.1 = bit.1,
                    _ => part.extra.push(bit),
                }
            }
            part.pieces.push(Piece {
                program: p.program,
                place: p.place.clone(),
                start: bit.0,
                end: bit.1,
            });
        }
    }
    for part in &mut parts {
        part.pieces.sort_by_key(|p| p.start);
        let mut joined: Vec<Piece> = Vec::new();
        for p in part.pieces.drain(..) {
            match joined.last_mut() {
                Some(last) if last.place.same(&p.place) && last.end == p.start => last.end = p.end,
                _ => joined.push(p),
            }
        }
        part.pieces = joined;
        part.extra.sort_unstable();
    }
    parts.retain(|p| !p.pieces.is_empty());
    parts
}

/// R38: the pieces of an absent teacher's day, as [{ roomId or programId, start, end }].
pub fn stand_in_pieces(
    data: &Value,
    date: &Value,
    teacher_id: &Value,
    order: &dyn TextOrder,
) -> Answer<Value> {
    Ok(list(
        pieces_of(data, &CenterRecords::read(data)?, date, teacher_id, order)?
            .0
            .iter()
            .map(Piece::value)
            .collect(),
    ))
}

/// R38 (D163), R40 (D175), R14, D23: who could stand in for an absent teacher on a date:
/// { pieces, options }, everyone, as R38 lists them. For a teacher whose usual blocks give them two
/// shifts or more with pieces in them, also `shifts`, each { start, end, extra, pieces, options } with
/// who could take that shift alone, and `byShift`: nobody can take the whole day (every piece, nothing
/// missed), so one person is put in for each shift.
pub fn stand_in_options(
    data: &Value,
    date: &Value,
    teacher_id: &Value,
    order: &dyn TextOrder,
) -> Answer<Value> {
    let records = CenterRecords::read(data)?;
    let (pieces, shifts) = pieces_of(data, &records, date, teacher_id, order)?;
    // The day as it stands, worked out once for the whole day's options and each shift's (T12); not at
    // all when there is nothing to stand in for, as before.
    let work = if pieces.is_empty() {
        None
    } else {
        Some(analyse_day(&records, date, order)?)
    };
    let options = match &work {
        Some(work) => stand_in_options_from(work, teacher_id, &pieces, order)?,
        None => Vec::new(),
    };
    let parts = parts_of(&pieces, &shifts);
    let mut answer = vec![
        ("pieces", list(pieces.iter().map(Piece::value).collect())),
        ("options", list(options.clone())),
    ];
    // A day of one shift (or a substitute's, by their covers) answers as R38 always has. Shifts hold
    // pieces, so a day of two or more was worked out above.
    if let (Some(work), true) = (&work, parts.len() > 1) {
        let mut by_shift = true;
        for o in &options {
            if items(&o.get("misses"))?.is_empty() {
                by_shift = false;
            }
        }
        let mut shift_values = Vec::new();
        for part in &parts {
            let extra = part
                .extra
                .iter()
                .map(|&(from, to)| {
                    record(vec![
                        ("start", Value::from(to_time(from))),
                        ("end", Value::from(to_time(to))),
                    ])
                })
                .collect();
            shift_values.push(record(vec![
                ("start", Value::from(to_time(part.start))),
                ("end", Value::from(to_time(part.end))),
                ("extra", list(extra)),
                (
                    "pieces",
                    list(part.pieces.iter().map(Piece::value).collect()),
                ),
                (
                    "options",
                    list(stand_in_options_from(
                        work,
                        teacher_id,
                        &part.pieces,
                        order,
                    )?),
                ),
            ]));
        }
        answer.push(("shifts", list(shift_values)));
        answer.push(("byShift", Value::Bool(by_shift)));
    }
    Ok(record(answer))
}

fn stand_in_options_from(
    work: &Work,
    teacher_id: &Value,
    pieces: &[Piece],
    order: &dyn TextOrder,
) -> Answer<Vec<Value>> {
    let ctx = &work.ctx;
    // R38: not the absent teacher, and nobody away the whole day (R3). The planned day's absences are
    // those of the date, so there is no date to match here.
    let keep: Vec<bool> = ctx
        .teachers
        .iter()
        .map(|teacher| {
            !teacher.id.same(teacher_id)
                && !ctx
                    .absences
                    .iter()
                    .any(|a| a.teacher_id.same(&teacher.id) && a.whole_day())
        })
        .collect();
    let mut out = Vec::new();
    for t in in_name_order(work, order, |t| keep[t]) {
        let teacher = &ctx.teachers[t];
        let (takes, misses) = stand_in_parts(work, &teacher.id, pieces);
        let mut facts = Vec::new();
        for p in pieces {
            let place = p.place_id();
            for f in facts_in_window(
                work,
                &teacher.id,
                &place,
                &Value::from(to_time(p.start)),
                &Value::from(to_time(p.end)),
            )? {
                facts.push(f.with("placeId", place.clone()));
            }
        }
        let mut effects = Vec::new();
        for p in &takes {
            effects.extend(effects_of(
                work,
                t,
                &p.place_id(),
                &Value::from(to_time(p.start)),
                &Value::from(to_time(p.end)),
            )?);
        }
        // R39: an absence with only one of its times as it counts.
        let mut out_times: Vec<Value> = ctx
            .absences
            .iter()
            .filter(|a| a.teacher_id.same(&teacher.id))
            .filter_map(|a| match absence_counted(ctx, a) {
                Counted::Times(from, to) | Counted::OneTime { from, to, .. } => Some(record(vec![
                    ("start", Value::from(to_time(from))),
                    ("end", Value::from(to_time(to))),
                ])),
                _ => None,
            })
            .collect();
        sort_by(&mut out_times, |a, b| {
            by_key(a.get_ref("start"), b.get_ref("start"))
        });
        out.push(record(vec![
            ("teacherId", teacher.id.clone()),
            ("name", teacher.name.clone()),
            ("role", teacher.role.clone()),
            ("facts", list(facts)),
            ("effects", list(effects)),
            ("available", available_times(work, &teacher.id)),
            ("out", list(out_times)),
            (
                "takes",
                list(takes.iter().map(|p| p.part_value(None)).collect()),
            ),
            (
                "misses",
                list(
                    misses
                        .iter()
                        .map(|(p, why)| p.part_value(Some(why)))
                        .collect(),
                ),
            ),
        ]));
    }
    Ok(out)
}

impl Piece {
    /// A part taken or missed: { roomId or programId (as the piece's place says it), start, end, why? }.
    fn part_value(&self, why: Option<&str>) -> Value {
        let (k, v) = self.place_fields();
        let mut fields = vec![
            (k, v),
            ("start", Value::from(to_time(self.start))),
            ("end", Value::from(to_time(self.end))),
        ];
        if let Some(w) = why {
            fields.push(("why", s(w)));
        }
        record(fields)
    }
}

/// R38: the pieces one person can take (absent nowhere in them, able to be here (R61), and within when
/// they said they are available that day), and the rest, each with why.
fn stand_in_parts(
    work: &Work,
    teacher_id: &Value,
    pieces: &[Piece],
) -> (Vec<Piece>, Vec<(Piece, &'static str)>) {
    let ctx = &work.ctx;
    let said = available_blocks(ctx, teacher_id);
    let day = [(0, 24 * 60)];
    let free = without_absences(ctx, teacher_id, &day);
    let here = when_here(ctx, teacher_id, &day);
    let can = match said {
        None => here.clone(),
        Some(said) => when_here(ctx, teacher_id, &said),
    };
    let within = |all: &[(i32, i32)], m: i32| all.iter().any(|&(a, b)| a <= m && m < b);
    // Time they'd be absent is said so, then time they can't be here; the rest of what they can't take is
    // outside when they said they are available.
    let why_at = |m: i32| {
        if !within(&free, m) {
            "absent"
        } else if !within(&here, m) {
            "notHere"
        } else {
            "notAvailable"
        }
    };
    let mut takes = Vec::new();
    let mut misses = Vec::new();
    let part = |p: &Piece, start: i32, end: i32| Piece {
        program: p.program,
        place: p.place.clone(),
        start,
        end,
    };
    for p in pieces {
        let (s0, e) = (p.start, p.end);
        let mut cursor = s0;
        let gap = |from: i32, to: i32, misses: &mut Vec<(Piece, &'static str)>| {
            let mut m = from;
            while m < to {
                let why = why_at(m);
                let mut next = m + SLOT_MINUTES;
                while next < to && why_at(next) == why {
                    next += SLOT_MINUTES;
                }
                misses.push((part(p, m, next.min(to)), why));
                m = next.min(to);
            }
        };
        for &(a, b) in &can {
            let from = s0.max(a);
            let to = e.min(b);
            if to <= from {
                continue;
            }
            if from > cursor {
                gap(cursor, from, &mut misses);
            }
            takes.push(part(p, from, to));
            cursor = to;
        }
        if cursor < e {
            gap(cursor, e, &mut misses);
        }
    }
    (takes, misses)
}

/// An option's name as its group is sorted by (R35): its text trimmed, or blank when it isn't text.
fn option_name(option: &Value) -> &str {
    option
        .get_ref("name")
        .as_str()
        .map(crate::value::trim)
        .unwrap_or("")
}

/// R14, D98, SHOW-100, SHOW-101: Assign cover's groups. Answers and the orders callers send name them
/// as text (`name`).
#[derive(Clone, Copy, PartialEq, Eq)]
enum CoverGroup {
    Free,
    Away,
    Elsewhere,
    Off,
    Here,
    Absent,
    /// R61: can't be here for any of it.
    NotHere,
}

impl CoverGroup {
    /// Assign cover's groups, in their order: the order they are declared in, so `g as usize` is
    /// a group's place here.
    const ALL: [CoverGroup; 7] = [
        CoverGroup::Free,
        CoverGroup::Away,
        CoverGroup::Elsewhere,
        CoverGroup::Off,
        CoverGroup::Here,
        CoverGroup::Absent,
        CoverGroup::NotHere,
    ];
}

// `g as usize` is a group's place in `ALL`: a reordering of one but not the other fails the build.
const _: () = {
    let mut i = 0;
    while i < CoverGroup::ALL.len() {
        assert!(CoverGroup::ALL[i] as usize == i);
        i += 1;
    }
};

impl CoverGroup {
    fn name(self) -> &'static str {
        match self {
            CoverGroup::Free => "free",
            CoverGroup::Away => "away",
            CoverGroup::Elsewhere => "elsewhere",
            CoverGroup::Off => "off",
            CoverGroup::Here => "here",
            CoverGroup::Absent => "absent",
            CoverGroup::NotHere => "notHere",
        }
    }

    /// The group a caller's order names: exactly its name, as text. Anything else names none.
    fn named(v: &Value) -> Option<CoverGroup> {
        CoverGroup::ALL
            .into_iter()
            .find(|g| v.as_str() == Some(g.name()))
    }

    /// The group one fact's status puts a teacher in.
    fn of_status(status: &Value) -> CoverGroup {
        match status.as_str() {
            Some("onShift") => CoverGroup::Free,
            Some("break" | "planning" | "meeting") => CoverGroup::Away,
            Some("notScheduled") => CoverGroup::Off,
            Some("inThisRoom") => CoverGroup::Here,
            Some("absent") => CoverGroup::Absent,
            Some("notHere") => CoverGroup::NotHere,
            _ => CoverGroup::Elsewhere,
        }
    }
}

/// Where a partial fit goes: the first of these that any part of their stretch has. Time they can't be here
/// (R61) isn't among them: a partial fit always has another part, and goes by that.
pub const PARTIAL_ORDER: [&str; 6] = ["elsewhere", "absent", "away", "here", "off", "free"];
/// R38: in the stand-in list, already in the absent teacher's room comes ahead of a break.
pub const STAND_IN_ORDER: [&str; 6] = ["elsewhere", "absent", "here", "away", "off", "free"];

/// The partial order a caller gives, or the usual one.
pub fn order_or(order: &Value, default: [&str; 6]) -> Value {
    if order.is_undefined() {
        list(default.iter().map(|k| s(k)).collect())
    } else {
        order.clone()
    }
}

/// R14: one teacher's group for the stretch, and whether it is a partial fit. No facts reads as not
/// scheduled. Facts in more than one group are a partial fit, in the first group `order` names that
/// they have; none when it names none of them. The order is read only then, after every fact.
fn group_of(facts: &Value, order: &Value) -> Answer<(Option<CoverGroup>, bool)> {
    // The groups the facts have, one bit each (`CoverGroup as u8`).
    let mut has = 0u8;
    for f in items(&facts.or_else(list(vec![])))? {
        if f.is_nullish() {
            return Err(Thrown::type_error("a fact that is missing"));
        }
        has |= 1 << CoverGroup::of_status(f.get_ref("status")) as u8;
    }
    let had = |g: &CoverGroup| has & (1 << *g as u8) != 0;
    Ok(match has.count_ones() {
        0 => (Some(CoverGroup::Off), false),
        1 => (CoverGroup::ALL.into_iter().find(had), false),
        _ => (
            items(order)?.iter().filter_map(CoverGroup::named).find(had),
            true,
        ),
    })
}

/// R14: { group, partial } for one teacher's facts for the stretch (`group_of`); `group` is missing
/// when `order` names none of their groups.
pub fn cover_group_of(facts: &Value, order: &Value) -> Answer<Value> {
    let (group, partial) = group_of(facts, order)?;
    Ok(record(vec![
        ("group", group.map(|g| s(g.name())).unwrap_or_default()),
        ("partial", Value::Bool(partial)),
    ]))
}

/// R14: cover options in Assign cover's groups: [{ key, options }], each group alphabetical by name,
/// then by id, empty groups left out; each option with `partial` set. An option whose facts' groups
/// `order` doesn't name throws a TypeError "no such group".
pub fn group_cover_options(
    options: &Value,
    order: &Value,
    text_order: &dyn TextOrder,
) -> Answer<Value> {
    let mut groups: Vec<Vec<Value>> = vec![Vec::new(); CoverGroup::ALL.len()];
    for option in items(&options.or_else(list(vec![])))? {
        if option.is_nullish() {
            return Err(Thrown::type_error("an option that is missing"));
        }
        let (group, partial) = group_of(option.get_ref("facts"), order)?;
        let group = group.ok_or_else(|| Thrown::type_error("no such group"))?;
        groups[group as usize].push(option.with("partial", Value::Bool(partial)));
    }
    let mut out = Vec::new();
    for (group, mut members) in CoverGroup::ALL.into_iter().zip(groups) {
        if members.is_empty() {
            continue;
        }
        sort_by_keys(
            &mut members,
            |o| (option_name(o).to_owned(), o.get_ref("teacherId").to_text()),
            |a, b| {
                text_order
                    .names(&a.0, &b.0)
                    .then_with(|| text_order.text(&a.1, &b.1))
            },
        );
        out.push(record(vec![
            ("key", s(group.name())),
            ("options", list(members)),
        ]));
    }
    Ok(list(out))
}

/// R41 (D187): the least of a gap, in minutes, someone must be able to give to count as "could go in".
const COULD_GO_IN_MINUTES: i32 = 15;

/// What one 5-minute slot of a gap is for one person (R41).
#[derive(Clone, Copy, PartialEq)]
enum Slot {
    Absent,
    /// R44: in a meeting.
    Meeting,
    /// R61: can't be here.
    NotHere,
    Here,
    Away,
    Free,
    Off,
    Spare,
    Short,
    OnlyLead,
    Unknown,
    DoubleBooked,
}

impl Slot {
    fn gives(self) -> bool {
        matches!(self, Slot::Free | Slot::Off | Slot::Spare)
    }
}

/// R41 (D187): the pop-up's group for a role: substitutes and floaters, admins, or the teachers
/// (lead, assistant, and anyone whose role isn't one of these).
fn could_go_in_group(role: &Value) -> &'static str {
    match role.as_str() {
        Some("substitute" | "float") => "subs",
        Some("admin") => "admins",
        _ => "teachers",
    }
}

/// R41: a room's nap window, in minutes, when its record gives one that can be used (as the plan reads it, R11).
fn nap_window(work: &Work, place_id: &Value) -> Option<(i32, i32)> {
    let ctx = &work.ctx;
    let room = &ctx.rooms[*ctx.rooms_by_id.get(place_id)?];
    let (a, b) = (&room.nap_start, &room.nap_end);
    if !(a.given() && b.given()) || check_time_pair(a, b).is_some() {
        return None;
    }
    Some((a.ok()?, b.ok()?))
}

/// R41 (D187, D23): who could go in to a place for a gap, as plain facts, for every active teacher of any
/// role in name order (R35), nobody left out: `can` when, for at least 15 minutes of the gap in all (or
/// all of a shorter gap), they are not absent, able to be here (R61), not on a break or planning time, not
/// already counted in this place, and either on shift in no place, not scheduled, or in another place that keeps its need
/// without them then, and its lead when the center requires one (R13a; never a special
/// program's, R33); `gives`
/// those times, joined; `whole` when that is all of the gap. `group` is by role alone (substitutes and
/// floaters, the teachers, admins) and `fact` the one plain fact the pop-up says of them. Nothing is
/// ranked or scored. A stretch the rules refuse throws a CoverRefused naming why, as coverOptions does.
pub fn could_go_in(
    data: &Value,
    date: &Value,
    place_id: &Value,
    start: &Value,
    end: &Value,
    order: &dyn TextOrder,
) -> Answer<Value> {
    if let Some(refused) = check_times(start, end) {
        return Err(Thrown::cover_refused(refused));
    }
    let work = analyse(data, date, order)?;
    if let Some(refused) = refusal_in(&work, place_id).as_str() {
        return Err(Thrown::cover_refused(refused));
    }
    let by_place = work.places_by_id();
    let (from, to) = slot_range(start, end)?;
    let to = to.min(SLOTS);
    let mut out = Vec::new();
    for t in in_name_order(&work, order, |_| true) {
        let teacher = &work.ctx.teachers[t];
        let mut slots = Vec::with_capacity(to.saturating_sub(from));
        // For a place they are in: the place, how many it has to spare (or is short) and whether it naps then.
        // Kept for each place they are in during the gap, so the one said is judged on its own times only.
        let mut spares: Vec<(Value, f64, bool)> = Vec::new(); // (place, least spare, all at nap)
        let mut shorts: Vec<(Value, f64)> = Vec::new(); // (place, most short)
        let mut only_lead: Option<Value> = None;
        let mut unknown: Option<Value> = None;
        let lead = teacher.lead;
        for i in from..to {
            let place = &work.whereabouts[t][i];
            let slot = match place.kind {
                WhereKind::Absent => Slot::Absent,
                WhereKind::Break | WhereKind::Planning => Slot::Away,
                WhereKind::Meeting => Slot::Meeting,
                WhereKind::NotHere => Slot::NotHere,
                WhereKind::OnShift => Slot::Free,
                WhereKind::None => Slot::Off,
                WhereKind::Conflict => Slot::DoubleBooked,
                WhereKind::Room if place.place_id.same(place_id) => Slot::Here,
                WhereKind::Room => {
                    let judged = by_place.get(&place.place_id).map(|&p| &work.places[p]);
                    match judged.and_then(|r| r.required[i].map(|need| (r, need))) {
                        None => {
                            unknown.get_or_insert_with(|| place.place_id.clone());
                            Slot::Unknown
                        }
                        Some((r, need)) => {
                            let left = f64::from(r.present[i] - 1);
                            // R13a (never for a special program, R33): the only lead leaving a room that needs one leaves it without a lead (an effect, D36).
                            let last_lead = work.ctx.lead_required
                                && r.entry.is_none()
                                && lead
                                && need >= 1.0
                                && r.leads[i] == 1;
                            if left >= need && last_lead {
                                only_lead.get_or_insert_with(|| r.id.clone());
                                Slot::OnlyLead
                            } else if left >= need {
                                let minute = i as i32 * SLOT_MINUTES;
                                let napping = nap_window(&work, &r.id)
                                    .is_some_and(|(a, b)| minute >= a && minute < b);
                                let extra = (f64::from(r.present[i]) - need).floor();
                                match spares.iter_mut().find(|s| s.0.same(&r.id)) {
                                    Some(s) => {
                                        s.1 = s.1.min(extra);
                                        s.2 = s.2 && napping;
                                    }
                                    None => spares.push((r.id.clone(), extra, napping)),
                                }
                                Slot::Spare
                            } else {
                                let by = need - left;
                                match shorts.iter_mut().find(|s| s.0.same(&r.id)) {
                                    Some(s) => s.1 = s.1.max(by),
                                    None => shorts.push((r.id.clone(), by)),
                                }
                                Slot::Short
                            }
                        }
                    }
                }
            };
            slots.push(slot);
        }
        // Moving between places in the gap, the one said is the one with least to spare, or left
        // shortest; the first of them on a tie.
        let spare = spares
            .into_iter()
            .reduce(|a, b| if b.1 < a.1 { b } else { a });
        let short = shorts
            .into_iter()
            .reduce(|a, b| if b.1 > a.1 { b } else { a });
        let given = slots.iter().filter(|s| s.gives()).count() as i32 * SLOT_MINUTES;
        // A gap shorter than the least is enough when all of it is given.
        let least = COULD_GO_IN_MINUTES.min(slots.len() as i32 * SLOT_MINUTES);
        let can = !slots.is_empty() && given >= least;
        let whole = can && slots.iter().all(|s| s.gives());
        let gives: Vec<Value> = if can {
            stretches(&slots, |_| Value::Bool(true), |s| s.gives())
                .into_iter()
                .map(|(a, b)| {
                    record(vec![
                        (
                            "start",
                            Value::from(to_time((from + a) as i32 * SLOT_MINUTES)),
                        ),
                        (
                            "end",
                            Value::from(to_time((from + b) as i32 * SLOT_MINUTES)),
                        ),
                    ])
                })
                .collect()
        } else {
            Vec::new()
        };
        let has = |k: Slot| slots.contains(&k);
        let all = |k: Slot| !slots.is_empty() && slots.iter().all(|s| *s == k);
        let mut fact = Vec::new();
        let kind = if can {
            if let Some((room, extra, at_nap)) = &spare {
                fact.push(("roomId", room.clone()));
                fact.push(("spare", Value::Number(*extra)));
                fact.push(("nap", Value::Bool(*at_nap)));
                "spare"
            } else if has(Slot::Free) {
                "free"
            } else {
                "notScheduled"
            }
        } else if all(Slot::Absent) {
            "absent"
        } else if all(Slot::NotHere) {
            "notHere"
        } else if all(Slot::Here) {
            "here"
        } else if let Some((room, by)) = &short {
            fact.push(("roomId", room.clone()));
            fact.push(("short", Value::Number(*by)));
            "short"
        } else if let Some(room) = &only_lead {
            fact.push(("roomId", room.clone()));
            "onlyLead"
        } else if has(Slot::Meeting) {
            "meeting"
        } else if has(Slot::Away) {
            "break"
        } else if has(Slot::Absent) {
            "absent"
        } else if has(Slot::NotHere) {
            "notHere"
        } else if has(Slot::Here) {
            "here"
        } else if has(Slot::DoubleBooked) {
            "doubleBooked"
        } else if let Some(room) = &unknown {
            fact.push(("roomId", room.clone()));
            "inRoom"
        } else if has(Slot::Free) {
            "free"
        } else {
            "notScheduled"
        };
        fact.insert(0, ("kind", s(kind)));
        let role = teacher.role.clone();
        out.push(record(vec![
            ("teacherId", teacher.id.clone()),
            ("name", teacher.name.clone()),
            ("role", role.clone()),
            ("group", s(could_go_in_group(&role))),
            ("can", Value::Bool(can)),
            ("whole", Value::Bool(whole)),
            ("gives", list(gives)),
            ("fact", record(fact)),
        ]));
    }
    Ok(list(out))
}

/// R41 (D187): the pop-up's list a center can turn on: only those who could go in, in three groups in
/// Greg's order (substitutes and floaters, the teachers, admins), empty groups left out; within each,
/// those who can take the whole gap first, then by name (R35), then by id. Nothing else orders it (D23).
pub fn group_could_go_in(options: &Value, text_order: &dyn TextOrder) -> Answer<Value> {
    const GROUPS: [&str; 3] = ["subs", "teachers", "admins"];
    let mut groups: Vec<Vec<Value>> = vec![Vec::new(); GROUPS.len()];
    for option in items(&options.or_else(list(vec![])))? {
        if option.is_nullish() {
            return Err(Thrown::type_error("an option that is missing"));
        }
        if option.get_ref("can").same(&Value::Bool(true)) {
            let at = GROUPS
                .iter()
                .position(|g| option.get_ref("group").is(g))
                .unwrap_or(1);
            groups[at].push(option.clone());
        }
    }
    let whole = |o: &Value| o.get_ref("whole").same(&Value::Bool(true));
    let mut out = Vec::new();
    for (key, mut members) in GROUPS.iter().zip(groups) {
        if members.is_empty() {
            continue;
        }
        sort_by_keys(
            &mut members,
            |o| {
                (
                    whole(o),
                    option_name(o).to_owned(),
                    o.get_ref("teacherId").to_text(),
                )
            },
            |a, b| {
                b.0.cmp(&a.0)
                    .then_with(|| text_order.names(&a.1, &b.1))
                    .then_with(|| text_order.text(&a.2, &b.2))
            },
        );
        out.push(record(vec![("key", s(key)), ("options", list(members))]));
    }
    Ok(list(out))
}
