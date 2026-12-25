//! How many people a place needs through the day, and why when that can't be known (R6, R9, R12, R28):
//! the one question (`need_of`) both kinds of place are judged by. Nobody outside the rules asks it; they
//! ask for the day around it. It says nothing of who is there (`judge_place`).

use super::*;
use crate::early_childhood::ratio_need;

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

/// R6, R9, R12: a room needs its children's ratio, by its age groups, while it is open.
fn room_need(ctx: &mut Ctx, i: usize) -> Answer<Need> {
    let id = ctx.rooms[i].id.clone();
    // R12: a list that isn't one is refused here, when the room is judged, and not before.
    let age_group_ids = ctx.rooms[i].age_group_ids.clone()?;
    let groups: Vec<Option<AgeGroup>> = age_group_ids
        .iter()
        .map(|g| ctx.age_groups.get(g).cloned())
        .collect();
    if groups
        .iter()
        .any(|g| g.as_ref().is_some_and(|g| g.truthy && !g.usable))
    {
        ctx.problem(vec![
            ("rule", s("R12")),
            ("kind", s("invalidRatio")),
            ("roomId", id.clone()),
        ]);
    }
    let missing_group = groups.iter().any(|g| g.as_ref().is_none_or(|g| !g.truthy));
    if missing_group {
        ctx.problem(vec![
            ("rule", s("R12")),
            ("kind", s("missingAgeGroup")),
            ("roomId", id.clone()),
        ]);
    }
    // R11: a nap window that can't be used is ignored, and shown.
    let (nap_start, nap_end) = (&ctx.rooms[i].nap_start, &ctx.rooms[i].nap_end);
    if (nap_start.given() || nap_end.given())
        && let Some(refused) = check_time_pair(nap_start, nap_end)
    {
        ctx.problem(vec![
            ("rule", s("R11")),
            ("kind", s(refused)),
            ("recordKind", s("room")),
            ("recordId", id.clone()),
        ]);
    }
    let nap = nap_window(&ctx.rooms[i]);
    let hours = ctx.hours_for(&id);
    if hours.closed {
        return Ok(Need {
            children: Value::Number(0.0),
            required: vec![Some(0.0); SLOTS],
            unknown: Value::Null,
        });
    }
    let children = match ctx.rooms[i].child_count {
        None => Value::Number(0.0),
        given => count_value(given),
    };
    if children.is_null() {
        ctx.problem(vec![
            ("rule", s("R12")),
            ("kind", s("badCount")),
            ("recordKind", s("room")),
            ("roomId", id.clone()),
        ]);
    }
    let mut no_age_group = false;
    let required = through_the_day(hours.open, hours.close, |minute| {
        let napping = nap.is_some_and(|(a, b)| minute >= a && minute < b);
        let need = ratio_need(
            groups.iter().flatten(),
            children.as_number().unwrap_or(0.0),
            napping,
        );
        no_age_group |= need.is_none();
        // A count that can't be judged leaves the need unknown ("?"), never "needs nobody".
        if children.is_null() { None } else { need }
    });
    // R6, R12: a room with no age group has no requirement; it shows "?" and is a problem.
    if no_age_group {
        ctx.problem(vec![
            ("rule", s("R12")),
            ("kind", s("noAgeGroup")),
            ("roomId", id.clone()),
        ]);
    }
    let unknown = if required.contains(&None) {
        s(if children.is_null() {
            "badCount"
        } else if age_group_ids.is_empty() {
            "noAgeGroup"
        } else if missing_group {
            "missingAgeGroup"
        } else {
            "invalidRatio"
        })
    } else {
        Value::Null
    };
    Ok(Need {
        children,
        required,
        unknown,
    })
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
    }
}
