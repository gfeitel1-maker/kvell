//! Covers through the door (step 4's B3), as memoryDoor makes them and KvellDoor does: a cover checked
//! (ACT-7, ACCESS-38), then checked against what changed since the records were read (HIST-4, HIST-16),
//! and a stand-in's covers kept whole (ACT-76 to ACT-82, R38).

use kvell_rules::Value;
use kvell_rules::value::{Object, number, text};

use crate::change::{NOTHING, entry, obj, or};
use crate::time::{civil_from_days, days_from_civil};
use crate::{Door, Host, Step, Stop, changed, refused};

/// ACT-7, ACCESS-38: the record looked up, checked for conflicts and saved is the same target.
enum CoverTarget {
    Room(Value),
    Program(Value),
}

impl CoverTarget {
    fn field(&self) -> &'static str {
        match self {
            Self::Room(_) => "Room__c",
            Self::Program(_) => "Program__c",
        }
    }

    fn id(&self) -> &Value {
        match self {
            Self::Room(id) | Self::Program(id) => id,
        }
    }
}

const WEEKDAY_NAMES: [&str; 7] = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
];
const SHORT_DAYS: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SHORT_MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
/// R36 (D163): every week or on chosen dates; a block once saved to repeat every 2, 3 or 4 weeks is read as
/// it was, a repeat the rules don't know, so it applies on no date until the admin changes it.
const REPEATS: [(&str, &str); 5] = [
    ("Every Week", "weekly"),
    ("On Chosen Dates", "dates"),
    ("Every 2 Weeks", "every2"),
    ("Every 3 Weeks", "every3"),
    ("Every 4 Weeks", "every4"),
];

/// "13:05:00.000Z" or "13:05" as minutes; none (0 when compared, as JavaScript compares null) otherwise.
pub(crate) fn minutes(v: &Value) -> Option<i64> {
    let s = v.as_str()?.as_bytes();
    let two = |i: usize| -> Option<i64> {
        let d = s.get(i..i + 2)?;
        d.iter()
            .all(u8::is_ascii_digit)
            .then(|| i64::from(d[0] - b'0') * 10 + i64::from(d[1] - b'0'))
    };
    if s.get(2) != Some(&b':') {
        return None;
    }
    Some(two(0)? * 60 + two(3)?)
}

/// As JavaScript compares `minutes(a) < minutes(b)`, a missing time read as 0.
fn at(v: &Value) -> i64 {
    minutes(v).unwrap_or(0)
}

/// "1:05 PM", or nothing for a time that isn't one.
fn clock(v: &Value) -> String {
    let Some(total) = minutes(v) else {
        return String::new();
    };
    let h = total / 60;
    format!(
        "{}:{:02} {}",
        if h % 12 == 0 { 12 } else { h % 12 },
        total % 60,
        if h < 12 { "AM" } else { "PM" }
    )
}

pub(crate) fn spoken(start: &Value, end: &Value) -> String {
    format!("{} to {}", clock(start), clock(end))
}

/// ACT-7: hours and minutes on a 24-hour clock, maybe with Salesforce's zero seconds; as a Salesforce Time.
pub(crate) fn wall_clock(v: &Value) -> Step<String> {
    let fits = v.as_str().is_some_and(|s| {
        let b = s.as_bytes();
        let hour = matches!((b.first(), b.get(1)), (Some(b'0' | b'1'), Some(c)) if c.is_ascii_digit())
            || matches!((b.first(), b.get(1)), (Some(b'2'), Some(b'0'..=b'3')));
        let minute = b.get(2) == Some(&b':')
            && matches!(b.get(3), Some(b'0'..=b'5'))
            && b.get(4).is_some_and(u8::is_ascii_digit);
        let rest = s.get(5..);
        let seconds = rest == Some("")
            || rest.and_then(|r| r.strip_prefix(":00")).is_some_and(|r| {
                let r = r.strip_suffix('Z').unwrap_or(r);
                r.is_empty()
                    || r.strip_prefix('.')
                        .is_some_and(|z| (1..=3).contains(&z.len()) && z.bytes().all(|c| c == b'0'))
            });
        hour && minute && seconds
    });
    match v {
        Value::String(s) if fits => Ok(format!("{}:00.000Z", &s[..5])),
        _ => refused(format!(
            "\"{}\" isn't a time. Use hours and minutes, like 09:30.",
            v.to_text()
        )),
    }
}

