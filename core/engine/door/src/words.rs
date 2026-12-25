//! A center's word said in a sentence (KIND-13), as the screens' kvellWords says it. The word is the
//! center's own text: it is only ever read and written out, never taken for a pattern.

/// The singular a plural key of Kvell's words is made from ("rooms": "room"), for the keys the door says.
pub(crate) fn singular_of(key: &str) -> Option<&'static str> {
    match key {
        "teachers" => Some("teacher"),
        "rooms" => Some("room"),
        "locations" => Some("location"),
        "messages" => Some("message"),
        _ => None,
    }
}

/// A word in the plural by English spelling, as kvellWords' pluralOf: "class" to "classes", "family" to
/// "families", else an "s" added.
pub(crate) fn plural_of(term: &str) -> String {
    let low = term.to_ascii_lowercase();
    if ["s", "x", "z", "ch", "sh"].iter().any(|e| low.ends_with(e)) {
        return format!("{term}es");
    }
    let mut back = low.chars().rev();
    match (back.next(), back.next()) {
        (Some('y'), Some(before)) if !"aeiou".contains(before) => {
            format!("{}ies", &term[..term.len() - 1])
        }
        _ => format!("{term}s"),
    }
}

/// Starts said like "you" or "won", which take "a" though spelled with a vowel (kvellWords' A_BEFORE).
const A_BEFORE: [&str; 15] = [
    "unani", "uni", "usu", "use", "usa", "ute", "uti", "uran", "ure", "euro", "eu", "ewe", "uk",
    "once", "one",
];

/// The word with "a" or "an" before it, as kvellWords' aWord.
pub(crate) fn with_a(word: &str) -> String {
    let low = word.to_ascii_lowercase();
    let an =
        low.starts_with(['a', 'e', 'i', 'o', 'u']) && !A_BEFORE.iter().any(|s| low.starts_with(s));
    format!("{} {word}", if an { "an" } else { "a" })
}

#[cfg(test)]
mod tests {
    use super::{plural_of, with_a};

    // KIND-13
    #[test]
    fn kind_13_a_word_is_made_plural_and_given_its_article_as_the_screens_do() {
        for (one, many) in [
            ("educator", "educators"),
            ("studio", "studios"),
            ("class", "classes"),
            ("BOX", "BOXes"),
            ("coach", "coaches"),
            ("family", "families"),
            ("day", "days"),
            ("y", "ys"),
            ("éy", "éies"),
            ("animal", "animals"),
        ] {
            assert_eq!(plural_of(one), many);
        }
        for (word, said) in [
            ("educator", "an educator"),
            ("studio", "a studio"),
            ("Aide", "an Aide"),
            ("usual plan", "a usual plan"),
            ("unit", "a unit"),
            ("under-two room", "an under-two room"),
            ("one-room school", "a one-room school"),
        ] {
            assert_eq!(with_a(word), said);
        }
    }
}
