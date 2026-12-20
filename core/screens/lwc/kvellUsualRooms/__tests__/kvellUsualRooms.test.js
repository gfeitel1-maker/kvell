import { createElement } from 'lwc';
import KvellUsualRooms from 'c/kvellUsualRooms';
import { draftsFor } from 'c/kvellMessages';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { testHost } from 'kvell-test/testHost';
import { previewCenter } from 'kvell-test/previewCenter';
import { boardOf, planPlacing } from 'c/kvellPlacing';
import { flush, clearPage } from 'kvell-test/testSupport';

const WEEK = [1, 2, 3, 4, 5];
const block = (id, teacherId, roomId, weekday, start = '07:00', end = '18:00', more = {}) => ({ id, teacherId, kind: roomId ? 'room' : 'onShift', roomId, weekday, start, end, ...more });

/** smallCenter with whole weeks, a teacher with no hours, emails to draft to, and a cover Ben has next week. */
function center() {
    const data = smallCenter();
    const blocks = [];
    for (const d of WEEK) blocks.push(block(`ana-${d}`, 't-ana', 'r-tod', d), block(`ben-${d}`, 't-ben', 'r-tod', d), block(`dov-${d}`, 't-dov', 'r-pre', d), block(`cara-${d}`, 't-cara', null, d));
    return {
        ...data,
        teachers: [...data.teachers.map((t) => ({ ...t, email: `${t.id}@example.test` })), { id: 't-eli', name: 'Eli Spare', role: 'substitute', active: true }],
        usualBlocks: blocks,
        covers: [{ id: 'cv1', teacherId: 't-ben', roomId: 'r-pre', date: '2026-12-15', start: '09:00', end: '10:00' }]
    };
}

function render(data = center(), props = {}) {
    const el = createElement('c-kvell-usual-rooms', { is: KvellUsualRooms });
    el.today = MONDAY;
    el.data = data;
    Object.assign(el, props);
    document.body.appendChild(el);
    return el;
}

const $ = (el, s) => el.shadowRoot.querySelector(s);
const all = (el, s) => [...el.shadowRoot.querySelectorAll(s)];
const column = (el, id) => $(el, `[data-column="${id}"]`);
const names = (el, id) => [...column(el, id).querySelectorAll('.card-name')].map((b) => b.textContent);
const cardIn = (el, id, name) => [...column(el, id).querySelectorAll('li.card')].find((c) => c.querySelector('.card-name').textContent === name);

function pointer(type, target, { x, y, id = 1, kind = 'mouse', buttons = type === 'pointerup' ? 0 : 1 }) {
    // As a browser's pointer events, composed: they reach the window, where a pressed card is followed (pressCard).
    const event = new MouseEvent(type, { bubbles: true, composed: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons });
    Object.assign(event, { pointerId: id, pointerType: kind });
    target.dispatchEvent(event);
}

/** Lays the board out: the board 1000px wide from x 0, Not placed 0-200, then each room 200px wide. */
function layOut(el) {
    const at = (node, left, width, top = 100, height = 600) => {
        node.getBoundingClientRect = () => ({ left, top, right: left + width, bottom: top + height, width, height, x: left, y: top });
    };
    at($(el, '.board'), 0, 1000);
    all(el, '[data-column]').forEach((c, i) => at(c, i * 200, 200));
}

/** Drags a card to a column's middle and lets go. */
async function drag(el, card, columnId) {
    layOut(el);
    const i = all(el, '[data-column]').findIndex((c) => c.dataset.column === columnId);
    pointer('pointerdown', card, { x: 50, y: 200 });
    pointer('pointermove', card, { x: 52, y: 201 });
    expect($(el, '.card_ghost')).toBeNull(); // a nudge is not a drag
    pointer('pointermove', card, { x: i * 200 + 100, y: 300 });
    await flush();
    return () => {
        pointer('pointerup', card, { x: i * 200 + 100, y: 300 });
        return flush();
    };
}

async function pickDate(el, date) {
    const field = $(el, 'c-kvell-date-field[data-field="from"]');
    field.value = date;
    field.dispatchEvent(new CustomEvent('change'));
    await flush();
}

afterEach(() => {
    clearPage();
    jest.restoreAllMocks();
});

describe('ROOMS-700 ROOMS-701 the board', () => {
    test('Not placed first, then a column for every room under its age group, each card with its name, role and days', async () => {
        const el = render();
        await flush();
        expect(all(el, '[data-column]').map((c) => c.dataset.column)).toEqual(['', 'r-tod', 'r-pre']);
        expect(all(el, '.lane-head').map((h) => h.textContent)).toEqual(['Toddlers', 'Pre-K']);
        expect(names(el, 'r-tod')).toEqual(['Ana Example', 'Ben Sample']);
        expect(names(el, '')).toEqual(['Cara Float', 'Eli Spare']);
        const ana = cardIn(el, 'r-tod', 'Ana Example');
        expect(ana.querySelector('.card-line').textContent).toBe('Lead');
        // ROOMS-717: filled for the days it covers, never a tick.
        expect([...ana.querySelectorAll('.day-mark')].map((d) => `${d.textContent}${d.classList.contains('day-mark_filled') ? '+' : ''}`).join('')).toBe('M+T+W+T+F+');
        expect(ana.querySelector('.card-days').getAttribute('aria-hidden')).toBe('true');
        expect(ana.querySelector('.card-name').getAttribute('aria-label')).toBe('Ana Example, Lead, Mondays to Fridays');
        expect(cardIn(el, '', 'Eli Spare').querySelector('.card-name').getAttribute('aria-label')).toBe('Eli Spare, Substitute, No days yet');
        expect($(el, '.column_out .room-name').textContent).toBe('Not placed · 2');
        expect($(el, '.board-title').textContent).toBe('Usual rooms');
    });

    test('with no rooms it says so; with no records it draws nothing', async () => {
        const el = render({ ...center(), rooms: [] });
        await flush();
        expect($(el, '.board-empty').textContent).toBe('No rooms yet. Add a room to place teachers.');
        const none = render(null);
        await flush();
        expect(none.shadowRoot.querySelector('section')).toBeNull();
    });
});