/// The parts of a date as JavaScript's `String(date).split('-').map(Number)` reads them (" 7", "0x1", "1e3"
/// and "" included); None for a part that isn't there (`undefined`).
fn date_parts(date: &Value) -> [Option<f64>; 3] {
    let s = date.to_text();
    let mut parts = s.split('-').map(|p| Value::from(p).to_number());
    [parts.next(), parts.next(), parts.next()]
}

/// The furthest an instant may be from 1970, either way, as JavaScript's dates allow (ms).
const DATE_LIMIT: f64 = 8.64e15;
const DAY_MS: f64 = 86_400_000.0;

/// Days since 1970 of noon UTC on the date, as `Date.UTC(y, m - 1, d, 12)` works it out: a year from 0 to
/// 99 is 1900 to 1999, a month or a day past the end runs on; None (JavaScript's "Invalid time value")
/// for a part that isn't a number or a date past JavaScript's range. Worked in floating point, so no part,
/// however large, overflows.
fn utc_day(date: &Value) -> Option<i64> {
    let [y, m, d] = date_parts(date).map(|p| p.unwrap_or(f64::NAN));
    if !(y.is_finite() && m.is_finite() && d.is_finite()) {
        return None;
    }
    // As Date.UTC(y, m - 1, d): the month is cut to whole after the 1 is taken off.
    let (y, month, d) = (y.trunc(), (m - 1.0).trunc(), d.trunc());
    let y = if (0.0..=99.0).contains(&y) {
        1900.0 + y
    } else {
        y
    };
    let year = y + (month / 12.0).floor();
    // Past ±400,000 years the month's first day is far beyond the range already (about ±275,000 years).
    if year.abs() > 400_000.0 {
        return None;
    }
    let first = days_from_civil(year as i64, month.rem_euclid(12.0) as i64 + 1, 1) as f64;
    let at = (first + d - 1.0) * DAY_MS + DAY_MS / 2.0;
    (at.abs() <= DATE_LIMIT).then(|| (at / DAY_MS).floor() as i64)
}

/// "Tue, Dec 8": a date's day, as Intl writes noon UTC on it; a date that can't be read is a fault, as
/// JavaScript throws ("Invalid time value").
pub(crate) fn day_words_of(date: &Value) -> Step<String> {
    let Some(days) = utc_day(date) else {
        return Err(Stop::Fault("Invalid time value".into()));
    };
    let (_, month, day) = civil_from_days(days);
    Ok(format!(
        "{}, {} {day}",
        SHORT_DAYS[(days + 4).rem_euclid(7) as usize],
        SHORT_MONTHS[month as usize - 1]
    ))
}

/// "12/8/2026": a date as `${m}/${d}/${y}` writes it from its parts.
pub(crate) fn slashed(date: &Value) -> String {
    let n = |x: Option<f64>| x.map_or("undefined".into(), |x| number(x).to_text());
    let [y, m, d] = date_parts(date);
    format!("{}/{}/{}", n(m), n(d), n(y))
}

/// A usual block as Salesforce holds it, in the rules' words, as memoryDoor's ruleBlock reads it.
fn rule_block(b: &Value) -> Value {
    let weekday = match b
        .get("Weekday__c")
        .as_str()
        .and_then(|w| WEEKDAY_NAMES.iter().position(|x| *x == w))
    {
        Some(0) => number(7.0),
        Some(i) => number(i as f64),
        None => b.get("Weekday__c"),
    };
    let named = b.get("Repeats__c");
    let repeats = match named
        .as_str()
        .and_then(|r| REPEATS.iter().find(|(k, _)| *k == r))
    {
        Some((_, v)) => text(v),
        None => named.or_else(text("weekly")),
    };
    obj(Object::of(vec![
        ("weekday", weekday),
        ("effectiveFrom", b.get("Effective_From__c")),
        ("effectiveUntil", b.get("Effective_Until__c")),
        ("repeats", repeats),
        ("dates", b.get("Dates__c").or_else(text(""))),
        ("weeks", b.get("Weeks__c").or_else(text(""))),
    ]))
}

