//! Audit step 7 (T22): the room-out check of a time-off request (`requestChecks` with `noteRoomOut` on) reads
//! the day's usual room blocks and the other teachers' absences. These pin, against the answers the rules gave
//! before that check read the prepared day's typed blocks and absences, every odd value it can be given: the
//! request's times, the other teachers' absences (their times, dates, teacher ids, entries and the list
//! itself), ids in usual blocks, hours switched for a day, closed rooms and days and requests over several
//! days; and, the test T17's review asked for, meetings with a bad repeat, weekday, chosen dates or weeks,
//! asked through `planDay`, `dayHours` and `requestChecks`.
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

/// A value left out of its record.
const GONE: &str = "GONE";

/// A record from fields written as JSON; a field whose value is `GONE` is left out.
fn rec(fields: &[(&str, &str)]) -> String {
    let all: Vec<String> = fields
        .iter()
        .filter(|(_, v)| *v != GONE)
        .map(|(k, v)| format!("\"{k}\": {v}"))
        .collect();
    format!("{{ {} }}", all.join(", "))
}

#[derive(Clone)]
struct Doc {
    lists: Vec<(&'static str, String)>,
    center: Vec<(&'static str, String)>,
}

/// Monday to Friday, a two-week cycle, two rooms, three teachers. Bea (t1) is in room r1 from 08:00 to 12:00
/// and in r2 from 14:00 to 17:00; Al (t2) is with her in r1 from 09:00 to 11:00 and in r2 from 14:00 to
/// 16:00; Cy (t3) is in r2 all day. Al is away on 2026-01-05 from 10:00 to 10:30, and Cy all of 2026-01-06.
fn doc() -> Doc {
    let of = |all: &[(&'static str, &str)]| all.iter().map(|(k, v)| (*k, v.to_string())).collect();
    let mut blocks = Vec::new();
    for day in 1..=5 {
        let room = |id: &str, who: &str, room: &str, start: &str, end: &str| {
            rec(&[
                ("id", &format!("\"{id}{day}\"")),
                ("teacherId", &format!("\"{who}\"")),
                ("kind", "\"room\""),
                ("roomId", &format!("\"{room}\"")),
                ("weekday", &day.to_string()),
                ("start", &format!("\"{start}\"")),
                ("end", &format!("\"{end}\"")),
            ])
        };
        blocks.push(room("a", "t1", "r1", "08:00", "12:00"));
        blocks.push(room("b", "t1", "r2", "14:00", "17:00"));
        blocks.push(room("c", "t2", "r1", "09:00", "11:00"));
        blocks.push(room("d", "t2", "r2", "14:00", "16:00"));
        blocks.push(room("e", "t3", "r2", "09:00", "17:00"));
    }
    Doc {
        lists: of(&[
            (
                "teachers",
                r#"[{ "id": "t1", "name": "Bea", "role": "lead" }, { "id": "t2", "name": "Al", "role": "lead" },
                    { "id": "t3", "name": "Cy", "role": "assistant" }]"#,
            ),
            (
                "rooms",
                r#"[{ "id": "r1", "name": "Room", "childCount": 8, "ageGroupIds": ["g"] },
                    { "id": "r2", "name": "Annex", "childCount": 4, "ageGroupIds": ["g"] }]"#,
            ),
            (
                "ageGroups",
                r#"[{ "id": "g", "name": "Group", "childrenPerTeacher": 4 }]"#,
            ),
            ("usualBlocks", &format!("[{}]", blocks.join(","))),
            ("meetings", "[]"),
            (
                "absences",
                r#"[{ "id": "x1", "teacherId": "t2", "date": "2026-01-05", "start": "10:00", "end": "10:30" },
                    { "id": "x2", "teacherId": "t3", "date": "2026-01-06" }]"#,
            ),
            ("covers", "[]"),
            ("overrides", "[]"),
            ("dayChanges", "[]"),
            ("programs", "[]"),
            ("programDays", "[]"),
        ]),
        center: of(&[
            ("openTime", r#""07:00""#),
            ("closeTime", r#""18:00""#),
            ("openWeekdays", "[1, 2, 3, 4, 5]"),
            ("noteRoomOut", "true"),
            ("cycleWeeks", "2"),
            ("weekMarks", r#"[{ "date": "2026-01-05", "week": 1 }]"#),
            ("specialDays", "[]"),
        ]),
    }
}

impl Doc {
    fn with(mut self, key: &'static str, json: &str) -> Doc {
        self.lists.retain(|(k, _)| *k != key);
        if json != GONE {
            self.lists.push((key, json.to_string()));
        }
        self
    }
    fn centered(mut self, key: &'static str, json: &str) -> Doc {
        self.center.retain(|(k, _)| *k != key);
        if json != GONE {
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
        format!(
            "{{ \"center\": {{ {} }}, {} }}",
            of(&self.center),
            of(&self.lists)
        )
    }
}

/// `requestChecks` for a teacher, a range and two times, each written as JSON or `GONE`.
fn request(data: &str, who: &str, from: &str, to: &str, start: &str, end: &str) -> String {
    let req = rec(&[
        ("teacherId", who),
        ("startDate", from),
        ("endDate", to),
        ("start", start),
        ("end", end),
        ("sick", "true"),
    ]);
    kept(shown("requestChecks", &format!("[{data}, {req}, {{}}]")))
}

/// The usual blocks of every day of a week, with one block's field changed by name.
fn blocks_with(change: impl Fn(&str, usize, &str) -> Option<String>) -> String {
    let mut out = Vec::new();
    for day in 1..=5 {
        for (id, who, room, start, end) in [
            ("a", "t1", "r1", "08:00", "12:00"),
            ("c", "t2", "r1", "09:00", "11:00"),
        ] {
            let field = |name: &str, plain: String| change(id, day, name).unwrap_or(plain);
            out.push(rec(&[
                ("id", &format!("\"{id}{day}\"")),
                ("teacherId", &field("teacherId", format!("\"{who}\""))),
                ("kind", "\"room\""),
                ("roomId", &field("roomId", format!("\"{room}\""))),
                ("weekday", &day.to_string()),
                ("start", &field("start", format!("\"{start}\""))),
                ("end", &field("end", format!("\"{end}\""))),
            ]));
        }
    }
    format!("[{}]", out.join(", "))
}

/// Times as the request can hold them, and an absence.
const TIMES: [&str; 15] = [
    GONE,
    "null",
    r#""""#,
    r#""0""#,
    r#""x""#,
    r#""09:00""#,
    r#""10:00""#,
    r#""10:30""#,
    r#""11:00""#,
    r#""08:00""#,
    r#""09:03""#,
    r#"["09:00"]"#,
    "900",
    "false",
    "0",
];

#[test]
fn a_requests_times_are_read_as_they_were() {
    let data = doc().json();
    let mut lines = Vec::new();
    for start in TIMES {
        for end in TIMES {
            for (from, to) in [
                ("\"2026-01-05\"", "\"2026-01-05\""),
                ("\"2026-01-05\"", "\"2026-01-09\""),
            ] {
                lines.push(format!(
                    "{start} {end} {from} {to} | {}",
                    request(&data, "\"t1\"", from, to, start, end)
                ));
            }
        }
    }
    check(
        "request_times",
        &lines,
        include_str!("request_traps/request_times.txt"),
    );
}

#[test]
fn other_teachers_absences_are_read_as_they_were() {
    let mut lines = Vec::new();
    let ask_with = |label: String, absences: &str, lines: &mut Vec<String>| {
        let data = doc().with("absences", absences).json();
        for (from, to, start, end) in [
            ("\"2026-01-05\"", "\"2026-01-06\"", GONE, GONE),
            (
                "\"2026-01-05\"",
                "\"2026-01-05\"",
                r#""10:15""#,
                r#""10:45""#,
            ),
            (
                "\"2026-01-05\"",
                "\"2026-01-05\"",
                r#""10:30""#,
                r#""12:00""#,
            ),
        ] {
            lines.push(format!(
                "{label} | {from} {to} {start} {end} | {}",
                request(&data, "\"t1\"", from, to, start, end)
            ));
        }
    };
    // Every pair of times in an absence of Al's.
    for start in TIMES {
        for end in TIMES {
            let one = rec(&[
                ("id", "\"x\""),
                ("teacherId", "\"t2\""),
                ("date", "\"2026-01-05\""),
                ("start", start),
                ("end", end),
            ]);
            ask_with(
                format!("times {start} {end}"),
                &format!("[{one}]"),
                &mut lines,
            );
        }
    }
    // Odd dates and teacher ids, alone and beside Al's usual absence.
    let odd = [
        GONE,
        "null",
        "0",
        r#""0""#,
        r#""""#,
        r#""x""#,
        r#""t2""#,
        r#"["t2"]"#,
        "2",
        "true",
        r#""2026-01-05""#,
        r#"["2026-01-05"]"#,
        r#""2026-01-06""#,
        r#""2026-1-5""#,
        "20260105",
    ];
    for teacher in odd {
        for date in odd {
            let one = rec(&[
                ("id", "\"x\""),
                ("teacherId", teacher),
                ("date", date),
                ("start", r#""10:00""#),
                ("end", r#""10:30""#),
            ]);
            ask_with(
                format!("who {teacher} date {date}"),
                &format!("[{one}]"),
                &mut lines,
            );
        }
    }
    // Entries that aren't records, and lists that aren't lists.
    let good = rec(&[
        ("id", "\"x\""),
        ("teacherId", "\"t2\""),
        ("date", "\"2026-01-05\""),
        ("start", r#""10:00""#),
        ("end", r#""10:30""#),
    ]);
    for entry in [
        "null",
        "0",
        r#""x""#,
        "[]",
        "true",
        "false",
        "{}",
        r#"[{"teacherId": "t2"}]"#,
        "5",
    ] {
        ask_with(
            format!("entry {entry} first"),
            &format!("[{entry}, {good}]"),
            &mut lines,
        );
        ask_with(
            format!("entry {entry} last"),
            &format!("[{good}, {entry}]"),
            &mut lines,
        );
        ask_with(
            format!("entry {entry} alone"),
            &format!("[{entry}]"),
            &mut lines,
        );
    }
    for list in [
        "null",
        "5",
        r#""x""#,
        "{}",
        "true",
        "false",
        "0",
        r#""""#,
        "[]",
        r#"{"0": {}}"#,
    ] {
        ask_with(format!("list {list}"), list, &mut lines);
    }
    // Several absences: the other's, my own, a whole day beside a timed one, two of one teacher.
    let mine = rec(&[
        ("id", "\"m\""),
        ("teacherId", "\"t1\""),
        ("date", "\"2026-01-05\""),
    ]);
    let whole = rec(&[
        ("id", "\"w\""),
        ("teacherId", "\"t2\""),
        ("date", "\"2026-01-05\""),
    ]);
    let later = rec(&[
        ("id", "\"l\""),
        ("teacherId", "\"t2\""),
        ("date", "\"2026-01-05\""),
        ("start", r#""11:00""#),
        ("end", r#""12:00""#),
    ]);
    for (label, list) in [
        ("mine", format!("[{mine}]")),
        ("mine and Al's", format!("[{mine}, {good}]")),
        ("whole day", format!("[{whole}]")),
        ("whole day and timed", format!("[{good}, {whole}]")),
        ("two timed", format!("[{good}, {later}]")),
        ("twice", format!("[{good}, {good}]")),
    ] {
        ask_with(format!("several {label}"), &list, &mut lines);
    }
    check(
        "absences",
        &lines,
        include_str!("request_traps/absences.txt"),
    );
}

/// A doc whose usual blocks of Bea (a) and Al (c) have one field changed on every day.
fn with_blocks(change: impl Fn(&str, usize, &str) -> Option<String>) -> Doc {
    doc().with("usualBlocks", &blocks_with(change))
}

#[test]
fn ids_in_usual_blocks_and_absences_are_read_as_they_were() {
    let ids = [
        GONE,
        "null",
        "0",
        r#""0""#,
        r#""""#,
        "1",
        r#""1""#,
        "2",
        r#""r1""#,
        r#""t1""#,
        r#""t2""#,
        "false",
        r#"["r1"]"#,
    ];
    let mut lines = Vec::new();
    let mut ask_with = |label: String, d: Doc, who: &str| {
        let data = d.json();
        for (from, to) in [
            ("\"2026-01-05\"", "\"2026-01-05\""),
            ("\"2026-01-05\"", "\"2026-01-09\""),
        ] {
            lines.push(format!(
                "{label} | {from} {to} | {}",
                request(&data, who, from, to, GONE, GONE)
            ));
        }
    };
    // One field of one of the two teachers' blocks, on every day.
    for (field, which) in [
        ("roomId", "a"),
        ("roomId", "c"),
        ("teacherId", "a"),
        ("teacherId", "c"),
    ] {
        for id in ids {
            let d = with_blocks(|b, _, f| (b == which && f == field).then(|| id.to_string()));
            ask_with(format!("{which}.{field} {id}"), d.clone(), "\"t1\"");
            ask_with(format!("{which}.{field} {id} as the teacher asked"), d, id);
        }
    }
    // Pairs: both rooms odd (1 beside "1", null beside null, missing beside missing), and Al's block's
    // teacher against his absence's.
    for room_a in ids {
        for room_c in ids {
            let d = with_blocks(|b, _, f| match (b, f) {
                ("a", "roomId") => Some(room_a.to_string()),
                ("c", "roomId") => Some(room_c.to_string()),
                _ => None,
            });
            ask_with(format!("rooms {room_a} {room_c}"), d, "\"t1\"");
        }
    }
    for block_teacher in ids {
        for absent in ids {
            let one = rec(&[
                ("id", "\"x\""),
                ("teacherId", absent),
                ("date", "\"2026-01-05\""),
            ]);
            let d = with_blocks(|b, _, f| {
                (b == "c" && f == "teacherId").then(|| block_teacher.to_string())
            })
            .with("absences", &format!("[{one}]"));
            ask_with(format!("al {block_teacher} absent {absent}"), d, "\"t1\"");
        }
    }
    // The teacher asked for: odd, and with blocks that carry the same odd id.
    for who in ids {
        ask_with(format!("asked {who}"), doc(), who);
        let d = with_blocks(|b, _, f| (b == "a" && f == "teacherId").then(|| who.to_string()));
        ask_with(format!("asked {who} of a block with it"), d, who);
    }
    // A block whose times are odd, in the first teacher's and the other's.
    for time in TIMES {
        for field in ["start", "end"] {
            for which in ["a", "c"] {
                let d = with_blocks(|b, _, f| (b == which && f == field).then(|| time.to_string()));
                ask_with(format!("{which}.{field} {time}"), d, "\"t1\"");
            }
        }
    }
    check("ids", &lines, include_str!("request_traps/ids.txt"));
}

/// Ways for the days to differ: hours switched, rooms and days closed, cycles, covers, and teachers gone.
fn days() -> Vec<(&'static str, Doc)> {
    let change = |who: &str, kind: &str, date: &str, us: &str, ue: &str, s: &str, e: &str| {
        rec(&[
            ("id", &format!("\"k{who}{kind}{date}\"")),
            ("teacherId", &format!("\"{who}\"")),
            ("kind", &format!("\"{kind}\"")),
            ("date", &format!("\"{date}\"")),
            ("usualStart", &format!("\"{us}\"")),
            ("usualEnd", &format!("\"{ue}\"")),
            ("start", &format!("\"{s}\"")),
            ("end", &format!("\"{e}\"")),
        ])
    };
    let special = |fields: &[(&str, &str)]| format!("[{}]", rec(fields));
    vec![
        ("as it is", doc()),
        (
            "Al's hours moved out of the room on the 5th",
            doc().with(
                "dayChanges",
                &format!(
                    "[{}]",
                    change("t2", "hours", "2026-01-05", "09:00", "11:00", "12:00", "14:00")
                ),
            ),
        ),
        (
            "Al's hours moved but still in the room on the 5th",
            doc().with(
                "dayChanges",
                &format!(
                    "[{}]",
                    change("t2", "hours", "2026-01-05", "09:00", "11:00", "10:00", "10:30")
                ),
            ),
        ),
        (
            "Bea's hours moved on the 5th and the 6th",
            doc().with(
                "dayChanges",
                &format!(
                    "[{}, {}]",
                    change("t1", "hours", "2026-01-05", "08:00", "12:00", "13:00", "15:00"),
                    change("t1", "hours", "2026-01-06", "08:00", "12:00", "10:00", "10:15")
                ),
            ),
        ),
        (
            "a break moved",
            doc().with(
                "dayChanges",
                &format!(
                    "[{}]",
                    change("t2", "break", "2026-01-05", "10:00", "10:30", "09:00", "09:30")
                ),
            ),
        ),
        (
            "new hours for Al",
            doc().with(
                "dayChanges",
                &format!(
                    "[{}]",
                    rec(&[
                        ("id", "\"n\""),
                        ("teacherId", "\"t2\""),
                        ("kind", "\"hours\""),
                        ("date", "\"2026-01-05\""),
                        ("start", "\"10:00\""),
                        ("end", "\"13:00\""),
                        ("roomId", "\"r1\""),
                    ])
                ),
            ),
        ),
        (
            "a room inactive",
            doc().with(
                "rooms",
                r#"[{ "id": "r1", "name": "Room", "active": false, "childCount": 8, "ageGroupIds": ["g"] },
                    { "id": "r2", "name": "Annex", "childCount": 4, "ageGroupIds": ["g"] }]"#,
            ),
        ),
        (
            "a room with its own hours",
            doc().with(
                "rooms",
                r#"[{ "id": "r1", "name": "Room", "openTime": "10:00", "closeTime": "10:15", "childCount": 8, "ageGroupIds": ["g"] },
                    { "id": "r2", "name": "Annex", "childCount": 4, "ageGroupIds": ["g"] }]"#,
            ),
        ),
        (
            "a room opening late",
            doc().with(
                "rooms",
                r#"[{ "id": "r1", "name": "Room", "openTime": "10:30", "childCount": 8, "ageGroupIds": ["g"] },
                    { "id": "r2", "name": "Annex", "childCount": 4, "ageGroupIds": ["g"] }]"#,
            ),
        ),
        (
            "a room closed on the 5th",
            doc().centered(
                "specialDays",
                &special(&[("id", "\"s\""), ("date", "\"2026-01-05\""), ("closed", "true"), ("roomIds", r#"["r1"]"#)]),
            ),
        ),
        (
            "every room closed on the 6th",
            doc().centered(
                "specialDays",
                &special(&[("id", "\"s\""), ("date", "\"2026-01-06\""), ("closed", "true")]),
            ),
        ),
        (
            "the 5th closed",
            doc().centered(
                "specialDays",
                &special(&[("id", "\"s\""), ("date", "\"2026-01-05\""), ("closed", "true")]),
            ),
        ),
        (
            "the 5th opens at 10:15",
            doc().centered(
                "specialDays",
                &special(&[("id", "\"s\""), ("date", "\"2026-01-05\""), ("openTime", "\"10:15\"")]),
            ),
        ),
        (
            "the 5th closes at 10:15",
            doc().centered(
                "specialDays",
                &special(&[("id", "\"s\""), ("date", "\"2026-01-05\""), ("closeTime", "\"10:15\"")]),
            ),
        ),
        (
            "the 5th no new time off",
            doc().centered(
                "specialDays",
                &special(&[("id", "\"s\""), ("date", "\"2026-01-05\""), ("noNewTimeOff", "true")]),
            ),
        ),
        (
            "a special day repeating",
            doc().centered(
                "specialDays",
                &special(&[("id", "\"s\""), ("date", "\"2026-01-05\""), ("repeatUntil", "\"2026-01-20\""), ("closed", "true"), ("roomIds", r#"["r1"]"#)]),
            ),
        ),
        (
            "Wednesdays and Fridays only",
            doc().centered("openWeekdays", "[3, 5]"),
        ),
        (
            "open on weekends",
            doc().centered("openWeekdays", "[1, 2, 3, 4, 5, 6, 7]"),
        ),
        ("no cycle", doc().centered("cycleWeeks", "1")),
        (
            "Al in the room in week 2 only",
            doc().with("usualBlocks", &blocks_with_weeks("c", "[2]")),
        ),
        (
            "Al in the room in week 1 only",
            doc().with("usualBlocks", &blocks_with_weeks("c", "[1]")),
        ),
        (
            "Bea in the room in week 2 only",
            doc().with("usualBlocks", &blocks_with_weeks("a", "[2]")),
        ),
        (
            "Al inactive from the 6th",
            doc().with(
                "teachers",
                r#"[{ "id": "t1", "name": "Bea", "role": "lead" }, { "id": "t2", "name": "Al", "role": "lead", "inactiveFrom": "2026-01-06" },
                    { "id": "t3", "name": "Cy", "role": "assistant" }]"#,
            ),
        ),
        (
            "Al inactive",
            doc().with(
                "teachers",
                r#"[{ "id": "t1", "name": "Bea", "role": "lead" }, { "id": "t2", "name": "Al", "role": "lead", "active": false },
                    { "id": "t3", "name": "Cy", "role": "assistant" }]"#,
            ),
        ),
        (
            "Bea inactive",
            doc().with(
                "teachers",
                r#"[{ "id": "t1", "name": "Bea", "role": "lead", "active": false }, { "id": "t2", "name": "Al", "role": "lead" },
                    { "id": "t3", "name": "Cy", "role": "assistant" }]"#,
            ),
        ),
        (
            "Al away on several days",
            doc().with(
                "absences",
                r#"[{ "id": "x1", "teacherId": "t2", "date": "2026-01-05", "start": "10:00", "end": "10:30" },
                    { "id": "x2", "teacherId": "t2", "date": "2026-01-07" },
                    { "id": "x3", "teacherId": "t2", "date": "2026-01-08", "start": "12:00", "end": "13:00" },
                    { "id": "x4", "teacherId": "t2", "date": "2026-01-09", "start": "10:30", "end": "11:00" }]"#,
            ),
        ),
        (
            "Al away on every day for two weeks",
            doc().with(
                "absences",
                &format!(
                    "[{}]",
                    (5..=16)
                        .map(|d| rec(&[
                            ("id", &format!("\"x{d}\"")),
                            ("teacherId", "\"t2\""),
                            ("date", &format!("\"2026-01-{d:02}\"")),
                        ]))
                        .collect::<Vec<_>>()
                        .join(", ")
                ),
            ),
        ),
        (
            "a cover for Al",
            doc().with(
                "covers",
                &format!(
                    "[{}]",
                    rec(&[
                        ("id", "\"v\""),
                        ("teacherId", "\"t3\""),
                        ("roomId", "\"r1\""),
                        ("date", "\"2026-01-05\""),
                        ("start", "\"10:00\""),
                        ("end", "\"10:30\""),
                        ("standsInFor", "\"t2\""),
                    ])
                ),
            ),
        ),
        (
            "a cover for Bea",
            doc().with(
                "covers",
                &format!(
                    "[{}]",
                    rec(&[
                        ("id", "\"v\""),
                        ("teacherId", "\"t1\""),
                        ("roomId", "\"r2\""),
                        ("date", "\"2026-01-05\""),
                        ("start", "\"09:00\""),
                        ("end", "\"10:00\""),
                    ])
                ),
            ),
        ),
        (
            "an override",
            doc().with(
                "overrides",
                &format!(
                    "[{}]",
                    rec(&[
                        ("id", "\"o\""),
                        ("roomId", "\"r1\""),
                        ("date", "\"2026-01-05\""),
                        ("start", "\"10:00\""),
                        ("end", "\"10:30\""),
                    ])
                ),
            ),
        ),
        (
            "Al also in r1 in a second block",
            doc().with(
                "usualBlocks",
                &format!(
                    "[{}, {}]",
                    blocks_with(|_, _, _| None).trim_matches(['[', ']']),
                    rec(&[
                        ("id", "\"z\""),
                        ("teacherId", "\"t2\""),
                        ("kind", "\"room\""),
                        ("roomId", "\"r1\""),
                        ("weekday", "1"),
                        ("start", "\"08:00\""),
                        ("end", "\"09:00\""),
                    ])
                ),
            ),
        ),
        (
            "Al a break and on shift in the same hours",
            doc().with(
                "usualBlocks",
                &format!(
                    "[{}, {}, {}]",
                    blocks_with(|_, _, _| None).trim_matches(['[', ']']),
                    rec(&[
                        ("id", "\"z\""),
                        ("teacherId", "\"t2\""),
                        ("kind", "\"break\""),
                        ("weekday", "1"),
                        ("start", "\"10:00\""),
                        ("end", "\"10:30\""),
                    ]),
                    rec(&[
                        ("id", "\"y\""),
                        ("teacherId", "\"t2\""),
                        ("kind", "\"onShift\""),
                        ("weekday", "1"),
                        ("start", "\"08:00\""),
                        ("end", "\"17:00\""),
                    ])
                ),
            ),
        ),
        (
            "blocks effective from and until",
            doc().with(
                "usualBlocks",
                &blocks_with_fields("c", &[("effectiveFrom", "\"2026-01-06\"")]),
            ),
        ),
        (
            "blocks effective until",
            doc().with(
                "usualBlocks",
                &blocks_with_fields("a", &[("effectiveUntil", "\"2026-01-05\"")]),
            ),
        ),
        (
            "Al's blocks on chosen dates",
            doc().with(
                "usualBlocks",
                &blocks_with_fields(
                    "c",
                    &[("repeats", "\"dates\""), ("dates", r#"["2026-01-05", "2026-01-08"]"#)],
                ),
            ),
        ),
        (
            "no noteRoomOut",
            doc().centered("noteRoomOut", GONE),
        ),
        (
            "noteRoomOut false",
            doc().centered("noteRoomOut", "false"),
        ),
        (
            "noteRoomOut true as text",
            doc().centered("noteRoomOut", r#""true""#),
        ),
        (
            "notice asked for",
            doc().centered("noticeHours", "24"),
        ),
    ]
}

/// Every weekday's blocks of the two teachers, with a field added to one teacher's.
fn blocks_with_fields(which: &str, extra: &[(&str, &str)]) -> String {
    let mut out = Vec::new();
    for day in 1..=5 {
        for (id, who, room, start, end) in [
            ("a", "t1", "r1", "08:00", "12:00"),
            ("c", "t2", "r1", "09:00", "11:00"),
        ] {
            let mut fields = vec![
                ("id".to_string(), format!("\"{id}{day}\"")),
                ("teacherId".to_string(), format!("\"{who}\"")),
                ("kind".to_string(), "\"room\"".to_string()),
                ("roomId".to_string(), format!("\"{room}\"")),
                ("weekday".to_string(), day.to_string()),
                ("start".to_string(), format!("\"{start}\"")),
                ("end".to_string(), format!("\"{end}\"")),
            ];
            if id == which {
                for (k, v) in extra {
                    fields.retain(|(name, _)| name != k);
                    fields.push((k.to_string(), v.to_string()));
                }
            }
            let all: Vec<String> = fields
                .iter()
                .map(|(k, v)| format!("\"{k}\": {v}"))
                .collect();
            out.push(format!("{{ {} }}", all.join(", ")));
        }
    }
    format!("[{}]", out.join(", "))
}

fn blocks_with_weeks(which: &str, weeks: &str) -> String {
    blocks_with_fields(which, &[("weeks", weeks)])
}

#[test]
fn days_that_differ_are_read_as_they_were() {
    let ranges = [
        ("\"2026-01-05\"", "\"2026-01-05\""),
        ("\"2026-01-05\"", "\"2026-01-06\""),
        ("\"2026-01-05\"", "\"2026-01-09\""),
        ("\"2026-01-03\"", "\"2026-01-04\""),
        ("\"2026-01-09\"", "\"2026-01-13\""),
        ("\"2026-01-12\"", "\"2026-01-16\""),
        ("\"2026-01-05\"", "\"2026-03-10\""),
        ("\"2026-01-09\"", "\"2026-01-05\""),
        ("\"2026-01-05\"", GONE),
        ("\"2026-01-05\"", "\"x\""),
        ("\"x\"", "\"2026-01-05\""),
    ];
    let times = [
        (GONE, GONE),
        (r#""10:00""#, r#""10:30""#),
        (r#""10:15""#, r#""10:20""#),
        (r#""08:00""#, r#""09:00""#),
        (r#""12:00""#, r#""16:00""#),
        (r#""15:00""#, r#""15:30""#),
    ];
    let mut lines = Vec::new();
    for (label, d) in days() {
        let data = d.json();
        for who in ["\"t1\"", "\"t2\"", "\"t3\""] {
            for (from, to) in ranges {
                for (start, end) in times {
                    if who != "\"t1\"" && (start != GONE && start != r#""10:00""#) {
                        continue;
                    }
                    lines.push(format!(
                        "{label} | {who} {from} {to} {start} {end} | {}",
                        request(&data, who, from, to, start, end)
                    ));
                }
            }
        }
        // The same days asked through the day's own questions.
        for date in ["\"2026-01-05\"", "\"2026-01-06\"", "\"2026-01-12\""] {
            lines.push(format!(
                "{label} | usualRoomBlocks {date} | {}",
                kept(shown("usualRoomBlocks", &format!("[{data}, {date}]")))
            ));
        }
    }
    check("days", &lines, include_str!("request_traps/days.txt"));
}

/// A meeting of Bea's on Mondays from 09:00 to 10:00, with fields set by name.
fn meeting(fields: &[(&str, &str)]) -> String {
    let mut all = vec![
        ("id", "\"m\""),
        ("teacherId", "\"t1\""),
        ("weekday", "1"),
        ("start", "\"09:00\""),
        ("end", "\"10:00\""),
    ];
    for (k, v) in fields {
        all.retain(|(name, _)| name != k);
        all.push((k, v));
    }
    rec(&all)
}

/// The three questions, over two dates in different weeks and a week, for a data set.
fn meeting_lines(label: &str, meetings: &str) -> Vec<String> {
    let data = doc().with("meetings", meetings).json();
    let mut out = Vec::new();
    for date in ["\"2026-01-05\"", "\"2026-01-06\"", "\"2026-01-12\""] {
        out.push(format!(
            "{label} | planDay {date} | {}",
            kept(shown("planDay", &format!("[{data}, {date}]")))
        ));
        out.push(format!(
            "{label} | dayHours {date} | {}",
            kept(shown("dayHours", &format!("[{data}, {date}]")))
        ));
    }
    for (from, to) in [
        ("\"2026-01-05\"", "\"2026-01-09\""),
        ("\"2026-01-12\"", "\"2026-01-12\""),
    ] {
        for who in ["\"t1\"", "\"t2\""] {
            out.push(format!(
                "{label} | requestChecks {who} {from} {to} | {}",
                request(&data, who, from, to, GONE, GONE)
            ));
        }
    }
    out
}

#[test]
fn meetings_with_a_bad_repeat_weekday_dates_or_weeks_are_read_as_they_were() {
    let repeats = [
        GONE,
        "null",
        r#""""#,
        r#""weekly""#,
        r#""dates""#,
        r#""every2""#,
        r#""every3""#,
        r#""x""#,
        "5",
        "true",
        r#"["dates"]"#,
    ];
    let weekdays = [
        GONE, "null", "0", "1", "3", "7", "8", "-1", "1.5", r#""1""#, r#"" 1 ""#, r#""1.0""#,
        r#""x""#, "true", r#"["1"]"#,
    ];
    let dates = [
        GONE,
        "null",
        "[]",
        r#"["2026-01-05"]"#,
        r#"["2026-01-12", "2026-01-06"]"#,
        r#""2026-01-05, 2026-01-12""#,
        r#""2026-01-05;2026-01-06""#,
        r#""2026-01-05""#,
        r#"["x"]"#,
        r#"["2026-01-05", null]"#,
        r#"[["2026-01-05"]]"#,
        r#"["2026-1-5"]"#,
        "5",
        r#""""#,
    ];
    let weeks = [
        GONE,
        "null",
        "[]",
        "[1]",
        "[2]",
        "[1, 2]",
        "[3]",
        "[0]",
        "[1.5]",
        r#"["1"]"#,
        r#""1""#,
        r#""2""#,
        r#""1;2""#,
        r#""1, 2""#,
        r#""x""#,
        r#"["x"]"#,
        "[null]",
        r#""1.0""#,
        "5",
        "true",
    ];
    let mut lines = Vec::new();
    lines.extend(meeting_lines("none", "[]"));
    lines.extend(meeting_lines("as it is", &format!("[{}]", meeting(&[]))));
    for repeat in repeats {
        for weekday in weekdays {
            lines.extend(meeting_lines(
                &format!("repeats {repeat} weekday {weekday}"),
                &format!(
                    "[{}]",
                    meeting(&[("repeats", repeat), ("weekday", weekday)])
                ),
            ));
        }
    }
    for repeat in repeats {
        for d in dates {
            lines.extend(meeting_lines(
                &format!("repeats {repeat} dates {d}"),
                &format!("[{}]", meeting(&[("repeats", repeat), ("dates", d)])),
            ));
        }
    }
    for repeat in repeats {
        for w in weeks {
            lines.extend(meeting_lines(
                &format!("repeats {repeat} weeks {w}"),
                &format!("[{}]", meeting(&[("repeats", repeat), ("weeks", w)])),
            ));
        }
    }
    for w in weeks {
        for weekday in ["1", "2", GONE] {
            lines.extend(meeting_lines(
                &format!("weekly weeks {w} weekday {weekday}"),
                &format!("[{}]", meeting(&[("weeks", w), ("weekday", weekday)])),
            ));
        }
    }
    for d in dates {
        for weekday in weekdays {
            lines.extend(meeting_lines(
                &format!("dates {d} weekday {weekday}"),
                &format!(
                    "[{}]",
                    meeting(&[
                        ("repeats", r#""dates""#),
                        ("dates", d),
                        ("weekday", weekday)
                    ])
                ),
            ));
        }
    }
    // Effective dates, times and ids.
    let from_until = [
        GONE,
        "null",
        r#""""#,
        r#""2026-01-05""#,
        r#""2026-01-06""#,
        r#""2026-01-12""#,
        r#""x""#,
        r#"["2026-01-05"]"#,
        "5",
    ];
    for from in from_until {
        for until in from_until {
            lines.extend(meeting_lines(
                &format!("from {from} until {until}"),
                &format!(
                    "[{}]",
                    meeting(&[("effectiveFrom", from), ("effectiveUntil", until)])
                ),
            ));
        }
    }
    for start in TIMES {
        for end in TIMES {
            lines.extend(meeting_lines(
                &format!("times {start} {end}"),
                &format!("[{}]", meeting(&[("start", start), ("end", end)])),
            ));
        }
    }
    for teacher in [GONE, "null", "0", r#""t9""#, r#""t2""#, r#""t3""#, "1"] {
        for id in [GONE, "null", r#""m""#, "1"] {
            lines.extend(meeting_lines(
                &format!("teacher {teacher} id {id}"),
                &format!("[{}]", meeting(&[("teacherId", teacher), ("id", id)])),
            ));
        }
    }
    // Several meetings, entries that aren't records, and a list that isn't one.
    let bad = meeting(&[("repeats", r#""every2""#)]);
    let good = meeting(&[]);
    let other = meeting(&[("teacherId", r#""t2""#), ("weekday", "2")]);
    for (label, list) in [
        ("good and bad", format!("[{good}, {bad}]")),
        ("bad and good", format!("[{bad}, {good}]")),
        ("two of one id", format!("[{good}, {good}]")),
        ("two teachers", format!("[{good}, {other}]")),
        ("null", "[null]".to_string()),
        ("zero", "[0]".to_string()),
        ("text", r#"["x"]"#.to_string()),
        ("a list", "[[]]".to_string()),
        ("true", "[true]".to_string()),
        ("null beside good", format!("[null, {good}]")),
        ("not a list", "5".to_string()),
        ("text not a list", r#""x""#.to_string()),
        ("a record", "{}".to_string()),
        ("null list", "null".to_string()),
    ] {
        lines.extend(meeting_lines(label, &list));
    }
    check(
        "meetings",
        &lines,
        include_str!("request_traps/meetings.txt"),
    );
}