describe('ROOMS-703 counts on a usual day, and what a move would do', () => {
    test('ROOMS-717 each room\'s dots and words; the days are chosen at the top as day marks, one choice, starting on every day', async () => {
        const el = render();
        await flush();
        const marks = () => all(el, '.board-days button').map((b) => [b.textContent, b.getAttribute('aria-checked')]);
        // D215: Every day first, where the board starts, with every day filled.
        // Only the real choice is checked; the days are filled as a look.
        expect(marks()).toEqual([['Every day', 'true'], ['Mon', 'false'], ['Tue', 'false'], ['Wed', 'false'], ['Thu', 'false'], ['Fri', 'false']]);
        expect(all(el, '.board-days button').every((b) => b.classList.contains('day-mark_filled'))).toBe(true);
        expect(all(el, '.board-days button').map((b) => b.getAttribute('aria-label'))).toEqual(['Every day', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']);
        expect(all(el, '.board-days button').every((b) => b.type === 'button' && b.getAttribute('role') === 'radio' && b.className.includes('day-mark') && b.className.includes('kv-focus'))).toBe(true);
        // D238: one choice, a radio group named by its label in view; only the checked one is reached by Tab.
        const group = $(el, '.board-days');
        expect([group.getAttribute('role'), Boolean(group.getAttribute('aria-labelledby')), $(el, '.board-filter-label').textContent]).toEqual(['radiogroup', true, 'Counts on']);
        expect(all(el, '.board-days button').map((b) => b.tabIndex)).toEqual([0, -1, -1, -1, -1, -1]);
        // D238: the days all one width; Every day as wide as its words.
        expect(all(el, '.board-days button').slice(1).every((b) => b.classList.contains('board-choice_day'))).toBe(true);
        expect($(el, '.board-days button').classList.contains('board-choice_wide')).toBe(true);
        expect($(el, '[data-column="r-tod"] .column-head').getAttribute('aria-label')).toBe('Toddlers, 2 of 2. Open its details.');
        expect([...column(el, 'r-tod').querySelectorAll('.dot')].map((d) => d.className)).toEqual(['dot dot_there', 'dot dot_there']);
        // One day: that day alone filled.
        all(el, '.board-days button')[3].click();
        await flush();
        expect(marks()).toEqual([['Every day', 'false'], ['Mon', 'false'], ['Tue', 'false'], ['Wed', 'true'], ['Thu', 'false'], ['Fri', 'false']]);
        expect(all(el, '.board-days .day-mark_filled').map((b) => b.textContent)).toEqual(['Wed']);
        expect(all(el, '.board-days button').map((b) => b.tabIndex)).toEqual([-1, -1, -1, 0, -1, -1]);
        expect($(el, '[data-column="r-tod"] .column-head').getAttribute('aria-label')).toBe('Toddlers, 2 of 2. Open its details.');
        // And back to every day.
        all(el, '.board-days button')[0].click();
        await flush();
        expect(marks()[0][1]).toBe('true');
    });

    test('ROOMS-717 D238 on a phone a week of five days stays on one row; six or seven wrap, each day one width; the label\'s gap is wider than the focus halo', async () => {
        let el = render();
        await flush();
        expect($(el, '.board-days').classList.contains('board-days_many')).toBe(false);
        const six = center();
        six.center = { ...six.center, openWeekdays: [1, 2, 3, 4, 5, 6] };
        el.remove();
        el = render(six);
        await flush();
        expect([all(el, '.board-days button').length, $(el, '.board-days').classList.contains('board-days_many')]).toEqual([7, true]);
        // The phone rules themselves (Jest draws no layout): one row by default, wrapping for many days, one width each.
        const css = require('fs').readFileSync(require('path').join(__dirname, '..', 'kvellUsualRooms.css'), 'utf8');
        const phone = css.slice(css.indexOf('@media (max-width: 599.98px) {'));
        expect(phone).toMatch(/\.board-filters \{[^}]*gap: var\(--kv-space-2\) 0;/);
        expect(phone).toMatch(/\.board-days \{[^}]*flex-wrap: nowrap;/);
        expect(phone).toMatch(/\.board-days \.board-choice_day \{[^}]*flex: 1 1 0;/);
        expect(phone).toMatch(/\.board-days_many \{[^}]*flex-wrap: wrap;/);
        expect(phone).toMatch(/\.board-days_many \.board-choice_day \{[^}]*flex: 0 0 calc\(var\(--kv-control\) \+ var\(--kv-space-4\)\);/);
    });

    test('ROOMS-717 D238 the arrow keys, Home and End move along the days and choose, as the house chip groups do', async () => {
        const el = render();
        await flush();
        const key = async (k) => {
            const on = el.shadowRoot.activeElement ?? $(el, '.board-days [aria-checked="true"]');
            on.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, composed: true, cancelable: true }));
            await flush();
        };
        $(el, '.board-days button').focus();
        await key('ArrowRight');
        expect([$(el, '.board-days [aria-checked="true"]').textContent, el.shadowRoot.activeElement.textContent]).toEqual(['Mon', 'Mon']);
        await key('End');
        expect($(el, '.board-days [aria-checked="true"]').textContent).toBe('Fri');
        await key('ArrowRight');
        expect($(el, '.board-days [aria-checked="true"]').textContent).toBe('Every day');
        await key('ArrowLeft');
        expect($(el, '.board-days [aria-checked="true"]').textContent).toBe('Fri');
        await key('Home');
        expect($(el, '.board-days [aria-checked="true"]').textContent).toBe('Every day');
    });

    test('ROOMS-715 on every day a room short on some days says which, in view and to a screen reader; on one of them, short at times', async () => {
        const data = center();
        // Ben is not in Toddlers on Tuesdays and Thursdays.
        data.usualBlocks = data.usualBlocks.filter((b) => b.id !== 'ben-2' && b.id !== 'ben-4');
        const el = render(data);
        await flush();
        expect($(el, '[data-column="r-tod"] .column-head').getAttribute('aria-label')).toBe('Toddlers, 1 of 2, short on Tue, Thu. Open its details.');
        expect($(el, '[data-column="r-tod"] .short-line').textContent).toBe('Short on Tue, Thu');
        expect($(el, '[data-column="r-pre"] .short-line')).toBeNull();
        all(el, '.board-days button')[2].click();
        await flush();
        expect($(el, '[data-column="r-tod"] .column-head').getAttribute('aria-label')).toBe('Toddlers, 1 of 2, short at times. Open its details.');
        expect($(el, '[data-column="r-tod"] .short-line')).toBeNull();
        all(el, '.board-days button')[1].click();
        await flush();
        expect($(el, '[data-column="r-tod"] .column-head').getAttribute('aria-label')).toBe('Toddlers, 2 of 2. Open its details.');
    });

    test('dragged over a room, both rooms show what would happen, and one line names both', async () => {
        const el = render();
        await flush();
        const ben = cardIn(el, 'r-tod', 'Ben Sample');
        const letGo = await drag(el, ben, 'r-pre');
        expect($(el, '.card_ghost')).not.toBeNull();
        expect(ben.className).toContain('card_lifted');
        expect(column(el, 'r-pre').className).toContain('column_over');
        expect(column(el, 'r-pre').querySelector('.would').textContent).toBe('would be 2 of 1');
        expect(column(el, 'r-tod').querySelector('.would').textContent).toBe('would be 1 of 2, short every day');
        expect($(el, '.move-line').textContent).toBe('Every day: Toddlers would be 1 of 2, short every day · Pre-K would be 2 of 1');
        expect($(el, '[data-column="r-tod"] .column-head').getAttribute('aria-label')).toBe('Toddlers, 1 of 2, short every day. Open its details.');
        await letGo();
        expect($(el, '.card_ghost')).toBeNull();
    });

    test('ROOMS-716 on one day, the line names that day', async () => {
        const el = render();
        await flush();
        all(el, '.board-days button')[1].click();
        await flush();
        const ben = cardIn(el, 'r-tod', 'Ben Sample');
        const letGo = await drag(el, ben, 'r-pre');
        expect(column(el, 'r-tod').querySelector('.would').textContent).toBe('would be 1 of 2, short at times');
        expect($(el, '.move-line').textContent).toBe('On Mondays: Toddlers would be 1 of 2, short at times · Pre-K would be 2 of 1');
        await letGo();
    });
});

