// R47 (D195, D197, D204): what a time-off request runs into. Every name is invented.
import { requestChecks } from 'kvell-test/testRules';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';

const SATURDAY = '2026-12-12';
const TUESDAY = '2026-12-08';
const WEDNESDAY = '2026-12-09';

// Ana and Bo share Toddlers on Mondays to Wednesdays, 7:00 to 3:00; Dov is in Pre-K, 10:00 to 6:00.
const center = (settings = {}, more = {}) => {
    const data = smallCenter();
    const days = [1, 2, 3];
    return {
        ...data,
        center: { ...data.center, openTime: '07:00', openWeekdays: [1, 2, 3, 4, 5], ...settings },
        usualBlocks: [
            ...days.map((w) => ({ id: `a${w}`, teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: w, start: '07:00', end: '15:00' })),
            ...days.map((w) => ({ id: `b${w}`, teacherId: 't-bo', kind: 'room', roomId: 'r-tod', weekday: w, start: '07:00', end: '15:00' })),
            ...days.map((w) => ({ id: `d${w}`, teacherId: 't-dov', kind: 'room', roomId: 'r-pre', weekday: w, start: '10:00', end: '18:00' }))
        ],
        teachers: [
            ...data.teachers.filter((t) => !['t-ana', 't-bo', 't-dov'].includes(t.id)),
            { id: 't-ana', name: 'Ana Quill', role: 'lead', active: true },
            { id: 't-bo', name: 'Bo Thistle', role: 'assistant', active: true },
            { id: 't-dov', name: 'Dov Marsh', role: 'lead', active: true }
        ],
        absences: [],
        ...more
    };
};
const ask = (startDate, extra = {}) => ({ teacherId: 't-ana', startDate, endDate: null, start: null, end: null, sick: false, ...extra });
const checks = (data, request, sent = null) => requestChecks(data, request, sent).map((c) => ({ ...c }));

