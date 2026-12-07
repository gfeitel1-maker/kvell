import { timeRange, hourMarks, daySummary, needsAttention, problemStretches, problemWords, needsText, shownColumns, fillColumns, dayStrip, clockIn, weekDays, spoken, coverRemovedText, alsoCoverTimes, closedDayText } from 'c/kvellGrid';
import { clock } from 'c/kvellDateTime';
import { nextOpenDay, planDay } from 'c/coverageRules';
import { smallCenter, leadCenter, MONDAY } from '../../../../../../preview/testCenters';
import { needUnknownWords } from 'c/kvellGrid';
import { NEED_UNKNOWN_REASONS } from 'c/coverageRules';

describe('R6 R12 R28 why a need is unknown: the plan says, the screens only word it', () => {
    test.each([
        ['badCount', "the child count can't be worked out", 'the child count needs fixing'],
        ['badStaffCount', "the staff it needs can't be worked out", 'the number of staff it needs must be a whole number'],
        ['unclearNeed', "the staff it needs can't be worked out", 'give it either how many staff it needs or an age group with how many children'],
        ['invalidRatio', "the ratio can't be worked out", 'the ratio needs fixing'],
        ['noAgeGroup', 'it has no age group', 'it has no age group; choose its age group'],
        ['missingAgeGroup', "its age group isn't on the list", "its age group isn't on the list; choose another"],
        [undefined, "it can't be worked out", 'check its setup']
    ])('%s is worded for Coverage and for Today', (reason, why, fix) => {
        expect(needUnknownWords({ needUnknown: reason }, {})).toEqual({ why, fix });
    });

    test('every reason the rules give has its words, in the center\'s words', () => {
        for (const reason of NEED_UNKNOWN_REASONS) expect(needUnknownWords({ needUnknown: reason }, {}).fix).not.toBe('check its setup');
        expect(needUnknownWords({ needUnknown: 'missingAgeGroup' }, { ageGroup: 'class' }).why).toBe("its class isn't on the list");
        expect(needUnknownWords({ needUnknown: 'unclearNeed' }, { ageGroup: 'age band' }).fix).toBe('give it either how many staff it needs or an age band with how many children');
        expect(needUnknownWords({ needUnknown: 'invalidRatio' }, { ratio: 'rule' }).fix).toBe('the rule needs fixing');
    });
});

const block = (id, teacherId, kind, start, end, roomId) => ({ id, teacherId, kind, roomId, weekday: 1, start, end });

