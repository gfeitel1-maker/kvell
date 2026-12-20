/**
 * The engine's invariants (T5, docs/engineering/tickets.md): what must hold of the rules' answers for any
 * center, checked on made-up centers varied from a seed, so they are tested apart from the case files
 * (which pin answers one by one) and from the random comparison (which pins them as fingerprints).
 * A center is the benchmark's small one (scripts/engineering/centers.js) with, per seed, part-day time
 * off, extra covers and meetings added on 5-minute marks. Every name is invented; the same seed gives
 * the same center.
 */
import { dayHours, planDay, usualHours, usualHoursOf } from 'c/kvellRules';
import { sizedCenter } from './centers';

const DATES = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'];
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];

/** A small fast generator of numbers from 0 to 1 (mulberry32), from a seed. */
function randomFrom(seed) {
    let a = seed >>> 0;
    const next = () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
    return { int, pick: (list) => list[int(0, list.length - 1)], next };
}

const time = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** A stretch on 5-minute marks inside the day, at least 15 minutes long. */
function stretch(r) {
    const start = r.int(7 * 12 + 6, 16 * 12) * 5;
    return [time(start), time(Math.min(17 * 60 + 30, start + r.int(3, 36) * 5))];
}

/** The small center, varied by `seed`: part-day time off, covers by anyone, meetings. */
function variedCenter(seed) {
    const r = randomFrom(seed);
    const data = sizedCenter(6, 14);
    const ids = data.teachers.map((t) => t.id);
    const rooms = data.rooms.map((x) => x.id);
    const absences = [];
    const covers = [];
    const meetings = [];
    for (const date of DATES) {
        for (let k = 0; k < r.int(1, 4); k++) {
            const [start, end] = r.next() < 0.5 ? [null, null] : stretch(r);
            absences.push({ id: `x-ab-${date}-${k}`, teacherId: r.pick(ids), date, start, end, reason: r.pick(['Sick', 'Personal']) });
        }
        for (let k = 0; k < r.int(0, 4); k++) {
            const [start, end] = stretch(r);
            covers.push({ id: `x-cv-${date}-${k}`, teacherId: r.pick(ids), roomId: r.pick(rooms), date, start, end });
        }
        for (let k = 0; k < r.int(0, 2); k++) {
            const [start, end] = stretch(r);
            meetings.push({ id: `x-mt-${date}-${k}`, teacherId: r.pick(ids), name: 'Staff meeting', weekday: null, repeats: 'dates', dates: [date], start, end });
        }
    }
    // A substitute with no usual week, in on covers only: their hours are all "as needed".
    const sub = { id: 't-sub', name: 'Substitute Example', role: 'substitute', active: true, qualifiedLead: false };
    for (const date of DATES) {
        const [start, end] = stretch(r);
        covers.push({ id: `x-cv-${date}-sub`, teacherId: sub.id, roomId: r.pick(rooms), date, start, end });
    }
    const inMonth = (x) => DATES.includes(x.date);
    return { ...data, teachers: [...data.teachers, sub], absences: [...data.absences.filter(inMonth), ...absences], covers: [...data.covers.filter(inMonth), ...covers], meetings };
}

