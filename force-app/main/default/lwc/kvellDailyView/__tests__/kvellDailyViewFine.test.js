import { createElement } from 'lwc';
import KvellDailyView from 'c/kvellDailyView';
import { planDay } from 'c/coverageRules';
import { smallCenter as data, MONDAY } from '../../../../../../preview/testCenters';

// Ben is out 9 to 11, so Toddlers is 1 of 2; Dana marked it fine 9:00 to 10:15 (invented, D92).
const benOut = { id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' };
const mark = { id: 'o1', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:15', by: 'Dana', note: 'Field trip' };

function render(overrides = [mark]) {
    const input = data({ absences: [benOut], overrides });
    const el = createElement('c-kvell-daily-view', { is: KvellDailyView });
    el.plan = planDay(input, MONDAY);
    el.rooms = input.rooms;
    document.body.appendChild(el);
    return el;
}

const segs = (el, roomId) => [...el.shadowRoot.querySelectorAll(`.column[data-room-id="${roomId}"] .seg`)];
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('SHOW-60 SHOW-61 a stretch marked fine on the grid', () => {
    test('SHOW-60 calm white like covered, its count alone with no tick, its words on hover and for a screen reader', () => {
        const el = render();
        const fine = segs(el, 'r-tod').find((s) => s.dataset.start === '09:00');
        expect(fine.tagName).toBe('BUTTON');
        expect(fine.className).toContain('kv-mark-ok');
        expect(fine.className).not.toContain('kv-mark-under');
        expect(fine.querySelector('.seg-label').textContent).toBe('1 of 2');
        expect([fine.querySelector('svg'), fine.className.includes('seg_fine')]).toEqual([null, false]);
        expect(fine.title).toBe('Toddlers, 9:00 AM to 10:15 AM: 1 teacher, needs 2. Marked fine by Dana until 10:15 AM: fewer children.');
        expect(fine.getAttribute('aria-label')).toBe(`${fine.title} Remove the mark, or assign cover.`);
        expect([fine.dataset.fine, fine.dataset.assign]).toEqual(['true', 'false']);
    });

    test('SHOW-61 it is not one of the rooms under; after the mark ends the room is under again', () => {
        const el = render();
        expect(el.shadowRoot.querySelector('.skip').textContent).toBe('Go to the 1 room under');
        const after = segs(el, 'r-tod').find((s) => s.dataset.start === '10:15');
        expect([after.dataset.assign, after.className.includes('kv-mark-under')]).toEqual(['true', true]);
        const whole = render([{ ...mark, end: '11:00' }]);
        expect(whole.shadowRoot.querySelector('.skip')).toBeNull();
        expect(whole.shadowRoot.querySelector('.kv-strip').getAttribute('aria-label')).toBe('Toddlers, whole day: Marked fine 9:00 AM to 11:00 AM.');
    });

    test('ACT-61 choosing it opens Assign cover with the mark; choosing an under stretch opens it as before', () => {
        const el = render();
        const assign = jest.fn();
        el.addEventListener('assigncover', assign);
        segs(el, 'r-tod').find((s) => s.dataset.start === '09:00').click();
        segs(el, 'r-tod').find((s) => s.dataset.start === '10:15').click();
        expect(assign.mock.calls.map((c) => c[0].detail)).toEqual([
            { roomId: 'r-tod', start: '09:00', end: '10:15', fine: { overrideId: 'o1', start: '09:00', end: '10:15', until: '10:15', by: 'Dana', note: 'Field trip' } },
            { roomId: 'r-tod', start: '10:15', end: '11:00' }
        ]);
    });
});

describe('ACT-60 ACT-61 marking fine and removing a mark are saved from the grid with the day\'s date', () => {
    test('ACT-60 the panel\'s markfine becomes one override saved through the door, and the details collapse', async () => {
        const el = render([]);
        const saved = jest.fn();
        const collapsed = jest.fn();
        document.body.addEventListener('save', saved);
        el.addEventListener('collapse', collapsed);
        const outside = jest.fn();
        document.body.addEventListener('markfine', outside);
        el.dispatchEvent(new CustomEvent('markfine', { bubbles: true, detail: { roomId: 'r-tod', start: '09:00', end: '10:15', note: 'Field trip' } }));
        await flush();
        document.body.removeEventListener('save', saved);
        document.body.removeEventListener('markfine', outside);
        expect(saved.mock.calls.map((c) => c[0].detail)).toEqual([
            { change: { type: 'saveRecord', kind: 'override', record: { roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:15', note: 'Field trip' } } }
        ]);
        expect(saved.mock.calls[0][0].composed).toBe(true);
        expect(collapsed).toHaveBeenCalledTimes(1);
        expect(outside).not.toHaveBeenCalled();
    });

    test('ACT-61 the panel\'s removefine becomes one removal of that override, and the details collapse', async () => {
        const el = render();
        const saved = jest.fn();
        const collapsed = jest.fn();
        document.body.addEventListener('save', saved);
        el.addEventListener('collapse', collapsed);
        el.dispatchEvent(new CustomEvent('removefine', { bubbles: true, detail: { overrideId: 'o1' } }));
        await flush();
        document.body.removeEventListener('save', saved);
        expect(saved.mock.calls.map((c) => c[0].detail)).toEqual([{ change: { type: 'removeRecord', kind: 'override', id: 'o1' } }]);
        expect(collapsed).toHaveBeenCalledTimes(1);
        // Once taken off the page, it listens no more.
        document.body.removeChild(el);
        el.dispatchEvent(new CustomEvent('removefine', { bubbles: true, detail: { overrideId: 'o1' } }));
        expect(collapsed).toHaveBeenCalledTimes(1);
    });
});
