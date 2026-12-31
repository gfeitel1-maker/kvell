//! In-memory Camp example. Group IDs are stable one-based indexes, zero means unassigned.
//! The combined site has no service credentials or persistent storage. Role switching
//! is a demonstration only. An installed adapter must derive authority from its host.
use std::cell::RefCell;
const DAYS: usize = 8 * 5;
const OFF: u32 = u32::MAX;
#[derive(Clone, Copy, PartialEq, Eq)]
struct Shift {
    start: u32,
    end: u32,
}
impl Shift {
    // Anchor to the opening date. A service window ends before the next
    // opening, so shifts on consecutive service dates cannot overlap.
    fn valid_window(self, overnight: bool) -> bool {
        self.start < self.end
            && if overnight {
                self.start < 1440 && self.end < self.start + 1440
            } else {
                self.end <= 1440
            }
    }

    fn fits(self, open: u32, close: u32) -> bool {
        open <= self.start && self.start < self.end && self.end <= close
    }
}
#[derive(Clone, Copy, PartialEq, Eq)]
struct Need {
    base: u32,
    at: u32,
    peak: u32,
}
#[derive(Clone, Default)]
struct Post {
    need: Option<Need>,
    // None means unrestricted. An empty list means nobody is cleared.
    cleared: Option<Vec<usize>>,
}
#[derive(Clone, Copy, PartialEq, Eq)]
struct Leg {
    group: u32,
    shift: Shift,
}
#[derive(Default, Clone, PartialEq, Eq)]
struct DeskDay {
    primary: Option<Shift>,
    extra: Vec<Leg>,
}
enum DeskEdit {
    Single(Leg),
    Save(Leg),
    Split { group: u32, at: u32 },
}
#[derive(Default, Clone)]
struct Job {
    has_duty: bool,
    prior: Vec<u32>,
    weeks: u8,
    group: u32,
    week: Vec<u32>,
    // None follows opening hours. Explicit times stay with the person through a move or absence.
    shifts: Vec<DeskDay>,
    linked: bool,
    stale: bool,
    conflict: Option<usize>,
}
#[derive(Clone, Copy)]
struct Cover {
    holder: usize,
    substitute: usize,
    day: usize,
}
#[derive(Clone, Default)]
struct Camp {
    // Only overnight installations bind every edit to one service window.
    service: Option<Shift>,
    covers: Vec<Cover>,
    targets: Option<(u32, u32)>,
    jobs: Vec<Job>,
    posts: Vec<Post>,
    recovering: bool,
    pending: Vec<usize>,
    disabled: bool,
    reviewed: bool,
    owner: bool,
    history: Vec<(usize, usize, u32)>,
}
#[derive(Debug, PartialEq, Eq)]
#[repr(u32)]
enum Error {
    Invalid = 1,
    Closed,
    Refresh,
    Busy,
    Permission,
    Review,
    Absent,
    Confirm,
    OutsideWeek,
    Duty,
    Qualification,
}
type Result = std::result::Result<(), Error>;
impl Job {
    fn uses_post(&self, post: u32) -> bool {
        self.group == post
            || self.week.iter().enumerate().any(|(day, &g)| {
                g == post
                    || (g == OFF && self.prior[day] == post)
                    || self.shifts[day].extra.iter().any(|leg| leg.group == post)
            })
    }
    fn available(&self, day: usize) -> bool {
        day < DAYS && self.weeks & (1 << (day / 5)) != 0
    }
}
impl Camp {
    fn targets(&self) -> (u32, u32) {
        self.targets.unwrap_or((2, 3))
    }

