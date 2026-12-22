//! Erasing a person's details (HIST-25 to HIST-31, D282, D291), as memoryDoor's: only by a Kvell
//! overseer (ACCESS-52), only of someone already inactive with nothing planned from today on, and only
//! with their name typed. Their record, what they wrote or were written, their name in other text, and
//! every stored label and value of the history are cleaned, all or nothing; the history keeps its
//! entries, dates and makers, and gains one line without a name. Never undone (HIST-28), and nothing is
//! changed or sent for the person after (HIST-29, DATA-67).

use kvell_rules::Value;
use kvell_rules::json::stringify;
use kvell_rules::value::{Object, is_space, list, number, record, text, trim};

use crate::change::{entry, obj};
use crate::kept::{LISTS, list_of};
use crate::numbers::NUMBER;
use crate::place::{names_many, names_one};
use crate::{Door, Host, Step, Stop, changed, refused};

/// What an erased person is called everywhere.
pub(crate) const FORMER: &str = "Former teacher";
pub(crate) const ERASED: &str = "Erased__c";
/// HIST-25: the line the history gains, with no name in it; its group marks the entry no Undo may touch.
const ERASE_LABEL: &str = "Erased a person's details";
pub(crate) const ERASE_GROUP: &str = "erase";
const NOTHING_ERASED: &str = "Nothing was erased.";
/// Taken out of the person's own record (the one the person is, DATA-67).
pub(crate) const PERSON_FIELDS: [&str; 5] = [
    "Name",
    "Email__c",
    "Mobile__c",
    NUMBER,
    "Preferred_Channel__c",
];
/// HIST-26: what the person's own records hold of them, taken out whole.
const OWNED_TEXT: [(&str, &[&str]); 3] = [
    ("Kvell_Absence__c", &["Reason__c"]),
    ("Kvell_Request__c", &["Text__c", "From__c"]),
    (
        "Kvell_Message__c",
        &[
            "Subject__c",
            "Body__c",
            "Kvell_Text__c",
            "Before__c",
            "Result__c",
        ],
    ),
];
/// HIST-30: where else a person's name may be written, in text anyone typed or a message was made of.
const NAMED_IN: [(&str, &[&str]); 11] = [
    (
        "Kvell_Message__c",
        &[
            "Subject__c",
            "Body__c",
            "Kvell_Text__c",
            "Before__c",
            "Result__c",
        ],
    ),
    ("Kvell_Message_Template__c", &["Subject__c", "Body__c"]),
    ("Kvell_Override__c", &["Note__c"]),
    ("Kvell_Program__c", &["Name", "Place__c"]),
    ("Kvell_Special_Day__c", &["Name"]),
    ("Kvell_Room__c", &["Name"]),
    ("Kvell_Age_Group__c", &["Name"]),
    ("Kvell_Meeting__c", &["Label__c"]),
    ("Kvell_Absence__c", &["Reason__c"]),
    ("Kvell_Request__c", &["Text__c", "From__c", "Kind__c"]),
    ("Kvell_Daily_Count__c", &["Source__c"]),
];
const NOT_FOR_ERASED: &str = "That is for a person whose details were erased, so nothing can be changed for them. Nothing was saved.";
const NOT_UNDONE_ERASED: &str = "That change belongs to a person whose details were erased, so it can't be undone. Nothing was undone.";
const NOT_UNDONE_ERASING: &str = "Erasing a person's details can't be undone. Nothing was undone.";
/// HIST-30: what an email address or a mobile number is written as once taken out.
const REMOVED: &str = "(removed)";

fn fields_of(table: &[(&str, &'static [&'static str])], o: &str) -> &'static [&'static str] {
    table
        .iter()
        .find(|(x, _)| *x == o)
        .map_or(&[], |(_, fields)| fields)
}

/// `String(v ?? '')`.
fn js_text(v: &Value) -> String {
    if v.is_nullish() {
        String::new()
    } else {
        v.to_text()
    }
}

/// Text with every run of white space (JavaScript's `\s`) written as one space.
fn squeezed(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut space = false;
    for c in s.chars() {
        if is_space(c) {
            if !space {
                out.push(' ');
            }
            space = true;
        } else {
            out.push(c);
            space = false;
        }
    }
    out
}

