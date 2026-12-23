import { createElement } from 'lwc';
import KvellTeacherWeek from 'c/kvellTeacherWeek';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage, barButton } from 'kvell-test/testSupport';

// TEACH-670 (D282): the week of someone whose details were erased stays readable, with nothing to act on.
// Today is Monday 7 December 2026. Every name is invented.
const TUESDAY = '2026-12-08';

function center(person = {}) {
    const data = smallCenter({
        usualBlocks: [
            { id: 'm1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '08:00', end: '12:00' },
            { id: 'm2', teacherId: 't-ana', kind: 'break', weekday: 1, start: '10:00', end: '10:15' }
        ],
        covers: [{ id: 'c1', teacherId: 't-ana', roomId: 'r-pre', date: TUESDAY, start: '13:00', end: '14:00' }],
        dayChanges: [{ id: 'dc1', teacherId: 't-ana', date: MONDAY, kind: 'break', usualStart: '10:00', usualEnd: '10:15', start: '11:00', end: '11:30' }]
    });
    return { ...data, teachers: data.teachers.map((t) => (t.id === 't-ana' ? { ...t, ...person } : t)) };
}

function render(data) {
    const el = createElement('c-kvell-teacher-week', { is: KvellTeacherWeek });
    el.data = data;
    el.today = MONDAY;
    el.teacherId = 't-ana';
    document.body.appendChild(el);
    return el;
}

const $$ = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const actions = (el) => $$(el, 'button[data-block-id], button[data-cover-id], button[data-day-change-id], [data-action="day-change-back"]').length;

afterEach(() => {
    clearPage();
});

describe('TEACH-670 an erased person\'s week has no actions', () => {
    test('TEACH-670 their one-day changes are listed without Back to usual, which someone only inactive still has', async () => {
        const inactive = render(center({ active: false }));
        await flush();
        expect($$(inactive, '[data-action="day-change-back"]')).toHaveLength(1);
        clearPage();
        const el = render(center({ name: 'Former teacher', active: false, erased: true, email: null, mobile: null }));
        await flush();
        expect($$(el, '[data-day-changes] .kv-row-what')).toHaveLength(1);
        expect(actions(el)).toBe(0);
        expect(barButton(el, 'absence')).toBeNull();
        expect(barButton(el, 'assign')).toBeNull();
    });

    test('TEACH-670 blocks and covers are drawn but never buttons, even were the records to call them active', async () => {
        const live = render(center());
        await flush();
        expect(actions(live)).toBeGreaterThan(0);
        clearPage();
        const el = render(center({ name: 'Former teacher', erased: true }));
        await flush();
        expect(actions(el)).toBe(0);
        expect($$(el, '.seg.kv-target')).toEqual([]);
        // Still readable: their stretches drawn, each saying what it is.
        expect($$(el, '.column li[title]').length).toBeGreaterThan(0);
        expect(barButton(el, 'absence')).toBeNull();
    });
});
