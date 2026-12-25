//! DATA-62 (D234): the validation rules of Salesforce's every keeper holds, in their own words, as
//! memoryDoor's SALESFORCE_REFUSES: times on 5-minute marks, an end after its start, a ratio of at least 1
//! child per teacher, and a teacher's first day before the day they are inactive from (DATA-68). A record is held to them as it would be saved (a change's fields over what it
//! held), and the first rule it breaks, in the order of the rules' names, is what the change is refused with.

use crate::fields::is_date;
use kvell_rules::Value;
use kvell_rules::value::Object;

const FIVE: &str = "Times must be on 5-minute marks.";
const END_AFTER_START: &str = "End Time must be after Start Time.";
const SE: (&str, &str) = ("Start_Time__c", "End_Time__c");
const OPEN: (&str, &str) = ("Open_Time__c", "Close_Time__c");
const NAP: (&str, &str) = ("Nap_Start__c", "Nap_End__c");
const USUAL: (&str, &str) = ("Usual_Start_Time__c", "Usual_End_Time__c");

/// One rule: the pairs whose end must be after their start, the times that must be on 5-minute marks, the
/// numbers that must be at least 1, or the dates the second of which must be after the first; and its words.
struct Rule {
    after: &'static [(&'static str, &'static str)],
    five: &'static [&'static str],
    at_least_one: &'static [&'static str],
    later: &'static [(&'static str, &'static str)],
    message: &'static str,
}

const fn after(pairs: &'static [(&'static str, &'static str)], message: &'static str) -> Rule {
    Rule {
        after: pairs,
        five: &[],
        at_least_one: &[],
        later: &[],
        message,
    }
}

const fn five(fields: &'static [&'static str]) -> Rule {
    Rule {
        after: &[],
        five: fields,
        at_least_one: &[],
        later: &[],
        message: FIVE,
    }
}

const TIMES: [Rule; 2] = [
    after(&[SE], END_AFTER_START),
    five(&["Start_Time__c", "End_Time__c"]),
];

fn rules(o: &str) -> &'static [Rule] {
    const CENTER: [Rule; 2] = [
        after(&[OPEN], "Close Time must be after Open Time."),
        five(&["Open_Time__c", "Close_Time__c"]),
    ];
    const AGE_GROUP: [Rule; 1] = [Rule {
        after: &[],
        five: &[],
        at_least_one: &["Children_Per_Teacher__c", "Nap_Children_Per_Teacher__c"],
        later: &[],
        message: "A ratio must be at least 1 child per teacher.",
    }];
    const DAY_CHANGE: [Rule; 2] = [
        after(&[SE, USUAL], END_AFTER_START),
        five(&[
            "Start_Time__c",
            "End_Time__c",
            "Usual_Start_Time__c",
            "Usual_End_Time__c",
        ]),
    ];
    const ROOM: [Rule; 4] = [
        after(&[OPEN], "Closing must be after opening."),
        five(&["Open_Time__c", "Close_Time__c"]),
        after(&[NAP], "Nap End must be after Nap Start."),
        five(&["Nap_Start__c", "Nap_End__c"]),
    ];
    const SPECIAL_DAY: [Rule; 2] = [
        after(&[OPEN], "Closing must be after opening."),
        five(&["Open_Time__c", "Close_Time__c"]),
    ];
    const TEACHER: [Rule; 1] = [Rule {
        after: &[],
        five: &[],
        at_least_one: &[],
        later: &[("First_Day__c", "Inactive_From__c")],
        message: "The first day must be before the day they are inactive from.",
    }];
    match o {
        "Kvell_Absence__c"
        | "Kvell_Cover__c"
        | "Kvell_Meeting__c"
        | "Kvell_Override__c"
        | "Kvell_Program__c"
        | "Kvell_Program_Day__c"
        | "Kvell_Usual_Block__c" => &TIMES,
        "Kvell_Age_Group__c" => &AGE_GROUP,
        "Kvell_Center__c" => &CENTER,
        "Kvell_Day_Change__c" => &DAY_CHANGE,
        "Kvell_Room__c" => &ROOM,
        "Kvell_Special_Day__c" => &SPECIAL_DAY,
        "Kvell_Teacher__c" => &TEACHER,
        _ => &[],
    }
}

/// "13:05:00.000Z" or "13:05" as minutes, as memoryDoor's `minutes` reads a time (two digits, a colon, two
/// digits first); anything else is none.
fn minutes(v: &Value) -> Option<u32> {
    let b = v.as_str()?.as_bytes();
    if b.len() < 5 || b[2] != b':' || !b[..2].iter().chain(&b[3..5]).all(u8::is_ascii_digit) {
        return None;
    }
    let n = |x: &[u8]| u32::from(x[0] - b'0') * 10 + u32::from(x[1] - b'0');
    Some(n(&b[..2]) * 60 + n(&b[3..5]))
}

/// A number Salesforce would hold: a number, or text of one (a blank, a yes or no, or other text is none).
pub(crate) fn number_in(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => Some(*n),
        Value::String(s) => {
            let t = s.trim();
            let digits = t.strip_prefix('-').unwrap_or(t);
            let (whole, part) = digits.split_once('.').unwrap_or((digits, "0"));
            let all = |x: &str| !x.is_empty() && x.bytes().all(|c| c.is_ascii_digit());
            if all(whole) && all(part) {
                t.parse().ok()
            } else {
                None
            }
        }
        _ => None,
    }
}

/// The words of the first rule of Salesforce's that `r`, a record of `o` as it would be saved, breaks.
pub(crate) fn refuses(o: &str, r: &Object) -> Option<&'static str> {
    let field = |f: &str| r.get(f).cloned().unwrap_or_default();
    let at = |f: &str| minutes(&field(f));
    for rule in rules(o) {
        let ends_first = rule
            .after
            .iter()
            .any(|(start, end)| matches!((at(start), at(end)), (Some(s), Some(e)) if e <= s));
        let off_five = rule.five.iter().any(|f| at(f).is_some_and(|m| m % 5 != 0));
        let under_one = rule
            .at_least_one
            .iter()
            .any(|f| number_in(&field(f)).is_some_and(|n| n < 1.0));
        let not_later = rule.later.iter().any(|(first, then)| {
            let (first, then) = (field(first), field(then));
            matches!((first.as_str(), then.as_str()), (Some(f), Some(t)) if is_date(f) && is_date(t) && t <= f)
        });
        if ends_first || off_five || under_one || not_later {
            return Some(rule.message);
        }
    }
    None
}
