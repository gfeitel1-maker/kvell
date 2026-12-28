//! R5 (DATA-68): a teacher's first day, from the rule itself: active from it on, and until then not active and
//! not gone. Every name is invented.

use kvell_rules::json::{encode, parse};
use kvell_rules::{PlainOrder, Value, ask};

fn said(question: &str, args: &str) -> Value {
    let args = parse(args).unwrap();
    ask(question, args.as_array().unwrap(), &PlainOrder).unwrap()
}

/// Whether they are active on the date, and whether they have left by it: marked inactive in the records as
/// of that date.
fn on(teacher: &str, date: &str) -> (bool, bool) {
    let as_of = said(
        "teachersAsOf",
        &format!(r#"[{{ "teachers": [{teacher}] }}, "{date}"]"#),
    );
    let read = as_of.get("teachers").as_array().unwrap()[0].clone();
    (
        said("activeOn", &format!(r#"[{teacher}, "{date}"]"#)).truthy(),
        matches!(read.get("active"), Value::Bool(false)),
    )
}

#[test]
fn active_from_the_first_day_until_the_day_they_are_inactive_from() {
    let t = r#"{ "active": true, "firstDay": "2026-12-08", "inactiveFrom": "2026-12-10" }"#;
    assert_eq!(on(t, "2026-12-07"), (false, false));
    assert_eq!(on(t, "2026-12-08"), (true, false));
    assert_eq!(on(t, "2026-12-09"), (true, false));
    assert_eq!(on(t, "2026-12-10"), (false, true));
}

#[test]
fn a_blank_first_day_or_one_that_is_no_date_means_always() {
    for first in ["null", r#""""#, r#""soon""#, r#""2026-13-01""#] {
        let t = format!(r#"{{ "active": true, "firstDay": {first} }}"#);
        assert_eq!(on(&t, "1999-01-01"), (true, false), "{first}");
    }
}

#[test]
fn someone_marked_inactive_has_left_whatever_their_first_day() {
    let t = r#"{ "active": false, "firstDay": "2026-12-08" }"#;
    assert_eq!(on(t, "2026-12-07"), (false, true));
    assert_eq!(on(t, "2026-12-09"), (false, true));
}

#[test]
fn a_list_as_of_today_leaves_someone_who_starts_later_as_they_are() {
    let answer = said(
        "teachersAsOf",
        r#"[{ "teachers": [
            { "id": "later", "active": true, "firstDay": "2026-12-08" },
            { "id": "gone", "active": true, "inactiveFrom": "2026-12-07" }
        ] }, "2026-12-07"]"#,
    );
    let active: Vec<String> = answer
        .get("teachers")
        .as_array()
        .unwrap()
        .iter()
        .map(|t| encode(&t.get("active")))
        .collect();
    assert_eq!(active, ["true", "false"]);
}

/// One room open 9:00 to 12:00 needing one teacher, with Noa usually in it and starting on Tuesday.
fn plan(date: &str) -> Value {
    said(
        "planDay",
        &format!(
            r#"[{{
            "center": {{ "openTime": "09:00", "closeTime": "12:00", "openWeekdays": [1, 2, 3, 4, 5] }},
            "ageGroups": [{{ "id": "g", "name": "Twos", "childrenPerTeacher": 4 }}],
            "rooms": [{{ "id": "r", "name": "Twos", "active": true, "childCount": 4, "ageGroupIds": ["g"] }}],
            "teachers": [{{ "id": "noa", "name": "Noa Later", "role": "lead", "active": true, "firstDay": "2026-12-08" }}],
            "usualBlocks": [
                {{ "id": "b1", "teacherId": "noa", "kind": "room", "roomId": "r", "weekday": 1, "start": "09:00", "end": "12:00" }},
                {{ "id": "b2", "teacherId": "noa", "kind": "room", "roomId": "r", "weekday": 2, "start": "09:00", "end": "12:00" }}
            ],
            "absences": [],
            "covers": [{{ "id": "c1", "teacherId": "noa", "roomId": "r", "date": "2026-12-07", "start": "10:00", "end": "11:00" }}]
        }}, "{date}"]"#
        ),
    )
}

#[test]
fn a_plan_counts_them_from_their_first_day_and_says_only_a_cover_before_it() {
    let kinds = |p: &Value| -> Vec<String> {
        p.get("problems")
            .as_array()
            .unwrap()
            .iter()
            .map(|x| x.get("kind").as_str().unwrap().to_string())
            .collect()
    };
    let (monday, tuesday) = (plan("2026-12-07"), plan("2026-12-08"));
    assert_eq!(kinds(&monday), ["notStarted"]);
    assert_eq!(kinds(&tuesday), Vec::<String>::new());
    let segments = |p: &Value| {
        let teachers = p.get("teachers");
        encode(&teachers.as_array().unwrap()[0].get("segments"))
    };
    assert_eq!(segments(&monday), "[]");
    assert_eq!(
        segments(&tuesday),
        r#"[{"place":"room","start":"09:00","end":"12:00","roomId":"r"}]"#
    );
}
