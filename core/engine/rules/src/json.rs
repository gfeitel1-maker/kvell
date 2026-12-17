//! Values as text, three ways:
//! - `parse`: JSON read into values.
//! - `stringify`: a value as JSON, the way the rules write a record into a key (a missing field left
//!   out, a number JSON can't hold written null).
//! - `decode` and `encode`: the case files' way (core/engine/rules/cases/README.md), which is also how
//!   records and answers cross into and out of the rules built as WebAssembly: a missing value is
//!   "$undefined" and Infinity, -Infinity and NaN are { "$number": "Infinity" } and so on, so nothing is lost.

use std::rc::Rc;

use crate::number::number_to_string;
use crate::value::{Object, Value, text_to_number};

/// How deep lists and records may nest. Kvell's records nest a few levels; anything deeper is refused
/// cleanly here rather than running the rules (and the WebAssembly's stack) out of room.
pub const MAX_DEPTH: usize = 64;

/// JSON read into values, refusing what JSON.parse refuses: loose numbers ("+1", "01", "1."), a control
/// character unescaped inside text, a \u escape that isn't four hex digits, anything after the value;
/// and, beyond JSON.parse, anything nested more than `MAX_DEPTH` deep. A lone half of a UTF-16 pair is read
/// as U+FFFD (a deliberate difference, core/engine/rules/cases/README.md). Err says where it stopped.
pub fn parse(src: &str) -> Result<Value, String> {
    read(src, None)
}

/// `parse`, with every short field name and text held once in `shared` and each list and record
/// no larger than it needs: the same values, in much less memory, for a keeper that holds many records.
pub fn parse_shared(src: &str, shared: &mut Shared) -> Result<Value, String> {
    read(src, Some(shared))
}

/// Text held once, for `parse_shared`: field names and texts up to `SHORT` bytes (a date, an id, a
/// choice, Kvell's own field names), in at most about `MOST` bytes; anything longer is never held here, so what
/// a refused request sends leaves nothing behind (CLOUD-7).
#[derive(Default)]
pub struct Shared {
    held: std::collections::HashSet<Rc<str>>,
    /// About what `held` takes: each text's bytes, plus `EACH` for its count and its place in the set.
    bytes: usize,
    /// Only what is held already is shared; nothing new is held (see `only_held`).
    closed: bool,
}

const SHORT: usize = 40;
const EACH: usize = 32;
const MOST: usize = 4 << 20;

impl Shared {
    /// From now on (when `yes`), texts already held are shared and nothing new is held: for text a
    /// keeper reads but needn't hold, such as a request that may be refused, so it leaves nothing behind.
    pub fn only_held(&mut self, yes: bool) {
        self.closed = yes;
    }

    fn get(&mut self, s: &str) -> Rc<str> {
        if let Some(one) = self.held.get(s) {
            return Rc::clone(one);
        }
        let one: Rc<str> = Rc::from(s);
        if !self.closed && s.len() <= SHORT && self.bytes + s.len() + EACH <= MOST {
            self.bytes += s.len() + EACH;
            self.held.insert(Rc::clone(&one));
        }
        one
    }
}

fn read(src: &str, shared: Option<&mut Shared>) -> Result<Value, String> {
    let mut p = Parser {
        s: src.as_bytes(),
        src,
        i: 0,
        depth: 0,
        shared,
    };
    p.space();
    let v = p.value()?;
    p.space();
    if p.i != p.s.len() {
        return Err(format!("JSON: more after the value at {}", p.i));
    }
    Ok(v)
}

struct Parser<'a> {
    s: &'a [u8],
    src: &'a str,
    i: usize,
    depth: usize,
    shared: Option<&'a mut Shared>,
}

