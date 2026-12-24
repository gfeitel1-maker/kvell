//! R63: on random made-up centers from fixed seeds, the kept form of when each person is taken is the same,
//! day by day, as the center's whole plan with no time out in it, read from the plan's own answer (each
//! person's segments, joined where they meet), not from the code that makes the kept form. The centers have
//! first and last days, special days and program days that repeat and skip, covers, one-day changes,
//! meetings, inactive rooms, rooms with opening hours of their own, schedules repeating over 1 to 8 weeks, weeks numbered on the calendar, and dates as far as the
//! last there is. The days compared are every one of the first months, and those around every date in the
//! records, wherever it is.

use std::collections::BTreeSet;

use kvell_rules::json::{encode, parse};
use kvell_rules::value::{list, number, record, text};
use kvell_rules::{PlainOrder, TAKEN_VERSION, Value, ask};

/// 2026-12-07, a Monday.
const FIRST: &str = "2026-12-07";
const CENTERS: u32 = 128;
/// Days in a row compared from the first: two turns of the longest cycle.
const IN_A_ROW: i32 = 112;

/// mulberry32, as the other random runs use (core/engine/compare/centers.mjs).
struct Random(u32);

impl Random {
    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b_79f5);
        let mut t = self.0;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    }
    fn int(&mut self, low: i32, high: i32) -> i32 {
        low + (self.next() * f64::from(high - low + 1)) as i32
    }
    fn chance(&mut self, p: f64) -> bool {
        self.next() < p
    }
    fn pick<'a, T>(&mut self, of: &'a [T]) -> &'a T {
        &of[self.int(0, of.len() as i32 - 1) as usize]
    }
}

fn said(question: &str, args: &[Value]) -> Value {
    ask(question, args, &PlainOrder).unwrap_or_else(|e| panic!("{question}: {}", e.message))
}

/// The date some days after (or before) another, counted here and not by the rules; past the last date
/// written with four digits of year, that last date.
fn add_days(date: &str, n: i32) -> String {
    let part = |at: std::ops::Range<usize>| date[at].parse::<i32>().unwrap();
    let (mut year, mut month, mut day) = (part(0..4), part(5..7), part(8..10) + n);
    let long = |year: i32, month: i32| match month {
        2 if year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    };
    while day < 1 {
        (year, month) = if month == 1 {
            (year - 1, 12)
        } else {
            (year, month - 1)
        };
        day += long(year, month);
    }
    while day > long(year, month) {
        day -= long(year, month);
        (year, month) = if month == 12 {
            (year + 1, 1)
        } else {
            (year, month + 1)
        };
    }
    if year > 9999 {
        return "9999-12-31".into();
    }
    format!("{year}-{month:02}-{day:02}")
}

fn time(minutes: i32) -> Value {
    Value::from(format!("{:02}:{:02}", minutes / 60, minutes % 60))
}

/// The dates a center's records use: mostly in the first months, some years off, now and then the last there is.
struct Dates {
    seen: BTreeSet<String>,
}

impl Dates {
    fn any(&mut self, r: &mut Random) -> String {
        let date = match r.int(0, 19) {
            0 => "2099-12-31".to_string(),
            1 => "9999-12-31".to_string(),
            2 => format!(
                "20{}-{:02}-{:02}",
                r.int(28, 98),
                r.int(1, 12),
                r.int(1, 28)
            ),
            3 => add_days(FIRST, -r.int(1, 60)),
            _ => add_days(FIRST, r.int(0, 100)),
        };
        self.seen.insert(date.clone());
        date
    }
    fn after(&mut self, r: &mut Random, date: &str) -> String {
        if r.chance(0.15) {
            self.seen.insert("2099-12-31".into());
            return "2099-12-31".into();
        }
        let later = add_days(date, r.int(0, 60));
        self.seen.insert(later.clone());
        later
    }
}

fn stretch(r: &mut Random) -> (Value, Value) {
    let start = r.int(6 * 12, 17 * 12) * 5;
    (time(start), time((start + r.int(3, 72) * 5).min(19 * 60)))
}

