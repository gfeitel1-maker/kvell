//! A teacher's ID number where the door cases don't reach (DATA-65, DATA-66): a holder at a location the
//! admin can't open is not named; teachers with none are numbered as the door opens what it kept; and
//! numbers are one series however the changes come.

mod support;

use kvell_door::Door;
use kvell_rules::Value;
use kvell_rules::json::parse;
use kvell_rules::value::{Object, text};
use support::{TestHost, obj};

fn door(records: &str, overseers: &str) -> Door<TestHost> {
    let options = Object::of(vec![
        ("me", text("u1")),
        ("overseers", parse(overseers).unwrap()),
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
        ("overseers", parse(r#"["u1"]"#).unwrap()),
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
