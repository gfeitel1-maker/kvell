//! MSG-12: a send whose way to deliver fails stops there, as memoryDoor's does when its `deliver` throws:
//! the messages before it kept as sent, no history entry, and the failure given back.

mod support;

use kvell_door::{Deliver, Door};
use kvell_rules::Value;
use kvell_rules::json::parse;
use kvell_rules::value::{record, text};
use support::{TestHost, read};

const TABLE: &str = "../../door/cases/staticresources/KvellDoorCases.json";

// MSG-12
#[test]
fn a_way_to_deliver_that_fails_stops_the_send_there_and_says_so() {
    let table = read(TABLE);
    let options = parse(r#"{ "me": "u1", "users": { "u1": "Dana" } }"#).unwrap();
    let mut door = Door::new(&table.get("records"), &options, TestHost).unwrap();
    let wrote = door
        .apply(
            &parse(
                r#"{ "seen": "2026-12-07T14:00:00.000Z", "label": "Wrote 3 messages", "steps": [
                { "op": "create", "o": "Kvell_Message__c", "ref": "m1", "fields": { "Teacher__c": "t1", "Date__c": "2026-12-08", "Status__c": "Draft", "Channel__c": "Copy" } },
                { "op": "create", "o": "Kvell_Message__c", "ref": "m2", "fields": { "Teacher__c": "t2", "Date__c": "2026-12-08", "Status__c": "Draft", "Channel__c": "Copy" } },
                { "op": "create", "o": "Kvell_Message__c", "ref": "m3", "fields": { "Teacher__c": "t3", "Date__c": "2026-12-08", "Status__c": "Draft", "Channel__c": "Copy" } }
            ] }"#,
            )
            .unwrap(),
            None,
        )
        .unwrap();
    let ids = wrote.get("ids");
    let all = kvell_rules::value::list(vec![ids.get("m1"), ids.get("m2"), ids.get("m3")]);
    let entries = door.history().as_array().unwrap().len();

    let mut asked = 0;
    let mut fails_second = |_m: &Value, _t: &Value| {
        asked += 1;
        if asked == 2 {
            Err("boom".to_string())
        } else {
            Ok(record(vec![
                ("status", text("Sent")),
                ("result", text("By the place.")),
            ]))
        }
    };
    let before = door.now().unwrap();
    let how: Deliver = &mut fails_second;
    assert_eq!(
        door.send(&all, &text("Sent 3 messages"), None, Some(how))
            .err(),
        Some("boom".to_string())
    );
    let status = |id: &Value| {
        door.records()
            .get("messages")
            .as_array()
            .unwrap()
            .iter()
            .find(|m| m.get("Id").same(id))
            .unwrap()
            .get("Status__c")
            .to_text()
    };
    assert_eq!(
        [
            status(&ids.get("m1")),
            status(&ids.get("m2")),
            status(&ids.get("m3"))
        ],
        ["Sent", "Draft", "Draft"]
    );
    assert_eq!(door.history().as_array().unwrap().len(), entries);
    // The clock moved on a second, as memoryDoor's send moves it before it sends.
    let second = |at: &str| kvell_door::time::parse(at).unwrap();
    assert_eq!(second(&door.now().unwrap()) - second(&before), 1000.0);

    // The door goes on: the rest send Kvell's own way.
    let again = door
        .send(&all, &text("Sent 2 messages"), None, None)
        .unwrap();
    assert!(again.get("ok").truthy());
    assert_eq!(again.get("results").as_array().unwrap().len(), 2);
    assert_eq!(door.history().as_array().unwrap().len(), entries + 1);
}
