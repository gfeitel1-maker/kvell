//! What a change to access does (docs/engineering/access-changes.md, which decides every answer;
//! protocol ACCESS-54 to ACCESS-70, planned): asking, deciding, withdrawing, ending, removing, taking
//! a name out, stepping down, adding a position, and a super admin having seen what was done from the
//! account. `name_super` is the way back in (docs/engineering/access-move.md): no change anyone can ask
//! for, so `change` never comes to it.
//!
//! Who may make one is always the question's to say (`may`); here is only what else must be true and what
//! the records are afterwards. As there, everything arrives as values, checked and never trusted.

use kvell_rules::Value;
use kvell_rules::value::{list, record};

use crate::{
    Answer, Center, User, entries, id_of, is_on, may, might_be_super, only_entry, real_date,
};

/// The lists whose ids a new id may not be one of.
const LISTS_WITH_IDS: [&str; 5] = ["parts", "users", "positions", "letIns", "requests"];

/// A request's fields as the access record keeps them: all but its `Id`.
const REQUEST_FIELDS: [&str; 10] = [
    "Want", "Part", "Position", "Under", "User", "SameAs", "From", "To", "AskedBy", "AskedAt",
];

/// The longest title a position may have, in UTF-16 units.
const LONGEST_TITLE: usize = 80;

/// Makes one change to a center's access records: `by` is the id of who is asking, `now` the moment. The
/// answer is `{ ok: true, center, alone, warn }`, with the records after it, or `{ ok: false, why }`.
pub fn change(center: &Value, by: &Value, change: &Value, now: &Value) -> Value {
    match made(center, by, change, now) {
        Ok(done) => record(vec![
            ("ok", true.into()),
            ("center", done.center),
            ("alone", done.alone.into()),
            (
                "warn",
                done.one_super_admin.then_some("oneSuperAdmin").into(),
            ),
        ]),
        Err(why) => record(vec![("ok", false.into()), ("why", why.text().into())]),
    }
}

/// The most requests that may wait: one sign-in's; everyone's; and everyone's where a super admin
/// asks, who so always has places nobody else can fill. So nobody can ask until the page that
/// decides on them is too large to open.
const MOST_BY_ONE: usize = 100;
const MOST_IN_ALL: usize = 300;
const MOST_FOR_SUPERS: usize = 400;

/// Why a change is refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Why {
    Unreadable,
    NotAUser,
    NotAllowed,
    Gone,
    Loop,
    UnknownPerson,
    BadDates,
    Already,
    TooMany,
    WhichPerson,
    LastSuperAdmin,
    NamesSomeone,
    AboutYou,
}

impl Why {
    fn text(self) -> &'static str {
        match self {
            Why::Unreadable => "unreadable",
            Why::NotAUser => "notAUser",
            Why::NotAllowed => "notAllowed",
            Why::Gone => "gone",
            Why::Loop => "loop",
            Why::UnknownPerson => "unknownPerson",
            Why::BadDates => "badDates",
            Why::Already => "already",
            Why::TooMany => "tooMany",
            Why::WhichPerson => "whichPerson",
            Why::LastSuperAdmin => "lastSuperAdmin",
            Why::NamesSomeone => "namesSomeone",
            Why::AboutYou => "aboutYou",
        }
    }
}

/// Goes on when it is so, and refuses with `why` when it isn't.
fn check(so: bool, why: Why) -> Result<(), Why> {
    if so { Ok(()) } else { Err(why) }
}

/// A change made.
struct Done {
    center: Value,
    /// What the access record says of it, beside when and by whom.
    entry: Vec<(&'static str, Value)>,
    alone: bool,
    /// It took away a super admin and left one.
    one_super_admin: bool,
}

impl Done {
    fn new(center: Value, what: &str, mut fields: Vec<(&'static str, Value)>) -> Done {
        fields.insert(0, ("What", what.into()));
        Done {
            center,
            entry: fields,
            alone: false,
            one_super_admin: false,
        }
    }
}

type Outcome = Result<Done, Why>;

fn made<'a>(center: &'a Value, by: &Value, change: &'a Value, now: &'a Value) -> Outcome {
    let (day, id) = moment(center, now).ok_or(Why::Unreadable)?;
    let make: fn(&Change<'a>) -> Outcome = match change.get_ref("do").as_str() {
        Some("ask") => Change::ask,
        Some("decide") => Change::decide,
        Some("withdraw") => Change::withdraw,
        Some("end") => Change::end,
        Some("remove") => Change::remove,
        Some("eraseName") => Change::erase_name,
        Some("stepDown") => Change::step_down,
        Some("addPosition") => Change::add_position,
        Some("seen") => Change::seen,
        _ => return Err(Why::Unreadable),
    };
    let center = Center {
        records: center,
        day,
    };
    let me = center.user(by).ok_or(Why::NotAUser)?;
    let mut done = make(&Change {
        center,
        me,
        change,
        now,
        id,
    })?;
    let mut entry = vec![("At", now.get("at")), ("By", me.id.into())];
    entry.append(&mut done.entry);
    done.center = with_added(&done.center, "record", record(entry));
    Ok(done)
}

/// The day and the new id of the moment; None when they, or the center's lists, can't be read.
fn moment<'a>(center: &Value, now: &'a Value) -> Option<(&'a str, &'a str)> {
    Some((real_date(now.get_ref("day"))?, new_id(center, now)?))
}

