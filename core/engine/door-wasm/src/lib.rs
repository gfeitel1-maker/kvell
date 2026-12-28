//! Kvell's record keeper (kvell-door) built as WebAssembly: the adapter between the keeper and the
//! JavaScript that runs it (step 4's C, wiki/product/step4-plan.md).
//!
//! Plain exports, no generated glue: the JavaScript side is core/door/rustDoor.ts, which is the only
//! thing that knows these names. One instance keeps one door (a center, all its locations).
//!
//! How values cross: as plain JSON text both ways, so a record keeps every field it has, as
//! core/door/kept.ts writes it down (a missing field is left out).
//! - `door_open(records, options)` makes the door, as `memoryDoor(records, options)` does (`options`
//!   without `clock`, which is asked through `env.kvell_clock`): 0 when made, 1 with what it said when not.
//! - `door_call(name, args)` is one call to it, `args` an object of the call's arguments by name (a
//!   missing `by` is the door's own admin): 0 with the answer's JSON, 1 with what it threw (plain text),
//!   2 when the text couldn't be read or there is no door. A call the keeper doesn't take yet is thrown
//!   in its own words ("Kvell's record keeper in Rust can't do this yet: …"), never done half way.
//! - The text is read at `kvell_result_ptr()` for `kvell_result_len()` bytes, until the next call.
//! - `kvell_alloc` and `kvell_free` give the JavaScript room to write its text into.
//!
//! What the keeper asks of the place it runs (`kvell_door::Host`), the JavaScript answers:
//! - `env.kvell_clock()`: the real clock (ms since 1970), or NaN for a door whose time moves only with
//!   its changes;
//! - `env.kvell_local(at, zone, out, room)`: `at` on the clock of the time zone named, written at `out`
//!   as "date\ntime\nday" ("2026-12-08\n9:12 AM\nTue, Dec 8"); its length, or -1 for a zone it doesn't
//!   know, or one that doesn't fit;
//! - `env.kvell_compare_names` and `env.kvell_compare_text`: the order names and text are put in (R35);
//! - `env.kvell_deliver(message, teacher)` (MSG-12): how the send under way delivers one message, both
//!   as JSON: the length of its answer ({ status, result } as JSON), which `env.kvell_deliver_take(out)`
//!   then writes at `out`; -1 to send it Kvell's own way; -2 when the place's way threw, which the
//!   JavaScript keeps and throws once the call is over (the keeper stops the send there). Asked only when
//!   the send was given a way.
//!
//! No import throws into the keeper: each catches what it throws and answers as if nothing were there,
//! and the JavaScript, seeing that, asks `door_back()` to put the door back as it was before the call,
//! then throws what was thrown. Should anything still unwind through a call, the JavaScript does the same.
//! A call made while another is under way (an import asking the door back) is answered 3 and changes
//! nothing.
#![cfg(target_arch = "wasm32")]

use std::alloc::{Layout, alloc, dealloc};
use std::cell::RefCell;
use std::cmp::Ordering;

use kvell_door::{Door, DoorMark, Host, Local};
use kvell_rules::json::{Shared, parse, parse_shared, stringify};
use kvell_rules::{TextOrder, Value};

#[link(wasm_import_module = "env")]
unsafe extern "C" {
    fn kvell_compare_names(a: *const u8, a_len: usize, b: *const u8, b_len: usize) -> i32;
    fn kvell_compare_text(a: *const u8, a_len: usize, b: *const u8, b_len: usize) -> i32;
    fn kvell_clock() -> f64;
    fn kvell_local(at: f64, zone: *const u8, zone_len: usize, out: *mut u8, room: usize) -> i32;
    fn kvell_deliver(m: *const u8, m_len: usize, t: *const u8, t_len: usize) -> i32;
    fn kvell_deliver_take(out: *mut u8);
}

/// MSG-12: one message delivered the way the send was given, as the JavaScript answers; null for Kvell's
/// own way; Err when that way threw (the JavaScript keeps what it threw).
fn deliver(message: &Value, teacher: &Value) -> Result<Value, String> {
    let (m, t) = (json(message), json(teacher));
    // SAFETY: the JavaScript only reads the two texts, while this call lasts.
    let len = unsafe { kvell_deliver(m.as_ptr(), m.len(), t.as_ptr(), t.len()) };
    if len == -2 {
        return Err("The way to send a message failed.".into());
    }
    let Ok(len) = usize::try_from(len) else {
        return Ok(Value::Null);
    };
    let mut out = vec![0u8; len];
    // SAFETY: the JavaScript writes exactly the `len` bytes it said, at `out`.
    unsafe { kvell_deliver_take(out.as_mut_ptr()) };
    Ok(String::from_utf8(out)
        .ok()
        .and_then(|text| parse(&text).ok())
        .unwrap_or(Value::Null))
}

