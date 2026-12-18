// SHOW-161 (D163): on Today, someone out the whole day can have one person put in their place. Every name is invented.
import KvellHome from 'c/kvellHome';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, resetPage, mount } from 'kvell-test/testSupport';

const absent = (teacherId, start, end) => ({ id: `a-${teacherId}-${start}`, teacherId, date: MONDAY, start, end });
const group = (el, key) => el.shadowRoot.querySelector(`[data-group="${key}"]`);
const rowsOf = (el, key) => [...group(el, key).querySelectorAll('.kv-row')];
const standIn = (el) => el.shadowRoot.querySelector('c-kvell-stand-in-day');

afterEach(() => {
    resetPage();
});

describe('SHOW-161 a stand-in on Today', () => {
    test('SHOW-161 chosen, someone out the whole day shows who could be put in their place, under their row in the middle; out for part of the day does not', async () => {
        const el = mount('c-kvell-home', KvellHome, { data: smallCenter({ absences: [absent('t-ben', null, null), absent('t-ana', '13:00', '14:00')] }), today: MONDAY });
        await flush();
        rowsOf(el, 'out')[1].click();
        await flush();
        // Opened in the middle, right under the chosen row, once; the chosen card points to it.
        const place = group(el, 'out').querySelector('[data-panel="stand-in"]');
        expect(place.previousElementSibling.previousElementSibling.dataset.id).toBe(rowsOf(el, 'out')[1].dataset.id);
        expect(el.shadowRoot.querySelectorAll('c-kvell-stand-in-day')).toHaveLength(1);
        expect(place.querySelector('c-kvell-stand-in-day')).toBe(standIn(el));
        const panel = el.shadowRoot.querySelector('[data-panel="chosen"]');
        expect(panel.querySelector('c-kvell-stand-in-day')).toBeNull();
        expect(panel.querySelector('[data-note="stand-in-below"]').textContent).toBe('Who is in their place, or could be, is under their name in the list.');
        expect([standIn(el).teacherId, standIn(el).date]).toEqual(['t-ben', MONDAY]);
        // Its Put in reaches the frame as any change does.
        const saved = jest.fn();
        el.addEventListener('save', saved);
        // A day of one shift is one stand-in for the day (R40).
        standIn(el).shadowRoot.querySelector('c-kvell-stand-in').shadowRoot.querySelector('[data-action="put-in"][data-teacher-id="t-cara"]').click();
        await flush();
        expect(saved.mock.calls[0][0].detail.change).toMatchObject({ type: 'standIn', standIn: { teacherId: 't-cara', standsInFor: 't-ben', date: MONDAY } });
        rowsOf(el, 'out')[0].click();
        await flush();
        expect(standIn(el)).toBeNull();
    });

    test('SHOW-161 once someone is in their place, the row says so', () => {
        const data = smallCenter({
            absences: [absent('t-ben', null, null)],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '07:00', end: '18:00', standsInFor: 't-ben' }]
        });
        const el = mount('c-kvell-home', KvellHome, { data, today: MONDAY });
        expect(rowsOf(el, 'out')[0].querySelector('.kv-row-what span').textContent).toBe('7:00 AM to 6:00 PM; Cara Float in their place');
    });

    test('SHOW-161 SHOW-69 on a phone, "In their place" opens the stand-in under the row, and closes it again', async () => {
        const el = mount('c-kvell-home', KvellHome, { phone: true, data: smallCenter({ absences: [absent('t-ben', null, null)] }), today: MONDAY });
        await flush();
        const action = el.shadowRoot.querySelector('[data-group="out"] [data-action="stand-in"]');
        expect([action.textContent, action.getAttribute('aria-label')]).toEqual(['In their place', 'In their place, Ben Sample']);
        expect(standIn(el)).toBeNull();
        expect(action.getAttribute('aria-expanded')).toBe('false');
        action.click();
        await flush();
        expect(standIn(el).teacherId).toBe('t-ben');
        expect(el.shadowRoot.querySelector('[data-group="out"] [data-action="stand-in"]').getAttribute('aria-expanded')).toBe('true');
        el.shadowRoot.querySelector('[data-group="out"] [data-action="stand-in"]').click();
        await flush();
        expect(standIn(el)).toBeNull();
        expect(el.shadowRoot.querySelector('[data-group="out"] [data-action="stand-in"]').getAttribute('aria-expanded')).toBe('false');
        expect([...el.shadowRoot.querySelectorAll('[data-action]:not([data-action="stand-in"])')].every((b) => !b.hasAttribute('aria-expanded'))).toBe(true);
    });

    test('SHOW-161 at 900px and narrower the chosen card is hidden, so its links show once, under the row; Take out keeps its own width', () => {
        const fs = require('fs');
        const path = require('path');
        const css = (c) => fs.readFileSync(path.join(__dirname, '..', '..', c, `${c}.css`), 'utf8');
        // More specific than the card's own display: grid, which comes later in the file.
        expect(css('kvellHome')).toMatch(/@media \(max-width: 900px\) \{[\s\S]*?\.right > \[data-panel='chosen'\] \{\s*display: none;/);
        expect(css('kvellStandIn')).toMatch(/\.stand-in > \[data-action='ask-take-out'\],\s*\.stand-in > \.kv-actions \{\s*justify-self: start;/);
    });
});