describe('ROOMS-702 dragging', () => {
    test('let go over its own room, an inactive one or outside the board, nothing moves; Escape and a cancelled pointer drop it', async () => {
        const data = center();
        data.rooms = [...data.rooms, { id: 'r-shut', name: 'Shut', displayOrder: 3, active: false, ageGroupIds: ['pre'] }];
        data.usualBlocks = [...data.usualBlocks, block('sh', 't-dov', 'r-shut', 6, '08:00', '09:00')];
        const el = render(data);
        await flush();
        const ben = () => cardIn(el, 'r-tod', 'Ben Sample');
        for (const target of ['r-tod', 'r-shut']) {
            const letGo = await drag(el, ben(), target);
            expect($(el, '.column_over')).toBeNull();
            await letGo();
            expect($(el, '.move-ask')).toBeNull();
        }
        layOut(el);
        pointer('pointerdown', ben(), { x: 250, y: 200 });
        pointer('pointermove', ben(), { x: 250, y: 900 });
        pointer('pointerup', ben(), { x: 250, y: 900 });
        await flush();
        expect($(el, '.move-ask')).toBeNull();
        // The pointer is held only once a press becomes a drag: held from the press, a browser sends the click
        // to the card, not the name pressed, and the name opens nothing (ROOMS-712).
        const held = jest.fn();
        ben().setPointerCapture = held;
        pointer('pointerdown', ben(), { x: 250, y: 200 });
        pointer('pointermove', ben(), { x: 252, y: 201 });
        expect(held).not.toHaveBeenCalled();
        pointer('pointermove', ben(), { x: 250, y: 900 });
        expect(held).toHaveBeenCalledWith(1);
        pointer('pointerup', ben(), { x: 250, y: 900 });
        await flush();
        // The click that ends a drag opens nothing.
        const opened = jest.fn();
        el.addEventListener('openteacher', opened);
        ben().querySelector('.card-name').click();
        await flush();
        expect(opened).not.toHaveBeenCalled();
        const letGo = await drag(el, ben(), 'r-pre');
        $(el, 'section').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await letGo();
        expect($(el, '.move-ask')).toBeNull();
        await drag(el, ben(), 'r-pre');
        pointer('pointercancel', ben(), { x: 300, y: 300 });
        await flush();
        expect($(el, '.card_ghost')).toBeNull();
        // Another pointer, or a right press, is not this drag.
        pointer('pointermove', ben(), { x: 500, y: 300, id: 9 });
        const right = new MouseEvent('pointerdown', { bubbles: true, button: 2 });
        Object.assign(right, { pointerId: 2, pointerType: 'mouse' });
        ben().dispatchEvent(right);
        pointer('pointerup', ben(), { x: 500, y: 300, id: 2 });
        await flush();
        expect($(el, '.move-ask')).toBeNull();
    });

    test('held near the board\'s edge, the board scrolls under the card', async () => {
        const frames = [];
        jest.spyOn(window, 'requestAnimationFrame').mockImplementation((fn) => frames.push(fn));
        jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
        const el = render();
        await flush();
        layOut(el);
        const board = $(el, '.board');
        const ben = cardIn(el, 'r-tod', 'Ben Sample');
        pointer('pointerdown', ben, { x: 250, y: 200 });
        pointer('pointermove', ben, { x: 990, y: 300 });
        expect(frames).toHaveLength(1);
        frames.shift()();
        frames.shift()();
        expect(board.scrollLeft).toBeGreaterThan(0);
        pointer('pointerup', ben, { x: 990, y: 300 });
        frames.shift()?.();
    });
});

