//! A teacher's ID number (DATA-63 to DATA-66, D235, D280), as memoryDoor makes and checks it: made as
//! the next whole number after the center's last (kept with the door's state, apart from the location
//! records), never one a teacher holds, compared as text ignoring letter case; checked when set; teachers
//! with none numbered, oldest first, as the door opens what it kept.

use std::collections::HashSet;

use kvell_access::names::is_space;
use kvell_rules::Value;
use kvell_rules::value::{number, text};

use crate::{Door, Host, Step, refused};

/// A teacher's ID number is `Employee_Number__c` (D230's field, renamed for people, not in the data).
pub(crate) const NUMBER: &str = "Employee_Number__c";
/// DATA-64: the last number is at most 15 digits (the Salesforce field's room); one more is never made.
pub(crate) const LAST_MAX: f64 = 999_999_999_999_999.0;
const NO_MORE: &str = "Kvell can't make another ID number. Type one instead. Nothing was saved.";

/// An ID number as text, spaces at either end left out: a JSON number reads as its digits.
pub(crate) fn number_text(v: &Value) -> String {
    if v.is_nullish() {
        String::new()
    } else {
        v.to_text().trim_matches(is_space).to_string()
    }
}

/// DATA-65: the same text ignoring letter case ("007" is not "7").
pub(crate) fn same(a: &str, b: &str) -> bool {
    a.to_lowercase() == b.to_lowercase()
}

/// The last number as kept: a whole number from 0 to LAST_MAX, else 0.
pub(crate) fn last_of(v: &Value) -> f64 {
    match v {
        Value::Number(n) if n.fract() == 0.0 && (0.0..=LAST_MAX).contains(n) => *n,
        Value::String(s)
            if (1..=15).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_digit()) =>
        {
            s.parse().unwrap_or(0.0)
        }
        _ => 0.0,
    }
}

impl<H: Host> Door<H> {
    /// The center's last number, or the one this change has made.
    fn last_made(&self) -> f64 {
        self.made_last.max(self.id_last)
    }

    /// The teacher, other than `except`, of any location, active or not, who holds `wanted`.
    fn holder_of(&self, wanted: &str, except: &Value) -> Option<Value> {
        self.kept
            .records
            .get("teachers")
            .iter()
            .find(|t| {
                let held = number_text(&t.get(NUMBER));
                !t.get("Id").same(except)
                    && !held.is_empty()
                    && same(&held, wanted)
                    && !self.gives_up_number(t)
            })
            .cloned()
    }

    /// DATA-81: whether another job of this person got a new number in the change under way, which this one
    /// gets at its end: the old one is nobody's.
    fn gives_up_number(&self, t: &Value) -> bool {
        let Some((records, _)) = &self.was else {
            return false;
        };
        let held = number_text(&t.get(NUMBER));
        self.jobs_with(&t.get("Id")).iter().any(|r| {
            let job = r.get("Job");
            let mut before = records.get("teachers").iter();
            let had = before.find(|x| x.get("Id").same(&job)).cloned();
            let has = self.find("teachers", &job).unwrap_or_default();
            let has = number_text(&has.get(NUMBER));
            has != held && has != number_text(&had.unwrap_or_default().get(NUMBER))
        })
    }

    /// DATA-64: the next plain whole number after the last made, skipping any a teacher holds (and any in
    /// `reserved`: the numbers an opening file keeps), or refused when there is no room for another.
    pub(crate) fn next_number(&mut self, reserved: &HashSet<String>) -> Step<String> {
        let mut n = self.last_made() + 1.0;
        while n <= LAST_MAX
            && (self
                .holder_of(&number(n).to_text(), &Value::Undefined)
                .is_some()
                || reserved.contains(&number(n).to_text()))
        {
            n += 1.0;
        }
        if n > LAST_MAX {
            return refused(NO_MORE);
        }
        self.made_last = n;
        Ok(number(n).to_text())
    }

