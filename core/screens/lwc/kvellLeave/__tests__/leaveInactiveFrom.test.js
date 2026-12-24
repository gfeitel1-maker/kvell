import { recordCheck, absenceRows, recordSearchShown } from '../leaveAbsences';
import { activeTeachers } from '../leaveShared';
import { readFrom } from '../leaveRequests';
import { acceptPlan } from 'c/kvellAcceptPlan';
import { teachersInRoom } from 'c/kvellMessages';
import { smallCenter } from 'kvell-test/testCenters';

// R5 (D153): a teacher not returning is inactive from the new school year's first day, Jan 4, 2027,
// and still active on the days before it. Each screen that acts on a date judges that date. Every name is invented.
const FIRST = '2027-01-04';
const BEFORE = '2026-12-30';
const AFTER = '2027-01-06';

function data() {
    const d = smallCenter();
    d.teachers = d.teachers.map((t) => (t.id === 't-ben' ? { ...t, inactiveFrom: FIRST, email: 'ben@center.test' } : t));
    d.center = { ...d.center, absenceReasons: ['Sick'] };
    d.requests = [];
    d.range = { from: '2026-12-01', to: '2027-01-31' };
    return d;
}

describe('R5 a leaver judged on the date in question, not today', () => {
    test('R5 LEAVE-1 recording an absence: chosen on a day before their first inactive day, refused on or after it', () => {
        const d = data();
        const check = (date) => recordCheck({ teacherId: 't-ben', date, wholeDay: true }, null, { data: d, words: d.words, isHeld: () => true, need: () => {} });
        expect(check(BEFORE).errors).toEqual({});
        expect(Object.keys(check(AFTER).errors)).toEqual(['teacherId']);
        expect(activeTeachers(d.teachers, BEFORE).map((t) => t.id)).toContain('t-ben');
        expect(activeTeachers(d.teachers, FIRST).map((t) => t.id)).not.toContain('t-ben');
    });

    test('R5 an absence is marked "(inactive)" by its own day', () => {
        const d = data();
        const rows = absenceRows([{ id: 'a1', teacherId: 't-ben', date: BEFORE }, { id: 'a2', teacherId: 't-ben', date: AFTER }], d.teachers, { words: d.words });
        expect(rows.map((r) => [r.id, r.teacher])).toEqual([['a2', 'Ben Sample (inactive)'], ['a1', 'Ben Sample']]);
        expect([recordSearchShown(null, 't-ben', null, d.teachers, BEFORE), recordSearchShown(null, 't-ben', null, d.teachers, AFTER)]).toEqual(['Ben Sample', 'Ben Sample (inactive)']);
    });

    test('R5 LEAVE-10 Accept takes a request from a day before it and refuses one from it on', () => {
        const draft = { teacherId: 't-ben', reason: 'Sick', endDate: '', wholeDay: true, start: '', end: '' };
        expect(acceptPlan(data(), { id: 'rq' }, { ...draft, startDate: BEFORE }).errors).toEqual([]);
        expect(acceptPlan(data(), { id: 'rq' }, { ...draft, startDate: AFTER }).errors.map((e) => e.field)).toEqual(['teacherId']);
    });

    test('R5 MSG-48 a room\'s teachers on a day chosen; LEAVE-1 a pasted request is matched by its day', () => {
        const d = data();
        expect(teachersInRoom(d, 'r-tod', { day: '2026-12-28' })).toEqual(['t-ana', 't-ben']);
        expect(teachersInRoom(d, 'r-tod', { day: FIRST })).toEqual(['t-ana']);
        expect(readFrom('From: Ben Sample <ben@center.test>\nOut sick', BEFORE, d, ['Sick']).teacherId).toBe('t-ben');
        expect(readFrom('From: Ben Sample <ben@center.test>\nOut sick', AFTER, d, ['Sick']).teacherId ?? '').not.toBe('t-ben');
    });
});

