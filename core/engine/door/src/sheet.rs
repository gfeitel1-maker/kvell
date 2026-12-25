//! KIND-8, KIND-9: which department sheet a location has (`Sheet__c`): blank means early childhood; it is
//! never changed once the location has rooms or teachers; and only one Kvell knows is taken. As
//! memoryDoor's `meetsSheet` and Salesforce's KvellSheets.

use kvell_rules::Value;
use kvell_rules::value::trim;

/// The sheets Kvell ships beside early childhood's, which is kept as blank: none yet. memoryDoor's
/// `SHEETS` and KvellSheets hold the same (scripts/kinds.test.js).
pub(crate) const SHEETS: [&str; 0] = [];

pub(crate) const UNKNOWN: &str = "Kvell doesn't know that department sheet. Nothing was saved.";

#[derive(Debug, PartialEq)]
pub(crate) enum Refused {
    /// The location has rooms or teachers, so its sheet stays.
    Kept,
    /// Not a sheet Kvell knows.
    Unknown,
}

fn name(record: &Value) -> String {
    let held = record.get("Sheet__c");
    if held.is_nullish() {
        String::new()
    } else {
        trim(&held.to_text()).to_string()
    }
}

/// Why a location's record can't be saved as `after` over `before` (none when it is being added), knowing
/// the sheets `known`; `has_records`: it has rooms or teachers.
pub(crate) fn refuses(
    known: &[&str],
    before: Option<&Value>,
    after: &Value,
    has_records: bool,
) -> Option<Refused> {
    let (was, is) = (before.map(name).unwrap_or_default(), name(after));
    if was == is {
        None
    } else if has_records {
        Some(Refused::Kept)
    } else if !is.is_empty() && !known.contains(&is.as_str()) {
        Some(Refused::Unknown)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kvell_rules::value::{record, text};

    fn of(sheet: &str) -> Value {
        record(vec![("Sheet__c", text(sheet))])
    }

    // KIND-8, KIND-9, with a made-up sheet.
    #[test]
    fn a_made_up_sheet_is_set_while_empty_and_then_kept() {
        let known = ["zorps"];
        assert_eq!(refuses(&known, None, &of("zorps"), false), None);
        assert_eq!(refuses(&known, Some(&of("")), &of("zorps"), false), None);
        assert_eq!(
            refuses(&known, Some(&of("zorps")), &of("zorps"), true),
            None
        );
        for (was, is) in [("", "zorps"), ("zorps", ""), ("zorps", "plim")] {
            assert_eq!(
                refuses(&known, Some(&of(was)), &of(is), true),
                Some(Refused::Kept)
            );
        }
    }

    // KIND-9: never taken for early childhood.
    #[test]
    fn an_unknown_sheet_is_refused() {
        assert_eq!(
            refuses(&SHEETS, None, &of("plim"), false),
            Some(Refused::Unknown)
        );
        assert_eq!(refuses(&SHEETS, None, &of("  "), false), None);
    }
}