    fn covering(&self, id: usize, day: usize) -> Option<usize> {
        self.covers
            .iter()
            .find(|c| c.substitute == id && c.day == day)
            .map(|c| c.holder)
    }
    fn substitute(&self, id: usize, day: usize) -> Option<usize> {
        self.covers
            .iter()
            .find(|c| c.holder == id && c.day == day)
            .map(|c| c.substitute)
    }
    // A substitution overlays a single day. Keep the original placement for release.
    fn valid_cover(jobs: &[Job], c: Cover) -> bool {
        let (Some(holder), Some(sub)) = (jobs.get(c.holder), jobs.get(c.substitute)) else {
            return false;
        };
        let d = c.day;
        holder.available(d)
            && holder.has_duty
            && !holder.stale
            && (holder.week[d] != 0 || holder.conflict == Some(d % 5))
            && sub.available(d)
            && !sub.has_duty
            && !sub.stale
            && sub.conflict != Some(d % 5)
            && sub.week[d] != OFF
    }
    fn can_spare(&self, id: usize, d: usize) -> bool {
        let Some(j) = self.jobs.get(id) else {
            return false;
        };
        if self.open().is_err()
            || !j.available(d)
            || j.has_duty
            || !j.shifts[d].extra.is_empty()
            || j.stale
            || j.conflict == Some(d % 5)
            || self.covering(id, d).is_some()
        {
            return false;
        }
        let g = j.week[d];
        g == 0 || (g != OFF && self.count(g, d) > self.targets().0)
    }
    fn count(&self, group: u32, d: usize) -> u32 {
        self.jobs
            .iter()
            .enumerate()
            .filter(|(id, j)| {
                j.week[d] == group
                    && !j.stale
                    && j.conflict != Some(d % 5)
                    && self.covering(*id, d).is_none()
            })
            .count() as u32
    }
    fn open(&self) -> Result {
        if self.disabled || self.recovering {
            Err(Error::Closed)
        } else {
            Ok(())
        }
    }
    fn owner(&self) -> Result {
        if self.owner {
            Ok(())
        } else {
            Err(Error::Permission)
        }
    }
    fn eligible(&self, id: usize, group: u32) -> Result {
        if group
            .checked_sub(1)
            .and_then(|i| self.posts.get(i as usize))
            .and_then(|post| post.cleared.as_ref())
            .is_some_and(|ids| !ids.contains(&id))
        {
            return Err(Error::Qualification);
        }
        Ok(())
    }
    fn assign(&mut self, id: usize, day: usize, group: u32) -> Result {
        self.place(id, day, group, None)
    }
    fn place(&mut self, id: usize, day: usize, group: u32, desk: Option<DeskDay>) -> Result {
        self.open()?;
        self.eligible(id, group)?;
        if let Some(next) = &desk {
            for leg in &next.extra {
                self.eligible(id, leg.group)?;
            }
        }
        if group != OFF && self.covering(id, day).is_some() {
            return Err(Error::Duty);
        }
        let job = self.jobs.get_mut(id).ok_or(Error::Invalid)?;
        if day >= DAYS || (group != OFF && group > self.posts.len() as u32) {
            return Err(Error::Invalid);
        }
        if !job.available(day) {
            return Err(Error::OutsideWeek);
        }
        if group != 0 && group != OFF {
            if job.stale {
                return Err(Error::Refresh);
            }
            if job.conflict == Some(day % 5) {
                return Err(Error::Busy);
            }
            if job.week[day] == OFF {
                return Err(Error::Absent);
            }
            // Restoring an absence starts with an empty placement. Whole-day
            // moves cannot silently redirect one part of a split assignment.
            if desk.is_none()
                && job.week[day] != 0
                && job.week[day] != group
                && !job.shifts[day].extra.is_empty()
            {
                return Err(Error::Invalid);
            }
        }
        if job.week[day] != group {
            if group == OFF {
                job.prior[day] = job.week[day];
            } else if group == 0 {
                job.shifts[day] = DeskDay::default();
            }
            job.week[day] = group;
            self.history.push((id, day, group));
            self.reviewed = false;
        }
        if let Some(next) = desk
            && job.shifts[day] != next
        {
            job.shifts[day] = next;
            self.reviewed = false;
        }
        Ok(())
    }
    // Stage one date only. A handoff keeps the source index and inserts its
    // remainder immediately after it. Edits keep indexes even across gaps.
    fn edit_desk(
        &mut self,
        id: usize,
        day: usize,
        index: usize,
        edit: DeskEdit,
        hours: Shift,
    ) -> Result {
        self.open()?;
        let job = self.jobs.get(id).ok_or(Error::Invalid)?;
        if self
            .service
            .map_or(hours.end > 1440, |window| window != hours)
        {
            return Err(Error::Invalid);
        }
        let saved = job.shifts.get(day).ok_or(Error::Invalid)?;
        let current = job.week[day];
        if current == OFF {
            return Err(Error::Absent);
        }
        if job.has_duty || self.covering(id, day).is_some() {
            return Err(Error::Duty);
        }
        let mut legs = vec![Leg {
            group: current,
            shift: saved.primary.unwrap_or(hours),
        }];
        legs.extend_from_slice(&saved.extra);
        match edit {
            DeskEdit::Single(leg) => {
                if legs.len() != 1 || (current != 0 && current != leg.group) {
                    return Err(Error::Invalid);
                }
                legs[0] = leg;
            }
            DeskEdit::Save(leg) => {
                if leg.group == 0 {
                    if index == 0 || index >= legs.len() {
                        return Err(Error::Invalid);
                    }
                    legs.remove(index);
                } else if index == legs.len() {
                    legs.push(leg);
                } else {
                    *legs.get_mut(index).ok_or(Error::Invalid)? = leg;
                }
            }
            DeskEdit::Split { group, at } => {
                let source = legs.get_mut(index).ok_or(Error::Invalid)?;
                if group == source.group {
                    return Err(Error::Invalid);
                }
                let end = source.shift.end;
                source.shift.end = at;
                legs.insert(
                    index + 1,
                    Leg {
                        group,
                        shift: Shift { start: at, end },
                    },
                );
            }
        }
        for (i, leg) in legs.iter().enumerate() {
            let shift = leg.shift;
            if leg.group == 0
                || leg.group as usize > self.posts.len()
                || !shift.fits(hours.start, hours.end)
                || legs[..i]
                    .iter()
                    .any(|other| other.shift.start < shift.end && shift.start < other.shift.end)
            {
                return Err(Error::Invalid);
            }
        }
        let first = legs.remove(0);
        let next = DeskDay {
            primary: (first.shift != hours || !legs.is_empty()).then_some(first.shift),
            extra: legs,
        };
        // All remaining placement checks happen before changing either field.
        self.place(id, day, first.group, Some(next))
    }