fn weeks(r: &mut Random, cycle: i32) -> Value {
    if cycle == 1 || r.chance(0.3) {
        return Value::Null;
    }
    let in_it: Vec<i32> = (1..=cycle).filter(|_| r.chance(0.4)).collect();
    if r.chance(0.3) {
        let words: Vec<String> = in_it.iter().map(i32::to_string).collect();
        return words.join(",").into();
    }
    list(in_it.into_iter().map(Value::from).collect())
}

/// Weekly within effective dates, or on chosen dates.
fn repeat(r: &mut Random, dates: &mut Dates, cycle: i32, fields: &mut Vec<(&str, Value)>) {
    if r.chance(0.12) {
        let mut chosen = vec![dates.any(r), dates.any(r)];
        chosen.dedup();
        fields.push(("repeats", "dates".into()));
        fields.push(("dates", chosen.join(", ").into()));
    } else {
        fields.push(("weekday", r.int(1, 6).into()));
        fields.push(("weeks", weeks(r, cycle)));
    }
    if r.chance(0.15) {
        fields.push(("effectiveFrom", dates.any(r).into()));
    }
    if r.chance(0.15) {
        fields.push(("effectiveUntil", dates.any(r).into()));
    }
}

/// A date that may repeat weekly to another, some skipped (a list, or one text).
fn repeating_day(r: &mut Random, dates: &mut Dates, fields: &mut Vec<(&str, Value)>) {
    let date = dates.any(r);
    fields.push(("date", date.as_str().into()));
    if r.chance(0.6) {
        fields.push(("repeatUntil", dates.after(r, &date).into()));
        let weeks_on = add_days(&date, 7 * r.int(1, 4));
        if r.chance(0.5) {
            let skipped = vec![weeks_on, dates.any(r)];
            fields.push((
                "skippedDates",
                if r.chance(0.3) {
                    skipped.join("\n").into()
                } else {
                    list(skipped.into_iter().map(Value::from).collect())
                },
            ));
        }
    }
}

const PEOPLE: [&str; 3] = ["t0", "t1", "t2"];
const ROOMS: [&str; 3] = ["r0", "r1", "r2"];

fn some(r: &mut Random, most: i32, mut make: impl FnMut(&mut Random, String) -> Value) -> Value {
    list(
        (0..r.int(0, most))
            .map(|i| make(r, format!("{i}")))
            .collect(),
    )
}