describe('ROOMS-704 ROOMS-705 ROOMS-706 letting go asks the day it starts; Move saves it', () => {
    test('no day filled in; Move waits for one; Cancel puts the card back with nothing sent', async () => {
        const el = render();
        const sent = jest.fn();
        el.addEventListener('save', sent);
        await flush();
        const letGo = await drag(el, cardIn(el, 'r-tod', 'Ben Sample'), 'r-pre');
        await letGo();
        expect($(el, '.ask-title').textContent).toBe('Move Ben Sample to Pre-K');
        expect($(el, 'c-kvell-date-field').value).toBe('');
        expect($(el, '[data-action="confirm-move"]').disabled).toBe(true);
        // Drawn in its new room meanwhile, dashed.
        expect(names(el, 'r-pre')).toEqual(['Dov Test', 'Ben Sample']);
        expect(cardIn(el, 'r-pre', 'Ben Sample').className).toContain('card_pending');
        expect(names(el, 'r-tod')).toEqual(['Ana Example']);
        expect($(el, '[data-ask="counts"]').textContent).toBe('Every day: Toddlers would be 1 of 2, short every day · Pre-K would be 2 of 1');
        $(el, '[data-action="cancel-move"]').click();
        await flush();
        expect($(el, '.move-ask')).toBeNull();
        expect(names(el, 'r-tod')).toEqual(['Ana Example', 'Ben Sample']);
        expect(sent).not.toHaveBeenCalled();
        // Escape cancels too.
        const again = await drag(el, cardIn(el, 'r-tod', 'Ben Sample'), 'r-pre');
        await again();
        $(el, '.move-ask').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect($(el, '.move-ask')).toBeNull();
    });

    test('ROOMS-704 ROOMS-716 ROOMS-717 the card\'s days as day marks, all filled: unfilling one leaves it where it was; one must stay filled', async () => {
        const data = center();
        data.usualBlocks = [...data.usualBlocks.filter((b) => b.teacherId !== 't-dov'), block('dov-1', 't-dov', 'r-pre', 1)];
        const el = render(data);
        const sent = jest.fn();
        el.addEventListener('save', sent);
        await flush();
        // A card of one day is asked no days.
        let letGo = await drag(el, cardIn(el, 'r-pre', 'Dov Test'), 'r-tod');
        await letGo();
        expect($(el, '.ask-days')).toBeNull();
        $(el, '[data-action="cancel-move"]').click();
        await flush();
        letGo = await drag(el, cardIn(el, 'r-tod', 'Ben Sample'), 'r-pre');
        await letGo();
        // No radios, no check boxes: every day filled to start.
        expect(all(el, '.move-ask input[type="radio"], .move-ask input[type="checkbox"]')).toEqual([]);
        const marks = () => all(el, '.ask-days button');
        expect(marks().map((m) => [m.textContent, m.getAttribute('aria-label'), m.getAttribute('aria-pressed')])).toEqual([
            ['Mon', 'Monday', 'true'], ['Tue', 'Tuesday', 'true'], ['Wed', 'Wednesday', 'true'], ['Thu', 'Thursday', 'true'], ['Fri', 'Friday', 'true']
        ]);
        expect($(el, '.ask-days [role="group"]').getAttribute('aria-labelledby')).toBeTruthy();
        expect($(el, '[data-ask="days"]')).toBeNull();
        // Dov is in Pre-K on Mondays only, so Ben alone there the other days.
        expect($(el, '[data-ask="counts"]').textContent).toBe('Every day: Toddlers would be 1 of 2, short every day · Pre-K would be 1 of 1');
        // Unfilled, a day stays where it was, and the counts say so.
        marks()[1].click();
        marks()[3].click();
        await flush();
        expect(marks().map((m) => m.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'true', 'false', 'true']);
        expect($(el, '[data-ask="days"]').textContent).toBe('Tuesdays and Thursdays stay in Toddlers.');
        expect($(el, '[data-ask="days"]').className).toBe('kv-label');
        expect($(el, '[data-ask="counts"]').textContent).toBe('Every day: Toddlers would be 1 of 2, short on Mon, Wed, Fri · Pre-K would be 0 of 1, short on Tue, Thu');
        // Every day unfilled: one must stay filled, and Move waits.
        for (const m of [0, 2, 4]) marks()[m].click();
        await pickDate(el, '2026-12-14');
        expect($(el, '[data-ask="days"]').textContent).toBe('Keep at least one day filled.');
        expect($(el, '[data-ask="days"]').className).toBe('kv-error');
        expect($(el, '[data-ask="days"]').parentElement.getAttribute('aria-live')).toBe('polite');
        expect($(el, '[data-ask="counts"]')).toBeNull();
        expect($(el, '[data-action="confirm-move"]').disabled).toBe(true);
        marks()[0].click();
        marks()[2].click();
        await flush();
        expect($(el, '[data-ask="days"]').textContent).toBe('Tuesdays, Thursdays and Fridays stay in Toddlers.');
        expect($(el, '[data-action="confirm-move"]').disabled).toBe(false);
        $(el, '[data-action="confirm-move"]').click();
        await flush();
        expect(sent.mock.calls[0][0].detail.change).toMatchObject({ weekdays: [1, 3], days: 'Mondays and Wednesdays' });
    });

    test('Move saves one change from the day picked, says the hand changes kept, drafts for the teacher and can be undone', async () => {
        const el = render();
        const host = testHost(el, center(), { today: MONDAY });
        await flush();
        const letGo = await drag(el, cardIn(el, 'r-tod', 'Ben Sample'), 'r-pre');
        await letGo();
        await pickDate(el, '2026-12-14');
        expect($(el, '[data-ask="kept"]').textContent).toBe('1 change already made on Coverage for those days stays as it is.');
        $(el, '[data-action="confirm-move"]').click();
        await flush();
        expect($(el, '.board-status').textContent).toBe('Moving Ben Sample to Pre-K from Mon, Dec 14.');
        expect(names(el, 'r-pre')).toContain('Ben Sample');
        await host.settle();
        expect(host.sent).toHaveLength(1);
        expect(host.sent[0]).toMatchObject({ type: 'saveRecords', how: 'usualRoom', teacherId: 't-ben', roomId: 'r-pre', startDate: '2026-12-14', token: expect.stringMatching(/^placing-/) });
        expect($(el, '.board-status').textContent).toBe('Moved Ben Sample to Pre-K from Mon, Dec 14. 1 change already made on Coverage for those days stays as it is.');
        const data = host.data();
        // The old room keeps the days before; the cover stays.
        expect(data.usualBlocks.find((b) => b.id === 'ben-1').effectiveUntil).toBe('2026-12-13');
        expect(data.covers.map((c) => c.id)).toEqual(['cv1']);
        // MSG-700: one draft for Ben, about the first day of the change (next week, outside the coming week).
        const drafts = data.messages.filter((m) => m.status === 'draft');
        expect(drafts.map((m) => [m.teacherId, m.date])).toEqual([['t-ben', '2026-12-14']]);
        expect(drafts[0].body).toContain('Pre-K');
        // ROOMS-708: kept in the history by name.
        expect(host.door.history.map((h) => [h.label, h.area])).toContainEqual(['Moved Ben Sample to Pre-K from Mon, Dec 14', 'Schedules']);
    });

    test('ROOMS-708 Undo takes the whole move back as one', async () => {
        const { saver, data } = previewCenter(center(), { me: 'u1', today: MONDAY, at: Date.UTC(2026, 11, 7, 14, 0) });
        const card = [...boardOf(data(), MONDAY).cards.values()].find((c) => c.teacherId === 't-ben');
        const plan = planPlacing(data(), MONDAY, { card, to: 'r-pre', from: '2026-12-14', weekdays: [1, 3] });
        const kept = () => data().usualBlocks.map((b) => [b.id, b.roomId, b.effectiveUntil ?? null]);
        const before = kept();
        expect((await saver.save(plan.change)).ok).toBe(true);
        expect(saver.undoable().label).toBe('Moved Ben Sample to Pre-K from Mon, Dec 14, Mondays and Wednesdays');
        expect(data().usualBlocks.filter((b) => b.teacherId === 't-ben' && b.roomId === 'r-pre').map((b) => b.weekday)).toEqual([1, 3]);
        expect((await saver.save({ type: 'undo' })).ok).toBe(true);
        expect(kept()).toEqual(before);
    });

    test('MSG-700 MSG-60 during setup a move drafts nothing', () => {
        const data = center();
        const change = { type: 'saveRecords', changes: [], how: 'usualRoom', teacherId: 't-ben', firstDay: '2026-12-14', firstSetup: true };
        expect(draftsFor({ before: data, after: data, change, today: MONDAY })).toEqual([]);
    });

    test('a refusal says it wasn\'t saved and puts the card back', async () => {
        const el = render();
        const host = testHost(el, center(), { today: MONDAY });
        await flush();
        host.refuseNext('No.');
        const letGo = await drag(el, cardIn(el, 'r-tod', 'Ben Sample'), 'r-pre');
        await letGo();
        await pickDate(el, '2026-12-14');
        $(el, '[data-action="confirm-move"]').click();
        await host.settle();
        expect($(el, '.board-status').textContent).toBe("Ben Sample to Pre-K from Mon, Dec 14 wasn't saved.");
        expect(names(el, 'r-tod')).toEqual(['Ana Example', 'Ben Sample']);
        // An answer to another change afterwards (an Undo, say) clears what the board said.
        el.saved = { token: 'other', ok: true };
        await flush();
        expect($(el, '.board-status').textContent).toBe('');
    });

    test('a day refused in words: before today', async () => {
        const el = render();
        await flush();
        const letGo = await drag(el, cardIn(el, 'r-tod', 'Ben Sample'), 'r-pre');
        await letGo();
        await pickDate(el, '2026-12-01');
        $(el, '[data-action="confirm-move"]').click();
        await flush();
        expect($(el, '[data-ask="error"]').textContent).toBe('Pick today or a later day.');
        // Moving it back where it is sends nothing.
    });

    test('ROOMS-707 a first day outside the records held is asked for, and Move waits for it', async () => {
        const data = { ...center(), range: { from: '2026-11-30', to: '2027-01-07' } };
        const el = render(data);
        const asked = jest.fn();
        el.addEventListener('needdata', asked);
        await flush();
        const letGo = await drag(el, cardIn(el, 'r-tod', 'Ben Sample'), 'r-pre');
        await letGo();
        await pickDate(el, '2027-02-01');
        expect(asked.mock.calls.map((c) => c[0].detail)).toEqual([{ date: '2027-02-01' }]);
        expect($(el, '[data-ask="note"]').textContent).toBe("Reading Mon, Feb 1, 2027's records…");
        expect($(el, '[data-action="confirm-move"]').disabled).toBe(true);
        el.data = { ...center(), range: { from: '2027-01-25', to: '2027-03-03' } };
        await flush();
        expect($(el, '[data-ask="note"]')).toBeNull();
        expect($(el, '[data-action="confirm-move"]').disabled).toBe(false);
    });

    test('a card with no days is given the center\'s hours, said in the question', async () => {
        const el = render();
        const sent = jest.fn();
        el.addEventListener('save', sent);
        await flush();
        const letGo = await drag(el, cardIn(el, '', 'Eli Spare'), 'r-tod');
        await letGo();
        expect($(el, '.move-ask p.kv-label').textContent).toBe("Mondays to Fridays, the center's hours. Change them on their card after.");
        await pickDate(el, MONDAY);
        $(el, '[data-action="confirm-move"]').click();
        await flush();
        expect(sent.mock.calls[0][0].detail.change.changes).toHaveLength(5);
    });
});

