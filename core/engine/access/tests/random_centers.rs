//! Thousands of small made-up centers from fixed seeds, broken ones included, each asked every question
//! and held to a second version of the contract (docs/engineering/access-question.md) kept here.
//!
//! The second version is slow and plain, and goes the other way about it: it first works out the whole
//! center (every user who counts, every part whose chain holds, every date there is), then spreads what
//! each user holds down to the parts under it, and only then looks the question up. The crate reads one
//! user and walks up from one part. So a mistake in one is unlikely to be in the other.

use std::collections::{BTreeMap, BTreeSet};

use kvell_access::may;
use kvell_rules::Value;
use kvell_rules::json::encode;
use kvell_rules::value::{Object, list, number, record, text};

// ---------- The second version ----------

/// Every date from 1999 to 2101, in order, counted out day by day. The centers use no real date outside it.
struct Calendar(BTreeMap<String, usize>);

impl Calendar {
    fn count_out() -> Calendar {
        let mut dates = BTreeMap::new();
        for year in 1999..=2101 {
            // 2100 is the only year here that a fourth year skips.
            let february = if year % 4 == 0 && year != 2100 {
                29
            } else {
                28
            };
            let months = [31, february, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
            for (month, days) in months.into_iter().enumerate() {
                for day in 1..=days {
                    let next = dates.len();
                    dates.insert(format!("{year}-{:02}-{day:02}", month + 1), next);
                }
            }
        }
        Calendar(dates)
    }

    fn day(&self, value: &Value) -> Option<usize> {
        self.0.get(value.as_str()?).copied()
    }

    /// Whether a holder or a let-in runs on a day.
    fn runs(&self, entry: &Object, day: usize) -> bool {
        let Some(from) = self.day(&field(entry, "From")) else {
            return false;
        };
        let to = match field(entry, "To") {
            Value::Undefined | Value::Null => usize::MAX,
            other => match self.day(&other) {
                Some(to) => to,
                None => return false,
            },
        };
        (from..=to).contains(&day)
    }
}

fn field(of: &Object, name: &str) -> Value {
    of.get(name).cloned().unwrap_or(Value::Undefined)
}

fn id(value: Value) -> Option<String> {
    match value {
        Value::String(s) if !s.is_empty() => Some(s.to_string()),
        _ => None,
    }
}

fn records(of: Option<&Object>, name: &str) -> Vec<Object> {
    match of.map(|of| field(of, name)) {
        Some(Value::Array(items)) => items
            .iter()
            .filter_map(|item| match item {
                Value::Object(o) => Some((**o).clone()),
                _ => None,
            })
            .collect(),
        _ => Vec::new(),
    }
}

/// A center worked out whole, for one day.
struct Worked {
    /// Every user who counts, and their person.
    person: BTreeMap<String, String>,
    super_admins: BTreeSet<String>,
    /// The person of everyone marked super and not removed, whether or not they count; None can't be read.
    marked: Vec<Option<String>>,
    /// How many entries in `parts` have each id.
    times: BTreeMap<String, usize>,
    /// Every part whose chain isn't broken.
    sound: BTreeSet<String>,
    /// Each user who counts, and every part they are in charge of.
    in_charge: BTreeMap<String, BTreeSet<String>>,
    /// The same for the parts they are let in to.
    let_in: BTreeMap<String, BTreeSet<String>>,
}

fn work_out(center: &Value, day: usize, calendar: &Calendar) -> Worked {
    let center = center.as_object();
    let not_removed = |u: &Object| {
        matches!(
            field(u, "Removed"),
            Value::Undefined | Value::Null | Value::Bool(false)
        )
    };
    let marked_super = |u: &Object| matches!(field(u, "Super"), Value::Bool(true));

    let users = records(center, "users");
    let mut person = BTreeMap::new();
    let mut super_admins = BTreeSet::new();
    let mut marked = Vec::new();
    for (i, user) in users.iter().enumerate() {
        if marked_super(user) && not_removed(user) {
            marked.push(id(field(user, "Person")));
        }
        let (Some(name), Some(who)) = (id(field(user, "Id")), id(field(user, "Person"))) else {
            continue;
        };
        let held_by_another = users
            .iter()
            .enumerate()
            .any(|(j, other)| i != j && id(field(other, "Id")).as_ref() == Some(&name));
        if held_by_another || !not_removed(user) {
            continue;
        }
        if marked_super(user) {
            super_admins.insert(name.clone());
        }
        person.insert(name, who);
    }

    let parts = records(center, "parts");
    let mut times = BTreeMap::new();
    for part in &parts {
        if let Some(name) = id(field(part, "Id")) {
            *times.entry(name).or_insert(0) += 1;
        }
    }
    // A part's chain holds when it has nothing above it, or what it is under is a part whose chain holds.
    // Start from the tops and go on until a round adds nothing: a loop is never reached.
    let mut sound = BTreeSet::new();
    let mut under: BTreeMap<String, Vec<String>> = BTreeMap::new();
    loop {
        let before = sound.len();
        for part in &parts {
            let Some(name) = id(field(part, "Id")) else {
                continue;
            };
            if times[&name] != 1 || sound.contains(&name) {
                continue;
            }
            match field(part, "Under") {
                Value::Undefined | Value::Null => {
                    sound.insert(name);
                }
                Value::String(above) if sound.contains(&*above) => {
                    under
                        .entry(above.to_string())
                        .or_default()
                        .push(name.clone());
                    sound.insert(name);
                }
                _ => {}
            }
        }
        if sound.len() == before {
            break;
        }
    }
    // Someone given a part is given everything under it.
    let spread = |given: Vec<(Value, Value)>| {
        let mut reach: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
        for (user, part) in given {
            let (Some(user), Some(part)) = (id(user), id(part)) else {
                continue;
            };
            if !person.contains_key(&user) || !sound.contains(&part) {
                continue;
            }
            let theirs = reach.entry(user).or_default();
            let mut to_give = vec![part];
            while let Some(part) = to_give.pop() {
                to_give.extend(under.get(&part).cloned().unwrap_or_default());
                theirs.insert(part);
            }
        }
        reach
    };
    let mut held = Vec::new();
    for position in records(center, "positions") {
        for holder in records(Some(&position), "Holders") {
            if calendar.runs(&holder, day) {
                held.push((field(&holder, "User"), field(&position, "Part")));
            }
        }
    }
    let let_ins = records(center, "letIns")
        .iter()
        .filter(|l| calendar.runs(l, day))
        .map(|l| (field(l, "User"), field(l, "Part")))
        .collect();
    let in_charge = spread(held);
    let let_in = spread(let_ins);
    Worked {
        person,
        super_admins,
        marked,
        times,
        in_charge,
        let_in,
        sound,
    }
}

/// The contract's table of actions, row by row, looked up in the center worked out whole.
fn expected(center: &Worked, user: &Value, action: &Value) -> &'static str {
    let Some(me) = id(user.clone()).filter(|me| center.person.contains_key(me)) else {
        return "no";
    };
    let Value::Object(action) = action else {
        return "no";
    };
    let asked = |name: &str| id(field(action, name));
    let reaches = |reach: &BTreeMap<String, BTreeSet<String>>, user: &str, part: &str| {
        reach.get(user).is_some_and(|parts| parts.contains(part))
    };
    let super_admin = center.super_admins.contains(&me);
    let my_person = Some(center.person[&me].clone());
    let only_one = super_admin && center.marked.iter().all(|person| *person == my_person);
    let last = |user: &String| center.super_admins == BTreeSet::from([user.clone()]);
    let yes = match field(action, "do").as_str().unwrap_or("") {
        "open" => asked("part").is_some_and(|part| {
            reaches(&center.in_charge, &me, &part) || reaches(&center.let_in, &me, &part)
        }),
        "name" => asked("part").is_some_and(|part| {
            reaches(&center.in_charge, &me, &part)
                || reaches(&center.let_in, &me, &part)
                || (super_admin && center.times.get(&part) == Some(&1))
        }),
        "ask" => asked("part").is_some_and(|part| {
            let anyone = center.in_charge.values().any(|parts| parts.contains(&part));
            reaches(&center.in_charge, &me, &part)
                || (center.sound.contains(&part) && super_admin && (!anyone || only_one))
        }),
        "decide" => {
            let asker = asked("askedBy").and_then(|asker| center.person.get(&asker).cloned());
            let for_person = asked("forPerson");
            if !super_admin || asker.is_none() || for_person.is_none() {
                false
            } else if asker == my_person || for_person == my_person {
                return if only_one { "alone" } else { "no" };
            } else {
                true
            }
        }
        "runAccess" | "erase" => super_admin,
        "remove" => {
            super_admin
                && asked("user")
                    .is_some_and(|user| center.person.contains_key(&user) && !last(&user))
        }
        "stepDown" => {
            super_admin
                && asked("user")
                    .is_some_and(|user| center.super_admins.contains(&user) && !last(&user))
        }
        _ => false,
    };
    if yes { "yes" } else { "no" }
}

