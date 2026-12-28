//! The table of changes to access (core/door/cases/staticresources/KvellAccessChangeCases.json), which
//! JavaScript answers too, and Apex will: every case must get its whole answer here, the records after it
//! included. A missing file, a case that names no center of the table, and a table with nothing in it all
//! fail.

mod support;

use kvell_access::{change, name_super};
use kvell_rules::Value;
use kvell_rules::json::{encode, parse};
use kvell_rules::value::{list, record, text};
use support::equal;

const TABLE: &str = "../../door/cases/staticresources/KvellAccessChangeCases.json";

#[test]
fn a_whole_answer_is_compared() {
    let one = |fields| record(fields);
    let a = || ("a", text("1"));
    let b = || ("b", Value::Null);
    assert!(equal(&one(vec![a(), b()]), &one(vec![b(), a()])));
    assert!(!equal(&one(vec![a(), b()]), &one(vec![a()])));
    assert!(!equal(&one(vec![a()]), &one(vec![a(), b()])));
    assert!(!equal(
        &one(vec![b()]),
        &one(vec![("b", Value::Bool(false))])
    ));
    let (x, y) = (text("x"), text("y"));
    assert!(equal(
        &list(vec![x.clone(), y.clone()]),
        &list(vec![x.clone(), y.clone()])
    ));
    assert!(!equal(
        &list(vec![x.clone(), y.clone()]),
        &list(vec![y, x.clone()])
    ));
    assert!(!equal(&list(vec![x.clone()]), &list(vec![x.clone(), x])));
}

#[test]
fn every_case_of_the_change_table_gets_its_whole_answer() {
    let text = std::fs::read_to_string(TABLE).unwrap_or_else(|e| panic!("{TABLE}: {e}"));
    let table = parse(&text).unwrap_or_else(|e| panic!("{TABLE}: {e}"));
    let centers = table.get("centers");
    let cases = table.get("cases");
    let cases = cases.as_array().expect("The table has no list of cases.");
    assert!(!cases.is_empty(), "The table has no cases.");

    let mut wrong = Vec::new();
    for case in cases {
        let name = case.get("name").to_text();
        let fields = case
            .as_object()
            .unwrap_or_else(|| panic!("A case isn't a record: {case:?}"));
        for field in ["name", "proves", "center", "by", "change", "now", "answer"] {
            assert!(fields.has(field), "\"{name}\" has no \"{field}\".");
        }
        let center = case
            .get("center")
            .as_str()
            .and_then(|center| centers.as_object()?.get(center).cloned())
            .unwrap_or_else(|| panic!("\"{name}\" names a center the table doesn't have."));
        let answer = change(
            &center,
            &case.get("by"),
            &case.get("change"),
            &case.get("now"),
        );
        let expected = case.get("answer");
        if !equal(&answer, &expected) {
            wrong.push(format!(
                "{name}:\n  expected {}\n  got      {}",
                encode(&expected),
                encode(&answer)
            ));
        }
    }
    assert!(
        wrong.is_empty(),
        "{} of {} cases:\n{}",
        wrong.len(),
        cases.len(),
        wrong.join("\n")
    );
}

#[test]
fn every_case_of_the_way_back_in_gets_its_whole_answer() {
    let text = std::fs::read_to_string(TABLE).unwrap_or_else(|e| panic!("{TABLE}: {e}"));
    let table = parse(&text).unwrap_or_else(|e| panic!("{TABLE}: {e}"));
    let centers = table.get("centers");
    let cases = table.get("named");
    let cases = cases
        .as_array()
        .expect("The table has no list of who is named.");
    assert!(!cases.is_empty(), "The table names nobody.");

    let mut wrong = Vec::new();
    for case in cases {
        let name = case.get("name").to_text();
        let center = case
            .get("center")
            .as_str()
            .and_then(|center| centers.as_object()?.get(center).cloned())
            .unwrap_or_else(|| panic!("\"{name}\" names a center the table doesn't have."));
        let answer = name_super(&center, &case.get("user"), &case.get("now"));
        let expected = case.get("answer");
        if !equal(&answer, &expected) {
            wrong.push(format!(
                "{name}:\n  expected {}\n  got      {}",
                encode(&expected),
                encode(&answer)
            ));
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}
