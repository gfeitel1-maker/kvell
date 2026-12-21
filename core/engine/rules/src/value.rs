//! A record's values as the rules read them.
//!
//! The rules take a center's records as they arrive (docs/data.md, "Rules input"), checked, never
//! trusted: a field may be missing, blank, text where a number belongs, or not a number at all, and the
//! rules answer every one the same way in every part. So a value here is any value a record can hold
//! (missing, null, true or false, a number, text, a list, a record), and the ways the rules read one are
//! written once, below: whether it counts as set, when two are the same, how one is written as text,
//! and which comes first. They are the reading the rules were first written with (JavaScript's), kept
//! exactly, so the rules in Rust answer every record as the rules in JavaScript did.

use std::cmp::Ordering;
use std::collections::HashMap;
use std::rc::Rc;

use crate::number::number_to_string;

/// One value of a record, or the whole record.
#[derive(Clone, Debug, Default)]
pub enum Value {
    /// A field that isn't there (or is there and unset).
    #[default]
    Undefined,
    Null,
    Bool(bool),
    Number(f64),
    String(Rc<str>),
    Array(Rc<Vec<Value>>),
    Object(Rc<Object>),
}

/// A record: its fields in order. Fields named by a whole number come first, smallest first; the rest
/// keep the order they were set in (the order every part writes them back in).
#[derive(Clone, Debug, Default)]
pub struct Object {
    entries: Vec<(Rc<str>, Value)>,
}

fn index_key(key: &str) -> Option<u32> {
    if key == "0" {
        return Some(0);
    }
    if key.is_empty()
        || key.len() > 10
        || key.starts_with('0')
        || !key.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }
    key.parse::<u64>()
        .ok()
        .filter(|n| *n < u32::MAX as u64)
        .map(|n| n as u32)
}

impl Object {
    pub fn new() -> Self {
        Object {
            entries: Vec::new(),
        }
    }

    pub fn get(&self, key: &str) -> Option<&Value> {
        self.entries
            .iter()
            .find(|(k, _)| &**k == key)
            .map(|(_, v)| v)
    }

    pub fn has(&self, key: &str) -> bool {
        self.get(key).is_some()
    }

    /// Sets a field: in its place when it is there already, else after the others.
    pub fn set(&mut self, key: &str, value: Value) {
        if let Some(slot) = self.entries.iter_mut().find(|(k, _)| &**k == key) {
            slot.1 = value;
            return;
        }
        self.add(Rc::from(key), value);
    }

    /// `set`, with a name held elsewhere too (json::parse_shared).
    pub fn set_shared(&mut self, key: Rc<str>, value: Value) {
        if let Some(slot) = self.entries.iter_mut().find(|(k, _)| **k == *key) {
            slot.1 = value;
            return;
        }
        self.add(key, value);
    }

    /// No more room held than its fields take.
    pub fn shrink(&mut self) {
        self.entries.shrink_to_fit();
    }

    fn add(&mut self, key: Rc<str>, value: Value) {
        let at = match index_key(&key) {
            Some(n) => self
                .entries
                .iter()
                .position(|(k, _)| index_key(k).is_none_or(|m| m > n))
                .unwrap_or(self.entries.len()),
            None => self.entries.len(),
        };
        self.entries.insert(at, (key, value));
    }

    pub fn remove(&mut self, key: &str) {
        self.entries.retain(|(k, _)| &**k != key);
    }

    pub fn entries(&self) -> impl Iterator<Item = (&str, &Value)> {
        self.entries.iter().map(|(k, v)| (&**k, v))
    }

    /// A record of these fields, set in this order.
    pub fn of(fields: Vec<(&str, Value)>) -> Self {
        let mut o = Object::new();
        for (k, v) in fields {
            o.set(k, v);
        }
        o
    }
}

/// A record of these fields, set in this order.
pub fn record(fields: Vec<(&str, Value)>) -> Value {
    Value::Object(Rc::new(Object::of(fields)))
}

pub fn text(s: &str) -> Value {
    Value::String(Rc::from(s))
}

pub fn list(items: Vec<Value>) -> Value {
    Value::Array(Rc::new(items))
}

pub fn number(n: f64) -> Value {
    Value::Number(n)
}