/// The new id of the moment; None when that, its time or the center's lists can't be read, or it is
/// something's already.
fn new_id<'a>(center: &Value, now: &'a Value) -> Option<&'a str> {
    center.as_object()?;
    now.get_ref("at").as_str()?;
    let id = id_of(now.get_ref("id"))?;
    let lists_are_lists = LISTS_WITH_IDS.iter().chain(&["record"]).all(|name| {
        let held = center.get_ref(name);
        held.is_nullish() || held.as_array().is_some()
    });
    let is_new = !LISTS_WITH_IDS
        .iter()
        .any(|name| entries(center, name).any(|entry| entry.get_ref("Id").is(id)))
        && !entries(center, "users").any(|user| user.get_ref("Person").is(id));
    (lists_are_lists && is_new).then_some(id)
}

/// The way back in: `user` is a super admin. Whether that may be is whoever calls this to have settled; here
/// is only what it does. Someone in `users` keeps what they have. Someone new, or removed before, comes with
/// nothing: whatever was left in their name goes first, and is said. `now` holds `at`, `id`, `account` and,
/// where it is known who ran it, `by`. The answer is `{ ok: true, center }`, or `{ ok: false, why }`.
pub fn name_super(center: &Value, user: &Value, now: &Value) -> Value {
    match named(center, user, now) {
        Ok(center) => record(vec![("ok", true.into()), ("center", center)]),
        Err(why) => record(vec![("ok", false.into()), ("why", why.text().into())]),
    }
}

fn named(center: &Value, user: &Value, now: &Value) -> Result<Value, Why> {
    let new_person = new_id(center, now).ok_or(Why::Unreadable)?;
    let id = id_of(user).ok_or(Why::UnknownPerson)?;
    let is_new = !entries(center, "users").any(|u| u.get_ref("Id").is(id));
    let removed = removed_person(center, id);
    let here = Center {
        records: center,
        day: "", // not asked of
    };
    let here = here.user(user);
    check(
        is_new || removed.is_some() || here.is_some(),
        Why::UnknownPerson,
    )?;
    check(!here.is_some_and(|u| u.is_super), Why::Already)?;

    let by = now.get("by");
    let mut entry = vec![("At", now.get("at"))];
    if !by.is_nullish() {
        entry.push(("By", by));
    }
    entry.extend([
        ("What", "named".into()),
        ("User", id.into()),
        ("Account", now.get("account")),
        ("WayBack", true.into()),
    ]);
    if is_new {
        entry.push(("NewPerson", true.into()));
    }
    if removed.is_some() {
        entry.push(("Back", true.into()));
    }
    let mut after = center.clone();
    if is_new || removed.is_some() {
        let went;
        (after, went) = take_away(center, &[id], |r| r.get_ref("AskedBy").is(id));
        entry.extend(went);
    }
    after = if is_new {
        let user = vec![
            ("Id", id.into()),
            ("Person", new_person.into()),
            ("Super", true.into()),
            ("Removed", false.into()),
        ];
        with_added(&after, "users", record(user))
    } else {
        with_changed(&after, "users", user, |entry| {
            let entry = entry.with("Super", true.into());
            if removed.is_some() {
                entry.with("Removed", false.into())
            } else {
                entry
            }
        })
    };
    if let Some(person) = removed {
        after = with_name_back(&after, person);
    }
    Ok(with_added(&after, "record", record(entry)))
}

/// The person of someone plainly removed, whose sign-in is there exactly once.
fn removed_person<'a>(center: &'a Value, id: &str) -> Option<&'a str> {
    only_entry(center, "users", id)
        .filter(|user| matches!(user.get_ref("Removed"), Value::Bool(true)))
        .and_then(|user| id_of(user.get_ref("Person")))
}

/// What a request is for.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Want {
    Hold,
    LetIn,
    Super,
    Place,
}

