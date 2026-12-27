//! Synthetic owner preview. No account, live data, or running service.
#[path = "../src/staff_preview.rs"]
mod staff_preview;
use kvell_rules::{Value, json::parse, value::text};
use staff_preview::{Department, preview};

macro_rules! same_json {
    ($a:expr,$b:expr) => {
        assert_eq!(
            kvell_rules::json::stringify(&$a).unwrap(),
            kvell_rules::json::stringify(&$b).unwrap()
        )
    };
}
const ACCESS: &str = r#"{
 "parts":[{"Id":"center"},{"Id":"summer","Under":"center"},{"Id":"school","Under":"center"}],
 "users":[{"Id":"director","Person":"p1"},{"Id":"manager","Person":"p2"},
          {"Id":"admin","Person":"p3","Super":true},{"Id":"left","Person":"p4","Removed":true}],
 "positions":[{"Id":"lead","Part":"summer","Holders":[{"User":"director","From":"2026-06-01","To":"2026-08-31"}]},
              {"Id":"both","Part":"center","Holders":[{"User":"manager","From":"2026-06-01"},{"User":"left","From":"2026-06-01"}]}]
}"#;
const SUMMER: Department = Department {
    part: "summer",
    roles: &["Counselor", "Unit head"],
    groups: &["Acorns", "Maples"],
};
const SCHOOL: Department = Department {
    part: "school",
    roles: &["Teacher"],
    groups: &["Blue"],
};
const STAFF: &str = r#"{"version":1,"staff":[{"name":"Robin West","role":"Unit head"},{"name":"Drew Fox","role":"Counselor","group":"Acorns"}]}"#;

fn check(user: &str, target: &Department, body: &str) -> Value {
    preview(
        &parse(ACCESS).unwrap(),
        user,
        "2026-07-06",
        target,
        &parse(body).unwrap(),
    )
}

