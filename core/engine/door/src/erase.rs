//! Erasing a person's details (HIST-25 to HIST-31, D282, D291), as memoryDoor's: only by a Kvell
//! overseer (ACCESS-52), only of someone already inactive with nothing planned from today on, and only
//! with their name typed. Their own records are cleaned by field name; their names, addresses and
//! mobiles are taken out of the listed text of other records and of the history (parsed, changed by field
//! name per record type, never as serialized text), all or nothing; the history keeps its entries, dates
//! and makers, and gains one line without a name. Never undone (HIST-28), and nothing is
//! changed or sent for the person after (HIST-29, DATA-67).

use std::cell::Cell;

use kvell_access::letters::{decimal_digit, fold, letter_or_number};
use kvell_access::names::{Words, at, back, name_words, spans, whole_name_at, wordy};
use kvell_rules::Value;
use kvell_rules::json::{parse, stringify};
use kvell_rules::value::{Object, is_space, list, number, record, text, trim};

use crate::cascade::{repeats_on, runs_on};
use crate::change::{entry, obj};
use crate::kept::{LISTS, list_of};
use crate::numbers::{NUMBER, number_text};
use crate::place::{names_many, names_one};
use crate::words::with_a;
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
/// HIST-30: the only fields, record by record, where a person's name, address or mobile is looked for in
/// what anyone typed or a message was made of: never an id, a date, a choice, a number or another
/// teacher's own record.
const NAMED_IN: [(&str, &[&str]); 13] = [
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
    (
        "Kvell_Message_Template__c",
        &["Name", "Subject__c", "Body__c"],
    ),
    ("Kvell_Override__c", &["Note__c"]),
    ("Kvell_Program__c", &["Name", "Place__c"]),
    ("Kvell_Special_Day__c", &["Name", "From_Calendar__c"]),
    ("Kvell_Room__c", &["Name", NEEDS]),
    ("Kvell_Age_Group__c", &["Name"]),
    ("Kvell_Meeting__c", &["Label__c"]),
    ("Kvell_Absence__c", &["Reason__c"]),
    ("Kvell_Request__c", &["Text__c", "From__c", "Kind__c"]),
    ("Kvell_Daily_Count__c", &["Source__c"]),
    ("Kvell_Calendar_Event__c", &["Name"]),
    ("Kvell_Center__c", &["Center_Contact__c"]),
];
const NOT_FOR_ERASED: &str = "That is for a person whose details were erased, so nothing can be changed for them. Nothing was saved.";
const NOT_UNDONE_ERASED: &str = "That change belongs to a person whose details were erased, so it can't be undone. Nothing was undone.";
const NOT_UNDONE_ERASING: &str = "Erasing a person's details can't be undone. Nothing was undone.";
/// HIST-32: what an address or a mobile taken out of text is written as.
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

/// Text with the spaces every keeper trims (SPACE) left off either end.
fn trimmed(s: &str) -> &str {
    s.trim_matches(kvell_access::names::is_space)
}

/// HIST-32: an address character (`[\p{L}\p{N}._%+@-]`), which joined to an address makes it part of a
/// longer one.
fn addressy(c: Option<char>) -> bool {
    c.is_some_and(|c| letter_or_number(c) || "._%+@-".contains(c))
}

/// HIST-30: two names are the same name: the one is the other whole, by the same matching.
fn names_equal(a: &str, b: &str) -> bool {
    let whole: Vec<char> = trimmed(b).chars().collect();
    whole_name_at(&whole, &name_words(a))
        .iter()
        .any(|&(start, end)| start == 0 && end == whole.len())
}

/// HIST-30: a longer name that holds `name` whole ("Kim Sample Jones" holds "Kim Sample"; "Mary-Kim
/// Sample" doesn't).
fn holds(longer: &str, name: &str) -> bool {
    let chars: Vec<char> = trimmed(longer).chars().collect();
    !names_equal(name, longer) && !whole_name_at(&chars, &name_words(name)).is_empty()
}

/// HIST-30: a name is looked for only when it has two words or more and is no other teacher's, room's,
/// program's or age group's.
fn name_usable(name: &str, others: &[String]) -> bool {
    name_words(name).len() > 1 && !others.iter().any(|o| names_equal(name, o))
}

/// HIST-32: where `address` is written whole in `text`, letter case ignored: no address character
/// touches either end (a full stop after it ends a sentence unless a letter or digit follows it:
/// "kim@example.com.au" is another address).
fn address_at(text: &[char], address: &[char]) -> Vec<(usize, usize)> {
    if address.is_empty() {
        return Vec::new();
    }
    let found = |t: &[char], start: usize| {
        let end = start + address.len();
        (end <= t.len()
            && t[start..end]
                .iter()
                .zip(address)
                .all(|(a, b)| a == b || fold(*a) == fold(*b)))
        .then_some(end)
    };
    let whole = |t: &[char], start: usize, end: usize| {
        let after = at(t, end);
        let joined = addressy(back(t, start, 1))
            || if after == Some('.') {
                wordy(at(t, end + 1))
            } else {
                addressy(after)
            };
        !joined
    };
    spans(text, found, whole)
}

/// HIST-32: a mobile is looked for only with 7 digits or more, so a short or odd one ("12", "-") never
/// touches dates, times or names.
fn mobile_usable(mobile: &str) -> bool {
    mobile.chars().filter(|&c| decimal_digit(c)).count() >= 7
}

/// HIST-32: where `mobile` is written in `text`, exactly as typed, with no digit touching either end.
fn mobile_at(text: &[char], mobile: &[char]) -> Vec<(usize, usize)> {
    let digit = |c: Option<char>| c.is_some_and(decimal_digit);
    if mobile.is_empty() || mobile.len() > text.len() {
        return Vec::new();
    }
    (0..=text.len() - mobile.len())
        .filter(|&start| {
            let end = start + mobile.len();
            text[start..end] == *mobile && !digit(back(text, start, 1)) && !digit(at(text, end))
        })
        .map(|start| (start, start + mobile.len()))
        .collect()
}

/// HIST-26, HIST-32: the whole address a request came from: the one inside <...> when the sender has
/// one, else the whole sender, spaces at either end left out, in small letters ('' for none).
fn sender_address(from: &Value) -> String {
    let whole = number_text(from);
    let chars: Vec<char> = whole.chars().collect();
    let mut inside = None;
    for (i, &c) in chars.iter().enumerate() {
        if c != '<' {
            continue;
        }
        let close = chars[i + 1..].iter().position(|&x| x == '<' || x == '>');
        if let Some(n) = close.filter(|&n| chars[i + 1 + n] == '>') {
            inside = Some(chars[i + 1..i + 1 + n].iter().collect::<String>());
            break;
        }
    }
    trimmed(&inside.unwrap_or(whole)).to_lowercase()
}

/// Every name, address and mobile a person has or had, at each of their jobs (DATA-82), each once.
#[derive(Clone, Default)]
struct Known {
    names: Vec<String>,
    addresses: Vec<String>,
    mobiles: Vec<String>,
}

/// What an erasure left at one of a person's departments, for its answer, and the names it looked for there.
struct Left {
    left: String,
    still_in: Vec<Place>,
    kept: Kept,
    names: Vec<(Words, Vec<Words>)>,
    /// Something more is left there, found only by what another of their jobs held: said, but never what.
    is_more: bool,
}

/// HIST-30, HIST-32, HIST-34: what an erasure looks for in other text (memoryDoor's `lookFor`): each of
/// the person's full names used, with the longer names that hold it as its shields; their addresses and
/// mobiles no other teacher here has or had; why their name now isn't used ("" when it is); the places
/// whose name now holds a name used (`still_in`); and what is knowingly left (`kept`).
#[derive(Default)]
struct Look {
    names: Vec<(Words, Vec<Words>)>,
    addresses: Vec<String>,
    address_chars: Vec<Vec<char>>,
    mobiles: Vec<Vec<char>>,
    left: String,
    still_in: Vec<Place>,
    kept: Kept,
}

/// HIST-34: a room, program or age group here, by the word for one (PLACES) and its name.
#[derive(Clone, Debug, PartialEq)]
struct Place {
    kind: &'static str,
    name: String,
}

/// HIST-34: the records whose name may hold a person's (rooms, programs, age groups), in the order the
/// answer names them: list, object, the word for one (memoryDoor's `PLACES`).
const PLACES: [(&str, &str, &str); 3] = [
    ("rooms", "Kvell_Room__c", "room"),
    ("programs", "Kvell_Program__c", "program"),
    ("ageGroups", "Kvell_Age_Group__c", "ageGroup"),
];