impl Parser<'_> {
    fn space(&mut self) {
        while self.i < self.s.len() && matches!(self.s[self.i], b' ' | b'\t' | b'\n' | b'\r') {
            self.i += 1;
        }
    }

    fn fail<T>(&self, what: &str) -> Result<T, String> {
        Err(format!("JSON: {what} at {}", self.i))
    }

    fn eat(&mut self, word: &str) -> bool {
        if self.s[self.i..].starts_with(word.as_bytes()) {
            self.i += word.len();
            true
        } else {
            false
        }
    }

    fn value(&mut self) -> Result<Value, String> {
        if matches!(self.s.get(self.i), Some(b'{' | b'[')) {
            if self.depth == MAX_DEPTH {
                return self.fail("nested too deep");
            }
            self.depth += 1;
            let v = self.inner();
            self.depth -= 1;
            return v;
        }
        self.inner()
    }

    /// A number as JSON writes one: -?(0|[1-9][0-9]*)(.[0-9]+)?([eE][+-]?[0-9]+)?
    fn number(&mut self) -> Result<Value, String> {
        let start = self.i;
        let digits = |p: &mut Self| {
            let from = p.i;
            while p.s.get(p.i).is_some_and(u8::is_ascii_digit) {
                p.i += 1;
            }
            p.i - from
        };
        self.eat("-");
        match self.s.get(self.i) {
            Some(b'0') => self.i += 1,
            Some(b'1'..=b'9') => {
                digits(self);
            }
            _ => return self.fail("not a number"),
        }
        if self.eat(".") && digits(self) == 0 {
            return self.fail("not a number");
        }
        if matches!(self.s.get(self.i), Some(b'e' | b'E')) {
            self.i += 1;
            if !self.eat("+") {
                self.eat("-");
            }
            if digits(self) == 0 {
                return self.fail("not a number");
            }
        }
        Ok(Value::Number(text_to_number(&self.src[start..self.i])))
    }

    fn inner(&mut self) -> Result<Value, String> {
        match self.s.get(self.i) {
            None => self.fail("nothing"),
            Some(b'{') => {
                self.i += 1;
                let mut o = Object::new();
                self.space();
                if self.eat("}") {
                    return Ok(Value::Object(Rc::new(o)));
                }
                loop {
                    self.space();
                    if self.s.get(self.i) != Some(&b'"') {
                        return self.fail("expected a key");
                    }
                    let key = self.string()?;
                    self.space();
                    if !self.eat(":") {
                        return self.fail("expected :");
                    }
                    self.space();
                    let v = self.value()?;
                    match self.shared.as_deref_mut() {
                        Some(shared) => o.set_shared(shared.get(&key), v),
                        None => o.set(&key, v),
                    }
                    self.space();
                    if self.eat(",") {
                        continue;
                    }
                    if self.eat("}") {
                        if self.shared.is_some() {
                            o.shrink();
                        }
                        return Ok(Value::Object(Rc::new(o)));
                    }
                    return self.fail("expected , or }");
                }
            }
            Some(b'[') => {
                self.i += 1;
                let mut a = Vec::new();
                self.space();
                if self.eat("]") {
                    return Ok(Value::Array(Rc::new(a)));
                }
                loop {
                    self.space();
                    a.push(self.value()?);
                    self.space();
                    if self.eat(",") {
                        continue;
                    }
                    if self.eat("]") {
                        if self.shared.is_some() {
                            a.shrink_to_fit();
                        }
                        return Ok(Value::Array(Rc::new(a)));
                    }
                    return self.fail("expected , or ]");
                }
            }
            Some(b'"') => {
                let s = self.string()?;
                Ok(match self.shared.as_deref_mut() {
                    Some(shared) => Value::String(shared.get(&s)),
                    None => Value::from(s),
                })
            }
            Some(_) => {
                if self.eat("true") {
                    return Ok(Value::Bool(true));
                }
                if self.eat("false") {
                    return Ok(Value::Bool(false));
                }
                if self.eat("null") {
                    return Ok(Value::Null);
                }
                self.number()
            }
        }
    }

    fn hex4(&mut self) -> Result<u32, String> {
        let h = self
            .src
            .get(self.i..self.i + 4)
            .ok_or("JSON: short \\u escape")?;
        // Exactly four hex digits: from_str_radix alone would take "+abc".
        if !h.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err("JSON: bad \\u escape".to_string());
        }
        self.i += 4;
        u32::from_str_radix(h, 16).map_err(|_| "JSON: bad \\u escape".to_string())
    }

    fn string(&mut self) -> Result<String, String> {
        self.i += 1;
        let mut out = String::new();
        loop {
            let start = self.i;
            while self.i < self.s.len() && self.s[self.i] != b'"' && self.s[self.i] != b'\\' {
                // A control character must be escaped inside JSON text, as JSON.parse holds it.
                if self.s[self.i] < 0x20 {
                    return self.fail("a control character in text");
                }
                self.i += 1;
            }
            out.push_str(&self.src[start..self.i]);
            match self.s.get(self.i) {
                None => return self.fail("unended text"),
                Some(b'"') => {
                    self.i += 1;
                    return Ok(out);
                }
                Some(_) => {
                    self.i += 1;
                    let c = *self.s.get(self.i).ok_or("JSON: unended escape")?;
                    self.i += 1;
                    match c {
                        b'"' => out.push('"'),
                        b'\\' => out.push('\\'),
                        b'/' => out.push('/'),
                        b'b' => out.push('\u{8}'),
                        b'f' => out.push('\u{c}'),
                        b'n' => out.push('\n'),
                        b'r' => out.push('\r'),
                        b't' => out.push('\t'),
                        b'u' => {
                            let hi = self.hex4()?;
                            let code = if (0xd800..0xdc00).contains(&hi)
                                && self.s[self.i..].starts_with(b"\\u")
                            {
                                let save = self.i;
                                self.i += 2;
                                let lo = self.hex4()?;
                                if (0xdc00..0xe000).contains(&lo) {
                                    0x10000 + ((hi - 0xd800) << 10) + (lo - 0xdc00)
                                } else {
                                    self.i = save;
                                    0xfffd
                                }
                            } else {
                                hi
                            };
                            out.push(char::from_u32(code).unwrap_or('\u{fffd}'));
                        }
                        _ => return self.fail("bad escape"),
                    }
                }
            }
        }
    }
}

