//! Working out a center's move to People and access (docs/engineering/access-move.md, "What the move is
//! given, and what it answers"): what must still be answered, the access records the center would have, and
//! who opens each location today and after, with why for every difference. Nothing calls it yet.
//!
//! Who opens a location after the move is asked of `may` on the very records that would be saved, and why
//! someone no longer does is worked out from the facts and the answers alone. So a mistake in making the
//! records shows as a difference nobody can explain, and stops the move.

use std::collections::{HashMap, HashSet};

use kvell_rules::Value;
use kvell_rules::value::{list, record};

use crate::letters::{fold, letter_or_number, mark};
use crate::{Answer, id_of, may, real_date};

/// What can be asked, in the order it is.
const WHATS: [&str; 12] = [
    "keep",
    "place",
    "super",
    "nameSuper",
    "one",
    "same",
    "gain",
    "zone",
    "name",
    "title",
    "location",
    "comeIn",
];
const WHOLE_CENTER: &str = "Whole center";
const DEPARTMENT_ADMIN: &str = "Department admin";
/// The longest title a position may have, and name the top part may be given, in UTF-16 units.
const LONGEST: usize = 80;
/// The most one `moved` entry holds, so it fits where Salesforce keeps one: every part, user, position,
/// holder, let-in and location lost counts one.
const MOST_IN_ENTRY: usize = 400;

/// Works out a center's whole move. The answer is `{ Stop, Ask, Center, Entries, Opens, NotOver, Nobody }`,
/// or `{ Stop: "unreadable" }` alone when something given isn't the page's shape.
pub fn move_over(facts: &Value, answers: &Value, now: &Value) -> Value {
    match Given::read(facts, answers, now) {
        Some(given) => given.worked(),
        None => record(vec![("Stop", "unreadable".into())]),
    }
}

// ---------- Reading what it is given: None is what can't be read ----------

/// Why someone opens a location today.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Reason {
    Old,
    Owns,
    Everyone,
    Chosen,
    /// Only Salesforce lets them open it, or look at it.
    Salesforces,
}

/// Every reason that is so, and as they were given.
struct How<'a> {
    given: &'a Value,
    reasons: Vec<Reason>,
}

impl<'a> How<'a> {
    /// In order, or one of Salesforce's own alone.
    fn read(given: &'a Value) -> Option<How<'a>> {
        let read = |reason: &Value| {
            Some(match reason.as_str()? {
                "old" => Reason::Old,
                "owns" => Reason::Owns,
                "everyone" => Reason::Everyone,
                "chosen" => Reason::Chosen,
                "salesforce" | "look" => Reason::Salesforces,
                _ => return None,
            })
        };
        let reasons: Vec<Reason> = given.as_array()?.iter().map(read).collect::<Option<_>>()?;
        let is_right = !reasons.is_empty()
            && reasons.windows(2).all(|two| two[0] < two[1])
            && (reasons.len() == 1 || !reasons.contains(&Reason::Salesforces));
        is_right.then_some(How { given, reasons })
    }

    fn is_salesforces(&self) -> bool {
        self.reasons == [Reason::Salesforces]
    }

    /// What opens it to them besides the old permission.
    fn besides_old(&self) -> Option<Reason> {
        self.reasons.iter().copied().find(|r| *r != Reason::Old)
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Uses {
    Yes,
    Unknown,
    OtherSet,
    No,
}

struct Person<'a> {
    id: &'a str,
    name: Option<&'a str>,
    email: Option<&'a str>,
    uses: Uses,
    old: bool,
    /// The account mail runs as, or whoever is making the move: asked about when they open something.
    is_asked: bool,
    came_in: bool,
}

impl Person<'_> {
    /// Can be brought over: has a name, and can use Kvell with Kvell Admin, or as far as can be known.
    fn is_able(&self) -> bool {
        self.name.is_some() && matches!(self.uses, Uses::Yes | Uses::Unknown)
    }
}

struct Location<'a> {
    id: Option<&'a str>,
    name: Option<&'a str>,
    zone: Option<&'a str>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum As {
    InCharge,
    LetIn,
    LeaveOut,
}

/// A person, and a location; None for the old permission.
type Pair<'a> = (&'a str, Option<&'a str>);

/// Two people said to be one, or not.
struct Same<'a> {
    users: [&'a str; 2],
    yes: bool,
}

