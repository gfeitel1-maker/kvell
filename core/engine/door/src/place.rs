//! Locations (D119, D126): which a person may open (ACCESS-43), where a change happens (HIST-22), that
//! everything it touches belongs there (HIST-21), and `load`, which reads one of them (HIST-3, DATA-39,
//! DATA-43). As memoryDoor's, in its words.

use std::cmp::Ordering;
use std::collections::HashSet;

use kvell_rules::Value;
use kvell_rules::value::{Object, list, record, text};

use crate::kept::LISTS;
use crate::moving::is_line_of_move;
use crate::{Door, Host, Step, refused, time};

/// The lists whose records say their location themselves; every other hangs off a teacher, a room or a
/// special day (docs/data.md).
pub const OWN: [&str; 9] = [
    "ageGroups",
    "rooms",
    "teachers",
    "specialDays",
    "programs",
    "programDays",
    "messageTemplates",
    "calendarEvents",
    "requests",
];
/// Where a step names one record (HIST-21): its own id, the records a cover or links step names, and the
/// lookups in its fields.
const NAMES_ONE: [&str; 15] = [
    "id",
    "teacherId",
    "roomId",
    "programId",
    "standsInFor",
    "parent",
    "Center__c",
    "Teacher__c",
    "Room__c",
    "Program__c",
    "Age_Group__c",
    "Special_Day__c",
    "Stands_In_For__c",
    "Request__c",
    "Replaces__c",
];
const NAMES_MANY: [&str; 2] = ["wanted", "standInBlocks"];
/// Lists read only in the dates asked for (covers: also a new year's month, DATA-43).
const DATED: [&str; 4] = ["absences", "covers", "overrides", "dayChanges"];
/// DATA-43: a new school year's covers are read from its first day to this many days after.
pub(crate) const FIRST_DAY_COVERS: i64 = 31;

pub fn names_one(key: &str) -> bool {
    NAMES_ONE.contains(&key)
}

/// Where a step names several records, each as an `id`.
pub fn names_many(key: &str) -> bool {
    NAMES_MANY.contains(&key)
}

pub(crate) const NONE: &str =
    "You don't have access to Kvell. Please ask whoever manages it at your center.";

impl<H: Host> Door<H> {
    pub(crate) fn centers(&self) -> &[Value] {
        self.kept.records.get("centers")
    }

    /// ACCESS-43: whether `person` opens a location.
    pub(crate) fn opens(&self, person: &Value, c: &Value) -> bool {
        if self.access.is_some() {
            return self.opens_part(person, &c.get("Id"));
        }
        self.opens_today(person, c)
    }

    /// By the rules that decide it until a center is moved over.
    pub(crate) fn opens_today(&self, person: &Value, c: &Value) -> bool {
        !c.get("Only_People_Chosen__c").truthy()
            || self.overseers.iter().any(|o| o.same_zero(person))
            || c.get("OwnerId").same(person)
            || self.kept.chosen.has(&text(&format!(
                "{} {}",
                c.get("Id").to_text(),
                person.to_text()
            )))
    }

    /// The locations the admin asking opens.
    pub(crate) fn open(&self) -> Vec<Value> {
        self.centers()
            .iter()
            .filter(|c| self.opens(&self.actor, c))
            .cloned()
            .collect()
    }

    pub(crate) fn gone(&self) -> String {
        format!(
            "That {} isn't available. Please reload the page.",
            self.word("location", "location")
        )
    }

    /// The locations the admin opens, by name.
    fn by_name(&self) -> Vec<Value> {
        let mut all = self.open();
        let order = self.host.order();
        all.sort_by(|a, b| {
            let name = |c: &Value| c.get("Name").or_else(text("")).to_text();
            order.text(&name(a), &name(b)).then_with(|| {
                let (x, y) = (a.get("Id"), b.get("Id"));
                if x.lt(&y) {
                    Ordering::Less
                } else if x.same(&y) {
                    Ordering::Equal
                } else {
                    Ordering::Greater
                }
            })
        });
        all
    }

    /// The location a record of `list` belongs to; missing when it doesn't say.
    pub(crate) fn location_of(&self, list: &str, r: &Value) -> Value {
        if list == "centers" {
            return r.get("Id");
        }
        if OWN.contains(&list) {
            return r.get("Center__c");
        }
        let (parents, id) = if r.get("Special_Day__c").truthy() {
            ("specialDays", r.get("Special_Day__c"))
        } else if r.get("Teacher__c").truthy() {
            ("teachers", r.get("Teacher__c"))
        } else {
            ("rooms", r.get("Room__c"))
        };
        self.kept
            .records
            .get(parents)
            .iter()
            .find(|x| x.get("Id").same(&id))
            .map(|x| x.get("Center__c"))
            .unwrap_or_default()
    }

