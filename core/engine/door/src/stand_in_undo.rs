//! ACT-78, ACT-82 (D163, D175): Undo puts a stand-in back only while the teacher whose place they took
//! is still absent the whole day, and only for a time nobody else stands in for them since. Stand-ins are
//! B3's (wiki/product/step4-plan.md); until then, Undo bringing one back fails whole, saying so.

use kvell_rules::value::Object;

use crate::{Door, Host, Step, not_built};

impl<H: Host> Door<H> {
    pub(crate) fn stand_in_back_on_undo(&self, fields: &Object) -> Step<()> {
        match fields.get("Stands_In_For__c") {
            Some(v) if v.truthy() => not_built("putting a stand-in back on Undo"),
            _ => Ok(()),
        }
    }
}
