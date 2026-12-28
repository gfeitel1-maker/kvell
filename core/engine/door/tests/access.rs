//! A center moved over (docs/engineering/access-door.md): the table of cases memoryDoor answers too
//! (core/door/cases/staticresources/KvellAccessDoorCases.json, played in scripts/accessDoor.test.js), every
//! one with its whole answer; then what the table can't show, the clock and what the keeper in Rust keeps
//! its own way. A missing file, a case about no base of the table, and a table with nothing in it all fail.

mod support;

use kvell_door::{Door, Host, Local};
use kvell_rules::json::{encode, parse, stringify};
use kvell_rules::value::{list, record, text};
use kvell_rules::{TextOrder, Value};
use support::{TestHost, read};

const TABLE: &str = "../../door/cases/staticresources/KvellAccessDoorCases.json";

/// The same value: a record's fields in any order, a list's items in theirs. A missing field isn't null.
fn equal(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b.iter()).all(|(a, b)| equal(a, b))
        }
        (Value::Object(a), Value::Object(b)) => {
            a.entries().count() == b.entries().count()
                && a.entries()
                    .all(|(name, value)| b.get(name).is_some_and(|other| equal(value, other)))
        }
        _ => a.same(b),
    }
}

/// As it is sent: a field that isn't there is left out.
fn as_sent(v: &Value) -> Value {
    stringify(v).map_or(Value::Null, |json| parse(&json).unwrap())
}

fn open<H: Host>(base: &Value, host: H) -> Door<H> {
    let or_none = |name: &str| base.get(name).or_else(list(vec![]));
    let options = record(vec![
        ("me", Value::Null),
        ("users", base.get("users")),
        ("emails", base.get("emails")),
        ("overseers", or_none("overseers")),
        ("left", or_none("left")),
        ("saved", base.get("state")),
    ]);
    Door::new(&base.get("records"), &options, host).unwrap()
}

fn play<H: Host>(door: &mut Door<H>, call: &Value) -> Value {
    let by = &call.get("by");
    let with = call.get("with");
    let answer = match call.get("do").to_text().as_str() {
        "change" | "undo" | "erase" => door.apply(&with, Some(by)),
        "load" => door.load(
            &with.get("from"),
            &with.get("to"),
            &with.get("location"),
            &Value::Null,
            Some(by),
        ),
        "whoCanOpen" => door.who_can_open(&with.get("location").or_else(with.clone()), Some(by)),
        "accessPage" => door.access_page(Some(by)),
        "changeAccess" => door.change_access(&with, Some(by)),
        "findToErase" => door.find_to_erase(&with.get("name"), &with.get("number"), Some(by)),
        "changePerson" => door.change_person(&with, Some(by)),
        "jobsOf" => door.jobs_of(&with.get("job"), Some(by)),
        "look" => door.file_look(&with.get("location"), &with.get("since"), Some(by)),
        other => panic!("no call {other}"),
    };
    as_sent(&answer.unwrap_or_else(|why| record(vec![("throws", why.into())])))
}

fn kept<H: Host>(door: &Door<H>) -> Value {
    as_sent(&record(vec![
        ("records", door.records()),
        ("history", door.history()),
        ("access", door.state().get("access")),
        ("joined", door.state().get("joined")),
    ]))
}

/// What a case about someone with several jobs says is kept: who is joined, every ID number, each line of
/// the history, and the last ID number given.
fn jobs_kept<H: Host>(door: &Door<H>) -> Value {
    let (records, history) = (door.records(), door.history());
    let teachers = records.get("teachers");
    let mut numbers = record(vec![]);
    for t in teachers.as_array().unwrap() {
        numbers = numbers.with(&t.get("Id").to_text(), t.get("Employee_Number__c"));
    }
    let lines = history.as_array().unwrap().iter().map(|e| {
        let fields = ["location", "label", "byId"];
        record(fields.map(|f| (f, e.get(f))).to_vec())
    });
    record(vec![
        ("joined", door.state().get("joined")),
        ("numbers", numbers),
        ("history", list(lines.collect())),
        ("idLast", door.state().get("idLast")),
    ])
}

