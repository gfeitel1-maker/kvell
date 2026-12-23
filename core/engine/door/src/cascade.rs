//! What a removal or a change takes with it (step 4's B3), as memoryDoor and KvellDoor do: a special
//! program's days (ACT-68), a placed day's covers on the dates it no longer runs (ACT-75), and an age
//! group's room links and the programs naming it (ROOMS-47). Every cover taken off is noted in the
//! change's `taken_off`, so a later step naming one of them again is done already.

use kvell_rules::Value;
use kvell_rules::value::Object;

use crate::change::{entry, obj, without};
use crate::cover::{slashed, stand_in_key};
use crate::erase::of_erased;
use crate::{Door, Host, Step, refused};

/// The covers a change took off with a placed day (ACT-75), by id.
#[derive(Default)]
pub(crate) struct TakenOff(Vec<Value>);

impl TakenOff {
    pub(crate) fn has(&self, id: &Value) -> bool {
        self.0.iter().any(|x| x.same_zero(id))
    }
    fn add(&mut self, id: Value) {
        if !self.has(&id) {
            self.0.push(id);
        }
    }
}

/// `Date.parse` of a date's midnight UTC, in days; not a number when it can't be read.
fn day_number(date: &Value) -> f64 {
    crate::time::parse(&format!("{}T00:00:00Z", date.to_text()))
        .map_or(f64::NAN, |ms| ms / 86_400_000.0)
}

/// R27, as R23: a placed day runs on its date, and weekly until its last date, except the days taken off.
pub(crate) fn runs_on(d: &Value, day: &Value) -> bool {
    if !d.truthy() || !day.truthy() || !d.get("Date__c").truthy() {
        return false;
    }
    if let (Value::String(skipped), Some(day)) = (d.get("Skipped_Dates__c"), day.as_str())
        && skipped
            .split(|c: char| c == ',' || c == ';' || c.is_whitespace())
            .any(|s| s.trim() == day)
    {
        return false;
    }
    let first = d.get("Date__c");
    if day.same(&first) {
        return true;
    }
    let until = d.get("Repeat_Until__c");
    until.truthy()
        && day.gt(&first)
        && day.le(&until)
        && (day_number(day) - day_number(&first)) % 7.0 == 0.0
}

/// Whether a placed day repeats: it has a last date after its first, one before it runs once (HIST-35's words).
pub(crate) fn repeats_on(d: &Value) -> bool {
    let until = d.get("Repeat_Until__c");
    until.truthy() && until.gt(&d.get("Date__c"))
}

impl<H: Host> Door<H> {
    /// ACT-68: never a special program a cover staffs; its days go with it.
    pub(crate) fn program_removed(&mut self, id: &Value, label: &Value) -> Step<Vec<Object>> {
        if self
            .kept
            .records
            .get("covers")
            .iter()
            .any(|c| c.get("Program__c").same(id))
        {
            return refused(format!(
                "{} still has {}s. Remove them first, or make it inactive.",
                label.to_text(),
                self.word("cover", "cover")
            ));
        }
        let days: Vec<Value> = self
            .kept
            .records
            .get("programDays")
            .iter()
            .filter(|d| d.get("Program__c").same(id))
            .cloned()
            .collect();
        let mut out = Vec::new();
        for d in days {
            out.push(entry(
                "Kvell_Program_Day__c",
                d.get("Id"),
                "delete",
                label.clone(),
                without(&d),
                Value::Null,
            ));
            self.remove("programDays", &d.get("Id"));
        }
        Ok(out)
    }

    /// ACT-75: a placed day changed so it runs on fewer dates takes those dates' covers with it.
    pub(crate) fn program_day_changed(
        &mut self,
        step: &Value,
        seen: f64,
        made: &Object,
        taken_off: &mut TakenOff,
    ) -> Step<Vec<Object>> {
        let o = "Kvell_Program_Day__c";
        let label = crate::change::or(step.get("name"), o);
        let current = self.held(
            "programDays",
            &step.get("id"),
            &label.to_text(),
            crate::change::NOTHING,
        )?;
        self.not_since(&current, &label.to_text(), seen)?;
        let mut after = current.as_object().cloned().unwrap_or_default();
        if let Some(fields) = step.get("fields").as_object() {
            for (field, value) in fields.entries() {
                if field != "Id" {
                    after.set(field, Self::resolve(value, made)?);
                }
            }
        }
        self.covers_taken_off(&current, Some(&obj(after)), seen, &label, taken_off)
    }

