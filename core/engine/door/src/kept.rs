//! What the keeper holds, in memoryDoor's own shapes, so what one keeps the other opens: the records,
//! list by list, in the order they were given and added; and its maps (who touched what and when, who is
//! chosen to open each location, what was removed and where it was), each in the order a JavaScript Map
//! keeps (a key set again stays in its place; one deleted and set again goes last).

use std::collections::HashMap;
use std::rc::Rc;

use kvell_rules::Value;
use kvell_rules::json::encode;
use kvell_rules::value::{list, number};

/// Salesforce's objects and the lists memoryDoor keeps them in, in its order (LISTS).
pub const LISTS: [(&str, &str); 20] = [
    ("Kvell_Center__c", "centers"),
    ("Kvell_Age_Group__c", "ageGroups"),
    ("Kvell_Room__c", "rooms"),
    ("Kvell_Room_Age_Group__c", "roomAgeGroups"),
    ("Kvell_Daily_Count__c", "dailyCounts"),
    ("Kvell_Teacher__c", "teachers"),
    ("Kvell_Usual_Block__c", "usualBlocks"),
    ("Kvell_Absence__c", "absences"),
    ("Kvell_Cover__c", "covers"),
    ("Kvell_Special_Day__c", "specialDays"),
    ("Kvell_Special_Day_Room__c", "specialDayRooms"),
    ("Kvell_Request__c", "requests"),
    ("Kvell_Message__c", "messages"),
    ("Kvell_Override__c", "overrides"),
    ("Kvell_Program__c", "programs"),
    ("Kvell_Program_Day__c", "programDays"),
    ("Kvell_Message_Template__c", "messageTemplates"),
    ("Kvell_Calendar_Event__c", "calendarEvents"),
    ("Kvell_Day_Change__c", "dayChanges"),
    ("Kvell_Meeting__c", "meetings"),
];

/// The list an object's records are kept in, when it is one of Kvell's objects.
pub fn list_of(object: &Value) -> Option<&'static str> {
    let o = object.as_str()?;
    LISTS.iter().find(|(name, _)| *name == o).map(|(_, l)| *l)
}

/// A map in a JavaScript Map's order, its keys compared as a Map compares them (text "5" is not the
/// number 5).
///
/// While a mark is open (`Kept::mark`), every change is written down in `journal`, so going back to the
/// mark undoes only what changed since, whatever the map's size (CLOUD-7: a call's cost stays flat as the
/// history grows); the journal is let go when the last mark is.
#[derive(Clone, Default)]
pub struct Ordered {
    at: HashMap<String, usize>,
    items: Vec<(Value, Value)>,
    journal: Vec<Undo>,
    marks: usize,
    /// What changed since the JavaScript last read the map (`edits`), so a read sends only that; none when
    /// it can't be told (never read, or too much changed), and the next read sends it all.
    edits: Option<Vec<Edit>>,
}

/// One change to an `Ordered`, as the JavaScript makes it again on its own copy.
#[derive(Clone)]
enum Edit {
    Set(usize, Value),
    Push(Value, Value),
    Delete(usize),
    Insert(usize, Value, Value),
}

/// One change to an `Ordered`, as it is undone.
#[derive(Clone)]
enum Undo {
    /// A key added last.
    Added(String),
    /// The value at a place, as it was.
    Replaced(usize, Value),
    /// A key deleted from its place, with what it held.
    Removed(usize, String, (Value, Value)),
}

impl Ordered {
    pub fn get(&self, key: &Value) -> Option<&Value> {
        self.at.get(&encode(key)).map(|&i| &self.items[i].1)
    }

    pub fn has(&self, key: &Value) -> bool {
        self.at.contains_key(&encode(key))
    }

    pub fn set(&mut self, key: Value, value: Value) {
        let k = encode(&key);
        match self.at.get(&k) {
            Some(&i) => {
                self.log(Edit::Set(i, value.clone()));
                let was = std::mem::replace(&mut self.items[i].1, value);
                if self.marks > 0 {
                    self.journal.push(Undo::Replaced(i, was));
                }
            }
            None => {
                if self.marks > 0 {
                    self.journal.push(Undo::Added(k.clone()));
                }
                self.log(Edit::Push(key.clone(), value.clone()));
                self.at.insert(k, self.items.len());
                self.items.push((key, value));
            }
        }
    }

    /// As `map.delete(key)`: a key set again later goes last.
    pub fn delete(&mut self, key: &Value) {
        let k = encode(key);
        if let Some(i) = self.at.remove(&k) {
            let item = self.items.remove(i);
            for at in self.at.values_mut() {
                if *at > i {
                    *at -= 1;
                }
            }
            self.log(Edit::Delete(i));
            if self.marks > 0 {
                self.journal.push(Undo::Removed(i, k, item));
            }
        }
    }

    /// A mark to come back to: where the journal is now, and how many marks were open before it.
    fn mark(&mut self) -> (usize, usize) {
        self.marks += 1;
        (self.journal.len(), self.marks - 1)
    }

