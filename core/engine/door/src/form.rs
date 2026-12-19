//! The teacher's time-off form on Cloudflare (FORM, CLOUD-550; D65, D199): the one call a person who
//! isn't signed in may make, answered by the one keeper (CLOUD-7). It mirrors Salesforce's
//! KvellTimeOffForm.send line for line: the same fields, the same checks in the same order and words, and
//! the same answer, { outcome, errors, message }, whose outcome is "sent", "check", "tooMany", "full",
//! "closed" or "refused". Nothing in an answer says whether the address belongs to a teacher (FORM-5).
//!
//! Differences from Salesforce, each because Cloudflare has no Salesforce to ask:
//! - "today" and each request's day are on the location's clock (its time zone, else UTC), where
//!   Salesforce counts in the site guest's;
//! - the form counts as off until the location turns it on (`Form_Off__c` saved as false, FORM-24), since
//!   on Cloudflare there is no separate Sites step to put it online;
//! - the request is saved through the door as a change by "the teacher form", so it lands in the history
//!   (HIST-1), which no admin can undo (HIST-8: only its maker can).

use kvell_rules::Value;
use kvell_rules::value::{Object, list, number, record, text};

use crate::change::obj;
use crate::time::{civil_from_days, days_from_civil};
use crate::{Door, Host};

/// Who a form request is from in the history, never an admin (admins' ids begin "cf-").
pub(crate) const FORM_BY: &str = "kvell-form";
/// How the history names it ("Updated by the teacher form: 1 request added.").
pub(crate) const FORM_NAME: &str = "the teacher form";

const MAX_EMAIL: usize = 254;
const MAX_NOTE: usize = 1000;
const MIN_FILL_MS: f64 = 3000.0;
const PER_EMAIL_PER_DAY: usize = 3;
const PER_CENTER_PER_DAY: usize = 50;
const DAYS_BACK: i64 = 7;
const DAYS_AHEAD: i64 = 366;
const MAX_SPAN_DAYS: i64 = 60;
/// FORM-23: what the form says after a refusal, unless the center has its own words.
const OFFICE: &str = "Please contact the office.";

/// Java's String.trim, as Apex's: every character up to a space, at either end.
fn java_trim(s: &str) -> &str {
    s.trim_matches(|c: char| c <= ' ')
}

/// Apex's String.isBlank: none, empty, or only white space.
fn blank(v: &Value) -> bool {
    v.as_str()
        .is_none_or(|s| s.chars().all(char::is_whitespace))
}

/// Characters as Salesforce counts them (UTF-16 code units: an emoji is two).
fn length(s: &str) -> usize {
    s.encode_utf16().count()
}

/// Java's \s.
fn space(c: char) -> bool {
    matches!(c, ' ' | '\t' | '\n' | '\u{0B}' | '\u{0C}' | '\r')
}

/// FORM-4: Apex's ADDRESS_SHAPE, ^[^\s@<>()\[\],;:"\\]+@[^\s@<>()\[\],;:"\\]+\.[A-Za-z]{2,}$.
fn address_shape(a: &str) -> bool {
    let allowed = |s: &str| {
        !s.is_empty()
            && s.chars()
                .all(|c| !space(c) && !"@<>()[],;:\"\\".contains(c))
    };
    let Some((local, domain)) = a.split_once('@') else {
        return false;
    };
    let Some((name, top)) = domain.rsplit_once('.') else {
        return false;
    };
    allowed(local)
        && allowed(domain)
        && !name.is_empty()
        && top.len() >= 2
        && top.chars().all(|c| c.is_ascii_alphabetic())
}

