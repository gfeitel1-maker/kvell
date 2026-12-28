//! When a person is taken by their own center's plan (R62), and the kept form of it (R63), from the rules'
//! own words: the cases of taken/cases.json, which scripts/taken.test.js asks of the build every part ships,
//! and what is refused. tests/taken_random.rs holds the kept form to the plan on random centers.

use kvell_rules::json::{encode, parse};
use kvell_rules::value::list;
use kvell_rules::{PlainOrder, QUESTIONS, TAKEN_QUESTIONS, TAKEN_VERSION, Thrown, Value, ask};

fn cases() -> Value {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/taken/cases.json");
    parse(&std::fs::read_to_string(path).unwrap()).unwrap()
}

fn asked(question: &str, args: &[Value]) -> Result<Value, Thrown> {
    ask(question, args, &PlainOrder)
}

fn said(question: &str, args: &[Value]) -> Value {
    asked(question, args).unwrap()
}

/// The base with a case's own center fields and lists.
fn records(all: &Value, case: &Value) -> Value {
    let over = |of: Value, with: Value| match with.as_object() {
        Some(fields) => fields
            .entries()
            .fold(of, |of, (key, value)| of.with(key, value.clone())),
        None => of,
    };
    let data = over(all.get("base"), case.get("with"));
    let center = over(data.get("center"), case.get("center"));
    data.with("center", center)
}

fn one(answer: &Value) -> Value {
    answer.as_array().unwrap()[0].clone()
}

/// The stretches of a kept form opened out for one day.
fn opened(kept: &Value, date: &str) -> Value {
    let days = said("takenBetween", &[kept.clone(), date.into(), date.into()]);
    let stretch = |d: &Value| {
        assert!(d.get("date").is(date));
        kvell_rules::value::record(vec![("start", d.get("start")), ("end", d.get("end"))])
    };
    list(days.as_array().unwrap().iter().map(stretch).collect())
}

#[test]
fn every_case_on_its_day_and_kept() {
    let all = cases();
    let list_of = all.get("cases");
    let list_of = list_of.as_array().unwrap();
    assert!(list_of.len() > 20);
    for case in list_of {
        let name = case.get("name").to_text();
        let data = records(&all, case);
        let teacher = case.get("teacher").or_else("noa".into());
        let ids = list(vec![teacher.clone()]);
        let kept = one(&said(
            "takenFrom",
            &[data.clone(), ids.clone(), case.get("from")],
        ));
        assert!(kept.get("teacherId").same(&teacher), "{name}");
        assert_eq!(
            kept.get("version").as_number(),
            Some(f64::from(TAKEN_VERSION))
        );
        for (date, times) in case.get("on").as_object().unwrap().entries() {
            let on = one(&said("takenOn", &[data.clone(), ids.clone(), date.into()]));
            assert_eq!(encode(&on.get("times")), encode(times), "{name}, {date}");
            assert_eq!(
                encode(&opened(&kept, date)),
                encode(times),
                "{name}, {date}, kept"
            );
        }
        for part in ["stretches", "days"] {
            let want = case.get("kept").get(part);
            if !want.is_undefined() {
                assert_eq!(encode(&kept.get(part)), encode(&want), "{name}, {part}");
            }
        }
    }
}

/// R39 beside R62: an absence with one time counts inside what is taken when it is a shift's, and outside it
/// when no shift lies that way. So who hands over both must hand over those times too.
#[test]
fn an_absence_with_one_time_is_inside_what_is_taken_only_where_a_shift_is() {
    let all = cases();
    for case in all.get("oneTime").as_array().unwrap() {
        let name = case.get("name").to_text();
        let date = case.get("date").or_else("2026-12-07".into());
        let teacher = case.get("teacher").or_else("noa".into());
        let absence = case
            .get("absence")
            .with("id", "a".into())
            .with("teacherId", teacher.clone())
            .with("date", date.clone());
        let data = all.get("base").with("absences", list(vec![absence]));
        let plan = said("planDay", &[data.clone(), date.clone()]);
        let problems = plan.get("problems");
        let counted = problems
            .as_array()
            .unwrap()
            .iter()
            .find(|p| p.get("kind").is("oneTimeAbsence"))
            .unwrap();
        let (start, end) = (counted.get("start"), counted.get("end"));
        let want = case.get("counted");
        assert_eq!(
            encode(&list(vec![start.clone(), end.clone()])),
            encode(&want),
            "{name}"
        );
        let taken = one(&said("takenOn", &[data, list(vec![teacher]), date]));
        let inside = taken
            .get("times")
            .as_array()
            .unwrap()
            .iter()
            .any(|t| t.get("start").le(&start) && end.le(&t.get("end")));
        assert_eq!(inside, case.get("inside").truthy(), "{name}");
    }
}

