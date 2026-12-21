/*
 * Time off's note (the line at the top that says what was done) and its two editors, the chosen
 * request and Record absence, in one editor session (kvellEditorSession): the note never says
 * "Saved." while a save still waits (an action's too) or was refused and isn't dealt with (SHOW-134);
 * each editor's own "Saving…" stays in its form, and the note stays empty while nothing is said.
 * Every name here is invented.
 */
import { flush, saves, resetPage } from 'kvell-test/testSupport';
import { render, $, text, click, choose, setField, option, panel, center as leaveCenter } from './leaveKit';

const note = (el) => ($(el, '.note span') ? text($(el, '.note span')) : '');

/** Record absence for a teacher on Monday, pressed: its save waits. */
async function recordFor(el, teacherId) {
    await click(el, '[role="tab"][data-section="absences"]');
    await click(el, '[data-action="record"]');
    const form = $(el, '[data-panel="record"]');
    await setField(form, '[data-field="teacherId"]', '', 'input');
    option(form, `[data-id="${teacherId}"]`).click();
    await flush();
    await setField(form, '[data-field="date"]', '2026-12-07');
    await click(el, '[data-action="save-absence"]');
}

/** rq-2's reason changed (its save waits), then rq-1 chosen: rq-2's save is answered away. */
async function requestLeftSaving(el) {
    await choose(el, 'rq-2');
    await setField(panel(el, 'request'), 'select[data-field="reason"]', 'Sick');
    await choose(el, 'rq-1');
}

afterEach(() => {
    resetPage();
});

