import KvellRoomPopup from 'c/kvellRoomPopup';
import { planDay } from 'kvell-test/testRules';
import { placesById } from 'c/coveragePlaces';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flushTask as flush, clearPage, mount, pressEscape } from 'kvell-test/testSupport';

// Who is covering the room, taken out after asking first, in the room's pop-up (ACT-18, ACT-77, D188).
// Dov, Pre-K's only teacher, is out 9:00 to 10:00; every name is invented.
const data = smallCenter({ absences: [{ id: 'ab1', teacherId: 't-dov', date: MONDAY, start: '09:00', end: '10:00' }] });
const covers = [
    { id: 'c1', name: 'Cara Float', start: '09:00', end: '09:30' },
    { id: 'c2', name: '  ', start: '09:15', end: '10:00' }
];

function render(extra = {}) {
    return mount('c-kvell-room-popup', KvellRoomPopup, { data, date: MONDAY, plan: planDay(data, MONDAY), request: { roomId: 'r-pre', start: '09:00', end: '10:00' }, rooms: [...placesById(data).values()], teachers: data.teachers, ...extra });
}

const q = (el, s) => el.shadowRoot.querySelector(s);
const all = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
const said = (nodes) => nodes.map((n) => n.textContent.trim().replace(/\s+/g, ' '));

afterEach(() => {
    clearPage();
});

describe('ACT-18 who is covering, and removing a cover', () => {
    test('ACT-18 who is covering here is listed above Search, by name and times, each with Remove named for it', async () => {
        const el = render({ covers });
        await flush();
        expect(q(el, '.covers-head').textContent).toBe('Covering here');
        const rows = all(el, '.cover-row');
        expect(rows.map((r) => r.querySelector('.card-name').textContent)).toEqual(['Cara Float', '(no name)']);
        expect(said([...rows[0].querySelectorAll('.card-fact')])).toEqual(['9:00 AM to 9:30 AM']);
        expect(rows[0].querySelector('[data-action="ask-remove"]').getAttribute('aria-label')).toBe("Remove Cara Float's cover, 9:00 AM to 9:30 AM");
        // Who covers comes before the box to find someone to put in.
        const order = [...el.shadowRoot.querySelectorAll('.cover-row, input.search')].map((n) => n.tagName);
        expect(order).toEqual(['LI', 'LI', 'INPUT']);
    });

    test('ACT-18 in the center\'s words; a room with nobody covering lists nobody', async () => {
        const el = render({ covers, words: { covering: 'subbing', cover: 'sub' } });
        await flush();
        expect([q(el, '.covers-head').textContent, q(el, '[data-action="ask-remove"]').getAttribute('aria-label')]).toEqual(['Subbing here', "Remove Cara Float's sub, 9:00 AM to 9:30 AM"]);
        clearPage();
        const none = render();
        await flush();
        expect([q(none, '.covers-head'), all(none, '.cover-row').length]).toEqual([null, 0]);
    });

    test('ACT-18 Remove asks first in its row; Keep and Escape send nothing; Remove sends the cover', async () => {
        const el = render({ covers });
        await flush();
        const removed = jest.fn();
        const closed = jest.fn();
        el.addEventListener('remove', removed);
        el.addEventListener('close', closed);
        q(el, '[data-action="ask-remove"][data-cover-id="c1"]').click();
        await flush();
        expect(q(el, '.cover-row[data-cover-id="c1"] .kv-ask p').textContent).toBe('Remove this cover?');
        q(el, '[data-action="keep"]').click();
        await flush();
        expect(q(el, '[data-action="remove"]')).toBeNull();
        q(el, '[data-action="ask-remove"][data-cover-id="c2"]').click();
        await flush();
        pressEscape();
        await flush();
        expect([q(el, '[data-action="remove"]'), closed.mock.calls.length, removed.mock.calls.length]).toEqual([null, 0, 0]);
        q(el, '[data-action="ask-remove"][data-cover-id="c2"]').click();
        await flush();
        q(el, '[data-action="remove"][data-cover-id="c2"]').click();
        await flush();
        expect(removed.mock.calls.map((c) => c[0].detail)).toEqual([{ coverId: 'c2' }]);
        expect(q(el, '[data-action="remove"]')).toBeNull();
        pressEscape();
        expect(closed).toHaveBeenCalledTimes(1);
    });

    test('ACT-18 the cover gone after a reload while its question is open: the question goes, so Escape closes', async () => {
        const el = render({ covers });
        await flush();
        const closed = jest.fn();
        el.addEventListener('close', closed);
        q(el, '[data-action="ask-remove"][data-cover-id="c1"]').click();
        await flush();
        el.covers = covers.filter((c) => c.id !== 'c1');
        await flush();
        el.covers = covers;
        await flush();
        expect(q(el, '[data-action="remove"]')).toBeNull();
        el.covers = covers.filter((c) => c.id !== 'c1');
        await flush();
        pressEscape();
        expect(closed).toHaveBeenCalledTimes(1);
    });

    test('SHOW-24 SHOW-135 asking puts focus on the question\'s Remove, Keep puts it back on the Remove asked, and Remove leaves it on Search', async () => {
        const el = render({ covers });
        await flush();
        q(el, '[data-action="ask-remove"][data-cover-id="c1"]').click();
        await flush();
        expect(el.shadowRoot.activeElement === q(el, '[data-action="remove"][data-cover-id="c1"]')).toBe(true);
        q(el, '[data-action="keep"]').click();
        await flush();
        expect(el.shadowRoot.activeElement === q(el, '[data-action="ask-remove"][data-cover-id="c1"]')).toBe(true);
        q(el, '[data-action="ask-remove"][data-cover-id="c1"]').click();
        await flush();
        q(el, '[data-action="remove"][data-cover-id="c1"]').click();
        await flush();
        expect(el.shadowRoot.activeElement === q(el, 'input.search')).toBe(true);
    });
});

