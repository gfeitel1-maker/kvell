import fs from 'fs';
import path from 'path';
import { createElement } from 'lwc';
import KvellShiftSwitch, { switchPlan, traded, switchable, switchesOn, SWITCH_ICON } from 'c/kvellShiftSwitch';
import { describeChange } from 'c/kvellChangeWords';
import { toDoorSteps } from 'c/kvellRecords';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, listen, changes, clearPage } from 'kvell-test/testSupport';

// D203 (R46): a shift switch on Coverage's day. Every name is invented. Ana opens in Toddlers 7:00 to 3:00;
// Dov closes in Pre-K 10:00 to 6:00; Ben and Cara are in all day.
const SUNDAY = '2026-12-06';
const center = (dayChanges = []) => {
    const data = smallCenter();
    return {
        ...data,
        usualBlocks: [
            ...data.usualBlocks.filter((b) => b.teacherId !== 't-ana' && b.teacherId !== 't-dov'),
            { id: 'a1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '07:00', end: '15:00' },
            { id: 'a2', teacherId: 't-ana', kind: 'break', weekday: 1, start: '11:00', end: '11:30' },
            { id: 'd1', teacherId: 't-dov', kind: 'room', roomId: 'r-pre', weekday: 1, start: '10:00', end: '18:00' }
        ],
        dayChanges
    };
};

/** The day line's switch (its switches made and its form), or with `corner` the board's corner icon (D253). */
function render(data = center(), date = MONDAY, today = SUNDAY, corner = false) {
    const el = createElement('c-kvell-shift-switch', { is: KvellShiftSwitch });
    el.data = data;
    el.date = date;
    el.today = today;
    el.corner = corner;
    // D253: the form closing (or a switch saved or put back) tells the frame, which puts focus on the corner's icon.
    el.told = 0;
    el.addEventListener('switchdone', () => {
        el.told += 1;
    });
    document.body.appendChild(el);
    return el;
}
/** D253: whether the frame was told to put focus back on "Switch hours" since last asked. */
const told = (el) => {
    const was = el.told;
    el.told = 0;
    return was ? 'switch-hours' : '';
};
const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const $$ = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
async function pick(el, row, id) {
    const select = $(el, `select[data-row="${row}"]`);
    select.value = id;
    select.dispatchEvent(new CustomEvent('change'));
    await flush();
}
const hoursOf = (c) => [c.record.teacherId, c.record.start, c.record.end];

afterEach(() => {
    clearPage();
});

describe('SHOW-297 R46 switching hours for one day', () => {
    test('SHOW-297 the button on a day the center opens, today or later; the form offers the people scheduled that day, A to Z', async () => {
        expect($(render(center(), MONDAY, '2026-12-08', true), '[data-action="switch-hours"]')).toBeNull();
        clearPage();
        expect($(render(center(), '2026-12-12', SUNDAY, true), '[data-action="switch-hours"]')).toBeNull(); // a Saturday, closed
        clearPage();
        expect($(render(center(), MONDAY, SUNDAY, true), '[data-action="switch-hours"]')).not.toBeNull();
        clearPage();
        const el = render();
        el.openSwitch();
        await flush();
        expect($(el, '[data-switch-field="who"]')).toBe(el.shadowRoot.activeElement);
        expect([...$(el, 'select[data-row="0"]').options].map((o) => o.textContent)).toEqual(['Choose someone', 'Ana Example', 'Ben Sample', 'Cara Float', 'Dov Test']);
        expect($(el, 'select[data-row="2"]').options[0].textContent).toBe('No one');
        expect($(el, '.switches')).toBeNull(); // no switch made that day: no group
    });

    test('SHOW-297 two people chosen: each starts with the other\'s usual hours; Save sends one change for both, sharing a key', async () => {
        const el = render();
        const saved = listen(el, 'save');
        el.openSwitch();
        await flush();
        await pick(el, 0, 't-ana');
        await pick(el, 1, 't-dov');
        expect($$(el, '.switch-usual').map((p) => p.textContent)).toEqual(['Usually 7:00 AM to 3:00 PM', 'Usually 10:00 AM to 6:00 PM']);
        expect([0, 1].map((r) => [$(el, `input[data-switch-field="start"][data-row="${r}"]`).value, $(el, `input[data-switch-field="end"][data-row="${r}"]`).value])).toEqual([['10:00', '18:00'], ['07:00', '15:00']]);
        $(el, '[data-action="switch-save"]').click();
        await flush();
        const [change] = changes(saved);
        expect(change).toMatchObject({ type: 'saveRecords', how: 'shiftSwitch', date: MONDAY, names: ['Ana Example', 'Dov Test'] });
        expect(change.changes.map(hoursOf)).toEqual([['t-ana', '10:00', '18:00'], ['t-dov', '07:00', '15:00']]);
        expect(change.changes[0].record).toMatchObject({ kind: 'hours', usualStart: '07:00', usualEnd: '15:00', date: MONDAY });
        expect(change.changes[0].record.switchKey).toBe(change.changes[1].record.switchKey);
        expect(describeChange(change, center()).label).toBe('Switched hours on Mon, Dec 7: Ana Example and Dov Test');
        // As Salesforce records: the Hours kind and the key.
        expect(toDoorSteps(change, center())[0].fields).toMatchObject({ Kind__c: 'Hours', Switch_Key__c: change.changes[0].record.switchKey });
    });

    test('SHOW-297 three people trade round: each the next one\'s hours; some hours only, by changing a time', () => {
        expect(traded([{ id: 'a', start: '07:00', end: '15:00' }, { id: 'b', start: '09:00', end: '17:00' }, { id: 'c', start: '10:00', end: '18:00' }]))
            .toEqual([{ teacherId: 'a', start: '09:00', end: '17:00' }, { teacherId: 'b', start: '10:00', end: '18:00' }, { teacherId: 'c', start: '07:00', end: '15:00' }]);
        // Ana stays till 4 instead of 3; Dov comes at 11 instead of 10.
        const some = switchPlan(center(), MONDAY, [{ teacherId: 't-ana', start: '07:00', end: '16:00' }, { teacherId: 't-dov', start: '11:00', end: '18:00' }], 'k');
        expect(some.ok && some.changes.map(hoursOf)).toEqual([['t-ana', '07:00', '16:00'], ['t-dov', '11:00', '18:00']]);
    });

    test('SHOW-297 the history names the people whose hours change, three said with "and"; a switch whose times can\'t be read can still be put back', async () => {
        const three = { type: 'saveRecords', how: 'shiftSwitch', date: MONDAY, names: ['Ana Example', 'Ben Sample', 'Dov Test'], changes: [{ type: 'removeRecord', kind: 'dayChange', id: 'h1' }] };
        expect(describeChange(three, center()).label).toBe('Switched hours on Mon, Dec 7: Ana Example, Ben Sample and Dov Test');
        const el = render();
        const saved = listen(el, 'save');
        el.openSwitch();
        await flush();
        await pick(el, 0, 't-ana');
        await pick(el, 1, 't-dov');
        // Dov keeps his usual hours: only Ana's change, and only she is named.
        const dov = $(el, 'input[data-switch-field="start"][data-row="1"]');
        dov.value = '10:00';
        dov.dispatchEvent(new CustomEvent('change'));
        const dovEnd = $(el, 'input[data-switch-field="end"][data-row="1"]');
        dovEnd.value = '18:00';
        dovEnd.dispatchEvent(new CustomEvent('change'));
        await flush();
        $(el, '[data-action="switch-save"]').click();
        await flush();
        expect(changes(saved)[0].names).toEqual(['Ana Example']);
        clearPage();
        const odd = render(center([{ id: 'h9', teacherId: 't-ana', date: MONDAY, kind: 'hours', switchKey: 'k9', usualStart: '07:00', usualEnd: '15:00', start: '10:00', end: null }]));
        expect($(odd, '.switch-made span').textContent).toBe('Hours switched for this day: Ana Example (times that can\'t be read).');
        expect($(odd, '[data-action="switch-back"]')).not.toBeNull();
    });

    test('SHOW-297 who can switch: none without records; someone not active or not scheduled is left out; a record with no key is a switch of its own; someone not scheduled is refused', () => {
        expect(switchable(null, MONDAY)).toEqual([]);
        expect(switchesOn(null, MONDAY)).toEqual([]);
        const data = center();
        data.teachers = data.teachers.map((t) => (t.id === 't-ben' ? { ...t, active: false, name: '  ' } : t));
        expect(switchable(data, MONDAY).map((p) => p.id)).toEqual(['t-ana', 't-cara', 't-dov']);
        expect(switchable(center(), '2026-12-08')).toEqual([]);
        const lone = { id: 'h5', teacherId: 't-ana', date: MONDAY, kind: 'hours', usualStart: '07:00', usualEnd: '15:00', start: '08:00', end: '16:00' };
        expect(switchesOn(center([lone, { ...lone, id: 'h6', teacherId: 't-gone', date: '2026-12-08' }]), MONDAY).map((x) => x.key)).toEqual(['record:h5']);
        expect(switchPlan(center(), MONDAY, [{ teacherId: 't-ana', start: '10:00', end: '18:00' }, { teacherId: 't-nobody', start: '07:00', end: '15:00' }], 'k').errors)
            .toEqual({ 1: 'Someone with no name isn\'t scheduled on Mon, Dec 7.' });
        expect(switchPlan(center(), MONDAY, [{ teacherId: 't-ana', start: '10:02', end: '18:00' }, { teacherId: 't-dov', start: '', end: '' }], 'k').errors)
            .toEqual({ 0: 'Use times on 5-minute marks.', 1: 'Enter a start and an end.' });
    });

    test('SHOW-297 refused in words: fewer than two, someone twice, bad times, someone already switched; nothing changed', () => {
        const plan = (picks, data = center()) => switchPlan(data, MONDAY, picks, 'k');
        expect(plan([{ teacherId: 't-ana', start: '10:00', end: '18:00' }]).why).toBe('Choose two or three people.');
        expect(plan([{ teacherId: 't-ana', start: '10:00', end: '18:00' }, { teacherId: 't-ana', start: '07:00', end: '15:00' }]).why).toBe('Choose each person once.');
        expect(plan([{ teacherId: 't-ana', start: '18:00', end: '10:00' }, { teacherId: 't-dov', start: '07:00', end: '15:00' }]).errors).toEqual({ 0: 'The end must be after the start.' });
        expect(plan([{ teacherId: 't-ana', start: '07:00', end: '15:00' }, { teacherId: 't-dov', start: '10:00', end: '18:00' }]).why).toBe('Nothing changed: everyone keeps their usual hours.');
        const made = { id: 'h1', teacherId: 't-ana', date: MONDAY, kind: 'hours', switchKey: 'k0', usualStart: '07:00', usualEnd: '15:00', start: '08:00', end: '16:00' };
        expect(plan([{ teacherId: 't-ana', start: '10:00', end: '18:00' }, { teacherId: 't-dov', start: '07:00', end: '15:00' }], center([made])).errors)
            .toEqual({ 0: 'Ana Example already has new hours this day. Put that switch back first.' });
    });

    test('SHOW-297 on the screen: one person is refused in words; bad times on a row, a gap row left, point at that row; a save answered closes the form, a refusal keeps it; another day starts closed', async () => {
        const el = render();
        const saved = listen(el, 'save');
        el.openSwitch();
        await flush();
        await pick(el, 0, 't-ana');
        $(el, '[data-action="switch-save"]').click();
        await flush();
        expect($(el, '[role="alert"]').textContent).toBe('Choose two or three people.');
        expect(el.shadowRoot.activeElement?.dataset.switchField).toBe('who');
        // Dov in row 3, row 2 left as no one; his end before his start.
        await pick(el, 2, 't-dov');
        const end = $(el, 'input[data-switch-field="end"][data-row="2"]');
        end.value = '06:00';
        end.dispatchEvent(new CustomEvent('change'));
        await flush();
        $(el, '[data-action="switch-save"]').click();
        await flush();
        expect($(el, '[data-row="2"] .kv-error').textContent).toBe('The end must be after the start.');
        expect($(el, 'input[data-switch-field="start"][data-row="2"]').getAttribute('aria-invalid')).toBe('true');
        expect(el.shadowRoot.activeElement).toBe($(el, 'input[data-switch-field="start"][data-row="2"]'));
        end.value = '15:00';
        end.dispatchEvent(new CustomEvent('change'));
        await flush();
        $(el, '[data-action="switch-save"]').click();
        await flush();
        const [change] = changes(saved);
        el.saved = { token: change.token, ok: false, error: 'Something went wrong.' };
        await flush();
        expect($(el, '.switch-form')).not.toBeNull();
        expect($(el, '[data-action="switch-save"]').disabled).toBe(false);
        $(el, '[data-action="switch-save"]').click();
        await flush();
        el.saved = { token: changes(saved)[1].token, ok: true };
        await flush();
        expect($(el, '.switch-form')).toBeNull();
        expect(told(el)).toBe('switch-hours');
        // Opened again, then another day shown: closed, nothing chosen.
        el.openSwitch();
        await flush();
        $(el, '[data-action="switch-cancel"]').click();
        await flush();
        expect($(el, '.switch-form')).toBeNull();
        el.openSwitch();
        await flush();
        await pick(el, 0, 't-ana');
        el.date = '2026-12-14';
        await flush();
        expect($(el, '.switch-form')).toBeNull();
        el.openSwitch();
        await flush();
        expect($(el, 'select[data-row="0"]').value).toBe('');
    });

    test('SHOW-297 a switch made is said with its new hours, and Put back removes all of it as one change; Escape closes the form', async () => {
        const made = [
            { id: 'h1', teacherId: 't-ana', date: MONDAY, kind: 'hours', switchKey: 'k0', usualStart: '07:00', usualEnd: '15:00', start: '10:00', end: '18:00' },
            { id: 'h2', teacherId: 't-dov', date: MONDAY, kind: 'hours', switchKey: 'k0', usualStart: '10:00', usualEnd: '18:00', start: '07:00', end: '15:00' }
        ];
        const el = render(center(made));
        const saved = listen(el, 'save');
        expect($(el, '.switch-made span').textContent).toBe('Hours switched for this day: Ana Example 10:00 AM to 6:00 PM and Dov Test 7:00 AM to 3:00 PM.');
        // SHOW-620: on the day line the switches made are one group, named.
        const group = $(el, '.switches');
        expect([group.getAttribute('role'), group.getAttribute('aria-label'), group.contains($(el, '.switch-made'))]).toEqual(['group', 'Shift switches this day', true]);
        const back = $(el, '[data-action="switch-back"]');
        expect(back.getAttribute('aria-label')).toBe('Put back the hours of Ana Example and Dov Test');
        back.click();
        await flush();
        const [change] = changes(saved);
        expect(change.changes).toEqual([{ type: 'removeRecord', kind: 'dayChange', id: 'h1' }, { type: 'removeRecord', kind: 'dayChange', id: 'h2' }]);
        expect(describeChange(change, center(made)).label).toBe('Put back the hours Ana Example and Dov Test switched on Mon, Dec 7');
        el.openSwitch();
        await flush();
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect($(el, '.switch-form')).toBeNull();
        expect(told(el)).toBe('switch-hours');
    });
});

describe('SHOW-620 D253 Switch hours is an icon in the board\'s corner, never a line of its own', () => {
    test('SHOW-620 the corner draws only the icon button: named and titled "Switch hours", saying it opens a dialog, two arrows trading places; pressed, it asks the frame to open the form', async () => {
        const el = render(center(), MONDAY, SUNDAY, true);
        const asked = jest.fn();
        el.addEventListener('switchhours', asked);
        const button = $(el, '[data-action="switch-hours"]');
        expect([button.getAttribute('aria-label'), button.getAttribute('title'), button.getAttribute('aria-haspopup'), button.textContent.trim()]).toEqual(['Switch hours', 'Switch hours', 'dialog', '']);
        expect([button.className, $(el, 'svg.icon path').getAttribute('d'), $(el, 'svg.icon').getAttribute('aria-hidden')]).toEqual(['corner-button kv-focus', SWITCH_ICON, 'true']);
        expect([$(el, '.switches'), $(el, '.switch-form')]).toEqual([null, null]);
        button.click();
        await flush();
        expect([asked.mock.calls.length, $(el, '.switch-form')]).toEqual([1, null]);
        // Asked to, it takes focus.
        el.focusButton();
        expect(el.shadowRoot.activeElement).toBe(button);
    });

    test('SHOW-620 the day line\'s switch draws no button: only the switches made, and the form once the frame opens it; opened on a day it doesn\'t apply to, nothing opens', async () => {
        const made = [{ id: 'h1', teacherId: 't-ana', date: MONDAY, kind: 'hours', switchKey: 'k0', usualStart: '07:00', usualEnd: '15:00', start: '10:00', end: '18:00' }];
        const el = render(center(made));
        expect([$(el, '[data-action="switch-hours"]'), $(el, '.switches') !== null]).toEqual([null, true]);
        el.openSwitch();
        await flush();
        expect($(el, '.switch-form')).not.toBeNull();
        clearPage();
        const past = render(center(), MONDAY, '2026-12-08');
        past.openSwitch();
        await flush();
        expect($(past, '.switch-form')).toBeNull();
    });

    test('SHOW-620 the icon is the house\'s line icon on a target at least a control\'s size (a phone\'s touch size there), with the shared focus ring, centred in the board\'s corner', () => {
        const own = fs.readFileSync(path.join(__dirname, '..', 'kvellShiftSwitch.css'), 'utf8');
        expect(own).toMatch(/\.corner-button \{[^}]*width: var\(--kv-control\);[^}]*height: var\(--kv-control\);/);
        expect(own).toMatch(/\.icon \{[^}]*width: var\(--kv-space-4\);[^}]*stroke: currentColor;[^}]*stroke-width: var\(--kv-icon-stroke\);/);
        expect(own).toMatch(/@media \(max-width: 599\.98px\) \{\s*\.corner-button \{[^}]*width: var\(--kv-target-touch\);/);
        const board = fs.readFileSync(path.join(__dirname, '..', '..', 'kvellDailyView', 'kvellDailyView.css'), 'utf8');
        expect(board).toMatch(/\.corner \{[^}]*grid-row: 1 \/ span 2;[^}]*display: grid;[^}]*place-items: center;/);
        const nav = fs.readFileSync(path.join(__dirname, '..', '..', 'kvellNav', 'kvellNav.css'), 'utf8');
        expect(nav).toMatch(/\.icon \{[^}]*width: var\(--kv-space-4\);[^}]*stroke-width: var\(--kv-icon-stroke\);/);
    });
});