/// R45: a center as Salesforce holds it, in the rules' words, for the weeks of its cycle (memoryDoor's ruleCenter).
fn rule_center(c: &Value) -> Value {
    obj(Object::of(vec![
        ("cycleWeeks", c.get("Cycle_Weeks__c")),
        ("weekMarks", c.get("Week_Marks__c").or_else(text(""))),
    ]))
}

/// The key of one stand-in's day: who, in whose place, on what date.
pub(crate) fn stand_in_key(c: &Value) -> String {
    format!(
        "{}:{}:{}",
        c.get("Teacher__c").to_text(),
        c.get("Stands_In_For__c").to_text(),
        c.get("Date__c").to_text()
    )
}

impl<H: Host> Door<H> {
    /// A record's name, or "(no name)".
    pub(crate) fn name_of(&self, list: &str, id: &Value) -> String {
        match self.find(list, id).map(|r| r.get("Name")) {
            Some(Value::String(s)) if !kvell_rules::value::trim(&s).is_empty() => {
                kvell_rules::value::trim(&s).to_string()
            }
            _ => "(no name)".into(),
        }
    }

    /// ACT-7: said of a teacher a cover names who is no longer there.
    fn teacher_gone(&self) -> String {
        format!(
            "That {} is no longer available.",
            self.word("teacher", "teacher")
        )
    }

    /// R1, R36: whether a usual block repeats onto a date, as the coverage rules' blockAppliesOn answers;
    /// R45: in the weeks of its teacher's center's cycle.
    fn block_applies_on(&self, b: &Value, date: &Value) -> bool {
        let center = self
            .find("teachers", &b.get("Teacher__c"))
            .and_then(|t| self.find("centers", &t.get("Center__c")))
            .or_else(|| self.find("centers", &self.here))
            .map_or(Value::Null, |c| rule_center(&c));
        matches!(
            kvell_rules::ask(
                "blockAppliesOn",
                &[rule_block(b), date.clone(), center],
                self.host.order()
            ),
            Ok(Value::Bool(true))
        )
    }

    fn since(&self, r: &Value, seen: f64) -> bool {
        self.modified(r).gt(&number(seen))
    }

