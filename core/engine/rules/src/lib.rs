//! Kvell's coverage rules in Rust (docs/rules.md, the COVER part of the protocol).
//!
//! One question at a time: `ask(question, args, order)` answers any of the rules' questions
//! (`QUESTIONS`, the list in scripts/coverCases/questions.js) about a center's records, as the rules in
//! JavaScript answered it, value for value, before step 2c of the Rust plan removed them (their answers
//! are kept in cases/ and core/engine/compare/recorded.json). The questions, their
//! arguments and their answers are values (`Value`): the records as they arrive, checked and never
//! trusted, so a field may be missing or the wrong kind and the answer is still the same in every part.
//! `json` reads and writes them the case files' way, which is also how they cross into and out of the
//! rules built as WebAssembly (core/engine/wasm).
//!
//! Nothing here knows where it runs. The one thing the rules ask of the place they run is how names are
//! put in order (`TextOrder`, R35), since every place Kvell runs already has the person's language support.
//!
//! The rules are worked out afresh on every question: nothing is kept between questions. Keeping a day's
//! plan for a data set, as the screens need, is the caller's (the doorway, kvellRules).
//!
//! The shared words (D178), which carry to any kind of program Kvell may plan later:
//! - **Staff**: anyone Kvell puts in a place. In early childhood a teacher of any role; the code keeps
//!   "teacher" where the records do (`plan::Teacher`, records' `teachers`).
//! - **Place**: where staff are put and the need judged: a room, or a special program running that day
//!   (`cover_place_id`, R29; the plan's `JudgedPlace`s; a teacher's `Whereabouts` in each slot).
//! - **Usual schedule**: someone's usual places and times, repeating, made of usual blocks (D48;
//!   `usualBlocks`, `records::Block`, `block_applies_in`, `plan::UsualBlock`). A **shift** is one stretch of
//!   a day, usual blocks joined where they meet (D174; `plan::shifts`).
//! - **Need**: how many staff a place needs in each 5-minute slot, worked out in one place
//!   (`plan::need_of`): a number set on the place (`staffNeeded`), its children by ratio
//!   (`early_childhood::ratio_need`), or what a room's need lines say (R64). Fewer present than the need is
//!   **under** (D22).
//! - **Early childhood**: the first set of rules, its own in `early_childhood.rs`: what a ratio may be,
//!   the need by ratio (nap included) and who counts as a lead.
//!
//! A **location** is one center (D119); **qualification** stays Greg's word for what someone is
//! qualified for apart from role (D74), which nothing here reads yet.

mod cover;
mod dates;
mod early_childhood;
mod hours;
pub mod json;
mod number;
pub mod order;
mod plan;
mod records;
mod requests;
mod sort;
mod taken;
pub mod value;

pub use order::{PlainOrder, TextOrder};
pub use taken::{TAKEN_QUESTIONS, TAKEN_VERSION};
pub use value::Value;

use value::{list, text};

/// What a question threw instead of answering, as the rules in JavaScript throw it: `name` is
/// "CoverRefused" (with `kind`, why the stretch is refused), "Error" (a day the rules can't plan: a
/// date or the center's hours that can't be read) or "TypeError" (records not shaped as docs/data.md
/// says, such as a list that isn't a list).
#[derive(Debug, Clone, PartialEq)]
pub struct Thrown {
    pub name: &'static str,
    pub kind: Option<String>,
    pub message: String,
}

impl Thrown {
    fn error(message: String) -> Thrown {
        Thrown {
            name: "Error",
            kind: None,
            message,
        }
    }
    fn type_error(message: &str) -> Thrown {
        Thrown {
            name: "TypeError",
            kind: None,
            message: message.into(),
        }
    }
    fn cover_refused(kind: &str) -> Thrown {
        Thrown {
            name: "CoverRefused",
            kind: Some(kind.into()),
            message: format!("Refused: {kind}"),
        }
    }
}

pub type Answer<T> = Result<T, Thrown>;

/// The rules' questions, by their names in the rules (scripts/coverCases/questions.js). When someone is
/// taken (R62, R63) is asked by three more, `TAKEN_QUESTIONS`, kept apart: the random comparison asks every
/// question here and holds it to its recording, so one added here means recording it again.
pub const QUESTIONS: [&str; 44] = [
    "planDay",
    "dayStatus",
    "problemSubjects",
    "nextOpenDay",
    "usualDay",
    "usualHours",
    "requestChecks",
    "usualRoomBlocks",
    "coverOptions",
    "coverRefusal",
    "groupCoverOptions",
    "coverGroupOf",
    "coverPlaceId",
    "programWhere",
    "standInOptions",
    "standInPieces",
    "standInCovers",
    "standInBlockIds",
    "groupStandInOptions",
    "absentAllDay",
    "activeOn",
    "teachersAsOf",
    "blockAppliesOn",
    "weekOfCycle",
    "cycleWeeks",
    "isAvailability",
    "blocksMeet",
    "repeatOf",
    "datesOf",
    "everyFewWeeks",
    "repeatLanding",
    "specialDaysOn",
    "specialDayDates",
    "programDayOccurs",
    "programDayDates",
    "openWeekdays",
    "isOpenOn",
    "whyClosed",
    "isUsableRatio",
    "compareNames",
    "couldGoIn",
    "groupCouldGoIn",
    "dayHours",
    "usualHoursOf",
];

