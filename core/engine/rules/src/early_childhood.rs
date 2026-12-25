//! Early childhood's own rules: what an age group's ratio may be (R6, R12, R28), how many staff a place's
//! children need by ratio, nap included (R6, R9), and who counts for the lead check (R13a). The planner
//! asks these rather than working them out itself.

use crate::value::Value;

/// R6, R12, R28: an age group's children per teacher can be used: a finite number, one or more.
pub fn is_usable_ratio(v: &Value) -> bool {
    matches!(v, Value::Number(n) if n.is_finite() && *n >= 1.0)
}

/// An age group read once (audit step 5): its two ratios as the record gave them, and whether each can
/// be used.
#[derive(Clone, Debug)]
pub struct AgeGroup {
    /// R12: the record is something (not 0, "", false, null): an age group of that name exists.
    pub truthy: bool,
    /// R6: children per teacher, as given.
    pub per_teacher: Value,
    /// R6: children per teacher while napping, as given.
    pub nap_per_teacher: Value,
    /// R12: `per_teacher` can be used.
    pub usable: bool,
    /// R9: `nap_per_teacher` can be used.
    pub nap_usable: bool,
}

impl AgeGroup {
    pub fn read(rec: &Value) -> AgeGroup {
        let per_teacher = rec.get("childrenPerTeacher");
        let nap_per_teacher = rec.get("napChildrenPerTeacher");
        AgeGroup {
            truthy: rec.truthy(),
            usable: is_usable_ratio(&per_teacher),
            nap_usable: is_usable_ratio(&nap_per_teacher),
            per_teacher,
            nap_per_teacher,
        }
    }

    /// R6: counts towards a place's need: a record that is something, with a ratio that can be used.
    pub fn counts(&self) -> bool {
        self.truthy && self.usable
    }

    /// R9: the ratio it has at nap, when it counts and has one of its own.
    pub fn nap_ratio(&self) -> Option<f64> {
        (self.counts() && self.nap_usable).then(|| self.nap_per_teacher.to_number())
    }
}

/// R6, R64: the staff some children need at a ratio, rounded up.
pub fn staff_for(children: f64, per_teacher: f64) -> f64 {
    (children / per_teacher).ceil()
}

/// R6, R9: the staff a place needs at a minute for its children, by the ratio of each usable age group
/// (its nap ratio while napping, when that can be used), the most any of them needs; None when none of
/// the age groups can be used.
pub fn ratio_need<'a>(
    age_groups: impl IntoIterator<Item = &'a AgeGroup>,
    children: f64,
    napping: bool,
) -> Option<f64> {
    let usable: Vec<&AgeGroup> = age_groups.into_iter().filter(|g| g.counts()).collect();
    if usable.is_empty() {
        return None;
    }
    if children == 0.0 || children.is_nan() {
        return Some(0.0);
    }
    Some(usable.iter().fold(f64::NEG_INFINITY, |most, g| {
        let per = if napping && g.nap_usable {
            g.nap_per_teacher.to_number()
        } else {
            g.per_teacher.to_number()
        };
        most.max(staff_for(children, per))
    }))
}

/// R13a: a teacher counts as a lead for the lead check.
pub fn is_lead(teacher: &Value) -> bool {
    teacher.get("role").is("lead")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::json::{decode, parse};

    fn group(json: &str) -> AgeGroup {
        AgeGroup::read(&decode(&parse(json).unwrap()))
    }

    #[test]
    fn an_age_group_counts_when_it_is_something_with_a_usable_ratio() {
        for (json, truthy, usable, nap_usable) in [
            (
                r#"{ "childrenPerTeacher": 4, "napChildrenPerTeacher": 8 }"#,
                true,
                true,
                true,
            ),
            (r#"{ "childrenPerTeacher": 1 }"#, true, true, false),
            (r#"{ "childrenPerTeacher": 0.5 }"#, true, false, false),
            (
                r#"{ "childrenPerTeacher": "4", "napChildrenPerTeacher": 2.5 }"#,
                true,
                false,
                true,
            ),
            (r#"{ "childrenPerTeacher": 1e999 }"#, true, false, false),
            (
                r#"{ "childrenPerTeacher": -3, "napChildrenPerTeacher": [4] }"#,
                true,
                false,
                false,
            ),
            (r#"{}"#, true, false, false),
            ("0", false, false, false),
            ("null", false, false, false),
            (r#""g""#, true, false, false),
            ("[]", true, false, false),
        ] {
            let g = group(json);
            assert_eq!(
                (g.truthy, g.usable, g.nap_usable, g.counts()),
                (truthy, usable, nap_usable, truthy && usable),
                "{json}"
            );
        }
        assert!(!AgeGroup::read(&Value::Undefined).counts());
    }

    #[test]
    fn ratio_need_is_the_most_any_usable_group_needs() {
        let four = group(r#"{ "childrenPerTeacher": 4, "napChildrenPerTeacher": 8 }"#);
        let six = group(r#"{ "childrenPerTeacher": 6 }"#);
        let unusable = group(r#"{ "childrenPerTeacher": "4", "napChildrenPerTeacher": 3 }"#);
        let nothing = group("0");
        let need = |groups: &[&AgeGroup], children: f64, napping: bool| {
            ratio_need(groups.iter().copied(), children, napping)
        };
        // Children over the ratio, rounded up; the nap ratio only while napping and only when usable.
        assert_eq!(need(&[&four], 9.0, false), Some(3.0));
        assert_eq!(need(&[&four], 9.0, true), Some(2.0));
        assert_eq!(need(&[&six], 9.0, true), Some(2.0));
        assert_eq!(need(&[&four], 8.0, false), Some(2.0));
        assert_eq!(need(&[&four], 1.0, false), Some(1.0));
        // The most any needs.
        assert_eq!(need(&[&four, &six], 9.0, false), Some(3.0));
        assert_eq!(need(&[&four, &six], 9.0, true), Some(2.0));
        // No children, or a count that isn't a number, needs nobody, once any group can be used.
        assert_eq!(need(&[&four], 0.0, false), Some(0.0));
        assert_eq!(need(&[&four], f64::NAN, true), Some(0.0));
        // A group that can't be used, or isn't there, counts for nothing; none at all is no answer.
        assert_eq!(need(&[&unusable, &four], 9.0, true), Some(2.0));
        assert_eq!(need(&[&unusable, &nothing], 9.0, false), None);
        assert_eq!(need(&[&unusable], 0.0, false), None);
        assert_eq!(need(&[], 9.0, false), None);
        // A very large count is kept whole, not turned into an integer.
        assert_eq!(need(&[&four], 1e20, false), Some(2.5e19));
    }
}