    fn set_need(&mut self, group: usize, need: Need) -> Result {
        self.open()?;
        if !(1..=99).contains(&need.base) || !(1..=99).contains(&need.peak) || need.at >= 1440 {
            return Err(Error::Invalid);
        }
        let slot = group
            .checked_sub(1)
            .and_then(|i| self.posts.get_mut(i))
            .ok_or(Error::Invalid)?;
        if slot.need != Some(need) {
            slot.need = Some(need);
            self.reviewed = false;
        }
        Ok(())
    }

    fn set_clearance(&mut self, id: usize, post: u32, grant: usize) -> Result {
        self.open()?;
        self.owner()?;
        let job = self.jobs.get(id).ok_or(Error::Invalid)?;
        let grants = post
            .checked_sub(1)
            .and_then(|p| self.posts.get_mut(p as usize))
            .and_then(|p| p.cleared.as_mut())
            .ok_or(Error::Invalid)?;
        match grant {
            0 if job.uses_post(post) => return Err(Error::Qualification),
            0 if grants.contains(&id) => grants.retain(|&i| i != id),
            1 if !grants.contains(&id) => grants.push(id),
            0 | 1 => return Ok(()),
            _ => return Err(Error::Invalid),
        }
        self.reviewed = false;
        Ok(())
    }
    fn set_hours(&mut self, open: u32, close: u32) -> Result {
        self.open()?;
        let hours = Shift {
            start: open,
            end: close,
        };
        if !hours.valid_window(self.service.is_some())
            || self
                .jobs
                .iter()
                .flat_map(|j| &j.shifts)
                .flat_map(|d| d.primary.into_iter().chain(d.extra.iter().map(|l| l.shift)))
                .any(|s| !s.fits(open, close))
        {
            return Err(Error::Invalid);
        }
        if let Some(current) = &mut self.service
            && *current != hours
        {
            *current = hours;
            self.reviewed = false;
        }
        Ok(())
    }

