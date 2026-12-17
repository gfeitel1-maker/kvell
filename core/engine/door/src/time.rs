//! Instants as the keeper writes and reads them: milliseconds since 1970 (UTC), written as JavaScript's
//! `toISOString` writes them ("2026-12-07T14:00:00.000Z") and read as `Date.parse` reads that form.

const DAY: f64 = 86_400_000.0;
/// The furthest an instant may be from 1970, either way, as JavaScript's dates allow.
const LIMIT: f64 = 8.64e15;

/// Days from 1970-01-01 to a date of the proleptic Gregorian calendar (a day past the month's end runs on).
pub fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let y = if month <= 2 { year - 1 } else { year };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (month + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// The date `days` after 1970-01-01: (year, month, day).
pub fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(month <= 2), month, day)
}

/// An instant as `toISOString` writes it; None where JavaScript throws ("Invalid time value").
pub fn iso(ms: f64) -> Option<String> {
    if !ms.is_finite() || ms.abs() > LIMIT {
        return None;
    }
    let ms = ms.trunc() as i64;
    let days = ms.div_euclid(DAY as i64);
    let rest = ms.rem_euclid(DAY as i64);
    let (y, m, d) = civil_from_days(days);
    let year = if (0..=9999).contains(&y) {
        format!("{y:04}")
    } else {
        format!("{}{:06}", if y < 0 { '-' } else { '+' }, y.abs())
    };
    Some(format!(
        "{year}-{m:02}-{d:02}T{:02}:{:02}:{:02}.{:03}Z",
        rest / 3_600_000,
        rest / 60_000 % 60,
        rest / 1000 % 60,
        rest % 1000
    ))
}

/// The date `n` days after a date written "YYYY-MM-DD", as memoryDoor's plusDays works it out; None where
/// that throws (a date that can't be read).
pub fn plus_days(date: &str, n: i64) -> Option<String> {
    let at = parse(&format!("{date}T00:00:00Z"))?;
    iso(at + n as f64 * DAY).map(|s| s[..10].to_string())
}

/// `Date.parse` of the date-time form every part sends ("2026-12-07T14:00:00.000Z", a date alone, or
/// with a time and an offset). Not a number (None) for anything else. A date and time with no offset is
/// read as UTC, where JavaScript reads it on the computer's own clock (every part sends "Z").
pub fn parse(s: &str) -> Option<f64> {
    let b = s.as_bytes();
    let mut i = 0;
    let digits = |i: &mut usize, n: usize| -> Option<i64> {
        let part = b.get(*i..*i + n)?;
        if !part.iter().all(u8::is_ascii_digit) {
            return None;
        }
        *i += n;
        std::str::from_utf8(part).ok()?.parse().ok()
    };
    let year = match b.first() {
        Some(b'+') | Some(b'-') => {
            let sign = if b[0] == b'-' { -1 } else { 1 };
            i = 1;
            let y = digits(&mut i, 6)?;
            if sign < 0 && y == 0 {
                return None;
            }
            sign * y
        }
        _ => digits(&mut i, 4)?,
    };
    let (mut month, mut day) = (1, 1);
    if b.get(i) == Some(&b'-') {
        i += 1;
        month = digits(&mut i, 2)?;
        if b.get(i) == Some(&b'-') {
            i += 1;
            day = digits(&mut i, 2)?;
        }
    }
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let (mut hour, mut minute, mut second, mut milli) = (0, 0, 0, 0.0);
    let mut offset = 0;
    if b.get(i) == Some(&b'T') {
        i += 1;
        hour = digits(&mut i, 2)?;
        if b.get(i) != Some(&b':') {
            return None;
        }
        i += 1;
        minute = digits(&mut i, 2)?;
        if b.get(i) == Some(&b':') {
            i += 1;
            second = digits(&mut i, 2)?;
            if b.get(i) == Some(&b'.') {
                i += 1;
                let start = i;
                while b.get(i).is_some_and(u8::is_ascii_digit) {
                    i += 1;
                }
                if i == start {
                    return None;
                }
                let fraction: String = s[start..i].chars().chain("00".chars()).take(3).collect();
                milli = fraction.parse::<f64>().ok()?;
            }
        }
        match b.get(i) {
            Some(b'Z') => i += 1,
            Some(&c) if c == b'+' || c == b'-' => {
                i += 1;
                let h = digits(&mut i, 2)?;
                if b.get(i) != Some(&b':') {
                    return None;
                }
                i += 1;
                let m = digits(&mut i, 2)?;
                if h > 23 || m > 59 {
                    return None;
                }
                offset = (h * 60 + m) * if c == b'-' { -1 } else { 1 };
            }
            _ => {}
        }
        let midnight = hour == 24 && minute == 0 && second == 0 && milli == 0.0;
        if (hour > 23 && !midnight) || minute > 59 || second > 59 {
            return None;
        }
    }
    if i != b.len() {
        return None;
    }
    let days = days_from_civil(year, month, day) as f64;
    let ms = days * DAY + ((hour * 60 + minute - offset) * 60 + second) as f64 * 1000.0 + milli;
    (ms.abs() <= LIMIT).then_some(ms)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn instants_are_written_and_read_as_javascript_writes_and_reads_them() {
        let start = days_from_civil(2026, 12, 7) as f64 * DAY + 14.0 * 3_600_000.0;
        assert_eq!(start, 1_796_652_000_000.0);
        assert_eq!(iso(start).unwrap(), "2026-12-07T14:00:00.000Z");
        assert_eq!(parse("2026-12-07T14:00:00.000Z"), Some(start));
        assert_eq!(parse("2026-12-07T09:00:00-05:00"), Some(start));
        assert_eq!(parse("2026-12-07T14:00Z"), Some(start));
        assert_eq!(parse("2026-12-07T14:00:00.5Z"), Some(start + 500.0));
        assert_eq!(parse("2026-12-07"), Some(start - 14.0 * 3_600_000.0));
        assert_eq!(parse("2026-12-08T00:00:00Z"), parse("2026-12-07T24:00:00Z"));
        for not in [
            "",
            "Dec 7, 2026",
            "2026-13-01",
            "2026-12-07T25:00Z",
            "2026-12-07 14:00",
            "2026-12-07Tx",
        ] {
            assert_eq!(parse(not), None, "{not}");
        }
        assert_eq!(iso(f64::NAN), None);
        assert_eq!(iso(-1.0).unwrap(), "1969-12-31T23:59:59.999Z");
        assert_eq!(plus_days("2026-12-07", 31).unwrap(), "2027-01-07");
        assert_eq!(plus_days("soon", 31), None);
    }
}
