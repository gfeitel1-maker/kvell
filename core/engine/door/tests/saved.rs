//! The keeper in Rust keeps exactly what memoryDoor keeps (CLOUD-7): after the calls in tests/saved.json
//! (written by memoryDoor, scripts/doorSaved.test.js) it answers each the same and holds the same records,
//! history and state, byte for byte as JSON; and opened again from what memoryDoor kept, it goes on as
//! memoryDoor went on.

mod support;

use kvell_door::{Deliver, Door};
use kvell_rules::Value;
use kvell_rules::json::stringify;
use kvell_rules::value::{Object, record, text};
use support::{TestHost, obj, read};

fn json(v: &Value) -> String {
    stringify(v).unwrap()
}

/// Cloudflare's way to send (cloudflare/place.ts, CLOUD-5), as scripts/doorSaved.test.js gives it.
fn cloud(m: &Value, _teacher: &Value) -> Result<Value, String> {
    let (status, result) = if m.get("Channel__c").is("Copy") {
        ("Sent", "Copied and sent by the admin.")
    } else {
        ("Failed", "This Kvell can't send email yet.")
    };
    Ok(record(vec![
        ("status", text(status)),
        ("result", text(result)),
    ]))
}

/// One call as scripts/doorSaved.test.js made it; Err is what it threw.
fn call(door: &mut Door<TestHost>, c: &Value) -> Result<Value, String> {
    let by = c.get("by");
    let a = c.get("args");
    let arg = |i: &str| a.get(i);
    match c.get("call").as_str().unwrap() {
        "apply" => door.apply(&c.get("change"), Some(&by)),
        "load" => door.load(&arg("0"), &arg("1"), &arg("2"), &arg("3"), Some(&by)),
        "whoCanOpen" => door.who_can_open(&arg("0"), Some(&by)),
        "send" => {
            let mut deliver = cloud;
            let how: Option<Deliver> = if arg("2").is("cloud") {
                Some(&mut deliver)
            } else {
                None
            };
            door.send(&arg("0"), &arg("1"), Some(&by), how)
        }
        "filePart" => door.file_part(&arg("0"), &arg("1").to_text(), Some(&by)),
        "fileLook" => door.file_look(&arg("0"), &arg("1"), None),
        "fileSoFar" => door.file_so_far(&arg("0"), Some(&by)),
        other => panic!("no call {other}"),
    }
}

/// The calls played in turn, each answered (or thrown) as memoryDoor answered it.
fn play(door: &mut Door<TestHost>, calls: &Value, part: &str) {
    for (i, c) in calls.as_array().unwrap().iter().enumerate() {
        let what = format!("{part} call {} ({})", i + 1, c.get("call").to_text());
        match call(door, c) {
            Ok(answer) => assert_eq!(json(&answer), json(&c.get("answer")), "{what}"),
            Err(e) => assert_eq!(e, c.get("error").to_text(), "{what} threw"),
        }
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

// HIST-8 ACCESS-43 ACCESS-44 ACCESS-47 ACCESS-48 SETUP-100 FILE-5 FILE-10 MSG-12 CLOUD-5 CLOUD-7
#[test]
fn undo_who_opens_files_and_sending_answer_and_keep_as_memory_door_does() {
    let saved = read("tests/saved-more.json");
    let mut door = Door::new(&saved.get("records"), &saved.get("options"), TestHost).unwrap();
    play(&mut door, &saved.get("calls"), "calls");
    same_as_kept(&door, &saved.get("after"), "after the calls");
}

// ACT-7 ACT-68 ACT-75 ACT-76 ACT-78 ACT-79 ACT-82 HIST-4 HIST-16 ROOMS-47 CLOUD-7
#[test]
fn covers_stand_ins_and_what_a_removal_takes_answer_and_keep_as_memory_door_does() {
    let saved = read("tests/saved-covers.json");
    let mut door = Door::new(&saved.get("records"), &saved.get("options"), TestHost).unwrap();
    play(&mut door, &saved.get("calls"), "calls");
    same_as_kept(&door, &saved.get("after"), "after the calls");
}
