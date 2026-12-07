import { createElement } from 'lwc';
import KvellCoverPanel from 'c/kvellCoverPanel';
import { coverOptions } from 'c/coverageRules';
import { placesById } from 'c/coveragePlaces';
import { programCenter, SATURDAY } from '../../../../../../preview/testCenters';

// Assign cover for a special program (D106): the Saturday Family Gym, 9:00 AM to 12:00 PM, needs 2;
// Ana already covers it in the first test's second render. All invented.

function render(overrides = {}, staffing = { have: 0, need: 2 }) {
    const data = programCenter(overrides);
    const el = createElement('c-kvell-cover-panel', { is: KvellCoverPanel });
    el.request = { roomId: 'p-gym', start: '09:00', end: '12:00' };
    el.options = coverOptions(data, SATURDAY, 'p-gym', '09:00', '12:00');
    el.rooms = [...placesById(data).values()];
    el.staffing = staffing;
    document.body.appendChild(el);
    return el;
}

const q = (el, s) => el.shadowRoot.querySelector(s);

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('ACT-71 Assign cover for a special program', () => {
    test('ACT-71 headed by the program, offers no "It\'s fine: fewer children", and a teacher already there is "in this special program"', () => {
        const el = render();
        expect(q(el, '.kv-panel-title').textContent).toBe('Saturday Family Gym');
        expect(q(el, '.summary').textContent).toBe('0 of 2 now. 2 more teachers make it 2 of 2.');
        expect(q(el, '[data-action="mark-fine"]')).toBeNull();
        const covered = render({ covers: [{ id: 'c1', teacherId: 't-ana', programId: 'p-gym', date: SATURDAY, start: '09:00', end: '12:00' }] }, { have: 1, need: 2 });
        const titles = [...covered.shadowRoot.querySelectorAll('h3.kv-title')].map((h) => h.textContent);
        expect(titles.some((t) => /^Already in this special program then · 1$/.test(t))).toBe(true);
        expect(titles.some((t) => /room/.test(t) && /Already/.test(t))).toBe(false);
    });
});