    /// HIST-22: the change happens at the location it names, or the only one the admin opens.
    pub(crate) fn arrive(&mut self, named: &Value, nothing: &str) -> Step<()> {
        let all = self.open();
        let found = if named.truthy() {
            all.iter().find(|c| c.get("Id").same(named)).cloned()
        } else if all.len() == 1 {
            Some(all[0].clone())
        } else {
            None
        };
        let any = !self.centers().is_empty();
        match found {
            Some(c) => {
                self.here = c.get("Id");
                Ok(())
            }
            None if named.truthy() => refused(format!("{} {nothing}", self.gone())),
            None if all.is_empty() && (any || self.is_no_user()) => {
                refused(format!("{NONE} {nothing}"))
            }
            None if !any => refused(format!(
                "Please set up your center first, in Setup. {nothing}"
            )),
            None => refused(format!(
                "That didn't go through. Please reload the page and try again. {nothing}"
            )),
        }
    }

    /// ACCESS-47, HIST-22: a location is begun from one that can be opened, or when there is none at all.
    pub(crate) fn may_begin(&self, named: &Value) -> Step<()> {
        if !self.may_add_location() {
            return refused(format!("{NONE} Nothing was saved."));
        }
        let all = self.open();
        let fine = if named.truthy() {
            all.iter().any(|c| c.get("Id").same(named))
        } else {
            self.centers().is_empty()
        };
        if fine {
            return Ok(());
        }
        refused(if all.is_empty() && !self.centers().is_empty() {
            format!("{NONE} Nothing was saved.")
        } else {
            "That didn't go through. Please reload the page and try again. Nothing was saved."
                .to_string()
        })
    }

    /// HIST-21: every record `named` touches or points at (any text anywhere in it) belongs here, or was
    /// here when it was removed. One named where a record is that is nowhere is refused in the same words,
    /// so nothing is given away. A ref to what the change itself makes ('@...') is not a record yet.
    pub(crate) fn stay(&self, named: &Value, nothing: &str) -> Step<()> {
        if self.centers().is_empty() {
            return Ok(());
        }
        let several = self.centers().len() > 1; // with one, every record is its
        let elsewhere = || {
            refused(format!(
                "That belongs to another {}. {nothing}",
                self.word("location", "location")
            ))
        };
        let mut said = HashSet::new();
        let mut naming = Vec::new();
        gather(named, None, &mut said, &mut naming);
        let mut known = HashSet::new();
        for (_, list) in LISTS {
            for r in self.kept.records.get(list) {
                let Value::String(id) = r.get("Id") else {
                    continue;
                };
                if !said.contains(&*id) {
                    continue;
                }
                if several && !self.location_of(list, r).same(&self.here) {
                    return elsewhere();
                }
                known.insert(id.to_string());
            }
        }
        for (id, at) in self.kept.removed.iter() {
            let Value::String(id) = id else { continue };
            if !said.contains(&**id) || known.contains(&**id) {
                continue;
            }
            if several && !at.same(&self.here) {
                return elsewhere();
            }
            known.insert(id.to_string());
        }
        if naming.iter().any(|id| !known.contains(id)) {
            return elsewhere();
        }
        Ok(())
    }

    /// Whether a record of `object` says its own location, which it must with several.
    pub(crate) fn owns_field(&self, list: &str) -> bool {
        OWN.contains(&list) && self.centers().len() > 1
    }

