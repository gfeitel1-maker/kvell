// TEACH-670 (D282): someone whose details were erased, in the teachers list and the pickers of people. Invented names only.
import { createElement } from 'lwc';
import KvellTeachers from 'c/kvellTeachers';
import { findByName } from 'c/kvellSearch';
import { activeTeachers } from '../../kvellLeave/leaveShared';
import { teachersInRoom } from 'c/kvellMessages';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, resetPage, watchBar } from 'kvell-test/testSupport';

// As the door leaves them (HIST-26, DATA-67): "Former teacher", inactive, no details, their past usual block kept.
const former = (id) => ({ id, name: 'Former teacher', role: 'assistant', active: false, erased: true, email: null, mobile: null, employeeNumber: null });
const center = () => {
    const data = smallCenter();
    return {
        ...data,
        teachers: [...data.teachers, former('t-gone1'), former('t-gone2')],
        usualBlocks: [...data.usualBlocks, { id: 'g1', teacherId: 't-gone1', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '12:00', effectiveUntil: '2026-11-30' }]
    };
};

afterEach(() => resetPage());

describe('TEACH-670 after an erasure', () => {
    test('TEACH-670 the teachers list shows each of them as "Former teacher" among the inactive, two rows for two people', async () => {
        const el = watchBar(createElement('c-kvell-teachers', { is: KvellTeachers }));
        el.data = center();
        el.today = MONDAY;
        document.body.appendChild(el);
        await flush();
        const inactive = el.shadowRoot.querySelector('[data-group="F"]');
        expect(inactive.querySelector('.kv-row b').textContent).toBe('Former teacher');
        expect([...inactive.querySelectorAll('.kv-row')].map((r) => [r.dataset.id, r.textContent])).toEqual([['t-gone1', 'Former teacher'], ['t-gone2', 'Former teacher']]);
        for (const g of el.shadowRoot.querySelectorAll('[data-group]:not([data-group="F"])')) expect(g.textContent).not.toContain('Former teacher');
    });

    test('TEACH-670 the pickers of people never offer them: time off and requests, search, messages to a room', () => {
        const data = center();
        expect(activeTeachers(data.teachers, MONDAY).map((t) => t.id)).not.toEqual(expect.arrayContaining(['t-gone1']));
        expect(activeTeachers(data.teachers, '2026-11-02').map((t) => t.name)).not.toContain('Former teacher');
        expect(findByName({ teachers: data.teachers, rooms: data.rooms, query: 'Former' }).matches).toEqual([]);
        expect(teachersInRoom(data, 'r-tod', { day: '2026-11-30' })).not.toContain('t-gone1');
        expect(teachersInRoom(data, 'r-tod', { today: '2026-11-30' })).not.toContain('t-gone1');
    });
});
