//! A change through the door, as KvellDoor.apply answers it and memoryDoor runs it: its steps all or
//! nothing (HIST-2), never over a record saved since it was read (HIST-3), kept in the history (HIST-1).

use std::collections::HashSet;
use std::rc::Rc;

use kvell_rules::Value;
use kvell_rules::json::{parse, stringify};
use kvell_rules::value::{Object, list, number, record, text};

use crate::cascade::TakenOff;
use crate::erase::capitalized;
use crate::kept::list_of;
use crate::people_and_access::IN_PEOPLE_AND_ACCESS;
use crate::place::{OWN, names_one};
use crate::{Door, Host, Step, Stop, changed, refused};

/// ACT-7, D170: as KvellAnswers.REMOVED_SINCE.
const REMOVED_SINCE: &str = "That was removed by someone else. Nothing was saved.";
pub(crate) const NOTHING: &str = "Nothing was saved.";
pub(crate) const COULDNT: &str = "That change couldn't be made. Nothing was saved.";
pub(crate) const RELOAD: &str = "That didn't go through. Please reload the page and try again.";
/// ACCESS-3 (D232): what a removal never takes, only makes inactive (a location goes only as ACCESS-48
/// says).
const NEVER_REMOVED: [&str; 2] = ["Kvell_Teacher__c", "Kvell_Room__c"];
/// Records read with who made them and when.
const CREATED: [&str; 2] = ["Kvell_Request__c", "Kvell_Override__c"];

pub(crate) fn obj(o: Object) -> Value {
    Value::Object(Rc::new(o))
}

/// One record touched, as the history keeps it.
pub(crate) fn entry(
    o: &str,
    id: Value,
    op: &str,
    name: Value,
    before: Value,
    after: Value,
) -> Object {
    Object::of(vec![
        ("o", text(o)),
        ("id", id),
        ("op", text(op)),
        ("name", name),
        ("before", before),
        ("after", after),
    ])
}

/// A record without what Salesforce gives it (its Id, and who made it and when).
pub(crate) fn without(r: &Value) -> Value {
    let mut o = r.as_object().cloned().unwrap_or_default();
    for field in ["Id", "CreatedDate", "CreatedById", "CreatedBy"] {
        o.remove(field);
    }
    obj(o)
}

/// `a || b`, as a step's name falls back to its object.
pub(crate) fn or(a: Value, b: &str) -> Value {
    if a.truthy() { a } else { text(b) }
}

/// A change's fields, in order (none when it gives none).
fn fields_of(step: &Value) -> Vec<(String, Value)> {
    step.get("fields")
        .as_object()
        .map(|o| {
            o.entries()
                .map(|(k, v)| (k.to_string(), v.clone()))
                .collect()
        })
        .unwrap_or_default()
}

pub(crate) const TYPE_ERROR: &str = "Kvell's door was given a step that isn't one.";

impl<H: Host> Door<H> {
    /// One change through the door, as KvellDoor.apply answers it; `by` is who it is from (CLOUD-3).
    /// `change` is the change, or its JSON. Err is what memoryDoor throws rather than answers.
    pub fn apply(&mut self, change: &Value, by: Option<&Value>) -> Result<Value, String> {
        let by = self.asking(by)?;
        let parsed = match change {
            Value::String(s) => match parse(s) {
                Ok(v) => v,
                Err(_) => return Ok(answer_no("refused", RELOAD)),
            },
            v => v.clone(),
        };
        let words = parsed.get("words");
        self.words = if words.truthy() && matches!(words, Value::Object(_) | Value::Array(_)) {
            words
        } else {
            obj(Object::new())
        };
        self.tick(1000.0);
        self.as_by(by, |door| {
            door.atomically(|door| {
                if parsed.is_nullish() {
                    return Err(Stop::Fault(TYPE_ERROR.into()));
                }
                if parsed.get("undo").truthy() {
                    return door.undo(&parsed.get("undo"), &parsed.get("location"));
                }
                let seen = crate::time::parse(&parsed.get("seen").or_else(text("")).to_text());
                match seen {
                    None => refused(RELOAD),
                    // HIST-25: erasing a person's details is a change of its own.
                    Some(seen) if parsed.get("erase").truthy() => {
                        door.erase(&parsed, (seen / 1000.0).floor() * 1000.0)
                    }
                    Some(seen) if door.access.is_some() && parsed.get("taken").truthy() => {
                        door.keep_taken(&parsed, seen)
                    }
                    Some(seen) => door.run(&parsed, (seen / 1000.0).floor() * 1000.0),
                }
            })
        })
    }