/// The JavaScript's own order for names and text.
#[derive(Clone)]
struct PageOrder;

impl TextOrder for PageOrder {
    fn names(&self, a: &str, b: &str) -> Ordering {
        // SAFETY: the JavaScript only reads the two texts, while this call lasts.
        unsafe { kvell_compare_names(a.as_ptr(), a.len(), b.as_ptr(), b.len()) }.cmp(&0)
    }
    fn text(&self, a: &str, b: &str) -> Ordering {
        // SAFETY: as above.
        unsafe { kvell_compare_text(a.as_ptr(), a.len(), b.as_ptr(), b.len()) }.cmp(&0)
    }
}

/// The place the keeper runs, as the JavaScript answers for it.
#[derive(Clone)]
struct PageHost {
    order: PageOrder,
}

/// Room for one instant's words: "2026-12-08\n12:00 PM\nWed, Sep 30" is 31 bytes.
const LOCAL_ROOM: usize = 128;

impl Host for PageHost {
    fn clock(&self) -> Option<f64> {
        // SAFETY: takes and gives only a number.
        let now = unsafe { kvell_clock() };
        (!now.is_nan()).then_some(now)
    }

    fn local(&self, at: f64, zone: &str) -> Option<Local> {
        let mut out = [0u8; LOCAL_ROOM];
        // SAFETY: the JavaScript reads `zone` and writes at most `LOCAL_ROOM` bytes at `out`, while this call lasts.
        let len =
            unsafe { kvell_local(at, zone.as_ptr(), zone.len(), out.as_mut_ptr(), LOCAL_ROOM) };
        let len = usize::try_from(len).ok().filter(|&n| n <= LOCAL_ROOM)?;
        let words = std::str::from_utf8(&out[..len]).ok()?;
        let mut parts = words.split('\n');
        let (date, time, day) = (parts.next()?, parts.next()?, parts.next()?);
        Some(Local {
            date: date.into(),
            time: time.into(),
            day: day.into(),
        })
    }

    fn order(&self) -> &dyn TextOrder {
        &self.order
    }
}

struct State {
    /// The door, made by `door_open` and never moved while it lasts: a call reaches it through this
    /// pointer, with nothing here borrowed, so a call that never comes back (the JavaScript failed, or the
    /// keeper trapped) leaves it here for `door_back`. Null before `door_open`.
    door: *mut Door<PageHost>,
    /// Where the door was before the last call, until the next one, for `door_back` to put it back to.
    before: Option<DoorMark>,
    /// A call is under way.
    busy: bool,
    result: Vec<u8>,
}

impl Default for State {
    fn default() -> State {
        State {
            door: std::ptr::null_mut(),
            before: None,
            busy: false,
            result: Vec::new(),
        }
    }
}

thread_local! {
    static STATE: RefCell<State> = RefCell::new(State::default());
    static SHARED: RefCell<Shared> = RefCell::new(Shared::default());
}

/// Room for `len` bytes of the JavaScript's text.
#[unsafe(no_mangle)]
pub extern "C" fn kvell_alloc(len: usize) -> *mut u8 {
    match Layout::from_size_align(len.max(1), 1) {
        // SAFETY: the layout's size is never zero.
        Ok(layout) => unsafe { alloc(layout) },
        Err(_) => std::ptr::null_mut(),
    }
}

/// Gives back room `kvell_alloc` gave.
///
/// # Safety
/// `ptr` and `len` are what `kvell_alloc` gave and took, given back once.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn kvell_free(ptr: *mut u8, len: usize) {
    if let Ok(layout) = Layout::from_size_align(len.max(1), 1) {
        // SAFETY: as the caller promises.
        unsafe { dealloc(ptr, layout) }
    }
}

/// # Safety
/// `ptr` holds `len` bytes the JavaScript wrote.
unsafe fn read_text(ptr: *const u8, len: usize) -> Option<String> {
    // SAFETY: as the caller promises.
    let bytes = unsafe { std::slice::from_raw_parts(ptr, len) };
    String::from_utf8(bytes.to_vec()).ok()
}

/// `hold`: whether texts not held yet are held from now on (what a door is opened with, never a call's
/// request, which may be refused: CLOUD-7).
///
/// # Safety
/// As `read_text`.
unsafe fn read_json(ptr: *const u8, len: usize, hold: bool) -> Result<Value, String> {
    // SAFETY: as the caller promises.
    let bytes = unsafe { std::slice::from_raw_parts(ptr, len) };
    let text = std::str::from_utf8(bytes).map_err(|_| "not text")?;
    // Field names and short texts held once, across every call (CLOUD-7: memory near what is kept).
    SHARED.with(|shared| {
        let mut shared = shared.borrow_mut();
        shared.only_held(!hold);
        parse_shared(text, &mut shared)
    })
}