struct Given<'a> {
    places: Vec<Location<'a>>,
    /// The ids of the locations that have one, in order.
    locations: Vec<&'a str>,
    people: Vec<Person<'a>>,
    today: HashMap<Pair<'a>, How<'a>>,
    /// Everyone who opens something today.
    openers: HashSet<&'a str>,
    /// What still names each person who can't use Kvell.
    unusable: HashSet<Pair<'a>>,
    keep: HashMap<&'a str, bool>,
    supers: HashMap<&'a str, bool>,
    said_as: HashMap<Pair<'a>, As>,
    gains: HashSet<Pair<'a>>,
    titles: HashMap<Option<&'a str>, &'a str>,
    same: Vec<Same<'a>>,
    one: bool,
    zone: Option<&'a str>,
    name: Option<&'a str>,
    now: &'a Value,
    /// The moment's new id.
    id: &'a str,
    by: &'a str,
    account: &'a str,
}

/// The records of a list that must be there, and hold nothing else.
fn records_in<'a>(of: &'a Value, name: &str) -> Option<Vec<&'a Value>> {
    let items = of.get_ref(name).as_array()?.iter();
    items
        .map(|item| item.as_object().map(|_| item))
        .collect::<Option<_>>()
}

/// A list of answers: none when it isn't there.
fn answers_in<'a>(of: &'a Value, name: &str) -> Option<Vec<&'a Value>> {
    if of.get_ref(name).is_nullish() {
        Some(vec![])
    } else {
        records_in(of, name)
    }
}

/// Text, or nothing: None is anything else.
fn text_or_null(value: &Value) -> Option<Option<&str>> {
    if value.is_nullish() {
        Some(None)
    } else {
        value.as_str().map(Some)
    }
}

/// The same, with empty text as good as nothing.
fn some_text(value: &Value) -> Option<Option<&str>> {
    text_or_null(value).map(|text| text.filter(|text| !text.is_empty()))
}

fn true_or_false(value: &Value) -> Option<bool> {
    match value {
        Value::Bool(b) => Some(*b),
        _ => None,
    }
}

/// Something in it besides spaces, tabs and line breaks.
fn says(text: &str) -> bool {
    text.chars().any(|c| !matches!(c, ' ' | '\t' | '\n' | '\r'))
}

fn fits(text: &str) -> bool {
    says(text) && text.encode_utf16().count() <= LONGEST
}

fn add_once<K: Eq + std::hash::Hash, V>(to: &mut HashMap<K, V>, key: K, value: V) -> Option<()> {
    to.insert(key, value).is_none().then_some(())
}

fn yes_or_no_in<'a>(answers: &'a Value, name: &str) -> Option<HashMap<&'a str, bool>> {
    let mut said = HashMap::new();
    for one in answers_in(answers, name)? {
        let yes = true_or_false(one.get_ref("Yes"))?;
        add_once(&mut said, id_of(one.get_ref("User"))?, yes)?;
    }
    Some(said)
}

