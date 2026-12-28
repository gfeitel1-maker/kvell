//! People and access (docs/engineering/access-door.md, which decides every answer; protocol ACCESS-54 to
//! ACCESS-70, planned), for a center moved over: one whose kept state holds `access`. Who may is always
//! kvell-access's `may` to say, and what a change does its `change`; here is what the door reads, saves,
//! answers and refuses around them. A door whose state holds no `access` never comes past `access` being
//! none, and works as it always has.

use kvell_access::names::holds_full_name;
use kvell_access::{Answer, change, may, name_super};
use kvell_rules::Value;
use kvell_rules::value::{list, record, text};

use crate::change::{NOTHING, RELOAD, answer_no, obj};
use crate::erase::{ERASED, same_name};
use crate::numbers::{NUMBER, number_text};
use crate::place::NONE;
use crate::{Door, Host, Step, refused};

const NOT_HERE: &str = "People and access isn't set up here.";
const NOT_IN_CHARGE: &str = "You can't change who has access. Please ask whoever is in charge.";
pub(crate) const IN_PEOPLE_AND_ACCESS: &str = "That's in People and access now.";
const NOT_TO_ERASE: &str = "Only a super admin can erase a person's details.";
/// A day for asking what no day changes.
const ANY_DAY: &str = "2026-01-01";
/// The lists whose entries have an `Id`.
const LISTS_WITH_IDS: [&str; 5] = ["parts", "users", "positions", "letIns", "requests"];

/// A request's fields as the access record keeps them: all but its `Id`.
const REQUEST_FIELDS: [&str; 10] = [
    "Want", "Part", "Position", "Under", "User", "SameAs", "From", "To", "AskedBy", "AskedAt",
];

/// What is said for each reason nothing was saved.
fn words(why: &str) -> &'static str {
    match why {
        "notAUser" => NONE,
        "notAllowed" => "You can't make that change.",
        "gone" => "That isn't there any more. Please reload the page.",
        "unknownPerson" => {
            "That person can't be given access. They need to sign in to Kvell once first."
        }
        "badDates" => "Please check the dates.",
        "already" => "They already have that, or someone has already asked for it.",
        "tooMany" => {
            "Too many requests are waiting already. Some have to be decided or withdrawn first."
        }
        "loop" => "A department can't go under itself.",
        "whichPerson" => {
            "Please say whether this is someone new or another sign-in of someone here."
        }
        "lastSuperAdmin" => {
            "Kvell needs at least one super admin. Make someone else a super admin first."
        }
        "namesSomeone" => "A title is what the position is called, not who holds it.",
        "aboutYou" => {
            "Some of this is about you, so another super admin has to say they have seen it. If the other super admins have left, remove them first."
        }
        "shown" => "Something changed since you opened this. Please look at it again.",
        "oneSuperAdmin" => "This leaves one super admin, who will decide alone.",
        _ => RELOAD, // unreadable
    }
}

/// "already", of a name to take out.
const NAME_IS_OUT: &str = "Their name was taken out already.";

/// { ok: false, kind, why, message }, for a change to access.
fn not_saved(kind: &str, why: &str) -> Value {
    not_saved_as(kind, why, words(why))
}

fn not_saved_as(kind: &str, why: &str, said: &str) -> Value {
    record(vec![
        ("ok", false.into()),
        ("kind", kind.into()),
        ("why", why.into()),
        ("message", format!("{said} {NOTHING}").into()),
    ])
}

/// How someone stands in the records, as stored.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Standing {
    /// A user who counts.
    User,
    Removed,
    /// Not in `users`.
    Absent,
    /// There, and not counting for another reason than being removed.
    Unclear,
}

impl<H: Host> Door<H> {
    // ---------- The question, asked by the door ----------

    /// Today, on the clock of the center's zone for access; missing when that can't be read, so every
    /// answer is a no.
    pub(crate) fn access_day(&self) -> Value {
        match self.access.as_ref().map(|a| a.get("zone")) {
            Some(Value::String(zone)) if !zone.is_empty() => self
                .host
                .local(self.time, &zone)
                .map_or(Value::Undefined, |local| local.date.into()),
            _ => Value::Undefined,
        }
    }

    /// The records as the question is given them: whoever is turned off as removed, but for the sign-ins
    /// of `named`, the user to be removed or have their name taken out, who are handed over as stored.
    pub(crate) fn handed(&self, access: &Value, named: Option<&Value>) -> Value {
        let users = access.get("users");
        let Some(users) = users.as_array().filter(|_| !self.left.is_empty()) else {
            return access.clone();
        };
        let person = named
            .and_then(|id| with_id(access, "users", id).next())
            .map(|user| user.get("Person"))
            .filter(is_id);
        let users = users.iter().map(|user| {
            let is_named = person
                .as_ref()
                .is_some_and(|p| user.get_ref("Person").same(p));
            if user.as_object().is_some() && self.has_left(user.get_ref("Id")) && !is_named {
                user.with("Removed", true.into())
            } else {
                user.clone()
            }
        });
        access.with("users", list(users.collect()))
    }

    /// Whether the question answers yes to `by` today; no in a center not moved over.
    fn may_now(&self, by: &Value, action: Vec<(&str, Value)>) -> bool {
        self.access.as_ref().is_some_and(|access| {
            may(
                &self.handed(access, None),
                by,
                &record(action),
                &self.access_day(),
            ) != Answer::No
        })
    }

