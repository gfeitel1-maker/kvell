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
    Object.defineProperty(field, 'value', { value, configurable: true, writable: true });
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
    test('SETUP-109 a day chosen, today or later, goes to the frame; one before today or unreadable is said and not taken, and clears the day held before; empty works from today', async () => {
        const el = render({ from: '' });
        const asked = listen(el, 'newyear');
        // With no day yet, only the day is asked: nothing else to read or tick.
        expect([$(el, '[data-plain]'), $(el, '.leavers')]).toEqual([null, null]);
        await pick(el, '2026-12-01');
        expect($(el, '[data-field="from"]').error).toBe('Choose today or a later day: the days before today stay as they were.');
        await pick(el, 'soonish', true);
        expect($(el, '[data-field="from"]').error).toBe('Write a date, such as Sep 1.');
        // Nothing was held, so nothing to clear yet.
        expect(asked.mock.calls).toEqual([]);
        await pick(el, FIRST);
        expect($(el, '[data-field="from"]').error).toBe('');
        await pick(el, '');
        expect(asked.mock.calls.map((c) => c[0].detail)).toEqual([{ from: FIRST }, { from: '' }]);
        // With a day held, an unreadable or past one typed over it clears it, so the old day isn't left in force unseen.
        asked.mockClear();
        el.from = FIRST;
        await flush();
        await pick(el, 'soonish', true);
        expect([$(el, '[data-field="from"]').error, $(el, '[data-field="from"]').value]).toEqual(['Write a date, such as Sep 1.', 'soonish']);
        el.from = FIRST;
        await flush();
        await pick(el, '2026-11-30');
        expect($(el, '[data-field="from"]').error).toBe('Choose today or a later day: the days before today stay as they were.');
        expect(asked.mock.calls.map((c) => c[0].detail)).toEqual([{ from: '' }, { from: '' }]);
    });

    test('SETUP-109 once chosen it says plainly the changes are for the new year and today is unaffected, and leads to the import, Teachers, and back to today', async () => {
        const el = render();
        expect($(el, '[data-plain]').textContent).toBe(
            "Changes here are for the new school year, starting Mon, Jan 4, 2027. Today's coverage is unaffected: who is in which room changes on that day."
        );
        expect($$(el, '.year-actions button').map((b) => b.textContent)).toEqual(['Import rooms and teachers for it', "Change a teacher's usual schedule", 'Stop preparing the new year']);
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
        expect($$(own, '.year-actions button').map((b) => b.textContent).slice(0, 2)).toEqual(['Import classrooms and educators for it', "Change a educator's regular week"]);
    });
});

