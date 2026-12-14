//! The deliberate differences from the rules in JavaScript (core/engine/rules/cases/README.md, "Deliberate
//! differences"): on records that can't come from Kvell, where JavaScript answers nonsense, Rust's answer
//! is pinned here.

use kvell_rules::json::parse;
use kvell_rules::{PlainOrder, ask};

fn asked(question: &str, args: &str) -> Result<String, &'static str> {
    let args = parse(args).unwrap();
    ask(question, args.as_array().unwrap(), &PlainOrder)
        .map(|v| kvell_rules::json::encode(&v))
        .map_err(|t| t.name)
}

#[test]
fn r12_a_list_sent_as_text_is_refused_not_read_letter_by_letter() {
    // JavaScript goes through "r1" letter by letter and answers roomIds ["1", "r"].
    assert_eq!(
        asked(
            "problemSubjects",
            r#"[{"recordKind":"specialDay","recordId":"s1"},{"center":{"specialDays":[{"id":"s1","roomIds":"r1"}]}}]"#
        ),
        Err("TypeError")
    );
    assert_eq!(
        asked(
            "problemSubjects",
            r#"[{"recordKind":"cover","recordIds":"c1"},{"covers":[]}]"#
        ),
        Err("TypeError")
    );
    // A whole list as text: JavaScript plans a day with no teachers.
    assert_eq!(
        asked("planDay", r#"[{"teachers":""},"2026-12-07"]"#),
        Err("TypeError")
    );
    assert_eq!(
        asked("planDay", r#"[{"rooms":"abc"},"2026-12-07"]"#),
        Err("TypeError")
    );
    // A closing special day naming its rooms as text: JavaScript closes the rooms "r", "-", "p", ….
    assert_eq!(
        asked(
            "planDay",
            r#"[{"center":{"specialDays":[{"id":"s1","date":"2026-12-07","closed":true,"roomIds":"r-pre"}]},"rooms":[{"id":"r-pre"}]},"2026-12-07"]"#
        ),
        Err("TypeError")
    );
    // An age group's rooms as text: JavaScript goes through the letters and finds no room.
    assert_eq!(
        asked(
            "problemSubjects",
            r#"[{"recordKind":"ageGroup","recordId":"g1"},{"rooms":"r-pre"}]"#
        ),
        Err("TypeError")
    );
}
