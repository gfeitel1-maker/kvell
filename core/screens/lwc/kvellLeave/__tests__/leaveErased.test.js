import { recordCheck, absenceRows } from '../leaveAbsences';
import { activeTeachers } from '../leaveShared';
import { readFrom, requestDetail } from '../leaveRequests';
import { acceptPlan } from 'c/kvellAcceptPlan';
import { teachersInRoom } from 'c/kvellMessages';
import { switchable } from 'c/kvellShiftSwitch';
import { breakLines } from 'c/kvellEarlyBreaks';
import { start } from 'c/kvellAutosave';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage } from 'kvell-test/testSupport';
import { render, $$, showAbsences, center } from './leaveKit';

// TEACH-670 (HIST-29): a person erased is still active on the days before they left (so past weeks count them,
// TEACH-671), but no list of people to choose from offers them, and nothing of theirs opens to change. Ben left on
// Tuesday, Dec 8 and was erased; Monday, Dec 7 is a day he still worked. Every name is invented.
const LEFT = '2026-12-08';
function data() {
    const d = smallCenter();
    d.teachers = d.teachers.map((t) => (t.id === 't-ben' ? { id: 't-ben', name: 'Former teacher', role: 'assistant', active: true, inactiveFrom: LEFT, erased: true } : t));
    d.center = { ...d.center, absenceReasons: ['Sick'] };
    d.requests = [];
    d.range = { from: '2026-12-01', to: '2027-01-31' };
    return d;
}

describe('TEACH-670 an erased person is never offered to choose, even on a day they worked', () => {
    test('TEACH-670 Record absence and a request\'s teacher (activeTeachers) leave them out, and a new absence for them is refused', () => {
        const d = data();
        expect(activeTeachers(d.teachers, MONDAY).map((t) => t.id)).toEqual(['t-ana', 't-cara', 't-dov']);
        const check = recordCheck({ teacherId: 't-ben', date: MONDAY, wholeDay: true }, null, { data: d, words: d.words, isHeld: () => true, need: () => {} });
        expect(Object.keys(check.errors)).toEqual(['teacherId']);
    });

    test('TEACH-670 a pasted request is never matched to them, and Accept refuses them', () => {
        const d = data();
        d.teachers = d.teachers.map((t) => (t.id === 't-ben' ? { ...t, email: 'gone@center.test' } : t));
        expect(readFrom('From: Former teacher <gone@center.test>\nOut on Dec 7, 2026', MONDAY, d, ['Sick']).teacherId ?? null).toBeNull();
        const draft = { teacherId: 't-ben', reason: 'Sick', endDate: '', wholeDay: true, start: '', end: '', startDate: MONDAY };
        expect(acceptPlan(d, { id: 'rq' }, draft).errors.map((e) => e.field)).toEqual(['teacherId']);
    });

    test('TEACH-670 a message\'s room of people, Switch hours and an early closure\'s breaks leave them out', () => {
        const d = data();
        expect(teachersInRoom(d, 'r-tod', { day: MONDAY })).toEqual(['t-ana']);
        expect(switchable(d, MONDAY).map((p) => p.id)).not.toContain('t-ben');
        const withBreak = { ...d, usualBlocks: [...d.usualBlocks, { id: 'bb', teacherId: 't-ben', kind: 'break', weekday: 1, start: '12:00', end: '12:30' }] };
        expect(breakLines(withBreak, MONDAY).flatMap((l) => l.people.map((p) => p.teacherId))).not.toContain('t-ben');
    });
});

describe('TEACH-670 nothing of an erased person\'s opens to change', () => {
    test('TEACH-670 their absences are listed with nothing to choose; others\' still open', () => {
        const d = data();
        const rows = absenceRows([{ id: 'a1', teacherId: 't-ben', date: MONDAY }, { id: 'a2', teacherId: 't-ana', date: MONDAY }], d.teachers, { words: d.words });
        expect(rows.map((r) => [r.id, r.teacher, r.locked])).toEqual([['a2', 'Ana Example', false], ['a1', 'Former teacher', true]]);
    });

    test('TEACH-670 their request, even set aside, can\'t be changed, accepted or set aside', () => {
        const d = data();
        const ctx = { teachers: d.teachers, words: d.words, reasonNames: ['Sick'], requests: [], data: d };
        const parts = { req: start({}), plan: null, checked: [], teacher: null, saving: false, separateDays: () => false };
        const theirs = { id: 'rq1', teacherId: 't-ben', status: 'setAside', text: 'Out', source: 'form', checked: true };
        expect(requestDetail(theirs, {}, ctx, parts)).toMatchObject({ editable: false, showActions: false });
        expect(requestDetail({ ...theirs, teacherId: 't-ana' }, {}, ctx, parts)).toMatchObject({ editable: true, showActions: true });
    });
});

describe('TEACH-670 Time off shows an erased person\'s absences read only', () => {
    afterEach(() => {
        clearPage();
    });

    test('TEACH-670 their absence row has nothing to choose, and choosing it opens nothing', async () => {
        const d = center();
        d.teachers = d.teachers.map((t) => (t.id === 't-ben' ? { id: 't-ben', name: 'Former teacher', role: 'assistant', active: true, inactiveFrom: LEFT, erased: true } : t));
        const el = render(d);
        await flush();
        await showAbsences(el);
        const row = $$(el, '[data-section="absences"] tr[data-id="a-1"]')[0];
        expect(row.querySelector('[data-locked]').textContent).toBe('Former teacher');
        expect(Boolean(row.querySelector('button'))).toBe(false);
        const before = $$(el, '[data-panel="record"]').length;
        row.click();
        await flush();
        expect($$(el, '[data-panel="record"]').length).toBe(before);
        expect($$(el, '[data-section="absences"] tr[data-id] button[data-action="change"]').length).toBeGreaterThan(0);
    });
});