    /// Whether `person` opens the location's part today.
    pub(crate) fn opens_part(&self, person: &Value, location: &Value) -> bool {
        self.may_now(
            person,
            vec![("do", "open".into()), ("part", location.clone())],
        )
    }

    /// HIST-25: who may erase a person's details.
    pub(crate) fn may_erase(&self, person: &Value) -> bool {
        match self.access {
            Some(_) => self.may_now(person, vec![("do", "erase".into())]),
            None => self.is_overseer(person),
        }
    }

    /// What `person` may see of People and access: "all" of it (a super admin), "one" when they are the
    /// only one there is and nothing waits there for them, what they may "ask" for, or "none".
    pub(crate) fn people_and_access(&self, person: &Value) -> &'static str {
        let Some(access) = &self.access else {
            return "none";
        };
        if self.may_now(person, vec![("do", "runAccess".into())]) {
            return if self.is_one_admin(access) {
                "one"
            } else {
                "all"
            };
        }
        let may_ask = entries(access, "parts")
            .any(|part| self.may_now(person, vec![("do", "ask".into()), ("part", part.get("Id"))]));
        if may_ask { "ask" } else { "none" }
    }

    /// One department, one person among the users, no request waiting, nothing done from the account to be
    /// seen, and nobody new who could sign in but those the move left out.
    fn is_one_admin(&self, access: &Value) -> bool {
        if self.centers().len() != 1
            || entries(access, "requests").next().is_some()
            || !to_see(access).is_empty()
        {
            return false;
        }
        let mut one: Option<&Value> = None;
        for user in entries(access, "users") {
            match standing(access, user.get_ref("Id")) {
                Standing::Removed => {}
                Standing::User => {
                    let person = user.get_ref("Person");
                    if one.is_some_and(|other| !other.same(person)) {
                        return false;
                    }
                    one = Some(person);
                }
                Standing::Absent | Standing::Unclear => return false,
            }
        }
        let is_new = |id: &Value| {
            standing(access, id) == Standing::Absent
                && !self.has_left(id)
                && !items(access, "leftOut").iter().any(|out| out.same(id))
        };
        one.is_some() && !self.users.entries().any(|(id, _)| is_new(&text(id)))
    }

    /// Whether `person` is a user who counts and isn't turned off.
    pub(crate) fn is_user(&self, person: &Value) -> bool {
        self.access
            .as_ref()
            .is_some_and(|access| counts(&self.handed(access, None), person))
    }

    /// In a center moved over, whether whoever asks isn't a user who counts: they aren't asked to set one up.
    pub(crate) fn is_no_user(&self) -> bool {
        self.access.is_some() && !self.is_user(&self.actor)
    }

    /// In a center moved over, whoever adds a location is a user who counts, on a day that can be read.
    pub(crate) fn may_add_location(&self) -> bool {
        self.access.is_none() || (self.is_user(&self.actor) && !self.access_day().is_undefined())
    }

    /// In a center moved over, whether the admin asking opens the location a record of `list` is at: the
    /// only one there is, whatever the record says.
    pub(crate) fn opens_record(&self, list: &str, r: &Value) -> bool {
        let at = match self.centers() {
            [only] => only.get("Id"),
            _ => self.location_of(list, r),
        };
        self.opens_location(&at)
    }

    pub(crate) fn opens_location(&self, location: &Value) -> bool {
        self.open().iter().any(|c| c.get("Id").same(location))
    }

    // ---------- A location added or removed ----------

    /// The next id the door would make that is no `Id` or `Person` in `access`, and its number.
    pub(crate) fn next_access_id(&self, access: &Value) -> (f64, Value) {
        let mut n = self.n;
        loop {
            n += 1.0;
            let id = text(&format!("new-{}", Value::Number(n).to_text()));
            let is_held = LISTS_WITH_IDS.iter().any(|name| {
                entries(access, name)
                    .any(|e| e.get_ref("Id").same(&id) || e.get_ref("Person").same(&id))
            }) || self.is_key_of_joined(&id);
            if !is_held {
                return (n, id);
            }
        }
    }

    pub(crate) fn take_access_id(&mut self, access: &Value) -> Value {
        let (n, id) = self.next_access_id(access);
        self.n = n;
        id
    }

    /// A location added is a part under nothing, open to whoever added it.
    pub(crate) fn part_added(&mut self, location: &Value) -> Step<()> {
        let Some(access) = self.access.clone() else {
            return Ok(());
        };
        lists_are_lists(&access)?;
        if with_id(&access, "parts", location).next().is_some() {
            return unreadable();
        }
        let let_in = self.take_access_id(&access);
        let by = self.actor.clone();
        let part = record(vec![("Id", location.clone()), ("Under", Value::Null)]);
        let open_to_them = record(vec![
            ("Id", let_in.clone()),
            ("User", by.clone()),
            ("Part", location.clone()),
            ("From", self.access_day()),
            ("To", Value::Null),
        ]);
        let entry = record(vec![
            ("At", self.now().map_err(crate::Stop::Fault)?.into()),
            ("By", by),
            ("What", "addedPart".into()),
            ("Part", location.clone()),
            ("LetIn", let_in),
        ]);
        let access = with_added(&access, "parts", part);
        let access = with_added(&access, "letIns", open_to_them);
        self.access = Some(with_added(&access, "record", entry));
        Ok(())
    }

    /// ACCESS-48: a location removed takes its part, and everything that was for it.
    pub(crate) fn part_removed(&mut self, location: &Value, name: Value) -> Step<()> {
        let Some(access) = self.access.clone() else {
            return Ok(());
        };
        lists_are_lists(&access)?;
        if entries(&access, "parts").any(|part| part.get_ref("Under").same(location)) {
            return refused(format!(
                "Another department is under this one. Move it first. {NOTHING}"
            ));
        }
        let is_its = |of: &Value| of.get_ref("Part").same(location);
        let positions: Vec<&Value> = entries(&access, "positions")
            .filter(|p| is_its(p))
            .collect();
        let closes = |request: &Value| {
            let position = request.get_ref("Position");
            is_its(request)
                || request.get_ref("Under").same(location)
                || (is_id(position) && positions.iter().any(|p| p.get_ref("Id").same(position)))
        };
        let titles = positions
            .iter()
            .map(|p| as_it_was(p, "Position", &["Id", "Title"]));
        let holders = positions.iter().flat_map(|p| {
            entries(p, "Holders").map(|holder| {
                let mut held = as_it_was(p, "Position", &["Id"]);
                held.append(&mut as_it_was(holder, "", &["User", "From", "To"]));
                held
            })
        });
        let let_ins = entries(&access, "letIns")
            .filter(|l| is_its(l))
            .map(|l| as_it_was(l, "LetIn", &["Id", "User", "Part", "From", "To"]));
        let requests = entries(&access, "requests").filter(|r| closes(r)).map(|r| {
            let mut fields = as_it_was(r, "", &REQUEST_FIELDS);
            fields.retain(|(_, value)| !value.is_null());
            fields
        });
        let went: [(&str, Vec<Value>); 4] = [
            ("Positions", titles.map(record).collect()),
            ("Holders", holders.map(record).collect()),
            ("LetIns", let_ins.map(record).collect()),
            ("Requests", requests.map(record).collect()),
        ];
        let mut entry = vec![
            ("At", self.now().map_err(crate::Stop::Fault)?.into()),
            ("By", self.actor.clone()),
            ("What", "removedPart".into()),
            ("Part", location.clone()),
            ("Name", name.or_else(Value::Null)),
        ];
        entry.extend(
            went.into_iter()
                .filter(|(_, items)| !items.is_empty())
                .map(|(name, items)| (name, list(items))),
        );
        let after = without(&access, "parts", |part| part.get_ref("Id").same(location));
        let after = without(&after, "positions", is_its);
        let after = without(&after, "letIns", is_its);
        let after = without(&after, "requests", closes);
        self.access = Some(with_added(&after, "record", record(entry)));
        Ok(())
    }

    // ---------- The calls ----------

    /// Who has access and what is asked for, as far as whoever asks may see it. Nothing is saved.
    pub fn access_page(&mut self, by: Option<&Value>) -> Result<Value, String> {
        let by = self.asking(by)?;
        let Some(access) = self.access.clone() else {
            return Ok(answer_no("refused", NOT_HERE));
        };
        self.tick(0.0);
        if !self.is_user(&by) {
            return Ok(answer_no("refused", NONE));
        }
        let mut page = vec![
            ("ok", true.into()),
            ("me", by.clone()),
            ("day", self.access_day()),
            ("zone", access.get("zone")),
        ];
        if self.may_now(&by, vec![("do", "runAccess".into())]) {
            let at = self.now()?;
            let parts = items(&access, "parts").iter().map(|p| self.named(p));
            let requests = items(&access, "requests").iter().map(|request| {
                if request.as_object().is_none() {
                    return request.clone();
                }
                request
                    .with("may", self.may_approve(&access, &by, request, &at).into())
                    .with("shows", self.shows(&access, request))
            });
            let made_alone = items(&access, "record")
                .iter()
                .enumerate()
                .filter(|(_, e)| {
                    e.get_ref("What").is("approved")
                        && e.get_ref("Want").is("super")
                        && matches!(e.get_ref("Alone"), Value::Bool(true))
                });
            let as_stored = |name| list(items(&access, name).to_vec());
            page.extend([
                ("parts", list(parts.collect())),
                ("users", as_stored("users")),
                ("positions", as_stored("positions")),
                ("letIns", as_stored("letIns")),
                ("requests", list(requests.collect())),
                ("record", as_stored("record")),
                ("people", self.people(&access)),
                (
                    "pointOut",
                    list(made_alone.map(|(i, _)| Value::Number(i as f64)).collect()),
                ),
                ("toSee", list(to_see(&access))),
            ]);
        } else {
            let may_ask = |part: &Value| {
                self.may_now(&by, vec![("do", "ask".into()), ("part", part.clone())])
            };
            let parts: Vec<&Value> = entries(&access, "parts")
                .filter(|part| may_ask(part.get_ref("Id")))
                .collect();
            if parts.is_empty() {
                return Ok(answer_no("refused", NOT_IN_CHARGE));
            }
            let is_shown = |id: &Value| parts.iter().any(|part| part.get_ref("Id").same(id));
            let shown = parts.iter().map(|part| {
                let mut shown = self.named(part).as_object().cloned().unwrap_or_default();
                shown.remove("Under");
                // A part above it that they may not ask for isn't said to be there.
                if is_shown(part.get_ref("Under")) {
                    shown.set("Under", part.get("Under"));
                }
                obj(shown)
            });
            let positions = entries(&access, "positions").filter(|p| is_shown(p.get_ref("Part")));
            let requests = entries(&access, "requests").filter(|request| {
                request.get_ref("AskedBy").same(&by)
                    && parts_of(&access, request).iter().all(is_shown)
            });
            page.extend([
                ("parts", list(shown.collect())),
                ("positions", list(positions.cloned().collect())),
                ("requests", list(requests.cloned().collect())),
                ("openers", self.openers(&access, &parts)),
                ("people", self.people(&access)),
            ]);
        }
        Ok(record(page))
    }

    /// For a super admin alone, who may have to erase someone in a department they don't open: whether
    /// anyone at all has this whole name (as an erasure compares the typed one), and, when just one has, or
    /// just one with this ID `number`, their id and name. Nothing else is ever told, so it is no way to see
    /// who works there.
    pub fn find_to_erase(
        &mut self,
        name: &Value,
        number: &Value,
        by: Option<&Value>,
    ) -> Result<Value, String> {
        let by = self.asking(by)?;
        if self.access.is_none() {
            return Ok(answer_no("refused", NOT_HERE));
        }
        self.tick(0.0);
        if !self.is_user(&by) {
            return Ok(answer_no("refused", NONE));
        }
        if !self.may_erase(&by) {
            return Ok(answer_no("refused", NOT_TO_ERASE));
        }
        let is_name = name.is_string() && !same_name(name, &text(""));
        let named: Vec<Value> = self
            .kept
            .records
            .get("teachers")
            .iter()
            .filter(|t| {
                is_name && !t.get_ref(ERASED).truthy() && same_name(t.get_ref("Name"), name)
            })
            .cloned()
            .collect();
        let named = self.as_by(by, |door| door.each_once(named));
        let given = number.as_str().map(|n| number_text(&text(n)));
        let given = given.filter(|n| !n.is_empty()).map(|n| n.to_lowercase());
        let is_theirs = |t: &&Value| {
            given
                .as_ref()
                .is_none_or(|n| number_text(t.get_ref(NUMBER)).to_lowercase() == *n)
        };
        let found: Vec<&Value> = named.iter().filter(is_theirs).collect();
        let says = match found[..] {
            [_] => "one",
            [] if named.is_empty() => "none",
            [] => "otherNumber",
            _ => "several",
        };
        let mut answer = vec![
            ("ok", true.into()),
            ("now", self.now()?.into()),
            ("found", says.into()),
        ];
        if let [person] = found[..] {
            answer.push(("id", person.get("Id")));
            answer.push(("name", person.get_ref("Name").to_text().into()));
        }
        Ok(record(answer))
    }

    /// Whether someone removed has this name, and it isn't taken out yet.
    pub(crate) fn is_name_of_someone_removed(&self, name: &Value) -> bool {
        self.access.as_ref().is_some_and(|access| {
            let people = self.people(access);
            let people = people.as_array().unwrap_or_default();
            people.iter().any(|p| {
                p.get_ref("standing").is("removed")
                    && !p.get_ref("erased").truthy()
                    && p.get_ref("name").truthy()
                    && same_name(p.get_ref("name"), name)
            })
        })
    }

    /// One change to who has access, answered as docs/engineering/access-door.md says.
    pub fn change_access(&mut self, asked: &Value, by: Option<&Value>) -> Result<Value, String> {
        let by = self.asking(by)?;
        let Some(access) = self.access.clone() else {
            return Ok(answer_no("refused", NOT_HERE));
        };
        self.tick(1000.0);
        let id = self.take_access_id(&access);
        if self.has_left(&by) {
            return Ok(not_saved("refused", "notAUser"));
        }
        if has_broken_text(asked) {
            return Ok(not_saved("refused", "unreadable"));
        }
        let does = asked.get_ref("do");
        let takes_name_out = does.is("eraseName");
        let named = (takes_name_out || does.is("remove")).then(|| asked.get("user"));
        let handed = self.handed(&access, named.as_ref());
        let mut now = self.moment(&id, &self.now()?);
        if does.is("addPosition") {
            let names_someone = self.names_someone(&access, asked.get_ref("title"));
            now = now.with("titleNames", names_someone.into());
        }
        if does.is("seen") {
            let about_them = is_to_see_about(&access, &by);
            now = now
                .with("toSee", to_see(&access).pop().unwrap_or(Value::Null))
                .with("aboutYou", about_them.into());
        }
        let answer = change(&handed, &by, asked, &now);
        if !answer.get_ref("ok").truthy() {
            if takes_name_out && answer.get_ref("why").is("already") {
                return Ok(not_saved_as("refused", "already", NAME_IS_OUT));
            }
            return Ok(not_saved("refused", &answer.get_ref("why").to_text()));
        }
        let says_yes =
            asked.get_ref("do").is("decide") && matches!(asked.get_ref("yes"), Value::Bool(true));
        if says_yes {
            let shown = with_id(&access, "requests", asked.get_ref("request"))
                .next()
                .map_or(Value::Undefined, |request| self.shows(&access, request));
            if !equal(asked.get_ref("shows"), &shown) {
                return Ok(not_saved("changed", "shown"));
            }
        }
        if let Some(warn) = answer.get_ref("warn").as_str()
            && !matches!(asked.get_ref("sure"), Value::Bool(true))
        {
            return Ok(not_saved("warn", warn));
        }
        let after = removed_as_stored(answer.get_ref("center"), &handed, &access);
        let is_kept = ["requests", "letIns", "positions"]
            .iter()
            .any(|name| with_id(&after, name, &id).next().is_some());
        if takes_name_out {
            for id in sign_ins_with(&after, asked.get_ref("user")) {
                self.users.remove(&id);
                self.emails.remove(&id);
            }
        }
        self.access = Some(after);
        Ok(record(vec![
            ("ok", true.into()),
            ("alone", answer.get("alone")),
            ("id", if is_kept { id } else { Value::Null }),
        ]))
    }

    // ---------- The way back in (docs/engineering/access-move.md) ----------

    /// `user` is a super admin, named from the account and by nobody Kvell can tell. For cloudflare/wayBack.ts
    /// alone, which settles that it may be.
    pub fn name_super_admin(&mut self, user: &Value) -> Result<Value, String> {
        let Some(access) = self.access.clone() else {
            return Ok(no("notMoved"));
        };
        self.tick(1000.0);
        let now = record(vec![
            ("at", self.now()?.into()),
            ("id", self.take_access_id(&access)),
            ("account", "cloudflare".into()),
        ]);
        let done = name_super(&access, user, &now);
        if !done.get_ref("ok").truthy() {
            return Ok(done);
        }
        self.access = Some(done.get("center"));
        Ok(record(vec![("ok", true.into())]))
    }

    /// Kept in the access record, for every super admin to see: someone tried that from the account, and it
    /// came to nothing.
    pub fn tried_to_name(&mut self) -> Result<Value, String> {
        let Some(access) = self.access.clone() else {
            return Ok(no("notMoved"));
        };
        let held = access.get_ref("record");
        if access.as_object().is_none() || !(held.is_nullish() || held.as_array().is_some()) {
            return Ok(no("unreadable"));
        }
        self.tick(1000.0);
        let entry = record(vec![
            ("At", self.now()?.into()),
            ("What", "triedToName".into()),
            ("Account", "cloudflare".into()),
        ]);
        self.access = Some(with_added(&access, "record", entry));
        Ok(record(vec![("ok", true.into())]))
    }

    /// Whether a title holds the full name of anyone on the page.
    fn names_someone(&self, access: &Value, title: &Value) -> bool {
        let Some(title) = title.as_str() else {
            return false;
        };
        let people = self.people(access);
        let people = people.as_array().unwrap_or_default();
        people
            .iter()
            .any(|person| holds_full_name(title, &number_text(person.get_ref("name"))))
    }

    /// The moment a change is made, as `change` takes it.
    fn moment(&self, id: &Value, at: &str) -> Value {
        let known = self
            .users
            .entries()
            .filter(|(id, _)| !self.has_left(&text(id)))
            .map(|(id, name)| record(vec![("Id", id.into()), ("Name", name.clone())]));
        record(vec![
            ("day", self.access_day()),
            ("at", at.into()),
            ("id", id.clone()),
            ("known", list(known.collect())),
        ])
    }

    /// What `by` deciding yes on a request, saying back who it says they are, would be now.
    fn may_approve(&self, access: &Value, by: &Value, request: &Value, at: &str) -> &'static str {
        let yes = record(vec![
            ("do", "decide".into()),
            ("request", request.get("Id")),
            ("yes", true.into()),
            ("sameAs", request.get("SameAs").or_else(Value::Null)),
        ]);
        let now = self.moment(&self.next_access_id(access).1, at);
        let answer = change(&self.handed(access, None), by, &yes, &now);
        if !answer.get_ref("ok").truthy() {
            Answer::No.text()
        } else if answer.get_ref("alone").truthy() {
            Answer::Alone.text()
        } else {
            Answer::Yes.text()
        }
    }

    /// What whoever decides on a request is shown, from the records alone, as stored.
    fn shows(&self, access: &Value, request: &Value) -> Value {
        let is_place = request.get_ref("Want").is("place");
        let part = match request.get_ref("Want").as_str() {
            Some("super") => Value::Undefined,
            _ => parts_of(access, request)
                .first()
                .cloned()
                .unwrap_or_default(),
        };
        let opens = entries(access, "parts")
            .map(|p| p.get("Id"))
            .filter(|id| is_under(access, id, &part));
        let user = request.get("User");
        let to = if is_place {
            let under = request.get_ref("Under");
            let day = self.access_day();
            let is_new_above = |held_at: &Value| {
                is_under(access, under, held_at) && !is_under(access, &part, held_at)
            };
            let held: Vec<&Value> = entries(access, "positions")
                .filter(|p| is_new_above(p.get_ref("Part")))
                .flat_map(|p| entries(p, "Holders"))
                .chain(entries(access, "letIns").filter(|l| is_new_above(l.get_ref("Part"))))
                .filter(|held| has_not_ended(held.get_ref("To"), &day))
                .collect();
            entries(access, "users")
                .map(|user| user.get("Id"))
                .filter(|id| counts(access, id) && held.iter().any(|h| h.get_ref("User").same(id)))
                .collect()
        } else if user.is_nullish() {
            vec![]
        } else {
            vec![user.clone()]
        };
        let same_as = request.get("SameAs").or_else(Value::Null);
        let standing = if is_place || !is_id(&user) {
            Standing::Unclear
        } else {
            standing(access, &user)
        };
        let who = match standing {
            Standing::User => Some("user"),
            Standing::Removed => Some("removed"),
            Standing::Absent if same_as.is_null() => Some("new"),
            Standing::Absent => Some("sameAs"),
            Standing::Unclear => None,
        };
        let removed_at = match who {
            Some("removed") => last_removed_at(access, &user),
            Some("sameAs") => last_removed_at(access, &same_as),
            _ => Value::Null,
        };
        let users = (who == Some("new")).then(|| items(access, "users").len() as f64);
        record(vec![
            ("opens", list(opens.collect())),
            ("to", list(to)),
            ("who", who.into()),
            ("person", same_as),
            ("removedAt", removed_at),
            ("users", users.into()),
        ])
    }

    /// Who opens each of these parts today, each once, and which way: in charge of it, by a position above
    /// it, or let in by hand, the first that is so. The question's to say each time, asked of the records
    /// whole, then without the let-ins, and then with every part apart.
    pub(crate) fn openers(&self, access: &Value, parts: &[&Value]) -> Value {
        let day = self.access_day();
        let handed = self.handed(access, None);
        let held = handed.with("letIns", list(vec![]));
        let alone = entries(&handed, "parts").map(|part| part.with("Under", Value::Null));
        let apart = held.with("parts", list(alone.collect()));
        let openers = parts.iter().map(|part| {
            let part = part.get("Id");
            let open = record(vec![("do", "open".into()), ("part", part.clone())]);
            let opens = |center: &Value, id: &Value| may(center, id, &open, &day) == Answer::Yes;
            let all: Vec<(Value, &str)> = entries(&handed, "users")
                .map(|user| user.get("Id"))
                .filter(|id| opens(&handed, id))
                .map(|id| {
                    let how = if opens(&apart, &id) {
                        "inCharge"
                    } else if opens(&held, &id) {
                        "above"
                    } else {
                        "letIn"
                    };
                    (id, how)
                })
                .collect();
            let people = ["inCharge", "above", "letIn"].iter().flat_map(|way| {
                all.iter()
                    .filter(move |(_, how)| how == way)
                    .map(|(id, how)| record(vec![("id", id.clone()), ("how", (*how).into())]))
            });
            record(vec![("part", part), ("people", list(people.collect()))])
        });
        list(openers.collect())
    }

    /// A part with its name: its location's, or its own.
    fn named(&self, part: &Value) -> Value {
        if part.as_object().is_none() {
            return part.clone();
        }
        let name = match self.find("centers", part.get_ref("Id")) {
            Some(location) => location.get("Name"),
            None => part.get("Name"),
        };
        part.with("Name", name.or_else(Value::Null))
    }

    /// Everyone the door or the records know, each once, and how they stand.
    fn people(&self, access: &Value) -> Value {
        let mut ids: Vec<Value> = self.users.entries().map(|(id, _)| text(id)).collect();
        for user in entries(access, "users") {
            let id = user.get("Id");
            if is_id(&id) && !ids.iter().any(|held| held.same(&id)) {
                ids.push(id);
            }
        }
        // Someone whose name was taken out is named only once they can sign in again; until then nothing
        // tells them from another but the day they were removed.
        let is_erased = |id: &Value| {
            standing(access, id) == Standing::Removed
                && with_id(access, "users", id)
                    .any(|user| matches!(user.get_ref("Erased"), Value::Bool(true)))
        };
        let name_of = |id: &Value| {
            if self.has_left(id) && is_erased(id) {
                return Value::Null;
            }
            let name = id.as_str().and_then(|id| self.users.get(id)).cloned();
            name.unwrap_or_default().or_else(Value::Null)
        };
        let names: Vec<Value> = ids.iter().map(name_of).collect();
        let person = |(id, name): (Value, &Value)| {
            let standing = match standing(access, &id) {
                Standing::Removed => "removed",
                Standing::Unclear => "unclear",
                _ if self.has_left(&id) => "off",
                Standing::Absent => "new",
                Standing::User => "user",
            };
            // Two of one name are told apart by the email each signs in with; nobody else's is given.
            let is_shared =
                !name.is_nullish() && names.iter().filter(|other| other.same(name)).count() > 1;
            let email = id.as_str().and_then(|id| self.emails.get(id)).cloned();
            let erased = is_erased(&id).then(|| last_removed_at(access, &id));
            let mut entry = vec![
                ("id", id),
                ("name", name.clone()),
                ("standing", standing.into()),
            ];
            if let Some(removed_at) = erased {
                entry.push(("erased", true.into()));
                entry.push(("removedAt", removed_at));
            }
            if let Some(email) = email.filter(|email| is_shared && email.truthy()) {
                entry.push(("email", email));
            }
            record(entry)
        };
        list(ids.into_iter().zip(&names).map(person).collect())
    }
}

