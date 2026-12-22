//! Audit step 4 (T18): an absence and a cover's times are read once into typed fields. These pin, against
//! the answers the rules gave before that change, where a typed reading could quietly differ: a
//! whole-day absence is one with NEITHER time truthy (a start of "0" is timed, and unusable), a time that
//! is a list, a number or not on a 5-minute mark, a cover's place when its program or room id is odd,
//! `standsInFor`, and the order errors come in when absences and covers hold a null entry.
//!
//! Every expected line below was recorded from the code before the change.

use kvell_rules::json::{decode, encode, parse};
use kvell_rules::{PlainOrder, Value, ask};

const DATE: &str = r#""2026-01-05""#; // a Monday

fn asked(question: &str, args: &str) -> Result<Value, String> {
    let args = decode(&parse(args).unwrap());
    ask(question, args.as_array().unwrap(), &PlainOrder)
        .map_err(|t| format!("{}: {}", t.name, t.message))
}

fn shown(question: &str, args: &str) -> String {
    match asked(question, args) {
        Ok(v) => encode(&v),
        Err(e) => e,
    }
}

/// A Monday center: t1 works 08:00 to 12:00 and 13:00 to 17:00 in room r1; t2 and t3 have no usual
/// day; a special program p1 runs 15:00 to 17:00. `rest` adds fields.
fn center(rest: &str) -> String {
    format!(
        r#"{{ "center": {{ "openTime": "07:00", "closeTime": "18:00" }},
             "rooms": [{{ "id": "r1", "name": "Room", "childCount": 0, "ageGroupIds": ["g"] }}],
             "ageGroups": [{{ "id": "g", "name": "Group", "childrenPerTeacher": 4 }}],
             "teachers": [{{ "id": "t1", "name": "A", "role": "lead" }}, {{ "id": "t2", "name": "B", "role": "lead" }},
                          {{ "id": "t3", "name": "C", "role": "lead" }}],
             "usualBlocks": [
               {{ "id": "b1", "teacherId": "t1", "kind": "room", "roomId": "r1", "weekday": 1, "start": "08:00", "end": "12:00" }},
               {{ "id": "b2", "teacherId": "t1", "kind": "room", "roomId": "r1", "weekday": 1, "start": "13:00", "end": "17:00" }}],
             "programs": [{{ "id": "p1", "name": "Club", "place": "Gym", "childCount": 0 }}],
             "programDays": [{{ "id": "pd1", "programId": "p1", "date": "2026-01-05", "start": "15:00", "end": "17:00" }}],
             {rest} }}"#
    )
}

fn items_of(v: &Value) -> Vec<Value> {
    v.as_array().map(<[Value]>::to_vec).unwrap_or_default()
}

/// What the rules say of a day: the problems; each teacher's absent stretches (and, for covers, every
/// stretch); whether each is away all day; and, for t1 absent, who could stand in with what time out.
fn brief(data: &str, everything: bool) -> String {
    let args = format!("[{data}, {DATE}]");
    let plan = match asked("planDay", &args) {
        Ok(p) => p,
        Err(e) => return e,
    };
    let mut out = vec![format!("P {}", encode(&plan.get("problems")))];
    for t in items_of(&plan.get("teachers")) {
        let segs: Vec<Value> = items_of(&t.get("segments"))
            .into_iter()
            .filter(|s| everything || s.get("place").is("absent"))
            .collect();
        if !segs.is_empty() {
            out.push(format!(
                "S {} {}",
                encode(&t.get("teacherId")),
                encode(&kvell_rules::value::list(segs))
            ));
        }
    }
    for who in ["t1", "t2"] {
        out.push(format!(
            "W {who} {}",
            shown("absentAllDay", &format!("[{data}, {DATE}, \"{who}\"]"))
        ));
    }
    out.push(
        match asked("standInOptions", &format!("[{data}, {DATE}, \"t1\"]")) {
            Ok(a) => {
                let options: Vec<String> = items_of(&a.get("options"))
                    .iter()
                    .map(|o| format!("{}{}", encode(&o.get("teacherId")), encode(&o.get("out"))))
                    .collect();
                format!("O {}", options.join(" "))
            }
            Err(e) => format!("O {e}"),
        },
    );
    out.join(" | ")
}

fn check(name: &str, lines: &[String], expected: &str) {
    let actual = lines.join("\n");
    if let Ok(dir) = std::env::var("KVELL_RECORD") {
        std::fs::write(format!("{dir}/{name}.txt"), &actual).unwrap();
        return;
    }
    assert_eq!(actual.trim(), expected.trim(), "{name}");
}

