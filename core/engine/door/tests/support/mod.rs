//! What the keeper's tests share: a host for this computer, a table's records, and a check that an
//! answer holds what a case expects (Jest's toMatchObject).

#![allow(dead_code)]

use std::fs;
use std::path::Path;
use std::rc::Rc;

use kvell_door::time::{civil_from_days, days_from_civil};
use kvell_door::{Host, Local};
use kvell_rules::json::{encode, parse};
use kvell_rules::value::Object;
use kvell_rules::{PlainOrder, TextOrder, Value};

/// A host with no real clock that knows UTC and the United States' Eastern, Central, Mountain and
/// Pacific time (today's daylight-saving rule), Honolulu, Tokyo and Auckland, enough for the tests' centers. In Kvell the host is
/// JavaScript's Intl, which knows every zone.
pub struct TestHost;

const HOUR: i64 = 3_600_000;
const DAY: i64 = 86_400_000;
const WEEKDAYS: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/// The nth Sunday (1st, 2nd) of a month, as days since 1970.
fn sunday(year: i64, month: i64, nth: i64) -> i64 {
    let first = days_from_civil(year, month, 1);
    let weekday = (first + 4).rem_euclid(7); // 1970-01-01 was a Thursday
    first + (7 - weekday) % 7 + (nth - 1) * 7
}

/// The zone's offset from UTC (hours) at an instant.
fn offset(at: i64, zone: &str) -> Option<i64> {
    let standard = match zone {
        "UTC" => return Some(0),
        "America/New_York" => -5,
        "America/Chicago" => -6,
        "America/Denver" => -7,
        "America/Los_Angeles" => -8,
        // Far from UTC, and with no daylight saving.
        "Pacific/Honolulu" => return Some(-10),
        "Asia/Tokyo" => return Some(9),
        "Pacific/Auckland" => 12,
        _ => return None,
    };
    let (year, _, _) = civil_from_days(at.div_euclid(DAY));
    if standard == 12 {
        // Standard time from the first Sunday of April to the last of September, both at 2:00 of it.
        let starts = sunday(year, 4, 1) * DAY + (2 - standard) * HOUR;
        let ends = (sunday(year, 10, 1) - 7) * DAY + (2 - standard) * HOUR;
        return Some(if at >= starts && at < ends { 12 } else { 13 });
    }
    let starts = sunday(year, 3, 2) * DAY + (2 - standard) * HOUR;
    let ends = sunday(year, 11, 1) * DAY + (2 - (standard + 1)) * HOUR;
    Some(if at >= starts && at < ends {
        standard + 1
    } else {
        standard
    })
}

impl Host for TestHost {
    fn clock(&self) -> Option<f64> {
        None
    }

    fn local(&self, at: f64, zone: &str) -> Option<Local> {
        let at = at as i64;
        let there = at + offset(at, zone)? * HOUR;
        let days = there.div_euclid(DAY);
        let (y, m, d) = civil_from_days(days);
        let minutes = there.rem_euclid(DAY) / 60_000;
        let (h, min) = (minutes / 60, minutes % 60);
        let h12 = if h % 12 == 0 { 12 } else { h % 12 };
        Some(Local {
            date: format!("{y:04}-{m:02}-{d:02}"),
            time: format!("{h12}:{min:02} {}", if h < 12 { "AM" } else { "PM" }),
            day: format!(
                "{}, {} {d}",
                WEEKDAYS[(days + 4).rem_euclid(7) as usize],
                MONTHS[m as usize - 1]
            ),
        })
    }

    fn order(&self) -> &dyn TextOrder {
        &PlainOrder
    }
}

/// A JSON file of the repository, from core/engine/door.
pub fn read(path: &str) -> Value {
    let file = Path::new(env!("CARGO_MANIFEST_DIR")).join(path);
    parse(&fs::read_to_string(&file).unwrap_or_else(|e| panic!("{}: {e}", file.display())))
        .unwrap_or_else(|e| panic!("{}: {e}", file.display()))
}

pub fn obj(o: Object) -> Value {
    Value::Object(Rc::new(o))
}

/// Whether `have` holds what `want` says, as Jest's toMatchObject: every field `want` gives, recursively;
/// lists item by item, of the same length.
pub fn matches(have: &Value, want: &Value) -> bool {
    match want {
        Value::Object(w) => w
            .entries()
            .all(|(k, x)| have.as_object().is_some() && matches(&have.get(k), x)),
        Value::Array(w) => have.as_array().is_some_and(|h| {
            h.len() == w.len() && h.iter().zip(w.iter()).all(|(a, b)| matches(a, b))
        }),
        _ => encode(have) == encode(want),
    }
}