describe('SHOW-622 D209 Switch hours opens as a pop-up over the board', () => {
    test('SHOW-622 the form is a dialog named by its title, with Close', async () => {
        const el = render();
        el.openSwitch();
        await flush();
        const dialog = $(el, '.switch-form');
        expect([dialog.getAttribute('role'), dialog.getAttribute('aria-modal')]).toEqual(['dialog', 'true']);
        const title = $(el, '.kv-panel-title');
        expect([dialog.getAttribute('aria-labelledby'), title.textContent]).toEqual([title.id, 'Switch hours on Mon, Dec 7, for this day only']);
        expect($(el, '.kv-scrim')).not.toBeNull();
        expect($(el, '[data-action="switch-close"]').getAttribute('aria-label')).toBe('Close Switch hours');
    });

    test('SHOW-622 Close and a click outside it close it with nothing saved, focus back on Switch hours', async () => {
        const el = render();
        const saved = listen(el, 'save');
        for (const close of ['switch-close', 'switch-scrim']) {
            el.openSwitch();
            await flush();
            await pick(el, 0, 't-ana');
            $(el, `[data-action="${close}"]`).click();
            await flush();
            expect([$(el, '.switch-form'), $(el, '.kv-scrim'), told(el)]).toEqual([null, null, 'switch-hours']);
        }
        expect(saved).not.toHaveBeenCalled();
        // Opened again: nothing chosen.
        el.openSwitch();
        await flush();
        expect($(el, 'select[data-row="0"]').value).toBe('');
    });

    test('SHOW-622 SHOW-623 Tab and Shift+Tab stay inside the pop-up; Escape closes it, focus back on its button', async () => {
        const el = render();
        el.openSwitch();
        await flush();
        const close = $(el, '[data-action="switch-close"]');
        const cancel = $(el, '[data-action="switch-cancel"]');
        cancel.focus();
        let tab = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
        window.dispatchEvent(tab);
        expect([tab.defaultPrevented, el.shadowRoot.activeElement?.dataset.action]).toEqual([true, close.dataset.action]);
        tab = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, cancelable: true, bubbles: true });
        window.dispatchEvent(tab);
        expect([tab.defaultPrevented, el.shadowRoot.activeElement?.dataset.action]).toEqual([true, cancel.dataset.action]);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        await flush();
        expect([$(el, '.switch-form'), told(el)]).toEqual([null, 'switch-hours']);
    });

    test('SHOW-623 a Tab the browser takes out of the pop-up, behind the scrim, comes straight back to Close; closed, focus is left alone', async () => {
        const behind = document.createElement('button');
        document.body.appendChild(behind);
        const el = render();
        el.openSwitch();
        await flush();
        $(el, '[data-switch-field="who"]').focus();
        let tab = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
        window.dispatchEvent(tab);
        expect(tab.defaultPrevented).toBe(false);
        behind.focus();
        expect(el.shadowRoot.activeElement?.dataset.action).toBe('switch-close');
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
        el.openSwitch();
        await flush();
        const close = $(el, '[data-action="switch-close"]');
        const cancel = $(el, '[data-action="switch-cancel"]');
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
        expect([$(el, '.switch-form'), told(el)]).toEqual([null, 'switch-hours']);
        // Closed, the window's keys are left alone.
        tab = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true, bubbles: true });
        window.dispatchEvent(tab);
        expect(tab.defaultPrevented).toBe(false);
    });

    test('SHOW-622 a save refused is said in the pop-up, which covers the saved line; the pop-up stays, choices kept', async () => {
        const el = render();
        const saved = listen(el, 'save');
        el.openSwitch();
        await flush();
        await pick(el, 0, 't-ana');
        await pick(el, 1, 't-dov');
        $(el, '[data-action="switch-save"]').click();
        await flush();
        el.saved = { token: changes(saved)[0].token, ok: false, error: 'Something went wrong.' };
        await flush();
        expect($(el, '.switch-form [role="alert"]').textContent).toBe("The switch wasn't saved: Something went wrong.");
        expect([$(el, 'select[data-row="0"]').value, $(el, 'select[data-row="1"]').value]).toEqual(['t-ana', 't-dov']);
        expect(el.shadowRoot.activeElement?.dataset.action).toBe('switch-save');
    });

    test('SHOW-622 on the overlay plane, as a room\'s pop-up: the ink scrim, held at the top, the whole screen on a narrow window', () => {
        const own = fs.readFileSync(path.join(__dirname, '..', '..', 'kvellStyles', 'kvellStyles.css'), 'utf8');
        expect(own).toMatch(/\.kv-scrim \{[^}]*position: fixed;[^}]*inset: 0;[^}]*z-index: var\(--kv-layer-scrim\);[^}]*background: var\(--kv-scrim\);/);
        expect(own).toMatch(/\.kv-dialog \{[^}]*position: fixed;[^}]*z-index: var\(--kv-layer-dialog\);[^}]*margin: var\(--kv-space-5\) auto auto;[^}]*box-shadow: var\(--kv-shadow-overlay\);/);
        expect(own).toMatch(/@media \(max-width: 900px\) \{[\s\S]*?\.kv-dialog \{[^}]*margin: 0;/);
    });
});
