//! The keeper in Rust keeps exactly what memoryDoor keeps (CLOUD-7): after the calls in tests/saved.json
//! (written by memoryDoor, scripts/doorSaved.test.js) it answers each the same and holds the same records,
//! history and state, byte for byte as JSON; and opened again from what memoryDoor kept, it goes on as
//! memoryDoor went on.

mod support;

use kvell_door::Door;
use kvell_rules::Value;
use kvell_rules::json::stringify;
use kvell_rules::value::Object;
use support::{TestHost, obj, read};

fn json(v: &Value) -> String {
    stringify(v).unwrap()
}

/// The calls played in turn, each answered as memoryDoor answered it.
fn play(door: &mut Door<TestHost>, calls: &Value, part: &str) {
    for (i, c) in calls.as_array().unwrap().iter().enumerate() {
        let by = c.get("by");
        let answer = if c.get("call").is("load") {
            let a = c.get("args");
            door.load(
                &a.get("0"),
                &a.get("1"),
                &a.get("2"),
                &a.get("3"),
                Some(&by),
            )
        } else {
            door.apply(&c.get("change"), Some(&by))
        };
        let answer = answer.unwrap_or_else(|e| panic!("{part} call {}: {e}", i + 1));
        assert_eq!(
            json(&answer),
            json(&c.get("answer")),
            "{part} call {}",
            i + 1
        );
    }
}

fn same_as_kept(door: &Door<TestHost>, after: &Value, part: &str) {
    assert_eq!(
        json(&door.records()),
        json(&after.get("records")),
        "{part}: records"
    );
    assert_eq!(
        json(&door.history()),
        json(&after.get("history")),
        "{part}: history"
    );
    assert_eq!(
        json(&door.state()),
        json(&after.get("state")),
        "{part}: state"
    );
}

// CLOUD-7
#[test]
fn the_keeper_keeps_what_memory_door_keeps_and_goes_on_from_it() {
    let saved = read("tests/saved.json");
    let options = saved.get("options");
    let mut door = Door::new(&saved.get("records"), &options, TestHost).unwrap();
    play(&mut door, &saved.get("calls"), "calls");
    let after = saved.get("after");
    same_as_kept(&door, &after, "after the calls");

    // Opened again from what memoryDoor kept, as Cloudflare opens it ({ ...state, history }).
    let mut kept = after.get("state").as_object().unwrap().clone();
    kept.set("history", after.get("history"));
    let mut again_options: Object = options.as_object().unwrap().clone();
    again_options.set("saved", obj(kept));
    let mut again = Door::new(&after.get("records"), &obj(again_options), TestHost).unwrap();
    same_as_kept(&again, &after, "opened again");
    let more = saved.get("again");
    play(&mut again, &more.get("calls"), "opened again");
    same_as_kept(&again, &more.get("after"), "after opening again");
}

// CLOUD-3
#[test]
fn a_call_that_doesnt_say_who_is_asking_is_never_taken_as_anyones() {
    let saved = read("tests/saved.json");
    let mut door = Door::new(&saved.get("records"), &saved.get("options"), TestHost).unwrap();
    let change = saved.get("calls").get("0").get("change");
    assert!(door.apply(&change, None).is_err());
    assert!(door.apply(&change, Some(&Value::Null)).is_err());
    assert!(
        door.load(&Value::Null, &Value::Null, &Value::Null, &Value::Null, None)
            .is_err()
    );
    assert_eq!(json(&door.history()), "[]");
}