/// { ok: false, why }, for whoever stands between the door and a person.
fn no(why: &str) -> Value {
    record(vec![("ok", false.into()), ("why", why.into())])
}

fn unreadable<T>() -> Step<T> {
    refused(format!("{RELOAD} {NOTHING}"))
}

/// Refused when a list in `access` is given and isn't one.
fn lists_are_lists(access: &Value) -> Step<()> {
    let is_wrong = |name: &&str| {
        let held = access.get_ref(name);
        !held.is_nullish() && held.as_array().is_none()
    };
    if LISTS_WITH_IDS.iter().chain(&["record"]).any(is_wrong) {
        return unreadable();
    }
    Ok(())
}

// ---------- The records, read ----------

pub(crate) fn is_id(id: &Value) -> bool {
    id.as_str().is_some_and(|id| !id.is_empty())
}

/// What a list holds; nothing when it is missing or isn't one.
pub(crate) fn items<'a>(of: &'a Value, name: &str) -> &'a [Value] {
    of.get_ref(name).as_array().unwrap_or_default()
}

/// The records in a list.
pub(crate) fn entries<'a>(of: &'a Value, name: &str) -> impl Iterator<Item = &'a Value> {
    items(of, name).iter().filter(|e| e.as_object().is_some())
}

pub(crate) fn with_id<'a>(
    of: &'a Value,
    name: &str,
    id: &'a Value,
) -> impl Iterator<Item = &'a Value> {
    entries(of, name).filter(move |e| is_id(id) && e.get_ref("Id").same(id))
}

