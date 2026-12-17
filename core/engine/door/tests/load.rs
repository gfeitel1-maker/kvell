//! `load` as memoryDoor answers it, where the door cases don't reach (DATA-43).

mod support;

use kvell_door::Door;
use kvell_rules::value::{Object, text};
use support::{TestHost, obj, read};

fn door() -> Door<TestHost> {
    let table = read("../../door/cases/staticresources/KvellDoorCases.json");
    let options = Object::of(vec![("me", text("u1")), ("users", table.get("users"))]);
    Door::new(&table.get("records"), &obj(options), TestHost).unwrap()
}

// DATA-43
#[test]
fn a_new_years_first_day_that_cant_be_read_stops_only_a_load_that_needs_it() {
    let (to, c1, bad) = (text("2026-12-31"), text("c1"), text("2026-00-01"));
    // Both covers are in range, so the first day's month is never asked, and memoryDoor answers.
    let all = door()
        .load(&text("2026-12-10"), &to, &c1, &bad, None)
        .unwrap();
    assert_eq!(
        all.get("records").get("covers").get("length").to_number(),
        2.0
    );
    // One is out of range, so its month is asked, and memoryDoor throws.
    let err = door().load(&text("2026-12-13"), &to, &c1, &bad, None);
    assert_eq!(err.unwrap_err(), "Invalid time value");
}
