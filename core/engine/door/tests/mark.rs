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
    assert!(apply(&mut d, r#"[{"op":"create","o":"Kvell_Teacher__c","fields":{"Name":"Kim Sample","Role__c":"Float"}}]"#).get("ok").truthy());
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
