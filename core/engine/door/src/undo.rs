//! Undo (R15, HIST-8), as memoryDoor's: by the admin who made the change only, once, never over a newer
//! change, never an undo, a send, a file opened, a location added or who can open one. What the change
//! removed comes back with new ids, and what pointed at them points at the new ones.

use kvell_rules::Value;
use kvell_rules::value::{Object, list, record, text};

use crate::change::{entry, obj};
use crate::kept::list_of;
use crate::numbers::NUMBER;
use crate::people_and_access::IN_PEOPLE_AND_ACCESS;
use crate::{Door, Host, Step, changed, refused};

const UNDONE: &str = "Nothing was undone.";
const ONLY_HERE: &str = " Put back here only: their other jobs keep the change.";

/// "A change" with its first letter small, as memoryDoor's lowerFirst ("a change" when there is none).
fn lower_first(s: &str) -> String {
    let mut chars = s.chars();
    match chars.next() {
        None => "a change".into(),
        // JavaScript lowers the first UTF-16 unit; half of a pair stays as it is.
        Some(c) if c.len_utf16() == 2 => s.to_string(),
        Some(c) => c.to_lowercase().chain(chars).collect(),
    }
}

impl<H: Host> Door<H> {
    pub(crate) fn undo(&mut self, done_id: &Value, location: &Value) -> Step<Value> {
        self.arrive(location, UNDONE)?;
        let Some(done) = self
            .history
            .iter()
            .find(|e| e.get("id").same(done_id))
            .map(crate::history::Entry::whole)
        else {
            return refused("That change isn't in the history any more, so it can't be undone.");
        };
        if !done.get("location").same(&self.here) {
            return refused(format!(
                "That belongs to another {}. {UNDONE}",
                self.word("location", "location")
            ));
        }
        if !done.get("byId").same(&self.actor) {
            return refused("Only the admin who made a change can undo it.");
        }
        if done.get("action").is("Sent") {
            return refused(format!(
                "Sent {} can't be taken back.",
                self.word("messages", "messages")
            ));
        }
        if done.get("undoes").truthy() {
            return refused("An undo can't be undone.");
        }
        if done
            .get("group")
            .as_str()
            .is_some_and(|g| g.starts_with("file:"))
        {
            return refused("Opening a Kvell file can't be undone.");
        }
        let id = done.get("id");
        if self.history.iter().any(|e| e.get("undoes").same(&id)) {
            return refused("That change was already undone.");
        }
        self.undoes_no_erasure(&done)?; // HIST-28
        self.undoes_no_move(&done)?;
        let records = done.get("records");
        let records = records.as_array().unwrap_or(&[]);
        if records
            .iter()
            .any(|r| r.get("o").is("Kvell_Center__c") && r.get("op").is("create"))
        {
            return refused(format!(
                "Adding a {} can't be undone. An empty one can be removed in Setup.",
                self.word("location", "location")
            ));
        }
        // HIST-8 (D288): undoing an add would remove a teacher or a room, so every keeper refuses it.
        let added = |o: &str| {
            records
                .iter()
                .any(|r| r.get("o").is(o) && r.get("op").is("create"))
        };
        match (added("Kvell_Teacher__c"), added("Kvell_Room__c")) {
            (true, true) => {
                return refused(format!(
                    "Adding {} or {} can't be undone. Make them inactive instead.",
                    self.word("teachers", "teachers"),
                    self.word("rooms", "rooms")
                ));
            }
            (true, false) => {
                return refused(format!(
                    "Adding {} can't be undone. Make them inactive instead.",
                    self.a_word("teacher", "teacher")
                ));
            }
            (false, true) => {
                return refused(format!(
                    "Adding {} can't be undone. Make it inactive instead.",
                    self.a_word("room", "room")
                ));
            }
            _ => {}
        }
        if records.iter().any(|r| r.get("op").is("whoOpens")) {
            if self.access.is_some() {
                return refused(format!("{IN_PEOPLE_AND_ACCESS} {UNDONE}"));
            }
            return refused("That can't be undone here. You can change it in Setup.");
        }
        self.stay(&done.get("records"), UNDONE)?;
        let since = crate::time::parse(&done.get("at").to_text()).unwrap_or(f64::NAN);
        let mut remade = Object::new();
        let mut touched: Vec<Object> = Vec::new();
        for r in records.iter().rev() {
            let o = r.get("o");
            let Some(l) = list_of(&o) else {
                return refused("That change can't be undone.");
            };
            let o = o.to_text();
            let (rid, name) = (r.get("id"), r.get("name"));
            let remapped = |v: &Value| match v.as_str().and_then(|s| remade.get(s)) {
                Some(id) => id.clone(),
                None => v.clone(),
            };
            match r.get("op").as_str().unwrap_or("") {
                op @ ("create" | "update") => {
                    let current = self.held(l, &rid, &name.to_text(), UNDONE)?;
                    let before = r.get("before");
                    if op == "update"
                        && o == "Kvell_Teacher__c"
                        && before.as_object().is_some_and(|b| b.has(NUMBER))
                    {
                        let held = current.get(NUMBER);
                        self.number_stays(&before.get(NUMBER), &rid, &held, UNDONE)?;
                    }
                    if self.modified(&current).gt(&Value::Number(since)) {
                        return changed(self.changed_text(&current, &name.to_text(), UNDONE));
                    }
                    if op == "create" {
                        self.remove(l, &rid);
                        let after = r.get("after").or_else(obj(Object::new()));
                        touched.push(entry(&o, rid, "delete", name, after, Value::Null));
                    } else {
                        let mut now = Object::new();
                        let mut back = Object::new();
                        for (field, value) in before
                            .as_object()
                            .map(|b| b.entries().collect::<Vec<_>>())
                            .unwrap_or_default()
                        {
                            self.not_who_opens(&o, field, UNDONE)?;
                            now.set(field, current.get(field).or_else(Value::Null));
                            let mut value = remapped(value);
                            if o == "Kvell_Teacher__c" && field == NUMBER {
                                value = self.number_set(&value, &rid, &current.get(field))?;
                            }
                            back.set(field, value);
                        }
                        self.write(l, &rid, &back)?;
                        touched.push(entry(&o, rid, "update", name, obj(now), before));
                    }
                }
                "delete" => {
                    let mut fields = Object::new();
                    let before = r.get("before");
                    for (field, value) in before
                        .as_object()
                        .map(|b| b.entries().collect::<Vec<_>>())
                        .unwrap_or_default()
                    {
                        fields.set(field, remapped(value));
                    }
                    let pair = match o.as_str() {
                        "Kvell_Special_Day_Room__c" => Some(("Special_Day__c", "Room__c")),
                        "Kvell_Room_Age_Group__c" => Some(("Room__c", "Age_Group__c")),
                        _ => None,
                    };
                    if let Some((a, b)) = pair {
                        let f = |k: &str| fields.get(k).cloned().unwrap_or_default().to_text();
                        let key = text(&format!("{}:{}", f(a), f(b)));
                        fields.set("Unique_Key__c", key);
                    }
                    if o == "Kvell_Cover__c" {
                        self.stand_in_back_on_undo(&fields)?;
                    }
                    let made = self.insert(&o, l, &fields)?;
                    if let Some(old) = rid.as_str() {
                        remade.set(old, made.clone());
                    }
                    touched.push(entry(&o, made, "create", name, Value::Null, obj(fields)));
                }
                _ => {}
            }
        }
        // DATA-81: said to whoever undid it, and in no history.
        let stays = records.iter().any(|r| self.stays_at_others(r));
        let label = lower_first(&done.get("label").to_text());
        let touched = list(touched.into_iter().map(obj).collect());
        let entry_id = self.log(
            text(&format!("Undid: {label}")),
            done.get("area"),
            text("Undone"),
            done.get("group"),
            touched.clone(),
            id,
            Value::Undefined,
        );
        Ok(record(vec![
            ("ok", Value::Bool(true)),
            ("entryId", text(&entry_id)),
            (
                "said",
                text(&format!(
                    "Undone: {label}.{}",
                    if stays { ONLY_HERE } else { "" }
                )),
            ),
            ("touched", touched),
        ]))
    }
}

#[cfg(test)]
mod tests {
    use super::lower_first;

    #[test]
    fn a_label_is_said_with_its_first_letter_small() {
        assert_eq!(lower_first("Added Rosa"), "added Rosa");
        assert_eq!(lower_first(""), "a change");
        assert_eq!(lower_first("\u{10400}x"), "\u{10400}x");
    }
}
