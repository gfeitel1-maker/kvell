//! The table of moves to People and access (core/door/cases/staticresources/KvellAccessMoveCases.json),
//! which JavaScript and Apex answer too: every case must get its whole answer here, the records and their
//! entries included. A missing file, a case that names no facts of the table, and a table with nothing in it
//! all fail.

mod support;

use kvell_access::move_over;
use kvell_rules::json::{encode, parse};
use support::equal;

const TABLE: &str = "../../door/cases/staticresources/KvellAccessMoveCases.json";

#[test]
fn every_case_of_the_move_table_gets_its_whole_answer() {
    let text = std::fs::read_to_string(TABLE).unwrap_or_else(|e| panic!("{TABLE}: {e}"));
    let table = parse(&text).unwrap_or_else(|e| panic!("{TABLE}: {e}"));
    let all_facts = table.get("facts");
    let cases = table.get("cases");
    let cases = cases.as_array().expect("The table has no list of cases.");
    assert!(!cases.is_empty(), "The table has no cases.");

    let mut wrong = Vec::new();
    for case in cases {
        let name = case.get("name").to_text();
        let fields = case
            .as_object()
            .unwrap_or_else(|| panic!("A case isn't a record: {case:?}"));
        for field in ["name", "proves", "facts", "answers", "now", "answer"] {
            assert!(fields.has(field), "\"{name}\" has no \"{field}\".");
        }
        let facts = case
            .get("facts")
            .as_str()
            .and_then(|facts| all_facts.as_object()?.get(facts).cloned())
            .unwrap_or_else(|| panic!("\"{name}\" names facts the table doesn't have."));
        let answer = move_over(&facts, &case.get("answers"), &case.get("now"));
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
