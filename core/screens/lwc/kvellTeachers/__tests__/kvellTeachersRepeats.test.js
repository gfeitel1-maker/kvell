import { createElement } from 'lwc';
import KvellTeachers from 'c/kvellTeachers';
import { planChange, sameBlock, repeatWords } from 'c/kvellUsualSchedule';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, listen, changes, resetPage, withCard } from 'kvell-test/testSupport';

// D154, D163: a usual block repeats every week or on chosen dates (TEACH-56, TEACH-62), and availability (TEACH-57). Every name is invented.
function render(data) {
    const el = createElement('c-kvell-teachers', { is: KvellTeachers });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}

const $ = (el, selector) => withCard(el).$(selector);
const $$ = (el, selector) => withCard(el).$$(selector);
const daySection = (el, day) => $(el, `.day[data-day="${day}"]`);
const blocksOn = (el, day) => [...daySection(el, day).querySelectorAll('.block')].map((li) => [li.querySelector('.when').textContent, li.querySelector('.block-what').textContent, li.querySelector('.block-note')?.textContent ?? '']);
const block = (id, teacherId, kind, weekday, start, end, extra = {}) => ({ id, teacherId, kind, weekday, start, end, ...extra });

async function choose(el, id) {
    $(el, `.kv-row[data-id="${id}"]`).click();
    await flush();
    el.shadowRoot.querySelector('c-kvell-person-popup').shadowRoot.querySelector('[data-fact]').click();
    await flush();
}

async function type(el, selector, value, root) {
    const input = (root ? root.querySelector(selector) : withCard(el).$(selector));
    input.value = value;
    input.dispatchEvent(new CustomEvent('change'));
    if (input.tagName === 'SELECT') input.dispatchEvent(new CustomEvent('focusout'));
    await flush();
}

async function addOn(el, day) {
    daySection(el, day).querySelector('[data-action="add-block"]').click();
    await flush();
    return daySection(el, day).querySelector('[data-form]');
}

afterEach(() => {
    resetPage();
});

describe('TEACH-56 R36 how a block repeats, in the block\'s own form', () => {
    test('TEACH-56 Repeats offers every week and chosen dates, nothing else (D163); every week asks nothing more', async () => {
        const el = render(smallCenter());
        const saved = listen(el, 'save');
        await choose(el, 't-cara');
        const form = await addOn(el, 2);
        expect([...form.querySelector('[data-field="repeats"]').options].map((o) => [o.value, o.textContent])).toEqual([
            ['weekly', 'Every week'],
            ['dates', 'On chosen dates']
        ]);
        // Every week asks nothing more (D155), and there is no first date (D163).
        expect([form.querySelector('[data-field="firstDate"]'), form.querySelector('[data-field="addDate"]')]).toEqual([null, null]);
        await type(el, '[data-field="kind"]', 'break', form);
        await type(el, '[data-field="start"]', '10:00', form);
        await type(el, '[data-field="end"]', '10:15', form);
        expect(changes(saved)[0].record).toEqual({ teacherId: 't-cara', kind: 'break', roomId: null, weekday: 2, start: '10:00', end: '10:15', effectiveFrom: MONDAY });
    });

    test('TEACH-56 on chosen dates the day isn\'t asked; dates are added and removed one by one, and the block saves with them', async () => {
        const el = render(smallCenter());
        const saved = listen(el, 'save');
        await choose(el, 't-cara');
        const form = await addOn(el, 2);
        await type(el, '[data-field="kind"]', 'break', form);
        await type(el, '[data-field="repeats"]', 'dates', form);
        expect(form.querySelector('[data-field="firstDate"]')).toBeNull();
        await type(el, '[data-field="start"]', '10:00', form);
        await type(el, '[data-field="end"]', '10:15', form);
        expect(saved).not.toHaveBeenCalled(); // no dates yet
        await type(el, '[data-field="addDate"]', '2026-12-16', form);
        expect(changes(saved)[0].record).toMatchObject({ teacherId: 't-cara', kind: 'break', weekday: null, repeats: 'dates', dates: ['2026-12-16'] });
        // More dates while it saves are kept in the form, in date order, each with its Remove.
        await type(el, '[data-field="addDate"]', '2026-12-09', form);
        await type(el, '[data-field="addDate"]', '2026-12-23', form);
        const chosen = () => $$(el, '[data-form] .chosen-date [data-action="remove-date"]').map((b) => b.dataset.date);
        expect(chosen()).toEqual(['2026-12-09', '2026-12-16', '2026-12-23']);
        $(el, '[data-form] [data-action="remove-date"][data-date="2026-12-16"]').click();
        await flush();
        expect(chosen()).toEqual(['2026-12-09', '2026-12-23']);
    });

    test('TEACH-56 blocks on chosen dates are listed apart, only when there are any', async () => {
        const without = render(smallCenter());
        await choose(without, 't-ana');
        expect(daySection(without, '')).toBeNull();
        resetPage();
        const data = smallCenter({
            usualBlocks: [block('d1', 't-cara', 'room', null, '13:00', '15:00', { roomId: 'r-tod', repeats: 'dates', dates: ['2026-12-15', '2026-12-22'] })]
        });
        const el = render(data);
        await choose(el, 't-cara');
        const dated = $(el, '.day_dates');
        expect(dated.textContent).toContain('On chosen dates');
        expect(dated.querySelector('.block-note').textContent).toContain('Dec 15');
        // Not on any weekday's list.
        expect([1, 2, 3, 4, 5].flatMap((d) => blocksOn(el, d)).map((b) => b[1])).not.toContain('Toddlers');
        expect($$(el, '.day:not(.day_dates) .block')).toEqual([]);
    });
});

