//! What the keeper holds, in memoryDoor's own shapes, so what one keeps the other opens: the records,
//! list by list, in the order they were given and added; and its maps (who touched what and when, who is
//! chosen to open each location, what was removed and where it was), each in the order a JavaScript Map
//! keeps (a key set again stays in its place; one deleted and set again goes last).

use std::collections::HashMap;
use std::rc::Rc;

use kvell_rules::Value;
use kvell_rules::json::encode;
use kvell_rules::value::list;

/// Salesforce's objects and the lists memoryDoor keeps them in, in its order (LISTS).
pub const LISTS: [(&str, &str); 18] = [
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
];

/// The list an object's records are kept in, when it is one of Kvell's objects.
pub fn list_of(object: &Value) -> Option<&'static str> {
    let o = object.as_str()?;
    LISTS.iter().find(|(name, _)| *name == o).map(|(_, l)| *l)
}

/// A map in a JavaScript Map's order, its keys compared as a Map compares them (text "5" is not the
/// number 5).
#[derive(Clone, Default)]
pub struct Ordered {
    at: HashMap<String, usize>,
    items: Vec<(Value, Value)>,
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
            Some(&i) => self.items[i].1 = value,
            None => {
                self.at.insert(k, self.items.len());
                self.items.push((key, value));
            }
        }
    }

    /// As `map.delete(key)`: a key set again later goes last.
    pub fn delete(&mut self, key: &Value) {
        if let Some(i) = self.at.remove(&encode(key)) {
            self.items.remove(i);
            for at in self.at.values_mut() {
                if *at > i {
                    *at -= 1;
                }
            }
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
#[derive(Clone, Default)]
pub struct Lists {
    lists: Vec<(String, Vec<Value>)>,
}

impl Lists {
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
                out.lists.push((name.to_string(), rows));
            }
        }
        for (_, name) in LISTS {
            if !out.lists.iter().any(|(n, _)| n == name) {
                out.lists.push((name.to_string(), Vec::new()));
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
                self.lists.push((name.to_string(), Vec::new()));
                self.lists.len() - 1
            }
        };
        &mut self.lists[at].1
    }

    pub fn names(&self) -> Vec<String> {
        self.lists.iter().map(|(n, _)| n.clone()).collect()
    }

    /// All of it as one record of lists, as `door.records` reads.
    pub fn value(&self) -> Value {
        let mut o = kvell_rules::value::Object::new();
        for (name, rows) in &self.lists {
            o.set(name, list(rows.clone()));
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