    /// Runs `work` all or nothing: a refusal puts back the records, who touched what, who is chosen,
    /// what was removed and the history, and is answered; a fault puts them back and is thrown.
    pub(crate) fn atomically(
        &mut self,
        work: impl FnOnce(&mut Self) -> Step<Value>,
    ) -> Result<Value, String> {
        let kept = self.kept.mark();
        let entries = self.history.mark(); // and the entries an erasure rewrote (HIST-27)
        let rewritten = self.rewritten.clone();
        let last = self.id_last; // the center's last ID number, put back too
        let access = self.access.clone(); // and who has access
        let joined = self.joined.clone(); // and who has several jobs
        self.was = Some((self.kept.records.clone(), joined.clone()));
        let out = work(self);
        self.was = None;
        if out.is_err() {
            self.id_last = last;
            self.access = access;
            self.joined = joined;
            self.kept.back(kept);
            self.history.back(entries);
            self.rewritten = rewritten;
        } else {
            self.kept.release(kept);
            self.history.release(entries);
        }
        match out {
            Ok(v) => Ok(v),
            Err(Stop::Refused(m)) => Ok(answer_no("refused", &m)),
            Err(Stop::Changed(m)) => Ok(answer_no("changed", &m)),
            Err(Stop::Fault(m)) => Err(m),
        }
    }

    fn run(&mut self, change: &Value, seen: f64) -> Step<Value> {
        let steps = change.get("steps").as_array().unwrap_or(&[]).to_vec();
        if steps.is_empty() {
            return refused("There was nothing to save.");
        }
        self.here = Value::Null;
        self.field_fault = None;
        self.made_last = 0.0;
        if steps[0].is_nullish() {
            return Err(Stop::Fault(TYPE_ERROR.into()));
        }
        // A change that begins by adding a location happens at the new one (create).
        if steps[0].get("op").is("create") && steps[0].get("o").is("Kvell_Center__c") {
            self.may_begin(&change.get("location"))?;
        } else {
            self.arrive(&change.get("location"), NOTHING)?;
        }
        let all = list(steps.clone());
        self.stay(&all, NOTHING)?;
        self.for_nobody_erased(&all)?; // DATA-67, HIST-29
        if steps.iter().any(Value::is_nullish) {
            return Err(Stop::Fault(TYPE_ERROR.into()));
        }
        self.stand_ins_whole(&steps)?;
        self.only_opening(&change.get("group"), &steps)?;
        if steps[0].get("op").is("removeLocation") {
            return self.remove_location(&steps, seen);
        }
        let mut touched: Vec<Object> = Vec::new();
        let mut made = Object::new();
        let mut taken_off = TakenOff::default();
        let mut label = change.get("label");
        for step in &steps {
            let already = touched.len();
            match step.get("op").as_str().unwrap_or("") {
                "create" => touched.push(self.create(step, &mut made)?),
                "update" => {
                    if step.get("o").is("Kvell_Program_Day__c") {
                        touched.extend(self.program_day_changed(
                            step,
                            seen,
                            &made,
                            &mut taken_off,
                        )?);
                    }
                    touched.push(self.update(step, seen, &made)?);
                }
                "delete" => touched.extend(self.delete(step, seen, &mut taken_off)?),
                "links" => touched.extend(self.links(step, seen, &made)?),
                "cover" => touched.push(self.cover(step, seen, &mut made)?),
                "fill" => touched.extend(self.fill(step, &change.get("group"), &mut made)?),
                "whoOpens" => {
                    let e = self.who_opens(step, seen)?;
                    if e.get("after")
                        .and_then(|a| a.as_object().map(|a| a.has("owner")))
                        == Some(true)
                    {
                        label = text(&format!("{}, and took over as its owner", label.to_text()));
                    }
                    touched.push(e);
                }
                _ => return refused(COULDNT),
            }
            // IMPORT-15: what an import's row made or changed keeps the file and row it came from.
            if let from @ Value::String(_) = step.get("from") {
                for t in &mut touched[already..] {
                    t.set("from", from.clone());
                }
            }
        }
        let touched = list(touched.into_iter().map(obj).collect());
        self.stay(&touched, NOTHING)?; // what the steps took with them, too
        self.keep_last(); // DATA-64: the last ID number made, kept as the center's last
        self.not_told_since(&touched, seen)?; // DATA-79
        self.field_refused()?; // DATA-47, once nothing else refuses the change
        let entry_id = self.log(
            label,
            change.get("area"),
            change.get("action"),
            change.get("group"),
            touched.clone(),
            Value::Null,
            change.get("from"),
        );
        self.details_to_every_job(&touched, seen)?; // DATA-81
        Ok(record(vec![
            ("ok", Value::Bool(true)),
            ("entryId", text(&entry_id)),
            ("ids", obj(made)),
        ]))
    }