/// A person's name as it is compared: spaces squeezed, letter case ignored.
pub(crate) fn same_name(a: &Value, b: &Value) -> bool {
    let key = |v: &Value| squeezed(trim(&js_text(v))).to_lowercase();
    key(a) == key(b)
}

/// A letter or a number (`[\p{L}\p{N}]`), as near as Rust's own tables tell it without a crate:
/// alphabetic (letters, letter numbers, and the marks and symbols Unicode counts as alphabetic) or numeric.
fn word_char(c: char) -> bool {
    c.is_alphabetic() || c.is_numeric()
}

/// A character as a regular expression with the `iu` flags compares it: by Unicode's simple case
/// folding, here its lower case when that is one character, and the few folds lower case doesn't make.
fn fold(c: char) -> char {
    match c {
        'ſ' => 's',
        'ς' => 'σ',
        '\u{345}' | '\u{1fbe}' => 'ι',
        'ϐ' => 'β',
        'ϑ' => 'θ',
        'ϕ' => 'φ',
        'ϖ' => 'π',
        'ϰ' => 'κ',
        'ϱ' => 'ρ',
        'ϵ' => 'ε',
        'ẛ' => 'ṡ',
        _ => {
            let mut lower = c.to_lowercase();
            match (lower.next(), lower.next()) {
                (Some(x), None) => x,
                _ => c,
            }
        }
    }
}

/// Whether `pattern` is written at `at` in `chars`, ignoring letter case: where it ends.
fn literal_at(chars: &[char], at: usize, pattern: &[char]) -> Option<usize> {
    let end = at + pattern.len();
    (end <= chars.len()
        && chars[at..end]
            .iter()
            .zip(pattern)
            .all(|(a, b)| a == b || fold(*a) == fold(*b)))
    .then_some(end)
}

/// `text` with every match `found` finds, scanning left to right as a global regular expression does,
/// written `with`; a match counts only when the character before it isn't `before` and the one after it
/// isn't `after`.
fn replace_all(
    text: &str,
    found: impl Fn(&[char], usize) -> Option<usize>,
    before: impl Fn(char) -> bool,
    after: impl Fn(char) -> bool,
    with: &str,
) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut out = String::with_capacity(text.len());
    let mut at = 0;
    while at < chars.len() {
        let here = (at == 0 || !before(chars[at - 1]))
            .then(|| found(&chars, at))
            .flatten()
            .filter(|&end| end > at && chars.get(end).is_none_or(|&c| !after(c)));
        match here {
            Some(end) => {
                out.push_str(with);
                at = end;
            }
            None => {
                out.push(chars[at]);
                at += 1;
            }
        }
    }
    out
}

/// HIST-30: `text` with the person's full name (whole, never inside a longer word, ignoring letter case)
/// written "Former teacher", and their email address and mobile, where written whole, "(removed)".
/// `names` false leaves the name (another teacher has it, or it is one word). As memoryDoor's `takeOut`.
pub(crate) fn take_out(
    text: &str,
    name: &Value,
    email: &Value,
    mobile: &Value,
    names: bool,
) -> String {
    let mut out = text.to_string();
    if out.is_empty() {
        return out;
    }
    let mail: Vec<char> = trim(&js_text(email)).chars().collect();
    if !mail.is_empty() {
        out = replace_all(
            &out,
            |chars, at| literal_at(chars, at, &mail),
            |c| word_char(c) || "._%+@-".contains(c),
            |c| word_char(c) || "_%+@-".contains(c),
            REMOVED,
        );
    }
    let phone: Vec<char> = trim(&js_text(mobile)).chars().collect();
    if !phone.is_empty() {
        out = replace_all(
            &out,
            |chars, at| literal_at(chars, at, &phone),
            |c| c.is_ascii_digit(),
            |c| c.is_ascii_digit(),
            REMOVED,
        );
    }
    let whole = js_text(name);
    let words: Vec<Vec<char>> = trim(&whole)
        .split(is_space)
        .filter(|w| !w.is_empty())
        .map(|w| w.chars().collect())
        .collect();
    if names && words.len() > 1 {
        // The words, each joined to the next by one or more spaces.
        let found = |chars: &[char], at: usize| {
            let mut end = literal_at(chars, at, &words[0])?;
            for word in &words[1..] {
                let start = end;
                while chars.get(end).is_some_and(|&c| is_space(c)) {
                    end += 1;
                }
                if end == start {
                    return None;
                }
                end = literal_at(chars, end, word)?;
            }
            Some(end)
        };
        out = replace_all(&out, found, word_char, word_char, FORMER);
    }
    out
}