describe('SETUP-110 who isn\'t returning', () => {
    test('SETUP-110 every active teacher in name order, each with a tick; nothing is sent until the admin confirms a question read as the group\'s name, and Keep or Escape sends nothing', async () => {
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
            "Ben Sample: not returning from Mon, Jan 4, 2027? Their usual schedule ends on Sun, Jan 3, 2027 and they are inactive from Jan 4, so today's coverage stays as it is. Nobody is deleted, and Undo takes it back."
        );
        // The question names the confirm group, so it is read as focus reaches the confirm button.
        const question = $(el, '[data-question]');
        expect(question.id).toBeTruthy();
        expect($(el, '.kv-ask').getAttribute('aria-labelledby')).toBe(question.id);
        expect($(el, '.kv-ask').getAttribute('aria-label')).toBeNull();
        await press(el, 'leavers-no');
        expect($(el, '.kv-ask')).toBeNull();
        await press(el, 'leavers');
        $(el, '.kv-ask').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect([$(el, '.kv-ask'), sent.mock.calls.length]).toEqual([null, 0]);
    });

    test('SETUP-110 DATA-68 someone who would only start after that day is taken with the others in one save, and Undo puts them all back', async () => {
        const data = smallCenter();
        data.teachers = data.teachers.map((t) => (t.id === 't-ben' ? { ...t, firstDay: '2027-02-01' } : t));
        const el = render({ data });
        const host = testHost(el, data);
        await tick(el, 't-ana');
        await tick(el, 't-ben');
        await press(el, 'leavers');
        await press(el, 'leavers-yes');
        await host.settle();
        const of = (id) => host.data().teachers.find((t) => t.id === id);
        expect([of('t-ana').inactiveFrom, of('t-ben').active, of('t-ben').firstDay]).toEqual([FIRST, false, '2027-02-01']);
        expect($(el, '.status').textContent).toContain('Ana Example and Ben Sample are on no usual schedule');
        el.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'undo' } } }));
        await host.settle();
        expect([of('t-ana').inactiveFrom ?? null, of('t-ben').active]).toEqual([null, true]);
    });

    test('SETUP-110 HIST-6 confirmed for a later day: one change ends their week the day before and makes them inactive from the first day, is in the history, and Undo takes it all back', async () => {
        const el = render();
        const host = testHost(el, smallCenter());
        await tick(el, 't-ana');
        await tick(el, 't-dov');
        await press(el, 'leavers');
        expect($(el, '[data-action="leavers-yes"]').textContent).toBe('Not returning');
        await press(el, 'leavers-yes');
        await host.settle();
        const data = host.data();
        expect(data.usualBlocks.filter((b) => ['t-ana', 't-dov'].includes(b.teacherId)).map((b) => [b.id, b.effectiveUntil])).toEqual([['b1', '2027-01-03'], ['b4', '2027-01-03']]);
        // Active until the first day, so today's coverage stays as it is; inactive from it (R5).
        expect(data.teachers.filter((t) => ['t-ana', 't-dov'].includes(t.id)).map((t) => [t.active, t.inactiveFrom])).toEqual([[true, FIRST], [true, FIRST]]);
        expect($(el, '.status').textContent).toBe('Ana Example and Dov Test are on no usual schedule and inactive from Mon, Jan 4, 2027. Until then nothing changes.');
        // The list says what was done, tied to the tick as its description, not in place of its name.
        expect(people(el).filter(([id]) => id === 't-ana')).toEqual([['t-ana', 'Inactive from Jan 4']]);
        const box = $(el, 'input[data-id="t-ana"]');
        expect([box.getAttribute('aria-label'), box.getAttribute('aria-describedby')]).toEqual([null, $(el, 'li .note').id]);
        expect($(el, 'input[data-id="t-ben"]').getAttribute('aria-describedby')).toBeNull();
        expect(host.door.history.at(-1).label).toBe('Not returning from Mon, Jan 4: Ana Example and Dov Test');
        el.dispatchEvent(new CustomEvent('save', { detail: { change: { type: 'undo' } } }));
        await host.settle();
        expect(host.data().usualBlocks.filter((b) => ['b1', 'b4'].includes(b.id)).map((b) => b.effectiveUntil ?? null)).toEqual([null, null]);
        expect(host.data().teachers.filter((t) => ['t-ana', 't-dov'].includes(t.id)).map((t) => [t.active, t.inactiveFrom])).toEqual([[true, null], [true, null]]);
    });

    test('SETUP-110 one with nothing left to change is not sent: said apart, and only those changed are named; with nobody to change nothing is sent', async () => {
        const data = smallCenter();
        data.teachers = data.teachers.map((t) => (t.id === 't-ana' ? { ...t, inactiveFrom: FIRST } : t));
        data.usualBlocks = data.usualBlocks.map((b) => (b.id === 'b1' ? { ...b, effectiveUntil: '2027-01-03' } : b));
        const el = render({ data });
        const host = testHost(el, data);
        await tick(el, 't-ana');
        await press(el, 'leavers');
        expect($(el, '.kv-ask')).toBeNull();
        expect($(el, '.status').textContent).toBe('Nothing needed changing: Ana Example is already on no usual schedule and inactive from Jan 4.');
        await tick(el, 't-ben');
        await press(el, 'leavers');
        expect($(el, '.kv-ask p').textContent).toBe(
            "Ben Sample: not returning from Mon, Jan 4, 2027? Their usual schedule ends on Sun, Jan 3, 2027 and they are inactive from Jan 4, so today's coverage stays as it is. Nothing needed changing for Ana Example: already on no usual schedule and inactive from Jan 4. Nobody is deleted, and Undo takes it back."
        );
        await press(el, 'leavers-yes');
        await host.settle();
        expect(host.sent).toHaveLength(1);
        expect(host.sent[0].teacherIds).toEqual(['t-ben']);
        expect(host.sent[0].changes.some((c) => c.record?.id === 't-ana' || c.id === 'b1')).toBe(false);
        expect($(el, '.status').textContent).toBe(
            'Ben Sample is on no usual schedule and inactive from Mon, Jan 4, 2027. Until then nothing changes. Nothing needed changing for Ana Example: already on no usual schedule and inactive from Jan 4.'
        );
        expect(host.door.history.at(-1).label).toBe('Not returning from Mon, Jan 4: Ben Sample');
    });

    test('SETUP-110 covers on or after the first day are named in the question and left as they are', async () => {
        const data = smallCenter();
        data.covers = [
            { id: 'c-now', teacherId: 't-ana', roomId: 'r-pre', date: MONDAY, start: '08:00', end: '09:00' },
            { id: 'c-1', teacherId: 't-ana', roomId: 'r-pre', date: FIRST, start: '08:00', end: '09:00' },
            { id: 'c-2', teacherId: 't-ana', roomId: 'r-pre', date: '2027-01-11', start: '08:00', end: '09:00' },
            { id: 'c-3', teacherId: 't-dov', roomId: 'r-tod', date: '2027-01-05', start: '08:00', end: '09:00' },
            // Past the month read with the first day (DATA-43): not counted.
            { id: 'c-4', teacherId: 't-dov', roomId: 'r-tod', date: '2027-02-05', start: '08:00', end: '09:00' }
        ];
        const el = render({ data });
        const host = testHost(el, data);
        await tick(el, 't-ana');
        await tick(el, 't-dov');
        await press(el, 'leavers');
        expect($(el, '.kv-ask p').textContent).toBe(
            "Ana Example and Dov Test: not returning from Mon, Jan 4, 2027? Their usual schedule ends on Sun, Jan 3, 2027 and they are inactive from Jan 4, so today's coverage stays as it is. Ana Example has 2 covers from Jan 4 to Feb 4; they stay until you change them. Dov Test has 1 cover from Jan 4 to Feb 4; it stays until you change it. Nobody is deleted, and Undo takes it back."
        );
        await press(el, 'leavers-yes');
        await host.settle();
        expect(host.data().covers.map((c) => c.id).sort()).toEqual(['c-1', 'c-2', 'c-3', 'c-4', 'c-now']);
    });

    test('SETUP-110 DATA-43 prepared months ahead: today June 10, the first day September 1', async () => {
        const TODAY = '2027-06-10';
        const SEPT = '2027-09-01';
        const data = smallCenter();
        data.usualBlocks = [...data.usualBlocks, { id: 'b-sep', teacherId: 't-ben', kind: 'room', roomId: 'r-pre', weekday: 3, start: '08:00', end: '16:00', effectiveFrom: SEPT }];
        const el = createElement('c-kvell-new-year', { is: KvellNewYear });
        el.today = TODAY;
        el.from = SEPT;
        document.body.appendChild(el);
        const host = testHost(el, data, { today: TODAY, at: Date.UTC(2027, 5, 10, 14, 0) });
        await flush();
        expect($(el, '[data-plain]').textContent).toMatch(/^Changes here are for the new school year, starting Wed, Sep 1\./);
        await tick(el, 't-ben');
        await press(el, 'leavers');
        expect($(el, '.kv-ask p').textContent).toMatch(/^Ben Sample: not returning from Wed, Sep 1\? Their usual schedule ends on Tue, Aug 31 and they are inactive from Sep 1/);
        await press(el, 'leavers-yes');
        await host.settle();
        const after = host.data();
        // Today's block ends the day before; the one that would only start in September is removed.
        expect([after.usualBlocks.find((b) => b.id === 'b2').effectiveUntil, after.usualBlocks.some((b) => b.id === 'b-sep')]).toEqual(['2027-08-31', false]);
        expect(after.teachers.find((t) => t.id === 't-ben')).toMatchObject({ active: true, inactiveFrom: SEPT });
    });

    test('SETUP-110 confirmed on the first day itself: they are made inactive now, their week ending yesterday; a refusal is said', async () => {
        const el = render({ from: MONDAY });
        const host = testHost(el, smallCenter());
        expect($(el, '[data-plain]').textContent).toBe('Changes here are for the new school year, starting today, Mon, Dec 7.');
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

describe('SHOW-162 SHOW-163 the "Not returning" question and button (D161, D163)', () => {
    test('SHOW-162 the button stands apart from the last name with the normal gap', () => {
        const fs = require('fs');
        const path = require('path');
        const dir = path.join(__dirname, '..');
        const html = fs.readFileSync(path.join(dir, 'kvellNewYear.html'), 'utf8');
        const css = fs.readFileSync(path.join(dir, 'kvellNewYear.css'), 'utf8');
        expect(html).toMatch(/class="kv-actions leavers-actions"[\s\S]*data-action="leavers"/);
        expect(css).toMatch(/\.leavers-actions\s*\{[^}]*margin: var\(--kv-space-3\) 0 0;/);
    });

    test('SHOW-170 the names fill the width in columns read down in name order, each name whole', () => {
        const fs = require('fs');
        const path = require('path');
        const css = fs.readFileSync(path.join(__dirname, '..', 'kvellNewYear.css'), 'utf8');
        // CSS columns keep the page's order, so Tab and a screen reader go down each column as it reads.
        expect(css).toMatch(/\.people \{[^}]*columns: var\(--kv-field\);/);
        expect(css).toMatch(/\.people > li \{[^}]*break-inside: avoid;/);
        // One list, in name order, never a grid that reorders it.
        const html = fs.readFileSync(path.join(__dirname, '..', 'kvellNewYear.html'), 'utf8');
        expect((html.match(/<ul class="people kv-plain-list">/g) || []).length).toBe(1);
    });

    test('SHOW-163 the question writes its dates short: never "Monday, January 4, 2027"', async () => {
        const el = render();
        await tick(el, 't-ben');
        await press(el, 'leavers');
        const question = $(el, '[data-question]').textContent;
        expect(question).toContain('not returning from Mon, Jan 4, 2027?');
        expect(question).not.toMatch(/Monday|January/);
    });
});
