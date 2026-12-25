//! How many people a place needs through the day, and why when that can't be known (R6, R9, R12, R28,
//! R64, R65): the one question (`need_of`) both kinds of place are judged by. Nobody outside the rules asks
//! it; they ask for the day around it. It says nothing of who is there (`judge_place`).
//!
//! A room's need is worked out from its children, its age groups and its need lines (`NeedLine`, R64): lines
//! kept on the room, each saying when, and any of a number of people, a ratio and a number of children.

use super::*;
use crate::dates::{day_number, is_date, whole_between};
use crate::early_childhood::{is_usable_ratio, ratio_need, staff_for};

/// A place whose need is asked: a room, by its place in `ctx.rooms`, or a special program running that
/// day, by its place in `ctx.running`.
#[derive(Clone, Copy)]
pub(crate) enum Place {
    Room(usize),
    Program(usize),
}

/// What a place needs on the day planned.
pub(crate) struct Need {
    /// The children it was worked out for; null when that can't be known, or when it needs a set number.
    pub children: Value,
    /// The people it needs in each slot, 0 while it isn't open; None when that can't be known ("?").
    pub required: Vec<Option<f64>>,
    /// Why it can't be known, else null.
    pub unknown: Value,
    /// R64: in each slot, the name of the need line with days, dates or hours that makes the need other than
    /// it would be without such lines; empty when no slot has one.
    pub by: Vec<Option<Value>>,
}

/// R64: a room's need lines, read once, in the order they were given.
pub struct NeedLines {
    lines: Vec<NeedLine>,
    /// R65: something is there that isn't a list, so nobody can say what the room needs on any day.
    unreadable: bool,
}

/// R64: one need line: when it applies, and what it asks.
struct NeedLine {
    /// Its place in the list, the first being 1, and its name ("" when it has none): shown, never judged.
    at: i32,
    name: Value,
    /// The days it is for; None when they can't be read, so it is for every day (R65).
    days: Option<Days>,
    /// In minutes; None: from the place's opening, to its closing.
    start: Option<i32>,
    end: Option<i32>,
    /// Never fewer people than this.
    at_least: Option<f64>,
    /// Children for each person, in place of the usual ratio.
    ratio: Option<f64>,
    /// Children, in place of the room's own number.
    children: Option<f64>,
    /// Whether it says a ratio, or a number of children, at all, usable or not.
    says_ratio: bool,
    says_children: bool,
    /// R65: every part of it can be read, and it asks for something.
    usable: bool,
}

/// The days a need line is for: these weekdays (none: every day), from a day to a day, as day numbers.
struct Days {
    weekdays: Vec<i32>,
    from: Option<i64>,
    until: Option<i64>,
}

/// Left out: nothing, null or blank text.
fn blank(value: &Value) -> bool {
    value.is_nullish()
        || value
            .as_str()
            .is_some_and(|t| crate::value::trim(t).is_empty())
}

impl NeedLines {
    pub(super) fn read(needs: &Value) -> NeedLines {
        let lines = match needs {
            Value::Array(lines) => (1..).zip(lines.iter()).map(NeedLine::read).collect(),
            _ => Vec::new(),
        };
        NeedLines {
            lines,
            unreadable: needs.as_array().is_none() && !blank(needs),
        }
    }

    fn any(&self) -> bool {
        self.unreadable || !self.lines.is_empty()
    }
}

impl NeedLine {
    fn read((at, rec): (i32, &Value)) -> NeedLine {
        let (start, end) = (rec.get("start"), rec.get("end"));
        let or = |time: &Value, open: &str| if blank(time) { s(open) } else { time.clone() };
        let times_read = check_times(&or(&start, "00:00"), &or(&end, "24:00")).is_none();
        let minutes = |time: &Value| (!blank(time)).then(|| to_minutes(time).ok()).flatten();
        let at_least = read_count(&rec.get("atLeast"));
        let children = read_count(&rec.get("children"));
        let ratio = rec.get("childrenPerPerson");
        let says_ratio = !blank(&ratio);
        let ratio_read = is_usable_ratio(&ratio);
        let days = Days::read(rec);
        let name = rec.get("name");
        NeedLine {
            at,
            usable: days.is_some()
                && times_read
                && at_least != Some(None)
                && children != Some(None)
                && ratio_read == says_ratio
                && (says_ratio || at_least.is_some() || children.is_some()),
            name: if name.is_string() { name } else { s("") },
            days,
            start: minutes(&start),
            end: minutes(&end),
            at_least: at_least.flatten(),
            ratio: ratio_read.then(|| ratio.to_number()),
            children: children.flatten(),
            says_ratio,
            says_children: children.is_some(),
        }
    }