impl Want {
    fn read(want: &Value) -> Result<Want, Why> {
        match want.as_str() {
            Some("hold") => Ok(Want::Hold),
            Some("letIn") => Ok(Want::LetIn),
            Some("super") => Ok(Want::Super),
            Some("place") => Ok(Want::Place),
            _ => Err(Why::Unreadable),
        }
    }

    /// The fields it uses, as an ask names them and as a request keeps them.
    fn fields(self) -> &'static [(&'static str, &'static str)] {
        match self {
            Want::Hold => &[
                ("position", "Position"),
                ("user", "User"),
                ("sameAs", "SameAs"),
                ("from", "From"),
                ("to", "To"),
            ],
            Want::LetIn => &[
                ("part", "Part"),
                ("user", "User"),
                ("sameAs", "SameAs"),
                ("from", "From"),
                ("to", "To"),
            ],
            Want::Super => &[("user", "User"), ("sameAs", "SameAs")],
            Want::Place => &[("part", "Part"), ("under", "Under")],
        }
    }
}

/// Who a request is for.
struct Whom<'a> {
    id: &'a str,
    person: &'a str,
    standing: Standing,
}

/// Whether someone is a user already.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Standing {
    /// A user who counts.
    Here,
    /// Not in `users` yet.
    New,
    /// Removed, and back with a yes.
    Removed,
}

/// One change being made: the records as they were given, who asks (a user who counts) and the moment.
struct Change<'a> {
    center: Center<'a>,
    me: User<'a>,
    change: &'a Value,
    now: &'a Value,
    /// The moment's new id.
    id: &'a str,
}

impl<'a> Change<'a> {
    // ---------- The changes ----------

    fn ask(&self) -> Outcome {
        let want = Want::read(self.change.get_ref("want"))?;
        let mut fields = vec![("Id", self.id.into()), ("Want", self.change.get("want"))];
        for (asked, kept) in want.fields() {
            let value = self.change.get(asked);
            if !value.is_nullish() {
                fields.push((kept, value));
            }
        }
        fields.push(("AskedBy", self.me.id.into()));
        fields.push(("AskedAt", self.now.get("at")));
        let request = record(fields);

        // Only a super admin, who sees every position, is told that one isn't there.
        let parts = self.parts_of(want, &request).ok_or(if self.me.is_super {
            Why::Gone
        } else {
            Why::NotAllowed
        })?;
        let may_ask = match want {
            Want::Super => self.may("askSuper", vec![]) == Answer::Yes,
            _ => parts
                .iter()
                .all(|part| self.may("ask", vec![("part", (*part).clone())]) == Answer::Yes),
        };
        check(may_ask, Why::NotAllowed)?;
        self.check_no_loop(want, &request)?;
        if want != Want::Place {
            self.whom(&request)?;
        }
        self.check_dates(want, &request)?;
        self.check_not_had(want, &request)?;
        let is_waiting = entries(self.center.records, "requests").any(|waiting| {
            ["Want", "Part", "Position", "Under", "User"]
                .iter()
                .all(|field| {
                    let (theirs, ours) = (waiting.get_ref(field), request.get_ref(field));
                    theirs.same(ours) || (theirs.is_nullish() && ours.is_nullish())
                })
        });
        check(!is_waiting, Why::Already)?;
        let waiting = || entries(self.center.records, "requests");
        let by_me = waiting().filter(|one| one.get_ref("AskedBy").is(self.me.id));
        let most_in_all = if self.check_runs_access().is_ok() {
            MOST_FOR_SUPERS
        } else {
            MOST_IN_ALL
        };
        check(
            by_me.count() < MOST_BY_ONE && waiting().count() < most_in_all,
            Why::TooMany,
        )?;

        let kept = kept_of(&request);
        let center = with_added(self.center.records, "requests", request);
        Ok(Done::new(center, "asked", kept))
    }

    fn decide(&self) -> Outcome {
        self.check_runs_access()?;
        let request = self.request().ok_or(Why::Gone)?;
        match self.change.get_ref("yes") {
            Value::Bool(true) => self.approve(request),
            Value::Bool(false) => Ok(Done::new(
                self.without_request(self.center.records, request),
                "refused",
                kept_of(request),
            )),
            _ => Err(Why::Unreadable),
        }
    }