/// HIST-34: what an erasure knowingly leaves (memoryDoor's `kept`), each said by `kept_said`.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Kept {
    earlier_name: bool,
    earlier_place: bool,
    shared: bool,
    unknown_sender: bool,
    other_form: bool,
}

/// HIST-34: what an erasure knowingly leaves, in the answer's words and this order (memoryDoor's `KEPT`), in the center's words
/// (KIND-13).
fn kept_said(word: &dyn Fn(&str, &str) -> String) -> [String; 5] {
    [
        "a name they had before".to_string(),
        format!(
            "their name in what {} was called before",
            a_place_said(word)
        ),
        format!(
            "an email address or mobile another {} also has",
            word("teacher", "teacher")
        ),
        "requests from senders Kvell can't link to them".to_string(),
        "their mobile written another way".to_string(),
    ]
}

/// "a room, program or age group", in the center's words.
fn a_place_said(word: &dyn Fn(&str, &str) -> String) -> String {
    format!(
        "{}, {} or {}",
        with_a(&word("room", "room")),
        word("program", "program"),
        word("ageGroup", "age group")
    )
}

impl Kept {
    /// Each of what is knowingly left, in `kept_said`'s order.
    fn each(&self) -> [bool; 5] {
        [
            self.earlier_name,
            self.earlier_place,
            self.shared,
            self.unknown_sender,
            self.other_form,
        ]
    }
}

/// HIST-34: how many places the answer names before counting the rest.
const NAMED_PLACES: usize = 3;

/// "a", "a and b", "a, b and c".
pub(crate) fn listed(items: &[String]) -> String {
    match items.split_last() {
        Some((last, rest)) if !rest.is_empty() => format!("{} and {last}", rest.join(", ")),
        _ => items.concat(),
    }
}

/// `s.charAt(0).toUpperCase() + s.slice(1)`: its first UTF-16 unit in capitals (a character outside
/// the Basic Multilingual Plane, two units, is left as it is).
pub(crate) fn capitalized(s: &str) -> String {
    let mut chars = s.chars();
    match chars.next() {
        Some(c) if c.len_utf16() == 1 => c.to_uppercase().chain(chars).collect(),
        _ => s.to_string(),
    }
}

/// HIST-30, HIST-34: what an erasure's answer says after "Erased a person's details." (memoryDoor's `leftSaid`):
/// why their name was left (`left`), the rooms, programs and age groups whose name still holds it
/// (`still_in`, three named in the center's words, then "and N more"), with the screen each is renamed
/// in, and one sentence of what else was knowingly left (`kept`, `kept_said`'s order). `word(key, fallback)` is
/// the center's word for a key. `elsewhere`, in a department whoever erased may not open, nothing is said
/// of who or what else is there: no place is named, and all else left is one sentence, whatever it is.
fn left_said(
    left: &str,
    still_in: &[Place],
    kept: &Kept,
    word: &dyn Fn(&str, &str) -> String,
    elsewhere: bool,
) -> String {
    let mut said = Vec::new();
    if !left.is_empty() && !elsewhere {
        said.push(format!(
            "Their name was left in messages, notes and history lines: {left}."
        ));
    }
    if !still_in.is_empty() && elsewhere {
        said.push("Their name is still in the name of a room, program or age group. Someone who opens that department can rename it.".to_string());
    } else if !still_in.is_empty() {
        let kind_word = |kind: &str| match kind {
            "room" => word("room", "room"),
            "program" => word("program", "special program"),
            _ => word("ageGroup", "age group"),
        };
        let mut named: Vec<String> = still_in
            .iter()
            .take(NAMED_PLACES)
            .map(|p| format!("the {} {}", kind_word(p.kind), p.name))
            .collect();
        if still_in.len() > NAMED_PLACES {
            named.push(format!("{} more", still_in.len() - NAMED_PLACES));
        }
        let mut screens = Vec::new();
        if still_in.iter().any(|p| p.kind != "program") {
            screens.push(capitalized(&word("rooms", "rooms")));
        }
        if still_in.iter().any(|p| p.kind == "program") {
            screens.push("Calendar".to_string());
        }
        said.push(format!(
            "Their name is still in {}. Rename {} in {}. {}",
            listed(&named),
            if still_in.len() == 1 { "it" } else { "them" },
            listed(&screens),
            if still_in.len() == 1 {
                "Messages and history that mention it keep the old name."
            } else {
                "Messages and history that mention them keep the old names."
            }
        ));
    }
    let phrases: Vec<String> = kept_said(word)
        .into_iter()
        .zip(kept.each())
        .filter(|&(_, on)| on)
        .map(|(words, _)| words)
        .collect();
    if elsewhere {
        if !left.is_empty() || !phrases.is_empty() {
            said.push("Their name or some of their details may still be in other text there. Someone who opens that department can look.".to_string());
        }
    } else if !phrases.is_empty() {
        said.push(format!(
            "Some of their details may still be in other text: {}.",
            listed(&phrases)
        ));
    }
    said.join(" ")
}

/// HIST-34: the digits 0 to 9 of `text`, all else left out.
fn digits_of(text: impl IntoIterator<Item = char>) -> String {
    text.into_iter().filter(char::is_ascii_digit).collect()
}

/// HIST-34: whether `text`, after the erasure, still holds one of `mobiles` (those looked for) written
/// another way: its digits 0 to 9, all else left out, hold the mobile's digits (7 or more)
/// (memoryDoor's `writtenAnotherWay`).
fn written_another_way(text: &str, mobiles: &[Vec<char>]) -> bool {
    if text.is_empty() {
        return false;
    }
    let all = digits_of(text.chars());
    mobiles.iter().any(|m| {
        let digits = digits_of(m.iter().copied());
        digits.len() >= 7 && all.contains(&digits)
    })
}

/// HIST-30, HIST-32: `text` with what `look` says is the person's written over, left to right, never
/// inside another's: each of their names where it stands whole and not within one of its shields (a
/// longer name holding it, written whole there) as "Former teacher"; each address and mobile where
/// written whole as "(removed)" (memoryDoor's `takeOut`).
fn take_out(text: &str, look: &Look) -> String {
    if text.is_empty() {
        return String::new();
    }
    let chars: Vec<char> = text.chars().collect();
    let mut found: Vec<(usize, usize, &str)> = Vec::new();
    for (name, shields) in &look.names {
        let guarded: Vec<(usize, usize)> = shields
            .iter()
            .flat_map(|s| whole_name_at(&chars, s))
            .collect();
        for (start, end) in whole_name_at(&chars, name) {
            if !guarded.iter().any(|&(s, e)| start < e && end > s) {
                found.push((start, end, FORMER));
            }
        }
    }
    for a in &look.address_chars {
        found.extend(
            address_at(&chars, a)
                .into_iter()
                .map(|(s, e)| (s, e, REMOVED)),
        );
    }
    for m in &look.mobiles {
        found.extend(
            mobile_at(&chars, m)
                .into_iter()
                .map(|(s, e)| (s, e, REMOVED)),
        );
    }
    if found.is_empty() {
        return text.to_string();
    }
    found.sort_by(|x, y| x.0.cmp(&y.0).then(y.1.cmp(&x.1)));
    let mut out = String::with_capacity(text.len());
    let mut from = 0;
    for (start, end, put) in found {
        if start < from {
            continue; // within one already written over
        }
        out.extend(&chars[from..start]);
        out.push_str(put);
        from = end;
    }
    out.extend(&chars[from..]);
    out
}

/// An entry of this location's history, read whole once, with its records.
struct HereEntry {
    at: usize,
    whole: Value,
    records: Vec<Value>,
}

/// HIST-30, HIST-32: every value a teacher's record held of `field`: `now`, then each before and after in
/// `entries`, as text, none blank, each once.
fn held_by(teacher: &Value, field: &str, now: &Value, entries: &[HereEntry]) -> Vec<String> {
    let mut values = vec![now.clone()];
    for e in entries {
        for r in &e.records {
            if r.get("o").is("Kvell_Teacher__c") && r.get("id").same(teacher) {
                values.push(r.get("before").get(field));
                values.push(r.get("after").get(field));
            }
        }
    }
    let mut out: Vec<String> = Vec::new();
    for v in values {
        if matches!(v, Value::String(_) | Value::Number(_)) {
            let t = number_text(&v);
            if !t.is_empty() && !out.contains(&t) {
                out.push(t);
            }
        }
    }
    out
}