    /// ACT-79 (D163): a change taking off some of a stand-in's covers that day, but not all, is refused
    /// (cover.rs).
    fn stand_ins_whole(&self, steps: &[Value]) -> Step<()> {
        self.stand_ins_kept_whole(steps)
    }

    /// The object a step names, when it is one of Kvell's.
    pub(crate) fn object_of(step: &Value) -> Step<(&'static str, &'static str)> {
        let o = step.get("o");
        match list_of(&o) {
            Some(l) => Ok((
                crate::kept::LISTS.iter().find(|(_, x)| *x == l).unwrap().0,
                l,
            )),
            None => refused(COULDNT),
        }
    }

    /// HIST-19: a cover is made only by a cover step, and never changed in place.
    fn not_a_cover(&self, o: &str) -> Step<()> {
        if o == "Kvell_Cover__c" {
            return refused(format!(
                "To change a {}, remove it and assign a new one. {NOTHING}",
                self.word("cover", "cover")
            ));
        }
        Ok(())
    }

    /// ACCESS-43: who can open a location is changed only by its own step.
    pub(crate) fn not_who_opens(&self, o: &str, field: &str, nothing: &str) -> Step<()> {
        if o == "Kvell_Center__c" && (field == "OwnerId" || field == "Only_People_Chosen__c") {
            if self.access.is_some() {
                return refused(format!("{IN_PEOPLE_AND_ACCESS} {nothing}"));
            }
            return refused(format!(
                "Who can open this {} is changed in Setup. {nothing}",
                self.word("location", "location")
            ));
        }
        Ok(())
    }

    /// A value, or the record this change made for its '@ref'.
    pub(crate) fn resolve(value: &Value, made: &Object) -> Step<Value> {
        match value.as_str().and_then(|s| s.strip_prefix('@')) {
            Some(r) => match made.get(r) {
                Some(id) => Ok(id.clone()),
                None => refused(RELOAD),
            },
            None => Ok(value.clone()),
        }
    }

    pub(crate) fn find(&self, list: &str, id: &Value) -> Option<Value> {
        self.kept
            .records
            .get(list)
            .iter()
            .find(|r| r.get("Id").same(id))
            .cloned()
    }