    fn approve(&self, request: &Value) -> Outcome {
        // The ask's checks again, as things are now.
        let want = Want::read(request.get_ref("Want"))?;
        let parts = self.parts_of(want, request).ok_or(Why::Gone)?;
        let whom = match want {
            Want::Place => None,
            _ => Some(self.whom(request)?),
        };
        let answer = self.decision(want, request, &parts, whom.as_ref());
        check(answer != Answer::No, Why::NotAllowed)?;
        self.check_no_loop(want, request)?;
        self.check_dates(want, request)?;
        self.check_not_had(want, request)?;
        let standing = whom.as_ref().map_or(Standing::Here, |whom| whom.standing);
        let same_as = request.get_ref("SameAs");
        if standing == Standing::New {
            // Said back by whoever decides: the same sign-in, or null for someone new to Kvell.
            let said = self.change.get_ref("sameAs");
            let is_said_back = if same_as.is_nullish() {
                said.is_null()
            } else {
                said.same(same_as)
            };
            check(is_said_back, Why::WhichPerson)?;
        }

        let mut center = self.without_request(self.center.records, request);
        let mut went = vec![];
        if let Some(whom) = whom.as_ref().filter(|_| standing != Standing::Here) {
            // Whatever was there under this sign-in opens nothing now that it is someone's.
            (center, went) = take_away(&center, &[whom.id], |r| r.get_ref("AskedBy").is(whom.id));
            center = if standing == Standing::New {
                with_added(
                    &center,
                    "users",
                    record(vec![
                        ("Id", whom.id.into()),
                        ("Person", whom.person.into()),
                        ("Super", false.into()),
                        ("Removed", false.into()),
                    ]),
                )
            } else {
                with_changed(&center, "users", &whom.id.into(), |user| {
                    user.with("Removed", false.into())
                        .with("Super", false.into())
                })
            };
            center = with_name_back(&center, whom.person);
        }
        let field = |name| request.get(name);
        let last_day = request.get_ref("To").or_else(Value::Null);
        center = match want {
            Want::Hold => with_changed(&center, "positions", &field("Position"), |position| {
                let holder = vec![
                    ("User", field("User")),
                    ("From", field("From")),
                    ("To", last_day.clone()),
                ];
                with_added(position, "Holders", record(holder))
            }),
            Want::LetIn => with_added(
                &center,
                "letIns",
                record(vec![
                    ("Id", self.id.into()),
                    ("User", field("User")),
                    ("Part", field("Part")),
                    ("From", field("From")),
                    ("To", last_day),
                ]),
            ),
            Want::Super => with_changed(&center, "users", &field("User"), |user| {
                user.with("Super", true.into())
            }),
            Want::Place => with_changed(&center, "parts", &field("Part"), |part| {
                part.with("Under", field("Under"))
            }),
        };

        let alone = answer == Answer::Alone;
        let mut fields = kept_of(request);
        if alone {
            fields.push(("Alone", true.into()));
        }
        // Another sign-in of someone already here isn't a new person.
        if standing == Standing::New && same_as.is_nullish() {
            fields.push(("NewPerson", true.into()));
        }
        if standing == Standing::Removed {
            fields.push(("Back", true.into()));
        }
        fields.append(&mut went);
        Ok(Done {
            alone,
            ..Done::new(center, "approved", fields)
        })
    }

    fn withdraw(&self) -> Outcome {
        let request = self
            .request()
            .filter(|request| request.get_ref("AskedBy").is(self.me.id))
            .ok_or(Why::Gone)?;
        Ok(Done::new(
            self.without_request(self.center.records, request),
            "withdrew",
            kept_of(request),
        ))
    }

    fn end(&self) -> Outcome {
        self.check_runs_access()?;
        let position = self.change.get_ref("position");
        let let_in = self.change.get_ref("letIn");
        match (position.is_nullish(), let_in.is_nullish()) {
            (false, true) => self.end_holding(position),
            (true, false) => self.end_let_in(let_in),
            _ => Err(Why::Unreadable),
        }
    }

    /// Every time they hold it, past and to come.
    fn end_holding(&self, position: &Value) -> Outcome {
        let user = id_of(self.change.get_ref("user")).ok_or(Why::Gone)?;
        let held = self.entry("positions", position).ok_or(Why::Gone)?;
        let is_theirs = |holder: &Value| holder.get_ref("User").is(user);
        check(entries(held, "Holders").any(is_theirs), Why::Gone)?;
        let center = with_changed(self.center.records, "positions", position, |held| {
            without(held, "Holders", is_theirs)
        });
        let times = entries(held, "Holders")
            .filter(|holder| is_theirs(holder))
            .map(|holder| record(as_it_was(holder, &["From", "To"])));
        let fields = vec![
            ("Position", position.clone()),
            ("User", user.into()),
            ("Times", list(times.collect())),
        ];
        Ok(Done::new(center, "ended", fields))
    }

    fn end_let_in(&self, id: &Value) -> Outcome {
        let let_in = self.entry("letIns", id).ok_or(Why::Gone)?;
        let center = without(self.center.records, "letIns", |l| l.get_ref("Id").same(id));
        Ok(Done::new(center, "ended", let_in_as_it_was(let_in)))
    }

