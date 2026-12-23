//! The door's cases (core/door/cases/staticresources/KvellDoorCases.json, which memoryDoor answers in
//! scripts/memoryDoor.test.js and Salesforce's door in KvellDoorCasesTest), played against the keeper in
//! Rust exactly as scripts/memoryDoor.test.js plays them.
//!
//! PENDING names the cases the keeper can't answer yet; since step 4's B3 it is empty, and every case must
//! pass. It may only shrink: a pending case that passes fails this test until it is taken off the list,
//! one on it may fail only by the keeper saying it can't do that yet.

mod support;

use std::collections::BTreeSet;

use kvell_door::Door;
use kvell_rules::Value;
use kvell_rules::json::{encode, stringify};
use kvell_rules::value::{Object, list, number, record, text};
use support::{TestHost, matches, obj, read};

/// How many cases may be pending. A pull request that takes cases off PENDING lowers it to match, so
/// the list can only shrink: raising it is a change anyone reading the diff sees.
const MOST_PENDING: usize = 0;

const PENDING: &[&str] = &[];

/// How the keeper says it can't do something yet.
const NOT_BUILT: &str = "Kvell's record keeper in Rust can't do this yet";

const TABLE: &str = "../../door/cases/staticresources/KvellDoorCases.json";

/// The table's records at their own location, with the other location's beside them.
fn two_locations(table: &Value) -> Object {
    let mut records = table.get("records").as_object().unwrap().clone();
    for name in [
        "ageGroups",
        "rooms",
        "teachers",
        "programs",
        "programDays",
        "specialDays",
    ] {
        let rows: Vec<Value> = records
            .get(name)
            .and_then(Value::as_array)
            .unwrap_or(&[])
            .iter()
            .map(|r| r.with("Center__c", text("c1")))
            .collect();
        records.set(name, list(rows));
    }
    for (name, more) in table.get("also").as_object().unwrap().entries() {
        let mut rows = records
            .get(name)
            .and_then(Value::as_array)
            .unwrap_or(&[])
            .to_vec();
        rows.extend(more.as_array().unwrap().iter().cloned());
        records.set(name, list(rows));
    }
    records
}

/// The case's `gone` records removed outside Kvell, as Salesforce's recycle bin keeps them.
fn remove_gone(records: &mut Object, gone: &Value) -> Vec<Value> {
    let mut removed = Vec::new();
    for id in gone.as_array().unwrap_or(&[]) {
        let (name, r) = records
            .entries()
            .find_map(|(name, rows)| {
                rows.as_array()?
                    .iter()
                    .find(|r| r.get("Id").same(id))
                    .map(|r| (name.to_string(), r.clone()))
            })
            .unwrap_or_else(|| {
                panic!(
                    "'gone' names {}, which isn't one of the table's records.",
                    id.to_text()
                )
            });
        let rows: Vec<Value> = records
            .get(&name)
            .unwrap()
            .as_array()
            .unwrap()
            .iter()
            .filter(|x| !x.get("Id").same(id))
            .cloned()
            .collect();
        records.set(&name, list(rows));
        removed.push(list(vec![
            id.clone(),
            r.get("Center__c").or_else(Value::Null),
        ]));
    }
    removed
}

/// The case's `set`: fields of the table's records changed before the case, list by list and id by id
/// (a null takes the field away).
fn set_fields(records: &mut Object, set: &Value) {
    for (name, by_id) in set
        .as_object()
        .map(|o| o.entries().collect::<Vec<_>>())
        .unwrap_or_default()
    {
        let rows: Vec<Value> = records
            .get(name)
            .and_then(Value::as_array)
            .unwrap_or(&[])
            .iter()
            .map(|r| {
                let mut r = r.as_object().unwrap().clone();
                if let Some(fields) = by_id.get(&r.get("Id").unwrap().to_text()).as_object() {
                    for (field, value) in fields.entries() {
                        if value.is_null() {
                            r.remove(field);
                        } else {
                            r.set(field, value.clone());
                        }
                    }
                }
                obj(r)
            })
            .collect();
        records.set(name, list(rows));
    }
}

