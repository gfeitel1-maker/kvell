import { createElement } from 'lwc';
import KvellTeachers from 'c/kvellTeachers';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, listen, changes, resetPage } from 'kvell-test/testSupport';

// D153: a new school year's usual weeks, prepared on Teachers from its first day (TEACH-58). Every name is invented.
const FIRST = '2027-01-04';

function render(data, from = FIRST) {
    const el = createElement('c-kvell-teachers', { is: KvellTeachers });
    el.data = data;
    el.today = MONDAY;
    el.from = from;
    document.body.appendChild(el);
    return el;
}

const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const $$ = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const groupOf = (el, key) => $$(el, `.group[data-group="${key}"] .kv-row b`).map((b) => b.textContent);

async function choose(el, id) {
    $(el, `.kv-row[data-id="${id}"]`).click();
    await flush();
}

afterEach(() => {
    resetPage();
});

describe('TEACH-58 Teachers while a new school year is prepared', () => {
    test('TEACH-58 the screen says it shows the new school year and that today\'s coverage stays; Back to today asks the frame to stop', async () => {
        const el = render(smallCenter());
        expect($(el, '[data-new-year]').textContent).toBe(
            "For the new school year, from Monday, January 4, 2027: teachers show as they will be then, and a change to a usual schedule starts that day. Today's coverage stays as it is."
        );
        const asked = listen(el, 'newyear');
        $(el, '[data-action="back-to-today"]').click();
        expect(asked.mock.calls.map((c) => c[0].detail)).toEqual([{ from: '' }]);
        el.from = '';
        await flush();
        expect($(el, '[data-new-year]')).toBeNull();
        // A first day that is today, or already past, is just today.
        el.from = MONDAY;
        await flush();
        expect($(el, '[data-new-year]')).toBeNull();
    });

    test('TEACH-58 teachers are grouped as they will be on the first day, and their usual week is the one from then', async () => {
        const data = smallCenter();
        // Ana's Toddlers week ends the day before the new year.
        data.usualBlocks = data.usualBlocks.map((b) => (b.id === 'b1' ? { ...b, effectiveUntil: '2027-01-03' } : b));
        const el = render(data);
        expect(groupOf(el, 'unplaced')).toContain('Ana Example');
        await choose(el, 't-ana');
        expect($(el, '[data-block="b1"]')).toBeNull();
        const today = render(data, '');
        expect(groupOf(today, 'placed')).toContain('Ana Example');
    });

    test('TEACH-58 a change to a block in use takes effect from the first day: the old one ends the day before it', async () => {
        const el = render(smallCenter());
        const saved = listen(el, 'save');
        await choose(el, 't-ana');
        $(el, '[data-block="b1"] [data-action="change"]').click();
        await flush();
        const remove = $(el, '[data-form] [data-action="remove"][data-id="b1"]');
        expect(remove.getAttribute('aria-label')).toContain(', from Jan 4');
        remove.click();
        await flush();
        $(el, '[data-action="remove-yes"]').click();
        await flush();
        expect(changes(saved)).toEqual([{ type: 'saveRecord', kind: 'usualBlock', record: { id: 'b1', effectiveUntil: '2027-01-03' }, token: expect.any(String) }]);
    });
});
