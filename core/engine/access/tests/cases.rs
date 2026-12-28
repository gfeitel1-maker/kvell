//! The access question's table of cases (core/door/cases/staticresources/KvellAccessCases.json), which
//! Apex and JavaScript answer too: every case must get its answer here. A missing file, a case that names
//! no center of the table, and a table with nothing in it all fail.

use kvell_access::may;
use kvell_rules::json::parse;

const TABLE: &str = "../../door/cases/staticresources/KvellAccessCases.json";

#[test]
fn every_case_of_the_access_table_gets_its_answer() {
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
        for field in [
            "name", "proves", "center", "user", "action", "day", "answer",
        ] {
            assert!(fields.has(field), "\"{name}\" has no \"{field}\".");
        }
        let proves = case.get("proves");
        assert!(
            proves.as_array().is_some_and(|ids| !ids.is_empty()
                && ids
                    .iter()
                    .all(|id| id.as_str().is_some_and(|id| id.starts_with("ACCESS-")))),
            "\"{name}\" doesn't name the statements it proves."
        );
        let expected = case.get("answer").to_text();
        assert!(
            ["no", "yes", "alone"].contains(&expected.as_str()),
            "\"{name}\" expects \"{expected}\", which isn't an answer."
        );
        let center = case
            .get("center")
            .as_str()
            .and_then(|center| centers.as_object()?.get(center).cloned())
            .unwrap_or_else(|| panic!("\"{name}\" names a center the table doesn't have."));
        let answer = may(
            &center,
            &case.get("user"),
            &case.get("action"),
            &case.get("day"),
        );
        if answer.text() != expected {
            wrong.push(format!(
                "{name}: expected {expected}, got {}",
                answer.text()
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