/// Days since 1970 for a date written yyyy-mm-dd (Apex's ISO_DAY and toDay), or None if it isn't a real one.
fn to_day(v: &Value) -> Option<i64> {
    let s = java_trim(v.as_str()?);
    let b = s.as_bytes();
    if b.len() != 10
        || b[4] != b'-'
        || b[7] != b'-'
        || !b
            .iter()
            .enumerate()
            .all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit())
    {
        return None;
    }
    let (y, m, d) = (
        s[..4].parse::<i64>().ok()?,
        s[5..7].parse::<i64>().ok()?,
        s[8..].parse::<i64>().ok()?,
    );
    let days = days_from_civil(y, m, d);
    ((1..=12).contains(&m) && civil_from_days(days) == (y, m, d)).then_some(days)
}

fn day_text(days: i64) -> String {
    let (y, m, d) = civil_from_days(days);
    format!("{y:04}-{m:02}-{d:02}")
}

/// A time written hh:mm on a 5-minute mark (Apex's CLOCK and toTime, R11), as "hh:mm", or None.
fn to_time(v: &Value) -> Option<String> {
    let s = java_trim(v.as_str()?);
    let rest = s.get(5..)?;
    if !(rest.is_empty() || rest == ":00" || rest == ":00.000") {
        return None;
    }
    let b = s.as_bytes();
    if b[2] != b':' || !b[..2].iter().chain(&b[3..5]).all(u8::is_ascii_digit) {
        return None;
    }
    let (h, m) = (s[..2].parse::<u32>().ok()?, s[3..5].parse::<u32>().ok()?);
    (h < 24 && m < 60 && m % 5 == 0).then(|| s[..5].to_string())
}

/// Minutes after midnight for "9:12 AM", as the host writes a time (Local::time).
fn minutes_of(words: &str) -> Option<i64> {
    let (clock, half) = words.trim().split_once(' ')?;
    let (h, m) = clock.split_once(':')?;
    let (h, m) = (h.parse::<i64>().ok()?, m.parse::<i64>().ok()?);
    let h = h % 12 + if half.trim() == "PM" { 12 } else { 0 };
    Some(h * 60 + m)
}

/// FORM-23 (R47): the center's open weekdays (1 Monday to 7), as kvellRecords gives them to the rules.
fn weekdays(picked: &Value) -> Value {
    const NAMES: [&str; 7] = [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
    ];
    match picked.as_str().filter(|s| !s.trim().is_empty()) {
        None => Value::Undefined,
        Some(s) => list(
            s.split(';')
                .filter_map(|n| NAMES.iter().position(|x| *x == n.trim()))
                .map(|i| number(i as f64 + 1.0))
                .collect(),
        ),
    }
}

/// A Salesforce time ("08:00:00.000Z" or "08:00") as the rules read one ("08:00"), or null.
fn wall(v: &Value) -> Value {
    match v.as_str() {
        Some(s) if s.len() >= 5 => text(&s[..5]),
        _ => Value::Null,
    }
}

fn answer(outcome: &str, errors: Object, message: Value) -> Value {
    record(vec![
        ("outcome", text(outcome)),
        ("errors", obj(errors)),
        ("message", message),
    ])
}

/// What the form is told, and whether anything was saved (so the place writes it down).
fn done(answer: Value, saved: bool) -> Value {
    record(vec![("answer", answer), ("saved", Value::Bool(saved))])
}