    fn for_day(&self, day: i64, weekday: i32) -> bool {
        self.days.as_ref().is_none_or(|d| {
            (d.weekdays.is_empty() || d.weekdays.contains(&weekday))
                && d.from.is_none_or(|from| from <= day)
                && d.until.is_none_or(|until| day <= until)
        })
    }

    /// It has days, dates or hours, so it isn't always so.
    fn sometimes(&self) -> bool {
        self.start.is_some()
            || self.end.is_some()
            || self
                .days
                .as_ref()
                .is_some_and(|d| !d.weekdays.is_empty() || d.from.is_some() || d.until.is_some())
    }

    /// It is the group's usual ratio, in place of its age groups': a ratio and nothing else, always.
    fn usual_ratio(&self) -> bool {
        !self.sometimes()
            && self.ratio.is_some()
            && self.at_least.is_none()
            && self.children.is_none()
    }

    fn at_minute(&self, minute: i32) -> bool {
        self.start.is_none_or(|start| start <= minute) && self.end.is_none_or(|end| minute < end)
    }
}

impl Days {
    /// None when any part of them can't be read, or they end before they begin.
    fn read(rec: &Value) -> Option<Days> {
        rec.as_object()?;
        let weekdays = rec.get("weekdays");
        let weekdays = if blank(&weekdays) {
            Vec::new()
        } else {
            let mut read = Vec::new();
            for day in weekdays.as_array()? {
                let n = whole_number(day);
                if !whole_between(&n, 1.0, 7.0) {
                    return None;
                }
                read.push(n.to_number() as i32);
            }
            read.sort_unstable();
            read.dedup();
            read
        };
        let date = |key: &str| -> Option<Option<i64>> {
            let given = rec.get(key);
            if blank(&given) {
                Some(None)
            } else if is_date(&given) {
                Some(Some(day_number(&given.to_text())?))
            } else {
                None
            }
        };
        let (from, until) = (date("from")?, date("until")?);
        if from.zip(until).is_some_and(|(from, until)| until < from) {
            return None;
        }
        Some(Days {
            weekdays,
            from,
            until,
        })
    }

    /// How few dates they are, fewest first, counting only weekdays the center opens: those from a day to a
    /// day by how many there are, then those with no end (or beginning) by their weekdays, then by whether
    /// they have the one or the other.
    fn how_few(&self, open_weekdays: &[i32]) -> (bool, i64, i32) {
        let weekdays = open_weekdays
            .iter()
            .filter(|d| self.weekdays.is_empty() || self.weekdays.contains(d));
        match (self.from, self.until) {
            (Some(from), Some(until)) => {
                // 1970-01-01, day 0, was a Thursday.
                let first = (from + 3).rem_euclid(7) + 1;
                let dates = weekdays
                    .map(|&d| {
                        (until - from - (i64::from(d) - first).rem_euclid(7)).div_euclid(7) + 1
                    })
                    .sum();
                (false, dates, 0)
            }
            (from, until) => (
                true,
                weekdays.count() as i64,
                i32::from(from.is_none()) + i32::from(until.is_none()),
            ),
        }
    }
}

/// What a place needs on the day planned. What is wrong with its records is added to the day's problems.
pub(crate) fn need_of(ctx: &mut Ctx, place: Place) -> Answer<Need> {
    match place {
        Place::Room(i) => room_need(ctx, i),
        Place::Program(e) => Ok(program_need(ctx, e)),
    }
}

/// R9, R11: a room's nap window, in minutes, when its record gives one that can be used.
pub(crate) fn nap_window(room: &Room) -> Option<(i32, i32)> {
    let (start, end) = (&room.nap_start, &room.nap_end);
    if !(start.given() && end.given()) || check_time_pair(start, end).is_some() {
        return None;
    }
    Some((start.ok()?, end.ok()?))
}

/// The need in each slot: `at` for each minute from open to close, and nobody outside them.
fn through_the_day(
    open: i32,
    close: i32,
    mut at: impl FnMut(i32) -> Option<f64>,
) -> Vec<Option<f64>> {
    (0..SLOTS)
        .map(|slot| {
            let minute = slot as i32 * SLOT_MINUTES;
            if minute >= open && minute < close {
                at(minute)
            } else {
                Some(0.0)
            }
        })
        .collect()
}

