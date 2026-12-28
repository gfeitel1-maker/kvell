//! Thousands of small made-up centers from fixed seeds, faulty ones included, each moved over with nothing
//! answered, then with whatever is asked answered at random until nothing is. Every answer is held to a second
//! version of the page (docs/engineering/access-move.md) kept here.
//!
//! The second version is slow and plain: it goes over every person and location one pair at a time, reads the
//! page's tables row by row for that pair alone, and makes no records. The crate makes the records and asks the
//! question of them. So each difference it gives is one the page's rows give too, or the move stops.

use std::collections::{BTreeMap, BTreeSet};

use kvell_access::{Answer, may, move_over};
use kvell_rules::Value;
use kvell_rules::json::encode;
use kvell_rules::value::{list, record, text};

mod support;
use support::equal;

/// The same numbers for the same seed, everywhere (splitmix64).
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

const PEOPLE: [&str; 6] = ["u1", "u2", "u3", "u4", "u5", "u6"];
const LOCATIONS: [&str; 4] = ["birch", "camp", "oak", "pine"];
const DAY: &str = "2027-03-02";

// ---------- Reading, the plain way ----------

fn items(of: &Value, name: &str) -> Vec<Value> {
    of.get(name).as_array().unwrap_or_default().to_vec()
}

fn word(of: &Value, name: &str) -> String {
    of.get(name).as_str().unwrap_or("").to_string()
}

fn is(of: &Value, name: &str) -> bool {
    matches!(of.get(name), Value::Bool(true))
}

/// What was answered yes or no of someone, if it was.
fn said(answers: &Value, name: &str, user: &str) -> Option<bool> {
    let all = items(answers, name);
    all.iter()
        .find(|a| word(a, "User") == user)
        .map(|a| is(a, "Yes"))
}

fn why_today(facts: &Value, user: &str, location: &str) -> Vec<String> {
    let all = items(facts, "Opens");
    let one = all
        .iter()
        .find(|o| word(o, "User") == user && word(o, "Location") == location);
    let how = one.map(|o| items(o, "How")).unwrap_or_default();
    how.iter().map(Value::to_text).collect()
}

fn place_said(answers: &Value, user: &str, location: &str) -> String {
    let all = items(answers, "Places");
    let one = all
        .iter()
        .find(|p| word(p, "User") == user && word(p, "Location") == location);
    one.map(|p| word(p, "As")).unwrap_or_default()
}

// ---------- The second version ----------

/// What the page's rows say of one person and one location, or of a person alone.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Row {
    /// It must be answered first: `keep`, `super` or `place`.
    Ask(&'static str),
    WholeCenter,
    InCharge,
    LetIn,
    Not,
}

fn opens_anything(facts: &Value, user: &str) -> bool {
    LOCATIONS
        .iter()
        .any(|location| !why_today(facts, user, location).is_empty())
}

/// The rows on a person alone; None when it is for each location to say.
fn row_of_person(facts: &Value, answers: &Value, p: &Value) -> Option<Row> {
    let user = word(p, "Id");
    let uses = word(p, "Uses");
    let keep = said(answers, "Keep", &user);
    if p.get("Name").is_null() || uses == "no" || keep == Some(false) {
        return Some(Row::Not);
    }
    let their_answer_is_needed =
        uses == "unknown" || ((is(p, "Mail") || is(p, "Runner")) && opens_anything(facts, &user));
    if uses == "otherSet" || (their_answer_is_needed && keep.is_none()) {
        return Some(Row::Ask("keep"));
    }
    if is(p, "Old") {
        return match said(answers, "Supers", &user) {
            None => Some(Row::Ask("super")),
            Some(true) => Some(Row::WholeCenter),
            Some(false) => None,
        };
    }
    None
}