// ---------- The made-up centers ----------

/// Numbers that look random and are the same on every run (SplitMix64).
struct Dice(u64);

impl Dice {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ (z >> 31)
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    fn percent(&mut self, chance: usize) -> bool {
        self.below(100) < chance
    }
    fn pick<'a, T>(&mut self, from: &'a [T]) -> &'a T {
        &from[self.below(from.len())]
    }
}

const TODAY: &str = "2028-02-29";
const PARTS: [&str; 7] = ["c", "kids", "twos", "threes", "camp", "art", "pool"];
const USERS: [&str; 5] = ["u1", "u2", "u3", "u4", "u5"];
const PEOPLE: [&str; 4] = ["p1", "p2", "p3", "p4"];
const ACTIONS: [&str; 8] = [
    "open",
    "name",
    "ask",
    "decide",
    "runAccess",
    "erase",
    "remove",
    "stepDown",
];

/// Something where it doesn't belong: every kind of value, and texts that are nearly right.
fn odd(dice: &mut Dice) -> Value {
    match dice.below(16) {
        0 => Value::Undefined,
        1 => Value::Null,
        2 => Value::Bool(true),
        3 => Value::Bool(false),
        4 => number(*dice.pick(&[0.0, 1.0, -1.5, f64::NAN, f64::INFINITY])),
        5 => text(""),
        6 => text(" "),
        7 => list(vec![]),
        8 => list(vec![text(dice.pick(&PARTS)), text(dice.pick(&USERS))]),
        9 => record(vec![]),
        10 => record(vec![("Id", text(dice.pick(&USERS)))]),
        11 => text(&dice.pick(&PARTS).to_uppercase()),
        12 => text(&format!("{} ", dice.pick(&USERS))),
        13 => text(dice.pick(&[
            "true",
            "false",
            "null",
            "constructor",
            "__proto__",
            "é",
            "\u{1f600}",
        ])),
        14 => text(dice.pick(&PEOPLE)),
        _ => text(dice.pick(&PARTS)),
    }
}

