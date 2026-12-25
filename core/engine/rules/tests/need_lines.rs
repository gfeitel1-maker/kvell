//! R64, R65: what a room needs by its lines, on random made-up rooms, against a second, plain sum written
//! here from the rule's words (docs/rules.md) and worked out minute by minute: a line's days are counted on
//! the calendar one by one, and people one place at a time, in whole numbers. The worked examples are in
//! core/screens/lwc/kvellRules/__tests__/needLines.test.js.

use kvell_rules::value::{list, number, record, text};
use kvell_rules::{PlainOrder, Value, ask};

const ROOMS: u32 = 3_000;
/// The first day asked about, 2026-07-01, is a Wednesday.
const FIRST_WEEKDAY: i32 = 3;
/// Days are counted from it, all inside July and August 2026.
const LAST: i32 = 61;

/// mulberry32, as the other random runs use (core/engine/compare/centers.mjs).
struct Random(u32);

impl Random {
    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b_79f5);
        let mut t = self.0;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    }
    fn int(&mut self, low: i32, high: i32) -> i32 {
        low + (self.next() * f64::from(high - low + 1)) as i32
    }
    fn chance(&mut self, p: f64) -> bool {
        self.next() < p
    }
    fn maybe(&mut self, p: f64, low: i32, high: i32) -> Option<i32> {
        self.chance(p).then(|| self.int(low, high))
    }
}

struct Line {
    weekdays: Vec<i32>,
    from: Option<i32>,
    until: Option<i32>,
    start: Option<i32>,
    end: Option<i32>,
    at_least: Option<i32>,
    ratio: Option<i32>,
    children: Option<i32>,
    /// One part of it written so it can't be read (R65), and which.
    broken: Option<i32>,
}

struct Group {
    /// 0: a ratio that can't be used.
    ratio: i32,
    nap: Option<i32>,
}

struct Room {
    open_weekdays: Vec<i32>,
    open: i32,
    close: i32,
    /// A special day closing it early on the day asked about.
    closes_early: Option<i32>,
    children: Option<i32>,
    groups: Vec<Group>,
    nap: Option<(i32, i32)>,
    lines: Vec<Line>,
}

fn weekday(day: i32) -> i32 {
    (FIRST_WEEKDAY - 1 + day).rem_euclid(7) + 1
}

fn date(day: i32) -> Value {
    Value::from(if day < 31 {
        format!("2026-07-{:02}", day + 1)
    } else {
        format!("2026-08-{:02}", day - 30)
    })
}

fn time(minute: i32) -> Value {
    Value::from(format!("{:02}:{:02}", minute / 60, minute % 60))
}

fn count(n: i32) -> Value {
    number(f64::from(n))
}

fn or_null<T>(v: Option<T>, write: impl Fn(T) -> Value) -> Value {
    v.map_or(Value::Null, write)
}

impl Line {
    fn random(r: &mut Random) -> Line {
        // Now and then the group's usual ratio.
        if r.chance(0.2) {
            return Line {
                weekdays: Vec::new(),
                from: None,
                until: None,
                start: None,
                end: None,
                at_least: None,
                ratio: Some(r.int(1, 14)),
                children: None,
                broken: None,
            };
        }
        let mut weekdays: Vec<i32> = (1..=7).filter(|_| r.chance(0.35)).collect();
        if r.chance(0.5) {
            weekdays.clear();
        }
        let from = r.maybe(0.4, 0, LAST);
        let until = r.maybe(0.4, from.unwrap_or(0), LAST);
        let start = r.maybe(0.4, 7 * 12, 16 * 12).map(|n| n * 5);
        let end = r
            .maybe(0.4, start.unwrap_or(7 * 60) / 5 + 1, 18 * 12)
            .map(|n| n * 5);
        let (at_least, ratio) = (r.maybe(0.4, 0, 6), r.maybe(0.5, 1, 14));
        let children = if at_least.is_none() && ratio.is_none() {
            Some(r.int(0, 30))
        } else {
            r.maybe(0.3, 0, 30)
        };
        Line {
            weekdays,
            from,
            until,
            start,
            end,
            at_least,
            ratio,
            children,
            broken: r.maybe(0.1, 0, 3),
        }
    }

