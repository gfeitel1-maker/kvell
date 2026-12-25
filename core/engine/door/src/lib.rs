//! Kvell's record keeper in Rust (step 4 of the Rust plan, D177): the door as core/door/memoryDoor.js
//! keeps it, for Kvell on Cloudflare. It takes the same calls and gives the same answers, in the door's own
//! words and kinds ({ ok: true, entryId, ids } or { ok: false, kind: 'refused' | 'changed', message }),
//! and it keeps exactly what memoryDoor keeps (`records`, `history`, `state()`), so a center's records
//! kept by either open unchanged in the other (CLOUD-7).
//!
//! Every call says who is asking (CLOUD-3); a door several admins share has no `me`. Every change is all
//! or nothing: a refusal puts everything back as it was (HIST-2). What it can't know by itself, the
//! place it runs supplies (`Host`): the clock, a center's time zone's words, and the order names read in.
//!
//! Built in B1 to B3 of wiki/product/step4-plan.md: the locations (HIST-21, HIST-22, ACCESS-44), create,
//! update, delete, links (HIST-5) and `load`; Undo (HIST-8), who can open a location (ACCESS-42 to
//! ACCESS-48), removing one, opening a Kvell file (FILE-5, FILE-10) and its reads, and `send` (MSG-12);
//! covers and stand-ins (ACT-7, ACT-76 to ACT-82, HIST-4, HIST-16) and what a removal or change takes
//! with it (ACT-68, ACT-75, ROOMS-47); erasing a person's details (HIST-25 to HIST-31, DATA-67, FILE-22,
//! erase.rs). The case runner (tests/cases.rs) holds it to every door case.

mod access;
mod cascade;
mod change;
mod cover;
mod erase;
mod fields;
mod file;
mod form;
mod history;
mod kept;
mod moving;
mod numbers;
mod one_person;
mod people_and_access;
mod place;
mod send;
mod sheet;
mod stand_in_undo;
mod taken;
pub mod time;
mod undo;
mod validation;
mod words;

use kvell_rules::TextOrder;
use kvell_rules::Value;
use kvell_rules::value::{Object, list, number, record, text};

use history::{History, HistoryMark};
use kept::{Kept, Lists, Ordered};
pub use send::Deliver;

/// An instant on a center's clock, as the host writes it in English (memoryDoor's `when`, through Intl).
pub struct Local {
    /// The date there, "YYYY-MM-DD".
    pub date: String,
    /// The time there, "9:12 AM", every space in it a plain space: Intl may put a narrow no-break space
    /// before AM or PM, which memoryDoor turns into a plain one (`.replace(/\s/g, ' ')`), and so must
    /// the host.
    pub time: String,
    /// The day there, "Tue, Dec 8".
    pub day: String,
}

/// What the keeper asks of the place it runs.
pub trait Host {
    /// The real clock (ms since 1970), or None for a door whose time moves only with its changes.
    fn clock(&self) -> Option<f64>;
    /// `at` (ms since 1970) on the clock of the time zone named, or None when the host doesn't know that
    /// zone. Every host knows "UTC".
    fn local(&self, at: f64, zone: &str) -> Option<Local>;
    /// The order text is put in (`localeCompare`, R35).
    fn order(&self) -> &dyn TextOrder;
}

/// Why a change stopped: refused or changed (said to the admin), or a fault (thrown, as memoryDoor throws).
pub(crate) enum Stop {
    Refused(String),
    Changed(String),
    Fault(String),
}

pub(crate) type Step<T> = Result<T, Stop>;

pub(crate) fn refused<T>(message: impl Into<String>) -> Step<T> {
    Err(Stop::Refused(message.into()))
}

pub(crate) fn changed<T>(message: impl Into<String>) -> Step<T> {
    Err(Stop::Changed(message.into()))
}

/// memoryDoor's first time when none is given: 2026-12-07 14:00 UTC.
pub const START: f64 = 1_796_652_000_000.0;

/// The keeper of one center (all its locations). A copy is cheap (records and history are shared until
/// changed), so a place can keep one to go back to.
/// Where a door was before a call (`Door::mark`).
pub struct DoorMark {
    kept: kept::KeptMark,
    history: HistoryMark,
    rewritten: Vec<Value>,
    time: f64,
    n: f64,
    id_last: f64,
    me: Value,
    users: Object,
    emails: Object,
    overseers: Vec<Value>,
    left: Vec<Value>,
    access: Option<Value>,
    joined: Option<Value>,
}

