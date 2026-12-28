//! Moving a center over to People and access (docs/engineering/access-move.md, which decides every answer),
//! as memoryDoor's `moveLook`, `moveOver` and `moveCheck`: the facts as they are today, the switch, and
//! what is so after it. Who may ask any of them is core/door/moveDesk.ts's to say. What the move comes to is
//! kvell-access's `move_over`.

use std::collections::HashMap;

use kvell_access::move_over;
use kvell_rules::Value;
use kvell_rules::json::stringify;
use kvell_rules::value::{compare_text, list, record, text};

use crate::history::Entry;
use crate::people_and_access::{
    Standing, counts, entries, equal, is_id, is_under, items, standing, with_id,
};
use crate::{Door, Host, Step, refused};

const MOVE_GROUP: &str = "peopleAndAccess";
const MOVE_LABEL: &str = "Who can open this is in People and access now";
const NOT_UNDONE: &str = "Moving to People and access can't be undone. Nothing was undone.";

/// A move worked out as things are now.
struct Looked {
    facts: Value,
    answer: Value,
    day: Value,
    /// What the page's mark is a digest of.
    text: String,
}

impl<H: Host> Door<H> {
    /// Worked out as things are now; nothing is saved. `from` holds `old`, whoever has the old permission
    /// and has never signed in, and `came`, the ids of those who opened Kvell since the move was opened.
    pub fn move_look(
        &mut self,
        answers: &Value,
        from: &Value,
        by: Option<&Value>,
    ) -> Result<Value, String> {
        let by = self.asking(by)?;
        self.as_by(by, |door| {
            door.tick(0.0);
            let (_, id) = door.next_access_id(&door.access.clone().unwrap_or_default());
            let looked = door.move_now(answers, from, &id)?;
            Ok(record(vec![
                ("facts", looked.facts),
                ("answer", looked.answer),
                ("day", looked.day),
                ("at", door.now()?.into()),
                ("text", text(&looked.text)),
            ]))
        })
    }

    /// The switch, all or nothing: refused, with nothing changed, unless it all comes to the same `from.text`
    /// as was looked at and nothing is left to ask or explain. It makes the access records, their first
    /// entries and a line in each location's history, and nothing else.
    pub fn move_over(
        &mut self,
        answers: &Value,
        from: &Value,
        by: Option<&Value>,
    ) -> Result<Value, String> {
        let by = self.asking(by)?;
        self.as_by(by, |door| door.switch(answers, from))
    }

    fn switch(&mut self, answers: &Value, from: &Value) -> Result<Value, String> {
        let no = |why: &str| Ok(record(vec![("ok", false.into()), ("why", why.into())]));
        if self.access.is_some() {
            return no("moved");
        }
        self.tick(1000.0);
        let (next, id) = self.next_access_id(&Value::Undefined);
        let looked = self.move_now(answers, from, &id)?;
        if !from.get_ref("text").is(&looked.text) {
            return no("shown");
        }
        let answer = &looked.answer;
        if answer.get_ref("Stop").is("unreadable") {
            return Err("The move could not be read.".into());
        }
        if !items(answer, "Ask").is_empty() {
            return no("unanswered");
        }
        if answer.get_ref("Stop").truthy() {
            return no("unexplained");
        }
        let access = answer.get("Center").with("record", answer.get("Entries"));
        let lines = self.history.texts();
        let before = self.all_but_access();
        let n = self.n;
        let done = self.atomically(|door| {
            door.n = next;
            door.access = Some(access.clone());
            for location in items(&looked.facts, "Locations") {
                door.here = location.get("Id");
                door.log(
                    MOVE_LABEL.into(),
                    "Setup".into(),
                    "Changed".into(),
                    MOVE_GROUP.into(),
                    list(vec![]),
                    Value::Null,
                    Value::Undefined,
                );
            }
            let is_kept = door
                .access
                .as_ref()
                .is_some_and(|kept| equal(kept, &access));
            let is_as_it_was =
                door.history.texts().starts_with(&lines) && equal(&door.all_but_access(), &before);
            if !is_kept || !is_as_it_was {
                return refused("");
            }
            Ok(record(vec![("ok", true.into())]))
        })?;
        if !done.get_ref("ok").truthy() {
            self.n = n;
            return no("notKept");
        }
        let center = answer.get_ref("Center");
        let ids = |supers_only: bool| {
            let users = entries(center, "users").filter(|u| !supers_only || is_super(u));
            list(users.map(|u| u.get("Id")).collect())
        };
        Ok(record(vec![
            ("ok", true.into()),
            ("day", looked.day),
            ("opens", answer.get("Opens")),
            ("users", ids(false)),
            ("supers", ids(true)),
            (
                "entries",
                Value::Number(items(answer, "Entries").len() as f64),
            ),
        ]))
    }