fn row(facts: &Value, answers: &Value, p: &Value, location: &str) -> Row {
    if let Some(row) = row_of_person(facts, answers, p) {
        return row;
    }
    let user = word(p, "Id");
    let place = place_said(answers, &user, location);
    let today = why_today(facts, &user, location);
    let has = |reason: &str| today.iter().any(|r| r == reason);
    if has("salesforce") || has("look") {
        return match place.as_str() {
            "letIn" => Row::LetIn,
            "leaveOut" => Row::Not,
            _ => Row::Ask("place"),
        };
    }
    let given = if has("owns") || has("everyone") {
        Row::InCharge
    } else if has("chosen") {
        Row::LetIn
    } else {
        return Row::Not;
    };
    match place.as_str() {
        "inCharge" => Row::InCharge,
        "letIn" => Row::LetIn,
        _ => given,
    }
}

/// Everything the page says of a move but its records.
struct Expected {
    asks: Vec<String>,
    /// Location, person, today, after and why; "-" for no such field, "?" for one that is null.
    opens: Vec<[String; 5]>,
    supers: BTreeSet<String>,
    /// Everyone brought over, and everyone who is the same person.
    over: BTreeMap<String, BTreeSet<String>>,
    left_out: Vec<String>,
}

fn expected(facts: &Value, answers: &Value) -> Expected {
    let people = items(facts, "People");
    let locations: Vec<String> = items(facts, "Locations")
        .iter()
        .map(|l| word(l, "Id"))
        .collect();
    let id = |p: &Value| word(p, "Id");
    let rows = |p: &Value| -> Vec<Row> {
        let each = locations.iter();
        each.map(|location| row(facts, answers, p, location))
            .collect()
    };
    let mut asks: BTreeMap<&str, Vec<String>> = BTreeMap::new();
    let mut ask = |what: &'static str, about: String| asks.entry(what).or_default().push(about);

    let mut waiting = BTreeSet::new();
    for p in &people {
        if let Some(Row::Ask(what)) = row_of_person(facts, answers, p) {
            ask(what, id(p));
            waiting.insert(id(p));
            continue;
        }
        for (location, row) in locations.iter().zip(rows(p)) {
            if row == Row::Ask("place") {
                ask("place", format!("{} {location}", id(p)));
                waiting.insert(id(p));
            }
        }
    }
    let settled = waiting.is_empty();
    let is_over = |p: &Value| {
        row_of_person(facts, answers, p) == Some(Row::WholeCenter)
            || (!waiting.contains(&id(p)) && rows(p).iter().any(|r| *r != Row::Not))
    };
    let over: Vec<&Value> = people.iter().filter(|p| is_over(p)).collect();

    // Who is one person: spread what was said until a round adds nothing.
    let mut groups: BTreeMap<String, BTreeSet<String>> = people
        .iter()
        .map(|p| (id(p), BTreeSet::from([id(p)])))
        .collect();
    let same: Vec<(String, String, bool)> = items(answers, "Same")
        .iter()
        .map(|s| {
            let users = items(s, "Users");
            (users[0].to_text(), users[1].to_text(), is(s, "Yes"))
        })
        .filter(|(a, b, _)| groups.contains_key(a) && groups.contains_key(b))
        .collect();
    loop {
        let before = groups.clone();
        for (a, b, _) in same.iter().filter(|(_, _, yes)| *yes) {
            let both: BTreeSet<String> = groups[a].union(&groups[b]).cloned().collect();
            for one in &both {
                groups.insert(one.clone(), both.clone());
            }
        }
        if groups == before {
            break;
        }
    }
    let alike = |a: &Value, b: &Value, field: &str| {
        let (a, b) = (word(a, field), word(b, field));
        !a.is_empty() && a.eq_ignore_ascii_case(&b)
    };
    let are_over: BTreeSet<String> = over.iter().map(|p| id(p)).collect();
    for (i, a) in people.iter().enumerate() {
        for b in &people[i + 1..] {
            let (one, two) = (id(a), id(b));
            let is_pair = |x: &str, y: &str| (x, y) == (&*one, &*two) || (y, x) == (&*one, &*two);
            let answer = same
                .iter()
                .find(|(x, y, _)| is_pair(x, y))
                .map(|(_, _, yes)| *yes);
            let are_one = groups[&one].contains(&two);
            let looks_it = alike(a, b, "Name") || alike(a, b, "Email");
            // It matters only where it makes two brought over one person.
            let is_said_wrong = are_one
                && answer == Some(false)
                && groups[&one].intersection(&are_over).count() > 1;
            let are_both_over = are_over.contains(&one) && are_over.contains(&two);
            if is_said_wrong || (looks_it && !are_one && answer.is_none() && are_both_over) {
                ask("same", format!("{one} {two}"));
            }
        }
    }

    // The first super admins.
    let confirmed: BTreeSet<String> = over
        .iter()
        .filter(|p| row_of_person(facts, answers, p) == Some(Row::WholeCenter))
        .map(|p| id(p))
        .collect();
    let named = over.iter().map(|p| id(p));
    let named = named.filter(|user| said(answers, "Supers", user) == Some(true));
    let supers: BTreeSet<String> = if confirmed.is_empty() && settled {
        named.collect()
    } else {
        confirmed
    };
    if settled {
        let persons: BTreeSet<&BTreeSet<String>> = supers.iter().map(|s| &groups[s]).collect();
        let came_in = |p: &&Value| supers.contains(&id(p)) && is(p, "CameIn");
        match persons.len() {
            0 => ask("nameSuper", String::new()),
            1 if !is(answers, "One") => ask("one", String::new()),
            _ => {}
        }
        if !supers.is_empty() && !over.iter().any(came_in) {
            ask("comeIn", String::new());
        }
    }

    // Each person and location, today and after.
    let mut opens = Vec::new();
    for (at, location) in locations.iter().enumerate() {
        for p in &people {
            let today = why_today(facts, &id(p), location);
            let row = if is_over(p) {
                rows(p)[at].clone()
            } else {
                Row::Not
            };
            let after = match row {
                Row::WholeCenter => "above",
                Row::InCharge => "inCharge",
                Row::LetIn => "letIn",
                Row::Not | Row::Ask(_) => "-",
            };
            let is_yes = |g: &Value| word(g, "User") == id(p) && word(g, "Location") == *location;
            let uses = word(p, "Uses");
            let can_come = uses == "yes" || uses == "unknown";
            let only_old = today == ["old"];
            let from_salesforce = today == ["salesforce"] || today == ["look"];
            let left_out_here =
                from_salesforce && place_said(answers, &id(p), location) == "leaveOut";
            let refused = is(p, "Old") && said(answers, "Supers", &id(p)) == Some(false);
            let why = match (today.is_empty(), after) {
                (true, "-") => continue,
                (false, "-") if waiting.contains(&id(p)) => "?",
                (false, "-") if p.get("Name").is_null() => "noName",
                (false, "-") if said(answers, "Keep", &id(p)) == Some(false) => "leftOut",
                (false, "-") if left_out_here => "leftOut",
                (false, "-") if can_come && refused && only_old => "notSuper",
                (false, "-") => "?",
                (false, _) => "-",
                (true, _) if items(answers, "Gains").iter().any(is_yes) => "gain",
                (true, _) => {
                    ask("gain", format!("{} {location}", id(p)));
                    "?"
                }
            };
            let fields = [location, &id(p), &today.join("+"), after, why];
            opens.push(fields.map(str::to_string));
        }
    }

    // The center's own.
    let places = items(facts, "Locations");
    let zones: BTreeSet<String> = places.iter().map(|l| word(l, "Zone")).collect();
    if (zones.len() != 1 || zones.contains("")) && word(answers, "Zone").is_empty() {
        ask("zone", String::new());
    }
    let only_name = places.len() == 1 && !word(&places[0], "Name").is_empty();
    if answers.get("Name").is_nullish() && !only_name {
        ask("name", String::new());
    }
    for place in places.iter().filter(|l| word(l, "Name").is_empty()) {
        ask("location", word(place, "Id"));
    }

    let left_out = people.iter().filter(|p| {
        let is_someone = !p.get("Name").is_null() && word(p, "Uses") != "no";
        let is_told = said(answers, "Keep", &id(p)) == Some(false);
        is_someone
            && !is_over(p)
            && !waiting.contains(&id(p))
            && (is_told || opens_anything(facts, &id(p)))
    });
    let order = [
        "keep",
        "place",
        "super",
        "nameSuper",
        "one",
        "same",
        "gain",
        "zone",
        "name",
        "title",
        "location",
        "comeIn",
    ];
    let asks = order.iter().flat_map(|what| {
        let about = asks.get(what).cloned().unwrap_or_default();
        about
            .into_iter()
            .map(move |about| format!("{what} {about}").trim().to_string())
    });
    Expected {
        asks: asks.collect(),
        opens,
        supers,
        left_out: left_out.map(id).collect(),
        over: over
            .iter()
            .map(|p| {
                let same = groups[&id(p)].intersection(&are_over);
                (id(p), same.cloned().collect())
            })
            .collect(),
    }
}

