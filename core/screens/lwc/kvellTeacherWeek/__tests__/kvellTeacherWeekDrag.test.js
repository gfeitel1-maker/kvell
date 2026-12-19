import { createElement } from 'lwc';
import KvellTeacherWeek from 'c/kvellTeacherWeek';
import { smallCenter, awkwardCenter, MONDAY, NEXT_MONDAY } from 'kvell-test/testCenters';
import { flush, listen, changes, clearPage } from 'kvell-test/testSupport';

// Today is Monday 7 December 2026; yesterday was Sunday the 6th. The grid draws 1.5px a minute.
const YESTERDAY = '2026-12-06';
const PX = 1.5;

/** Ana's usual week: Toddlers on Monday morning with a break in it, Pre-K on Tuesday afternoon. */
function center(extra = {}) {
    return smallCenter({
        usualBlocks: [
            { id: 'm1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '08:00', end: '12:00' },
            { id: 'm2', teacherId: 't-ana', kind: 'break', weekday: 1, start: '10:00', end: '10:15' },
            { id: 'm3', teacherId: 't-ana', kind: 'room', roomId: 'r-pre', weekday: 2, start: '13:00', end: '17:00' }
        ],
        ...extra
    });
}

function render(data = center(), teacherId = 't-ana', today = MONDAY) {
    const el = createElement('c-kvell-teacher-week', { is: KvellTeacherWeek });
    el.data = data;
    el.today = today;
    el.teacherId = teacherId;
    document.body.appendChild(el);
    lay(el);
    return el;
}

const $ = (el, selector) => el.shadowRoot.querySelector(selector);
const $$ = (el, selector) => [...el.shadowRoot.querySelectorAll(selector)];
const block = (el, id) => $(el, `button[data-block-id="${id}"]`);
const status = (el) => $(el, '.kv-status').textContent;
const preview = (el) => $(el, '.seg_preview');
/** A field's error, found by the id its control names (LWC makes ids unique). */
const err = (el, control) => $(el, `[id="${control.getAttribute('aria-describedby')}"]`);

/** Each day's column is 120px wide, the first starting after the 64px time gutter (jsdom lays nothing out). */
function lay(el) {
    $$(el, '.column').forEach((c, i) => {
        c.getBoundingClientRect = () => ({ left: 64 + i * 120, right: 184 + i * 120, top: 0, bottom: 1000 });
    });
}

/** A pointer event as a mouse (or pen, or touch) sends it. */
function pointer(node, type, { x = 100, y = 100, ctrl = false, meta = false, pointerType = 'mouse', button = 0, id = 1 } = {}) {
    const event = new MouseEvent(type, { clientX: x, clientY: y, ctrlKey: ctrl, metaKey: meta, button, bubbles: true, composed: true });
    Object.defineProperty(event, 'pointerId', { value: id });
    Object.defineProperty(event, 'pointerType', { value: pointerType });
    node.dispatchEvent(event);
}

/** Press a block, drag it by (dx, dy) pixels, and (unless told not to) drop it there. */
async function drag(el, id, { dx = 0, dy = 0, ctrl = false, meta = false, drop = true } = {}) {
    const node = block(el, id);
    pointer(node, 'pointerdown');
    pointer(node, 'pointermove', { x: 100 + dx, y: 100 + dy, ctrl, meta });
    await flush();
    if (drop) {
        pointer(node, 'pointerup', { x: 100 + dx, y: 100 + dy, ctrl, meta });
        node.click(); // the click a drop sends is not a choice
        await flush();
    }
    return node;
}

afterEach(() => {
    clearPage();
});

describe('dragging a usual block on a teacher\'s week', () => {
    test('TEACH-40 a usual block is a button that can be dragged; covers, absences, double-booking and closed time are not', () => {
        const el = render();
        // The Toddlers block, split by its break, is three stretches of one block; the break is its own.
        expect($$(el, 'button[data-block-id]').map((b) => b.dataset.blockId)).toEqual(['m1', 'm2', 'm1', 'm3']);
        expect(block(el, 'm2').className).toBe('seg seg_break kv-mark-break kv-target kv-focus seg_movable');
        expect(block(el, 'm2').querySelectorAll('.sr')[1].textContent).toBe(' Move or copy this block of the usual schedule, or change it for this day only.');
        const awkward = render(awkwardCenter(), 'a');
        // An absence is a dated record: never a button to drag.
        expect($$(awkward, '.seg_absent').map((s) => s.tagName)).toEqual(['LI']);
        const covering = render(awkwardCenter(), 'd');
        expect(new Set($$(covering, 'button[data-block-id]').map((b) => b.dataset.blockId))).toEqual(new Set(['5']));
        expect($$(covering, '.seg_conflict button, button.seg_conflict').length).toBe(0);
    });

    test('TEACH-40 dragging down moves its times in 5-minute steps, the block fades where it was, and a preview says where it lands', async () => {
        const el = render();
        const saves = listen(el, 'save');
        // 31 minutes down snaps to 30.
        const node = await drag(el, 'm1', { dy: 31 * PX, drop: false });
        expect(preview(el).textContent).toBe('Move to Monday, 8:30 AM to 12:30 PM');
        expect([preview(el).className, preview(el).getAttribute('aria-hidden'), preview(el).getAttribute('style')]).toEqual(['seg seg_preview', 'true', 'top:135px;height:360px']);
        expect($(el, '.seg_preview .seg-label').className).toBe('seg-label kv-on-mark');
        expect(preview(el).closest('.column').dataset.date).toBe(MONDAY);
        expect($$(el, '.seg_dragging').map((s) => s.dataset.blockId)).toEqual(['m1']);
        pointer(node, 'pointerup', { y: 100 + 31 * PX });
        node.click();
        await flush();
        expect(preview(el)).toBeNull();
        // Already in use before today: ended yesterday, the new block from today, the new one first, one change.
        expect(changes(saves)).toEqual([{
            type: 'saveRecords',
            changes: [
                { type: 'saveRecord', kind: 'usualBlock', record: { teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '08:30', end: '12:30', effectiveFrom: MONDAY } },
                { type: 'saveRecord', kind: 'usualBlock', record: { id: 'm1', effectiveUntil: YESTERDAY } }
            ],
            // HIST-6: named "Moved" in the history.
            how: 'move',
            token: expect.stringMatching(/^teacher-week-/)
        }]);
        expect(status(el)).toBe('Moving Toddlers to Monday, 8:30 AM to 12:30 PM, from today on.');
        // The click after a drop chooses nothing.
        expect($(el, '.block-menu')).toBeNull();
    });

    test('TEACH-40 across, it goes to the day under the pointer; past the columns it keeps the last day', async () => {
        const el = render();
        const node = await drag(el, 'm1', { dx: 120, drop: false });
        expect(preview(el).textContent).toBe('Move to Tuesday, 8:00 AM to 12:00 PM');
        expect(preview(el).closest('.column').dataset.date).toBe('2026-12-08');
        pointer(node, 'pointermove', { x: 10, y: 100 }); // over the time gutter
        await flush();
        expect(preview(el).closest('.column').dataset.date).toBe('2026-12-08');
        pointer(node, 'pointermove', { x: 10, y: 100 }); // the same place again changes nothing
        await flush();
        expect(preview(el).textContent).toBe('Move to Tuesday, 8:00 AM to 12:00 PM');
    });

    test('TEACH-40 Ctrl (or Cmd) held copies instead: a new block from today, the old one kept', async () => {
        for (const keys of [{ ctrl: true }, { meta: true }]) {
            const el = render();
            const saves = listen(el, 'save');
            await drag(el, 'm2', { dx: 240, dy: 60 * PX, drop: false, ...keys });
            expect(preview(el).textContent).toBe('Copy to Wednesday, 11:00 AM to 11:15 AM');
            const node = block(el, 'm2');
            pointer(node, 'pointerup', keys);
            await flush();
            expect(changes(saves)).toEqual([{ type: 'saveRecord', kind: 'usualBlock', record: { teacherId: 't-ana', kind: 'break', roomId: null, weekday: 3, start: '11:00', end: '11:15', effectiveFrom: MONDAY }, how: 'copy', token: expect.any(String) }]);
            expect(status(el)).toBe('Copying Break to Wednesday, 11:00 AM to 11:15 AM, from today on.');
        }
    });

    test('TEACH-40 a press that doesn\'t move, a touch, another button or another pointer drags nothing; Escape and a lost pointer drop nothing', async () => {
        const el = render();
        const saves = listen(el, 'save');
        const node = block(el, 'm1');
        // Under the few pixels a drag needs, it is still a press.
        pointer(node, 'pointerdown');
        pointer(node, 'pointermove', { x: 102, y: 101 });
        pointer(node, 'pointerup', { x: 102, y: 101 });
        await flush();
        expect(preview(el)).toBeNull();
        // A touch keeps the block's Move… and Copy…; a right press is not a drag.
        pointer(node, 'pointerdown', { pointerType: 'touch' });
        pointer(node, 'pointermove', { y: 300, pointerType: 'touch' });
        pointer(node, 'pointerdown', { button: 2 });
        pointer(node, 'pointermove', { y: 300 });
        await flush();
        expect(preview(el)).toBeNull();
        // Another pointer's moves and lifts are not this drag's.
        pointer(node, 'pointerdown');
        pointer(node, 'pointermove', { y: 145, id: 2 });
        pointer(node, 'pointerup', { y: 145, id: 2 });
        await flush();
        expect(preview(el)).toBeNull();
        pointer(node, 'pointermove', { y: 145 });
        await flush();
        expect(preview(el)).not.toBeNull();
        node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
        node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        expect(preview(el)).toBeNull();
        pointer(node, 'pointerup', { y: 145 });
        await flush();
        await drag(el, 'm1', { dy: 45, drop: false });
        pointer(node, 'pointercancel');
        await flush();
        expect(preview(el)).toBeNull();
        node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(saves).not.toHaveBeenCalled();
        expect(status(el)).toBe('');
    });

    test('TEACH-40 a reload without the dragged block ends the drag: its preview goes, it says so, and that pointer moves and drops nothing more', async () => {
        const el = render();
        const saves = listen(el, 'save');
        const thrown = [];
        const caught = (e) => {
            thrown.push(e.error);
            e.preventDefault();
        };
        window.addEventListener('error', caught);
        await drag(el, 'm1', { dy: 45, drop: false });
        expect(preview(el)).not.toBeNull();
        const data = center();
        el.data = { ...data, usualBlocks: data.usualBlocks.filter((b) => b.id !== 'm1') };
        await flush();
        lay(el);
        expect(preview(el)).toBeNull();
        expect(status(el)).toBe('That block was changed elsewhere, so nothing was moved.');
        // The same pointer, still held, over another block and let go there.
        pointer(block(el, 'm3'), 'pointermove', { x: 230, y: 160 });
        await flush();
        expect(preview(el)).toBeNull();
        pointer(block(el, 'm3'), 'pointerup', { x: 230, y: 160 });
        await flush();
        window.removeEventListener('error', caught);
        expect(thrown).toEqual([]);
        expect(status(el)).toBe('That block was changed elsewhere, so nothing was moved.');
        expect(saves).not.toHaveBeenCalled();
    });

    test('TEACH-40 a lost pointer capture ends the drag: the preview goes, and that pointer moves and drops nothing more', async () => {
        const el = render();
        const saves = listen(el, 'save');
        const node = await drag(el, 'm1', { dy: 45, drop: false });
        expect(preview(el)).not.toBeNull();
        pointer(node, 'lostpointercapture');
        await flush();
        expect(preview(el)).toBeNull();
        pointer(node, 'pointermove', { y: 190 });
        await flush();
        expect(preview(el)).toBeNull();
        pointer(node, 'pointerup', { y: 190 });
        await flush();
        expect(saves).not.toHaveBeenCalled();
        expect(status(el)).toBe('');
    });

    test('TEACH-40 a cover or an absence is never dragged; a block that ended before today is not a button', async () => {
        const el = render(awkwardCenter(), 'e');
        const saves = listen(el, 'save');
        const cover = $(el, 'button[data-cover-id]');
        pointer(cover, 'pointerdown');
        pointer(cover, 'pointermove', { y: 300 });
        pointer(cover, 'pointerup', { y: 300 });
        await flush();
        expect([preview(el), saves.mock.calls.length]).toEqual([null, 0]);
        const ended = render(center({ usualBlocks: [{ id: 'old', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '08:00', end: '12:00', effectiveFrom: '2026-11-01', effectiveUntil: '2026-12-04' }] }));
        $(ended, '[data-nav="previous"]').click();
        await flush();
        expect($$(ended, 'button[data-block-id]').length).toBe(0);
        expect($$(ended, '.seg_room').map((s) => s.tagName)).toEqual(['LI']);
    });
});

describe('where a block can and can\'t be dropped', () => {
    test('TEACH-41 overlapping another of their blocks is refused in words, before and after the drop; a break over a room block is allowed', async () => {
        const el = render();
        const saves = listen(el, 'save');
        // Toddlers dragged onto Tuesday afternoon, over Pre-K.
        const node = await drag(el, 'm1', { dx: 120, dy: 300 * PX, drop: false });
        expect(preview(el).textContent).toBe("Can't drop here: That overlaps Pre-K, 1:00 PM to 5:00 PM, on Tuesday.");
        expect([preview(el).className, $(el, '.seg_preview .seg-label').className]).toEqual(['seg seg_preview seg_refused', 'seg-label kv-on-mark kv-warning']);
        pointer(node, 'pointerup');
        await flush();
        expect(saves).not.toHaveBeenCalled();
        expect(status(el)).toBe('That overlaps Pre-K, 1:00 PM to 5:00 PM, on Tuesday. Nothing was moved.');
        // A break dropped on Tuesday's Pre-K is how a break is entered: allowed.
        await drag(el, 'm2', { dx: 120, dy: 240 * PX, drop: false });
        expect(preview(el).textContent).toBe('Move to Tuesday, 2:00 PM to 2:15 PM');
        pointer(block(el, 'm2'), 'pointercancel');
        // A copy onto itself overlaps itself.
        await drag(el, 'm2', { dy: 5 * PX, ctrl: true });
        expect(status(el)).toBe('That overlaps Break, 10:00 AM to 10:15 AM, on Monday. Nothing was copied.');
    });

    test('TEACH-41 outside the center\'s hours, or onto a day shown closed, not loaded, or closing early, is refused', async () => {
        // A half-hour before opening on Wednesday (allowed by Change, D39) draws the week from 6 AM.
        const early = { id: 'e1', teacherId: 't-ana', kind: 'onShift', weekday: 3, start: '06:30', end: '07:00' };
        const el = render(center({
            usualBlocks: [...center().usualBlocks, early],
            center: { ...smallCenter().center, specialDays: [{ id: 's1', date: '2026-12-09', closeTime: '12:00' }, { id: 's2', date: '2026-12-10', closed: true }] },
            range: { from: '2026-12-01', to: '2026-12-10' }
        }));
        await drag(el, 'm1', { dy: -90 * PX, drop: false });
        expect(preview(el).textContent).toBe("Can't drop here: That's outside the center's hours, 7:00 AM to 6:00 PM.");
        // Above the top of the day it stops at midnight, still refused.
        pointer(block(el, 'm1'), 'pointermove', { y: -5000 });
        await flush();
        expect(preview(el).getAttribute('style')).toBe('top:0px;height:360px');
        pointer(block(el, 'm1'), 'pointermove', { x: 340, y: 100 + 60 * PX });
        await flush();
        expect(preview(el).textContent).toBe("Can't drop here: That's outside the hours on Wed, Dec 9, 7:00 AM to 12:00 PM.");
        pointer(block(el, 'm1'), 'pointermove', { x: 460, y: 100 });
        await flush();
        expect(preview(el).textContent).toBe("Can't drop here: Not open on Thu, Dec 10.");
        pointer(block(el, 'm1'), 'pointermove', { x: 580, y: 100 });
        await flush();
        expect(preview(el).textContent).toBe("Can't drop here: Fri, Dec 11 isn't loaded yet.");
    });
});

describe('saving a move', () => {
    test('TEACH-42 the answer to its token says what was done, or that it wasn\'t and why; other answers settle nothing', async () => {
        const el = render();
        const saves = listen(el, 'save');
        await drag(el, 'm1', { dy: 30 * PX });
        const { token } = changes(saves)[0];
        el.saved = { token: 'someone-else', ok: true };
        expect(status(el)).toBe('Moving Toddlers to Monday, 8:30 AM to 12:30 PM, from today on.');
        el.saved = { token, ok: true };
        await flush();
        expect(status(el)).toBe('Moved Toddlers to Monday, 8:30 AM to 12:30 PM, from today on.');
        await drag(el, 'm3', { dy: -60 * PX });
        el.saved = { token: changes(saves)[1].token, ok: false, error: 'Insufficient access.' };
        await flush();
        expect(status(el)).toBe("Pre-K wasn't moved: Insufficient access.");
        await drag(el, 'm3', { dy: -60 * PX });
        el.saved = { token: changes(saves)[2].token, ok: false };
        await flush();
        expect(status(el)).toBe("Pre-K wasn't moved: please try again.");
    });

    test('TEACH-42 a block not started yet moves in place; its copy starts when it does; the same place sends nothing', async () => {
        const later = { id: 'f1', teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 1, start: '08:00', end: '12:00', effectiveFrom: NEXT_MONDAY, effectiveUntil: '2027-06-30' };
        const el = render(center({ usualBlocks: [later] }));
        const saves = listen(el, 'save');
        $(el, '[data-nav="next"]').click();
        await flush();
        lay(el);
        await drag(el, 'f1', { dx: 120 });
        expect(changes(saves)[0]).toEqual({ type: 'saveRecord', kind: 'usualBlock', record: { id: 'f1', weekday: 2, start: '08:00', end: '12:00' }, how: 'move', token: expect.any(String) });
        expect(status(el)).toBe('Moving Toddlers to Tuesday, 8:00 AM to 12:00 PM.');
        await drag(el, 'f1', { dx: 120, ctrl: true });
        expect(changes(saves)[1].record).toEqual({ teacherId: 't-ana', kind: 'room', roomId: 'r-tod', weekday: 2, start: '08:00', end: '12:00', effectiveFrom: NEXT_MONDAY, effectiveUntil: '2027-06-30' });
        expect(status(el)).toBe('Copying Toddlers to Tuesday, 8:00 AM to 12:00 PM, from Dec 14.');
        // Dragged away and back to where it was.
        const node = block(el, 'f1');
        pointer(node, 'pointerdown');
        pointer(node, 'pointermove', { y: 200 });
        pointer(node, 'pointermove', { y: 100 });
        pointer(node, 'pointerup', { y: 100 });
        await flush();
        expect([saves.mock.calls.length, status(el)]).toEqual([2, 'Nothing changed.']);
    });
});

describe('a block\'s Move… and Copy…', () => {
    test('TEACH-43 choosing a block shades it and offers Move…, Copy… and Close above the week; Close sends nothing and returns focus', async () => {
        const el = render();
        const saves = listen(el, 'save');
        block(el, 'm3').click();
        await flush();
        const menu = $(el, '.block-menu');
        expect([menu.getAttribute('role'), menu.getAttribute('aria-label'), menu.querySelector('p').textContent]).toEqual(['group', 'Pre-K, Tuesday', 'Pre-K, Tuesday, 1:00 PM to 5:00 PM']);
        expect([...menu.querySelectorAll('button')].map((b) => [b.textContent, b.getAttribute('aria-label')])).toEqual([
            ['Close', 'Close Pre-K, Tuesday'], ['Move…', 'Move Pre-K, Tuesday'], ['Copy…', 'Copy Pre-K, Tuesday']
        ]);
        expect(el.shadowRoot.activeElement).toBe($(el, '[data-action="block-move"]'));
        expect(block(el, 'm3').className).toContain('kv-selected');
        $(el, '[data-action="menu-close"]').click();
        await flush();
        expect([$(el, '.block-menu'), el.shadowRoot.activeElement, saves.mock.calls.length]).toEqual([null, block(el, 'm3'), 0]);
        expect(block(el, 'm3').className).not.toContain('kv-selected');
    });

    test('TEACH-43 Move… opens the small form: Day, Start and End, saved as one change', async () => {
        const el = render();
        const saves = listen(el, 'save');
        block(el, 'm3').click();
        await flush();
        $(el, '[data-action="block-move"]').click();
        await flush();
        expect($(el, '.move-title').textContent).toBe('Move Pre-K');
        const day = $(el, '[data-move-field="weekday"]');
        expect(el.shadowRoot.activeElement).toBe(day);
        expect([...day.options].map((o) => o.textContent)).toEqual(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']);
        expect(day.value).toBe('2');
        expect($(el, '[data-action="move-save"]').textContent).toBe('Move the block');
        day.value = '4';
        day.dispatchEvent(new CustomEvent('change'));
        const start = $(el, '[data-move-field="start"]');
        start.value = '12:00';
        start.dispatchEvent(new CustomEvent('change'));
        const end = $(el, '[data-move-field="end"]');
        end.value = '16:00';
        end.dispatchEvent(new CustomEvent('change'));
        await flush();
        $(el, '[data-action="move-save"]').click();
        await flush();
        expect(changes(saves)[0].changes[0].record).toEqual({ teacherId: 't-ana', kind: 'room', roomId: 'r-pre', weekday: 4, start: '12:00', end: '16:00', effectiveFrom: MONDAY });
        expect($(el, '.block-menu')).toBeNull();
        expect(status(el)).toBe('Moving Pre-K to Thursday, 12:00 PM to 4:00 PM, from today on.');
        // Focus goes back to the block's place on the week.
        expect(el.shadowRoot.activeElement).toBe(block(el, 'm3'));
    });

    test('TEACH-43 Copy… opens the same form; its refusals are tied to their field and go when the field changes; Escape and Cancel send nothing', async () => {
        const el = render();
        const saves = listen(el, 'save');
        block(el, 'm2').click();
        await flush();
        $(el, '[data-action="block-copy"]').click();
        await flush();
        expect([$(el, '.move-title').textContent, $(el, '[data-action="move-save"]').textContent]).toEqual(['Copy Break', 'Copy the block']);
        // Copied where it is, it overlaps itself.
        $(el, '[data-action="move-save"]').click();
        await flush();
        const start = $(el, '[data-move-field="start"]');
        expect([start.getAttribute('aria-invalid'), err(el, start).textContent]).toEqual(['true', 'That overlaps Break, 10:00 AM to 10:15 AM, on Monday.']);
        expect(el.shadowRoot.activeElement).toBe(start);
        start.value = '10:30';
        start.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect([start.getAttribute('aria-invalid'), err(el, start)]).toEqual(['false', null]);
        // No day (the list offers only open days, so a closed one can't be chosen here).
        const day = $(el, '[data-move-field="weekday"]');
        day.value = '6';
        day.dispatchEvent(new CustomEvent('change'));
        await flush();
        $(el, '[data-action="move-save"]').click();
        await flush();
        expect([day.getAttribute('aria-invalid'), err(el, day).textContent]).toEqual(['true', 'Choose a day.']);
        day.value = '1';
        day.dispatchEvent(new CustomEvent('change'));
        await flush();
        expect(err(el, day)).toBeNull();
        $(el, '[data-move-field="end"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        $(el, '[data-move-field="end"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        expect([$(el, '.block-menu'), el.shadowRoot.activeElement]).toEqual([null, block(el, 'm2')]);
        block(el, 'm2').click();
        await flush();
        $(el, '[data-action="block-copy"]').click();
        await flush();
        $(el, '[data-action="move-cancel"]').click();
        await flush();
        expect([$(el, '.block-menu'), el.shadowRoot.activeElement, saves.mock.calls.length]).toEqual([null, block(el, 'm2'), 0]);
    });

    test('TEACH-43 moving it to where it is sends nothing; a cover, Assign cover, another week or the block going elsewhere put the actions away', async () => {
        const el = render();
        const saves = listen(el, 'save');
        block(el, 'm1').click();
        await flush();
        $(el, '[data-action="block-move"]').click();
        await flush();
        $(el, '[data-action="move-save"]').click();
        await flush();
        expect([saves.mock.calls.length, status(el), $(el, '.block-menu')]).toEqual([0, 'Nothing changed.', null]);
        block(el, 'm1').click();
        await flush();
        $(el, '[data-action="assign"]').click();
        await flush();
        expect($(el, '[data-action="move-save"], [data-action="block-move"]')).toBeNull();
        $(el, '[data-action="assign-cancel"]').click();
        block(el, 'm1').click();
        await flush();
        $(el, '[data-nav="next"]').click();
        await flush();
        expect($(el, '.block-menu')).toBeNull();
        $(el, '[data-nav="today"]').click();
        await flush();
        block(el, 'm3').click();
        await flush();
        // Records arrive without the block: someone changed it elsewhere.
        el.data = center({ usualBlocks: [] });
        await flush();
        expect([$(el, '.block-menu'), status(el)]).toEqual([null, 'That block was changed elsewhere, so nothing was moved.']);
        const covering = render(center({ covers: [{ id: 'c1', teacherId: 't-ana', roomId: 'r-pre', date: MONDAY, start: '13:00', end: '14:00' }] }));
        block(covering, 'm1').click();
        await flush();
        $(covering, 'button[data-cover-id]').click();
        await flush();
        expect([$(covering, '.block-menu'), $$(covering, '.seg.kv-selected').length]).toEqual([null, 1]);
        covering.teacherId = 't-ben';
        await flush();
        expect($(covering, '.block-menu')).toBeNull();
    });
});