fn answer(status: u32, text: String) -> u32 {
    STATE.with(|s| s.borrow_mut().result = text.into_bytes());
    status
}

/// A value as the JSON the JavaScript reads; nothing at all reads as null.
fn json(v: &Value) -> String {
    stringify(v).unwrap_or_else(|| "null".into())
}

/// Makes the door over `records`, as `memoryDoor(records, options)` does; see the crate's note.
///
/// # Safety
/// `r` holds `r_len` bytes and `o` holds `o_len` bytes the JavaScript wrote.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn door_open(r: *const u8, r_len: usize, o: *const u8, o_len: usize) -> u32 {
    // SAFETY: as the caller promises.
    let read = unsafe { read_json(r, r_len, true) }.and_then(|records| {
        // SAFETY: as above.
        unsafe { read_json(o, o_len, true) }.map(|options| (records, options))
    });
    let made = read.and_then(|(records, options)| {
        Door::new(&records, &options, PageHost { order: PageOrder })
    });
    match made {
        Ok(door) => {
            let busy = STATE.with(|s| {
                let mut s = s.borrow_mut();
                if s.busy {
                    return true;
                }
                let old = std::mem::replace(&mut s.door, Box::into_raw(Box::new(door)));
                s.before = None;
                if !old.is_null() {
                    // SAFETY: made by Box::into_raw below, in an earlier door_open, and no call holds it.
                    drop(unsafe { Box::from_raw(old) });
                }
                false
            });
            if busy {
                return answer(
                    1,
                    "Kvell's door can't be opened while it is answering a call.".into(),
                );
            }
            answer(0, String::new())
        }
        Err(why) => answer(1, why),
    }
}

/// One call to the door; see the crate's note.
///
/// # Safety
/// `n` holds `n_len` bytes and `a` holds `a_len` bytes the JavaScript wrote.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn door_call(n: *const u8, n_len: usize, a: *const u8, a_len: usize) -> u32 {
    // SAFETY: as the caller promises.
    let Some(name) = (unsafe { read_text(n, n_len) }) else {
        return answer(2, "not text".into());
    };
    // SAFETY: as the caller promises. The history a door was kept with is held as opening holds it.
    let Ok(args) = (unsafe { read_json(a, a_len, name == "history.add") }) else {
        return answer(2, "not text".into());
    };
    // A mark of where the door is, kept until the next call, and nothing borrowed while the JavaScript is
    // asked: if something there fails, `door_back` puts the door back to the mark. A call while another is
    // under way is refused, untouched.
    let taken = STATE.with(|s| {
        let mut s = s.borrow_mut();
        if s.busy {
            return Err(());
        }
        let door = s.door;
        if door.is_null() {
            return Ok(None);
        }
        // SAFETY: the door door_open made, which no call is using (not busy).
        let door = unsafe { &mut *door };
        if let Some(done) = s.before.take() {
            door.release(done);
        }
        s.before = Some(door.mark());
        s.busy = true;
        Ok(Some(s.door))
    });
    let door = match taken {
        Err(()) => return 3,
        Ok(None) => return answer(2, "no door".into()),
        // SAFETY: as above; while busy, nothing else reaches it (a call is refused, door_open too).
        Ok(Some(door)) => unsafe { &mut *door },
    };
    let done = match name.as_str() {
        // The entries from `from` on (history only grows) as the JSON they are kept as, or null when
        // there are fewer than that.
        "history" => {
            let from = args.get("from");
            let from = if from.is_nullish() {
                0.0
            } else {
                from.to_number()
            };
            Ok(if from >= 0.0 && from.fract() == 0.0 {
                door.history_text_from(from as usize)
                    .unwrap_or_else(|| "null".into())
            } else {
                "null".into()
            })
        }
        _ => call(door, &name, &args).map(|v| json(&v)),
    };
    STATE.with(|s| s.borrow_mut().busy = false);
    match done {
        Ok(text) => answer(0, text),
        Err(why) => answer(1, why),
    }
}

