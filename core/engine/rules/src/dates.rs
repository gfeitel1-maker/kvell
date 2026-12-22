//! Times and dates, with no clock and no time zone: times are "HH:MM" wall-clock times in the center's
//! own time zone, dates "YYYY-MM-DD", and the day is worked out in 5-minute slots.

use crate::Thrown;
use crate::value::{Value, is_space};

pub const SLOT_MINUTES: i32 = 5;
pub const SLOTS: usize = (24 * 60 / SLOT_MINUTES) as usize;

fn digits(b: &[u8]) -> Option<i64> {
    if b.iter().all(u8::is_ascii_digit) {
        Some(b.iter().fold(0, |n, d| n * 10 + i64::from(d - b'0')))
    } else {
        None
    }
}

/// The text a time or date is read from: missing or null reads as blank, anything else as its text
/// (a list of one time is that time). Text is lent as it is, not copied (Q11); `owned` holds the rest.
fn text_of<'a>(value: &'a Value, owned: &'a mut String) -> &'a str {
    match value {
        Value::String(s) => s,
        Value::Undefined | Value::Null => "",
        other => {
            *owned = other.to_text();
            owned
        }
    }
}

/// "HH:MM" to minutes after midnight. Refuses anything else; "24:00" is allowed as an end.
pub fn to_minutes(time: &Value) -> Result<i32, Thrown> {
    let mut owned = String::new();
    let b = text_of(time, &mut owned).as_bytes();
    let read = || -> Option<i32> {
        if b.len() != 5 || b[2] != b':' {
            return None;
        }
        let (h, m) = (digits(&b[..2])?, digits(&b[3..])?);
        let minutes = h * 60 + m;
        if m > 59 || minutes > 24 * 60 {
            None
        } else {
            Some(minutes as i32)
        }
    };
    // The words name the value as it came ("Not a time: undefined"), as the rules in JavaScript do.
    read().ok_or_else(|| Thrown::error(format!("Not a time: {}", time.to_text())))
}

/// Minutes after midnight to "HH:MM". Only whole minutes from 0 to 1440 reach it; before midnight
/// it writes the hour before and the minutes after it ("-1:55" for -5), where the rules in JavaScript
/// write "-1:-5" (a deliberate difference, core/engine/rules/cases/README.md).
pub fn to_time(minutes: i32) -> String {
    format!(
        "{:02}:{:02}",
        minutes.div_euclid(60),
        minutes.rem_euclid(60)
    )
}

/// R11: times are on 5-minute marks and an end is after its start. None when fine, else why not.
pub fn check_times(start: &Value, end: &Value) -> Option<&'static str> {
    let (Ok(s), Ok(e)) = (to_minutes(start), to_minutes(end)) else {
        return Some("notATime");
    };
    if s % SLOT_MINUTES != 0 || e % SLOT_MINUTES != 0 {
        return Some("notOnFiveMinutes");
    }
    if e > s {
        None
    } else {
        Some("endNotAfterStart")
    }
}

/// What a field holds once read: nothing given (not truthy), a usable value, or something given that isn't one.
/// Not an `Option`: a start of "0" is given (truthy) but not a time.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Field<T> {
    Blank,
    Ok(T),
    Bad,
}

/// A time read once (audit step 2). The minutes come from `to_minutes` and nothing else, so a list of one
/// time is a time and a number never is; the value as sent stays beside them for the words ("Not a time: …")
/// and for keys.
#[derive(Clone, Debug)]
pub struct Time {
    pub minutes: Field<i32>,
    pub raw: Value,
}

impl Time {
    pub fn read(raw: &Value) -> Time {
        let minutes = match to_minutes(raw) {
            Ok(m) => Field::Ok(m),
            Err(_) if raw.truthy() => Field::Bad,
            Err(_) => Field::Blank,
        };
        Time {
            minutes,
            raw: raw.clone(),
        }
    }

    /// The minutes when it is a time.
    pub fn ok(&self) -> Option<i32> {
        match self.minutes {
            Field::Ok(m) => Some(m),
            _ => None,
        }
    }

    /// Whether anything was given (the value is truthy).
    pub fn given(&self) -> bool {
        self.minutes != Field::Blank
    }

    /// The minutes, or the error `to_minutes` throws for the value as it came.
    pub fn get(&self) -> Result<i32, Thrown> {
        self.ok()
            .ok_or_else(|| Thrown::error(format!("Not a time: {}", self.raw.to_text())))
    }
}

/// `check_times` on two times already read.
pub fn check_time_pair(start: &Time, end: &Time) -> Option<&'static str> {
    let (Some(s), Some(e)) = (start.ok(), end.ok()) else {
        return Some("notATime");
    };
    if s % SLOT_MINUTES != 0 || e % SLOT_MINUTES != 0 {
        return Some("notOnFiveMinutes");
    }
    if e > s {
        None
    } else {
        Some("endNotAfterStart")
    }
}

fn leap(y: i64) -> bool {
    (y % 4 == 0 && y % 100 != 0) || y % 400 == 0
}

