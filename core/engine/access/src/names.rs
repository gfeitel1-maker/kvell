//! Where a person's full name is written in text (HIST-30): what an erasure takes out, and what a position's title
//! may not hold. The door asks it for both, and the move for its titles, so all three find the same names.

use crate::letters::{fold, letter_or_number, mark};

/// The spaces between a name's words, and those trimmed from either end of an ID number, the same in every
/// keeper (not every kind of white space: no U+0085 and no U+FEFF).
pub fn is_space(c: char) -> bool {
    matches!(
        c,
        '\t' | '\n' | '\u{b}' | '\u{c}' | '\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'
            ..='\u{200a}' | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}'
    )
}

/// The character at `i`, if any.
pub fn at(text: &[char], i: usize) -> Option<char> {
    text.get(i).copied()
}

/// The character `back` places before `i`, if any.
pub fn back(text: &[char], i: usize, back: usize) -> Option<char> {
    i.checked_sub(back).and_then(|j| at(text, j))
}

/// HIST-30: a letter, a digit or a mark joined to a letter (`[\p{L}\p{N}\p{M}]`): what makes a word longer.
pub fn wordy(c: Option<char>) -> bool {
    c.is_some_and(|c| letter_or_number(c) || mark(c))
}

/// HIST-30: the apostrophes that count alike: straight ('), and curly (U+2018, U+2019).
fn apostrophe(c: Option<char>) -> bool {
    matches!(c, Some('\'' | '\u{2018}' | '\u{2019}'))
}

/// A name's words, each as its characters.
pub type Words = Vec<Vec<char>>;

/// HIST-30: the words of a name, split at any spaces (`is_space`).
pub fn name_words(name: &str) -> Words {
    name.split(is_space)
        .filter(|w| !w.is_empty())
        .map(|w| w.chars().collect())
        .collect()
}

/// Where the name `words` is written from `start` in `text` (its words with any spaces between them, any
/// kind of apostrophe, letter case ignored): where it ends.
fn name_at(text: &[char], start: usize, words: &Words) -> Option<usize> {
    let mut end = start;
    for (k, word) in words.iter().enumerate() {
        if k > 0 {
            let from = end;
            while at(text, end).is_some_and(is_space) {
                end += 1;
            }
            if end == from {
                return None;
            }
        }
        for &p in word {
            let c = at(text, end)?;
            let alike = if apostrophe(Some(p)) {
                apostrophe(Some(c))
            } else {
                c == p || fold(c) == fold(p)
            };
            if !alike {
                return None;
            }
            end += 1;
        }
    }
    Some(end)
}

/// HIST-30: whether a name found at `text[start..end]` stands whole: no letter, digit or hyphen touches
/// either end, nor an apostrophe that joins it to a letter ("O'Kim Sample", "Kim Sample'son" are other
/// names); "'s" or a bare apostrophe after it is its possessive ("Kim Sample's", "Kim Sample'"), and
/// quotes about it ('Kim Sample') don't join.
fn stands_whole(text: &[char], start: usize, end: usize) -> bool {
    let before = back(text, start, 1);
    if wordy(before) || before == Some('-') {
        return false;
    }
    if apostrophe(before) && wordy(back(text, start, 2)) {
        return false;
    }
    let after = at(text, end);
    if wordy(after) || after == Some('-') {
        return false;
    }
    if !apostrophe(after) || !wordy(at(text, end + 1)) {
        return true;
    }
    matches!(at(text, end + 1), Some('s' | 'S'))
        && !wordy(at(text, end + 2))
        && at(text, end + 2) != Some('-')
}

/// Every place, left to right, where `found` finds something from `start` that `whole` says stands on
/// its own, as a global regular expression scans: after one that stands, the scan goes on from its end;
/// after one that doesn't, from the character after its start (a whole one may start inside it).
pub fn spans(
    text: &[char],
    found: impl Fn(&[char], usize) -> Option<usize>,
    whole: impl Fn(&[char], usize, usize) -> bool,
) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    let mut start = 0;
    while start < text.len() {
        match found(text, start) {
            Some(end) if whole(text, start, end) => {
                out.push((start, end));
                start = end;
            }
            _ => start += 1,
        }
    }
    out
}

/// HIST-30: where the name `words` stands whole in `text`, as character places [start, end), first to
/// last (wholeName.ts's `wholeNameAt`).
pub fn whole_name_at(text: &[char], words: &Words) -> Vec<(usize, usize)> {
    if words.is_empty() {
        return Vec::new();
    }
    spans(text, |t, start| name_at(t, start, words), stands_whole)
}

/// Whether `text` holds this name whole, when it has two words or more. A position's title may not: of anyone on
/// People and access when one is added (the door), nor of anyone in the facts when a center is moved over.
pub fn holds_full_name(text: &str, name: &str) -> bool {
    let words = name_words(name);
    let chars: Vec<char> = text.chars().collect();
    words.len() > 1 && !whole_name_at(&chars, &words).is_empty()
}

#[cfg(test)]
mod tests {
    use super::holds_full_name;

    // HIST-30
    #[test]
    fn a_title_holds_a_full_name_only_whole() {
        let holds = |text: &str| holds_full_name(text, " Kim  O'Weiß ");
        for text in [
            "Kim O'Weiß",
            "Lead, KIM\u{a0}\tO\u{2019}WEIẞ's room",
            "xKim O'Weiß, 'kim o\u{2018}weiß'",
        ] {
            assert!(holds(text), "{text}");
        }
        for text in [
            "",
            "Kim",
            "Kim O'Weiß-Lee",
            "Mary-Kim O'Weiß",
            "O'Kim O'Weiß",
            "Kim O'Weiß's-x",
            "Kim O'Weiß\u{301}",
            "KimO'Weiß",
        ] {
            assert!(!holds(text), "{text}");
        }
    }

    // HIST-30
    #[test]
    fn a_name_of_one_word_or_none_is_never_held() {
        for name in ["", " \t", "Kim"] {
            assert!(!holds_full_name("Kim \t", name), "{name}");
        }
    }
}
