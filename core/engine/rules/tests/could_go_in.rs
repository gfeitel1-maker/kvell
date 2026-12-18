//! R41 (D187): who could go in to a gap, and the list a center can turn on, asked of the rules in Rust.
//! The cases (cases/couldGoIn.json) pin the same answers through every part; these say why each holds.

use kvell_rules::json::{encode, parse};
use kvell_rules::{PlainOrder, Value, ask};

/// A made-up center, Tuesday 2026-12-08: Twos 1 (needs 2: 16 children, 8 each; 16 each at nap 12:30 to
/// 14:30) has one teacher; Threes 2 (20 children, 10 each; 20 at nap 13:00 to 15:00) has three; Robins
/// (12 children, 12 each) has two. A floater, a substitute with no usual week, an admin, a teacher on a
/// break, one absent.
const CENTER: &str = r#"{
  "center": { "openTime": "07:00", "closeTime": "17:00" },
  "ageGroups": [
    { "id": "g2", "name": "Twos", "childrenPerTeacher": 8, "napChildrenPerTeacher": 16 },
    { "id": "g3", "name": "Threes", "childrenPerTeacher": 10, "napChildrenPerTeacher": 20 },
    { "id": "gp", "name": "Pre-K", "childrenPerTeacher": 12 }
  ],
  "rooms": [
    { "id": "r-twos", "name": "Twos 1", "active": true, "childCount": 16, "ageGroupIds": ["g2"], "napStart": "12:30", "napEnd": "14:30" },
    { "id": "r-threes", "name": "Threes 2", "active": true, "childCount": 20, "ageGroupIds": ["g3"], "napStart": "13:00", "napEnd": "15:00" },
    { "id": "r-robins", "name": "Robins", "active": true, "childCount": 12, "ageGroupIds": ["gp"] }
  ],
  "teachers": [
    { "id": "t-ana", "name": "Ana Example", "role": "lead", "active": true },
    { "id": "t-ben", "name": "Ben Example", "role": "lead", "active": true },
    { "id": "t-cy", "name": "Cy Example", "role": "assistant", "active": true },
    { "id": "t-dee", "name": "Dee Example", "role": "assistant", "active": true },
    { "id": "t-eli", "name": "Eli Example", "role": "float", "active": true },
    { "id": "t-fay", "name": "Fay Example", "role": "substitute", "active": true },
    { "id": "t-gus", "name": "Gus Example", "role": "admin", "active": true },
    { "id": "t-hal", "name": "Hal Example", "role": "lead", "active": true },
    { "id": "t-ivy", "name": "Ivy Example", "role": "assistant", "active": true },
    { "id": "t-jo", "name": "Jo Example", "role": "assistant", "active": false }
  ],
  "usualBlocks": [
    { "id": "b1", "teacherId": "t-ana", "kind": "room", "roomId": "r-twos", "weekday": 2, "start": "07:00", "end": "17:00" },
    { "id": "b2", "teacherId": "t-ben", "kind": "room", "roomId": "r-threes", "weekday": 2, "start": "07:00", "end": "17:00" },
    { "id": "b3", "teacherId": "t-cy", "kind": "room", "roomId": "r-threes", "weekday": 2, "start": "07:00", "end": "17:00" },
    { "id": "b4", "teacherId": "t-dee", "kind": "room", "roomId": "r-threes", "weekday": 2, "start": "07:00", "end": "17:00" },
    { "id": "b5", "teacherId": "t-eli", "kind": "onShift", "weekday": 2, "start": "07:00", "end": "15:00" },
    { "id": "b6", "teacherId": "t-hal", "kind": "room", "roomId": "r-robins", "weekday": 2, "start": "07:00", "end": "17:00" },
    { "id": "b7", "teacherId": "t-ivy", "kind": "room", "roomId": "r-robins", "weekday": 2, "start": "07:00", "end": "17:00" },
    { "id": "b8", "teacherId": "t-ivy", "kind": "break", "weekday": 2, "start": "10:00", "end": "11:00" }
  ],
  "absences": [ { "id": "a1", "teacherId": "t-gus", "date": "2026-12-08", "start": "07:00", "end": "10:30" } ],
  "covers": []
}"#;

fn could_go_in(start: &str, end: &str) -> Value {
    let center = parse(CENTER).unwrap();
    let args = [
        center,
        Value::from("2026-12-08"),
        Value::from("r-twos"),
        Value::from(start),
        Value::from(end),
    ];
    ask("couldGoIn", &args, &PlainOrder).unwrap()
}

fn one<'a>(all: &'a Value, id: &str) -> &'a Value {
    all.as_array()
        .unwrap()
        .iter()
        .find(|o| o.get("teacherId").is(id))
        .unwrap()
}

fn fact(all: &Value, id: &str) -> String {
    encode(&one(all, id).get("fact"))
}

#[test]
fn r41_everyone_active_is_answered_in_name_order_nobody_left_out() {
    let all = could_go_in("10:00", "11:00");
    let ids: Vec<String> = all
        .as_array()
        .unwrap()
        .iter()
        .map(|o| o.get("teacherId").to_text())
        .collect();
    assert_eq!(
        ids,
        [
            "t-ana", "t-ben", "t-cy", "t-dee", "t-eli", "t-fay", "t-gus", "t-hal", "t-ivy"
        ]
    );
}