    /// The records and every other part of the state the switch must leave as it was.
    fn all_but_access(&self) -> Value {
        list(vec![
            self.records(),
            self.kept.touched.pairs(),
            self.kept.chosen.keys(),
            self.kept.removed.pairs(),
            Value::Number(self.id_last),
        ])
    }

    /// Once moved over: who opens each location now beside who was to, by `kept`, what `move_over` answered.
    /// Nothing of who may is asked here: the account runner may be no user of Kvell.
    pub fn move_check(&mut self, kept: &Value, by: Option<&Value>) -> Result<Value, String> {
        let by = self.asking(by)?;
        let Some(access) = self.access.clone() else {
            return Err("This center is not moved over.".into());
        };
        self.tick(0.0);
        let handed = self.handed(&access, None);
        let were: Vec<&Value> = entries(kept, "opens")
            .filter(|o| !o.get_ref("After").is_nullish())
            .collect();
        let centers = self.centers().iter().map(|c| c.get("Id"));
        let places = in_order(
            centers
                .chain(were.iter().map(|o| o.get("Location")))
                .collect(),
        );
        let parts: Vec<Value> = places
            .iter()
            .map(|id| record(vec![("Id", id.clone())]))
            .collect();
        let openers = self.openers(&access, &parts.iter().collect::<Vec<_>>());
        let first = kept.get_ref("entries").to_number() as usize;

        let mut named = vec![by];
        let mut opens = vec![];
        for at in openers.as_array().unwrap_or_default() {
            let location = at.get_ref("part");
            let after = |user: &Value| {
                were.iter()
                    .find(|o| o.get_ref("Location").same(location) && o.get_ref("User").same(user))
                    .map_or(Value::Null, |o| o.get("After"))
            };
            let now = |user: &Value| {
                entries(at, "people")
                    .find(|p| p.get_ref("id").same(user))
                    .map_or(Value::Null, |p| p.get("how"))
            };
            let to_open = were
                .iter()
                .filter(|o| o.get_ref("Location").same(location))
                .map(|o| o.get("User"));
            let users = in_order(
                to_open
                    .chain(entries(at, "people").map(|p| p.get("id")))
                    .collect(),
            );
            for user in users {
                let (after, now) = (after(&user), now(&user));
                let is_changed = after.is_null() || now.is_null();
                let mut open = vec![
                    ("User", user.clone()),
                    ("Location", location.clone()),
                    ("After", after),
                    ("Now", now),
                ];
                if is_changed {
                    let entry = what_changed(&access, &user, location, first);
                    named.push(entry.get("By"));
                    open.push(("Entry", entry));
                }
                named.push(user);
                opens.push(record(open));
            }
        }
        let supers_now = entries(&handed, "users")
            .filter(|u| is_super(u) && counts(&handed, u.get_ref("Id")))
            .map(|u| u.get("Id"));
        let supers_now: Vec<Value> = supers_now.collect();
        let left_out = items(&access, "leftOut")
            .iter()
            .filter(|id| !counts(&handed, id));
        let left_out: Vec<Value> = left_out.cloned().collect();
        named.extend(items(kept, "supers").iter().cloned());
        named.extend(supers_now.iter().chain(&left_out).cloned());
        named.retain(is_id);

        let known = |of: &kvell_rules::value::Object, id: &Value| {
            let held = id.as_str().and_then(|id| of.get(id)).cloned();
            held.unwrap_or_default().or_else(Value::Null)
        };
        let is_erased = |id: &Value| {
            standing(&access, id) == Standing::Removed
                && with_id(&access, "users", id)
                    .any(|user| matches!(user.get_ref("Erased"), Value::Bool(true)))
        };
        let people = in_order(named).into_iter().map(|id| {
            if is_erased(&id) {
                return record(vec![
                    ("Id", id),
                    ("Name", Value::Null),
                    ("Email", Value::Null),
                    ("Erased", true.into()),
                ]);
            }
            let (name, email) = (known(&self.users, &id), known(&self.emails, &id));
            record(vec![("Id", id), ("Name", name), ("Email", email)])
        });
        let people = list(people.collect());
        let locations = places.into_iter().map(|id| {
            let name = self.find("centers", &id).map(|c| c.get("Name"));
            let name = name.unwrap_or_default().or_else(Value::Null);
            record(vec![("Id", id), ("Name", name)])
        });
        let supers = record(vec![
            ("said", kept.get("supers")),
            ("now", list(supers_now)),
        ]);
        let check = record(vec![
            ("opens", list(opens)),
            ("supers", supers),
            ("leftOut", list(left_out)),
        ]);
        Ok(record(vec![
            ("zone", access.get("zone")),
            ("locations", list(locations.collect())),
            ("people", people),
            ("check", check),
        ]))
    }

