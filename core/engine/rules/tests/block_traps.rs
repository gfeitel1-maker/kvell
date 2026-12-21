//! Audit step 3 (T17): a usual block is read once into a typed `Block`. These pin, against the answers
//! the rules gave before that change, the six places rust-audit.md section 2.3 names where a typed
//! reading could quietly differ: chosen dates match only their exact text, the weekday is a whole
//! number compared as one, effective dates compare as text, unknown kinds (and R10's duplicate key built
//! from the kind's text), the order blocks are taken in, and blocks made for one day's change.

use kvell_rules::json::{decode, encode, parse};
use kvell_rules::{PlainOrder, Value, ask};

/// The answer as the case files write it, or what was thrown as "Name: message".
fn asked(question: &str, args: &str) -> String {
    let args = decode(&parse(args).unwrap());
    match ask(question, args.as_array().unwrap(), &PlainOrder) {
        Ok(v) => encode(&v),
        Err(t) => format!("{}: {}", t.name, t.message),
    }
}

fn answer(question: &str, args: &str) -> Value {
    let args = decode(&parse(args).unwrap());
    ask(question, args.as_array().unwrap(), &PlainOrder).unwrap()
}

/// A center open 07:00 to 18:00, Monday to Friday, with one room and the teachers named, and the
/// blocks (and anything else) given as JSON fields.
fn center(teachers: &[&str], rest: &str) -> String {
    let teachers: Vec<String> = teachers
        .iter()
        .map(|t| format!(r#"{{ "id": "{t}", "name": "{t}", "role": "lead" }}"#))
        .collect();
    format!(
        r#"{{ "center": {{ "openTime": "07:00", "closeTime": "18:00" }},
             "rooms": [{{ "id": "r1", "name": "Room", "childCount": 0, "ageGroupIds": ["g"] }}],
             "ageGroups": [{{ "id": "g", "name": "Group", "childrenPerTeacher": 4 }}], "teachers": [{}], {rest} }}"#,
        teachers.join(",")
    )
}