impl From<&str> for Value {
    fn from(s: &str) -> Self {
        text(s)
    }
}
impl From<String> for Value {
    fn from(s: String) -> Self {
        Value::String(Rc::from(s))
    }
}
impl From<bool> for Value {
    fn from(b: bool) -> Self {
        Value::Bool(b)
    }
}
impl From<f64> for Value {
    fn from(n: f64) -> Self {
        Value::Number(n)
    }
}
impl From<i32> for Value {
    fn from(n: i32) -> Self {
        Value::Number(n as f64)
    }
}
impl<T: Into<Value>> From<Option<T>> for Value {
    fn from(v: Option<T>) -> Self {
        v.map_or(Value::Null, Into::into)
    }
}

/// Whitespace as the rules trim it and split on it.
pub fn is_space(c: char) -> bool {
    matches!(
        c,
        '\t' | '\n' | '\u{b}' | '\u{c}' | '\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'
            ..='\u{200a}'
                | '\u{2028}'
                | '\u{2029}'
                | '\u{202f}'
                | '\u{205f}'
                | '\u{3000}'
                | '\u{feff}'
    )
}

pub fn trim(s: &str) -> &str {
    s.trim_matches(is_space)
}

/// Text compared as the rules compare it: by UTF-16 code units.
pub fn compare_text(a: &str, b: &str) -> Ordering {
    if a.is_ascii() && b.is_ascii() {
        return a.cmp(b);
    }
    a.encode_utf16().cmp(b.encode_utf16())
}

impl Value {
    pub fn is_undefined(&self) -> bool {
        matches!(self, Value::Undefined)
    }

    pub fn is_null(&self) -> bool {
        matches!(self, Value::Null)
    }

    /// Missing or null.
    pub fn is_nullish(&self) -> bool {
        matches!(self, Value::Undefined | Value::Null)
    }

    /// This, or `other` when this is missing or null.
    pub fn or_else(&self, other: Value) -> Value {
        if self.is_nullish() {
            other
        } else {
            self.clone()
        }
    }