#[derive(Clone)]
pub struct Door<H: Host> {
    host: H,
    kept: Kept,
    history: History,
    /// HIST-27: the ids of the history entries an erasure rewrote since the place last kept them.
    rewritten: Vec<Value>,
    /// Whether what was removed is learned from the history as it comes (kept before it was kept).
    learn_removed: bool,
    time: f64,
    n: f64,
    /// The center's last ID number (DATA-64), kept with the state, apart from the location records.
    id_last: f64,
    me: Value,
    users: Object,
    /// The email each signs in with, where the part knows one, by id.
    emails: Object,
    overseers: Vec<Value>,
    left: Vec<Value>,
    /// The center's access records (docs/engineering/access-door.md); none in a center not moved over,
    /// which works as it always has.
    access: Option<Value>,
    /// Who has several jobs, a row a job (docs/engineering/access-one-person.md); none until the first two are
    /// joined.
    joined: Option<Value>,
    // For the call under way only.
    /// The records and `joined` as they were before the change under way.
    was: Option<(Lists, Option<Value>)>,
    words: Value,
    actor: Value,
    here: Value,
    /// The first field the change under way gives a value its field doesn't hold (DATA-47).
    field_fault: Option<String>,
    /// The highest ID number the change under way has made (DATA-64), kept as the center's last when it ends.
    made_last: f64,
    /// The records as the JavaScript last read them, for `records_since`.
    given: Option<Lists>,
}

impl<H: Host> Door<H> {
    /// A door over `records`, as `memoryDoor(records, options)` makes one. `options` may give `start`,
    /// `me`, `users`, `emails`, `overseers`, `left` and `saved` (what `state()` gave, with `history`), as there.
    pub fn new(records: &Value, options: &Value, host: H) -> Result<Door<H>, String> {
        let saved = options.get("saved");
        let me = match options.get("me") {
            Value::Undefined => text("u1"),
            me => me,
        };
        let list_of = |v: Value, or: Vec<Value>| match v {
            Value::Undefined => Ok(or),
            Value::Array(a) => Ok(a.to_vec()),
            _ => Err("Kvell's door was given a list that isn't one.".to_string()),
        };
        let history = list_of(saved.get("history"), Vec::new())?;
        // A door kept before what was removed was kept learns it from its history (`add_history`).
        let learn_removed = saved.get("removed").is_nullish();
        let removed = match saved.get("removed") {
            v if !v.is_nullish() => Ordered::from_pairs(&v)?,
            _ => Ordered::default(),
        };
        let or_none = |v: Value| if v.is_nullish() { list(vec![]) } else { v };
        let kept = Kept {
            records: Lists::from(records)?,
            touched: Ordered::from_pairs(&or_none(saved.get("touched")))?,
            chosen: Ordered::from_keys(&or_none(saved.get("chosen")))?,
            removed,
        };
        let by_id = |name: &str| match options.get(name) {
            Value::Object(o) => (*o).clone(),
            _ => Object::new(),
        };
        let start = match options.get("start") {
            Value::Undefined => number(START),
            v => v,
        };
        let mut door = Door {
            host,
            kept,
            history: History::default(),
            rewritten: Vec::new(),
            learn_removed,
            // Whole seconds, as Salesforce keeps its times, whatever `start` is given (as memoryDoor).
            time: (saved.get("time").or_else(start).to_number() / 1000.0).floor() * 1000.0,
            n: saved.get("n").or_else(number(0.0)).to_number(),
            id_last: crate::numbers::last_of(&saved.get("idLast")),
            overseers: list_of(options.get("overseers"), vec![me.clone()])?,
            left: list_of(options.get("left"), Vec::new())?,
            // Whatever it holds, null too: one that can't be read opens nothing.
            access: saved.as_object().and_then(|s| s.get("access").cloned()),
            joined: saved.as_object().and_then(|s| s.get("joined").cloned()),
            me,
            users: by_id("users"),
            emails: by_id("emails"),
            was: None,
            words: Value::Undefined,
            actor: Value::Null,
            here: Value::Null,
            field_fault: None,
            made_last: 0.0,
            given: None,
        };
        // A reader holding the state the door was opened with holds what `state()` would give, when that
        // state was in its own form (each map's pairs of two, no key twice): its changes are written down
        // from now on (`state_since`).
        let exact = |v: &Value, size: usize, pairs: bool| {
            v.as_array().is_some_and(|items| {
                items.len() == size
                    && (!pairs
                        || items
                            .iter()
                            .all(|p| p.as_array().is_some_and(|p| p.len() == 2)))
            })
        };
        if !learn_removed
            && exact(&saved.get("touched"), door.kept.touched.size(), true)
            && exact(&saved.get("chosen"), door.kept.chosen.size(), false)
            && exact(&saved.get("removed"), door.kept.removed.size(), true)
        {
            door.kept.touched.track();
            door.kept.chosen.track();
            door.kept.removed.track();
        }
        // DATA-66: teachers with no ID number are numbered as the door opens what it kept.
        door.number_waiting();
        // What a reader holding the records the door was opened with holds (`records_since`).
        door.given = Some(door.kept.records.given(records));
        door.add_history(&list(history));
        Ok(door)
    }

