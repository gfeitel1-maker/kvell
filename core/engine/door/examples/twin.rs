//! The keeper in Rust for the twin run (core/door/compare/twin.mjs), one JSON line in, one out:
//!
//!   {"open": {"records": {...}, "options": {...}}}       -> {"ok": true} (or {"error": "..."})
//!   {"call": "apply", "args": [change], "by": "u1"}     -> {"answer": ...} or {"error": "..."}
//!   {"kept": true}                                      -> {"records": ..., "history": ..., "state": ...}
//!
//! Calls: apply, load, whoCanOpen, send (its third argument "cloud" for Cloudflare's way), filePart,
//! fileLook, fileSoFar, accessPage, changeAccess, findToErase, nameSuperAdmin, triedToName, moveLook, moveOver, moveCheck, wait. Its host is the tests' (tests/support): no real clock, UTC and the United
//! States' zones, plain name order. The twin run moves to the WebAssembly build once that is built (C).

#[path = "../tests/support/mod.rs"]
mod support;

use std::io::{self, BufRead, Write};

use kvell_door::{Deliver, Door};
use kvell_rules::Value;
use kvell_rules::json::{parse, stringify};
use kvell_rules::value::{record, text};
use support::TestHost;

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

fn call(door: &mut Door<TestHost>, line: &Value) -> Result<Value, String> {
    let a = line.get("args");
    let arg = |i: &str| a.get(i);
    let by = line.get("by");
    let by = if by.is_undefined() { None } else { Some(&by) };
    match line.get("call").to_text().as_str() {
        "apply" => door.apply(&arg("0"), by),
        "load" => door.load(&arg("0"), &arg("1"), &arg("2"), &arg("3"), by),
        "whoCanOpen" => door.who_can_open(&arg("0"), by),
        "send" => {
            let mut deliver = cloud;
            let how: Option<Deliver> = if arg("2").is("cloud") {
                Some(&mut deliver)
            } else {
                None
            };
            door.send(&arg("0"), &arg("1"), by, how)
        }
        "filePart" => door.file_part(&arg("0"), &arg("1").to_text(), by),
        "fileLook" => door.file_look(&arg("0"), &arg("1"), by),
        "accessPage" => door.access_page(by),
        "changeAccess" => door.change_access(&arg("0"), by),
        "findToErase" => door.find_to_erase(&arg("0"), &arg("1"), by),
        "nameSuperAdmin" => door.name_super_admin(&arg("0")),
        "triedToName" => door.tried_to_name(),
        "moveLook" => door.move_look(&arg("0"), &arg("1"), by),
        "changePerson" => door.change_person(&arg("0"), by),
        "jobsOf" => door.jobs_of(&arg("0"), by),
        "moveOver" => door.move_over(&arg("0"), &arg("1"), by),
        "moveCheck" => door.move_check(&arg("0"), by),
        "fileSoFar" => door.file_so_far(&arg("0"), by),
        "wait" => {
            door.wait(arg("0").to_number());
            Ok(Value::Null)
        }
        other => Err(format!("no call {other}")),
    }
}

fn answer(out: &mut impl Write, v: Value) {
    writeln!(out, "{}", stringify(&v).unwrap_or_else(|| "null".into())).unwrap();
    out.flush().unwrap();
}

fn main() {
    let stdin = io::stdin();
    let mut out = io::stdout().lock();
    let mut door: Option<Door<TestHost>> = None;
    let error = |e: String| record(vec![("error", text(&e))]);
    for line in stdin.lock().lines() {
        let line = parse(&line.unwrap()).unwrap_or(Value::Null);
        let open = line.get("open");
        if !open.is_undefined() {
            let made = Door::new(&open.get("records"), &open.get("options"), TestHost);
            let reply = match made {
                Ok(d) => {
                    door = Some(d);
                    record(vec![("ok", Value::Bool(true))])
                }
                Err(e) => error(e),
            };
            answer(&mut out, reply);
            continue;
        }
        let Some(d) = door.as_mut() else {
            answer(&mut out, error("no door open".into()));
            continue;
        };
        let reply = if line.get("kept").truthy() {
            record(vec![
                ("records", d.records()),
                ("history", d.history()),
                ("state", d.state()),
            ])
        } else {
            match call(d, &line) {
                Ok(v) => record(vec![("answer", v)]),
                Err(e) => error(e),
            }
        };
        answer(&mut out, reply);
    }
}