/// One of these texts, or now and then (`mess` in a hundred) something odd.
fn one_of(dice: &mut Dice, mess: usize, from: &[&str]) -> Value {
    if dice.percent(mess) {
        odd(dice)
    } else {
        text(dice.pick(from))
    }
}

fn date(dice: &mut Dice, mess: usize, from: &[&str]) -> Value {
    const NOT_REAL: [&str; 16] = [
        "2027-02-29",
        "2100-02-29",
        "2028-02-30",
        "2028-04-31",
        "2028-00-10",
        "2028-13-01",
        "2028-01-00",
        "2028-01-32",
        "2028-2-29",
        "2028-02-29 ",
        " 2028-02-29",
        "2028/02/29",
        "20280229",
        "2028-02-29T00:00:00Z",
        "+028-02-29",
        "2028-02-2é",
    ];
    if dice.percent(mess) {
        if dice.percent(70) {
            text(dice.pick(&NOT_REAL))
        } else {
            odd(dice)
        }
    } else {
        text(dice.pick(from))
    }
}

/// A holder or a let-in: mostly running today, sometimes over or not begun.
fn running(dice: &mut Dice, mess: usize, mut fields: Vec<(&'static str, Value)>) -> Value {
    let from = [
        "2000-02-29",
        "2027-12-31",
        "2028-02-28",
        TODAY,
        "2028-03-01",
    ];
    let to = ["2028-02-28", TODAY, "2028-03-01", "2099-12-31"];
    fields.push(("From", date(dice, mess, &from)));
    match dice.below(5) {
        0 => {}
        1 | 2 => fields.push(("To", Value::Null)),
        _ => fields.push(("To", date(dice, mess, &to))),
    }
    record(fields)
}

/// A list's items, now and then with one twice, one that isn't a record, or no list at all.
fn listed(dice: &mut Dice, mess: usize, mut items: Vec<Value>) -> Value {
    if !items.is_empty() && dice.percent(mess) {
        let twice = dice.pick(&items).clone();
        items.insert(dice.below(items.len() + 1), twice);
    }
    if dice.percent(mess) {
        items.insert(dice.below(items.len() + 1), odd(dice));
    }
    if dice.percent(mess / 4) {
        return odd(dice);
    }
    list(items)
}

fn made_up_center(dice: &mut Dice) -> Value {
    // A third are sound, a third have a mistake or two, a third are a mess.
    let mess = *dice.pick(&[0, 4, 20]);

    let count = dice.below(PARTS.len() + 1);
    let mut parts = Vec::new();
    for i in 0..count {
        let above = if i == 0 || dice.percent(10) {
            Value::Null
        } else if dice.percent(mess) {
            // Any part at all, itself or one not there included: loops and broken chains.
            text(dice.pick(&PARTS))
        } else {
            text(PARTS[dice.below(i)])
        };
        let mut part = vec![("Id", one_of(dice, mess / 2, &PARTS[i..=i]))];
        if !above.is_null() || dice.percent(50) {
            part.push((
                "Under",
                if dice.percent(mess / 2) {
                    odd(dice)
                } else {
                    above
                },
            ));
        }
        parts.push(record(part));
    }
    // The order they come in says nothing.
    for i in (1..parts.len()).rev() {
        parts.swap(i, dice.below(i + 1));
    }

    let supers = *dice.pick(&[10, 25, 60]);
    let mut users = Vec::new();
    for user in USERS.iter().take(dice.below(USERS.len()) + 1) {
        let mut fields = vec![
            ("Id", one_of(dice, mess / 2, &[user])),
            ("Person", one_of(dice, mess / 2, &PEOPLE)),
        ];
        if dice.percent(80) {
            let is_super = Value::Bool(dice.percent(supers));
            fields.push((
                "Super",
                if dice.percent(mess) {
                    odd(dice)
                } else {
                    is_super
                },
            ));
        }
        if dice.percent(60) {
            let removed = Value::Bool(dice.percent(15));
            fields.push((
                "Removed",
                if dice.percent(mess) {
                    odd(dice)
                } else {
                    removed
                },
            ));
        }
        users.push(record(fields));
    }

    let mut positions = Vec::new();
    for i in 0..dice.below(4) {
        let holders = (0..dice.below(3))
            .map(|_| {
                let user = one_of(dice, mess, &USERS);
                running(dice, mess, vec![("User", user)])
            })
            .collect();
        positions.push(record(vec![
            ("Id", text(&format!("h{i}"))),
            ("Part", one_of(dice, mess, &PARTS)),
            ("Holders", listed(dice, mess, holders)),
        ]));
    }
    let let_ins = (0..dice.below(4))
        .map(|_| {
            let user = one_of(dice, mess, &USERS);
            let part = one_of(dice, mess, &PARTS);
            running(dice, mess, vec![("User", user), ("Part", part)])
        })
        .collect();

    if dice.percent(mess / 8) {
        return odd(dice);
    }
    let mut center = Vec::new();
    for (name, items) in [
        ("parts", parts),
        ("users", users),
        ("positions", positions),
        ("letIns", let_ins),
    ] {
        if !dice.percent(mess / 4) {
            center.push((name, listed(dice, mess, items)));
        }
    }
    record(center)
}

/// Every action on everything there is to do it to, and a few that can't be read.
fn actions(dice: &mut Dice) -> Vec<Value> {
    let mut all = Vec::new();
    for act in ["open", "name", "ask"] {
        for part in PARTS {
            all.push(record(vec![("do", text(act)), ("part", text(part))]));
        }
        all.push(record(vec![("do", text(act)), ("part", odd(dice))]));
        all.push(record(vec![("do", text(act))]));
    }
    for asker in USERS {
        for person in PEOPLE {
            all.push(record(vec![
                ("do", text("decide")),
                ("askedBy", text(asker)),
                ("forPerson", text(person)),
            ]));
        }
        all.push(record(vec![
            ("do", text("decide")),
            ("askedBy", text(asker)),
            ("forPerson", odd(dice)),
        ]));
    }
    all.push(record(vec![
        ("do", text("decide")),
        ("askedBy", odd(dice)),
        ("forPerson", text(dice.pick(&PEOPLE))),
    ]));
    for act in ["remove", "stepDown"] {
        for user in USERS {
            all.push(record(vec![("do", text(act)), ("user", text(user))]));
        }
        all.push(record(vec![("do", text(act)), ("user", odd(dice))]));
    }
    all.push(record(vec![("do", text("runAccess"))]));
    all.push(record(vec![("do", text("erase"))]));
    all.push(record(vec![("do", text("Open")), ("part", text("c"))]));
    all.push(record(vec![("do", odd(dice)), ("part", text("c"))]));
    all.push(record(vec![("part", text("c"))]));
    all.push(odd(dice));
    all
}

#[test]
fn random_centers_get_the_answers_the_contract_written_a_second_way_gives() {
    let calendar = Calendar::count_out();
    // How often each action got each answer, so a run that hardly asked anything can't pass.
    let mut seen: BTreeMap<(String, &str), usize> = BTreeMap::new();
    for seed in 1..=4000 {
        let mut dice = Dice(seed);
        let center = made_up_center(&mut dice);
        let days = [
            text(TODAY),
            date(&mut dice, 50, &["2028-02-28", "2028-03-01", "2050-06-15"]),
        ];
        let actions = actions(&mut dice);
        let mut users: Vec<Value> = USERS.iter().map(|u| text(u)).collect();
        users.push(odd(&mut dice));
        for day in &days {
            let worked = calendar.day(day).map(|on| work_out(&center, on, &calendar));
            for user in &users {
                for action in &actions {
                    let should = worked
                        .as_ref()
                        .map_or("no", |worked| expected(worked, user, action));
                    let answer = may(&center, user, action, day).text();
                    assert_eq!(
                        answer,
                        should,
                        "seed {seed}: may({}, {}, {}, {})",
                        encode(&center),
                        encode(user),
                        encode(action),
                        encode(day)
                    );
                    if let Some(act) = action.get("do").as_str() {
                        *seen.entry((act.to_string(), answer)).or_default() += 1;
                    }
                }
            }
        }
    }
    for act in ACTIONS {
        for answer in ["yes", "no"] {
            let times = seen.get(&(act.to_string(), answer)).copied().unwrap_or(0);
            assert!(times >= 1000, "{act} was answered {answer} {times} times.");
        }
    }
    let alone: Vec<_> = seen.iter().filter(|((_, a), _)| *a == "alone").collect();
    assert!(
        matches!(alone[..], [((act, _), times)] if act == "decide" && *times >= 1000),
        "{alone:?}"
    );
}