fn center(seed: u32) -> (Value, Dates) {
    let r = &mut Random(seed);
    let mut dates = Dates {
        seen: BTreeSet::new(),
    };
    let dates_ref = &mut dates;
    // Every length from 1 to 8 comes round.
    let cycle = (seed % 8) as i32 + 1;
    let marks = some(r, 3, |r, _| {
        record(vec![
            ("date", dates_ref.any(r).into()),
            ("week", r.int(1, cycle).into()),
        ])
    });
    let special_days = some(r, 4, |r, id| {
        let mut d = vec![("id", id.into())];
        repeating_day(r, dates_ref, &mut d);
        match r.int(0, 3) {
            0 => d.push(("closed", true.into())),
            1 => d.push(("openTime", time(r.int(8, 11) * 60))),
            2 => d.push(("closeTime", time(r.int(12, 16) * 60))),
            _ => {}
        }
        if r.chance(0.3) {
            d.push(("roomIds", list(vec![(*r.pick(&ROOMS)).into()])));
        }
        record(d)
    });
    let open: Vec<i32> = if r.chance(0.2) {
        vec![1, 3, 4, 6]
    } else {
        vec![1, 2, 3, 4, 5]
    };
    let teachers = PEOPLE.map(|id| {
        let mut t = vec![("id", id.into()), ("name", text("Made Up"))];
        if r.chance(0.2) {
            t.push(("firstDay", dates_ref.any(r).into()));
        }
        if r.chance(0.2) {
            t.push(("inactiveFrom", dates_ref.any(r).into()));
        }
        if r.chance(0.05) {
            t.push(("active", false.into()));
        }
        record(t)
    });
    let mut blocks = Vec::new();
    for id in PEOPLE {
        for _ in 0..r.int(4, 10) {
            let kind = *r.pick(&[
                "room",
                "room",
                "room",
                "onShift",
                "planning",
                "break",
                "available",
            ]);
            let (start, end) = stretch(r);
            let mut b = vec![
                ("id", Value::from(format!("b{}", blocks.len()))),
                ("teacherId", id.into()),
                ("kind", kind.into()),
                ("start", start),
                ("end", end),
            ];
            if kind == "room" {
                b.push(("roomId", (*r.pick(&ROOMS)).into()));
            }
            repeat(r, dates_ref, cycle, &mut b);
            blocks.push(record(b));
        }
    }
    let meetings = some(r, 3, |r, id| {
        let (start, end) = stretch(r);
        let mut m = vec![
            ("id", id.into()),
            ("teacherId", (*r.pick(&PEOPLE)).into()),
            ("start", start),
            ("end", end),
        ];
        repeat(r, dates_ref, cycle, &mut m);
        record(m)
    });
    let programs = list(
        ["p0", "p1"]
            .map(|id| {
                record(vec![
                    ("id", id.into()),
                    ("name", "Swim".into()),
                    ("staffNeeded", 1.into()),
                    ("start", "10:00".into()),
                    ("end", "13:00".into()),
                ])
            })
            .to_vec(),
    );
    let program_days = some(r, 3, |r, id| {
        let mut d = vec![
            ("id", id.into()),
            ("programId", (*r.pick(&["p0", "p1"])).into()),
        ];
        repeating_day(r, dates_ref, &mut d);
        record(d)
    });
    // Some on a day a program runs, so it has someone in it.
    let program_dates: Vec<Value> = program_days
        .as_array()
        .unwrap()
        .iter()
        .map(|d| d.get("date"))
        .collect();
    let covers = some(r, 6, |r, id| {
        let (start, end) = stretch(r);
        let on_program = !program_dates.is_empty() && r.chance(0.4);
        let date = if on_program {
            r.pick(&program_dates).clone()
        } else {
            dates_ref.any(r).into()
        };
        record(vec![
            ("id", id.into()),
            ("teacherId", (*r.pick(&PEOPLE)).into()),
            ("date", date),
            ("start", start),
            ("end", end),
            if on_program {
                ("programId", (*r.pick(&["p0", "p1"])).into())
            } else {
                ("roomId", (*r.pick(&ROOMS)).into())
            },
        ])
    });
    // Each moves, skips or adds a break or planning time, or gives new hours, from a block of theirs.
    let day_changes = some(r, 4, |r, id| {
        let b = r.pick(&blocks).clone();
        let kind = match b.get("kind").to_text().as_str() {
            k @ ("break" | "planning") => k.to_string(),
            _ => "hours".to_string(),
        };
        let (start, end) = stretch(r);
        record(vec![
            ("id", id.into()),
            ("teacherId", b.get("teacherId")),
            ("date", dates_ref.any(r).into()),
            ("kind", kind.into()),
            ("usualStart", b.get("start")),
            ("usualEnd", b.get("end")),
            ("start", start),
            ("end", end),
        ])
    });
    let absences = some(r, 8, |r, id| {
        let (start, end) = stretch(r);
        let one = r.int(0, 3);
        record(vec![
            ("id", id.into()),
            ("teacherId", (*r.pick(&PEOPLE)).into()),
            ("date", dates_ref.any(r).into()),
            ("start", if one & 1 == 0 { start } else { Value::Null }),
            ("end", if one & 2 == 0 { end } else { Value::Null }),
        ])
    });
    let not_here = some(r, 5, |r, _| {
        let (start, end) = stretch(r);
        record(vec![
            ("teacherId", (*r.pick(&PEOPLE)).into()),
            ("date", dates_ref.any(r).into()),
            ("start", start),
            ("end", end),
        ])
    });
    // Some inactive, and some with opening hours of their own, shorter or longer than the center's.
    let rooms = ROOMS.map(|id| {
        let mut room = vec![
            ("id", id.into()),
            ("name", id.into()),
            ("childCount", number(4.0)),
            ("ageGroupIds", list(vec!["g".into()])),
        ];
        if r.chance(0.15) {
            room.push(("active", false.into()));
        }
        if r.chance(0.2) {
            room.push(("openTime", time(r.int(6, 11) * 60)));
        }
        if r.chance(0.2) {
            room.push(("closeTime", time(r.int(13, 19) * 60)));
        }
        record(room)
    });
    let data = record(vec![
        (
            "center",
            record(vec![
                ("openTime", "07:00".into()),
                ("closeTime", "18:00".into()),
                (
                    "openWeekdays",
                    list(open.into_iter().map(Value::from).collect()),
                ),
                ("cycleWeeks", cycle.into()),
                ("weekMarks", marks),
                ("specialDays", special_days),
            ]),
        ),
        (
            "ageGroups",
            parse(r#"[{ "id": "g", "name": "Twos", "childrenPerTeacher": 4 }]"#).unwrap(),
        ),
        ("rooms", list(rooms.to_vec())),
        ("teachers", list(teachers.to_vec())),
        ("usualBlocks", list(blocks)),
        ("meetings", meetings),
        ("programs", programs),
        ("programDays", program_days),
        ("covers", covers),
        ("dayChanges", day_changes),
        ("absences", absences),
        ("notHere", not_here),
    ]);
    (data, dates)
}

fn people() -> Value {
    list(PEOPLE.map(Value::from).to_vec())
}

/// Each person's stretches on a day of a plan, joined where they meet, as text.
fn planned(plan: &Value) -> Vec<Vec<(String, String)>> {
    let teachers = plan.get("teachers");
    let of = |id: &&str| {
        let mut out: Vec<(String, String)> = Vec::new();
        let mut people = teachers.as_array().unwrap().iter();
        let person = people.find(|t| t.get("teacherId").is(id)).unwrap();
        for s in person.get("segments").as_array().unwrap() {
            let (start, end) = (s.get("start").to_text(), s.get("end").to_text());
            match out.last_mut() {
                Some(last) if last.1 == start => last.1 = end,
                _ => out.push((start, end)),
            }
        }
        out
    };
    PEOPLE.iter().map(of).collect()
}

/// The days compared: each of the first months, and around every date in the records from the first on, the
/// week each side and a turn of the longest cycle later.
fn days(dates: &Dates) -> BTreeSet<String> {
    let mut out: BTreeSet<String> = (0..IN_A_ROW).map(|n| add_days(FIRST, n)).collect();
    for date in &dates.seen {
        for n in (-8..=8).chain(54..=58) {
            let day = add_days(date, n);
            if day.as_str() >= FIRST {
                out.insert(day);
            }
        }
    }
    out
}

#[test]
fn the_kept_form_is_the_plan_on_every_day() {
    let (mut compared, mut taken, mut single, mut stretches) = (0, 0, 0, 0);
    let mut weeks = BTreeSet::new();
    for seed in 1..=CENTERS {
        let (data, dates) = center(seed);
        let kept = said("takenFrom", &[data.clone(), people(), FIRST.into()]);
        let kept = kept.as_array().unwrap();
        for k in kept {
            single += k.get("days").as_array().unwrap().len();
            for s in k.get("stretches").as_array().unwrap() {
                stretches += 1;
                weeks.insert(s.get("weeks").as_array().unwrap().len());
            }
        }
        let bare = data
            .with("absences", list(vec![]))
            .with("notHere", list(vec![]));
        for day in days(&dates) {
            let day = Value::from(day);
            let plan = planned(&said("planDay", &[bare.clone(), day.clone()]));
            for (i, want) in plan.iter().enumerate() {
                let opened = said("takenBetween", &[kept[i].clone(), day.clone(), day.clone()]);
                let got: Vec<(String, String)> = opened
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|t| (t.get("start").to_text(), t.get("end").to_text()))
                    .collect();
                assert_eq!(
                    &got,
                    want,
                    "seed {seed}, {} on {}:\n{}\n{}",
                    PEOPLE[i],
                    day.to_text(),
                    encode(&kept[i]),
                    encode(&data)
                );
                compared += 1;
                taken += usize::from(!want.is_empty());
            }
        }
    }
    // The run says something: many days taken, many single days and stretches, and every length of cycle.
    println!(
        "{compared} days compared, {taken} taken; {stretches} stretches, {single} single days"
    );
    assert!(taken > 15_000 && single > 400 && stretches > 700);
    assert_eq!(
        weeks.into_iter().collect::<Vec<_>>(),
        [1, 2, 3, 4, 5, 6, 7, 8]
    );
}