/** The same list in another order, from a seed. */
function shuffled(list, seed) {
    const r = randomFrom(seed);
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
        const j = r.int(0, i);
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

/** Every id given another name, everywhere it is used (a fixed prefix, so names still sort alike). */
function renamed(data) {
    const id = (x) => (x == null ? x : `z-${x}`);
    const one = (rec, keys) => Object.fromEntries(Object.entries(rec).map(([k, v]) => [k, keys.includes(k) ? (Array.isArray(v) ? v.map(id) : id(v)) : v]));
    return {
        ...data,
        ageGroups: data.ageGroups.map((x) => one(x, ['id'])),
        rooms: data.rooms.map((x) => one(x, ['id', 'ageGroupIds'])),
        teachers: data.teachers.map((x) => one(x, ['id'])),
        usualBlocks: data.usualBlocks.map((x) => one(x, ['id', 'teacherId', 'roomId'])),
        absences: data.absences.map((x) => one(x, ['id', 'teacherId'])),
        covers: data.covers.map((x) => one(x, ['id', 'teacherId', 'roomId', 'standsInFor'])),
        meetings: data.meetings.map((x) => one(x, ['id', 'teacherId']))
    };
}

/** A day's hours keyed by teacher, the ids given back their first names. */
const byTeacher = (hours, unname = (x) => x) =>
    Object.fromEntries(hours.map((h) => [unname(h.teacherId), { ...h, teacherId: unname(h.teacherId), timeOut: h.timeOut.map((t) => ({ ...t, absenceId: unname(t.absenceId) })).sort((a, b) => a.absenceId.localeCompare(b.absenceId)) }]));
const sum = (list) => list.reduce((a, b) => a + b, 0);

describe('R60 a day\'s hours: what holds for any center (T5)', () => {
    test('R60 the varied centers hold what the checks need: time off, work beyond the usual day, someone in a meeting', () => {
        const all = SEEDS.flatMap((seed) => DATES.flatMap((date) => dayHours(variedCenter(seed), date)));
        expect([all.some((h) => h.timeOut.length), all.some((h) => h.beyond > 0), all.some((h) => h.asNeeded > 0), all.some((h) => h.breakLostMinutes > 0)]).toEqual([true, true, true, true]);
        const meetingsRead = SEEDS.some((seed) => DATES.some((date) => planDay(variedCenter(seed), date).teachers.some((t) => t.segments.some((g) => g.meetingId))));
        expect(meetingsRead).toBe(true);
    });

    test.each(SEEDS)('R60 seed %i: every amount a whole number of 5-minute steps, none negative, none past the day', (seed) => {
        const data = variedCenter(seed);
        for (const date of DATES) {
            for (const h of dayHours(data, date)) {
                const amounts = [h.worked, h.break, h.usual, h.beyond, h.asNeeded, ...h.timeOut.map((t) => t.minutes)];
                for (const m of amounts) expect([h.teacherId, date, Number.isInteger(m) && m >= 0 && m % 5 === 0]).toEqual([h.teacherId, date, true]);
                // Every stretch falls within the center's day, 7:30 to 5:30.
                expect(h.worked + h.break).toBeLessThanOrEqual(10 * 60);
            }
        }
    });

    test.each(SEEDS)('R60 seed %i: beyond never more than worked; as needed only for someone with no usual day, and then all they worked', (seed) => {
        const data = variedCenter(seed);
        for (const date of DATES) {
            for (const h of dayHours(data, date)) {
                expect(h.beyond).toBeLessThanOrEqual(h.worked);
                if (h.asNeeded > 0) expect([h.usual, h.beyond, h.asNeeded]).toEqual([0, 0, h.worked]);
            }
        }
    });

    test.each(SEEDS)('R60 seed %i: a break is lost only to a cover or a meeting, with its minutes and what took it, never on a plain day (D230)', (seed) => {
        const data = variedCenter(seed);
        const plain = { ...data, absences: [], covers: [], meetings: [] };
        for (const date of DATES) {
            for (const h of dayHours(data, date)) {
                expect([h.teacherId, h.breakLost, h.breakLostTo.length > 0]).toEqual([h.teacherId, h.breakLostMinutes > 0, h.breakLostMinutes > 0]);
                for (const to of h.breakLostTo) expect(['cover', 'meeting']).toContain(to);
                expect(h.breakLostMinutes % 5).toBe(0);
            }
            for (const h of dayHours(plain, date)) expect([h.teacherId, h.breakLostMinutes, h.breakLostTo]).toEqual([h.teacherId, 0, []]);
        }
    });

    test.each(SEEDS)('R60 seed %i: time out never more than the usual day it took from', (seed) => {
        const data = variedCenter(seed);
        for (const date of DATES) {
            for (const h of dayHours(data, date)) expect(sum(h.timeOut.map((t) => t.minutes))).toBeLessThanOrEqual(h.usual);
        }
    });

    test.each(SEEDS)('R60 seed %i: a day with no covers, meetings or time off is the usual day exactly: worked is usual, nothing beyond', (seed) => {
        const data = { ...variedCenter(seed), absences: [], covers: [], meetings: [] };
        for (const date of DATES) {
            for (const h of dayHours(data, date)) expect([h.teacherId, h.worked, h.beyond, h.timeOut]).toEqual([h.teacherId, h.usual, 0, []]);
        }
    });

    test.each(SEEDS)('R60 seed %i: time off added never adds worked time, and never changes the usual day', (seed) => {
        const data = variedCenter(seed);
        const r = randomFrom(seed * 31);
        for (const date of DATES) {
            const before = byTeacher(dayHours(data, date));
            const who = r.pick(data.teachers).id;
            const [start, end] = r.next() < 0.5 ? [null, null] : stretch(r);
            const after = byTeacher(dayHours({ ...data, absences: [...data.absences, { id: 'x-more', teacherId: who, date, start, end, reason: 'Sick' }] }, date));
            for (const [id, h] of Object.entries(after)) {
                expect([id, h.worked <= (before[id]?.worked ?? 0)]).toEqual([id, true]);
                expect([id, h.usual]).toEqual([id, before[id]?.usual ?? 0]);
            }
        }
    });

    test.each(SEEDS)('R60 seed %i: the records\' order changes nothing', (seed) => {
        const data = variedCenter(seed);
        const mixed = { ...data, teachers: shuffled(data.teachers, seed), usualBlocks: shuffled(data.usualBlocks, seed + 1), absences: shuffled(data.absences, seed + 2), covers: shuffled(data.covers, seed + 3), meetings: shuffled(data.meetings, seed + 4), rooms: shuffled(data.rooms, seed + 5) };
        for (const date of DATES) expect(byTeacher(dayHours(mixed, date))).toEqual(byTeacher(dayHours(data, date)));
    });

    test.each(SEEDS)('R60 seed %i: the records\' ids change nothing but themselves', (seed) => {
        const data = variedCenter(seed);
        const unname = (x) => x.replace(/^z-/, '');
        for (const date of DATES) expect(byTeacher(dayHours(renamed(data), date), unname)).toEqual(byTeacher(dayHours(data, date)));
    });
});

describe('R46 usual hours: what holds for any center (T5, T8)', () => {
    test.each(SEEDS)('R46 seed %i: everyone asked at once gets the answers each gets asked alone, in the order asked, a closed day too', (seed) => {
        // Wednesday the 9th closed by a special day, though everyone has usual blocks then.
        const records = () => {
            const data = variedCenter(seed);
            return { ...data, center: { ...data.center, specialDays: [{ id: 'sd-closed', date: '2026-12-09', label: 'Closed', closed: true }] } };
        };
        for (const date of [...DATES, '2026-12-12']) {
            const ids = [...records().teachers.map((t) => t.id).reverse(), 't-nobody'];
            // Each from its own copy of the records, so no answer kept for one is read for the other.
            const alone = ids.map((id) => usualHours(records(), id, date));
            expect(usualHoursOf(records(), ids, date)).toEqual(alone);
            expect([date, alone.some(Boolean)]).toEqual([date, !['2026-12-09', '2026-12-12'].includes(date)]);
        }
    });
});

describe('R1 the day planned: what holds for any center (T5)', () => {
    test.each(SEEDS)('R1 seed %i: the same records give the same plan, asked once or again, in any order', (seed) => {
        const data = variedCenter(seed);
        const copy = structuredCloneOf(data);
        const mixed = { ...data, teachers: shuffled(data.teachers, seed), usualBlocks: shuffled(data.usualBlocks, seed + 1), absences: shuffled(data.absences, seed + 2), covers: shuffled(data.covers, seed + 3), meetings: shuffled(data.meetings, seed + 4) };
        const problems = (plan) => plan.problems.map((p) => JSON.stringify(p)).sort();
        const where = (plan) => Object.fromEntries(plan.teachers.map((t) => [t.teacherId, t.segments]));
        const rooms = (plan) => Object.fromEntries(plan.rooms.map((x) => [x.roomId, x]));
        for (const date of DATES) {
            const plan = planDay(data, date);
            expect(planDay(copy, date)).toEqual(plan);
            const again = planDay(mixed, date);
            expect([problems(again), where(again), rooms(again)]).toEqual([problems(plan), where(plan), rooms(plan)]);
        }
    });

    test.each(SEEDS)('R1 seed %i: someone out all day, even with a cover given to them, is in no room', (seed) => {
        const data = variedCenter(seed);
        let checked = 0;
        for (const date of DATES) {
            const plan = planDay(data, date);
            const outAllDay = new Set(data.absences.filter((a) => a.date === date && !a.start && !a.end).map((a) => a.teacherId));
            for (const t of plan.teachers.filter((x) => outAllDay.has(x.teacherId))) {
                checked++;
                expect([date, t.teacherId, t.segments.filter((g) => g.roomId || g.roomIds?.length)]).toEqual([date, t.teacherId, []]);
            }
        }
        expect(checked).toBeGreaterThan(0);
    });
});

/** A deep copy that shares nothing with the first (Jest has no structuredClone). */
function structuredCloneOf(data) {
    return JSON.parse(JSON.stringify(data));
}