    /// The move's own line can't be undone.
    pub(crate) fn undoes_no_move(&self, done: &Value) -> Step<()> {
        if self.access.is_some() && done.get("group").is(MOVE_GROUP) {
            return refused(NOT_UNDONE);
        }
        Ok(())
    }

    /// Who there is and who opens what today, by the rules that decide it today, as `move_over` takes them,
    /// and what it makes of the `answers`, with `id` the new id.
    fn move_now(&self, answers: &Value, from: &Value, id: &Value) -> Result<Looked, String> {
        // A zone the place doesn't know is handed over as none.
        let zone_of = |zone: Value| match &zone {
            Value::String(z) if !z.is_empty() && self.host.local(self.time, z).is_some() => zone,
            _ => Value::Null,
        };
        let day_in = |zone: &Value, at: f64| -> Value {
            let local = self.host.local(at, zone.as_str().unwrap_or("UTC"));
            local.map_or(Value::Null, |local| local.date.into())
        };
        let answers = match answers.get("Zone") {
            zone @ Value::String(_) => answers.with("Zone", zone_of(zone)),
            _ => answers.clone(),
        };
        let mut centers: Vec<&Value> = self.centers().iter().collect();
        centers.sort_by(|a, b| by_text(a.get_ref("Id"), b.get_ref("Id")));
        let zones: Vec<Value> = centers
            .iter()
            .map(|c| zone_of(c.get("Time_Zone__c")))
            .collect();
        let zone = match zones.first() {
            Some(first) if zones.iter().all(|zone| zone.same(first)) => first.clone(),
            _ => Value::Null,
        };
        let zone = zone.or_else(answers.get("Zone")).or_else(Value::Null);
        let day = day_in(&zone, self.time);
        let locations = centers.iter().zip(&zones).map(|(c, zone)| {
            record(vec![
                ("Id", c.get("Id")),
                ("Name", c.get("Name").or_else(Value::Null)),
                ("Zone", zone.clone()),
            ])
        });

        let old = items(from, "old");
        let waiting = |person: &Value| old.iter().find(|p| p.get_ref("id").same(person));
        let holds = |person: &Value| self.is_overseer(person) || waiting(person).is_some();
        let chosen = self.kept.chosen.keys();
        let chosen = chosen.as_array().unwrap_or_default().iter();
        let chosen_ones = chosen.filter_map(|key| {
            let key = key.as_str()?;
            self.centers().iter().find_map(|c| {
                let person = key
                    .strip_prefix(&*c.get("Id").to_text())?
                    .strip_prefix(' ')?;
                Some(text(person))
            })
        });
        let mut ids: Vec<Value> = self.users.entries().map(|(id, _)| text(id)).collect();
        ids.extend(old.iter().map(|p| p.get("id")));
        ids.extend(self.overseers.iter().cloned());
        ids.extend(self.centers().iter().map(|c| c.get("OwnerId")));
        ids.extend(chosen_ones);
        ids.retain(is_id);
        let ids = in_order(ids);

        let mut last: HashMap<String, Value> = HashMap::new();
        for entry in self.history.iter() {
            if let Some(by) = entry.get("byId").as_str() {
                last.insert(by.into(), entry.get("at"));
            }
        }
        let person = |id: &Value| {
            let known = |of: &kvell_rules::value::Object, field: &str| {
                let held = id.as_str().and_then(|id| of.get(id)).cloned();
                let given = waiting(id).map(|p| p.get(field)).unwrap_or_default();
                held.unwrap_or_default().or_else(given).or_else(Value::Null)
            };
            let at = id.as_str().and_then(|id| last.get(id));
            let at = at.and_then(|at| crate::time::parse(&at.to_text()));
            vec![
                ("Id", id.clone()),
                ("Name", known(&self.users, "name")),
                ("Email", known(&self.emails, "email")),
                ("Uses", "unknown".into()),
                ("Through", list(vec![])),
                ("Old", holds(id).into()),
                ("Mail", false.into()),
                ("Runner", id.same(&self.actor).into()),
                (
                    "CameIn",
                    items(from, "came").iter().any(|c| c.same(id)).into(),
                ),
                ("Changed", at.map_or(Value::Null, |at| day_in(&zone, at))),
            ]
        };
        let opens = centers.iter().flat_map(|c| {
            let location = c.get("Id");
            ids.iter()
                .filter(|id| self.opens_today(id, c) || waiting(id).is_some())
                .map(|id| {
                    let key = text(&format!("{} {}", location.to_text(), id.to_text()));
                    let how = [
                        ("old", holds(id)),
                        ("owns", c.get_ref("OwnerId").same(id)),
                        ("everyone", !c.get_ref("Only_People_Chosen__c").truthy()),
                        ("chosen", self.kept.chosen.has(&key)),
                    ];
                    let how = how.iter().filter(|(_, so)| *so).map(|(why, _)| text(why));
                    record(vec![
                        ("User", id.clone()),
                        ("Location", location.clone()),
                        ("How", list(how.collect())),
                    ])
                })
                .collect::<Vec<_>>()
        });
        let facts = record(vec![
            ("Locations", list(locations.collect())),
            (
                "People",
                list(ids.iter().map(|id| record(person(id))).collect()),
            ),
            ("Opens", list(opens.collect())),
            ("Unusable", list(vec![])),
            ("Shares", list(vec![])),
        ]);
        let now = record(vec![
            ("day", day.clone()),
            ("at", self.now()?.into()),
            ("id", id.clone()),
            ("by", self.actor.clone()),
            ("account", "cloudflare".into()),
        ]);
        let answer = move_over(&facts, &answers, &now);
        // People go on working between the look and the yes.
        let lasting = ids.iter().map(|id| {
            let mut fields = person(id);
            fields.retain(|(name, _)| !["CameIn", "Changed"].contains(name));
            record(fields)
        });
        let marked = list(vec![
            facts.with("People", list(lasting.collect())),
            answers,
            answer.get("Opens").or_else(Value::Null),
        ]);
        Ok(Looked {
            facts,
            answer,
            day,
            text: stringify(&marked).unwrap_or_default(),
        })
    }
}

