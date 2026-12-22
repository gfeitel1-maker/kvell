import { createElement } from 'lwc';
import KvellEarlyBreaks from 'c/kvellEarlyBreaks';
import { describeChange } from 'c/kvellChangeWords';
import { toDoorSteps } from 'c/kvellRecords';
import { planDay } from 'c/kvellRules';
import { smallCenter, MONDAY, TUESDAY } from 'kvell-test/testCenters';
import { flush, listen, changes, clearPage } from 'kvell-test/testSupport';

// Today is Monday 7 December 2026; Tuesday the center closes early at 1:00 PM. Ana and Ben's break is
// 12:30 to 1:00 PM, Cara's 10:00 to 10:15 AM; Dov has planning time, which isn't a break. Every name is invented.
const EARLY = { id: 's-early', date: TUESDAY, label: 'Early release', closed: false, closeTime: '13:00' };

function center(extra = {}) {
    const data = smallCenter({
        usualBlocks: [
            { id: 'a1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 2, start: '07:00', end: '15:00' },
            { id: 'a2', teacherId: 't-ana', kind: 'break', weekday: 2, start: '12:30', end: '13:00' },
            { id: 'b1', teacherId: 't-ben', kind: 'room', roomId: 'r-tod', weekday: 2, start: '08:00', end: '16:00' },
            { id: 'b2', teacherId: 't-ben', kind: 'break', weekday: 2, start: '12:30', end: '13:00' },
            { id: 'c1', teacherId: 't-cara', kind: 'break', weekday: 2, start: '10:00', end: '10:15' },
            { id: 'd1', teacherId: 't-dov', kind: 'planning', weekday: 2, start: '11:00', end: '11:30' }
        ],
        dayChanges: [],
        ...extra
    });
    data.center = { ...data.center, specialDays: [EARLY] };
    return data;
}

function render(data = center(), date = TUESDAY, today = MONDAY) {
    const el = createElement('c-kvell-early-breaks', { is: KvellEarlyBreaks });
    el.data = data;
    el.date = date;
    el.today = today;
    document.body.appendChild(el);
    return el;
}

const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const $$ = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const field = (el, key, name) => $(el, `[data-early-field="${name}"][data-key="${key}"]`);
function type(input, value) {
    input.value = value;
    input.dispatchEvent(new CustomEvent('change'));
}
function tick(input) {
    input.checked = true;
    input.dispatchEvent(new CustomEvent('change'));
}
async function openForm(el) {
    $(el, '[data-action="early-breaks"]').click();
    await flush();
}

afterEach(() => {
    clearPage();
});

describe('breaks on a day that closes early (D198, D201)', () => {
    test('SHOW-293 a day that closes early says so and offers Change breaks for this day; other days and past days show nothing', async () => {
        const el = render();
        await flush();
        expect($(el, '.early-day').textContent).toBe('Early release · Closes at 1:00 PM');
        expect($(el, '[data-action="early-breaks"]').textContent).toBe('Change breaks for this day');
        clearPage();
        expect($(render(center(), MONDAY), '[data-early-breaks]')).toBeNull();
        clearPage();
        expect($(render(center(), TUESDAY, '2026-12-09'), '[data-early-breaks]')).toBeNull();
        clearPage();
        const shut = center();
        shut.center.specialDays = [{ ...EARLY, closed: true, closeTime: null }];
        expect($(render(shut), '[data-early-breaks]')).toBeNull();
    });

    test('SHOW-293 one line per usual break time, everyone on it named A to Z, starting at the usual times; planning time is not listed', async () => {
        const el = render();
        await openForm(el);
        expect($$(el, '.early-who').map((p) => p.textContent)).toEqual(['Usually 10:00 AM to 10:15 AM: Cara Float', 'Usually 12:30 PM to 1:00 PM: Ana Example and Ben Sample']);
        expect([field(el, '12:30-13:00', 'start').value, field(el, '12:30-13:00', 'end').value]).toEqual(['12:30', '13:00']);
        expect(el.shadowRoot.activeElement).toBe(field(el, '10:00-10:15', 'start'));
    });

    test('SHOW-293 R43 a line set once moves everyone on it for that day only, as one change one Undo takes back; lines left alone send nothing', async () => {
        const el = render();
        const saves = listen(el, 'save');
        await openForm(el);
        type(field(el, '12:30-13:00', 'start'), '11:30');
        type(field(el, '12:30-13:00', 'end'), '12:00');
        $(el, '[data-action="early-save"]').click();
        await flush();
        const change = changes(saves)[0];
        expect(change.type).toBe('saveRecords');
        expect(change.changes.map((c) => c.record)).toEqual([
            { teacherId: 't-ana', date: TUESDAY, kind: 'break', usualStart: '12:30', usualEnd: '13:00', start: '11:30', end: '12:00' },
            { teacherId: 't-ben', date: TUESDAY, kind: 'break', usualStart: '12:30', usualEnd: '13:00', start: '11:30', end: '12:00' }
        ]);
        // One change through the door, never a usual block.
        expect(toDoorSteps(change, center()).map((s) => [s.op, s.o])).toEqual([['create', 'Kvell_Day_Change__c'], ['create', 'Kvell_Day_Change__c']]);
        expect(describeChange(change, center()).label).toBe('Changed breaks on Tue, Dec 8 only, for 2 people');
        el.saved = { token: change.token, ok: true };
        await flush();
        // D200: Coverage's saved line says what was done; it isn't said again here.
        expect([$(el, '.early-status'), $(el, '.early-form')]).toEqual([null, null]);
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-action="early-breaks"]'));
    });

    test('SHOW-293 R43 on the day that closes early, the moved breaks count and are matched by their usual times, never flagged', () => {
        const data = center({
            dayChanges: ['t-ana', 't-ben'].map((teacherId, i) => ({ id: `dc${i}`, teacherId, date: TUESDAY, kind: 'break', usualStart: '12:30', usualEnd: '13:00', start: '11:30', end: '12:00' }))
        });
        const plan = planDay(data, TUESDAY);
        const ana = plan.teachers.find((t) => t.teacherId === 't-ana');
        expect(ana.segments.filter((x) => x.place === 'break').map((x) => [x.start, x.end, x.dayChangeId])).toEqual([['11:30', '12:00', 'dc0']]);
        expect(plan.problems.filter((p) => p.recordKind === 'dayChange')).toEqual([]);
    });

    test('SHOW-293 Skip for this day skips the line\'s breaks; a line put back to usual removes its day changes', async () => {
        const data = center({
            dayChanges: [{ id: 'dc1', teacherId: 't-cara', date: TUESDAY, kind: 'break', usualStart: '10:00', usualEnd: '10:15', start: '09:00', end: '09:15' }]
        });
        const el = render(data);
        const saves = listen(el, 'save');
        await openForm(el);
        // Cara's line starts at the day's times, as everyone on it has the same day change.
        expect(field(el, '10:00-10:15', 'start').value).toBe('09:00');
        type(field(el, '10:00-10:15', 'start'), '10:00');
        type(field(el, '10:00-10:15', 'end'), '10:15');
        tick(field(el, '12:30-13:00', 'skip'));
        await flush();
        expect(field(el, '12:30-13:00', 'start').disabled).toBe(true);
        $(el, '[data-action="early-save"]').click();
        await flush();
        const parts = changes(saves)[0].changes;
        expect(parts[0]).toEqual({ type: 'removeRecord', kind: 'dayChange', id: 'dc1' });
        expect(parts.slice(1).map((c) => [c.record.teacherId, c.record.start, c.record.end])).toEqual([['t-ana', null, null], ['t-ben', null, null]]);
    });

    test('SHOW-293 R11 times that can\'t be used are refused on their line and nothing is sent; nothing changed says so', async () => {
        const el = render();
        const saves = listen(el, 'save');
        await openForm(el);
        type(field(el, '12:30-13:00', 'end'), '12:00');
        $(el, '[data-action="early-save"]').click();
        await flush();
        expect(saves).not.toHaveBeenCalled();
        expect($(el, '.kv-error').textContent).toBe('The end must be after the start.');
        expect(field(el, '12:30-13:00', 'start').getAttribute('aria-invalid')).toBe('true');
        type(field(el, '12:30-13:00', 'end'), '13:00');
        $(el, '[data-action="early-save"]').click();
        await flush();
        expect(saves).not.toHaveBeenCalled();
        expect($(el, '.early-status').textContent).toBe('Nothing changed: the breaks on Tue, Dec 8 are already set this way.');
    });

    test('SHOW-293 Cancel and Escape close the form with nothing saved; a refusal is said', async () => {
        const el = render();
        const saves = listen(el, 'save');
        await openForm(el);
        $(el, '[data-action="early-cancel"]').click();
        await flush();
        expect($(el, '.early-form')).toBeNull();
        await openForm(el);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect([$(el, '.early-form'), saves.mock.calls.length]).toEqual([null, 0]);
        await openForm(el);
        tick(field(el, '10:00-10:15', 'skip'));
        $(el, '[data-action="early-save"]').click();
        await flush();
        el.saved = { token: changes(saves)[0].token, ok: false, error: 'Something went wrong.' };
        await flush();
        // Said in the pop-up, which covers the saved line; the form stays, its choices kept, to try again.
        expect([$(el, '.early-form [role="alert"]').textContent, field(el, '10:00-10:15', 'skip').checked]).toEqual(["The breaks weren't saved: Something went wrong.", true]);
        expect(el.shadowRoot.activeElement?.dataset.action).toBe('early-save');
    });

    test('SHOW-293 SHOW-623 the form is a pop-up over the board: a dialog named by its title, with Close; Close or a click outside close it, focus back on its button', async () => {
        const el = render();
        const saves = listen(el, 'save');
        await flush();
        const button = $(el, '[data-action="early-breaks"]');
        expect([button.getAttribute('aria-haspopup'), button.getAttribute('aria-expanded')]).toEqual(['dialog', 'false']);
        for (const close of ['early-close', 'early-scrim']) {
            await openForm(el);
            const dialog = $(el, '.early-form');
            expect([dialog.getAttribute('role'), dialog.getAttribute('aria-modal')]).toEqual(['dialog', 'true']);
            const title = $(el, '.kv-panel-title');
            expect([dialog.getAttribute('aria-labelledby'), title.textContent]).toEqual([title.id, 'Breaks on Tue, Dec 8, for this day only']);
            expect($(el, '[data-action="early-close"]').getAttribute('aria-label')).toBe('Close Change breaks for this day');
            expect(button.getAttribute('aria-expanded')).toBe('true');
            type(field(el, '12:30-13:00', 'start'), '11:00');
            $(el, `[data-action="${close}"]`).click();
            await flush();
            expect([$(el, '.early-form'), $(el, '.kv-scrim'), el.shadowRoot.activeElement]).toEqual([null, null, button]);
        }
        expect(saves).not.toHaveBeenCalled();
    });

    test('SHOW-623 Tab and Shift+Tab stay inside the pop-up; Escape closes it, focus back on its button', async () => {
        const el = render();
        await openForm(el);
        const close = $(el, '[data-action="early-close"]');
        const cancel = $(el, '[data-action="early-cancel"]');
        cancel.focus();
        let tab = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
        window.dispatchEvent(tab);
        expect([tab.defaultPrevented, el.shadowRoot.activeElement?.dataset.action]).toEqual([true, close.dataset.action]);
        tab = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true, bubbles: true });
        window.dispatchEvent(tab);
        expect([tab.defaultPrevented, el.shadowRoot.activeElement?.dataset.action]).toEqual([true, cancel.dataset.action]);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect([$(el, '.early-form'), el.shadowRoot.activeElement?.dataset.action]).toEqual([null, 'early-breaks']);
    });

    test('SHOW-623 a Tab the browser takes out of the pop-up, behind the scrim, comes straight back to Close; closed, focus is left alone', async () => {
        const behind = document.createElement('button');
        document.body.appendChild(behind);
        const el = render();
        await openForm(el);
        $(el, '[data-action="early-close"]').focus();
        let tab = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
        window.dispatchEvent(tab);
        expect(tab.defaultPrevented).toBe(false);
        behind.focus();
        expect(el.shadowRoot.activeElement?.dataset.action).toBe('early-close');
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        tab = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
        window.dispatchEvent(tab);
        behind.focus();
        expect(document.activeElement === behind).toBe(true);
    });

    test('SHOW-623 with focus dropped out of the pop-up (its title clicked, a button gone disabled), Tab brings it back in and Escape still closes', async () => {
        const behind = document.createElement('button');
        document.body.appendChild(behind);
        const el = render();
        await openForm(el);
        const close = $(el, '[data-action="early-close"]');
        const cancel = $(el, '[data-action="early-cancel"]');
        // Focus on the page itself, as after a click on the title, then on a button behind the scrim.
        el.shadowRoot.activeElement.blur();
        expect(el.shadowRoot.activeElement).toBeNull();
        let tab = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true, bubbles: true });
        window.dispatchEvent(tab);
        expect([tab.defaultPrevented, el.shadowRoot.activeElement?.dataset.action]).toEqual([true, cancel.dataset.action]);
        behind.focus();
        tab = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
        behind.dispatchEvent(tab);
        expect([tab.defaultPrevented, el.shadowRoot.activeElement?.dataset.action]).toEqual([true, close.dataset.action]);
        behind.focus();
        behind.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        expect([$(el, '.early-form'), el.shadowRoot.activeElement?.dataset.action]).toEqual([null, 'early-breaks']);
        // Closed, the window's keys are left alone.
        tab = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
        window.dispatchEvent(tab);
        expect(tab.defaultPrevented).toBe(false);
    });

    test('SHOW-293 a line not touched sends nothing, so someone\'s own day change on it stays, and is said beside their name', async () => {
        const data = center({
            dayChanges: [{ id: 'dc-ana', teacherId: 't-ana', date: TUESDAY, kind: 'break', usualStart: '12:30', usualEnd: '13:00', start: '11:30', end: '12:00' }]
        });
        const el = render(data);
        const saves = listen(el, 'save');
        await openForm(el);
        expect($$(el, '.early-who')[1].textContent).toBe('Usually 12:30 PM to 1:00 PM: Ana Example (11:30 AM to 12:00 PM this day) and Ben Sample');
        tick(field(el, '10:00-10:15', 'skip'));
        $(el, '[data-action="early-save"]').click();
        await flush();
        expect(changes(saves)[0].changes.map((c) => c.record?.teacherId ?? c.id)).toEqual(['t-cara']);
    });

    test('SHOW-293 another day starts with the form closed and nothing typed', async () => {
        const data = center();
        data.center.specialDays = [EARLY, { ...EARLY, id: 's-early2', date: '2026-12-09' }];
        data.usualBlocks = data.usualBlocks.map((b) => ({ ...b, weekday: null, repeats: 'dates', dates: [TUESDAY, '2026-12-09'] }));
        const el = render(data);
        await openForm(el);
        type(field(el, '12:30-13:00', 'start'), '11:00');
        el.date = '2026-12-09';
        await flush();
        expect($(el, '.early-form')).toBeNull();
        await openForm(el);
        expect(field(el, '12:30-13:00', 'start').value).toBe('12:30');
    });

    test('SHOW-293 each line is a group named by its time and people; a field points at an error only when there is one', async () => {
        const el = render();
        await openForm(el);
        const line = $(el, '[data-line="12:30-13:00"]');
        expect(line.getAttribute('role')).toBe('group');
        expect(line.getAttribute('aria-labelledby')).toBe(line.querySelector('.early-who').id);
        expect(field(el, '12:30-13:00', 'start').getAttribute('aria-describedby')).toBeNull();
    });

    test('SHOW-293 an early closure of chosen rooms lists only the people in those rooms that day', async () => {
        const data = center();
        data.center.specialDays = [{ ...EARLY, label: 'Toddlers trip', roomIds: ['r-tod'] }];
        data.rooms = data.rooms.map((r) => ({ ...r }));
        // Cara works in Pre-K that Tuesday, so her break isn't touched by the Toddlers closing early.
        data.usualBlocks = [...data.usualBlocks, { id: 'c0', teacherId: 't-cara', kind: 'room', roomId: 'r-pre', weekday: 2, start: '08:00', end: '16:00' }];
        const el = render(data);
        await flush();
        expect($(el, '.early-day').textContent).toBe('Toddlers trip: Toddlers closes at 1:00 PM');
        await openForm(el);
        expect($$(el, '.early-who').map((p) => p.textContent)).toEqual(['Usually 12:30 PM to 1:00 PM: Ana Example and Ben Sample']);
    });
});