describe('room column layout', () => {
    test('SHOW-10 time is shown and read the American way', () => {
        expect(clock('07:30')).toBe('7:30 AM');
        expect(clock('12:00')).toBe('12:00 PM');
        expect(clock('00:05')).toBe('12:05 AM');
        expect(clock('24:00')).toBe('12:00 AM');
        expect(spoken('13:05', '18:00')).toBe('1:05 PM to 6:00 PM');
    });

    test('SHOW-12 the drawn span is whole hours around opening hours and anyone outside them, with a line each half hour', () => {
        const data = smallCenter({ covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '18:00', end: '18:30' }] });
        const range = timeRange(planDay(data, MONDAY));
        expect(range).toEqual({ start: 7 * 60, end: 19 * 60 });
        const marks = hourMarks(range);
        expect(marks.labels.map((h) => h.label)).toEqual(['7 AM', '8 AM', '9 AM', '10 AM', '11 AM', '12 PM', '1 PM', '2 PM', '3 PM', '4 PM', '5 PM', '6 PM']);
        expect(marks.lines.slice(0, 2).map((l) => l.className)).toEqual(['line line_half', 'line line_hour']);
        expect(timeRange(null)).toEqual({ start: 7 * 60, end: 18 * 60 });
        const early = smallCenter({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: null, end: null }] });
        early.usualBlocks = [...early.usualBlocks, block('b8', 't-cara', 'break', '06:30', '06:45')];
        expect(timeRange(planDay(early, MONDAY))).toEqual({ start: 6 * 60, end: 18 * 60 });
    });

    test('the day summary counts rooms under, rooms with no lead, unknown needs, teachers absent and covers', () => {
        const data = leadCenter({
            absences: [{ id: 'a1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00' }],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '13:00', end: '14:00' }]
        });
        const plan = planDay(data, MONDAY);
        expect(daySummary(plan)).toEqual({ roomsUnder: 1, roomsNoLead: 1, roomsUnknown: 0, teachersAbsent: 1, teachersCovering: 1 });
        expect(plan.rooms.map((r) => [r.roomId, needsAttention(r)])).toEqual([['r-pre', true], ['r-tod', false]]);
    });

    test('problem stretches split where the kind of problem changes, and read in words', () => {
        const data = leadCenter({ absences: [
            { id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '10:00' },
            { id: 'a2', teacherId: 't-ana', date: MONDAY, start: '09:00', end: '09:30' }
        ], rooms: leadCenter().rooms.map((r) => (r.id === 'r-tod' ? { ...r, childCount: 12 } : r)) });
        const planned = planDay(data, MONDAY).rooms.find((r) => r.roomId === 'r-tod');
        const stretches = problemStretches(planned, { start: 420, end: 1080 });
        expect(stretches.slice(0, 3)).toEqual([
            { start: '07:00', end: '09:00', short: 1, uniform: true, noLead: false, unknown: false, have: 2, need: 3 },
            { start: '09:00', end: '09:30', short: 3, uniform: true, noLead: true, unknown: false, have: 0, need: 3 },
            { start: '09:30', end: '12:30', short: 2, uniform: false, noLead: false, unknown: false, have: null, need: null }
        ]);
        // U15: the count first, as the grid shows it, then how many under; "up to" where the count changes.
        expect(stretches.slice(0, 3).map((p) => problemWords(p, planned))).toEqual(['2 of 3 (1 under)', '0 of 3 (3 under), no lead', 'up to 2 under']);
        expect(problemWords({ short: 1, uniform: true }, planned, { under: 'short' })).toBe('1 short');
        const unknown = leadCenter();
        unknown.rooms = unknown.rooms.map((r) => (r.id === 'r-pre' ? { ...r, childCount: -1 } : r));
        const bad = planDay(unknown, MONDAY).rooms.find((r) => r.roomId === 'r-pre');
        expect(problemStretches(bad, { start: 420, end: 1080 }).map((p) => problemWords(p, bad))).toEqual(["Need unknown: the child count can't be worked out"]);
        const noGroup = leadCenter();
        noGroup.rooms = noGroup.rooms.map((r) => (r.id === 'r-pre' ? { ...r, ageGroupIds: [] } : r));
        const ratio = planDay(noGroup, MONDAY).rooms.find((r) => r.roomId === 'r-pre');
        expect(problemWords(problemStretches(ratio, { start: 420, end: 1080 })[0], ratio, { ageGroup: 'class' })).toBe('Need unknown: it has no class');
        const badRatio = leadCenter();
        badRatio.ageGroups = badRatio.ageGroups.map((g) => ({ ...g, childrenPerTeacher: 0 }));
        const rule = planDay(badRatio, MONDAY).rooms.find((r) => r.roomId === 'r-pre');
        expect(problemWords(problemStretches(rule, { start: 420, end: 1080 })[0], rule, { ratio: 'rule' })).toBe("Need unknown: the rule can't be worked out");
    });
});

describe('ACT-18 what is said once a cover is removed', () => {
    const pending = { teacher: 'Avery Elmstead', room: 'Infants 3', start: '10:45', end: '11:15' };

    test('removed, in the center\'s words, naming the day when given', () => {
        expect(coverRemovedText(pending, { ok: true })).toBe('Removed: Avery Elmstead is no longer covering Infants 3, 10:45 AM to 11:15 AM.');
        expect(coverRemovedText({ ...pending, on: ' on Tuesday, December 8' }, { ok: true }, { covering: 'subbing' }))
            .toBe('Removed: Avery Elmstead is no longer subbing Infants 3 on Tuesday, December 8, 10:45 AM to 11:15 AM.');
    });

    test('refused, with the refusal\'s own words, or a plain reason when it has none', () => {
        expect(coverRemovedText(pending, { ok: false, error: ' insufficient access rights on object id. ' }))
            .toBe("Cover for Avery Elmstead in Infants 3 wasn't removed: insufficient access rights on object id.");
        expect(coverRemovedText(pending, { ok: false, error: null }, { cover: 'sub' }))
            .toBe("Sub for Avery Elmstead in Infants 3 wasn't removed: it could not be removed.");
    });
});

