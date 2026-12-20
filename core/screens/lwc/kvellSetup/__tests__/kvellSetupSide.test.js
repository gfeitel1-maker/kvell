import { createElement } from 'lwc';
import KvellSetup from 'c/kvellSetup';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, resetPage } from 'kvell-test/testSupport';

// "New room" has no age group yet: one setup need, fixed on Rooms. Invented names only.
const data = () => smallCenter({ rooms: [...smallCenter().rooms, { id: 'r-new', name: 'New room', displayOrder: 3, active: true, childCount: 6, ageGroupIds: [] }] });

function render(d = data()) {
    const el = createElement('c-kvell-setup', { is: KvellSetup });
    el.data = d;
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}
const $ = (el, s) => el.shadowRoot.querySelector(s);

afterEach(resetPage);

describe('SETUP-1 SHOW-158 SHOW-761 Setup: the chosen section is the page; the side panel only for a thing chosen', () => {
    test('SHOW-761 with nothing chosen, the section alone, taking the width: no heading card, no column of sections, no side panel', () => {
        const el = render();
        expect([$(el, '.setup').className, [...$(el, '.setup').children].map((c) => c.className.split(' ')[0])]).toEqual(['setup kv-enter', ['form']]);
        expect([$(el, '.kv-head'), $(el, '.sections'), $(el, '.kv-side')]).toEqual([null, null, null]);
    });

    test('SHOW-761 the panel holds only what is chosen on the tab shown: a special day being added stays out of sight, kept, on Reasons', async () => {
        const d = data();
        d.center = { ...d.center, absenceReasons: ['Sick', 'Vacation'] };
        const el = render(d);
        el.openSection('special');
        await flush();
        $(el, '.add-special').click();
        await flush();
        expect([...$(el, 'aside.kv-panel').children].map((c) => c.dataset.panel)).toEqual(['special']);
        el.openSection('reasons');
        await flush();
        expect([$(el, '.kv-side'), $(el, 'c-kvell-special-day-editor')]).toEqual([null, null]);
        $(el, '[data-reason="reason-0"]').click();
        await flush();
        const panel = $(el, 'aside.kv-panel');
        expect([[...panel.children].map((c) => c.dataset.panel), panel.querySelector('c-kvell-special-day-editor')]).toEqual([['reason'], null]);
        // Back on Special days, the day being added is there as it was left.
        el.openSection('special');
        await flush();
        expect([...$(el, 'aside.kv-panel').children].map((c) => c.dataset.panel)).toEqual(['special']);
    });

    test('no list of setup needs, even with one: it is on the screen where it is fixed (Rooms here)', () => {
        const el = render();
        expect([$(el, '[data-panel="summary"]'), $(el, '[data-summary="needs"]'), el.shadowRoot.textContent.includes('New room')]).toEqual([null, null, false]);
    });
});

describe('HIST-12 D151 History is Setup\'s last section', () => {
    test('chosen, it shows the day\'s changes in place of the form (kept, out of sight, for an import still saving), asking the frame for its day', async () => {
        const el = render();
        const asked = jest.fn();
        el.addEventListener('needhistory', asked);
        el.history = { day: MONDAY, area: null, entries: [], more: false, me: 'u1', loading: false };
        el.openSection('history');
        await flush();
        const history = $(el, 'c-kvell-history');
        expect([Boolean(history), history.history.day, $(el, 'section.form').className, el.shadowRoot.textContent.includes('Your Center')]).toEqual([true, MONDAY, 'form kv-main kv-card kv-surface form_away', false]);
        history.dispatchEvent(new CustomEvent('needhistory', { detail: { day: MONDAY, area: null } }));
        expect(asked.mock.calls.at(-1)[0].detail).toEqual({ day: MONDAY, area: null });
        // Asked for by another screen, Setup opens on it.
        const opened = render();
        opened.startSection = 'history';
        await flush();
        expect(Boolean(opened.shadowRoot.querySelector('c-kvell-history'))).toBe(true);
    });
});
