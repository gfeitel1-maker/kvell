//! A Kvell file (FILE-5, FILE-10), as memoryDoor and KvellFile do it: opened only into a new location
//! that nothing but that admin opening that file has touched, one kind of record at a time; and the reads
//! a file is written from (`file_part`, `file_look`, `file_so_far`).

use std::collections::HashSet;

use kvell_rules::Value;
use kvell_rules::value::{Object, list, number, record, text};

use crate::change::{COULDNT, NOTHING, entry, obj, or};
use crate::erase::{ERASED, PERSON_FIELDS, as_erased};
use crate::{Door, Host, Step, refused};

/// The most records one fill brings in.
const MOST: usize = 200;

fn is_file(group: &Value) -> bool {
    group.as_str().is_some_and(|g| g.starts_with("file:"))
}

impl<H: Host> Door<H> {
    /// FILE-10, as KvellDoor.onlyOpening: a file's change only adds its location and fills it.
    pub(crate) fn only_opening(&self, group: &Value, steps: &[Value]) -> Step<()> {
        let opening = |s: &Value| {
            s.get("op").is("fill") || (s.get("op").is("create") && s.get("o").is("Kvell_Center__c"))
        };
        if is_file(group) && !steps.iter().all(opening) {
            return refused(COULDNT);
        }
        Ok(())
    }

    /// FILE-5, as KvellDoor.fill: one kind of record from a Kvell file, only into the location it made.
    pub(crate) fn fill(
        &mut self,
        step: &Value,
        group: &Value,
        made: &mut Object,
    ) -> Step<Vec<Object>> {
        let here = self.here.clone();
        if !is_file(group) || !self.only_from(&here, group) {
            return refused(format!(
                "This {} has been changed since, so the file can't be added to it. {NOTHING}",
                self.word("location", "location")
            ));
        }
        let (o, l) = Self::object_of(step)?;
        let given = step.get("records");
        let given = given.as_array().unwrap_or(&[]);
        if o == "Kvell_Center__c" || given.is_empty() || given.len() > MOST {
            return refused(COULDNT);
        }
        // FILE-21: a teacher's number the file holds is kept unless a teacher (or an earlier row of the file)
        // holds it. Those kept are held first, then the rest (none given, or held) are given the next
        // numbers, in the file's order.
        let mut numbers: Vec<Option<String>> = Vec::new();
        // FILE-22: the file's erased people (DATA-67: each stays with no number).
        let mut erased: Vec<bool> = Vec::new();
        if o == "Kvell_Teacher__c" {
            let mut kept: HashSet<String> = HashSet::new();
            let mut typed: Vec<Option<String>> = Vec::new();
            for g in given {
                if g.is_nullish() {
                    return Err(crate::Stop::Fault(
                        "Kvell's door was given a record that isn't one.".into(),
                    ));
                }
                let gone = matches!(g.get("fields").get(ERASED), Value::Bool(true));
                erased.push(gone);
                let t = crate::numbers::number_text(&g.get("fields").get(crate::numbers::NUMBER));
                if gone
                    || t.is_empty()
                    || self.not_held(&t, &Value::Undefined).is_err()
                    || kept.contains(&t.to_lowercase())
                {
                    typed.push(None);
                } else {
                    kept.insert(t.to_lowercase());
                    typed.push(Some(t));
                }
            }
            for (t, gone) in typed.into_iter().zip(&erased) {
                numbers.push(match t {
                    _ if *gone => None,
                    Some(t) => Some(t),
                    None => Some(self.next_number(&kept)?),
                });
            }
        }
        let mut out = Vec::new();
        for (i, g) in given.iter().enumerate() {
            if g.is_nullish() {
                return Err(crate::Stop::Fault(
                    "Kvell's door was given a record that isn't one.".into(),
                ));
            }
            // As KvellDoor.fill: never the record's Id or location from the file; Salesforce gives the Id.
            let gone = erased.get(i).copied().unwrap_or(false);
            let mut fields = Object::new();
            if let Some(f) = g.get("fields").as_object() {
                for (k, v) in f.entries() {
                    if k != "Id" && k != "Center__c" {
                        // What a file says of an erased person's details, or of whether a teacher is
                        // erased, is never kept as it says, so never judged.
                        let never_kept = (gone && PERSON_FIELDS.contains(&k))
                            || (o == "Kvell_Teacher__c" && k == ERASED);
                        let v = if never_kept {
                            v.clone()
                        } else {
                            self.checked(o, k, v)
                        };
                        fields.set(k, v);
                    }
                }
            }
            if o == "Kvell_Teacher__c" {
                let number = numbers[i].as_deref().map_or(Value::Null, text);
                fields.set(crate::numbers::NUMBER, number);
                if !gone {
                    fields.remove(ERASED);
                }
            }
            // FILE-22: whatever a file says of an erased person, they come in with no details.
            if gone {
                as_erased(&mut fields);
            }
            if self.owns_field(l) {
                fields.set("Center__c", here.clone());
            }
            let id = self.insert(o, l, &fields)?;
            let r = g.get("ref");
            made.set(&r.to_text(), id.clone());
            let mut e = entry(
                o,
                id,
                "create",
                or(g.get("name"), o),
                Value::Null,
                Value::Null,
            );
            e.set("from", r);
            out.push(e);
        }
        Ok(out)
    }