    fn value(&self, n: usize) -> Value {
        let unless = |part: i32, broken: Value, written: Value| {
            if self.broken == Some(part) {
                broken
            } else {
                written
            }
        };
        record(vec![
            ("name", Value::from(format!("Line {n}"))),
            (
                "weekdays",
                list(self.weekdays.iter().map(|d| count(*d)).collect()),
            ),
            ("from", or_null(self.from, date)),
            ("until", or_null(self.until, date)),
            ("start", unless(0, text("noon"), or_null(self.start, time))),
            ("end", or_null(self.end, time)),
            (
                "atLeast",
                unless(1, number(1.5), or_null(self.at_least, count)),
            ),
            (
                "childrenPerPerson",
                unless(2, count(0), or_null(self.ratio, count)),
            ),
            (
                "children",
                unless(3, text("many"), or_null(self.children, count)),
            ),
        ])
    }

    fn for_day(&self, day: i32) -> bool {
        (self.weekdays.is_empty() || self.weekdays.contains(&weekday(day)))
            && self.from.is_none_or(|d| d <= day)
            && self.until.is_none_or(|d| day <= d)
    }

    fn always(&self) -> bool {
        self.weekdays.is_empty()
            && self.from.is_none()
            && self.until.is_none()
            && self.start.is_none()
            && self.end.is_none()
    }

    /// Fewer dates come first, then fewer minutes. With no end to them, the dates are told apart by how many
    /// weekdays of each week, then by whether the line begins or ends at all.
    fn rank(&self, room: &Room) -> (i32, i32, i32, i32) {
        let opens = |day: &i32| room.open_weekdays.contains(&weekday(*day)) && self.for_day(*day);
        let minutes = (room.open..room.close)
            .filter(|m| self.start.is_none_or(|s| s <= *m) && self.end.is_none_or(|e| *m < e))
            .count() as i32;
        match (self.from, self.until) {
            (Some(from), Some(until)) => {
                (0, (from..=until).filter(opens).count() as i32, 0, minutes)
            }
            (from, until) => {
                let each_week = room
                    .open_weekdays
                    .iter()
                    .filter(|d| self.weekdays.is_empty() || self.weekdays.contains(d))
                    .count() as i32;
                let open_ends = i32::from(from.is_none()) + i32::from(until.is_none());
                (1, each_week, open_ends, minutes)
            }
        }
    }
}

impl Room {
    fn random(r: &mut Random) -> Room {
        let open_weekdays: Vec<i32> = (1..=7).filter(|d| *d < 6 || r.chance(0.2)).collect();
        let open = r.int(7 * 12, 10 * 12) * 5;
        let close = r.int(14 * 12, 18 * 12) * 5;
        let mut room = Room {
            open_weekdays,
            open,
            close,
            closes_early: r.chance(0.15).then(|| close - 30),
            children: r.maybe(0.75, 0, 30),
            groups: (0..r.int(0, 2))
                .map(|_| Group {
                    ratio: if r.chance(0.1) { 0 } else { r.int(1, 14) },
                    nap: r.maybe(0.5, 1, 20),
                })
                .collect(),
            nap: r.chance(0.5).then(|| {
                let start = r.int(11 * 12, 13 * 12) * 5;
                (start, start + r.int(1, 24) * 5)
            }),
            lines: (0..r.int(0, 5)).map(|_| Line::random(r)).collect(),
        };
        // Now and then a gate, where only a line that can't be read says children or a ratio.
        if r.chance(0.1) {
            (room.children, room.groups) = (None, Vec::new());
            for line in room.lines.iter_mut().filter(|l| l.broken.is_none()) {
                (line.ratio, line.children) = (None, None);
                line.at_least = Some(r.int(1, 6));
            }
        }
        room
    }