impl<H: Host> Door<H> {
    /// FORM-1 to FORM-24 on Cloudflare: one request from the form, with KvellTimeOffForm.send's
    /// parameters by name (email, kind, firstDay, lastDay, wholeDay, startTime, endTime, note, extra,
    /// elapsedMs, location). { answer: { outcome, errors, message }, saved }.
    pub fn form(&mut self, args: &Value) -> Result<Value, String> {
        let sent = || done(answer("sent", Object::new(), Value::Null), false);
        // FORM-7, FORM-8: a bot filled the hidden field or sent faster than a person can. Said to be sent,
        // saved nowhere.
        let elapsed = args.get("elapsedMs");
        if args.get("extra").as_str().is_some_and(|s| !s.is_empty())
            || !matches!(elapsed, Value::Number(_))
            || elapsed.to_number().is_nan()
            || elapsed.to_number() < MIN_FILL_MS
        {
            return Ok(sent());
        }

        // FORM-22: the location the link names, or with none, the first there was; read first only for its
        // clock, so "today" is the location's.
        let named = args.get("location");
        let center = if blank(&named) {
            self.centers().first().cloned()
        } else {
            let wanted = java_trim(named.as_str().unwrap_or_default()).to_string();
            self.centers()
                .iter()
                .find(|c| c.get("Id").as_str() == Some(wanted.as_str()))
                .cloned()
        };
        let now = self.host.clock().unwrap_or(self.time);
        let zone = center
            .as_ref()
            .and_then(|c| c.get("Time_Zone__c").as_str().map(str::to_string))
            .filter(|z| !z.is_empty() && self.host.local(now, z).is_some())
            .unwrap_or_else(|| "UTC".into());
        let local = |at: f64| self.host.local(at, &zone);
        let here_now = local(now).ok_or("Kvell couldn't read the clock.")?;
        let today = to_day(&text(&here_now.date)).ok_or("Kvell couldn't read the clock.")?;

        // FORM-4: every field, as Apex checks it.
        let mut errors = Object::new();
        let address = args
            .get("email")
            .as_str()
            .map(|e| java_trim(e).to_lowercase())
            .unwrap_or_default();
        if address.is_empty() {
            errors.set("email", text("Enter your email address."));
        } else if length(&address) > MAX_EMAIL || !address_shape(&address) {
            errors.set(
                "email",
                text("Enter an email address like name@example.org."),
            );
        }
        let kind = match args
            .get("kind")
            .as_str()
            .map(|k| java_trim(k).to_lowercase())
            .as_deref()
        {
            Some("sick") => Some("Sick"),
            Some("vacation") => Some("Vacation"),
            Some("other") => Some("Other"),
            _ => None,
        };
        if kind.is_none() {
            errors.set("kind", text("Choose sick, vacation or other."));
        }
        let first = to_day(&args.get("firstDay"));
        let last_given = args.get("lastDay");
        let last = if blank(&last_given) {
            None
        } else {
            to_day(&last_given)
        };
        match first {
            None => errors.set("firstDay", text("Enter the first day off.")),
            Some(f) if f < today - DAYS_BACK || f > today + DAYS_AHEAD => errors.set(
                "firstDay",
                text("Enter a first day from a week ago to a year from now."),
            ),
            _ => {}
        }
        if !blank(&last_given) && last.is_none() {
            errors.set(
                "lastDay",
                text("Enter the last day as a date, or leave it empty."),
            );
        } else if let (Some(l), Some(f)) = (last, first) {
            if l < f {
                errors.set(
                    "lastDay",
                    text("The last day can't be before the first day."),
                );
            } else if l - f > MAX_SPAN_DAYS {
                errors.set(
                    "lastDay",
                    text(&format!("Ask for up to {MAX_SPAN_DAYS} days at a time.")),
                );
            }
        }
        let (mut start, mut end) = (None, None);
        if !matches!(args.get("wholeDay"), Value::Bool(true)) {
            start = to_time(&args.get("startTime"));
            end = to_time(&args.get("endTime"));
            match (&start, &end) {
                (Some(s), Some(e)) if e <= s => {
                    errors.set("times", text("The end time must be after the start time."))
                }
                (Some(_), Some(_)) => {}
                _ => errors.set(
                    "times",
                    text("Enter both times, on a 5-minute mark, or choose whole day."),
                ),
            }
        }
        // Control characters other than tab and line breaks, which a note never needs.
        let note: String = args
            .get("note")
            .as_str()
            .unwrap_or_default()
            .chars()
            .filter(|c| !matches!(c, '\u{00}'..='\u{08}' | '\u{0B}' | '\u{0C}' | '\u{0E}'..='\u{1F}' | '\u{7F}'))
            .collect();
        let note = java_trim(&note).to_string();
        if length(&note) > MAX_NOTE {
            errors.set(
                "note",
                text(&format!("Use {MAX_NOTE} characters or fewer.")),
            );
        }
        if errors.entries().next().is_some() {
            return Ok(done(answer("check", errors, Value::Null), false));
        }
        let (Some(first), Some(kind)) = (first, kind) else {
            unreachable!("checked above");
        };

        // FORM-22, FORM-24: a location that isn't there, or whose form isn't turned on, answers the same.
        let Some(center) = center.filter(|c| matches!(c.get("Form_Off__c"), Value::Bool(false)))
        else {
            return Ok(done(answer("closed", Object::new(), Value::Null), false));
        };
        let here = center.get("Id");
        let several = self.centers().len() > 1;
        let at_here =
            |door: &Self, list: &str, r: &Value| !several || door.location_of(list, r).same(&here);

        // FORM-23 (R47): refused only on facts about the dates, from the same rules as Time off's notes.
        let rooms_of = |d: &Value| {
            list(
                self.kept
                    .records
                    .get("specialDayRooms")
                    .iter()
                    .filter(|l| l.get("Special_Day__c").same(&d.get("Id")))
                    .map(|l| l.get("Room__c"))
                    .collect(),
            )
        };
        let special_days: Vec<Value> = self
            .kept
            .records
            .get("specialDays")
            .iter()
            .filter(|d| at_here(self, "specialDays", d))
            .map(|d| {
                let skipped = d
                    .get("Skipped_Dates__c")
                    .as_str()
                    .unwrap_or_default()
                    .split(|c: char| c == ',' || c == ';' || c.is_whitespace())
                    .filter(|s| !s.is_empty())
                    .map(text)
                    .collect();
                obj(Object::of(vec![
                    ("date", d.get("Date__c")),
                    ("repeatUntil", d.get("Repeat_Until__c").or_else(Value::Null)),
                    ("skippedDates", list(skipped)),
                    ("closed", Value::Bool(d.get("Closed__c").truthy())),
                    (
                        "noNewTimeOff",
                        Value::Bool(matches!(d.get("No_New_Time_Off__c"), Value::Bool(true))),
                    ),
                    ("roomIds", rooms_of(d)),
                ]))
            })
            .collect();
        let rules_center = obj(Object::of(vec![
            ("openWeekdays", weekdays(&center.get("Open_Weekdays__c"))),
            ("openTime", wall(&center.get("Open_Time__c"))),
            (
                "noticeHours",
                center.get("Notice_Needed__c").or_else(Value::Null),
            ),
            ("specialDays", list(special_days)),
        ]));
        let sick = kind == "Sick";
        let asked = record(vec![
            ("startDate", text(&day_text(first))),
            ("endDate", text(&day_text(last.unwrap_or(first)))),
            ("start", start.as_deref().map_or(Value::Null, text)),
            ("sick", Value::Bool(sick)),
        ]);
        let sent_at = match minutes_of(&here_now.time) {
            Some(m) => text(&format!("{:02}:{:02}", m / 60, m % 60)),
            None => Value::Null,
        };
        let when = record(vec![("date", text(&here_now.date)), ("time", sent_at)]);
        let checks = kvell_rules::ask(
            "requestChecks",
            &[record(vec![("center", rules_center)]), asked, when],
            self.host.order(),
        )
        .unwrap_or_else(|_| list(vec![]));
        let words = match center.get("Form_Words__c").as_str().map(java_trim) {
            Some(w) if !w.is_empty() => w.to_string(),
            _ => OFFICE.to_string(),
        };
        let refusal = checks
            .as_array()
            .unwrap_or(&[])
            .iter()
            .find(|c| c.get("refuses").truthy())
            .map(|c| match c.get("check").as_str() {
                Some("closed") => "We're closed that day.".to_string(),
                Some("noNewTimeOff") => {
                    format!("We're not taking new time-off requests for that day. {words}")
                }
                _ => format!("That's less notice than we need. {words}"),
            });
        if let Some(message) = refusal {
            return Ok(done(
                answer("refused", Object::new(), text(&message)),
                false,
            ));
        }

        // FORM-10, FORM-9: today's form requests at this location, and from this address.
        let mut from_center = 0;
        let mut from_address = 0;
        for r in self.kept.records.get("requests") {
            if !r.get("Source__c").is("Form") || !at_here(self, "requests", r) {
                continue;
            }
            let made = r
                .get("CreatedDate")
                .as_str()
                .and_then(crate::time::parse)
                .and_then(&local);
            if made.is_none_or(|m| m.date != here_now.date) {
                continue;
            }
            from_center += 1;
            if r.get("From__c").as_str().map(str::to_lowercase).as_deref() == Some(&address) {
                from_address += 1;
            }
        }
        if from_center >= PER_CENTER_PER_DAY {
            return Ok(done(answer("full", Object::new(), Value::Null), false));
        }
        if from_address >= PER_EMAIL_PER_DAY {
            return Ok(done(answer("tooMany", Object::new(), Value::Null), false));
        }

        // FORM-6: linked only to the location's one active teacher with this address; otherwise unmatched.
        let matched: Vec<Value> = self
            .kept
            .records
            .get("teachers")
            .iter()
            .filter(|t| {
                at_here(self, "teachers", t)
                    && matches!(t.get("Active__c"), Value::Bool(true))
                    && t.get("Email__c").as_str().map(str::to_lowercase).as_deref()
                        == Some(&address)
                    && to_day(&t.get("Inactive_From__c")).is_none_or(|from| from > today)
            })
            .take(2)
            .map(|t| t.get("Id"))
            .collect();
        let teacher = if matched.len() == 1 {
            matched[0].clone()
        } else {
            Value::Null
        };

        // FORM-3: one request, New, source Form, through the door as the teacher form's change.
        let mut fields = vec![
            ("Source__c", text("Form")),
            ("Status__c", text("New")),
            ("From__c", text(&address)),
            ("Kind__c", text(kind)),
            ("Start_Date__c", text(&day_text(first))),
        ];
        let optional = [
            ("End_Date__c", last.map(day_text)),
            ("Start_Time__c", start),
            ("End_Time__c", end),
            ("Text__c", (!note.is_empty()).then_some(note)),
        ];
        for (field, value) in optional {
            if let Some(v) = value {
                fields.push((field, text(&v)));
            }
        }
        if !teacher.is_null() {
            fields.push(("Teacher__c", teacher));
        }
        let step = record(vec![
            ("op", text("create")),
            ("o", text("Kvell_Request__c")),
            ("name", text("Time-off request")),
            ("fields", obj(Object::of(fields))),
        ]);
        self.tick(1000.0);
        // The form's location only for this save: an admin's next call finds the location it left.
        let before = std::mem::replace(&mut self.here, here);
        self.field_fault = None;
        let saved = self.as_by(text(FORM_BY), |door| {
            door.atomically(|door| {
                let mut made = Object::new();
                let touched = door.create(&step, &mut made)?;
                door.field_refused()?;
                door.log(
                    text("Added a request from the teacher form"),
                    text("Requests"),
                    text("Added"),
                    Value::Null,
                    list(vec![obj(touched)]),
                    Value::Null,
                    Value::Null,
                );
                Ok(Value::Bool(true))
            })
        });
        self.here = before;
        let saved = saved?;
        if saved.get("ok").is_undefined() {
            Ok(done(answer("sent", Object::new(), Value::Null), true))
        } else {
            // What the door refused (a field it doesn't take): nothing saved, said as not sent.
            Err(saved.get("message").to_text())
        }
    }
}
