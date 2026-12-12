import { createElement } from 'lwc';
import KvellTeachers from 'c/kvellTeachers';
import { planChange, sameBlock, repeatWords } from 'c/kvellUsualSchedule';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, listen, changes, resetPage } from 'kvell-test/testSupport';
import { shownError, markedWrong } from 'kvell-test/fieldDriver';

// D154: a usual block repeats as the center sets it (TEACH-56), and availability (TEACH-57). Every name is invented.
function render(data) {
    const el = createElement('c-kvell-teachers', { is: KvellTeachers });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    return el;
}

const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const $$ = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const daySection = (el, day) => $(el, `.day[data-day="${day}"]`);
const blocksOn = (el, day) => [...daySection(el, day).querySelectorAll('.block')].map((li) => [li.querySelector('.when').textContent, li.querySelector('.block-what').textContent, li.querySelector('.block-note')?.textContent ?? '']);
const block = (id, teacherId, kind, weekday, start, end, extra = {}) => ({ id, teacherId, kind, weekday, start, end, ...extra });

async function choose(el, id) {
    $(el, `.kv-row[data-id="${id}"]`).click();
    await flush();
}

async function type(el, selector, value, root) {
    const input = (root ?? el.shadowRoot).querySelector(selector);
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
    test('TEACH-56 Repeats offers every week to every 4 weeks and chosen dates; the first date shows only for a rotation, and saves with it', async () => {
        const el = render(smallCenter());
        const saved = listen(el, 'save');
        await choose(el, 't-cara');
        const form = await addOn(el, 2);
        expect([...form.querySelector('[data-field="repeats"]').options].map((o) => [o.value, o.textContent])).toEqual([
            ['weekly', 'Every week'],
            ['every2', 'Every 2 weeks'],
            ['every3', 'Every 3 weeks'],
            ['every4', 'Every 4 weeks'],
            ['dates', 'On chosen dates']
        ]);
        // Every week asks nothing more (D155).
        expect([form.querySelector('[data-field="firstDate"]'), form.querySelector('[data-field="addDate"]')]).toEqual([null, null]);
        await type(el, '[data-field="kind"]', 'break', form);
        await type(el, '[data-field="repeats"]', 'every2', form);
        expect(form.querySelector('[data-field="firstDate"]')).not.toBeNull();
        expect(form.querySelector('[data-field="addDate"]')).toBeNull();
        await type(el, '[data-field="start"]', '10:00', form);
        await type(el, '[data-field="end"]', '10:15', form);
        expect(saved).not.toHaveBeenCalled(); // a rotation needs its first date
        await type(el, '[data-field="firstDate"]', '2026-12-17', form);
        expect(changes(saved)[0].record).toEqual({ teacherId: 't-cara', kind: 'break', roomId: null, weekday: 2, start: '10:00', end: '10:15', effectiveFrom: MONDAY, repeats: 'every2', firstDate: '2026-12-17' });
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

    test('TEACH-56 a rotation says how it repeats on its day; blocks on chosen dates are listed apart, only when there are any', async () => {
        const without = render(smallCenter());
        await choose(without, 't-ana');
        expect(daySection(without, '')).toBeNull();
        resetPage();
        const data = smallCenter({
            usualBlocks: [
                block('r2', 't-cara', 'room', 3, '08:00', '12:00', { roomId: 'r-pre', repeats: 'every2', firstDate: '2026-12-09' }),
                block('d1', 't-cara', 'room', null, '13:00', '15:00', { roomId: 'r-tod', repeats: 'dates', dates: ['2026-12-15', '2026-12-22'] })
            ]
        });
        const el = render(data);
        await choose(el, 't-cara');
        expect(blocksOn(el, 3)[0][2]).toContain('Every 2 weeks from Wed, Dec 9');
        expect(daySection(el, 'dates') ?? $(el, '.day_dates')).not.toBeNull();
        const dated = $(el, '.day_dates');
        expect(dated.textContent).toContain('On chosen dates');
        expect(dated.querySelector('.block-note').textContent).toContain('Dec 15');
        // Not on any weekday's list.
        expect([1, 2, 3, 4, 5].flatMap((d) => blocksOn(el, d)).map((b) => b[1])).not.toContain('Toddlers');
    });
});

describe('TEACH-56 R36 a changed block is the same when it lands on the same dates', () => {
    test('TEACH-56 R36 a rotation\'s row says the first date it lands on, not the date as typed', () => {
        const every2 = (firstDate) => block('r', 't-cara', 'room', 1, '08:00', '12:00', { roomId: 'r-pre', repeats: 'every2', firstDate });
        // A Thursday first date: that week's Monday is before it, so it first lands two weeks on.
        expect(repeatWords(every2('2026-12-10'), MONDAY)).toBe('Every 2 weeks from Mon, Dec 21');
        expect(repeatWords(every2('2026-12-14'), MONDAY)).toBe('Every 2 weeks from Mon, Dec 14');
        expect(repeatWords({ ...every2('2026-12-24'), repeats: 'every3' }, MONDAY)).toBe('Every 3 weeks from Mon, Jan 11, 2027');
        expect(repeatWords(every2(null), MONDAY)).toBe('Every 2 weeks, no first date');
    });

    test('TEACH-56 a first date moved within the rotation\'s rhythm to the same first applying day changes nothing; another first Monday does', () => {
        const held = block('r', 't-cara', 'room', 1, '08:00', '12:00', { roomId: 'r-pre', repeats: 'every2', firstDate: '2026-12-08' });
        expect(sameBlock(held, { ...held, firstDate: '2026-12-21' })).toBe(true);
        expect(sameBlock(held, { ...held, firstDate: '2026-12-14' })).toBe(false);
        expect(sameBlock(held, { ...held, firstDate: '2027-01-04' })).toBe(false);
        const dated = block('d', 't-cara', 'room', null, '08:00', '12:00', { roomId: 'r-pre', repeats: 'dates', dates: ['2026-12-09', '2026-12-08'] });
        expect(sameBlock(dated, { ...dated, dates: '2026-12-08,2026-12-09' })).toBe(true);
    });
});

describe('TEACH-56 SHOW-134 the first date and the dates carry their own errors', () => {
    // The selector the form moves focus with when it shows what stops a save (retryBlock).
    const firstWrong = (el) => $(el, '[data-form] [aria-invalid="true"], [data-form] [data-invalid="true"]');

    test('TEACH-56 a rotation with no first date: the First date field says so and is the field marked wrong, not Repeats', async () => {
        const el = render(smallCenter());
        await choose(el, 't-cara');
        const form = await addOn(el, 2);
        await type(el, '[data-field="kind"]', 'break', form);
        await type(el, '[data-field="start"]', '10:00', form);
        await type(el, '[data-field="end"]', '10:15', form);
        await type(el, '[data-field="repeats"]', 'every2', form);
        const first = form.querySelector('[data-field="firstDate"]');
        expect([shownError(first), markedWrong(first)]).toEqual(['Choose the first date it happens.', true]);
        expect(form.querySelector('[data-field="repeats"]').getAttribute('aria-invalid')).toBe('false');
        expect(firstWrong(el)).toBe(first);
    });

    test('TEACH-56 chosen dates with none: the Add a date field says so and is the field marked wrong', async () => {
        const el = render(smallCenter());
        await choose(el, 't-cara');
        const form = await addOn(el, 2);
        await type(el, '[data-field="kind"]', 'break', form);
        await type(el, '[data-field="start"]', '10:00', form);
        await type(el, '[data-field="end"]', '10:15', form);
        await type(el, '[data-field="repeats"]', 'dates', form);
        const add = form.querySelector('[data-field="addDate"]');
        expect([shownError(add), markedWrong(add)]).toEqual(['Choose at least one date.', true]);
        expect(firstWrong(el)).toBe(add);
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