describe('SHOW-3 what a room needs, and SHOW-29 which rooms are in view', () => {
    const planned = (required, hours = { open: '07:00', close: '18:00' }) => ({ hours, required });
    const need = (n, start, end) => ({ need: n, start, end });
    const nap = { napStart: '12:30', napEnd: '14:30' };

    test('one need, a need that drops (or rises) at nap, never "X to Y", which is kept for ratios', () => {
        expect(needsText(planned([need(0, '00:00', '07:00'), need(2, '07:00', '18:00')]))).toBe('Needs 2');
        const napping = planned([need(2, '07:00', '12:30'), need(1, '12:30', '14:30'), need(2, '14:30', '18:00')]);
        expect(needsText(napping, undefined, nap)).toBe('Needs 2, 1 at nap');
        expect(needsText(napping, { nap: 'rest' }, nap)).toBe('Needs 2, 1 at rest');
        expect(needsText(planned([need(1, '07:00', '12:30'), need(2, '12:30', '14:30')]), undefined, nap)).toBe('Needs 1, 2 at nap');
        expect(needsText(napping)).toBe('Needs up to 2');
        expect(needsText(planned([need(1, '07:00', '09:00'), need(3, '09:00', '12:30'), need(2, '12:30', '14:30')]), undefined, nap)).toBe('Needs up to 3');
        expect(needsText(planned([need(null, '07:00', '18:00')]))).toBe('Needs ?');
        expect(needsText(planned([need(0, '07:00', '18:00')]), { teachers: 'staff' })).toBe('Needs no staff');
        expect(needsText(planned([], null))).toBe('Closed today');
    });

    test('the rooms wholly in view as the grid scrolls sideways; nothing said when all fit or the width is unknown', () => {
        expect(shownColumns({ scrollLeft: 0, width: 64 + 104 * 10 + 50, count: 30 })).toEqual({ first: 1, last: 10, count: 30 });
        expect(shownColumns({ scrollLeft: 104 * 20 + 10, width: 64 + 104 * 10, count: 30 })).toEqual({ first: 22, last: 30, count: 30 });
        expect(shownColumns({ scrollLeft: 0, width: 64 + 50, count: 30 })).toEqual({ first: 1, last: 1, count: 30 });
        expect(shownColumns({ scrollLeft: 0, width: 64 + 104 * 3, count: 3 })).toBeNull();
        expect(shownColumns({ scrollLeft: 0, width: 0, count: 3 })).toBeNull();
        expect(shownColumns({ scrollLeft: 0, width: 500, count: 0 })).toBeNull();
    });
});

describe('SHOW-33 whole columns and SHOW-31 the day strip and now', () => {
    test('columns fill the width as whole columns; the rooms in view follow columns of any width', () => {
        expect(fillColumns(0, 5)).toBe(104);
        expect(fillColumns(64 + 100, 5)).toBe(104);
        expect(fillColumns(64 + 300, 2)).toBe(150);
        expect(fillColumns(64 + 1000, 30)).toBe(111.11);
        expect(fillColumns(64 + 1000, 0)).toBe(104);
        expect(shownColumns({ scrollLeft: 0, width: 64 + 520 + 104, count: 3, widths: [520, 104, 104] })).toEqual({ first: 1, last: 2, count: 3 });
        expect(shownColumns({ scrollLeft: 520, width: 64 + 208, count: 3, widths: [520, 104, 104] })).toEqual({ first: 2, last: 3, count: 3 });
    });

    test('a day strip joins stretches under that meet, marks closed hours, and says the day in words', () => {
        const range = { start: 420, end: 1080 };
        const seg = (from, to, kind) => ({ from, to, under: kind === 'under', closed: kind === 'closed', className: `seg kv-mark-${kind}` });
        const day = dayStrip([seg(420, 450, 'closed'), seg(450, 540, 'ok'), seg(540, 600, 'under'), seg(600, 630, 'under'), seg(630, 1080, 'ok')], range, { under: 'short' });
        expect(day).toEqual({
            parts: [
                { key: 'closed-420', className: 'kv-strip-closed', style: 'left:0%;width:4.5%' },
                { key: 'under-540', className: 'kv-strip-under', style: 'left:18.2%;width:13.6%' }
            ],
            words: 'Short 9:00 AM to 10:30 AM.'
        });
        expect(dayStrip([seg(420, 1080, 'closed')], range).words).toBe('Closed today.');
        expect(dayStrip([seg(420, 1080, 'unknown')], range).words).toBe('Need unknown.');
        expect(dayStrip([seg(420, 1080, 'ok')], range).words).toBe('Covered all day.');
        expect(dayStrip([seg(420, 500, 'under'), seg(600, 700, 'under')], range).words).toBe('Under 7:00 AM to 8:20 AM and 10:00 AM to 11:40 AM.');
    });

    test('the clock at the center now, in its time zone, or the browser\'s when that isn\'t usable', () => {
        const at = Date.UTC(2026, 11, 7, 15, 20);
        expect(clockIn('America/New_York', at)).toBe('10:20');
        expect(clockIn('UTC', at)).toBe('15:20');
        expect(clockIn('Not/AZone', at)).toMatch(/^\d\d:\d\d$/);
        expect(clockIn(undefined, at)).toMatch(/^\d\d:\d\d$/);
    });

    test('ROOMS-8 TEACH-13 a week shows the center\'s open days: Monday to Friday unless it says otherwise, every day when none are usable', () => {
        expect(weekDays(undefined)).toEqual([1, 2, 3, 4, 5]);
        expect(weekDays({ openWeekdays: ['6', 1, 1, 3, 9, 'x'] })).toEqual([1, 3, 6]);
        expect(weekDays({ openWeekdays: [] })).toEqual([1, 2, 3, 4, 5, 6, 7]);
    });
});