#[test]
fn r41_a_room_with_one_to_spare_gives_its_teachers_and_says_how_many() {
    let all = could_go_in("10:00", "11:00");
    // Threes 2 needs 2 and has 3: each of its three could go in, the room keeping its ratio.
    for id in ["t-ben", "t-cy", "t-dee"] {
        assert!(one(&all, id).get("can").same(&Value::Bool(true)), "{id}");
        assert!(one(&all, id).get("whole").same(&Value::Bool(true)), "{id}");
        assert_eq!(
            fact(&all, id),
            r#"{"kind":"spare","roomId":"r-threes","spare":1,"nap":false}"#
        );
    }
}

#[test]
fn r41_a_room_only_spare_at_nap_says_during_nap_and_gives_only_then() {
    // Robins has no nap ratio; Threes 2 at nap needs 1, so all three have time to give 13:00 to 15:00.
    let all = could_go_in("12:30", "14:30");
    let ben = one(&all, "t-ben");
    assert!(ben.get("can").same(&Value::Bool(true)));
    assert!(ben.get("whole").same(&Value::Bool(true)));
    assert_eq!(
        fact(&all, "t-ben"),
        r#"{"kind":"spare","roomId":"r-threes","spare":1,"nap":false}"#
    );
    // 13:00 to 14:30 only: nap the whole time, two to spare.
    let at_nap = could_go_in("13:00", "14:30");
    assert_eq!(
        fact(&at_nap, "t-ben"),
        r#"{"kind":"spare","roomId":"r-threes","spare":2,"nap":true}"#
    );
}

#[test]
fn r41_a_room_that_would_go_short_is_not_could_go_in_and_says_by_how_many() {
    let all = could_go_in("10:00", "11:00");
    // Robins needs 1 and has Hal alone (Ivy on her break): Hal can't go.
    let hal = one(&all, "t-hal");
    assert!(hal.get("can").same(&Value::Bool(false)));
    assert_eq!(
        fact(&all, "t-hal"),
        r#"{"kind":"short","roomId":"r-robins","short":1}"#
    );
}

