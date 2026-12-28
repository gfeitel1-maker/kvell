//! The history, held compactly (CLOUD-7): each entry as the JSON text it is kept in, with the few fields
//! the keeper finds entries by (id, location, group, who made it, when, what it undoes) read out once and
//! shared between entries. An entry is read whole from its text only when it is wanted whole, so a
//! center's years of history cost about what they cost written down.

use std::collections::HashSet;
use std::rc::Rc;

use kvell_rules::Value;
use kvell_rules::json::{parse, stringify};
use kvell_rules::value::{list, record};

/// One entry of the history.
#[derive(Clone)]
pub struct Entry {
    id: Value,
    location: Value,
    group: Value,
    by_id: Value,
    at: Value,
    undoes: Value,
    text: Rc<str>,
}

impl Entry {
    /// A field of the entry, as `entry[key]` reads it: the ones it is found by straight away, any other
    /// from its text.
    pub fn get(&self, key: &str) -> Value {
        match key {
            "id" => self.id.clone(),
            "location" => self.location.clone(),
            "group" => self.group.clone(),
            "byId" => self.by_id.clone(),
            "at" => self.at.clone(),
            "undoes" => self.undoes.clone(),
            _ => self.whole().get(key),
        }
    }

    /// The entry whole, as it was written.
    pub fn whole(&self) -> Value {
        parse(&self.text).unwrap_or(Value::Null)
    }
}

/// The history, oldest first.
///
/// While a mark is open (`mark`), every entry written over in place (HIST-27: an erasure rewrites the
/// entries it cleans) is kept in `journal` as it was, so going back to the mark puts it back; the journal
/// is let go when the last mark is.
#[derive(Clone, Default)]
pub struct History {
    entries: Vec<Entry>,
    /// The text of the fields entries are found by, one copy of each (a location, who, a group).
    shared: HashSet<Rc<str>>,
    /// Each entry written over since the oldest open mark, with its place, as it was.
    journal: Vec<(usize, Entry)>,
    marks: usize,
}

/// Where the history was, to go back to: how many entries, its place in the journal, and how many marks
/// were open before it.
pub struct HistoryMark {
    len: usize,
    journal: usize,
    depth: usize,
}

impl History {
    /// A mark to go back to, at a cost that doesn't grow with the history. Every mark is either gone back
    /// to (`back`) or let go (`release`), the last made first.
    pub fn mark(&mut self) -> HistoryMark {
        self.marks += 1;
        HistoryMark {
            len: self.entries.len(),
            journal: self.journal.len(),
            depth: self.marks - 1,
        }
    }

    /// The history as it was at `mark`: each entry written over since put back, last first, and those
    /// added since gone.
    pub fn back(&mut self, mark: HistoryMark) {
        while self.journal.len() > mark.journal {
            let Some((at, was)) = self.journal.pop() else {
                break;
            };
            if let Some(slot) = self.entries.get_mut(at) {
                *slot = was;
            }
        }
        self.entries.truncate(mark.len);
        self.release(mark);
    }

    /// `mark` let go (and any made after it): the journal with it, once no mark is open.
    pub fn release(&mut self, mark: HistoryMark) {
        self.marks = mark.depth;
        if self.marks == 0 {
            self.journal.clear();
        }
    }

    /// The entry at `at` written over by `entry` (HIST-27), its fields found by read again; the one it
    /// replaces kept while a mark is open.
    pub fn replace(&mut self, at: usize, entry: &Value) {
        let new = self.entry_of(entry);
        if let Some(slot) = self.entries.get_mut(at) {
            let was = std::mem::replace(slot, new);
            if self.marks > 0 {
                self.journal.push((at, was));
            }
        }
    }

    /// The JSON text entry `at` is kept as.
    pub fn text_at(&self, at: usize) -> Option<&str> {
        self.entries.get(at).map(|e| &*e.text)
    }