    /// The record still there, or changed: removed by someone else.
    pub(crate) fn held(&self, list: &str, id: &Value, label: &str, nothing: &str) -> Step<Value> {
        match self.find(list, id) {
            Some(r) => Ok(r),
            None => changed(format!("{label} was removed by someone else. {nothing}")),
        }
    }

    /// HIST-3: refused as changed when saved after the records were read.
    pub(crate) fn not_since(&self, r: &Value, label: &str, seen: f64) -> Step<()> {
        if self.modified(r).gt(&number(seen)) {
            return changed(self.changed_text(r, label, NOTHING));
        }
        Ok(())
    }

    pub(crate) fn stamp(&mut self, id: Value) {
        let at = record(vec![("at", number(self.time)), ("by", self.actor.clone())]);
        self.kept.touched.set(id, at);
    }

    /// ACT-7 (D170): nothing made or changed points at a record someone removed.
    fn not_at_removed(&self, fields: &Object) -> Step<()> {
        for (field, value) in fields.entries() {
            if field.ends_with("__c")
                && names_one(field)
                && value.is_string()
                && self.kept.removed.has(value)
            {
                return refused(REMOVED_SINCE);
            }
        }
        Ok(())
    }

    /// A new record: its Id is always the door's own, never one in `fields` (as Salesforce gives it).
    pub(crate) fn insert(&mut self, o: &str, list: &str, fields: &Object) -> Step<Value> {
        self.not_at_removed(fields)?;
        meets_salesforce(o, fields)?;
        self.meets_sheet(o, None, &obj(fields.clone()))?;
        let mut r = fields.clone();
        self.n += 1.0;
        let id = text(&format!("new-{}", number(self.n).to_text()));
        r.set("Id", id.clone());
        if CREATED.contains(&o) {
            let name = self.user(&self.actor).or_else(Value::Null);
            r.set("CreatedDate", text(&self.now().map_err(Stop::Fault)?));
            r.set("CreatedById", self.actor.clone());
            r.set(
                "CreatedBy",
                record(vec![("FirstName", name.clone()), ("Name", name)]),
            );
        }
        self.kept.records.get_mut(list).push(obj(r));
        self.stamp(id.clone());
        Ok(id)
    }

    pub(crate) fn remove(&mut self, list: &str, id: &Value) {
        if let Some(r) = self.find(list, id) {
            let at = match self.location_of(list, &r) {
                v if !v.is_nullish() => v,
                _ if self.centers().len() == 1 => self.centers()[0].get("Id"),
                _ => Value::Null,
            };
            self.kept.removed.set(id.clone(), at);
        }
        self.kept
            .records
            .get_mut(list)
            .retain(|x| !x.get("Id").same(id));
    }

    /// KIND-8, KIND-9: a location's department sheet, as it would be saved over `before` (none when it
    /// is being added).
    fn meets_sheet(&self, o: &str, before: Option<&Value>, after: &Value) -> Step<()> {
        if o != "Kvell_Center__c" {
            return Ok(());
        }
        let has_records = before.is_some_and(|before| {
            let id = before.get("Id");
            let only = self.centers().len() < 2;
            ["rooms", "teachers"].iter().any(|list| {
                self.kept
                    .records
                    .get(list)
                    .iter()
                    .any(|r| only || self.location_of(list, r).same(&id))
            })
        });
        match crate::sheet::refuses(&crate::sheet::SHEETS, before, after, has_records) {
            None => Ok(()),
            Some(crate::sheet::Refused::Unknown) => refused(crate::sheet::UNKNOWN),
            Some(crate::sheet::Refused::Kept) => refused(format!(
                "This {} has {} or {}, so its department sheet can't be changed. {NOTHING}",
                self.word("location", "location"),
                self.word("rooms", "rooms"),
                self.word("teachers", "teachers")
            )),
        }
    }