describe('SHOW-134 Time off\'s note while its editors save', () => {
    test('LEAVE-12 SHOW-134 an editor saving says so in its own form; the note stays empty', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-2');
        await setField(panel(el, 'request'), 'select[data-field="reason"]', 'Sick');
        expect([sent().length, note(el), text($(el, '[data-status="request"]'))]).toEqual([1, '', 'Saving…']);
        await recordFor(el, 't-dov');
        expect(note(el)).toBe('');
    });

    test('LEAVE-12 LEAVE-60 SHOW-134 a request left while saving, answered yes while an absence is still being recorded: "Saving…", not "Saved."', async () => {
        const el = render();
        const sent = saves(el);
        await requestLeftSaving(el);
        await recordFor(el, 't-dov');
        expect(sent()).toHaveLength(2);
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        expect(note(el)).toBe('Saving…');
        el.saved = { token: sent()[1].token, ok: true };
        await flush();
        expect(note(el)).not.toBe('Saving…');
    });

    test('LEAVE-12 LEAVE-60 SHOW-134 a request left while saving, answered yes after the absence was refused: the absence\'s refusal, not "Saved."', async () => {
        const el = render();
        const sent = saves(el);
        await requestLeftSaving(el);
        await recordFor(el, 't-dov');
        el.saved = { token: sent()[1].token, ok: false, error: 'No.' };
        await flush();
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        expect(note(el)).toMatch(/^Dov Test's absence on Mon, Dec 7 wasn't saved/);
    });

    test('LEAVE-12 LEAVE-60 SHOW-134 an absence refused after its form was put away stays on the note until Record absence is opened again', async () => {
        const el = render();
        const sent = saves(el);
        await recordFor(el, 't-dov');
        await click(el, '[data-panel="record"] [data-action="close-panel"]');
        el.saved = { token: sent()[0].token, ok: false, error: 'No.' };
        await flush();
        expect(note(el)).toBe("Dov Test's absence on Mon, Dec 7 wasn't saved. Open it again to finish.");
        await click(el, '[role="tab"][data-section="requests"]');
        await requestLeftSaving(el);
        el.saved = { token: sent()[1].token, ok: true };
        await flush();
        expect(note(el)).toBe("Dov Test's absence on Mon, Dec 7 wasn't saved. Open it again to finish.");
        await click(el, '[role="tab"][data-section="absences"]');
        await click(el, '[data-action="record"]');
        expect(note(el)).not.toBe("Dov Test's absence on Mon, Dec 7 wasn't saved. Open it again to finish.");
    });

    test('LEAVE-12 SHOW-134 a decision still unanswered (Set aside) counts: a request saved meanwhile says "Saving…", not "Saved."', async () => {
        const el = render();
        const sent = saves(el);
        await requestLeftSaving(el);
        await click(el, '[data-panel="request"] [data-action="set-aside"]');
        expect(sent()).toHaveLength(2);
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        expect(note(el)).toBe('Saving…');
    });
    test('LEAVE-12 SHOW-134 a request refused while open, then put away (another chosen): the note says which, until it is chosen again', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        await setField(panel(el, 'request'), '[data-field="endDate"]', '2026-12-10');
        expect(sent()).toHaveLength(1);
        el.saved = { token: sent()[0].token, ok: false, error: 'No.' };
        await flush();
        await choose(el, 'rq-2');
        expect(note(el)).toBe("Ana Example's request wasn't saved. Open it again to finish.");
        await choose(el, 'rq-1');
        expect(note(el)).toBe('');
    });

    test('LEAVE-60 SHOW-134 an absence refused while open, then closed: the note says which, until Record absence opens it again', async () => {
        const el = render();
        const sent = saves(el);
        await recordFor(el, 't-dov');
        el.saved = { token: sent()[0].token, ok: false, error: 'No.' };
        await flush();
        await click(el, '[data-panel="record"] [data-action="close-panel"]');
        expect(note(el)).toBe("Dov Test's absence on Mon, Dec 7 wasn't saved. Open it again to finish.");
        await click(el, '[data-action="record"]');
        expect(note(el)).toBe('');
    });
    test('LEAVE-60 SHOW-134 an absence answered yes while a request\'s save still waits: "Saving…", then what it does to that day, and the link, once nothing waits', async () => {
        const data = leaveCenter();
        const el = render(data);
        const sent = saves(el);
        await requestLeftSaving(el);
        await recordFor(el, 't-dov');
        expect(sent()).toHaveLength(2);
        el.data = { ...data, absences: [...data.absences, { id: 'a-dov', teacherId: 't-dov', date: '2026-12-07', start: null, end: null, reason: null }] };
        await flush();
        el.saved = { token: sent()[1].token, ok: true };
        await flush();
        expect([note(el), Boolean($(el, '[data-action="openday"]'))]).toEqual(['Saving…', false]);
        el.saved = { token: sent()[0].token, ok: true };
        await flush();
        // What was saved is the frame's saved line's to say (SHOW-134).
        expect(note(el)).toMatch(/ on Mon, Dec 7\.$/);
        expect(Boolean($(el, '[data-action="openday"]'))).toBe(true);
    });

    /** Dov Test's new absence on Monday, refused while its form is open. */
    async function refusedAbsence(el, sent) {
        await recordFor(el, 't-dov');
        el.saved = { token: sent()[0].token, ok: false, error: 'No.' };
        await flush();
    }

    test('LEAVE-60 SHOW-134 an absence refused while open, then another absence chosen to change: the note says which', async () => {
        const el = render();
        const sent = saves(el);
        await refusedAbsence(el, sent);
        await click(el, 'tr[data-id="a-1"] [data-action="change"]');
        expect(note(el)).toBe("Dov Test's absence on Mon, Dec 7 wasn't saved. Open it again to finish.");
    });

    test('LEAVE-60 SHOW-134 a change to an absence refused while open, then a teacher sent here to record one: the note says which', async () => {
        const el = render();
        const sent = saves(el);
        await click(el, '[role="tab"][data-section="absences"]');
        await click(el, 'tr[data-id="a-1"] [data-action="change"]');
        await setField($(el, '[data-panel="record"]'), '[data-field="date"]', '2026-12-08');
        expect(sent()).toHaveLength(1);
        el.saved = { token: sent()[0].token, ok: false, error: 'No.' };
        await flush();
        el.teacherId = 't-ana';
        await flush();
        expect(note(el)).toMatch(/^Ben Sample's absence on Tue, Dec 8 wasn't saved\. Open it again to finish\.$/);
    });

    test('LEAVE-12 SHOW-134 a request refused while open, then Add request: the note says which, records arriving or not', async () => {
        const el = render();
        const sent = saves(el);
        await choose(el, 'rq-1');
        await setField(panel(el, 'request'), '[data-field="endDate"]', '2026-12-10');
        el.saved = { token: sent()[0].token, ok: false, error: 'No.' };
        await flush();
        await click(el, '[data-action="add"]');
        expect(note(el)).toBe("Ana Example's request wasn't saved. Open it again to finish.");
        el.data = { ...el.data };
        await flush();
        expect(note(el)).toBe("Ana Example's request wasn't saved. Open it again to finish.");
    });
});