/// Asks the question of a center where `who`, and nobody else, is let in to the part `at` from `day`: how
/// the door learns, by the question's own reading, whether a user counts, a part is on another's chain, or
/// a time has ended.
fn would_open(
    users: Value,
    who: &Value,
    parts: Value,
    at: &Value,
    part: &Value,
    to: &Value,
    day: &Value,
) -> bool {
    let let_in = record(vec![
        ("User", who.clone()),
        ("Part", at.clone()),
        ("From", day.clone()),
        ("To", to.clone()),
    ]);
    let center = record(vec![
        ("parts", parts),
        ("users", users),
        ("letIns", list(vec![let_in])),
    ]);
    let open = record(vec![("do", "open".into()), ("part", part.clone())]);
    may(&center, who, &open, day) == Answer::Yes
}

fn one_part() -> Value {
    list(vec![record(vec![("Id", "part".into())])])
}

fn one_user() -> Value {
    list(vec![record(vec![
        ("Id", "user".into()),
        ("Person", "person".into()),
    ])])
}

/// Whether someone is a user who counts.
pub(crate) fn counts(access: &Value, id: &Value) -> bool {
    let part = "part".into();
    would_open(
        access.get("users"),
        id,
        one_part(),
        &part,
        &part,
        &Value::Null,
        &ANY_DAY.into(),
    )
}

