//! Field checks (DATA-47) where the field cases don't reach: numbers sent as text read as Apex's
//! Decimal.valueOf reads them, times as KvellDoor.wallClock takes them, and a link to a removed record.

mod support;

use kvell_door::Door;
use kvell_rules::Value;
use kvell_rules::json::parse;
use kvell_rules::value::{Object, text};
use support::{TestHost, obj, read};

fn door() -> Door<TestHost> {
    let table = read("../../door/cases/staticresources/KvellDoorCases.json");
    let options = Object::of(vec![("me", text("u1")), ("users", table.get("users"))]);
    Door::new(&table.get("records"), &obj(options), TestHost).unwrap()
}

/// One change of one step, read just now, as u1.
fn apply(door: &mut Door<TestHost>, step: &str) -> Value {
    let change = format!(r#"{{"seen":"{}","steps":[{step}]}}"#, door.now().unwrap());
    door.apply(&parse(&change).unwrap(), None).unwrap()
}

fn room_count(door: &mut Door<TestHost>, count: &str) -> Value {
    let answer = apply(
        door,
        &format!(
            r#"{{"op":"update","o":"Kvell_Room__c","id":"r1","fields":{{"Child_Count__c":{count}}}}}"#
        ),
    );
    if answer.get("ok").truthy() {
        let records = door.records();
        let rooms = records.get("rooms");
        let r1 = rooms
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r.get("Id").is("r1"))
            .unwrap()
            .clone();
        r1.get("Child_Count__c")
    } else {
        Value::Undefined
    }
}

// DATA-47
#[test]
fn a_number_sent_as_text_is_read_as_apex_reads_it() {
    for (sent, kept) in [
        (r#""12""#, Some(12.0)),
        (r#""1e3""#, Some(1000.0)),
        (r#""1E2""#, Some(100.0)),
        (r#""+5""#, Some(5.0)),
        (r#""5.""#, Some(5.0)),
        (r#""7.0""#, Some(7.0)),
        (r#""-0""#, Some(0.0)),
        (r#"" 12 ""#, None),
        (r#""12 ""#, None),
        (r#""1,000""#, None),
        (r#""0x10""#, None),
        (r#""Infinity""#, None),
        (r#""NaN""#, None),
        (r#""1e""#, None),
        (r#"".""#, None),
        (r#"".5""#, None), // a number, but not a whole one
        (r#"true"#, None),
        // Whole as the text says, not as its nearest f64 (D177: Apex refuses both).
        (r#""1e-400""#, None),
        (r#""12.0000000000000000001""#, None),
        (r#""0e-400""#, Some(0.0)),
        (r#""1.200e1""#, Some(12.0)),
        (r#""-3E+0""#, Some(-3.0)),
        // Any decimal digit Apex reads, in any script of the Basic Multilingual Plane, mixed too.
        (r#""١٢""#, Some(12.0)),
        (r#""１２""#, Some(12.0)),
        (r#""1٢""#, Some(12.0)),
        (r#""١e٢""#, Some(100.0)),
        (r#""𝟏𝟐""#, None),
        (r#""²""#, None),
        (r#""①""#, None),
    ] {
        let got = room_count(&mut door(), sent);
        match kept {
            Some(n) => assert_eq!(got.as_number(), Some(n), "{sent}"),
            None => assert!(got.is_undefined(), "{sent} was kept as {got:?}"),
        }
    }
}

// DATA-47
#[test]
fn a_time_is_taken_as_kvell_door_wall_clock_takes_it() {
    // A request's times, which no rule of Salesforce's holds to 5-minute marks or an order (DATA-62).
    for (sent, fine) in [
        ("09:30", true),
        ("23:59", true),
        ("09:30:00", true),
        ("09:30:00Z", true),
        ("09:30:00.000Z", true),
        ("09:30:00.0", true),
        ("09:30Z", false),
        ("9:30", false),
        ("24:00", false),
        ("09:60", false),
        ("09:30:15", false),
        ("09:30:00.0000Z", false),
    ] {
        let answer = apply(
            &mut door(),
            &format!(
                r#"{{"op":"create","o":"Kvell_Request__c","fields":{{"Start_Time__c":"{sent}"}}}}"#
            ),
        );
        assert_eq!(answer.get("ok").truthy(), fine, "{sent}: {answer:?}");
    }
}

// DATA-47 HIST-21
#[test]
fn a_link_to_a_removed_record_is_refused() {
    let mut d = door();
    // An age group: a room is never removed (ACCESS-3).
    let gone = apply(
        &mut d,
        r#"{"op":"delete","o":"Kvell_Age_Group__c","id":"g2"}"#,
    );
    assert!(gone.get("ok").truthy(), "{gone:?}");
    // An age group is no teacher, and removed: refused, never kept. HIST-21 refuses it first, in memoryDoor's
    // words, as it does any change naming a removed record; the field check would refuse it too.
    let wrong = apply(
        &mut d,
        r#"{"op":"create","o":"Kvell_Absence__c","fields":{"Teacher__c":"g2","Date__c":"2026-12-08"}}"#,
    );
    assert!(!wrong.get("ok").truthy(), "{wrong:?}");
    assert_eq!(
        d.records()
            .get("absences")
            .as_array()
            .map_or(0, <[Value]>::len),
        0
    );
    // A removed age group where an age group goes: HIST-21's words, as memoryDoor's.
    let removed = apply(
        &mut d,
        r#"{"op":"update","o":"Kvell_Program__c","id":"p3","fields":{"Age_Group__c":"g2"}}"#,
    );
    assert!(!removed.get("ok").truthy());
    assert!(
        removed.get("message").to_text().contains("removed"),
        "{removed:?}"
    );
}

// DATA-47
#[test]
fn a_number_or_a_yes_or_no_in_a_text_field_is_kept_as_its_text_and_a_stray_location_refused() {
    let mut d = door();
    let saved = apply(
        &mut d,
        r#"{"op":"update","o":"Kvell_Teacher__c","id":"t1","fields":{"Name":12,"Mobile__c":true}}"#,
    );
    assert!(saved.get("ok").truthy(), "{saved:?}");
    let records = d.records();
    let t1 = records.get("teachers").as_array().unwrap()[0].clone();
    assert!(
        t1.get("Name").is("12") && t1.get("Mobile__c").is("true"),
        "{t1:?}"
    );
    let stray = apply(
        &mut d,
        r#"{"op":"create","o":"Kvell_Absence__c","fields":{"Teacher__c":"t1","Date__c":"2026-12-08","Center__c":"c1"}}"#,
    );
    assert!(
        stray
            .get("message")
            .to_text()
            .contains("doesn't keep Center"),
        "{stray:?}"
    );
}