impl<'a> Person<'a> {
    fn read(p: &'a Value) -> Option<Person<'a>> {
        let through = p.get_ref("Through").as_array()?;
        text_or_null(p.get_ref("Changed"))?;
        let is = |name| true_or_false(p.get_ref(name));
        let (mail, runner) = (is("Mail")?, is("Runner")?);
        let person = Person {
            id: id_of(p.get_ref("Id"))?,
            name: text_or_null(p.get_ref("Name"))?.filter(|name| says(name)),
            email: some_text(p.get_ref("Email"))?,
            uses: match p.get_ref("Uses").as_str()? {
                "yes" => Uses::Yes,
                "unknown" => Uses::Unknown,
                "otherSet" => Uses::OtherSet,
                "no" => Uses::No,
                _ => return None,
            },
            old: is("Old")?,
            is_asked: mail || runner,
            came_in: is("CameIn")?,
        };
        through.iter().all(Value::is_string).then_some(person)
    }
}

impl<'a> Given<'a> {
    fn read(facts: &'a Value, answers: &'a Value, now: &'a Value) -> Option<Given<'a>> {
        facts.as_object().and(answers.as_object())?;
        real_date(now.get_ref("day"))?;
        now.get_ref("at").as_str()?;
        let id = id_of(now.get_ref("id"))?;

        let mut places = Vec::new();
        for l in records_in(facts, "Locations")? {
            places.push(Location {
                id: some_text(l.get_ref("Id"))?,
                name: text_or_null(l.get_ref("Name"))?.filter(|name| says(name)),
                zone: some_text(l.get_ref("Zone"))?,
            });
        }
        let locations: Vec<&str> = places.iter().filter_map(|l| l.id).collect();
        let people = records_in(facts, "People")?.into_iter().map(Person::read);
        let people: Vec<Person> = people.collect::<Option<_>>()?;
        let is_place: HashSet<&str> = locations.iter().copied().collect();
        let uses: HashMap<&str, Uses> = people.iter().map(|p| (p.id, p.uses)).collect();
        // The ids made here are now.id, then -1, -2 and so on.
        let is_made = |held: &str| {
            held.strip_prefix(id)
                .is_some_and(|rest| rest.is_empty() || rest.starts_with('-'))
        };
        if is_place.len() != locations.len()
            || uses.len() != people.len()
            || is_place.iter().chain(uses.keys()).any(|held| is_made(held))
        {
            return None;
        }

        let mut today = HashMap::new();
        for o in records_in(facts, "Opens")? {
            let user = id_of(o.get_ref("User"))?;
            let location = id_of(o.get_ref("Location"))?;
            if *uses.get(user)? == Uses::No || !is_place.contains(location) {
                return None;
            }
            let how = How::read(o.get_ref("How"))?;
            add_once(&mut today, (user, Some(location)), how)?;
        }
        let mut unusable = HashSet::new();
        for u in records_in(facts, "Unusable")? {
            let user = id_of(u.get_ref("User"))?;
            let location = text_or_null(u.get_ref("Location"))?;
            let is_right = *uses.get(user)? == Uses::No
                && location.is_none_or(|location| is_place.contains(location));
            if !is_right || !unusable.insert((user, location)) {
                return None;
            }
        }
        for s in records_in(facts, "Shares")? {
            id_of(s.get_ref("Id"))?;
            s.get_ref("To").as_str()?;
            is_place.get(id_of(s.get_ref("Location"))?)?;
        }

        let mut said_as = HashMap::new();
        for p in answers_in(answers, "Places")? {
            let pair = (
                id_of(p.get_ref("User"))?,
                Some(id_of(p.get_ref("Location"))?),
            );
            let said = match p.get_ref("As").as_str()? {
                "inCharge" => As::InCharge,
                "letIn" => As::LetIn,
                "leaveOut" => As::LeaveOut,
                _ => return None,
            };
            add_once(&mut said_as, pair, said)?;
        }
        let mut gains = HashSet::new();
        for g in answers_in(answers, "Gains")? {
            let user = id_of(g.get_ref("User"))?;
            let is_new = gains.insert((user, Some(id_of(g.get_ref("Location"))?)));
            is_new.then_some(())?;
        }
        let mut titles = HashMap::new();
        for t in answers_in(answers, "Titles")? {
            let location = text_or_null(t.get_ref("Location"))?;
            if location == Some("") {
                return None;
            }
            add_once(&mut titles, location, t.get_ref("Title").as_str()?)?;
        }
        let mut same: Vec<Same> = Vec::new();
        for s in answers_in(answers, "Same")? {
            let [a, b] = s.get_ref("Users").as_array()? else {
                return None;
            };
            let users = [id_of(a)?, id_of(b)?];
            let is_these = |s: &Same| s.users == users || s.users == [users[1], users[0]];
            if users[0] == users[1] || same.iter().any(is_these) {
                return None;
            }
            let yes = true_or_false(s.get_ref("Yes"))?;
            same.push(Same { users, yes });
        }
        let one = answers.get_ref("One");
        let account = now.get_ref("account").as_str()?;
        matches!(account, "salesforce" | "cloudflare").then_some(())?;
        Some(Given {
            openers: today.keys().map(|(user, _)| *user).collect(),
            places,
            locations,
            people,
            today,
            unusable,
            keep: yes_or_no_in(answers, "Keep")?,
            supers: yes_or_no_in(answers, "Supers")?,
            said_as,
            gains,
            titles,
            same,
            one: !one.is_nullish() && true_or_false(one)?,
            zone: some_text(answers.get_ref("Zone"))?,
            name: text_or_null(answers.get_ref("Name"))?,
            now,
            id,
            by: id_of(now.get_ref("by"))?,
            account,
        })
    }
}

// ---------- Titles ----------

fn is_space(c: char) -> bool {
    matches!(
        c,
        '\t'..='\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'
            ..='\u{200a}' | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}'
    )
}

/// A letter, a digit or a mark: what makes a word longer.
fn is_wordy(c: Option<&char>) -> bool {
    c.is_some_and(|c| letter_or_number(*c) || mark(*c))
}

fn is_apostrophe(c: Option<&char>) -> bool {
    matches!(c, Some('\'' | '\u{2018}' | '\u{2019}'))
}

/// Whether text holds a full name (of two words or more), as an erasure looks for one (HIST-30): whole, with
/// any spaces between its words, any apostrophe and capitals aside. When the check for adding a position is
/// here too (the door's `holds_full_name`, in erase.rs), the two should be one, in this crate: the door can ask
/// it, and it can't ask the door.
fn names_someone(text: &str, name: &str) -> bool {
    let words: Vec<Vec<char>> = name
        .split(is_space)
        .filter(|word| !word.is_empty())
        .map(|word| word.chars().collect())
        .collect();
    let at: Vec<char> = text.chars().collect();
    let alike = |a: char, b: char| {
        a == b || fold(a) == fold(b) || (is_apostrophe(Some(&a)) && is_apostrophe(Some(&b)))
    };
    // Where the name ends when it starts here.
    let end_of = |start: usize| {
        let mut i = start;
        for (n, word) in words.iter().enumerate() {
            let from = i;
            while n > 0 && at.get(i).is_some_and(|c| is_space(*c)) {
                i += 1;
            }
            if n > 0 && i == from {
                return None;
            }
            for c in word {
                at.get(i).filter(|here| alike(**here, *c))?;
                i += 1;
            }
        }
        Some(i)
    };
    let is_whole = |start: usize, end: usize| {
        let before = |back: usize| start.checked_sub(back).and_then(|i| at.get(i));
        let after = |on: usize| at.get(end + on);
        if is_wordy(before(1)) || before(1) == Some(&'-') {
            return false;
        }
        if is_wordy(after(0)) || after(0) == Some(&'-') {
            return false;
        }
        if is_apostrophe(before(1)) && is_wordy(before(2)) {
            return false;
        }
        if !is_apostrophe(after(0)) || !is_wordy(after(1)) {
            return true;
        }
        matches!(after(1), Some('s' | 'S')) && !is_wordy(after(2)) && after(2) != Some(&'-')
    };
    words.len() > 1
        && (0..at.len()).any(|start| end_of(start).is_some_and(|end| is_whole(start, end)))
}

// ---------- What is decided about each person ----------

/// What must be answered.
struct Ask {
    what: &'static str,
    about: Vec<(&'static str, Value)>,
}

impl Ask {
    fn new(what: &'static str, about: Vec<(&'static str, Value)>) -> Ask {
        Ask { what, about }
    }
}

struct Decided<'g, 'a> {
    person: &'g Person<'a>,
    /// What must still be answered about them: until it is, they are in none of the records.
    asks: Vec<Ask>,
    /// A holder of the old permission confirmed as a super admin, and so in charge of the whole center.
    is_confirmed: bool,
    /// Each location given to them, true for in charge and false for let in.
    places: HashMap<&'a str, bool>,
}

impl<'a> Given<'a> {
    fn how(&self, person: &Person<'a>, location: &'a str) -> Option<&How<'a>> {
        self.today.get(&(person.id, Some(location)))
    }

