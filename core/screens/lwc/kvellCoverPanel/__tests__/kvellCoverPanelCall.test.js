import { createElement } from 'lwc';
import KvellCoverPanel, { forgetAsked } from 'c/kvellCoverPanel';
import { coverOptions } from 'kvell-test/testRules';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, clearPage } from 'kvell-test/testSupport';

// Calling someone in, and what choosing a teacher takes from them (the morning test's friction 3 and 5).

function render(data, request, extra = {}) {
    const el = createElement('c-kvell-cover-panel', { is: KvellCoverPanel });
    el.request = request;
    el.options = coverOptions(data, MONDAY, request.roomId, request.start, request.end);
    el.rooms = data.rooms;
    el.teachers = data.teachers;
    Object.assign(el, extra);
    document.body.appendChild(el);
    return el;
}

const all = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const row = (el, id) => el.shadowRoot.querySelector(`.option[data-teacher-id="${id}"]`);
const request = { roomId: 'r-pre', start: '09:00', end: '10:00' };

afterEach(() => {
    clearPage();
    forgetAsked(); // the ticks last the window; each test is a window of its own
});

describe('SHOW-85 how to reach each teacher, on their row', () => {
    const data = smallCenter({
        teachers: [
            { id: 't-ana', name: 'Ana Example', role: 'lead', active: true, email: ' ana@example.org ', mobile: '(555) 010-0001' },
            { id: 't-ben', name: 'Ben Sample', role: 'assistant', active: true, email: 'not an address', mobile: 'ask the office' },
            { id: 't-cara', name: 'Cara Float', role: 'float', active: true, mobile: '+1 555 010 0003' },
            { id: 't-dov', name: 'Dov Test', role: 'lead', active: true }
        ]
    });

    test('SHOW-85 their email and mobile from their record, as links that open a message or a call', () => {
        const el = render(data, request);
        const links = (id) => [...row(el, id).querySelectorAll('.contact a')].map((a) => [a.getAttribute('href'), a.textContent, a.getAttribute('aria-label'), a.className]);
        // Out of the Tab order, so each teacher is two Tab stops, Assign and the tick (U4).
        expect([...el.shadowRoot.querySelectorAll('.contact a')].every((a) => a.getAttribute('tabindex') === '-1')).toBe(true);
        expect(links('t-ana')).toEqual([
            ['mailto:ana@example.org', 'ana@example.org', 'Email Ana Example, ana@example.org', 'kv-link kv-focus'],
            ['tel:5550100001', '(555) 010-0001', 'Call Ana Example, (555) 010-0001', 'kv-link kv-focus']
        ]);
        expect(links('t-cara')).toEqual([['tel:+15550100003', '+1 555 010 0003', 'Call Cara Float, +1 555 010 0003', 'kv-link kv-focus']]);
        // What can't be a link is still shown, as words.
        expect([links('t-ben'), [...row(el, 't-ben').querySelectorAll('.contact span')].map((s) => s.textContent)]).toEqual([[], ['not an address', 'ask the office']]);
        // Nothing on record: no empty line.
        expect(row(el, 't-dov').querySelector('.contact')).toBeNull();
        // Nobody is hidden: grouped by the facts, alphabetical within each group (D23, D98).
        expect(all(el, '.option-name').map((n) => n.textContent)).toEqual(['Cara Float', 'Ana Example', 'Ben Sample', 'Dov Test']);
    });

    test('SHOW-85 without the teachers\' records the rows still read, with no contact line', () => {
        const el = render(data, request, { teachers: null });
        expect(all(el, '.contact')).toEqual([]);
    });
});