// ---------- The made-up centers ----------

fn made_up_facts(dice: &mut Dice) -> Value {
    let is_cloudflare = dice.percent(35);
    let is_faulty = dice.percent(10);
    let mut locations = Vec::new();
    for id in &LOCATIONS[..dice.below(LOCATIONS.len() * 8 + 1).div_ceil(8)] {
        let zone = if dice.percent(6) {
            Value::Null
        } else {
            text("America/New_York")
        };
        let name = if dice.percent(1) {
            Value::Null
        } else {
            text(id)
        };
        locations.push(record(vec![
            ("Id", text(id)),
            ("Name", name),
            ("Zone", zone),
        ]));
    }
    let open_to_all: Vec<bool> = locations.iter().map(|_| dice.percent(40)).collect();
    let old_chance = *dice.pick(&[0, 30, 60]);
    let (mut people, mut opens, mut unusable) = (Vec::new(), Vec::new(), Vec::new());
    for id in &PEOPLE[..dice.below(PEOPLE.len()) + 1] {
        let uses = if is_cloudflare {
            "unknown"
        } else {
            *dice.pick(&["yes", "yes", "yes", "yes", "yes", "otherSet", "no"])
        };
        let old = dice.percent(old_chance);
        let is_named = !(is_cloudflare && dice.percent(15));
        let name = dice.pick(&[
            "Dana Example",
            "dana example",
            "Kim Sample",
            "Lee Example",
            "Jo Sample",
        ]);
        let email = dice.pick(&[
            "a@example.com",
            "A@example.com",
            "b@example.com",
            "c@example.com",
        ]);
        for (location, open_to_all) in locations.iter().zip(&open_to_all) {
            let place = location.get("Id");
            let mut how = Vec::new();
            if (old && !dice.percent(8)) || (is_faulty && dice.percent(15)) {
                how.push(text("old"));
            }
            if dice.percent(12) {
                how.push(text("owns"));
            }
            if *open_to_all {
                how.push(text("everyone"));
            }
            if dice.percent(15) {
                how.push(text("chosen"));
            }
            if how.is_empty() && !is_cloudflare && dice.percent(12) {
                how.push(text(dice.pick(&["salesforce", "look"])));
            }
            if how.is_empty() {
                continue;
            }
            let mut fields = vec![("User", text(id)), ("Location", place)];
            if uses == "no" {
                unusable.push(record(fields));
            } else {
                fields.push(("How", list(how)));
                opens.push(record(fields));
            }
        }
        if uses == "no" && old {
            unusable.push(record(vec![("User", text(id)), ("Location", Value::Null)]));
        }
        people.push(record(vec![
            ("Id", text(id)),
            ("Name", if is_named { text(name) } else { Value::Null }),
            (
                "Email",
                if dice.percent(80) {
                    text(email)
                } else {
                    Value::Null
                },
            ),
            ("Uses", text(uses)),
            ("Through", list(vec![])),
            ("Old", old.into()),
            ("Mail", dice.percent(8).into()),
            ("Runner", dice.percent(8).into()),
            ("CameIn", (!is_cloudflare || dice.percent(70)).into()),
            ("Changed", Value::Null),
        ]));
    }
    record(vec![
        ("Locations", list(locations)),
        ("People", list(people)),
        ("Opens", list(opens)),
        ("Unusable", list(unusable)),
        ("Shares", list(vec![])),
    ])
}

