import { createElement } from 'lwc';
import KvellDailyView from 'c/kvellDailyView';
import { planDay } from 'c/coverageRules';

// A made-up center. Every name here is invented.
const MONDAY = '2026-12-07';

function data(overrides = {}) {
    return {
        center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5] },
        ageGroups: [
            { id: 'tod', childrenPerTeacher: 4, napChildrenPerTeacher: 8 },
            { id: 'pre', childrenPerTeacher: 10 }
        ],
        rooms: [
            { id: 'r-pre', name: 'Pre-K', displayOrder: 2, active: true, childCount: 10, ageGroupIds: ['pre'] },
            { id: 'r-tod', name: 'Toddlers', displayOrder: 1, active: true, childCount: 8, napStart: '12:30', napEnd: '14:30', ageGroupIds: ['tod'] }
        ],
        teachers: [
            { id: 't-ana', name: 'Ana Example', role: 'lead', active: true },
            { id: 't-ben', name: 'Ben Sample', role: 'assistant', active: true },
            { id: 't-cara', name: 'Cara Float', role: 'float', active: true },
            { id: 't-dov', name: 'Dov Test', role: 'lead', active: true }
        ],
        usualBlocks: [
            { id: 'b1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '18:00' },
            { id: 'b2', teacherId: 't-ben', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '18:00' },
            { id: 'b3', teacherId: 't-cara', kind: 'onShift', weekday: 1, start: '07:00', end: '18:00' },
            { id: 'b4', teacherId: 't-dov', kind: 'room', roomId: 'r-pre', weekday: 1, start: '07:00', end: '18:00' }
        ],
        absences: [],
        covers: [],
        ...overrides
    };
}

function render(input, words) {
    const el = createElement('c-kvell-daily-view', { is: KvellDailyView });
    el.plan = planDay(input, MONDAY);
    el.rooms = input.rooms;
    el.teachers = input.teachers;
    el.words = words;
    document.body.appendChild(el);
    return el;
}

const all = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];

afterEach(() => {
    while (document.body.firstChild) document.body.removeChild(document.body.firstChild);
});