/// '$made.<ref>' in a change: the record an earlier change made for that ref.
fn resolve(v: &Value, refs: &Object) -> Value {
    match v {
        Value::String(s) => match s.strip_prefix("$made.") {
            Some(r) => refs
                .get(r)
                .cloned()
                .unwrap_or_else(|| panic!("no earlier change made {s}")),
            None => v.clone(),
        },
        Value::Array(a) => list(a.iter().map(|x| resolve(x, refs)).collect()),
        Value::Object(o) => {
            let mut out = Object::new();
            for (k, x) in o.entries() {
                out.set(k, resolve(x, refs));
            }
            obj(out)
        }
        other => other.clone(),
    }
}

/// `{ seen, ...change }`.
fn seen_first(seen: &str, change: &Value) -> Value {
    let mut out = Object::of(vec![("seen", text(seen))]);
    for (k, x) in change.as_object().unwrap().entries() {
        out.set(k, x.clone());
    }
    obj(out)
}

/// '$last', '$first', '$<n>': the history entry an earlier change made.
fn entry(made: &[Value], which: &str) -> Value {
    match which {
        "$last" => made.last().cloned(),
        "$first" => made.first().cloned(),
        n if n.starts_with('$') => made.get(n[1..].parse::<usize>().unwrap() - 1).cloned(),
        _ => Some(text(which)),
    }
    .unwrap()
}

/// An Undo, a Send (as KvellController.sendMessages) or a change with when its records were read.
fn send(
    door: &mut Door<TestHost>,
    change: &Value,
    seen: &str,
    made: &[Value],
    by: Option<&Value>,
) -> Result<Value, String> {
    if change.get("send").truthy() {
        return door.send(&change.get("send"), &change.get("label"), by, None);
    }
    match change.get("undo").as_str() {
        Some(undo) => door.apply(&change.with("undo", entry(made, undo)), by),
        None => door.apply(&seen_first(seen, change), by),
    }
}

/// What this keeper must answer: the case's own, or what it names for this keeper on purpose (`keepers`).
fn wanted(c: &Value) -> Value {
    let mut out = c.as_object().unwrap().clone();
    if let Some(mine) = c.get("keepers").get("rust").as_object() {
        for (k, x) in mine.entries() {
            out.set(k, x.clone());
        }
    }
    obj(out)
}

/// The history a case expects, its `undoes` ('$<n>') made the entries they name.
fn expected_history(want: &Value, made: &[Value]) -> Value {
    let entries = want.as_array().unwrap_or(&[]);
    list(
        entries
            .iter()
            .map(|e| match e.get("undoes").as_str() {
                Some(n) => e.with("undoes", entry(made, n)),
                None => e.clone(),
            })
            .collect(),
    )
}