/// These answers with one more in a list.
fn with(answers: &Value, name: &str, one: Vec<(&str, Value)>) -> Value {
    let mut all = items(answers, name);
    all.push(record(one));
    answers.with(name, list(all))
}

/// Answers nobody asked for: some fit, and some are about people and locations that aren't there.
fn made_up_answers(dice: &mut Dice) -> Value {
    let mut answers = record(vec![]);
    let few = |dice: &mut Dice| if dice.percent(50) { 0 } else { 10 };
    let chance = few(dice);
    for (i, user) in PEOPLE.iter().enumerate() {
        let user = || ("User", text(user));
        for (name, yes) in [("Keep", 70), ("Supers", 50)] {
            if dice.percent(chance) {
                answers = with(
                    &answers,
                    name,
                    vec![user(), ("Yes", dice.percent(yes).into())],
                );
            }
        }
        for location in LOCATIONS {
            let location = || ("Location", text(location));
            if dice.percent(chance) {
                let said = text(dice.pick(&["inCharge", "letIn", "leaveOut"]));
                answers = with(&answers, "Places", vec![user(), location(), ("As", said)]);
            }
            if dice.percent(chance) {
                answers = with(&answers, "Gains", vec![user(), location()]);
            }
        }
        for other in &PEOPLE[i + 1..] {
            if dice.percent(chance / 2) {
                let users = list(vec![text(other), user().1]);
                let yes = dice.percent(60).into();
                answers = with(&answers, "Same", vec![("Users", users), ("Yes", yes)]);
            }
        }
    }
    answers
}