/// The newest entry of the access record, from the place `first` on, that changed whether `user` opens
/// `location`: it gave or took them something there or above it, by any sign-in of theirs, removed them,
/// added or removed the location, or moved a part it is under.
fn what_changed(access: &Value, user: &Value, location: &Value, first: usize) -> Value {
    let mut held = with_id(access, "users", user);
    let person = match (held.next(), held.next()) {
        (Some(one), None) => one.get("Person"),
        _ => Value::Undefined,
    };
    let is_them = |id: &Value| {
        id.same(user)
            || (is_id(&person)
                && with_id(access, "users", id).any(|u| u.get_ref("Person").same(&person)))
    };
    let is_above = |part: &Value| part.same(location) || is_under(access, location, part);
    let part_at = |given: &Value| {
        let position = given.get_ref("Position");
        if position.is_nullish() {
            return given.get("Part");
        }
        let mut held = with_id(access, "positions", position);
        match (held.next(), held.next()) {
            (Some(one), None) => one.get("Part"),
            _ => Value::Undefined,
        }
    };
    let is_theirs = |given: &Value| is_them(given.get_ref("User")) && is_above(&part_at(given));
    let has_changed = |e: &&Value| match e.get_ref("What").as_str() {
        Some("addedPart" | "removedPart") => e.get_ref("Part").same(location),
        Some("removed") => is_them(e.get_ref("User")),
        Some("approved") if e.get_ref("Want").is("place") => is_above(e.get_ref("Part")),
        Some("approved" | "ended") => {
            is_theirs(e)
                || entries(e, "Holders")
                    .chain(entries(e, "LetIns"))
                    .any(is_theirs)
        }
        _ => false,
    };
    let since = items(access, "record").get(first..).unwrap_or_default();
    let found = since
        .iter()
        .filter(|e| e.as_object().is_some())
        .rfind(has_changed);
    found.map_or(Value::Null, |e| {
        record(vec![
            ("At", e.get("At")),
            ("By", e.get("By")),
            ("What", e.get("What")),
        ])
    })
}

/// Whether an entry of the history is the line a move left. Its group alone doesn't say so: a change can give any.
pub(crate) fn is_line_of_move(entry: &Entry) -> bool {
    entry.get("group").is(MOVE_GROUP)
        && entry.get("records").as_array().is_some_and(<[_]>::is_empty)
}

fn is_super(user: &Value) -> bool {
    matches!(user.get_ref("Super"), Value::Bool(true))
}

fn by_text(a: &Value, b: &Value) -> std::cmp::Ordering {
    compare_text(&a.to_text(), &b.to_text())
}

/// Each id once, compared as text.
fn in_order(mut ids: Vec<Value>) -> Vec<Value> {
    ids.sort_by(by_text);
    ids.dedup_by(|a, b| a.same(b));
    ids
}
