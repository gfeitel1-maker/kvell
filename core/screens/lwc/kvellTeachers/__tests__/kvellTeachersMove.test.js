import { createElement } from 'lwc';
import KvellTeachers from 'c/kvellTeachers';
import { forgetKept } from 'c/kvellDraft';
import { planChange, canMove } from 'c/kvellUsualSchedule';
import { smallCenter, MONDAY } from 'kvell-test/testCenters';
import { flush, listen, changes, clearPage, withCard } from 'kvell-test/testSupport';
import { isKvellField, labelOf, shownError, shownText, markedWrong } from 'kvell-test/fieldDriver';

// Today is Monday 7 December 2026; yesterday was Sunday the 6th.
const YESTERDAY = '2026-12-06';

/** Ana's usual week: Toddlers on Monday morning with a break, Pre-K on Tuesday, Toddlers on Wednesday, an hour on a closed Saturday. */
function center() {
    return smallCenter({
        usualBlocks: [
            { id: 'm1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '08:00', end: '12:00' },
            { id: 'm2', teacherId: 't-ana', kind: 'break', weekday: 1, start: '10:00', end: '10:15' },
            { id: 'm3', teacherId: 't-ana', kind: 'room', roomId: 'r-pre', weekday: 2, start: '13:00', end: '17:00' },
            { id: 'm4', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 3, start: '14:00', end: '16:00' },
            { id: 's1', teacherId: 't-ana', kind: 'onShift', weekday: 6, start: '09:00', end: '10:00' },
            { id: 'odd', teacherId: 't-ana', kind: 'break', weekday: 9, start: '09:00', end: '10:00' }
        ]
    });
}

async function render(data = center()) {
    const el = createElement('c-kvell-teachers', { is: KvellTeachers });
    el.data = data;
    el.today = MONDAY;
    document.body.appendChild(el);
    withCard(el).$('.kv-row[data-id="t-ana"]').click();
    await flush();
    el.shadowRoot.querySelector('c-kvell-person-popup').shadowRoot.querySelector('[data-fact]').click();
    await flush();
    lay(el);
    return el;
}

const $ = (el, selector) => withCard(el).$(selector);
const $$ = (el, selector) => withCard(el).$$(selector);
const row = (el, id) => $(el, `.block[data-block="${id}"]`);
const day = (el, n) => $(el, `.day[data-day="${n}"]`);
const status = (el) => $(el, '.kv-status').textContent;
const err = (el, control) => $(el, `[id="${control.getAttribute('aria-describedby')}"]`);
/** A time's box, and the times' one error, said under End, inside Kvell's time fields (U5). */
const timeField = (el, field) => $(el, `[data-form] [data-field="${field}"]`);
const timesError = (el) => shownError(timeField(el, 'end'));
/** Move to… or Copy to…, under the block's Change form opened in place (U7). */
async function startMove(el, id, action) {
    if (!$(el, `[data-form] [data-action="${action}"][data-id="${id}"]`)) {
        row(el, id).querySelector('[data-action="change"]').click();
        await flush();
    }
    $(el, `[data-form] [data-action="${action}"][data-id="${id}"]`).click();
    await flush();
}

/** Each day's part of the list is 100px tall, Monday first (jsdom lays nothing out). */
function lay(el) {
    $$(el, '.day[data-day]').forEach((section, i) => {
        section.getBoundingClientRect = () => ({ left: 0, right: 380, top: i * 100, bottom: (i + 1) * 100 });
    });
}

function pointer(node, type, { y = 50, ctrl = false, meta = false, pointerType = 'mouse', button = 0, id = 1 } = {}) {
    const event = new MouseEvent(type, { clientX: 50, clientY: y, ctrlKey: ctrl, metaKey: meta, button, bubbles: true, composed: true });
    Object.defineProperty(event, 'pointerId', { value: id });
    Object.defineProperty(event, 'pointerType', { value: pointerType });
    node.dispatchEvent(event);
}

/** Press a block's row (on its words, not a button), drag it to y, and drop it unless told not to. */
async function drag(el, id, y, { ctrl = false, drop = true } = {}) {
    const node = row(el, id);
    pointer(node.querySelector('.block-main'), 'pointerdown', { y: 50 });
    pointer(node, 'pointermove', { y, ctrl });
    await flush();
    if (drop) {
        pointer(node, 'pointerup', { y, ctrl });
        await flush();
    }
    return node;
}

async function type(el, field, value) {
    const control = $(el, `[data-form] [data-field="${field}"]`);
    control.value = value;
    control.dispatchEvent(new CustomEvent('change'));
    await flush();
}

afterEach(() => {
    clearPage();
    forgetKept();
});

describe('Move… and Copy… on the usual schedule', () => {
    test('TEACH-44 each block that can move offers Move to… and Copy to… in its open Change form, quiet text buttons named by weekday; a block on no real day does not', async () => {
        const el = await render();
        row(el, 'm3').querySelector('[data-action="change"]').click();
        await flush();
        const moves = $$(el, '[data-form] [data-action="move-block"], [data-form] [data-action="copy-block"]');
        expect(moves.map((b) => [b.textContent, b.getAttribute('aria-label'), b.className])).toEqual([
            ['Move to…', 'Move Tuesday: Pre-K, 1:00 PM to 5:00 PM', 'kv-button kv-button_text kv-focus'],
            ['Copy to…', 'Copy Tuesday: Pre-K, 1:00 PM to 5:00 PM', 'kv-button kv-button_text kv-focus']
        ]);
        row(el, 'odd').querySelector('[data-action="change"]').click();
        await flush();
        expect($(el, '[data-form] [data-action="move-block"]')).toBeNull();
        expect($(el, '[data-form] [data-action="remove"]')).not.toBeNull();
        $(el, '[data-action="close-block"]').click();
        await flush();
        expect(row(el, 'odd').className).toBe('block');
        expect([canMove({ kind: 'room', weekday: 1, start: '9:00', end: '10:00' }, MONDAY), canMove({ kind: 'party', weekday: 1, start: '09:00', end: '10:00' }, MONDAY)]).toEqual([false, false]);
    });

    test('TEACH-44 Move… opens the same small form in the block\'s place: Day, Start and End, saved as one change by the usual-schedule rules', async () => {
        const el = await render();
        const saves = listen(el, 'save');
        await startMove(el, 'm1', 'move-block');
        const form = $(el, '[data-form]');
        expect(form.closest('.day').dataset.day).toBe('1');
        expect(form.querySelector('.form-title').textContent).toBe('Move Toddlers');
        expect([...form.querySelectorAll('.kv-field > span:first-child, c-kvell-time-field')].map((s) => (isKvellField(s) ? labelOf(s) : s.textContent))).toEqual(['Day', 'Start', 'End']);
        expect([...form.querySelectorAll('[data-field="weekday"] option')].map((o) => o.textContent)).toEqual(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']);
        expect(withCard(el).focused()).toBe(form.querySelector('[data-field="weekday"]'));
        expect($(el, '[data-action="save-block"]').textContent).toBe('Move the block');
        expect(row(el, 'm1').className).toContain('kv-selected');
        await type(el, 'weekday', '4');
        await type(el, 'start', '09:00');
        await type(el, 'end', '13:00');
        $(el, '[data-action="save-block"]').click();
        await flush();
        expect(changes(saves)).toEqual([{
            type: 'saveRecords',
            changes: [
                { type: 'saveRecord', kind: 'usualBlock', record: { teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 4, start: '09:00', end: '13:00', effectiveFrom: MONDAY } },
                { type: 'saveRecord', kind: 'usualBlock', record: { id: 'm1', effectiveUntil: YESTERDAY } }
            ],
            token: expect.stringMatching(/^block-/)
        }]);
        expect(status(el)).toBe('Moving Toddlers to Thursday, 9:00 AM to 1:00 PM, from today on.');
        // Refused: the form stays with the typing and says why in Salesforce's words.
        el.saved = { token: changes(saves)[0].token, ok: false, error: 'Insufficient access.' };
        await flush();
        expect([status(el), $(el, '[data-form] [data-field="start"]').value, shownText(timeField(el, 'start'))]).toEqual(["Toddlers wasn't moved: Insufficient access.", '09:00', '9:00 AM']);
        $(el, '[data-action="save-block"]').click();
        el.saved = { token: changes(saves)[1].token, ok: true };
        await flush();
        expect([status(el), $(el, '[data-form]')]).toEqual(['', null]); // done: said by the frame's saved line (SHOW-790)
    });

    test('TEACH-44 Copy… opens the same form; refusals are tied to their field (TEACH-41); unchanged it says so; Escape returns to Copy…', async () => {
        const el = await render();
        const saves = listen(el, 'save');
        await startMove(el, 'm2', 'copy-block');
        expect([$(el, '[data-form] .form-title').textContent, $(el, '[data-action="save-block"]').textContent]).toEqual(['Copy Break', 'Copy the block']);
        $(el, '[data-action="save-block"]').click();
        await flush();
        expect([markedWrong(timeField(el, 'start')), timesError(el)]).toEqual([true, 'That overlaps Break, 10:00 AM to 10:15 AM, on Monday.']);
        expect(withCard(el).focused()).toBe($(el, '[data-form] [data-field="start"]'));
        await type(el, 'start', '06:00');
        $(el, '[data-action="save-block"]').click();
        await flush();
        expect(timesError(el)).toBe("That's outside the center's hours, 7:00 AM to 6:00 PM.");
        await type(el, 'start', '14:00');
        await type(el, 'end', '14:15');
        $(el, '[data-action="save-block"]').click();
        await flush();
        expect(changes(saves)[0]).toEqual({ type: 'saveRecord', kind: 'usualBlock', record: { teacherId: 't-ana', kind: 'break', roomId: null, weekday: 1, start: '14:00', end: '14:15', effectiveFrom: MONDAY }, token: expect.any(String) });
        // The Saturday block: its form offers its own day though the center is closed then, and refuses it.
        await startMove(el, 's1', 'move-block');
        expect([...$(el, '[data-form] [data-field="weekday"]').options].map((o) => o.textContent).pop()).toBe('Saturday');
        $(el, '[data-action="save-block"]').click();
        await flush();
        const weekday = $(el, '[data-form] [data-field="weekday"]');
        expect([weekday.getAttribute('aria-invalid'), err(el, weekday).textContent]).toEqual(['true', 'The center is closed on Saturday.']);
        await type(el, 'weekday', '5');
        $(el, '[data-action="save-block"]').click();
        await flush();
        expect(status(el)).toBe('Moving On shift to Friday, 9:00 AM to 10:00 AM, from today on.');
        // Moved to where it already is: nothing is sent.
        // Moved to where it already is: nothing is sent, and focus goes back to the block's Change (U7).
        await startMove(el, 'm3', 'move-block');
        $(el, '[data-action="save-block"]').click();
        await flush();
        expect([status(el), saves.mock.calls.length, withCard(el).focused()]).toEqual(['Nothing changed.', 2, row(el, 'm3').querySelector('[data-action="change"]')]);
        await startMove(el, 'm3', 'copy-block');
        $(el, '[data-form] [data-field="end"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
        await flush();
        expect([$(el, '[data-form]'), withCard(el).focused()]).toEqual([null, row(el, 'm3').querySelector('[data-action="change"]')]);
        expect(planChange(center(), MONDAY, { action: 'move', blockId: 'm1', to: { weekday: 1, start: '08:00', end: '12:00' } })).toEqual({ ok: true, change: null, said: 'Nothing changed.' });
    });

    test('TEACH-44 a Move… refused once its block is gone from the records closes its form: nothing lingers to be said again', async () => {
        const el = await render();
        const saves = listen(el, 'save');
        await startMove(el, 'm1', 'move-block');
        await type(el, 'weekday', '4');
        $(el, '[data-action="save-block"]').click();
        await flush();
        // The records reload without the block while its move waits, and then the move is refused.
        const data = center();
        el.data = { ...data, usualBlocks: data.usualBlocks.filter((b) => b.id !== 'm1') };
        await flush();
        el.saved = { token: changes(saves)[0].token, ok: false, error: 'Locked.' };
        await flush();
        expect(status(el)).toBe("Toddlers wasn't moved: Locked.");
        // Adding a block later says nothing of that move again.
        day(el, 2).querySelector('[data-action="add-block"]').click();
        await flush();
        expect(status(el)).toBe('');
        expect(changes(saves)).toHaveLength(1);
    });

    test('TEACH-44 an open Move… or Copy… form dropped unsaved is said in words', async () => {
        const el = await render();
        await startMove(el, 'm1', 'move-block');
        await type(el, 'start', '09:00');
        await startMove(el, 'm3', 'copy-block');
        expect(status(el)).toBe("The block on Monday wasn't moved.");
        await type(el, 'start', '09:00');
        row(el, 'm4').querySelector('[data-action="change"]').click();
        await flush();
        expect(status(el)).toBe("The copy wasn't added.");
    });
});

describe('the rules a move follows, shared with a teacher\'s week', () => {
    test('TEACH-41 of several blocks overlapped, the earliest is named', () => {
        const data = center();
        data.usualBlocks.push({ id: 'w', teacherId: 't-ana', kind: 'room', roomId: 'r-pre', weekday: 4, start: '09:00', end: '17:00' });
        data.usualBlocks.push({ id: 'm5', teacherId: 't-ana', kind: 'room', roomId: 'r-pre', weekday: 3, start: '09:00', end: '11:00' });
        expect(planChange(data, MONDAY, { action: 'copy', blockId: 'w', to: { weekday: 3, start: '09:00', end: '17:00' } }).why).toBe('That overlaps Pre-K, 9:00 AM to 11:00 AM, on Wednesday.');
    });

    test('TEACH-42 a block not started yet is moved in place', async () => {
        const data = center();
        data.usualBlocks[2] = { ...data.usualBlocks[2], effectiveFrom: '2026-12-14' };
        const el = await render(data);
        const saves = listen(el, 'save');
        await drag(el, 'm3', 450);
        expect(changes(saves)[0]).toEqual({ type: 'saveRecord', kind: 'usualBlock', record: { id: 'm3', weekday: 5, start: '13:00', end: '17:00' }, token: expect.any(String) });
        expect(status(el)).toBe('Moving Pre-K to Friday, 1:00 PM to 5:00 PM.');
    });
});

describe('dragging a block to another day on the usual schedule', () => {
    test('TEACH-44 dragged onto another day, that day is shaded and says what dropping does; the drop saves at once', async () => {
        const el = await render();
        const saves = listen(el, 'save');
        await drag(el, 'm1', 150, { drop: false });
        expect([day(el, 2).className, day(el, 2).querySelector('.drop-note').textContent]).toEqual([
            'day day_drop kv-selected', 'Move to Tuesday'
        ]);
        expect(row(el, 'm1').className).toContain('block_dragging');
        // Moving within Tuesday changes nothing on screen.
        pointer(row(el, 'm1'), 'pointermove', { y: 160 });
        pointer(row(el, 'm1'), 'pointerup', { y: 160 });
        await flush();
        expect(day(el, 2).querySelector('.drop-note')).toBeNull();
        expect(changes(saves)).toEqual([{
            type: 'saveRecords',
            changes: [
                { type: 'saveRecord', kind: 'usualBlock', record: { teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 2, start: '08:00', end: '12:00', effectiveFrom: MONDAY } },
                { type: 'saveRecord', kind: 'usualBlock', record: { id: 'm1', effectiveUntil: YESTERDAY } }
            ],
            token: expect.any(String)
        }]);
        expect(status(el)).toBe('Moving Toddlers to Tuesday, 8:00 AM to 12:00 PM, from today on.');
        el.saved = { token: 'another', ok: true };
        el.saved = { token: changes(saves)[0].token, ok: true };
        await flush();
        expect(status(el)).toBe(''); // done: said by the frame's saved line (SHOW-790)
        await drag(el, 'm3', 40);
        el.saved = { token: changes(saves)[1].token, ok: false, error: 'Locked.' };
        await flush();
        expect(status(el)).toBe("Pre-K wasn't moved: Locked.");
    });

    test('TEACH-44 Ctrl copies; an overlap or a closed day is left unshaded, says why, and is refused on the drop (TEACH-41)', async () => {
        const el = await render();
        const saves = listen(el, 'save');
        await drag(el, 'm2', 250, { ctrl: true, drop: false });
        expect(day(el, 3).querySelector('.drop-note').textContent).toBe('Copy to Wednesday');
        pointer(row(el, 'm2'), 'pointerup', { y: 250, ctrl: true });
        await flush();
        expect(changes(saves)[0].record).toEqual({ teacherId: 't-ana', kind: 'break', roomId: null, weekday: 3, start: '10:00', end: '10:15', effectiveFrom: MONDAY });
        expect(status(el)).toBe('Copying Break to Wednesday, 10:00 AM to 10:15 AM, from today on.');
        await drag(el, 'm3', 250, { drop: false });
        expect([day(el, 3).className, day(el, 3).querySelector('.drop-note').textContent]).toEqual(['day day_drop', "Can't move it here: That overlaps Toddlers, 2:00 PM to 4:00 PM, on Wednesday."]);
        pointer(row(el, 'm3'), 'pointerup', { y: 250 });
        await flush();
        expect(status(el)).toBe('That overlaps Toddlers, 2:00 PM to 4:00 PM, on Wednesday. Nothing was moved.');
        await drag(el, 'm2', 550, { ctrl: true });
        expect(status(el)).toBe('The center is closed on Saturday. Nothing was copied.');
        expect(saves.mock.calls.length).toBe(1);
    });

    test('TEACH-44 its own day, outside the days, a touch, a button, another pointer: nothing; Escape and a lost pointer drop nothing', async () => {
        const el = await render();
        const saves = listen(el, 'save');
        await drag(el, 'm1', 60); // its own day
        await drag(el, 'm1', 5000); // below every day
        expect($$(el, '.drop-note').length).toBe(0);
        const node = row(el, 'm1');
        pointer(node, 'pointerdown', { pointerType: 'touch' });
        pointer(node, 'pointermove', { y: 150, pointerType: 'touch' });
        pointer(node.querySelector('[data-action="change"]'), 'pointerdown');
        pointer(node, 'pointermove', { y: 150 });
        pointer(row(el, 'odd'), 'pointerdown');
        pointer(row(el, 'odd'), 'pointermove', { y: 150 });
        pointer(node, 'pointerdown', { button: 2 });
        pointer(node, 'pointermove', { y: 150 });
        pointer(node, 'pointerup', { y: 150 });
        await flush();
        expect($$(el, '.drop-note').length).toBe(0);
        // A little movement is still a press.
        pointer(node.querySelector('.block-main'), 'pointerdown');
        pointer(node, 'pointermove', { y: 52 });
        pointer(node, 'pointermove', { y: 150, id: 2 });
        pointer(node, 'pointerup', { y: 150, id: 2 });
        await flush();
        expect($$(el, '.drop-note').length).toBe(0);
        pointer(node, 'pointermove', { y: 150 });
        await flush();
        expect($$(el, '.drop-note').length).toBe(1);
        node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        expect($$(el, '.drop-note').length).toBe(0);
        // The panel stays open: Escape stopped the drag only.
        expect($(el, '[data-panel="schedule"]')).not.toBeNull();
        pointer(node, 'pointerup', { y: 150 });
        await drag(el, 'm1', 150, { drop: false });
        pointer(node, 'pointercancel');
        await flush();
        expect($$(el, '.drop-note').length).toBe(0);
        pointer(node, 'pointercancel');
        await drag(el, 'm1', 60, { drop: false });
        pointer(node, 'pointercancel'); // nothing shown to take away
        expect(saves).not.toHaveBeenCalled();
    });

    test('TEACH-44 a reload without the dragged block ends the drag: its shading goes, it says so, and that pointer moves and drops nothing more', async () => {
        const el = await render();
        const saves = listen(el, 'save');
        const thrown = [];
        const caught = (e) => {
            thrown.push(e.error);
            e.preventDefault();
        };
        window.addEventListener('error', caught);
        await drag(el, 'm1', 150, { drop: false });
        expect($$(el, '.drop-note').length).toBe(1);
        const data = center();
        el.data = { ...data, usualBlocks: data.usualBlocks.filter((b) => b.id !== 'm1') };
        await flush();
        expect($$(el, '.drop-note').length).toBe(0);
        expect(status(el)).toBe('That block is no longer in the usual schedule. Nothing was moved.');
        // The same pointer, still held, over another block's row and let go there.
        pointer(row(el, 'm3'), 'pointermove', { y: 250 });
        await flush();
        expect($$(el, '.drop-note').length).toBe(0);
        pointer(row(el, 'm3'), 'pointerup', { y: 250 });
        await flush();
        window.removeEventListener('error', caught);
        expect(thrown).toEqual([]);
        expect(status(el)).toBe('That block is no longer in the usual schedule. Nothing was moved.');
        expect(saves).not.toHaveBeenCalled();
    });

    test('TEACH-44 a lost pointer capture ends the drag: the shading goes, and that pointer moves and drops nothing more', async () => {
        const el = await render();
        const saves = listen(el, 'save');
        const node = await drag(el, 'm1', 150, { drop: false });
        expect($$(el, '.drop-note').length).toBe(1);
        pointer(node, 'lostpointercapture');
        await flush();
        expect($$(el, '.drop-note').length).toBe(0);
        pointer(row(el, 'm3'), 'pointermove', { y: 250 });
        await flush();
        expect($$(el, '.drop-note').length).toBe(0);
        pointer(row(el, 'm3'), 'pointerup', { y: 250 });
        await flush();
        expect(saves).not.toHaveBeenCalled();
        expect(status(el)).toBe('');
    });

    test('TEACH-44 SHOW-134 a drop closes an open block form: a change finished there was saved already, one that can\'t be saved is kept and said', async () => {
        const el = await render();
        const saves = listen(el, 'save');
        row(el, 'm4').querySelector('[data-action="change"]').click();
        await flush();
        await type(el, 'start', '14:30');
        await drag(el, 'm1', 150);
        expect([status(el), $(el, '[data-form]')]).toEqual(['Moving Toddlers to Tuesday, 8:00 AM to 12:00 PM, from today on.', null]);
        expect(changes(saves).map((c) => c.token.split('-')[0])).toEqual(['block', 'block']);
        // Dragged again while its move still saves: planned against a block that move is about to
        // change, so it waits, said in words (round 3).
        await drag(el, 'm1', 150);
        expect(status(el)).toBe('Still saving. Please try again in a moment.');
        expect(saves).toHaveBeenCalledTimes(2);
        el.saved = { token: changes(saves)[0].token, ok: true };
        el.saved = { token: changes(saves)[1].token, ok: true };
        await flush();
        row(el, 'm4').querySelector('[data-action="change"]').click();
        await flush();
        await type(el, 'start', '17:00');
        await drag(el, 'm1', 150);
        expect([status(el), $(el, '[data-form]')]).toEqual(["Moving Toddlers to Tuesday, 8:00 AM to 12:00 PM, from today on. Your change to the block on Wednesday isn't saved yet.", null]);
        await startMove(el, 'm2', 'move-block');
        await type(el, 'start', '10:30');
        await drag(el, 'm2', 150);
        expect([status(el), $(el, '[data-form]')]).toEqual(['Moving Break to Tuesday, 10:00 AM to 10:15 AM, from today on.', null]);
    });
});
