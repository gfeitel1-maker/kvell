//! R60 (D199): each person's hours on a day, for a center that turns on hours for payroll. Worked out from
//! the day as planned (R1 to R46), never typed in or kept (ACCESS-6). Kvell is a double check, never where
//! pay is decided (D122): minutes only, no rates and no judging of overtime. Counted in the plan's 5-minute
//! slots, so a minute is counted once however placements overlap.

use crate::Answer;
use crate::dates::SLOT_MINUTES;
use crate::order::TextOrder;
use crate::plan::{WhereKind, Whereabouts, analyse, has_usual_week};
use crate::value::{KeyMap, Value, list, record};

/// Worked: placed in a room or a special program (usual block, cover or stand-in), on shift, in planning
/// time or in a meeting; in two places at once counts once.
fn worked(w: &Whereabouts) -> bool {
    matches!(
        w.kind,
        WhereKind::Room
            | WhereKind::OnShift
            | WhereKind::Planning
            | WhereKind::Meeting
            | WhereKind::Conflict
    )
}

/// R60: `[{ teacherId, worked, break, timeOut: [{ absenceId, minutes }], usual, beyond, asNeeded, breakLost }]`,
/// in minutes, one for each person with any of them that day, in the records' order.
/// - worked: every minute worked, as the day stands.
/// - break: the minutes of a break they take. A break a cover takes over (R10) is worked, and the day is
///   marked `breakLost`; planning time a cover takes is just worked.
/// - timeOut: the worked minutes of their usual day an absence took away, by absence (the screens find its
///   reason; the rules never read one, D25). A break inside an absence is neither time out nor break.
/// - usual: the minutes their usual day works on that date (its week in the cycle, special days and one-day
///   changes applied, a shift switch or a break moved or skipped; no covers, meetings or absences).
/// - beyond: the minutes worked outside their usual day's worked minutes.
/// - asNeeded: for someone with no usual week at all (a substitute, an admin), every minute worked, in place
///   of beyond.
pub fn day_hours(data: &Value, date: &Value, order: &dyn TextOrder) -> Answer<Value> {
    let day = analyse(data, date, order)?;
    let none = || list(Vec::new());
    let plain = data
        .with("covers", none())
        .with("absences", none())
        .with("meetings", none());
    let usual = analyse(&plain, date, order)?;
    let mut out = Vec::new();
    for (t, teacher) in day.ctx.teachers.iter().enumerate() {
        let slots = &day.whereabouts[t];
        let usual_slots = &usual.whereabouts[t];
        let (mut work, mut rest, mut usual_work, mut beyond) = (0, 0, 0, 0);
        let mut out_by: KeyMap<i32> = KeyMap::new();
        let mut out_order: Vec<Value> = Vec::new();
        let mut break_lost = false;
        for (now, was) in slots.iter().zip(usual_slots.iter()) {
            let was_worked = worked(was);
            if was_worked {
                usual_work += SLOT_MINUTES;
            }
            if worked(now) {
                work += SLOT_MINUTES;
                // R10: a cover over a break (not planning time) takes it.
                if now
                    .usual
                    .as_ref()
                    .is_some_and(|u| u.kind == WhereKind::Break)
                {
                    break_lost = true;
                }
                if !was_worked {
                    beyond += SLOT_MINUTES;
                }
            } else if now.kind == WhereKind::Break {
                rest += SLOT_MINUTES;
            } else if now.kind == WhereKind::Absent && was_worked {
                let id = now.absence_id.clone();
                match out_by.get(&id) {
                    Some(&m) => out_by.set(id, m + SLOT_MINUTES),
                    None => {
                        out_order.push(id.clone());
                        out_by.set(id, SLOT_MINUTES);
                    }
                }
            }
        }
        if work == 0 && rest == 0 && usual_work == 0 && out_order.is_empty() {
            continue;
        }
        let usual_week = has_usual_week(&day.ctx, &teacher.id);
        let time_out = out_order
            .iter()
            .map(|id| {
                record(vec![
                    ("absenceId", id.clone()),
                    ("minutes", Value::from(out_by.get(id).copied().unwrap_or(0))),
                ])
            })
            .collect();
        out.push(record(vec![
            ("teacherId", teacher.id.clone()),
            ("worked", Value::from(work)),
            ("break", Value::from(rest)),
            ("timeOut", list(time_out)),
            ("usual", Value::from(usual_work)),
            ("beyond", Value::from(if usual_week { beyond } else { 0 })),
            ("asNeeded", Value::from(if usual_week { 0 } else { work })),
            ("breakLost", Value::Bool(break_lost)),
        ]));
    }
    Ok(list(out))
}