    /// Back to the mark: each change since undone, last first; any mark made after it is gone too.
    fn back(&mut self, (to, depth): (usize, usize)) {
        while self.journal.len() > to {
            match self.journal.pop() {
                Some(Undo::Added(k)) => {
                    self.at.remove(&k);
                    self.items.pop();
                    self.log(Edit::Delete(self.items.len()));
                }
                Some(Undo::Replaced(i, was)) => {
                    self.log(Edit::Set(i, was.clone()));
                    self.items[i].1 = was;
                }
                Some(Undo::Removed(i, k, item)) => {
                    self.log(Edit::Insert(i, item.0.clone(), item.1.clone()));
                    for at in self.at.values_mut() {
                        if *at >= i {
                            *at += 1;
                        }
                    }
                    self.at.insert(k, i);
                    self.items.insert(i, item);
                }
                None => break,
            }
        }
        self.release(depth);
    }

    fn log(&mut self, edit: Edit) {
        let most = self.items.len().max(1024);
        if let Some(edits) = &mut self.edits {
            if edits.len() < most {
                edits.push(edit);
            } else {
                self.edits = None;
            }
        }
    }

    /// What changed since the last time this was asked, as steps the JavaScript takes on its own copy of
    /// `[...map]` ([0, i, value] sets, [1, key, value] adds last, [2, i] deletes, [3, i, key, value] puts
    /// back at i), or none when it can't be told; from now on, what changes next.
    pub fn edits(&mut self) -> Option<Value> {
        let edits = self.edits.replace(Vec::new())?;
        let n = |i: usize| number(i as f64);
        Some(list(
            edits
                .into_iter()
                .map(|e| match e {
                    Edit::Set(i, v) => list(vec![n(0), n(i), v]),
                    Edit::Push(k, v) => list(vec![n(1), k, v]),
                    Edit::Delete(i) => list(vec![n(2), n(i)]),
                    Edit::Insert(i, k, v) => list(vec![n(3), n(i), k, v]),
                })
                .collect(),
        ))
    }

    /// What changes written down from now on, for a reader that holds the map as it is now.
    pub fn track(&mut self) {
        self.edits = Some(Vec::new());
    }

    /// How many keys it holds.
    pub fn size(&self) -> usize {
        self.items.len()
    }

    /// A mark let go (and any made after it): the journal with it, once no mark is open.
    fn release(&mut self, depth: usize) {
        self.marks = depth;
        if self.marks == 0 {
            self.journal.clear();
        }
    }

    pub fn iter(&self) -> impl Iterator<Item = &(Value, Value)> {
        self.items.iter()
    }

    /// A map from what `state()` gave: a list of [key, value] pairs, as `new Map(pairs)` reads them.
    pub fn from_pairs(pairs: &Value) -> Result<Ordered, String> {
        let mut out = Ordered::default();
        for pair in pairs
            .as_array()
            .ok_or("Kvell's kept state isn't a list of pairs.")?
        {
            if pair.as_array().is_none() && pair.as_object().is_none() {
                return Err("Kvell's kept state holds a pair that isn't one.".into());
            }
            out.set(pair.get("0"), pair.get("1"));
        }
        Ok(out)
    }

    /// From a list of keys, as `new Set(keys)` reads them.
    pub fn from_keys(keys: &Value) -> Result<Ordered, String> {
        let mut out = Ordered::default();
        for key in keys.as_array().ok_or("Kvell's kept state isn't a list.")? {
            out.set(key.clone(), Value::Undefined);
        }
        Ok(out)
    }

    /// As `[...map]`.
    pub fn pairs(&self) -> Value {
        list(
            self.items
                .iter()
                .map(|(k, v)| list(vec![k.clone(), v.clone()]))
                .collect(),
        )
    }

    /// As `[...set]`.
    pub fn keys(&self) -> Value {
        list(self.items.iter().map(|(k, _)| k.clone()).collect())
    }
}

/// The records, list by list, in the order the lists came (Kvell's own added after, in LISTS order).
///
/// Each list is shared until it is changed (copy on write), so a copy of all of them, for a change to go
/// back to, costs only the number of lists, and a change copies only the lists it changes, by reference.
#[derive(Clone, Default)]
pub struct Lists {
    lists: Vec<(String, Rc<Vec<Value>>)>,
}

impl Lists {
    /// The lists `records` gave as lists, shared with `self`: what a reader holding `records` holds.
    pub fn given(&self, records: &Value) -> Lists {
        let gave = |name: &str| matches!(records.get(name), Value::Array(_));
        Lists {
            lists: self
                .lists
                .iter()
                .filter(|(name, _)| gave(name))
                .cloned()
                .collect(),
        }
    }

    /// The lists of `records` ({ centers: [...], ... }); every one of Kvell's lists there, empty when not given.
    pub fn from(records: &Value) -> Result<Lists, String> {
        let mut out = Lists::default();
        if let Some(o) = records.as_object() {
            for (name, rows) in o.entries() {
                let rows = match rows {
                    Value::Array(a) => a.to_vec(),
                    v if v.is_nullish() && LISTS.iter().any(|(_, l)| *l == name) => Vec::new(),
                    _ => return Err(format!("Kvell's records hold {name}, which isn't a list.")),
                };
                out.lists.push((name.to_string(), Rc::new(rows)));
            }
        }
        for (_, name) in LISTS {
            if !out.lists.iter().any(|(n, _)| n == name) {
                out.lists.push((name.to_string(), Rc::default()));
            }
        }
        Ok(out)
    }

