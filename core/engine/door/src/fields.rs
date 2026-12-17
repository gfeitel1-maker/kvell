//! Field checks (DATA-47, step 4 piece D): every value a change writes is held to Kvell's field contract,
//! `core/door/fields.json`, as Salesforce holds it to its fields, and refused in plain words when it isn't
//! what its field holds. memoryDoor doesn't check fields (D177); this is where the keeper in Rust differs
//! from it, and the only place.
//!
//! What it keeps may differ too: a blank number is kept as null (no number), a yes/no sent as "true" or
//! "false" as the yes/no itself, and a number sent as text as the number, as Salesforce keeps them.

use std::cell::OnceCell;

use kvell_rules::Value;
use kvell_rules::json::parse;
use kvell_rules::value::{number, text};

use crate::change::NOTHING;
use crate::kept::list_of;
use crate::{Door, Host, Step, refused};

thread_local! {
    static CONTRACT: OnceCell<Value> = const { OnceCell::new() };
}

/// The contract's entry for `field` on `o`: Undefined when the record has no such field.
fn contract(o: &str, field: &str) -> Value {
    CONTRACT.with(|c| {
        c.get_or_init(|| {
            parse(include_str!("../../../door/fields.json")).expect("core/door/fields.json is JSON")
        })
        .get("objects")
        .get(o)
        .get(field)
    })
}

/// Whether a record of `o` has `field` at all.
pub(crate) fn has(o: &str, field: &str) -> bool {
    !contract(o, field).is_undefined()
}

/// A field's name as people read it: Child_Count__c is "Child Count".
pub(crate) fn label(field: &str) -> String {
    field.trim_end_matches("__c").replace('_', " ")
}

/// Text as Salesforce counts its length: in UTF-16 units, so an emoji counts as two.
fn length(s: &str) -> usize {
    s.encode_utf16().count()
}

fn is_date(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return false;
    }
    let digits = |r: std::ops::Range<usize>| b[r].iter().all(u8::is_ascii_digit);
    if !digits(0..4) || !digits(5..7) || !digits(8..10) {
        return false;
    }
    let (y, m, d) = (
        s[0..4].parse::<i64>().unwrap(),
        s[5..7].parse::<i64>().unwrap(),
        s[8..10].parse::<i64>().unwrap(),
    );
    (1..=12).contains(&m)
        && d >= 1
        && crate::time::civil_from_days(crate::time::days_from_civil(y, m, d)) == (y, m, d)
}

/// A time as KvellDoor.wallClock takes it: 09:30, or Salesforce's 09:30:00.000Z.
fn is_time(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() < 5 || b[2] != b':' || !b[..2].iter().chain(&b[3..5]).all(u8::is_ascii_digit) {
        return false;
    }
    if &s[..2] > "23" || &s[3..5] > "59" {
        return false;
    }
    // ([01]\d|2[0-3]):[0-5]\d(:00(\.0{1,3})?Z?)? : a Z only after the seconds, as there.
    let rest = &s[5..];
    if rest.is_empty() {
        return true;
    }
    let Some(rest) = rest.strip_prefix(":00") else {
        return false;
    };
    let rest = rest.strip_suffix('Z').unwrap_or(rest);
    rest.is_empty()
        || rest
            .strip_prefix('.')
            .is_some_and(|z| (1..=3).contains(&z.len()) && z.bytes().all(|c| c == b'0'))
}

/// An email address as Salesforce takes one: something@domain.part, no spaces, one @.
fn is_email(s: &str) -> bool {
    let Some((local, domain)) = s.split_once('@') else {
        return false;
    };
    !local.is_empty()
        && !s.chars().any(char::is_whitespace)
        && !domain.contains('@')
        && domain
            .split_once('.')
            .is_some_and(|(a, b)| !a.is_empty() && !b.is_empty() && !b.ends_with('.'))
}

/// Text as Apex's Decimal.valueOf reads a number (Java's BigDecimal): a sign, digits with at most one
/// point (a digit on at least one side), and an exponent; nothing around it, so " 12 " is none.
fn decimal(s: &str) -> Option<f64> {
    let body = s.strip_prefix(['+', '-']).unwrap_or(s);
    let (mantissa, exponent) = match body.find(['e', 'E']) {
        Some(at) => (&body[..at], Some(&body[at + 1..])),
        None => (body, None),
    };
    let (whole, part) = mantissa.split_once('.').unwrap_or((mantissa, ""));
    let digits = |x: &str| x.bytes().all(|c| c.is_ascii_digit());
    let fine = digits(whole)
        && digits(part)
        && !(whole.is_empty() && part.is_empty())
        && exponent.is_none_or(|e| {
            let e = e.strip_prefix(['+', '-']).unwrap_or(e);
            !e.is_empty() && digits(e)
        });
    if !fine {
        return None;
    }
    s.parse::<f64>().ok().filter(|n| n.is_finite())
}

/// A number given as a number, or as text that is one (as Apex reads it).
fn as_number(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) if n.is_finite() => Some(*n),
        Value::String(s) => decimal(s),
        _ => None,
    }
}

