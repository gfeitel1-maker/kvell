//! MSG-12, as KvellController.sendMessages and memoryDoor's `send`: each draft or failed message sent,
//! failed with words, or copied, kept in the history as one entry.

use kvell_rules::Value;
use kvell_rules::value::{Object, list, record, text, trim};

use crate::change::answer_no;
use crate::{Door, Host};

/// How a message goes, for the place Kvell runs: { status, result } for one message and its teacher, or
/// null to send it Kvell's own way (memoryDoor's `deliver`). Err when that way failed (memoryDoor's
/// `deliver` throwing): the send stops there and throws it, the messages before it kept as sent, with no
/// history entry, as memoryDoor leaves them.
pub type Deliver<'a> = &'a mut dyn FnMut(&Value, &Value) -> Result<Value, String>;

const NOT_AVAILABLE: &str =
    "Nothing was sent: some of those messages are no longer available. Please reload the page.";

impl<H: Host> Door<H> {
    /// Sends the messages `ids`, from `by`. Err (thrown) when `ids` isn't a list.
    pub fn send(
        &mut self,
        ids: &Value,
        label: &Value,
        by: Option<&Value>,
        deliver: Option<Deliver>,
    ) -> Result<Value, String> {
        let by = self.asking(by)?;
        let ids = ids
            .as_array()
            .ok_or("Kvell's door was asked to send messages without a list of them.")?
            .to_vec();
        let mut deliver = deliver;
        self.as_by(by.clone(), |door| {
            door.tick(1000.0);
            // In a center moved over, each is a message at a location they open.
            if door.access.is_some()
                && (ids.is_empty()
                    || !ids.iter().all(|id| {
                        door.find("messages", id)
                            .is_some_and(|m| door.opens_record("messages", &m))
                    }))
            {
                return Ok(answer_no("refused", NOT_AVAILABLE));
            }
            let mut from: Vec<Value> = Vec::new();
            for id in &ids {
                if let Some(m) = door.find("messages", id) {
                    let at = door.location_of("messages", &m);
                    if !from.iter().any(|f| f.same_zero(&at)) {
                        from.push(at);
                    }
                }
            }
            if from.len() > 1 {
                return Ok(answer_no(
                    "refused",
                    &format!(
                        "Those {} are from more than one {}, so nothing was sent.",
                        door.word("messages", "messages"),
                        door.word("location", "location")
                    ),
                ));
            }
            door.here = match from.first() {
                Some(at) if !at.is_nullish() => at.clone(),
                _ if door.centers().len() == 1 => door.centers()[0].get("Id"),
                _ => Value::Null,
            };
            // HIST-29: never a message for a person whose details were erased.
            if let Some(why) = door.sends_to_erased(&ids) {
                return Ok(answer_no("refused", &why));
            }
            let mut results = Vec::new();
            for id in &ids {
                let Some(m) = door.find("messages", id) else {
                    continue;
                };
                let status = m.get("Status__c");
                if !status.is("Draft") && !status.is("Failed") {
                    continue;
                }
                let teacher = door
                    .find("teachers", &m.get("Teacher__c"))
                    .unwrap_or_default();
                let given = match deliver.as_mut() {
                    Some(d) => d(&m, &teacher)?,
                    None => Value::Undefined,
                };
                let outcome = if !given.is_nullish() {
                    given
                } else if m.get("Channel__c").is("Copy") {
                    outcome("Sent", "Copied and sent by the admin.")
                } else if teacher
                    .get("Email__c")
                    .as_str()
                    .is_some_and(|e| !trim(e).is_empty())
                {
                    outcome("Sent", "Sent by email.")
                } else {
                    outcome("Failed", "This teacher has no email address.")
                };
                let fields = Object::of(vec![
                    ("Status__c", outcome.get("status")),
                    ("Result__c", outcome.get("result")),
                    ("Sent_At__c", text(&door.now()?)),
                    (
                        "Sent_By__r",
                        record(vec![("Name", door.user(&by).or_else(Value::Null))]),
                    ),
                ]);
                door.write("messages", id, &fields)
                    .map_err(|_| "Kvell couldn't mark that message.".to_string())?;
                results.push(record(vec![
                    (
                        "teacher",
                        teacher.get("Name").or_else(text("(no name)")),
                    ),
                    ("date", m.get("Date__c")),
                    ("status", outcome.get("status")),
                    ("result", outcome.get("result")),
                ]));
            }
            // MSG-12, as KvellController.sendMessages: all of them already sent or set aside is said, not passed over.
            if results.is_empty() && !ids.is_empty() {
                let which = if ids.len() == 1 {
                    format!("that {} was", door.word("message", "message"))
                } else {
                    format!("those {} were", door.word("messages", "messages"))
                };
                return Ok(answer_no(
                    "refused",
                    &format!(
                        "Nothing was sent: {which} already sent or set aside. Please reload the page."
                    ),
                ));
            }
            let entry_id = door.log(
                label.clone(),
                text("Messages"),
                text("Sent"),
                Value::Null,
                list(vec![]),
                Value::Null,
                Value::Undefined,
            );
            Ok(record(vec![
                ("ok", Value::Bool(true)),
                ("entryId", text(&entry_id)),
                ("results", list(results)),
            ]))
        })
    }
}

fn outcome(status: &str, result: &str) -> Value {
    record(vec![("status", text(status)), ("result", text(result))])
}
