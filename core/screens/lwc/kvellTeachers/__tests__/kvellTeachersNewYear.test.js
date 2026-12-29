import { createElement } from 'lwc';
import KvellTeachers from 'c/kvellTeachers';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, listen, changes, resetPage, withCard } from 'kvell-test/testSupport';
import { testHost } from 'kvell-test/testHost';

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

const $ = (el, selector) => withCard(el).$(selector);

async function choose(el, id) {
    $(el, `.kv-row[data-id="${id}"]`).click();
    await flush();
    el.shadowRoot.querySelector('c-kvell-person-popup').shadowRoot.querySelector('[data-fact]').click();
    await flush();
}

afterEach(() => {
    resetPage();
});

describe('TEACH-58 Teachers while a new school year is prepared', () => {
    test('TEACH-58 the screen says it shows the new school year and that today\'s coverage stays; Stop preparing the new year asks the frame to stop; both in the side panel, its own tool (SHOW-743)', async () => {
        const el = render(smallCenter());
        expect($(el, '[data-new-year]').textContent).toBe(
            "For the new school year, from Mon, Jan 4, 2027: teachers show as they will be then, and a change to a usual schedule starts that day. Today's coverage stays as it is."
        );
        expect($(el, '[data-new-year]').closest('.kv-side > [data-panel="new-year"]')).not.toBeNull();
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
        expect($(el, '[data-summary="unplaced"]').textContent).toContain('Ana Example');
        await choose(el, 't-ana');
        expect($(el, '[data-block="b1"]')).toBeNull();
        const today = render(data, '');
        expect($(today, '.teacher[data-id="t-ana"]').getAttribute('aria-description')).toContain('Toddlers');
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

describe('TEACH-59 Active and a teacher inactive from a later day', () => {
    async function untick(el, on) {
        const box = $(el, '[data-field="active"]');
        box.checked = on;
        box.dispatchEvent(new CustomEvent('change'));
        await flush();
    }

    test('TEACH-59 while a new school year is prepared, unticking Active keeps them active until its first day and makes them inactive from it, and says so', async () => {
        const el = render(smallCenter());
        const saved = listen(el, 'save');
        await choose(el, 't-ben');
        expect($(el, '#active-hint, [id^="active-hint"]').textContent).toBe(
            "Unticked, nothing changes until Mon, Jan 4, 2027, the new school year's first day: their usual schedule ends the day before and they are inactive from then. Past days are kept."
        );
        await untick(el, false);
        // The same result as "Who isn't returning" (SETUP-110): their block ends the day before, in one change with the record.
        const sent = changes(saved)[0];
        expect([sent.type, sent.how, sent.startDate, sent.teacherIds]).toEqual(['saveRecords', 'notReturning', FIRST, ['t-ben']]);
        expect(sent.changes).toEqual([
            { type: 'saveRecord', kind: 'usualBlock', record: { id: 'b2', effectiveUntil: '2027-01-03' } },
            { type: 'saveRecord', kind: 'teacher', record: expect.objectContaining({ id: 't-ben', active: true, inactiveFrom: FIRST }) }
        ]);
    });

    test('TEACH-59 SETUP-110 unticking Active in new-year mode, through the door, leaves what Not returning leaves, and Undo takes it back', async () => {
        const el = render(smallCenter());
        const host = testHost(el, smallCenter());
        el.from = FIRST;
        await flush();
        await choose(el, 't-ben');
        await untick(el, false);
        await host.settle();
        expect(host.data().usualBlocks.find((b) => b.id === 'b2').effectiveUntil).toBe('2027-01-03');
        expect(host.data().teachers.find((t) => t.id === 't-ben')).toMatchObject({ active: true, inactiveFrom: FIRST });
        expect(host.door.history.at(-1).label).toBe('Not returning from Mon, Jan 4: Ben Sample');
        el.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'undo' } } }));
        await host.settle();
        expect(host.data().usualBlocks.find((b) => b.id === 'b2').effectiveUntil ?? null).toBeNull();
        expect(host.data().teachers.find((t) => t.id === 't-ben').inactiveFrom).toBeNull();
    });

    test('TEACH-59 SETUP-110 DATA-68 unticking Active for one who would only start on that day or later makes them inactive and ends their week, as Not returning does', async () => {
        const data = smallCenter();
        data.teachers = data.teachers.map((t) => (t.id === 't-ben' ? { ...t, firstDay: '2027-02-01' } : t));
        const el = render(data);
        const host = testHost(el, data);
        el.from = FIRST;
        await flush();
        await choose(el, 't-ben');
        await untick(el, false);
        await host.settle();
        expect(host.data().usualBlocks.find((b) => b.id === 'b2').effectiveUntil).toBe('2027-01-03');
        const ben = host.data().teachers.find((t) => t.id === 't-ben');
        expect([ben.active, ben.inactiveFrom ?? null, ben.firstDay]).toEqual([false, null, '2027-02-01']);
    });

    test('TEACH-59 in new-year mode, one already not returning: ticking Active again takes effect today, and the hint says so', async () => {
        const data = smallCenter();
        data.teachers = data.teachers.map((t) => (t.id === 't-ben' ? { ...t, inactiveFrom: FIRST } : t));
        const el = render(data);
        const saved = listen(el, 'save');
        await choose(el, 't-ben');
        expect($(el, '[data-field="active"]').checked).toBe(false);
        expect($(el, '[id^="active-hint"]').textContent).toBe(
            "Ticked, they are active again from today, not only from Mon, Jan 4, 2027. Their usual schedule that was ended doesn't come back: Undo brings it back. Past days are kept."
        );
        await untick(el, true);
        expect(changes(saved)[0]).toMatchObject({ type: 'saveRecord', kind: 'teacher', record: { id: 't-ben', active: true, inactiveFrom: null } });
    });

    test('TEACH-59 working from today, a stop planned for a later day is said on the row and under Active, kept when Active is left alone, and cleared by ticking it', async () => {
        const data = smallCenter();
        data.teachers = data.teachers.map((t) => (t.id === 't-ben' ? { ...t, inactiveFrom: FIRST } : t));
        const el = render(data, '');
        const saved = listen(el, 'save');
        expect($(el, '.kv-row[data-id="t-ben"]').getAttribute('aria-description')).toContain(', inactive from Jan 4');
        await choose(el, 't-ben');
        expect($(el, '[data-field="active"]').checked).toBe(true);
        expect($(el, '[id^="active-hint"]').textContent).toBe('Inactive from Mon, Jan 4, 2027. Past days are kept.');
        const mobile = $(el, '[data-field="mobile"]');
        mobile.value = '555-0102';
        mobile.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(changes(saved)[0].record).toMatchObject({ id: 't-ben', active: true });
        expect('inactiveFrom' in changes(saved)[0].record).toBe(false);
        // On the day itself (or after) they show as inactive.
        const later = render(data, '');
        later.today = FIRST;
        await flush();
        expect($(later, '.kv-row[data-id="t-ben"]').getAttribute('aria-description')).not.toContain('inactive from');
    });

    test('TEACH-59 unticking Active working from today makes them inactive now; ticking it again clears a planned stop', async () => {
        const data = smallCenter();
        data.teachers = data.teachers.map((t) => (t.id === 't-ben' ? { ...t, inactiveFrom: FIRST } : t));
        const el = render(data, '');
        const saved = listen(el, 'save');
        await choose(el, 't-ben');
        await untick(el, false);
        expect(changes(saved)[0].record).toMatchObject({ id: 't-ben', active: false });
        const cleared = render({ ...data, teachers: data.teachers.map((t) => (t.id === 't-ben' ? { ...t, active: false } : t)) }, '');
        const again = listen(cleared, 'save');
        await choose(cleared, 't-ben');
        await untick(cleared, true);
        expect(changes(again)[0].record).toMatchObject({ id: 't-ben', active: true, inactiveFrom: null });
    });
});

describe('TEACH-59 Active\'s hint for one inactive long before', () => {
    test('TEACH-59 in new-year mode, one made inactive long ago gets the plain hint', async () => {
        const data = smallCenter();
        data.teachers = data.teachers.map((t) => (t.id === 't-ben' ? { ...t, active: false } : t));
        const el = render(data);
        await choose(el, 't-ben');
        expect($(el, '[data-field="active"]').checked).toBe(false);
        expect($(el, '[id^="active-hint"]').textContent).toBe('Past days are kept.');
    });
});

describe('TEACH-59 Active\'s hint for one stopping on another day still ahead', () => {
    test('TEACH-59 in new-year mode, one inactive from a day before the first day gets the explanation with their own day', async () => {
        const data = smallCenter();
        data.teachers = data.teachers.map((t) => (t.id === 't-ben' ? { ...t, inactiveFrom: '2026-12-21' } : t));
        const el = render(data);
        await choose(el, 't-ben');
        expect($(el, '[data-field="active"]').checked).toBe(false);
        expect($(el, '[id^="active-hint"]').textContent).toBe(
            "Ticked, they are active again from today, not only from Mon, Dec 21. Their usual schedule that was ended doesn't come back: Undo brings it back. Past days are kept."
        );
    });
});