    /// One list of a location as a Kvell file is written from it (or its history, "changes"), as
    /// KvellFile answers. Err (thrown) when the location isn't one the admin opens.
    pub fn file_part(
        &mut self,
        location: &Value,
        list_name: &str,
        by: Option<&Value>,
    ) -> Result<Value, String> {
        let by = self.asking(by)?;
        self.tick_for_access();
        self.as_by(by, |door| {
            if !door.open().iter().any(|c| c.get("Id").same(location)) {
                return Err(door.gone());
            }
            let rows: Vec<Value> = if list_name == "idLast" {
                // FILE-21: the center's last, kept apart from the locations.
                vec![record(vec![("Last__c", number(door.id_last))])]
            } else if list_name != "changes" {
                if !door.kept.records.names().iter().any(|n| n == list_name) {
                    return Err(format!("Kvell keeps no list called {list_name}."));
                }
                let several = door.centers().len() >= 2;
                door.kept
                    .records
                    .get(list_name)
                    .iter()
                    .filter(|r| !several || door.location_of(list_name, r).same(location))
                    .cloned()
                    .collect()
            } else {
                door.history
                    .iter()
                    .filter(|e| e.get("location").same(location))
                    .map(|e| {
                        record(vec![
                            ("Id", e.get("id")),
                            ("Label__c", e.get("label")),
                            ("Area__c", e.get("area")),
                            ("Action__c", e.get("action")),
                            ("From_File__c", e.get("from")),
                            ("CreatedDate", e.get("at")),
                            ("CreatedBy", record(vec![("Name", e.get("by"))])),
                        ])
                    })
                    .collect()
            };
            Ok(record(vec![
                ("records", list(rows)),
                ("more", Value::Bool(false)),
            ]))
        })
    }

    /// What changed at a location after `since` (as changesSince answers), with Salesforce's time now. In a
    /// center moved over, `by` is who asks what changed: nothing did at a location they don't open.
    pub fn file_look(
        &mut self,
        location: &Value,
        since: &Value,
        by: Option<&Value>,
    ) -> Result<Value, String> {
        let is_open = if self.access.is_some() && since.truthy() {
            let by = self.asking(by)?;
            self.tick(0.0);
            self.as_by(by, |door| door.opens_location(location))
        } else {
            self.tick(0.0);
            true
        };
        let now = self.now()?;
        let entries: Vec<Value> = if since.truthy() && is_open {
            self.history
                .iter()
                .filter(|e| e.get("location").same(location) && e.get("at").gt(since))
                .map(crate::history::Entry::whole)
                .collect()
        } else {
            Vec::new()
        };
        let mut answer = vec![("now", text(&now)), ("entries", list(entries))];
        // Moved over: when someone here can't be was changed elsewhere since, and nothing more of it.
        let is_asked = self.access.is_some() && since.truthy() && is_open;
        if let Some(told) = is_asked.then(|| self.told_since(location, since)).flatten() {
            answer.push(("told", told));
        }
        Ok(record(answer))
    }

    /// A file being opened by this admin, part way (FILE-5): its location and the records made so far,
    /// by their names in the file; null when there is none, or its location was touched otherwise.
    pub fn file_so_far(&mut self, group: &Value, by: Option<&Value>) -> Result<Value, String> {
        let by = self.asking(by)?;
        self.tick_for_access();
        self.as_by(by.clone(), |door| {
            let entries: Vec<Value> = door
                .history
                .iter()
                .filter(|e| {
                    e.get("group").same(group)
                        && e.get("byId").same(&by)
                        && door
                            .centers()
                            .iter()
                            .any(|c| c.get("Id").same(&e.get("location")))
                })
                .map(crate::history::Entry::whole)
                .collect();
            let location = entries
                .last()
                .map(|e| e.get("location"))
                .unwrap_or_default();
            if !location.truthy() || !door.only_from(&location, group) {
                return Ok(Value::Null);
            }
            if door.access.is_some() && !door.opens_location(&location) {
                return Ok(Value::Null);
            }
            let mut refs = Object::new();
            for e in &entries {
                for r in e.get("records").as_array().unwrap_or(&[]) {
                    let from = r.get("from");
                    if from.truthy() {
                        refs.set(&from.to_text(), r.get("id"));
                    }
                }
            }
            Ok(record(vec![("location", location), ("refs", obj(refs))]))
        })
    }
}