/// Whether `above` is on the chain of `part`, which isn't broken.
pub(crate) fn is_under(access: &Value, part: &Value, above: &Value) -> bool {
    would_open(
        one_user(),
        &"user".into(),
        access.get("parts"),
        above,
        part,
        &Value::Null,
        &ANY_DAY.into(),
    )
}

/// Whether a time that ends at `to` hasn't ended by `day`.
fn has_not_ended(to: &Value, day: &Value) -> bool {
    let part = "part".into();
    would_open(
        one_user(),
        &"user".into(),
        one_part(),
        &part,
        &part,
        to,
        day,
    )
}

pub(crate) fn standing(access: &Value, id: &Value) -> Standing {
    let mut held = with_id(access, "users", id);
    match (held.next(), held.next()) {
        (None, _) => Standing::Absent,
        (Some(user), None)
            if matches!(user.get_ref("Removed"), Value::Bool(true))
                && is_id(user.get_ref("Person")) =>
        {
            Standing::Removed
        }
        _ if counts(access, id) => Standing::User,
        _ => Standing::Unclear,
    }
}

/// The ids of every sign-in of whoever this user is.
fn sign_ins_with(access: &Value, id: &Value) -> Vec<String> {
    let person = with_id(access, "users", id)
        .next()
        .map(|user| user.get("Person"))
        .unwrap_or_default();
    entries(access, "users")
        .filter(|user| user.get_ref("Person").same(&person))
        .filter_map(|user| user.get_ref("Id").as_str().map(String::from))
        .collect()
}