    /// DATA-65: refused when another teacher holds `wanted`, naming them unless their location is one
    /// this admin can't open.
    pub(crate) fn not_held(&self, wanted: &str, except: &Value) -> Step<()> {
        let Some(first) = self.holder_of(wanted, except) else {
            return Ok(());
        };
        // Of one person's jobs, the one this admin can open, so nothing says there is another.
        let other = self
            .jobs_with(&first.get("Id"))
            .iter()
            .filter_map(|r| self.find("teachers", &r.get("Job")))
            .find(|t| self.opens_record("teachers", t))
            .unwrap_or_else(|| first.clone());
        let center = self
            .centers()
            .iter()
            .find(|c| c.get("Id").same(&other.get("Center__c")));
        let who = match center {
            _ if self.access.is_some() && !self.opens_record("teachers", &other) => {
                format!("Another {}", self.word("teacher", "teacher"))
            }
            Some(c) if !self.opens(&self.actor, c) => {
                format!("Another {}", self.word("teacher", "teacher"))
            }
            _ => self.name_of("teachers", &other.get("Id")),
        };
        // `other` may not have it yet (DATA-81).
        refused(format!(
            "{who} already has ID number {}.",
            number_text(&first.get(NUMBER))
        ))
    }

    /// A teacher's number set to `value` (teacher `id` holding `current`): checked, as it is kept.
    pub(crate) fn number_set(&self, value: &Value, id: &Value, current: &Value) -> Step<Value> {
        if !self.changes_every_job(id) {
            self.number_stays(value, id, current, crate::change::NOTHING)?;
        }
        let v = number_text(value);
        if v.is_empty() {
            return refused(format!(
                "Every {} needs an ID number.",
                self.word("teacher", "teacher")
            ));
        }
        if !same(&v, &number_text(current)) {
            self.not_held(&v, id)?;
        }
        Ok(text(&v))
    }

    /// DATA-64: the last made, kept with the state once the change's steps are done: no record is written or stamped.
    pub(crate) fn keep_last(&mut self) {
        self.id_last = self.id_last.max(self.made_last);
        self.made_last = 0.0;
    }

    /// DATA-64: a file's last number (a step's `idLast`) raises the center's last; one that isn't a whole
    /// number of at most 15 digits refuses the change.
    pub(crate) fn file_last(&mut self, v: &Value) -> Step<()> {
        if v.is_undefined() {
            return Ok(());
        }
        match v {
            Value::Number(n) if n.fract() == 0.0 && (0.0..=LAST_MAX).contains(n) => {
                self.made_last = self.made_last.max(*n);
                Ok(())
            }
            _ => refused("That change couldn't be made. Nothing was saved."),
        }
    }

    /// DATA-66: teachers with no number, numbered as the door opens what it kept: oldest first, each the
    /// next after the center's last, which is kept with the state.
    pub(crate) fn number_waiting(&mut self) {
        let mut last = self.id_last;
        let waiting: Vec<usize> = self
            .kept
            .records
            .get("teachers")
            .iter()
            .enumerate()
            // DATA-67: never an erased person.
            .filter(|(_, t)| {
                number_text(&t.get(NUMBER)).is_empty() && !t.get(crate::erase::ERASED).truthy()
            })
            .map(|(i, _)| i)
            .collect();
        if waiting.is_empty() {
            return;
        }
        let mut taken: HashSet<String> = self
            .kept
            .records
            .get("teachers")
            .iter()
            .map(|t| number_text(&t.get(NUMBER)).to_lowercase())
            .collect();
        for at in waiting {
            loop {
                last += 1.0;
                if !taken.contains(&number(last).to_text()) || last >= LAST_MAX {
                    break;
                }
            }
            taken.insert(number(last).to_text());
            let rows = self.kept.records.get_mut("teachers");
            rows[at] = rows[at].with(NUMBER, text(&number(last).to_text()));
        }
        self.id_last = last.min(LAST_MAX);
    }
}
