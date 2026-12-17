//! ACT-78, ACT-82 (D163, D175): Undo puts a stand-in back only while the teacher whose place they took
//! is still absent the whole day, and only for a time nobody else stands in for them since (cover.rs).

use kvell_rules::value::Object;

use crate::{Door, Host, Step};

impl<H: Host> Door<H> {
    pub(crate) fn stand_in_back_on_undo(&self, fields: &Object) -> Step<()> {
        self.stand_in_back(fields)
    }
}