#[test]
fn r41_someone_on_a_break_the_whole_gap_is_left_out() {
    let all = could_go_in("10:00", "11:00");
    assert!(one(&all, "t-ivy").get("can").same(&Value::Bool(false)));
    assert_eq!(fact(&all, "t-ivy"), r#"{"kind":"break"}"#);
}

#[test]
fn r41_a_floater_on_shift_is_free_and_a_substitute_not_scheduled_could_go_in() {
    let all = could_go_in("10:00", "11:00");
    assert_eq!(fact(&all, "t-eli"), r#"{"kind":"free"}"#);
    assert!(one(&all, "t-eli").get("group").is("subs"));
    assert_eq!(fact(&all, "t-fay"), r#"{"kind":"notScheduled"}"#);
    assert!(one(&all, "t-fay").get("can").same(&Value::Bool(true)));
    assert!(one(&all, "t-gus").get("group").is("admins"));
    assert!(one(&all, "t-ana").get("group").is("teachers"));
}

#[test]
fn r41_absent_for_part_of_the_gap_gives_the_rest_and_already_here_is_not_listed() {
    let all = could_go_in("10:00", "11:00");
    let gus = one(&all, "t-gus");
    assert!(gus.get("can").same(&Value::Bool(true)));
    assert!(gus.get("whole").same(&Value::Bool(false)));
    assert_eq!(
        encode(&gus.get("gives")),
        r#"[{"start":"10:30","end":"11:00"}]"#
    );
    assert!(one(&all, "t-ana").get("can").same(&Value::Bool(false)));
    assert_eq!(fact(&all, "t-ana"), r#"{"kind":"here"}"#);
    // Less than 15 minutes to give is not enough: absent until 10:30, the gap to 10:40.
    let short = could_go_in("10:00", "10:40");
    assert!(one(&short, "t-gus").get("can").same(&Value::Bool(false)));
    assert_eq!(fact(&short, "t-gus"), r#"{"kind":"absent"}"#);
}

#[test]
fn r41_the_list_groups_could_go_in_whole_gap_first_then_by_name() {
    let all = could_go_in("10:00", "11:00");
    let grouped = ask("groupCouldGoIn", &[all], &PlainOrder).unwrap();
    let keys: Vec<(String, Vec<String>)> = grouped
        .as_array()
        .unwrap()
        .iter()
        .map(|g| {
            (
                g.get("key").to_text(),
                g.get("options")
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|o| o.get("teacherId").to_text())
                    .collect(),
            )
        })
        .collect();
    assert_eq!(
        keys,
        [
            (
                "subs".to_string(),
                vec!["t-eli".to_string(), "t-fay".to_string()]
            ),
            (
                "teachers".to_string(),
                vec!["t-ben".to_string(), "t-cy".to_string(), "t-dee".to_string()]
            ),
            ("admins".to_string(), vec!["t-gus".to_string()]),
        ]
    );
}

#[test]
fn r41_a_place_the_rules_refuse_is_refused_as_cover_options_refuses_it() {
    let center = parse(CENTER).unwrap();
    let args = [
        center,
        Value::from("2026-12-08"),
        Value::from("r-none"),
        Value::from("10:00"),
        Value::from("11:00"),
    ];
    let thrown = ask("couldGoIn", &args, &PlainOrder).unwrap_err();
    assert_eq!(
        (thrown.name, thrown.kind.as_deref()),
        ("CoverRefused", Some("noSuchRoom"))
    );
}

#[test]
fn r41_the_only_lead_of_a_room_that_needs_one_is_not_could_go_in() {
    // R33: with a lead required, Ben (Threes 2's only lead) leaving would leave it without a lead, an
    // effect (D36), so he can't go in; Cy and Dee, assistants, still leave it one to spare.
    let center = parse(&CENTER.replace(
        r#""closeTime": "17:00" }"#,
        r#""closeTime": "17:00", "leadRequired": true }"#,
    ))
    .unwrap();
    let args = [
        center,
        Value::from("2026-12-08"),
        Value::from("r-twos"),
        Value::from("10:00"),
        Value::from("11:00"),
    ];
    let all = ask("couldGoIn", &args, &PlainOrder).unwrap();
    assert!(one(&all, "t-ben").get("can").same(&Value::Bool(false)));
    assert_eq!(
        fact(&all, "t-ben"),
        r#"{"kind":"onlyLead","roomId":"r-threes"}"#
    );
    assert!(one(&all, "t-cy").get("can").same(&Value::Bool(true)));
    // Without the setting, Ben is one to spare like the others.
    assert!(
        one(&could_go_in("10:00", "11:00"), "t-ben")
            .get("can")
            .same(&Value::Bool(true))
    );
}

#[test]
fn r41_a_gap_shorter_than_fifteen_minutes_is_enough_when_all_of_it_is_given() {
    let all = could_go_in("10:00", "10:10");
    assert!(one(&all, "t-eli").get("can").same(&Value::Bool(true)));
    assert!(one(&all, "t-eli").get("whole").same(&Value::Bool(true)));
}

#[test]
fn r41_someone_moving_between_rooms_in_the_gap_names_the_one_with_least_to_spare() {
    // Dee is in Robins (3 there, needs 1: two to spare) until 10:00, then Threes 2 (3 there, needs 2: one
    // to spare). Over 9:00 to 11:00 the room said is Threes 2, judged on its own times only.
    let center = parse(&CENTER.replace(
        r#"{ "id": "b4", "teacherId": "t-dee", "kind": "room", "roomId": "r-threes", "weekday": 2, "start": "07:00", "end": "17:00" }"#,
        r#"{ "id": "b4", "teacherId": "t-dee", "kind": "room", "roomId": "r-robins", "weekday": 2, "start": "07:00", "end": "10:00" },
    { "id": "b4b", "teacherId": "t-dee", "kind": "room", "roomId": "r-threes", "weekday": 2, "start": "10:00", "end": "17:00" }"#,
    ))
    .unwrap();
    let args = [
        center,
        Value::from("2026-12-08"),
        Value::from("r-twos"),
        Value::from("09:00"),
        Value::from("11:00"),
    ];
    let all = ask("couldGoIn", &args, &PlainOrder).unwrap();
    assert!(one(&all, "t-dee").get("whole").same(&Value::Bool(true)));
    assert_eq!(
        fact(&all, "t-dee"),
        r#"{"kind":"spare","roomId":"r-threes","spare":1,"nap":false}"#
    );
}

#[test]
fn r41_a_room_left_and_come_back_to_is_judged_on_all_its_times_the_first_said_on_a_tie() {
    // Dee: Robins until 10:00 (two to spare), Threes 2 until 10:30 (one to spare), Robins again (one to
    // spare while Ivy is on her break). Robins and Threes 2 both have one to spare at least; Robins,
    // met first, is the one said.
    let center = parse(&CENTER.replace(
        r#"{ "id": "b4", "teacherId": "t-dee", "kind": "room", "roomId": "r-threes", "weekday": 2, "start": "07:00", "end": "17:00" }"#,
        r#"{ "id": "b4", "teacherId": "t-dee", "kind": "room", "roomId": "r-robins", "weekday": 2, "start": "07:00", "end": "10:00" },
    { "id": "b4b", "teacherId": "t-dee", "kind": "room", "roomId": "r-threes", "weekday": 2, "start": "10:00", "end": "10:30" },
    { "id": "b4c", "teacherId": "t-dee", "kind": "room", "roomId": "r-robins", "weekday": 2, "start": "10:30", "end": "17:00" }"#,
    ))
    .unwrap();
    let args = [
        center,
        Value::from("2026-12-08"),
        Value::from("r-twos"),
        Value::from("09:00"),
        Value::from("11:00"),
    ];
    let all = ask("couldGoIn", &args, &PlainOrder).unwrap();
    assert_eq!(
        fact(&all, "t-dee"),
        r#"{"kind":"spare","roomId":"r-robins","spare":1,"nap":false}"#
    );
}