describe('ROOMS-711 Move to… by keyboard', () => {
    test('asks the room too, leaving out the card\'s own; Cancel returns focus to Move to…', async () => {
        const el = render();
        const sent = jest.fn();
        el.addEventListener('save', sent);
        await flush();
        const ana = cardIn(el, 'r-tod', 'Ana Example');
        ana.querySelector('[data-action="move-to"]').click();
        await flush();
        expect($(el, '.ask-title').textContent).toBe('Move Ana Example');
        const select = $(el, 'select[data-field="to"]');
        expect(el.shadowRoot.activeElement).toBe(select);
        expect([...select.options].map((o) => o.textContent)).toEqual(['Choose a room', 'Not placed', 'Pre-K (Pre-K)']);
        await pickDate(el, '2026-12-14');
        expect($(el, '[data-action="confirm-move"]').disabled).toBe(true);
        select.value = 'r-pre';
        select.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect($(el, '.ask-title').textContent).toBe('Move Ana Example to Pre-K');
        // Said again to a screen reader: what the rooms would be, and the card drawn in its new room.
        expect($(el, '.ask-live[aria-live="polite"] [data-ask="counts"]').textContent).toBe('Every day: Toddlers would be 1 of 2, short every day · Pre-K would be 2 of 1');
        expect(cardIn(el, 'r-pre', 'Ana Example').querySelector('.card-name').getAttribute('aria-label')).toBe('Ana Example, Lead, Mondays to Fridays, moving here, not saved yet');
        select.value = '';
        select.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect($(el, '.ask-title').textContent).toBe('Move Ana Example to Not placed');
        $(el, '[data-action="confirm-move"]').click();
        await flush();
        expect(sent.mock.calls[0][0].detail.change).toMatchObject({ how: 'usualRoom', roomId: null });
        // Pressing a card's Move to… never starts a drag.
        const ben = cardIn(el, 'r-tod', 'Ben Sample');
        layOut(el);
        pointer('pointerdown', ben.querySelector('[data-action="move-to"]'), { x: 250, y: 200 });
        pointer('pointermove', ben, { x: 500, y: 300 });
        await flush();
        expect($(el, '.card_ghost')).toBeNull();
    });

    test('Cancel puts focus back on Move to…', async () => {
        const el = render();
        await flush();
        cardIn(el, 'r-tod', 'Ana Example').querySelector('[data-action="move-to"]').click();
        await flush();
        $(el, '[data-action="cancel-move"]').click();
        await flush();
        expect(el.shadowRoot.activeElement).toBe(cardIn(el, 'r-tod', 'Ana Example').querySelector('[data-action="move-to"]'));
    });
});