describe('daily view', () => {
    test('rooms run across the top in display order, time down the left (D31)', () => {
        const el = render(data());
        expect(all(el, '.room-name').map((n) => n.textContent)).toEqual(['Toddlers', 'Pre-K']);
        const hours = all(el, '.hour').map((n) => n.textContent);
        expect(hours[0]).toBe('7 AM');
        expect(hours).toContain('12 PM');
        expect(hours[hours.length - 1]).toBe('5 PM');
        expect(all(el, '.room-needs').map((n) => n.textContent)).toEqual(['needs 1 to 2', 'needs 1']);
    });

    test('each teacher in a room shows as a block; a cover is marked with a check', () => {
        const el = render(
            data({ covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }] })
        );
        const pre = el.shadowRoot.querySelector('.column[data-room-id="r-pre"]');
        const labels = [...pre.querySelectorAll('.block')].map((b) => b.textContent.trim());
        expect(labels).toEqual(['Dov T.', '✓ Cara F.']);
        const cover = [...pre.querySelectorAll('.block')].find((b) => b.textContent.includes('Cara'));
        expect(cover.className).toContain('block_cover');
        expect(cover.getAttribute('aria-label')).toBe('Cara Float, 9:00 AM to 10:00 AM, covering');
        expect(cover.getAttribute('title')).toBe('Cara Float');
    });

    test('overlapping teachers sit side by side, never on top of each other', () => {
        const el = render(data());
        const tod = [...el.shadowRoot.querySelectorAll('.column[data-room-id="r-tod"] .block')];
        expect(tod.map((b) => b.style.left)).toEqual(['0%', '50%']);
        expect(tod.map((b) => b.style.width)).toEqual(['50%', '50%']);
    });

    test('an under stretch shows a symbol and words, not just colour, and asks to assign cover', () => {
        const el = render(data({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' }] }));
        const alert = el.shadowRoot.querySelector('button[data-kind="under"]');
        expect(alert.textContent.trim()).toBe('⚠ 1 of 2');
        expect(alert.getAttribute('aria-label')).toBe('Toddlers: 1 of 2 teachers, 1 under, 9:00 AM to 11:00 AM. Assign cover.');
        expect(alert.className).toContain('kv-alert');

        const handler = jest.fn();
        el.addEventListener('assigncover', handler);
        alert.click();
        expect(handler.mock.calls[0][0].detail).toEqual({ roomId: 'r-tod', start: '09:00', end: '11:00' });
    });

    test('back-to-back under stretches become one target, so short ones never stack', () => {
        const el = render(
            data({
                absences: [
                    { id: 'a1', teacherId: 't-ben', date: MONDAY, start: '08:00', end: '08:10' },
                    { id: 'a2', teacherId: 't-ana', date: MONDAY, start: '08:05', end: '08:10' }
                ]
            })
        );
        const targets = [...el.shadowRoot.querySelectorAll('.column[data-room-id="r-tod"] button[data-kind="under"]')];
        expect(targets).toHaveLength(1);
        expect(targets[0].textContent.trim()).toBe('⚠ up to 2 under');
        expect(targets[0].getAttribute('aria-label')).toBe('Toddlers: up to 2 under, 8:00 AM to 8:10 AM. No teachers 8:05 AM to 8:10 AM. Assign cover.');
        expect(targets[0].dataset.start).toBe('08:00');
        expect(targets[0].dataset.end).toBe('08:10');
    });

    test('very short counts keep their screen-reader text but no crowded label', () => {
        const el = render(data({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '08:00', end: '08:10' }] }));
        const cells = [...el.shadowRoot.querySelectorAll('.column[data-room-id="r-tod"] [data-kind="staffing"]')];
        expect(cells.every((c) => c.getAttribute('role') === 'note')).toBe(true);
    });

    test('a room with no lead is marked, with the full wording for screen readers (D35)', () => {
        const el = render(data({ absences: [{ id: 'a1', teacherId: 't-ana', date: MONDAY, start: '13:00', end: '14:00' }] }));
        const mark = el.shadowRoot.querySelector('[data-kind="noLead"]');
        expect(mark.getAttribute('role')).toBe('note');
        expect(mark.getAttribute('aria-label')).toBe('Toddlers: no lead, 1:00 PM to 2:00 PM.');
        expect(el.shadowRoot.querySelector('button[data-kind="noLead"]')).toBeNull();
    });

    test('choosing a teacher asks to open them', () => {
        const el = render(data());
        const handler = jest.fn();
        el.addEventListener('openteacher', handler);
        el.shadowRoot.querySelector('.block[data-teacher-id="t-dov"]').click();
        expect(handler.mock.calls[0][0].detail).toEqual({ teacherId: 't-dov' });
    });

    test('uses the center\'s own words (D3)', () => {
        const el = render(
            data({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00' }] }),
            { under: 'short', cover: 'coverage' }
        );
        const alert = el.shadowRoot.querySelector('button[data-kind="under"]');
        expect(alert.getAttribute('aria-label')).toBe('Toddlers: 1 of 2 teachers, 1 short, 9:00 AM to 11:00 AM. Assign coverage.');
    });

    test('a closed day says so instead of showing an empty grid', () => {
        const el = render(data({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [2, 3, 4, 5] } }));
        expect(el.shadowRoot.querySelector('.closed').textContent).toBe('Closed day.');
        expect(all(el, '.column')).toHaveLength(0);
    });

    test('an early close shortens the grid to the day\'s hours (D51)', () => {
        const el = render(
            data({ center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: [{ id: 's1', date: MONDAY, closeTime: '12:00' }] } })
        );
        const hours = all(el, '.hour').map((n) => n.textContent);
        expect(hours[hours.length - 1]).toBe('11 AM');
    });

    test('never shows an absence reason (D25)', () => {
        const el = render(
            data({ absences: [{ id: 'a1', teacherId: 't-ben', date: MONDAY, start: '09:00', end: '11:00', reason: 'PRIVATE-REASON' }] })
        );
        expect(el.shadowRoot.innerHTML).not.toContain('PRIVATE-REASON');
    });

    test('a room with no age group shows that the ratio cannot be worked out', () => {
        const input = data();
        input.rooms = [{ ...input.rooms[0], ageGroupIds: [] }, input.rooms[1]];
        const el = render(input);
        expect(all(el, '.room-needs').map((n) => n.textContent)).toContain('⚠ Ratio unknown');
    });

    test('renders nothing at all until it has a plan', () => {
        const el = createElement('c-kvell-daily-view', { is: KvellDailyView });
        document.body.appendChild(el);
        expect(el.shadowRoot.querySelector('.view')).toBeNull();
    });

    test('each room shows teachers present against required through the day', () => {
        const el = render(data());
        const tod = [...el.shadowRoot.querySelectorAll('.column[data-room-id="r-tod"] [data-kind="staffing"]')];
        expect(tod.map((c) => c.textContent)).toEqual(['2 of 2', '2 of 1', '2 of 2']);
        expect(tod[1].getAttribute('aria-label')).toBe('Toddlers: 2 of 1 teachers, 12:30 PM to 2:30 PM.');
    });

    test('one overlap only narrows the blocks that overlap, not the whole day', () => {
        const input = data();
        input.usualBlocks = [
            { id: 'b1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '12:00' },
            { id: 'b2', teacherId: 't-ben', kind: 'room', roomId: 'r-tod', weekday: 1, start: '11:30', end: '18:00' },
            { id: 'b4', teacherId: 't-dov', kind: 'room', roomId: 'r-pre', weekday: 1, start: '07:00', end: '18:00' },
            { id: 'b5', teacherId: 't-cara', kind: 'room', roomId: 'r-tod', weekday: 1, start: '14:00', end: '15:00' }
        ];
        const el = render(input);
        const blocks = [...el.shadowRoot.querySelectorAll('.column[data-room-id="r-tod"] .block')];
        expect(blocks.map((b) => [b.dataset.teacherId, b.style.width])).toEqual([
            ['t-ana', '50%'],
            ['t-ben', '50%'],
            ['t-cara', '50%']
        ]);
        const lone = render({ ...input, usualBlocks: [input.usualBlocks[2]] });
        expect(lone.shadowRoot.querySelector('.block').style.width).toBe('100%');
    });

    test('a double-booked teacher shows in both rooms, marked, instead of vanishing', () => {
        const el = render(
            data({
                covers: [
                    { id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '09:00', end: '10:00' },
                    { id: 'c2', teacherId: 't-cara', roomId: 'r-pre', date: MONDAY, start: '09:00', end: '10:00' }
                ]
            })
        );
        for (const roomId of ['r-tod', 'r-pre']) {
            const block = el.shadowRoot.querySelector(`.column[data-room-id="${roomId}"] .block[data-teacher-id="t-cara"]`);
            expect(block.textContent.trim()).toBe('✕ Cara F.');
            expect(block.getAttribute('aria-label')).toBe('Cara Float, 9:00 AM to 10:00 AM, double-booked');
        }
    });

    test('the grid stretches to show time outside opening hours (D39)', () => {
        const el = render(data({ covers: [{ id: 'c1', teacherId: 't-cara', roomId: 'r-tod', date: MONDAY, start: '06:30', end: '07:00' }] }));
        expect(all(el, '.hour')[0].textContent).toBe('6 AM');
        const cover = el.shadowRoot.querySelector('.block[data-teacher-id="t-cara"]');
        expect(cover.style.top).toBe('36px');
        expect(cover.style.height).toBe('36px');
    });

    test('many rooms scroll sideways instead of wrapping under the time column', () => {
        const input = data();
        input.rooms = Array.from({ length: 12 }, (_, i) => ({ id: `r${i}`, name: `Room ${i}`, displayOrder: i, active: true, childCount: 4, ageGroupIds: ['tod'] }));
        const el = render(input);
        expect(el.shadowRoot.querySelector('.head').style.gridTemplateColumns).toBe('64px repeat(12, minmax(240px, 1fr))');
        expect(el.shadowRoot.querySelector('.scroller')).not.toBeNull();
    });

    test('a room closed for the day says so; missing names never show an id or crash', () => {
        const input = data({
            center: { openTime: '07:00', closeTime: '18:00', openWeekdays: [1, 2, 3, 4, 5], specialDays: [{ id: 's1', date: MONDAY, closed: true, roomIds: ['r-pre'] }] }
        });
        input.rooms = [input.rooms[0], { ...input.rooms[1], name: undefined }];
        input.teachers = input.teachers.map((t) => (t.id === 't-ben' ? { ...t, name: '' } : t));
        const el = render(input);
        expect(all(el, '.room-needs').map((n) => n.textContent)).toContain('Closed day');
        expect(all(el, '.room-name').map((n) => n.textContent)).toContain('(no name)');
        expect(el.shadowRoot.querySelector('.block[data-teacher-id="t-ben"]').textContent.trim()).toBe('(no name)');
        expect(el.shadowRoot.innerHTML).not.toContain('r-tod<');
    });

    test('edge cases: rooms or teachers not passed in, empty rooms, no age group, midnight hours', () => {
        const input = data();
        input.rooms = [
            { id: 'r-tod', name: 'Toddlers', active: true, childCount: 8, ageGroupIds: ['tod'] },
            { id: 'r-empty', name: 'Empty', active: true, childCount: 0, ageGroupIds: ['tod'] },
            { id: 'r-q', name: 'Unknown', active: true, childCount: 5 }
        ];
        input.usualBlocks = [...input.usualBlocks, { id: 'b9', teacherId: 't-ghost', kind: 'room', roomId: 'r-q', weekday: 1, start: '08:00', end: '09:00' }];
        input.teachers = [...input.teachers, { id: 't-ghost', name: 'Ghost', role: 'assistant', active: true }];
        const el = createElement('c-kvell-daily-view', { is: KvellDailyView });
        el.plan = planDay(input, MONDAY);
        el.rooms = input.rooms.slice(0, 2); // r-q is in the plan but not passed in
        el.teachers = input.teachers.filter((t) => t.id !== 't-ghost');
        document.body.appendChild(el);
        expect(all(el, '.room-name').map((n) => n.textContent)).toEqual(['(no name)', 'Empty', 'Toddlers']);
        expect(all(el, '.room-needs').map((n) => n.textContent)).toEqual(['⚠ Ratio unknown', 'needs 0', 'needs 2']);
        const ghost = el.shadowRoot.querySelector('.block[data-teacher-id="t-ghost"]');
        expect(ghost.textContent.trim()).toBe('(no name)');
        const unknown = [...el.shadowRoot.querySelectorAll('.column[data-room-id="r-q"] [data-kind="staffing"]')];
        expect(unknown.map((c) => c.textContent)).toEqual(['⚠ 0 of ?', '⚠ 1 of ?', '⚠ 0 of ?']);
        const ana = el.shadowRoot.querySelector('.block[data-teacher-id="t-ana"]');
        expect(ana.getAttribute('aria-label')).toBe('Ana Example (lead), 7:00 AM to 6:00 PM');

        const night = render({ ...data(), center: { openTime: '00:00', closeTime: '24:00', openWeekdays: [1, 2, 3, 4, 5] } });
        const hours = all(night, '.hour').map((n) => n.textContent);
        expect(hours[0]).toBe('12 AM');
        expect(hours[12]).toBe('12 PM');
    });

    test('with no rooms passed at all, the plan still draws safely', () => {
        const el = createElement('c-kvell-daily-view', { is: KvellDailyView });
        el.plan = planDay(data(), MONDAY);
        el.rooms = undefined;
        el.teachers = undefined;
        document.body.appendChild(el);
        expect(all(el, '.room-name').map((n) => n.textContent)).toEqual(['(no name)', '(no name)']);
    });

    test('a legend explains every mark, and opens and closes', async () => {
        const el = render(data());
        const toggle = el.shadowRoot.querySelector('.toolbar button');
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(el.shadowRoot.querySelector('.legend')).toBeNull();
        toggle.click();
        await Promise.resolve();
        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(all(el, '.legend li').map((li) => li.dataset.key)).toEqual(['staffing', 'under', 'cover', 'lead', 'double']);
        toggle.click();
        await Promise.resolve();
        expect(el.shadowRoot.querySelector('.legend')).toBeNull();
    });
});

