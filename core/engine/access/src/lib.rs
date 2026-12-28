//! The access question in Rust (docs/engineering/access-question.md, which decides every answer;
//! protocol ACCESS-54 to ACCESS-70, planned): who may do what once a center has several departments.
//!
//! `may(center, user, action, day)` answers it. The records arrive as values, checked and never trusted:
//! anything that can't be read is a no, never a fault. The same question is answered in Apex (`KvellMay`)
//! and in JavaScript beside core/door/memoryDoor.js, and one table of cases
//! (core/door/cases/staticresources/KvellAccessCases.json) holds all three to the same answers.
//!
//! What a change to access does, once the question says who may make it, is `change`
//! (docs/engineering/access-changes.md). What a center's move to these records comes to, and what stops it, is
//! `move_over` (docs/engineering/access-move.md), which the door alone calls.
//!
//! The doors ask the first two only in a center moved over (none is yet), and nothing is kept between questions.

mod change;
pub mod letters;
mod move_over;
pub mod names;

pub use change::{change, name_super};
pub use move_over::move_over;

use kvell_rules::Value;

/// What `may` answers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Answer {
    No,
    Yes,
    /// A yes that is kept in the access record as "one super admin".
    Alone,
}

impl Answer {
    /// The answer as every part writes it: "no", "yes" or "alone".
    pub fn text(self) -> &'static str {
        match self {
            Answer::No => "no",
            Answer::Yes => "yes",
            Answer::Alone => "alone",
        }
    }

    fn yes_if(yes: bool) -> Answer {
        if yes { Answer::Yes } else { Answer::No }
    }
}

/// Whether `user` (the id of who is asking) may do `action` in `center` on `day`, the center's own day.
pub fn may(center: &Value, user: &Value, action: &Value, day: &Value) -> Answer {
    let Some(day) = real_date(day) else {
        return Answer::No;
    };
    let center = Center {
        records: center,
        day,
    };
    let Some(me) = center.user(user) else {
        return Answer::No;
    };
    let part = action.get_ref("part");
    match action.get_ref("do").as_str() {
        Some("open") => Answer::yes_if(center.may_open(me, part)),
        Some("name") => Answer::yes_if(
            center.may_open(me, part) || (me.is_super && center.part(part).is_some()),
        ),
        Some("ask") => Answer::yes_if(center.may_ask(me, part)),
        Some("askSuper" | "runAccess" | "erase") => Answer::yes_if(me.is_super),
        Some("decide") => center.may_decide(me, action, |asker| center.may_ask(asker, part)),
        Some("decideSuper") => center.may_decide(me, action, |asker| asker.is_super),
        Some("remove") => Answer::yes_if(
            me.is_super
                && center
                    .user(action.get_ref("user"))
                    .is_some_and(|u| center.has_super_admin_besides(u.person)),
        ),
        Some("stepDown") => {
            Answer::yes_if(me.is_super && center.has_super_admin_besides(me.person))
        }
        _ => Answer::No,
    }
}

/// A user who counts.
#[derive(Clone, Copy)]
struct User<'a> {
    id: &'a str,
    person: &'a str,
    /// A super admin. It opens no part by itself.
    is_super: bool,
}

/// A center's records, read for one day.
struct Center<'a> {
    records: &'a Value,
    day: &'a str,
}

impl<'a> Center<'a> {
    /// The user who counts with this id.
    fn user(&self, id: &Value) -> Option<User<'a>> {
        let id = id_of(id)?;
        let entry = only_entry(self.records, "users", id)?;
        if is_removed(entry) {
            return None;
        }
        Some(User {
            // The records' own text, which outlives the question's.
            id: id_of(entry.get_ref("Id"))?,
            person: id_of(entry.get_ref("Person"))?,
            is_super: is_marked_super(entry),
        })
    }

    /// The part with this id, when `parts` holds it exactly once.
    fn part(&self, id: &Value) -> Option<&'a Value> {
        only_entry(self.records, "parts", id_of(id)?)
    }

    /// The part and everything above it, by id; None when the chain is broken.
    fn chain(&self, part: &Value) -> Option<Vec<&'a str>> {
        let mut chain = Vec::new();
        let mut at = self.part(part)?;
        loop {
            let id = id_of(at.get_ref("Id"))?;
            if chain.contains(&id) {
                return None;
            }
            chain.push(id);
            let under = at.get_ref("Under");
            if under.is_nullish() {
                return Some(chain);
            }
            at = self.part(under)?;
        }
    }

    /// The holders, that day, of the positions that count and are in charge of a part with this chain, as
    /// they are written: whether each is a user who counts is the caller's to ask.
    fn holders(&self, chain: &[&str]) -> impl Iterator<Item = &'a Value> {
        entries(self.records, "positions")
            .filter(|p| is_on(chain, p.get_ref("Part")))
            .filter(|p| {
                id_of(p.get_ref("Id"))
                    .is_some_and(|id| only_entry(self.records, "positions", id).is_some())
            })
            .flat_map(|p| entries(p, "Holders"))
            .filter(|h| runs_on(h, self.day))
            .map(|h| h.get_ref("User"))
    }

    fn in_charge(&self, user: User, chain: &[&str]) -> bool {
        self.holders(chain).any(|holder| holder.is(user.id))
    }

    fn may_open(&self, user: User, part: &Value) -> bool {
        self.chain(part).is_some_and(|chain| {
            self.in_charge(user, &chain)
                || entries(self.records, "letIns").any(|l| {
                    l.get_ref("User").is(user.id)
                        && is_on(&chain, l.get_ref("Part"))
                        && runs_on(l, self.day)
                })
        })
    }

    fn may_ask(&self, user: User, part: &Value) -> bool {
        self.chain(part).is_some_and(|chain| {
            let nobody_in_charge = || !self.holders(&chain).any(|h| self.user(h).is_some());
            self.in_charge(user, &chain)
                || (user.is_super && (self.is_only_super_admin(user) || nobody_in_charge()))
        })
    }

    /// `may_still_ask` is the asking itself, answered for the asker as things are now.
    fn may_decide(
        &self,
        user: User,
        action: &Value,
        may_still_ask: impl Fn(User) -> bool,
    ) -> Answer {
        let (true, Some(asker), Some(for_person)) = (
            user.is_super,
            self.user(action.get_ref("askedBy")),
            id_of(action.get_ref("forPerson")),
        ) else {
            return Answer::No;
        };
        if !may_still_ask(asker) {
            return Answer::No;
        }
        if asker.person != user.person && for_person != user.person {
            Answer::Yes
        } else if self.is_only_super_admin(user) {
            Answer::Alone
        } else {
            Answer::No
        }
    }

    /// Counted by person, for a super admin. Any entry that might be a super admin stands against it unless
    /// it is plainly the same person, even one who doesn't count, so doubt never lets anyone decide alone.
    fn is_only_super_admin(&self, user: User) -> bool {
        !entries(self.records, "users")
            .any(|u| might_be_super(u) && !u.get_ref("Person").is(user.person))
    }

    /// Whether anyone but this person is a super admin. Here only a user who counts is one, so doubt never
    /// lets the last one go.
    fn has_super_admin_besides(&self, person: &str) -> bool {
        entries(self.records, "users")
            .filter_map(|u| self.user(u.get_ref("Id")))
            .any(|u| u.is_super && u.person != person)
    }
}