    /// Whether the value counts as set: not missing, null, false, zero, not a number, or blank text.
    pub fn truthy(&self) -> bool {
        match self {
            Value::Undefined | Value::Null => false,
            Value::Bool(b) => *b,
            Value::Number(n) => !(*n == 0.0 || n.is_nan()),
            Value::String(s) => !s.is_empty(),
            Value::Array(_) | Value::Object(_) => true,
        }
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            Value::String(s) => Some(s),
            _ => None,
        }
    }

    pub fn as_number(&self) -> Option<f64> {
        match self {
            Value::Number(n) => Some(*n),
            _ => None,
        }
    }

    pub fn as_array(&self) -> Option<&[Value]> {
        match self {
            Value::Array(a) => Some(a),
            _ => None,
        }
    }

    pub fn as_object(&self) -> Option<&Object> {
        match self {
            Value::Object(o) => Some(o),
            _ => None,
        }
    }

    pub fn is_string(&self) -> bool {
        matches!(self, Value::String(_))
    }

    /// A field of a record ("length" of a list or text, an item of a list by its number); missing otherwise.
    pub fn get(&self, key: &str) -> Value {
        match self {
            Value::Object(o) => o.get(key).cloned().unwrap_or_default(),
            Value::Array(a) => {
                if key == "length" {
                    Value::Number(a.len() as f64)
                } else {
                    index_key(key)
                        .and_then(|i| a.get(i as usize).cloned())
                        .unwrap_or_default()
                }
            }
            Value::String(s) if key == "length" => Value::Number(s.encode_utf16().count() as f64),
            _ => Value::Undefined,
        }
    }

    /// `get` without the copy (Q11): the field itself, borrowed. The same value `get` gives for every
    /// key but "length", which is worked out, not held: a release build answers it as missing (the
    /// debug check below catches a caller that asks), so ask `get` for that.
    pub fn get_ref(&self, key: &str) -> &Value {
        const MISSING: &Value = &Value::Undefined;
        debug_assert!(key != "length", "get_ref can't lend a length");
        match self {
            Value::Object(o) => o.get(key).unwrap_or(MISSING),
            Value::Array(a) => index_key(key)
                .and_then(|i| a.get(i as usize))
                .unwrap_or(MISSING),
            _ => MISSING,
        }
    }

    /// The same value, as the rules match ids: equal text, equal numbers (never not-a-number), or the
    /// very same list or record.
    pub fn same(&self, other: &Value) -> bool {
        match (self, other) {
            (Value::Undefined, Value::Undefined) | (Value::Null, Value::Null) => true,
            (Value::Bool(a), Value::Bool(b)) => a == b,
            (Value::Number(a), Value::Number(b)) => a == b,
            (Value::String(a), Value::String(b)) => a == b,
            (Value::Array(a), Value::Array(b)) => Rc::ptr_eq(a, b),
            (Value::Object(a), Value::Object(b)) => Rc::ptr_eq(a, b),
            _ => false,
        }
    }

    /// `same`, except that not-a-number matches itself: how lists of ids are kept each once.
    pub fn same_zero(&self, other: &Value) -> bool {
        match (self, other) {
            (Value::Number(a), Value::Number(b)) if a.is_nan() && b.is_nan() => true,
            _ => self.same(other),
        }
    }

    pub fn is(&self, s: &str) -> bool {
        self.as_str() == Some(s)
    }

    /// The value written as text, as the rules write one into a key or a message.
    pub fn to_text(&self) -> String {
        match self {
            Value::Undefined => "undefined".into(),
            Value::Null => "null".into(),
            Value::Bool(b) => b.to_string(),
            Value::Number(n) => number_to_string(*n),
            Value::String(s) => s.to_string(),
            Value::Array(a) => a
                .iter()
                .map(|v| {
                    if v.is_nullish() {
                        String::new()
                    } else {
                        v.to_text()
                    }
                })
                .collect::<Vec<_>>()
                .join(","),
            Value::Object(_) => "[object Object]".into(),
        }
    }

    /// The value read as a number.
    pub fn to_number(&self) -> f64 {
        match self {
            Value::Undefined => f64::NAN,
            Value::Null => 0.0,
            Value::Bool(b) => f64::from(u8::from(*b)),
            Value::Number(n) => *n,
            Value::String(s) => text_to_number(s),
            Value::Array(_) | Value::Object(_) => text_to_number(&self.to_text()),
        }
    }

    /// The order of two values, as the rules compare dates, times and ids; None when they can't be
    /// compared (a value that isn't a number against a number).
    pub fn compare(&self, other: &Value) -> Option<Ordering> {
        let a = self.primitive();
        let b = other.primitive();
        if let (Value::String(x), Value::String(y)) = (&a, &b) {
            return Some(compare_text(x, y));
        }
        a.to_number().partial_cmp(&b.to_number())
    }

    fn primitive(&self) -> Value {
        match self {
            Value::Array(_) | Value::Object(_) => Value::from(self.to_text()),
            other => other.clone(),
        }
    }

    pub fn lt(&self, other: &Value) -> bool {
        self.compare(other) == Some(Ordering::Less)
    }
    pub fn gt(&self, other: &Value) -> bool {
        self.compare(other) == Some(Ordering::Greater)
    }
    pub fn le(&self, other: &Value) -> bool {
        matches!(self.compare(other), Some(Ordering::Less | Ordering::Equal))
    }
    pub fn ge(&self, other: &Value) -> bool {
        matches!(
            self.compare(other),
            Some(Ordering::Greater | Ordering::Equal)
        )
    }

    /// A copy of a record with one field set (in its place when there already).
    pub fn with(&self, key: &str, value: Value) -> Value {
        let mut o = self.as_object().cloned().unwrap_or_default();
        o.set(key, value);
        Value::Object(Rc::new(o))
    }
}

/// Digits in base 2, 8 or 16 as the nearest number, rounded as JavaScript rounds them (to nearest, ties
/// to even), however many digits there are: past 2^53 a plain fold would round at every step.
fn whole_in_radix(digits: &str, radix: u32) -> f64 {
    let width = radix.trailing_zeros();
    let mut bits: Vec<bool> = Vec::new();
    for c in digits.chars() {
        let d = c.to_digit(radix).unwrap_or(0);
        for k in (0..width).rev() {
            let bit = d >> k & 1 == 1;
            if bit || !bits.is_empty() {
                bits.push(bit);
            }
        }
    }
    if bits.len() <= 53 {
        return bits
            .iter()
            .fold(0.0, |n, &b| n * 2.0 + f64::from(u8::from(b)));
    }
    let mut mantissa = bits[..53].iter().fold(0u64, |n, &b| n << 1 | u64::from(b));
    let half = bits[53];
    let rest = bits[54..].iter().any(|&b| b);
    if half && (rest || mantissa & 1 == 1) {
        mantissa += 1;
    }
    let shift = (bits.len() - 53) as i32;
    if shift > 1023 {
        return f64::INFINITY;
    }
    mantissa as f64 * 2f64.powi(shift)
}