/// `value` with `take` applied to every text in it, at any depth (keys are never text anyone typed).
fn throughout(value: &Value, take: &dyn Fn(&str) -> String) -> Value {
    match value {
        Value::String(s) => text(&take(s)),
        Value::Array(items) => list(items.iter().map(|x| throughout(x, take)).collect()),
        Value::Object(o) => {
            let mut out = Object::new();
            for (k, x) in o.entries() {
                out.set(k, throughout(x, take));
            }
            obj(out)
        }
        other => other.clone(),
    }
}

/// Every text in `value`, for finding a record id in an entry.
fn strings_in(value: &Value, into: &mut Vec<Value>) {
    match value {
        Value::String(_) => into.push(value.clone()),
        Value::Array(items) => items.iter().for_each(|x| strings_in(x, into)),
        Value::Object(o) => o.entries().for_each(|(_, x)| strings_in(x, into)),
        _ => {}
    }
}

/// The ids named where a step names a record, as `forNobodyErased` gathers them.
fn named_ids(v: &Value, key: Option<&str>, into: &mut Vec<Value>) {
    match v {
        Value::String(s) => {
            if key.is_some_and(names_one) && !s.is_empty() {
                into.push(v.clone());
            }
        }
        Value::Array(items) => {
            let many = key.is_some_and(names_many);
            for x in items.iter() {
                named_ids(x, if many { Some("id") } else { None }, into);
            }
        }
        Value::Object(o) => {
            for (k, x) in o.entries() {
                named_ids(x, Some(k), into);
            }
        }
        _ => {}
    }
}

fn has(set: &[Value], v: &Value) -> bool {
    set.iter().any(|x| x.same_zero(v))
}

/// True when `r` is a record that belongs to, or stands in for, someone erased.
fn of_erased(r: &Value, gone: &[Value]) -> bool {
    has(gone, &r.get("Id"))
        || has(gone, &r.get("Teacher__c"))
        || has(gone, &r.get("Stands_In_For__c"))
}

/// DATA-67: that a person is erased is only ever set by erasing them, or by a file that says so.
pub(crate) fn not_erased_by_hand(o: &str, field: &str, nothing: &str) -> Step<()> {
    if o == "Kvell_Teacher__c" && field == ERASED {
        return refused(format!("That can't be set here. {nothing}"));
    }
    Ok(())
}

/// FILE-22: a Kvell file's erased person comes in with no details, whatever the file says of them.
pub(crate) fn as_erased(fields: &mut Object) {
    for f in PERSON_FIELDS {
        fields.set(f, Value::Null);
    }
    fields.set("Name", text(FORMER));
    // Counted in past weeks only by a date they left on; active with no such date is not kept active.
    let left = fields
        .get("Active__c")
        .cloned()
        .unwrap_or_default()
        .truthy()
        && fields
            .get("Inactive_From__c")
            .cloned()
            .unwrap_or_default()
            .truthy();
    fields.set("Active__c", Value::Bool(left));
    fields.set(ERASED, Value::Bool(true));
}

/// A record's values (or a list's items, by their places) with the fields `wipe` names emptied, as
/// memoryDoor's `empty`; anything else as it is.
fn emptied(v: &Value, wipe: &[&str]) -> Value {
    let entries: Vec<(String, Value)> = match v {
        Value::Object(o) => o
            .entries()
            .map(|(k, x)| (k.to_string(), x.clone()))
            .collect(),
        Value::Array(items) => items
            .iter()
            .enumerate()
            .map(|(i, x)| (i.to_string(), x.clone()))
            .collect(),
        other => return other.clone(),
    };
    let mut out = Object::new();
    for (k, x) in entries {
        let x = if wipe.contains(&k.as_str()) {
            Value::Null
        } else {
            x
        };
        out.set(&k, x);
    }
    obj(out)
}

impl<H: Host> Door<H> {
    /// The teachers that are erased.
    fn erased_ids(&self) -> Vec<Value> {
        self.kept
            .records
            .get("teachers")
            .iter()
            .filter(|t| t.get(ERASED).truthy())
            .map(|t| t.get("Id"))
            .collect()
    }

