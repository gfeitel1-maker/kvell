//! A door put back to a mark (CLOUD-7): only what changed since is undone, whatever the door holds, and
//! it is then exactly as it was: records, history and state, maps in their order.

mod support;

use kvell_door::Door;
use kvell_rules::Value;
use kvell_rules::json::{parse, stringify};
use kvell_rules::value::{Object, text};
use support::{TestHost, obj, read};

fn door() -> Door<TestHost> {
    let table = read("../../door/cases/staticresources/KvellDoorCases.json");
    let options = Object::of(vec![("me", text("u1")), ("users", table.get("users"))]);
    Door::new(&table.get("records"), &obj(options), TestHost).unwrap()
}

fn apply(door: &mut Door<TestHost>, steps: &str) -> Value {
    let change = format!(r#"{{"seen":"{}","steps":{steps}}}"#, door.now().unwrap());
    door.apply(&parse(&change).unwrap(), None).unwrap()
}

fn whole(door: &Door<TestHost>) -> String {
    stringify(&Value::Array(std::rc::Rc::new(vec![
        door.records(),
        door.history(),
        door.state(),
    ])))
    .unwrap()
}

// CLOUD-7
#[test]
fn a_door_put_back_to_its_mark_is_as_it_was_records_history_and_maps_in_order() {
    let mut d = door();
    assert!(
        apply(
            &mut d,
            r#"[{"op":"update","o":"Kvell_Room__c","id":"r1","fields":{"Child_Count__c":5}}]"#
        )
        .get("ok")
        .truthy()
    );
    let before = whole(&d);
    let mark = d.mark();
    // Changes of every kind the maps see: touched again and anew, removed (an age group: a room never is,
    // ACCESS-3), and a refusal inside.
    assert!(
        apply(
            &mut d,
            r#"[{"op":"update","o":"Kvell_Room__c","id":"r1","fields":{"Child_Count__c":6}}]"#
        )
        .get("ok")
        .truthy()
    );
    assert!(
        apply(
            &mut d,
            r#"[{"op":"delete","o":"Kvell_Age_Group__c","id":"g2"}]"#
        )
        .get("ok")
        .truthy()
    );
    assert!(apply(&mut d, r#"[{"op":"update","o":"Kvell_Teacher__c","id":"t1","fields":{"Mobile__c":"555-0100"}}]"#).get("ok").truthy());
    assert!(
        !apply(
            &mut d,
            r#"[{"op":"update","o":"Kvell_Age_Group__c","id":"g2","fields":{"Children_Per_Teacher__c":5}}]"#
        )
        .get("ok")
        .truthy()
    );
    let undo = format!(
        r#"{{"undo":"{}"}}"#,
        d.history()
            .as_array()
            .unwrap()
            .last()
            .unwrap()
            .get("id")
            .to_text()
    );
    assert!(
        d.apply(&parse(&undo).unwrap(), None)
            .unwrap()
            .get("ok")
            .truthy()
    );
    assert_ne!(whole(&d), before);
    d.back(mark);
    assert_eq!(whole(&d), before);
    // And it goes on as a door that never made them.
    assert!(
        apply(
            &mut d,
            r#"[{"op":"delete","o":"Kvell_Age_Group__c","id":"g2"}]"#
        )
        .get("ok")
        .truthy()
    );
}

// CLOUD-7
#[test]
fn a_mark_let_go_keeps_what_changed_and_the_next_mark_goes_back_only_to_itself() {
    let mut d = door();
    let first = d.mark();
    assert!(
        apply(
            &mut d,
            r#"[{"op":"delete","o":"Kvell_Age_Group__c","id":"g2"}]"#
        )
        .get("ok")
        .truthy()
    );
    d.release(first);
    let kept = whole(&d);
    let second = d.mark();
    assert!(
        apply(
            &mut d,
            r#"[{"op":"update","o":"Kvell_Room__c","id":"r1","fields":{"Child_Count__c":9}}]"#
        )
        .get("ok")
        .truthy()
    );
    d.back(second);
    assert_eq!(whole(&d), kept);
}

// HIST-27 CLOUD-7: an erasure put back to its mark puts back every history entry it rewrote, and what it
// said was rewritten; let go, its rewritten entries are said whole until the place says they are kept.
#[test]
fn an_erasure_put_back_to_its_mark_puts_back_the_entries_it_rewrote() {
    let table = read("../../door/cases/staticresources/KvellDoorCases.json");
    let mut records = table.get("records").as_object().unwrap().clone();
    let teachers: Vec<Value> = records
        .get("teachers")
        .unwrap()
        .as_array()
        .unwrap()
        .iter()
        .map(|t| {
            if t.get("Id").is("t1") {
                t.with("Active__c", Value::Bool(false))
            } else {
                t.clone()
            }
        })
        .collect();
    records.set("teachers", kvell_rules::value::list(teachers));
    let covers: Vec<Value> = records
        .get("covers")
        .unwrap()
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c.with("Date__c", text("2020-01-01")))
        .collect();
    records.set("covers", kvell_rules::value::list(covers));
    let options = Object::of(vec![("me", text("u1")), ("users", table.get("users"))]);
    let mut d = Door::new(&obj(records), &obj(options), TestHost).unwrap();
    assert!(apply(&mut d, r#"[{"op":"update","o":"Kvell_Teacher__c","id":"t1","name":"Ana Example","fields":{"Mobile__c":"555-0199"}}]"#).get("ok").truthy());
    let before = whole(&d);
    let mark = d.mark();
    let erase = format!(
        r#"{{"seen":"{}","erase":"t1","name":"Ana Example"}}"#,
        d.now().unwrap()
    );
    assert!(
        d.apply(&parse(&erase).unwrap(), None)
            .unwrap()
            .get("ok")
            .truthy()
    );
    let rewritten = d.rewritten_entries();
    let rewritten = rewritten.as_array().unwrap();
    assert_eq!(rewritten.len(), 1);
    assert!(!stringify(&rewritten[0]).unwrap().contains("Ana Example"));
    assert!(!stringify(&rewritten[0]).unwrap().contains("555-0199"));
    d.back(mark);
    assert_eq!(whole(&d), before);
    assert_eq!(d.rewritten_entries().as_array().unwrap().len(), 0);
    // Made again and let go: said until kept.
    let mark = d.mark();
    assert!(
        d.apply(&parse(&erase).unwrap(), None)
            .unwrap()
            .get("ok")
            .truthy()
    );
    d.release(mark);
    assert_eq!(d.rewritten_entries().as_array().unwrap().len(), 1);
    d.kept_rewritten();
    assert_eq!(d.rewritten_entries().as_array().unwrap().len(), 0);
    assert!(!whole(&d).contains("555-0199"));
}