    /// ACT-7, ACCESS-38, HIST-4, HIST-16: a cover checked, then checked against what changed since.
    pub(crate) fn cover(&mut self, step: &Value, seen: f64, made: &mut Object) -> Step<Object> {
        let teacher_id = step.get("teacherId");
        let room_id = step.get("roomId");
        let program_id = step.get("programId");
        let date = step.get("date");
        if !teacher_id.truthy() {
            return refused(format!("Choose {}.", self.a_word("teacher", "teacher")));
        }
        let target = match (!room_id.is_nullish(), !program_id.is_nullish()) {
            (true, false) if room_id.truthy() => CoverTarget::Room(room_id),
            (false, true) if program_id.truthy() => CoverTarget::Program(program_id),
            (true, true) => {
                return refused(format!(
                    "Choose {} or {}, not both.",
                    self.a_word("room", "room"),
                    self.a_word("program", "special program")
                ));
            }
            _ => return refused(format!("Choose {}.", self.a_word("room", "room"))),
        };
        if !date.as_str().is_some_and(crate::fields::is_date) {
            return refused("Choose a date.");
        }
        if !step.get("start").truthy() {
            return refused("Choose a start time.");
        }
        if !step.get("end").truthy() {
            return refused("Choose an end time.");
        }
        let start = text(&wall_clock(&step.get("start"))?);
        let end = text(&wall_clock(&step.get("end"))?);
        let Some(teacher) = self.find("teachers", &teacher_id) else {
            return refused(self.teacher_gone());
        };
        let teacher_name = teacher.get("Name").to_text();
        // ACT-76 (D163): a stand-in names the absent teacher whose place they take: someone still there, and not themselves.
        let stands_in_for = step.get("standsInFor").or_else(Value::Null);
        if stands_in_for.truthy() && stands_in_for.same(&teacher_id) {
            return refused(format!(
                "Choose someone other than {teacher_name} to put in their place."
            ));
        }
        if stands_in_for.truthy() && self.find("teachers", &stands_in_for).is_none() {
            return refused(self.teacher_gone());
        }
        if stands_in_for.truthy() {
            self.stand_in_still_absent(&stands_in_for, &date, seen, &step.get("standInBlocks"))?;
        }
        // ACT-82 (D175): nobody is put in their place for a time someone already stands in for them.
        if stands_in_for.truthy()
            && let Some(held) = self.stand_in_held(&stands_in_for, &date, &start, &end)
        {
            return refused(format!(
                "{} is already in {}'s place on {}, {}, so nobody else can be put in for that time. {NOTHING}",
                self.name_of("teachers", &held.get("Teacher__c")),
                self.name_of("teachers", &stands_in_for),
                day_words_of(&date)?,
                spoken(&held.get("Start_Time__c"), &held.get("End_Time__c"))
            ));
        }
        let (list, key, fallback) = match &target {
            CoverTarget::Room(_) => ("rooms", "room", "room"),
            CoverTarget::Program(_) => ("programs", "program", "special program"),
        };
        let Some(place) = self.find(list, target.id()) else {
            let what = self.word(key, fallback);
            return refused(format!("That {what} is no longer available."));
        };
        let place_name = place.get("Name").to_text();
        if self.since(&place, seen) {
            return changed(self.changed_text(&place, &place_name, NOTHING));
        }
        if let CoverTarget::Program(id) = &target {
            self.program_days_unchanged(id, &place_name, seen)?;
        }
        let overlaps = |s: &Value, e: &Value| at(s) < at(&end) && at(e) > at(&start);
        for other in self.kept.records.get("covers") {
            if !other.get("Date__c").same(&date)
                || !overlaps(&other.get("Start_Time__c"), &other.get("End_Time__c"))
                || !self.since(other, seen)
            {
                continue;
            }
            let same_teacher = other.get("Teacher__c").same(&teacher_id);
            if !same_teacher && !other.get(target.field()).same(target.id()) {
                continue;
            }
            let other_place = if other.get("Program__c").truthy() {
                self.name_of("programs", &other.get("Program__c"))
            } else {
                self.name_of("rooms", &other.get("Room__c"))
            };
            let times = spoken(&other.get("Start_Time__c"), &other.get("End_Time__c"));
            let added = format!(
                "{} added it {}. {NOTHING}",
                self.who(other),
                self.when(&self.modified(other))
            );
            if same_teacher {
                return changed(format!(
                    "{teacher_name} is already {} {other_place}, {times}. {added}",
                    self.word("covering", "covering")
                ));
            }
            return changed(format!(
                "{} is now in {place_name}, {times}. {added}",
                self.name_of("teachers", &other.get("Teacher__c"))
            ));
        }
        // R36, R37: a block that repeats onto the date; availability places nobody.
        for b in self.kept.records.get("usualBlocks") {
            if !b.get("Teacher__c").same(&teacher_id)
                || b.get("Kind__c").is("Available")
                || !self.block_applies_on(b, &date)
                || !overlaps(&b.get("Start_Time__c"), &b.get("End_Time__c"))
                || !self.since(b, seen)
            {
                continue;
            }
            let kind = b.get("Kind__c");
            let where_ = if kind.is("Room") && b.get("Room__c").truthy() {
                format!("in {}", self.name_of("rooms", &b.get("Room__c")))
            } else if kind.is("Break") {
                format!("on {}", self.word("break", "break"))
            } else if kind.is("Planning") {
                format!("on {}", self.word("planning", "planning time"))
            } else {
                "on shift".into()
            };
            return changed(format!(
                "{} changed {teacher_name}'s {} {}. {teacher_name} is now {where_} at that time. {NOTHING}",
                self.who(b),
                self.word("usualSchedule", "usual schedule"),
                self.when(&self.modified(b))
            ));
        }
        for a in self.kept.records.get("absences") {
            if !a.get("Teacher__c").same(&teacher_id)
                || !a.get("Date__c").same(&date)
                || !self.since(a, seen)
            {
                continue;
            }
            let (from, to) = (a.get("Start_Time__c"), a.get("End_Time__c"));
            // R39 (D174): an absence with one time counts as the shift it falls in, which only the rules work
            // out; the screen read before it was recorded, so it is said as a change, never as that time.
            if from.truthy() != to.truthy() {
                return changed(format!(
                    "{} changed when {teacher_name} is {} on {} {} since you opened it. {NOTHING}",
                    self.who(a),
                    self.word("absent", "absent"),
                    day_words_of(&date)?,
                    self.when(&self.modified(a))
                ));
            }
            if from.truthy() && !overlaps(&from, &to) {
                continue;
            }
            // Never the reason (D25).
            return changed(format!(
                "{teacher_name} is now {} at that time. {} recorded it {}. {NOTHING}",
                self.word("absent", "absent"),
                self.who(a),
                self.when(&self.modified(a))
            ));
        }
        let mut fields = Object::of(vec![("Teacher__c", teacher_id)]);
        fields.set(target.field(), target.id().clone());
        fields.set("Date__c", date);
        fields.set("Start_Time__c", start.clone());
        fields.set("End_Time__c", end.clone());
        if stands_in_for.truthy() {
            fields.set("Stands_In_For__c", stands_in_for);
        }
        let id = self.insert("Kvell_Cover__c", "covers", &fields)?;
        let r = step.get("ref");
        made.set(
            &if r.is_nullish() {
                "cover".into()
            } else {
                r.to_text()
            },
            id.clone(),
        );
        let name = or(
            step.get("name"),
            &format!("{teacher_name} in {place_name}, {}", spoken(&start, &end)),
        );
        Ok(entry(
            "Kvell_Cover__c",
            id,
            "create",
            name,
            Value::Null,
            obj(fields),
        ))
    }