describe('ROOMS-709 ROOMS-712 search, a room\'s details and a teacher\'s card', () => {
    test('the search outlines what it names and jumps to it', async () => {
        const el = render();
        await flush();
        const board = $(el, '.board');
        Object.defineProperty(column(el, 'r-pre'), 'offsetLeft', { value: 640 });
        Object.defineProperty($(el, '.column_out'), 'offsetWidth', { value: 200 });
        el.query = 'dov';
        await flush();
        await flush();
        expect(board.scrollLeft).toBe(432);
        expect(cardIn(el, 'r-pre', 'Dov Test').className).toContain('card_found');
        el.query = 'toddlers';
        await flush();
        expect(column(el, 'r-tod').className).toContain('column_found');
        el.query = 'nobody';
        await flush();
    });

    test('a room\'s heading asks for its details', async () => {
        const el = render();
        const opened = jest.fn();
        el.addEventListener('openroom', opened);
        await flush();
        $(el, '[data-column="r-pre"] .column-head').click();
        expect(opened.mock.calls[0][0].detail).toEqual({ roomId: 'r-pre' });
    });

    test('ROOMS-712 D225 a card\'s name asks for the teacher\'s card (openteacher), and cardName gives the name that opened it', async () => {
        const el = render();
        const opened = jest.fn();
        el.addEventListener('openteacher', opened);
        await flush();
        const name = cardIn(el, 'r-tod', 'Ana Example').querySelector('.card-name');
        name.click();
        await flush();
        expect(opened.mock.calls.map((c) => c[0].detail)).toEqual([{ teacherId: 't-ana' }]);
        // With no card on the board, the board's own heading, so focus is never lost.
        expect([el.cardName('t-ana'), el.cardName('t-none')]).toEqual([name, $(el, '.board-title')]);
        // Never opened from here, a teacher's first card.
        expect(el.cardName('t-dov')).toBe(cardIn(el, 'r-pre', 'Dov Test').querySelector('.card-name'));
    });

    test('ROOMS-712 a mouse click on a name opens the teacher\'s card: the press holds no pointer, so the browser sends the click to the name, not the card', async () => {
        const el = render();
        const opened = jest.fn();
        el.addEventListener('openteacher', opened);
        await flush();
        layOut(el);
        const card = cardIn(el, 'r-tod', 'Ana Example');
        const name = card.querySelector('.card-name');
        let held = false;
        card.setPointerCapture = () => {
            held = true;
        };
        pointer('pointerdown', name, { x: 250, y: 200 });
        pointer('pointerup', name, { x: 250, y: 200 });
        // As a browser does: a click goes to the element holding the pointer, when one does.
        (held ? card : name).click();
        await flush();
        expect([held, opened.mock.calls.map((c) => c[0].detail)]).toEqual([false, [{ teacherId: 't-ana' }]]);
    });

    test('ROOMS-702 a mouse moving with no button down ends a press whose release the board never heard: no copy left, no move asked', async () => {
        const el = render();
        await flush();
        layOut(el);
        const ana = () => cardIn(el, 'r-tod', 'Ana Example');
        pointer('pointerdown', ana(), { x: 250, y: 200 });
        pointer('pointermove', ana(), { x: 450, y: 300 });
        await flush();
        expect(all(el, '.card_ghost').length).toBe(1);
        // The release went elsewhere (a menu took it); the next move has no button down.
        pointer('pointermove', document.body, { x: 460, y: 310, buttons: 0 });
        await flush();
        pointer('pointerup', document.body, { x: 460, y: 310 });
        await flush();
        expect([$(el, '.card_ghost'), all(el, '.card_lifted').length, $(el, '.move-ask')]).toEqual([null, 0, null]);
    });

    test('ROOMS-702 a press that leaves its card at once and is let go elsewhere ends there: no copy left following the pointer, no move asked', async () => {
        const el = render();
        await flush();
        layOut(el);
        const ana = () => cardIn(el, 'r-tod', 'Ana Example');
        // The first move is already off the card, below the board; it is let go there, on the page.
        pointer('pointerdown', ana(), { x: 250, y: 200 });
        pointer('pointermove', document.body, { x: 250, y: 900 });
        await flush();
        pointer('pointerup', document.body, { x: 250, y: 900 });
        await flush();
        expect([$(el, '.card_ghost'), $(el, '.move-ask')]).toEqual([null, null]);
        // Hovering a card afterwards, no button held, drags nothing.
        pointer('pointermove', ana(), { x: 450, y: 300 });
        await flush();
        expect([$(el, '.card_ghost'), all(el, '.card_lifted').length, $(el, '.move-ask')]).toEqual([null, 0, null]);
        // A second press while one is somehow still held ends the first: one copy at most.
        pointer('pointerdown', ana(), { x: 250, y: 200 });
        pointer('pointermove', ana(), { x: 250, y: 900 });
        pointer('pointerdown', cardIn(el, 'r-pre', 'Dov Test'), { x: 450, y: 200, id: 2 });
        pointer('pointermove', document.body, { x: 450, y: 900, id: 2 });
        await flush();
        expect(all(el, '.card_ghost').length).toBe(1);
        pointer('pointerup', document.body, { x: 450, y: 900, id: 2 });
        await flush();
        expect([all(el, '.card_ghost').length, $(el, '.move-ask')]).toEqual([0, null]);
    });

    test('ROOMS-712 ROOMS-713 records redrawing the opener\'s card under another key (a block changed from a later day): cardName still finds that teacher\'s card there, else their first', async () => {
        const el = render();
        await flush();
        cardIn(el, 'r-tod', 'Ana Example').querySelector('.card-name').click();
        await flush();
        // The change comes back: her Toddlers week now runs from a later day, so her card there has a new key.
        const data = center();
        data.usualBlocks = data.usualBlocks.map((b) => (b.teacherId === 't-ana' ? { ...b, effectiveFrom: '2026-12-14' } : b));
        el.data = data;
        await flush();
        const now = cardIn(el, 'r-tod', 'Ana Example').querySelector('.card-name');
        expect([now.dataset.key.includes('2026-12-14'), el.cardName('t-ana')]).toEqual([true, now]);
        // Gone from that room altogether: their first card elsewhere.
        const moved = center();
        moved.usualBlocks = moved.usualBlocks.map((b) => (b.teacherId === 't-ana' ? { ...b, roomId: 'r-pre' } : b));
        el.data = moved;
        await flush();
        expect(el.cardName('t-ana')).toBe(cardIn(el, 'r-pre', 'Ana Example').querySelector('.card-name'));
    });
});