#[test]
fn several_people_are_answered_in_the_order_asked() {
    let base = cases().get("base");
    let ids = list(vec!["ari".into(), "nobody".into(), "noa".into()]);
    let answer = said("takenOn", &[base, ids, "2026-12-07".into()]);
    assert_eq!(
        encode(&answer),
        r#"[{"teacherId":"ari","times":[{"start":"07:00","end":"18:00"}]},{"teacherId":"nobody","times":[]},{"teacherId":"noa","times":[{"start":"09:00","end":"15:00"}]}]"#
    );
}

#[test]
fn the_days_of_a_kept_form_come_in_order_with_their_dates() {
    let base = cases().get("base");
    let ids = list(vec!["noa".into()]);
    let kept = one(&said("takenFrom", &[base, ids, "2026-12-07".into()]));
    let days = said(
        "takenBetween",
        &[kept.clone(), "2026-12-04".into(), "2026-12-08".into()],
    );
    assert_eq!(
        encode(&days),
        r#"[{"date":"2026-12-07","start":"09:00","end":"15:00"},{"date":"2026-12-08","start":"09:00","end":"15:00"}]"#
    );
    // To before from is no days.
    let none = said(
        "takenBetween",
        &[kept, "2026-12-08".into(), "2026-12-07".into()],
    );
    assert_eq!(encode(&none), "[]");
}

/// What can't be read is refused, never answered as "not taken".
#[test]
fn a_date_or_a_kept_form_that_cant_be_read_is_refused() {
    let base = cases().get("base");
    let ids = list(vec!["noa".into()]);
    for question in ["takenOn", "takenFrom"] {
        let e = asked(question, &[base.clone(), ids.clone(), "soon".into()]).unwrap_err();
        assert_eq!(e.message, "Not a date: soon");
        assert!(asked(question, &[Value::Null, ids.clone(), "2026-12-07".into()]).is_err());
    }
    let day = "[[], [], [], [], [], [], []]";
    for (kept, reads) in [
        (
            format!(
                r#"{{"stretches":[{{"from":"2026-12-07","to":null,"weeks":[{day}]}}],"days":[]}}"#
            ),
            true,
        ),
        ("null".to_string(), false),
        ("{}".to_string(), false),
        (r#"{"stretches":[]}"#.to_string(), false),
        (r#"{"stretches":[],"days":[]}"#.to_string(), false),
        (
            r#"{"stretches":[{"from":"2026-12-07","to":null,"weeks":[]}],"days":[]}"#.to_string(),
            false,
        ),
        (
            r#"{"stretches":[{"from":"2026-12-07","to":null,"weeks":[[[]]]}],"days":[]}"#
                .to_string(),
            false,
        ),
        (
            format!(r#"{{"stretches":[{{"from":"2026-12-07","weeks":[{day}]}}],"days":[]}}"#),
            false,
        ),
        (
            format!(
                r#"{{"stretches":[{{"from":"2026-12-07","to":"2026-12-31","weeks":[{day}]}}],"days":[]}}"#
            ),
            false,
        ),
        (
            format!(
                r#"{{"stretches":[{{"from":"2026-12-07","to":"2026-12-20","weeks":[{day}]}},{{"from":"2026-12-22","to":null,"weeks":[{day}]}}],"days":[]}}"#
            ),
            false,
        ),
        (
            format!(
                r#"{{"stretches":[{{"from":"2026-12-07","to":null,"weeks":[{day}]}}],"days":[{{"date":"2026-12-07","times":[{{"start":"15:00","end":"09:00"}}]}}]}}"#
            ),
            false,
        ),
    ] {
        let args = [
            parse(&kept).unwrap(),
            "2026-12-07".into(),
            "2026-12-08".into(),
        ];
        assert_eq!(asked("takenBetween", &args).is_ok(), reads, "{kept}");
    }
}

#[test]
fn the_three_questions_are_answered_and_apart_from_the_rest() {
    for q in TAKEN_QUESTIONS {
        assert!(!QUESTIONS.contains(&q), "{q}");
        let e = asked(q, &[]).unwrap_err();
        assert!(
            !e.message.contains("No such question"),
            "{q}: {}",
            e.message
        );
    }
}