    /// ACT-82 (D175): a cover standing in for the absent teacher that day, overlapping the time given.
    fn stand_in_held(
        &self,
        absent: &Value,
        date: &Value,
        start: &Value,
        end: &Value,
    ) -> Option<Value> {
        self.kept
            .records
            .get("covers")
            .iter()
            .find(|c| {
                c.get("Stands_In_For__c").same(absent)
                    && c.get("Date__c").same(date)
                    && at(&c.get("Start_Time__c")) < at(end)
                    && at(&c.get("End_Time__c")) > at(start)
            })
            .cloned()
    }

    /// ACT-79 (D163): a stand-in's covers come off together: a change removing some of one person's covers
    /// in an absent teacher's place that day, but not all, is refused with where to take them out.
    pub(crate) fn stand_ins_kept_whole(&self, steps: &[Value]) -> Step<()> {
        let going: Vec<Value> = steps
            .iter()
            .filter(|s| s.get("op").is("delete") && s.get("o").is("Kvell_Cover__c"))
            .map(|s| s.get("id"))
            .collect();
        let goes = |c: &Value| going.iter().any(|id| id.same_zero(&c.get("Id")));
        let covers = self.kept.records.get("covers");
        let sets: Vec<String> = covers
            .iter()
            .filter(|c| goes(c) && c.get("Stands_In_For__c").truthy())
            .map(stand_in_key)
            .collect();
        let Some(rest) = covers.iter().find(|c| {
            !goes(c) && c.get("Stands_In_For__c").truthy() && sets.contains(&stand_in_key(c))
        }) else {
            return Ok(());
        };
        let absent = self.name_of("teachers", &rest.get("Stands_In_For__c"));
        let name = self.name_of("teachers", &rest.get("Teacher__c"));
        refused(format!(
            "{name} is in {absent}'s place on {}, so their {}s that day come off together. To take them out, choose \"Take {name} out of {absent}'s place\" in Coverage or in {name}'s week. {NOTHING}",
            day_words_of(&rest.get("Date__c"))?,
            self.word("cover", "cover")
        ))
    }