/// A planned day's problems.
fn problems(data: &str, date: &str) -> String {
    encode(&answer("planDay", &format!(r#"[{data}, "{date}"]"#)).get("problems"))
}

/// A planned day's segments for its first teacher.
fn segments(data: &str, date: &str) -> String {
    let plan = answer("planDay", &format!(r#"[{data}, "{date}"]"#));
    let first = plan.get("teachers").as_array().unwrap()[0].clone();
    encode(&first.get("segments"))
}

fn applies(block: &str, date: &str) -> String {
    asked("blockAppliesOn", &format!(r#"[{block}, {date}]"#))
}

// 2026-01-05 is a Monday; 2026-01-08 a Thursday.

#[test]
fn trap_1_chosen_dates_match_only_their_exact_text() {
    let chosen = |dates: &str| format!(r#"{{ "repeats": "dates", "dates": {dates} }}"#);
    // A date as text matches; a list holding that date is a date (no refusal) but never matches.
    assert_eq!(
        applies(&chosen(r#"["2026-01-05"]"#), r#""2026-01-05""#),
        "true"
    );
    assert_eq!(
        applies(&chosen(r#"[["2026-01-05"]]"#), r#""2026-01-05""#),
        "false"
    );
    assert_eq!(
        applies(
            &chosen(r#"["2026-01-06", ["2026-01-05"]]"#),
            r#""2026-01-06""#
        ),
        "true"
    );
    assert_eq!(
        applies(
            &chosen(r#"["2026-01-06", ["2026-01-05"]]"#),
            r#""2026-01-05""#
        ),
        "false"
    );
    // One text with the dates separated; a date asked as a list holding it matches none.
    assert_eq!(
        applies(&chosen(r#""2026-01-06; 2026-01-05""#), r#""2026-01-05""#),
        "true"
    );
    assert_eq!(
        applies(&chosen(r#"["2026-01-05"]"#), r#"["2026-01-05"]"#),
        "false"
    );
    // An entry that isn't a date refuses the block, so it applies nowhere.
    assert_eq!(
        applies(&chosen(r#"["2026-01-05", "soon"]"#), r#""2026-01-05""#),
        "false"
    );
    // The list as it came, and the landing written from it (a missing entry last, written blank).
    assert_eq!(
        asked(
            "datesOf",
            &format!("[{}]", chosen(r#"["2026-01-06", ["2026-01-05"]]"#))
        ),
        r#"["2026-01-06",["2026-01-05"]]"#
    );
    assert_eq!(
        asked(
            "repeatLanding",
            &format!(
                "[{}]",
                chosen(r#"["2026-01-06", ["2026-01-05"], "2026-01-06", null]"#)
            )
        ),
        r#""dates:2026-01-05,2026-01-06,""#
    );
    // Two blocks on chosen dates meet only on a date both name as text.
    assert_eq!(
        asked(
            "blocksMeet",
            &format!(
                "[{}, {}]",
                chosen(r#"[["2026-01-05"]]"#),
                chosen(r#"["2026-01-05"]"#)
            )
        ),
        "false"
    );
    // In a plan: no refusal (no problem) and nobody placed.
    let data = center(
        &["t1"],
        r#""usualBlocks": [{ "id": "b1", "teacherId": "t1", "kind": "room", "roomId": "r1",
            "repeats": "dates", "dates": [["2026-01-05"]], "start": "09:00", "end": "10:00" }]"#,
    );
    assert_eq!(problems(&data, "2026-01-05"), "[]");
    assert_eq!(segments(&data, "2026-01-05"), "[]");
}

#[test]
fn trap_2_the_weekday_is_a_whole_number_compared_as_one() {
    let weekly = |weekday: &str| format!(r#"{{ "weekday": {weekday} }}"#);
    for day in ["4", r#""4""#, r#"" 4 ""#, r#""04""#] {
        assert_eq!(applies(&weekly(day), r#""2026-01-08""#), "true", "{day}");
        assert_eq!(applies(&weekly(day), r#""2026-01-05""#), "false", "{day}");
    }
    for day in [
        r#""4.0""#, "true", r#"["4"]"#, "4.5", r#""""#, "null", "0", "8",
    ] {
        assert_eq!(applies(&weekly(day), r#""2026-01-08""#), "false", "{day}");
    }
    // A block on chosen dates doesn't read its weekday.
    assert_eq!(
        applies(
            r#"{ "repeats": "dates", "dates": ["2026-01-08"], "weekday": "x" }"#,
            r#""2026-01-08""#
        ),
        "true"
    );
    // Weekly blocks meet when their weekdays read as the same whole number.
    assert_eq!(
        asked("blocksMeet", r#"[{ "weekday": "4" }, { "weekday": 4 }]"#),
        "true"
    );
    assert_eq!(
        asked("blocksMeet", r#"[{ "weekday": " 4" }, { "weekday": 3 }]"#),
        "false"
    );
    // In a plan, a weekday that isn't one is refused (R1), only for a weekly block.
    let data = center(
        &["t1"],
        r#""usualBlocks": [
            { "id": "b1", "teacherId": "t1", "kind": "onShift", "weekday": "4.0", "start": "09:00", "end": "10:00" },
            { "id": "b2", "teacherId": "t1", "kind": "onShift", "weekday": " 4 ", "start": "10:00", "end": "11:00" },
            { "id": "b3", "teacherId": "t1", "kind": "onShift", "repeats": "dates", "dates": "2026-01-08",
              "weekday": true, "start": "11:00", "end": "12:00" }]"#,
    );
    assert_eq!(
        problems(&data, "2026-01-08"),
        r#"[{"rule":"R1","kind":"badWeekday","recordKind":"usualBlock","recordId":"b1"}]"#
    );
    assert_eq!(
        segments(&data, "2026-01-08"),
        r#"[{"place":"onShift","start":"10:00","end":"12:00"}]"#
    );
}

#[test]
fn trap_3_effective_dates_compare_as_text_after_reading_as_dates() {
    let from = |v: &str| format!(r#"{{ "weekday": 1, "effectiveFrom": {v} }}"#);
    assert_eq!(applies(&from(r#""2026-01-05""#), r#""2026-01-05""#), "true");
    assert_eq!(
        applies(&from(r#""2026-01-06""#), r#""2026-01-05""#),
        "false"
    );
    // A list holding one date is a date, and compares by its text.
    assert_eq!(
        applies(&from(r#"["2026-01-05"]"#), r#""2026-01-05""#),
        "true"
    );
    assert_eq!(
        applies(&from(r#"["2026-01-12"]"#), r#""2026-01-05""#),
        "false"
    );
    assert_eq!(
        applies(&from(r#"["2026-01-12"]"#), r#""2026-01-12""#),
        "true"
    );
    // A date asked as a list holding one compares by its text too.
    assert_eq!(
        applies(&from(r#""2026-01-12""#), r#"["2026-01-12"]"#),
        "true"
    );
    assert_eq!(
        applies(&from(r#""2026-01-13""#), r#"["2026-01-12"]"#),
        "false"
    );
    // Blank (not truthy) is no limit; given but not a date refuses the block.
    assert_eq!(applies(&from(r#""""#), r#""2026-01-05""#), "true");
    assert_eq!(applies(&from("0"), r#""2026-01-05""#), "true");
    assert_eq!(applies(&from(r#""2026-1-5""#), r#""2026-01-05""#), "false");
    let until =
        r#"{ "weekday": 1, "effectiveFrom": "2026-01-05", "effectiveUntil": ["2026-01-05"] }"#;
    assert_eq!(applies(until, r#""2026-01-05""#), "true");
    assert_eq!(applies(until, r#""2026-01-12""#), "false");
    // Weekly blocks meet from the later of their starts, read as text.
    assert_eq!(
        asked(
            "blocksMeet",
            r#"[{ "weekday": 1, "effectiveUntil": "2026-01-05" },
                { "weekday": 1, "effectiveFrom": ["2026-01-05"] }]"#
        ),
        "true"
    );
    assert_eq!(
        asked(
            "blocksMeet",
            r#"[{ "weekday": 1, "effectiveUntil": "2026-01-04" },
                { "weekday": 1, "effectiveFrom": ["2026-01-05"] }]"#
        ),
        "false"
    );
    // In a plan: an until before the from (R1), and an effective date that isn't one (R1).
    let data = center(
        &["t1"],
        r#""usualBlocks": [
            { "id": "b1", "teacherId": "t1", "kind": "onShift", "weekday": 1, "start": "09:00", "end": "10:00",
              "effectiveFrom": ["2026-01-05"], "effectiveUntil": "2026-01-04" },
            { "id": "b2", "teacherId": "t1", "kind": "onShift", "weekday": 1, "start": "10:00", "end": "11:00",
              "effectiveFrom": "2026-1-5" },
            { "id": "b3", "teacherId": "t1", "kind": "onShift", "weekday": 1, "start": "11:00", "end": "12:00",
              "effectiveFrom": ["2026-01-05"] }]"#,
    );
    assert_eq!(
        problems(&data, "2026-01-05"),
        r#"[{"rule":"R1","kind":"notADate","recordKind":"usualBlock","recordId":"b2"},{"rule":"R1","kind":"untilBeforeFrom","recordKind":"usualBlock","recordId":"b1"}]"#
    );
    assert_eq!(
        segments(&data, "2026-01-05"),
        r#"[{"place":"onShift","start":"11:00","end":"12:00"}]"#
    );
}

#[test]
fn trap_4_unknown_kinds_are_on_shift_and_the_duplicate_key_is_the_kinds_text() {
    let block = |id: &str, kind: &str| {
        format!(
            r#"{{ "id": "{id}", "teacherId": "t1", {kind} "weekday": 1, "start": "09:00", "end": "10:00" }}"#
        )
    };
    let plan = |a: &str, b: &str| center(&["t1"], &format!(r#""usualBlocks": [{a}, {b}]"#));
    let dup = r#"[{"rule":"R10","kind":"duplicate","teacherId":"t1","recordKind":"usualBlock","recordIds":["a","b"],"start":"09:00","end":"10:00"}]"#;
    // Missing kinds are alike ("undefined"); a number and its text are alike ("1").
    assert_eq!(
        problems(&plan(&block("a", ""), &block("b", "")), "2026-01-05"),
        dup
    );
    assert_eq!(
        problems(
            &plan(&block("a", r#""kind": 1,"#), &block("b", r#""kind": "1","#)),
            "2026-01-05"
        ),
        dup
    );
    // A missing kind and null are not ("undefined", "null").
    assert_eq!(
        problems(
            &plan(&block("a", ""), &block("b", r#""kind": null,"#)),
            "2026-01-05"
        ),
        "[]"
    );
    // Room blocks aren't keyed by kind (their duplicate is found slot by slot); availability is never one.
    assert_eq!(
        problems(
            &plan(
                &block("a", r#""kind": "room", "roomId": "r1","#),
                &block("b", r#""kind": "room", "roomId": "r1","#)
            ),
            "2026-01-05"
        ),
        dup
    );
    assert_eq!(
        problems(
            &plan(
                &block("a", r#""kind": "available","#),
                &block("b", r#""kind": "available","#)
            ),
            "2026-01-05"
        ),
        "[]"
    );
    // Unknown kinds place the teacher on shift; "Room" is not a room.
    for kind in [
        "",
        r#""kind": "Room", "roomId": "r1","#,
        r#""kind": 3,"#,
        r#""kind": null,"#,
    ] {
        let data = center(
            &["t1"],
            &format!(r#""usualBlocks": [{}]"#, block("a", kind)),
        );
        assert_eq!(
            segments(&data, "2026-01-05"),
            r#"[{"place":"onShift","start":"09:00","end":"10:00"}]"#,
            "{kind}"
        );
    }
    assert_eq!(
        asked("isAvailability", r#"[{ "kind": "available" }]"#),
        "true"
    );
    assert_eq!(
        asked("isAvailability", r#"[{ "kind": ["available"] }]"#),
        "false"
    );
    // A meeting's kind is "meeting", whatever its record says.
    let data = center(
        &["t1"],
        r#""usualBlocks": [{ "id": "a", "teacherId": "t1", "kind": "meeting", "weekday": 1, "start": "09:00", "end": "10:00" }],
           "meetings": [{ "id": "m", "teacherId": "t1", "kind": "room", "weekday": 1, "start": "09:00", "end": "10:00" }]"#,
    );
    assert_eq!(
        problems(&data, "2026-01-05"),
        r#"[{"rule":"R10","kind":"duplicate","teacherId":"t1","recordKind":"meeting","recordIds":["a","m"],"start":"09:00","end":"10:00"}]"#
    );
    assert_eq!(
        segments(&data, "2026-01-05"),
        r#"[{"place":"meeting","start":"09:00","end":"10:00","meetingId":"m"}]"#
    );
}

#[test]
fn trap_5_blocks_are_taken_in_the_order_of_their_id_text_then_their_json() {
    let block = |id: &str, note: &str| {
        format!(
            r#"{{ "id": {id}, "teacherId": "t1", "kind": "break", "weekday": 1, "start": "09:00", "end": "10:00"{note} }}"#
        )
    };
    let plan = |bs: &[String]| center(&["t1"], &format!(r#""usualBlocks": [{}]"#, bs.join(",")));
    let ids = |data: &str| {
        let p = answer("planDay", &format!(r#"[{data}, "2026-01-05"]"#)).get("problems");
        encode(&p.as_array().unwrap()[0].get("recordIds"))
    };
    // By id text, whatever order they come in.
    assert_eq!(
        ids(&plan(&[block(r#""b""#, ""), block(r#""a""#, "")])),
        r#"["a","b"]"#
    );
    // A number id and its text are alike; then the record written out decides ("{\"id\":\"1\"" before
    // "{\"id\":1"), whatever else it holds.
    assert_eq!(
        ids(&plan(&[
            block(r#""1""#, r#", "z": 1"#),
            block("1", r#", "a": 1"#)
        ])),
        r#"["1",1]"#
    );
    assert_eq!(
        ids(&plan(&[
            block(r#""x""#, r#", "z": 1"#),
            block(r#""x""#, r#", "a": 1"#)
        ])),
        r#"["x","x"]"#
    );
    assert_eq!(
        ids(&plan(&[block("1", ""), block(r#""1""#, "")])),
        r#"["1",1]"#
    );
    // A missing id is "", first.
    assert_eq!(
        ids(&plan(&[block(r#""a""#, ""), block("null", "")])),
        r#"[null,"a"]"#
    );
    // An id holding a NUL: the whole key "id NUL json" decides, so "a\0b" comes before "a" ("b" before "{").
    assert_eq!(
        ids(&plan(&[block(r#""a""#, ""), block(r#""a\u0000b""#, "")])),
        r#"["a\u0000b","a"]"#
    );
}

#[test]
fn trap_6_one_days_changes_are_blocks_too() {
    // A break moved for the day is a block of the change's; new hours then move it with the rest of the
    // day, and the moved break carries the new hours' id.
    let data = center(
        &["t1"],
        r#""usualBlocks": [
            { "id": "b1", "teacherId": "t1", "kind": "room", "roomId": "r1", "weekday": 1, "start": "08:00", "end": "16:00" },
            { "id": "b2", "teacherId": "t1", "kind": "break", "weekday": 1, "start": "12:00", "end": "12:30" }],
           "dayChanges": [
            { "id": "d1", "date": "2026-01-05", "teacherId": "t1", "kind": "break",
              "usualStart": "12:00", "usualEnd": "12:30", "start": "13:00", "end": "13:30" },
            { "id": "d2", "date": "2026-01-05", "teacherId": "t1", "kind": "hours",
              "usualStart": "08:00", "usualEnd": "16:00", "start": "09:00", "end": "17:00" }]"#,
    );
    assert_eq!(problems(&data, "2026-01-05"), "[]");
    assert_eq!(
        segments(&data, "2026-01-05"),
        r#"[{"place":"room","start":"09:00","end":"14:00","roomId":"r1"},{"place":"break","start":"14:00","end":"14:30","dayChangeId":"d2"},{"place":"room","start":"14:30","end":"17:00","roomId":"r1"}]"#
    );
    assert_eq!(
        asked("usualRoomBlocks", &format!(r#"[{data}, "2026-01-05"]"#)),
        r#"[{"teacherId":"t1","roomId":"r1","start":"09:00","end":"17:00"}]"#
    );
    // A change's times outside the day are flagged against the change (R11).
    let late = center(
        &["t1"],
        r#""usualBlocks": [
            { "id": "b1", "teacherId": "t1", "kind": "onShift", "weekday": 1, "start": "08:00", "end": "16:00" }],
           "dayChanges": [
            { "id": "d1", "date": "2026-01-05", "teacherId": "t1", "kind": "planning", "start": "17:30", "end": "18:30" }]"#,
    );
    assert_eq!(
        problems(&late, "2026-01-05"),
        r#"[{"rule":"R11","kind":"outsideOpeningHours","recordKind":"dayChange","recordId":"d1"}]"#
    );
}

#[test]
fn the_single_block_questions_keep_their_answers_and_errors() {
    // A missing block: repeatOf reads it as weekly; blocksMeet refuses it (TypeError), but only after
    // the first block's own refusal (which answers false without reading the second: a block with no
    // weekday is refused too).
    assert_eq!(asked("blocksMeet", r#"[{}, null]"#), "false");
    assert_eq!(asked("repeatOf", "[null]"), r#""weekly""#);
    assert_eq!(asked("repeatOf", r#"[{ "repeats": "" }]"#), r#""weekly""#);
    assert_eq!(asked("repeatOf", r#"[{ "repeats": 0 }]"#), "0");
    assert_eq!(asked("everyFewWeeks", r#"[{ "repeats": "every3" }]"#), "3");
    assert_eq!(
        asked("everyFewWeeks", r#"[{ "repeats": ["every3"] }]"#),
        "3"
    );
    assert_eq!(asked("everyFewWeeks", r#"[{}]"#), "null");
    assert_eq!(asked("blockAppliesOn", r#"[null, "2026-01-05"]"#), "false");
    assert_eq!(
        asked("blocksMeet", r#"[{ "weekday": 1 }, null]"#),
        "TypeError: a usual block that is missing"
    );
    assert_eq!(
        asked("blocksMeet", r#"[null, { "repeats": "x" }]"#),
        "TypeError: a usual block that is missing"
    );
    assert_eq!(
        asked("blocksMeet", r#"[{ "repeats": "x" }, null]"#),
        "false"
    );
    assert_eq!(asked("datesOf", "[null]"), "[]");
    assert_eq!(asked("datesOf", r#"[{ "dates": 5 }]"#), "[]");
    assert_eq!(
        asked("repeatLanding", r#"[{ "weeks": "3; 1, 03, x" }]"#),
        r#""weeks:1,3,x""#
    );
    assert_eq!(
        asked("repeatLanding", r#"[{ "repeats": "every2" }]"#),
        r#""every2""#
    );
    // Weeks of a cycle (R45).
    let cycle = r#"{ "cycleWeeks": 2, "weekMarks": "2026-01-05:1" }"#;
    assert_eq!(
        asked(
            "blockAppliesOn",
            &format!(r#"[{{ "weekday": 1, "weeks": "2" }}, "2026-01-12", {cycle}]"#)
        ),
        "true"
    );
    assert_eq!(
        asked(
            "blockAppliesOn",
            &format!(r#"[{{ "weekday": 1, "weeks": "2" }}, "2026-01-05", {cycle}]"#)
        ),
        "false"
    );
    assert_eq!(
        asked(
            "blockAppliesOn",
            &format!(r#"[{{ "weekday": 1, "weeks": "3" }}, "2026-01-12", {cycle}]"#)
        ),
        "false"
    );
    assert_eq!(
        asked(
            "blocksMeet",
            &format!(
                r#"[{{ "weekday": 1, "weeks": [1] }}, {{ "weekday": 1, "weeks": "2" }}, {cycle}]"#
            )
        ),
        "false"
    );
    assert_eq!(
        asked(
            "blocksMeet",
            &format!(
                r#"[{{ "weekday": 1, "weeks": [1, 2] }}, {{ "weekday": 1, "weeks": "2" }}, {cycle}]"#
            )
        ),
        "true"
    );
}