/// When someone removed was, by whichever of their sign-ins; null for anyone else.
fn last_removed_at(access: &Value, id: &Value) -> Value {
    if standing(access, id) != Standing::Removed {
        return Value::Null;
    }
    let person = with_id(access, "users", id)
        .next()
        .map(|user| user.get("Person"))
        .unwrap_or_default();
    let is_theirs = |sign_in: &Value| {
        with_id(access, "users", sign_in).any(|user| user.get_ref("Person").same(&person))
    };
    entries(access, "record")
        .filter(|e| e.get_ref("What").is("removed") && is_theirs(e.get_ref("User")))
        .last()
        .map_or(Value::Null, |e| e.get("At").or_else(Value::Null))
}

/// The places in the access record of what someone who runs the account did there and no super admin has said
/// they have seen: all of it since one last did.
fn to_see(access: &Value) -> Vec<Value> {
    waiting_to_be_seen(items(access, "record"))
        .map(|(i, _)| Value::Number(i as f64))
        .collect()
}

fn waiting_to_be_seen(record: &[Value]) -> impl Iterator<Item = (usize, &Value)> {
    let seen = record.iter().rposition(|e| e.get_ref("What").is("seen"));
    let after = seen.map_or(0, |i| i + 1);
    record.iter().enumerate().skip(after).filter(|(_, e)| {
        let what = e.get_ref("What");
        what.is("putBack")
            || what.is("triedToName")
            || (what.is("named") && matches!(e.get_ref("WayBack"), Value::Bool(true)))
    })
}

