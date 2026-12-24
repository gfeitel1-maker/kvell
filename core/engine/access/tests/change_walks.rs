//! Thousands of random walks from fixed seeds: a small made-up center, broken ones included, and one
//! change after another made to it. After every step the page's "Always true" list
//! (docs/engineering/access-changes.md) is checked by asking the access question itself, before and after,
//! what everyone may do.
//!
//! How a change is worked out isn't written a second time here, only what must hold whatever it did.

use std::collections::{BTreeMap, BTreeSet};

use kvell_access::{change, may};
use kvell_rules::Value;
use kvell_rules::json::encode;
use kvell_rules::value::{list, record, text};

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
    fn text(&mut self, from: &[&str]) -> Value {
        text(self.pick(from))
    }
}

const WALKS: u64 = 1500;
const STEPS: usize = 14;

const PARTS: [&str; 6] = ["c", "kids", "twos", "camp", "art", "pool"];
/// Everyone the sign-in knows. The last three start out as nobody Kvell has.
const SIGN_INS: [&str; 8] = ["u1", "u2", "u3", "u4", "u5", "n1", "n2", "n3"];
const PEOPLE: [&str; 4] = ["p1", "p2", "p3", "p4"];
/// The days a walk goes through, in order; every date in it is one of these.
const DAYS: [&str; 5] = [
    "2028-02-28",
    "2028-02-29",
    "2028-03-01",
    "2028-12-31",
    "2029-01-01",
];

// ---------- Reading what a change gave ----------

fn records(of: &Value, name: &str) -> Vec<Value> {
    let held = of.get(name);
    let items = held.as_array().unwrap_or_default().iter();
    items.filter(|v| v.as_object().is_some()).cloned().collect()
}

fn text_of(of: &Value, name: &str) -> String {
    of.get(name).as_str().unwrap_or_default().to_string()
}

fn ids(center: &Value, name: &str) -> Vec<String> {
    let all = records(center, name).into_iter().map(|e| text_of(&e, "Id"));
    all.filter(|id| !id.is_empty()).collect()
}

fn action(act: &str, fields: Vec<(&str, Value)>) -> Value {
    record(vec![("do", text(act))]).with_all(fields)
}

trait WithAll {
    fn with_all(self, fields: Vec<(&str, Value)>) -> Value;
}

impl WithAll for Value {
    fn with_all(self, fields: Vec<(&str, Value)>) -> Value {
        fields
            .into_iter()
            .fold(self, |of, (name, value)| of.with(name, value))
    }
}

fn answer(center: &Value, user: &str, action: &Value, day: &str) -> &'static str {
    may(center, &text(user), action, &text(day)).text()
}

fn on_part(act: &str, part: &str) -> Value {
    action(act, vec![("part", text(part))])
}

/// The person each user who counts is, as the question sees it: anyone it lets do anything, or who could
/// be let do something, is one of these.
fn people(center: &Value) -> BTreeMap<String, String> {
    let users = records(center, "users");
    let mut counts = BTreeMap::new();
    for user in &users {
        let (id, person) = (text_of(user, "Id"), text_of(user, "Person"));
        let is_there = matches!(
            user.get("Removed"),
            Value::Undefined | Value::Null | Value::Bool(false)
        );
        let times = users.iter().filter(|u| text_of(u, "Id") == id).count();
        if !id.is_empty() && !person.is_empty() && is_there && times == 1 {
            counts.insert(id, person);
        }
    }
    counts
}