/// Text read as a number: blank is zero; digits with an optional sign, point and exponent; 0x, 0o and 0b
/// whole numbers; Infinity; anything else isn't a number.
pub fn text_to_number(s: &str) -> f64 {
    let t = trim(s);
    if t.is_empty() {
        return 0.0;
    }
    for (prefix, radix) in [
        ("0x", 16),
        ("0X", 16),
        ("0o", 8),
        ("0O", 8),
        ("0b", 2),
        ("0B", 2),
    ] {
        if let Some(rest) = t.strip_prefix(prefix) {
            if rest.is_empty() || !rest.chars().all(|c| c.is_digit(radix)) {
                return f64::NAN;
            }
            return whole_in_radix(rest, radix);
        }
    }
    let (sign, body) = match t.as_bytes()[0] {
        b'-' => (-1.0, &t[1..]),
        b'+' => (1.0, &t[1..]),
        _ => (1.0, t),
    };
    if body == "Infinity" {
        return sign * f64::INFINITY;
    }
    let ok = {
        let b = body.as_bytes();
        let mut i = 0;
        let mut digits = 0;
        while i < b.len() && b[i].is_ascii_digit() {
            i += 1;
            digits += 1;
        }
        if i < b.len() && b[i] == b'.' {
            i += 1;
            while i < b.len() && b[i].is_ascii_digit() {
                i += 1;
                digits += 1;
            }
        }
        let mut good = digits > 0;
        if good && i < b.len() && (b[i] == b'e' || b[i] == b'E') {
            i += 1;
            if i < b.len() && (b[i] == b'+' || b[i] == b'-') {
                i += 1;
            }
            let start = i;
            while i < b.len() && b[i].is_ascii_digit() {
                i += 1;
            }
            good = i > start;
        }
        good && i == b.len()
    };
    if !ok {
        return f64::NAN;
    }
    sign * body.parse::<f64>().unwrap_or(f64::NAN)
}

/// A value as a key the rules look records up by: values that are `same_zero` give equal keys.
#[derive(Clone, PartialEq, Eq, Hash, Debug)]
enum Key {
    Undefined,
    Null,
    Bool(bool),
    Number(u64),
    String(Rc<str>),
    Ref(usize),
}

fn key_of(v: &Value) -> Key {
    match v {
        Value::Undefined => Key::Undefined,
        Value::Null => Key::Null,
        Value::Bool(b) => Key::Bool(*b),
        Value::Number(n) => Key::Number(if n.is_nan() {
            f64::NAN.to_bits()
        } else if *n == 0.0 {
            0
        } else {
            n.to_bits()
        }),
        Value::String(s) => Key::String(s.clone()),
        Value::Array(a) => Key::Ref(Rc::as_ptr(a) as *const u8 as usize),
        Value::Object(o) => Key::Ref(Rc::as_ptr(o) as *const u8 as usize),
    }
}

/// Values found by key, in the order their keys were first set. The keys are held, so a list or
/// record used as a key stays the one it was.
#[derive(Clone, Debug)]
pub struct KeyMap<V> {
    index: HashMap<Key, usize>,
    entries: Vec<(Value, V)>,
}

impl<V> Default for KeyMap<V> {
    fn default() -> Self {
        KeyMap {
            index: HashMap::new(),
            entries: Vec::new(),
        }
    }
}

impl<V> KeyMap<V> {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn get(&self, key: &Value) -> Option<&V> {
        self.index.get(&key_of(key)).map(|&i| &self.entries[i].1)
    }

    pub fn get_mut(&mut self, key: &Value) -> Option<&mut V> {
        match self.index.get(&key_of(key)) {
            Some(&i) => Some(&mut self.entries[i].1),
            None => None,
        }
    }

    pub fn has(&self, key: &Value) -> bool {
        self.index.contains_key(&key_of(key))
    }