/// What a room's need is worked out from on the day planned (R6, R9, R64).
struct Asked<'a> {
    /// The room's own number of children; None when it can't be judged.
    children: Option<f64>,
    groups: Vec<&'a AgeGroup>,
    /// It names an age group, there or not.
    names_group: bool,
    /// It has need lines, for this day or another.
    has_lines: bool,
    /// R64: a place that says nothing but how many people it needs (a gate).
    numbers_alone: bool,
    hours: Hours,
    open_weekdays: &'a [i32],
}

/// The need at a minute, and what it was worked out from.
#[derive(Clone, Copy)]
struct AtMinute {
    children: Option<f64>,
    need: Option<f64>,
    no_ratio: bool,
}

impl Asked<'_> {
    /// The need with these lines in force, given in the list's order.
    fn need(&self, lines: &[&NeedLine], napping: bool) -> AtMinute {
        let children = self.children_now(lines);
        let at_least = lines.iter().filter_map(|l| l.at_least).fold(0.0, f64::max);
        if self.numbers_alone {
            return AtMinute {
                children,
                need: Some(at_least),
                no_ratio: false,
            };
        }
        let by_ratio = self.by_ratio(lines, children.unwrap_or(0.0), napping);
        // R64: nobody is needed for no children, in a room with lines, whether or not it has a ratio; one
        // naming an age group that can't be used still shows what is wrong with it.
        let nobody = self.has_lines && children == Some(0.0) && !self.names_group;
        AtMinute {
            children,
            need: match (children, by_ratio) {
                // A count that can't be judged leaves the need unknown ("?"), never "needs nobody".
                (None, _) => None,
                (_, None) => nobody.then_some(0.0),
                // R64: nor for no children, whatever a line says is the least.
                (Some(0.0), _) => Some(0.0),
                (_, Some(need)) => Some(need.max(at_least)),
            },
            no_ratio: by_ratio.is_none() && !nobody,
        }
    }

    /// R64: the children there: the count of the line for the fewest dates, then the shortest hours, then
    /// the larger; else the room's own.
    fn children_now(&self, lines: &[&NeedLine]) -> Option<f64> {
        let mut now: Option<(&NeedLine, f64)> = None;
        for line in lines {
            let Some(n) = line.children else { continue };
            let wins = now.is_none_or(|(best, most)| {
                match self.how_particular(line).cmp(&self.how_particular(best)) {
                    Ordering::Less => true,
                    Ordering::Equal => n > most,
                    Ordering::Greater => false,
                }
            });
            if wins {
                now = Some((line, n));
            }
        }
        now.map_or(self.children, |(_, n)| Some(n))
    }

    /// How few dates a line is for, then for how many minutes of the room's usual hours.
    fn how_particular(&self, line: &NeedLine) -> ((bool, i64, i32), i32) {
        let start = line.start.unwrap_or(0).max(self.hours.usual_open);
        let end = line.end.unwrap_or(24 * 60).min(self.hours.usual_close);
        let dates = line.days.as_ref().map(|d| d.how_few(self.open_weekdays));
        (dates.unwrap_or_default(), end - start)
    }

    /// The people the children need by the ratio in force; None when there is none that can be used.
    /// R64: a line's ratio replaces the usual one for its time, as an age group's nap ratio does (R9), and
    /// where they overlap the strictest wins. The usual one is a line's that says only that, else each age
    /// group's own.
    fn by_ratio(&self, lines: &[&NeedLine], children: f64, napping: bool) -> Option<f64> {
        let strictest = |ratios: &mut dyn Iterator<Item = f64>| ratios.reduce(f64::min);
        let (usual, now): (Vec<&NeedLine>, Vec<&NeedLine>) = lines
            .iter()
            .filter(|l| l.ratio.is_some())
            .partition(|l| l.usual_ratio());
        let usual = strictest(&mut usual.iter().filter_map(|l| l.ratio));
        let now = strictest(&mut now.iter().filter_map(|l| l.ratio));
        if usual.is_none() && now.is_none() {
            return ratio_need(self.groups.iter().copied(), children, napping);
        }
        let counted = || self.groups.iter().filter(|g| g.counts());
        let nap = if napping {
            strictest(&mut counted().filter_map(|g| g.nap_ratio()))
        } else {
            None
        };
        // At nap the usual ratio still holds for an age group with no nap ratio of its own.
        let usual_holds =
            now.is_none() && (nap.is_none() || counted().any(|g| g.nap_ratio().is_none()));
        let usual = usual.filter(|_| usual_holds);
        strictest(&mut [now, nap, usual].into_iter().flatten()).map(|per| staff_for(children, per))
    }

    /// R64: the name of the line with days, dates or hours that makes the need what it is, when it would be
    /// other without such lines; the first in the list where several do. Those whose going would change
    /// nothing are taken away, the last first, so what is left is what makes it.
    fn made_by(&self, lines: &[&NeedLine], napping: bool) -> Option<Value> {
        if !lines.iter().any(|l| l.sometimes()) {
            return None;
        }
        let need = self.need(lines, napping).need;
        let always: Vec<&NeedLine> = lines.iter().copied().filter(|l| !l.sometimes()).collect();
        if self.need(&always, napping).need == need {
            return None;
        }
        let mut left = lines.to_vec();
        for i in (0..left.len()).rev() {
            let line = left.remove(i);
            if !line.sometimes() || self.need(&left, napping).need != need {
                left.insert(i, line);
            }
        }
        left.iter().find(|l| l.sometimes()).map(|l| l.name.clone())
    }
}