/// The records in a list; none when it is missing or isn't a list. Anything in it that isn't a record is
/// skipped.
fn entries<'a>(of: &'a Value, name: &str) -> impl Iterator<Item = &'a Value> {
    of.get_ref(name)
        .as_array()
        .unwrap_or_default()
        .iter()
        .filter(|entry| entry.as_object().is_some())
}

/// The entry with this id, when the list holds it exactly once.
fn only_entry<'a>(of: &'a Value, name: &str, id: &str) -> Option<&'a Value> {
    let mut found = entries(of, name).filter(|entry| entry.get_ref("Id").is(id));
    let entry = found.next()?;
    found.next().is_none().then_some(entry)
}

/// An id: text that isn't empty, compared exactly.
fn id_of(value: &Value) -> Option<&str> {
    value.as_str().filter(|id| !id.is_empty())
}

fn is_on(chain: &[&str], part: &Value) -> bool {
    part.as_str().is_some_and(|part| chain.contains(&part))
}

/// Anything but false, null or missing is removed.
fn is_removed(user: &Value) -> bool {
    let removed = user.get_ref("Removed");
    !(removed.is_nullish() || matches!(removed, Value::Bool(false)))
}

/// `Super` is exactly true.
fn is_marked_super(user: &Value) -> bool {
    matches!(user.get_ref("Super"), Value::Bool(true))
}

/// Whether an entry could be a super admin's, read with every doubt: `Removed` isn't exactly true, and
/// `Super` is there and isn't false.
fn might_be_super(user: &Value) -> bool {
    let marked = user.get_ref("Super");
    !matches!(user.get_ref("Removed"), Value::Bool(true))
        && !(marked.is_nullish() || matches!(marked, Value::Bool(false)))
}

/// Whether a holder or a let-in runs on a day: from `From` to `To`, both included, or with no last day.
fn runs_on(entry: &Value, day: &str) -> bool {
    // Real dates are all written alike, so their text is in the days' own order.
    let started = real_date(entry.get_ref("From")).is_some_and(|from| from <= day);
    let to = entry.get_ref("To");
    started && (to.is_nullish() || real_date(to).is_some_and(|to| day <= to))
}

/// A real date's text, written "YYYY-MM-DD". Read here, not by the rules, which give a year written 0000 to
/// 0099 the days of 1900 to 1999: here a year is the one written, so 0000 is a leap year.
fn real_date(value: &Value) -> Option<&str> {
    let date = value.as_str()?;
    let [y1, y2, y3, y4, b'-', m1, m2, b'-', d1, d2] = date.as_bytes() else {
        return None;
    };
    let number = |digits: &[&u8]| {
        digits.iter().try_fold(0u32, |n, digit| {
            digit
                .is_ascii_digit()
                .then(|| n * 10 + u32::from(**digit - b'0'))
        })
    };
    let year = number(&[y1, y2, y3, y4])?;
    let days = match number(&[m1, m2])? {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) => 29,
        2 => 28,
        _ => return None,
    };
    (1..=days).contains(&number(&[d1, d2])?).then_some(date)
}

#[cfg(test)]
mod tests {
    use super::*;
    use kvell_rules::value::text;

    #[test]
    fn a_real_date_is_a_day_of_the_calendar_written_in_full() {
        for real in [
            "2026-12-01",
            "2028-02-29",
            "2000-02-29",
            "0000-02-29",
            "0004-02-29",
            "9999-12-31",
        ] {
            assert_eq!(real_date(&text(real)), Some(real));
        }
        for not in [
            "",
            "2026-02-29",
            "2100-02-29",
            "0100-02-29",
            "2026-00-01",
            "2026-13-01",
            "2026-04-31",
            "2026-12-00",
            "2026-12-1",
            "2026-12-01 ",
            "2026/12/01",
            "+026-12-01",
            "٢026-12-01",
        ] {
            assert_eq!(real_date(&text(not)), None, "{not}");
        }
        assert_eq!(real_date(&Value::from(20261201)), None);
        assert_eq!(real_date(&Value::Undefined), None);
    }
}