    fn records(&self, day: i32) -> Value {
        let ids: Vec<Value> = (0..self.groups.len())
            .map(|i| Value::from(format!("g{i}")))
            .collect();
        let groups = self.groups.iter().zip(&ids).map(|(g, id)| {
            record(vec![
                ("id", id.clone()),
                ("childrenPerTeacher", count(g.ratio)),
                ("napChildrenPerTeacher", or_null(g.nap, count)),
            ])
        });
        let special = self.closes_early.map(|close| {
            record(vec![
                ("id", text("early")),
                ("date", date(day)),
                ("closeTime", time(close)),
            ])
        });
        let room = record(vec![
            ("id", text("r")),
            ("childCount", or_null(self.children, count)),
            ("ageGroupIds", list(ids.clone())),
            ("napStart", or_null(self.nap, |(start, _)| time(start))),
            ("napEnd", or_null(self.nap, |(_, end)| time(end))),
            (
                "needs",
                list((0..).zip(&self.lines).map(|(n, l)| l.value(n)).collect()),
            ),
        ]);
        record(vec![
            (
                "center",
                record(vec![
                    ("openTime", time(self.open)),
                    ("closeTime", time(self.close)),
                    (
                        "openWeekdays",
                        list(self.open_weekdays.iter().map(|d| count(*d)).collect()),
                    ),
                    ("specialDays", list(special.into_iter().collect())),
                ]),
            ),
            ("ageGroups", list(groups.collect())),
            ("rooms", list(vec![room])),
        ])
    }

    /// R65: a line for the day can't be read.
    fn broken_on(&self, day: i32) -> bool {
        self.lines
            .iter()
            .any(|l| l.broken.is_some() && l.for_day(day))
    }

    /// The people needed at a minute, by the words of R6, R9, R64 and R65; None is "?". Beside it, the children.
    fn plainly(
        &self,
        day: i32,
        minute: i32,
        only_always: bool,
        any_lines: bool,
    ) -> (Option<i32>, i32) {
        let closes = self.closes_early.unwrap_or(self.close);
        if !self.open_weekdays.contains(&weekday(day)) || minute < self.open || minute >= closes {
            return (Some(0), 0);
        }
        let now: Vec<&Line> = self
            .lines
            .iter()
            .filter(|l| l.broken.is_none() && l.for_day(day) && (!only_always || l.always()))
            .filter(|l| {
                l.start.is_none_or(|start| minute >= start) && l.end.is_none_or(|end| minute < end)
            })
            .collect();
        // The children: the lines in order of how few dates, how few minutes, then how many children.
        let mut counts: Vec<_> = now
            .iter()
            .filter_map(|l| l.children.map(|n| (l.rank(self), -n)))
            .collect();
        counts.sort_unstable();
        let own = self.children.unwrap_or(0);
        let children = counts.first().map_or(own, |(_, n)| -n);
        if self.broken_on(day) {
            return (None, children);
        }
        let least = now.iter().filter_map(|l| l.at_least).max().unwrap_or(0);
        // A gate: nothing that can be read says children or a ratio, on any day.
        let says = |l: &Line| l.broken.is_none() && (l.children.is_some() || l.ratio.is_some());
        if any_lines && own == 0 && self.groups.is_empty() && !self.lines.iter().any(says) {
            return (Some(least), children);
        }
        // One person at a time, until there are enough for every child.
        let people = |per: i32| (0..).find(|n| n * per >= children).unwrap();
        let only_a_ratio = |l: &&&Line| l.always() && l.at_least.is_none() && l.children.is_none();
        let usual: Vec<i32> = now
            .iter()
            .filter(only_a_ratio)
            .filter_map(|l| l.ratio)
            .collect();
        let mut asked: Vec<i32> = now
            .iter()
            .filter(|l| !only_a_ratio(l))
            .filter_map(|l| l.ratio)
            .map(people)
            .collect();
        let replaced = !asked.is_empty();
        let napping = self.nap.is_some_and(|(a, b)| minute >= a && minute < b);
        let groups: Vec<&Group> = self.groups.iter().filter(|g| g.ratio > 0).collect();
        for g in &groups {
            match g.nap.filter(|_| napping) {
                Some(nap) => asked.push(people(nap)),
                None if replaced => {}
                None if usual.is_empty() => asked.push(people(g.ratio)),
                None => asked.extend(usual.iter().map(|per| people(*per))),
            }
        }
        if groups.is_empty() && !replaced {
            asked.extend(usual.iter().map(|per| people(*per)));
        }
        let need = match asked.iter().max() {
            Some(_) if children == 0 => Some(0),
            Some(most) => Some(*most.max(&least)),
            // No ratio: "?", but nobody for no children where no age group is named.
            None if any_lines && children == 0 && self.groups.is_empty() => Some(0),
            None => None,
        };
        (need, children)
    }
}