describe('ROOMS-702 ROOMS-704 ROOMS-705 ROOMS-706 more of the move', () => {
    test('dragged to Not placed, the column says what it would be and the ask names it; the card keeps its hours', async () => {
        const el = render();
        const sent = jest.fn();
        el.addEventListener('save', sent);
        await flush();
        const letGo = await drag(el, cardIn(el, 'r-pre', 'Dov Test'), '');
        expect($(el, '.column_out').className).toContain('column_over');
        expect($(el, '.column_out .would').textContent).toBe('Every day: Pre-K would be 0 of 1, short every day');
        await letGo();
        expect($(el, '.ask-title').textContent).toBe('Move Dov Test to Not placed');
        await pickDate(el, '2026-12-14');
        $(el, '[data-action="confirm-move"]').click();
        await flush();
        expect(sent.mock.calls[0][0].detail.change).toMatchObject({ how: 'usualRoom', roomId: null });
    });

    test('ROOMS-704 ROOMS-716 a day unfilled on a card from Not placed stays where it is; on one day not filled, the line reads the first day that moves', async () => {
        const el = render();
        await flush();
        all(el, '.board-days button')[1].click();
        await flush();
        const letGo = await drag(el, cardIn(el, '', 'Cara Float'), 'r-tod');
        await letGo();
        all(el, '.ask-days button')[0].click();
        await flush();
        expect($(el, '[data-ask="days"]').textContent).toBe('Mondays stay where they are.');
        expect($(el, '[data-ask="counts"]').textContent).toBe('On Tuesdays: Toddlers would be 3 of 2');
    });

    test('several hand changes kept are counted; a date cleared waits again; a card gone from the records takes its question with it', async () => {
        const data = center();
        data.dayChanges = [{ id: 'dc1', teacherId: 't-ben', date: '2026-12-16', kind: 'room', roomId: 'r-pre', start: '09:00', end: '10:00' }];
        const el = render(data);
        await flush();
        const letGo = await drag(el, cardIn(el, 'r-tod', 'Ben Sample'), 'r-pre');
        await letGo();
        await pickDate(el, '2026-12-14');
        expect($(el, '[data-ask="kept"]').textContent).toBe('2 changes already made on Coverage for those days stay as they are.');
        await pickDate(el, '');
        expect($(el, '[data-action="confirm-move"]').disabled).toBe(true);
        expect($(el, '[data-ask="kept"]')).toBeNull();
        el.data = { ...data, usualBlocks: data.usualBlocks.filter((b) => b.teacherId !== 't-ben') };
        await flush();
        expect($(el, '.move-ask')).toBeNull();
    });

    test('a center with no hours set gives a card with no days none, and says nothing of hours', async () => {
        const data = center();
        data.center = { ...data.center, openTime: undefined, closeTime: undefined };
        const el = render(data);
        await flush();
        const letGo = await drag(el, cardIn(el, '', 'Eli Spare'), 'r-tod');
        await letGo();
        expect($(el, '.move-ask p.kv-label:not([data-ask])')).toBeNull();
    });

    test('held at the board\'s left edge it scrolls back; Escape with nothing held does nothing', async () => {
        const frames = [];
        jest.spyOn(window, 'requestAnimationFrame').mockImplementation((fn) => frames.push(fn));
        jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
        const el = render();
        await flush();
        layOut(el);
        const board = $(el, '.board');
        board.scrollLeft = 100;
        $(el, 'section').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        const ana = cardIn(el, 'r-tod', 'Ana Example');
        pointer('pointerdown', ana, { x: 250, y: 200 });
        pointer('pointermove', ana, { x: 30, y: 300 });
        frames.shift()();
        expect(board.scrollLeft).toBeLessThan(100);
        // Moved off the edge, the scrolling stops.
        pointer('pointermove', ana, { x: 500, y: 300 });
        frames.shift()();
        expect(frames).toHaveLength(0);
        pointer('pointerup', ana, { x: 500, y: 300 });
        await flush();
    });
});

describe('ROOMS-700 ROOMS-703 the board\'s edges', () => {
    test('a center open on no listed day counts Mondays; a room with no name says so; no query outlines nothing', async () => {
        const data = center();
        data.rooms = [...data.rooms, { id: 'r-blank', name: ' ', displayOrder: 3, active: true, ageGroupIds: ['pre'] }];
        const el = render(data, { query: null });
        await flush();
        expect(all(el, '.column_found, .card_found')).toEqual([]);
        expect(column(el, 'r-blank').querySelector('.room-name').textContent).toBe('(no name)');
        cardIn(el, 'r-tod', 'Ana Example').querySelector('[data-action="move-to"]').click();
        await flush();
        expect([...$(el, 'select').options].map((o) => o.textContent)).toContain('(no name) (Pre-K)');
    });
});

