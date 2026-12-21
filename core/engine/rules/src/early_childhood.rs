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
        most.max((children / per).ceil())
    }))
}

/// R13a: a teacher counts as a lead for the lead check.
pub fn is_lead(teacher: &Value) -> bool {
    teacher.get("role").is("lead")
}

#[cfg(test)]
/// `ratio_need` as it was before the age groups were read once (audit step 5), kept to show the two agree.
pub(crate) fn old_ratio_need<'a>(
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::json::parse;

    fn odd_groups() -> Vec<Value> {
        let values = [
            "", "null", "0", "\"\"", "false", "true", "1", "\"4\"", "4", "0.5", "1e999", "-3",
            "[]", "[4]", "{}", "\"x\"", "2.5", "8",
        ];
        let mut out = vec![
            Value::Undefined,
            Value::Null,
            Value::Bool(false),
            Value::Bool(true),
            Value::Number(0.0),
            Value::Number(3.0),
            Value::from(""),
            Value::from("g"),
            parse("[]").unwrap(),
            parse("[4]").unwrap(),
            parse("{}").unwrap(),
        ];
        for per in values {
            for nap in values {
                let field = |k: &str, v: &str| {
                    if v.is_empty() {
                        String::new()
                    } else {
                        format!(r#""{k}": {v}"#)
                    }
                };
                let parts: Vec<String> = [
                    field("childrenPerTeacher", per),
                    field("napChildrenPerTeacher", nap),
                ]
                .into_iter()
                .filter(|p| !p.is_empty())
                .collect();
                out.push(crate::json::decode(
                    &parse(&format!("{{ {} }}", parts.join(", "))).unwrap(),
                ));
            }
        }
        out
    }

    #[test]
    fn ratio_need_reads_age_groups_as_it_did() {
        let groups = odd_groups();
        let typed: Vec<AgeGroup> = groups.iter().map(AgeGroup::read).collect();
        for (i, g) in groups.iter().enumerate() {
            assert_eq!(typed[i].truthy, g.truthy());
            assert_eq!(
                typed[i].usable,
                is_usable_ratio(&g.get("childrenPerTeacher"))
            );
            for children in [0.0, 1.0, 7.0, 8.0, 9.0, 1e20, f64::NAN] {
                for napping in [false, true] {
                    // Alone, with each other group, and with several at once.
                    let mut sets: Vec<Vec<usize>> =
                        vec![vec![i], vec![i, (i * 7 + 3) % groups.len()]];
                    sets.push(vec![i, (i + 1) % groups.len(), (i + 5) % groups.len()]);
                    for set in sets {
                        let old =
                            old_ratio_need(set.iter().map(|&j| &groups[j]), children, napping);
                        let new = ratio_need(set.iter().map(|&j| &typed[j]), children, napping);
                        assert_eq!(
                            old.map(f64::to_bits),
                            new.map(f64::to_bits),
                            "{set:?} {children} {napping}"
                        );
                    }
                }
            }
        }
    }
}