describe('ACT-65 the same teacher for the room\'s other times under', () => {
    // Ben is out 9:00 to 10:00 and 3:00 to 4:00 (Toddlers short twice); Cara floats all day.
    const twice = (extra = {}) => smallCenter({
        absences: [
            { id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '10:00' },
            { id: 'a2', teacherId: 't-ben', date: MONDAY, start: '15:00', end: '16:00' }
        ],
        ...extra
    });
    const covered = twice({ covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' }] });

    test('ACT-65 only the room\'s times under that the facts show the teacher free for: on shift and in no room the whole time', () => {
        expect(alsoCoverTimes(covered, planDay(covered, MONDAY), 'r-tod', 't-cara')).toEqual([{ start: '15:00', end: '16:00' }]);
        // Dov is in Pre-K then: not free, so nothing is offered with him.
        expect(alsoCoverTimes(covered, planDay(covered, MONDAY), 'r-tod', 't-dov')).toEqual([]);
        // A time that would take Cara's break is never offered.
        const busy = twice({ covers: covered.covers, usualBlocks: [...covered.usualBlocks, block('k1', 't-cara', 'break', '15:30', '16:00')] });
        expect(alsoCoverTimes(busy, planDay(busy, MONDAY), 'r-tod', 't-cara')).toEqual([]);
        // A room not in the plan, or no plan, offers nothing.
        expect(alsoCoverTimes(covered, planDay(covered, MONDAY), 'r-gone', 't-cara')).toEqual([]);
        expect(alsoCoverTimes(covered, undefined, 'r-tod', 't-cara')).toEqual([]);
    });
});

describe('SHOW-107 SHOW-108 a closed day in one sentence, and the next day the center opens (D104)', () => {
    const SATURDAY = '2026-12-12';
    const center = (extra = {}) => smallCenter({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], ...extra } });

    test('SHOW-107 why it is closed: a special day\'s name, else the weekday the center never opens', () => {
        // The words after the sentence, on today ("Today is a closed day. …").
        const closedDayWhy = (data, date) => closedDayText(data, date, date).replace(/^Today is a closed day\.\s?/, '');
        expect(closedDayWhy(center(), SATURDAY)).toBe("The center doesn't open on Saturdays.");
        const labor = center({ specialDays: [{ id: 's1', date: MONDAY, closed: true, label: ' Labor Day ' }, { id: 's2', date: MONDAY, closed: true, roomIds: ['r-pre'], label: 'Pre-K trip' }] });
        expect(closedDayWhy(labor, MONDAY)).toBe('Labor Day.');
        expect(closedDayWhy(center({ specialDays: [{ id: 's3', date: MONDAY, closed: true }] }), MONDAY)).toBe('');
        expect(closedDayWhy(center({ specialDays: [{ id: 's4', date: '2026-12-13', closed: true }] }), '2026-12-13')).toBe("The center doesn't open on Sundays.");
        expect(closedDayWhy(center(), MONDAY)).toBe('');
        expect(closedDayWhy(undefined, SATURDAY)).toBe("The center doesn't open on Saturdays.");
    });

    test('SHOW-107 "Today is a closed day." on today, the full date on any other day, in the center\'s word', () => {
        expect(closedDayText(center(), SATURDAY, SATURDAY)).toBe("Today is a closed day. The center doesn't open on Saturdays.");
        const labor = center({ specialDays: [{ id: 's1', date: MONDAY, closed: true, label: 'Labor Day' }] });
        expect(closedDayText(labor, MONDAY, SATURDAY)).toBe('Monday, December 7 is a closed day. Labor Day.');
        const words = { ...center(), words: { closedDay: 'inservice day' } };
        expect(closedDayText(words, SATURDAY, MONDAY)).toBe("Saturday, December 12 is an inservice day. The center doesn't open on Saturdays.");
    });

    test('SHOW-108 the next open day skips weekends and closed special days; none in a year is null', () => {
        expect(nextOpenDay(center(), SATURDAY)).toBe('2026-12-14');
        expect(nextOpenDay(center({ specialDays: [{ id: 's1', date: '2026-12-14', closed: true }] }), SATURDAY)).toBe('2026-12-15');
        expect(nextOpenDay(center(), MONDAY)).toBe('2026-12-08');
        expect(nextOpenDay(center({ openWeekdays: [1], specialDays: [{ id: 's2', date: '2026-12-14', repeatUntil: '2027-12-31', closed: true }] }), SATURDAY)).toBeNull();
    });
});