describe('R5 a request judged by its own days (D153)', () => {
    test('R5 LEAVE-1 a pasted request is matched by the day it asks for, not the day it arrived', () => {
        const d = data();
        // Arrived before the first day, asking for a day after it: not matched.
        expect(readFrom('From: Ben Sample <ben@center.test>\nOut on Jan 6, 2027', BEFORE, d, ['Sick']).teacherId).toBeNull();
        // Arrived after it, asking for a day before it: matched.
        expect(readFrom('From: Ben Sample <ben@center.test>\nOut on Dec 30, 2026', AFTER, d, ['Sick']).teacherId).toBe('t-ben');
    });

    test('R5 LEAVE-11 a request running past the day they stop records only the days before it, and says so', () => {
        const draft = { teacherId: 't-ben', reason: 'Sick', startDate: '2026-12-30', endDate: '2027-01-06', wholeDay: true, start: '', end: '' };
        const p = acceptPlan(data(), { id: 'rq' }, draft);
        expect(p.errors).toEqual([]);
        expect(p.changes.filter((c) => c.kind === 'absence').map((c) => c.record.date)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
        expect(p.done).toBe('Time off: Wed, Dec 30 to Fri, Jan 1; 2 closed days skipped, 3 days from Mon, Jan 4 skipped: Ben Sample is inactive from then.');
    });
});

describe('R5 a shared address and closed days (D153)', () => {
    test('R5 LEAVE-1 an address a former teacher also had matches the one active on the request\'s day', () => {
        const d = data();
        d.teachers = d.teachers.map((t) =>
            t.id === 't-ana' ? { ...t, email: 'room@center.test' } : t.id === 't-cara' ? { ...t, email: 'room@center.test', inactiveFrom: '2026-12-01' } : t
        );
        expect(readFrom('From: room@center.test\nOut on Dec 30, 2026', BEFORE, d, ['Sick']).teacherId).toBe('t-ana');
        // Before Cara stopped, the address is both of theirs: nobody is guessed.
        expect(readFrom('From: room@center.test\nOut on Nov 30, 2026', '2026-11-25', d, ['Sick']).teacherId).toBeNull();
    });

    test('R5 LEAVE-11 closed days are counted as closed before days they are inactive', () => {
        const d = data();
        d.teachers = d.teachers.map((t) => (t.id === 't-ben' ? { ...t, inactiveFrom: '2027-01-02' } : t));
        const p = acceptPlan(d, { id: 'rq' }, { teacherId: 't-ben', reason: 'Sick', startDate: '2026-12-30', endDate: '2027-01-06', wholeDay: true, start: '', end: '' });
        expect(p.done).toBe('Time off: Wed, Dec 30 to Fri, Jan 1; 2 closed days skipped, 3 days from Sat, Jan 2 skipped: Ben Sample is inactive from then.');
    });
});

describe('DATA-68 someone whose first day is still to come', () => {
    const later = () => ({ ...data(), teachers: data().teachers.map((t) => (t.id === 't-ben' ? { ...t, inactiveFrom: null, firstDay: FIRST } : t)) });

    test('DATA-68 LEAVE-1 they can be recorded absent from their first day on, and are never marked "(inactive)"', () => {
        const d = later();
        expect(activeTeachers(d.teachers, BEFORE).map((t) => t.id)).not.toContain('t-ben');
        expect(activeTeachers(d.teachers, FIRST).map((t) => t.id)).toContain('t-ben');
        expect(absenceRows([{ id: 'a1', teacherId: 't-ben', date: BEFORE }], d.teachers, { words: d.words })[0].teacher).toBe('Ben Sample');
        expect(recordSearchShown(null, 't-ben', null, d.teachers, BEFORE)).toBe('Ben Sample');
    });

    test('DATA-68 LEAVE-10 Accept before their first day is refused with the day they start; from it on it is taken', () => {
        const draft = { teacherId: 't-ben', reason: 'Sick', endDate: '', wholeDay: true, start: '', end: '' };
        expect(acceptPlan(later(), { id: 'rq' }, { ...draft, startDate: BEFORE }).errors).toEqual([
            { field: 'startDate', text: 'Ben Sample starts Mon, Jan 4. Enter that day or a later one as the first day.' }
        ]);
        expect(acceptPlan(later(), { id: 'rq' }, { ...draft, startDate: FIRST }).errors).toEqual([]);
    });

    test('DATA-68 LEAVE-16 Record absence before their first day is refused with the day they start, on the date', () => {
        const d = later();
        const check = (teacherId, date) => recordCheck({ teacherId, date, wholeDay: true }, null, { data: d, words: d.words, isHeld: () => true, need: () => {} }).errors;
        expect(check('t-ben', BEFORE)).toEqual({ date: 'Ben Sample starts Mon, Jan 4. Enter that day or a later one.' });
        expect(check('t-ben', FIRST)).toEqual({});
        expect(check('', BEFORE)).toEqual({ teacherId: 'Choose who is absent.' });
    });

    test('DATA-68 LEAVE-1 a request with no day yet is matched to them, and to nobody who has left; one for a day before their first is not', () => {
        const d = later();
        const from = (text, center = d) => readFrom(`From: Ben Sample <ben@center.test>\n${text}`, BEFORE, center, ['Sick']).teacherId ?? null;
        expect(from('I need a day off soon')).toBe('t-ben');
        expect(from('Out on Jan 6, 2027')).toBe('t-ben');
        expect(from('Out on Dec 31, 2026')).toBeNull();
        expect(from('I need a day off soon', { ...d, teachers: d.teachers.map((t) => (t.id === 't-ben' ? { ...t, firstDay: null, inactiveFrom: '2026-12-01' } : t)) })).toBeNull();
    });
});
