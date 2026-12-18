import KvellRoomPopup from 'c/kvellRoomPopup';
import { planDay } from 'kvell-test/testRules';
import { placesById } from 'c/coveragePlaces';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flushTask as flush, clearPage, mount } from 'kvell-test/testSupport';

// ACT-83 (D195, R43): putting someone in over their break or planning time asks first. Every name is invented.
// Dov, Pre-K's only teacher, is out 9:00 to 10:00, so Pre-K is under then. Cara floats, with a break 9:00 to
// 10:00; Ben's planning time 9:30 to 9:45 was moved to then from 11:00 for today only.
const center = (more = {}) => {
    const base = smallCenter();
    return smallCenter({
        absences: [{ id: 'ab1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00', reason: 'Dentist' }],
        usualBlocks: [
            ...base.usualBlocks,
            { id: 'b5', teacherId: 't-cara', kind: 'break', weekday: 1, start: '09:00', end: '10:00' },
            { id: 'b6', teacherId: 't-ben', kind: 'planning', weekday: 1, start: '11:00', end: '11:30' }
        ],
        dayChanges: [{ id: 'dc1', teacherId: 't-ben', date: MONDAY, kind: 'planning', usualStart: '11:00', usualEnd: '11:30', start: '09:30', end: '09:45' }],
        ...more
    });
};

function render(data = center()) {
    return mount('c-kvell-room-popup', KvellRoomPopup, {
        data, date: MONDAY, plan: planDay(data, MONDAY), request: { roomId: 'r-pre', start: '09:00', end: '10:00' }, rooms: [...placesById(data).values()], teachers: data.teachers
    });
}

const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const all = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];

async function choose(el, name) {
    const box = $(el, 'input.search');
    box.value = name;
    box.dispatchEvent(new CustomEvent('input'));
    await flush();
    $(el, 'button.card').click();
    await flush();
    all(el, 'button.gap')[0].click();
    await flush();
}

afterEach(() => {
    clearPage();
});

