//! R14: Assign cover's groups, asked of the rules in Rust, where the caller sends its own order for a
//! partial fit. The cases (cases/coverGroups.json) pin the usual answers through every part; these pin
//! what the rules answer today to an order nobody's screen sends (names that aren't groups, the same
//! name twice, values that aren't names), and the TypeError "no such group" when none of the order's
//! names is one the facts have.

use kvell_rules::json::{decode, encode, parse};
use kvell_rules::{PlainOrder, ask};

/// The answer as the case files write it, or what was thrown as "Name: message".
fn asked(question: &str, args: &str) -> String {
    let args = decode(&parse(args).unwrap());
    match ask(question, args.as_array().unwrap(), &PlainOrder) {
        Ok(v) => encode(&v),
        Err(t) => {
            assert_eq!(t.kind, None);
            format!("{}: {}", t.name, t.message)
        }
    }
}

/// Facts for a stretch that is on shift, then on a break: two groups, so the order decides.
const FREE_AWAY: &str = r#"[{ "status": "onShift" }, { "status": "break" }]"#;

fn group_of(facts: &str, order: &str) -> String {
    asked("coverGroupOf", &format!("[{facts}, {order}]"))
}

fn option(id: &str, name: &str, facts: &str) -> String {
    format!(r#"{{ "teacherId": "{id}", "name": "{name}", "facts": {facts} }}"#)
}

#[test]
fn r14_the_usual_order_when_none_is_sent() {
    assert_eq!(
        group_of(FREE_AWAY, r#""$undefined""#),
        r#"{"group":"away","partial":true}"#
    );
    assert_eq!(
        group_of(
            r#"[{ "status": "onShift" }, { "status": "inRoom" }]"#,
            r#""$undefined""#
        ),
        r#"{"group":"elsewhere","partial":true}"#
    );
}

#[test]
fn r14_the_first_name_in_the_callers_order_that_the_facts_have() {
    assert_eq!(
        group_of(FREE_AWAY, r#"["free", "away"]"#),
        r#"{"group":"free","partial":true}"#
    );
    // Names of groups the facts don't have are passed over.
    assert_eq!(
        group_of(FREE_AWAY, r#"["here", "absent", "away", "free"]"#),
        r#"{"group":"away","partial":true}"#
    );
}

#[test]
fn r14_a_name_sent_twice_counts_where_it_first_comes() {
    assert_eq!(
        group_of(FREE_AWAY, r#"["away", "away", "free", "free"]"#),
        r#"{"group":"away","partial":true}"#
    );
    assert_eq!(
        group_of(FREE_AWAY, r#"["here", "free", "away", "free"]"#),
        r#"{"group":"free","partial":true}"#
    );
}

#[test]
fn r14_names_that_arent_groups_and_values_that_arent_names_are_passed_over() {
    // Case and spaces count; a list holding a name, a record, a number, true and null are not names.
    assert_eq!(
        group_of(
            FREE_AWAY,
            r#"["Away", " free", "free ", ["free"], { "free": true }, 0, true, null, "$undefined", "away"]"#
        ),
        r#"{"group":"away","partial":true}"#
    );
    // Facts' statuses are not group names.
    assert_eq!(
        group_of(FREE_AWAY, r#"["onShift", "break", "free"]"#),
        r#"{"group":"free","partial":true}"#
    );
}

#[test]
fn r14_no_name_in_the_order_the_facts_have_leaves_the_group_missing() {
    assert_eq!(
        group_of(FREE_AWAY, r#"["nope", "here", 3]"#),
        r#"{"group":"$undefined","partial":true}"#
    );
    assert_eq!(
        group_of(FREE_AWAY, "[]"),
        r#"{"group":"$undefined","partial":true}"#
    );
}

#[test]
fn r14_the_order_is_read_only_when_the_facts_have_more_than_one_group() {
    // One group (twice): the order is never read, so one that isn't a list is no error.
    assert_eq!(
        group_of(
            r#"[{ "status": "break" }, { "status": "meeting" }]"#,
            r#""away""#
        ),
        r#"{"group":"away","partial":false}"#
    );
    assert_eq!(group_of("[]", "5"), r#"{"group":"off","partial":false}"#);
    // Two groups: an order that isn't a list is.
    assert_eq!(group_of(FREE_AWAY, r#""away""#), "TypeError: not a list");
    assert_eq!(group_of(FREE_AWAY, "null"), "TypeError: not a list");
    assert_eq!(
        group_of(FREE_AWAY, r#"{ "0": "away" }"#),
        "TypeError: not a list"
    );
}

#[test]
fn r14_facts_are_checked_before_the_order() {
    assert_eq!(
        group_of(
            r#"[{ "status": "onShift" }, null, { "status": "break" }]"#,
            r#""away""#
        ),
        "TypeError: a fact that is missing"
    );
    assert_eq!(
        group_of(r#""onShift""#, r#""away""#),
        "TypeError: not a list"
    );
    // A fact that isn't a record, or a status that isn't text, reads as in another place.
    assert_eq!(
        group_of(r#"[7, { "status": 1 }, { "status": ["break"] }]"#, "[]"),
        r#"{"group":"elsewhere","partial":false}"#
    );
}

#[test]
fn r14_group_cover_options_throws_no_such_group_when_the_order_names_none() {
    let options = format!(
        "[{}, {}]",
        option("t1", "Ana", r#"[{ "status": "onShift" }]"#),
        option("t2", "Ben", FREE_AWAY)
    );
    // Ana is in one group, so her option is grouped; Ben's two groups aren't named by the order.
    assert_eq!(
        asked(
            "groupCoverOptions",
            &format!(r#"[{options}, ["nope", "here"]]"#)
        ),
        "TypeError: no such group"
    );
    assert_eq!(
        asked("groupCoverOptions", &format!("[{options}, []]")),
        "TypeError: no such group"
    );
    // The same options in the usual order, and in one that names a group of Ben's.
    assert_eq!(
        asked("groupCoverOptions", &format!(r#"[{options}]"#)),
        r#"[{"key":"free","options":[{"teacherId":"t1","name":"Ana","facts":[{"status":"onShift"}],"partial":false}]},{"key":"away","options":[{"teacherId":"t2","name":"Ben","facts":[{"status":"onShift"},{"status":"break"}],"partial":true}]}]"#
    );
    assert_eq!(
        asked(
            "groupCoverOptions",
            &format!(r#"[{options}, ["nope", 1, "free", "free"]]"#)
        ),
        r#"[{"key":"free","options":[{"teacherId":"t1","name":"Ana","facts":[{"status":"onShift"}],"partial":false},{"teacherId":"t2","name":"Ben","facts":[{"status":"onShift"},{"status":"break"}],"partial":true}]}]"#
    );
}

#[test]
fn r14_group_cover_options_throws_at_the_first_option_that_cant_be_grouped() {
    let good = option("t1", "Ana", r#"[{ "status": "onShift" }]"#);
    let lost = option("t2", "Ben", FREE_AWAY);
    let bad_facts = option("t3", "Cy", "[null]");
    // Options are grouped in the order sent: whichever fails first is what is thrown.
    assert_eq!(
        asked(
            "groupCoverOptions",
            &format!(r#"[[{good}, {lost}, {bad_facts}, null], ["here"]]"#)
        ),
        "TypeError: no such group"
    );
    assert_eq!(
        asked(
            "groupCoverOptions",
            &format!(r#"[[{good}, {bad_facts}, {lost}], ["here"]]"#)
        ),
        "TypeError: a fact that is missing"
    );
    assert_eq!(
        asked(
            "groupCoverOptions",
            &format!(r#"[[{good}, null, {lost}], ["here"]]"#)
        ),
        "TypeError: an option that is missing"
    );
    // An order that isn't a list throws only when an option needs it, and then as not a list.
    assert_eq!(
        asked("groupCoverOptions", &format!(r#"[[{good}], "free"]"#)),
        r#"[{"key":"free","options":[{"teacherId":"t1","name":"Ana","facts":[{"status":"onShift"}],"partial":false}]}]"#
    );
    assert_eq!(
        asked(
            "groupCoverOptions",
            &format!(r#"[[{good}, {lost}], "free"]"#)
        ),
        "TypeError: not a list"
    );
}

#[test]
fn r14_groups_come_in_assign_covers_order_whatever_order_is_sent() {
    let options = format!(
        "[{}, {}, {}, {}, {}, {}]",
        option("t1", "Ana", r#"[{ "status": "absent" }]"#),
        option("t2", "Ben", r#"[{ "status": "inThisRoom" }]"#),
        option("t3", "Cy", r#"[{ "status": "notScheduled" }]"#),
        option("t4", "Dee", r#"[{ "status": "inRoom" }]"#),
        option("t5", "Eli", r#"[{ "status": "planning" }]"#),
        option("t6", "Fay", r#"[{ "status": "onShift" }]"#)
    );
    let keys = |answer: String| -> Vec<String> {
        let v = parse(&answer).unwrap();
        v.as_array()
            .unwrap()
            .iter()
            .map(|g| g.get("key").to_text())
            .collect()
    };
    for order in [
        r#"["absent", "here", "off", "elsewhere", "away", "free"]"#,
        "[]",
        r#""$undefined""#,
    ] {
        assert_eq!(
            keys(asked("groupCoverOptions", &format!("[{options}, {order}]"))),
            ["free", "away", "elsewhere", "off", "here", "absent"],
            "{order}"
        );
    }
}

#[test]
fn r38_stand_in_options_use_their_own_order_and_ignore_one_sent() {
    // R38: already in the absent teacher's room comes ahead of a break.
    let ben = format!(
        "[{}]",
        option(
            "t2",
            "Ben",
            r#"[{ "status": "break" }, { "status": "inThisRoom" }]"#
        )
    );
    let key = |q: &str, order: &str| {
        let v = parse(&asked(q, &format!("[{ben}, {order}]"))).unwrap();
        v.as_array().unwrap()[0].get("key").to_text()
    };
    assert_eq!(key("groupStandInOptions", r#"["away"]"#), "here");
    assert_eq!(key("groupStandInOptions", r#""not a list""#), "here");
    assert_eq!(key("groupCoverOptions", r#""$undefined""#), "away");
    assert_eq!(key("groupCoverOptions", r#"["here"]"#), "here");
}
