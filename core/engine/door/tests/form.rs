//! CLOUD-550: the teacher's time-off form on Cloudflare, answered by the keeper as Salesforce's
//! KvellTimeOffForm.send answers (FORM-1 to FORM-24). cloudflare/cloud.test.mjs runs it through the front.

mod support;

use kvell_door::Door;
use kvell_rules::Value;
use kvell_rules::json::{encode, parse};
use support::TestHost;

/// Monday 2026-12-07, 10:00 AM in New York.
const OPTIONS: &str = r#"{ "me": "u1", "users": { "u1": "Dana" }, "start": 1796655600000 }"#;

fn door(form_off: &str) -> Door<TestHost> {
    let records = parse(&format!(
        r#"{{
        "centers": [{{ "Id": "c1", "Name": "Birch Example", "Time_Zone__c": "America/New_York" {form_off} }}],
        "teachers": [
            {{ "Id": "t1", "Name": "Cara Float", "Email__c": "Cara.Float@example.org", "Active__c": true }},
            {{ "Id": "t2", "Name": "Ari Lead", "Email__c": "ari.lead@example.org", "Active__c": true, "Inactive_From__c": "2026-12-01" }},
            {{ "Id": "t3", "Name": "Noa Later", "Email__c": "noa.later@example.org", "Active__c": true, "First_Day__c": "2027-01-04" }}
        ],
        "specialDays": [{{ "Id": "s1", "Name": "Inspection", "Date__c": "2026-12-16", "No_New_Time_Off__c": true }}],
        "requests": []
    }}"#
    ))
    .unwrap();
    Door::new(&records, &parse(OPTIONS).unwrap(), TestHost).unwrap()
}

fn on() -> Door<TestHost> {
    door(r#", "Form_Off__c": false"#)
}

fn asked(over: &str) -> Value {
    let base = r#"{ "email": "cara.float@example.org", "kind": "vacation", "firstDay": "2026-12-15", "lastDay": "",
        "wholeDay": true, "startTime": null, "endTime": null, "note": "Family visit", "extra": "", "elapsedMs": 5000 }"#;
    let mut v = parse(base).unwrap();
    let over = parse(over).unwrap();
    if let (Value::Object(b), Some(o)) = (&mut v, over.as_object()) {
        let b = std::rc::Rc::make_mut(b);
        for (k, x) in o.entries() {
            b.set(k, x.clone());
        }
    }
    v
}

fn answer(d: &mut Door<TestHost>, over: &str) -> String {
    encode(&d.form(&asked(over)).unwrap().get("answer"))
}

fn requests(d: &Door<TestHost>) -> Vec<Value> {
    d.records().get("requests").as_array().unwrap().to_vec()
}

const SENT: &str = r#"{"outcome":"sent","errors":{},"message":null}"#;