/// R6, R9, R12, R64, R65: a room needs its children's ratio, by its age groups, and what its need lines
/// say, while it is open.
fn room_need(ctx: &mut Ctx, i: usize) -> Answer<Need> {
    let rooms = Rc::clone(&ctx.rooms);
    let room = &rooms[i];
    let id = &room.id;
    // R12: a list that isn't one is refused here, when the room is judged, and not before.
    let age_group_ids = room.age_group_ids.clone()?;
    let age_groups = Rc::clone(&ctx.age_groups);
    let groups: Vec<Option<&AgeGroup>> = age_group_ids.iter().map(|g| age_groups.get(g)).collect();
    if groups.iter().flatten().any(|g| g.truthy && !g.usable) {
        ctx.problem(vec![
            ("rule", s("R12")),
            ("kind", s("invalidRatio")),
            ("roomId", id.clone()),
        ]);
    }
    let missing_group = groups.iter().any(|g| g.is_none_or(|g| !g.truthy));
    if missing_group {
        ctx.problem(vec![
            ("rule", s("R12")),
            ("kind", s("missingAgeGroup")),
            ("roomId", id.clone()),
        ]);
    }
    // R11: a nap window that can't be used is ignored, and shown.
    if (room.nap_start.given() || room.nap_end.given())
        && let Some(refused) = check_time_pair(&room.nap_start, &room.nap_end)
    {
        ctx.problem(vec![
            ("rule", s("R11")),
            ("kind", s(refused)),
            ("recordKind", s("room")),
            ("recordId", id.clone()),
        ]);
    }
    let nap = nap_window(room);
    let hours = ctx.hours_for(id);
    if hours.closed {
        return Ok(Need {
            children: Value::Number(0.0),
            required: vec![Some(0.0); SLOTS],
            unknown: Value::Null,
            by: Vec::new(),
        });
    }
    let children = room.child_count.unwrap_or(Some(0.0));
    if children.is_none() {
        ctx.problem(vec![
            ("rule", s("R12")),
            ("kind", s("badCount")),
            ("recordKind", s("room")),
            ("roomId", id.clone()),
        ]);
    }
    let (today, lines_refused) = lines_on_the_day(ctx, room, hours);
    let center = Rc::clone(&ctx.center);
    let lines = &room.needs.lines;
    let asked = Asked {
        children,
        groups: groups.iter().copied().flatten().collect(),
        names_group: !age_group_ids.is_empty(),
        has_lines: room.needs.any(),
        numbers_alone: room.needs.any()
            && age_group_ids.is_empty()
            && children == Some(0.0)
            && !lines.iter().any(|l| l.says_ratio || l.says_children),
        hours,
        open_weekdays: &center.open_weekdays,
    };
    let mut no_ratio = false;
    let mut unknown: Option<&str> = None;
    // The most children there at any minute it is open; None within when one of them can't be judged.
    let mut most: Option<Option<f64>> = None;
    let mut by: Vec<Option<Value>> = Vec::new();
    // The minute before's lines and nap, and what they came to: most minutes are as the one before.
    let mut before: Option<(Vec<&NeedLine>, bool, AtMinute, Option<Value>)> = None;
    let required = through_the_day(hours.open, hours.close, |minute| {
        let napping = nap.is_some_and(|(a, b)| minute >= a && minute < b);
        let now = || today.iter().copied().filter(|l| l.at_minute(minute));
        let same = before.as_ref().is_some_and(|(lines, nap, ..)| {
            *nap == napping && now().map(|l| l.at).eq(lines.iter().map(|l| l.at))
        });
        if !same {
            let lines: Vec<&NeedLine> = now().collect();
            let at = asked.need(&lines, napping);
            let made_by = asked.made_by(&lines, napping);
            before = Some((lines, napping, at, made_by));
        }
        let (_, _, at, made_by) = before.as_ref()?;
        no_ratio |= at.no_ratio;
        most = Some(match most {
            None => at.children,
            Some(so_far) => so_far.zip(at.children).map(|(a, b)| a.max(b)),
        });
        let need = if lines_refused { None } else { at.need };
        if need.is_none() {
            unknown.get_or_insert(if lines_refused {
                "badNeedLine"
            } else if at.children.is_none() {
                "badCount"
            } else if age_group_ids.is_empty() {
                "noAgeGroup"
            } else if missing_group {
                "missingAgeGroup"
            } else {
                "invalidRatio"
            });
        }
        if made_by.is_some() && !lines_refused {
            by.resize(SLOTS, None);
            by[(minute / SLOT_MINUTES) as usize] = made_by.clone();
        }
        need
    });
    // R6, R12: a room with no age group has no requirement; it shows "?" and is a problem.
    if no_ratio {
        ctx.problem(vec![
            ("rule", s("R12")),
            ("kind", s("noAgeGroup")),
            ("roomId", id.clone()),
        ]);
    }
    Ok(Need {
        children: count_value(Some(most.unwrap_or(children))),
        required,
        unknown: unknown.map_or(Value::Null, s),
        by,
    })
}

