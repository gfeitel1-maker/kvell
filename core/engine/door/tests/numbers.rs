//! A teacher's ID number where the door cases don't reach (DATA-65, DATA-66): a holder at a location the
//! admin can't open is not named; teachers with none are numbered as the door opens what it kept; and
//! numbers are one series however the changes come.

mod support;

use kvell_door::Door;
use kvell_rules::Value;
use kvell_rules::json::parse;
use kvell_rules::value::{Object, text};
use support::{TestHost, obj};

fn door(records: &str, access_managers: &str) -> Door<TestHost> {
    let options = Object::of(vec![
        ("me", text("u1")),
        ("accessManagers", parse(access_managers).unwrap()),
    ]);
    Door::new(&parse(records).unwrap(), &obj(options), TestHost).unwrap()
}

fn numbers(door: &Door<TestHost>) -> Vec<String> {
    door.records()
        .get("teachers")
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t.get("Employee_Number__c").to_text())
        .collect()
}

fn change(door: &mut Door<TestHost>, json: &str) -> Value {
    let seen = door.now().unwrap();
    let c = parse(json)
        .unwrap()
        .with("seen", text(&seen))
        .with("location", text("c1"));
    door.apply(&c, Some(&text("u1"))).unwrap()
}

const CENTERS: &str = r#"[{"Id":"c1","Name":"Birch","Time_Zone__c":"UTC","Only_People_Chosen__c":false},{"Id":"c2","Name":"Maple","Time_Zone__c":"UTC","Only_People_Chosen__c":true,"OwnerId":"u2"}]"#;

// DATA-65
#[test]
fn a_number_held_where_the_admin_cant_open_is_refused_without_naming_the_teacher() {
    let mut d = door(
        &format!(
            r#"{{"centers":{CENTERS},"teachers":[{{"Id":"a","Name":"Ana Example","Center__c":"c1","Employee_Number__c":"1"}},{{"Id":"b","Name":"Lee Example","Center__c":"c2","Employee_Number__c":"2"}}]}}"#
        ),
        "[]",
    );
    let a = change(
        &mut d,
        r#"{"label":"Changed","steps":[{"op":"update","o":"Kvell_Teacher__c","id":"a","name":"x","fields":{"Employee_Number__c":"2"}}]}"#,
    );
    assert_eq!(
        a.get("message").to_text(),
        "Another teacher already has ID number 2."
    );
}