// CLOUD-550 FORM-3 FORM-5 FORM-6
#[test]
fn a_request_is_saved_by_the_teacher_form_and_answered_the_same_matched_or_not() {
    let mut d = on();
    let entries = d.history().as_array().unwrap().len();
    let saved = d
        .form(&asked(r#"{ "email": " CARA.Float@example.org " }"#))
        .unwrap();
    assert!(saved.get("saved").truthy());
    assert_eq!(encode(&saved.get("answer")), SENT);
    // Ari's address is a teacher's who is inactive: unmatched, and the same answer.
    assert_eq!(
        answer(&mut d, r#"{ "email": "ari.lead@example.org" }"#),
        SENT
    );
    assert_eq!(answer(&mut d, r#"{ "email": "nobody@example.org" }"#), SENT);
    let r = requests(&d);
    assert_eq!(r.len(), 3);
    assert!(encode(&r[0]).contains(r#""Source__c":"Form","Status__c":"New","From__c":"cara.float@example.org","Kind__c":"Vacation","Start_Date__c":"2026-12-15","Text__c":"Family visit","Teacher__c":"t1""#));
    assert!(r[1].get("Teacher__c").is_undefined());
    assert!(r[2].get("Teacher__c").is_undefined());
    let history = d.history();
    let last = &history.as_array().unwrap()[entries];
    assert_eq!(last.get("by").to_text(), "the teacher form");
    assert_eq!(last.get("area").to_text(), "Requests");
    assert_eq!(last.get("location").to_text(), "c1");
}

// CLOUD-550 FORM-24
#[test]
fn the_form_is_off_until_the_location_turns_it_on() {
    for off in ["", r#", "Form_Off__c": true"#, r#", "Form_Off__c": null"#] {
        let mut d = door(off);
        assert_eq!(
            answer(&mut d, "{}"),
            r#"{"outcome":"closed","errors":{},"message":null}"#
        );
        assert!(requests(&d).is_empty());
    }
}

// CLOUD-550 FORM-4 FORM-7 FORM-8
#[test]
fn fields_are_checked_and_bots_are_thanked_without_saving() {
    let mut d = on();
    let checked = answer(
        &mut d,
        r#"{ "email": "a b@example.org", "kind": "nap", "firstDay": "2026-12-32", "wholeDay": false, "startTime": "10:00", "endTime": "09:00" }"#,
    );
    assert_eq!(
        checked,
        r#"{"outcome":"check","errors":{"email":"Enter an email address like name@example.org.","kind":"Choose sick, vacation or other.","firstDay":"Enter the first day off.","times":"The end time must be after the start time."},"message":null}"#
    );
    for bot in [
        r#"{ "extra": "filled" }"#,
        r#"{ "elapsedMs": 100 }"#,
        r#"{ "elapsedMs": null }"#,
    ] {
        assert_eq!(answer(&mut d, bot), SENT);
    }
    assert!(requests(&d).is_empty());
}

// CLOUD-550 FORM-22 FORM-23
#[test]
fn a_named_location_that_isnt_there_is_closed_and_dates_are_refused_only_on_facts() {
    let mut d = on();
    assert!(answer(&mut d, r#"{ "location": "c9" }"#).contains(r#""closed""#));
    assert_eq!(
        answer(&mut d, r#"{ "firstDay": "2026-12-12" }"#),
        r#"{"outcome":"refused","errors":{},"message":"We're closed that day."}"#
    );
    assert!(answer(&mut d, r#"{ "firstDay": "2026-12-16" }"#).contains(
        "We're not taking new time-off requests for that day. Please contact the office."
    ));
    assert_eq!(
        answer(
            &mut d,
            r#"{ "firstDay": "2026-12-16", "kind": "sick", "location": "c1" }"#
        ),
        SENT
    );
    assert_eq!(requests(&d).len(), 1);
}

// CLOUD-550 FORM-9 FORM-10
#[test]
fn three_a_day_from_one_address_and_fifty_at_a_location() {
    let mut d = on();
    for _ in 0..3 {
        assert_eq!(answer(&mut d, "{}"), SENT);
    }
    assert!(answer(&mut d, "{}").contains(r#""tooMany""#));
    for i in 0..47 {
        assert_eq!(
            answer(&mut d, &format!(r#"{{ "email": "p{i}@example.org" }}"#)),
            SENT
        );
    }
    assert!(answer(&mut d, r#"{ "email": "last@example.org" }"#).contains(r#""full""#));
    assert_eq!(requests(&d).len(), 50);
}

// CLOUD-550 FORM-4
#[test]
fn every_address_the_form_takes_is_saved_as_salesforce_saves_it() {
    let mut d = on();
    for email in [
        "a@.b.org",
        "a\u{00A0}b@example.org",
        "a\u{2003}b@example.org",
    ] {
        let over = format!(r#"{{ "email": {} }}"#, encode(&Value::from(email)));
        assert_eq!(answer(&mut d, &over), SENT, "{email}");
    }
    assert_eq!(requests(&d).len(), 3);
}

// CLOUD-550 FORM-6 DATA-68
#[test]
fn someone_who_has_not_started_yet_is_matched_as_one_who_has_not_left() {
    let mut d = on();
    assert_eq!(
        answer(&mut d, r#"{ "email": "noa.later@example.org" }"#),
        SENT
    );
    assert_eq!(
        answer(&mut d, r#"{ "email": "ari.lead@example.org" }"#),
        SENT
    );
    let kept: Vec<Value> = requests(&d).iter().map(|r| r.get("Teacher__c")).collect();
    assert_eq!(kept[0].as_str(), Some("t3"));
    assert_ne!(kept[1].as_str(), Some("t2"));
}

// CLOUD-550 FORM-6 DATA-80
#[test]
fn someone_with_a_job_in_two_departments_is_matched_to_the_one_whose_form_it_is() {
    let records = parse(
        r#"{
        "centers": [
            { "Id": "kids", "Name": "Kids Place", "Time_Zone__c": "America/New_York", "Form_Off__c": false },
            { "Id": "camp", "Name": "Summer Camp", "Time_Zone__c": "America/New_York", "Form_Off__c": false }
        ],
        "teachers": [
            { "Id": "t1", "Name": "Ana Example", "Center__c": "kids", "Email__c": "ana@example.org", "Active__c": true, "Employee_Number__c": "1" },
            { "Id": "t2", "Name": "Ana Example", "Center__c": "camp", "Email__c": "ana@example.org", "Active__c": true, "Employee_Number__c": "1" }
        ],
        "requests": []
    }"#,
    )
    .unwrap();
    let options = parse(
        r#"{ "me": "u1", "users": { "u1": "Dana" }, "start": 1796655600000, "saved": {
        "access": { "zone": "America/New_York", "parts": [{ "Id": "top", "Under": null, "Name": "Whole center" }, { "Id": "kids", "Under": "top" }, { "Id": "camp", "Under": "top" }],
            "users": [{ "Id": "u1", "Person": "Dana", "Super": true }], "positions": [], "letIns": [], "requests": [], "record": [] },
        "joined": [
            { "Person": "new-9", "Job": "t1", "By": "u1", "At": "2026-12-01T15:00:00.000Z", "Number": "1" },
            { "Person": "new-9", "Job": "t2", "By": "u1", "At": "2026-12-01T15:00:00.000Z", "Number": "2" }
        ] } }"#,
    )
    .unwrap();
    let mut d = Door::new(&records, &options, TestHost).unwrap();
    for place in ["camp", "kids"] {
        let over = format!(r#"{{ "email": "ana@example.org", "location": "{place}" }}"#);
        assert_eq!(answer(&mut d, &over), SENT, "{place}");
    }
    let kept: Vec<Value> = requests(&d).iter().map(|r| r.get("Teacher__c")).collect();
    assert_eq!(kept[0].as_str(), Some("t2"));
    assert_eq!(kept[1].as_str(), Some("t1"));
}
