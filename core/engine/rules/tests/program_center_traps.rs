//! Audit step 5, second half (T20): special programs, their days, special days and the center are read
//! once into typed records. These pin, against the answers the rules gave before that change, where a
//! typed reading could quietly differ: every odd value of each field the planner reads of a program, a
//! program day, a special day or the center (missing, null, "", 0, "0", false, true, lists, numbers as text,
//! whitespace, times that are not times), odd records among the lists, and the order errors come in
//! when two sources are wrong (special-day hours, programs, program days and their times, the center's
//! own times, its special-day list).
//!
//! Every expected line was recorded from the code before the change (`KVELL_RECORD=dir` writes them).

use kvell_rules::json::{decode, encode, parse};
use kvell_rules::{PlainOrder, Value, ask};

const DATE: &str = "2026-01-05"; // a Monday

fn run(question: &str, args: &str) -> Result<Value, String> {
    let args = decode(&parse(args).unwrap());
    ask(question, args.as_array().unwrap(), &PlainOrder)
        .map_err(|t| format!("{}: {}", t.name, t.message))
}

fn shown(question: &str, args: &str) -> String {
    match run(question, args) {
        Ok(v) => encode(&v),
        Err(e) => e,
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

fn items_of(v: &Value) -> Vec<Value> {
    v.as_array().map(<[Value]>::to_vec).unwrap_or_default()
}

/// A center Monday 07:00 to 18:00 with rooms r1 (8 children), r2 (its own opening 09:00) and r4 (its own
/// closing 16:00), r3 not active; teachers t1 to t5; a special program p1 (needs one, 10:00 to 11:00, at
/// room r2) running on the day, and a cover for it. Each part can be replaced as JSON text; the center's
/// parts one by one (`center`).
#[derive(Clone)]
struct Doc {
    fields: Vec<(String, String)>,
    center: Vec<(String, String)>,
    whole_center: Option<String>,
    date: String,
}

impl Doc {
    fn new() -> Doc {
        let f = |k: &str, v: &str| (k.to_string(), v.to_string());
        Doc {
            fields: vec![
                f(
                    "rooms",
                    r#"[{ "id": "r1", "name": "Room", "childCount": 8, "ageGroupIds": ["g"] },
                       { "id": "r2", "name": "Annex", "childCount": 4, "ageGroupIds": ["g"], "openTime": "09:00" },
                       { "id": "r3", "name": "Closed", "childCount": 4, "ageGroupIds": ["g"], "active": false },
                       { "id": "r4", "name": "Loft", "childCount": 4, "ageGroupIds": ["g"], "closeTime": "16:00" }]"#,
                ),
                f(
                    "ageGroups",
                    r#"[{ "id": "g", "name": "Group", "childrenPerTeacher": 4, "napChildrenPerTeacher": 8 }]"#,
                ),
                f(
                    "teachers",
                    r#"[{ "id": "t1", "name": "Bea", "role": "lead" }, { "id": "t2", "name": "Al", "role": "lead" },
                       { "id": "t3", "name": "Cy", "role": "assistant" }, { "id": "t4", "name": "Di", "role": "assistant" },
                       { "id": "t5", "name": "Ed", "role": "assistant" }]"#,
                ),
                f(
                    "usualBlocks",
                    r#"[
                    { "id": "b1", "teacherId": "t1", "kind": "room", "roomId": "r1", "weekday": 1, "start": "08:00", "end": "12:00" },
                    { "id": "b2", "teacherId": "t2", "kind": "room", "roomId": "r1", "weekday": 1, "start": "09:00", "end": "11:00" },
                    { "id": "b3", "teacherId": "t3", "kind": "room", "roomId": "r1", "weekday": 1, "start": "08:00", "end": "12:00" },
                    { "id": "b4", "teacherId": "t4", "kind": "room", "roomId": "r2", "weekday": 1, "start": "09:00", "end": "15:00" }]"#,
                ),
                f("programs", &programs(&program_with("", ""))),
                f("programDays", &program_days(&day_with("", ""))),
                f(
                    "covers",
                    &format!(
                        r#"[{{ "id": "cv1", "teacherId": "t5", "programId": "p1", "date": "{DATE}", "start": "10:00", "end": "11:00" }}]"#
                    ),
                ),
            ],
            center: vec![f("openTime", r#""07:00""#), f("closeTime", r#""18:00""#)],
            whole_center: None,
            date: format!("\"{DATE}\""),
        }
    }
    fn with(mut self, key: &str, json: &str) -> Doc {
        match self.fields.iter_mut().find(|(k, _)| k == key) {
            Some(slot) => slot.1 = json.to_string(),
            None => self.fields.push((key.to_string(), json.to_string())),
        }
        self
    }
    /// One part of the center; empty JSON leaves it out.
    fn centered(mut self, key: &str, json: &str) -> Doc {
        self.center.retain(|(k, _)| k != key);
        if !json.is_empty() {
            self.center.push((key.to_string(), json.to_string()));
        }
        self
    }
    /// The whole center as JSON text.
    fn whole(mut self, json: &str) -> Doc {
        self.whole_center = Some(json.to_string());
        self
    }
    /// The date asked, as JSON text.
    fn on(mut self, date: &str) -> Doc {
        self.date = date.to_string();
        self
    }
    fn data(&self) -> String {
        let mut fields: Vec<String> = self
            .fields
            .iter()
            .map(|(k, v)| format!("\"{k}\": {v}"))
            .collect();
        let center = match &self.whole_center {
            Some(c) => c.clone(),
            None => {
                let parts: Vec<String> = self
                    .center
                    .iter()
                    .map(|(k, v)| format!("\"{k}\": {v}"))
                    .collect();
                format!("{{ {} }}", parts.join(", "))
            }
        };
        fields.push(format!("\"center\": {center}"));
        format!("{{ {} }}", fields.join(", "))
    }
}

/// A record from fields, each as JSON text.
fn record_of(fields: &[(&str, &str)]) -> String {
    let parts: Vec<String> = fields
        .iter()
        .map(|(k, v)| format!("\"{k}\": {v}"))
        .collect();
    format!("{{ {} }}", parts.join(", "))
}

/// A program (p1, "Club", 10:00 to 11:00, needs one, at room r2) with one field set to an odd value, or
/// left out when the value is empty text.
fn program_with(field: &str, value: &str) -> String {
    let mut fields = vec![
        ("id", r#""p1""#),
        ("name", r#""Club""#),
        ("start", r#""10:00""#),
        ("end", r#""11:00""#),
        ("staffNeeded", "1"),
        ("roomId", r#""r2""#),
        ("place", r#""Yard""#),
    ];
    fields.retain(|(k, _)| *k != field);
    if !value.is_empty() {
        fields.push((field, value));
    }
    record_of(&fields)
}

fn programs(rest: &str) -> String {
    format!("[{rest}]")
}

/// A program day (pd1, program p1, on the day) with one field set to an odd value, or left out.
fn day_with(field: &str, value: &str) -> String {
    let mut fields = vec![
        ("id", r#""pd1""#),
        ("programId", r#""p1""#),
        ("date", r#""2026-01-05""#),
    ];
    fields.retain(|(k, _)| *k != field);
    if !value.is_empty() {
        fields.push((field, value));
    }
    record_of(&fields)
}

fn program_days(rest: &str) -> String {
    format!("[{rest}]")
}

/// A special day (s1, on the day) with one field set to an odd value, or left out.
fn special_with(field: &str, value: &str) -> String {
    let mut fields = vec![("id", r#""s1""#), ("date", r#""2026-01-05""#)];
    fields.retain(|(k, _)| *k != field);
    if !value.is_empty() {
        fields.push((field, value));
    }
    record_of(&fields)
}

/// What the rules say of a day, in several questions: the plan's problems, who is where, the rooms' and
/// programs' needs, who could cover a room and a program, who could go in, the day's hours and the usual day.
fn brief(doc: &Doc) -> String {
    let data = doc.data();
    let date = &doc.date;
    let mut out = Vec::new();
    out.push(match run("planDay", &format!("[{data}, {date}]")) {
        Ok(plan) => {
            let homes: Vec<String> = items_of(&plan.get("teachers"))
                .iter()
                .map(|t| {
                    format!(
                        "{}:{}:{}",
                        encode(&t.get("teacherId")),
                        encode(&t.get("homeRoomId")),
                        encode(&t.get("scheduled"))
                    )
                })
                .collect();
            let rooms: Vec<String> = items_of(&plan.get("rooms"))
                .iter()
                .map(|r| {
                    format!(
                        "{}/{}/{}/{}/{}/{}",
                        encode(&r.get("roomId")),
                        encode(&r.get("kind")),
                        encode(&r.get("hours")),
                        encode(&r.get("name")),
                        encode(&r.get("place")),
                        encode(&r.get("needUnknown"))
                    )
                })
                .collect();
            format!(
                "plan #{} closed {} hours {} problems {} homes {} rooms {} #{}",
                digest(&encode(&plan)),
                encode(&plan.get("closed")),
                encode(&plan.get("hours")),
                encode(&plan.get("problems")),
                homes.join(","),
                rooms.join(","),
                digest(&encode(&plan.get("rooms")))
            )
        }
        Err(e) => format!("plan {e}"),
    });
    for place in ["r1", "p1"] {
        out.push(
            match run(
                "coverOptions",
                &format!(r#"[{data}, {date}, "{place}", "10:00", "11:00"]"#),
            ) {
                Ok(o) => {
                    let names: Vec<String> = items_of(&o)
                        .iter()
                        .map(|x| {
                            format!("{}={}", encode(&x.get("teacherId")), encode(&x.get("name")))
                        })
                        .collect();
                    format!("cover {place} #{} {}", digest(&encode(&o)), names.join(","))
                }
                Err(e) => format!("cover {place} {e}"),
            },
        );
    }
    out.push(
        match run(
            "couldGoIn",
            &format!(r#"[{data}, {date}, "p1", "10:00", "11:00"]"#),
        ) {
            Ok(o) => format!("go #{}", digest(&encode(&o))),
            Err(e) => format!("go {e}"),
        },
    );
    out.push(
        match run("standInOptions", &format!(r#"[{data}, {date}, "t1"]"#)) {
            Ok(o) => format!("stand #{}", digest(&encode(&o))),
            Err(e) => format!("stand {e}"),
        },
    );
    out.push(match run("dayHours", &format!("[{data}, {date}]")) {
        Ok(o) => format!("hours #{}", digest(&encode(&o))),
        Err(e) => format!("hours {e}"),
    });
    out.push(format!(
        "usual {}",
        shown("usualDay", &format!("[{data}, {date}]"))
    ));
    out.push(format!(
        "usualOf {}",
        shown(
            "usualHoursOf",
            &format!(r#"[{data}, ["t1", "t2", "t4"], {date}]"#)
        )
    ));
    out.join(" | ")
}

/// Only the plan, for the tests that vary a great many records.
fn plan_line(doc: &Doc) -> String {
    let data = doc.data();
    match run("planDay", &format!("[{data}, {}]", doc.date)) {
        Ok(plan) => format!(
            "plan #{} closed {} hours {} problems {} rooms #{}",
            digest(&encode(&plan)),
            encode(&plan.get("closed")),
            encode(&plan.get("hours")),
            encode(&plan.get("problems")),
            digest(&encode(&plan.get("rooms")))
        ),
        Err(e) => format!("plan {e}"),
    }
}

fn check(name: &str, lines: &[String], expected: &str) {
    let actual = lines.join("\n");
    if let Ok(dir) = std::env::var("KVELL_RECORD") {
        std::fs::write(format!("{dir}/{name}.txt"), &actual).unwrap();
        return;
    }
    assert_eq!(actual.trim(), expected.trim(), "{name}");
}

/// Odd values for a field: missing (empty), null, "", 0, "0", false, true, numbers, numbers as text,
/// text, a list of one, an empty list, whitespace.
const ODD: [(&str, &str); 18] = [
    ("missing", ""),
    ("null", "null"),
    ("empty", r#""""#),
    ("zero", "0"),
    ("zeroText", r#""0""#),
    ("false", "false"),
    ("true", "true"),
    ("one", "1"),
    ("oneText", r#""1""#),
    ("number", "8"),
    ("text", r#""yes""#),
    ("spaced", r#"" 4 ""#),
    ("list", r#"["x"]"#),
    ("emptyList", "[]"),
    ("record", r#"{ "a": 1 }"#),
    ("minus", "-1"),
    ("half", "2.5"),
    ("big", "1e20"),
];

/// Odd values for a time: usable ones, off the marks, a day's end, spaces, lists, numbers.
const TIMES: [(&str, &str); 22] = [
    ("missing", ""),
    ("null", "null"),
    ("empty", r#""""#),
    ("zero", "0"),
    ("zeroText", r#""0""#),
    ("false", "false"),
    ("true", "true"),
    ("nine", r#""09:00""#),
    ("noon", r#""12:00""#),
    ("four", r#""16:00""#),
    ("early", r#""06:00""#),
    ("late", r#""19:00""#),
    ("off", r#""08:03""#),
    ("end", r#""24:00""#),
    ("spaced", r#"" 08:00""#),
    ("trailing", r#""08:00 ""#),
    ("short", r#""8:00""#),
    ("list", r#"["09:00"]"#),
    ("emptyList", "[]"),
    ("number", "900"),
    ("text", r#""x""#),
    ("sixty", r#""09:60""#),
];

/// A few of those, for pairs of times.
const TIMES_PAIRED: [(&str, &str); 12] = [
    ("missing", ""),
    ("null", "null"),
    ("empty", r#""""#),
    ("zeroText", r#""0""#),
    ("true", "true"),
    ("nine", r#""09:00""#),
    ("noon", r#""12:00""#),
    ("late", r#""19:00""#),
    ("off", r#""08:03""#),
    ("end", r#""24:00""#),
    ("list", r#"["09:00"]"#),
    ("text", r#""x""#),
];

#[test]
fn the_centers_two_times_in_every_odd_shape() {
    let mut lines = Vec::new();
    // Each alone, with the whole of what the rules say (the rooms r2 and r4 fall back on the center's).
    for key in ["openTime", "closeTime"] {
        for (label, v) in TIMES {
            let doc = Doc::new().centered(key, v);
            lines.push(format!("{key}={label}: {}", brief(&doc)));
        }
    }
    // Both, each pair.
    for (a, open) in TIMES {
        for (b, close) in TIMES {
            let doc = Doc::new()
                .centered("openTime", open)
                .centered("closeTime", close);
            lines.push(format!("open={a} close={b}: {}", plan_line(&doc)));
        }
    }
    check(
        "center_times",
        &lines,
        include_str!("program_center_traps/center_times.txt"),
    );
}

#[test]
fn the_centers_other_fields_and_the_center_itself_in_odd_shapes() {
    let mut lines = Vec::new();
    let days = [
        r#""2026-01-05""#, // Monday
        r#""2026-01-10""#, // Saturday
        r#""2026-01-11""#, // Sunday
        r#""2026-01-12""#, // the Monday after
    ];
    for key in [
        "leadRequired",
        "openWeekdays",
        "cycleWeeks",
        "weekMarks",
        "specialDays",
        "noticeHours",
    ] {
        for (label, v) in ODD {
            for day in days {
                let doc = Doc::new().centered(key, v).on(day);
                lines.push(format!("{key}={label} on {day}: {}", plan_line(&doc)));
            }
        }
    }
    for (key, v) in [
        ("openWeekdays", r#"[1, "2", "3", 4, 5, 6, 7]"#),
        ("openWeekdays", r#"[6, 7]"#),
        ("openWeekdays", r#"["x", 1]"#),
        ("openWeekdays", r#""1""#),
        ("leadRequired", "true"),
        ("cycleWeeks", "2"),
        ("cycleWeeks", r#""3""#),
        ("cycleWeeks", "9"),
        (
            "weekMarks",
            r#"[{ "date": "2026-01-05", "week": 2 }, { "date": "x", "week": 1 }]"#,
        ),
        ("weekMarks", r#""2026-01-05:2,2026-01-12:1""#),
    ] {
        for day in days {
            let doc = Doc::new().centered(key, v).on(day);
            lines.push(format!("{key}={v} on {day}: {}", brief(&doc)));
        }
        // With the weeks set on the usual blocks.
        let doc = Doc::new()
            .centered(key, v)
            .centered("cycleWeeks", "2")
            .with(
                "usualBlocks",
                r#"[{ "id": "b1", "teacherId": "t1", "kind": "room", "roomId": "r1", "weekday": 1, "start": "08:00", "end": "12:00", "weeks": "1" },
                    { "id": "b2", "teacherId": "t2", "kind": "room", "roomId": "r1", "weekday": 1, "start": "08:00", "end": "12:00", "weeks": [2] },
                    { "id": "b3", "teacherId": "t3", "kind": "room", "roomId": "r1", "weekday": 1, "start": "08:00", "end": "12:00", "weeks": "3" }]"#,
            );
        lines.push(format!("{key}={v} with weeks: {}", brief(&doc)));
    }
    // The center as a whole.
    for center in [
        "5",
        r#""abc""#,
        "[]",
        r#"[{ "openTime": "07:00" }]"#,
        "false",
        "true",
        "0",
        r#""""#,
        "null",
        "{}",
        r#"{ "openTime": "07:00" }"#,
        r#"{ "closeTime": "17:00" }"#,
        r#"{ "specialDays": [] }"#,
        r#"{ "specialDays": null }"#,
        r#"{ "openTime": "07:00", "closeTime": "18:00", "specialDays": [{ "id": "s1", "date": "2026-01-05", "closed": true }] }"#,
    ] {
        for day in days {
            let doc = Doc::new().whole(center).on(day);
            lines.push(format!("center={center} on {day}: {}", brief(&doc)));
        }
    }
    // No center at all.
    let data = Doc::new().data();
    let no_center = data.replace("\"center\":", "\"centre\":");
    lines.push(format!(
        "no center: {}",
        shown("planDay", &format!("[{no_center}, \"{DATE}\"]"))
    ));
    lines.push(format!(
        "no center usual: {}",
        shown("usualDay", &format!("[{no_center}, \"{DATE}\"]"))
    ));
    check(
        "center_fields",
        &lines,
        include_str!("program_center_traps/center_fields.txt"),
    );
}

#[test]
fn a_special_days_fields_in_every_odd_shape() {
    let mut lines = Vec::new();
    for field in [
        "id",
        "closed",
        "noNewTimeOff",
        "roomIds",
        "skippedDates",
        "repeatUntil",
        "date",
        "label",
        "openTime",
        "closeTime",
    ] {
        let values: Vec<(&str, &str)> = if field == "openTime" || field == "closeTime" {
            TIMES.to_vec()
        } else {
            ODD.to_vec()
        };
        for (label, v) in values {
            let doc = Doc::new().centered("specialDays", &special_with_list(field, v));
            lines.push(format!("{field}={label}: {}", brief(&doc)));
        }
    }
    // Each with a time of its own, so the field decides something.
    for field in [
        "closed",
        "noNewTimeOff",
        "roomIds",
        "skippedDates",
        "repeatUntil",
        "date",
        "id",
    ] {
        for (label, v) in ODD {
            for times in [
                r#""closeTime": "15:00""#,
                r#""openTime": "09:00""#,
                r#""openTime": "09:00", "closeTime": "15:00""#,
            ] {
                let day = format!(r#"{{ {} {times} }}"#, special_head(field, v));
                let doc = Doc::new().centered("specialDays", &format!("[{day}]"));
                lines.push(format!("{field}={label} {times}: {}", plan_line(&doc)));
            }
        }
    }
    check(
        "special_day_fields",
        &lines,
        include_str!("program_center_traps/special_day_fields.txt"),
    );
}

/// The special day's id and date, with one field set odd (and the comma after, when anything follows).
fn special_head(field: &str, value: &str) -> String {
    let mut fields = vec![("id", r#""s1""#), ("date", r#""2026-01-05""#)];
    fields.retain(|(k, _)| *k != field);
    if !value.is_empty() {
        fields.push((field, value));
    }
    let parts: Vec<String> = fields
        .iter()
        .map(|(k, v)| format!("\"{k}\": {v},"))
        .collect();
    parts.join(" ")
}

fn special_with_list(field: &str, value: &str) -> String {
    format!("[{}]", special_with(field, value))
}

#[test]
fn a_special_days_two_times_against_each_other_and_the_rooms() {
    let mut lines = Vec::new();
    for (a, open) in TIMES_PAIRED {
        for (b, close) in TIMES_PAIRED {
            for rooms in [
                "",
                r#", "roomIds": []"#,
                r#", "roomIds": ["r1"]"#,
                r#", "roomIds": ["r2", "r4"]"#,
            ] {
                let mut parts = String::new();
                if !open.is_empty() {
                    parts.push_str(&format!(r#", "openTime": {open}"#));
                }
                if !close.is_empty() {
                    parts.push_str(&format!(r#", "closeTime": {close}"#));
                }
                let day = format!(r#"{{ "id": "s1", "date": "2026-01-05"{parts}{rooms} }}"#);
                let doc = Doc::new().centered("specialDays", &format!("[{day}]"));
                lines.push(format!(
                    "open={a} close={b} rooms{rooms}: {}",
                    plan_line(&doc)
                ));
            }
        }
    }
    check(
        "special_day_times",
        &lines,
        include_str!("program_center_traps/special_day_times.txt"),
    );
}

#[test]
fn odd_records_and_combinations_among_the_special_days() {
    let mut lines = Vec::new();
    let day = |id: &str, rest: &str| format!(r#"{{ "id": {id}, "date": "2026-01-05"{rest} }}"#);
    let entries: Vec<(&str, Vec<String>)> = vec![
        ("none", vec![]),
        ("zero", vec!["0".into()]),
        ("emptyText", vec![r#""""#.into()]),
        ("false", vec!["false".into()]),
        ("true", vec!["true".into()]),
        ("list", vec!["[]".into()]),
        ("record", vec!["{}".into()]),
        ("null", vec!["null".into()]),
        (
            "nullAfter",
            vec![day(r#""s1""#, r#", "closeTime": "15:00""#), "null".into()],
        ),
        (
            "nullBefore",
            vec!["null".into(), day(r#""s1""#, r#", "closeTime": "15:00""#)],
        ),
        ("noId", vec![r#"{ "date": "2026-01-05", "closeTime": "15:00" }"#.into()]),
        (
            "twoNoId",
            vec![
                r#"{ "date": "2026-01-05", "closeTime": "15:00" }"#.into(),
                r#"{ "date": "2026-01-05", "openTime": "09:00" }"#.into(),
            ],
        ),
        (
            "sameId",
            vec![
                day(r#""s1""#, r#", "closeTime": "15:00""#),
                day(r#""s1""#, r#", "openTime": "09:00""#),
            ],
        ),
        (
            "numberAndText",
            vec![
                day("10", r#", "closeTime": "15:00""#),
                day(r#""9""#, r#", "openTime": "09:00""#),
                day("2", r#", "closeTime": "14:00""#),
                day(r#""b""#, r#", "openTime": "10:00""#),
            ],
        ),
        (
            "narrowToNothing",
            vec![
                day(r#""s1""#, r#", "openTime": "12:00""#),
                day(r#""s2""#, r#", "closeTime": "11:00""#),
            ],
        ),
        (
            "narrowToNothingInARoom",
            vec![
                day(r#""s1""#, r#", "openTime": "12:00", "roomIds": ["r1"]"#),
                day(r#""s2""#, r#", "closeTime": "11:00", "roomIds": ["r1"]"#),
                day(r#""s3""#, r#", "closeTime": "10:00", "roomIds": ["r2"]"#),
            ],
        ),
        (
            "narrowCenterThenRoom",
            vec![
                day(r#""s1""#, r#", "openTime": "10:00""#),
                day(r#""s2""#, r#", "closeTime": "10:00", "roomIds": ["r1", "r4"]"#),
            ],
        ),
        (
            "closedAndRooms",
            vec![
                day(r#""s1""#, r#", "closed": true, "roomIds": ["r1"]"#),
                day(r#""s2""#, r#", "closed": true, "roomIds": ["r2", "r3", "zz"]"#),
            ],
        ),
        (
            "closedCenter",
            vec![
                day(r#""s1""#, r#", "closed": true"#),
                day(r#""s2""#, r#", "closeTime": "10:00", "roomIds": ["r1"]"#),
            ],
        ),
        (
            "closedWithTimes",
            vec![day(r#""s1""#, r#", "closed": true, "openTime": "x""#)],
        ),
        (
            "noNewTimeOff",
            vec![
                day(r#""s1""#, r#", "noNewTimeOff": true"#),
                day(r#""s2""#, r#", "noNewTimeOff": true, "openTime": "09:00""#),
                day(r#""s3""#, r#", "noNewTimeOff": "yes", "closeTime": "x""#),
            ],
        ),
        (
            "widens",
            vec![
                day(r#""s1""#, r#", "openTime": "06:00""#),
                day(r#""s2""#, r#", "closeTime": "19:00", "roomIds": ["r1"]"#),
                day(r#""s3""#, r#", "openTime": "08:00", "roomIds": ["r2"]"#),
                day(r#""s4""#, r#", "closeTime": "17:00", "roomIds": ["r4"]"#),
            ],
        ),
        (
            "unknownAndInactiveRooms",
            vec![
                day(r#""s1""#, r#", "closeTime": "15:00", "roomIds": ["zz"]"#),
                day(r#""s2""#, r#", "closeTime": "15:00", "roomIds": ["r3"]"#),
                day(r#""s3""#, r#", "closeTime": "15:00", "roomIds": ["r3", "r1"]"#),
            ],
        ),
        (
            "roomIdsAsText",
            vec![day(r#""s1""#, r#", "closeTime": "15:00", "roomIds": "r1""#)],
        ),
        (
            "roomIdsListOfNull",
            vec![day(r#""s1""#, r#", "closeTime": "15:00", "roomIds": [null, "r1", 0]"#)],
        ),
        (
            "roomIdsNumberMatches",
            vec![day(r#""s1""#, r#", "closeTime": "15:00", "roomIds": [1]"#)],
        ),
        (
            "repeating",
            vec![
                r#"{ "id": "s1", "date": "2025-12-29", "repeatUntil": "2026-02-02", "closeTime": "15:00" }"#.into(),
                r#"{ "id": "s2", "date": "2025-12-22", "repeatUntil": "2026-01-05", "skippedDates": ["2026-01-05"], "closeTime": "14:00" }"#.into(),
                r#"{ "id": "s3", "date": "2025-12-22", "repeatUntil": "2026-01-12", "skippedDates": "2026-01-05", "closeTime": "13:00" }"#.into(),
                r#"{ "id": "s4", "date": "2025-12-22", "repeatUntil": "2025-12-01", "closeTime": "12:00" }"#.into(),
                r#"{ "id": "s5", "date": "2025-12-30", "repeatUntil": "2026-02-02", "closeTime": "11:00" }"#.into(),
                r#"{ "id": "s6", "date": "2026-01-05", "repeatUntil": "2026-01-01", "closeTime": "17:00" }"#.into(),
                r#"{ "id": "s7", "date": "2026-01-05", "repeatUntil": "soon", "closeTime": "17:00" }"#.into(),
            ],
        ),
        (
            "badSkipped",
            vec![
                r#"{ "id": "s1", "date": "2025-12-29", "repeatUntil": "2026-02-02", "skippedDates": 5, "closeTime": "15:00" }"#.into(),
            ],
        ),
        (
            "badSkippedAfterNull",
            vec![
                "null".into(),
                r#"{ "id": "s1", "date": "2025-12-29", "skippedDates": 5 }"#.into(),
            ],
        ),
        (
            "badSkippedBeforeNull",
            vec![
                r#"{ "id": "s1", "date": "2025-12-29", "skippedDates": 5 }"#.into(),
                "null".into(),
            ],
        ),
        (
            "roomIdsBadAndSkippedBad",
            vec![
                day(r#""s1""#, r#", "closeTime": "15:00", "roomIds": 5"#),
                r#"{ "id": "s2", "date": "2025-12-29", "skippedDates": 5 }"#.into(),
            ],
        ),
        (
            "hoursBadThenRoomIdsBad",
            vec![
                day(r#""s1""#, r#", "closeTime": "x""#),
                day(r#""s2""#, r#", "closeTime": "15:00", "roomIds": 5"#),
            ],
        ),
        (
            "roomIdsBadThenHoursBad",
            vec![
                day(r#""s1""#, r#", "closeTime": "15:00", "roomIds": 5"#),
                day(r#""s2""#, r#", "closeTime": "x""#),
            ],
        ),
        (
            "nullAndRoomIdsBad",
            vec![day(r#""s1""#, r#", "closeTime": "15:00", "roomIds": 5"#), "null".into()],
        ),
        (
            "roomIdsBadClosed",
            vec![day(r#""s1""#, r#", "closed": true, "roomIds": "r1""#)],
        ),
        (
            "skippedText",
            vec![
                r#"{ "id": "s1", "date": "2026-01-05", "skippedDates": "2026-01-05", "closeTime": "15:00" }"#.into(),
                r#"{ "id": "s2", "date": "2026-01-05", "skippedDates": "", "closeTime": "14:00" }"#.into(),
            ],
        ),
    ];
    for (label, list) in &entries {
        for day_asked in [r#""2026-01-05""#, r#""2026-01-12""#, r#""2026-01-06""#] {
            let doc = Doc::new()
                .centered("specialDays", &format!("[{}]", list.join(", ")))
                .on(day_asked);
            lines.push(format!("{label} on {day_asked}: {}", brief(&doc)));
        }
    }
    check(
        "special_day_entries",
        &lines,
        include_str!("program_center_traps/special_day_entries.txt"),
    );
}

#[test]
fn a_special_programs_fields_in_every_odd_shape() {
    let mut lines = Vec::new();
    for field in [
        "id",
        "name",
        "active",
        "start",
        "end",
        "staffNeeded",
        "ageGroupId",
        "childCount",
        "roomId",
        "place",
    ] {
        let values: Vec<(&str, &str)> = if field == "start" || field == "end" {
            TIMES.to_vec()
        } else {
            ODD.to_vec()
        };
        for (label, v) in values {
            // Its days with no times of their own, so the program's decide.
            let doc = Doc::new().with("programs", &programs(&program_with(field, v)));
            lines.push(format!("{field}={label}: {}", brief(&doc)));
            // A day with times of its own beside it.
            let doc = doc.with(
                "programDays",
                &program_days(&day_with("start", r#""12:00""#)),
            );
            lines.push(format!("{field}={label} day12: {}", plan_line(&doc)));
            // The program with a group instead of a count of staff.
            let doc = Doc::new().with(
                "programs",
                &programs(&{
                    let mut p = program_with(field, v);
                    if field != "staffNeeded" && field != "ageGroupId" {
                        p = p.replace(
                            r#""staffNeeded": 1"#,
                            r#""ageGroupId": "g", "childCount": 8"#,
                        );
                    }
                    p
                }),
            );
            lines.push(format!("{field}={label} group: {}", plan_line(&doc)));
        }
    }
    check(
        "program_fields",
        &lines,
        include_str!("program_center_traps/program_fields.txt"),
    );
}

#[test]
fn a_program_days_fields_in_every_odd_shape() {
    let mut lines = Vec::new();
    for field in [
        "id",
        "programId",
        "date",
        "repeatUntil",
        "skippedDates",
        "start",
        "end",
    ] {
        let values: Vec<(&str, &str)> = if field == "start" || field == "end" {
            TIMES.to_vec()
        } else {
            ODD.to_vec()
        };
        for (label, v) in values {
            let doc = Doc::new().with("programDays", &program_days(&day_with(field, v)));
            lines.push(format!("{field}={label}: {}", brief(&doc)));
            // The program without times of its own, so the day's times decide.
            let doc = Doc::new()
                .with(
                    "programs",
                    &programs(&record_of(&[
                        ("id", r#""p1""#),
                        ("name", r#""Club""#),
                        ("staffNeeded", "1"),
                    ])),
                )
                .with(
                    "programDays",
                    &program_days(&{
                        let d = day_with(field, v);
                        if field == "start" || field == "end" {
                            d
                        } else {
                            d.replace(
                                r#""date": "2026-01-05""#,
                                r#""date": "2026-01-05", "start": "13:00", "end": "14:00""#,
                            )
                        }
                    }),
                );
            lines.push(format!("{field}={label} bare: {}", plan_line(&doc)));
            // Repeating from an earlier week.
            let doc = Doc::new().with(
                "programDays",
                &program_days(&{
                    let mut fields = vec![
                        ("id", r#""pd1""#),
                        ("programId", r#""p1""#),
                        ("date", r#""2025-12-29""#),
                        ("repeatUntil", r#""2026-02-02""#),
                    ];
                    fields.retain(|(k, _)| *k != field);
                    if !v.is_empty() {
                        fields.push((field, v));
                    }
                    record_of(&fields)
                }),
            );
            lines.push(format!("{field}={label} repeating: {}", plan_line(&doc)));
        }
    }
    // Program days' times against each other and the program's.
    for (a, start) in TIMES_PAIRED {
        for (b, end) in TIMES_PAIRED {
            for own in [true, false] {
                let mut d = vec![
                    ("id", r#""pd1""#),
                    ("programId", r#""p1""#),
                    ("date", r#""2026-01-05""#),
                ];
                if !start.is_empty() {
                    d.push(("start", start));
                }
                if !end.is_empty() {
                    d.push(("end", end));
                }
                let doc = Doc::new()
                    .with("programDays", &program_days(&record_of(&d)))
                    .with(
                        "programs",
                        &programs(&if own {
                            program_with("", "")
                        } else {
                            record_of(&[
                                ("id", r#""p1""#),
                                ("name", r#""Club""#),
                                ("staffNeeded", "1"),
                            ])
                        }),
                    );
                lines.push(format!(
                    "start={a} end={b} program times {own}: {}",
                    plan_line(&doc)
                ));
            }
        }
    }
    check(
        "program_day_fields",
        &lines,
        include_str!("program_center_traps/program_day_fields.txt"),
    );
}

#[test]
fn odd_records_and_combinations_among_programs_and_their_days() {
    let mut lines = Vec::new();
    let p = |id: &str, rest: &str| format!(r#"{{ "id": {id}, "name": "Club"{rest} }}"#);
    let d = |id: &str, program: &str, rest: &str| {
        format!(r#"{{ "id": {id}, "programId": {program}, "date": "2026-01-05"{rest} }}"#)
    };
    let times = r#", "start": "10:00", "end": "11:00", "staffNeeded": 1"#;
    let cases: Vec<(&str, Vec<String>, Vec<String>)> = vec![
        ("none", vec![], vec![]),
        ("programOnly", vec![p(r#""p1""#, times)], vec![]),
        ("dayOnly", vec![], vec![d(r#""pd1""#, r#""p1""#, times)]),
        (
            "zeroEntries",
            vec!["0".into(), r#""""#.into(), "false".into(), "true".into(), "[]".into(), "{}".into()],
            vec![d(r#""pd1""#, r#""p1""#, times)],
        ),
        (
            "zeroDays",
            vec![p(r#""p1""#, times)],
            vec!["0".into(), r#""""#.into(), "false".into(), "true".into(), "[]".into(), "{}".into()],
        ),
        (
            "nullProgram",
            vec![p(r#""p1""#, times), "null".into()],
            vec![d(r#""pd1""#, r#""p1""#, "")],
        ),
        (
            "nullDay",
            vec![p(r#""p1""#, times)],
            vec![d(r#""pd1""#, r#""p1""#, ""), "null".into()],
        ),
        (
            "nullDayBeforeBadDay",
            vec![p(r#""p1""#, times)],
            vec![
                "null".into(),
                r#"{ "id": "pd0", "programId": "p1", "date": "2026-01-05", "start": "x" }"#.into(),
            ],
        ),
        (
            "badDayBeforeNullDay",
            vec![p(r#""p1""#, times)],
            vec![
                r#"{ "id": "pd0", "programId": "p1", "date": "2026-01-05", "start": "x" }"#.into(),
                "null".into(),
            ],
        ),
        (
            "sameProgramTwice",
            vec![p(r#""p1""#, times), p(r#""p1""#, r#", "start": "12:00", "end": "13:00", "staffNeeded": 2"#)],
            vec![d(r#""pd1""#, r#""p1""#, "")],
        ),
        (
            "numberAndTextIds",
            vec![
                p("1", times),
                p(r#""1""#, r#", "start": "10:00", "end": "11:00", "staffNeeded": 2"#),
                p("10", r#", "start": "10:00", "end": "12:00", "staffNeeded": 1"#),
                p(r#""b""#, r#", "start": "09:00", "end": "12:00", "staffNeeded": 1"#),
            ],
            vec![
                d(r#""d1""#, "1", ""),
                d(r#""d2""#, r#""1""#, ""),
                d(r#""d3""#, "10", ""),
                d(r#""d4""#, r#""b""#, ""),
            ],
        ),
        (
            "twoDaysOneProgram",
            vec![p(r#""p1""#, times)],
            vec![d(r#""pd1""#, r#""p1""#, ""), d(r#""pd2""#, r#""p1""#, r#", "start": "14:00", "end": "15:00""#)],
        ),
        (
            "unknownProgram",
            vec![p(r#""p1""#, times)],
            vec![d(r#""pd1""#, r#""zz""#, ""), d(r#""pd2""#, "null", ""), d(r#""pd3""#, "0", "")],
        ),
        (
            "inactiveProgram",
            vec![p(r#""p1""#, &format!(r#", "active": false{times}"#))],
            vec![d(r#""pd1""#, r#""p1""#, "")],
        ),
        (
            "activeAsText",
            vec![
                p(r#""p1""#, &format!(r#", "active": "false"{times}"#)),
                p(r#""p2""#, &format!(r#", "active": 0{times}"#)),
                p(r#""p3""#, &format!(r#", "active": null{times}"#)),
            ],
            vec![d(r#""d1""#, r#""p1""#, ""), d(r#""d2""#, r#""p2""#, ""), d(r#""d3""#, r#""p3""#, "")],
        ),
        (
            "sharesARoomsId",
            vec![p(r#""r1""#, times)],
            vec![d(r#""pd1""#, r#""r1""#, "")],
        ),
        (
            "ordering",
            vec![
                p(r#""p1""#, r#", "start": "10:00", "end": "11:00", "staffNeeded": 1"#),
                p(r#""p2""#, r#", "start": "10:00", "end": "11:00", "staffNeeded": 1"#),
                r#"{ "id": "p3", "name": "Club 10", "start": "10:00", "end": "11:00", "staffNeeded": 1 }"#.into(),
                r#"{ "id": "p4", "name": "Club 2", "start": "10:00", "end": "11:00", "staffNeeded": 1 }"#.into(),
                r#"{ "id": "p5", "name": "club", "start": "09:00", "end": "11:00", "staffNeeded": 1 }"#.into(),
                r#"{ "id": "p6", "start": "09:00", "end": "11:00", "staffNeeded": 1 }"#.into(),
                r#"{ "id": 7, "name": null, "start": "09:00", "end": "11:00", "staffNeeded": 1 }"#.into(),
            ],
            vec![
                d(r#""d1""#, r#""p1""#, ""),
                d(r#""d2""#, r#""p2""#, ""),
                d(r#""d3""#, r#""p3""#, ""),
                d(r#""d4""#, r#""p4""#, ""),
                d(r#""d5""#, r#""p5""#, ""),
                d(r#""d6""#, r#""p6""#, ""),
                d(r#""d7""#, "7", ""),
            ],
        ),
        (
            "repeatingDays",
            vec![p(r#""p1""#, times), p(r#""p2""#, times)],
            vec![
                r#"{ "id": "d1", "programId": "p1", "date": "2025-12-29", "repeatUntil": "2026-02-02" }"#.into(),
                r#"{ "id": "d2", "programId": "p2", "date": "2025-12-22", "repeatUntil": "2026-01-12", "skippedDates": ["2026-01-05"] }"#.into(),
                r#"{ "id": "d3", "programId": "p1", "date": "2025-12-22", "repeatUntil": "2026-01-12", "skippedDates": "2026-01-05" }"#.into(),
                r#"{ "id": "d4", "programId": "p1", "date": "2026-01-05", "repeatUntil": "2026-01-01" }"#.into(),
                r#"{ "id": "d5", "programId": "p1", "date": "2026-01-05", "repeatUntil": "soon" }"#.into(),
            ],
        ),
        (
            "badSkipped",
            vec![p(r#""p1""#, times)],
            vec![r#"{ "id": "d1", "programId": "p1", "date": "2025-12-29", "skippedDates": 5 }"#.into()],
        ),
        (
            "badSkippedAfterNull",
            vec![p(r#""p1""#, times)],
            vec![
                "null".into(),
                r#"{ "id": "d1", "programId": "p1", "date": "2025-12-29", "skippedDates": 5 }"#.into(),
            ],
        ),
        (
            "badSkippedBeforeNull",
            vec![p(r#""p1""#, times)],
            vec![
                r#"{ "id": "d1", "programId": "p1", "date": "2025-12-29", "skippedDates": 5 }"#.into(),
                "null".into(),
            ],
        ),
        (
            "programRoomByName",
            vec![
                p(r#""p1""#, &format!(r#", "roomId": "r1", "place": "Yard"{times}"#)),
                p(r#""p2""#, &format!(r#", "roomId": "r3", "place": "Yard"{times}"#)),
                p(r#""p3""#, &format!(r#", "roomId": "zz", "place": " Gym "{times}"#)),
                p(r#""p4""#, &format!(r#", "roomId": 5, "place": 7{times}"#)),
            ],
            vec![
                d(r#""d1""#, r#""p1""#, ""),
                d(r#""d2""#, r#""p2""#, ""),
                d(r#""d3""#, r#""p3""#, ""),
                d(r#""d4""#, r#""p4""#, ""),
            ],
        ),
    ];
    for (label, programs_list, days_list) in &cases {
        for (day_asked, extra) in [
            (r#""2026-01-05""#, ""),
            (r#""2026-01-12""#, ""),
            (r#""2026-01-05""#, "closed"),
        ] {
            let mut doc = Doc::new()
                .with("programs", &format!("[{}]", programs_list.join(", ")))
                .with("programDays", &format!("[{}]", days_list.join(", ")))
                .on(day_asked);
            if extra == "closed" {
                doc = doc.centered(
                    "specialDays",
                    r#"[{ "id": "s1", "date": "2026-01-05", "closed": true }]"#,
                );
            }
            lines.push(format!("{label} on {day_asked} {extra}: {}", brief(&doc)));
        }
    }
    check(
        "program_entries",
        &lines,
        include_str!("program_center_traps/program_entries.txt"),
    );
}

/// One way a data set can be wrong: a label, where it goes ("date", a part of the center as "center.x",
/// or a part of the data), and the JSON.
type Source = (&'static str, &'static str, String);

/// Each way a data set can be wrong that the rules refuse, and several that are only flagged, around the
/// special days, programs, program days and the center's times.
fn sources() -> Vec<Source> {
    let good_room = r#"{ "id": "r1", "name": "Room", "childCount": 8, "ageGroupIds": ["g"] }"#;
    let s = |l, k, j: &str| (l, k, j.to_string());
    vec![
        s("date", "date", r#""not a date""#),
        s("openBad", "center.openTime", r#""7am""#),
        s("closeBad", "center.closeTime", r#""25:00""#),
        s("openNull", "center.openTime", "null"),
        s("closeEmpty", "center.closeTime", r#""""#),
        s("teachersNotList", "teachers", "5"),
        s(
            "teachersNull",
            "teachers",
            r#"[{ "id": "t1", "name": "Bea" }, null]"#,
        ),
        ("roomsNull", "rooms", format!("[{good_room}, null]")),
        s("groupsNotList", "ageGroups", "5"),
        s("blocksNull", "usualBlocks", "[null]"),
        s("meetingsNull", "meetings", "[null]"),
        s("absencesNull", "absences", "[null]"),
        s("coversNull", "covers", "[null]"),
        s("overridesNull", "overrides", "[null]"),
        s("dayChangesNull", "dayChanges", "[null]"),
        s("specialDaysNotList", "center.specialDays", "5"),
        s("specialDaysText", "center.specialDays", r#""abc""#),
        s("specialDaysNull", "center.specialDays", "[null]"),
        s(
            "specialDaySkippedBad",
            "center.specialDays",
            r#"[{ "id": "s1", "date": "2026-01-05", "skippedDates": 5, "closeTime": "15:00" }]"#,
        ),
        s(
            "specialDayRoomIdsBad",
            "center.specialDays",
            r#"[{ "id": "s1", "date": "2026-01-05", "roomIds": 5, "closeTime": "15:00" }]"#,
        ),
        s(
            "specialDayHoursBad",
            "center.specialDays",
            r#"[{ "id": "s1", "date": "2026-01-05", "openTime": "x", "closeTime": "12:00" }]"#,
        ),
        s(
            "specialDayOffMarks",
            "center.specialDays",
            r#"[{ "id": "s1", "date": "2026-01-05", "openTime": "08:03" }]"#,
        ),
        s(
            "specialDayEmpty",
            "center.specialDays",
            r#"[{ "id": "s1", "date": "2026-01-05", "openTime": "12:00" }, { "id": "s2", "date": "2026-01-05", "closeTime": "11:00" }]"#,
        ),
        s(
            "specialDayUntilBad",
            "center.specialDays",
            r#"[{ "id": "s1", "date": "2026-01-05", "repeatUntil": "soon", "closeTime": "15:00" }]"#,
        ),
        s("programsNotList", "programs", "5"),
        s("programsNull", "programs", "[null]"),
        s(
            "programsDuplicate",
            "programs",
            r#"[{ "id": "p1", "name": "Club", "staffNeeded": 1 }, { "id": "p1", "name": "Other" }]"#,
        ),
        s("programDaysNotList", "programDays", "5"),
        s("programDaysNull", "programDays", "[null]"),
        s(
            "programDaySkippedBad",
            "programDays",
            r#"[{ "id": "pd1", "programId": "p1", "date": "2026-01-05", "skippedDates": 5 }]"#,
        ),
        s(
            "programDayHours",
            "programDays",
            r#"[{ "id": "pd1", "programId": "p1", "date": "2026-01-05", "start": "x", "end": "11:00" }]"#,
        ),
        s(
            "programDayUnknown",
            "programDays",
            r#"[{ "id": "pd1", "programId": "zz", "date": "2026-01-05" }]"#,
        ),
        s(
            "programDayUntilBad",
            "programDays",
            r#"[{ "id": "pd1", "programId": "p1", "date": "2026-01-05", "repeatUntil": "soon" }]"#,
        ),
        s(
            "roomGroupIdsNotList",
            "rooms",
            r#"[{ "id": "r1", "name": "Room", "childCount": 8, "ageGroupIds": 5 }]"#,
        ),
    ]
}

fn apply(doc: Doc, picks: &[&Source]) -> Doc {
    let mut doc = doc;
    for (_, key, json) in picks {
        doc = if *key == "date" {
            doc.on(json)
        } else if let Some(part) = key.strip_prefix("center.") {
            doc.centered(part, json)
        } else {
            doc.with(key, json)
        };
    }
    doc
}

/// The first line each question gives of a data set: what was thrown, or the problems found.
fn short(doc: &Doc) -> String {
    let data = doc.data();
    let date = &doc.date;
    let one = |q: &str, args: String| match run(q, &args) {
        Ok(v) if q == "planDay" => format!(
            "ok({})",
            items_of(&v.get("problems"))
                .iter()
                .map(|p| format!("{}/{}", encode(&p.get("rule")), encode(&p.get("kind"))))
                .collect::<Vec<_>>()
                .join(",")
        ),
        Ok(v) => format!("ok #{}", digest(&encode(&v))),
        Err(e) => e,
    };
    format!(
        "plan {} | hours {} | usual {} | cover {} | coverP {}",
        one("planDay", format!("[{data}, {date}]")),
        one("dayHours", format!("[{data}, {date}]")),
        one("usualDay", format!("[{data}, {date}]")),
        one(
            "coverOptions",
            format!(r#"[{data}, {date}, "r1", "08:00", "09:00"]"#)
        ),
        one(
            "coverOptions",
            format!(r#"[{data}, {date}, "p1", "10:00", "11:00"]"#)
        ),
    )
}

#[test]
fn when_two_things_are_wrong_the_first_in_order_is_the_answer() {
    let all = sources();
    let mut lines = Vec::new();
    for s in &all {
        lines.push(format!("{}: {}", s.0, short(&apply(Doc::new(), &[s]))));
    }
    for (i, a) in all.iter().enumerate() {
        for b in &all[i + 1..] {
            if a.1 == b.1 {
                continue;
            }
            lines.push(format!(
                "{} + {}: {}",
                a.0,
                b.0,
                short(&apply(Doc::new(), &[a, b]))
            ));
        }
    }
    // Three at once, among the ones close in order.
    for names in [
        ["specialDaysNull", "specialDayHoursBad", "programsNull"],
        ["specialDayHoursBad", "programsNull", "programDaysNull"],
        ["programsNull", "programDaysNull", "programDayHours"],
        ["programDaysNull", "programDayHours", "roomGroupIdsNotList"],
        ["programDayHours", "roomGroupIdsNotList", "overridesNull"],
        ["openBad", "closeBad", "date"],
        ["openBad", "teachersNull", "specialDaysNotList"],
        ["dayChangesNull", "specialDaysNotList", "programsNotList"],
        [
            "specialDaySkippedBad",
            "specialDayRoomIdsBad",
            "programDaySkippedBad",
        ],
        ["programDaySkippedBad", "programDayHours", "programDaysNull"],
    ] {
        let picks: Vec<&Source> = names
            .iter()
            .map(|n| all.iter().find(|s| s.0 == *n).unwrap())
            .collect();
        lines.push(format!(
            "{}: {}",
            names.join(" + "),
            short(&apply(Doc::new(), &picks))
        ));
    }
    check(
        "error_order",
        &lines,
        include_str!("program_center_traps/error_order.txt"),
    );
}