fn month_days(y: i64, m: i64) -> i64 {
    match m {
        2 if leap(y) => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

/// Days since 1970-01-01 of a date in the calendar as it runs today, carried back.
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

/// A date's year, month and day, as the rules read one ("2026-02-30" is not a date), and the year
/// it is checked as: a year written 0000 to 0099 is checked as 1900 to 1999, as the rules always have.
fn read_date(date: &Value) -> Result<(i64, i64, i64, i64), Thrown> {
    let mut owned = String::new();
    date_parts(text_of(date, &mut owned)).ok_or_else(|| not_a_date(date))
}

/// `read_date` of a date's text; None when it isn't a date.
fn date_parts(text: &str) -> Option<(i64, i64, i64, i64)> {
    let b = text.as_bytes();
    if !(b.len() == 10 && b[4] == b'-' && b[7] == b'-') {
        return None;
    }
    let (y, m, d) = (digits(&b[..4])?, digits(&b[5..7])?, digits(&b[8..])?);
    let checked = if y <= 99 { y + 1900 } else { y };
    ((1..=12).contains(&m) && d >= 1 && d <= month_days(checked, m)).then_some((y, m, d, checked))
}

/// The words a person sees, naming the value as it came ("Not a date: null").
fn not_a_date(date: &Value) -> Thrown {
    Thrown::error(format!("Not a date: {}", date.to_text()))
}

/// ISO weekday (1 = Monday ... 7 = Sunday) of a calendar date.
pub fn weekday_of(date: &Value) -> Result<i32, Thrown> {
    let (_, m, d, checked) = read_date(date)?;
    // 1970-01-01 was a Thursday.
    Ok((days_from_civil(checked, m, d) + 3).rem_euclid(7) as i32 + 1)
}

/// R45: a date's day number (days since 1970-01-01), for counting whole weeks; None when it isn't a date.
pub fn day_number(date: &str) -> Option<i64> {
    let (y, m, d, _) = date_parts(date)?;
    Some(days_from_civil(y, m, d))
}

/// A real calendar date written "YYYY-MM-DD".
pub fn is_date(value: &Value) -> bool {
    read_date(value).is_ok()
}

/// The date n days after (or before) a date.
pub fn add_days(date: &Value, n: i64) -> Result<String, Thrown> {
    let (y, m, d, _) = read_date(date)?;
    let (y, m, d) = civil_from_days(days_from_civil(y, m, d) + n);
    let year = if (0..=9999).contains(&y) {
        format!("{y:04}")
    } else {
        format!("{}{:06}", if y < 0 { '-' } else { '+' }, y.abs())
    };
    Ok(format!("{year}-{m:02}-{d:02}"))
}

/// Digits sent as text ("4", " 4 ") become the number; anything else ("1e3", "0x10", true) is left as
/// it is, to be refused.
pub fn whole_number(value: &Value) -> Value {
    if let Value::String(s) = value {
        let t = s.trim_matches(is_space);
        if !t.is_empty() && t.bytes().all(|b| b.is_ascii_digit()) {
            return Value::Number(t.parse::<f64>().unwrap_or(f64::NAN));
        }
    }
    value.clone()
}

/// Whether a value is a whole number from `low` to `high`.
pub fn whole_between(value: &Value, low: f64, high: f64) -> bool {
    matches!(value, Value::Number(n) if n.fract() == 0.0 && *n >= low && *n <= high)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn r11_times_and_dates_read_as_the_rules_read_them() {
        assert_eq!(to_minutes(&"07:30".into()).unwrap(), 450);
        assert_eq!(to_minutes(&"24:00".into()).unwrap(), 1440);
        assert!(to_minutes(&"24:05".into()).is_err());
        assert!(to_minutes(&"7:30".into()).is_err());
        assert_eq!(
            check_times(&"09:00".into(), &"09:03".into()),
            Some("notOnFiveMinutes")
        );
        assert_eq!(weekday_of(&"2026-12-14".into()).unwrap(), 1);
        assert!(weekday_of(&"2026-02-30".into()).is_err());
        assert_eq!(add_days(&"2026-12-31".into(), 1).unwrap(), "2027-01-01");
        assert_eq!(add_days(&"2024-03-01".into(), -1).unwrap(), "2024-02-29");
        assert!(!is_date(&"0000-02-29".into()));
        assert_eq!(whole_number(&" 4 ".into()).as_number(), Some(4.0));
        // Read through their text, not only when they are text (T12 lends text without copying it).
        let one = |v: &str| crate::value::list(vec![v.into()]);
        assert_eq!(to_minutes(&one("07:30")).unwrap(), 450);
        assert!(is_date(&one("2026-12-14")));
        assert!(to_minutes(&Value::Number(730.0)).is_err());
        assert_eq!(day_number("1970-01-02"), Some(1));
        assert_eq!(day_number("1970-02-30"), None);
    }

    #[test]
    fn step_2_a_time_read_once_answers_as_the_value_does() {
        let one = |v: &str| crate::value::list(vec![v.into()]);
        let values: Vec<Value> = vec![
            Value::Undefined,
            Value::Null,
            "".into(),
            "0".into(),
            "07:30".into(),
            "07:33".into(),
            "24:00".into(),
            "00:00".into(),
            "24:05".into(),
            "7:30".into(),
            " 07:30".into(),
            one("07:30"),
            one("09:00"),
            crate::value::list(vec![]),
            crate::value::list(vec!["07:30".into(), "08:00".into()]),
            Value::Number(0.0),
            Value::Number(730.0),
            Value::Number(f64::NAN),
            Value::Bool(true),
            Value::Bool(false),
        ];
        for a in &values {
            let t = Time::read(a);
            assert_eq!(t.ok(), to_minutes(a).ok());
            assert_eq!(t.given(), a.truthy());
            assert_eq!(
                t.get().map_err(|e| e.message),
                to_minutes(a).map_err(|e| e.message)
            );
            for b in &values {
                assert_eq!(
                    check_time_pair(&t, &Time::read(b)),
                    check_times(a, b),
                    "{a:?} {b:?}"
                );
            }
        }
        // "0" is given but not a time; nothing given is blank.
        assert_eq!(Time::read(&"0".into()).minutes, Field::Bad);
        assert_eq!(Time::read(&Value::Undefined).minutes, Field::Blank);
    }

    #[test]
    fn r11_the_words_name_the_value_as_it_came() {
        let words = |r: Result<i64, Thrown>| r.unwrap_err().message;
        assert_eq!(
            words(to_minutes(&Value::Undefined).map(i64::from)),
            "Not a time: undefined"
        );
        assert_eq!(
            words(to_minutes(&Value::Null).map(i64::from)),
            "Not a time: null"
        );
        assert_eq!(
            words(weekday_of(&Value::Undefined).map(i64::from)),
            "Not a date: undefined"
        );
        assert_eq!(
            words(weekday_of(&Value::Null).map(i64::from)),
            "Not a date: null"
        );
        assert_eq!(
            words(weekday_of(&"2026-02-30".into()).map(i64::from)),
            "Not a date: 2026-02-30"
        );
    }

    #[test]
    fn a_time_before_midnight_is_written_deliberately() {
        // A deliberate difference (cases/README.md): the rules in JavaScript write "-1:-5".
        assert_eq!(to_time(-5), "-1:55");
        assert_eq!(to_time(1440), "24:00");
    }

    /// The helpers' answers recorded from the rules in JavaScript before they were removed
    /// (tests/dateHelpers.json): each helper the rules in Rust have answers them alike, or
    /// throws the same words. kvellDateTime, the screens' own copy, is held to the same file.
    #[test]
    fn the_helpers_answer_as_the_javascript_rules_did() {
        use crate::json::{decode, encode, parse};
        use crate::value::Value;
        let file = parse(include_str!("../tests/dateHelpers.json")).unwrap();
        let (mut asked, mut wrong) = (0, Vec::new());
        for case in file.get("cases").as_array().unwrap() {
            let args: Vec<Value> = case
                .get("with")
                .as_array()
                .unwrap()
                .iter()
                .map(decode)
                .collect();
            let arg = |i: usize| args.get(i).cloned().unwrap_or(Value::Undefined);
            let to_value = |r: Result<Value, Thrown>| r.map_err(|t| t.message);
            let got: Result<Value, String> = match case.get("ask").to_text().as_str() {
                "toMinutes" => to_value(to_minutes(&arg(0)).map(|n| Value::from(f64::from(n)))),
                "toTime" => Ok(Value::from(to_time(arg(0).to_number() as i32).as_str())),
                "weekdayOf" => to_value(weekday_of(&arg(0)).map(|n| Value::from(f64::from(n)))),
                "isDate" => Ok(Value::Bool(is_date(&arg(0)))),
                "addDays" => to_value(
                    add_days(&arg(0), arg(1).to_number() as i64).map(|d| Value::from(d.as_str())),
                ),
                "checkTimes" => Ok(check_times(&arg(0), &arg(1)).map_or(Value::Null, Value::from)),
                "splitDates" => Ok(crate::value::list(crate::records::split_dates(&arg(0)))),
                "todayIn" => continue, // the rules in Rust never ask the time zone
                other => panic!("dateHelpers.json asks {other}, a helper this test doesn't know"),
            };
            asked += 1;
            let want = if case.get("throws").is_undefined() {
                Ok(encode(&case.get("answer")))
            } else {
                Err(case.get("throws").get("message").to_text())
            };
            if got.as_ref().map(encode).map_err(String::clone) != want {
                wrong.push(format!(
                    "{} {}: {got:?}, not {want:?}",
                    case.get("ask").to_text(),
                    encode(&case.get("with"))
                ));
            }
        }
        assert!(asked > 300, "only {asked} asked");
        assert!(
            wrong.is_empty(),
            "{} wrong:\n{}",
            wrong.len(),
            wrong.join("\n")
        );
    }
}
