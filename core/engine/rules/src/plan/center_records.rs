//! What the records say whatever the day (audit step 6): the center, its teachers, rooms, age groups, usual
//! blocks, meetings and special programs, each read once. `prepare_day` makes a day of it.
//!
//! Reading raises nothing but records that aren't records: what is wrong with a list is held, and raised
//! where a day's preparation comes to it, so the first error is the same as when each day read them all
//! (rust-audit.md 2.4). Nothing here is kept between questions; a question that plans several days, or
//! one day twice, reads once and shares it.

use super::*;

#[derive(Clone)]
pub struct CenterRecords {
    /// The records as sent, for what is the date's own (absences, covers, overrides, one-day changes).
    pub(super) data: Value,
    pub(super) center: Rc<Center>,
    pub(super) lists: Result<Rc<Lists>, Thrown>,
    pub(super) programs: Result<Rc<Programs>, Thrown>,
}

/// The lists read before anything of the date's own, in the order their errors come.
#[derive(Clone)]
pub(super) struct Lists {
    /// R12: the ids given twice, each once.
    pub problems: Vec<Value>,
    pub teachers: Rc<Vec<Teacher>>,
    pub teachers_by_id: Rc<KeyMap<usize>>,
    pub rooms: Rc<Vec<Room>>,
    pub rooms_by_id: Rc<KeyMap<usize>>,
    pub age_groups: Rc<KeyMap<AgeGroup>>,
    /// Usual blocks, then the places in meetings.
    pub blocks: Vec<UsualBlock>,
}

/// R27, R31: the special programs and their days, read after the special days have narrowed the hours.
pub(super) struct Programs {
    pub problems: Vec<Value>,
    pub by_id: Rc<KeyMap<Program>>,
    pub days: Vec<ProgramDay>,
}

impl CenterRecords {
    pub fn read(data: &Value) -> Answer<CenterRecords> {
        // The records are a record (or a list, which JavaScript lets through as one): missing records, or
        // records given as a text, a number or true/false, are refused as the rules in JavaScript refuse them.
        if !matches!(data, Value::Object(_) | Value::Array(_)) {
            return Err(Thrown::type_error("records that aren't a record"));
        }
        let center = Rc::new(Center::read(
            &data
                .get("center")
                .or_else(Value::Object(Rc::new(Object::new()))),
        ));
        Ok(CenterRecords {
            data: data.clone(),
            lists: Lists::read(data, &center).map(Rc::new),
            programs: Programs::read(data).map(Rc::new),
            center,
        })
    }

    /// The same center with other absences.
    pub fn with_absences(&self, absences: Value) -> CenterRecords {
        CenterRecords {
            data: self.data.with("absences", absences),
            ..self.clone()
        }
    }

    /// The same center with other times people can't be here (R61).
    pub fn with_not_here(&self, not_here: Value) -> CenterRecords {
        CenterRecords {
            data: self.data.with("notHere", not_here),
            ..self.clone()
        }
    }

    /// The same center with no covers, absences, meetings or times people can't be here: its usual days
    /// (R60). For records a day has been planned from: a meetings list that couldn't be read would still be
    /// refused here.
    pub fn usual_only(&self) -> CenterRecords {
        let none = || list(Vec::new());
        CenterRecords {
            data: self
                .data
                .with("covers", none())
                .with("absences", none())
                .with("notHere", none())
                .with("meetings", none()),
            lists: self.lists.clone().map(|lists| {
                let mut lists = Lists::clone(&lists);
                lists.blocks.retain(|b| !b.meeting);
                Rc::new(lists)
            }),
            ..self.clone()
        }
    }
}

/// Each record's place in its list, by id.
fn places<T>(all: &[T], id: impl Fn(&T) -> &Value) -> Rc<KeyMap<usize>> {
    let mut by_id = KeyMap::new();
    for (i, r) in all.iter().enumerate() {
        by_id.set(id(r).clone(), i);
    }
    Rc::new(by_id)
}

impl Lists {
    fn read(data: &Value, center: &Center) -> Answer<Lists> {
        let mut problems = Problems::default();
        // R12: one record per id; a repeated id is kept once and shown. Missing "active" means active.
        let teachers: Vec<Teacher> = uniques(&mut problems, &data.get("teachers"), "teacher")?
            .iter()
            .map(Teacher::read)
            .collect();
        let rooms: Vec<Room> = uniques(&mut problems, &data.get("rooms"), "room")?
            .iter()
            .map(|r| Room::read(r, center))
            .collect();
        let mut age_groups = KeyMap::new();
        for g in uniques(&mut problems, &data.get("ageGroups"), "ageGroup")? {
            age_groups.set(g.get("id"), AgeGroup::read(&g));
        }
        let blocks = sort_records(&data.get("usualBlocks").or_else(list(vec![])))?
            .iter()
            .map(|rec| UsualBlock::new(Block::read(rec), false, false))
            .chain(meeting_blocks(data)?)
            .collect();
        Ok(Lists {
            problems: problems.list,
            teachers_by_id: places(&teachers, |t| &t.id),
            teachers: Rc::new(teachers),
            rooms_by_id: places(&rooms, |r| &r.id),
            rooms: Rc::new(rooms),
            age_groups: Rc::new(age_groups),
            blocks,
        })
    }
}

impl Programs {
    fn read(data: &Value) -> Answer<Programs> {
        let mut problems = Problems::default();
        let mut by_id = KeyMap::new();
        for p in uniques(&mut problems, &data.get("programs"), "program")? {
            let program = Program::read(&p);
            by_id.set(program.id.clone(), program);
        }
        Ok(Programs {
            problems: problems.list,
            by_id: Rc::new(by_id),
            days: sort_records(&data.get("programDays").or_else(list(vec![])))?
                .iter()
                .map(ProgramDay::read)
                .collect(),
        })
    }
}
