//! Early childhood's own rules: what an age group's ratio may be (R6, R12, R28), how many staff a place's
//! children need by ratio, nap included (R6, R9), and who counts for the lead check (R13a). The planner
//! asks these rather than working them out itself.

use crate::value::Value;

/// R6, R12, R28: an age group's children per teacher can be used: a finite number, one or more.
pub fn is_usable_ratio(v: &Value) -> bool {
    matches!(v, Value::Number(n) if n.is_finite() && *n >= 1.0)
}

/// R6, R9: the staff a place needs at a minute for its children, by the ratio of each usable age group
/// (its nap ratio while napping, when that can be used), the most any of them needs; None when none of
/// the age groups can be used.
pub fn ratio_need<'a>(
    age_groups: impl IntoIterator<Item = &'a Value>,
    children: f64,
    napping: bool,
) -> Option<f64> {
    let usable: Vec<&Value> = age_groups
        .into_iter()
        .filter(|g| g.truthy() && is_usable_ratio(&g.get("childrenPerTeacher")))
        .collect();
    if usable.is_empty() {
        return None;
    }
    if children == 0.0 || children.is_nan() {
        return Some(0.0);
    }
    Some(usable.iter().fold(f64::NEG_INFINITY, |most, g| {
        let nap = g.get("napChildrenPerTeacher");
        let per = if napping && is_usable_ratio(&nap) {
            nap.to_number()
        } else {
            g.get("childrenPerTeacher").to_number()
        };
        most.max((children / per).ceil())
    }))
}

/// R13a: a teacher counts as a lead for the lead check.
pub fn is_lead(teacher: &Value) -> bool {
    teacher.get("role").is("lead")
}