fn minutes(time: &Value) -> i32 {
    let t = time.to_text();
    t[..2].parse::<i32>().unwrap() * 60 + t[3..].parse::<i32>().unwrap()
}

#[test]
fn r64_random_rooms_need_what_a_plain_sum_says_at_every_minute() {
    let mut r = Random(64);
    let (mut named, mut unknown, mut gates, mut changed) = (0, 0, 0, 0);
    let (mut broken, mut gates_beside_broken) = (0, 0);
    for n in 0..ROOMS {
        let room = Room::random(&mut r);
        let day = r.int(0, LAST);
        let data = room.records(day);
        let plan = ask("planDay", &[data, date(day)], &PlainOrder).unwrap();
        if plan.get("closed").truthy() {
            assert!(!room.open_weekdays.contains(&weekday(day)), "room {n}");
        }
        let place = plan.get("rooms").as_array().unwrap()[0].clone();
        let any_lines = !room.lines.is_empty();
        let mut most = 0;
        let mut asks_why = false;
        for stretch in place.get("required").as_array().unwrap() {
            let need = stretch.get("need").as_number().map(|n| n as i32);
            let by = stretch.get("by");
            for minute in minutes(&stretch.get("start"))..minutes(&stretch.get("end")) {
                let at = || format!("room {n}, day {day}, minute {minute}");
                let (plainly, children) = room.plainly(day, minute, false, any_lines);
                assert_eq!(need, plainly, "{}", at());
                most = most.max(children);
                asks_why |= plainly.is_none();
                // A line is named exactly where the need is other than the lines that are always so give.
                let (always, _) = room.plainly(day, minute, true, any_lines);
                assert_eq!(by.is_string(), plainly != always, "{}", at());
                if by.is_string() {
                    named += 1;
                    let line = &room.lines[by.to_text()[5..].parse::<usize>().unwrap()];
                    let then = line.start.is_none_or(|s| s <= minute)
                        && line.end.is_none_or(|e| minute < e);
                    assert!(then && line.for_day(day) && !line.always(), "{}", at());
                }
            }
        }
        assert_eq!(
            place.get("children").as_number(),
            Some(f64::from(most)),
            "room {n}"
        );
        let why = place.get("needUnknown");
        assert_eq!(why.is_string(), asks_why, "room {n}");
        let on_a_broken_day = asks_why && room.broken_on(day);
        assert_eq!(why.to_text() == "badNeedLine", on_a_broken_day, "room {n}");
        broken += i32::from(on_a_broken_day);
        // A gate on a day its broken line isn't for, though that line says children or a ratio.
        let says = |l: &Line| l.ratio.is_some() || l.children.is_some();
        let gate = room.groups.is_empty() && room.children.unwrap_or(0) == 0;
        let only_broken_say = room.lines.iter().any(says)
            && room.lines.iter().all(|l| l.broken.is_some() || !says(l));
        gates_beside_broken += i32::from(gate && only_broken_say && !asks_why);
        unknown += i32::from(asks_why);
        gates += i32::from(any_lines && room.groups.is_empty() && !asks_why);
        changed += i32::from(any_lines);
    }
    // The rooms were worth asking about.
    assert!(named > 50_000 && unknown > 100 && gates > 100 && changed > 1_500);
    assert!(broken > 100 && gates_beside_broken > 20);
}
