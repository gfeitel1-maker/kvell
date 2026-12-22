//! Audit step 6 (T21): what doesn't depend on the date is read once (`CenterRecords`) and each day is
//! prepared from it. These pin, against the answers the rules gave before that change, the questions that
//! plan more than one day or the same day twice (`requestChecks`, `nextOpenDay`, `dayHours`,
//! `standInOptions`, `standInPieces`): what one day does (a teacher inactive from a day, a break moved, hours
//! switched, a special day, a week of the cycle) must not reach the next, and records wrong in one or two
//! ways must answer with the same first error.
//!
//! Every expected line was recorded from the code before the change (`KVELL_RECORD=dir` writes them).

use kvell_rules::json::{decode, encode, parse};
use kvell_rules::{PlainOrder, ask};

fn shown(question: &str, args: &str) -> String {
    let args = decode(&parse(args).unwrap_or_else(|_| panic!("not JSON: {args}")));
    match ask(question, args.as_array().unwrap(), &PlainOrder) {
        Ok(v) => encode(&v),
        Err(t) => format!("{}: {}", t.name, t.message),
    }
}

/// FNV-1a: a short stand-in for an answer too long to keep whole.
fn digest(text: &str) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in text.bytes() {
        h ^= u64::from(b);
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}")
}

fn kept(answer: String) -> String {
    if answer.len() > 160 {
        format!("{} {}", answer.len(), digest(&answer))
    } else {
        answer
    }
}

/// The records, by list, with the center's fields apart.
#[derive(Clone)]
struct Doc {
    lists: Vec<(&'static str, String)>,
    center: Vec<(&'static str, String)>,
}

/// Monday to Friday, a two-week cycle, two rooms, a program on Mondays, and in the week of 2026-01-05 one of
/// everything a day can change.
fn doc() -> Doc {
    let of = |all: &[(&'static str, &str)]| all.iter().map(|(k, v)| (*k, v.to_string())).collect();
    let mut blocks = Vec::new();
    for day in 1..=5 {
        blocks.push(format!(
            r#"{{ "id": "a{day}", "teacherId": "t1", "kind": "room", "roomId": "r1", "weekday": {day}, "start": "08:00", "end": "12:00" }},
               {{ "id": "b{day}", "teacherId": "t1", "kind": "break", "weekday": {day}, "start": "10:00", "end": "10:30" }},
               {{ "id": "c{day}", "teacherId": "t1", "kind": "room", "roomId": "r2", "weekday": {day}, "start": "14:00", "end": "17:00" }},
               {{ "id": "d{day}", "teacherId": "t2", "kind": "room", "roomId": "r1", "weekday": {day}, "start": "08:00", "end": "16:00", "weeks": [1] }},
               {{ "id": "e{day}", "teacherId": "t3", "kind": "room", "roomId": "r2", "weekday": {day}, "start": "09:00", "end": "17:00" }},
               {{ "id": "f{day}", "teacherId": "t4", "kind": "available", "weekday": {day}, "start": "08:00", "end": "17:00" }}"#
        ));
    }
    Doc {
        lists: of(&[
            (
                "teachers",
                r#"[{ "id": "t1", "name": "Bea", "role": "lead" }, { "id": "t2", "name": "Al", "role": "lead" },
                    { "id": "t3", "name": "Cy", "role": "assistant", "inactiveFrom": "2026-01-07" },
                    { "id": "t4", "name": "Di", "role": "assistant" }]"#,
            ),
            (
                "rooms",
                r#"[{ "id": "r1", "name": "Room", "childCount": 8, "ageGroupIds": ["g"] },
                    { "id": "r2", "name": "Annex", "childCount": 4, "ageGroupIds": ["g"], "openTime": "09:00" }]"#,
            ),
            (
                "ageGroups",
                r#"[{ "id": "g", "name": "Group", "childrenPerTeacher": 4 }]"#,
            ),
            ("usualBlocks", &format!("[{}]", blocks.join(","))),
            (
                "meetings",
                r#"[{ "id": "m1", "teacherId": "t2", "weekday": 1, "start": "09:00", "end": "10:00" },
                    { "id": "m1", "teacherId": "t1", "weekday": 1, "start": "10:00", "end": "10:30" }]"#,
            ),
            (
                "absences",
                r#"[{ "id": "x1", "teacherId": "t1", "date": "2026-01-05", "start": "", "end": "" },
                    { "id": "x2", "teacherId": "t2", "date": "2026-01-06", "start": "09:00", "end": "11:00" },
                    { "id": "x3", "teacherId": "t3", "date": "2026-01-06" }]"#,
            ),
            (
                "covers",
                r#"[{ "id": "v1", "teacherId": "t4", "roomId": "r1", "date": "2026-01-05", "start": "08:00", "end": "09:00" },
                    { "id": "v2", "teacherId": "t2", "programId": "p1", "date": "2026-01-05", "start": "15:00", "end": "16:00" }]"#,
            ),
            (
                "overrides",
                r#"[{ "id": "o1", "roomId": "r1", "date": "2026-01-05", "start": "08:00", "end": "09:00" }]"#,
            ),
            (
                "dayChanges",
                r#"[{ "id": "k1", "teacherId": "t1", "kind": "break", "date": "2026-01-06", "usualStart": "10:00", "usualEnd": "10:30", "start": "11:00", "end": "11:30" },
                    { "id": "k2", "teacherId": "t3", "kind": "hours", "date": "2026-01-05", "usualStart": "09:00", "usualEnd": "17:00", "start": "10:00", "end": "18:00" }]"#,
            ),
            (
                "programs",
                r#"[{ "id": "p1", "name": "Club", "place": "Gym", "start": "15:00", "end": "16:00", "staffNeeded": 1 }]"#,
            ),
            (
                "programDays",
                r#"[{ "id": "pd1", "programId": "p1", "date": "2026-01-05", "repeatUntil": "2026-02-02", "skippedDates": ["2026-01-19"] }]"#,
            ),
        ]),
        center: of(&[
            ("openTime", r#""07:00""#),
            ("closeTime", r#""18:00""#),
            ("openWeekdays", "[1, 2, 3, 4, 5]"),
            ("leadRequired", "true"),
            ("noteRoomOut", "true"),
            ("cycleWeeks", "2"),
            ("weekMarks", r#"[{ "date": "2026-01-05", "week": 1 }]"#),
            (
                "specialDays",
                r#"[{ "id": "s1", "date": "2026-01-06", "openTime": "09:00" },
                    { "id": "s2", "date": "2026-01-07", "closed": true, "roomIds": ["r2"] },
                    { "id": "s3", "date": "2026-01-08", "closed": true }]"#,
            ),
        ]),
    }
}