describe('ROOMS-718 D238 the age groups shown, in the same bar', () => {
    const groupChoices = (el) => all(el, '.board-groups button').map((b) => [b.textContent, b.getAttribute('aria-checked')]);
    const columns = (el) => all(el, '[data-column]').map((c) => c.dataset.column);
    const choose = async (el, name) => {
        all(el, '.board-groups button').find((b) => b.textContent === name).click();
        await flush();
    };

    test('ROOMS-718 under the days, on a row of its own, "Age groups" then All and each age group in the center\'s order, as the same day marks, one choice', async () => {
        const el = render();
        await flush();
        expect($(el, '.board-filter_groups .board-filter-label').textContent).toBe('Age groups');
        // Youngest first (ROOMS-6): Toddlers and Pre-K in their rooms' order, then Infants, which no room uses.
        expect(groupChoices(el)).toEqual([['All', 'true'], ['Toddlers', 'false'], ['Pre-K', 'false'], ['Infants', 'false']]);
        const group = $(el, '.board-groups');
        expect(group.getAttribute('role')).toBe('radiogroup');
        expect(all(el, '.board-groups button').every((b) => b.getAttribute('role') === 'radio' && b.className.includes('day-mark') && b.classList.contains('board-choice_wide'))).toBe(true);
        expect($(el, '.board-groups button').getAttribute('aria-label')).toBe('All age groups');
        // All filled as its look; only the one checked is reached by Tab.
        expect(all(el, '.board-groups button').every((b) => b.classList.contains('day-mark_filled'))).toBe(true);
        expect(all(el, '.board-groups button').map((b) => b.tabIndex)).toEqual([0, -1, -1, -1]);
        expect(columns(el)).toEqual(['', 'r-tod', 'r-pre']);
    });

    test('ROOMS-718 an age group chosen narrows the board to its rooms, Not placed staying; one with no room says so; All shows every room again', async () => {
        const el = render();
        await flush();
        await choose(el, 'Pre-K');
        expect(groupChoices(el)).toEqual([['All', 'false'], ['Toddlers', 'false'], ['Pre-K', 'true'], ['Infants', 'false']]);
        expect(all(el, '.board-groups .day-mark_filled').map((b) => b.textContent)).toEqual(['Pre-K']);
        expect(columns(el)).toEqual(['', 'r-pre']);
        expect(all(el, '.lane-head').map((h) => h.textContent)).toEqual(['Pre-K']);
        await choose(el, 'Infants');
        expect(columns(el)).toEqual(['']);
        expect($(el, '.board-empty').textContent).toBe('No rooms in Infants.');
        await choose(el, 'All');
        expect(columns(el)).toEqual(['', 'r-tod', 'r-pre']);
    });

    test('ROOMS-718 a room with several age groups shows under each, under its own heading', async () => {
        const data = center();
        data.rooms = data.rooms.map((r) => (r.id === 'r-pre' ? { ...r, ageGroupIds: ['tod', 'pre'] } : r));
        const el = render(data);
        await flush();
        await choose(el, 'Toddlers');
        expect(columns(el)).toEqual(['', 'r-tod', 'r-pre']);
        await choose(el, 'Pre-K');
        expect([columns(el), all(el, '.lane-head').map((h) => h.textContent)]).toEqual([['', 'r-pre'], ['Toddlers, Pre-K']]);
    });

    test('ROOMS-718 ROOMS-703 it works with the day chosen: the counts stay those of the day, room by room', async () => {
        const data = center();
        data.usualBlocks = data.usualBlocks.filter((b) => b.id !== 'dov-2');
        const el = render(data);
        await flush();
        all(el, '.board-days button')[2].click();
        await flush();
        await choose(el, 'Pre-K');
        expect($(el, '.board-days [aria-checked="true"]').textContent).toBe('Tue');
        expect($(el, '[data-column="r-pre"] .column-head').getAttribute('aria-label')).toMatch(/^Pre-K, 0 of 1/);
        all(el, '.board-days button')[1].click();
        await flush();
        expect([columns(el), $(el, '[data-column="r-pre"] .column-head').getAttribute('aria-label')]).toEqual([['', 'r-pre'], 'Pre-K, 1 of 1. Open its details.']);
    });

    test('ROOMS-718 ROOMS-709 the arrow keys move along the age groups; the search jumps among the rooms shown; Move to… still offers every room', async () => {
        const el = render();
        await flush();
        const first = $(el, '.board-groups button');
        first.focus();
        first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, composed: true, cancelable: true }));
        await flush();
        expect([groupChoices(el)[1], el.shadowRoot.activeElement.textContent]).toEqual([['Toddlers', 'true'], 'Toddlers']);
        el.query = 'Pre';
        await flush();
        expect(all(el, '.column_found').map((c) => c.dataset.column)).toEqual([]);
        cardIn(el, 'r-tod', 'Ana Example').querySelector('[data-action="move-to"]').click();
        await flush();
        expect(all(el, 'select[data-field="to"] option').map((o) => o.value)).toContain('r-pre');
    });

    test('ROOMS-718 an age group with no name is "(no name)", never a blank button', async () => {
        const data = center();
        data.ageGroups = [...data.ageGroups, { id: 'blank', name: '  ', childrenPerTeacher: 5 }];
        const el = render(data);
        await flush();
        const blank = all(el, '.board-groups button').find((b) => b.dataset.value === 'blank');
        expect([blank.textContent, blank.getAttribute('aria-label')]).toEqual(['(no name)', '(no name)']);
        blank.click();
        await flush();
        expect($(el, '.board-empty').textContent).toBe('No rooms in (no name).');
    });

    test('ROOMS-718 ROOMS-709 a search match the age group hides is said, by room or by person; nothing said once it is shown or matches nothing', async () => {
        const el = render();
        await flush();
        const hidden = () => $(el, '.board-hidden').textContent;
        expect($(el, '.board-hidden').getAttribute('aria-live')).toBe('polite');
        await choose(el, 'Toddlers');
        el.query = 'Pre-K';
        await flush();
        expect(hidden()).toBe('Pre-K is in Pre-K, not shown.');
        el.query = 'Dov';
        await flush();
        expect(hidden()).toBe('Dov Test is in Pre-K, not shown.');
        // Found among the rooms shown (or in Not placed): nothing to say.
        el.query = 'Ana';
        await flush();
        expect(hidden()).toBe('');
        el.query = 'Cara';
        await flush();
        expect(hidden()).toBe('');
        el.query = 'zzz';
        await flush();
        expect(hidden()).toBe('');
        el.query = 'Dov';
        await choose(el, 'All');
        expect(hidden()).toBe('');
    });

    test('ROOMS-718 ROOMS-712 a card or room the filter hides gives focus back to the board\'s heading as it closes', async () => {
        const el = render();
        await flush();
        cardIn(el, 'r-pre', 'Dov Test').querySelector('.card-name').click();
        await flush();
        await choose(el, 'Toddlers');
        expect(el.cardName('t-dov')).toBe($(el, '.board-title'));
        expect(el.roomHead('r-pre')).toBe($(el, '.board-title'));
        // Shown, they come back to their own.
        expect(el.roomHead('r-tod')).toBe($(el, '[data-id="r-tod"]'));
    });

    test('ROOMS-718 an age group removed while chosen puts the board back on All; with no age groups the choice is not shown', async () => {
        const el = render();
        await flush();
        await choose(el, 'Pre-K');
        const data = center();
        el.data = { ...data, ageGroups: data.ageGroups.filter((g) => g.id !== 'pre') };
        await flush();
        expect([groupChoices(el)[0], columns(el)]).toEqual([['All', 'true'], ['', 'r-tod', 'r-pre']]);
        el.data = { ...data, ageGroups: [] };
        await flush();
        expect($(el, '.board-groups')).toBeNull();
    });

    test('ROOMS-718 neither choice is kept when the screen is left: back, the board starts on Every day and All', async () => {
        let el = render();
        await flush();
        all(el, '.board-days button')[2].click();
        await choose(el, 'Pre-K');
        el.remove();
        el = render();
        await flush();
        expect([$(el, '.board-days [aria-checked="true"]').textContent, groupChoices(el)[0]]).toEqual(['Every day', ['All', 'true']]);
    });
});