    fn decide<'g>(&'g self, person: &'g Person<'a>) -> Decided<'g, 'a> {
        let mut decided = Decided {
            person,
            asks: vec![],
            is_confirmed: false,
            places: HashMap::new(),
        };
        let user = person.id;
        let keep = self.keep.get(user);
        if person.name.is_none() || person.uses == Uses::No || keep == Some(&false) {
            return decided;
        }
        let must_be_kept =
            person.uses == Uses::Unknown || (person.is_asked && self.openers.contains(user));
        if person.uses == Uses::OtherSet || (must_be_kept && keep.is_none()) {
            let about = vec![("User", user.into())];
            decided.asks.push(Ask::new("keep", about));
            return decided;
        }
        if person.old {
            match self.supers.get(user) {
                None => {
                    let about = vec![("User", user.into())];
                    decided.asks.push(Ask::new("super", about));
                    return decided;
                }
                Some(true) => {
                    decided.is_confirmed = true;
                    return decided;
                }
                Some(false) => {}
            }
        }
        for location in self.locations.iter().copied() {
            let Some(other) = self.how(person, location).and_then(How::besides_old) else {
                continue;
            };
            let said = self.said_as.get(&(user, Some(location)));
            let in_charge = match (other, said) {
                (Reason::Salesforces, Some(As::LetIn)) => false,
                (Reason::Salesforces, Some(As::LeaveOut)) => continue,
                (Reason::Salesforces, _) => {
                    let about = vec![("User", user.into()), ("Location", location.into())];
                    decided.asks.push(Ask::new("place", about));
                    continue;
                }
                (_, Some(As::InCharge)) => true,
                (_, Some(As::LetIn)) => false,
                (other, _) => other != Reason::Chosen,
            };
            decided.places.insert(location, in_charge);
        }
        decided
    }

    /// Why someone with nothing left to answer, who opens a location today, won't: from the facts and the
    /// answers alone; None when nothing given says.
    fn why_lost(&self, person: &Person<'a>, location: &'a str) -> Option<&'static str> {
        let how = self.how(person, location)?;
        let place = self.said_as.get(&(person.id, Some(location)));
        if person.name.is_none() {
            Some("noName")
        } else if self.keep.get(person.id) == Some(&false)
            || (how.is_salesforces() && place == Some(&As::LeaveOut))
        {
            Some("leftOut")
        } else {
            let is_refused = person.old && self.supers.get(person.id) == Some(&false);
            (person.is_able() && is_refused && how.besides_old().is_none()).then_some("notSuper")
        }
    }

    /// Who is one person: for everyone, the place in `people` of the one who stands for them, the same for all
    /// who are one; and each two it must be asked about. What was said is joined over everyone, since two
    /// brought over can be one person by way of someone who isn't.
    fn same_people(&self, over: &[Decided]) -> (HashMap<&'a str, usize>, Vec<Ask>) {
        let ids = self.people.iter().enumerate().map(|(i, p)| (p.id, i));
        let mut stands: HashMap<&str, usize> = ids.collect();
        let mut said_no = HashSet::new();
        for same in &self.same {
            let [a, b] = same.users;
            let (Some(&one), Some(&other)) = (stands.get(a), stands.get(b)) else {
                continue;
            };
            if !same.yes {
                said_no.extend([(a, b), (b, a)]);
                continue;
            }
            for stand in stands.values_mut().filter(|stand| **stand == other) {
                *stand = one;
            }
        }
        // How many are brought over of each person: it matters who is one only where there are two.
        let is_over: HashSet<&str> = over.iter().map(|d| d.person.id).collect();
        let mut count: HashMap<usize, usize> = HashMap::new();
        for user in &is_over {
            *count.entry(stands[user]).or_default() += 1;
        }
        // Capitals A to Z aside.
        let alike = |a: Option<&str>, b: Option<&str>| {
            a.zip(b).is_some_and(|(a, b)| a.eq_ignore_ascii_case(b))
        };
        let mut asks = Vec::new();
        for (i, one) in self.people.iter().enumerate() {
            for other in &self.people[i + 1..] {
                let no = said_no.contains(&(one.id, other.id));
                let person = stands[one.id];
                let must_ask = if person == stands[other.id] {
                    // Said to be two people, but one by the other answers.
                    no && count.get(&person).is_some_and(|count| *count > 1)
                } else {
                    !no && is_over.contains(one.id)
                        && is_over.contains(other.id)
                        && (alike(one.name, other.name) || alike(one.email, other.email))
                };
                if must_ask {
                    let users = list(vec![one.id.into(), other.id.into()]);
                    asks.push(Ask::new("same", vec![("Users", users)]));
                }
            }
        }
        (stands, asks)
    }
}

