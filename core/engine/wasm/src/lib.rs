//! Kvell's coverage rules (kvell-rules) built as WebAssembly: the adapter between the rules and a page.
//!
//! Plain exports, no generated glue: the page's side is `engine.mjs` beside this crate, which is the only
//! thing that knows these names.
//!
//! How values cross (both ways, as text in the case files' encoding, core/engine/rules/cases/README.md,
//! so a missing field, NaN or Infinity crosses unchanged):
//! - `kvell_hold(text)` reads a center's records once and keeps them, answering a number that stands for
//!   them; `kvell_release(number)` lets them go. A question's argument written `{ "$held": number }` is
//!   those records, so asking about the same records again copies only the question's own arguments.
//! - `kvell_ask(question, args)` answers one question (`kvell_rules::QUESTIONS`): 0 with the answer's
//!   text, 1 with what it threw ({ name, kind, message }), 2 when the text couldn't be read. The text is read at
//!   `kvell_result_ptr()` for `kvell_result_len()` bytes, until the next call.
//! - `kvell_alloc` and `kvell_free` give the page room to write its text into.
//!
//! The one thing asked of the page (R35): how names are put in order, `env.kvell_compare_names` and
//! `env.kvell_compare_text`, which the page answers with its own language support (`Intl.Collator`),
//! as the rules in JavaScript did.
#![cfg(target_arch = "wasm32")]

use std::alloc::{Layout, alloc, dealloc};
use std::cell::RefCell;
use std::cmp::Ordering;
use std::collections::HashMap;

use kvell_rules::json::{decode, encode, parse};
use kvell_rules::value::{Value, record, text};
use kvell_rules::{TextOrder, ask};

#[link(wasm_import_module = "env")]
unsafe extern "C" {
    fn kvell_compare_names(a: *const u8, a_len: usize, b: *const u8, b_len: usize) -> i32;
    fn kvell_compare_text(a: *const u8, a_len: usize, b: *const u8, b_len: usize) -> i32;
}

/// The page's own order for names and text.
struct PageOrder;

fn ordering(n: i32) -> Ordering {
    n.cmp(&0)
}

impl TextOrder for PageOrder {
    fn names(&self, a: &str, b: &str) -> Ordering {
        // SAFETY: the page only reads the two texts, while this call lasts.
        ordering(unsafe { kvell_compare_names(a.as_ptr(), a.len(), b.as_ptr(), b.len()) })
    }
    fn text(&self, a: &str, b: &str) -> Ordering {
        // SAFETY: as above.
        ordering(unsafe { kvell_compare_text(a.as_ptr(), a.len(), b.as_ptr(), b.len()) })
    }
}

#[derive(Default)]
struct State {
    held: HashMap<u32, Value>,
    next: u32,
    result: Vec<u8>,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::new(State { next: 1, ..State::default() });
}

/// Room for `len` bytes of the page's text.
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
/// `ptr` holds `len` bytes the page wrote.
unsafe fn read_text(ptr: *const u8, len: usize) -> Option<String> {
    // SAFETY: as the caller promises.
    let bytes = unsafe { std::slice::from_raw_parts(ptr, len) };
    String::from_utf8(bytes.to_vec()).ok()
}

fn answer(status: u32, text: String) -> u32 {
    STATE.with(|s| s.borrow_mut().result = text.into_bytes());
    status
}

/// Keeps a center's records; answers the number standing for them (0 when the text couldn't be read).
///
/// # Safety
/// `ptr` holds `len` bytes the page wrote.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn kvell_hold(ptr: *const u8, len: usize) -> u32 {
    // SAFETY: as the caller promises.
    let Some(records) = (unsafe { read_text(ptr, len) }).and_then(|t| parse(&t).ok()) else {
        return 0;
    };
    STATE.with(|s| {
        let mut s = s.borrow_mut();
        let id = s.next;
        s.next = s.next.wrapping_add(1).max(1);
        s.held.insert(id, decode(&records));
        id
    })
}

/// Lets go of records `kvell_hold` kept.
#[unsafe(no_mangle)]
pub extern "C" fn kvell_release(id: u32) {
    STATE.with(|s| s.borrow_mut().held.remove(&id));
}

/// Asks the rules one question; see the crate's note.
///
/// # Safety
/// `q` holds `q_len` bytes and `a` holds `a_len` bytes the page wrote.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn kvell_ask(q: *const u8, q_len: usize, a: *const u8, a_len: usize) -> u32 {
    // SAFETY: as the caller promises.
    let (Some(question), Some(args)) = (unsafe { read_text(q, q_len) }, unsafe {
        read_text(a, a_len)
    }) else {
        return answer(2, "not text".into());
    };
    let args = match parse(&args) {
        Ok(Value::Array(items)) => items,
        Ok(_) => return answer(2, "the arguments aren't a list".into()),
        Err(why) => return answer(2, why),
    };
    let mut values = Vec::with_capacity(args.len());
    for arg in args.iter() {
        let held = arg
            .as_object()
            .and_then(|o| o.get("$held"))
            .and_then(Value::as_number);
        match held {
            Some(n) => match STATE.with(|s| s.borrow().held.get(&(n as u32)).cloned()) {
                Some(records) => values.push(records),
                None => return answer(2, "records no longer held".into()),
            },
            None => values.push(decode(arg)),
        }
    }
    match ask(&question, &values, &PageOrder) {
        Ok(v) => answer(0, encode(&v)),
        Err(t) => answer(
            1,
            encode(&record(vec![
                ("name", text(t.name)),
                ("kind", t.kind.map_or(Value::Null, Value::from)),
                ("message", Value::from(t.message)),
            ])),
        ),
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

/// How many records are held: for the page's own check that it lets go of what it no longer uses.
#[unsafe(no_mangle)]
pub extern "C" fn kvell_held_count() -> u32 {
    STATE.with(|s| s.borrow().held.len() as u32)
}