#[test]
fn every_case_of_the_table_gets_its_whole_answer_and_keeps_what_it_says() {
    let table = read(TABLE);
    let bases = table.get("bases");
    let cases = table.get("cases");
    let cases = cases.as_array().expect("The table has no list of cases.");
    assert!(!cases.is_empty(), "The table has no cases.");

    let mut wrong = Vec::new();
    for case in cases {
        let name = case.get("name").to_text();
        for field in ["name", "proves", "base", "call", "answer"] {
            assert!(
                case.as_object().is_some_and(|c| c.has(field)),
                "\"{name}\" has no \"{field}\"."
            );
        }
        let base = bases.get(&case.get("base").to_text());
        assert!(
            base.as_object().is_some(),
            "\"{name}\" is about a base the table doesn't have."
        );
        let mut door = open(&base, TestHost);
        for call in case.get("earlier").as_array().unwrap_or(&[]) {
            play(&mut door, call);
        }
        let before = kept(&door);
        let mut check = |what: &str, got: &Value, expected: &Value| {
            if !equal(got, expected) {
                wrong.push(format!(
                    "{name}: {what}\n  expected {}\n  got      {}",
                    encode(expected),
                    encode(got)
                ));
            }
        };
        let answer = play(&mut door, &case.get("call"));
        check("answer", &answer, &case.get("answer"));
        let after = kept(&door);
        if !case.get("access").is_undefined() {
            check("access", &after.get("access"), &case.get("access"));
        }
        if !case.get("keeps").is_undefined() {
            check("keeps", &jobs_kept(&door), &case.get("keeps"));
        }
        if case.get("unchanged").truthy() {
            check("unchanged", &after, &before);
        }
    }
    assert!(
        wrong.is_empty(),
        "{} wrong in {} cases:\n{}",
        wrong.len(),
        cases.len(),
        wrong.join("\n")
    );
}

// ---------- what the table can't show ----------

/// The tests' host with a real clock, stopped at an instant.
struct At(&'static str);

impl Host for At {
    fn clock(&self) -> Option<f64> {
        kvell_door::time::parse(self.0)
    }
    fn local(&self, at: f64, zone: &str) -> Option<Local> {
        TestHost.local(at, zone)
    }
    fn order(&self) -> &dyn TextOrder {
        &kvell_rules::PlainOrder
    }
}

/// Dana is a super admin and in charge of Maple; Riley is let in there until December 23. Oak is nobody's.
fn center() -> Value {
    parse(
        r#"{
        "users": { "u1": "Dana Example", "u2": "Riley Example" },
        "records": {
            "centers": [{ "Id": "c1", "Name": "Maple" }, { "Id": "c2", "Name": "Oak" }],
            "teachers": [{ "Id": "t1", "Name": "Ana Example", "Center__c": "c1", "Employee_Number__c": "7" }],
            "messages": [{ "Id": "m1", "Teacher__c": "t1", "Status__c": "Draft", "Channel__c": "Copy" }]
        },
        "state": {
            "time": 1797500000000, "n": 0, "touched": [], "chosen": [], "removed": [], "idLast": 7,
            "history": [
                { "id": "e1", "location": "c1", "group": "file:a", "byId": "u2", "at": "2026-12-20T00:00:00.000Z", "records": [] },
                { "id": "e2", "location": null, "group": null, "byId": "u2", "at": "2026-12-20T00:00:00.000Z", "records": [] }
            ],
            "access": {
                "parts": [{ "Id": "c1", "Under": null }, { "Id": "c2", "Under": null }],
                "users": [{ "Id": "u1", "Person": "p1", "Super": true }, { "Id": "u2", "Person": "p2" }],
                "positions": [{ "Id": "h1", "Part": "c1", "Title": "Director", "Holders": [{ "User": "u1", "From": "2026-12-01", "To": null }] }],
                "letIns": [{ "Id": "l1", "User": "u2", "Part": "c1", "From": "2026-12-01", "To": "2026-12-23" }],
                "zone": "America/New_York"
            }
        }
    }"#,
    )
    .unwrap()
}