    fn remove(&self) -> Outcome {
        let user = self.change.get_ref("user");
        let answer = self.may("remove", vec![("user", user.clone())]);
        check(self.me.is_super, Why::NotAllowed)?;
        let target = self.center.user(user).ok_or(Why::Gone)?;
        check(answer == Answer::Yes, Why::LastSuperAdmin)?;

        let sign_ins = self.sign_ins(target.person);
        let center = with_each(self.center.records, "users", |user| {
            Some(if user.get_ref("Person").is(target.person) {
                user.with("Removed", true.into())
                    .with("Super", false.into())
            } else {
                user.clone()
            })
        });
        let (center, mut went) = take_away(&center, &sign_ins, |request| {
            ["AskedBy", "User", "SameAs"]
                .iter()
                .any(|field| is_on(&sign_ins, request.get_ref(field)))
        });
        let one_super_admin = self.leaves_one_super_admin(target.person, &center);
        let mut fields = vec![("User", user.clone())];
        fields.append(&mut went);
        Ok(Done {
            one_super_admin,
            ..Done::new(center, "removed", fields)
        })
    }

    /// Only someone removed by every sign-in they have, whose name isn't out already. One known again since, by
    /// a new sign-in that wasn't let in, can be taken out again.
    fn erase_name(&self) -> Outcome {
        check(self.may("erase", vec![]) == Answer::Yes, Why::NotAllowed)?;
        let user = self.change.get_ref("user");
        let person = id_of(user)
            .and_then(|id| self.removed_person(id))
            .ok_or(Why::Gone)?;
        let is_true = |value: &Value| matches!(value, Value::Bool(true));
        let theirs = || {
            entries(self.center.records, "users").filter(|user| user.get_ref("Person").is(person))
        };
        check(
            theirs().all(|user| is_true(user.get_ref("Removed"))),
            Why::Gone,
        )?;
        let is_known = |user: &Value| {
            id_of(user.get_ref("Id")).is_some_and(|id| {
                entries(self.now, "known").any(|known| known.get_ref("Id").is(id))
            })
        };
        let is_out = theirs().all(|user| is_true(user.get_ref("Erased")) && !is_known(user));
        check(!is_out, Why::Already)?;
        let center = with_each(self.center.records, "users", |entry| {
            Some(if entry.get_ref("Person").is(person) {
                entry.with("Erased", true.into())
            } else {
                entry.clone()
            })
        });
        Ok(Done::new(
            center,
            "erasedName",
            vec![("User", user.clone()), ("Person", person.into())],
        ))
    }

    fn step_down(&self) -> Outcome {
        check(self.me.is_super, Why::NotAllowed)?;
        check(
            self.may("stepDown", vec![]) == Answer::Yes,
            Why::LastSuperAdmin,
        )?;
        let sign_ins = self.sign_ins(self.me.person);
        let center = with_each(self.center.records, "users", |user| {
            Some(if user.get_ref("Person").is(self.me.person) {
                user.with("Super", false.into())
            } else {
                user.clone()
            })
        });
        // What they hold and are let in to stays theirs.
        let (center, went) = take_away(&center, &[], |request| {
            request.get_ref("Want").is("super")
                && ["AskedBy", "User", "SameAs"]
                    .iter()
                    .any(|field| is_on(&sign_ins, request.get_ref(field)))
        });
        let one_super_admin = self.leaves_one_super_admin(self.me.person, &center);
        Ok(Done {
            one_super_admin,
            ..Done::new(center, "steppedDown", went)
        })
    }

    fn add_position(&self) -> Outcome {
        self.check_runs_access()?;
        let part = self.change.get_ref("part");
        self.center.part(part).ok_or(Why::Gone)?;
        let title = self.change.get_ref("title");
        let is_title = title.as_str().is_some_and(|title| {
            title
                .chars()
                .any(|c| !matches!(c, ' ' | '\t' | '\n' | '\r'))
                && title.encode_utf16().count() <= LONGEST_TITLE
        });
        check(is_title, Why::Unreadable)?;
        // Whether it names someone is the door's to say, who has the names and how they are looked for.
        let names_someone = matches!(self.now.get_ref("titleNames"), Value::Bool(true));
        check(!names_someone, Why::NamesSomeone)?;
        let mut position = vec![
            ("Id", self.id.into()),
            ("Part", part.clone()),
            ("Title", title.clone()),
        ];
        let mut fields = position.clone();
        fields[0].0 = "Position";
        position.push(("Holders", list(vec![])));
        let center = with_added(self.center.records, "positions", record(position));
        Ok(Done::new(center, "addedPosition", fields))
    }