#[test]
fn group_is_optional_and_preview_is_repeatable() {
    let before = parse(ACCESS).unwrap();
    let input = parse(STAFF).unwrap();
    let expect = parse(r#"{"status":"ready","count":2,"unassigned":1,"issues":[]}"#).unwrap();
    for _ in 0..2 {
        same_json!(
            preview(&before, "director", "2026-07-06", &SUMMER, &input),
            expect
        );
    }
    same_json!(before, parse(ACCESS).unwrap());
    same_json!(input, parse(STAFF).unwrap());
}

#[test]
fn authorization_precedes_validation() {
    let denied = parse(r#"{"status":"denied"}"#).unwrap();
    for user in ["admin", "left", "unknown", ""] {
        same_json!(check(user, &SUMMER, STAFF), denied);
    }
    same_json!(check("director", &SCHOOL, "null"), denied);
    same_json!(check("director", &SCHOOL, STAFF), denied);
    for day in ["2026-09-01", "2026-02-30"] {
        same_json!(
            preview(
                &parse(ACCESS).unwrap(),
                "director",
                day,
                &SUMMER,
                &Value::Null
            ),
            denied
        );
    }
    let broken = ACCESS.replace(r#""Under":"center""#, r#""Under":"summer""#);
    same_json!(
        preview(
            &parse(&broken).unwrap(),
            "manager",
            "2026-07-06",
            &SUMMER,
            &Value::Null
        ),
        denied
    );
}

#[test]
fn inherited_access_does_not_mix_department_choices() {
    same_json!(
        check("manager", &SUMMER, STAFF).get("status"),
        text("ready")
    );
    let result = check("manager", &SCHOOL, STAFF);
    same_json!(result.get("status"), text("check"));
    same_json!(
        result.get("issues"),
        parse(r#"[{"row":1,"field":"role"},{"row":2,"field":"role"},{"row":2,"field":"group"}]"#)
            .unwrap()
    );
    let corrected = STAFF
        .replace("Unit head", "Teacher")
        .replace("Counselor", "Teacher")
        .replace("Acorns", "Blue");
    same_json!(
        check("manager", &SCHOOL, &corrected).get("status"),
        text("ready")
    );
}

#[test]
fn callers_cannot_supply_authority_or_schedule_fields() {
    for bad in [
        "null",
        "{}",
        r#"{"version":1,"staff":[]}"#,
        &STAFF.replace("1", "2"),
        &STAFF.replace("1", "1,\"user\":\"manager\""),
        &STAFF.replace("1", "1,\"part\":\"school\""),
    ] {
        same_json!(
            check("director", &SUMMER, bad).get("status"),
            text("invalid")
        );
    }
    for field in ["day", "repeats", "part", "Super"] {
        let bad = STAFF.replace("\"Drew Fox\"", &format!("\"Drew Fox\",\"{field}\":true"));
        same_json!(
            check("director", &SUMMER, &bad).get("status"),
            text("check")
        );
    }
}

#[test]
fn malformed_rows_report_positions_without_echoing_private_values() {
    let body = r#"{"version":1,"staff":[null,{"name":"   ","role":"Absent","group":false},{"name":"Casey Example","role":"Counselor","group":""}]}"#;
    let result = check("director", &SUMMER, body);
    same_json!(result.get("issues"),parse(r#"[{"row":1,"field":"row"},{"row":2,"field":"name"},{"row":2,"field":"role"},{"row":2,"field":"group"}]"#).unwrap());
    same_json!(result.get("unassigned"), parse("1").unwrap());
}

#[test]
fn ambiguous_groups_are_never_guessed_and_blank_groups_are_allowed() {
    let duplicate = Department {
        groups: &["Acorns", "Acorns"],
        ..SUMMER
    };
    let result = check("director", &duplicate, STAFF);
    same_json!(
        result.get("issues"),
        parse(r#"[{"row":2,"field":"group"}]"#).unwrap()
    );
    let empty = STAFF.replace("\"Acorns\"", "null");
    let result = check("director", &duplicate, &empty);
    same_json!(result.get("status"), text("ready"));
    same_json!(result.get("unassigned"), parse("2").unwrap());
}

#[test]
fn bounds_are_inclusive_and_bad_labels_do_not_leak() {
    let row = r#"{"name":"Sam","role":"Counselor"}"#;
    for (count, status) in [(500, "ready"), (501, "invalid")] {
        let batch = format!(
            r#"{{"version":1,"staff":[{}]}}"#,
            vec![row; count].join(",")
        );
        same_json!(
            check("director", &SUMMER, &batch).get("status"),
            text(status)
        );
    }
    for name in ["a".repeat(257), "A\\nB".into()] {
        let result = check("director", &SUMMER, &STAFF.replace("Robin West", &name));
        same_json!(
            result.get("issues"),
            parse(r#"[{"row":1,"field":"name"}]"#).unwrap()
        );
    }
}

#[test]
fn switching_departments_and_revoking_access_rechecks_every_review() {
    let allowed = parse(ACCESS).unwrap();
    let revoked = parse(&ACCESS.replace(
        r#""Id":"director","Person":"p1""#,
        r#""Id":"director","Person":"p1","Removed":true"#,
    ))
    .unwrap();
    let rows = parse(STAFF).unwrap();
    let review = |records: &Value, department: &Department| {
        preview(records, "director", "2026-07-06", department, &rows)
    };
    let first = review(&allowed, &SUMMER);
    same_json!(first.get("status"), text("ready"));
    let denied = parse(r#"{"status":"denied"}"#).unwrap();
    same_json!(review(&allowed, &SCHOOL), denied);
    same_json!(review(&revoked, &SUMMER), denied);
    same_json!(review(&allowed, &SUMMER), first);
}

#[test]
fn namesakes_keep_their_own_roles_and_optional_groups() {
    let body = r#"{"version":1,"staff":[{"name":"Alex Example","role":"Unit head","group":"Maples"},{"name":"Alex Example","role":"Counselor"}]}"#;
    let result = check("director", &SUMMER, body);
    same_json!(
        result,
        parse(r#"{"status":"ready","count":2,"unassigned":1,"issues":[]}"#).unwrap()
    );
    let changed = check("director", &SUMMER, &body.replace("Counselor", "Teacher"));
    same_json!(
        changed.get("issues"),
        parse(r#"[{"row":2,"field":"role"}]"#).unwrap()
    );
}