    /// Sets a key's value: in its place when it is there already.
    pub fn set(&mut self, key: Value, value: V) {
        let k = key_of(&key);
        match self.index.get(&k) {
            Some(&i) => self.entries[i].1 = value,
            None => {
                self.index.insert(k, self.entries.len());
                self.entries.push((key, value));
            }
        }
    }

    /// The value for a key, set to `make()` first when there is none.
    pub fn entry(&mut self, key: &Value, make: impl FnOnce() -> V) -> &mut V {
        let k = key_of(key);
        let i = match self.index.get(&k) {
            Some(&i) => i,
            None => {
                self.index.insert(k, self.entries.len());
                self.entries.push((key.clone(), make()));
                self.entries.len() - 1
            }
        };
        &mut self.entries[i].1
    }

    pub fn iter(&self) -> impl Iterator<Item = (&Value, &V)> {
        self.entries.iter().map(|(k, v)| (k, v))
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }
}

/// Values each kept once (by `same_zero`), in the order first added.
#[derive(Clone, Debug, Default)]
pub struct KeySet(KeyMap<()>);

impl KeySet {
    pub fn new() -> Self {
        Self::default()
    }
    pub fn add(&mut self, v: Value) {
        if !self.0.has(&v) {
            self.0.set(v, ());
        }
    }
    pub fn has(&self, v: &Value) -> bool {
        self.0.has(v)
    }
    pub fn values(&self) -> Vec<Value> {
        self.0.iter().map(|(k, _)| k.clone()).collect()
    }
    pub fn len(&self) -> usize {
        self.0.len()
    }
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fields_named_by_a_number_come_first() {
        let o = Object::of(vec![
            ("b", text("x")),
            ("2", text("y")),
            ("a", text("z")),
            ("1", text("w")),
        ]);
        let keys: Vec<&str> = o.entries().map(|(k, _)| k).collect();
        assert_eq!(keys, ["1", "2", "b", "a"]);
    }

    #[test]
    fn get_ref_lends_what_get_gives() {
        let rec = record(vec![("name", text("Ann")), ("n", Value::Number(2.0))]);
        let items = list(vec![text("a"), Value::Null]);
        let values = [
            rec,
            items,
            text("abc"),
            Value::Number(1.0),
            Value::Undefined,
        ];
        for v in &values {
            for key in ["name", "n", "0", "1", "2", "missing", "01"] {
                let (lent, got) = (v.get_ref(key), v.get(key));
                assert!(lent.same(&got) && lent.is_undefined() == got.is_undefined());
            }
        }
    }

    #[test]
    fn text_reads_as_a_number_as_the_rules_read_it() {
        assert_eq!(text_to_number(" 4 "), 4.0);
        assert_eq!(text_to_number(""), 0.0);
        assert_eq!(text_to_number("0x10"), 16.0);
        assert!(text_to_number("4a").is_nan());
        assert_eq!(text_to_number("-Infinity"), f64::NEG_INFINITY);
        assert_eq!(text_to_number("1e3"), 1000.0);
        assert!(text_to_number(".").is_nan());
    }

    #[test]
    fn values_compare_as_text_when_both_are_text_else_as_numbers() {
        assert!(text("10").lt(&text("9")));
        assert!(Value::Number(9.0).lt(&text("10")));
        assert_eq!(Value::Undefined.compare(&text("a")), None);
        assert!(!Value::Undefined.le(&Value::Undefined));
    }

    #[test]
    fn hex_past_2_to_the_53_rounds_as_javascript_rounds_it() {
        assert_eq!(text_to_number("0x200000000000011"), 2f64.powi(57) + 32.0);
        assert_eq!(text_to_number("0x200000000000010"), 2f64.powi(57));
        assert_eq!(text_to_number("0x200000000000030"), 2f64.powi(57) + 64.0);
        assert_eq!(text_to_number("0x1fffffffffffff"), 9007199254740991.0);
        assert_eq!(text_to_number("0b101"), 5.0);
        assert_eq!(
            text_to_number(&format!("0x{}", "f".repeat(300))),
            f64::INFINITY
        );
        assert_eq!(
            text_to_number(&format!("0x{}", "f".repeat(256))),
            f64::INFINITY
        );
    }
}