    /// Gives and takes nothing. The door says which place in the access record is the newest that waits to be
    /// seen: what came since isn't seen by saying so of what was there before. And it says whether any of it
    /// is about whoever asks, while there is another super admin to see it.
    fn seen(&self) -> Outcome {
        self.check_runs_access()?;
        let newest = self.now.get_ref("toSee");
        let is_it = matches!(newest, Value::Number(_)) && self.change.get_ref("to").same(newest);
        check(is_it, Why::Gone)?;
        let about_them = matches!(self.now.get_ref("aboutYou"), Value::Bool(true));
        check(!about_them, Why::AboutYou)?;
        Ok(Done::new(self.center.records.clone(), "seen", vec![]))
    }

    // ---------- What they ask ----------

    /// The question, asked for whoever is making the change, about the records as they were given.
    fn may(&self, act: &str, mut about: Vec<(&str, Value)>) -> Answer {
        about.push(("do", act.into()));
        may(
            self.center.records,
            &self.me.id.into(),
            &record(about),
            self.now.get_ref("day"),
        )
    }

    fn check_runs_access(&self) -> Result<(), Why> {
        check(
            self.may("runAccess", vec![]) == Answer::Yes,
            Why::NotAllowed,
        )
    }

    /// The entry with this id, when the list holds it exactly once.
    fn entry(&self, name: &str, id: &Value) -> Option<&'a Value> {
        only_entry(self.center.records, name, id_of(id)?)
    }

    /// The waiting request the change names.
    fn request(&self) -> Option<&'a Value> {
        self.entry("requests", self.change.get_ref("request"))
    }

    fn without_request(&self, center: &Value, request: &Value) -> Value {
        without(center, "requests", |r| {
            r.get_ref("Id").same(request.get_ref("Id"))
        })
    }

    /// The ids of every sign-in of a person, those of users who don't count too.
    fn sign_ins(&self, person: &str) -> Vec<&'a str> {
        entries(self.center.records, "users")
            .filter(|user| user.get_ref("Person").is(person))
            .filter_map(|user| id_of(user.get_ref("Id")))
            .collect()
    }

    /// The parts a request must be allowed for; None when it is for a position that doesn't count.
    fn parts_of<'r>(&self, want: Want, request: &'r Value) -> Option<Vec<&'r Value>>
    where
        'a: 'r,
    {
        Some(match want {
            Want::Hold => {
                let position = self.entry("positions", request.get_ref("Position"))?;
                vec![position.get_ref("Part")]
            }
            Want::LetIn => vec![request.get_ref("Part")],
            Want::Super => vec![],
            Want::Place => vec![request.get_ref("Part"), request.get_ref("Under")],
        })
    }

    /// Who a request is for: a user who counts, or someone the sign-in lets through who isn't in `users`
    /// yet or was removed.
    fn whom<'r>(&self, request: &'r Value) -> Result<Whom<'r>, Why>
    where
        'a: 'r,
    {
        let user = request.get_ref("User");
        let id = id_of(user).ok_or(Why::UnknownPerson)?;
        only_entry(self.now, "known", id).ok_or(Why::UnknownPerson)?;
        let is_new = !entries(self.center.records, "users").any(|u| u.get_ref("Id").is(id));
        let same_as = request.get_ref("SameAs");
        let (person, standing) = match (is_new, same_as.is_nullish()) {
            (true, true) => (Some(self.id), Standing::New),
            // Another sign-in of a user who counts, or of someone removed: nobody is ever added as a second
            // person for want of a way to say it.
            (true, false) => (
                match self.center.user(same_as) {
                    Some(user) => Some(user.person),
                    None => id_of(same_as).and_then(|id| self.removed_person(id)),
                },
                Standing::New,
            ),
            (false, true) => match self.center.user(user) {
                Some(user) => (Some(user.person), Standing::Here),
                None => (self.removed_person(id), Standing::Removed),
            },
            // Someone already here is who they are.
            (false, false) => (None, Standing::Here),
        };
        let person = person.ok_or(Why::UnknownPerson)?;
        Ok(Whom {
            id,
            person,
            standing,
        })
    }

    fn removed_person(&self, id: &str) -> Option<&'a str> {
        removed_person(self.center.records, id)
    }

    /// Whether this request may be decided, and alone or not.
    fn decision(
        &self,
        want: Want,
        request: &Value,
        parts: &[&Value],
        whom: Option<&Whom>,
    ) -> Answer {
        let asked_by = request.get_ref("AskedBy");
        let Some(asker) = self.center.user(asked_by) else {
            return Answer::No;
        };
        let for_person = match whom {
            Some(whom) => whom.person,
            None if self.opens_to_me(request) => self.me.person,
            None => asker.person,
        };
        let about = vec![
            ("askedBy", asked_by.clone()),
            ("forPerson", for_person.into()),
        ];
        if want == Want::Super {
            return self.may("decideSuper", about);
        }
        let answers: Vec<Answer> = parts
            .iter()
            .map(|part| {
                let mut about = about.clone();
                about.push(("part", (*part).clone()));
                self.may("decide", about)
            })
            .collect();
        if answers.contains(&Answer::No) {
            Answer::No
        } else if answers.contains(&Answer::Alone) {
            Answer::Alone
        } else {
            Answer::Yes
        }
    }

    /// Whether a move would open the part to whoever is deciding, now or on a day to come: they hold
    /// something, or are let in, above where it goes and not above where it is.
    fn opens_to_me(&self, request: &Value) -> bool {
        let (Some(above), Some(own)) = (
            self.center.chain(request.get_ref("Under")),
            self.center.chain(request.get_ref("Part")),
        ) else {
            return false;
        };
        let sign_ins = self.sign_ins(self.me.person);
        let is_new_above = |entry: &&Value| {
            let part = entry.get_ref("Part");
            is_on(&above, part) && !is_on(&own, part)
        };
        entries(self.center.records, "positions")
            .filter(is_new_above)
            .flat_map(|position| entries(position, "Holders"))
            .chain(entries(self.center.records, "letIns").filter(is_new_above))
            .any(|held| is_on(&sign_ins, held.get_ref("User")) && self.has_not_ended(held))
    }

    /// Whatever its `From`.
    fn has_not_ended(&self, held: &Value) -> bool {
        let to = held.get_ref("To");
        // Real dates are all written alike, so their text is in the days' own order.
        to.is_nullish() || real_date(to).is_some_and(|to| self.center.day <= to)
    }

    /// Whether a time that hasn't ended shares a day with the time asked for, whose dates are right. One
    /// whose first day can't be read might.
    fn overlaps(&self, held: &Value, request: &Value) -> bool {
        let ends_before = |to: &Value, from: &Value| {
            real_date(to)
                .zip(real_date(from))
                .is_some_and(|(to, from)| to < from)
        };
        self.has_not_ended(held)
            && !ends_before(held.get_ref("To"), request.get_ref("From"))
            && !ends_before(request.get_ref("To"), held.get_ref("From"))
    }

    fn check_no_loop(&self, want: Want, request: &Value) -> Result<(), Why> {
        let is_loop = want == Want::Place
            && self
                .center
                .chain(request.get_ref("Under"))
                .is_some_and(|above| is_on(&above, request.get_ref("Part")));
        check(!is_loop, Why::Loop)
    }

    fn check_dates(&self, want: Want, request: &Value) -> Result<(), Why> {
        if !matches!(want, Want::Hold | Want::LetIn) {
            return Ok(());
        }
        let from = real_date(request.get_ref("From")).ok_or(Why::BadDates)?;
        let to = request.get_ref("To");
        let is_right =
            to.is_nullish() || real_date(to).is_some_and(|to| from <= to && self.center.day <= to);
        check(is_right, Why::BadDates)
    }

    /// Nobody asks for what is so already.
    fn check_not_had(&self, want: Want, request: &Value) -> Result<(), Why> {
        let user = request.get_ref("User");
        let part = request.get_ref("Part");
        let is_theirs =
            |held: &Value| held.get_ref("User").same(user) && self.overlaps(held, request);
        let is_had = match want {
            Want::Hold => self
                .entry("positions", request.get_ref("Position"))
                .is_some_and(|position| entries(position, "Holders").any(is_theirs)),
            Want::LetIn => entries(self.center.records, "letIns")
                .any(|let_in| let_in.get_ref("Part").same(part) && is_theirs(let_in)),
            Want::Super => self.center.user(user).is_some_and(|u| u.is_super),
            Want::Place => self
                .center
                .part(part)
                .is_some_and(|part| part.get_ref("Under").same(request.get_ref("Under"))),
        };
        check(!is_had, Why::Already)
    }

    /// Whether this person was a super admin, or might have been, and the super admins who count in
    /// `after`, without them, are one person.
    fn leaves_one_super_admin(&self, person: &str, after: &Value) -> bool {
        let was_one = entries(self.center.records, "users")
            .any(|user| user.get_ref("Person").is(person) && might_be_super(user));
        let after = Center {
            records: after,
            day: self.center.day,
        };
        let left = entries(after.records, "users")
            .filter_map(|user| after.user(user.get_ref("Id")))
            .find(|user| user.is_super);
        was_one && left.is_some_and(|one| !after.has_super_admin_besides(one.person))
    }
}