    // Preview and commit use the same eligible weekdays, beginning no earlier than today.
    fn open_days(&self, id: usize, first: usize) -> u32 {
        let Some(job) = self.jobs.get(id) else {
            return 0;
        };
        if !job.available(first)
            || job.group == 0
            || job.stale
            || job.has_duty
            || self.open().is_err()
        {
            return 0;
        }
        (first..(first / 5 + 1) * 5)
            .filter(|&d| {
                job.week[d] == 0 && job.conflict != Some(d % 5) && self.covering(id, d).is_none()
            })
            .fold(0, |mask, d| mask | (1 << (d % 5)))
    }
    fn command(&mut self, op: u32, id: usize, value: u32, day: usize) -> Result {
        match op {
            29 => return self.set_clearance(id, value, day),
            28 => {
                self.open()?;
                let hours = Shift {
                    start: u32::try_from(id).map_err(|_| Error::Invalid)?,
                    end: value,
                };
                if self.service.is_some() || !self.jobs.is_empty() || !hours.valid_window(true) {
                    return Err(Error::Invalid);
                }
                self.service = Some(hours);
            }
            // Bootstrap only. Zero restricts a post with no grants. Positive values
            // are one-based fixture job numbers, never names or role labels.
            27 => {
                if !self.jobs.is_empty() || id == 0 || id > self.posts.len() {
                    return Err(Error::Invalid);
                }
                let grants = self.posts[id - 1].cleared.get_or_insert_with(Vec::new);
                if value > 0 {
                    grants.push((value - 1) as usize);
                }
            }
            26 => {
                self.open()?;
                if value == 0 || self.open_days(id, day) != value {
                    return Err(Error::Invalid);
                }
                let mut next = self.clone();
                let group = next.jobs[id].group;
                for d in day..(day / 5 + 1) * 5 {
                    if value & (1 << (d % 5)) != 0 {
                        next.assign(id, d, group)?;
                    }
                }
                *self = next;
            }
            23 => {
                self.open()?;
                if value > 1
                    || self
                        .covers
                        .iter()
                        .any(|c| c.holder == id || c.substitute == id)
                {
                    return Err(Error::Duty);
                }
                let job = self.jobs.get_mut(id).ok_or(Error::Invalid)?;
                if value == 1 && job.shifts.iter().any(|d| !d.extra.is_empty()) {
                    return Err(Error::Duty);
                }
                job.has_duty = value == 1;
                self.reviewed = false;
            }
            24 => {
                self.open()?;
                let substitute = value as usize;
                let cover = Cover {
                    holder: id,
                    substitute,
                    day,
                };
                if !Self::valid_cover(&self.jobs, cover)
                    || self.substitute(id, day).is_some()
                    || !self.can_spare(substitute, day)
                {
                    return Err(Error::Duty);
                }
                self.covers.push(cover);
                self.reviewed = false;
            }
            25 => {
                self.open()?;
                let index = self
                    .covers
                    .iter()
                    .position(|c| c.holder == id && c.day == day)
                    .ok_or(Error::Invalid)?;
                self.covers.remove(index);
                self.reviewed = false;
            }

            // One staff edit. The final argument is an eight-week mask here.
            // Expanding availability never invents daily assignments.
            21 | 22 => {
                self.open()?;
                let mask = u8::try_from(day).map_err(|_| Error::Invalid)?;
                if mask == 0 || id > self.jobs.len() {
                    return Err(Error::Invalid);
                }
                if self.covers.iter().any(|c| {
                    (c.holder == id || c.substitute == id) && mask & (1 << (c.day / 5)) == 0
                }) {
                    return Err(Error::Duty);
                }
                let mut next = self.clone();
                if id == next.jobs.len() {
                    next.command(2, 0, value, 0)?;
                }
                next.command(14, id, value, 0)?;
                let job = &next.jobs[id];
                if job.stale && job.weeks != mask {
                    return Err(Error::Refresh);
                }
                let removed: Vec<_> = (0..DAYS)
                    .filter(|d| mask & (1 << (d / 5)) == 0 && job.week[*d] != 0)
                    .collect();
                if removed.iter().any(|&d| job.week[d] == OFF) {
                    return Err(Error::Absent);
                }
                if op != 22 && !removed.is_empty() {
                    return Err(Error::Review);
                }
                for d in removed {
                    next.assign(id, d, 0)?;
                }
                next.jobs[id].weeks = mask;
                *self = next;
            }
            20 => {
                if self.targets.is_some()
                    || !self.posts.is_empty()
                    || !self.jobs.is_empty()
                    || id == 0
                    || id > value as usize
                    || value > 65535
                {
                    return Err(Error::Invalid);
                }
                self.targets = Some((id as u32, value));
            }
            1 => {
                self.open()?;
                self.reviewed = false;
                self.posts.push(Post {
                    cleared: (value == 1).then(Vec::new),
                    ..Post::default()
                });
            }
            2 => {
                self.open()?;
                if value > self.posts.len() as u32 {
                    return Err(Error::Invalid);
                }
                self.eligible(self.jobs.len(), value)?;
                self.reviewed = false;
                self.jobs.push(Job {
                    weeks: u8::MAX,
                    prior: vec![0; DAYS],
                    week: vec![0; DAYS],
                    shifts: vec![DeskDay::default(); DAYS],
                    group: value,
                    ..Job::default()
                });
            }
            // Initialize a new synthetic job from its home group and eight-week availability.
            // Initial placements are starting data, not edits in the director's activity log.
            17 => {
                self.open()?;
                if self
                    .covers
                    .iter()
                    .any(|c| c.holder == id || c.substitute == id)
                {
                    return Err(Error::Duty);
                }
                let job = self.jobs.get_mut(id).ok_or(Error::Invalid)?;
                if job.linked
                    || job.week.iter().any(|&g| g != 0)
                    || self.history.iter().any(|h| h.0 == id)
                {
                    return Err(Error::Invalid);
                }
                job.weeks = u8::try_from(value).map_err(|_| Error::Invalid)?;
                for d in 0..DAYS {
                    if job.available(d) {
                        job.week[d] = job.group;
                    }
                }
                self.reviewed = false;
            }
            3 => {
                if value == 0 && self.jobs.get(id).and_then(|j| j.week.get(day)) == Some(&OFF) {
                    return Err(Error::Absent);
                }
                return self.assign(id, day, value);
            }
            // Cancelling approved time off is always a separate single-day command.
            // A suggested day move must still be safe when committed.
            19 => {
                let source = *self
                    .jobs
                    .get(id)
                    .and_then(|j| j.week.get(day))
                    .ok_or(Error::Invalid)?;
                if value == 0
                    || value > self.posts.len() as u32
                    || source == value
                    || source == OFF
                    || self.count(value, day) >= self.targets().0
                    || (source != 0 && self.count(source, day) <= self.targets().0)
                {
                    return Err(Error::Invalid);
                }
                return self.assign(id, day, value);
            }
            16 | 18 => {
                self.open()?;
                if self.jobs.get(id).is_some_and(|j| !j.available(day)) {
                    return Err(Error::OutsideWeek);
                }
                if self.jobs.get(id).and_then(|j| j.week.get(day)) != Some(&OFF) {
                    return Err(Error::Invalid);
                }
                if op == 18 {
                    let mut next = self.clone();
                    let prior = next.jobs[id].prior[day];
                    next.jobs[id].week[day] = 0;
                    next.assign(id, day, prior)?;
                    if prior != 0 {
                        *self = next;
                        return Ok(());
                    }
                }
                return self.assign(id, day, 0);
            }
            4 => {
                self.open()?;
                self.owner()?;
                let job = self.jobs.get_mut(id).ok_or(Error::Invalid)?;
                if value != 1 || job.linked {
                    return Err(Error::Confirm);
                }
                job.linked = true;
                job.stale = true;
                self.reviewed = false;
            }
            5 | 6 => {
                self.open()?;
                self.owner()?;
                let job = self.jobs.get_mut(id).ok_or(Error::Invalid)?;
                if !job.linked {
                    return Err(Error::Invalid);
                }
                job.stale = op == 5;
                // The synthetic second job occupies Wednesday.
                if op == 6 {
                    job.conflict = Some(2);
                }
                self.reviewed = false;
            }
            7 => {
                self.owner()?;
                self.open()?;
                self.recovering = true;
                self.pending = self
                    .jobs
                    .iter()
                    .enumerate()
                    .filter_map(|(i, j)| j.linked.then_some(i))
                    .collect();
                self.reviewed = false;
            }
            8 => {
                self.owner()?;
                if !self.recovering || !self.pending.contains(&id) || value != 1 {
                    return Err(Error::Confirm);
                }
                self.pending.retain(|i| *i != id);
                self.jobs[id].stale = true;
            }
            9 => {
                self.owner()?;
                if !self.recovering || !self.pending.is_empty() {
                    return Err(Error::Review);
                }
                self.recovering = false;
            }
            10 => {
                self.owner()?;
                self.open()?;
                self.reviewed = true;
            }
            11 => {
                self.owner()?;
                self.open()?;
                if !self.reviewed {
                    return Err(Error::Review);
                }
                self.disabled = true;
                self.reviewed = false;
            }
            12 => {
                self.owner()?;
                self.disabled = false;
            }
            13 => {
                self.owner = value == 1;
                self.reviewed = false;
            }
            14 => {
                self.open()?;
                self.eligible(id, value)?;
                if value > self.posts.len() as u32 {
                    return Err(Error::Invalid);
                }
                let job = self.jobs.get_mut(id).ok_or(Error::Invalid)?;
                if value != 0 && job.stale && job.group != value {
                    return Err(Error::Refresh);
                }
                job.group = value;
                self.reviewed = false;
            }
            // All-or-nothing placement for the selected work week.
            15 => {
                self.open()?;
                if day >= DAYS || !day.is_multiple_of(5) || value == OFF {
                    return Err(Error::Invalid);
                }
                let mut next = self.clone();
                for d in day..day + 5 {
                    if value == 0 && next.jobs.get(id).is_some_and(|j| j.week[d] == OFF) {
                        continue;
                    }
                    next.assign(id, d, value)?;
                }
                *self = next;
            }
            _ => return Err(Error::Invalid),
        }
        Ok(())
    }
}
thread_local! {static CAMP:RefCell<Camp>=RefCell::new(Camp::default());}
#[unsafe(no_mangle)]
pub extern "C" fn desk_shift(
    id: usize,
    day: usize,
    group: u32,
    start: u32,
    end: u32,
    open: u32,
    close: u32,
) -> u32 {
    CAMP.with_borrow_mut(|c| {
        c.edit_desk(
            id,
            day,
            0,
            DeskEdit::Single(Leg {
                group,
                shift: Shift { start, end },
            }),
            Shift {
                start: open,
                end: close,
            },
        )
        .map_or_else(|e| e as u32, |_| 0)
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn desk_leg(
    id: usize,
    day: usize,
    index: usize,
    group: u32,
    start: u32,
    end: u32,
    open: u32,
    close: u32,
) -> u32 {
    CAMP.with_borrow_mut(|c| {
        c.edit_desk(
            id,
            day,
            index,
            DeskEdit::Save(Leg {
                group,
                shift: Shift { start, end },
            }),
            Shift {
                start: open,
                end: close,
            },
        )
        .map_or_else(|e| e as u32, |_| 0)
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn desk_split(
    id: usize,
    day: usize,
    index: usize,
    group: u32,
    at: u32,
    open: u32,
    close: u32,
) -> u32 {
    CAMP.with_borrow_mut(|c| {
        c.edit_desk(
            id,
            day,
            index,
            DeskEdit::Split { group, at },
            Shift {
                start: open,
                end: close,
            },
        )
        .map_or_else(|e| e as u32, |_| 0)
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn desk_read(id: usize, day: usize, index: usize, key: u32) -> u32 {
    CAMP.with_borrow(|c| {
        let Some(job) = c.jobs.get(id) else { return 0 };
        let Some(saved) = job.shifts.get(day) else {
            return 0;
        };
        if job.week[day] == OFF || c.covering(id, day).is_some() {
            return 0;
        }
        let (group, shift) = if index == 0 {
            (job.week[day], saved.primary)
        } else if let Some(leg) = saved.extra.get(index - 1) {
            (leg.group, Some(leg.shift))
        } else {
            return 0;
        };
        match key {
            0 => group,
            1 => shift.map_or(0, |s| s.start),
            2 => shift.map_or(0, |s| s.end),
            _ => 0,
        }
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn desk_need(group: usize, base: u32, at: u32, peak: u32) -> u32 {
    CAMP.with_borrow_mut(|c| {
        c.set_need(group, Need { base, at, peak })
            .map_or_else(|e| e as u32, |_| 0)
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn desk_hours(open: u32, close: u32) -> u32 {
    CAMP.with_borrow_mut(|c| c.set_hours(open, close).map_or_else(|e| e as u32, |_| 0))
}
#[unsafe(no_mangle)]
pub extern "C" fn change(op: u32, id: usize, value: u32, day: usize) -> u32 {
    CAMP.with_borrow_mut(|c| {
        if let Err(e) = c.command(op, id, value, day) {
            return e as u32;
        }
        c.covers.retain(|cover| Camp::valid_cover(&c.jobs, *cover));
        0
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn camp_read(key: u32, id: usize, day: usize) -> u32 {
    CAMP.with_borrow(|c| {
        let j = c.jobs.get(id);
        match key {
            30 | 31 => j
                .and_then(|j| j.shifts.get(day))
                .and_then(|d| d.primary)
                .map_or(0, |s| if key == 30 { s.start } else { s.end }),
            32..=34 if day == 0 => id
                .checked_sub(1)
                .and_then(|i| c.posts.get(i))
                .and_then(|post| post.need)
                .map_or(0, |n| match key {
                    32 => n.base,
                    33 => n.at,
                    _ => n.peak,
                }),
            35 => (day > 0 && day <= c.posts.len() && c.eligible(id, day as u32).is_ok()) as u32,
            20 => c.open_days(id, day),
            19 => c.can_spare(id, day) as u32,
            1 => c.recovering as u32,
            2 => c.disabled as u32,
            3 => c.owner as u32,
            4 => c.reviewed as u32,
            5 => c.pending.contains(&id) as u32,
            6 => j.is_some_and(|j| j.linked) as u32,
            7 => j.is_some_and(|j| j.stale) as u32,
            8 => j.map_or(0, |j| j.group),
            17 => c.substitute(id, day).map_or(0, |i| i as u32 + 1),
            18 => c.covering(id, day).map_or(0, |i| i as u32 + 1),
            9 if c.covering(id, day).is_some() => 0,
            9 => j.and_then(|j| j.week.get(day)).copied().unwrap_or_default(),
            16 => j
                .and_then(|j| j.prior.get(day))
                .copied()
                .unwrap_or_default(),
            10 => c.history.len() as u32,
            12 => j.is_some_and(|job| job.available(day)) as u32,
            13..=15 if day < DAYS && id > 0 && id <= c.posts.len() => {
                let assigned = c.count(id as u32, day);
                match key {
                    13 => assigned,
                    14 => (assigned < c.targets().0) as u32,
                    _ => (assigned >= c.targets().1) as u32,
                }
            }
            11 => c.history.get(id).map_or(0, |&(job, d, g)| match day {
                0 => job as u32,
                1 => d as u32,
                _ => g,
            }),
            _ => 0,
        }
    })
}
#[cfg(not(target_arch = "wasm32"))]
fn main() {}
#[cfg(test)]
mod tests {
    use super::*;
    fn desk() {
        CAMP.with_borrow_mut(|c| *c = Camp::default());
        assert_eq!(change(1, 0, 0, 0), 0);
        assert_eq!(change(1, 0, 0, 0), 0);
        assert_eq!(change(21, 0, 1, 1), 0);
        assert_eq!(change(13, 0, 1, 0), 0);
    }

    fn leg(index: usize) -> [u32; 3] {
        [0, 1, 2].map(|key| desk_read(0, 1, index, key))
    }
    #[test]
    fn handoffs_preserve_both_sides_and_reject_partial_changes() {
        desk();
        let split = |i, g, at| desk_split(0, 1, i, g, at, 480, 1080);
        let save = |i, g, s, e| desk_leg(0, 1, i, g, s, e, 480, 1080);
        assert_eq!(split(0, 2, 720), 1);
        assert_eq!(change(3, 0, 1, 1), 0);
        assert_eq!(leg(0), [1, 0, 0]);
        for (i, g, t) in [
            (0, 1, 720),
            (0, 2, 480),
            (0, 2, 1080),
            (0, 3, 720),
            (usize::MAX, 2, 720),
        ] {
            assert_eq!(split(i, g, t), 1);
            assert_eq!(leg(0), [1, 0, 0]);
        }
        assert_eq!(split(0, 2, 720), 0);
        assert_eq!(split(1, 1, 900), 0);
        assert_eq!(change(10, 0, 0, 0), 0);
        assert_eq!(save(0, 2, 500, 721), 1);
        assert_eq!(save(1, 2, 719, 890), 1);
        assert_eq!(save(2, 1, 899, 950), 1);
        assert_eq!(save(4, 2, 500, 550), 1);
        assert_eq!(save(0, 0, 0, 0), 1);
        assert_eq!(desk_shift(0, 1, 1, 480, 600, 480, 1080), 1);
        assert_eq!(change(3, 0, 2, 1), 1);
        assert_eq!(change(15, 0, 2, 0), 1);
        assert_eq!(camp_read(9, 0, 0), 0);
        assert_eq!(camp_read(4, 0, 0), 1);
        assert_eq!(leg(0), [1, 480, 720]);
        assert_eq!(leg(1), [2, 720, 900]);
        assert_eq!(leg(2), [1, 900, 1080]);
        assert_eq!(save(1, 0, 0, 0), 0);
        assert_eq!(camp_read(4, 0, 0), 0);
        assert_eq!(leg(1), [1, 900, 1080]);
        assert_eq!(leg(2), [0; 3]);
        assert_eq!(save(2, 2, 750, 900), 0);
        assert_eq!(save(0, 2, 500, 720), 0);
        assert_eq!(save(2, 1, 720, 890), 0);
        assert_eq!(leg(0), [2, 500, 720]);
        assert_eq!(leg(2), [1, 720, 890]);
        assert_eq!(change(3, 0, 0, 1), 0);
        assert_eq!(leg(2), [0; 3]);
        assert_eq!(desk_hours(600, 700), 0);
    }

    #[test]
    fn absence_restores_every_post_and_withdrawal_clears_the_date() {
        desk();
        assert_eq!(desk_leg(0, 1, 0, 1, 500, 1000, 480, 1080), 0);
        assert_eq!(change(23, 0, 1, 0), 0);
        assert_eq!(desk_split(0, 1, 0, 2, 700, 480, 1080), Error::Duty as u32);
        assert_eq!(change(23, 0, 0, 0), 0);
        assert_eq!(desk_split(0, 1, 0, 2, 700, 480, 1080), 0);
        assert_eq!(change(23, 0, 1, 0), Error::Duty as u32);
        assert_eq!(change(3, 0, OFF, 1), 0);
        assert_eq!(leg(0), [0; 3]);
        assert_eq!(leg(1), [0; 3]);
        assert_eq!(desk_leg(0, 1, 1, 0, 0, 0, 480, 1080), Error::Absent as u32);
        assert_eq!(desk_hours(500, 999), 1);
        assert_eq!(desk_hours(500, 1000), 0);
        assert_eq!(change(18, 0, 0, 1), 0);
        assert_eq!(leg(0), [1, 500, 700]);
        assert_eq!(leg(1), [2, 700, 1000]);
        assert_eq!(camp_read(31, 0, 1), 700);
        assert_eq!(change(21, 0, 1, 2), Error::Review as u32);
        assert_eq!(leg(1), [2, 700, 1000]);
        assert_eq!(change(22, 0, 1, 2), 0);
        assert_eq!(change(21, 0, 1, 3), 0);
        assert_eq!(leg(0), [0; 3]);
        assert_eq!(leg(1), [0; 3]);
        assert_eq!(desk_hours(600, 800), 0);
    }

    #[test]
    fn timed_relief_moves_and_restores_with_the_assignment() {
        desk();
        let read = || [9, 30, 31].map(|k| camp_read(k, 0, 1));
        let save = |g, s, e| desk_shift(0, 1, g, s, e, 480, 1080);
        assert_eq!(save(1, 700, 700), 1);
        assert_eq!(read(), [0, 0, 0]);
        assert_eq!(save(1, 690, 750), 0);
        assert_eq!(change(10, 0, 0, 0), 0);
        assert_eq!(save(2, 600, 800), 1);
        assert_eq!(read(), [1, 690, 750]);
        assert_eq!(camp_read(4, 0, 0), 1);
        assert_eq!(save(1, 690, 780), 0);
        assert_eq!(camp_read(4, 0, 0), 0);
        assert_eq!(change(3, 0, 2, 1), 0);
        assert_eq!(read(), [2, 690, 780]);
        assert_eq!(change(3, 0, OFF, 1), 0);
        assert_eq!(save(2, 500, 600), Error::Absent as u32);
        assert_eq!(desk_hours(691, 1080), 1);
        assert_eq!(desk_hours(480, 779), 1);
        assert_eq!(desk_hours(690, 780), 0);
        assert_eq!(change(18, 0, 0, 1), 0);
        assert_eq!(read(), [2, 690, 780]);
        assert_eq!(save(2, 480, 1080), 0);
        assert_eq!(read(), [2, 0, 0]);
        assert_eq!(save(2, 480, 700), 0);
        assert_eq!(change(15, 0, 0, 0), 0);
        assert_eq!(read(), [0, 0, 0]);
        assert_eq!(desk_hours(720, 900), 0);
    }

    #[test]
    fn desk_rejects_invalid_and_closed_changes() {
        desk();
        let needs = |g| [32, 33, 34].map(|k| camp_read(k, g, 0));
        assert_eq!(change(10, 0, 0, 0), 0);
        assert_eq!(desk_need(2, 1, 720, 3), 0);
        assert_eq!(camp_read(4, 0, 0), 0);
        for (g, b, t, p) in [
            (0, 1, 720, 2),
            (3, 1, 720, 2),
            (2, 0, 720, 2),
            (2, 99, 1440, 2),
            (2, 1, 720, 100),
        ] {
            assert_eq!(desk_need(g, b, t, p), 1);
        }
        assert_eq!(needs(1), [0, 0, 0]);
        assert_eq!(needs(2), [1, 720, 3]);
        assert_eq!(desk_hours(480, 480), 1);
        assert_eq!(desk_hours(0, u32::MAX), 1);
        for (i, d, g, s, e) in [
            (usize::MAX, 0, 1, 500, 700),
            (0, DAYS, 1, 500, 700),
            (0, 0, OFF, 500, 700),
            (0, 0, 0, 500, 700),
            (0, 0, 1, 479, 600),
            (0, 0, 1, 600, 1081),
        ] {
            assert_eq!(desk_shift(i, d, g, s, e, 480, 1080), 1);
        }
        assert_eq!(
            desk_shift(0, 5, 1, 500, 700, 480, 1080),
            Error::OutsideWeek as u32
        );
        assert_eq!(camp_read(10, 0, 0), 0);
        assert_eq!(change(10, 0, 0, 0), 0);
        assert_eq!(change(11, 0, 0, 0), 0);
        assert_eq!(desk_shift(0, 0, 1, 500, 700, 480, 1080), 2);
        assert_eq!(desk_need(2, 2, 600, 4), 2);
        assert_eq!(desk_hours(480, 1080), 2);
        assert_eq!(needs(2), [1, 720, 3]);
    }

    #[test]
    fn fill_only_the_reviewed_open_days() {
        let mut c = Camp::default();
        for _ in 0..2 {
            c.command(1, 0, 0, 0).unwrap();
        }
        c.command(2, 0, 1, 0).unwrap();
        c.command(3, 0, 2, 1).unwrap();
        c.jobs[0].conflict = Some(2);
        let mask = c.open_days(0, 1);
        assert_eq!(mask, 24);
        c.command(3, 0, OFF, 3).unwrap();
        assert_eq!(c.command(26, 0, mask, 1), Err(Error::Invalid));
        assert_eq!(c.jobs[0].week[4], 0);
        c.command(26, 0, 16, 1).unwrap();
        assert_eq!(c.jobs[0].week[..6], [0, 2, 0, OFF, 1, 0]);
        assert!(c.command(26, 0, 16, 1).is_err());
        c.jobs[0].stale = true;
        assert_eq!(c.open_days(0, 5), 0);
        c.jobs[0].stale = false;
        c.jobs[0].has_duty = true;
        assert_eq!(c.open_days(0, 5), 0);
        c.jobs[0].has_duty = false;
        c.jobs[0].weeks = 1;
        assert_eq!(c.open_days(0, 5), 0);
        assert_eq!(c.open_days(0, DAYS), 0);
    }
    #[test]
    fn decisions_survive_retries() {
        let mut c = Camp::default();
        let mut run = |op, v| c.command(op, 0, v, 0);
        run(1, 0).unwrap();
        run(2, 0).unwrap();
        assert_eq!(run(4, 1), Err(Error::Permission));
        run(13, 1).unwrap();
        assert_eq!(run(4, 0), Err(Error::Confirm));
        run(4, 1).unwrap();
        assert_eq!(run(3, 1), Err(Error::Refresh));
        run(6, 0).unwrap();
        run(3, 1).unwrap();
        run(7, 0).unwrap();
        assert_eq!(run(9, 0), Err(Error::Review));
        run(13, 0).unwrap();
        assert_eq!(run(8, 1), Err(Error::Permission));
        assert_eq!(run(3, 0), Err(Error::Closed));
        run(13, 1).unwrap();
        run(8, 1).unwrap();
        run(9, 0).unwrap();
        assert_eq!(run(3, 1), Err(Error::Refresh));
        run(6, 0).unwrap();
        run(10, 0).unwrap();
        run(3, 0).unwrap();
        assert_eq!(run(11, 0), Err(Error::Review));
        run(10, 0).unwrap();
        run(11, 0).unwrap();
        assert_eq!(run(3, 1), Err(Error::Closed));
        run(12, 0).unwrap();
        assert_eq!(c.history.len(), 2);
        assert_eq!(c.assign(0, 2, 1), Err(Error::Busy));
        c.assign(0, 1, OFF).unwrap();
        assert_eq!(c.assign(0, 1, 1), Err(Error::Absent));
    }
}
