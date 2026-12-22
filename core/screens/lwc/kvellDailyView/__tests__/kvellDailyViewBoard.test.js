import KvellDailyView from 'c/kvellDailyView';
import { planDay } from 'kvell-test/testRules';
import { placesById } from 'c/coveragePlaces';
import { smallCenter, leadCenter, programCenter, MONDAY } from 'kvell-test/testCenters';
import { flushTask as flush, clearPage, mount } from 'kvell-test/testSupport';

// The Coverage board (D184): rooms gathered under their age groups, staffing as dots where it is a
// problem, a room's nap as a pale band, and today opening on now.

const fs = require('fs');
const path = require('path');
const shared = fs.readFileSync(path.join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
const own = fs.readFileSync(path.join(__dirname, '..', 'kvellDailyView.css'), 'utf8');

function render(input, extra = {}, date = MONDAY) {
    return mount('c-kvell-daily-view', KvellDailyView, { plan: planDay(input, date), rooms: [...placesById(input).values()], ageGroups: input.ageGroups, ...extra });
}

const all = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const texts = (nodes) => nodes.map((n) => n.textContent.trim());
const segs = (el, roomId) => [...el.shadowRoot.querySelectorAll(`.column[data-room-id="${roomId}"] .seg`)];
const dots = (seg) => [...seg.querySelectorAll('.seg-dots .kv-dot')].map((d) => (d.className.includes('kv-dot_there') ? 'there' : 'missing'));
const absent = (teacherId, start, end) => ({ id: `a-${teacherId}-${start}`, teacherId, date: MONDAY, start, end });

afterEach(() => {
    clearPage();
});

describe('SHOW-200 one board: rooms under their age groups, frozen names and times, opening on now', () => {
    test('SHOW-200 the rooms keep the center\'s order, each run of rooms sharing their age groups named once over them', () => {
        const input = smallCenter();
        // Two more toddler rooms: Robins right after Toddlers, and Wrens after Pre-K in the center's order.
        input.rooms = [...input.rooms.map((r) => (r.id === 'r-pre' ? { ...r, displayOrder: 3 } : r)),
            { id: 'r-rob', name: 'Robins', displayOrder: 2, active: true, childCount: 0, ageGroupIds: ['tod'] },
            { id: 'r-wren', name: 'Wrens', displayOrder: 4, active: true, childCount: 0, ageGroupIds: ['tod'] }];
        const el = render(input);
        expect(texts(all(el, '.room-name'))).toEqual(['Toddlers', 'Robins', 'Pre-K', 'Wrens']);
        expect(texts(all(el, '.room-group'))).toEqual(['Toddlers', 'Pre-K', 'Toddlers']);
        // A long name is cut at its rooms' edge, never drawn over the next group's, and said whole on hover.
        expect(all(el, '.room-group').map((g) => g.title)).toEqual(['Toddlers', 'Pre-K', 'Toddlers']);
        expect(own.match(/\.room-group \{([^}]*)\}/)[1]).toContain('overflow: clip');
        expect(all(el, '.room-group').map((g) => g.style.gridColumn)).toEqual(['span 2', 'span 1', 'span 1']);
        // A group's first room starts on a full line; its others on a faint one.
        expect(all(el, '.room-head').map((h) => h.className.includes('room-head_first'))).toEqual([true, false, true, true]);
        expect(all(el, 'ul.column').map((c) => c.className.includes('column_first'))).toEqual([true, false, true, true]);
        expect(own).toMatch(/\.room-head_first,\s*ul\.column_first \{\s*border-left-color: var\(--kv-line\);/);
        expect(own).toMatch(/\.room-group \{[^}]*background: var\(--kv-grey\);/);
    });

    test('SHOW-200 a room with no age group is under "No age group", one with several under all of them together, in the center\'s words', () => {
        const input = smallCenter();
        input.rooms = input.rooms.map((r) => (r.id === 'r-pre' ? { ...r, ageGroupIds: [] } : { ...r, ageGroupIds: ['tod', 'pre'] }));
        // Both groups start with the first room, so they are named in name order (ROOMS-6).
        expect(texts(all(render(input), '.room-group'))).toEqual(['Pre-K, Toddlers', 'No age group']);
        expect(texts(all(render(input, { words: { ageGroup: 'class' } }), '.room-group'))).toEqual(['Pre-K, Toddlers', 'No class']);
    });

    test('SHOW-200 the special programs come after the rooms, together under one group in the center\'s words, never joined to a room\'s group', () => {
        const input = programCenter({ covers: [] });
        const el = render(input);
        const groups = texts(all(el, '.room-group'));
        expect(groups.at(-1)).toBe('Special programs');
        expect(all(el, '.room-head').at(-1).className).toContain('room-head_program');
        // An age group named like the programs' heading stays its own group.
        const same = programCenter({ covers: [] });
        same.ageGroups = same.ageGroups.map((g) => ({ ...g, name: 'Special programs' }));
        const named = texts(all(render(same), '.room-group'));
        expect(named.slice(-2)).toEqual(['Special programs', 'Special programs']);
    });

    test('SHOW-200 the group and room names stay at the top and the time at the left while the board scrolls', () => {
        expect(shared).toMatch(/\.kv-grid \.head \{\s*position: sticky;\s*top: 0;/);
        expect(shared).toMatch(/\.kv-grid \.gutter \{\s*position: sticky;\s*left: 0;/);
        // The corner over the time spans both rows of the head; a group's name stays in view beside the time.
        expect(own).toMatch(/\.corner \{\s*grid-row: 1 \/ span 2;/);
        expect(own).toMatch(/\.room-group-name \{\s*position: sticky;\s*left: calc\(var\(--kv-gutter\) \+ var\(--kv-space-2\)\);/);
        const el = render(smallCenter());
        expect(el.shadowRoot.querySelector('.head').style.gridTemplateRows).toBe('auto auto');
    });

    test('SHOW-200 today opens scrolled to now, half an hour above it in view, once, without moving focus', async () => {
        // Now is 10:05: 185 minutes into a 7 AM day; half an hour above is 155 minutes (232.5px).
        const el = render(smallCenter({ absences: [absent('t-dov', '15:00', '16:00')] }), { now: '10:05' });
        const scroller = el.shadowRoot.querySelector('.scroller');
        const left = jest.fn();
        const top = jest.fn();
        Object.defineProperty(scroller, 'scrollLeft', { set: left, get: () => 0, configurable: true });
        Object.defineProperty(scroller, 'scrollTop', { set: top, get: () => 0, configurable: true });
        Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 2000 });
        Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 300 });
        window.dispatchEvent(new Event('resize'));
        await flush();
        // Now, not the first room under (Pre-K at 3:00 PM, SHOW-87), decides where it opens down the board.
        expect([left.mock.calls, top.mock.calls]).toEqual([[], [[155 * 1.5]]]);
        expect(el.shadowRoot.activeElement).toBeNull();
        el.now = '10:10';
        window.dispatchEvent(new Event('resize'));
        await flush();
        expect(top.mock.calls).toHaveLength(1);
    });
});

describe('SHOW-201 staffing shows only where it is a problem, as dots', () => {
    test('SHOW-201 a stretch under shows a dot for each person needed, filled for each there and hollow for each missing', () => {
        const el = render(smallCenter({ absences: [absent('t-ben', '09:00', '11:00')] }));
        const [under] = segs(el, 'r-tod').filter((s) => s.className.includes('kv-mark-under'));
        expect(dots(under)).toEqual(['there', 'missing']);
        // Seen only: the stretch's name says the count in words (SHOW-30).
        expect([under.querySelector('.seg-dots').getAttribute('aria-hidden'), under.getAttribute('aria-label')])
            .toEqual(['true', 'Toddlers, 9:00 AM to 11:00 AM: 1 teacher, needs 2, 1 under. Open the room.']);
        expect(shared).toMatch(/\.kv-dot \{[^}]*border-radius: 50%;\s*box-shadow: inset 0 0 0 2px var\(--kv-blue-deep\);/);
        expect(shared).toMatch(/\.kv-dot_there \{\s*background: var\(--kv-blue-deep\);/);
        expect(own).not.toMatch(/\.dot\b/);
        // Calm stretches show nothing.
        expect(segs(el, 'r-pre').map((s) => s.querySelector('.seg-label'))).toEqual([null]);
    });

    test('SHOW-201 where the dots don\'t fit across the column, the count in words: "2 of 10", never "2/10"', () => {
        const input = smallCenter();
        input.rooms = input.rooms.map((r) => (r.id === 'r-tod' ? { ...r, childCount: 40, napStart: null, napEnd: null } : r));
        const el = render(input);
        const [under] = segs(el, 'r-tod');
        expect([dots(under), under.querySelector('.seg-label').textContent, under.querySelector('.seg-label').className]).toEqual([[], '2 of 10', 'seg-label kv-on-mark']);
        expect(el.shadowRoot.querySelector('.view').textContent).not.toMatch(/\d\/\d/);
    });

    test('SHOW-201 a stretch without its lead shows its dots too', () => {
        const el = render(leadCenter({ absences: [absent('t-ana', '09:00', '10:00')],
            covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' }] }));
        const nolead = segs(el, 'r-tod').find((s) => s.className.includes('kv-mark-nolead'));
        expect(dots(nolead)).toEqual(['there', 'there']);
    });

    test('SHOW-201 the dots sit on a white backing, as a short stretch\'s count does, whatever the stretch\'s mark', () => {
        const rule = own.match(/\.column \.seg > \.seg-dots \{([^}]*)\}/)[1];
        expect(rule).toContain('background: var(--kv-white)');
    });
});

describe('SHOW-202 a room\'s nap as a pale band with a small moon', () => {
    test('SHOW-202 the nap window is a pale band down the room\'s column, seen only, its need at nap said with the room\'s', () => {
        const el = render(smallCenter());
        const nap = el.shadowRoot.querySelector('.column[data-room-id="r-tod"] .nap');
        // 12:30 PM is 330 minutes into a 7 AM day; two hours of nap.
        expect([nap.style.top, nap.style.height, nap.getAttribute('aria-hidden')]).toEqual([`${330 * 1.5}px`, `${120 * 1.5}px`, 'true']);
        expect(nap.querySelector('svg.nap-moon')).not.toBeNull();
        expect(el.shadowRoot.querySelector('.room-head[data-room-id="r-tod"] .sr').textContent).toBe('Needs 2, 1 at nap');
        expect(el.shadowRoot.querySelector('.column[data-room-id="r-pre"] .nap')).toBeNull();
        // In a widened column the band keeps the room's own width, as its stretches do.
        expect(own).toMatch(/\.column_wide \.seg,\s*\.column_wide \.nap \{\s*right: auto;\s*width: calc\(var\(--kv-col\) - 2 \* var\(--kv-space-1\)\);/);
        expect(own).toMatch(/\.nap \{[^}]*background: var\(--kv-blue-50\);[^}]*mix-blend-mode: multiply;\s*pointer-events: none;/);
    });

    test('SHOW-202 the moon sways gently, and is still when the person asks for less motion; a nap outside the hours drawn shows none', () => {
        expect(own).toMatch(/\.nap-moon \{[^}]*animation: rock var\(--kv-motion-sway\) infinite alternate;/);
        expect(own).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.expand,\s*\.nap-moon \{\s*animation: none;/);
        const input = smallCenter();
        input.rooms = input.rooms.map((r) => (r.id === 'r-tod' ? { ...r, napStart: '19:00', napEnd: '20:00' } : r));
        expect(render(input).shadowRoot.querySelector('.nap')).toBeNull();
    });
});