    pub(crate) fn write(&mut self, list: &str, id: &Value, fields: &Object) -> Step<()> {
        self.not_at_removed(fields)?;
        let object = crate::kept::LISTS
            .iter()
            .find(|(_, l)| *l == list)
            .map_or("", |(o, _)| *o);
        let rows = self.kept.records.get_mut(list);
        if let Some(r) = rows.iter_mut().find(|r| r.get("Id").same(id)) {
            let mut o = r.as_object().cloned().unwrap_or_default();
            for (k, v) in fields.entries() {
                o.set(k, v.clone());
            }
            meets_salesforce(object, &o)?;
            let after = obj(o);
            let before = r.clone();
            self.meets_sheet(object, Some(&before), &after)?;
            if let Some(r) = self
                .kept
                .records
                .get_mut(list)
                .iter_mut()
                .find(|r| r.get("Id").same(id))
            {
                *r = after;
            }
        }
        self.stamp(id.clone());
        Ok(())
    }

    pub(crate) fn create(&mut self, step: &Value, made: &mut Object) -> Step<Object> {
        let (o, list) = Self::object_of(step)?;
        self.not_a_cover(o)?;
        if o == "Kvell_Center__c" && self.here.truthy() {
            return refused(format!(
                "A new {} is added on its own. {NOTHING}",
                self.word("location", "location")
            ));
        }
        let mut fields = Object::new();
        for (field, value) in fields_of(step) {
            if field == "Id" {
                continue;
            }
            self.not_who_opens(o, &field, NOTHING)?;
            crate::erase::not_erased_by_hand(o, &field, NOTHING)?;
            let value = Self::resolve(&value, made)?;
            // Set by the keeper, whatever the change says (DATA-47); a record with no location field is
            // refused it, as Salesforce refuses a field it doesn't have.
            let value = if field == "Center__c" && crate::fields::has(o, &field) {
                value
            } else {
                self.checked(o, &field, &value)
            };
            fields.set(&field, value);
        }
        let centers = self.centers().len();
        // ACCESS-44: one added while another exists is kept to the people chosen; its adder owns it.
        if o == "Kvell_Center__c" {
            fields.set("Only_People_Chosen__c", Value::Bool(centers > 0));
            fields.set("OwnerId", self.actor.clone());
            self.file_last(&step.get("idLast"))?; // FILE-21: the file's last number
        }
        if self.owns_field(list) {
            fields.set("Center__c", self.here.clone());
        }
        if o == "Kvell_Teacher__c" {
            // DATA-64, DATA-65: none given is the next number; one given is checked and kept without its outer spaces.
            let given = crate::numbers::number_text(
                &fields
                    .get(crate::numbers::NUMBER)
                    .cloned()
                    .unwrap_or(Value::Undefined),
            );
            if !given.is_empty() {
                self.not_held(&given, &Value::Undefined)?;
            }
            let kept = if given.is_empty() {
                self.next_number(&HashSet::new())?
            } else {
                given
            };
            fields.set(crate::numbers::NUMBER, text(&kept));
        }
        // The first of several: what was there before belonged to the only one there was.
        if o == "Kvell_Center__c" && centers == 1 {
            let first = self.centers()[0].get("Id");
            for own in OWN {
                for r in self.kept.records.get_mut(own).iter_mut() {
                    let mut with = Object::of(vec![("Center__c", first.clone())]);
                    for (k, v) in r
                        .as_object()
                        .map(|x| x.entries().collect::<Vec<_>>())
                        .unwrap_or_default()
                    {
                        with.set(k, v.clone());
                    }
                    *r = obj(with);
                }
            }
            let nowhere: Vec<Value> = self
                .kept
                .removed
                .iter()
                .filter(|(_, at)| at.is_null())
                .map(|(id, _)| id.clone())
                .collect();
            for id in nowhere {
                self.kept.removed.set(id, first.clone());
            }
        }
        let id = self.insert(o, list, &fields)?;
        if o == "Kvell_Center__c" {
            self.here = id.clone();
            self.part_added(&id)?;
        }
        let r = step.get("ref");
        if r.truthy() {
            made.set(&r.to_text(), id.clone());
        }
        Ok(entry(
            o,
            id,
            "create",
            or(step.get("name"), o),
            Value::Null,
            obj(fields),
        ))
    }