    pub fn get(&self, name: &str) -> &[Value] {
        self.lists
            .iter()
            .find(|(n, _)| n == name)
            .map_or(&[], |(_, rows)| rows.as_slice())
    }

    pub fn get_mut(&mut self, name: &str) -> &mut Vec<Value> {
        let at = match self.lists.iter().position(|(n, _)| n == name) {
            Some(at) => at,
            None => {
                self.lists.push((name.to_string(), Rc::default()));
                self.lists.len() - 1
            }
        };
        Rc::make_mut(&mut self.lists[at].1)
    }

    pub fn names(&self) -> Vec<String> {
        self.lists.iter().map(|(n, _)| n.clone()).collect()
    }

    /// What changed since `before`, list by list, for the JavaScript to make again on its copy of `before`:
    /// only the lists that changed, each as runs of `before`'s rows ([from, to]) and new rows ([row]); none
    /// when the lists themselves aren't the same ones.
    pub fn since(&self, before: &Lists) -> Option<Value> {
        // The lists `before` has come first, in its order, so the reader's copy keeps the order a whole
        // read gives; one it doesn't have comes whole, as new rows.
        let none = Rc::default();
        let mut at = 0;
        let mut o = kvell_rules::value::Object::new();
        for (name, rows) in &self.lists {
            let was = match before.lists.get(at) {
                Some((was_name, was)) if was_name == name => {
                    at += 1;
                    was
                }
                _ if before.lists.iter().any(|(n, _)| n == name) => return None,
                _ => &none,
            };
            if Rc::ptr_eq(rows, was) {
                continue;
            }
            let place = |v: &Value| match v {
                Value::Object(r) => Some(Rc::as_ptr(r) as usize),
                _ => None,
            };
            let at: HashMap<usize, usize> = was
                .iter()
                .enumerate()
                .filter_map(|(i, v)| place(v).map(|p| (p, i)))
                .collect();
            let n = |i: usize| number(i as f64);
            let mut out: Vec<Value> = Vec::new();
            let mut run: Option<(usize, usize)> = None;
            for row in rows.iter() {
                match place(row).and_then(|p| at.get(&p)) {
                    Some(&i) if run.is_some_and(|(_, to)| to == i) => {
                        run = run.map(|(from, _)| (from, i + 1));
                    }
                    Some(&i) => {
                        if let Some((from, to)) = run.replace((i, i + 1)) {
                            out.push(list(vec![n(from), n(to)]));
                        }
                    }
                    None => {
                        if let Some((from, to)) = run.take() {
                            out.push(list(vec![n(from), n(to)]));
                        }
                        out.push(list(vec![row.clone()]));
                    }
                }
            }
            if let Some((from, to)) = run {
                out.push(list(vec![n(from), n(to)]));
            }
            o.set(name, list(out));
        }
        Some(Value::Object(Rc::new(o)))
    }

    /// All of it as one record of lists, as `door.records` reads.
    pub fn value(&self) -> Value {
        let mut o = kvell_rules::value::Object::new();
        for (name, rows) in &self.lists {
            o.set(name, Value::Array(Rc::clone(rows)));
        }
        Value::Object(Rc::new(o))
    }
}

/// What a change puts back when it is refused (memoryDoor's `atomically`): the records, who touched what,
/// who is chosen and what was removed, and the history's length. The clock and the count of ids made
/// are never put back, as memoryDoor never puts them back.
#[derive(Clone, Default)]
pub struct Kept {
    pub records: Lists,
    pub touched: Ordered,
    pub chosen: Ordered,
    pub removed: Ordered,
}

/// Where `Kept` was, to go back to: the lists as they were (shared), and each map's place in its journal.
pub struct KeptMark {
    records: Lists,
    at: [(usize, usize); 3],
}

impl Kept {
    /// A mark to go back to, at a cost that doesn't grow with what is kept. Every mark is either gone back
    /// to (`back`) or let go (`release`), the last made first.
    pub fn mark(&mut self) -> KeptMark {
        KeptMark {
            records: self.records.clone(),
            at: [self.touched.mark(), self.chosen.mark(), self.removed.mark()],
        }
    }

    /// Everything as it was at `mark`.
    pub fn back(&mut self, mark: KeptMark) {
        self.records = mark.records;
        self.touched.back(mark.at[0]);
        self.chosen.back(mark.at[1]);
        self.removed.back(mark.at[2]);
    }

    /// `mark` let go, what changed since kept.
    pub fn release(&mut self, mark: KeptMark) {
        self.touched.release(mark.at[0].1);
        self.chosen.release(mark.at[1].1);
        self.removed.release(mark.at[2].1);
    }
}
