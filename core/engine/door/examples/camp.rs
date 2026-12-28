//! In-memory Camp example. Group IDs are stable one-based indexes, zero means unassigned.
//! The combined site has no service credentials or persistent storage. Role switching
//! is a demonstration only. An installed adapter must derive authority from its host.
use std::cell::RefCell;
const DAYS: usize = 8 * 5;
const OFF: u32 = u32::MAX;
#[derive(Default, Clone)]
struct Job {
    has_duty: bool,
    prior: Vec<u32>,
    weeks: u8,
    group: u32,
    week: Vec<u32>,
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
    covers: Vec<Cover>,
    targets: Option<(u32, u32)>,
    jobs: Vec<Job>,
    groups: u32,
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
}
type Result = std::result::Result<(), Error>;
impl Job {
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
    fn assign(&mut self, id: usize, day: usize, group: u32) -> Result {
        self.open()?;
        if group != OFF && self.covering(id, day).is_some() {
            return Err(Error::Duty);
        }
        let job = self.jobs.get_mut(id).ok_or(Error::Invalid)?;
        if day >= DAYS || (group != OFF && group > self.groups) {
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
        }
        if job.week[day] != group {
            if group == OFF {
                job.prior[day] = job.week[day];
            }
            job.week[day] = group;
            self.history.push((id, day, group));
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
                self.jobs.get_mut(id).ok_or(Error::Invalid)?.has_duty = value == 1;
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
                    || self.groups != 0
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
                self.groups += 1;
            }
            2 => {
                self.open()?;
                if value > self.groups {
                    return Err(Error::Invalid);
                }
                self.reviewed = false;
                self.jobs.push(Job {
                    weeks: u8::MAX,
                    prior: vec![0; DAYS],
                    week: vec![0; DAYS],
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
                    || value > self.groups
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
                if value > self.groups {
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
            13..=15 if day < DAYS && id > 0 && id <= c.groups as usize => {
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