/// HIST-30: why a person's name isn't looked for, in the answer's words, or "" when it is.
fn name_left_because(
    name: &str,
    other_now: &[String],
    other_before: &[String],
    places_now: &[String],
    places_before: &[String],
    word: &dyn Fn(&str, &str) -> String,
) -> String {
    let same = |list: &[String]| list.iter().any(|o| names_equal(name, o));
    let teacher = || word("teacher", "teacher");
    if name_words(name).len() < 2 {
        "Kvell can't tell a name of one word from other people's".to_string()
    } else if same(other_now) {
        format!("another {} here has the same name", teacher())
    } else if same(other_before) {
        format!("another {} here had the same name", teacher())
    } else if same(places_now) {
        format!("{} here has the same name", a_place_said(word))
    } else if same(places_before) {
        format!("{} here had the same name", a_place_said(word))
    } else {
        String::new()
    }
}

/// HIST-30: every name a room, program or age group had in `entries` (that location's history): each
/// Name before and after, as text, none blank, each once (memoryDoor's `placeNamesBefore`).
fn place_names_before(entries: &[HereEntry]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for e in entries {
        for r in &e.records {
            let ro = r.get("o");
            if !PLACES.iter().any(|(_, o, _)| ro.is(o)) {
                continue;
            }
            for side in ["before", "after"] {
                let v = r.get(side).get("Name");
                if matches!(v, Value::String(_) | Value::Number(_)) {
                    let t = number_text(&v);
                    if !t.is_empty() && !out.contains(&t) {
                        out.push(t);
                    }
                }
            }
        }
    }
    out
}

/// HIST-26, HIST-27: the teacher a removed record belonged to last, as its history says (the last
/// Teacher__c any of its values gave it, before then after, entry by entry; null when none ever named
/// one: linked to nobody), and whether it was then a request linked to nobody whose last sender
/// (From__c, found the same way) is the person; `None` when the history never holds the record.
fn last_held(
    o: &str,
    record_id: &Value,
    entries: &[HereEntry],
    addresses: &[String],
) -> Option<(Value, bool)> {
    let mut found = false;
    let mut teacher = Value::Null;
    let mut from = Value::Null;
    let given = |v: &Value| {
        if v.is_nullish() {
            Value::Null
        } else {
            v.clone()
        }
    };
    for e in entries {
        for r in &e.records {
            if !r.get("o").is(o) || !r.get("id").same(record_id) {
                continue;
            }
            found = true;
            for side in ["before", "after"] {
                let values = r.get(side);
                let Some(values) = values.as_object() else {
                    continue;
                };
                if let Some(v) = values.get("Teacher__c") {
                    teacher = given(v);
                }
                if let Some(v) = values.get("From__c") {
                    from = given(v);
                }
            }
        }
    }
    found.then(|| {
        let theirs = o == "Kvell_Request__c" && sent_by_them(&teacher, &from, addresses);
        (teacher, theirs)
    })
}

/// HIST-26: a request linked to nobody is the person's when its sender's whole address is one of
/// theirs (`addresses`, as `Look` holds them).
fn sent_by_them(teacher: &Value, from: &Value, addresses: &[String]) -> bool {
    if teacher.truthy() {
        return false;
    }
    let sender = sender_address(from);
    addresses.iter().any(|a| a.to_lowercase() == sender)
}

/// DATA-83: a room's need lines, held as one JSON text.
const NEEDS: &str = "Needs__c";

/// HIST-30, DATA-83: a room's need lines as stored with each line's name as `put` makes it; the same text
/// when none changes. Text that isn't a list of lines is gone through whole (memoryDoor's `inLines`).
fn in_lines(stored: &Value, put: &dyn Fn(&Value) -> Value) -> Value {
    let Some(parsed) = stored.as_str().and_then(|s| parse(s).ok()) else {
        return put(stored);
    };
    let Some(lines) = parsed.as_array() else {
        return put(stored);
    };
    if !lines.iter().all(|line| line.as_object().is_some()) {
        return put(stored);
    }
    let mut changed = false;
    let next: Vec<Value> = lines
        .iter()
        .map(|line| match line.get("name") {
            name @ Value::String(_) => {
                let taken = put(&name);
                if taken.same(&name) {
                    line.clone()
                } else {
                    changed = true;
                    line.with("name", taken)
                }
            }
            _ => line.clone(),
        })
        .collect();
    match stringify(&list(next)) {
        Some(written) if changed => text(&written),
        _ => stored.clone(),
    }
}

/// `values` (a record's, or an entry's before or after) with `fields` it holds set to what `put` makes of
/// them; `None` when none changes (memoryDoor's `rewrite`).
fn rewrite(values: &Value, fields: &[&str], put: &dyn Fn(&Value) -> Value) -> Option<Value> {
    let o = values.as_object()?;
    let mut next: Option<Object> = None;
    for f in fields {
        let Some(was) = o.get(f) else { continue };
        let v = if *f == NEEDS {
            in_lines(was, put)
        } else {
            put(was)
        };
        if !v.same(was) {
            next.get_or_insert_with(|| o.clone()).set(f, v);
        }
    }
    next.map(obj)
}

/// HIST-25: whether what was `typed` is the whole name of the teacher `t`.
fn is_name_of(typed: &Value, t: &Value) -> bool {
    typed.is_string() && same_name(typed, &t.get("Name"))
}

/// Why someone found from People and access isn't erased, whatever the reason: each would tell something
/// of a department's schedule.
const NOT_YET: &str = "This person can't be erased yet. Their department has to make them inactive and clear what is still planned. Nothing was erased.";
const NOT_YET_HERE: &str = "This person's details can't be erased yet. Nothing was erased.";
/// DATA-82: said when it is another of their jobs that changed, and nothing of which.
const CHANGED_SINCE: &str =
    "Something about this person changed since you opened it. Nothing was erased.";
/// DATA-82: what was left at a department whoever erased may not open, whatever it is.
const LEFT_ELSEWHERE: &str = "Their name or some of their details may still be in text you can't open. Someone who opens it can look.";
const CHANGED_ELSEWHERE: &str = "Something about this person changed since you looked. Please find them again. Nothing was erased.";
/// Said to a super admin once a person is erased, when someone removed from Kvell has that name: whether
/// the two are one person, only people know.
const SAME_NAME_REMOVED: &str = "Someone with this name was removed from Kvell. If it is the same person, take their name out there too.";

/// HIST-26: a message not yet sent (neither Sent nor Discarded) is set aside, so nothing of an erased
/// person waits in "To send".
fn unsent(m: &Value) -> bool {
    let status = m.get("Status__c");
    !status.is("Sent") && !status.is("Discarded")
}

