/*
 * The two routes that open Record absence afresh for the admin (a teacher sent to Time off, and
 * Today's "Record absence"), when a new absence typed there isn't saved: what happens to that work
 * (SHOW-134, D108). Every name here is invented.
 */
import { flush, saves, resetPage } from 'kvell-test/testSupport';
import { MONDAY } from 'kvell-test/testCenters';
import { render, $, text, click, setField, option } from './leaveKit';

const note = (el) => ($(el, '.note span') ? text($(el, '.note span')) : '');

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
    test('LEAVE-16 SHOW-134 refused, then a teacher sent here: the note says it was cleared and to record it again', async () => {
        const el = render();
        const sent = saves(el);
        await typed(el, true);
        el.saved = { token: sent()[0].token, ok: false, error: 'No.' };
        await flush();
        el.teacherId = 't-ana';
        await flush();
        expect(note(el)).toBe("Dov Test's absence on Mon, Dec 7 wasn't saved, and its form was cleared for this one. Record it again if it's still needed.");
        expect($(el, '[data-panel="record"] [data-field="teacherId"]').dataset.chosen).toBe('t-ana');
    });

    test('LEAVE-16 SHOW-134 typed and not recorded yet, then Today\'s Record absence: the note says so', async () => {
        const el = render();
        await typed(el, false);
        el.recordAbsence = { date: MONDAY, reason: 'Sick' };
        await flush();
        expect(note(el)).toBe("Dov Test's absence on Mon, Dec 7 wasn't recorded, and its form was cleared for this one. Record it again if it's still needed.");
    });

    test('LEAVE-16 an empty Record absence opened afresh says nothing', async () => {
        const el = render();
        el.teacherId = 't-ana';
        await flush();
        expect(note(el)).toBe('');
    });
});