    /// ACT-78 (D163): the teacher a stand-in takes the place of is still absent the whole day, and
    /// neither their absences that day nor their usual schedule for it changed since the screen read them.
    fn stand_in_still_absent(
        &self,
        absent: &Value,
        date: &Value,
        seen: f64,
        blocks_used: &Value,
    ) -> Step<()> {
        let absent_name = self.name_of("teachers", absent);
        let day = day_words_of(date)?;
        let theirs: Vec<&Value> = self
            .kept
            .records
            .get("absences")
            .iter()
            .filter(|a| a.get("Teacher__c").same(absent) && a.get("Date__c").same(date))
            .collect();
        if let Some(since) = theirs.iter().find(|a| self.since(a, seen)) {
            return changed(format!(
                "{} changed when {absent_name} is {} on {day} {} since you opened it. Nobody was put in their place. {NOTHING}",
                self.who(since),
                self.word("absent", "absent"),
                self.when(&self.modified(since))
            ));
        }
        if !theirs
            .iter()
            .any(|a| !a.get("Start_Time__c").truthy() && !a.get("End_Time__c").truthy())
        {
            return refused(format!(
                "{absent_name} isn't {} the whole day on {day} any more, so nobody can be put in their place. {NOTHING}",
                self.word("absent", "absent")
            ));
        }
        // A block the screen worked their day out from that is no longer there for that day (removed since).
        let blocks: Vec<&Value> = self
            .kept
            .records
            .get("usualBlocks")
            .iter()
            .filter(|b| b.get("Teacher__c").same(absent) && self.block_applies_on(b, date))
            .collect();
        if let Some(used) = blocks_used.as_array()
            && used
                .iter()
                .any(|id| !blocks.iter().any(|b| b.get("Id").same_zero(id)))
        {
            return changed(format!(
                "Part of {absent_name}'s {} for {day} was removed or moved since you opened it. Nobody was put in their place. {NOTHING}",
                self.word("usualSchedule", "usual schedule")
            ));
        }
        if let Some(block) = blocks.iter().find(|b| self.since(b, seen)) {
            return changed(format!(
                "{} changed {absent_name}'s {} {} since you opened it. Nobody was put in their place. {NOTHING}",
                self.who(block),
                self.word("usualSchedule", "usual schedule"),
                self.when(&self.modified(block))
            ));
        }
        Ok(())
    }

    /// ACT-78, ACT-82 (D163, D175): Undo puts a stand-in back only while the teacher whose place they
    /// took is still absent the whole day, and only for a time nobody else stands in for them since.
    pub(crate) fn stand_in_back(&self, fields: &Object) -> Step<()> {
        let absent = fields.get("Stands_In_For__c").cloned().unwrap_or_default();
        if !absent.truthy() {
            return Ok(());
        }
        let field = |k: &str| fields.get(k).cloned().unwrap_or_default();
        let name = self.name_of("teachers", &field("Teacher__c"));
        let absent_name = self.name_of("teachers", &absent);
        let date = field("Date__c");
        let day = day_words_of(&date)?;
        let whole = self.kept.records.get("absences").iter().any(|a| {
            a.get("Teacher__c").same(&absent)
                && a.get("Date__c").same(&date)
                && !a.get("Start_Time__c").truthy()
                && !a.get("End_Time__c").truthy()
        });
        if !whole {
            return refused(format!(
                "{absent_name} isn't {} the whole day on {day} any more, so {name} can't be put back in their place. Nothing was undone.",
                self.word("absent", "absent")
            ));
        }
        if let Some(held) = self.stand_in_held(
            &absent,
            &date,
            &field("Start_Time__c"),
            &field("End_Time__c"),
        ) {
            let times = spoken(&held.get("Start_Time__c"), &held.get("End_Time__c"));
            if held.get("Teacher__c").same(&field("Teacher__c")) {
                return refused(format!(
                    "{name} is already back in {absent_name}'s place on {day}, {times}. Nothing was undone."
                ));
            }
            return refused(format!(
                "{} is in {absent_name}'s place on {day}, {times} now, so {name} can't be put back in for that time. Nothing was undone.",
                self.name_of("teachers", &held.get("Teacher__c"))
            ));
        }
        Ok(())
    }