    fn update(&mut self, step: &Value, seen: f64, made: &Object) -> Step<Object> {
        let (o, list) = Self::object_of(step)?;
        self.not_a_cover(o)?;
        let label = or(step.get("name"), o);
        let id = step.get("id");
        let current = self.held(list, &id, &label.to_text(), NOTHING)?;
        self.not_since(&current, &label.to_text(), seen)?;
        let mut before = Object::new();
        let mut after = Object::new();
        for (field, value) in fields_of(step) {
            if field == "Id" || field == "Center__c" {
                continue;
            }
            self.not_who_opens(o, &field, NOTHING)?;
            crate::erase::not_erased_by_hand(o, &field, NOTHING)?;
            before.set(&field, current.get(&field).or_else(Value::Null));
            let value = Self::resolve(&value, made)?;
            let mut value = self.checked(o, &field, &value);
            if o == "Kvell_Teacher__c" && field == crate::numbers::NUMBER {
                value = self.number_set(&value, &id, &current.get(&field))?;
            }
            after.set(&field, value);
        }
        self.write(list, &id, &after)?;
        Ok(entry(o, id, "update", label, obj(before), obj(after)))
    }

    fn delete(&mut self, step: &Value, seen: f64, taken_off: &mut TakenOff) -> Step<Vec<Object>> {
        let (o, list) = Self::object_of(step)?;
        if o == "Kvell_Center__c" {
            return refused(format!(
                "A {} is removed in Setup, on its own. {NOTHING}",
                self.word("location", "location")
            ));
        }
        let id = step.get("id");
        // A cover this change already took off with its program day (ACT-75).
        if taken_off.has(&id) {
            return Ok(Vec::new());
        }
        let label = or(step.get("name"), o);
        let current = self.held(list, &id, &label.to_text(), NOTHING)?;
        self.not_since(&current, &label.to_text(), seen)?;
        // ACCESS-3 (D232): made inactive instead, as Salesforce's permission set refuses it.
        if NEVER_REMOVED.contains(&o) {
            // ACCESS-3 (D232, D288): a removal on one computer or in the cloud never mentions Salesforce.
            return refused(format!(
                "{} and {} can't be removed. Make them inactive instead.",
                capitalized(&self.word("teachers", "teachers")),
                self.word("rooms", "rooms")
            ));
        }
        let mut out = Vec::new();
        match o {
            "Kvell_Program__c" => out.extend(self.program_removed(&id, &label)?),
            "Kvell_Program_Day__c" => {
                out.extend(self.covers_taken_off(&current, None, seen, &label, taken_off)?)
            }
            "Kvell_Age_Group__c" => out.extend(self.age_group_removed(&id, &label, seen)?),
            "Kvell_Special_Day__c" => {
                // A special day removed takes its rooms.
                let links: Vec<Value> = self
                    .kept
                    .records
                    .get("specialDayRooms")
                    .iter()
                    .filter(|l| l.get("Special_Day__c").same(&id))
                    .cloned()
                    .collect();
                for l in links {
                    out.push(entry(
                        "Kvell_Special_Day_Room__c",
                        l.get("Id"),
                        "delete",
                        label.clone(),
                        without(&l),
                        Value::Null,
                    ));
                    self.remove("specialDayRooms", &l.get("Id"));
                }
            }
            _ => {}
        }
        out.push(entry(
            o,
            id.clone(),
            "delete",
            label,
            without(&current),
            Value::Null,
        ));
        self.remove(list, &id);
        Ok(out)
    }

