//! How names are put in order: the one thing the rules ask of the place they run.
//!
//! R35: names are read as a person reads them ("Room 2" before "Room 10", letter case and accents
//! aside), in the order the person's own language support gives, which is large (every script and its
//! letters) and already in every place Kvell runs: the browser, the Windows program's page and the
//! Cloudflare worker all have it (JavaScript's `Intl.Collator`). So the rules don't carry a copy of it:
//! whoever runs them hands them a `TextOrder`. The rules built as WebAssembly ask the page's own
//! (core/engine/wasm), so names sort exactly as they did when the rules were JavaScript.
//!
//! `PlainOrder` is a small stand-in for running the rules outside a page (`cargo test`): right for names
//! written in plain letters, digits, spaces and common punctuation, which is what the case files hold,
//! and not meant for more.

use std::cmp::Ordering;

use crate::value::Value;

/// The two orders the rules use.
pub trait TextOrder {
    /// R35: names as a person reads them: numbers by their value, letter case and accents aside
    /// (`Intl.Collator('en', { numeric: true, sensitivity: 'base' })`). Equal when they read the same.
    fn names(&self, a: &str, b: &str) -> Ordering;
    /// Text in the language's ordinary order, letter case only breaking ties (`localeCompare`).
    fn text(&self, a: &str, b: &str) -> Ordering;
}

/// R35: two names in the order a person reads them; a missing name reads as blank, anything else as its text.
pub fn compare_names(order: &dyn TextOrder, a: &Value, b: &Value) -> Ordering {
    order.names(&name_text(a), &name_text(b))
}

/// A name as `compare_names` reads it: blank when missing or null, else its text.
pub fn name_text(name: &Value) -> String {
    if name.is_nullish() {
        String::new()
    } else {
        name.to_text()
    }
}

/// The stand-in order for plain names (see the module's note).
pub struct PlainOrder;

#[derive(PartialEq, Eq, PartialOrd, Ord, Debug)]
enum Weight {
    Space,
    Mark(u32),
    Number(usize, String),
    Letter(char),
    Other(u32),
}

const MARKS: &str = "_-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$";

fn letter(c: char) -> Option<char> {
    let base = match c {
        'à'..='å' | 'À'..='Å' => 'a',
        'ç' | 'Ç' => 'c',
        'è'..='ë' | 'È'..='Ë' => 'e',
        'ì'..='ï' | 'Ì'..='Ï' => 'i',
        'ñ' | 'Ñ' => 'n',
        'ò'..='ö' | 'Ò'..='Ö' => 'o',
        'ù'..='ü' | 'Ù'..='Ü' => 'u',
        'ý' | 'ÿ' | 'Ý' => 'y',
        c if c.is_ascii_alphabetic() => c.to_ascii_lowercase(),
        _ => return None,
    };
    Some(base)
}

fn weights(s: &str, numeric: bool) -> Vec<Weight> {
    let mut out = Vec::new();
    let mut chars = s.chars().peekable();
    while let Some(c) = chars.next() {
        if c.is_ascii_digit() && numeric {
            let mut digits = String::from(c);
            while let Some(&d) = chars.peek().filter(|d| d.is_ascii_digit()) {
                digits.push(d);
                chars.next();
            }
            let value = digits.trim_start_matches('0').to_string();
            out.push(Weight::Number(value.len(), value));
        } else if c.is_ascii_digit() {
            out.push(Weight::Number(1, c.to_string()));
        } else if c.is_whitespace() {
            out.push(Weight::Space);
        } else if let Some(i) = MARKS.find(c) {
            out.push(Weight::Mark(i as u32));
        } else if let Some(l) = letter(c) {
            out.push(Weight::Letter(l));
        } else {
            out.push(Weight::Other(c as u32));
        }
    }
    out
}

impl TextOrder for PlainOrder {
    fn names(&self, a: &str, b: &str) -> Ordering {
        weights(a, true).cmp(&weights(b, true))
    }

    fn text(&self, a: &str, b: &str) -> Ordering {
        weights(a, false).cmp(&weights(b, false)).then_with(|| {
            // Letter case breaks the tie, small letters first.
            let flip = |s: &str| {
                s.chars()
                    .map(|c| {
                        if c.is_lowercase() {
                            c.to_ascii_uppercase()
                        } else {
                            c.to_ascii_lowercase()
                        }
                    })
                    .collect::<String>()
            };
            flip(a).cmp(&flip(b))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn r35_plain_names_read_as_a_person_reads_them() {
        let o = PlainOrder;
        assert_eq!(o.names("Room 2", "Room 10"), Ordering::Less);
        assert_eq!(o.names("room 2", "Room 2"), Ordering::Equal);
        assert_eq!(o.names("", "Bees"), Ordering::Less);
        assert_eq!(o.names("Bees", "room 2"), Ordering::Less);
        assert_eq!(o.names("Zoë", "zoe"), Ordering::Equal);
        assert_eq!(o.text("t-a", "t1"), Ordering::Less);
        assert_eq!(o.text("a", "A"), Ordering::Less);
    }
}
