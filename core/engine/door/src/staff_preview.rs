//! Read-only validation for a proposed staff batch. See docs/engineering/staff-preview.md.
use kvell_access::{Answer, may};
use kvell_rules::value::{Value, list, number, record, text};

/// Resolved by the host within one center. Never take these choices from the request.
pub struct Department<'a> {
    pub part: &'a str,
    pub roles: &'a [&'a str],
    pub groups: &'a [&'a str],
}

fn status(code: &str) -> Value {
    record(vec![("status", text(code))])
}

fn only(value: &Value, keys: &[&str]) -> bool {
    value
        .as_object()
        .is_some_and(|o| o.entries().all(|(k, _)| keys.contains(&k)))
}

fn label(value: &Value) -> Option<&str> {
    value
        .as_str()
        .filter(|s| s.len() <= 256 && !s.trim().is_empty() && !s.chars().any(char::is_control))
}

fn unique(value: &Value, choices: &[&str]) -> bool {
    label(value).is_some_and(|v| choices.iter().filter(|c| **c == v).take(2).count() == 1)
}

/// The authenticated user, center records, local date and department are trusted host inputs.
/// The body is untrusted. A successful preview grants no authority to write.
pub fn preview(
    access: &Value,
    user: &str,
    day: &str,
    target: &Department<'_>,
    body: &Value,
) -> Value {
    let open = record(vec![("do", text("open")), ("part", text(target.part))]);
    if may(access, &text(user), &open, &text(day)) != Answer::Yes {
        return status("denied");
    }
    let Some(rows) = body.get_ref("staff").as_array() else {
        return status("invalid");
    };
    if !only(body, &["version", "staff"])
        || body.get_ref("version").as_number() != Some(1.0)
        || !(1..=500).contains(&rows.len())
    {
        return status("invalid");
    }
    let mut issues = Vec::new();
    let mut unassigned = 0;
    for (index, row) in rows.iter().enumerate() {
        let mut flag = |field| {
            issues.push(record(vec![
                ("row", number((index + 1) as f64)),
                ("field", text(field)),
            ]))
        };
        if !only(row, &["name", "role", "group"]) {
            flag("row");
            continue;
        }
        if label(row.get_ref("name")).is_none() {
            flag("name");
        }
        if !unique(row.get_ref("role"), target.roles) {
            flag("role");
        }
        let group = row.get_ref("group");
        if group.is_nullish() || group.is("") {
            unassigned += 1;
        } else if !unique(group, target.groups) {
            flag("group");
        }
    }
    record(vec![
        (
            "status",
            text(if issues.is_empty() { "ready" } else { "check" }),
        ),
        ("count", number(rows.len() as f64)),
        ("unassigned", number(f64::from(unassigned))),
        ("issues", list(issues)),
    ])
}