    /// HIST-5, DATA-6, DATA-8: a room's age groups or a special day's rooms become exactly those wanted.
    fn links(&mut self, step: &Value, seen: f64, made: &Object) -> Step<Vec<Object>> {
        let kind = step.get("kind");
        let rooms = kind.is("specialDayRooms");
        if !kind.is("roomAgeGroups") && !rooms {
            return refused(COULDNT);
        }
        let parent = Self::resolve(&step.get("parent"), made)?;
        let (o, list, parent_field, child_field) = if rooms {
            (
                "Kvell_Special_Day_Room__c",
                "specialDayRooms",
                "Special_Day__c",
                "Room__c",
            )
        } else {
            (
                "Kvell_Room_Age_Group__c",
                "roomAgeGroups",
                "Room__c",
                "Age_Group__c",
            )
        };
        let label = or(step.get("name"), o);
        let mut wanted: Vec<String> = Vec::new();
        for w in step.get("wanted").as_array().unwrap_or(&[]) {
            let w = w.to_text();
            if !wanted.contains(&w) {
                wanted.push(w);
            }
        }
        let mut kept: Vec<String> = Vec::new();
        let mut out = Vec::new();
        let links: Vec<Value> = self
            .kept
            .records
            .get(list)
            .iter()
            .filter(|l| l.get(parent_field).same(&parent))
            .cloned()
            .collect();
        for l in links {
            self.not_since(&l, &label.to_text(), seen)?;
            if let Value::String(child) = l.get(child_field) {
                let child = child.to_string();
                if wanted.contains(&child) && !kept.contains(&child) {
                    kept.push(child);
                    continue;
                }
            }
            out.push(entry(
                o,
                l.get("Id"),
                "delete",
                label.clone(),
                without(&l),
                Value::Null,
            ));
            self.remove(list, &l.get("Id"));
        }
        for child in wanted {
            if kept.contains(&child) {
                continue;
            }
            let fields = Object::of(vec![
                (parent_field, parent.clone()),
                (child_field, text(&child)),
                (
                    "Unique_Key__c",
                    text(&format!("{}:{child}", parent.to_text())),
                ),
            ]);
            let id = self.insert(o, list, &fields)?;
            out.push(entry(
                o,
                id,
                "create",
                label.clone(),
                Value::Null,
                obj(fields),
            ));
        }
        Ok(out)
    }

    /// The change kept in the history; its id.
    #[allow(clippy::too_many_arguments)]
    pub(crate) fn log(
        &mut self,
        label: Value,
        area: Value,
        action: Value,
        group: Value,
        touched: Value,
        undoes: Value,
        from: Value,
    ) -> String {
        self.n += 1.0;
        let id = format!("e{}", number(self.n).to_text());
        // As memoryDoor's clone: what JSON keeps.
        let records = stringify(&touched)
            .and_then(|s| parse(&s).ok())
            .unwrap_or_else(|| list(vec![]));
        self.mark_taken(&touched);
        let at = self.now().unwrap_or_default();
        self.history.push(&record(vec![
            ("id", text(&id)),
            ("location", self.here.clone()),
            ("label", or(label, "A change")),
            ("area", or(area, "Setup")),
            ("action", or(action, "Changed")),
            ("group", group.or_else(Value::Null)),
            ("records", records),
            ("byId", self.actor.clone()),
            ("by", self.user(&self.actor).or_else(Value::Null)),
            ("at", text(&at)),
            ("undoes", undoes),
            ("from", from.or_else(Value::Null)),
        ]));
        id
    }
}

/// DATA-62 (D234): a record as it would be saved, refused in the words of the first of Salesforce's rules
/// it breaks.
fn meets_salesforce(o: &str, r: &Object) -> Step<()> {
    match crate::validation::refuses(o, r) {
        Some(why) => refused(why),
        None => Ok(()),
    }
}

/// { ok: false, kind, message }.
pub(crate) fn answer_no(kind: &str, message: &str) -> Value {
    record(vec![
        ("ok", Value::Bool(false)),
        ("kind", text(kind)),
        ("message", text(message)),
    ])
}