/// Without any answer to the same question, so a new one can be given.
fn unsaid(answers: &Value, name: &str, is_same: impl Fn(&Value) -> bool) -> Value {
    let left = items(answers, name).into_iter().filter(|a| !is_same(a));
    answers.with(name, list(left.collect()))
}

/// The answers after one more, to something asked. None for what is put right outside the move.
fn answered(dice: &mut Dice, answers: &Value, ask: &Value, over: &[String]) -> Option<Value> {
    let user = word(ask, "User");
    let is_theirs = |a: &Value| word(a, "User") == user;
    let yes = |yes: bool| vec![("User", text(&user)), ("Yes", yes.into())];
    Some(match word(ask, "What").as_str() {
        "keep" => {
            let without = unsaid(answers, "Keep", is_theirs);
            with(&without, "Keep", yes(dice.percent(70)))
        }
        "super" => with(answers, "Supers", yes(dice.percent(60))),
        "nameSuper" => {
            let named = dice.pick(over).clone();
            let without = unsaid(answers, "Supers", |a| word(a, "User") == named);
            with(
                &without,
                "Supers",
                vec![("User", text(&named)), ("Yes", true.into())],
            )
        }
        "place" => {
            let location = ask.get("Location");
            let is_here = |a: &Value| is_theirs(a) && a.get("Location").same(&location);
            let without = unsaid(answers, "Places", is_here);
            let said = text(dice.pick(&["letIn", "leaveOut"]));
            let place = vec![("User", text(&user)), ("Location", location), ("As", said)];
            with(&without, "Places", place)
        }
        "gain" => {
            let gain = vec![("User", text(&user)), ("Location", ask.get("Location"))];
            with(answers, "Gains", gain)
        }
        "same" => {
            let users: Vec<String> = items(ask, "Users").iter().map(Value::to_text).collect();
            let without = unsaid(answers, "Same", |a| {
                items(a, "Users")
                    .iter()
                    .all(|user| users.contains(&user.to_text()))
            });
            let fields = vec![
                ("Users", ask.get("Users")),
                ("Yes", dice.percent(60).into()),
            ];
            with(&without, "Same", fields)
        }
        "one" => answers.with("One", true.into()),
        "zone" => answers.with("Zone", text("America/Chicago")),
        "name" => answers.with("Name", text("Maple Street")),
        _ => return None,
    })
}

// ---------- What is held to it ----------

fn asked(ask: &Value) -> String {
    let users = items(ask, "Users");
    let about = [ask.get("What"), ask.get("User"), ask.get("Location")];
    let said = about.iter().chain(&users).filter(|v| !v.is_nullish());
    said.map(Value::to_text).collect::<Vec<_>>().join(" ")
}

