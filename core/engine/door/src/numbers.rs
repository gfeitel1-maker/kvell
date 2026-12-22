//! A teacher's ID number (DATA-63 to DATA-66, D235, D280), as memoryDoor makes and checks it: made as
//! the next whole number after the center's last (the highest any location keeps), never one a teacher
//! holds, compared as text ignoring letter case; checked when set; teachers with none numbered, oldest
//! first, as the door opens what it kept.

use kvell_rules::Value;
use kvell_rules::value::{Object, number, text, trim};

use crate::validation::number_in;
use crate::{Door, Host, Step, refused};

/// A teacher's ID number is `Employee_Number__c` (D230's field, renamed for people, not in the data).
pub(crate) const NUMBER: &str = "Employee_Number__c";
/// The last ID number Kvell made at a location.
pub(crate) const LAST: &str = "Last_Id_Number__c";
const NEEDS_A_NUMBER: &str = "Every teacher needs an ID number.";

/// An ID number as text, spaces at either end left out: a JSON number reads as its digits.
pub(crate) fn number_text(v: &Value) -> String {
    if v.is_nullish() {
        String::new()
    } else {
        trim(&v.to_text()).to_string()
    }
}

/// DATA-65: the same text ignoring letter case ("007" is not "7").
fn same(a: &str, b: &str) -> bool {
    a.to_lowercase() == b.to_lowercase()
}

/// A location's last number made, 0 when it has none.
fn last_of(c: &Value) -> f64 {
    number_in(&c.get(LAST)).unwrap_or(0.0)
}

impl<H: Host> Door<H> {
    /// The highest last number any location keeps, or the one this change has made.
    fn last_made(&self) -> f64 {
        self.centers()
            .iter()
            .map(last_of)
            .fold(self.made_last, f64::max)
    }

    /// The teacher, other than `except`, of any location, active or not, who holds `wanted`.
    fn holder_of(&self, wanted: &str, except: &Value) -> Option<Value> {
        self.kept
            .records
            .get("teachers")
            .iter()
            .find(|t| {
                let held = number_text(&t.get(NUMBER));
                !t.get("Id").same(except) && !held.is_empty() && same(&held, wanted)
            })
            .cloned()
    }

    /// DATA-64: the next plain whole number after the last made, skipping any a teacher holds.
    pub(crate) fn next_number(&mut self) -> String {
        let mut n = self.last_made() + 1.0;
        while self
            .holder_of(&number(n).to_text(), &Value::Undefined)
            .is_some()
        {
            n += 1.0;
        }
        self.made_last = n;
        number(n).to_text()
    }

    /// DATA-65: refused when another teacher holds `wanted`, naming them unless their location is one
    /// this admin can't open.
    pub(crate) fn not_held(&self, wanted: &str, except: &Value) -> Step<()> {
        let Some(other) = self.holder_of(wanted, except) else {
            return Ok(());
        };
        let center = self
            .centers()
            .iter()
            .find(|c| c.get("Id").same(&other.get("Center__c")));
        let who = match center {
            Some(c) if !self.opens(&self.actor, c) => "Another teacher".to_string(),
            _ => self.name_of("teachers", &other.get("Id")),
        };
        refused(format!(
            "{who} already has ID number {}.",
            number_text(&other.get(NUMBER))
        ))
    }

    /// A teacher's number set to `value` (teacher `id` holding `current`): checked, as it is kept.
    pub(crate) fn number_set(&self, value: &Value, id: &Value, current: &Value) -> Step<Value> {
        let v = number_text(value);
        if v.is_empty() {
            return refused(NEEDS_A_NUMBER);
        }
        if !same(&v, &number_text(current)) {
            self.not_held(&v, id)?;
        }
        Ok(text(&v))
    }

    /// DATA-64: the last made, kept on the location the change is at once its steps are done.
    pub(crate) fn keep_last(&mut self) -> Step<()> {
        let here = self.here.clone();
        let last = self
            .centers()
            .iter()
            .find(|c| c.get("Id").same(&here))
            .map_or(0.0, last_of);
        let made = self.made_last;
        self.made_last = 0.0;
        if made > last {
            self.write("centers", &here, &Object::of(vec![(LAST, number(made))]))?;
        }
        Ok(())
    }

    /// DATA-66: teachers with no number, numbered as the door opens what it kept: oldest first, the last
    /// kept on the first location.
    pub(crate) fn number_waiting(&mut self) {
        let mut last = self.centers().iter().map(last_of).fold(0.0, f64::max);
        let waiting: Vec<usize> = self
            .kept
            .records
            .get("teachers")
            .iter()
            .enumerate()
            .filter(|(_, t)| number_text(&t.get(NUMBER)).is_empty())
            .map(|(i, _)| i)
            .collect();
        if waiting.is_empty() {
            return;
        }
        let mut taken: std::collections::HashSet<String> = self
            .kept
            .records
            .get("teachers")
            .iter()
            .map(|t| number_text(&t.get(NUMBER)).to_lowercase())
            .collect();
        for at in waiting {
            loop {
                last += 1.0;
                if !taken.contains(&number(last).to_text()) {
                    break;
                }
            }
            taken.insert(number(last).to_text());
            let rows = self.kept.records.get_mut("teachers");
            rows[at] = rows[at].with(NUMBER, text(&number(last).to_text()));
        }
        let first = self.centers().first().cloned();
        if let Some(first) = first
            && last > last_of(&first)
        {
            let rows = self.kept.records.get_mut("centers");
            rows[0] = rows[0].with(LAST, number(last));
        }
    }
}