    /// The records, as `door.records` reads them.
    pub fn records(&self) -> Value {
        self.kept.records.value()
    }

    /// The history, oldest first, as `door.history` reads it.
    pub fn history(&self) -> Value {
        self.history.from(0).unwrap_or_else(|| list(vec![]))
    }

    /// Entries of the history the door was kept with, added after the oldest (a place gives them a part
    /// at a time, so the door never holds all their text at once): what a delete among them removed is
    /// learned when the door was kept before that was kept.
    pub fn add_history(&mut self, entries: &Value) {
        for e in entries.as_array().unwrap_or(&[]) {
            if self.learn_removed {
                for r in e.get("records").as_array().unwrap_or(&[]) {
                    if r.get("op").is("delete") {
                        self.kept
                            .removed
                            .set(r.get("id"), e.get("location").or_else(Value::Null));
                    }
                }
            }
            self.history.push(e);
        }
    }

    /// The history from entry `from` on as JSON text, straight from what is kept.
    /// The history entries a place shows, found without reading the rest (see `History::find`):
    /// { location, from, to, areas, most } as host.ts asks.
    pub fn history_find(&self, args: &Value) -> Value {
        // In a center moved over, no location is nobody's history, not that of the entries with none.
        if self.access.is_some() && args.get("location").is_nullish() {
            return history::History::default().find(&Value::Null, 0.0, None, None, 0);
        }
        let to = args.get("to");
        let areas = args.get("areas");
        let most = args.get("most").to_number();
        self.history.find(
            &args.get("location"),
            args.get("from").to_number(),
            (!to.is_nullish()).then(|| to.to_number()),
            areas.as_array(),
            if most >= 0.0 { most as usize } else { 0 },
        )
    }

    pub fn history_text_from(&self, from: usize) -> Option<String> {
        self.history.text_from(from)
    }

    /// The records for a reader holding them as last read (`since`), as only what changed since
    /// ({ patch }: see `Lists::since`), or all of them ({ full }) when it holds none or can't be told.
    pub fn records_since(&mut self, since: bool) -> Value {
        let now = self.kept.records.clone();
        let patch = match (&self.given, since) {
            (Some(given), true) => now.since(given),
            _ => None,
        };
        self.given = Some(now);
        match patch {
            Some(p) => record(vec![("patch", p)]),
            None => record(vec![("full", self.records())]),
        }
    }

    /// `state()` for a reader holding it as last read (`since`), as only what changed since ({ patch }:
    /// time, n, the steps of `Ordered::edits` for touched, chosen and removed, `access` whole when the center is
    /// moved over, and `joined` whole once anyone was), or all of it ({ full }).
    pub fn state_since(&mut self, since: bool) -> Value {
        let edits = [
            self.kept.touched.edits(),
            self.kept.chosen.edits(),
            self.kept.removed.edits(),
        ];
        match edits {
            [Some(t), Some(c), Some(r)] if since => {
                let patch = record(vec![
                    ("time", number(self.time)),
                    ("n", number(self.n)),
                    ("idLast", number(self.id_last)),
                    ("touched", t),
                    ("chosen", c),
                    ("removed", r),
                ]);
                record(vec![("patch", self.with_access(patch))])
            }
            _ => record(vec![("full", self.state())]),
        }
    }

    /// The history from entry `from` on (it only grows, but for a location's entries going with it,
    /// ACCESS-48), or none when there are fewer entries than that.
    pub fn history_from(&self, from: usize) -> Option<Value> {
        self.history.from(from)
    }

    /// A mark to put the door back to, should the call about to be made fail where the door can't see
    /// (CLOUD-7): its cost doesn't grow with the records or the history. Give it to `back`, or to
    /// `release` once the call is done.
    pub fn mark(&mut self) -> DoorMark {
        DoorMark {
            kept: self.kept.mark(),
            history: self.history.mark(),
            rewritten: self.rewritten.clone(),
            time: self.time,
            n: self.n,
            id_last: self.id_last,
            me: self.me.clone(),
            users: self.users.clone(),
            emails: self.emails.clone(),
            overseers: self.overseers.clone(),
            left: self.left.clone(),
            access: self.access.clone(),
            joined: self.joined.clone(),
        }
    }