    /// HIST-16: any day the program is placed on, placed, changed or removed since the records were read.
    fn program_days_unchanged(&self, program: &Value, program_name: &str, seen: f64) -> Step<()> {
        let said = |by: String, at: &Value| {
            format!(
                "{by} changed the days {program_name} is placed on {} since you opened it. {NOTHING}",
                self.when(at)
            )
        };
        let days: Vec<&Value> = self
            .kept
            .records
            .get("programDays")
            .iter()
            .filter(|d| d.get("Program__c").same(program))
            .collect();
        for d in &days {
            if self.since(d, seen) {
                return changed(said(self.who(d), &self.modified(d)));
            }
        }
        for e in self.history.iter() {
            let at = crate::time::parse(&e.get("at").to_text()).unwrap_or(f64::NAN);
            if at <= seen || !e.get("area").is("Setup") {
                continue;
            }
            let ours = e.get("records").as_array().unwrap_or(&[]).iter().any(|r| {
                r.get("o").is("Kvell_Program_Day__c")
                    && (days.iter().any(|d| d.get("Id").same_zero(&r.get("id")))
                        || r.get("before").get("Program__c").same(program)
                        || r.get("after").get("Program__c").same(program))
            });
            if ours {
                let by = e.get("byId");
                let who = if by.same(&self.actor) {
                    "You".to_string()
                } else {
                    match self.user(&by) {
                        v if v.is_nullish() => "Someone".into(),
                        v => v.to_text(),
                    }
                };
                return changed(said(who, &number(at)));
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kvell_rules::value::text;

    fn words(date: &str) -> Result<String, String> {
        day_words_of(&text(date)).map_err(|e| match e {
            Stop::Fault(why) => why,
            _ => "not a fault".into(),
        })
    }

    // ACT-82 HIST-4: a date's words as memoryDoor's dayWordsOf gives them, for any date an admin's screen sends.
    #[test]
    fn a_dates_words_are_javascripts_and_a_date_past_its_range_is_invalid() {
        let invalid = Err("Invalid time value".to_string());
        assert_eq!(words("2026-12-08"), Ok("Tue, Dec 8".into()));
        assert_eq!(words("2026-13-01"), Ok("Fri, Jan 1".into()));
        assert_eq!(words("2026-12-32"), Ok("Fri, Jan 1".into()));
        assert_eq!(words("2026-0x1-07"), Ok("Wed, Jan 7".into()));
        assert_eq!(words("2026-0.5-07"), Ok("Wed, Jan 7".into()));
        assert_eq!(words("2026-1.5-07"), Ok("Wed, Jan 7".into()));
        assert_eq!(words("2026-12-7.9"), Ok("Mon, Dec 7".into()));
        assert_eq!(words("0.5-12-07"), Ok("Fri, Dec 7".into()));
        assert_eq!(words("-0.5-12-07"), Ok("Fri, Jan 12".into()));
        assert_eq!(words(" 2026 - 12 - 08 "), Ok("Tue, Dec 8".into()));
        // Date.UTC reads years 0 to 99 as 1900 to 1999: "0026" is 1926, and "-2026-12-07" is year 0 (1900), month 2026.
        assert_eq!(words("0026-12-07"), Ok("Tue, Dec 7".into()));
        assert_eq!(words("-2026-12-07"), Ok("Fri, Oct 12".into()));
        assert_eq!(words("1e300-01-01"), invalid);
        assert_eq!(words("2026-1e300-01"), invalid);
        assert_eq!(words("2026-01-1e300"), invalid);
        // "--" leaves an empty part, which is 0: the day before the first.
        assert_eq!(words("2026-01--1e300"), Ok("Wed, Dec 31".into()));
        assert_eq!(words("99999999999-01-01"), invalid);
        assert_eq!(words("275760-09-14"), invalid);
        assert_eq!(words("275760-09-13"), invalid);
        assert_eq!(words("-271821-04-20"), Ok("Sat, Sep 4".into()));
        assert_eq!(words("-271821-04-19-x"), Ok("Sat, Sep 4".into()));
        assert_eq!(words("2026-01-1e8"), invalid);
        assert_eq!(words("275760-09-12"), Ok("Fri, Sep 12".into()));
        assert_eq!(words("2026-12"), invalid);
        assert_eq!(words("2026-ab-01"), invalid);
        assert_eq!(slashed(&text("2026-0x1-07")), "1/7/2026");
        assert_eq!(slashed(&text("1e300-01-01")), "1/1/1e+300");
        assert_eq!(slashed(&text("2026-12")), "12/undefined/2026");
    }
}