describe('ACT-83 putting someone in over their break asks first', () => {
    test('ACT-83 it asks "Skip their break?" with its times, placing nobody yet', async () => {
        const el = render();
        await flush();
        const placed = jest.fn();
        el.addEventListener('place', placed);
        await choose(el, 'cara');
        expect(placed).not.toHaveBeenCalled();
        const ask = $(el, '[data-skip-ask]');
        expect(ask.getAttribute('aria-label')).toBe('Cara Float: skip their break, 9:00 AM to 10:00 AM?');
        expect(ask.querySelector('p').textContent).toBe('Skip their break, 9:00 AM to 10:00 AM?');
        expect([...ask.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Skip it', 'Move it…', 'Leave it', 'Cancel']);
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-action="skip-yes"]'));
    });

    test('ACT-83 Skip it places the cover with the skip, for that day only', async () => {
        const el = render();
        await flush();
        const placed = jest.fn();
        el.addEventListener('place', placed);
        await choose(el, 'cara');
        $(el, '[data-action="skip-yes"]').click();
        await flush();
        expect(placed.mock.calls[0][0].detail).toEqual({
            teacherId: 't-cara',
            times: [{ start: '09:00', end: '10:00' }],
            dayChanges: [{ type: 'saveRecord', kind: 'dayChange', record: { teacherId: 't-cara', date: MONDAY, kind: 'break', usualStart: '09:00', usualEnd: '10:00', start: null, end: null } }]
        });
        expect($(el, '[data-skip-ask]')).toBeNull();
    });

    test('ACT-83 Leave it places the cover over the break, which stays a problem; Cancel and Escape place nobody', async () => {
        const el = render();
        await flush();
        const placed = jest.fn();
        el.addEventListener('place', placed);
        await choose(el, 'cara');
        $(el, '[data-action="skip-cancel"]').click();
        await flush();
        expect([placed.mock.calls.length, $(el, '[data-skip-ask]')]).toEqual([0, null]);
        await choose(el, 'cara');
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect([placed.mock.calls.length, $(el, '[data-skip-ask]')]).toEqual([0, null]);
        await choose(el, 'cara');
        $(el, '[data-action="skip-no"]').click();
        await flush();
        expect(placed.mock.calls[0][0].detail).toEqual({ teacherId: 't-cara', times: [{ start: '09:00', end: '10:00' }] });
    });

    test('ACT-83 Move it… asks for the break\'s times that day, refuses times that are not, and sends them with the cover', async () => {
        const el = render();
        await flush();
        const placed = jest.fn();
        el.addEventListener('place', placed);
        await choose(el, 'cara');
        $(el, '[data-action="skip-move"]').click();
        await flush();
        const start = $(el, '[data-skip-field="start"]');
        const end = $(el, '[data-skip-field="end"]');
        expect(el.shadowRoot.activeElement).toBe(start);
        end.value = '08:00';
        end.dispatchEvent(new CustomEvent('input'));
        await flush();
        $(el, '[data-action="skip-save-move"]').click();
        await flush();
        expect([start.getAttribute('aria-invalid'), $(el, '[data-skip-ask] .kv-error').textContent]).toEqual(['true', 'The end must be after the start.']);
        expect(placed).not.toHaveBeenCalled();
        start.value = '10:30';
        start.dispatchEvent(new CustomEvent('input'));
        end.value = '11:00';
        end.dispatchEvent(new CustomEvent('input'));
        await flush();
        $(el, '[data-action="skip-save-move"]').click();
        await flush();
        expect(placed.mock.calls[0][0].detail.dayChanges).toEqual([
            { type: 'saveRecord', kind: 'dayChange', record: { teacherId: 't-cara', date: MONDAY, kind: 'break', usualStart: '09:00', usualEnd: '10:00', start: '10:30', end: '11:00' } }
        ]);
    });

    test('ACT-83 choosing another person or gap lets the question go, so it never places the one asked about', async () => {
        const el = render();
        await flush();
        const placed = jest.fn();
        el.addEventListener('place', placed);
        await choose(el, 'cara');
        expect($(el, '[data-skip-ask]')).not.toBeNull();
        all(el, 'button.gap')[0].click();
        await flush();
        expect([$(el, '[data-skip-ask]'), placed.mock.calls.length]).toEqual([null, 0]);
    });

    test('ACT-83 Move it… back to the usual times places the cover with no day change', async () => {
        const el = render();
        await flush();
        const placed = jest.fn();
        el.addEventListener('place', placed);
        await choose(el, 'cara');
        $(el, '[data-action="skip-move"]').click();
        await flush();
        $(el, '[data-action="skip-save-move"]').click();
        await flush();
        expect(placed.mock.calls[0][0].detail).toEqual({ teacherId: 't-cara', times: [{ start: '09:00', end: '10:00' }] });
    });

    test('ACT-83 planning time already changed for that day is changed again, not added to', async () => {
        const el = render();
        await flush();
        const placed = jest.fn();
        el.addEventListener('place', placed);
        await choose(el, 'ben');
        expect($(el, '[data-skip-ask] p').textContent).toBe('Skip their planning time, 9:30 AM to 9:45 AM?');
        $(el, '[data-action="skip-yes"]').click();
        await flush();
        expect(placed.mock.calls[0][0].detail.dayChanges).toEqual([
            { type: 'saveRecord', kind: 'dayChange', record: { id: 'dc1', teacherId: 't-ben', date: MONDAY, kind: 'planning', usualStart: '11:00', usualEnd: '11:30', start: null, end: null } }
        ]);
    });

    test('ACT-83 R46 a break a shift switch moved is the switch\'s: not asked about, the cover placed over it, the switch left alone', async () => {
        const switched = { id: 'h1', teacherId: 't-cara', date: MONDAY, kind: 'hours', switchKey: 'k1', usualStart: '07:00', usualEnd: '18:00', start: '07:00', end: '17:00' };
        const data = center({ dayChanges: [switched] });
        expect(planDay(data, MONDAY).teachers.find((t) => t.teacherId === 't-cara').segments.find((s) => s.place === 'break').dayChangeId).toBe('h1');
        const el = render(data);
        await flush();
        const placed = jest.fn();
        el.addEventListener('place', placed);
        await choose(el, 'cara');
        expect($(el, '[data-skip-ask]')).toBeNull();
        expect(placed.mock.calls[0][0].detail).toEqual({ teacherId: 't-cara', times: [{ start: '09:00', end: '10:00' }] });
    });

    test('ACT-83 someone with no break in those times is placed at once', async () => {
        const el = render(center({ usualBlocks: smallCenter().usualBlocks, dayChanges: [] }));
        await flush();
        const placed = jest.fn();
        el.addEventListener('place', placed);
        await choose(el, 'cara');
        expect(placed.mock.calls[0][0].detail).toEqual({ teacherId: 't-cara', times: [{ start: '09:00', end: '10:00' }] });
    });
});
