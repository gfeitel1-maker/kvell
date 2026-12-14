/**
 * Random made-up centers for the comparison (compare.mjs): records shaped as docs/data.md says (every
 * list a list, every record a record), with the values inside drawn wide: times off the 5-minute marks or
 * not times at all, counts that are text, negative or not numbers, weekdays sent as text, dates that
 * aren't dates, repeated ids, missing fields, inactive teachers and rooms, special days and programs.
 * Days are busy, as a real week is: most teachers work every weekday in a home room with a break; some
 * days several teachers are out, for the whole day or part of it, with covers and stand-ins (one of whom
 * may be out too), covers into programs, and times on :05 and :10. `misshape` then breaks a few of them
 * as records can't arrive from Kvell (an entry that is null, a list missing or sent as text, a record
 * that is a number), for the rule in core/engine/rules/cases/README.md ("Misshapen records").
 * Every name is made up.
 *
 * The same seed gives the same centers, so a difference found once can be found again.
 */

/** A small fast generator of numbers from 0 to 1 (mulberry32), from a seed. */
export function randomFrom(seed) {
    let a = seed >>> 0;
    const next = () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
    const pick = (list) => list[Math.floor(next() * list.length)];
    const chance = (p) => next() < p;
    return { next, int, pick, chance };
}

const FIRST = ['Ana', 'ana', 'Ben', 'Cara', 'Dov', 'Eli', 'Zoë', 'Zoe', 'José', 'Noa', 'Ari', 'Sub 2', 'Sub 10', 'Sub 1', 'Ítalo', 'Łucja', 'Oren-Lee', "O'Neil", 'Maya', '  Bo ', 'bo', 'Tal', 'Yael', 'רות', 'Ørjan', 'Ægir', 'Straße', 'van Dyk', 'Émile', '10th Float', 'Ray 2b', 'Ray 02'];
const LAST = ['Example', 'Sample', 'Float', 'Test', 'Madeup', 'Placeholder', ''];
const ROOM_NAMES = ['Room 2', 'Room 10', 'room 1', 'Bees', 'Toddlers', 'Threes 2', 'Pre-K', 'Infants A', 'Infants a', 'Twos', 'Garden', ''];
const PROGRAM_NAMES = ['After-School Club', 'Club 2', 'Club 10', 'Swim', 'Art', 'Pre-K trip', ''];
const ROLES = ['lead', 'assistant', 'float', 'substitute', 'admin', undefined];

const pad = (n) => String(n).padStart(2, '0');

