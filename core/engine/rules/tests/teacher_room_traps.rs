//! Audit step 5, first half (T19): teachers, rooms and age groups are read once into typed records.
//! These pin, against the answers the rules gave before that change, where a typed reading could quietly
//! differ: every odd value of each field the planner reads of a teacher, room or age group (missing, null,
//! "", 0, "0", false, true, lists, numbers as text, whitespace), odd records among the lists, a room's
//! `ageGroupIds` that isn't a list (thrown only for an active room, on a day that isn't programs-only, and
//! after every error `prepare` can throw), and the order errors come in when two sources are wrong.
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

/// A center Monday 07:00 to 18:00. Room r1 (8 children, needs 2 of the age group g at 4 each) has t1
/// and t3 in it 08:00 to 12:00 and t2 09:00 to 11:00. Each part can be replaced as JSON text.
#[derive(Clone)]
struct Doc {
    fields: Vec<(String, String)>,
    date: String,
}

impl Doc {
    fn new() -> Doc {
        let f = |k: &str, v: &str| (k.to_string(), v.to_string());
        Doc {
            fields: vec![
                f("center", r#"{ "openTime": "07:00", "closeTime": "18:00" }"#),
                f(
                    "rooms",
                    r#"[{ "id": "r1", "name": "Room", "childCount": 8, "ageGroupIds": ["g"] }]"#,
                ),
                f(
                    "ageGroups",
                    r#"[{ "id": "g", "name": "Group", "childrenPerTeacher": 4, "napChildrenPerTeacher": 8 }]"#,
                ),
                f("teachers", &teachers(&t2_with("", ""))),
                f(
                    "usualBlocks",
                    r#"[
                    { "id": "b1", "teacherId": "t1", "kind": "room", "roomId": "r1", "weekday": 1, "start": "08:00", "end": "12:00" },
                    { "id": "b2", "teacherId": "t2", "kind": "room", "roomId": "r1", "weekday": 1, "start": "09:00", "end": "11:00" },
                    { "id": "b3", "teacherId": "t3", "kind": "room", "roomId": "r1", "weekday": 1, "start": "08:00", "end": "12:00" }]"#,
                ),
            ],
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
    /// The date asked, as JSON text.
    fn on(mut self, date: &str) -> Doc {
        self.date = date.to_string();
        self
    }
    fn without(mut self, key: &str) -> Doc {
        self.fields.retain(|(k, _)| k != key);
        self
    }
    fn data(&self) -> String {
        let fields: Vec<String> = self
            .fields
            .iter()
            .map(|(k, v)| format!("\"{k}\": {v}"))
            .collect();
        format!("{{ {} }}", fields.join(", "))
    }
}

/// t2's record (id "t2", name "Al", role "lead") with one of those fields set to an odd value, or left
/// out when the value is empty text.
fn t2_with(field: &str, value: &str) -> String {
    let mut fields: Vec<String> = [
        ("id", r#""t2""#),
        ("name", r#""Al""#),
        ("role", r#""lead""#),
    ]
    .iter()
    .filter(|(k, _)| *k != field)
    .map(|(k, v)| format!("\"{k}\": {v}"))
    .collect();
    if !value.is_empty() {
        fields.push(format!("\"{field}\": {value}"));
    }
    format!("{{ {} }}", fields.join(", "))
}

fn teachers(t2: &str) -> String {
    format!(
        r#"[{{ "id": "t1", "name": "Bea", "role": "lead" }}, {t2}, {{ "id": "t3", "name": "Cy", "role": "assistant" }}]"#
    )
}

/// What the rules say of a day, in several questions: the plan's problems, who is where, the rooms'
/// needs, who could cover, who could go in, who could stand in, the day's hours and the usual day.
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
            format!(
                "plan #{} problems {} homes {} rooms #{}",
                digest(&encode(&plan)),
                encode(&plan.get("problems")),
                homes.join(","),
                digest(&encode(&plan.get("rooms")))
            )
        }
        Err(e) => format!("plan {e}"),
    });
    out.push(
        match run(
            "coverOptions",
            &format!(r#"[{data}, {date}, "r1", "08:00", "09:00"]"#),
        ) {
            Ok(o) => {
                let names: Vec<String> = items_of(&o)
                    .iter()
                    .map(|x| format!("{}={}", encode(&x.get("teacherId")), encode(&x.get("name"))))
                    .collect();
                format!("cover #{} {}", digest(&encode(&o)), names.join(","))
            }
            Err(e) => format!("cover {e}"),
        },
    );
    out.push(
        match run(
            "couldGoIn",
            &format!(r#"[{data}, {date}, "r1", "08:00", "09:00"]"#),
        ) {
            Ok(o) => {
                let names: Vec<String> = items_of(&o)
                    .iter()
                    .map(|x| {
                        format!(
                            "{}={}/{}/{}/{}",
                            encode(&x.get("teacherId")),
                            encode(&x.get("name")),
                            encode(&x.get("role")),
                            encode(&x.get("group")),
                            encode(&x.get("can"))
                        )
                    })
                    .collect();
                format!("go #{} {}", digest(&encode(&o)), names.join(","))
            }
            Err(e) => format!("go {e}"),
        },
    );
    out.push(
        match run("standInOptions", &format!(r#"[{data}, {date}, "t1"]"#)) {
            Ok(o) => {
                let names: Vec<String> = items_of(&o.get("options"))
                    .iter()
                    .map(|x| {
                        format!(
                            "{}={}/{}",
                            encode(&x.get("teacherId")),
                            encode(&x.get("name")),
                            encode(&x.get("role"))
                        )
                    })
                    .collect();
                format!("stand #{} {}", digest(&encode(&o)), names.join(","))
            }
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
            &format!(r#"[{data}, ["t1", "t2", "t3"], {date}]"#)
        )
    ));
    out.join(" | ")
}

/// Only the plan, for the tests that vary a great many records.
fn plan_line(doc: &Doc) -> String {
    let data = doc.data();
    match run("planDay", &format!("[{data}, {}]", doc.date)) {
        Ok(plan) => format!(
            "plan #{} problems {} rooms #{}",
            digest(&encode(&plan)),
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

#[test]
fn a_teachers_fields_in_every_odd_shape() {
    let mut lines = Vec::new();
    for field in ["name", "role", "active", "inactiveFrom"] {
        for (label, v) in ODD {
            let doc = Doc::new().with("teachers", &teachers(&t2_with(field, v)));
            lines.push(format!("t2 {field}={label}: {}", brief(&doc)));
        }
    }
    check(
        "teacher_fields",
        &lines,
        include_str!("teacher_room_traps/teacher_fields.txt"),
    );
}

#[test]
fn a_teachers_names_in_the_order_people_read_them() {
    let names = [
        r#""Al""#,
        r#""al""#,
        r#""AL""#,
        r#"" Al""#,
        r#""Al ""#,
        r#""10""#,
        r#""2""#,
        r#""Zed""#,
        r#""Bea""#,
        r#""Cy""#,
        r#""é""#,
        r#""""#,
        "null",
        "7",
        "true",
        r#"["Al"]"#,
        r#""al 2""#,
        r#""al 10""#,
    ];
    let mut lines = Vec::new();
    for n in names {
        let doc = Doc::new().with("teachers", &teachers(&t2_with("name", n)));
        lines.push(format!("name={n}: {}", brief(&doc)));
    }
    // Two the same text: broken by id.
    let doc = Doc::new().with(
        "teachers",
        r#"[{ "id": "t1", "name": "Al" }, { "id": "t2", "name": "al" }, { "id": 10, "name": "AL" }, { "id": "t3", "name": "Al" }]"#,
    );
    lines.push(format!("same: {}", brief(&doc)));
    check(
        "teacher_names",
        &lines,
        include_str!("teacher_room_traps/teacher_names.txt"),
    );
}

#[test]
fn a_teachers_inactive_from_against_the_day() {
    let froms = [
        r#""2026-01-04""#,
        r#""2026-01-05""#,
        r#""2026-01-06""#,
        r#""2026-1-5""#,
        r#""2026-01-05 ""#,
        r#"["2026-01-05"]"#,
        r#"["2026-01-04"]"#,
        "20260105",
        r#""2026-02-30""#,
        r#""not a date""#,
    ];
    let mut lines = Vec::new();
    for from in froms {
        for active in ["", "true", "false"] {
            let mut t =
                format!(r#"{{ "id": "t2", "name": "Al", "role": "lead", "inactiveFrom": {from}"#);
            if !active.is_empty() {
                t.push_str(&format!(r#", "active": {active}"#));
            }
            t.push_str(" }");
            let doc = Doc::new().with("teachers", &teachers(&t));
            lines.push(format!("from={from} active={active}: {}", brief(&doc)));
            // The same, planned on a day before and a day after (the date is the rules' only clock).
            for other in [r#""2026-01-04""#, r#""2026-01-06""#, r#""2026-01-12""#] {
                lines.push(format!(
                    "from={from} active={active} on {other}: {}",
                    brief(&doc.clone().on(other))
                ));
            }
        }
    }
    // The question and the list as of a day.
    let call = |q: &str, args: &[&str]| shown(q, &format!("[{}]", args.join(", ")));
    for t in [
        "{}",
        "null",
        "0",
        r#""""#,
        "false",
        "true",
        "[]",
        r#""t""#,
        r#"{ "inactiveFrom": "2026-01-05" }"#,
        r#"{ "inactiveFrom": "2026-01-05", "active": false }"#,
        r#"{ "inactiveFrom": "2026-01-05", "active": "false" }"#,
        r#"{ "inactiveFrom": "2026-01-05", "active": 0 }"#,
        r#"{ "inactiveFrom": "2026-01-06", "active": true }"#,
        r#"{ "inactiveFrom": ["2026-01-05"] }"#,
        r#"{ "active": false }"#,
    ] {
        for date in [
            r#""2026-01-04""#,
            r#""2026-01-05""#,
            r#""2026-01-06""#,
            r#"["2026-01-06"]"#,
            "null",
            "5",
            "",
        ] {
            let with_date: Vec<&str> = if date.is_empty() { vec![] } else { vec![date] };
            let mut a = vec![t];
            a.extend(&with_date);
            lines.push(format!("activeOn {t} {date}: {}", call("activeOn", &a)));
            let data = format!(r#"{{ "teachers": [{t}, {{ "id": "x" }}] }}"#);
            let mut a = vec![data.as_str()];
            a.extend(&with_date);
            lines.push(format!("asOf {t} {date}: {}", call("teachersAsOf", &a)));
        }
    }
    for list in ["null", "0", r#""x""#, "[null]", "{}", "[[]]", "[0, \"\"]"] {
        let data = format!(r#"{{ "teachers": {list} }}"#);
        lines.push(format!(
            "asOf list {list}: {}",
            call("teachersAsOf", &[&data, r#""2026-01-06""#])
        ));
    }
    check(
        "inactive_from",
        &lines,
        include_str!("teacher_room_traps/inactive_from.txt"),
    );
}

/// Odd records among a list of teachers, rooms or age groups.
const ODD_ENTRIES: [(&str, &str); 12] = [
    ("zero", "0"),
    ("empty", r#""""#),
    ("false", "false"),
    ("true", "true"),
    ("one", "1"),
    ("text", r#""t9""#),
    ("emptyList", "[]"),
    ("list", r#"["t9"]"#),
    ("emptyRecord", "{}"),
    ("null", "null"),
    ("nested", r#"[{ "id": "t9" }]"#),
    ("noId", r#"{ "name": "Dee", "role": "lead" }"#),
];

#[test]
fn odd_records_among_the_teachers() {
    let mut lines = Vec::new();
    for (label, e) in ODD_ENTRIES {
        let list = format!(
            r#"[{{ "id": "t1", "name": "Bea", "role": "lead" }}, {{ "id": "t2", "name": "Al", "role": "lead" }}, {e}, {{ "id": "t3", "name": "Cy", "role": "assistant" }}]"#
        );
        let doc = Doc::new().with("teachers", &list);
        lines.push(format!("entry={label}: {}", brief(&doc)));
    }
    for (label, v) in [
        ("null", "null"),
        ("empty", "[]"),
        ("text", r#""t""#),
        ("number", "5"),
        ("true", "true"),
        ("zero", "0"),
        ("false", "false"),
        ("emptyText", r#""""#),
        ("record", "{}"),
    ] {
        let doc = Doc::new().with("teachers", v);
        lines.push(format!("teachers={label}: {}", brief(&doc)));
    }
    // Ids: odd, missing, repeated.
    for (label, id) in [
        ("missing", ""),
        ("null", r#""id": null,"#),
        ("one", r#""id": 1,"#),
        ("oneText", r#""id": "1","#),
        ("empty", r#""id": "","#),
        ("list", r#""id": ["t2"],"#),
        ("t1", r#""id": "t1","#),
        ("t3", r#""id": "t3","#),
        ("spaced", r#""id": " t2","#),
        ("false", r#""id": false,"#),
    ] {
        let t = format!(r#"{{ {id} "name": "Al", "role": "lead" }}"#);
        let doc = Doc::new().with("teachers", &teachers(&t));
        lines.push(format!("id={label}: {}", brief(&doc)));
        // Repeated, and with others that have no id.
        let two = format!(
            r#"[{{ "id": "t1", "name": "Bea", "role": "lead" }}, {t}, {t}, {{ "name": "Dee" }}, {{ "name": "Eve" }}]"#
        );
        lines.push(format!(
            "ids={label}: {}",
            brief(&Doc::new().with("teachers", &two))
        ));
    }
    check(
        "teacher_entries",
        &lines,
        include_str!("teacher_room_traps/teacher_entries.txt"),
    );
}

fn room(rest: &str) -> String {
    format!(r#"[{{ "id": "r1", "name": "Room", {rest} }}]"#)
}

#[test]
fn a_rooms_fields_in_every_odd_shape() {
    let mut lines = Vec::new();
    for field in [
        "childCount",
        "active",
        "openTime",
        "closeTime",
        "napStart",
        "napEnd",
    ] {
        for (label, v) in ODD.iter().copied().chain([
            ("time", r#""09:00""#),
            ("time2", r#""13:00""#),
            ("offMark", r#""09:03""#),
            ("timeList", r#"["09:00"]"#),
            ("late", r#""25:00""#),
        ]) {
            let mut fields = vec![
                ("childCount", "8".to_string()),
                ("ageGroupIds", r#"["g"]"#.to_string()),
            ];
            // Times pair up so a half-given window and a full one are both met.
            if field == "napEnd" {
                fields.push(("napStart", r#""09:00""#.to_string()));
            }
            if field == "napStart" {
                fields.push(("napEnd", r#""11:00""#.to_string()));
            }
            fields.retain(|(k, _)| *k != field);
            let mut parts: Vec<String> = fields
                .iter()
                .map(|(k, v)| format!("\"{k}\": {v}"))
                .collect();
            if !v.is_empty() {
                parts.push(format!("\"{field}\": {v}"));
            }
            let doc = Doc::new().with("rooms", &room(&parts.join(", ")));
            lines.push(format!("r1 {field}={label}: {}", brief(&doc)));
        }
    }
    check(
        "room_fields",
        &lines,
        include_str!("teacher_room_traps/room_fields.txt"),
    );
}

#[test]
fn a_room_that_has_its_own_hours_against_the_centers() {
    let mut lines = Vec::new();
    for (open, close) in [
        ("", ""),
        (r#""08:00""#, ""),
        ("", r#""16:00""#),
        (r#""08:00""#, r#""16:00""#),
        (r#""16:00""#, r#""08:00""#),
        (r#""08:00""#, r#""08:00""#),
        (r#""06:00""#, r#""19:00""#),
        (r#""x""#, ""),
        ("", r#""x""#),
        (r#""0""#, ""),
        ("0", r#""16:00""#),
        (r#"["08:00"]"#, r#"["16:00"]"#),
        (r#""08:03""#, r#""16:00""#),
        (r#""08:00""#, r#""24:00""#),
        ("5", ""),
        ("null", "null"),
    ] {
        for center in [
            r#"{ "openTime": "07:00", "closeTime": "18:00" }"#,
            r#"{ "openTime": "07:00" }"#,
            r#"{ "closeTime": "18:00" }"#,
            r#"{}"#,
            r#"{ "openTime": "07:00", "closeTime": "18:00", "specialDays": [{ "id": "s1", "date": "2026-01-05", "openTime": "09:00", "roomIds": ["r1"] }] }"#,
            r#"{ "openTime": "07:00", "closeTime": "18:00", "specialDays": [{ "id": "s1", "date": "2026-01-05", "closeTime": "15:00" }] }"#,
        ] {
            let mut parts = vec![
                r#""childCount": 8"#.to_string(),
                r#""ageGroupIds": ["g"]"#.to_string(),
            ];
            if !open.is_empty() {
                parts.push(format!(r#""openTime": {open}"#));
            }
            if !close.is_empty() {
                parts.push(format!(r#""closeTime": {close}"#));
            }
            let doc = Doc::new()
                .with("rooms", &room(&parts.join(", ")))
                .with("center", center);
            lines.push(format!(
                "open={open} close={close} center={center}: {}",
                plan_line(&doc)
            ));
        }
    }
    check(
        "room_hours",
        &lines,
        include_str!("teacher_room_traps/room_hours.txt"),
    );
}

#[test]
fn odd_records_among_the_rooms_and_their_ids() {
    let mut lines = Vec::new();
    let r2 = r#"{ "id": "r2", "name": "Two", "childCount": 4, "ageGroupIds": ["g"] }"#;
    let r1 = r#"{ "id": "r1", "name": "Room", "childCount": 8, "ageGroupIds": ["g"] }"#;
    for (label, e) in ODD_ENTRIES {
        let doc = Doc::new().with("rooms", &format!("[{r1}, {e}, {r2}]"));
        lines.push(format!("entry={label}: {}", brief(&doc)));
    }
    for (label, v) in [
        ("null", "null"),
        ("empty", "[]"),
        ("text", r#""t""#),
        ("number", "5"),
        ("true", "true"),
        ("zero", "0"),
        ("record", "{}"),
    ] {
        let doc = Doc::new().with("rooms", v);
        lines.push(format!("rooms={label}: {}", brief(&doc)));
    }
    for (label, id) in [
        ("missing", ""),
        ("null", r#""id": null,"#),
        ("one", r#""id": 1,"#),
        ("oneText", r#""id": "1","#),
        ("empty", r#""id": "","#),
        ("list", r#""id": ["r1"],"#),
        ("r2", r#""id": "r2","#),
        ("spaced", r#""id": " r1","#),
    ] {
        let a = format!(r#"{{ {id} "name": "A", "childCount": 8, "ageGroupIds": ["g"] }}"#);
        let doc = Doc::new().with("rooms", &format!("[{a}, {r1}, {r2}]"));
        lines.push(format!("id={label}: {}", brief(&doc)));
        let doc = Doc::new().with("rooms", &format!("[{a}, {a}, {{ \"name\": \"N\" }}]"));
        lines.push(format!("ids={label}: {}", brief(&doc)));
    }
    // Rooms read in the order of their ids, and only active ones planned.
    let doc = Doc::new().with(
        "rooms",
        r#"[{ "id": "r3", "name": "Three", "childCount": 4, "ageGroupIds": ["g"] },
            { "id": "r1", "name": "Room", "childCount": 8, "ageGroupIds": ["g"], "active": false },
            { "id": "r2", "name": "Two", "childCount": 4, "ageGroupIds": ["g"], "active": true },
            { "id": "r10", "name": "Ten", "childCount": 4, "ageGroupIds": ["g"] }]"#,
    );
    lines.push(format!("order: {}", brief(&doc)));
    check(
        "room_entries",
        &lines,
        include_str!("teacher_room_traps/room_entries.txt"),
    );
}

/// Odd values for `ageGroupIds`: a list, or what is not one.
const ODD_GROUP_LISTS: [(&str, &str); 24] = [
    ("missing", ""),
    ("null", "null"),
    ("empty", r#""""#),
    ("zero", "0"),
    ("zeroText", r#""0""#),
    ("false", "false"),
    ("true", "true"),
    ("number", "5"),
    ("text", r#""g""#),
    ("record", r#"{ "0": "g" }"#),
    ("emptyList", "[]"),
    ("one", r#"["g"]"#),
    ("unknown", r#"["x"]"#),
    ("nullEntry", "[null]"),
    ("zeroEntry", "[0]"),
    ("emptyEntry", r#"[""]"#),
    ("falseEntry", "[false]"),
    ("nested", r#"[["g"]]"#),
    ("twice", r#"["g", "g"]"#),
    ("numberEntry", "[1]"),
    ("textNumber", r#"["1"]"#),
    ("mixed", r#"["g", null, "x"]"#),
    ("recordEntry", r#"[{ "id": "g" }]"#),
    ("two", r#"["g", "h"]"#),
];

fn groups_gh() -> String {
    r#"[{ "id": "g", "name": "G", "childrenPerTeacher": 4, "napChildrenPerTeacher": 8 },
        { "id": "h", "name": "H", "childrenPerTeacher": 6 },
        { "id": 1, "name": "One", "childrenPerTeacher": 2 }]"#
        .to_string()
}

#[test]
fn a_rooms_age_group_ids_in_every_odd_shape() {
    let mut lines = Vec::new();
    for (label, v) in ODD_GROUP_LISTS {
        for (when, children, extra) in [
            ("open", "8", ""),
            ("noChildren", "0", ""),
            ("nullCount", "null", ""),
            ("nap", "8", r#", "napStart": "09:00", "napEnd": "11:00""#),
            ("inactive", "8", r#", "active": false"#),
        ] {
            let ids = if v.is_empty() {
                String::new()
            } else {
                format!(r#", "ageGroupIds": {v}"#)
            };
            let rooms = format!(
                r#"[{{ "id": "r1", "name": "Room", "childCount": {children}{ids}{extra} }}]"#
            );
            let doc = Doc::new()
                .with("rooms", &rooms)
                .with("ageGroups", &groups_gh());
            lines.push(format!("ids={label} {when}: {}", brief(&doc)));
        }
    }
    check(
        "age_group_ids",
        &lines,
        include_str!("teacher_room_traps/age_group_ids.txt"),
    );
}

/// The TypeError for an age group list that isn't a list: only an active room, on a day that isn't
/// programs-only, and after everything `prepare` can throw; in the order rooms are judged (by id).
#[test]
fn a_rooms_age_group_list_that_is_not_a_list_is_thrown_only_when_it_is_judged() {
    let bad = |id: &str, extra: &str| {
        format!(r#"{{ "id": "{id}", "name": "{id}", "childCount": 4, "ageGroupIds": 5{extra} }}"#)
    };
    let good = |id: &str, extra: &str| {
        format!(
            r#"{{ "id": "{id}", "name": "{id}", "childCount": 4, "ageGroupIds": ["g"]{extra} }}"#
        )
    };
    let closed_center = r#"{ "openTime": "07:00", "closeTime": "18:00", "openWeekdays": [2, 3] }"#;
    let special_closed = r#"{ "openTime": "07:00", "closeTime": "18:00", "specialDays": [{ "id": "s1", "date": "2026-01-05", "closed": true }] }"#;
    let special_room_closed = r#"{ "openTime": "07:00", "closeTime": "18:00", "specialDays": [{ "id": "s1", "date": "2026-01-05", "closed": true, "roomIds": ["r1"] }] }"#;
    let program = r#"[{ "id": "p1", "name": "Club", "childCount": 0 }]"#;
    let program_day = r#"[{ "id": "pd1", "programId": "p1", "date": "2026-01-05", "start": "10:00", "end": "11:00" }]"#;
    let off = r#", "active": false"#;
    let mut lines = Vec::new();
    let cases: Vec<(&str, String, &str, bool)> = vec![
        ("active alone", format!("[{}]", bad("r1", "")), "", false),
        ("inactive", format!("[{}]", bad("r1", off)), "", false),
        (
            "inactive text",
            format!("[{}]", bad("r1", r#", "active": "false""#)),
            "",
            false,
        ),
        (
            "bad then good",
            format!("[{}, {}]", bad("r1", ""), good("r2", "")),
            "",
            false,
        ),
        (
            "good then bad",
            format!("[{}, {}]", good("r1", ""), bad("r2", "")),
            "",
            false,
        ),
        (
            "sorted by id",
            format!("[{}, {}]", bad("r2", ""), good("r1", "")),
            "",
            false,
        ),
        (
            "two bad",
            format!("[{}, {}]", bad("r2", ""), bad("r1", "")),
            "",
            false,
        ),
        (
            "bad then inactive bad",
            format!("[{}, {}]", bad("r2", ""), bad("r1", off)),
            "",
            false,
        ),
        (
            "closed day, no program",
            format!("[{}]", bad("r1", "")),
            closed_center,
            false,
        ),
        (
            "closed day, program",
            format!("[{}]", bad("r1", "")),
            closed_center,
            true,
        ),
        (
            "special closed, no program",
            format!("[{}]", bad("r1", "")),
            special_closed,
            false,
        ),
        (
            "special closed, program",
            format!("[{}]", bad("r1", "")),
            special_closed,
            true,
        ),
        (
            "room closed, program",
            format!("[{}]", bad("r1", "")),
            special_room_closed,
            true,
        ),
        (
            "room closed, no program",
            format!("[{}]", bad("r1", "")),
            special_room_closed,
            false,
        ),
        (
            "open day, program",
            format!("[{}]", bad("r1", "")),
            "",
            true,
        ),
    ];
    for (label, rooms, center, with_program) in cases {
        let center = if center.is_empty() {
            r#"{ "openTime": "07:00", "closeTime": "18:00" }"#
        } else {
            center
        };
        let mut doc = Doc::new().with("rooms", &rooms).with("center", center);
        if with_program {
            doc = doc
                .with("programs", program)
                .with("programDays", program_day);
        }
        lines.push(format!("{label}: {}", brief(&doc)));
    }
    check(
        "judged_only_when_judged",
        &lines,
        include_str!("teacher_room_traps/judged_only_when_judged.txt"),
    );
}

#[test]
fn age_groups_in_every_odd_shape() {
    let mut lines = Vec::new();
    for field in ["childrenPerTeacher", "napChildrenPerTeacher"] {
        for (label, v) in ODD.iter().copied().chain([
            ("four", "4"),
            ("below", "0.5"),
            ("textFour", r#""4""#),
            ("infinity", "1e999"),
        ]) {
            let mut fields = vec![
                ("id", r#""g""#.to_string()),
                ("name", r#""G""#.to_string()),
                ("childrenPerTeacher", "4".to_string()),
                ("napChildrenPerTeacher", "8".to_string()),
            ];
            fields.retain(|(k, _)| *k != field);
            let mut parts: Vec<String> = fields
                .iter()
                .map(|(k, v)| format!("\"{k}\": {v}"))
                .collect();
            if !v.is_empty() {
                parts.push(format!("\"{field}\": {v}"));
            }
            let groups = format!("[{{ {} }}]", parts.join(", "));
            for napping in [false, true] {
                let rooms = if napping {
                    r#"[{ "id": "r1", "name": "Room", "childCount": 8, "ageGroupIds": ["g"], "napStart": "09:00", "napEnd": "11:00" }]"#
                } else {
                    r#"[{ "id": "r1", "name": "Room", "childCount": 8, "ageGroupIds": ["g"] }]"#
                };
                let doc = Doc::new().with("rooms", rooms).with("ageGroups", &groups);
                lines.push(format!("{field}={label} nap={napping}: {}", brief(&doc)));
            }
        }
    }
    check(
        "age_group_fields",
        &lines,
        include_str!("teacher_room_traps/age_group_fields.txt"),
    );
}

#[test]
fn odd_records_among_the_age_groups_and_two_in_a_room() {
    let mut lines = Vec::new();
    let g = r#"{ "id": "g", "name": "G", "childrenPerTeacher": 4, "napChildrenPerTeacher": 8 }"#;
    for (label, e) in ODD_ENTRIES {
        let doc = Doc::new().with("ageGroups", &format!("[{g}, {e}]"));
        lines.push(format!("entry={label}: {}", brief(&doc)));
        // A room naming ids an odd record might hold, and the odd record first.
        let doc = Doc::new().with("ageGroups", &format!("[{e}, {g}]")).with(
            "rooms",
            r#"[{ "id": "r1", "name": "Room", "childCount": 8, "ageGroupIds": ["g", 0, "", null, false] }]"#,
        );
        lines.push(format!("entryFirst={label}: {}", brief(&doc)));
    }
    for (label, v) in [
        ("null", "null"),
        ("empty", "[]"),
        ("text", r#""t""#),
        ("number", "5"),
        ("true", "true"),
        ("zero", "0"),
        ("record", "{}"),
        ("missing", ""),
    ] {
        let doc = if v.is_empty() {
            Doc::new().without("ageGroups")
        } else {
            Doc::new().with("ageGroups", v)
        };
        lines.push(format!("ageGroups={label}: {}", brief(&doc)));
    }
    // Groups with the same id (the first by order kept), no id, and ids alike as text and as numbers.
    for (label, groups) in [
        (
            "dup",
            r#"[{ "id": "g", "childrenPerTeacher": 4 }, { "id": "g", "childrenPerTeacher": 8 }]"#,
        ),
        (
            "dupInvalid",
            r#"[{ "id": "g", "childrenPerTeacher": 0 }, { "id": "g", "childrenPerTeacher": 4 }]"#,
        ),
        (
            "noId",
            r#"[{ "childrenPerTeacher": 4 }, { "id": "g", "childrenPerTeacher": 4 }, { "name": "x" }]"#,
        ),
        (
            "numberId",
            r#"[{ "id": 1, "childrenPerTeacher": 4 }, { "id": "1", "childrenPerTeacher": 8 }, { "id": "g", "childrenPerTeacher": 4 }]"#,
        ),
        (
            "nullId",
            r#"[{ "id": null, "childrenPerTeacher": 4 }, { "id": "g", "childrenPerTeacher": 4 }]"#,
        ),
    ] {
        for ids in [r#"["g"]"#, r#"["g", 1]"#, r#"["1"]"#, "[null]", r#"[""]"#] {
            let rooms = format!(
                r#"[{{ "id": "r1", "name": "Room", "childCount": 8, "ageGroupIds": {ids} }}]"#
            );
            let doc = Doc::new().with("ageGroups", groups).with("rooms", &rooms);
            lines.push(format!("{label} ids={ids}: {}", brief(&doc)));
        }
    }
    // Several groups in a room: the most any needs, nap ratio while napping.
    for ids in [
        r#"["g", "h"]"#,
        r#"["h", "g"]"#,
        r#"["g", "x"]"#,
        r#"["h", 1]"#,
    ] {
        for nap in ["", r#", "napStart": "09:00", "napEnd": "11:00""#] {
            let rooms = format!(
                r#"[{{ "id": "r1", "name": "Room", "childCount": 9, "ageGroupIds": {ids}{nap} }}]"#
            );
            let doc = Doc::new()
                .with("rooms", &rooms)
                .with("ageGroups", &groups_gh());
            lines.push(format!("several {ids}{nap}: {}", brief(&doc)));
        }
    }
    check(
        "age_group_entries",
        &lines,
        include_str!("teacher_room_traps/age_group_entries.txt"),
    );
}

#[test]
fn a_special_programs_age_group() {
    let mut lines = Vec::new();
    for group in [
        r#""ageGroupId": "g""#,
        r#""ageGroupId": "h""#,
        r#""ageGroupId": "x""#,
        r#""ageGroupId": 1"#,
        r#""ageGroupId": "1""#,
        r#""ageGroupId": 0"#,
        r#""ageGroupId": ["g"]"#,
        r#""ageGroupId": "g", "staffNeeded": 2"#,
        r#""ageGroupId": "g", "staffNeeded": 0"#,
        r#""staffNeeded": 2"#,
        r#""staffNeeded": "x""#,
        r#""other": 1"#,
    ] {
        for count in [
            "",
            r#", "childCount": 8"#,
            r#", "childCount": "x""#,
            r#", "childCount": null"#,
        ] {
            for groups in [
                groups_gh(),
                r#"[{ "id": "g", "childrenPerTeacher": 0 }]"#.to_string(),
                r#"[0, { "id": "g", "childrenPerTeacher": 4 }]"#.to_string(),
                "[]".to_string(),
            ] {
                let program = format!(r#"[{{ "id": "p1", "name": "Club", {group}{count} }}]"#);
                let doc = Doc::new()
                    .with("programs", &program)
                    .with("ageGroups", &groups)
                    .with(
                        "programDays",
                        r#"[{ "id": "pd1", "programId": "p1", "date": "2026-01-05", "start": "10:00", "end": "11:00" }]"#,
                    );
                lines.push(format!(
                    "{group}{count} groups={}: {}",
                    digest(&groups),
                    plan_line(&doc)
                ));
            }
        }
    }
    check(
        "program_age_groups",
        &lines,
        include_str!("teacher_room_traps/program_age_groups.txt"),
    );
}

/// One way a data set can be wrong: a label, the part of the data it replaces (or "date"), and the JSON.
type Source = (&'static str, &'static str, String);

/// Each way a data set can be wrong that the rules refuse.
fn sources() -> Vec<Source> {
    let good_room = r#"{ "id": "r1", "name": "Room", "childCount": 8, "ageGroupIds": ["g"] }"#;
    vec![
        ("date", "date", r#""not a date""#.to_string()),
        (
            "centerHours",
            "center",
            r#"{ "openTime": "7am", "closeTime": "18:00" }"#.to_string(),
        ),
        (
            "specialDaysNotList",
            "center",
            r#"{ "openTime": "07:00", "closeTime": "18:00", "specialDays": 5 }"#.to_string(),
        ),
        (
            "specialDayHours",
            "center",
            r#"{ "openTime": "07:00", "closeTime": "18:00", "specialDays": [{ "id": "s1", "date": "2026-01-05", "openTime": "x", "closeTime": "12:00" }] }"#.to_string(),
        ),
        ("teachersNotList", "teachers", "5".to_string()),
        (
            "teachersNull",
            "teachers",
            r#"[{ "id": "t1", "name": "Bea" }, null]"#.to_string(),
        ),
        ("roomsNotList", "rooms", r#""x""#.to_string()),
        ("roomsNull", "rooms", format!("[{good_room}, null]")),
        (
            "roomGroupIdsNotList",
            "rooms",
            r#"[{ "id": "r1", "name": "Room", "childCount": 8, "ageGroupIds": 5 }]"#.to_string(),
        ),
        ("groupsNotList", "ageGroups", "5".to_string()),
        (
            "groupsNull",
            "ageGroups",
            r#"[{ "id": "g", "childrenPerTeacher": 4 }, null]"#.to_string(),
        ),
        ("blocksNull", "usualBlocks", "[null]".to_string()),
        ("blocksNotList", "usualBlocks", "5".to_string()),
        ("meetingsNull", "meetings", "[null]".to_string()),
        ("absencesNull", "absences", "[null]".to_string()),
        ("coversNull", "covers", "[null]".to_string()),
        ("overridesNull", "overrides", "[null]".to_string()),
        ("dayChangesNull", "dayChanges", "[null]".to_string()),
        ("programsNull", "programs", "[null]".to_string()),
        ("programDaysNull", "programDays", "[null]".to_string()),
        (
            "programDayHours",
            "programDays",
            r#"[{ "id": "pd1", "programId": "p1", "date": "2026-01-05", "start": "x", "end": "11:00" }]"#.to_string(),
        ),
    ]
}

fn apply(doc: Doc, picks: &[&Source]) -> Doc {
    let mut doc = doc;
    for (_, key, json) in picks {
        doc = if *key == "date" {
            doc.on(json)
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
        "plan {} | hours {} | usual {} | cover {}",
        one("planDay", format!("[{data}, {date}]")),
        one("dayHours", format!("[{data}, {date}]")),
        one("usualDay", format!("[{data}, {date}]")),
        one(
            "coverOptions",
            format!(r#"[{data}, {date}, "r1", "08:00", "09:00"]"#)
        ),
    )
}

#[test]
fn when_two_things_are_wrong_the_first_in_order_is_the_answer() {
    let all = sources();
    let program = r#"[{ "id": "p1", "name": "Club", "childCount": 0 }]"#;
    let base = || Doc::new().with("programs", program);
    let mut lines = Vec::new();
    for s in &all {
        lines.push(format!("{}: {}", s.0, short(&apply(base(), &[s]))));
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
                short(&apply(base(), &[a, b]))
            ));
        }
    }
    // Three at once, among the ones close in order.
    for names in [
        ["roomGroupIdsNotList", "groupsNull", "teachersNull"],
        ["roomGroupIdsNotList", "blocksNull", "absencesNull"],
        ["roomGroupIdsNotList", "programDayHours", "specialDayHours"],
        ["roomGroupIdsNotList", "programsNull", "overridesNull"],
        ["roomGroupIdsNotList", "date", "centerHours"],
        ["groupsNull", "roomsNull", "teachersNull"],
        ["teachersNotList", "roomsNotList", "groupsNotList"],
    ] {
        let picks: Vec<&Source> = names
            .iter()
            .map(|n| all.iter().find(|s| s.0 == *n).unwrap())
            .collect();
        lines.push(format!(
            "{}: {}",
            names.join(" + "),
            short(&apply(base(), &picks))
        ));
    }
    check(
        "error_order",
        &lines,
        include_str!("teacher_room_traps/error_order.txt"),
    );
}