    /// ACT-75, ACT-79: the covers of a placed day's program on the dates it no longer runs (`after` none:
    /// removed), and the rest of each stand-in's day one of them was part of.
    pub(crate) fn covers_taken_off(
        &mut self,
        before: &Value,
        after: Option<&Value>,
        seen: f64,
        label: &Value,
        taken_off: &mut TakenOff,
    ) -> Step<Vec<Object>> {
        let program = before.get("Program__c");
        let first = before.get("Date__c");
        if !program.truthy() || !first.truthy() {
            return Ok(Vec::new());
        }
        let still = after
            .filter(|a| a.get("Program__c").same(&program))
            .cloned()
            .unwrap_or(Value::Null);
        let last = before.get("Repeat_Until__c").or_else(first.clone());
        let repeats = repeats_on(before);
        let others: Vec<Value> = self
            .kept
            .records
            .get("programDays")
            .iter()
            .filter(|d| d.get("Program__c").same(&program) && !d.get("Id").same(&before.get("Id")))
            .cloned()
            .collect();
        let covers: Vec<Value> = self
            .kept
            .records
            .get("covers")
            .iter()
            .filter(|c| {
                c.get("Program__c").same(&program)
                    && c.get("Date__c").ge(&first)
                    && c.get("Date__c").le(&last)
            })
            .cloned()
            .collect();
        let mut out = Vec::new();
        let mut sets: Vec<String> = Vec::new();
        let gone = self.erased_ids();
        for c in covers {
            let day = c.get("Date__c");
            if !runs_on(before, &day)
                || runs_on(&still, &day)
                || others.iter().any(|d| runs_on(d, &day))
            {
                continue;
            }
            if of_erased(&c, &gone) {
                return refused(self.past_covers_erased(&program, repeats)); // HIST-35
            }
            let cover_label = format!(
                "{}'s {} in {} on {}",
                self.name_of("teachers", &c.get("Teacher__c")),
                self.word("cover", "cover"),
                label.to_text(),
                slashed(&day)
            );
            self.not_since(&c, &cover_label, seen)?;
            out.push(entry(
                "Kvell_Cover__c",
                c.get("Id"),
                "delete",
                Value::from(cover_label),
                without(&c),
                Value::Null,
            ));
            if c.get("Stands_In_For__c").truthy() {
                sets.push(stand_in_key(&c));
            }
            self.remove("covers", &c.get("Id"));
            taken_off.add(c.get("Id"));
        }
        // ACT-75, ACT-79 (D163): a stand-in's piece taken off takes the rest of that stand-in's day with it.
        let rest: Vec<Value> = self
            .kept
            .records
            .get("covers")
            .iter()
            .filter(|c| {
                c.get("Stands_In_For__c").truthy()
                    && sets.contains(&stand_in_key(c))
                    && !taken_off.has(&c.get("Id"))
            })
            .cloned()
            .collect();
        for c in rest {
            if of_erased(&c, &gone) {
                return refused(self.past_covers_erased(&program, repeats)); // HIST-35
            }
            let cover_label = format!(
                "{}'s {} in {}'s place on {}",
                self.name_of("teachers", &c.get("Teacher__c")),
                self.word("cover", "cover"),
                self.name_of("teachers", &c.get("Stands_In_For__c")),
                slashed(&c.get("Date__c"))
            );
            self.not_since(&c, &cover_label, seen)?;
            out.push(entry(
                "Kvell_Cover__c",
                c.get("Id"),
                "delete",
                Value::from(cover_label),
                without(&c),
                Value::Null,
            ));
            self.remove("covers", &c.get("Id"));
            taken_off.add(c.get("Id"));
        }
        Ok(out)
    }

    /// ROOMS-47: an age group's room links go with it and the programs naming it are cleared, each kept for Undo.
    pub(crate) fn age_group_removed(
        &mut self,
        id: &Value,
        label: &Value,
        seen: f64,
    ) -> Step<Vec<Object>> {
        let mut out = Vec::new();
        let links: Vec<Value> = self
            .kept
            .records
            .get("roomAgeGroups")
            .iter()
            .filter(|l| l.get("Age_Group__c").same(id))
            .cloned()
            .collect();
        for l in &links {
            self.not_since(l, &self.name_of("rooms", &l.get("Room__c")), seen)?;
            out.push(entry(
                "Kvell_Room_Age_Group__c",
                l.get("Id"),
                "delete",
                label.clone(),
                without(l),
                Value::Null,
            ));
        }
        let programs: Vec<Value> = self
            .kept
            .records
            .get("programs")
            .iter()
            .filter(|p| p.get("Age_Group__c").same(id))
            .cloned()
            .collect();
        for p in &programs {
            self.not_since(p, &p.get("Name").to_text(), seen)?;
            out.push(entry(
                "Kvell_Program__c",
                p.get("Id"),
                "update",
                p.get("Name"),
                obj(Object::of(vec![("Age_Group__c", id.clone())])),
                obj(Object::of(vec![("Age_Group__c", Value::Null)])),
            ));
        }
        for l in &links {
            self.remove("roomAgeGroups", &l.get("Id"));
        }
        for p in &programs {
            self.write(
                "programs",
                &p.get("Id"),
                &Object::of(vec![("Age_Group__c", Value::Null)]),
            )?;
        }
        Ok(out)
    }
}