/// R39 beside R62: the times an absence with one time counts are inside what is taken when they are a
/// shift's, and never when no shift lies that way (they run to the day's start or end).
#[test]
fn an_absence_with_one_time_is_inside_what_is_taken_when_a_shift_is() {
    let (mut inside, mut outside) = (0, 0);
    for seed in 1..=CENTERS {
        let (data, _) = center(seed);
        for absence in data.get("absences").as_array().unwrap() {
            let date = absence.get("date");
            let plan = said("planDay", &[data.clone(), date.clone()]);
            for p in plan.get("problems").as_array().unwrap() {
                if !p.get("kind").is("oneTimeAbsence") {
                    continue;
                }
                let ids = list(vec![p.get("teacherId")]);
                let taken = said("takenOn", &[data.clone(), ids, date.clone()]);
                let times = taken.as_array().unwrap()[0].get("times");
                let within =
                    times.as_array().unwrap().iter().any(|t| {
                        t.get("start").le(&p.get("start")) && p.get("end").le(&t.get("end"))
                    });
                assert_eq!(
                    within,
                    p.get("shift").truthy(),
                    "seed {seed}: {}",
                    encode(p)
                );
                if within { inside += 1 } else { outside += 1 }
            }
        }
    }
    println!("{inside} inside what is taken, {outside} not");
    assert!(inside > 20 && outside > 20);
}