/// HIST-28: the ids an entry's record names: its own, and every lookup in its values before and after.
fn ids_named(r: &Value) -> Vec<Value> {
    let mut ids = vec![r.get("id")];
    for side in ["before", "after"] {
        if let Some(o) = r.get(side).as_object() {
            for (field, v) in o.entries() {
                if names_one(field) && v.is_string() {
                    ids.push(v.clone());
                }
            }
        }
    }
    ids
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
pub(crate) fn of_erased(r: &Value, gone: &[Value]) -> bool {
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

impl<H: Host> Door<H> {
    /// The teachers that are erased.
    pub(crate) fn erased_ids(&self) -> Vec<Value> {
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
                let Some(r) = self
                    .kept
                    .records
                    .get(l)
                    .iter()
                    .find(|r| r.get("Id").same(id) && of_erased(r, &gone))
                    .cloned()
                else {
                    continue;
                };
                // HIST-35: a cover of theirs named alongside its program's day taken off gets that day's words.
                let taken = match named.as_array() {
                    Some(steps) if l == "covers" => self.day_taken_off_with(&r, steps)?,
                    _ => None,
                };
                return refused(match taken {
                    Some((p, repeats)) => self.past_covers_erased(&p, repeats),
                    None => NOT_FOR_ERASED.to_string(),
                });
            }
        }
        Ok(())
    }

    /// HIST-35: why a program's days can't be taken off when that would take off a cover of an erased person's,
    /// or one standing in for them. "End its repeat instead." is said only when the placed day taken off (as it was
    /// before the change) repeats.
    pub(crate) fn past_covers_erased(&self, program: &Value, repeats: bool) -> String {
        format!(
            "{} has past {}s by a person whose details were erased, so those days can't be taken off.{} \
             Nothing was saved.",
            self.name_of("programs", program),
            self.word("cover", "cover"),
            if repeats {
                " End its repeat instead."
            } else {
                ""
            }
        )
    }

    /// HIST-35: the program whose day the change takes off on `c`'s date, when `c` is a program's cover and a
    /// step of `steps` removes or changes a day of that program that runs on that date, and whether that day
    /// repeats; else none.
    fn day_taken_off_with(&self, c: &Value, steps: &[Value]) -> Step<Option<(Value, bool)>> {
        let program = c.get("Program__c");
        if !program.truthy() {
            return Ok(None);
        }
        // As memoryDoor, reading a step that isn't one is its TypeError.
        if steps.iter().any(Value::is_nullish) {
            return Err(Stop::Fault(crate::change::TYPE_ERROR.into()));
        }
        let day = c.get("Date__c");
        for st in steps {
            if !((st.get("op").is("delete") || st.get("op").is("update"))
                && st.get("o").is("Kvell_Program_Day__c"))
            {
                continue;
            }
            let found = self
                .kept
                .records
                .get("programDays")
                .iter()
                .find(|d| d.get("Id").same(&st.get("id")))
                .filter(|d| d.get("Program__c").same(&program) && runs_on(d, &day))
                .cloned();
            if let Some(d) = found {
                return Ok(Some((program, repeats_on(&d))));
            }
        }
        Ok(None)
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
            if ids_named(r).iter().any(|v| has(&gone, v)) {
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
        let a_block = format!("{} block", self.a_word("usualSchedule", "usual schedule"));
        let blocks = format!("{} blocks", self.word("usualSchedule", "usual schedule"));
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
                &a_block,
                &blocks,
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

    /// Whether a record of `l` is at the location the change is at (always, with one location).
    fn at_here(&self, l: &str, r: &Value) -> bool {
        self.centers().len() < 2 || self.location_of(l, r).same(&self.here)
    }

    /// HIST-30, HIST-32, HIST-34: what an erasure of `t` looks for in other text, from their record,
    /// this location's history (`entries`), its other teachers (now and before, `others`) and its rooms',
    /// programs' and age groups' names (now, `places` in PLACES order; before, from `entries`), with the
    /// places whose name now holds a name used and what is knowingly left. As memoryDoor's `lookFor`.
    /// `known` is what the person has or had, at any of their jobs.
    fn look_for(
        t: &Value,
        known: &Known,
        others: &[Value],
        places: &[Place],
        entries: &[HereEntry],
        word: &dyn Fn(&str, &str) -> String,
    ) -> Look {
        let other_now: Vec<String> = others
            .iter()
            .map(|o| number_text(&o.get("Name")))
            .filter(|n| !n.is_empty())
            .collect();
        let other_before: Vec<String> = others
            .iter()
            .flat_map(|o| held_by(&o.get("Id"), "Name", &Value::Null, entries))
            .collect();
        let places_now: Vec<String> = places.iter().map(|p| p.name.clone()).collect();
        let places_before = place_names_before(entries);
        let theirs: Vec<String> = other_now
            .iter()
            .chain(&other_before)
            .chain(&places_now)
            .chain(&places_before)
            .cloned()
            .collect();
        let own = &known.names;
        let used: Vec<String> = own
            .iter()
            .filter(|n| name_usable(n, &theirs))
            .cloned()
            .collect();
        let names = used
            .iter()
            .map(|n| {
                let shields = theirs
                    .iter()
                    .filter(|s| holds(s, n))
                    .map(|s| name_words(s))
                    .collect();
                (name_words(n), shields)
            })
            .collect();
        let holds_one = |place: &str| used.iter().any(|n| holds(place, n));
        let held = |field: &str| -> Vec<String> {
            others
                .iter()
                .flat_map(|o| held_by(&o.get("Id"), field, &o.get(field), entries))
                .collect()
        };
        let other_addresses: Vec<String> =
            held("Email__c").iter().map(|a| a.to_lowercase()).collect();
        let all_addresses = &known.addresses;
        let addresses: Vec<String> = all_addresses
            .iter()
            .filter(|a| !other_addresses.contains(&a.to_lowercase()))
            .cloned()
            .collect();
        let other_mobiles = held("Mobile__c");
        let all_mobiles: Vec<&String> = known.mobiles.iter().filter(|m| mobile_usable(m)).collect();
        let mobiles: Vec<Vec<char>> = all_mobiles
            .iter()
            .filter(|m| !other_mobiles.contains(*m))
            .map(|m| m.chars().collect())
            .collect();
        let current = number_text(&t.get("Name"));
        let kept = Kept {
            earlier_name: own
                .iter()
                .any(|n| !names_equal(n, &current) && !name_usable(n, &theirs)),
            earlier_place: places_before
                .iter()
                .any(|p| holds_one(p) && !places_now.iter().any(|x| names_equal(p, x))),
            shared: addresses.len() < all_addresses.len() || mobiles.len() < all_mobiles.len(),
            ..Kept::default()
        };
        let still_in = places
            .iter()
            .filter(|p| holds_one(&p.name))
            .cloned()
            .collect();
        Look {
            names,
            address_chars: addresses.iter().map(|a| a.chars().collect()).collect(),
            addresses,
            mobiles,
            left: name_left_because(
                &current,
                &other_now,
                &other_before,
                &places_now,
                &places_before,
                word,
            ),
            still_in,
            kept,
        }
    }

    /// An erasure `elsewhere`: the change is at the person's own location, which whoever asks may not open,
    /// and says nothing of. The name comes before `seen`: answered otherwise, any id would tell whether it
    /// is someone there, and when they last changed.
    fn arrive_at_person(&mut self, id: &Value, typed: &Value, seen: f64) -> Step<()> {
        let person = self.find("teachers", id);
        let Some(t) = person.filter(|t| !t.get(ERASED).truthy()) else {
            return refused(NOT_YET);
        };
        let center = t.get("Center__c");
        let here = match self.centers() {
            [only] => Some(only.get("Id")),
            all => all.iter().map(|c| c.get("Id")).find(|c| c.same(&center)),
        };
        let Some(here) = here.filter(|_| is_name_of(typed, &t)) else {
            return refused(NOT_YET);
        };
        if self.modified(&t).gt(&number(seen)) {
            return changed(CHANGED_ELSEWHERE);
        }
        self.here = here;
        Ok(())
    }

    /// The access records without the `names` an erasure looks for, in the only places that hold words
    /// someone typed: a position's title, a part's name, and the entries that copied them.
    fn take_from_access(&mut self, names: &[(Words, Vec<Words>)]) {
        let Some(access) = &self.access else {
            return;
        };
        let look = Look {
            names: names.to_vec(),
            ..Look::default()
        };
        let take = |v: &Value| match v {
            Value::String(s) => text(&take_out(s, &look)),
            other => other.clone(),
        };
        let taken = |of: &Value, field: &str| rewrite(of, &[field], &take);
        // The list `name` of a record, each of its entries as `put` makes it.
        let each = |of: &Value, name: &str, put: &dyn Fn(&Value) -> Option<Value>| {
            let items = of.get(name);
            let items = items.as_array()?;
            let items = items.iter().map(|e| put(e).unwrap_or_else(|| e.clone()));
            Some(of.with(name, list(items.collect())))
        };
        let entry = |e: &Value| {
            if e.get("What").is("addedPosition") {
                return taken(e, "Title");
            }
            if e.get("What").is("moved") {
                let named = each(e, "Parts", &|p| taken(p, "Name")).unwrap_or_else(|| e.clone());
                return Some(each(&named, "Positions", &|p| taken(p, "Title")).unwrap_or(named));
            }
            if !e.get("What").is("removedPart") {
                return None;
            }
            let named = taken(e, "Name").unwrap_or_else(|| e.clone());
            Some(each(&named, "Positions", &|p| taken(p, "Title")).unwrap_or(named))
        };
        let mut after = access.clone();
        after = each(&after, "parts", &|p| taken(p, "Name")).unwrap_or(after);
        after = each(&after, "positions", &|p| taken(p, "Title")).unwrap_or(after);
        after = each(&after, "record", &entry).unwrap_or(after);
        self.access = Some(after);
    }

    /// HIST-25 to HIST-34 (D282, D291): a person's details taken out, all or nothing. Everything is worked
    /// out first; nothing is written until all of it is. As memoryDoor's `erase`.
    /// Moved over, only a super admin, `elsewhere` too: in a department they may not open. Their name goes
    /// from the access records in the same save. Someone with several jobs is erased at every one of them (DATA-82).
    pub(crate) fn erase(&mut self, change: &Value, seen: f64) -> Step<Value> {
        let elsewhere =
            self.access.is_some() && matches!(change.get("elsewhere"), Value::Bool(true));
        if !elsewhere {
            self.arrive(&change.get("location"), NOTHING_ERASED)?;
        }
        if !self.may_erase(&self.actor) {
            let who = match self.access {
                Some(_) => "super admin",
                None => "Kvell overseer",
            };
            return refused(format!(
                "Only a {who} can erase a person's details. {NOTHING_ERASED}"
            ));
        }
        let id = change.get("erase");
        if elsewhere {
            self.arrive_at_person(&id, &change.get("name"), seen)?;
        }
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
        let (is_active, ahead) = self.still_here(&t);
        if elsewhere && (is_active || !ahead.is_empty()) {
            return refused(NOT_YET);
        }
        if is_active {
            return refused(format!(
                "{name} is still active. Make them inactive first. {NOTHING_ERASED}"
            ));
        }
        if !ahead.is_empty() {
            return refused(format!(
                "{name} still has {ahead}. Take those off first. {NOTHING_ERASED}"
            ));
        }
        if !is_name_of(&change.get("name"), &t) {
            return refused(format!("The name typed doesn't match. {NOTHING_ERASED}"));
        }
        // DATA-82: every job of theirs, this one first; what only another would say comes last of all.
        let theirs = self.jobs_with(&id);
        let ids: Vec<Value> = theirs.iter().map(|r| r.get("Job")).collect();
        let is_open = self.opens_all(&ids);
        let is_told = !elsewhere && is_open;
        let since = if elsewhere {
            CHANGED_ELSEWHERE
        } else {
            CHANGED_SINCE
        };
        // The jobs they saw: one taken apart since leaves no other sign. Someone who doesn't open them all is
        // refused whatever they name.
        let saw = change.get("jobs");
        let saw = saw.as_array().unwrap_or_default();
        let saw_others = saw.iter().any(|job| !job.same(&id));
        let is_theirs = |job: &Value| saw.iter().any(|s| s.same(job));
        let is_all = saw.len() == ids.len() && ids.iter().all(is_theirs);
        if saw_others && !(is_open && is_all) {
            return changed(since);
        }
        let here = self.here.clone();
        let mut jobs = vec![t];
        if !theirs.is_empty() {
            let others = self.others_to_erase(&id, &theirs, elsewhere, is_told, seen);
            self.here = here.clone();
            jobs.extend(others?);
            // They open them all, and weren't shown them.
            if is_open && !saw_others {
                return changed(since);
            }
        }

        // What they have or had at any of them is looked for at each, so all of it is read before anything is written.
        let mut known = Known::default();
        let mut own = None;
        let mut histories = Vec::new();
        for job in &jobs {
            if !ids.is_empty() {
                self.here = self.location_of("teachers", job);
            }
            let entries = self.entries_here()?;
            for (field, into) in [
                ("Name", &mut known.names),
                ("Email__c", &mut known.addresses),
                ("Mobile__c", &mut known.mobiles),
            ] {
                for v in held_by(&job.get("Id"), field, &job.get(field), &entries) {
                    if !into.contains(&v) {
                        into.push(v);
                    }
                }
            }
            own.get_or_insert_with(|| known.clone());
            histories.push((self.here.clone(), entries));
        }
        // What one department held of them is all that is said of it to someone who doesn't open the others.
        let mut own = own.filter(|_| !ids.is_empty() && !is_told);
        if !ids.is_empty() {
            self.forget_jobs(&id);
        }
        self.keep_last();
        let mut lefts = Vec::new();
        let mut entry_id = None;
        for (job, (place, entries)) in jobs.iter().zip(&histories) {
            self.here = place.clone();
            lefts.push(self.erase_here(job, &known, own.take().as_ref(), entries));
            let erased = list(vec![obj(entry(
                "Kvell_Teacher__c",
                job.get("Id"),
                "erase",
                text(FORMER),
                Value::Null,
                Value::Null,
            ))]);
            let logged = self.log(
                text(ERASE_LABEL),
                text("Teachers"),
                text("Removed"),
                text(ERASE_GROUP),
                erased,
                Value::Null,
                Value::Undefined,
            );
            entry_id.get_or_insert(logged);
        }
        self.here = here;

        let mut said = vec![format!("{ERASE_LABEL}.")];
        said.extend(self.said_of(&histories, &lefts, elsewhere, is_told));
        self.take_from_access(&names_everywhere(&lefts));
        // Another job's name is told to nobody who doesn't open them all, so nor is whose it is like.
        let named = if is_told { &jobs[..] } else { &jobs[..1] };
        if named
            .iter()
            .any(|job| self.is_name_of_someone_removed(&job.get("Name")))
        {
            said.push(SAME_NAME_REMOVED.to_string());
        }
        Ok(record(vec![
            ("ok", Value::Bool(true)),
            ("entryId", text(&entry_id.unwrap_or_default())),
            ("ids", obj(Object::new())),
            ("said", text(&said.join(" "))),
        ]))
    }

    /// Whether someone is still active where the change is, today there, and what is still planned for them.
    fn still_here(&self, t: &Value) -> (bool, String) {
        let local = self.host.local(self.time, &self.zone());
        let today = text(&local.map(|l| l.date).unwrap_or_default());
        let from = t.get("Inactive_From__c");
        let is_active = t.get("Active__c").truthy() && !(from.truthy() && from.le(&today));
        (is_active, self.planned(t, &today))
    }

    /// DATA-82: the person's other jobs, when each may be erased with this one. What keeps one from it is told
    /// only to someone who opens every department of theirs (`is_told`): to anyone else it is one sentence,
    /// for one that changed since `seen` too.
    fn others_to_erase(
        &mut self,
        id: &Value,
        theirs: &[Value],
        elsewhere: bool,
        is_told: bool,
        seen: f64,
    ) -> Step<Vec<Value>> {
        let not_yet = if elsewhere { NOT_YET } else { NOT_YET_HERE };
        if self.job_rows().is_none() {
            return refused(not_yet);
        }
        let read = crate::time::iso(seen).unwrap_or_default();
        let teacher = |r: &Value| self.find("teachers", r.get_ref("Job")).unwrap_or_default();
        let is_newer = |r: &Value| {
            self.modified(&teacher(r)).gt(&number(seen))
                || r.get_ref("At")
                    .as_str()
                    .is_some_and(|at| at > read.as_str())
        };
        if theirs.iter().any(is_newer) {
            // Said otherwise, trying one `seen` after another would find when.
            return if is_told {
                changed(CHANGED_SINCE)
            } else {
                refused(not_yet)
            };
        }
        let others = theirs.iter().filter(|r| !r.get_ref("Job").same(id));
        let others: Vec<Value> = others.map(teacher).collect();
        for t in &others {
            self.here = self.location_of("teachers", t);
            let (is_active, ahead) = self.still_here(t);
            if !is_active && ahead.is_empty() {
                continue;
            }
            if !is_told {
                return refused(not_yet);
            }
            let name = t.get("Name").to_text();
            let place = self.name_of("centers", &self.here);
            return refused(if is_active {
                format!(
                    "{name} is still active at {place}. Make them inactive there first. {NOTHING_ERASED}"
                )
            } else {
                format!(
                    "{name} still has {ahead} at {place}. Take those off first. {NOTHING_ERASED}"
                )
            });
        }
        Ok(others)
    }

    /// The history of the location the change is at, each entry read whole once.
    fn entries_here(&self) -> Step<Vec<HereEntry>> {
        let mut entries: Vec<HereEntry> = Vec::new();
        for (i, e) in self.history.iter().enumerate() {
            if !e.get("location").same(&self.here) {
                continue;
            }
            let whole = e.whole();
            let Some(records) = whole.get("records").as_array().map(<[Value]>::to_vec) else {
                return Err(Stop::Fault("e.records is not iterable".into()));
            };
            if records.iter().any(Value::is_nullish) {
                return Err(Stop::Fault("Cannot read properties of null".into()));
            }
            entries.push(HereEntry {
                at: i,
                whole,
                records,
            });
        }
        Ok(entries)
    }

    /// What is said of what was left (HIST-34): at the department erased from as of anyone; at another of
    /// theirs (DATA-82) by its name to someone who opens them all, else that something may be, as of what
    /// only another job told of the first. From `elsewhere`, of the first in the words for one that may not be open.
    fn said_of(
        &self,
        places: &[(Value, Vec<HereEntry>)],
        lefts: &[Left],
        elsewhere: bool,
        is_told: bool,
    ) -> Vec<String> {
        let word = |k: &str, f: &str| self.word(k, f);
        let of = |l: &Left| left_said(&l.left, &l.still_in, &l.kept, &word, elsewhere);
        let mut said = Vec::new();
        let mut is_more = false;
        for (i, l) in lefts.iter().enumerate() {
            let left = of(l);
            is_more |= l.is_more;
            if i == 0 {
                said.push(left);
            } else if is_told && !left.is_empty() {
                said.push(format!("{}: {left}", self.name_of("centers", &places[i].0)));
            } else {
                is_more |= !left.is_empty();
            }
        }
        if is_more {
            said.push(LEFT_ELSEWHERE.to_string());
        }
        said.retain(|s| !s.is_empty());
        said
    }

    /// One job's details taken out, everywhere at the location the change is at (HIST-26, HIST-27, HIST-30,
    /// HIST-32). Everything is worked out first; nothing is written until all of it is. `own` is what this
    /// job alone held of them, when only what is left of that may be told.
    fn erase_here(
        &mut self,
        t: &Value,
        known: &Known,
        own: Option<&Known>,
        entries: &[HereEntry],
    ) -> Left {
        let id = t.get("Id");
        let others: Vec<Value> = self
            .kept
            .records
            .get("teachers")
            .iter()
            .filter(|o| !o.get("Id").same(&id) && self.at_here("teachers", o))
            .cloned()
            .collect();
        let places: Vec<Place> = PLACES
            .iter()
            .flat_map(|&(l, _, kind)| {
                self.kept
                    .records
                    .get(l)
                    .iter()
                    .filter(|r| self.at_here(l, r))
                    .map(|r| Place {
                        kind,
                        name: number_text(&r.get("Name")),
                    })
                    .collect::<Vec<_>>()
            })
            .filter(|p| !p.name.is_empty())
            .collect();
        let word = |key: &str, fallback: &str| self.word(key, fallback);
        let look = Self::look_for(t, known, &others, &places, entries, &word);
        let own_look = own.map(|own| Self::look_for(t, own, &others, &places, entries, &word));
        // HIST-34: what is knowingly left besides what `look_for` tells: a request from a sender not
        // theirs that named them, their mobile written another way.
        let other_form = Cell::new(false);
        let unknown_sender = Cell::new(false);
        // The same two, by what this job alone held.
        let own_other_form = Cell::new(false);
        let own_unknown_sender = Cell::new(false);
        let take = |v: &Value| match v {
            Value::String(s) => {
                let out = take_out(s, &look);
                if written_another_way(&out, &look.mobiles) {
                    other_form.set(true);
                }
                if let Some(own) = &own_look
                    && written_another_way(&out, &own.mobiles)
                {
                    own_other_form.set(true);
                }
                text(&out)
            }
            other => other.clone(),
        };
        // A request of nobody's named them in `texts`.
        let named_by_nobody = |values: &Value, texts: &[&str]| {
            unknown_sender.set(true);
            if let Some(own) = &own_look {
                let take_own = |v: &Value| match v {
                    Value::String(s) => text(&take_out(s, own)),
                    other => other.clone(),
                };
                if rewrite(values, texts, &take_own).is_some() {
                    own_unknown_sender.set(true);
                }
            }
        };
        let none = |_: &Value| Value::Null;
        // HIST-26: a record is the person's by what it names now; one removed, by what its history last gave it.
        let is_theirs = |o: &str, r: &Value| {
            r.get("Teacher__c").same(&id)
                || (o == "Kvell_Request__c"
                    && sent_by_them(&r.get("Teacher__c"), &r.get("From__c"), &look.addresses))
        };
        let mut gone_theirs: Vec<(String, bool)> = Vec::new();
        let mut owned_in_history = |o: &str, record_id: &Value| -> bool {
            if fields_of(&OWNED_TEXT, o).is_empty() {
                return false;
            }
            let live = list_of(&text(o)).and_then(|l| self.find(l, record_id));
            if let Some(live) = live {
                return is_theirs(o, &live);
            }
            let key = format!("{o} {}", record_id.to_text());
            if let Some((_, theirs)) = gone_theirs.iter().find(|(k, _)| *k == key) {
                return *theirs;
            }
            let theirs = last_held(o, record_id, entries, &look.addresses)
                .is_some_and(|(teacher, theirs)| teacher.same(&id) || theirs);
            gone_theirs.push((key, theirs));
            theirs
        };
        // HIST-34: a request linked to nobody (now, or last in its history when removed), whose text an
        // erasure changes but doesn't take whole.
        let linked_to_nobody = |o: &Value, record_id: &Value| -> bool {
            if !o.is("Kvell_Request__c") {
                return false;
            }
            match self.find("requests", record_id) {
                Some(live) => !live.get("Teacher__c").truthy(),
                None => !last_held("Kvell_Request__c", record_id, entries, &look.addresses)
                    .is_some_and(|(teacher, _)| teacher.truthy()),
            }
        };

        // The records cleaned, list by list in memoryDoor's order, each row in its place.
        let mut cleaned: Vec<(&str, usize, Value)> = Vec::new();
        for &(o, l) in LISTS.iter() {
            let owned = fields_of(&OWNED_TEXT, o);
            let texts = fields_of(&NAMED_IN, o);
            if o == "Kvell_Teacher__c" || (owned.is_empty() && texts.is_empty()) {
                continue;
            }
            for (i, r) in self.kept.records.get(l).iter().enumerate() {
                if !self.at_here(l, r) {
                    continue;
                }
                let mine = !owned.is_empty() && is_theirs(o, r);
                let mut next = r.clone();
                let mut moved = false;
                if mine && let Some(x) = rewrite(&next, owned, &none) {
                    next = x;
                    moved = true;
                }
                if mine && o == "Kvell_Message__c" && unsent(&next) {
                    next = next.with("Status__c", text("Discarded"));
                    moved = true;
                }
                if let Some(x) = rewrite(&next, texts, &take) {
                    if !mine && linked_to_nobody(&text(o), &r.get("Id")) {
                        named_by_nobody(&next, texts);
                    }
                    next = x;
                    moved = true;
                }
                if moved {
                    cleaned.push((l, i, next));
                }
            }
        }
        // Active and the day they left are kept: past weeks and ratios still count them (HIST-26).
        let mut person = t.as_object().cloned().unwrap_or_default();
        for f in PERSON_FIELDS {
            person.set(f, Value::Null);
        }
        person.set("Name", text(FORMER));
        person.set(ERASED, Value::Bool(true));
        let person = obj(person);

        // HIST-27: the history's entries at this location, by field name: the person's own record and
        // their records' own text; then the listed text of every other record. An entry is rewritten only
        // where anything in it changes.
        let mut rewritten: Vec<(usize, Value)> = Vec::new();
        for e in entries {
            let mut records = Vec::with_capacity(e.records.len());
            for r in &e.records {
                let ro = r.get("o");
                let me = ro.is("Kvell_Teacher__c") && r.get("id").same(&id);
                let o = ro.to_text();
                let owned = !me && owned_in_history(&o, &r.get("id"));
                let wipe: &[&str] = if me {
                    &PERSON_FIELDS
                } else if owned {
                    fields_of(&OWNED_TEXT, &o)
                } else {
                    &[]
                };
                let texts = fields_of(&NAMED_IN, &o);
                let values = |v: &Value| {
                    let v = rewrite(v, wipe, &none).unwrap_or_else(|| v.clone());
                    match rewrite(&v, texts, &take) {
                        Some(out) => {
                            if !owned && linked_to_nobody(&ro, &r.get("id")) {
                                named_by_nobody(&v, texts);
                            }
                            out
                        }
                        None => v,
                    }
                };
                let mut next = spread(r);
                if me {
                    next.set("name", text(FORMER));
                } else if let Some(n) = next.get("name").cloned() {
                    next.set("name", take(&n));
                }
                for side in ["before", "after"] {
                    if let Some(v) = next.get(side).cloned() {
                        next.set(side, values(&v));
                    }
                }
                records.push(obj(next));
            }
            let mut next = e.whole.as_object().cloned().unwrap_or_default();
            for f in ["label", "from"] {
                if let Some(v) = next.get(f).cloned() {
                    next.set(f, take(&v));
                }
            }
            next.set("records", list(records));
            let next = obj(next);
            if stringify(&next).as_deref() != self.history.text_at(e.at) {
                rewritten.push((e.at, next));
            }
        }

        // Written all at once from here.
        for (l, i, next) in cleaned {
            let rid = next.get("Id");
            self.kept.records.get_mut(l)[i] = next;
            self.stamp(rid);
        }
        for x in self.kept.records.get_mut("teachers").iter_mut() {
            if x.get("Id").same(&id) {
                *x = person.clone();
            }
        }
        self.stamp(person.get("Id"));
        for (i, next) in rewritten {
            let eid = next.get("id");
            self.history.replace(i, &next);
            if !has(&self.rewritten, &eid) {
                self.rewritten.push(eid);
            }
        }
        let all = Kept {
            unknown_sender: unknown_sender.get(),
            other_form: other_form.get(),
            ..look.kept
        };
        let (still_in, kept) = match own_look {
            Some(own) => (
                own.still_in,
                Kept {
                    unknown_sender: own_unknown_sender.get(),
                    other_form: own_other_form.get(),
                    ..own.kept
                },
            ),
            None => (look.still_in.clone(), all),
        };
        Left {
            left: look.left,
            is_more: kept != all || still_in != look.still_in,
            still_in,
            kept,
            names: look.names,
        }
    }
}

/// The names looked for at every one of a person's departments, for the access records, which are the whole
/// center's: one left at any of them, since another there has it, is left there too.
fn names_everywhere(lefts: &[Left]) -> Vec<(Words, Vec<Words>)> {
    let [first, rest @ ..] = lefts else {
        return Vec::new();
    };
    let mut names = first.names.clone();
    for l in rest {
        names.retain_mut(|(name, shields)| {
            let there = l.names.iter().find(|(n, _)| n == name);
            shields.extend(there.iter().flat_map(|(_, s)| s.iter().cloned()));
            there.is_some()
        });
    }
    names
}

/// `{...r}`: a history record's fields as a new record (a list's or a text's by their places, as
/// JavaScript spreads them; nothing of any other value).
fn spread(r: &Value) -> Object {
    match r {
        Value::Object(_) => r.as_object().cloned().unwrap_or_default(),
        Value::Array(items) => {
            let mut out = Object::new();
            for (i, x) in items.iter().enumerate() {
                out.set(&i.to_string(), x.clone());
            }
            out
        }
        Value::String(s) => {
            let mut out = Object::new();
            for (i, c) in s.encode_utf16().enumerate() {
                out.set(&i.to_string(), text(&String::from_utf16_lossy(&[c])));
            }
            out
        }
        _ => Object::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::{
        ERASE_LABEL, HereEntry, Kept, Look, Place, capitalized, last_held, left_said, listed,
        mobile_usable, name_left_because, name_words, names_equal, place_names_before, same_name,
        sender_address, take_out, whole_name_at, written_another_way,
    };
    use kvell_rules::Value;
    use kvell_rules::json::parse;
    use kvell_rules::value::text;

    /// The whole answer, as memoryDoor's `erasedSaid`.
    fn erased_said(
        left: &str,
        still_in: &[Place],
        kept: &Kept,
        word: &dyn Fn(&str, &str) -> String,
        elsewhere: bool,
    ) -> String {
        let said = left_said(left, still_in, kept, word, elsewhere);
        format!("{ERASE_LABEL}. {said}").trim_end().to_string()
    }

    /// What an erasure of Kim Sample (kim@example.com, 555-0142) looks for, "Kim Sample Jones" another
    /// teacher's name.
    fn look() -> Look {
        Look {
            names: vec![(
                name_words("Kim Sample"),
                vec![name_words("Kim Sample Jones")],
            )],
            addresses: vec!["kim@example.com".into()],
            address_chars: vec!["kim@example.com".chars().collect()],
            mobiles: vec!["555-0142".chars().collect()],
            ..Look::default()
        }
    }

    fn take(s: &str) -> String {
        take_out(s, &look())
    }

    // HIST-30
    #[test]
    fn a_name_matches_ignoring_letter_case_spaces_and_the_kind_of_apostrophe_and_its_possessive() {
        assert_eq!(
            take(
                "Kim Sample, KIM  SAMPLE, kim\nsample's, Kim Sample\u{2019}s, 'Kim Sample', Kim Sample', O'Kim Sample, Kim Sample'son, Kim Sample's-x"
            ),
            "Former teacher, Former teacher, Former teacher's, Former teacher\u{2019}s, 'Former teacher', Former teacher', O'Kim Sample, Kim Sample'son, Kim Sample's-x"
        );
    }

    // HIST-30
    #[test]
    fn a_letter_digit_mark_or_hyphen_joined_to_the_name_makes_another_name() {
        assert_eq!(
            take(
                "Mary-Kim Sample, Kim Sample-Lee, Kim Sample2, Kim Sampl\u{e9}, Kim Sample\u{301}x, Kim Sample."
            ),
            "Mary-Kim Sample, Kim Sample-Lee, Kim Sample2, Kim Sampl\u{e9}, Kim Sample\u{301}x, Former teacher."
        );
        assert_eq!(
            whole_name_at(
                &"xKim Sample Kim Sample".chars().collect::<Vec<_>>(),
                &name_words("Kim Sample")
            ),
            vec![(12, 22)]
        );
    }

    // HIST-30
    #[test]
    fn a_longer_name_holding_the_name_shields_it_only_where_it_stands_whole() {
        assert_eq!(
            take("Kim Sample Jones and Kim Sample Smith; Kim Sample Jonesy"),
            "Kim Sample Jones and Former teacher Smith; Former teacher Jonesy"
        );
    }

    // HIST-30
    #[test]
    fn names_are_equal_whole_by_the_same_matching() {
        assert!(names_equal("kim  sample", " Kim Sample "));
        assert!(!names_equal("Kim Sample", "Kim Sample Jones"));
        assert!(names_equal("Kim O'Neil", "kim o\u{2019}neil"));
        assert!(!names_equal("Kim Sample", "Kim Sample's"));
    }

    // HIST-32
    #[test]
    fn an_address_is_taken_out_only_whole_and_a_full_stop_after_it_ends_a_sentence() {
        assert_eq!(
            take(
                "Write kim@example.com. Not akim@example.com, a.kim@example.com, kim@example.com.au, kim@example.com-x; <KIM@Example.COM> is; kim@example.com."
            ),
            "Write (removed). Not akim@example.com, a.kim@example.com, kim@example.com.au, kim@example.com-x; <(removed)> is; (removed)."
        );
    }

    // HIST-32
    #[test]
    fn a_mobile_of_seven_digits_or_more_is_taken_out_with_no_digit_touching_it() {
        assert_eq!(
            take("call 555-0142, not 1555-0142 or 555-01423; a555-0142b; \u{661}555-0142"),
            "call (removed), not 1555-0142 or 555-01423; a(removed)b; \u{661}555-0142"
        );
        assert!(mobile_usable("555-0142"));
        assert!(!mobile_usable("555-014"));
        assert!(mobile_usable(
            "\u{661}\u{662}\u{663}\u{664}\u{665}\u{666}\u{667}"
        ));
        assert!(!mobile_usable("12"));
    }

    // HIST-30, HIST-32
    #[test]
    fn what_is_found_is_written_over_left_to_right() {
        assert_eq!(
            take("Kim Sample (kim@example.com, 555-0142)"),
            "Former teacher ((removed), (removed))"
        );
        assert_eq!(take(""), "");
    }

    // HIST-26
    #[test]
    fn a_sender_address_is_the_one_inside_angle_brackets_or_the_whole_sender() {
        let of = |s: &str| sender_address(&text(s));
        assert_eq!(of(" Jean <Jean@Example.com> "), "jean@example.com");
        assert_eq!(of("jean@example.com "), "jean@example.com");
        assert_eq!(of("a <b <c@d.e>"), "c@d.e");
        assert_eq!(of("x <y"), "x <y");
        assert_eq!(of("<>"), "");
        assert_eq!(sender_address(&Value::Null), "");
    }

    // HIST-25
    #[test]
    fn a_name_typed_matches_ignoring_letter_case_and_extra_spaces() {
        assert!(same_name(&text("  ana   EXAMPLE "), &text("Ana Example")));
        assert!(!same_name(&text("Ana"), &text("Ana Example")));
        assert!(same_name(&Value::Null, &text("")));
    }

    /// A location's history of one entry holding `records` (as JSON).
    fn history(records: &str) -> Vec<HereEntry> {
        let records = parse(records).unwrap().as_array().unwrap().to_vec();
        vec![HereEntry {
            at: 0,
            whole: Value::Null,
            records,
        }]
    }

    fn place(kind: &'static str, name: &str) -> Place {
        Place {
            kind,
            name: name.into(),
        }
    }

    /// No renames.
    fn own(_: &str, fallback: &str) -> String {
        fallback.to_string()
    }

    /// The center's words: "classroom" for a room, Kvell's for the rest.
    fn word(key: &str, fallback: &str) -> String {
        match key {
            "room" => "classroom".into(),
            "rooms" => "classrooms".into(),
            _ => fallback.into(),
        }
    }

    // HIST-34
    #[test]
    fn items_are_listed_as_a_b_and_c() {
        let items = |xs: &[&str]| xs.iter().map(|x| (*x).to_string()).collect::<Vec<_>>();
        assert_eq!(listed(&items(&[])), "");
        assert_eq!(listed(&items(&["a"])), "a");
        assert_eq!(listed(&items(&["a", "b"])), "a and b");
        assert_eq!(listed(&items(&["a", "b", "c"])), "a, b and c");
    }

    // HIST-34
    #[test]
    fn a_word_is_capitalized_by_its_first_utf16_unit_only() {
        assert_eq!(capitalized("classrooms"), "Classrooms");
        assert_eq!(capitalized("ßaal"), "SSaal");
        assert_eq!(capitalized("𐐨oom"), "𐐨oom");
        assert_eq!(capitalized(""), "");
    }

    // HIST-34
    #[test]
    fn a_mobile_written_another_way_is_found_by_its_digits_0_to_9() {
        let mobiles = vec!["555-0142".chars().collect::<Vec<char>>()];
        assert!(written_another_way("Call 555 0142", &mobiles));
        assert!(written_another_way("Call 15550142", &mobiles));
        assert!(!written_another_way("Call (removed)", &mobiles));
        assert!(!written_another_way("", &mobiles));
        // Fewer than 7 digits 0 to 9 is never looked for; other digits aren't 0 to 9.
        let short = vec!["555-01".chars().collect::<Vec<char>>()];
        assert!(!written_another_way("555-01", &short));
        let arabic = vec!["٥٥٥٠١٤٢٣".chars().collect::<Vec<char>>()];
        assert!(!written_another_way("٥٥٥٠١٤٢٣", &arabic));
    }

    // HIST-34
    #[test]
    fn the_answer_says_what_was_left_in_order_three_places_named_then_how_many_more() {
        let none = Kept::default();
        assert_eq!(
            erased_said("", &[], &none, &word, false),
            "Erased a person's details."
        );
        let one = [place("program", "Story Hour with Ana Example")];
        assert_eq!(
            erased_said("", &one, &none, &word, false),
            "Erased a person's details. Their name is still in the special program Story Hour with Ana Example. Rename it in Calendar. Messages and history that mention it keep the old name."
        );
        let five = [
            place("room", "Ana Example Room"),
            place("room", "Ana Example Annex"),
            place("program", "Ana Example Club"),
            place("ageGroup", "Ana Example Tots"),
            place("ageGroup", "Ana Example Twos"),
        ];
        let all = Kept {
            earlier_name: true,
            earlier_place: true,
            shared: true,
            unknown_sender: true,
            other_form: true,
        };
        assert_eq!(
            erased_said(
                "another teacher here had the same name",
                &five,
                &all,
                &word,
                false
            ),
            "Erased a person's details. Their name was left in messages, notes and history lines: another teacher here had the same name. \
             Their name is still in the classroom Ana Example Room, the classroom Ana Example Annex, the special program Ana Example Club and 2 more. \
             Rename them in Classrooms and Calendar. Messages and history that mention them keep the old names. Some of their details may still be in other text: a name they had before, \
             their name in what a classroom, program or age group was called before, an email address or mobile another teacher also has, \
             requests from senders Kvell can't link to them and their mobile written another way."
        );
        let two = Kept {
            shared: true,
            other_form: true,
            ..Kept::default()
        };
        assert_eq!(
            erased_said(
                "",
                &[place("ageGroup", "Ana Example Tots")],
                &two,
                &word,
                false
            ),
            "Erased a person's details. Their name is still in the age group Ana Example Tots. Rename it in Classrooms. \
             Messages and history that mention it keep the old name. Some of their details may still be in other text: an email address or mobile another teacher also has and their mobile written another way."
        );
    }

    #[test]
    fn elsewhere_the_answer_tells_nothing_of_who_or_what_else_is_there() {
        let none = Kept::default();
        let shared = Kept {
            shared: true,
            ..Kept::default()
        };
        let said = |left, still_in: &[Place], kept| erased_said(left, still_in, kept, &word, true);
        let one = "Erased a person's details. Their name or some of their details may still be in other text there. Someone who opens that department can look.";
        assert_eq!(said("", &[], &none), "Erased a person's details.");
        assert_eq!(
            said("another teacher here has the same name", &[], &none),
            one
        );
        assert_eq!(said("", &[], &shared), one);
        assert_eq!(
            said("another teacher here has the same name", &[], &shared),
            one
        );
        assert_eq!(
            said("", &[place("room", "Ana Example Room")], &shared),
            "Erased a person's details. Their name is still in the name of a room, program or age group. Someone who opens that department can rename it. Their name or some of their details may still be in other text there. Someone who opens that department can look."
        );
    }

    // HIST-30
    #[test]
    fn a_name_a_place_had_is_any_name_its_history_holds_before_or_after() {
        let entries = history(
            r#"[{"o":"Kvell_Room__c","id":"r1","before":{"Name":" Ana Example Room "},"after":{"Name":"Blue"}},
                {"o":"Kvell_Program__c","id":"p1","before":"text","after":{"Name":7}},
                {"o":"Kvell_Age_Group__c","id":"a1","after":{"Name":""}},
                {"o":"Kvell_Room__c","id":"r2","after":{"Name":"Blue"}},
                {"o":"Kvell_Teacher__c","id":"t1","after":{"Name":"Kim Sample"}}]"#,
        );
        assert_eq!(
            place_names_before(&entries),
            vec!["Ana Example Room", "Blue", "7"]
        );
    }

    // HIST-30
    #[test]
    fn a_name_a_place_had_is_said_after_one_it_has() {
        let s = |xs: &[&str]| xs.iter().map(|x| (*x).to_string()).collect::<Vec<_>>();
        assert_eq!(
            name_left_because("Ana Example", &[], &[], &[], &s(&["ana  example"]), &own),
            "a room, program or age group here had the same name"
        );
        assert_eq!(
            name_left_because(
                "Ana Example",
                &[],
                &[],
                &s(&["Ana Example"]),
                &s(&["Ana Example"]),
                &own
            ),
            "a room, program or age group here has the same name"
        );
        assert_eq!(
            name_left_because(
                "Ana Example",
                &[],
                &[],
                &[],
                &s(&["Ana Example Room"]),
                &own
            ),
            ""
        );
    }

    // HIST-26
    #[test]
    fn a_removed_request_is_last_held_by_its_values_before_then_after_and_by_nobody_when_none_named_one()
     {
        let theirs = vec!["ana@example.com".to_string()];
        let id = text("q1");
        let last_held = |o: &str, id: &Value, entries: &[HereEntry], theirs: &[String]| {
            last_held(o, id, entries, theirs).map(|(teacher, mine)| (teacher.to_text(), mine))
        };
        let entries = history(
            r#"[{"o":"Kvell_Request__c","id":"q1","after":{"From__c":"Ana <ANA@example.com>","Text__c":"Off"}}]"#,
        );
        assert_eq!(
            last_held("Kvell_Request__c", &id, &entries, &theirs),
            Some(("null".to_string(), true))
        );
        let entries = history(
            r#"[{"o":"Kvell_Request__c","id":"q1","before":{"Teacher__c":"t2"},"after":{"Teacher__c":null,"From__c":"ana@example.com"}},
                {"o":"Kvell_Request__c","id":"q1","before":[1],"after":"x"}]"#,
        );
        assert_eq!(
            last_held("Kvell_Request__c", &id, &entries, &theirs),
            Some(("null".to_string(), true))
        );
        let entries = history(
            r#"[{"o":"Kvell_Request__c","id":"q1","before":{"Teacher__c":null},"after":{"Teacher__c":"t2","From__c":"ana@example.com"}}]"#,
        );
        assert_eq!(
            last_held("Kvell_Request__c", &id, &entries, &theirs),
            Some(("t2".to_string(), false))
        );
        assert_eq!(
            last_held("Kvell_Request__c", &text("q9"), &entries, &theirs),
            None
        );
    }
}