/// Asks the rules one question. `args` are its arguments in order (a missing one is `Value::Undefined`);
/// `order` puts names in order (R35). Err is what the question threw.
pub fn ask(question: &str, args: &[Value], order: &dyn TextOrder) -> Answer<Value> {
    let arg = |i: usize| args.get(i).cloned().unwrap_or_default();
    let (a, b, c, d, e) = (arg(0), arg(1), arg(2), arg(3), arg(4));
    let yes = |v: bool| Value::Bool(v);
    Ok(match question {
        "planDay" => plan::plan_day(&a, &b, order)?,
        "dayStatus" => records::day_status(&a)?,
        "problemSubjects" => plan::problem_subjects(&a, &b)?,
        "nextOpenDay" => plan::next_open_day(&a, &b, order)?,
        "usualDay" => plan::usual_day(&a, &b, order)?,
        "usualHours" => plan::usual_hours(&a, &b, &c, order)?,
        "usualHoursOf" => plan::usual_hours_of(&a, &b, &c, order)?,
        "requestChecks" => requests::request_checks(&a, &b, &c, order)?,
        "usualRoomBlocks" => plan::usual_room_blocks(&plan::CenterRecords::read(&a)?, &b, order)?,
        "coverOptions" => cover::cover_options(&a, &b, &c, &d, &e, order)?,
        "coverRefusal" => cover::cover_refusal(&a, &b, &c, &d, &e, order)?,
        "couldGoIn" => cover::could_go_in(&a, &b, &c, &d, &e, order)?,
        "groupCouldGoIn" => cover::group_could_go_in(&a, order)?,
        "dayHours" => hours::day_hours(&a, &b, order)?,
        "groupCoverOptions" => {
            cover::group_cover_options(&a, &cover::order_or(&b, cover::PARTIAL_ORDER), order)?
        }
        "groupStandInOptions" => cover::group_cover_options(
            &a,
            &cover::order_or(&Value::Undefined, cover::STAND_IN_ORDER),
            order,
        )?,
        "coverGroupOf" => cover::cover_group_of(&a, &cover::order_or(&b, cover::PARTIAL_ORDER))?,
        "coverPlaceId" => records::cover_place_id(&a),
        "programWhere" => records::program_where(&a, &b)?,
        "standInOptions" => cover::stand_in_options(&a, &b, &c, order)?,
        "standInPieces" => cover::stand_in_pieces(&a, &b, &c, order)?,
        "standInCovers" => records::stand_in_covers(&a, &b, &c)?,
        "standInBlockIds" => records::stand_in_block_ids(&a, &b, &c)?,
        "absentAllDay" => yes(records::absent_all_day(&a, &b, &c)?),
        "activeOn" => yes(records::active_on(&a, &b)),
        "teachersAsOf" => records::teachers_as_of(&a, &b)?,
        "blockAppliesOn" => yes(records::block_applies_in(&a, &b, &c)?),
        "cycleWeeks" => Value::from(records::cycle_weeks(&a)),
        "weekOfCycle" => records::week_of_cycle(&a, &b)?.map_or(Value::Null, Value::from),
        "isAvailability" => yes(records::is_availability(&a)),
        "blocksMeet" => yes(records::blocks_meet_in(&a, &b, &c)?),
        "repeatOf" => records::repeat_of(&a),
        "datesOf" => list(records::dates_of(&a)),
        "everyFewWeeks" => records::every_few_weeks(&a),
        "repeatLanding" => records::repeat_landing(&a),
        "specialDaysOn" => list(records::special_days_on(&a, &b)?),
        "specialDayDates" | "programDayDates" => list(records::special_day_dates(&a, &b, &c)?),
        "programDayOccurs" => yes(records::special_day_occurs(&a, &b)?),
        "openWeekdays" => list(
            records::open_weekdays(&a)
                .into_iter()
                .map(Value::from)
                .collect(),
        ),
        "isOpenOn" => yes(records::why_closed(&a, &b)?.is_null()),
        "whyClosed" => records::why_closed(&a, &b)?,
        "isUsableRatio" => yes(early_childhood::is_usable_ratio(&a)),
        "compareNames" => Value::from(match order::compare_names(order, &a, &b) {
            std::cmp::Ordering::Less => -1,
            std::cmp::Ordering::Equal => 0,
            std::cmp::Ordering::Greater => 1,
        }),
        "takenOn" => taken::taken_on(&a, &b, &c, order)?,
        "takenFrom" => taken::taken_from(&a, &b, &c, order)?,
        "takenBetween" => taken::taken_between(&a, &b, &c)?,
        other => {
            return Err(Thrown {
                name: "Error",
                kind: None,
                message: format!("No such question: {}", text(other).to_text()),
            });
        }
    })
}