const LET_IN: &str =
    r#"{ "do": "ask", "want": "letIn", "part": "c2", "user": "u2", "from": "2026-12-24" }"#;

#[test]
fn every_call_goes_by_the_real_day_where_the_center_is() {
    let c1 = text("c1");
    let riley = text("u2");
    let by = Some(&riley);
    let opened = |clock: &'static str| {
        let door = || open(&center(), At(clock));
        let since = text("2026-12-01");
        let ids = list(vec![text("m1")]);
        let mine = door()
            .load(&Value::Null, &Value::Null, &c1, &Value::Null, by)
            .unwrap();
        let looked = door().file_look(&c1, &since, by).unwrap();
        [
            mine.get("location").same(&c1),
            door().file_part(&c1, "teachers", by).is_ok(),
            looked.get("entries").get("0").truthy(),
            door().file_so_far(&text("file:a"), by).unwrap().truthy(),
            door()
                .send(&ids, &text("Sent"), by, None)
                .unwrap()
                .get("ok")
                .truthy(),
        ]
    };
    // Five to midnight, then midnight, in New York.
    assert_eq!(opened("2026-12-24T04:55:00Z"), [true; 5]);
    assert_eq!(opened("2026-12-24T05:00:00Z"), [false; 5]);
}

#[test]
fn no_location_has_no_history_and_the_time_alone_is_anyones() {
    let find =
        parse(r#"{ "location": null, "from": 0, "to": null, "areas": null, "most": 50 }"#).unwrap();
    let mut moved = open(&center(), TestHost);
    assert!(
        moved
            .history_find(&find)
            .get("entries")
            .get("0")
            .is_undefined()
    );
    let looked = moved.file_look(&Value::Null, &Value::Null, None).unwrap();
    assert!(looked.get("now").truthy());
    // Not moved over, as ever.
    let mut as_ever = center();
    let mut state = as_ever.get("state").as_object().unwrap().clone();
    state.remove("access");
    as_ever = as_ever.with("state", support::obj(state));
    let door = open(&as_ever, TestHost);
    assert!(
        door.history_find(&find)
            .get("entries")
            .get("0")
            .get("id")
            .is("e2")
    );
}

#[test]
fn a_change_to_access_goes_back_with_the_door_and_is_told_to_a_reader_of_the_state() {
    let mut door = open(&center(), TestHost);
    let dana = text("u1");
    let before = stringify(&door.state()).unwrap();
    let mark = door.mark();
    let ask = parse(LET_IN).unwrap();
    // Oak is nobody's, so its only super admin may ask.
    let asked = door.change_access(&ask, Some(&dana)).unwrap();
    assert!(asked.get("ok").truthy(), "{}", encode(&asked));
    let patch = door.state_since(true).get("patch");
    assert_eq!(
        encode(&patch.get("access")),
        encode(&door.state().get("access"))
    );
    assert!(
        patch
            .get("access")
            .get("requests")
            .get("0")
            .get("Id")
            .is("new-1")
    );
    door.back(mark);
    assert_eq!(stringify(&door.state()).unwrap(), before);
}

#[test]
fn a_name_taken_out_is_forgotten_and_goes_back_with_the_door() {
    let mut door = open(
        &center().with(
            "emails",
            parse(r#"{ "u2": "riley@example.invalid" }"#).unwrap(),
        ),
        TestHost,
    );
    let dana = text("u1");
    let name_of_riley = |door: &mut Door<TestHost>| {
        let page = door.access_page(Some(&dana)).unwrap();
        let people = page.get("people");
        let riley = people
            .as_array()
            .unwrap()
            .iter()
            .find(|p| p.get("id").is("u2"));
        riley.unwrap().get("name")
    };
    let change = |act: &str| parse(&format!(r#"{{ "do": "{act}", "user": "u2" }}"#)).unwrap();
    let removed = door.change_access(&change("remove"), Some(&dana)).unwrap();
    assert!(removed.get("ok").truthy(), "{}", encode(&removed));
    assert!(name_of_riley(&mut door).is("Riley Example"));

    let before = stringify(&door.state()).unwrap();
    let mark = door.mark();
    let out = door
        .change_access(&change("eraseName"), Some(&dana))
        .unwrap();
    assert!(out.get("ok").truthy(), "{}", encode(&out));
    assert!(matches!(name_of_riley(&mut door), Value::Null));
    // The call failed after all, in being kept: the name is known as it was.
    door.back(mark);
    assert_eq!(stringify(&door.state()).unwrap(), before);
    assert!(name_of_riley(&mut door).is("Riley Example"));
}

#[test]
fn a_center_not_moved_over_keeps_no_access_and_refuses_both_calls_without_moving() {
    let table = read("../../door/cases/staticresources/KvellDoorCases.json");
    let options = record(vec![("me", text("u1")), ("users", table.get("users"))]);
    let mut door = Door::new(&table.get("records"), &options, At("2027-01-01T00:00:00Z")).unwrap();
    let before = stringify(&door.state()).unwrap();
    let no = r#"{"ok":false,"kind":"refused","message":"People and access isn't set up here."}"#;
    assert_eq!(stringify(&door.access_page(None).unwrap()).unwrap(), no);
    let change = parse(LET_IN).unwrap();
    assert_eq!(
        stringify(&door.change_access(&change, None).unwrap()).unwrap(),
        no
    );
    assert_eq!(stringify(&door.state()).unwrap(), before);
    assert!(!before.contains("access"));
    assert!(
        door.state_since(false)
            .get("full")
            .get("access")
            .is_undefined()
    );
}

/// Two locations before a move: Maple is Dana's and Riley's, Oak is open to everyone.
fn not_moved() -> Door<TestHost> {
    let base = center();
    let mut state = base.get("state").as_object().unwrap().clone();
    state.remove("access");
    state.set("chosen", list(vec![text("c1 u2")]));
    let maple = r#"{ "Id": "c1", "Name": "Maple", "OwnerId": "u1", "Only_People_Chosen__c": true, "Time_Zone__c": "America/New_York" }"#;
    let oak =
        r#"{ "Id": "c2", "Name": "Oak", "OwnerId": "u1", "Time_Zone__c": "America/New_York" }"#;
    let centers = list(vec![parse(maple).unwrap(), parse(oak).unwrap()]);
    let records = base.get("records").with("centers", centers);
    let base = base
        .with("state", support::obj(state))
        .with("records", records);
    open(&base, TestHost)
}

const ANSWERS: &str = r#"{
    "Keep": [{ "User": "u1", "Yes": true }, { "User": "u2", "Yes": true }],
    "Supers": [{ "User": "u1", "Yes": true }], "One": true, "Name": "Whole example"
}"#;

#[test]
fn a_move_makes_the_access_records_and_a_line_for_each_location_or_nothing() {
    let mut door = not_moved();
    let runner = text("u9");
    let by = Some(&runner);
    let answers = parse(ANSWERS).unwrap();
    let from = |text_of: Value| {
        parse(r#"{ "old": [], "came": ["u1"] }"#)
            .unwrap()
            .with("text", text_of)
    };
    let before = door.state();
    let history = encode(&door.history());
    let look = door.move_look(&answers, &from(Value::Null), by).unwrap();
    assert_eq!(encode(&look.get("answer").get("Ask")), "[]");
    // Anything but what was looked at moves nothing.
    let no = door.move_over(&answers, &from(text("other")), by).unwrap();
    assert!(no.get("why").is("shown"), "{}", encode(&no));
    assert!(door.state().get("access").is_undefined());
    assert_eq!(encode(&door.history()), history);

    let mark = door.mark();
    let over = from(look.get("text"));
    let done = door.move_over(&answers, &over, by).unwrap();
    assert!(done.get("ok").truthy(), "{}", encode(&done));
    let access = door.state().get("access");
    assert_eq!(encode(&done.get("supers")), r#"["u1"]"#);
    assert!(access.get("record").get("0").get("What").is("moved"));
    for field in ["chosen", "touched", "removed", "idLast"] {
        assert_eq!(
            encode(&door.state().get(field)),
            encode(&before.get(field)),
            "{field}"
        );
    }
    let lines = door.history();
    let lines = lines.as_array().unwrap();
    assert_eq!(lines.len(), 4);
    for (line, location) in lines[2..].iter().zip(["c1", "c2"]) {
        assert!(line.get("location").is(location));
        assert!(
            line.get("label")
                .is("Who can open this is in People and access now")
        );
        assert!(line.get("byId").is("u9"));
    }
    // Once only, and the check says each opens what was said.
    let again = door.move_over(&answers, &over, by).unwrap();
    assert!(again.get("why").is("moved"));
    let check = door.move_check(&done, by).unwrap().get("check");
    let opens = check.get("opens");
    let opens = opens.as_array().unwrap();
    assert_eq!(opens.len(), 4);
    assert!(opens.iter().all(|o| o.get("After").same(&o.get("Now"))));
    // It couldn't be kept after all: the center is as it was.
    door.back(mark);
    assert!(door.state().get("access").is_undefined());
    assert_eq!(encode(&door.history()), history);
    assert!(door.move_check(&done, by).is_err());
}

#[test]
fn the_line_a_move_leaves_cant_be_undone() {
    let mut door = not_moved();
    let dana = text("u1");
    let by = Some(&dana);
    let answers = parse(ANSWERS).unwrap();
    let from = parse(r#"{ "old": [], "came": ["u1"] }"#).unwrap();
    let look = door.move_look(&answers, &from, by).unwrap();
    let over = from.with("text", look.get("text"));
    assert!(
        door.move_over(&answers, &over, by)
            .unwrap()
            .get("ok")
            .truthy()
    );
    let lines = door.history();
    let line = lines.as_array().unwrap().last().unwrap().get("id");
    let undo = record(vec![("undo", line), ("location", text("c2"))]);
    let no = door.apply(&undo, by).unwrap();
    assert!(
        no.get("message")
            .is("Moving to People and access can't be undone. Nothing was undone."),
        "{}",
        encode(&no)
    );
}

#[test]
fn a_location_only_opened_from_a_file_is_still_one_after_a_move() {
    let apply = |door: &mut Door<TestHost>, change: &str| {
        let change = parse(change)
            .unwrap()
            .with("seen", text("2099-01-01T00:00:00Z"));
        let done = door.apply(&change, Some(&text("u1"))).unwrap();
        assert!(done.get("ok").truthy(), "{}", encode(&done));
    };
    for is_changed in [false, true] {
        let mut door = not_moved();
        apply(
            &mut door,
            r#"{ "label": "Opened a Kvell file", "group": "file:f", "location": "c1", "steps": [
                { "op": "create", "o": "Kvell_Center__c", "fields": { "Name": "Cedar", "Time_Zone__c": "America/New_York" } }
            ] }"#,
        );
        let records = door.records();
        let centers = records.get("centers");
        let cedar = centers.as_array().unwrap().last().unwrap().get("Id");
        if is_changed {
            // Under the very name the move's own line has.
            let change = r#"{ "label": "Renamed", "group": "peopleAndAccess", "location": "LOCATION", "steps": [
                { "op": "update", "o": "Kvell_Center__c", "id": "LOCATION", "fields": { "Name": "Cedar two" } }
            ] }"#;
            apply(&mut door, &change.replace("LOCATION", &cedar.to_text()));
        }
        let by = Some(text("u1"));
        let answers = parse(ANSWERS).unwrap();
        let from = parse(r#"{ "old": [], "came": ["u1"] }"#).unwrap();
        let look = door.move_look(&answers, &from, by.as_ref()).unwrap();
        let over = from.with("text", look.get("text"));
        let done = door.move_over(&answers, &over, by.as_ref()).unwrap();
        assert!(done.get("ok").truthy(), "{}", encode(&done));
        let none = Value::Null;
        let load = door.load(&none, &none, &cedar, &none, by.as_ref()).unwrap();
        let places = load.get("locations");
        let mut places = places.as_array().unwrap().iter();
        let shown = places.find(|l| l.get("id").same(&cedar)).unwrap();
        assert!(shown.get("removable").same(&Value::Bool(!is_changed)));
    }
}