    /// The JSON text of every entry, oldest first, shared with what is kept.
    pub fn texts(&self) -> Vec<Rc<str>> {
        self.entries.iter().map(|e| Rc::clone(&e.text)).collect()
    }

    /// ACCESS-48: every entry at `location` gone, as a removed location's history goes with it.
    pub fn drop_at(&mut self, location: &Value) {
        self.entries.retain(|e| !e.location.same(location));
    }

    pub fn iter(&self) -> std::slice::Iter<'_, Entry> {
        self.entries.iter()
    }

    /// `entry` added last: written down as JSON keeps it.
    pub fn push(&mut self, entry: &Value) {
        let e = self.entry_of(entry);
        self.entries.push(e);
    }

    /// `entry` as it is kept: its JSON text, and the fields it is found by read out.
    fn entry_of(&mut self, entry: &Value) -> Entry {
        let text: Rc<str> = Rc::from(stringify(entry).unwrap_or_else(|| "null".into()));
        let id = entry.get("id");
        let location = self.share(entry.get("location"));
        let group = self.share(entry.get("group"));
        let by_id = self.share(entry.get("byId"));
        let at = entry.get("at");
        let undoes = entry.get("undoes");
        Entry {
            id,
            location,
            group,
            by_id,
            at,
            undoes,
            text,
        }
    }

    fn share(&mut self, v: Value) -> Value {
        match v {
            Value::String(s) => match self.shared.get(&s) {
                Some(one) => Value::String(Rc::clone(one)),
                None => {
                    self.shared.insert(Rc::clone(&s));
                    Value::String(s)
                }
            },
            other => other,
        }
    }

    /// The entries from `from` on, whole, as `door.history` reads them; none when there are fewer.
    pub fn from(&self, from: usize) -> Option<Value> {
        let rest = self.entries.get(from..)?;
        Some(list(rest.iter().map(Entry::whole).collect()))
    }

    /// The entries at `location` from `from` until `to` (ms, as `Date.parse` reads `at`), newest first, of
    /// the areas given (any when none), at most `most` (CLOUD-7: what host.ts's changesSince and
    /// loadHistory show, found here so nothing holds the history whole):
    /// { entries, more: whether there were more, undone: the ids of those found that an entry undoes }.
    pub fn find(
        &self,
        location: &Value,
        from: f64,
        to: Option<f64>,
        areas: Option<&[Value]>,
        most: usize,
    ) -> Value {
        let mut found: Vec<Value> = Vec::new();
        let mut more = false;
        for e in self.entries.iter().rev() {
            if !e.location.same(location) {
                continue;
            }
            let Some(at) = e.at.as_str().and_then(crate::time::parse) else {
                continue;
            };
            if !(at >= from && to.is_none_or(|to| at < to)) {
                continue;
            }
            let whole = e.whole();
            if let Some(areas) = areas {
                let area = whole.get("area");
                if !areas.iter().any(|a| a.same(&area)) {
                    continue;
                }
            }
            if found.len() == most {
                more = true;
                break;
            }
            found.push(whole);
        }
        let undoes: HashSet<&str> = self
            .entries
            .iter()
            .filter_map(|e| e.undoes.as_str())
            .collect();
        let undone = found
            .iter()
            .map(|e| e.get("id"))
            .filter(|id| id.as_str().is_some_and(|id| undoes.contains(id)))
            .collect();
        record(vec![
            ("entries", list(found)),
            ("more", Value::Bool(more)),
            ("undone", list(undone)),
        ])
    }

    /// The same as JSON text, straight from what is kept (no entry read whole).
    pub fn text_from(&self, from: usize) -> Option<String> {
        let rest = self.entries.get(from..)?;
        let mut out =
            String::with_capacity(rest.iter().map(|e| e.text.len() + 1).sum::<usize>() + 2);
        out.push('[');
        for (i, e) in rest.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push_str(&e.text);
        }
        out.push(']');
        Some(out)
    }
}