// ---------- The records and their entries ----------

/// The ids made, in order: now.id, then -1, -2 and so on.
struct Ids<'a> {
    id: &'a str,
    made: usize,
}

impl Ids<'_> {
    fn next(&mut self) -> Value {
        self.made += 1;
        format!("{}-{}", self.id, self.made).into()
    }
}

struct Position {
    fields: Vec<(&'static str, Value)>,
    holders: Vec<Value>,
}

impl Position {
    fn with(&self, holders: Vec<Value>) -> Value {
        let mut fields = self.fields.clone();
        fields.push(("Holders", list(holders)));
        record(fields)
    }
}

struct Lost<'a> {
    user: &'a str,
    parts: Vec<Value>,
    why: &'static str,
}

/// Everything of one kind that goes in a `moved` entry, one after another.
enum Piece<'r> {
    Whole(&'static str, &'r Value),
    /// A position, and one of its holders.
    Position(&'r Position, Option<&'r Value>),
    Lost(&'r Lost<'r>, &'r Value),
}

/// The fields of one `moved` entry: a position, or what someone lost, that goes on from the entry before is
/// named again.
fn fields_of(pieces: &[Piece]) -> Vec<(&'static str, Value)> {
    let mut lists: Vec<(&'static str, Vec<Value>)> = Vec::new();
    let mut add = |name, value| match lists.last_mut().filter(|(last, _)| *last == name) {
        Some((_, items)) => items.push(value),
        None => lists.push((name, vec![value])),
    };
    let mut at = 0;
    while let Some(piece) = pieces.get(at) {
        let rest = &pieces[at..];
        match piece {
            Piece::Whole(name, value) => {
                add(*name, (*value).clone());
                at += 1;
            }
            Piece::Position(position, _) => {
                let same = rest.iter().map_while(|piece| match piece {
                    Piece::Position(other, holder) if std::ptr::eq(*other, *position) => {
                        Some(*holder)
                    }
                    _ => None,
                });
                let holders: Vec<Option<&Value>> = same.collect();
                at += holders.len();
                let holders = holders.into_iter().flatten().cloned().collect();
                add("Positions", position.with(holders));
            }
            Piece::Lost(lost, _) => {
                let same = rest.iter().map_while(|piece| match piece {
                    Piece::Lost(other, part) if std::ptr::eq(*other, *lost) => {
                        Some((*part).clone())
                    }
                    _ => None,
                });
                let parts: Vec<Value> = same.collect();
                at += parts.len();
                let fields = vec![
                    ("User", lost.user.into()),
                    ("Parts", list(parts)),
                    ("Why", lost.why.into()),
                ];
                add("LeftOut", record(fields));
            }
        }
    }
    lists
        .into_iter()
        .map(|(name, items)| (name, list(items)))
        .collect()
}

/// Whether the question lets them open it.
fn opens(center: &Value, user: &str, action: &Value, day: &Value) -> bool {
    may(center, &user.into(), action, day) == Answer::Yes
}

impl<'a> Given<'a> {
    fn worked(&self) -> Value {
        let day = self.now.get_ref("day");
        let everyone: Vec<Decided> = self.people.iter().map(|p| self.decide(p)).collect();
        let mut asks = Vec::new();
        let mut over = Vec::new();
        let mut waiting = HashSet::new();
        let mut left_out = Vec::new();
        for mut one in everyone {
            let person = one.person;
            if !one.asks.is_empty() {
                asks.append(&mut one.asks);
                waiting.insert(person.id);
            } else if one.is_confirmed || !one.places.is_empty() {
                over.push(one);
            } else if person.name.is_some()
                && person.uses != Uses::No
                && (self.keep.get(person.id) == Some(&false) || self.openers.contains(person.id))
            {
                // Left out, or left with nothing: they count as nobody new afterwards.
                left_out.push(person.id.into());
            }
        }
        // Everyone is brought over or isn't. What rests on that is asked only then.
        let is_settled = waiting.is_empty();

        // The records, their ids made in this order: the top part, persons, positions, let-ins.
        let mut ids = Ids {
            id: self.id,
            made: 0,
        };
        let (stands, mut same_asks) = self.same_people(&over);
        asks.append(&mut same_asks);
        let is_named = is_settled && !over.iter().any(|d| d.is_confirmed);
        let mut persons: HashMap<usize, Value> = HashMap::new();
        let mut users = Vec::new();
        let mut supers: Vec<(&Person, usize)> = Vec::new();
        for d in &over {
            let one = stands[d.person.id];
            let person = persons.entry(one).or_insert_with(|| ids.next()).clone();
            let is_super =
                d.is_confirmed || (is_named && self.supers.get(d.person.id) == Some(&true));
            if is_super {
                supers.push((d.person, one));
            }
            users.push(record(vec![
                ("Id", d.person.id.into()),
                ("Person", person),
                ("Super", is_super.into()),
                ("Removed", false.into()),
            ]));
        }
        let positions: Vec<Position> = std::iter::once(None)
            .chain(self.locations.iter().copied().map(Some))
            .map(|location| {
                let title = self.title(location, &mut asks);
                let holders = over.iter().filter(|d| match location {
                    None => d.is_confirmed,
                    Some(location) => d.places.get(location) == Some(&true),
                });
                let holders = holders.map(|d| {
                    record(vec![
                        ("User", d.person.id.into()),
                        ("From", day.clone()),
                        ("To", Value::Null),
                    ])
                });
                Position {
                    holders: holders.collect(),
                    fields: vec![
                        ("Id", ids.next()),
                        ("Part", location.unwrap_or(self.id).into()),
                        ("Title", title.into()),
                    ],
                }
            })
            .collect();
        let mut let_ins = Vec::new();
        for location in &self.locations {
            for d in over
                .iter()
                .filter(|d| d.places.get(location) == Some(&false))
            {
                let_ins.push(record(vec![
                    ("Id", ids.next()),
                    ("User", d.person.id.into()),
                    ("Part", (*location).into()),
                    ("From", day.clone()),
                    ("To", Value::Null),
                ]));
            }
        }
        let (name, zone) = self.name_and_zone(&mut asks);
        let mut parts = vec![record(vec![
            ("Id", self.id.into()),
            ("Name", name.into()),
            ("Under", Value::Null),
        ])];
        for location in &self.locations {
            let fields = vec![("Id", (*location).into()), ("Under", self.id.into())];
            parts.push(record(fields));
        }
        let whole: Vec<Value> = positions
            .iter()
            .map(|p| p.with(p.holders.clone()))
            .collect();
        let center = record(vec![
            ("zone", zone.into()),
            ("parts", list(parts.clone())),
            ("users", list(users.clone())),
            ("positions", list(whole)),
            ("letIns", list(let_ins.clone())),
            ("leftOut", list(left_out)),
        ]);

        let (comparison, lost, is_unexplained) = self.compare(&center, &waiting, &mut asks);

        let persons: HashSet<usize> = supers.iter().map(|(_, person)| *person).collect();
        if is_settled {
            if supers.is_empty() {
                asks.push(Ask::new("nameSuper", vec![]));
            } else if !supers.iter().any(|(person, _)| person.came_in) {
                asks.push(Ask::new("comeIn", vec![]));
            }
            if persons.len() == 1 && !self.one {
                asks.push(Ask::new("one", vec![]));
            }
        }
        for place in &self.places {
            if place.id.is_none() || place.name.is_none() {
                asks.push(Ask::new("location", vec![("Location", place.id.into())]));
            }
        }

        let mut pieces: Vec<Piece> = Vec::new();
        pieces.extend(parts.iter().map(|part| Piece::Whole("Parts", part)));
        pieces.extend(users.iter().map(|user| Piece::Whole("Users", user)));
        for position in &positions {
            pieces.push(Piece::Position(position, None));
            let holders = position.holders.iter();
            pieces.extend(holders.map(|holder| Piece::Position(position, Some(holder))));
        }
        pieces.extend(let_ins.iter().map(|let_in| Piece::Whole("LetIns", let_in)));
        for lost in &lost {
            pieces.extend(lost.parts.iter().map(|part| Piece::Lost(lost, part)));
        }
        let mut entries: Vec<Value> = Vec::new();
        for pieces in pieces.chunks(MOST_IN_ENTRY) {
            entries.push(self.entry("moved", fields_of(pieces)));
        }
        for (person, _) in &supers {
            let fields = vec![("User", person.id.into()), ("Account", self.account.into())];
            entries.push(self.entry("named", fields));
        }

        let is_stopped = asks.is_empty() && is_unexplained;
        let asks = WHATS.iter().flat_map(|what| {
            asks.iter().filter(|ask| ask.what == *what).map(|ask| {
                let mut fields = vec![("What", ask.what.into())];
                fields.extend(ask.about.iter().cloned());
                record(fields)
            })
        });
        record(vec![
            ("Stop", is_stopped.then_some("unexplained").into()),
            ("Ask", list(asks.collect())),
            ("Center", center),
            ("Entries", list(entries)),
            ("Opens", list(comparison)),
            ("NotOver", self.not_over()),
            ("Nobody", self.nobody()),
        ])
    }

    fn entry(&self, what: &str, fields: Vec<(&'static str, Value)>) -> Value {
        let mut entry = vec![
            ("At", self.now.get("at")),
            ("By", self.by.into()),
            ("What", what.into()),
        ];
        entry.extend(fields);
        record(entry)
    }

    /// The title typed, or the words filled in; one that can't be used is asked for again.
    fn title(&self, location: Option<&'a str>, asks: &mut Vec<Ask>) -> &'a str {
        let otherwise = match location {
            None => WHOLE_CENTER,
            Some(_) => DEPARTMENT_ADMIN,
        };
        let title = self.titles.get(&location).copied().unwrap_or(otherwise);
        let mut names = self.people.iter().filter_map(|p| p.name);
        if title == otherwise || (fits(title) && !names.any(|name| names_someone(title, name))) {
            return title;
        }
        asks.push(Ask::new("title", vec![("Location", location.into())]));
        otherwise
    }

    fn name_and_zone(&self, asks: &mut Vec<Ask>) -> (Option<&'a str>, Option<&'a str>) {
        let name = match (self.name, &self.places[..]) {
            (Some(name), _) => Some(name).filter(|name| fits(name)),
            (None, [only]) => only.name,
            _ => None,
        };
        if name.is_none() {
            asks.push(Ask::new("name", vec![]));
        }
        let theirs = self.places.first().and_then(|place| place.zone);
        let zone = theirs
            .filter(|_| self.places.iter().all(|place| place.zone == theirs))
            .or(self.zone);
        if zone.is_none() {
            asks.push(Ask::new("zone", vec![]));
        }
        (name, zone)
    }

    /// Who opens what, today and after; what each person loses, by why; and whether any difference has no
    /// reason, which is so of anyone still `waiting` for an answer. How they will open it is asked as the doors' openers are: without the let-ins, then with every
    /// part apart.
    fn compare(
        &self,
        center: &Value,
        waiting: &HashSet<&str>,
        asks: &mut Vec<Ask>,
    ) -> (Vec<Value>, Vec<Lost<'a>>, bool) {
        let day = self.now.get_ref("day");
        let held = center.with("letIns", list(vec![]));
        let alone = center.get_ref("parts").as_array().unwrap_or_default();
        let alone = alone.iter().map(|part| part.with("Under", Value::Null));
        let apart = held.with("parts", list(alone.collect()));
        let mut found = Vec::new();
        let mut losses: HashMap<(&str, &str), Vec<Value>> = HashMap::new();
        let mut is_unexplained = false;
        for location in self.locations.iter().copied() {
            let open = record(vec![("do", "open".into()), ("part", location.into())]);
            for person in &self.people {
                let user = person.id;
                let how = self.how(person, location);
                let after = if !opens(center, user, &open, day) {
                    None
                } else if opens(&apart, user, &open, day) {
                    Some("inCharge")
                } else if opens(&held, user, &open, day) {
                    Some("above")
                } else {
                    Some("letIn")
                };
                let about = || vec![("User", user.into()), ("Location", location.into())];
                let why = match (how, after) {
                    (None, None) => continue,
                    (Some(_), Some(_)) => None,
                    (None, Some(_)) => {
                        let yes = self.gains.contains(&(user, Some(location)));
                        if !yes {
                            asks.push(Ask::new("gain", about()));
                        }
                        Some(yes.then_some("gain"))
                    }
                    (Some(_), None) if waiting.contains(user) => Some(None),
                    (Some(_), None) => {
                        let why = self.why_lost(person, location);
                        if let Some(why) = why {
                            let lost = losses.entry((user, why)).or_default();
                            lost.push(location.into());
                        }
                        Some(why)
                    }
                };
                let mut fields = about();
                let today = how.map_or_else(|| list(vec![]), |how| how.given.clone());
                fields.push(("Today", today));
                fields.push(("After", after.into()));
                if let Some(why) = why {
                    is_unexplained |= why.is_none();
                    fields.push(("Why", why.into()));
                }
                found.push(record(fields));
            }
        }
        let mut lost = Vec::new();
        for person in &self.people {
            for why in ["leftOut", "notSuper", "noName"] {
                if let Some(parts) = losses.remove(&(person.id, why)) {
                    let user = person.id;
                    lost.push(Lost { user, parts, why });
                }
            }
        }
        (found, lost, is_unexplained)
    }

    /// Everyone who can't use Kvell, or has no name, with the locations that still name them or that they
    /// open today.
    fn not_over(&self) -> Value {
        let theirs = self
            .people
            .iter()
            .filter(|p| p.uses == Uses::No || p.name.is_none());
        let named = theirs.map(|person| {
            let is_off = person.uses == Uses::No;
            let locations = self.locations.iter().filter(|location| {
                let pair = (person.id, Some(**location));
                self.unusable.contains(&pair) || self.today.contains_key(&pair)
            });
            record(vec![
                ("User", person.id.into()),
                ("Why", if is_off { "off" } else { "noName" }.into()),
                ("Locations", list(locations.map(|l| (*l).into()).collect())),
            ])
        });
        list(named.collect())
    }

    /// The locations nobody opens today.
    fn nobody(&self) -> Value {
        let opened: HashSet<_> = self
            .today
            .keys()
            .filter_map(|(_, location)| *location)
            .collect();
        let nobody = self.locations.iter().filter(|l| !opened.contains(*l));
        list(nobody.map(|l| (*l).into()).collect())
    }
}