fn opened(open: &Value) -> [String; 5] {
    let today: Vec<String> = items(open, "Today").iter().map(Value::to_text).collect();
    let after = open.get("After");
    let why = match open.get("Why") {
        Value::Undefined => "-".to_string(),
        Value::Null => "?".to_string(),
        why => why.to_text(),
    };
    [
        word(open, "Location"),
        word(open, "User"),
        today.join("+"),
        if after.is_null() {
            "-".to_string()
        } else {
            after.to_text()
        },
        why,
    ]
}

fn may_do(center: &Value, user: &str, act: &str, part: &str) -> bool {
    let action = record(vec![("do", text(act)), ("part", text(part))]);
    may(center, &text(user), &action, &text(DAY)) == Answer::Yes
}

/// Every list of the `moved` entries put together again.
fn put_together(entries: &[Value], name: &str, inner: &str) -> Vec<Value> {
    let mut all: Vec<Value> = Vec::new();
    for one in entries.iter().flat_map(|entry| items(entry, name)) {
        let key = if name == "LeftOut" {
            ["User", "Why"]
        } else {
            ["Id", "Id"]
        };
        let goes_on = all.last().is_some_and(|last| {
            !inner.is_empty() && key.iter().all(|k| last.get(k).same(&one.get(k)))
        });
        match all.last_mut().filter(|_| goes_on) {
            Some(last) => {
                let mut both = items(last, inner);
                both.extend(items(&one, inner));
                *last = last.with(inner, list(both));
            }
            None => all.push(one),
        }
    }
    all
}

/// What must hold of any answer, whatever it was given.
fn holds(facts: &Value, answer: &Value) {
    let center = answer.get("Center");
    let entries = items(answer, "Entries");
    let of = |what: &str| -> Vec<Value> {
        let all = entries.iter().filter(|e| word(e, "What") == what);
        all.cloned().collect()
    };
    let moved = of("moved");
    for (list_name, name, inner) in [
        ("parts", "Parts", ""),
        ("users", "Users", ""),
        ("positions", "Positions", "Holders"),
        ("letIns", "LetIns", ""),
    ] {
        let together = list(put_together(&moved, name, inner));
        assert!(
            equal(&together, &center.get(list_name)),
            "{name} in the entries"
        );
    }
    for entry in &moved {
        let mut count = 0;
        for name in ["Parts", "Users", "LetIns"] {
            count += items(entry, name).len();
        }
        for held in items(entry, "Positions") {
            count += items(&held, "Holders").len();
        }
        for lost in items(entry, "LeftOut") {
            count += items(&lost, "Parts").len();
        }
        assert!(count <= 400, "{count} in one entry");
    }
    let lost: BTreeSet<(String, String, String)> = put_together(&moved, "LeftOut", "Parts")
        .iter()
        .flat_map(|l| {
            let parts = items(l, "Parts");
            let each = parts.iter().map(Value::to_text);
            each.map(|part| (word(l, "User"), part, word(l, "Why")))
                .collect::<Vec<_>>()
        })
        .collect();
    let explained = items(answer, "Opens");
    let explained = explained.iter().filter(|o| o.get("After").is_null());
    let explained = explained.filter(|o| o.get("Why").as_str().is_some());
    let explained: BTreeSet<_> = explained
        .map(|o| (word(o, "User"), word(o, "Location"), word(o, "Why")))
        .collect();
    assert_eq!(lost, explained, "what was lost, in the entries");

    // No id made twice, and none the facts hold.
    let mut ids: Vec<String> = Vec::new();
    for name in ["parts", "positions", "letIns"] {
        ids.extend(items(&center, name).iter().map(|e| word(e, "Id")));
    }
    let persons = items(&center, "users");
    ids.extend(
        persons
            .iter()
            .map(|u| word(u, "Person"))
            .collect::<BTreeSet<_>>(),
    );
    let count = ids.len();
    ids.extend(items(facts, "People").iter().map(|p| word(p, "Id")));
    let distinct: BTreeSet<String> = ids.iter().cloned().collect();
    assert_eq!(
        distinct.len(),
        count + items(facts, "People").len(),
        "{ids:?}"
    );

    // Who opens what is what the question says of the records, for everyone.
    let opens = items(answer, "Opens");
    for p in items(facts, "People") {
        for location in items(facts, "Locations") {
            let (user, location) = (word(&p, "Id"), word(&location, "Id"));
            let said = opens.iter().any(|o| {
                word(o, "User") == user
                    && word(o, "Location") == location
                    && !o.get("After").is_null()
            });
            assert_eq!(
                said,
                may_do(&center, &user, "open", &location),
                "{user} {location}"
            );
        }
    }
    let named: BTreeSet<String> = of("named").iter().map(|e| word(e, "User")).collect();
    let supers = persons.iter().map(|u| word(u, "Id"));
    let supers = supers.filter(|user| may_do(&center, user, "runAccess", ""));
    assert_eq!(named, supers.collect(), "who is named");

    let is_open = |o: &Value| o.get("Why").is_null();
    let asks = items(answer, "Ask");
    let unexplained = asks.is_empty() && opens.iter().any(is_open);
    assert_eq!(answer.get("Stop").is("unexplained"), unexplained);
    if asks.is_empty() && !unexplained {
        assert!(!named.is_empty(), "Moved with no super admin.");
    }
}