    /// What was done at a location: its history, but the line a move to People and access left there, which
    /// touched no record.
    fn done_at<'a>(
        &'a self,
        location: &'a Value,
    ) -> impl Iterator<Item = &'a crate::history::Entry> + 'a {
        self.history
            .iter()
            .filter(move |e| e.get("location").same(location) && !is_line_of_move(e))
    }

    /// As KvellDoor.onlyFrom: nothing done at this location but this admin opening this file.
    pub(crate) fn only_from(&self, location: &Value, group: &Value) -> bool {
        let mut there = self.done_at(location).peekable();
        there.peek().is_some()
            && there.all(|e| e.get("group").same(group) && e.get("byId").same(&self.actor))
    }

    /// FILE-10, as KvellDoor.untouchedFromFile: a location only ever opened from one Kvell file.
    pub(crate) fn untouched_from_file(&self, location: &Value) -> bool {
        let Some(last) = self.done_at(location).last() else {
            return false;
        };
        let group = last.get("group");
        if !group.as_str().is_some_and(|g| g.starts_with("file:"))
            || !self.only_from(location, &group)
        {
            return false;
        }
        // DATA-73: joining someone there counts as a change, which its history may not show.
        if self.has_joined_at(location) {
            return false;
        }
        let from_file: Vec<Value> = self
            .done_at(location)
            .flat_map(|e| e.get("records").as_array().unwrap_or(&[]).to_vec())
            .map(|r| r.get("id"))
            .collect();
        // Here nothing but a request comes in any other way than this door.
        self.kept.records.get("requests").iter().all(|r| {
            !r.get("Center__c").same(location)
                || from_file.iter().any(|id| id.same_zero(&r.get("Id")))
        })
    }

    /// HIST-3, as KvellController.loadCenter answers: Salesforce's time first, then the records of one
    /// location (the one asked for, else the first by name, DATA-39); absences, covers and marked-fine
    /// rooms only in the dates asked for, when given, and covers in the month from `first_day`, a new
    /// school year's first day (DATA-43).
    pub fn load(
        &mut self,
        from: &Value,
        to: &Value,
        location: &Value,
        first_day: &Value,
        by: Option<&Value>,
    ) -> Result<Value, String> {
        let by = self.asking(by)?;
        self.as_by(by.clone(), |door| {
            door.tick(0.0);
            let at = door.now()?;
            let mut locations: Vec<Object> = door
                .by_name()
                .iter()
                .map(|c| {
                    Object::of(vec![
                        ("id", c.get("Id")),
                        ("name", c.get("Name")),
                        (
                            "limited",
                            Value::Bool(c.get("Only_People_Chosen__c").truthy()),
                        ),
                        ("removable", Value::Bool(false)),
                    ])
                })
                .collect();
            let id = |l: &Object| l.get("id").cloned().unwrap_or_default();
            let mine = locations
                .iter()
                .find(|l| id(l).same(location))
                .or(locations.first())
                .map(id)
                .filter(|v| !v.is_nullish())
                .unwrap_or(Value::Null);
            let several = locations.len() > 1;
            for l in &mut locations {
                let removable = id(l).same(&mine) && several && door.untouched_from_file(&mine);
                l.set("removable", Value::Bool(removable));
            }
            let first_day_end = || -> Result<Value, String> {
                time::plus_days(&first_day.to_text(), FIRST_DAY_COVERS)
                    .map(|d| text(&d))
                    .ok_or_else(|| "Invalid time value".to_string())
            };
            // In a center moved over, someone who opens none is given nothing, with one location too.
            let nothing = door.access.is_some() && mine.is_null();
            let mut out = Object::new();
            for name in door.kept.records.names() {
                let mut rows = Vec::new();
                for r in door.kept.records.get(&name) {
                    if nothing
                        || door.centers().len() > 1 && !door.location_of(&name, r).same(&mine)
                    {
                        continue;
                    }
                    if from.truthy() && to.truthy() && DATED.contains(&name.as_str()) {
                        let d = r.get("Date__c");
                        let in_range = d.ge(from) && d.le(to);
                        // The month is asked only of a record out of range, as memoryDoor asks it
                        // (so a first day that can't be read stops only a load that needs it).
                        let in_month = !in_range
                            && name == "covers"
                            && first_day.truthy()
                            && d.ge(first_day)
                            && d.le(&first_day_end()?);
                        if !in_range && !in_month {
                            continue;
                        }
                    }
                    rows.push(r.clone());
                }
                out.set(&name, list(rows));
            }
            let none_to_open =
                locations.is_empty() && (!door.centers().is_empty() || door.is_no_user());
            let can_erase = door.may_erase(&by);
            let people_and_access = door.access.is_some().then(|| door.people_and_access(&by));
            // SHOW-850: whoever opens one of several is told only that there are several.
            let one_of_several = locations.len() == 1 && door.centers().len() > 1;
            let several_jobs = door.several_jobs_at(&mine, [from, to, first_day]);
            let mut answer = vec![
                ("now", text(&at)),
                ("me", by),
                ("location", mine),
                (
                    "locations",
                    list(
                        locations
                            .into_iter()
                            .map(|l| Value::Object(std::rc::Rc::new(l)))
                            .collect(),
                    ),
                ),
                // HIST-25, ACCESS-52: whether this admin may erase a person's details.
                ("canErase", Value::Bool(can_erase)),
                ("noneToOpen", Value::Bool(none_to_open)),
                ("records", Value::Object(std::rc::Rc::new(out))),
            ];
            // Only in a center moved over: what they may see of People and access.
            if let Some(some) = people_and_access {
                answer.push(("peopleAndAccess", some.into()));
                if one_of_several {
                    answer.push(("severalDepartments", Value::Bool(true)));
                }
            }
            answer.extend(several_jobs); // DATA-75 to DATA-79, only where someone here is joined
            Ok(record(answer))
        })
    }
}

/// Every text anywhere in `v` (`said`), and those where a record is named (`naming`), as memoryDoor's
/// `stay` gathers them.
fn gather(v: &Value, key: Option<&str>, said: &mut HashSet<String>, naming: &mut Vec<String>) {
    match v {
        Value::String(s) => {
            said.insert(s.to_string());
            if key.is_some_and(names_one) && !s.is_empty() && !s.starts_with('@') {
                naming.push(s.to_string());
            }
        }
        Value::Array(items) => {
            let many = key.is_some_and(names_many);
            for x in items.iter() {
                gather(x, if many { Some("id") } else { None }, said, naming);
            }
        }
        Value::Object(o) => {
            for (k, x) in o.entries() {
                gather(x, Some(k), said, naming);
            }
        }
        _ => {}
    }
}