    /// DATA-67, HIST-29: a change that names a person erased, or a record of theirs, is refused.
    pub(crate) fn for_nobody_erased(&self, named: &Value) -> Step<()> {
        let gone = self.erased_ids();
        if gone.is_empty() {
            return Ok(());
        }
        let mut ids = Vec::new();
        named_ids(named, None, &mut ids);
        for id in &ids {
            if has(&gone, id) {
                return refused(NOT_FOR_ERASED);
            }
            for (_, l) in LISTS {
                if self
                    .kept
                    .records
                    .get(l)
                    .iter()
                    .any(|r| r.get("Id").same(id) && of_erased(r, &gone))
                {
                    return refused(NOT_FOR_ERASED);
                }
            }
        }
        Ok(())
    }

    /// HIST-28: Undo of an erasure, or of a change belonging to a person erased, is refused.
    pub(crate) fn undoes_no_erasure(&self, done: &Value) -> Step<()> {
        if done.get("group").is(ERASE_GROUP) {
            return refused(NOT_UNDONE_ERASING);
        }
        let gone = self.erased_ids();
        if gone.is_empty() {
            return Ok(());
        }
        let records = done.get("records");
        let theirs = records.as_array().unwrap_or(&[]).iter().any(|r| {
            let mut said = Vec::new();
            strings_in(r, &mut said);
            if said.iter().any(|v| has(&gone, v)) {
                return true;
            }
            let l = list_of(&r.get("o")).unwrap_or("teachers");
            let id = r.get("id");
            self.kept
                .records
                .get(l)
                .iter()
                .any(|x| x.get("Id").same(&id) && of_erased(x, &gone))
        });
        if theirs {
            return refused(NOT_UNDONE_ERASED);
        }
        Ok(())
    }

    /// HIST-29: a message for a person erased is never sent; the refusal's words, if one is.
    pub(crate) fn sends_to_erased(&self, ids: &[Value]) -> Option<String> {
        let gone = self.erased_ids();
        let to_erased = ids.iter().any(|id| {
            let teacher = self
                .find("messages", id)
                .map(|m| m.get("Teacher__c"))
                .unwrap_or_default();
            has(&gone, &teacher)
        });
        to_erased.then(|| {
            let message = self.word("message", "message");
            let which = if ids.len() == 1 {
                format!("that {message} is")
            } else {
                format!("a {message} is")
            };
            format!("Nothing was sent: {which} for a person whose details were erased.")
        })
    }

    /// What is planned for `t` from `today` on, in words ("2 covers from today on and a one-day change"),
    /// or nothing.
    fn planned(&self, t: &Value, today: &Value) -> String {
        let id = t.get("Id");
        let rows = |l: &str| self.kept.records.get(l);
        let up_to = |r: &Value| {
            let until = r.get("Effective_Until__c");
            !until.truthy() || until.ge(today)
        };
        let count =
            |l: &str, keep: &dyn Fn(&Value) -> bool| rows(l).iter().filter(|r| keep(r)).count();
        let found: Vec<String> = [
            (
                count("covers", &|c| {
                    (c.get("Teacher__c").same(&id) || c.get("Stands_In_For__c").same(&id))
                        && c.get("Date__c").ge(today)
                }),
                "a cover from today on",
                "covers from today on",
            ),
            (
                count("usualBlocks", &|b| {
                    b.get("Teacher__c").same(&id) && up_to(b)
                }),
                "a usual schedule block",
                "usual schedule blocks",
            ),
            (
                count("requests", &|r| {
                    r.get("Teacher__c").same(&id) && r.get("Status__c").is("New")
                }),
                "an open time-off request",
                "open time-off requests",
            ),
            (
                count("meetings", &|m| m.get("Teacher__c").same(&id) && up_to(m)),
                "a meeting place",
                "meeting places",
            ),
            (
                count("dayChanges", &|d| {
                    d.get("Teacher__c").same(&id) && d.get("Date__c").ge(today)
                }),
                "a one-day change",
                "one-day changes",
            ),
        ]
        .into_iter()
        .filter(|(n, _, _)| *n > 0)
        .map(|(n, one, many)| {
            if n == 1 {
                one.to_string()
            } else {
                format!("{n} {many}")
            }
        })
        .collect();
        match found.split_last() {
            Some((last, rest)) if !rest.is_empty() => format!("{} and {last}", rest.join(", ")),
            _ => found.join(""),
        }
    }