describe('ACT-77 SHOW-166 a stand-in\'s cover in the room\'s pop-up (D163)', () => {
    const standIn = [{ id: 's1', name: 'Cara Float', start: '07:00', end: '12:00', standIn: 'Ana Example' }, { id: 'c2', name: 'Dov Test', start: '09:00', end: '10:00' }];

    test('ACT-77 it offers Take out, named for whose place it is, asks first, then sends remove for it', async () => {
        const el = render({ covers: standIn });
        await flush();
        const removed = jest.fn();
        el.addEventListener('remove', removed);
        const asks = all(el, '[data-action="ask-remove"]');
        expect(asks.map((b) => [b.textContent, b.getAttribute('aria-label')])).toEqual([
            ['Take out', "Take Cara Float out of Ana Example's place"],
            ['Remove', "Remove Dov Test's cover, 9:00 AM to 10:00 AM"]
        ]);
        asks[0].click();
        await flush();
        expect(q(el, '.cover-row[data-cover-id="s1"] .kv-ask p').textContent).toBe("Take Cara Float out of Ana Example's place?");
        q(el, '[data-action="remove"]').click();
        expect(removed.mock.calls[0][0].detail).toEqual({ coverId: 's1' });
    });

    test('SHOW-166 the stand-in\'s row says whose place they are in, above its times; asking, the question has its own line with the two buttons together under it', async () => {
        const el = render({ covers: standIn });
        await flush();
        const facts = (id) => said(all(el, `.cover-row[data-cover-id="${id}"] .card-fact`));
        expect([facts('s1'), facts('c2')]).toEqual([["In Ana Example's place", '7:00 AM to 12:00 PM'], ['9:00 AM to 10:00 AM']]);
        q(el, '[data-action="ask-remove"][data-cover-id="s1"]').click();
        await flush();
        const ask = q(el, '.cover-row[data-cover-id="s1"] .kv-ask');
        expect([ask.getAttribute('role'), ask.firstElementChild.tagName, [...ask.querySelectorAll('button')].map((b) => b.textContent)]).toEqual(['group', 'P', ['Take out', 'Keep']]);
    });
});