/// R64, R65: the room's need lines for the day planned that can be used, and whether one for it can't be,
/// each shown. R11: one partly or wholly outside the room's usual hours is shown too.
fn lines_on_the_day<'a>(ctx: &mut Ctx, room: &'a Room, hours: Hours) -> (Vec<&'a NeedLine>, bool) {
    let mut today = Vec::new();
    let mut refused = room.needs.unreadable;
    if refused {
        ctx.problem(vec![
            ("rule", s("R65")),
            ("kind", s("badNeedLine")),
            ("recordKind", s("room")),
            ("recordId", room.id.clone()),
        ]);
    }
    let Some(day) = day_number(&ctx.date.to_text()) else {
        return (today, refused);
    };
    for line in &room.needs.lines {
        if !line.for_day(day, ctx.weekday) {
            continue;
        }
        let (start, end) = (
            line.start.unwrap_or(hours.usual_open),
            line.end.unwrap_or(hours.usual_close),
        );
        let outside = start < hours.usual_open || end > hours.usual_close || start >= end;
        if !line.usable || outside {
            let (rule, kind) = if line.usable {
                ("R11", "outsideOpeningHours")
            } else {
                ("R65", "badNeedLine")
            };
            ctx.problem(vec![
                ("rule", s(rule)),
                ("kind", s(kind)),
                ("recordKind", s("room")),
                ("recordId", room.id.clone()),
                ("line", Value::from(line.at)),
                ("name", line.name.clone()),
            ]);
        }
        if line.usable {
            today.push(line);
        } else {
            refused = true;
        }
    }
    (today, refused)
}

/// R28: a special program needs, while it runs, the staff it says it needs or its children's ratio.
fn program_need(ctx: &mut Ctx, e: usize) -> Need {
    let entry = ctx.running[e].clone();
    let p = entry.program;
    let mut children = Value::Null;
    let mut need: Option<f64> = None;
    let mut unknown = Value::Null;
    let mut refuse = |ctx: &mut Ctx, kind: &str, why: &str| {
        ctx.problem(vec![
            ("rule", s("R28")),
            ("kind", s(kind)),
            ("recordKind", s("program")),
            ("recordId", p.id.clone()),
            ("programId", p.id.clone()),
        ]);
        unknown = s(why);
    };
    if p.staff_needed.is_some() == p.has_group() {
        refuse(ctx, "unclearNeed", "unclearNeed");
    } else if let Some(staff) = p.staff_needed {
        match staff {
            None => refuse(ctx, "badCount", "badStaffCount"),
            Some(n) => need = Some(n),
        }
    } else {
        let count = p.child_count;
        children = match count {
            None => Value::Number(0.0),
            given => count_value(given),
        };
        match ctx.age_groups.get(&p.age_group_id).cloned() {
            None => refuse(ctx, "missingAgeGroup", "missingAgeGroup"),
            Some(g) if !g.usable => refuse(ctx, "invalidRatio", "invalidRatio"),
            _ if count == Some(None) => refuse(ctx, "badCount", "badCount"),
            Some(g) => need = ratio_need([&g], children.as_number().unwrap_or(0.0), false),
        }
    }
    Need {
        children,
        required: through_the_day(entry.open, entry.close, |_| need),
        unknown,
        by: Vec::new(),
    }
}