fn write_text(out: &mut String, s: &str) {
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{8}' => out.push_str("\\b"),
            '\u{c}' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
}

/// A value as JSON, as the rules write a record into a key: a field that is missing is left out (a
/// missing item of a list is null), and a number JSON can't hold is null. Missing alone is None.
pub fn stringify(v: &Value) -> Option<String> {
    if v.is_undefined() {
        return None;
    }
    let mut out = String::new();
    write(&mut out, v, false);
    Some(out)
}

/// A value the case files' way: nothing is left out ("$undefined", { "$number": "NaN" }).
pub fn encode(v: &Value) -> String {
    let mut out = String::new();
    write(&mut out, v, true);
    out
}

fn write(out: &mut String, v: &Value, keep: bool) {
    match v {
        Value::Undefined => out.push_str(if keep { "\"$undefined\"" } else { "null" }),
        Value::Null => out.push_str("null"),
        Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Value::Number(n) if n.is_finite() => out.push_str(&number_to_string(*n)),
        Value::Number(n) => {
            if keep {
                out.push_str("{\"$number\":");
                write_text(out, &number_to_string(*n));
                out.push('}');
            } else {
                out.push_str("null");
            }
        }
        Value::String(s) => write_text(out, s),
        Value::Array(a) => {
            out.push('[');
            for (i, item) in a.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                write(out, item, keep);
            }
            out.push(']');
        }
        Value::Object(o) => {
            out.push('{');
            let mut first = true;
            for (k, item) in o.entries() {
                if item.is_undefined() && !keep {
                    continue;
                }
                if !first {
                    out.push(',');
                }
                first = false;
                write_text(out, k);
                out.push(':');
                write(out, item, keep);
            }
            out.push('}');
        }
    }
}