    /// The ids of the records of `o` (in `l`) the person `id` owns: theirs, a request from their email
    /// address, and any the history at this location says was theirs.
    fn owned_by(&self, o: &str, l: &str, id: &Value, mail: &str) -> Vec<Value> {
        let mut ids: Vec<Value> = self
            .kept
            .records
            .get(l)
            .iter()
            .filter(|r| {
                r.get("Teacher__c").same(id)
                    || (o == "Kvell_Request__c"
                        && !mail.is_empty()
                        && js_text(&r.get("From__c")).to_lowercase().contains(mail))
            })
            .map(|r| r.get("Id"))
            .collect();
        for e in self.history.iter() {
            if !e.get("location").same(&self.here) {
                continue;
            }
            for r in e.get("records").as_array().unwrap_or(&[]) {
                if r.get("o").is(o)
                    && (r.get("before").get("Teacher__c").same(id)
                        || r.get("after").get("Teacher__c").same(id))
                {
                    ids.push(r.get("id"));
                }
            }
        }
        ids
    }

    /// HIST-25 to HIST-31 (D282, D291): a person's details taken out, all or nothing. Everything is worked
    /// out first; nothing is written until all of it is.
    pub(crate) fn erase(&mut self, change: &Value, seen: f64) -> Step<Value> {
        self.arrive(&change.get("location"), NOTHING_ERASED)?;
        if !self.is_overseer(&self.actor) {
            return refused(format!(
                "Only a Kvell overseer can erase a person's details. {NOTHING_ERASED}"
            ));
        }
        let id = change.get("erase");
        self.stay(
            &list(vec![record(vec![("id", id.clone())])]),
            NOTHING_ERASED,
        )?;
        let Some(t) = self.find("teachers", &id) else {
            return refused(format!("That person isn't here any more. {NOTHING_ERASED}"));
        };
        if t.get(ERASED).truthy() {
            return refused(format!(
                "This person's details were already erased. {NOTHING_ERASED}"
            ));
        }
        let name = t.get("Name").to_text();
        if self.modified(&t).gt(&number(seen)) {
            return changed(self.changed_text(&t, &name, NOTHING_ERASED));
        }
        let zone = self.zone();
        let today = text(
            &self
                .host
                .local(self.time, &zone)
                .map(|l| l.date)
                .unwrap_or_default(),
        );
        let from = t.get("Inactive_From__c");
        if t.get("Active__c").truthy() && !(from.truthy() && from.le(&today)) {
            return refused(format!(
                "{name} is still active. Make them inactive first. {NOTHING_ERASED}"
            ));
        }
        let ahead = self.planned(&t, &today);
        if !ahead.is_empty() {
            return refused(format!(
                "{name} still has {ahead}. Take those off first. {NOTHING_ERASED}"
            ));
        }
        let typed = change.get("name");
        if !typed.is_string() || !same_name(&typed, &t.get("Name")) {
            return refused(format!("The name typed doesn't match. {NOTHING_ERASED}"));
        }
        // memoryDoor reads the name's words with `t.Name.trim()`, which a name that isn't text throws on.
        let Value::String(full) = t.get("Name") else {
            return Err(Stop::Fault("t.Name.trim is not a function".into()));
        };

        // Everything is worked out first; nothing is written until all of it is.
        let center = t.get("Center__c");
        let shared = self.kept.records.get("teachers").iter().any(|o| {
            !o.get("Id").same(&id)
                && o.get("Center__c").same(&center)
                && same_name(&o.get("Name"), &t.get("Name"))
        });
        let replace = !shared
            && trim(&full)
                .split(is_space)
                .filter(|w| !w.is_empty())
                .count()
                > 1;
        let (email, mobile, person_name) = (t.get("Email__c"), t.get("Mobile__c"), t.get("Name"));
        let take = |s: &str| take_out(s, &person_name, &email, &mobile, replace);
        let take_value = |v: &Value| match v {
            Value::String(s) if !s.is_empty() => text(&take(s)),
            other => other.clone(),
        };
        let mail = trim(&js_text(&email)).to_lowercase();
        let owned: Vec<(&str, Vec<Value>)> = OWNED_TEXT
            .iter()
            .map(|(o, _)| {
                let l = list_of(&text(o)).unwrap_or("");
                (*o, self.owned_by(o, l, &id, &mail))
            })
            .collect();
        let owns = |o: &str, rid: &Value| {
            owned
                .iter()
                .any(|(x, ids)| *x == o && ids.iter().any(|i| i.same_zero(rid)))
        };

        // The records cleaned, list by list in their order, each row in its place.
        let several = self.centers().len() > 1;
        let mut cleaned: Vec<(String, usize, Value)> = Vec::new();
        for l in self.kept.records.names() {
            let Some(&(o, _)) = LISTS.iter().find(|(_, x)| *x == l) else {
                continue;
            };
            let wiped = fields_of(&OWNED_TEXT, o);
            let texts = fields_of(&NAMED_IN, o);
            if o == "Kvell_Teacher__c" || (wiped.is_empty() && texts.is_empty()) {
                continue;
            }
            for (i, r) in self.kept.records.get(&l).iter().enumerate() {
                if several && !self.location_of(&l, r).same(&self.here) {
                    continue;
                }
                let Some(was) = r.as_object() else { continue };
                let mut next = was.clone();
                let mut moved = false;
                let mut set = |next: &mut Object, field: &str, value: Value| {
                    let now = next.get(field).cloned().unwrap_or_default();
                    let held = if now.is_nullish() {
                        Value::Null
                    } else {
                        now.clone()
                    };
                    if !held.same(&value) && !(now.is_undefined() && value.is_null()) {
                        next.set(field, value);
                        moved = true;
                    }
                };
                if owns(o, &r.get("Id")) {
                    for f in wiped {
                        if was.has(f) {
                            set(&mut next, f, Value::Null);
                        }
                    }
                }
                for f in texts {
                    if let Some(Value::String(s)) = next.get(f).cloned() {
                        set(&mut next, f, text(&take(&s)));
                    }
                }
                if moved {
                    cleaned.push((l.clone(), i, obj(next)));
                }
            }
        }
        let mut person = t.as_object().cloned().unwrap_or_default();
        as_erased(&mut person);
        let person = obj(person);

        // The history's entries at this location, rewritten where anything in them changes (HIST-27).
        let mut entries: Vec<(usize, Value)> = Vec::new();
        for (i, e) in self.history.iter().enumerate() {
            if !e.get("location").same(&self.here) {
                continue;
            }
            let whole = e.whole();
            let Some(records) = whole.get("records").as_array().map(<[Value]>::to_vec) else {
                return Err(Stop::Fault("e.records.map is not a function".into()));
            };
            let mut rewritten = Vec::new();
            for r in &records {
                if r.is_nullish() {
                    return Err(Stop::Fault("Cannot read properties of null".into()));
                }
                let hit = r.get("o").is("Kvell_Teacher__c") && r.get("id").same(&id);
                let o = r.get("o").to_text();
                let wipe: &[&str] = if hit {
                    &PERSON_FIELDS
                } else if owns(&o, &r.get("id")) {
                    fields_of(&OWNED_TEXT, &o)
                } else {
                    &[]
                };
                let mut next = r.as_object().cloned().unwrap_or_default();
                next.set("before", emptied(&r.get("before"), wipe));
                next.set("after", emptied(&r.get("after"), wipe));
                if hit {
                    next.set("name", text(FORMER));
                }
                rewritten.push(throughout(&obj(next), &take));
            }
            let mut next = whole.as_object().cloned().unwrap_or_default();
            next.set("label", take_value(&whole.get("label")));
            next.set("from", take_value(&whole.get("from")));
            next.set("records", list(rewritten));
            let next = obj(next);
            if stringify(&next).as_deref() != self.history.text_at(i) {
                entries.push((i, next));
            }
        }

        // Written all at once from here.
        for (l, i, next) in cleaned {
            let rid = next.get("Id");
            self.kept.records.get_mut(&l)[i] = next;
            self.stamp(rid);
        }
        for x in self.kept.records.get_mut("teachers").iter_mut() {
            if x.get("Id").same(&id) {
                *x = person.clone();
            }
        }
        self.stamp(person.get("Id"));
        for (i, next) in entries {
            let eid = next.get("id");
            self.history.replace(i, &next);
            if !has(&self.rewritten, &eid) {
                self.rewritten.push(eid);
            }
        }
        self.keep_last();
        let erased = list(vec![obj(entry(
            "Kvell_Teacher__c",
            id,
            "erase",
            text(FORMER),
            Value::Null,
            Value::Null,
        ))]);
        let entry_id = self.log(
            text(ERASE_LABEL),
            text("Teachers"),
            text("Removed"),
            text(ERASE_GROUP),
            erased,
            Value::Null,
            Value::Undefined,
        );
        let said = if replace {
            format!("{ERASE_LABEL}.")
        } else {
            let why = if trim(&full).contains(' ') {
                "another teacher here has the same name"
            } else {
                "Kvell can't tell a name of one word from other people's"
            };
            format!(
                "{ERASE_LABEL}. Their name was left in messages, notes and history lines: {why}."
            )
        };
        Ok(record(vec![
            ("ok", Value::Bool(true)),
            ("entryId", text(&entry_id)),
            ("ids", obj(Object::new())),
            ("said", text(&said)),
        ]))
    }
}