    /// The door as it was at `mark`: records, history and state. What the failed call set for the calls
    /// after it (the center's words, who asked, the location) stays as it set them, as memoryDoor keeps
    /// them when a call throws.
    pub fn back(&mut self, mark: DoorMark) {
        self.kept.back(mark.kept);
        self.history.back(mark.history);
        self.rewritten = mark.rewritten;
        self.time = mark.time;
        self.n = mark.n;
        self.id_last = mark.id_last;
        self.me = mark.me;
        self.users = mark.users;
        self.emails = mark.emails;
        self.overseers = mark.overseers;
        self.left = mark.left;
        self.access = mark.access;
        self.joined = mark.joined;
    }

    /// `mark` let go: the call it was made for is done.
    pub fn release(&mut self, mark: DoorMark) {
        self.kept.release(mark.kept);
        self.history.release(mark.history);
    }

    /// HIST-27: the history entries an erasure rewrote and the place hasn't kept yet, whole, oldest first
    /// (memoryDoor's `rewrittenEntries()`); `kept_rewritten` says they are kept.
    pub fn rewritten_entries(&self) -> Value {
        if self.rewritten.is_empty() {
            return list(vec![]);
        }
        list(
            self.history
                .iter()
                .filter(|e| self.rewritten.iter().any(|id| id.same_zero(&e.get("id"))))
                .map(history::Entry::whole)
                .collect(),
        )
    }

    /// HIST-27: the rewritten entries kept by the place (memoryDoor's `keptRewritten()`).
    pub fn kept_rewritten(&mut self) {
        self.rewritten.clear();
    }

    /// What the door keeps besides `records` and `history`, as memoryDoor's `state()` gives it.
    pub fn state(&self) -> Value {
        self.with_access(record(vec![
            ("time", number(self.time)),
            ("n", number(self.n)),
            ("touched", self.kept.touched.pairs()),
            ("chosen", self.kept.chosen.keys()),
            ("removed", self.kept.removed.pairs()),
            ("idLast", number(self.id_last)),
        ]))
    }

    /// `kept` with the access records after it, when the center is moved over, and then who has several jobs,
    /// once anyone was joined.
    fn with_access(&self, kept: Value) -> Value {
        let parts = [("access", &self.access), ("joined", &self.joined)];
        parts
            .into_iter()
            .fold(kept, |kept, (name, part)| match part {
                Some(part) => kept.with(name, part.clone()),
                None => kept,
            })
    }

    /// The door's time now, as Salesforce gives it ("2026-12-07T14:00:00.000Z").
    pub fn now(&self) -> Result<String, String> {
        time::iso(self.time).ok_or_else(|| "Invalid time value".to_string())
    }

    /// Moves the clock on (ms), as time passes between a read and a change.
    pub fn wait(&mut self, ms: f64) {
        self.time += ms;
    }

    /// An admin known from now on (or by a new name), as a door's `users` are added to.
    pub fn know(&mut self, id: &str, name: Value) {
        self.users.set(id, name);
    }

    /// The email someone signs in with, known from now on, as a door's `emails` are added to.
    pub fn email(&mut self, id: &str, email: Value) {
        self.emails.set(id, email);
    }

    /// What the last call set for the calls after it (the center's words, who asked, the location), taken
    /// from `from`: a place that puts a door back as it was before a failed call keeps these as the failed
    /// call set them, as memoryDoor keeps them when a call throws.
    pub fn keep_call_from(&mut self, from: &Door<H>) {
        self.words = from.words.clone();
        self.actor = from.actor.clone();
        self.here = from.here.clone();
    }

    /// An admin who opens every location from now on, as a door's `overseers` are added to.
    pub fn oversee(&mut self, id: Value) {
        if !self.overseers.iter().any(|o| o.same(&id)) {
            self.overseers.push(id);
        }
    }

    /// The clock moved on by `step` ms, and never behind the real one when there is one.
    fn tick(&mut self, step: f64) {
        self.time = match self.host.clock() {
            Some(now) => (self.time + step).max((now / 1000.0).floor() * 1000.0),
            None => self.time + step,
        };
    }

    /// In a center moved over, who may open what is asked for the real day, so a call that doesn't move the
    /// clock on moves it up to the real one.
    fn tick_for_access(&mut self) {
        if self.access.is_some() {
            self.tick(0.0);
        }
    }