/// A value read the case files' way: "$undefined" is missing, { "$number": "…" } that number.
pub fn decode(v: &Value) -> Value {
    match v {
        Value::String(s) if &**s == "$undefined" => Value::Undefined,
        Value::Array(a) => Value::Array(Rc::new(a.iter().map(decode).collect())),
        Value::Object(o) => {
            if let Some(Value::String(n)) = o.get("$number") {
                return Value::Number(text_to_number(n));
            }
            let mut out = Object::new();
            for (k, item) in o.entries() {
                out.set(k, decode(item));
            }
            Value::Object(Rc::new(out))
        }
        other => other.clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_text_is_short_within_its_budget_and_never_new_while_only_held() {
        let mut shared = Shared::default();
        let long = "n".repeat(SHORT + 1);
        let src = format!(r#"{{"Name":"a","{long}":"{long}"}}"#);
        parse_shared(&src, &mut shared).unwrap();
        assert_eq!(shared.held.len(), 2); // "Name" and "a", never the long name
        // A name given twice, as JSON.parse reads it: the last value, in the first one's place.
        let twice = r#"{"Name":"a","Room":1,"Name":"b","Name":"c"}"#;
        let v = parse_shared(twice, &mut Shared::default()).unwrap();
        assert_eq!(encode(&v), r#"{"Name":"c","Room":1}"#);
        assert_eq!(encode(&v), encode(&parse(twice).unwrap()));
        assert_eq!(v.as_object().unwrap().entries().count(), 2);
        shared.only_held(true);
        parse_shared(r#"{"Name":"b","Other":"a"}"#, &mut shared).unwrap();
        assert_eq!(shared.held.len(), 2);
        shared.only_held(false);
        for n in 0..MOST {
            if shared.bytes + 40 + EACH > MOST {
                break;
            }
            shared.get(&format!("{n:040}"));
        }
        let most = shared.held.len();
        shared.get("one more");
        assert_eq!(shared.held.len(), most);
        assert!(shared.bytes <= MOST);
    }

    #[test]
    fn json_reads_back_as_it_was_written() {
        let src = r#"{"a":[1,"x\né",null,true],"b":{"$number":"NaN"},"c":"$undefined","d":-0.5}"#;
        let v = parse(src).unwrap();
        assert_eq!(
            encode(&v),
            r#"{"a":[1,"x\né",null,true],"b":{"$number":"NaN"},"c":"$undefined","d":-0.5}"#
        );
        let d = decode(&v);
        assert_eq!(
            encode(&d),
            r#"{"a":[1,"x\né",null,true],"b":{"$number":"NaN"},"c":"$undefined","d":-0.5}"#
        );
        assert_eq!(
            stringify(&d).unwrap(),
            r#"{"a":[1,"x\né",null,true],"b":null,"d":-0.5}"#
        );
    }

    #[test]
    fn json_is_read_as_strictly_as_json_parse_reads_it() {
        for loose in ["+1", "01", "1.", ".5", "1e", "-", "--1", "1e+", "0x10"] {
            assert!(parse(loose).is_err(), "{loose} was read");
        }
        for fine in ["0", "-0", "10", "1.5", "1e3", "1E-3", "-0.25e+2"] {
            assert!(parse(fine).is_ok(), "{fine} was refused");
        }
    }

    #[test]
    fn text_is_read_as_strictly_as_json_parse_reads_it() {
        for loose in [
            "\"a\nb\"",
            "\"a\tb\"",
            "\"\u{1}\"",
            r#""\u+abc""#,
            r#""\u-abc""#,
            r#""\u12""#,
            r#""\uzzzz""#,
        ] {
            assert!(parse(loose).is_err(), "{loose:?} was read");
        }
        assert_eq!(parse(r#""a\tb\u00e9""#).unwrap().to_text(), "a\tbé");
    }

    #[test]
    fn json_nested_too_deep_is_refused_cleanly() {
        let deep = |n: usize| format!("{}{}", "[".repeat(n), "]".repeat(n));
        assert!(parse(&deep(MAX_DEPTH)).is_ok());
        assert!(
            parse(&deep(MAX_DEPTH + 1))
                .unwrap_err()
                .contains("nested too deep")
        );
        assert!(parse(&deep(100_000)).is_err());
    }

    #[test]
    fn a_lone_surrogate_is_read_as_the_replacement_character() {
        // A deliberate difference (cases/README.md): JavaScript keeps the lone half.
        assert_eq!(parse(r#""a\ud800b""#).unwrap().to_text(), "a\u{fffd}b");
    }
}