impl Doc {
    fn with(mut self, key: &'static str, json: &str) -> Doc {
        self.lists.retain(|(k, _)| *k != key);
        if !json.is_empty() {
            self.lists.push((key, json.to_string()));
        }
        self
    }
    fn centered(mut self, key: &'static str, json: &str) -> Doc {
        self.center.retain(|(k, _)| *k != key);
        if !json.is_empty() {
            self.center.push((key, json.to_string()));
        }
        self
    }
    fn json(&self) -> String {
        let of = |all: &[(&'static str, String)]| -> String {
            all.iter()
                .map(|(k, v)| format!("\"{k}\": {v}"))
                .collect::<Vec<_>>()
                .join(", ")
        };
        let lists = of(&self.lists);
        let comma = if lists.is_empty() { "" } else { ", " };
        format!("{{ \"center\": {{ {} }}{comma}{lists} }}", of(&self.center))
    }
}

/// Each question that plans several days, or one day more than once.
fn asked(data: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    for (from, to) in [
        ("2026-01-05", "2026-01-13"),
        ("2026-01-03", "2026-01-04"),
        ("2026-01-06", "2026-01-06"),
    ] {
        for who in ["t1", "t2"] {
            out.push((
                format!("requestChecks {who} {from} {to}"),
                shown(
                    "requestChecks",
                    &format!(
                        r#"[{data}, {{ "teacherId": "{who}", "startDate": "{from}", "endDate": "{to}", "start": "", "end": "", "sick": true }}, {{}}]"#
                    ),
                ),
            ));
        }
    }
    for date in [r#""2026-01-02""#, r#""2026-01-07""#, r#""x""#] {
        out.push((
            format!("nextOpenDay {date}"),
            shown("nextOpenDay", &format!("[{data}, {date}]")),
        ));
    }
    for date in [
        r#""2026-01-05""#,
        r#""2026-01-06""#,
        r#""2026-01-12""#,
        r#""x""#,
        "null",
    ] {
        out.push((
            format!("dayHours {date}"),
            shown("dayHours", &format!("[{data}, {date}]")),
        ));
        for question in ["standInOptions", "standInPieces"] {
            out.push((
                format!("{question} {date}"),
                shown(question, &format!(r#"[{data}, {date}, "t1"]"#)),
            ));
        }
    }
    out
}

fn check(name: &str, lines: &[String], expected: &str) {
    if let Ok(dir) = std::env::var("KVELL_RECORD") {
        std::fs::write(format!("{dir}/{name}.txt"), lines.join("\n") + "\n").unwrap();
        return;
    }
    let expected: Vec<&str> = expected.lines().collect();
    for (i, line) in lines.iter().enumerate() {
        assert_eq!(Some(&line.as_str()), expected.get(i), "{name} line {i}");
    }
    assert_eq!(lines.len(), expected.len(), "{name}");
}

fn lines_of(label: &str, doc: &Doc) -> Vec<String> {
    let data = doc.json();
    asked(&data)
        .into_iter()
        .map(|(question, answer)| format!("{label} | {question} | {}", kept(answer)))
        .collect()
}

#[test]
fn each_day_is_planned_apart_from_the_others() {
    let mut lines = Vec::new();
    let mut add = |label: &str, d: Doc| lines.extend(lines_of(label, &d));
    add("as it is", doc());
    for (key, _) in doc().lists {
        add(&format!("no {key}"), doc().with(key, ""));
        add(&format!("empty {key}"), doc().with(key, "[]"));
    }
    for (key, _) in doc().center {
        add(&format!("center without {key}"), doc().centered(key, ""));
    }
    add(
        "teachers twice",
        doc().with(
            "teachers",
            r#"[{ "id": "t1", "name": "B" }, { "id": "t1", "name": "A" }, { "id": "t2", "inactiveFrom": "2026-01-06" }, { "id": "t3", "active": false }]"#,
        ),
    );
    add(
        "every weekday open, no cycle",
        doc()
            .centered("openWeekdays", "[1, 2, 3, 4, 5, 6, 7]")
            .centered("cycleWeeks", "1"),
    );
    add(
        "never open",
        doc().centered(
            "specialDays",
            r#"[{ "id": "s1", "date": "2026-01-05", "closed": true }, { "id": "s2", "date": "2026-01-06", "closed": true }]"#,
        ),
    );
    add(
        "an hour each",
        doc().centered(
            "specialDays",
            r#"[{ "id": "s1", "date": "2026-01-05", "openTime": "12:00" }, { "id": "s2", "date": "2026-01-05", "closeTime": "11:00" }]"#,
        ),
    );
    check(
        "days_apart",
        &lines,
        include_str!("center_day_traps/days_apart.txt"),
    );
}

/// Each way for the records to be wrong, in the order the planner meets them.
fn wrongs() -> Vec<(&'static str, bool, &'static str)> {
    let mut out = vec![
        ("openTime", true, r#""x""#),
        ("closeTime", true, "7"),
        ("weekMarks", true, "5"),
        ("weekMarks", true, "[null]"),
        ("specialDays", true, "5"),
        ("specialDays", true, "[null]"),
        (
            "specialDays",
            true,
            r#"[{ "id": "s", "date": "2026-01-05", "skippedDates": 5 }]"#,
        ),
        (
            "specialDays",
            true,
            r#"[{ "id": "s", "date": "2026-01-06", "closed": true, "roomIds": 5 }]"#,
        ),
        (
            "programDays",
            false,
            r#"[{ "id": "d", "programId": "p1", "date": "2026-01-05", "skippedDates": 5 }]"#,
        ),
        (
            "rooms",
            false,
            r#"[{ "id": "r1", "childCount": 4, "ageGroupIds": 5 }]"#,
        ),
        (
            "meetings",
            false,
            r#"[{ "id": "m", "teacherId": "t1", "repeats": "dates", "dates": 5 }]"#,
        ),
        (
            "usualBlocks",
            false,
            r#"[{ "id": "b", "teacherId": "t1", "kind": "room", "repeats": "dates", "dates": 5, "weekday": 9 }]"#,
        ),
    ];
    for (key, _) in doc().lists {
        for bad in ["5", "[null]", r#""x""#, "[0]"] {
            out.push((key, false, bad));
        }
    }
    out
}

#[test]
fn records_wrong_in_one_or_two_ways_answer_with_the_same_first_error() {
    let all = wrongs();
    let put = |d: Doc, w: &(&'static str, bool, &'static str)| {
        if w.1 {
            d.centered(w.0, w.2)
        } else {
            d.with(w.0, w.2)
        }
    };
    let mut lines = Vec::new();
    for (i, a) in all.iter().enumerate() {
        lines.extend(lines_of(&format!("{}={}", a.0, a.2), &put(doc(), a)));
        for b in &all[i + 1..] {
            if a.0 == b.0 {
                continue;
            }
            // A pair keeps one digest of every question's answer.
            let data = put(put(doc(), a), b).json();
            let together: Vec<String> =
                asked(&data).into_iter().map(|(_, answer)| answer).collect();
            lines.push(format!(
                "{}={} {}={} | {}",
                a.0,
                a.2,
                b.0,
                b.2,
                digest(&together.join("\n"))
            ));
        }
    }
    for data in ["null", "5", r#""x""#, "[]", "false", "[1]", "{}"] {
        for (question, answer) in asked(data) {
            lines.push(format!("records {data} | {question} | {}", kept(answer)));
        }
    }
    check(
        "first_error",
        &lines,
        include_str!("center_day_traps/first_error.txt"),
    );
}