/// The door put back as it was before the last call, when that call failed in the JavaScript (something
/// it was asked threw, seen once the call is over, or the call unwound): nothing of the call is kept, and
/// the door takes calls again. 0 when put back, 1 when there was nothing to put back.
#[unsafe(no_mangle)]
pub extern "C" fn door_back() -> u32 {
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        s.busy = false;
        // Records, history and state as they were; what the failed call set for the calls after it (its
        // words, who asked, the location) as it set them, when the call came back to be seen.
        match s.before.take() {
            Some(mark) if !s.door.is_null() => {
                // SAFETY: the door door_open made; the call that used it is over.
                unsafe { &mut *s.door }.back(mark);
                0
            }
            _ => 1,
        }
    })
}

/// The calls the keeper takes, by the names core/door/rustDoor.ts gives them.
fn call(door: &mut Door<PageHost>, name: &str, args: &Value) -> Result<Value, String> {
    let by = args.get("by");
    match name {
        "records" => Ok(door.records()),
        // Only what changed since the JavaScript's copy (CLOUD-7: a read's cost stays near flat).
        "records.since" => Ok(door.records_since(args.get("since").truthy())),
        "state.since" => Ok(door.state_since(args.get("since").truthy())),
        // The history the door was kept with, a part at a time after it is opened (CLOUD-7).
        "history.add" => {
            door.add_history(&args.get("entries"));
            Ok(Value::Null)
        }
        "history.find" => Ok(door.history_find(args)),
        // HIST-27: the entries an erasure rewrote, whole, for the place to write over where it keeps them,
        // and that it has.
        "history.rewritten" => Ok(door.rewritten_entries()),
        "history.keptRewritten" => {
            door.kept_rewritten();
            Ok(Value::Undefined)
        }
        "state" => Ok(door.state()),
        "now" => door.now().map(Value::from),
        "wait" => {
            door.wait(args.get("ms").to_number());
            Ok(Value::Undefined)
        }
        "know" => {
            door.know(&args.get("id").to_text(), args.get("name"));
            Ok(Value::Undefined)
        }
        "email" => {
            door.email(&args.get("id").to_text(), args.get("email"));
            Ok(Value::Undefined)
        }
        "oversee" => {
            door.oversee(args.get("id"));
            Ok(Value::Undefined)
        }
        "apply" => door.apply(&args.get("change"), Some(&by)),
        "load" => door.load(
            &args.get("from"),
            &args.get("to"),
            &args.get("location"),
            &args.get("firstDay"),
            Some(&by),
        ),
        "whoCanOpen" => door.who_can_open(&args.get("location"), Some(&by)),
        "send" => {
            let mut way = deliver;
            let how: Option<kvell_door::Deliver> = if args.get("deliver").truthy() {
                Some(&mut way)
            } else {
                None
            };
            door.send(&args.get("ids"), &args.get("label"), Some(&by), how)
        }
        "file.part" => door.file_part(
            &args.get("location"),
            &args.get("list").to_text(),
            Some(&by),
        ),
        "file.look" => door.file_look(&args.get("location"), &args.get("since"), Some(&by)),
        "file.soFar" => door.file_so_far(&args.get("group"), Some(&by)),
        // People and access (docs/engineering/access-door.md), in a center moved over.
        "accessPage" => door.access_page(Some(&by)),
        "changeAccess" => door.change_access(&args.get("change"), Some(&by)),
        "findToErase" => door.find_to_erase(&args.get("name"), &args.get("number"), Some(&by)),
        // One person with several jobs (docs/engineering/access-one-person.md), in a center moved over.
        "changePerson" => door.change_person(&args.get("change"), Some(&by)),
        "jobsOf" => door.jobs_of(&args.get("job"), Some(&by)),
        // The way back in (docs/engineering/access-move.md), for cloudflare/wayBack.ts alone.
        "nameSuperAdmin" => door.name_super_admin(&args.get("user")),
        "triedToName" => door.tried_to_name(),
        // Moving a center over (docs/engineering/access-move.md), for core/door/moveDesk.ts alone.
        "moveLook" => door.move_look(&args.get("answers"), args, Some(&by)),
        "moveOver" => door.move_over(&args.get("answers"), args, Some(&by)),
        "moveCheck" => door.move_check(&args.get("kept"), Some(&by)),
        // FORM on Cloudflare (CLOUD-550): the teacher form's one call, from no admin.
        "form" => door.form(&args.get("request")),
        other => Err(format!(
            "Kvell's record keeper in Rust can't do this yet: {other}."
        )),
    }
}

/// Where the last call's text is.
#[unsafe(no_mangle)]
pub extern "C" fn kvell_result_ptr() -> *const u8 {
    STATE.with(|s| s.borrow().result.as_ptr())
}

/// How long the last call's text is.
#[unsafe(no_mangle)]
pub extern "C" fn kvell_result_len() -> usize {
    STATE.with(|s| s.borrow().result.len())
}