describe('ACT-66 "Asked, waiting", the admin\'s own note for this window', () => {
    test('ACT-66 ticking it sends nothing, and it stays ticked in the next Assign cover of this window', async () => {
        const data = smallCenter();
        const el = render(data, request);
        const sent = jest.fn();
        el.addEventListener('choose', sent);
        el.addEventListener('save', sent);
        const box = () => row(el, 't-cara').querySelector('.asked input');
        const label = row(el, 't-cara').querySelector('.asked');
        // Named whole on the tick, with no space before the colon (U4).
        expect([box().type, box().checked, label.textContent, box().getAttribute('aria-label'), box().className]).toEqual(['checkbox', false, 'Asked, waiting', 'Asked, waiting: Cara Float', 'kv-focus']);
        box().checked = true;
        box().dispatchEvent(new CustomEvent('change'));
        await flush();
        expect([box().checked, sent]).toEqual([true, sent]);
        expect(sent).not.toHaveBeenCalled();
        // Another Assign cover, later in the same window: still ticked; the others are not.
        const next = render(data, { roomId: 'r-tod', start: '13:00', end: '14:00' });
        expect(all(next, '.asked input').map((i) => [i.dataset.asked, i.checked])).toEqual([['t-cara', true], ['t-dov', false], ['t-ana', false], ['t-ben', false]]);
        const again = next.shadowRoot.querySelector('[data-asked="t-cara"]');
        again.checked = false;
        again.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(render(data, request).shadowRoot.querySelector('[data-asked="t-cara"]').checked).toBe(false);
    });
});

describe('SHOW-86 a break or planning time choosing a teacher would take', () => {
    test('SHOW-86 said on their row as a fact, in the center\'s words, and with their Assign for a screen reader', () => {
        const data = smallCenter({
            usualBlocks: [
                ...smallCenter().usualBlocks,
                { id: 'k1', teacherId: 't-cara', kind: 'break', weekday: 1, start: '09:00', end: '09:30' },
                { id: 'k2', teacherId: 't-ana', kind: 'planning', weekday: 1, start: '09:30', end: '10:00' }
            ]
        });
        const lost = (el, id) => [...row(el, id).querySelectorAll('.lost li')].map((li) => li.textContent);
        const el = render(data, request);
        expect(lost(el, 't-cara')).toEqual(['Their break, 9:00 AM to 9:30 AM, would be lost']);
        expect(lost(el, 't-ana')).toEqual(['Their planning time, 9:30 AM to 10:00 AM, would be lost']);
        expect(row(el, 't-ben').querySelector('.lost')).toBeNull();
        // A fact line, never the problem tag kept for a room going under (D74).
        expect(new Set(all(el, '.lost li').map((li) => li.className))).toEqual(new Set(['kv-warning']));
        expect(row(el, 't-cara').querySelector('.lost .when').textContent).toBe('9:00 AM to 9:30 AM');
        // What a screen reader reads after the button's name: the class of each list it points at.
        const described = (id) => el.shadowRoot.querySelector(`button[data-teacher-id="${id}"]`).getAttribute('aria-describedby').split(' ').map((ref) => el.shadowRoot.querySelector(`[id="${ref}"]`).className);
        expect([described('t-cara'), described('t-ana')]).toEqual([['facts kv-muted', 'lost'], ['facts kv-muted', 'lost', 'effects']]);
        const words = render(data, request, { words: { break: 'rest', planning: 'prep' } });
        expect([lost(words, 't-cara'), lost(words, 't-ana')]).toEqual([['Their rest, 9:00 AM to 9:30 AM, would be lost'], ['Their prep, 9:30 AM to 10:00 AM, would be lost']]);
    });
});

describe('SHOW-88 on a phone, Assign cover fills the screen and closes with Close', () => {
    test('SHOW-88 as a sheet it has no height cap and its close says Close, as in place (D180)', () => {
        const el = render(smallCenter(), request, { sheet: true });
        const close = el.shadowRoot.querySelector('[data-close]');
        expect([el.shadowRoot.querySelector('section').className, close.textContent, close.querySelector('svg')]).toEqual(['assign-panel kv-card kv-surface assign-panel_sheet', 'Close', null]);
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellCoverPanel.css'), 'utf8');
        expect(css).toMatch(/\.assign-panel_sheet \{[^}]*max-height: none;/);
        // Opened in place on the grid it says Close too.
        const inPlace = render(smallCenter(), request);
        expect(inPlace.shadowRoot.querySelector('[data-close]').textContent).toBe('Close');
    });
});