describe('R47 the checks on a time-off request', () => {
    test('R47 FORM-23 a request whose every day is closed runs into that alone, and the form refuses it', () => {
        expect(checks(center({ noticeHours: 48 }), ask(SATURDAY, { endDate: '2026-12-13' }), { date: SATURDAY, time: '09:00' }))
            .toEqual([{ check: 'closed', refuses: true }]);
        // A closed special day for the whole center closes it; one for some rooms doesn't.
        const shut = { specialDays: [{ id: 's1', date: MONDAY, label: 'Snow day', closed: true }] };
        expect(checks(center(shut), ask(MONDAY))).toEqual([{ check: 'closed', refuses: true }]);
        const rooms = { specialDays: [{ id: 's1', date: MONDAY, label: 'Painting', closed: true, roomIds: ['r-tod'] }] };
        expect(checks(center(rooms), ask(MONDAY))).toEqual([]);
        // With one open day among them, it isn't closed.
        expect(checks(center(), ask('2026-12-11', { endDate: '2026-12-13' }))).toEqual([]);
    });

    test('R47 D204 a no-new-time-off day is noted with its dates; the form refuses it, except sick time', () => {
        const marked = { specialDays: [{ id: 'n1', date: TUESDAY, label: 'Inspection', noNewTimeOff: true, repeatUntil: '2026-12-15' }] };
        expect(checks(center(marked), ask(MONDAY, { endDate: WEDNESDAY }))).toEqual([{ check: 'noNewTimeOff', dates: [TUESDAY], refuses: true }]);
        expect(checks(center(marked), ask(MONDAY, { endDate: '2026-12-16' }))).toEqual([{ check: 'noNewTimeOff', dates: [TUESDAY, '2026-12-15'], refuses: true }]);
        expect(checks(center(marked), ask(TUESDAY, { sick: true }))).toEqual([{ check: 'noNewTimeOff', dates: [TUESDAY], refuses: false }]);
        expect(checks(center(marked), ask(WEDNESDAY))).toEqual([]);
    });

    test('R47 D197 too little notice is noted with the whole hours given, counted to the start of its first open day; never for sick time', () => {
        const data = center({ noticeHours: 30 });
        // Sent Sunday 9:00 for Monday from the opening at 7:00: 22 hours.
        expect(checks(data, ask(MONDAY), { date: '2026-12-06', time: '09:00' })).toEqual([{ check: 'notice', hours: 22, refuses: true }]);
        // From its own start time, 1:00 PM: 28 hours.
        expect(checks(data, ask(MONDAY, { start: '13:00', end: '15:00' }), { date: '2026-12-06', time: '09:00' })).toEqual([{ check: 'notice', hours: 28, refuses: true }]);
        // Sent Saturday 9:00: 46 hours, enough. A first day that's closed counts from the next open one.
        expect(checks(data, ask(MONDAY), { date: '2026-12-05', time: '09:00' })).toEqual([]);
        expect(checks(data, ask('2026-12-06', { endDate: MONDAY }), { date: '2026-12-06', time: '09:00' })).toEqual([{ check: 'notice', hours: 22, refuses: true }]);
        // Once it has begun, 0. Sick time, no notice set, or no time sent: nothing.
        expect(checks(data, ask(MONDAY), { date: MONDAY, time: '10:00' })).toEqual([{ check: 'notice', hours: 0, refuses: true }]);
        expect(checks(data, ask(MONDAY, { sick: true }), { date: MONDAY, time: '10:00' })).toEqual([]);
        expect(checks(center(), ask(MONDAY), { date: MONDAY, time: '10:00' })).toEqual([]);
        expect(checks(data, ask(MONDAY), null)).toEqual([]);
        // No opening time: from midnight.
        expect(checks(center({ noticeHours: 30, openTime: null }), ask(MONDAY), { date: '2026-12-06', time: '09:00' })).toEqual([{ check: 'notice', hours: 15, refuses: true }]);
    });

    test('R47 D197 another teacher in the room out then is a note, only when the center notes it, and never refuses', () => {
        const away = { absences: [{ id: 'x1', teacherId: 't-bo', date: TUESDAY, start: null, end: null }] };
        expect(checks(center({ noteRoomOut: true }, away), ask(MONDAY, { endDate: WEDNESDAY }))).toEqual([{ check: 'roomOut', roomIds: ['r-tod'], refuses: false }]);
        expect(checks(center({}, away), ask(MONDAY, { endDate: WEDNESDAY }))).toEqual([]);
        // Not the same day, or an absence that doesn't meet the time asked for: nothing.
        expect(checks(center({ noteRoomOut: true }, away), ask(MONDAY))).toEqual([]);
        const morning = { absences: [{ id: 'x1', teacherId: 't-bo', date: TUESDAY, start: '07:00', end: '09:00' }] };
        expect(checks(center({ noteRoomOut: true }, morning), ask(TUESDAY, { start: '12:00', end: '15:00' }))).toEqual([]);
        expect(checks(center({ noteRoomOut: true }, morning), ask(TUESDAY, { start: '08:00', end: '15:00' }))).toEqual([{ check: 'roomOut', roomIds: ['r-tod'], refuses: false }]);
        // Someone out of another room, or a request with no teacher: nothing.
        const dov = { absences: [{ id: 'x1', teacherId: 't-dov', date: TUESDAY, start: null, end: null }] };
        expect(checks(center({ noteRoomOut: true }, dov), ask(TUESDAY))).toEqual([]);
        expect(checks(center({ noteRoomOut: true }, away), ask(TUESDAY, { teacherId: null }))).toEqual([]);
    });

    test('R47 the checks come in order, and a request with no first day runs into nothing', () => {
        const data = center({ noticeHours: 30, noteRoomOut: true, specialDays: [{ id: 'n1', date: TUESDAY, label: 'Inspection', noNewTimeOff: true }] },
            { absences: [{ id: 'x1', teacherId: 't-bo', date: TUESDAY }] });
        expect(checks(data, ask(TUESDAY), { date: MONDAY, time: '12:00' }).map((c) => c.check)).toEqual(['noNewTimeOff', 'notice', 'roomOut']);
        expect(checks(data, ask(null))).toEqual([]);
        expect(checks(data, ask('soon'))).toEqual([]);
        // An end before the start is the first day alone; more than 60 days on are left out.
        expect(checks(data, ask(MONDAY, { endDate: '2026-12-01' })).map((c) => c.check)).toEqual([]);
        const far = center({ specialDays: [{ id: 'n1', date: '2027-03-01', label: 'Far', noNewTimeOff: true }] });
        expect(checks(far, ask(MONDAY, { endDate: '2027-03-31' }))).toEqual([]);
    });
});

describe('R47 a day that takes no new time off, in the day\'s plan', () => {
    test('R47 R11 one that changes no hours is no problem and leaves the day as it is; one with nothing at all still is', async () => {
        const { planDay } = await import('kvell-test/testRules');
        const kinds = (data) => planDay(data, TUESDAY).problems.filter((p) => p.recordKind === 'specialDay').map((p) => p.kind);
        const marked = center({ specialDays: [{ id: 'n1', date: TUESDAY, label: 'Inspection', noNewTimeOff: true }] });
        expect(kinds(marked)).toEqual([]);
        expect(planDay(marked, TUESDAY).hours).toEqual(planDay(center(), TUESDAY).hours);
        expect(kinds(center({ specialDays: [{ id: 'n1', date: TUESDAY, label: 'Nothing' }] }))).toEqual(['nothingToChange']);
    });
});