/** A time: mostly on the half hour within the day, sometimes off the marks or not a time. */
function timeFrom(r, lo = 6 * 60, hi = 19 * 60) {
    if (r.chance(0.02)) return r.pick(['7:00', '25:00', '', 'noon', '09:60', '24:00', '00:00', 900, null]);
    let m = lo + r.int(0, Math.floor((hi - lo) / 15)) * 15;
    if (r.chance(0.15)) m += r.pick([5, 10]);
    else if (r.chance(0.03)) m += r.pick([1, 2, 3]);
    return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

function stretchFrom(r, lo, hi) {
    const a = timeFrom(r, lo, hi);
    let b = timeFrom(r, lo, hi);
    if (typeof a === 'string' && typeof b === 'string' && b <= a && r.chance(0.85)) [b] = [`${pad(Math.min(23, Number(a.slice(0, 2)) + r.int(1, 4)))}:${a.slice(3)}`];
    return [a, b];
}

/** A date from the first day on, within `days`. */
export function dateFrom(first, days, r) {
    const d = new Date(`${first}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + r.int(0, days - 1));
    return d.toISOString().slice(0, 10);
}

function idFrom(r, prefix, n) {
    // Mostly plain ids; now and then a repeated one, a number or a blank, as records can arrive.
    if (r.chance(0.01)) return r.pick([`${prefix}1`, 7, '', undefined]);
    return `${prefix}${n}`;
}

function count(r) {
    return r.chance(0.08) ? r.pick(['12', ' 9 ', 'ten', -2, 3.5, NaN, Infinity, '', null, undefined, '1e3']) : r.int(0, 24);
}

/** One made-up center, with dates around `first` (a Monday) for `days` days. */
export function centerFrom(r, first, days) {
    const date = () => dateFrom(first, days, r);
    const ageGroups = Array.from({ length: r.int(1, 4) }, (_, i) => ({
        id: idFrom(r, 'ag', i),
        name: r.pick(['Infants', 'Toddlers', 'Twos', 'Threes', 'Pre-K']),
        childrenPerTeacher: r.chance(0.08) ? r.pick([0.5, 0, '4', NaN, Infinity, -1, null]) : r.pick([3, 4, 5, 6, 8, 10, 12]),
        ...(r.chance(0.4) ? { napChildrenPerTeacher: r.chance(0.1) ? r.pick([0, '6', NaN]) : r.pick([6, 8, 12]) } : {})
    }));
    const groupIds = ageGroups.map((g) => g.id);
    const rooms = Array.from({ length: r.int(1, 6) }, (_, i) => {
        const room = {
            id: idFrom(r, 'r', i),
            name: r.pick(ROOM_NAMES),
            displayOrder: r.chance(0.5) ? r.int(0, 5) : undefined,
            childCount: count(r),
            ageGroupIds: r.chance(0.05) ? [] : Array.from({ length: r.int(1, 2) }, () => (r.chance(0.05) ? 'ag-missing' : r.pick(groupIds)))
        };
        if (r.chance(0.15)) room.active = r.chance(0.5) ? false : true;
        if (r.chance(0.25)) [room.napStart, room.napEnd] = stretchFrom(r, 12 * 60, 15 * 60);
        if (r.chance(0.2)) room.openTime = timeFrom(r, 6 * 60, 9 * 60);
        if (r.chance(0.2)) room.closeTime = timeFrom(r, 15 * 60, 19 * 60);
        return room;
    });
    const roomIds = rooms.map((x) => x.id);
    const teachers = Array.from({ length: r.int(2, 12) }, (_, i) => {
        const t = { id: idFrom(r, 't', i), name: r.chance(0.03) ? r.pick([undefined, null, 5]) : `${r.pick(FIRST)} ${r.pick(LAST)}`.trimEnd(), role: r.pick(ROLES) };
        if (r.chance(0.1)) t.active = r.chance(0.6) ? false : true;
        if (r.chance(0.08)) t.inactiveFrom = r.chance(0.8) ? date() : r.pick(['soon', '2026-02-30']);
        return t;
    });
    const teacherIds = teachers.map((t) => t.id);
    const programs = Array.from({ length: r.chance(0.5) ? r.int(1, 3) : 0 }, (_, i) => {
        const [start, end] = stretchFrom(r, 9 * 60, 18 * 60);
        const p = { id: idFrom(r, 'p', i), name: r.pick(PROGRAM_NAMES), start, end };
        if (r.chance(0.5)) p.roomId = r.chance(0.8) ? r.pick(roomIds) : 'r-missing';
        else if (r.chance(0.7)) p.place = r.pick(['Gym', ' Library ', '']);
        const way = r.int(0, 9);
        if (way < 4) p.staffNeeded = count(r);
        else if (way < 8) [p.ageGroupId, p.childCount] = [r.chance(0.9) ? r.pick(groupIds) : 'ag-missing', count(r)];
        else if (way < 9) [p.staffNeeded, p.ageGroupId] = [2, r.pick(groupIds)];
        if (r.chance(0.1)) p.active = false;
        return p;
    });
    const programIds = programs.map((p) => p.id);
    const programDays = Array.from({ length: programs.length ? r.int(1, 5) : 0 }, (_, i) => {
        const d = { id: idFrom(r, 'pd', i), programId: r.chance(0.9) ? r.pick(programIds) : 'p-missing', date: date() };
        if (r.chance(0.3)) d.repeatUntil = r.chance(0.85) ? dateFrom(d.date, 40, r) : r.pick(['later', '2026-01-01']);
        if (r.chance(0.2)) d.skippedDates = [date()];
        if (r.chance(0.3)) [d.start, d.end] = stretchFrom(r, 9 * 60, 18 * 60);
        return d;
    });
    const specialDays = Array.from({ length: r.chance(0.5) ? r.int(1, 3) : 0 }, (_, i) => {
        const d = { id: idFrom(r, 'sd', i), date: date(), label: r.pick(['Staff day', 'Snow day', '', ' Holiday ', undefined]) };
        const way = r.int(0, 4);
        if (way === 0) d.closed = true;
        else if (way === 1) d.closeTime = timeFrom(r, 11 * 60, 17 * 60);
        else if (way === 2) d.openTime = timeFrom(r, 7 * 60, 11 * 60);
        else if (way === 3) [d.openTime, d.closeTime] = stretchFrom(r, 6 * 60, 19 * 60);
        if (r.chance(0.3)) d.roomIds = [r.chance(0.9) ? r.pick(roomIds) : 'r-missing'];
        if (r.chance(0.3)) d.repeatUntil = r.chance(0.85) ? dateFrom(d.date, 40, r) : 'not a date';
        if (r.chance(0.15)) d.skippedDates = [date()];
        return d;
    });
    const usualBlocks = [];
    let b = 0;
    for (const teacherId of teacherIds) {
        const roomId = r.pick(roomIds);
        // Most teachers: every weekday in their home room, with a break (and now and then planning time).
        if (r.chance(0.75)) {
            const start = r.pick(['07:00', '07:30', '08:00', '08:05', '06:30']);
            const end = r.pick(['15:00', '16:00', '17:00', '18:00', '15:10']);
            const rest = r.pick(['11:30', '12:00', '12:30', '13:05']);
            for (let weekday = 1; weekday <= 5; weekday++) {
                if (r.chance(0.08)) continue;
                usualBlocks.push({ id: idFrom(r, 'b', b++), teacherId, kind: 'room', roomId, start, end, weekday });
                usualBlocks.push({ id: idFrom(r, 'b', b++), teacherId, kind: 'break', start: rest, end: `${rest.slice(0, 3)}${pad(Number(rest.slice(3)) + 30 > 59 ? 55 : Number(rest.slice(3)) + 30)}`, weekday });
                if (r.chance(0.2)) usualBlocks.push({ id: idFrom(r, 'b', b++), teacherId, kind: 'planning', start: '14:00', end: '14:30', weekday });
            }
        }
        for (let n = r.int(0, 5); n > 0; n--) {
            const kind = r.pick(['room', 'room', 'room', 'break', 'planning', 'onShift', 'available']);
            const [start, end] = kind === 'break' || kind === 'planning' ? stretchFrom(r, 11 * 60, 14 * 60) : stretchFrom(r, 6 * 60, 19 * 60);
            const block = { id: idFrom(r, 'b', b++), teacherId: r.chance(0.02) ? 't-unknown' : teacherId, kind, start, end, weekday: r.chance(0.05) ? r.pick(['1', ' 3 ', 0, 8, 'Mon', null]) : r.int(1, 5) };
            if (kind === 'room') block.roomId = r.chance(0.85) ? roomId : r.pick(roomIds.concat(['r-missing']));
            if (r.chance(0.12)) block.effectiveFrom = r.chance(0.9) ? date() : 'someday';
            if (r.chance(0.12)) block.effectiveUntil = date();
            if (r.chance(0.1)) {
                block.repeats = 'dates';
                block.dates = r.chance(0.5) ? [date(), date()] : `${date()}, ${date()};${r.chance(0.1) ? ' nope' : ''}`;
                if (r.chance(0.5)) block.weekday = null;
            } else if (r.chance(0.04)) block.repeats = r.pick(['every2', 'every4', 'monthly', '', null]);
            usualBlocks.push(block);
            if (r.chance(0.04)) usualBlocks.push({ ...block, id: idFrom(r, 'b', b++) });
        }
    }
    const absences = Array.from({ length: r.int(0, 4) }, (_, i) => {
        const a = { id: idFrom(r, 'a', i), teacherId: r.chance(0.97) ? r.pick(teacherIds) : 't-unknown', date: date(), reason: 'made up' };
        if (r.chance(0.5)) [a.start, a.end] = stretchFrom(r, 6 * 60, 19 * 60);
        return a;
    });
    // A hard day or two: several teachers out on one date, some all day, some for part of it.
    for (let day = r.int(0, 2); day > 0; day--) {
        const when = date();
        for (let n = r.int(2, 4); n > 0; n--) {
            const a = { id: idFrom(r, 'a', absences.length), teacherId: r.pick(teacherIds), date: when };
            if (r.chance(0.5)) [a.start, a.end] = r.pick([['09:00', '11:00'], ['12:05', '15:00'], ['07:00', '09:10'], ['14:00', '18:00']]);
            absences.push(a);
        }
    }
    const covers = Array.from({ length: r.int(0, 6) }, (_, i) => {
        const [start, end] = stretchFrom(r, 6 * 60, 19 * 60);
        const c = { id: idFrom(r, 'c', i), teacherId: r.pick(teacherIds), date: date(), start, end };
        if (programIds.length && r.chance(0.25)) {
            c.programId = r.pick(programIds);
            if (r.chance(0.15)) c.roomId = r.pick(roomIds);
        } else c.roomId = r.chance(0.95) ? r.pick(roomIds) : 'r-missing';
        if (r.chance(0.15)) c.standsInFor = r.pick(teacherIds);
        return c;
    });
    // Covers meeting an absence, a break or a closed room on the same day, as a busy week brings.
    for (const a of absences) {
        if (r.chance(0.5)) covers.push({ id: idFrom(r, 'c', covers.length), teacherId: r.chance(0.7) ? a.teacherId : r.pick(teacherIds), date: a.date, start: '09:00', end: '12:00', roomId: r.pick(roomIds), ...(r.chance(0.3) ? { standsInFor: a.teacherId } : {}) });
        // A stand-in who is out that day too, for part of it or all of it.
        const others = absences.filter((x) => x.date === a.date && x.teacherId !== a.teacherId);
        if (others.length && r.chance(0.4)) covers.push({ id: idFrom(r, 'c', covers.length), teacherId: r.pick(others).teacherId, date: a.date, start: '08:00', end: '16:00', roomId: r.pick(roomIds), standsInFor: a.teacherId });
    }
    // Covers into programs on the days they run; now and then the teacher is out that day, so a stand-in
    // has a piece of the day in a program to take.
    for (const d of programDays) {
        if (!r.chance(0.5)) continue;
        const teacherId = r.pick(teacherIds);
        covers.push({ id: idFrom(r, 'c', covers.length), teacherId, date: d.date, start: d.start ?? '10:00', end: d.end ?? '12:00', programId: d.programId, ...(r.chance(0.1) ? { roomId: r.pick(roomIds) } : {}) });
        if (r.chance(0.4)) absences.push({ id: idFrom(r, 'a', absences.length), teacherId, date: d.date });
    }
    for (const d of specialDays) {
        if (r.chance(0.5)) covers.push({ id: idFrom(r, 'c', covers.length), teacherId: r.pick(teacherIds), date: d.date, start: '10:00', end: '16:00', roomId: d.roomIds?.[0] ?? r.pick(roomIds) });
    }
    const overrides = Array.from({ length: r.chance(0.3) ? r.int(1, 3) : 0 }, (_, i) => {
        const [start, end] = stretchFrom(r, 6 * 60, 19 * 60);
        return { id: idFrom(r, 'o', i), roomId: r.chance(0.9) ? r.pick(roomIds) : 'r-missing', date: date(), start, end, by: r.pick(['Admin Example', undefined, 3]), note: r.pick(['Fewer children', '', undefined]) };
    });
    const center = { openTime: r.chance(0.9) ? r.pick(['07:00', '06:30', '08:00', '07:30']) : r.pick([undefined, '07:03', 'seven']), closeTime: r.chance(0.9) ? r.pick(['18:00', '17:30', '18:30']) : r.pick([undefined, '24:00', '18:02']), specialDays };
    if (r.chance(0.2)) center.openWeekdays = r.pick([[1, 2, 3, 4, 5, 6], ['1', '2', '3', '4', '5'], [1, 3, 5], [], ['x'], [7, 1, 1]]);
    if (r.chance(0.2)) center.leadRequired = true;
    return { center, ageGroups, rooms, teachers, usualBlocks, absences, covers, overrides, programs, programDays };
}

/**
 * Breaks a center's records as they can't arrive from Kvell, a few ways at once: an entry that is null
 * or undefined (or a number, or a text) in a list, a list missing or sent as something else, the center
 * or its special days missing or the wrong kind, a special day's rooms the wrong kind. Changes the records
 * in place and answers the breaks it made, each a word: compare.mjs allows Rust to refuse where JavaScript
 * answers only when every break is a list sent as text (`listAsText`, a deliberate difference).
 */
export function misshape(r, data) {
    const LISTS = ['teachers', 'rooms', 'ageGroups', 'usualBlocks', 'absences', 'covers', 'overrides', 'programs', 'programDays'];
    const breaks = [];
    // Lists sent as text (the one deliberate difference) are kept apart from every other break, so a
    // refusal Rust makes on another break is never put down to them.
    if (r.chance(0.3)) {
        for (let n = r.int(1, 2); n > 0; n--) {
            const way = r.int(0, 2);
            if (way === 0) data[r.pick(LISTS)] = r.pick(['', 'abc']);
            else if (way === 1) data.center = { ...data.center, specialDays: 'sd' };
            else if (Array.isArray(data.center?.specialDays) && data.center.specialDays[0]) data.center.specialDays[0] = { ...data.center.specialDays[0], roomIds: 'r1' };
            else data[r.pick(LISTS)] = 'abc';
            breaks.push('listAsText');
        }
        return breaks;
    }
    for (let n = r.int(1, 3); n > 0; n--) {
        const list = r.pick(LISTS);
        const way = r.int(0, 9);
        if (way < 5 && Array.isArray(data[list])) {
            const entry = r.pick([null, null, undefined, 5, 'x']);
            data[list].splice(r.int(0, data[list].length), 0, entry);
            breaks.push(entry === null || entry === undefined ? 'entryMissing' : 'entryNotARecord');
        } else if (way < 7) {
            delete data[list];
            breaks.push('listMissing');
        } else if (way < 8) {
            data[list] = r.pick([7, {}, true]);
            breaks.push('listNotAList');
        } else if (way < 9) {
            const center = r.pick([null, undefined, 'x', 5, 'specialDays']);
            if (center === 'specialDays') {
                const days = r.pick([null, [null], 5]);
                data.center = { ...data.center, specialDays: days };
                breaks.push(days === null ? 'listMissing' : Array.isArray(days) ? 'entryMissing' : 'listNotAList');
            } else {
                data.center = center;
                breaks.push('centerNotARecord');
            }
        } else if (Array.isArray(data.center?.specialDays) && data.center.specialDays[0]) {
            const roomIds = r.pick([null, [null], 5]);
            data.center.specialDays[0] = { ...data.center.specialDays[0], roomIds };
            breaks.push(roomIds === null ? 'listMissing' : Array.isArray(roomIds) ? 'entryMissing' : 'listNotAList');
        } else {
            delete data[list];
            breaks.push('listMissing');
        }
    }
    return breaks;
}