fn check(seed: u64, facts: &Value, answers: &Value) -> Value {
    let now = record(vec![
        ("day", text(DAY)),
        ("at", text("2027-03-02T14:00:00.000Z")),
        ("id", text("new")),
        ("by", text("u1")),
        ("account", text("salesforce")),
    ]);
    let answer = move_over(facts, answers, &now);
    let about = format!("seed {seed}: {} {}", encode(facts), encode(answers));
    assert!(!answer.get("Stop").is("unreadable"), "Unreadable, {about}");
    let should = expected(facts, answers);
    let asks: Vec<String> = items(&answer, "Ask").iter().map(asked).collect();
    assert_eq!(asks, should.asks, "what is asked, {about}");
    let opens: Vec<[String; 5]> = items(&answer, "Opens").iter().map(opened).collect();
    assert_eq!(opens, should.opens, "who opens what, {about}");
    let center = answer.get("Center");
    let users = items(&center, "users");
    let supers: BTreeSet<String> = users
        .iter()
        .filter(|u| is(u, "Super"))
        .map(|u| word(u, "Id"))
        .collect();
    assert_eq!(supers, should.supers, "super admins, {about}");
    let same_as = |u: &Value| -> BTreeSet<String> {
        let theirs = users
            .iter()
            .filter(|o| o.get("Person").same(&u.get("Person")));
        theirs.map(|o| word(o, "Id")).collect()
    };
    let over: BTreeMap<_, _> = users.iter().map(|u| (word(u, "Id"), same_as(u))).collect();
    assert_eq!(over, should.over, "who is brought over, {about}");
    let left_out = items(&center, "leftOut");
    let left_out: Vec<String> = left_out.iter().map(Value::to_text).collect();
    assert_eq!(left_out, should.left_out, "who is left out, {about}");
    holds(facts, &answer);
    answer
}