/// What everyone may do in a center: asked once, of the question itself.
struct Allowed {
    people: BTreeMap<String, String>,
    super_admins: BTreeSet<String>,
    /// User, part and day.
    open: BTreeSet<(String, String, &'static str)>,
    /// User and part, on the walk's own day; and the same for the user as if nobody were a super admin,
    /// which is being in charge.
    ask: BTreeSet<(String, String)>,
    in_charge: BTreeSet<(String, String)>,
    /// Every other yes, and every way to decide.
    may: BTreeMap<(&'static str, Asked), &'static str>,
}

fn allowed(center: &Value, day: &str) -> Allowed {
    let nobody_super = center.with(
        "users",
        list(
            records(center, "users")
                .iter()
                .map(|u| u.with("Super", Value::Bool(false)))
                .collect(),
        ),
    );
    let mut all = Allowed {
        people: people(center),
        super_admins: BTreeSet::new(),
        open: BTreeSet::new(),
        ask: BTreeSet::new(),
        in_charge: BTreeSet::new(),
        may: BTreeMap::new(),
    };
    for user in SIGN_INS {
        for part in PARTS {
            let pair = || (user.to_string(), part.to_string());
            for on in DAYS {
                if answer(center, user, &on_part("open", part), on) == "yes" {
                    all.open.insert((user.to_string(), part.to_string(), on));
                }
            }
            if answer(center, user, &on_part("ask", part), day) == "yes" {
                all.ask.insert(pair());
            }
            if answer(&nobody_super, user, &on_part("ask", part), day) == "yes" {
                all.in_charge.insert(pair());
            }
        }
        if answer(center, user, &action("runAccess", vec![]), day) == "yes" {
            all.super_admins.insert(user.to_string());
        }
    }
    for act in ["askSuper", "runAccess", "erase", "stepDown"] {
        all.note(center, day, &SIGN_INS, Asked::of(act));
    }
    for other in SIGN_INS {
        let remove = Asked {
            other,
            ..Asked::of("remove")
        };
        all.note(center, day, &SIGN_INS, remove);
    }
    // Only a super admin decides, which the question's own tests hold.
    let deciders = SIGN_INS.into_iter();
    let deciders: Vec<_> = deciders.filter(|u| all.super_admins.contains(*u)).collect();
    let mut persons: BTreeSet<String> = all.people.values().cloned().collect();
    persons.insert("someone new".to_string());
    for person in persons {
        for other in SIGN_INS {
            let asked = Asked {
                other,
                person: person.clone(),
                ..Asked::of("decideSuper")
            };
            all.note(center, day, &deciders, asked.clone());
            for part in PARTS {
                let act = "decide";
                let asked = asked.clone();
                all.note(center, day, &deciders, Asked { act, part, ..asked });
            }
        }
    }
    all
}

impl Allowed {
    /// Asks whether each of these users may, and keeps every answer but no.
    fn note(&mut self, center: &Value, day: &str, users: &[&'static str], asked: Asked) {
        let act = asked.action();
        for user in users {
            let said = answer(center, user, &act, day);
            if said != "no" {
                self.may.insert((user, asked.clone()), said);
            }
        }
    }

    fn super_people(&self) -> BTreeSet<&str> {
        let people = self.super_admins.iter();
        people.map(|user| self.people[user].as_str()).collect()
    }

    fn nobody_in_charge_of(&self, part: &str) -> bool {
        !self.in_charge.iter().any(|(_, of)| of == part)
    }

    /// The question's own word: alone in deciding what they themselves asked for.
    fn is_only_super_admin(&self, user: &str) -> bool {
        self.may.iter().any(|((decider, asked), said)| {
            *decider == user
                && asked.act == "decideSuper"
                && asked.other == user
                && asked.person == self.people[user]
                && *said == "alone"
        })
    }
}

/// An action asked about, beside opening and asking for a part.
#[derive(Clone, PartialEq, Eq, PartialOrd, Ord, Debug)]
struct Asked {
    act: &'static str,
    /// Who is removed, or who asked for what is decided.
    other: &'static str,
    person: String,
    part: &'static str,
}

impl Asked {
    fn of(act: &'static str) -> Asked {
        Asked {
            act,
            other: "",
            person: String::new(),
            part: "",
        }
    }

    fn action(&self) -> Value {
        let mut fields = Vec::new();
        match self.act {
            "remove" => fields.push(("user", text(self.other))),
            "decide" | "decideSuper" => {
                fields.push(("askedBy", text(self.other)));
                fields.push(("forPerson", text(&self.person)));
                fields.push(("part", text(self.part)));
            }
            _ => {}
        }
        action(self.act, fields)
    }
}

// ---------- The "Always true" list ----------

/// The part and what it is under, as written; short enough for a chain that holds.
fn chain(center: &Value, part: &str) -> Vec<String> {
    let parts = records(center, "parts");
    let mut chain: Vec<String> = Vec::new();
    let mut at = part.to_string();
    while !at.is_empty() && !chain.contains(&at) {
        chain.push(at.clone());
        let entry = parts.iter().find(|p| text_of(p, "Id") == at);
        at = entry.map_or(String::new(), |p| text_of(p, "Under"));
    }
    chain
}

/// After any change but an approved request: nobody may do more than they could, but where nobody is in
/// charge any more, or for the only super admin left.
fn gives_nobody_anything(before: &Allowed, after: &Allowed) {
    let opened: Vec<_> = after.open.difference(&before.open).collect();
    assert!(opened.is_empty(), "It opened {opened:?}");
    for (user, part) in after.ask.difference(&before.ask) {
        assert!(
            after.super_admins.contains(user)
                && (after.is_only_super_admin(user)
                    || after.nobody_in_charge_of(part) && !before.nobody_in_charge_of(part)),
            "{user} may now ask for {part}"
        );
    }
    // An "alone" that was a yes is still theirs.
    for (now_may, said) in &after.may {
        if before.may.contains_key(now_may) {
            continue;
        }
        let (user, asked) = now_may;
        let pair = (asked.other.to_string(), asked.part.to_string());
        let is_newly_asked =
            asked.act == "decide" && after.ask.contains(&pair) && !before.ask.contains(&pair);
        let is_left_alone = ["decide", "decideSuper"].contains(&asked.act)
            && *said == "alone"
            && after.is_only_super_admin(user);
        assert!(
            is_newly_asked || is_left_alone,
            "{user} may now {asked:?}: {said}"
        );
    }
}

/// After an approved request: only what it asked for, only to who it was for, and never to whoever decided.
fn gives_only_what_was_asked(
    step: &Step,
    request: &Value,
    after_center: &Value,
    before: &Allowed,
    after: &Allowed,
) {
    let want = text_of(request, "Want");
    // A move is for nobody, whatever else a broken request says.
    let user = match want.as_str() {
        "place" => String::new(),
        _ => text_of(request, "User"),
    };
    let day = step.day;
    let part = match want.as_str() {
        "hold" => records(&step.center, "positions")
            .iter()
            .find(|p| text_of(p, "Id") == text_of(request, "Position"))
            .map_or(String::new(), |p| text_of(p, "Part")),
        _ => text_of(request, "Part"),
    };
    let from = text_of(request, "From");
    let to = text_of(request, "To");
    let runs = |on: &str| from.as_str() <= on && (to.is_empty() || on <= to.as_str());

    // A day gone by opens nothing to anyone.
    let opened = after.open.difference(&before.open);
    let opened: Vec<_> = opened.filter(|(_, _, on)| *on >= day).collect();
    for (who, opens, on) in &opened {
        let is_asked_for = chain(after_center, opens).contains(&part)
            && match want.as_str() {
                "hold" | "letIn" => *who == user && runs(on),
                "place" => {
                    let above = text_of(request, "Under");
                    before.open.contains(&(who.clone(), above, on))
                }
                _ => false,
            };
        assert!(is_asked_for, "It opened {opens} to {who} on {on}");
    }

    let me = &before.people[&step.by];
    let alone = step.answer.get("alone").truthy();
    let asker = before.people.get(&text_of(request, "AskedBy"));
    let asker = asker.expect("Approved for someone who may no longer ask");
    let is_theirs = asker == me
        || after.people.get(&user) == Some(me)
        || opened.iter().any(|(who, _, _)| after.people[who] == *me);
    assert_eq!(alone, is_theirs, "Marked alone, or not, wrongly");
    assert!(
        !alone || before.is_only_super_admin(&step.by),
        "Decided alone beside another super admin"
    );

    // Someone added, or back, starts with nothing of their own waiting.
    if want != "place" && !before.people.contains_key(&user) {
        let waiting = records(after_center, "requests");
        assert!(waiting.iter().all(|r| text_of(r, "AskedBy") != user));
    }

    // And it did give what it asked for.
    match want.as_str() {
        "hold" | "letIn" => {
            for on in DAYS.into_iter().filter(|on| runs(on)) {
                let opens = (user.clone(), part.clone(), on);
                assert!(after.open.contains(&opens), "It didn't open {opens:?}");
            }
        }
        "super" => assert!(after.super_admins.contains(&user)),
        "place" => {
            let above = text_of(request, "Under");
            assert_eq!(chain(after_center, &part).get(1), Some(&above));
            for (who, _, on) in before.open.iter().filter(|(_, of, _)| *of == above) {
                let opens = (who.clone(), part.clone(), *on);
                assert!(after.open.contains(&opens), "It didn't open {opens:?}");
            }
        }
        _ => panic!("Approved a request for {want:?}"),
    }
    // Nobody is made a super admin but by asking for it, and nobody else ever.
    let made: Vec<_> = after
        .super_admins
        .difference(&before.super_admins)
        .collect();
    if want == "super" {
        assert_eq!(made, [&user]);
    } else {
        assert!(made.is_empty(), "{made:?}");
    }
    // Who may ask for what is as before, but where the request itself reaches.
    for (who, of) in after.ask.difference(&before.ask) {
        let is_reached = match want.as_str() {
            "hold" => *who == user && chain(after_center, of).contains(&part) && runs(day),
            "super" => *who == user,
            "place" => chain(after_center, of).contains(&part),
            _ => false,
        };
        assert!(is_reached, "{who} may now ask for {of}");
    }
}

/// After a removal nothing names any sign-in of that person, and none of them counts.
fn names_nobody_removed(step: &Step, after: &Value) {
    let user = text_of(&step.change, "user");
    let person = &people(&step.center)[&user];
    let entries = records(&step.center, "users");
    let sign_ins: BTreeSet<String> = entries
        .iter()
        .filter(|u| text_of(u, "Person") == *person)
        .map(|u| text_of(u, "Id"))
        .filter(|id| !id.is_empty())
        .collect();
    let positions = records(after, "positions");
    let holders = positions.iter().flat_map(|p| records(p, "Holders"));
    for (held, fields) in holders
        .chain(records(after, "letIns"))
        .map(|held| (held, &["User"][..]))
        .chain(
            records(after, "requests")
                .into_iter()
                .map(|r| (r, &["AskedBy", "User", "SameAs"][..])),
        )
    {
        for field in fields {
            assert!(
                !sign_ins.contains(&text_of(&held, field)),
                "{} still names {field}",
                encode(&held)
            );
        }
    }
    assert!(!people(after).values().any(|p| p == person));
    assert_eq!(records(after, "users").len(), entries.len());
}

/// Whoever's name is out is out by every sign-in of theirs, and here by none.
fn names_are_out_whole(center: &Value) {
    let users = records(center, "users");
    let is = |user: &Value, field: &str| matches!(user.get(field), Value::Bool(true));
    for out in users.iter().filter(|user| is(user, "Erased")) {
        let person = text_of(out, "Person");
        for theirs in users.iter().filter(|u| text_of(u, "Person") == person) {
            assert!(
                is(theirs, "Erased") && is(theirs, "Removed"),
                "{} is known again only in part",
                encode(theirs)
            );
        }
    }
}

/// The record grew by this change's entry, and by nothing else.
fn record_grew_by_one(step: &Step, after: &Value) {
    let was = step.center.get("record");
    let was = was.as_array().unwrap_or_default();
    let is = after.get("record");
    let is = is.as_array().expect("No record");
    assert_eq!(is.len(), was.len() + 1);
    for (was, is) in was.iter().zip(is) {
        assert_eq!(encode(was), encode(is));
    }
    let entry = &is[was.len()];
    assert_eq!(text_of(entry, "By"), step.by);
    assert_eq!(encode(&entry.get("At")), encode(&step.now.get("at")));
    let what = match text_of(&step.change, "do").as_str() {
        "ask" => "asked",
        "decide" if step.change.get("yes").truthy() => "approved",
        "decide" => "refused",
        "withdraw" => "withdrew",
        "end" => "ended",
        "remove" => "removed",
        "stepDown" => "steppedDown",
        "eraseName" => "erasedName",
        _ => "addedPosition",
    };
    assert_eq!(text_of(entry, "What"), what);
    assert_eq!(
        entry.get("Alone").truthy(),
        step.answer.get("alone").truthy()
    );
}

// ---------- The centers and the changes ----------

/// One change made to one center.
struct Step {
    center: Value,
    by: String,
    change: Value,
    now: Value,
    day: &'static str,
    answer: Value,
}

/// Something where it doesn't belong.
fn odd(dice: &mut Dice) -> Value {
    match dice.below(9) {
        0 => Value::Undefined,
        1 => Value::Null,
        2 => Value::Bool(true),
        3 => Value::Number(1.0),
        4 => text(""),
        5 => list(vec![]),
        6 => record(vec![("Id", dice.text(&SIGN_INS))]),
        7 => dice.text(&["2028-02-30", "U1", "constructor"]),
        _ => dice.text(&PARTS),
    }
}

/// One of these texts, or now and then (`mess` in a hundred) something odd.
fn one_of(dice: &mut Dice, mess: usize, from: &[&str]) -> Value {
    if dice.percent(mess) {
        odd(dice)
    } else {
        dice.text(from)
    }
}

fn dates(dice: &mut Dice, mess: usize) -> Vec<(&'static str, Value)> {
    let mut dates = vec![("From", one_of(dice, mess, &DAYS[..3]))];
    match dice.below(3) {
        0 => {}
        1 => dates.push(("To", Value::Null)),
        _ => dates.push(("To", one_of(dice, mess, &DAYS))),
    }
    dates
}

/// A list's items, now and then with one twice or one that isn't a record.
fn listed(dice: &mut Dice, mess: usize, mut items: Vec<Value>) -> Value {
    if !items.is_empty() && dice.percent(mess) {
        let twice = dice.pick(&items).clone();
        items.insert(dice.below(items.len() + 1), twice);
    }
    if dice.percent(mess) {
        let not_one = [Value::Null, text("u1"), list(vec![]), Value::Undefined];
        items.insert(dice.below(items.len() + 1), dice.pick(&not_one).clone());
    }
    list(items)
}

fn made_up_center(dice: &mut Dice) -> Value {
    // Half are sound, a quarter have a mistake or two, a quarter are a mess.
    let mess = *dice.pick(&[0, 0, 4, 15]);
    let parts = (0..PARTS.len())
        .map(|i| {
            let mut part = vec![("Id", one_of(dice, mess / 3, &PARTS[i..=i]))];
            if dice.percent(mess) {
                part.push(("Under", one_of(dice, 50, &PARTS)));
            } else if i > 0 && dice.percent(80) {
                part.push(("Under", dice.text(&PARTS[..i])));
            }
            record(part)
        })
        .collect();
    let supers = *dice.pick(&[20, 40, 70]);
    let users = SIGN_INS[..5]
        .iter()
        .enumerate()
        .map(|(i, user)| {
            // The first is a super admin, mostly.
            let is_super = Value::Bool(dice.percent(if i == 0 { 95 } else { supers }));
            let removed = Value::Bool(i > 0 && dice.percent(8));
            let or_odd = |dice: &mut Dice, value| {
                if dice.percent(mess) { odd(dice) } else { value }
            };
            // One of two alike, or no id at all: everyone who counts is one of `SIGN_INS`.
            let id = if dice.percent(mess / 3) {
                let not_one = [text(dice.pick(&SIGN_INS)), Value::Null, text("")];
                dice.pick(&not_one).clone()
            } else {
                text(user)
            };
            record(vec![
                ("Id", id),
                ("Person", one_of(dice, mess / 3, &PEOPLE)),
                ("Super", or_odd(dice, is_super)),
                ("Removed", or_odd(dice, removed)),
            ])
        })
        .collect();
    // Someone Kvell doesn't have may be named by what was left behind.
    let named: &[&str] = if mess > 0 { &SIGN_INS } else { &SIGN_INS[..5] };
    let positions = (0..dice.below(5))
        .map(|i| {
            let holders = (0..dice.below(3))
                .map(|_| {
                    let mut holder = vec![("User", one_of(dice, mess, named))];
                    holder.extend(dates(dice, mess));
                    record(holder)
                })
                .collect();
            let holders = listed(dice, mess, holders);
            record(vec![
                ("Id", one_of(dice, mess / 2, &[&format!("h{i}")])),
                ("Part", one_of(dice, mess, &PARTS)),
                (
                    "Holders",
                    if dice.percent(mess / 2) {
                        odd(dice)
                    } else {
                        holders
                    },
                ),
            ])
        })
        .collect();
    let let_ins = (0..dice.below(4))
        .map(|i| {
            let mut let_in = vec![
                ("Id", one_of(dice, mess, &[&format!("l{i}")])),
                ("User", one_of(dice, mess, named)),
                ("Part", one_of(dice, mess, &PARTS)),
            ];
            let_in.extend(dates(dice, mess));
            record(let_in)
        })
        .collect();
    // Requests nobody checked as they were made, by anyone for anyone.
    let requests = (0..if mess > 0 { dice.below(4) } else { 0 })
        .map(|i| {
            let mut request = vec![
                ("Id", text(&format!("r{i}"))),
                (
                    "Want",
                    one_of(dice, mess, &["hold", "letIn", "super", "place"]),
                ),
                ("Part", one_of(dice, mess, &PARTS)),
                ("Under", one_of(dice, mess, &PARTS)),
                ("Position", one_of(dice, mess, &["h0", "h1", "h2"])),
                ("User", one_of(dice, mess, &SIGN_INS)),
                ("AskedBy", one_of(dice, mess, &SIGN_INS)),
            ];
            request.extend(dates(dice, mess));
            record(request)
        })
        .collect();
    let mut center = Vec::new();
    for (name, items) in [
        ("parts", parts),
        ("users", users),
        ("positions", positions),
        ("letIns", let_ins),
        ("requests", requests),
        ("record", vec![]),
    ] {
        if name == "users" || !dice.percent(5) {
            center.push((name, listed(dice, mess, items)));
        }
    }
    record(center)
}

/// Mostly something that is there.
fn there(dice: &mut Dice, ids: &[String], or: &[&str]) -> Value {
    if ids.is_empty() || dice.percent(4) {
        one_of(dice, 20, or)
    } else {
        text(dice.pick(ids))
    }
}

/// A change someone might make, or now and then one that can't be read.
fn made_up_change(dice: &mut Dice, center: &Value) -> Value {
    let mut fields = Vec::new();
    let act = match dice.below(100) {
        0..=39 => "ask",
        40..=77 => "decide",
        78..=80 => "withdraw",
        81..=86 => "end",
        87..=90 => "remove",
        91 => "stepDown",
        92..=94 => "eraseName",
        95..=98 => "addPosition",
        _ => "Ask",
    };
    // Little is decided or withdrawn while nothing waits.
    let act = match act {
        "decide" | "withdraw" if ids(center, "requests").is_empty() && dice.percent(95) => "ask",
        _ => act,
    };
    match act {
        "ask" => {
            let want = *dice.pick(&["hold", "hold", "letIn", "letIn", "super", "place"]);
            fields.push(("want", one_of(dice, 1, &[want])));
            fields.push(("position", there(dice, &ids(center, "positions"), &["h9"])));
            fields.push(("part", one_of(dice, 2, &PARTS)));
            fields.push(("under", one_of(dice, 2, &PARTS)));
            let user = dice.text(&SIGN_INS);
            let is_here = ids(center, "users")
                .iter()
                .any(|id| Some(id.as_str()) == user.as_str());
            if dice.percent(if is_here { 3 } else { 40 }) {
                fields.push(("sameAs", dice.text(&SIGN_INS)));
            }
            fields.push(("user", user));
            fields.push(("from", one_of(dice, 3, &DAYS)));
            if dice.percent(50) {
                fields.push(("to", one_of(dice, 10, &DAYS[2..])));
            }
        }
        "decide" => {
            let waiting = records(center, "requests");
            fields.push(("request", there(dice, &ids(center, "requests"), &["r9"])));
            fields.push((
                "yes",
                if dice.percent(2) {
                    odd(dice)
                } else {
                    Value::Bool(dice.percent(85))
                },
            ));
            // What the request says, mostly.
            let said = waiting
                .iter()
                .find(|r| text_of(r, "Id") == fields[0].1.to_text());
            let said = said.map_or(Value::Null, |r| r.get("SameAs").or_else(Value::Null));
            fields.push(match dice.below(20) {
                0 => ("sameAs", dice.text(&SIGN_INS)),
                1 => ("sameAs", Value::Undefined),
                _ => ("sameAs", said),
            });
        }
        "withdraw" => fields.push(("request", there(dice, &ids(center, "requests"), &["r9"]))),
        "end" => {
            if dice.percent(60) {
                fields.push(("position", there(dice, &ids(center, "positions"), &["h9"])));
                fields.push(("user", dice.text(&SIGN_INS)));
            }
            if fields.is_empty() || dice.percent(3) {
                fields.push(("letIn", there(dice, &ids(center, "letIns"), &["l9"])));
            }
        }
        "remove" => fields.push(("user", dice.text(&SIGN_INS))),
        "eraseName" => {
            let removed: Vec<String> = records(center, "users")
                .iter()
                .filter(|user| matches!(user.get("Removed"), Value::Bool(true)))
                .map(|user| text_of(user, "Id"))
                .collect();
            fields.push(("user", there(dice, &removed, &SIGN_INS)));
        }
        "addPosition" => {
            fields.push(("part", one_of(dice, 5, &PARTS)));
            fields.push(("title", one_of(dice, 5, &["Lead", "Head of art", " \t"])));
        }
        _ => {}
    }
    action(act, fields)
}

/// Whoever makes it: whoever could, mostly.
fn made_up_asker(dice: &mut Dice, center: &Value, change: &Value) -> String {
    if dice.percent(8) {
        return dice.pick(&SIGN_INS).to_string();
    }
    if text_of(change, "do") == "withdraw" {
        let waiting = records(center, "requests");
        let own = waiting
            .iter()
            .find(|r| text_of(r, "Id") == text_of(change, "request"));
        return own.map_or(String::new(), |r| text_of(r, "AskedBy"));
    }
    let people = people(center);
    let act = match text_of(change, "do").as_str() {
        "ask" if dice.percent(15) => action("nothing", vec![]),
        "ask" => {
            let position = text_of(change, "position");
            let positions = records(center, "positions");
            let held = positions.iter().find(|p| text_of(p, "Id") == position);
            match text_of(change, "want").as_str() {
                "super" => action("askSuper", vec![]),
                "hold" => on_part("ask", &held.map_or(String::new(), |p| text_of(p, "Part"))),
                _ => on_part("ask", &text_of(change, "part")),
            }
        }
        _ => action("runAccess", vec![]),
    };
    let could = |user: &&String| answer(center, user, &act, DAYS[0]) == "yes";
    let mut from: Vec<&String> = people.keys().filter(could).collect();
    if from.is_empty() {
        from = people.keys().collect();
    }
    if from.is_empty() {
        "u1".to_string()
    } else {
        dice.pick(&from).to_string()
    }
}

#[test]
fn whatever_is_changed_what_is_always_true_stays_true() {
    let known = SIGN_INS.map(|id| record(vec![("Id", text(id)), ("Name", text("Dana Example"))]));
    // How often each change was made, and each refusal given, so walks that go nowhere can't pass.
    let mut seen: BTreeMap<String, usize> = BTreeMap::new();
    for seed in 1..=WALKS {
        let mut dice = Dice(seed);
        let mut center = made_up_center(&mut dice);
        let mut day = dice.below(3);
        let mut worked: Option<(usize, Allowed)> = None;
        for number in 0..STEPS {
            if dice.percent(10) && day + 1 < DAYS.len() {
                day += 1;
            }
            let change_made = made_up_change(&mut dice, &center);
            let by = made_up_asker(&mut dice, &center, &change_made);
            let now = record(vec![
                ("day", text(DAYS[day])),
                ("at", text(&format!("{}T09:{number:02}:00.000Z", DAYS[day]))),
                ("id", text(&format!("new{number}"))),
                ("known", list(known.to_vec())),
            ]);
            let as_given = encode(&center);
            let step = Step {
                answer: change(&center, &text(&by), &change_made, &now),
                center: center.clone(),
                by,
                change: change_made,
                now,
                day: DAYS[day],
            };
            // Said by the test itself when anything below fails.
            let _told = Told(format!(
                "seed {seed}, step {number}: change({as_given}, {}, {}, {}) gave {}",
                step.by,
                encode(&step.change),
                encode(&step.now),
                encode(&step.answer)
            ));
            assert_eq!(
                encode(&step.center),
                as_given,
                "It changed what it was given"
            );

            let did = text_of(&step.change, "do");
            if !step.answer.get("ok").truthy() {
                let why = text_of(&step.answer, "why");
                let refusal = record(vec![("ok", Value::Bool(false)), ("why", text(&why))]);
                assert_eq!(encode(&step.answer), encode(&refusal));
                *seen.entry(why).or_default() += 1;
                continue;
            }

            let after_center = step.answer.get("center");
            let before = match worked.take() {
                Some((on, before)) if on == day => before,
                _ => allowed(&step.center, step.day),
            };
            let after = allowed(&after_center, step.day);
            record_grew_by_one(&step, &after_center);
            let is_approval = did == "decide" && step.change.get("yes").truthy();
            if is_approval {
                let waiting = records(&step.center, "requests");
                let named = text_of(&step.change, "request");
                let request = waiting.iter().find(|r| text_of(r, "Id") == named);
                let request = request.expect("It approved nothing that was asked for");
                gives_only_what_was_asked(&step, request, &after_center, &before, &after);
                let alone = if step.answer.get("alone").truthy() {
                    " alone"
                } else {
                    ""
                };
                let what = format!("approve {}{alone}", text_of(request, "Want"));
                *seen.entry(what).or_default() += 1;
                if records(&after_center, "users").len() > records(&step.center, "users").len() {
                    *seen.entry("someone added".to_string()).or_default() += 1;
                }
                if after.people.len() > before.people.len()
                    && records(&after_center, "users").len() == records(&step.center, "users").len()
                {
                    *seen.entry("someone back".to_string()).or_default() += 1;
                }
            } else {
                assert!(!step.answer.get("alone").truthy());
                gives_nobody_anything(&before, &after);
                *seen.entry(did.clone()).or_default() += 1;
            }
            assert!(
                before.super_admins.is_empty() || !after.super_admins.is_empty(),
                "Nobody is a super admin any more"
            );
            names_are_out_whole(&after_center);
            if did == "remove" {
                names_nobody_removed(&step, &after_center);
            }
            let warns = step.answer.get("warn").is("oneSuperAdmin");
            if warns {
                assert!(did == "remove" || did == "stepDown");
                assert_eq!(after.super_people().len(), 1);
                *seen.entry("warn".to_string()).or_default() += 1;
            } else if before.super_people().len() > 1 {
                assert!(after.super_people().len() > 1, "It didn't warn");
            }
            center = after_center;
            worked = Some((day, after));
        }
    }
    for (what, least) in [
        ("ask", 1000),
        ("someone added", 50),
        ("someone back", 50),
        ("approve hold", 100),
        ("approve hold alone", 100),
        ("approve letIn", 100),
        ("approve letIn alone", 100),
        ("approve super", 100),
        ("approve super alone", 50),
        ("approve place", 50),
        ("approve place alone", 50),
        ("decide", 200),
        ("withdraw", 100),
        ("end", 100),
        ("remove", 100),
        ("stepDown", 100),
        ("eraseName", 100),
        ("addPosition", 200),
        ("warn", 100),
        ("unreadable", 100),
        ("notAUser", 100),
        ("notAllowed", 1000),
        ("gone", 500),
        ("loop", 50),
        ("unknownPerson", 100),
        ("badDates", 100),
        ("already", 100),
        ("whichPerson", 30),
        ("lastSuperAdmin", 50),
    ] {
        let times = seen.get(what).copied().unwrap_or(0);
        assert!(times >= least, "{what} came up {times} times: {seen:?}");
    }
}

/// Says which step it was when the test stops on it.
struct Told(String);

impl Drop for Told {
    fn drop(&mut self) {
        if std::thread::panicking() {
            eprintln!("{}", self.0);
        }
    }
}
