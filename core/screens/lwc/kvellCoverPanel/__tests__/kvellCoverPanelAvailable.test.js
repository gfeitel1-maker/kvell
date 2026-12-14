import { createElement } from 'lwc';
import KvellCoverPanel, { forgetAsked } from 'c/kvellCoverPanel';
import { coverOptions } from 'kvell-test/testRules';
import { availableText } from 'c/kvellWhere';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage } from 'kvell-test/testSupport';

// D154, R37: a teacher's availability is shown as a plain fact, never used to order or pick anyone.

function render(data, request) {
    const el = createElement('c-kvell-cover-panel', { is: KvellCoverPanel });
    el.request = request;
    el.options = coverOptions(data, MONDAY, request.roomId, request.start, request.end);
    el.rooms = data.rooms;
    el.teachers = data.teachers;
    document.body.appendChild(el);
    return el;
}

const all = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const row = (el, id) => el.shadowRoot.querySelector(`.option[data-teacher-id="${id}"]`);
const facts = (el, id) => [...row(el, id).querySelectorAll('.facts li')].map((li) => li.textContent);
const request = { roomId: 'r-pre', start: '09:00', end: '10:00' };
const available = (id, teacherId, start, end, extra = {}) => ({ id, teacherId, kind: 'available', weekday: 1, start, end, ...extra });

afterEach(() => {
    clearPage();
    forgetAsked();
});

describe('SHOW-159 R37 availability in Assign cover', () => {
    test('SHOW-159 the times are one more fact beside the name, in the center\'s clock', () => {
        expect(availableText([])).toBe('');
        expect(availableText([{ start: '08:00', end: '12:00' }])).toBe('Available 8:00 AM to 12:00 PM');
        expect(availableText([{ start: '08:00', end: '12:00' }, { start: '15:00', end: '16:00' }])).toBe('Available 8:00 AM to 12:00 PM and 3:00 PM to 4:00 PM');
    });

    test('SHOW-159 a substitute\'s availability is shown, the order and groups unchanged, and nobody is put first (D23)', async () => {
        const base = smallCenter();
        const teachers = [...base.teachers, { id: 't-sub', name: 'Zed Standby', role: 'substitute', active: true }];
        const without = render({ ...base, teachers }, request);
        await flush();
        const order = all(without, '.option-name').map((n) => n.textContent);
        clearPage();
        const data = { ...base, teachers, usualBlocks: [...base.usualBlocks, available('av1', 't-sub', '08:00', '12:00'), available('av2', 't-ben', '13:00', '15:00'), available('av3', 't-dov', '08:00', '12:00', { weekday: null, repeats: 'dates', dates: ['2026-12-14'] })] };
        const el = render(data, request);
        await flush();
        expect(all(el, '.option-name').map((n) => n.textContent)).toEqual(order);
        expect(facts(el, 't-sub')).toContain('Available 8:00 AM to 12:00 PM');
        expect(facts(el, 't-ben')).toContain('Available 1:00 PM to 3:00 PM');
        // Not on this date: nothing said.
        expect(facts(el, 't-dov').some((f) => f.startsWith('Available'))).toBe(false);
        // Nothing is highlighted: no row carries a mark the others don't.
        expect(new Set(all(el, '.option').map((o) => o.className)).size).toBe(1);
    });
});

describe('SHOW-160 someone not scheduled who said when they are available reads just that (D163)', () => {
    test('SHOW-160 a substitute with availability reads only "Available …"; with none, "Not scheduled" stays; anyone on the plan keeps their facts', async () => {
        const base = smallCenter();
        const teachers = [...base.teachers, { id: 't-sub', name: 'Zed Standby', role: 'substitute', active: true }, { id: 't-new', name: 'Yan Standby', role: 'substitute', active: true }];
        const data = { ...base, teachers, usualBlocks: [...base.usualBlocks, available('av1', 't-sub', '07:30', '12:30'), available('av2', 't-ben', '13:00', '15:00')] };
        const el = render(data, request);
        await flush();
        expect(facts(el, 't-sub')).toEqual(['Available 7:30 AM to 12:30 PM']);
        expect(facts(el, 't-new')).toEqual(['Not scheduled, 9:00 AM to 10:00 AM']);
        expect(facts(el, 't-ben')[0]).not.toMatch(/^Available/);
        expect(facts(el, 't-ben')).toContain('Available 1:00 PM to 3:00 PM');
    });
});
