//! Who can open a location (ACCESS-42 to ACCESS-47) and removing one (ACCESS-48), as memoryDoor's: a
//! location kept to the people chosen is open to its owner, to overseers and to those; only an overseer
//! changes who; only an empty location (or one only ever opened from a Kvell file) is removed.

use kvell_rules::Value;
use kvell_rules::value::{Object, list, record, text};

use crate::change::{NOTHING, entry, obj, or};
use crate::people_and_access::IN_PEOPLE_AND_ACCESS;
use crate::{Door, Host, Step, refused};

impl<H: Host> Door<H> {
    fn chosen_key(location: &Value, person: &Value) -> Value {
        text(&format!("{} {}", location.to_text(), person.to_text()))
    }

    pub(crate) fn is_overseer(&self, person: &Value) -> bool {
        self.overseers.iter().any(|o| o.same_zero(person))
    }

    pub(crate) fn has_left(&self, person: &Value) -> bool {
        self.left.iter().any(|o| o.same_zero(person))
    }

    /// ACCESS-43: a step changing who may open the location the change is at.
    pub(crate) fn who_opens(&mut self, step: &Value, seen: f64) -> Step<Object> {
        if self.access.is_some() {
            return refused(format!("{IN_PEOPLE_AND_ACCESS} {NOTHING}"));
        }
        let id = step.get("id");
        if !id.same(&self.here) {
            return refused(format!(
                "That belongs to another {}. {NOTHING}",
                self.word("location", "location")
            ));
        }
        let label = or(step.get("name"), "It");
        let current = self.held("centers", &id, &label.to_text(), NOTHING)?;
        self.not_since(&current, &label.to_text(), seen)?;
        if !self.is_overseer(&self.actor) {
            return refused(format!(
                "Only a Kvell overseer can change who can open this {}. {NOTHING}",
                self.word("location", "location")
            ));
        }
        let mut before = Object::new();
        let mut after = Object::new();
        if let everyone @ Value::Bool(b) = step.get("everyone") {
            before.set(
                "everyone",
                Value::Bool(!current.get("Only_People_Chosen__c").truthy()),
            );
            after.set("everyone", everyone);
            let fields = Object::of(vec![("Only_People_Chosen__c", Value::Bool(!b))]);
            self.write("centers", &id, &fields)?;
        } else if step.get("add").truthy() {
            let add = step.get("add");
            let known = self.users.has(&add.to_text());
            if !known || self.has_left(&add) {
                return refused(format!("That person isn't a Kvell admin. {NOTHING}"));
            }
            self.kept
                .chosen
                .set(Self::chosen_key(&id, &add), Value::Undefined);
            after.set("added", add);
        } else {
            let remove = step.get("remove");
            if remove.same(&current.get("OwnerId")) {
                // The overseer putting the owner out becomes it.
                before.set("owner", remove.clone());
                after.set("owner", self.actor.clone());
                let fields = Object::of(vec![("OwnerId", self.actor.clone())]);
                self.write("centers", &id, &fields)?;
            }
            self.kept.chosen.delete(&Self::chosen_key(&id, &remove));
            after.set("removed", remove);
        }
        Ok(entry(
            "Kvell_Center__c",
            id,
            "whoOpens",
            label,
            obj(before),
            obj(after),
        ))
    }