// DATA-66
#[test]
fn teachers_with_no_number_are_numbered_oldest_first_as_the_door_opens_and_once() {
    let records = format!(
        r#"{{"centers":{CENTERS},"teachers":[{{"Id":"a","Name":"Ana Example","Center__c":"c1"}},{{"Id":"b","Name":"Lee Example","Center__c":"c2","Employee_Number__c":"1"}},{{"Id":"c","Name":"Cara Float","Center__c":"c2","Employee_Number__c":""}},{{"Id":"d","Name":"Pat Test","Center__c":"c1","Employee_Number__c":"x"}}]}}"#
    );
    let d = door(&records, r#"["u1"]"#);
    assert_eq!(numbers(&d), ["2", "1", "3", "x"]);
    // The last is kept with the state, never on a location record (DATA-64).
    assert_eq!(d.state().get("idLast").to_number(), 3.0);
    assert!(
        d.records()
            .get("centers")
            .get_ref("0")
            .get("Last_Id_Number__c")
            .is_undefined()
    );
    // And is kept: a door opened again from that state makes no number twice.
    let options = Object::of(vec![
        ("me", text("u1")),
        ("accessManagers", parse(r#"["u1"]"#).unwrap()),
        ("saved", d.state()),
    ]);
    let again = Door::new(&d.records(), &obj(options), TestHost).unwrap();
    assert_eq!(again.state().get("idLast").to_number(), 3.0);
}

// DATA-65
#[test]
fn an_id_number_too_long_is_refused_in_the_words_people_read_and_spaces_do_not_count() {
    let mut d = door(
        r#"{"centers":[{"Id":"c1","Name":"Birch","Time_Zone__c":"UTC"}],"teachers":[{"Id":"a","Name":"Ana Example","Center__c":"c1","Employee_Number__c":"1"}]}"#,
        r#"["u1"]"#,
    );
    let over = format!(
        r#"{{"label":"Changed","steps":[{{"op":"update","o":"Kvell_Teacher__c","id":"a","name":"x","fields":{{"Employee_Number__c":"{}"}}}}]}}"#,
        "A".repeat(41)
    );
    let said = change(&mut d, &over).get("message").to_text();
    assert!(
        said.ends_with("doesn't work for ID Number. Nothing was saved."),
        "{said}"
    );
    // 40 characters with spaces about them is 40 characters.
    let spaced = format!(
        r#"{{"label":"Changed","steps":[{{"op":"update","o":"Kvell_Teacher__c","id":"a","name":"x","fields":{{"Employee_Number__c":" {} "}}}}]}}"#,
        "A".repeat(40)
    );
    assert!(change(&mut d, &spaced).get("ok").truthy());
    assert_eq!(numbers(&d), ["A".repeat(40)]);
}

// DATA-64
#[test]
fn numbers_made_one_change_after_another_never_repeat() {
    let mut d = door(
        r#"{"centers":[{"Id":"c1","Name":"Birch","Time_Zone__c":"UTC"}],"teachers":[]}"#,
        r#"["u1"]"#,
    );
    let add = r#"{"label":"Added","steps":[{"op":"create","o":"Kvell_Teacher__c","name":"Pat","fields":{"Name":"Pat","Role__c":"Lead"}}]}"#;
    for _ in 0..3 {
        assert!(change(&mut d, add).get("ok").truthy());
    }
    assert_eq!(numbers(&d), ["1", "2", "3"]);
}

// DATA-66 DATA-67: an erased person is never numbered as the door opens what it kept.
#[test]
fn an_erased_person_is_never_numbered_as_the_door_opens() {
    let records = format!(
        r#"{{"centers":{CENTERS},"teachers":[{{"Id":"a","Name":"Former teacher","Center__c":"c1","Erased__c":true,"Employee_Number__c":null}},{{"Id":"b","Name":"Lee Example","Center__c":"c1"}}]}}"#
    );
    let d = door(&records, r#"["u1"]"#);
    assert_eq!(numbers(&d), ["null", "1"]);
    assert_eq!(d.state().get("idLast").to_number(), 1.0);
}

// FILE-22 DATA-67: an erased person comes in with a file for any admin, erased and with no number; a
// plain add can't say so (as scripts/memoryDoor.test.js holds memoryDoor to it).
#[test]
fn an_erased_person_comes_in_with_a_file_erased_and_with_no_number() {
    let mut d = door(
        r#"{"centers":[{"Id":"c1","Name":"Birch","Time_Zone__c":"UTC"}],"teachers":[{"Id":"t1","Name":"Ana Example","Center__c":"c1","Employee_Number__c":"1"}]}"#,
        "[]",
    );
    let opened = change(
        &mut d,
        r#"{"label":"Opened a Kvell file","group":"file:f2","steps":[{"op":"create","o":"Kvell_Center__c","fields":{"Name":"Cedar Test Center"}}]}"#,
    );
    assert!(opened.get("ok").truthy());
    let cedar = d
        .records()
        .get("centers")
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c.get("Name").is("Cedar Test Center"))
        .unwrap()
        .get("Id");
    let seen = d.now().unwrap();
    let fill = parse(r#"{"label":"Opened a Kvell file","group":"file:f2","steps":[{"op":"fill","o":"Kvell_Teacher__c","records":[
        {"ref":"x1","name":"Former teacher","fields":{"Name":"Former teacher","Role__c":"Lead","Active__c":false,"Erased__c":true}},
        {"ref":"x2","name":"Former teacher","fields":{"Name":"Former teacher","Role__c":"Lead","Active__c":false,"Erased__c":true}},
        {"ref":"x3","name":"Ben Test","fields":{"Name":"Ben Test","Role__c":"Lead","Active__c":true,"Erased__c":true,"Email__c":"ben@example.com"}},
        {"ref":"x4","name":"Pat Test","fields":{"Name":"Pat Test","Role__c":"Lead","Active__c":true,"Erased__c":false}}
    ]}]}"#)
    .unwrap()
    .with("seen", text(&seen))
    .with("location", cedar.clone());
    let filled = d.apply(&fill, Some(&text("u1"))).unwrap();
    assert!(
        filled.get("ok").truthy(),
        "{}",
        filled.get("message").to_text()
    );
    let made: Vec<Value> = d
        .records()
        .get("teachers")
        .as_array()
        .unwrap()
        .iter()
        .filter(|t| t.get("Center__c").same(&cedar))
        .cloned()
        .collect();
    let seen: Vec<(String, String, String, String)> = made
        .iter()
        .map(|t| {
            (
                t.get("Name").to_text(),
                t.get("Erased__c").to_text(),
                t.get("Employee_Number__c").to_text(),
                t.get("Email__c").to_text(),
            )
        })
        .collect();
    let row = |a: &str, b: &str, c: &str, d: &str| (a.into(), b.into(), c.into(), d.into());
    assert_eq!(
        seen,
        vec![
            row("Former teacher", "true", "null", "null"),
            row("Former teacher", "true", "null", "null"),
            row("Former teacher", "true", "null", "null"),
            row("Pat Test", "undefined", "2", "undefined"),
        ]
    );
    let added = change(
        &mut d,
        r#"{"label":"Added a teacher","steps":[{"op":"create","o":"Kvell_Teacher__c","fields":{"Name":"Pat Test","Role__c":"Lead","Erased__c":true}}]}"#,
    );
    assert_eq!(
        added.get("message").to_text(),
        "That can't be set here. Nothing was saved."
    );
}
