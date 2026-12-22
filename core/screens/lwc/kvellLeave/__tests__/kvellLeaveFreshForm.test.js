/*
 * The two routes that open Record absence afresh for the admin (a teacher sent to Time off, and
 * Today's "Record absence"), when a new absence typed there isn't saved: that work is kept, the note
 * says so, and "Bring it back" opens it again (SHOW-134, D108). Every name here is invented.
 */
import { flush, saves, resetPage } from 'kvell-test/testSupport';
import { MONDAY } from 'kvell-test/testCenters';
import { render, $, text, click, setField, option, panel, chosenTeacher } from './leaveKit';

const note = (el) => ($(el, '.note span') ? text($(el, '.note span')) : '');
const chosen = (el) => $(el, '[data-panel="record"] [data-field="teacherId"]').dataset.chosen;
const DOV_KEPT = "Dov Test's absence on Mon, Dec 7 isn't recorded yet. Bring it back to finish it.";

/** Dov Test's new absence on Monday typed into Record absence; pressed when `press`. */
async function typed(el, press) {
    await click(el, '[role="tab"][data-section="absences"]');
    await click(el, '[data-action="record"]');
    const form = $(el, '[data-panel="record"]');
    await setField(form, '[data-field="teacherId"]', '', 'input');
    option(form, '[data-id="t-dov"]').click();
    await flush();
    await setField(form, '[data-field="date"]', '2026-12-07');
    if (press) await click(el, '[data-action="save-absence"]');
}

afterEach(() => {
    resetPage();
});

describe('SHOW-134 LEAVE-16 Record absence opened afresh over a new absence not saved', () => {
    test('LEAVE-16 SHOW-134 refused, then a teacher sent here: the form is theirs, the earlier one is kept and said, and Bring it back opens it', async () => {
        const el = render();
        const sent = saves(el);
        await typed(el, true);
        el.saved = { token: sent()[0].token, ok: false, error: 'No.' };
        await flush();
        el.teacherId = 't-ana';
        await flush();
        expect([note(el), chosen(el)]).toEqual([DOV_KEPT, 't-ana']);
        await click(el, '.note [data-action="bring-back"]');
        expect([chosen(el), $(el, '[data-panel="record"] [data-field="date"]').value]).toEqual(['t-dov', '2026-12-07']);
        expect([note(el), $(el, '.note [data-action="bring-back"]')]).toEqual(['', null]);
        expect(sent()).toHaveLength(1);
    });

    test('LEAVE-16 SHOW-134 typed and not recorded yet, then Today\'s Record absence: kept and said the same way', async () => {
        const el = render();
        await typed(el, false);
        el.recordAbsence = { date: MONDAY, reason: 'Sick' };
        await flush();
        expect(note(el)).toBe(DOV_KEPT);
        expect(chosen(el)).toBe('');
    });

    test('LEAVE-16 SHOW-134 Bring it back over a form with changes of its own: the two change places, nothing lost', async () => {
        const el = render();
        await typed(el, false);
        el.teacherId = 't-ana';
        await flush();
        await setField($(el, '[data-panel="record"]'), '[data-field="date"]', '2026-12-08');
        await click(el, '.note [data-action="bring-back"]');
        expect(chosen(el)).toBe('t-dov');
        expect(note(el)).toBe("Ana Example's absence on Tue, Dec 8 isn't recorded yet. Bring it back to finish it.");
        await click(el, '.note [data-action="bring-back"]');
        expect([chosen(el), $(el, '[data-panel="record"] [data-field="date"]').value]).toEqual(['t-ana', '2026-12-08']);
        expect(note(el)).toBe(DOV_KEPT);
    });

    test('LEAVE-16 SHOW-134 opened afresh twice over absences not saved: both kept, the latest said first, each brought back in turn', async () => {
        const el = render();
        await typed(el, false);
        el.teacherId = 't-ana';
        await flush();
        await setField($(el, '[data-panel="record"]'), '[data-field="date"]', '2026-12-08');
        el.recordAbsence = { date: MONDAY, reason: 'Sick' };
        await flush();
        expect(note(el)).toBe("Ana Example's absence on Tue, Dec 8 isn't recorded yet. Bring it back to finish it.");
        await click(el, '.note [data-action="bring-back"]');
        expect([chosen(el), note(el)]).toEqual(['t-ana', DOV_KEPT]);
    });

    test('LEAVE-16 SHOW-134 the earlier absence kept survives leaving the screen and coming back', async () => {
        const el = render();
        await typed(el, false);
        el.teacherId = 't-ana';
        await flush();
        el.remove();
        const again = render();
        await flush();
        expect(note(again)).toBe(DOV_KEPT);
        await click(again, '.note [data-action="bring-back"]');
        expect(chosen(again)).toBe('t-dov');
    });

    test('LEAVE-16 SHOW-134 while the new absence in the form is being recorded, Bring it back waits: nothing swapped out from under its save', async () => {
        const el = render();
        const sent = saves(el);
        await typed(el, false);
        el.teacherId = 't-ana';
        await flush();
        await click(el, '[data-action="save-absence"]');
        expect(sent()).toHaveLength(1);
        expect($(el, '.note [data-action="bring-back"]').disabled).toBe(true);
        await click(el, '.note [data-action="bring-back"]');
        expect(chosen(el)).toBe('t-ana');
        el.saved = { token: sent()[0].token, ok: false, error: 'No.' };
        await flush();
        expect($(el, '.note [data-action="bring-back"]').disabled).toBe(false);
    });

    test('LEAVE-16 SHOW-134 Bring it back shows only beside the words that it is kept, never beside other news', async () => {
        const el = render();
        const sent = saves(el);
        await typed(el, false);
        el.teacherId = 't-ana';
        await flush();
        await click(el, '[role="tab"][data-section="requests"]');
        await click(el, '.kv-row[data-id="rq-1"]');
        await click(el, '[data-panel="request"] [data-action="set-aside"]');
        // Set aside, said by the frame's saved line (SHOW-134), leaves the words that it is kept standing.
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        expect([note(el), Boolean($(el, '.note [data-action="bring-back"]'))]).toEqual([DOV_KEPT, true]);
        // Other news takes their place, and Bring it back goes with them.
        await click(el, '[data-panel="request"] [data-action="set-aside"]');
        el.saved = { token: sent()[1].token, ok: false, error: 'No.' };
        await flush();
        expect(note(el)).toBe('Not set aside: No.');
        expect($(el, '.note [data-action="bring-back"]')).toBeNull();
    });

    test('LEAVE-16 Bring it back shows that teacher\'s absences in the list', async () => {
        const el = render();
        await typed(el, false);
        el.teacherId = 't-ana';
        await flush();
        await click(el, '.note [data-action="bring-back"]');
        // On Absences, with that teacher's absence open again in Record absence.
        expect([$(el, '[role="tab"][data-section="absences"]').getAttribute('aria-selected'), chosenTeacher(panel(el, 'record'))]).toEqual(['true', 't-dov']);
    });

    test('LEAVE-16 an empty Record absence opened afresh says nothing and keeps nothing', async () => {
        const el = render();
        el.teacherId = 't-ana';
        await flush();
        expect([note(el), $(el, '.note [data-action="bring-back"]')]).toEqual(['', null]);
    });
});