/// One case played; what didn't hold, if anything.
fn play(table: &Value, c: &Value) -> Result<(), String> {
    let mut records = if c.get("empty").truthy() {
        Object::new()
    } else if c.get("also").truthy() {
        two_locations(table)
    } else {
        table.get("records").as_object().unwrap().clone()
    };
    set_fields(&mut records, &c.get("set"));
    let removed = remove_gone(&mut records, &c.get("gone"));
    let mut options = Object::of(vec![
        ("me", text("u1")),
        ("users", table.get("users")),
        (
            "accessManagers",
            c.get("accessManagers").or_else(list(vec![])),
        ),
    ]);
    // The center's last ID number: the table's, the second location's with `also`, or the case's own (DATA-64).
    let id_last = if !c.get("startLast").is_undefined() {
        c.get("startLast")
    } else if c.get("empty").truthy() {
        number(0.0)
    } else if c.get("also").truthy() {
        table.get("alsoLast")
    } else {
        table.get("last")
    };
    let mut saved = vec![("idLast", id_last)];
    if !removed.is_empty() {
        saved.push(("removed", list(removed)));
    }
    options.set("saved", record(saved));
    let mut door = Door::new(&obj(records), &obj(options), TestHost)?;
    let start_seen = door.now()?;
    let mut made = Vec::new();
    let mut refs = Object::new();
    let earlier = c.get("earlier");
    for e in earlier.as_array().unwrap_or(&[]) {
        let seen = door.now()?;
        let answer = send(
            &mut door,
            &resolve(&e.get("change"), &refs),
            &seen,
            &made,
            Some(&e.get("by")),
        )?;
        if !answer.get("ok").is_truthy_true() {
            return Err(format!(
                "an earlier change was answered {}",
                encode(&answer)
            ));
        }
        made.push(answer.get("entryId"));
        // An Undo or a Send makes no record.
        if let Some(ids) = answer.get("ids").as_object() {
            for (k, x) in ids.entries() {
                refs.set(k, x.clone());
            }
        }
    }
    // 'same': the second the last earlier change was saved in.
    let seen = if c.get("seen").is("start") {
        start_seen
    } else if c.get("seen").is("same") {
        let history = door.history();
        history
            .as_array()
            .unwrap()
            .last()
            .unwrap()
            .get("at")
            .to_text()
    } else {
        door.now()?
    };
    let answer = send(
        &mut door,
        &resolve(&c.get("change"), &refs),
        &seen,
        &made,
        None,
    )?;
    // What the change itself made is named by its ref too.
    if let Some(ids) = answer.get("ids").as_object() {
        for (k, x) in ids.entries() {
            refs.set(k, x.clone());
        }
    }
    let want = wanted(c);
    let mut wrong = Vec::new();
    if !matches(&answer, &want.get("answer")) {
        wrong.push(format!("answered {}", encode(&answer)));
    }
    let all = door.records();
    for (name, count) in want
        .get("counts")
        .as_object()
        .map(|o| o.entries().collect::<Vec<_>>())
        .unwrap_or_default()
    {
        let have = all.get(name).as_array().map_or(0, <[Value]>::len);
        if have as f64 != count.to_number() {
            wrong.push(format!("{name}: {have} records, not {}", count.to_text()));
        }
    }
    if !want.get("last").is_undefined()
        && door.state().get("idLast").to_number() != want.get("last").to_number()
    {
        wrong.push(format!(
            "the center's last is {}",
            encode(&door.state().get("idLast"))
        ));
    }
    // HIST-27: after an erasure, nothing the keeper holds, in any record or history entry, still says
    // what was erased (letter case ignored).
    let kept = stringify(&list(vec![all.clone(), door.history()]))
        .unwrap_or_default()
        .to_lowercase();
    for gone in want.get("absent").as_array().unwrap_or(&[]) {
        if kept.contains(&gone.to_text().to_lowercase()) {
            wrong.push(format!("{} is still kept", gone.to_text()));
        }
    }
    for (name, by_id) in want
        .get("fields")
        .as_object()
        .map(|o| o.entries().collect::<Vec<_>>())
        .unwrap_or_default()
    {
        let rows = all.get(name);
        let rows = rows.as_array().unwrap_or(&[]);
        for (named, fields) in by_id.as_object().unwrap().entries() {
            // A record an earlier change or this one made (`$made.<ref>`) is named by its ref.
            let id = &*named.strip_prefix("$made.").map_or_else(
                || named.to_string(),
                |r| {
                    refs.get(r)
                        .map_or_else(|| named.to_string(), Value::to_text)
                },
            );
            let fine = if id == "$only" {
                rows.len() == 1 && matches(&rows[0], fields)
            } else {
                rows.iter()
                    .find(|r| r.get("Id").is(id))
                    .is_some_and(|r| matches(r, fields))
            };
            if !fine {
                wrong.push(format!("{name} {id} isn't {}", encode(fields)));
            }
        }
    }
    let history = door.history();
    if want.get("history").truthy()
        && !matches(&history, &expected_history(&want.get("history"), &made))
    {
        wrong.push(format!("the history is {}", encode(&history)));
    }
    let history = history.as_array().unwrap();
    let made_at = c.get("madeAt");
    if made_at.truthy() {
        let last_group = all
            .get("ageGroups")
            .as_array()
            .unwrap()
            .last()
            .map(|g| g.get("Center__c"));
        if !history
            .last()
            .is_some_and(|e| e.get("location").same(&made_at))
            || !last_group.is_some_and(|g| g.same(&made_at))
        {
            wrong.push(format!("not made at {}", made_at.to_text()));
        }
    }
    // A refusal leaves no history entry (HIST-6).
    if !answer.get("ok").is_truthy_true() {
        let kept = history.iter().filter(|e| !e.get("undoes").truthy()).count();
        let changes = earlier
            .as_array()
            .unwrap_or(&[])
            .iter()
            .filter(|e| e.get("change").get("undo").is_nullish())
            .count();
        if kept != changes {
            wrong.push("a refusal left a history entry".into());
        }
    }
    if wrong.is_empty() {
        Ok(())
    } else {
        Err(wrong.join("; "))
    }
}