// ---------- The records after it ----------

/// A request's fields as the access record keeps them, those not given left out.
fn kept_of(request: &Value) -> Vec<(&'static str, Value)> {
    REQUEST_FIELDS
        .iter()
        .map(|name| (*name, request.get(name)))
        .filter(|(_, value)| !value.is_nullish())
        .collect()
}

/// These fields of a record as they were: one it never had is left out, and a null stays.
fn as_it_was(of: &Value, names: &[&'static str]) -> Vec<(&'static str, Value)> {
    names
        .iter()
        .map(|name| (*name, of.get(name)))
        .filter(|(_, value)| !value.is_undefined())
        .collect()
}

/// A let-in as the access record keeps it, its `Id` as `LetIn`.
fn let_in_as_it_was(let_in: &Value) -> Vec<(&'static str, Value)> {
    let mut fields = as_it_was(let_in, &["Id", "User", "Part", "From", "To"]);
    if let Some(id) = fields.first_mut().filter(|(name, _)| *name == "Id") {
        id.0 = "LetIn";
    }
    fields
}

/// `of` with every record in one of its lists as `each` gives it, and without those it gives nothing for.
/// Anything else in the list stays, and a list that isn't there isn't written.
fn with_each(of: &Value, name: &str, each: impl Fn(&Value) -> Option<Value>) -> Value {
    let Some(items) = of.get_ref(name).as_array() else {
        return of.clone();
    };
    let items = items.iter().filter_map(|item| match item {
        Value::Object(_) => each(item),
        _ => Some(item.clone()),
    });
    of.with(name, list(items.collect()))
}

/// `of` with the records in one of its lists that have this id changed.
fn with_changed(of: &Value, name: &str, id: &Value, change: impl Fn(&Value) -> Value) -> Value {
    with_each(of, name, |entry| {
        Some(if entry.get_ref("Id").same(id) {
            change(entry)
        } else {
            entry.clone()
        })
    })
}

/// `of` without the records in one of its lists that `goes` names.
fn without(of: &Value, name: &str, goes: impl Fn(&Value) -> bool) -> Value {
    with_each(of, name, |entry| (!goes(entry)).then(|| entry.clone()))
}

/// Someone whose name was taken out is known by it again, by every sign-in of theirs: they are let in once
/// more.
fn with_name_back(center: &Value, person: &str) -> Value {
    with_each(center, "users", |user| {
        let is_theirs = user.get_ref("Person").is(person);
        let kept = user
            .as_object()?
            .entries()
            .filter(|(name, _)| !(is_theirs && *name == "Erased"));
        Some(record(kept.map(|(name, v)| (name, v.clone())).collect()))
    })
}

/// `of` with one more in one of its lists, last. A list that isn't there, or isn't one, starts empty.
fn with_added(of: &Value, name: &str, entry: Value) -> Value {
    let mut items = of.get_ref(name).as_array().unwrap_or_default().to_vec();
    items.push(entry);
    of.with(name, list(items))
}

/// A center without any holder entry or let-in of these sign-ins, on any position, counting or not, and
/// without the requests `closes` names; and all that went, as the access record keeps it.
fn take_away(
    center: &Value,
    sign_ins: &[&str],
    closes: impl Fn(&Value) -> bool,
) -> (Value, Vec<(&'static str, Value)>) {
    let is_theirs = |held: &Value| is_on(sign_ins, held.get_ref("User"));
    let holders = entries(center, "positions").flat_map(|position| {
        entries(position, "Holders")
            .filter(|holder| is_theirs(holder))
            .map(|holder| {
                let mut fields = as_it_was(position, &["Id"]);
                if let Some(id) = fields.first_mut() {
                    id.0 = "Position";
                }
                fields.append(&mut as_it_was(holder, &["User", "From", "To"]));
                record(fields)
            })
    });
    let let_ins = entries(center, "letIns")
        .filter(|let_in| is_theirs(let_in))
        .map(|let_in| record(let_in_as_it_was(let_in)));
    let requests = entries(center, "requests")
        .filter(|request| closes(request))
        .map(|request| record(kept_of(request)));
    let went = [
        ("Holders", holders.collect::<Vec<_>>()),
        ("LetIns", let_ins.collect()),
        ("Requests", requests.collect()),
    ];
    let went = went.into_iter().filter(|(_, items)| !items.is_empty());
    let went = went.map(|(name, items)| (name, list(items))).collect();

    let center = with_each(center, "positions", |position| {
        Some(without(position, "Holders", is_theirs))
    });
    let center = without(&center, "letIns", is_theirs);
    (without(&center, "requests", closes), went)
}