/// Whether any of what waits to be seen named this super admin or was done by them, by any sign-in of
/// theirs, while there is another whom none of it is about: they may not put away the word of it themselves.
/// When every super admin is one it is about, any of them may, or nobody ever could. Asked of the records as
/// they are stored, so one whose sign-in is turned off for now is still another.
fn is_to_see_about(access: &Value, by: &Value) -> bool {
    let named: Vec<&Value> = waiting_to_be_seen(items(access, "record"))
        .flat_map(|(_, e)| [e.get_ref("User"), e.get_ref("By")])
        .collect();
    let about: Vec<&Value> = entries(access, "users")
        .filter(|user| {
            let id = user.get_ref("Id");
            is_id(id) && named.iter().any(|named| named.same(id))
        })
        .map(|user| user.get_ref("Person"))
        .collect();
    let is_about = |user: &Value| about.iter().any(|p| p.same(user.get_ref("Person")));
    let runs_access = record(vec![("do", "runAccess".into())]);
    let mut supers = entries(access, "users").filter(|user| {
        may(access, user.get_ref("Id"), &runs_access, &ANY_DAY.into()) == Answer::Yes
    });
    let is_about_them = with_id(access, "users", by).any(is_about)
        && may(access, by, &runs_access, &ANY_DAY.into()) == Answer::Yes;
    is_about_them && supers.any(|user| !is_about(user))
}