// Cases an adversarial test round found (2026-12-05).
describe('daily view, break round', () => {
    test('a name of only spaces shows as (no name)', () => {
        const input = data();
        input.teachers = input.teachers.map((t) => (t.id === 't-ana' ? { ...t, name: '   ' } : t));
        const el = render(input);
        expect(el.shadowRoot.querySelector('.block[data-teacher-id="t-ana"]').textContent.trim()).toBe('(no name)');
    });

    test('a center with no rooms says so instead of showing an empty grid', () => {
        const el = render(data({ rooms: [], usualBlocks: [] }));
        expect(el.shadowRoot.querySelector('.closed').textContent).toBe('No rooms set up yet.');
        expect(el.shadowRoot.querySelector('.scroller')).toBeNull();
    });

    test('rooms with no display order sort by name with numbers in order', () => {
        const rooms = ['Room 10', 'Room 2', 'Room 1'].map((name, i) => ({ id: `r${i}`, name, active: true, childCount: 0, ageGroupIds: ['pre'] }));
        const el = render(data({ rooms, usualBlocks: [] }));
        expect(all(el, '.room-name').map((n) => n.textContent)).toEqual(['Room 1', 'Room 2', 'Room 10']);
    });

    test('two teachers who would share a short name keep their full names', () => {
        const input = data();
        input.teachers = input.teachers.map((t) => (t.id === 't-ben' ? { ...t, name: 'Ana Ebbington' } : t));
        const el = render(input);
        const labels = all(el, '.column[data-room-id="r-tod"] .block').map((b) => b.textContent.trim());
        expect(labels).toEqual(['Ana Example', 'Ana Ebbington']);
        expect(el.shadowRoot.querySelector('.block[data-teacher-id="t-dov"]').textContent.trim()).toBe('Dov T.');
    });

    test('a short under stretch does not cover the label after it', () => {
        const input = data({
            usualBlocks: [...data().usualBlocks, { id: 'k1', teacherId: 't-ben', kind: 'break', weekday: 1, start: '12:00', end: '12:05' }]
        });
        const el = render(input);
        const cells = all(el, '.column[data-room-id="r-tod"] .staffing > *');
        const i = cells.findIndex((c) => c.dataset.kind === 'under');
        expect(cells[i].getAttribute('style')).toContain('height:6px');
        expect(cells[i + 1].getAttribute('style')).toContain('padding-top:18px');
    });

    test('a short under stretch drops a label with too little room left, and the next button starts below it', () => {
        // Toddlers needs 2: under 08:00-08:05, fine 08:05-08:10, under 08:10-08:15, fine after.
        const brk = (id, start, end) => ({ id, teacherId: 't-ben', kind: 'break', weekday: 1, start, end });
        const el = render(data({ usualBlocks: [...data().usualBlocks, brk('k1', '08:00', '08:05'), brk('k2', '08:10', '08:15')] }));
        const cells = all(el, '.column[data-room-id="r-tod"] .staffing > *');
        const i = cells.findIndex((c) => c.dataset.kind === 'under');
        expect(cells[i + 1].textContent.trim()).toBe('');
        expect(cells[i + 2].dataset.kind).toBe('under');
        // The first button is drawn 24px tall; the second starts below it, not 12px into it.
        const topOf = (c) => Number(/top:([\d.]+)px/.exec(c.getAttribute('style'))[1]);
        expect(topOf(cells[i + 2])).toBe(topOf(cells[i]) + 24);
    });

    test('rooms that exist but are all inactive say so', () => {
        const input = data({ usualBlocks: [] });
        input.rooms = input.rooms.map((r) => ({ ...r, active: false }));
        const el = render(input);
        expect(el.shadowRoot.querySelector('.closed').textContent).toBe('No active rooms.');
    });

    test('short names that clash in different rooms keep their full names', () => {
        const input = data();
        input.teachers = input.teachers.map((t) => (t.id === 't-dov' ? { ...t, name: 'Ana Eastwood' } : t));
        const el = render(input);
        expect(el.shadowRoot.querySelector('.block[data-teacher-id="t-ana"]').textContent.trim()).toBe('Ana Example');
        expect(el.shadowRoot.querySelector('.block[data-teacher-id="t-dov"]').textContent.trim()).toBe('Ana Eastwood');
    });

    test('a child count that cannot be judged is named as the cause, not the ratio', () => {
        const input = data();
        input.rooms = input.rooms.map((r) => (r.id === 'r-pre' ? { ...r, childCount: -8 } : r));
        const el = render(input);
        expect(el.shadowRoot.querySelector('.room-head[data-room-id="r-pre"] .room-needs').textContent).toBe('⚠ Child count unknown');
        const cell = el.shadowRoot.querySelector('.column[data-room-id="r-pre"] [data-kind="staffing"]');
        expect(cell.getAttribute('aria-label')).toContain("The child count can't be worked out.");
    });

    test('Escape closes the legend from anywhere in the view', async () => {
        const el = render(data());
        el.shadowRoot.querySelector('[data-legend-toggle]').click();
        await Promise.resolve();
        el.shadowRoot.querySelector('.block').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await Promise.resolve();
        expect(el.shadowRoot.querySelector('.legend')).toBeNull();
    });

    test('a ratio that cannot be worked out is shown as a warning', () => {
        const input = data();
        input.rooms = [{ ...input.rooms[0], ageGroupIds: ['nope'] }, input.rooms[1]];
        const el = render(input);
        const cell = el.shadowRoot.querySelector('.column[data-room-id="r-pre"] [data-kind="staffing"]');
        expect(cell.className).toContain('kv-alert');
        expect(cell.getAttribute('aria-label')).toContain("The ratio can't be worked out.");
    });

    test('an emoji in a last name is kept whole when shortened', () => {
        const input = data();
        input.teachers = input.teachers.map((t) => (t.id === 't-dov' ? { ...t, name: 'Dov 😀Smith' } : t));
        const el = render(input);
        expect(el.shadowRoot.querySelector('.block[data-teacher-id="t-dov"]').textContent.trim()).toBe('Dov 😀.');
    });

    test('a plan without a no-lead list still draws', () => {
        const input = data();
        const el = createElement('c-kvell-daily-view', { is: KvellDailyView });
        const plan = planDay(input, MONDAY);
        el.plan = { ...plan, rooms: plan.rooms.map((r) => ({ ...r, noLead: undefined })) };
        el.rooms = input.rooms;
        el.teachers = input.teachers;
        document.body.appendChild(el);
        expect(all(el, '.lead-mark')).toHaveLength(0);
        expect(all(el, '.block').length).toBeGreaterThan(0);
    });

    test('the legend is a pop-up tied to its button, and Escape closes it', async () => {
        const el = render(data());
        const toggle = el.shadowRoot.querySelector('[data-legend-toggle]');
        toggle.click();
        await Promise.resolve();
        const legend = el.shadowRoot.querySelector('.legend');
        expect(toggle.getAttribute('aria-controls')).toBe(legend.id);
        legend.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await Promise.resolve();
        expect(el.shadowRoot.querySelector('.legend')).toBeNull();
        expect(el.shadowRoot.activeElement).toBe(toggle);
    });
});
