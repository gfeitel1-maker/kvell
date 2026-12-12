import { createElement } from 'lwc';
import KvellNewYear from 'c/kvellNewYear';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, listen, resetPage } from 'kvell-test/testSupport';
import { testHost } from 'kvell-test/testHost';

// D153: Setup's "New school year". Today is Monday 7 December 2026; every name is invented.
const FIRST = '2027-01-04';

function render({ data = smallCenter(), from = FIRST } = {}) {
    const el = createElement('c-kvell-new-year', { is: KvellNewYear });
    el.data = data;
    el.today = MONDAY;
    el.from = from;
    document.body.appendChild(el);
    return el;
}

const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const $$ = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const people = (el) => $$(el, '.people li').map((li) => [li.querySelector('input').dataset.id, li.querySelector('.note')?.textContent ?? '']);

async function pick(el, value, unreadable = false) {
    const field = $(el, '[data-field="from"]');
    Object.defineProperty(field, 'value', { value, configurable: true });
    Object.defineProperty(field, 'unreadable', { value: unreadable, configurable: true });
    field.dispatchEvent(new CustomEvent('change'));
    await flush();
}

async function tick(el, id) {
    const box = $(el, `input[data-id="${id}"]`);
    box.checked = !box.checked;
    box.dispatchEvent(new CustomEvent('change'));
    await flush();
}

async function press(el, action) {
    $(el, `[data-action="${action}"]`).click();
    await flush();
}

afterEach(() => {
    resetPage();
});

describe('SETUP-109 the first day of a new school year', () => {
    test('SETUP-109 a day chosen, today or later, goes to the frame; one before today or unreadable is said and not taken; empty works from today', async () => {
        const el = render({ from: '' });
        const asked = listen(el, 'newyear');
        // With no day yet, only the day is asked: nothing else to read or tick.
        expect([$(el, '[data-plain]'), $(el, '.leavers')]).toEqual([null, null]);
        await pick(el, '2026-12-01');
        expect($(el, '[data-field="from"]').error).toBe('Choose today or a later day: the days before today stay as they were.');
        await pick(el, 'soonish', true);
        expect($(el, '[data-field="from"]').error).toBe('Write a date, such as Sep 1.');
        await pick(el, FIRST);
        expect($(el, '[data-field="from"]').error).toBe('');
        await pick(el, '');
        expect(asked.mock.calls.map((c) => c[0].detail)).toEqual([{ from: FIRST }, { from: '' }]);
    });

    test('SETUP-109 once chosen it says plainly the changes are for the new year and today is unaffected, and leads to the import, Teachers, and back to today', async () => {
        const el = render();
        expect($(el, '[data-plain]').textContent).toBe(
            "Changes here are for the new school year, starting Monday, January 4, 2027. Today's coverage is unaffected: who is in which room changes on that day."
        );
        expect($$(el, '.actions button').map((b) => b.textContent)).toEqual(['Import rooms and teachers for it', "Change a teacher's usual schedule", 'Back to today']);
        const opened = listen(el, 'openimport');
        const went = listen(el, 'navigate');
        const asked = listen(el, 'newyear');
        await press(el, 'import');
        await press(el, 'teachers');
        await press(el, 'back-to-today');
        expect([opened.mock.calls.length, went.mock.calls[0][0].detail, asked.mock.calls[0][0].detail]).toEqual([1, { screen: 'teachers' }, { from: '' }]);
        // The center's own words.
        const data = smallCenter();
        data.words = { room: 'classroom', rooms: 'classrooms', teacher: 'educator', teachers: 'educators', usualSchedule: 'regular week' };
        const own = render({ data });
        expect($$(own, '.actions button').map((b) => b.textContent).slice(0, 2)).toEqual(['Import classrooms and educators for it', "Change a educator's regular week"]);
    });
});