/// The parts a request is for: the first is the one it would open.
fn parts_of(access: &Value, request: &Value) -> Vec<Value> {
    match request.get_ref("Want").as_str() {
        Some("hold") => {
            let mut held = with_id(access, "positions", request.get_ref("Position"));
            match (held.next(), held.next()) {
                (Some(position), None) => vec![position.get("Part")],
                _ => vec![Value::Undefined],
            }
        }
        Some("super") => vec![],
        Some("place") => vec![request.get("Part"), request.get("Under")],
        _ => vec![request.get("Part")],
    }
}

/// Whether any text in `v` holds what JavaScript's half a character is read as.
fn has_broken_text(v: &Value) -> bool {
    match v {
        Value::String(s) => s.contains('\u{fffd}'),
        Value::Array(items) => items.iter().any(has_broken_text),
        Value::Object(o) => o
            .entries()
            .any(|(name, x)| name.contains('\u{fffd}') || has_broken_text(x)),
        _ => false,
    }
}

/// The same value: a record's fields in any order, a list's items in theirs. A missing field isn't null.
pub(crate) fn equal(a: &Value, b: &Value) -> bool {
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

// ---------- The records after a change ----------

/// `after` with `Removed` as stored for each user handed over as removed only for being turned off. A
/// change keeps every user in their place, and adds new ones last.
fn removed_as_stored(after: &Value, handed: &Value, stored: &Value) -> Value {
    let (was, given) = (items(stored, "users"), items(handed, "users"));
    if !was.iter().zip(given).any(|(was, given)| !was.same(given)) {
        return after.clone();
    }
    let users = items(after, "users").iter().enumerate().map(|(i, user)| {
        match (was.get(i), given.get(i)) {
            (Some(was), Some(given)) if !was.same(given) => {
                let mut user = user.as_object().cloned().unwrap_or_default();
                match was.get("Removed") {
                    Value::Undefined => user.remove("Removed"),
                    removed => user.set("Removed", removed),
                }
                obj(user)
            }
            _ => user.clone(),
        }
    });
    after.with("users", list(users.collect()))
}

/// Fields of a record as they were, its `Id` as the access record calls it: one it never had is left out,
/// and a null stays.
fn as_it_was(of: &Value, id: &'static str, names: &[&'static str]) -> Vec<(&'static str, Value)> {
    names
        .iter()
        .map(|name| (if *name == "Id" { id } else { *name }, of.get(name)))
        .filter(|(_, value)| !value.is_undefined())
        .collect()
}

/// `of` with one more in one of its lists, last; a list that isn't there starts empty.
fn with_added(of: &Value, name: &str, entry: Value) -> Value {
    let mut all = items(of, name).to_vec();
    all.push(entry);
    of.with(name, list(all))
}

/// `of` without the records in one of its lists that `goes` names; a list that isn't there isn't written.
fn without(of: &Value, name: &str, goes: impl Fn(&Value) -> bool) -> Value {
    if of.get_ref(name).as_array().is_none() {
        return of.clone();
    }
    let stay = items(of, name)
        .iter()
        .filter(|e| e.as_object().is_none() || !goes(e));
    of.with(name, list(stay.cloned().collect()))
}