trait True {
    fn is_truthy_true(&self) -> bool;
}
impl True for Value {
    fn is_truthy_true(&self) -> bool {
        matches!(self, Value::Bool(true))
    }
}

// ACCESS-52 HIST-25 HIST-26 HIST-27 HIST-28 HIST-29 HIST-30 HIST-34 DATA-67
// CLOUD-7 ACT-7 ACT-76 ACT-79 HIST-2 HIST-3 HIST-5 HIST-8 HIST-19 HIST-21 HIST-22 ROOMS-47
#[test]
fn the_keeper_in_rust_answers_the_door_cases_as_memory_door_does_save_those_pending() {
    let table = read(TABLE);
    let cases = table.get("cases");
    let cases = cases.as_array().unwrap();
    assert_eq!(
        PENDING.len(),
        MOST_PENDING,
        "PENDING holds {} cases: set MOST_PENDING to that, and never raise it",
        PENDING.len()
    );
    let names: BTreeSet<String> = cases.iter().map(|c| c.get("name").to_text()).collect();
    assert_eq!(names.len(), cases.len(), "two cases share a name");
    for p in PENDING {
        assert!(
            names.contains(*p),
            "PENDING names {p:?}, which isn't a case"
        );
    }
    let mut failed = Vec::new();
    let mut passed_but_pending = Vec::new();
    for c in cases {
        let name = c.get("name").to_text();
        let pending = PENDING.contains(&name.as_str());
        match (play(&table, c), pending) {
            (Ok(()), true) => passed_but_pending.push(name),
            (Err(why), false) => failed.push(format!("{name}: {why}")),
            // Pending only for what isn't built: anything else wrong with it is a failure like any other.
            (Err(why), true) if !why.contains(NOT_BUILT) => failed.push(format!("{name}: {why}")),
            _ => {}
        }
    }
    assert!(
        failed.is_empty(),
        "{} cases not answered as memoryDoor answers them:\n{}",
        failed.len(),
        failed.join("\n")
    );
    assert!(
        passed_but_pending.is_empty(),
        "these cases pass now; take them off PENDING:\n{}",
        passed_but_pending.join("\n")
    );
}

// DATA-47: the field cases, every one, none pending (piece D).
#[test]
fn the_keeper_in_rust_holds_every_field_to_the_field_contract() {
    let table = read(TABLE);
    let cases = table.get("fieldCases");
    let cases = cases.as_array().unwrap();
    assert!(!cases.is_empty());
    let failed: Vec<String> = cases
        .iter()
        .filter_map(|c| {
            play(&table, c)
                .err()
                .map(|why| format!("{}: {why}", c.get("name").to_text()))
        })
        .collect();
    assert!(
        failed.is_empty(),
        "{} field cases not answered as the contract says:\n{}",
        failed.len(),
        failed.join("\n")
    );
}
