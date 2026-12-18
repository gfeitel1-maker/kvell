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

describe('SHOW-155 SHOW-158 D151 Setup: the chosen section takes the middle; the right column holds the heading card and the sections, nothing else', () => {
    test('SHOW-133 the heading card first, then the right column (the sections only) that stays in view with it, then the form', () => {
        const el = render();
        expect([...$(el, '.setup').children].map((c) => c.className.split(' ')[0]).slice(0, 2)).toEqual(['kv-head', 'kv-side']);
        expect([...$(el, '.setup > .kv-side').children].map((c) => c.className.split(' ')[0])).toEqual(['sections']);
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
        $(el, '.sections [data-section="history"]').click();
        await flush();
        const history = $(el, 'c-kvell-history');
        expect([Boolean(history), history.history.day, $(el, 'section.form').className, $(el, '.sections [data-section="history"]').getAttribute('aria-current')]).toEqual([true, MONDAY, 'form kv-main kv-card kv-surface form_away', 'true']);
        history.dispatchEvent(new CustomEvent('needhistory', { detail: { day: MONDAY, area: null } }));
        expect(asked.mock.calls.at(-1)[0].detail).toEqual({ day: MONDAY, area: null });
        // Asked for by another screen, Setup opens on it.
        const opened = render();
        opened.startSection = 'history';
        await flush();
        expect(Boolean(opened.shadowRoot.querySelector('c-kvell-history'))).toBe(true);
    });
});