impl<H: Host> Door<H> {
    /// DATA-47: `value` for `field` of a record of `o`, as it is kept. When it isn't what the field holds,
    /// the change is refused once every step has been taken, so whatever memoryDoor refuses a change for
    /// comes first (its words, its kind) and a field is refused only in a change it would save.
    pub(crate) fn checked(&mut self, o: &str, field: &str, value: &Value) -> Value {
        match self.judge(o, field, value) {
            Ok(kept) => kept,
            Err(why) => {
                self.field_fault.get_or_insert(why);
                value.clone()
            }
        }
    }

    /// The field refused at the end of a change, if any, and none kept for the next.
    pub(crate) fn field_refused(&mut self) -> Step<()> {
        match self.field_fault.take() {
            Some(why) => refused(why),
            None => Ok(()),
        }
    }

    /// `value` as kept, or why it isn't what the field holds. A lookup must name a record of its kind
    /// (one removed is left to HIST-21's words).
    fn judge(&self, o: &str, field: &str, value: &Value) -> Result<Value, String> {
        let f = contract(o, field);
        let name = label(field);
        if f.is_undefined() {
            return Err(format!(
                "Kvell doesn't keep {name} on this record. {NOTHING}"
            ));
        }
        let kind = f.get("type").to_text();
        let blank = value.is_nullish() || value.as_str().is_some_and(|s| s.trim().is_empty());
        let no = || {
            let shown = match value {
                Value::String(s) => s.to_string(),
                other => kvell_rules::json::stringify(other).unwrap_or_default(),
            };
            Err(format!("\"{shown}\" doesn't work for {name}. {NOTHING}"))
        };
        if blank {
            return match kind.as_str() {
                "yesNo" => no(),
                "number" => Ok(Value::Null),
                _ => Ok(value.clone()),
            };
        }
        // A number or a yes/no in a field of text is that text, as Apex's String.valueOf makes it ("12").
        let as_text = match value {
            Value::Number(_) | Value::Bool(_)
                if matches!(kind.as_str(), "text" | "email" | "choice" | "choices") =>
            {
                Some(text(&value.to_text()))
            }
            _ => None,
        };
        let value = as_text.as_ref().unwrap_or(value);
        let s = value.as_str();
        match kind.as_str() {
            "text" | "email" => {
                let Some(s) = s else { return no() };
                if length(s) as f64 > f.get("length").to_number()
                    || (kind == "email" && !is_email(s))
                {
                    return no();
                }
            }
            "choice" | "choices" => {
                let Some(s) = s else { return no() };
                let values = f.get("values");
                let allowed = values.as_array().unwrap_or(&[]);
                let one = |x: &str| allowed.iter().any(|v| v.is(x));
                let fits = if kind == "choice" {
                    one(s)
                } else {
                    s.split(';').all(one)
                };
                if !fits {
                    return no();
                }
            }
            "number" => {
                let Some(n) = as_number(value) else {
                    return no();
                };
                let decimals = f.get("decimals").to_number();
                let whole = f.get("digits").to_number() - decimals;
                // A whole-number field takes no decimals (D177: refused, not rounded as Salesforce would).
                if (decimals == 0.0 && n.fract() != 0.0) || n.abs().trunc() >= 10f64.powf(whole) {
                    return no();
                }
                return Ok(number(n));
            }
            "date" => {
                if !s.is_some_and(is_date) {
                    return no();
                }
            }
            "time" => {
                if !s.is_some_and(is_time) {
                    return Err(format!(
                        "\"{}\" isn't a time. Use hours and minutes, like 09:30. {NOTHING}",
                        s.unwrap_or_default()
                    ));
                }
            }
            "moment" => {
                if !s.is_some_and(|s| crate::time::parse(s).is_some()) {
                    return no();
                }
            }
            "yesNo" => {
                return match value {
                    Value::Bool(_) => Ok(value.clone()),
                    Value::String(s) if &**s == "true" || &**s == "false" => {
                        Ok(Value::Bool(&**s == "true"))
                    }
                    _ => no(),
                };
            }
            "lookup" => {
                let Some(id) = s else { return no() };
                let to = f.get("to").to_text();
                let there = if to == "User" {
                    self.users.has(id)
                } else {
                    let list = list_of(&text(&to)).unwrap_or("");
                    self.kept
                        .records
                        .get(list)
                        .iter()
                        .any(|r| r.get("Id").is(id))
                        || (self.kept.removed.has(value)
                            && self.removed_kind(value).is_none_or(|k| k == to))
                };
                if !there {
                    return no();
                }
            }
            _ => {}
        }
        Ok(value.clone())
    }

    /// The kind of a record removed through the door, from its history; none when it was removed
    /// some other way (HIST-21's `removed`, which keeps only where it was).
    fn removed_kind(&self, id: &Value) -> Option<String> {
        self.history.iter().rev().find_map(|e| {
            e.get("records")
                .as_array()?
                .iter()
                .find(|r| r.get("id").same(id))
                .map(|r| r.get("o").to_text())
        })
    }
}