#[cfg(test)]
mod tests {
    use super::{same_name, take_out};
    use kvell_rules::Value;
    use kvell_rules::value::text;

    fn take(s: &str, names: bool) -> String {
        take_out(
            s,
            &text("Ana Example"),
            &text(" Ana@Example.com "),
            &text("555-0142"),
            names,
        )
    }

    // HIST-30
    #[test]
    fn an_email_address_is_taken_out_only_where_written_whole_ignoring_letter_case() {
        assert_eq!(
            take("Write ANA@example.COM now", true),
            "Write (removed) now"
        );
        assert_eq!(take("(ana@example.com)", true), "((removed))");
        assert_eq!(take("ana@example.com.", true), "(removed).");
        assert_eq!(take("xana@example.com", true), "xana@example.com");
        assert_eq!(take("x.ana@example.com", true), "x.ana@example.com");
        assert_eq!(take("ana@example.com-x", true), "ana@example.com-x");
        assert_eq!(take("ana@example.comx", true), "ana@example.comx");
        assert_eq!(
            take("ana@example.com,ana@example.com", true),
            "(removed),(removed)"
        );
    }

    // HIST-30
    #[test]
    fn a_mobile_is_taken_out_only_between_other_than_digits() {
        assert_eq!(take("call 555-0142.", true), "call (removed).");
        assert_eq!(take("call 1555-0142", true), "call 1555-0142");
        assert_eq!(take("call 555-01423", true), "call 555-01423");
        assert_eq!(take("a555-0142b", true), "a(removed)b");
    }