describe('SETUP-110 who isn\'t returning', () => {
    test('SETUP-110 every active teacher in name order, each with a tick; nothing is sent until the admin confirms, and Cancel or Escape sends nothing', async () => {
        const data = smallCenter();
        data.teachers = data.teachers.map((t) => (t.id === 't-cara' ? { ...t, active: false } : t));
        const el = render({ data });
        const sent = listen(el, 'save');
        expect(people(el).map(([id]) => id)).toEqual(['t-ana', 't-ben', 't-dov']);
        await press(el, 'leavers');
        expect($(el, '.status').textContent).toBe("Tick each teacher who isn't returning first.");
        await tick(el, 't-ben');
        expect($(el, '[data-action="leavers"]').textContent).toBe('Not returning: 1 teacher…');
        await press(el, 'leavers');
        expect($(el, '.kv-ask p').textContent).toBe(
            "Ben Sample: not returning from Monday, January 4, 2027? Their usual schedule ends on Sunday, January 3, 2027, so today's coverage stays as it is. Kvell can only make someone inactive from today: on or after Jan 4, tick them here again to make them inactive. Nobody is deleted, and Undo takes it back."
        );
        await press(el, 'leavers-no');
        expect($(el, '.kv-ask')).toBeNull();
        await press(el, 'leavers');
        $(el, '.kv-ask').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect([$(el, '.kv-ask'), sent.mock.calls.length]).toEqual([null, 0]);
    });

    test('SETUP-110 HIST-6 confirmed for a later day: one change through the door ends their week the day before, keeps them active, is in the history, and Undo takes it back', async () => {
        const el = render();
        const host = testHost(el, smallCenter());
        await tick(el, 't-ana');
        await tick(el, 't-dov');
        await press(el, 'leavers');
        await press(el, 'leavers-yes');
        await host.settle();
        const data = host.data();
        expect(data.usualBlocks.filter((b) => ['t-ana', 't-dov'].includes(b.teacherId)).map((b) => [b.id, b.effectiveUntil])).toEqual([['b1', '2027-01-03'], ['b4', '2027-01-03']]);
        expect(data.teachers.filter((t) => ['t-ana', 't-dov'].includes(t.id)).map((t) => t.active)).toEqual([true, true]);
        expect($(el, '.status').textContent).toBe('Ana Example and Dov Test: on no usual schedule from Jan 4. On or after that day, tick them here again to make them inactive.');
        // The list says what was done: their week ends before the new year.
        expect(people(el).filter(([id]) => id === 't-ana')).toEqual([['t-ana', 'On no usual schedule from Jan 4']]);
        expect(host.door.history.at(-1).label).toBe('Not returning from Monday, January 4: Ana Example and Dov Test');
        el.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'undo' } } }));
        await host.settle();
        expect(host.data().usualBlocks.filter((b) => ['b1', 'b4'].includes(b.id)).map((b) => b.effectiveUntil ?? null)).toEqual([null, null]);
    });

    test('SETUP-110 confirmed on the first day itself: they are made inactive now, their week ending yesterday; a refusal is said', async () => {
        const el = render({ from: MONDAY });
        const host = testHost(el, smallCenter());
        expect($(el, '[data-plain]').textContent).toBe('Changes here are for the new school year, starting today, Monday, December 7.');
        await tick(el, 't-ben');
        await press(el, 'leavers');
        expect($(el, '[data-action="leavers-yes"]').textContent).toBe('Make inactive');
        await press(el, 'leavers-yes');
        await host.settle();
        expect(host.data().teachers.find((t) => t.id === 't-ben').active).toBe(false);
        expect(host.data().usualBlocks.find((b) => b.id === 'b2').effectiveUntil).toBe('2026-12-06');
        expect($(el, '.status').textContent).toBe('Ben Sample is now inactive.');
        await tick(el, 't-ana');
        await press(el, 'leavers');
        host.refuseNext('Salesforce said no.');
        await press(el, 'leavers-yes');
        await host.settle();
        expect($(el, '.status').textContent).toMatch(/^Who isn't returning wasn't saved/);
        expect(host.data().teachers.find((t) => t.id === 't-ana').active).not.toBe(false);
    });
});
