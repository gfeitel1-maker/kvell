//! The coverage rules' cases (core/engine/rules/cases/*.json, README.md there): every case asks the rules
//! in Rust one question and must get the answer the rules in JavaScript were recorded with, or throw what
//! they threw. Each case names the coverage rules (R1 … R38) it proves; this runs every one of them.

use std::fs;
use std::path::Path;

use kvell_rules::json::{decode, encode, parse};
use kvell_rules::{PlainOrder, QUESTIONS, Value, ask};

/// The questions the rules in Rust don't answer yet (the Rust plan, step 2, comes in three pull requests:
/// the records, then planning a day, then cover and stand-in options). Their cases wait; every other case runs.
const WAITING: [&str; 12] = [
    "planDay",
    "problemSubjects",
    "nextOpenDay",
    "usualDay",
    "usualRoomBlocks",
    "coverOptions",
    "coverRefusal",
    "groupCoverOptions",
    "coverGroupOf",
    "groupStandInOptions",
    "standInOptions",
    "standInPieces",
];

#[test]
fn every_case_is_answered_as_the_javascript_rules_answer_it() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("cases");
    let mut files: Vec<_> = fs::read_dir(&dir)
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .collect();
    files.sort();
    assert!(files.len() > 5, "no case files in {}", dir.display());
    let (mut passed, mut waiting, mut failed) = (0, 0, Vec::new());
    for file in &files {
        let name = file.file_name().unwrap().to_string_lossy().to_string();
        let whole =
            parse(&fs::read_to_string(file).unwrap()).unwrap_or_else(|e| panic!("{name}: {e}"));
        let centers = whole.get("centers");
        for (i, case) in whole.get("cases").as_array().unwrap().iter().enumerate() {
            let question = case.get("ask").to_text();
            let title = format!(
                "{name} {}. {question}: {}",
                i + 1,
                case.get("name").to_text()
            );
            assert!(
                QUESTIONS.contains(&question.as_str()),
                "{title}: not one of the rules' questions"
            );
            if WAITING.contains(&question.as_str()) {
                waiting += 1;
                continue;
            }
            let args: Vec<Value> = case
                .get("with")
                .as_array()
                .unwrap()
                .iter()
                .map(|a| {
                    let center = a.get("$center");
                    decode(&if center.is_string() {
                        centers.get(&center.to_text())
                    } else {
                        a.clone()
                    })
                })
                .collect();
            let got = ask(&question, &args, &PlainOrder);
            let thrown = case.get("throws");
            let outcome = match (&got, thrown.is_undefined()) {
                (Ok(answer), true) => {
                    let want = encode(&case.get("answer"));
                    let have = encode(answer);
                    if want == have {
                        Ok(())
                    } else {
                        Err(format!("answered\n  {have}\nnot\n  {want}"))
                    }
                }
                (Err(t), false) => {
                    let (n, k) = (thrown.get("name").to_text(), thrown.get("kind"));
                    let kind_ok = match &t.kind {
                        None => k.is_null(),
                        Some(kind) => k.to_text() == *kind,
                    };
                    // The words a person reads (an Error or a CoverRefused) must match too; a TypeError's
                    // words, from records not shaped as docs/data.md says, are the language's own.
                    let words = thrown.get("message");
                    let words_ok = !matches!(t.name, "Error" | "CoverRefused")
                        || (words.is_string() && words.to_text() == t.message);
                    if t.name == n && kind_ok && words_ok {
                        Ok(())
                    } else {
                        Err(format!("threw {t:?}, not {}", encode(&thrown)))
                    }
                }
                (Ok(answer), false) => Err(format!(
                    "answered {} instead of throwing {}",
                    encode(answer),
                    encode(&thrown)
                )),
                (Err(t), true) => Err(format!("threw {t:?}")),
            };
            match outcome {
                Ok(()) => passed += 1,
                Err(why) => failed.push(format!("{title}\n  {why}")),
            }
        }
    }
    println!("{passed} cases pass; {waiting} wait for questions not answered yet");
    assert!(
        failed.is_empty(),
        "{} of {} cases differ:\n{}",
        failed.len(),
        passed + failed.len(),
        failed.join("\n\n")
    );
}