const TIMES: [(&str, &str); 14] = [
    ("missing", ""),
    ("null", "null"),
    ("empty", r#""""#),
    ("zero", "0"),
    ("false", "false"),
    ("zeroText", r#""0""#),
    ("ok", r#""08:00""#),
    ("list", r#"["08:00"]"#),
    ("emptyList", "[]"),
    ("number", "800"),
    ("true", "true"),
    ("off5", r#""08:03""#),
    ("spaced", r#"" 08:00""#),
    ("midnight", r#""24:00""#),
];

fn absence(teacher: &str, start: &str, end: &str) -> String {
    let field = |k: &str, v: &str| {
        if v.is_empty() {
            String::new()
        } else {
            format!(r#", "{k}": {v}"#)
        }
    };
    format!(
        r#"{{ "id": "a1", "teacherId": "{teacher}", "date": "2026-01-05"{}{} }}"#,
        field("start", start),
        field("end", end)
    )
}

#[test]
fn a_whole_day_absence_has_neither_time_truthy_not_neither_readable() {
    // A start of "0" is truthy: the absence is timed, and can't be used (R11); the teacher is not away.
    for who in ["t1", "t2"] {
        for (start, end) in [
            (r#""0""#, ""),
            ("", r#""0""#),
            (r#""0""#, r#""0""#),
            (r#""0""#, "null"),
        ] {
            let data = center(&format!(r#""absences": [{}]"#, absence(who, start, end)));
            assert_eq!(
                shown("absentAllDay", &format!("[{data}, {DATE}, \"{who}\"]")),
                "false",
                "{who} {start} {end}"
            );
            let problems = shown("planDay", &format!("[{data}, {DATE}]"));
            assert!(
                problems.contains(
                    r#"{"rule":"R11","kind":"notATime","recordKind":"absence","recordId":"a1"}"#
                ),
                "{who} {start} {end}: {problems}"
            );
        }
    }
    // Falsy values (missing, null, "", 0, false) are no time at all: the whole day.
    for falsy in ["", "null", r#""""#, "0", "false"] {
        let data = center(&format!(r#""absences": [{}]"#, absence("t2", falsy, falsy)));
        assert_eq!(
            shown("absentAllDay", &format!("[{data}, {DATE}, \"t2\"]")),
            "true",
            "{falsy}"
        );
    }
    // An empty list is truthy: timed, not a time.
    let data = center(&format!(r#""absences": [{}]"#, absence("t2", "[]", "")));
    assert_eq!(
        shown("absentAllDay", &format!("[{data}, {DATE}, \"t2\"]")),
        "false"
    );
}

#[test]
fn one_time_alone_in_every_odd_shape() {
    let mut lines = Vec::new();
    for who in ["t1", "t2"] {
        for (label, v) in TIMES {
            lines.push(format!(
                "{who} start={label}: {}",
                brief(
                    &center(&format!(r#""absences": [{}]"#, absence(who, v, ""))),
                    false
                )
            ));
            lines.push(format!(
                "{who} end={label}: {}",
                brief(
                    &center(&format!(r#""absences": [{}]"#, absence(who, "", v))),
                    false
                )
            ));
        }
    }
    check(
        "one_time",
        &lines,
        include_str!("absence_traps/one_time.txt"),
    );
}

#[test]
fn both_times_in_odd_pairs() {
    let pick = [
        "missing", "null", "zeroText", "ok", "list", "number", "off5",
    ];
    let mut lines = Vec::new();
    for (ls, s) in TIMES.iter().filter(|(l, _)| pick.contains(l)) {
        for (le, e) in TIMES.iter().filter(|(l, _)| pick.contains(l)) {
            lines.push(format!(
                "start={ls} end={le}: {}",
                brief(
                    &center(&format!(r#""absences": [{}]"#, absence("t2", s, e))),
                    false
                )
            ));
        }
    }
    // The same pairs for the teacher with the usual day.
    for (ls, s) in TIMES.iter().filter(|(l, _)| pick.contains(l)) {
        for (le, e) in TIMES.iter().filter(|(l, _)| pick.contains(l)) {
            lines.push(format!(
                "t1 start={ls} end={le}: {}",
                brief(
                    &center(&format!(r#""absences": [{}]"#, absence("t1", s, e))),
                    false
                )
            ));
        }
    }
    check("pairs", &lines, include_str!("absence_traps/pairs.txt"));
}

#[test]
fn several_absences_for_one_teacher_and_other_dates_and_ids() {
    let a = |id: &str, who: &str, date: &str, rest: &str| {
        format!(r#"{{ "id": {id}, "teacherId": {who}, "date": {date}{rest} }}"#)
    };
    let sets: Vec<(&str, Vec<String>)> = vec![
        (
            "two partial for t1",
            vec![
                a(
                    r#""a1""#,
                    r#""t1""#,
                    DATE,
                    r#", "start": "09:00", "end": "10:00""#,
                ),
                a(
                    r#""a2""#,
                    r#""t1""#,
                    DATE,
                    r#", "start": "14:00", "end": "15:00""#,
                ),
            ],
        ),
        (
            "whole day beats timed for t2",
            vec![
                a(
                    r#""a1""#,
                    r#""t2""#,
                    DATE,
                    r#", "start": "09:00", "end": "10:00""#,
                ),
                a(r#""a2""#, r#""t2""#, DATE, ""),
            ],
        ),
        (
            "another date is ignored",
            vec![
                a(r#""a1""#, r#""t2""#, r#""2026-01-06""#, ""),
                a(r#""a2""#, r#""t1""#, r#""2026-01-12""#, ""),
            ],
        ),
        (
            "a teacher id of another kind",
            vec![
                a(r#""a1""#, "1", DATE, ""),
                a(r#""a2""#, r#"["t2"]"#, DATE, ""),
                a(r#""a3""#, "null", DATE, ""),
            ],
        ),
        (
            "ids that are not text and the same twice",
            vec![
                a("1", r#""t2""#, DATE, r#", "start": "09:00""#),
                a(r#""1""#, r#""t2""#, DATE, r#", "end": "09:00""#),
                a("null", r#""t3""#, DATE, ""),
                a("[]", r#""t3""#, DATE, ""),
            ],
        ),
        (
            "an absence for someone not on the list",
            vec![
                a(r#""a1""#, r#""ghost""#, DATE, ""),
                a(r#""a2""#, r#""t2""#, DATE, r#", "start": "0""#),
            ],
        ),
        (
            "entries that are not records",
            vec![
                "5".into(),
                r#""x""#.into(),
                "[]".into(),
                "true".into(),
                a(r#""a1""#, r#""t2""#, DATE, ""),
            ],
        ),
    ];
    let mut lines = Vec::new();
    for (label, list) in sets {
        lines.push(format!(
            "{label}: {}",
            brief(
                &center(&format!(r#""absences": [{}]"#, list.join(","))),
                false
            )
        ));
    }
    check("several", &lines, include_str!("absence_traps/several.txt"));
}

#[test]
fn a_null_entry_throws_where_it_always_has_and_errors_keep_their_order() {
    let date_args = |data: &str| format!("[{data}, {DATE}]");
    let plan = |rest: &str| shown("planDay", &date_args(&center(rest)));
    let mut lines = Vec::new();
    // Each list alone with a null entry, then a list that isn't one.
    for key in [
        "absences",
        "covers",
        "overrides",
        "dayChanges",
        "meetings",
        "usualBlocks",
    ] {
        lines.push(format!(
            "{key} null: {}",
            plan(&format!(r#""{key}": [null]"#))
        ));
        lines.push(format!("{key} text: {}", plan(&format!(r#""{key}": "x""#))));
        lines.push(format!("{key} number: {}", plan(&format!(r#""{key}": 5"#))));
    }
    // Two bad lists: the first in the order the rules read them wins (blocks, meetings, absences, covers,
    // overrides, day changes). Their messages differ, so a swap would show.
    let pairs = [
        ("absences", "covers"),
        ("covers", "absences"),
        ("absences", "overrides"),
        ("covers", "overrides"),
        ("absences", "dayChanges"),
        ("usualBlocks", "absences"),
        ("meetings", "absences"),
    ];
    for (a, b) in pairs {
        for (va, vb) in [("[null]", r#""x""#), (r#""x""#, "[null]")] {
            lines.push(format!(
                "{a}={va} {b}={vb}: {}",
                plan(&format!(r#""{a}": {va}, "{b}": {vb}"#))
            ));
        }
    }
    // A null among good absences, and a null beyond the date's: the entry is read whatever its position.
    lines.push(format!(
        "null after a good one: {}",
        plan(&format!(r#""absences": [{}, null]"#, absence("t2", "", "")))
    ));
    // The questions that read the same lists.
    for q in ["absentAllDay", "standInOptions", "standInPieces"] {
        for key in ["absences", "covers"] {
            let data = center(&format!(r#""{key}": [null]"#));
            lines.push(format!(
                "{q} {key} null: {}",
                shown(q, &format!("[{data}, {DATE}, \"t1\"]"))
            ));
            let data = center(&format!(r#""{key}": 5"#));
            lines.push(format!(
                "{q} {key} number: {}",
                shown(q, &format!("[{data}, {DATE}, \"t1\"]"))
            ));
        }
    }
    check("errors", &lines, include_str!("absence_traps/errors.txt"));
}

fn cover(place: &str, start: &str, end: &str, rest: &str) -> String {
    let field = |k: &str, v: &str| {
        if v.is_empty() {
            String::new()
        } else {
            format!(r#", "{k}": {v}"#)
        }
    };
    format!(
        r#"{{ "id": "c1", "teacherId": "t2", "date": "2026-01-05"{}{}{}{rest} }}"#,
        if place.is_empty() {
            String::new()
        } else {
            format!(", {place}")
        },
        field("start", start),
        field("end", end)
    )
}

#[test]
fn a_covers_place_when_its_program_or_room_is_odd() {
    let places = [
        r#""roomId": "r1""#,
        r#""programId": "p1""#,
        r#""roomId": "r1", "programId": "p1""#,
        r#""programId": "0""#,
        r#""roomId": "r1", "programId": 0"#,
        r#""roomId": "r1", "programId": null"#,
        r#""roomId": "r1", "programId": """#,
        r#""roomId": "r1", "programId": false"#,
        r#""roomId": "r1", "programId": []"#,
        r#""roomId": "r1", "programId": true"#,
        r#""roomId": "0", "programId": "p1""#,
        r#""roomId": 0, "programId": "p1""#,
        r#""roomId": null, "programId": "p1""#,
        r#""roomId": ["r1"]"#,
        r#""roomId": "ghost""#,
        "",
        r#""programId": ["p1"]"#,
        r#""roomId": "r1", "programId": 1"#,
    ];
    let mut lines = Vec::new();
    for place in places {
        let c = cover(place, r#""15:00""#, r#""17:00""#, "");
        let data = center(&format!(r#""covers": [{c}]"#));
        lines.push(format!(
            "{place}: place={} | {}",
            shown("coverPlaceId", &format!("[{c}]")),
            brief(&data, true)
        ));
    }
    check(
        "cover_places",
        &lines,
        include_str!("absence_traps/cover_places.txt"),
    );
}

#[test]
fn a_covers_times_when_they_are_odd() {
    let mut lines = Vec::new();
    for (ls, s) in TIMES {
        for (place, label) in [
            (r#""roomId": "r1""#, "room"),
            (r#""programId": "p1""#, "program"),
        ] {
            let c = cover(place, s, r#""17:00""#, "");
            lines.push(format!(
                "{label} start={ls}: {}",
                brief(&center(&format!(r#""covers": [{c}]"#)), true)
            ));
            let c = cover(place, r#""15:00""#, s, "");
            lines.push(format!(
                "{label} end={ls}: {}",
                brief(&center(&format!(r#""covers": [{c}]"#)), true)
            ));
        }
    }
    // Pairs that are out of order, equal, outside the center's hours, or run past a program's.
    for (s, e) in [
        (r#""17:00""#, r#""15:00""#),
        (r#""15:00""#, r#""15:00""#),
        (r#""06:00""#, r#""08:00""#),
        (r#""17:00""#, r#""19:00""#),
        (r#""14:00""#, r#""18:00""#),
        (r#""15:00""#, r#""24:00""#),
        (r#""15:05""#, r#""15:10""#),
        (r#"["15:00"]"#, r#"["16:00"]"#),
    ] {
        for place in [r#""roomId": "r1""#, r#""programId": "p1""#] {
            let c = cover(place, s, e, "");
            lines.push(format!(
                "{place} {s}-{e}: {}",
                brief(&center(&format!(r#""covers": [{c}]"#)), true)
            ));
        }
    }
    check(
        "cover_times",
        &lines,
        include_str!("absence_traps/cover_times.txt"),
    );
}

#[test]
fn covers_of_a_teacher_who_is_odd_and_several_at_once() {
    let c = |id: &str, teacher: &str, place: &str, s: &str, e: &str| {
        format!(
            r#"{{ "id": {id}, "teacherId": {teacher}, "date": {DATE}, {place}, "start": {s}, "end": {e} }}"#
        )
    };
    let room = r#""roomId": "r1""#;
    let sets: Vec<(&str, Vec<String>)> = vec![
        (
            "overlapping covers",
            vec![
                c(r#""c1""#, r#""t2""#, room, r#""09:00""#, r#""10:00""#),
                c(r#""c2""#, r#""t2""#, room, r#""09:30""#, r#""11:00""#),
            ],
        ),
        (
            "a cover over the teacher's own absence",
            vec![c(r#""c1""#, r#""t1""#, room, r#""09:00""#, r#""10:00""#)],
        ),
        (
            "a teacher not on the list",
            vec![c(r#""c1""#, r#""ghost""#, room, r#""09:00""#, r#""10:00""#)],
        ),
        (
            "ids that are numbers, null, or alike",
            vec![
                c("1", r#""t2""#, room, r#""09:00""#, r#""10:00""#),
                c(r#""1""#, r#""t2""#, room, r#""10:00""#, r#""11:00""#),
                c("null", r#""t3""#, room, r#""09:00""#, r#""10:00""#),
            ],
        ),
        (
            "entries that are not records",
            vec![
                "5".into(),
                r#""x""#.into(),
                c(r#""c1""#, r#""t2""#, room, r#""09:00""#, r#""10:00""#),
            ],
        ),
    ];
    let mut lines = Vec::new();
    for (label, list) in sets {
        let absent = absence("t1", r#""09:00""#, r#""11:00""#);
        lines.push(format!(
            "{label}: {}",
            brief(
                &center(&format!(
                    r#""covers": [{}], "absences": [{absent}]"#,
                    list.join(",")
                )),
                true
            )
        ));
    }
    check(
        "cover_sets",
        &lines,
        include_str!("absence_traps/cover_sets.txt"),
    );
}

#[test]
fn stands_in_for_is_read_only_by_the_stand_in_covers_question() {
    let stands = [
        "",
        r#""standsInFor": null"#,
        r#""standsInFor": """#,
        r#""standsInFor": 0"#,
        r#""standsInFor": false"#,
        r#""standsInFor": "t1""#,
        r#""standsInFor": "0""#,
        r#""standsInFor": ["t1"]"#,
        r#""standsInFor": 1"#,
        r#""standsInFor": "1""#,
        r#""standsInFor": true"#,
    ];
    let mut lines = Vec::new();
    for s in stands {
        let c = cover(
            r#""roomId": "r1""#,
            r#""09:00""#,
            r#""10:00""#,
            &if s.is_empty() {
                String::new()
            } else {
                format!(", {s}")
            },
        );
        let data = center(&format!(r#""covers": [{c}]"#));
        for who in [r#""t1""#, r#""0""#, "0", "1", r#""1""#, "true", "null"] {
            lines.push(format!(
                "{s} for {who}: {}",
                shown("standInCovers", &format!("[{data}, {DATE}, {who}]"))
            ));
        }
        // The plan does not read it.
        lines.push(format!("{s} plan: {}", brief(&data, true)));
    }
    // Their order: by the text of start, then of id; and a null entry anywhere.
    let c = |id: &str, start: &str| {
        format!(
            r#"{{ "id": {id}, "teacherId": "t2", "date": {DATE}, "roomId": "r1", "standsInFor": "t1"{start} }}"#
        )
    };
    let sorted = [
        c(r#""c3""#, r#", "start": "10:00""#),
        c(r#""c2""#, r#", "start": 800"#),
        c(r#""c1""#, r#", "start": ["09:00"]"#),
        c(r#""c4""#, ""),
        c("2", r#", "start": null"#),
        c(r#""c0""#, r#", "start": "9:00""#),
        c("10", r#", "start": "10:00""#),
        c(r#""c10""#, r#", "start": "10:00""#),
        c(r#""c9""#, r#", "start": "10:00""#),
    ];
    let data = center(&format!(r#""covers": [{}]"#, sorted.join(",")));
    lines.push(format!(
        "sorted: {}",
        shown("standInCovers", &format!("[{data}, {DATE}, \"t1\"]"))
    ));
    for list in [
        r#"[null, {"id": "c1", "date": "2026-01-05", "standsInFor": "t1"}]"#,
        r#"[{"id": "c1", "date": "2026-01-05", "standsInFor": "t1"}, null]"#,
        r#"[{"id": "c1", "date": "2026-01-05", "standsInFor": "t1"}, 5, "x"]"#,
        r#"[{"id": "c1", "standsInFor": "t1"}]"#,
    ] {
        let data = center(&format!(r#""covers": {list}"#));
        lines.push(format!(
            "{list}: {}",
            shown("standInCovers", &format!("[{data}, {DATE}, \"t1\"]"))
        ));
    }
    check(
        "stands_in_for",
        &lines,
        include_str!("absence_traps/stands_in_for.txt"),
    );
}
