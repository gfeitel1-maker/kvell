//! What the tables' tests compare a whole answer with.

use kvell_rules::Value;

/// The same value: a record's fields in any order, a list's items in theirs. A missing field isn't null.
pub fn equal(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b.iter()).all(|(a, b)| equal(a, b))
        }
        (Value::Object(a), Value::Object(b)) => {
            a.entries().count() == b.entries().count()
                && a.entries()
                    .all(|(name, value)| b.get(name).is_some_and(|other| equal(value, other)))
        }
        _ => a.same(b),
    }
}