    /// Who a call is from (CLOUD-3): a call that doesn't say, to a door with no `me`, is its caller's
    /// mistake, never taken as anyone's.
    fn asking(&self, by: Option<&Value>) -> Result<Value, String> {
        let by = match by {
            None | Some(Value::Undefined) => self.me.clone(),
            Some(by) => by.clone(),
        };
        if by.is_nullish() {
            return Err("Kvell's door was asked without saying which admin is asking.".into());
        }
        Ok(by)
    }

    /// One call, from `by`: nothing of who it was is kept after it.
    fn as_by<T>(&mut self, by: Value, call: impl FnOnce(&mut Self) -> T) -> T {
        self.actor = by;
        let out = call(self);
        self.actor = Value::Null;
        out
    }

    /// The word the center typed for `key`, trimmed, when it typed one.
    fn own_word(&self, key: &str) -> Option<String> {
        match self.words.get(key) {
            Value::String(s) if !kvell_rules::value::trim(&s).is_empty() => {
                Some(kvell_rules::value::trim(&s).to_string())
            }
            _ => None,
        }
    }

    /// The word for something as the screens have it (KIND-3, KIND-13): the center's own, else for a
    /// plural one made from its own singular, else `fallback`. A department's sheet reaches the door in
    /// the words a screen sends, which hold the sheet's where it differs from `fallback`.
    fn word(&self, key: &str, fallback: &str) -> String {
        self.own_word(key)
            .or_else(|| {
                words::singular_of(key)
                    .and_then(|one| self.own_word(one))
                    .map(|one| words::plural_of(&one))
            })
            .unwrap_or_else(|| fallback.to_string())
    }

    /// `word`, with "a" or "an" before it.
    fn a_word(&self, key: &str, fallback: &str) -> String {
        words::with_a(&self.word(key, fallback))
    }

    /// The name an admin goes by (memoryDoor's `users[id]`), when they have one.
    fn user(&self, id: &Value) -> Value {
        if id.is(form::FORM_BY) {
            return text(form::FORM_NAME);
        }
        match id {
            Value::String(s) => self.users.get(s).cloned().unwrap_or_default(),
            Value::Undefined | Value::Null => Value::Undefined,
            other => self
                .users
                .get(&other.to_text())
                .cloned()
                .unwrap_or_default(),
        }
    }

    /// When a record was last saved (ms), 0 when never through the door.
    fn modified(&self, r: &Value) -> Value {
        self.kept
            .touched
            .get(&r.get("Id"))
            .map(|t| t.get("at"))
            .filter(|at| !at.is_nullish())
            .unwrap_or(number(0.0))
    }

    /// "You", or the name of the admin who saved the record last, or "Someone".
    fn who(&self, r: &Value) -> String {
        let by = self
            .kept
            .touched
            .get(&r.get("Id"))
            .map(|t| t.get("by"))
            .unwrap_or_default();
        if by.same(&self.actor) {
            return "You".into();
        }
        match self.user(&by) {
            v if v.is_nullish() => "Someone".into(),
            v => v.to_text(),
        }
    }

    /// The time zone of the location the change is at, when the host knows it; else UTC.
    fn zone(&self) -> String {
        let center = self
            .kept
            .records
            .get("centers")
            .iter()
            .find(|c| c.get("Id").same(&self.here))
            .cloned()
            .unwrap_or_default();
        match center.get("Time_Zone__c") {
            Value::String(z) if !z.is_empty() && self.host.local(self.time, &z).is_some() => {
                z.to_string()
            }
            _ => "UTC".into(),
        }
    }

    /// "at 9:12 AM" today on the center's clock, otherwise "on Tue, Dec 8 at 9:12 AM".
    fn when(&self, at: &Value) -> String {
        let zone = self.zone();
        let local = |ms: f64| {
            self.host.local(ms, &zone).unwrap_or(Local {
                date: String::new(),
                time: "Invalid Date".into(),
                day: "Invalid Date".into(),
            })
        };
        let then = local(at.to_number());
        if then.date == local(self.time).date {
            format!("at {}", then.time)
        } else {
            format!("on {} at {}", then.day, then.time)
        }
    }

    /// "Jordan changed Infants 3 at 9:12 AM since you opened it. Nothing was saved."
    fn changed_text(&self, r: &Value, label: &str, nothing: &str) -> String {
        let since = if nothing == "Nothing was undone." {
            " after your change. "
        } else {
            " since you opened it. "
        };
        format!(
            "{} changed {label} {}{since}{nothing}",
            self.who(r),
            self.when(&self.modified(r))
        )
    }
}