#[test]
fn random_centers_are_moved_as_the_page_written_a_second_way_says_or_stopped() {
    let mut ends: BTreeMap<&str, usize> = BTreeMap::new();
    let mut whys: BTreeMap<String, usize> = BTreeMap::new();
    for seed in 1..=2000 {
        let mut dice = Dice(seed);
        let facts = made_up_facts(&mut dice);
        let mut answers = made_up_answers(&mut dice);
        let mut end = "still asking";
        for _ in 0..80 {
            let answer = check(seed, &facts, &answers);
            let asks = items(&answer, "Ask");
            for ask in &asks {
                *whys
                    .entry(format!("ask {}", word(ask, "What")))
                    .or_default() += 1;
            }
            if asks.is_empty() {
                end = if answer.get("Stop").is_null() {
                    "moved"
                } else {
                    "unexplained"
                };
                for open in items(&answer, "Opens").iter().map(opened) {
                    let [_, _, _, after, why] = open;
                    *whys.entry(format!("{after} {why}")).or_default() += 1;
                }
                break;
            }
            let users = items(&answer.get("Center"), "users");
            let over: Vec<String> = users.iter().map(|u| word(u, "Id")).collect();
            let next = asks
                .iter()
                .find_map(|ask| match word(ask, "What").as_str() {
                    "nameSuper" if over.is_empty() => None,
                    _ => answered(&mut dice, &answers, ask, &over),
                });
            match next {
                Some(next) => answers = next,
                None => {
                    end = "put right outside";
                    break;
                }
            }
        }
        *ends.entry(end).or_default() += 1;
    }
    // So a run that hardly moved, or hardly stopped, anything can't pass.
    let at_least = |found: Option<&usize>, least: usize, what: &str| {
        let found = found.copied().unwrap_or(0);
        assert!(found >= least, "{what}: {found} times. {ends:?} {whys:?}");
    };
    at_least(ends.get("moved"), 1000, "moved");
    at_least(ends.get("unexplained"), 20, "unexplained");
    assert_eq!(ends.get("still asking"), None, "{ends:?}");
    for why in [
        "- leftOut",
        "- notSuper",
        "- noName",
        "- ?",
        "above gain",
        "above -",
        "inCharge -",
        "letIn -",
        "ask same",
        "ask one",
        "ask comeIn",
        "ask nameSuper",
        "ask place",
    ] {
        at_least(whys.get(why), 20, why);
    }
}

/// 60 locations open to 300 admins, and a holder of the old permission: the largest center expected. Its
/// entries go on from one to the next, positions and all.
#[test]
fn a_large_center_is_moved_in_entries_that_fit() {
    let (locations, users): (Vec<String>, Vec<String>) = (
        (0..60).map(|i| format!("l{i:02}")).collect(),
        (0..300).map(|i| format!("p{i:03}")).collect(),
    );
    let place = |id: &String| {
        let zone = ("Zone", text("America/New_York"));
        record(vec![("Id", text(id)), ("Name", text(id)), zone])
    };
    let person = |id: &String| {
        let name = format!("Person {id}");
        let no = || Value::Bool(false);
        record(vec![
            ("Id", text(id)),
            ("Name", text(&name)),
            ("Email", Value::Null),
            ("Uses", text("yes")),
            ("Through", list(vec![])),
            ("Old", (id == "p000").into()),
            ("Mail", no()),
            ("Runner", no()),
            ("CameIn", true.into()),
            ("Changed", Value::Null),
        ])
    };
    let mut opens = Vec::new();
    for location in &locations {
        for user in &users {
            let how = if user == "p000" { "old" } else { "everyone" };
            let how = list(vec![text(how)]);
            opens.push(record(vec![
                ("User", text(user)),
                ("Location", text(location)),
                ("How", how),
            ]));
        }
    }
    let facts = record(vec![
        ("Locations", list(locations.iter().map(place).collect())),
        ("People", list(users.iter().map(person).collect())),
        ("Opens", list(opens)),
        ("Unusable", list(vec![])),
        ("Shares", list(vec![])),
    ]);
    let yes = |user: &str, yes: bool| {
        list(vec![record(vec![
            ("User", text(user)),
            ("Yes", yes.into()),
        ])])
    };
    let answers = record(vec![
        ("Supers", yes("p000", true)),
        ("Keep", yes("p299", false)),
        ("One", true.into()),
        ("Name", text("Maple Street")),
    ]);
    let now = record(vec![
        ("day", text(DAY)),
        ("at", text("2027-03-02T14:00:00.000Z")),
        ("id", text("new")),
        ("by", text("p000")),
        ("account", text("salesforce")),
    ]);
    let answer = move_over(&facts, &answers, &now);
    assert!(answer.get("Stop").is_null() && items(&answer, "Ask").is_empty());
    assert_eq!(items(&answer, "Opens").len(), 18_000);
    // 61 parts, 299 users, 61 positions with 298 holders in each of 60 and one in the first, and 60 lost.
    assert_eq!(items(&answer, "Entries").len(), 46 + 1);
    let entries = items(&answer, "Entries");
    let together = list(put_together(&entries, "Positions", "Holders"));
    assert!(equal(&together, &answer.get("Center").get("positions")));
    assert_eq!(put_together(&entries, "LeftOut", "Parts").len(), 1);
}