    /// ACCESS-48, as KvellDoor.removeLocation: an empty location, on its own, never the only one.
    pub(crate) fn remove_location(&mut self, steps: &[Value], seen: f64) -> Step<Value> {
        let step = &steps[0];
        let id = step.get("id");
        if steps.len() > 1 || !id.same(&self.here) {
            return refused(format!(
                "A {} is removed on its own. {NOTHING}",
                self.word("location", "location")
            ));
        }
        if self.open().len() < 2 {
            return refused(format!(
                "You can't remove your only {}.",
                self.word("location", "location")
            ));
        }
        let label = or(step.get("name"), "It").to_text();
        let current = self.held("centers", &id, &label, NOTHING)?;
        self.not_since(&current, &label, seen)?;
        let copy = self.untouched_from_file(&id);
        let holds = |door: &Self, l: &str| {
            door.kept
                .records
                .get(l)
                .iter()
                .any(|r| door.location_of(l, r).same(&id))
        };
        if !copy
            && ["teachers", "rooms", "requests"]
                .iter()
                .any(|l| holds(self, l))
        {
            return refused(format!(
                "This {} still has {}, {} or time-off requests, so it can't be removed.",
                self.word("location", "location"),
                self.word("teachers", "teachers"),
                self.word("rooms", "rooms")
            ));
        }
        self.part_removed(&id, current.get("Name"))?;
        let names: Vec<String> = self
            .kept
            .records
            .names()
            .into_iter()
            .filter(|l| l != "centers")
            .collect();
        // Worked out whole before anything goes, as a record's location can hang off another's.
        let mut gone = Vec::new();
        let mut inside = Vec::new();
        for l in &names {
            let mut kept = Vec::new();
            for r in self.kept.records.get(l) {
                if self.location_of(l, r).same(&id) {
                    gone.push(r.get("Id"));
                } else {
                    kept.push(r.clone());
                }
            }
            inside.push((l.clone(), kept));
        }
        for g in gone {
            self.kept.removed.set(g, id.clone());
        }
        for (l, kept) in inside {
            *self.kept.records.get_mut(&l) = kept;
        }
        self.remove("centers", &id);
        // ACCESS-48: its history goes with it, as on Salesforce. Last, so nothing after it can refuse the change.
        self.history.drop_at(&id);
        Ok(record(vec![
            ("ok", Value::Bool(true)),
            ("ids", obj(Object::new())),
            ("more", Value::Bool(false)),
        ]))
    }

    /// SETUP-100, as KvellAccess.whoCanOpen answers: who opens a location and how, to anyone who opens
    /// it; an overseer also sees who could be chosen. Err (thrown) when the location isn't one they open.
    pub fn who_can_open(&mut self, location: &Value, by: Option<&Value>) -> Result<Value, String> {
        let by = self.asking(by)?;
        if self.access.is_some() {
            self.tick(0.0);
            return Err(IN_PEOPLE_AND_ACCESS.into());
        }
        self.as_by(by.clone(), |door| {
            let Some(c) = door.open().into_iter().find(|x| x.get("Id").same(location)) else {
                return Err(door.gone());
            };
            let can_change = door.is_overseer(&by);
            let cid = c.get("Id");
            let chosen = |id: &Value| door.kept.chosen.has(&Self::chosen_key(&cid, id));
            let how = |id: &Value| -> Value {
                let word = if door.has_left(id) {
                    chosen(id).then_some("gone")
                } else if door.is_overseer(id) {
                    Some("overseer")
                } else if c.get("OwnerId").same(id) {
                    Some("owner")
                } else if chosen(id) {
                    Some("chosen")
                } else {
                    None
                };
                word.map_or(Value::Null, text)
            };
            let mut people: Vec<Object> = Vec::new();
            for (id, name) in door.users.entries() {
                let id = text(id);
                let opens = !door.has_left(&id) && door.opens(&id, &c);
                let how = how(&id);
                let shown = if can_change {
                    how.truthy() || !door.has_left(&id)
                } else {
                    opens
                };
                if shown {
                    people.push(Object::of(vec![
                        ("id", id),
                        ("name", name.clone()),
                        ("opens", Value::Bool(opens)),
                        ("how", how),
                    ]));
                }
            }
            let order = door.host.order();
            let name = |p: &Object| p.get("name").cloned().unwrap_or_default().to_text();
            people.sort_by(|a, b| order.text(&name(a), &name(b)));
            Ok(record(vec![
                ("location", location.clone()),
                (
                    "everyone",
                    Value::Bool(!c.get("Only_People_Chosen__c").truthy()),
                ),
                ("canChange", Value::Bool(can_change)),
                ("more", Value::Bool(false)),
                ("people", list(people.into_iter().map(obj).collect())),
            ]))
        })
    }
}