/// FNV-1a, enough to tell one set of answers from another.
fn fingerprint(answers: &[String]) -> String {
    let mut hash = 0xcbf2_9ce4_8422_2325_u64;
    for byte in answers.iter().flat_map(|a| a.bytes().chain(*b"\n")) {
        hash = (hash ^ u64::from(byte)).wrapping_mul(0x0100_0000_01b3);
    }
    format!("{hash:016x}")
}

/// R63: what is kept was worked out by some version of the rules. If the answers change and the version
/// doesn't, a center goes on using times the rules no longer give, and nothing says so.
#[test]
fn answers_that_change_raise_the_version() {
    let answers: Vec<String> = (1..=60)
        .map(|seed| {
            let (data, _) = center(seed);
            let kept = said("takenFrom", &[data, people(), FIRST.into()]);
            let what = |k: &Value| encode(k).replace(&format!(r#""version":{TAKEN_VERSION},"#), "");
            kept.as_array().unwrap().iter().map(what).collect()
        })
        .collect();
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/taken/answers.json");
    let recorded = parse(&std::fs::read_to_string(path).unwrap()).unwrap();
    let recorded = recorded.get("versions");
    let versions = recorded.as_object().unwrap();
    let now = fingerprint(&answers);
    let same = versions.get(&TAKEN_VERSION.to_string());
    assert!(
        same.is_some_and(|v| v.is(&now)),
        "What the rules answer for when people are taken has changed. If the rules changed, raise \
         TAKEN_VERSION (src/taken.rs) and add its line, \"{}\": \"{now}\", to {path}, so \
         every center works its kept times out again. Only if this test's centers changed, and the rules \
         did not, put {now} in place of version {TAKEN_VERSION}'s.",
        TAKEN_VERSION + 1
    );
}