describe('TEACH-56 R36 a changed block is the same when it lands on the same dates', () => {
    test('TEACH-56 R36 chosen dates compare by the dates, in any order; every week says nothing more', () => {
        const dated = block('d', 't-cara', 'room', null, '08:00', '12:00', { roomId: 'r-pre', repeats: 'dates', dates: ['2026-12-09', '2026-12-08'] });
        expect(sameBlock(dated, { ...dated, dates: '2026-12-08,2026-12-09' })).toBe(true);
        expect(sameBlock(dated, { ...dated, dates: '2026-12-08' })).toBe(false);
        expect(repeatWords(block('w', 't-cara', 'room', 1, '08:00', '12:00', { roomId: 'r-pre' }), MONDAY)).toBe('');
    });
});

describe('TEACH-62 R36 a block once set to every 2, 3 or 4 weeks is shown as a problem the admin fixes (D163)', () => {
    const OLD = block('r2', 't-cara', 'room', 3, '08:00', '12:00', { roomId: 'r-pre', repeats: 'every2' });
    const SAID = 'Every 2 weeks, which Kvell no longer does, so it isn\'t counted. Change it to every week or chosen dates.';

    test('TEACH-62 its row says, in plain words, that it isn\'t counted and what to do; Needs you names the teacher', async () => {
        expect(repeatWords(OLD, MONDAY)).toBe(SAID);
        expect(repeatWords({ ...OLD, repeats: 'every4' }, MONDAY)).toContain('Every 4 weeks, which Kvell no longer does');
        const el = render(smallCenter({ usualBlocks: [...smallCenter().usualBlocks, OLD] }));
        await flush();
        expect($(el, '[data-summary="repeats"]').textContent).toContain('Cara Float');
        await choose(el, 't-cara');
        expect(blocksOn(el, 3)[0][2]).toBe(SAID);
    });

    test('TEACH-62 SHOW-134 its form shows the old repeat as it is, with the error on Repeats; choosing every week saves it so', async () => {
        const el = render(smallCenter({ usualBlocks: [...smallCenter().usualBlocks, OLD] }));
        const saved = listen(el, 'save');
        await choose(el, 't-cara');
        $(el, '[data-block="r2"] [data-action="change"]').click();
        await flush();
        const form = $(el, '[data-form]');
        const repeats = form.querySelector('[data-field="repeats"]');
        expect([...repeats.options].map((o) => [o.value, o.textContent])).toEqual([
            ['every2', 'Every 2 weeks (no longer used)'],
            ['weekly', 'Every week'],
            ['dates', 'On chosen dates']
        ]);
        expect(repeats.value).toBe('every2');
        expect([form.querySelector('#block-repeats-error, .kv-error').textContent, repeats.getAttribute('aria-invalid')]).toEqual(['Kvell no longer repeats a block every 2 weeks. Choose Every week or On chosen dates.', 'true']);
        expect(saved).not.toHaveBeenCalled();
        await type(el, '[data-field="repeats"]', 'weekly', form);
        // As any change to a block in use: from today every week; the old one kept as it was, ending yesterday.
        expect(changes(saved)[0].changes.map((c) => c.record)).toEqual([
            { teacherId: 't-cara', kind: 'room', roomId: 'r-pre', weekday: 3, start: '08:00', end: '12:00', effectiveFrom: MONDAY },
            { id: 'r2', effectiveUntil: '2026-12-06' }
        ]);
    });
});

describe('TEACH-57 R37 availability on a teacher\'s schedule', () => {
    test('TEACH-57 "Available" is a kind of block with no room, and it never clashes with where they are placed', async () => {
        const el = render(smallCenter());
        const saved = listen(el, 'save');
        await choose(el, 't-ana'); // in Toddlers all Monday
        const form = await addOn(el, 1);
        expect([...form.querySelector('[data-field="kind"]').options].map((o) => o.textContent)).toContain('Available');
        await type(el, '[data-field="kind"]', 'available', form);
        expect(form.querySelector('[data-field="roomId"]')).toBeNull();
        await type(el, '[data-field="start"]', '08:00', form);
        await type(el, '[data-field="end"]', '12:00', form);
        expect(changes(saved)[0].record).toEqual({ teacherId: 't-ana', kind: 'available', roomId: null, weekday: 1, start: '08:00', end: '12:00', effectiveFrom: MONDAY });
    });

    test('TEACH-57 TEACH-41 availability is listed as "Available"; moved or copied, it clashes only with other availability', async () => {
        const data = smallCenter({
            usualBlocks: [...smallCenter().usualBlocks, block('av', 't-ana', 'available', 2, '08:00', '12:00'), block('av2', 't-ana', 'available', 3, '08:00', '12:00')]
        });
        const el = render(data);
        await choose(el, 't-ana');
        expect(blocksOn(el, 2).map((b) => b[1])).toEqual(['Available']);
        const plan = (intent) => planChange(data, MONDAY, intent);
        // Over her Toddlers day on Monday: allowed, it places nobody.
        expect(plan({ action: 'copy', blockId: 'av', to: { weekday: 1, start: '08:00', end: '12:00' } }).ok).toBe(true);
        // Over another availability: refused.
        expect(plan({ action: 'move', blockId: 'av', to: { weekday: 3, start: '11:00', end: '13:00' } })).toMatchObject({ ok: false, why: 'That overlaps Available, 8:00 AM to 12:00 PM, on Wednesday.' });
        // A room block over availability: allowed.
        expect(plan({ action: 'copy', blockId: 'b1', to: { weekday: 2, start: '07:00', end: '18:00' } }).ok).toBe(true);
    });
});