    // HIST-30
    #[test]
    fn a_full_name_is_replaced_only_whole_with_any_spaces_between_its_words() {
        assert_eq!(
            take(
                "Ana Examples stay, Mana Example stays, (Ana Example), ANA EXAMPLE's.",
                true
            ),
            "Ana Examples stay, Mana Example stays, (Former teacher), Former teacher's."
        );
        assert_eq!(
            take("ana  example\tand ana\nexample", true),
            "Former teacher\tand Former teacher"
        );
        assert_eq!(take("Ana will return", true), "Ana will return");
        assert_eq!(take("AnaExample", true), "AnaExample");
        assert_eq!(take("Ana Example2", true), "Ana Example2");
        // Left when `names` is false (another teacher has the name, or it is one word).
        assert_eq!(take("Ana Example", false), "Ana Example");
        // One word is never replaced.
        assert_eq!(
            take_out("Ana is out", &text("Ana"), &Value::Null, &Value::Null, true),
            "Ana is out"
        );
    }

    // HIST-30
    #[test]
    fn an_accented_name_is_matched_ignoring_letter_case_and_never_inside_a_longer_word() {
        let name = text("Zoë Ångström");
        let take = |s: &str| take_out(s, &name, &Value::Null, &Value::Null, true);
        assert_eq!(take("ask ZOË ÅNGSTRÖM today"), "ask Former teacher today");
        assert_eq!(take("zoë ångströmé"), "zoë ångströmé");
        assert_eq!(take("éZoë Ångström"), "éZoë Ångström");
    }

    // HIST-30
    #[test]
    fn they_apply_in_order_email_then_mobile_then_name() {
        assert_eq!(
            take("Ana Example (ana@example.com, 555-0142)", true),
            "Former teacher ((removed), (removed))"
        );
        assert_eq!(take("", true), "");
    }

    // HIST-25
    #[test]
    fn a_name_typed_matches_ignoring_letter_case_and_extra_spaces() {
        assert!(same_name(&text("  ana   EXAMPLE "), &text("Ana Example")));
        assert!(!same_name(&text("Ana"), &text("Ana Example")));
        assert!(same_name(&Value::Null, &text("")));
    }
}
